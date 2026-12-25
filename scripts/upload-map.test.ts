import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'

import type { Run } from './publishing.ts'
import { uploadMap } from './upload-map.ts'

const MAP = 'the map'
const KEYS = {
  R2_ACCESS_KEY_ID: 'made-up-id',
  R2_ACCOUNT_ID: 'made-up-account',
  R2_SECRET_ACCESS_KEY: 'made-up-secret',
}

let root: string
let env: NodeJS.ProcessEnv
let calls: { args: string[]; command: string; env?: NodeJS.ProcessEnv }[]
let said: string[]
let asked: number
let answer: string
/** What the bucket lists under the map's name: its size, or nothing. */
let there: string

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'crash-map-upload-'))
  env = { CRASH_MAP_DATA: root, ...KEYS }
  calls = []
  said = []
  asked = 0
  answer = 'yes'
  there = ''
  await mkdir(join(root, 'background-map'))
  await writeFile(join(root, 'background-map', 'bc.pmtiles'), MAP)
  await record({})
  await writeFile(
    join(root, 'publishing.json'),
    JSON.stringify({
      backgroundMapUrl: 'https://tiles.example/bc-20260101.pmtiles',
      bucket: 'tiles',
      siteUrl: 'https://crashes.example',
    }),
  )
})

afterEach(() => rm(root, { force: true, recursive: true }))

function record(changes: object) {
  const details = {
    build: '20261224',
    sha256: createHash('sha256').update(MAP).digest('hex'),
    size_bytes: MAP.length,
    ...changes,
  }
  return writeFile(join(root, 'background-map', 'background-map.json'), JSON.stringify(details))
}

const fake: Run = (command, args, options) => {
  calls.push({ args, command, env: options.env })
  return args[0] === 'lsf' ? there : ''
}

function upload({ dryRun = false } = {}) {
  return uploadMap({
    ask: async () => {
      asked++
      return answer
    },
    dryRun,
    env,
    log: (line) => said.push(line),
    root,
    run: fake,
  })
}

test('uploads under a name with the build date, keys only in the environment', async () => {
  await upload()

  const call = calls.at(-1)!
  expect(calls.map(({ args }) => args[0])).toEqual(['lsf', 'copyto'])
  expect(call.command).toBe('rclone')
  expect(call.args).toContain('r2:tiles/bc-20261224.pmtiles')
  expect(calls.flatMap(({ args }) => args).join(' ')).not.toContain('made-up')
  expect(call.env).toMatchObject({
    RCLONE_CONFIG_R2_ACCESS_KEY_ID: 'made-up-id',
    RCLONE_CONFIG_R2_ENDPOINT: 'https://made-up-account.r2.cloudflarestorage.com',
    RCLONE_CONFIG_R2_SECRET_ACCESS_KEY: 'made-up-secret',
  })
  expect(said.join('\n')).toContain('https://tiles.example/bc-20261224.pmtiles')
})

test('a dry run needs no keys, asks nothing and runs nothing', async () => {
  env = { CRASH_MAP_DATA: root }

  await upload({ dryRun: true })

  expect(calls).toEqual([])
  expect(asked).toBe(0)
  expect(said.join('\n')).toContain('r2:tiles/bc-20261224.pmtiles')
})

test('uploads nothing when the answer is no', async () => {
  answer = 'n'

  await upload()

  expect(calls.map(({ args }) => args[0])).toEqual(['lsf'])
})

test('uploads nothing when the same map is already there', async () => {
  there = String(MAP.length)

  await upload()

  expect(calls.map(({ args }) => args[0])).toEqual(['lsf'])
  expect(asked).toBe(0)
})

test('stops rather than replace a different file of the same name', async () => {
  there = '1'

  await expect(upload()).rejects.toThrow(/already there/)

  expect(calls.map(({ args }) => args[0])).toEqual(['lsf'])
})

test('stops without the keys, naming the ones that are missing', async () => {
  delete env.R2_SECRET_ACCESS_KEY

  await expect(upload()).rejects.toThrow(/R2_SECRET_ACCESS_KEY/)

  expect(calls).toEqual([])
})

test.each([{ sha256: 'other' }, { size_bytes: 1 }])(
  'stops when background-map.json doesn’t describe the file (%j)',
  async (changes) => {
    await record(changes)

    await expect(upload()).rejects.toThrow(/build-background-map/)

    expect(calls).toEqual([])
  },
)

test('stops when there is no map', async () => {
  await rm(join(root, 'background-map'), { recursive: true })

  await expect(upload()).rejects.toThrow(/build-background-map/)
})
