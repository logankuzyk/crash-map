import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { CF, publishSite } from './publish-site.ts'
import { type Run, run } from './publishing.ts'

const MAP = 'https://tiles.example/bc-20261224.pmtiles'

let folder: string
let root: string
let dataDir: string
let env: NodeJS.ProcessEnv
let calls: { args: string[]; command: string; env?: NodeJS.ProcessEnv }[]
let said: string[]
let answer: string
let built: Record<string, number>
let map: string

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'crash-map-publish-'))
  root = join(folder, 'repo')
  dataDir = join(folder, 'data')
  env = { ...process.env, CRASH_MAP_DATA: dataDir }
  delete env.CRASH_MAP_SITE_DATA
  calls = []
  said = []
  answer = 'yes'
  map = 'HTTP/2 200\r\naccess-control-allow-origin: https://crashes.example\r\n'
  built = { _headers: 10, 'assets/app.js': 2000, 'index.html': 1000 }

  await mkdir(join(dataDir, 'site'), { recursive: true })
  await writeFile(join(dataDir, 'site', 'crashes.bin.gz'), 'x')
  await writeFile(join(dataDir, 'site', 'names.json.gz'), gzipSync('{"standout":{}}'))
  await writeFile(
    join(dataDir, 'site', 'edition.json'),
    JSON.stringify({ edition: '2021-2025_2026-05-26' }),
  )

  git(folder, 'init', '--bare', '--initial-branch=main', 'origin.git')
  git(folder, 'clone', 'origin.git', 'repo')
  await writeFile(join(root, '.gitignore'), 'dist/\n')
  await configure({ backgroundMapUrl: MAP })
  commit('start')
  release('v1.0.0')
}, 30_000)

afterEach(() => rm(folder, { force: true, recursive: true }))

function git(cwd: string, ...args: string[]) {
  return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: 'pipe' })
}

function commit(message: string) {
  git(root, 'add', '.')
  git(root, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-m', message)
}

/** Pushes what is committed to main, and tags it as a release. */
function release(tag: string) {
  git(root, 'push', 'origin', 'HEAD:main', `HEAD:refs/tags/${tag}`)
}

function configure(changes: object) {
  const config = { bucket: 'tiles', siteUrl: 'https://crashes.example', ...changes }
  return writeFile(join(root, 'publishing.json'), JSON.stringify(config))
}

/** Real git; a build that writes `built`; nothing else runs. */
const fake: Run = (command, args, options) => {
  if (command === 'git') return run(command, args, options)
  if (command === 'curl') return map
  calls.push({ args, command, env: options.env })
  if (command === 'npm') {
    for (const [file, bytes] of Object.entries(built)) {
      execFileSync('mkdir', ['-p', join(root, 'dist', file, '..')])
      execFileSync(
        'dd',
        ['if=/dev/zero', `of=${join(root, 'dist', file)}`, 'bs=1', 'count=0', `seek=${bytes}`],
        {
          stdio: 'ignore',
        },
      )
    }
  }
  return ''
}

function publish() {
  return publishSite({
    ask: async () => answer,
    env,
    log: (line) => said.push(line),
    root,
    run: fake,
  })
}

const deployed = () => calls.filter(({ command }) => command === 'npx')

test('builds from the real data, says what it will publish, and publishes on yes', async () => {
  await publish()

  expect(calls[0]).toMatchObject({ args: ['run', 'build'], command: 'npm' })
  expect(calls[0]!.env).toMatchObject({ BACKGROUND_MAP_URL: MAP })
  const summary = said.join('\n')
  expect(summary).toContain('start')
  expect(summary).toContain(git(root, 'rev-parse', '--short', 'HEAD').trim())
  expect(summary).toContain('About to publish v1.0.0 to https://crashes.example')
  expect(summary).toContain('2021-2025_2026-05-26')
  expect(summary).toContain('2 files, 3 kB')
  expect(summary).toContain(MAP)
  expect(summary).toContain(dataDir)
  expect(summary).toContain('assets/app.js')
  expect(deployed()).toHaveLength(1)
  expect(deployed()[0]!.args.slice(0, 4)).toEqual(['--yes', CF, 'deploy', './dist'])
  expect(deployed()[0]!.env).toMatchObject({ CF_SEND_TELEMETRY: 'false' })
  expect(CF).toMatch(/^cf@\d+\.\d+\.\d+$/)
})

/** What Cloudflare is told to record. */
function recorded() {
  expect(deployed()).toHaveLength(1)
  const { args } = deployed()[0]!
  const value = (flag: string) => args[args.indexOf(flag) + 1]
  return { message: value('--message'), tag: value('--tag') }
}

const short = () => git(root, 'rev-parse', '--short', 'HEAD').trim()

test('has Cloudflare record the version and the commit', async () => {
  await publish()

  expect(recorded()).toEqual({ message: `v1.0.0 ${short()} start`, tag: 'v1.0.0' })
})

test('publishes an earlier release from its tag', async () => {
  const first = short()
  commitEmpty('next')
  release('v1.1.0')
  git(root, 'switch', '--detach', 'origin/main~1')

  await publish()

  expect(recorded()).toEqual({ message: `v1.0.0 ${first} start`, tag: 'v1.0.0' })
})

function commitEmpty(message: string) {
  git(
    root,
    '-c',
    'user.name=T',
    '-c',
    'user.email=t@example.com',
    'commit',
    '--allow-empty',
    '-m',
    message,
  )
}

test.each(['', 'n', 'no', 'maybe'])('publishes nothing when the answer is “%s”', async (reply) => {
  answer = reply

  await publish()

  expect(deployed()).toEqual([])
  expect(said.at(-1)).toBe('Nothing was published.')
})

async function refuses(reason: RegExp) {
  await expect(publish()).rejects.toThrow(reason)
  expect(calls).toEqual([])
}

test('stops on a branch other than main', async () => {
  git(root, 'switch', '-c', 'other')

  await refuses(/Check out main/)
})

test('stops when main has moved past the last release', async () => {
  commitEmpty('next')
  git(root, 'push', 'origin', 'HEAD:main')

  await refuses(/has no release.*last one is v1\.0\.0.*draft-release/s)
})

test('stops when there is no release on origin, whatever tags are here', async () => {
  git(root, 'push', 'origin', ':refs/tags/v1.0.0')
  git(root, 'tag', 'v1.0.0')

  await refuses(/has no release/)
})

test('stops on a detached commit with no release', async () => {
  commitEmpty('next')
  git(root, 'push', 'origin', 'HEAD:main')
  git(root, 'switch', '--detach')

  await refuses(/no release/)
})

test('stops at a release tagged off main', async () => {
  git(root, 'switch', '--detach')
  commitEmpty('elsewhere')
  git(root, 'push', 'origin', 'HEAD:refs/tags/v1.1.0')

  await refuses(/v1\.1\.0 isn’t on main/)
})

test('stops when a file is changed', async () => {
  await configure({ backgroundMapUrl: MAP, bucket: 'other' })

  await refuses(/not clean/)
})

test('stops when a file is untracked', async () => {
  await writeFile(join(root, 'new.txt'), 'x')

  await refuses(/not clean/)
})

test.each(['raw.csv', '.DS_Store'])('stops when an ignored %s could be published', async (name) => {
  await mkdir(join(root, 'site/public'), { recursive: true })
  await writeFile(join(root, '.gitignore'), 'dist/\n*.csv\n.DS_Store\n')
  commit('ignore')
  release('v1.0.1')
  await writeFile(join(root, 'site/public', name), 'x')

  await refuses(/site\/public/)
})

test.each([
  ['isn’t there', 'HTTP/2 404\r\n', /no map at/],
  ['can’t be read by the site', 'HTTP/2 200\r\n', /doesn’t let/],
  [
    'is open to another site only',
    'HTTP/2 200\r\naccess-control-allow-origin: https://other.example\r\n',
    /doesn’t let/,
  ],
])('stops when the map %s', async (_, response, reason) => {
  map = response

  await refuses(reason)
})

test('stops when main is behind origin', async () => {
  git(folder, 'clone', 'origin.git', 'other')
  git(
    join(folder, 'other'),
    '-c',
    'user.name=T',
    '-c',
    'user.email=t@example.com',
    'commit',
    '--allow-empty',
    '-m',
    'next',
  )
  git(join(folder, 'other'), 'push')

  await refuses(/not the same as origin/)
})

test('stops when main has commits origin doesn’t', async () => {
  commitEmpty('mine')

  await refuses(/not the same as origin/)
})

test('stops when the data is missing', async () => {
  await rm(join(dataDir, 'site', 'names.json.gz'))

  await refuses(/names\.json\.gz/)
})

test('stops when the data was built before standout facts', async () => {
  await writeFile(join(dataDir, 'site', 'names.json.gz'), gzipSync('{}'))

  await refuses(/no standout facts\. Run uv run build-site-data first/)
})

test('stops rather than build from a folder named by CRASH_MAP_SITE_DATA', async () => {
  env.CRASH_MAP_SITE_DATA = 'site/fixtures/data'

  await refuses(/CRASH_MAP_SITE_DATA/)
})

test.each([undefined, '', '/background-map/bc.pmtiles', 'http://tiles.example/bc.pmtiles'])(
  'stops when the map’s address is %j',
  async (backgroundMapUrl) => {
    await configure({ backgroundMapUrl })
    commit('address')
    release('v1.0.1')

    await refuses(/backgroundMapUrl/)
  },
)

test('stops when a file is too big for the host', async () => {
  built['assets/big.bin'] = 25 * 1024 * 1024 + 1

  await expect(publish()).rejects.toThrow(/assets\/big\.bin/)

  expect(deployed()).toEqual([])
})
