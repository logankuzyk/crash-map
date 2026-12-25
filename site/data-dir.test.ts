import { execFileSync } from 'node:child_process'
import { dirname, join, resolve } from 'node:path'
import { expect, test } from 'vitest'

import { siteDataDir } from './data-dir'

test('CRASH_MAP_SITE_DATA names the folder', () => {
  const env = { CRASH_MAP_DATA: '/elsewhere', CRASH_MAP_SITE_DATA: '/somewhere/site-data' }

  expect(siteDataDir(env)).toBe(resolve('/somewhere/site-data'))
})

test('the folder follows CRASH_MAP_DATA', () => {
  expect(siteDataDir({ CRASH_MAP_DATA: '/elsewhere' })).toBe(resolve('/elsewhere/site'))
})

test('the folder is otherwise beside the main checkout, even from a worktree', () => {
  const gitDir = execFileSync('git', ['rev-parse', '--path-format=absolute', '--git-common-dir'], {
    encoding: 'utf8',
  }).trim()

  expect(siteDataDir({})).toBe(join(dirname(dirname(gitDir)), 'crash-map-data', 'site'))
})
