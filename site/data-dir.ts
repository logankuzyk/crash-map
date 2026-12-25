// Where the site's data is read from: outside git, by the same rule as crash_import/paths.py.
import { execFileSync } from 'node:child_process'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'

/** `crash-map-data/site` beside the main checkout, whichever worktree this runs in. */
export function siteDataDir(env: NodeJS.ProcessEnv = process.env): string {
  if (env.CRASH_MAP_SITE_DATA) return expand(env.CRASH_MAP_SITE_DATA)
  if (env.CRASH_MAP_DATA) return join(expand(env.CRASH_MAP_DATA), 'site')
  const gitDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    cwd: import.meta.dirname,
    encoding: 'utf8',
  }).trim()
  return join(dirname(dirname(gitDir)), 'crash-map-data', 'site')
}

function expand(path: string): string {
  return resolve(path.replace(/^~(?=$|\/)/, homedir()))
}
