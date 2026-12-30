// `npm run publish-site`: builds a release from the real data and, if you agree, puts it on
// Cloudflare. See docs/publishing.md.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { gunzipSync } from 'node:zlib'

import { siteDataDir } from '../site/data-dir.ts'
import { type Command, main, readPublishing, releases, saidYes, Stop } from './publishing.ts'

/** Run with npx, not installed: with its runtime it is about 230 MB in every checkout. */
export const CF = 'cf@1.4.0'

// Cloudflare's limits for static assets on the free plan.
const MAX_FILE_BYTES = 25 * 1024 * 1024
const MAX_FILES = 20_000

export async function publishSite({ ask, env, log, root, run }: Command): Promise<void> {
  const git = (...args: string[]) => run('git', args, { capture: true, cwd: root })

  const branch = git('rev-parse', '--abbrev-ref', 'HEAD')
  // `HEAD` means no branch: a release's tag, checked out to publish that release again.
  if (branch !== 'main' && branch !== 'HEAD') {
    throw new Stop(`Check out main first: this is ${branch}.`)
  }
  if (git('status', '--porcelain')) throw new Stop('The checkout is not clean. See git status.')
  // The build copies what it finds in site/, so an ignored file there could be published.
  const ignored = git('status', '--porcelain', '--ignored', '--untracked-files=all', '--', 'site')
    .split('\n')
    // Finder's own files only matter where everything is copied.
    .filter((line) => line && (line.includes('site/public/') || !line.endsWith('.DS_Store')))
    .join('\n')
  if (ignored) throw new Stop(`Move these ignored files out of site/ first:\n${ignored}`)
  git('fetch', 'origin', 'main')
  const head = git('rev-parse', 'HEAD')
  if (branch === 'main' && head !== git('rev-parse', 'FETCH_HEAD')) {
    throw new Stop('main is not the same as origin’s. Pull, or push through a PR, first.')
  }
  const version = releasedAs(git, branch, head)

  const { backgroundMapUrl, siteUrl } = readPublishing(root)

  if (env.CRASH_MAP_SITE_DATA) {
    throw new Stop('Unset CRASH_MAP_SITE_DATA: only the shared data folder is published.')
  }
  const dataDir = siteDataDir(env)
  for (const file of ['edition.json', 'crashes.bin.gz', 'names.json.gz']) {
    if (!existsSync(join(dataDir, file))) {
      throw new Stop(`No ${file} in ${dataDir}. Run uv run build-site-data first.`)
    }
  }
  // Without them the site still works, so nothing else would say that they are missing.
  const names = JSON.parse(
    gunzipSync(readFileSync(join(dataDir, 'names.json.gz'))).toString(),
  ) as object
  if (!('standout' in names)) {
    throw new Stop(
      `The files in ${dataDir} have no standout facts. Run uv run build-site-data first.`,
    )
  }
  const { edition } = JSON.parse(readFileSync(join(dataDir, 'edition.json'), 'utf8')) as {
    edition: string
  }

  checkMap(backgroundMapUrl, siteUrl, (args) => run('curl', args, { capture: true, cwd: root }))

  run('npm', ['run', 'build'], {
    cwd: root,
    env: { ...env, BACKGROUND_MAP_URL: backgroundMapUrl },
  })

  const files = builtFiles(join(root, 'dist'))
  const tooBig = files.filter(({ bytes }) => bytes > MAX_FILE_BYTES)
  if (tooBig.length) {
    throw new Stop(`Over 25 MiB: ${tooBig.map(({ name }) => name).join(', ')}.`)
  }
  if (files.length > MAX_FILES) throw new Stop(`${files.length} files, over ${MAX_FILES}.`)

  const total = files.reduce((sum, { bytes }) => sum + bytes, 0)
  const commit = git('log', '-1', '--format=%h %s')
  log(`
About to publish ${version} to ${siteUrl}
  Commit   ${commit}
  Edition  ${edition}
  Data     ${dataDir}
  Files    ${files.length} files, ${size(total)}
  Map      ${backgroundMapUrl}

${files.map(({ bytes, name }) => `  ${size(bytes).padStart(8)}  ${name}`).join('\n')}
`)
  if (!saidYes(await ask('Publish? (y/N) '))) {
    log('Nothing was published.')
    return
  }
  // Naming the folder uploads the files listed above. Without it, cf would build again.
  run(
    'npx',
    ['--yes', CF, 'deploy', './dist', '--tag', version, '--message', `${version} ${commit}`],
    { cwd: root, env: { ...env, CF_SEND_TELEMETRY: 'false' } },
  )
}

/** The release this commit is. Only a release on main can be published. */
function releasedAs(git: (...args: string[]) => string, branch: string, head: string): string {
  const released = releases(git)
  const release = released.findLast(({ commit }) => commit === head)
  if (!release) {
    const last = released.at(-1)
    throw new Stop(
      `This commit has no release${last ? `: the last one is ${last.name}` : ''}. ` +
        'Run npm run draft-release, publish the draft on GitHub, then run this again. ' +
        'See docs/publishing.md.',
    )
  }
  if (branch === 'HEAD' && !git('rev-list', 'FETCH_HEAD').split('\n').includes(head)) {
    throw new Stop(`${release.name} isn’t on main.`)
  }
  return release.name
}

/** Stops unless the map is where the site will look, and lets the site read it. */
function checkMap(map: string, site: string, curl: (args: string[]) => string) {
  let answer = ''
  try {
    answer = curl(['-sS', '--head', '--max-time', '30', '-H', `Origin: ${site}`, map])
  } catch {
    throw new Stop(`Couldn’t reach the map at ${map}.`)
  }
  if (!/^HTTP\/\S+ 200\b/m.test(answer)) {
    throw new Stop(`There is no map at ${map}. Run npm run upload-map first.`)
  }
  const allowed = /^access-control-allow-origin:\s*(\S+)/im.exec(answer)?.[1]
  if (allowed !== site && allowed !== '*') {
    throw new Stop(`${map} doesn’t let ${site} read it. See the CORS steps in docs/publishing.md.`)
  }
}

/** What the host will serve. `_headers` is read by it, not served. */
function builtFiles(dist: string) {
  return readdirSync(dist, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name !== '_headers')
    .map((entry) => {
      const path = join(entry.parentPath, entry.name)
      return { bytes: statSync(path).size, name: relative(dist, path) }
    })
}

function size(bytes: number): string {
  return bytes < 1e6 ? `${Math.round(bytes / 1e3)} kB` : `${(bytes / 1e6).toFixed(1)} MB`
}

if (process.argv[1] === import.meta.filename) await main(publishSite)
