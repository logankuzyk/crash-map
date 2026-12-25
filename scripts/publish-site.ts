// `npm run publish-site`: builds main from the real data and, if you agree, puts it on Cloudflare.
// See docs/publishing.md.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

import { siteDataDir } from '../site/data-dir.ts'
import { type Command, main, readPublishing, saidYes, Stop } from './publishing.ts'

/** Run with npx, not installed: with its runtime it is about 200 MB in every checkout. */
export const WRANGLER = 'wrangler@4.177.0'

// Cloudflare's limits for static assets on the free plan.
const MAX_FILE_BYTES = 25 * 1024 * 1024
const MAX_FILES = 20_000

export async function publishSite({ ask, env, log, root, run }: Command): Promise<void> {
  const git = (...args: string[]) => run('git', args, { capture: true, cwd: root })

  const branch = git('rev-parse', '--abbrev-ref', 'HEAD')
  if (branch !== 'main') throw new Stop(`Check out main first: this is ${branch}.`)
  if (git('status', '--porcelain')) throw new Stop('The checkout is not clean. See git status.')
  git('fetch', 'origin', 'main')
  if (git('rev-parse', 'HEAD') !== git('rev-parse', 'FETCH_HEAD')) {
    throw new Stop('main is not the same as origin’s. Pull, or push through a PR, first.')
  }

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
  const { edition } = JSON.parse(readFileSync(join(dataDir, 'edition.json'), 'utf8')) as {
    edition: string
  }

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
About to publish to ${siteUrl}
  Commit   ${commit}
  Edition  ${edition}
  Files    ${files.length} files, ${size(total)}
  Map      ${backgroundMapUrl}
`)
  if (!saidYes(await ask('Publish? (y/N) '))) {
    log('Nothing was published.')
    return
  }
  run('npx', ['--yes', WRANGLER, 'deploy', '--message', commit], { cwd: root, env })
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
