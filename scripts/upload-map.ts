// `npm run upload-map`: puts the background map in R2 under a name with its build date, so a new
// map never meets an old cached one. See docs/publishing.md.
import { createHash } from 'node:crypto'
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'

import { dataDir } from '../site/data-dir.ts'
import { type Command, main, readPublishing, saidYes, Stop } from './publishing.ts'

const KEYS = ['R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY'] as const

export async function uploadMap({
  ask,
  dryRun,
  env,
  log,
  root,
  run,
}: Command & { dryRun: boolean }): Promise<void> {
  const { backgroundMapUrl, bucket } = readPublishing(root)
  const folder = join(dataDir(env), 'background-map')
  const file = join(folder, 'bc.pmtiles')
  const details = join(folder, 'background-map.json')
  if (!existsSync(file) || !existsSync(details)) {
    throw new Stop(`No map in ${folder}. Run uv run build-background-map first.`)
  }
  const { build, sha256, size_bytes } = JSON.parse(readFileSync(details, 'utf8')) as {
    build: string
    sha256: string
    size_bytes: number
  }
  if (statSync(file).size !== size_bytes || (await hash(file)) !== sha256) {
    throw new Stop(
      'background-map.json doesn’t describe bc.pmtiles. Run uv run build-background-map again.',
    )
  }

  const name = `bc-${build}.pmtiles`
  const target = `r2:${bucket}/${name}`
  const address = new URL(name, backgroundMapUrl).href
  log(`
${dryRun ? 'Would upload' : 'About to upload'} the background map
  File     ${file}, ${(size_bytes / 1e6).toFixed(1)} MB, build ${build}
  To       ${target}
  Address  ${address}
`)
  if (dryRun) return

  const missing = KEYS.filter((key) => !env[key])
  if (missing.length) throw new Stop(`Set ${missing.join(', ')} in your shell.`)
  const remote = {
    ...env,
    RCLONE_CONFIG_R2_ACCESS_KEY_ID: env.R2_ACCESS_KEY_ID,
    RCLONE_CONFIG_R2_ENDPOINT: `https://${env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    // A token for one bucket may not list or make buckets.
    RCLONE_CONFIG_R2_NO_CHECK_BUCKET: 'true',
    RCLONE_CONFIG_R2_PROVIDER: 'Cloudflare',
    RCLONE_CONFIG_R2_SECRET_ACCESS_KEY: env.R2_SECRET_ACCESS_KEY,
    RCLONE_CONFIG_R2_TYPE: 's3',
  }
  // `--config=`: no config file, the remote is made from the variables above.
  const rclone = (args: string[], capture = false) =>
    run('rclone', [...args, '--config='], { capture, cwd: root, env: remote })

  // Never replace a map that browsers and Cloudflare may hold forever. rclone's `--immutable`
  // doesn't stop `copyto` from doing that, so look first.
  const there = rclone(
    ['lsf', `r2:${bucket}`, '--files-only', `--include=/${name}`, '--format=s'],
    true,
  )
  if (there && Number(there) !== size_bytes) {
    throw new Stop(`A different ${name} is already there. Build a map with a newer date.`)
  }
  if (there) {
    log(`${name} is already there, so there is nothing to upload.`)
  } else {
    if (!saidYes(await ask('Upload? (y/N) '))) {
      log('Nothing was uploaded.')
      return
    }
    rclone([
      'copyto',
      file,
      target,
      '--header-upload=Cache-Control: public, max-age=31536000, immutable',
      '--progress',
    ])
  }
  log(
    address === backgroundMapUrl
      ? 'publishing.json already points to it.'
      : `Set backgroundMapUrl in publishing.json to ${address}, merge, then publish.`,
  )
}

async function hash(file: string): Promise<string> {
  const sum = createHash('sha256')
  await pipeline(createReadStream(file), sum)
  return sum.digest('hex')
}

if (process.argv[1] === import.meta.filename) {
  await main((options) => uploadMap({ ...options, dryRun: process.argv.includes('--dry-run') }))
}
