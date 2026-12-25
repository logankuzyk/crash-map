// Where the site's data is read from: outside git, by the same rule as crash_import/paths.py.
import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

/** `crash-map-data` beside the main checkout, whichever worktree this runs in. */
export function dataDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.CRASH_MAP_DATA) return expand(env.CRASH_MAP_DATA)
  const gitDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    cwd: import.meta.dirname,
    encoding: 'utf8',
  }).trim()
  return join(dirname(dirname(gitDir)), 'crash-map-data')
}

/** `crash-map-data/site`, unless CRASH_MAP_SITE_DATA names another folder. */
export function siteDataDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.CRASH_MAP_SITE_DATA) return expand(env.CRASH_MAP_SITE_DATA)
  return join(dataDir(env), 'site')
}

function expand(path: string): string {
  return resolve(path.replace(/^~(?=$|\/)/, homedir()))
}
