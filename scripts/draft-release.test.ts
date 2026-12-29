import { execFileSync } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, test } from 'vitest'

import { draftRelease } from './draft-release.ts'
import { type Run, run } from './publishing.ts'

interface Merged {
  baseRefName: string
  headRefName: string
  mergeCommit: { oid: string }
  number: number
  title: string
}

let folder: string
/** Where the history is made, standing in for GitHub and everyone who merged. */
let work: string
/** The checkout the command runs in, which has only what it fetches. */
let root: string
let merged: Merged[]
let onGitHub: { isDraft: boolean; tagName: string }[]
let created: string[][]
let said: string[]
let asked: string[]
let answer: string

beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'crash-map-release-'))
  work = join(folder, 'work')
  root = join(folder, 'runner')
  merged = []
  onGitHub = []
  created = []
  said = []
  asked = []
  answer = 'yes'

  git(folder, 'init', '--bare', '--initial-branch=main', 'origin.git')
  git(folder, 'clone', 'origin.git', 'work')
  commit('chore: Start the repository')
  git(work, 'push', 'origin', 'main')
  git(folder, 'clone', 'origin.git', 'runner')
}, 30_000)

afterEach(() => rm(folder, { force: true, recursive: true }))

function git(cwd: string, ...args: string[]) {
  return execFileSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args],
    { cwd, encoding: 'utf8', stdio: 'pipe' },
  ).trim()
}

function commit(message: string) {
  git(work, 'commit', '--allow-empty', '-m', message)
  return git(work, 'rev-parse', 'HEAD')
}

/** A PR from `head` into the branch checked out, merged with a merge commit. */
function mergeInto(base: string, head: string, number: number, title: string) {
  git(work, 'switch', '-c', head)
  commit(`work for #${number}`)
  git(work, 'switch', base)
  git(work, 'merge', '--no-ff', '-m', `Merge pull request #${number}`, head)
  const oid = git(work, 'rev-parse', 'HEAD')
  merged.push({ baseRefName: base, headRefName: head, mergeCommit: { oid }, number, title })
}

/** What GitHub keeps after a squash merge: one commit on main, and the PR's own head. */
function squash(branch: string, number: number, title: string) {
  git(work, 'switch', 'main')
  git(work, 'merge', '--squash', branch)
  const oid = commit(`${title} (#${number})`)
  git(work, 'push', 'origin', 'main', `${branch}:refs/pull/${number}/head`)
  git(work, 'branch', '-D', branch)
  merged.push({ baseRefName: 'main', headRefName: branch, mergeCommit: { oid }, number, title })
  return oid
}

/** A PR straight into main. */
function change(number: number, title: string) {
  git(work, 'switch', '-c', `bot-${number}`)
  commit(`work for #${number}`)
  return squash(`bot-${number}`, number, title)
}

/** A phase with two changes, and a fix from main synced into it between them. */
function phase(titles = ['feat: Add search', 'fix: Keep the view']) {
  git(work, 'switch', '-c', 'phase/1-first')
  mergeInto('phase/1-first', 'bot-1', 1, titles[0]!)
  git(work, 'switch', 'main')
  change(2, 'fix: Correct a count on main')
  git(work, 'switch', '-c', 'sync/main-into-phase-1', 'phase/1-first')
  git(work, 'merge', '--no-ff', '-m', 'Merge main', 'main')
  git(work, 'switch', 'phase/1-first')
  git(work, 'merge', '--no-ff', '-m', 'Merge pull request #3', 'sync/main-into-phase-1')
  merged.push({
    baseRefName: 'phase/1-first',
    headRefName: 'sync/main-into-phase-1',
    mergeCommit: { oid: git(work, 'rev-parse', 'HEAD') },
    number: 3,
    title: 'chore: Merge main into phase/1-first',
  })
  mergeInto('phase/1-first', 'bot-4', 4, titles[1]!)
  return squash('phase/1-first', 5, 'feat: Add the first phase')
}

function tag(name: string, commitish = 'main') {
  git(work, 'push', 'origin', `${commitish}:refs/tags/${name}`)
}

const fake: Run = (command, args, options) => {
  if (command === 'git') return run(command, args, options)
  expect(command).toBe('gh')
  if (args[0] === 'pr') return JSON.stringify(merged)
  if (args[1] === 'list') return JSON.stringify(onGitHub)
  created.push(args)
  return ''
}

function draft(...args: string[]) {
  return draftRelease({
    args,
    ask: async (question) => {
      asked.push(question)
      return answer
    },
    env: process.env,
    log: (line) => said.push(line),
    root,
    run: fake,
  })
}

/** What `gh release create` was told. */
function release() {
  expect(created).toHaveLength(1)
  const [, , version, ...flags] = created[0]!
  const value = (flag: string) => flags[flags.indexOf(flag) + 1]
  expect(flags).toContain('--draft')
  return { notes: value('--notes')!, target: value('--target'), version }
}

test('drafts v1.0.0 when there are no releases, listing what each phase held', async () => {
  const tip = phase()

  await draft(tip)

  expect(created[0]!.slice(0, 2)).toEqual(['release', 'create'])
  expect(release().version).toBe('v1.0.0')
  expect(release().target).toBe(tip)
  expect(release().notes).toBe(
    [
      '## Changes',
      '',
      '- chore: Start the repository',
      '- fix: Correct a count on main (#2)',
      '- feat: Add the first phase (#5)',
      '  - feat: Add search (#1)',
      '  - fix: Keep the view (#4)',
    ].join('\n'),
  )
}, 30_000)

test('lists only what changed since the last release', async () => {
  tag('v1.0.0', change(1, 'feat: Add the map'))
  change(2, 'fix: Correct a count')

  await draft()

  expect(release().version).toBe('v1.0.1')
  expect(release().notes).toBe('## Changes since v1.0.0\n\n- fix: Correct a count (#2)')
})

test.each([
  ['fix: Correct a count', 'v1.10.1'],
  ['chore(deps): Bump a tool', 'v1.10.1'],
  ['feat: Add dark mode', 'v1.11.0'],
  ['feat(map): Add dark mode', 'v1.11.0'],
  ['feat!: Change every link', 'v2.0.0'],
  ['refactor(links)!: Change every link', 'v2.0.0'],
])('after “%s”, v1.10.0 is followed by %s', async (title, version) => {
  tag('v1.9.0', change(1, 'feat: Add the map'))
  tag('v1.10.0', change(2, 'feat: Add search'))
  change(3, title)

  await draft()

  expect(release().version).toBe(version)
})

test('takes the version from the changes inside a phase too', async () => {
  tag('v1.0.0')
  phase(['feat!: Change every link', 'fix: Keep the view'])

  await draft()

  expect(release().version).toBe('v2.0.0')
}, 30_000)

test('reads a release tag with a message of its own', async () => {
  git(work, 'tag', '-a', 'v1.0.0', '-m', 'first')
  git(work, 'push', 'origin', 'v1.0.0')
  change(1, 'fix: Correct a count')

  await draft()

  expect(release().version).toBe('v1.0.1')
})

test('goes by the tags on origin, not ones only in this checkout', async () => {
  tag('v1.0.0')
  change(1, 'fix: Correct a count')
  git(root, 'tag', 'v9.0.0')

  await draft()

  expect(release().version).toBe('v1.0.1')
})

test('drafts a release of an earlier commit on main', async () => {
  const live = change(1, 'feat: Add the map')
  change(2, 'feat: Add search')

  await draft(live.slice(0, 7))

  expect(release()).toMatchObject({ target: live, version: 'v1.0.0' })
  expect(release().notes).not.toContain('Add search')
})

test('keeps a package name in a title from mentioning anyone', async () => {
  tag('v1.0.0')
  change(1, 'chore: Bump @types/node and `@ui-sdk/core`')

  await draft()

  expect(release().notes).toContain('- chore: Bump `@types/node` and `@ui-sdk/core` (#1)')
})

test('leaves code in a title alone', async () => {
  tag('v1.0.0')
  change(1, 'docs: Use `hello @someone world` with @types/node')

  await draft()

  expect(release().notes).toContain('- docs: Use `hello @someone world` with `@types/node` (#1)')
})

test('shows the draft, and creates it only on yes', async () => {
  tag('v0.1.0')
  change(1, 'feat: Add the map')
  answer = 'no'

  await draft()

  expect(said.join('\n')).toContain('Draft release v0.2.0')
  expect(said.join('\n')).toContain('- feat: Add the map (#1)')
  expect(asked).toHaveLength(1)
  expect(created).toEqual([])
  expect(said.at(-1)).toBe('Nothing was created.')
})

test('asks nothing and creates nothing on a dry run', async () => {
  tag('v0.1.0')
  change(1, 'feat: Add the map')

  await draft('--dry-run')

  expect(said.join('\n')).toContain('- feat: Add the map (#1)')
  expect(asked).toEqual([])
  expect(created).toEqual([])
})

async function refuses(reason: RegExp, ...args: string[]) {
  await expect(draft(...args)).rejects.toThrow(reason)
  expect(asked).toEqual([])
  expect(created).toEqual([])
}

test.each(['v1.0.0', 'v1.0.1'])('stops when %s is already waiting as a draft', async (name) => {
  tag('v0.1.0')
  change(1, 'fix: Correct a count')
  onGitHub = [{ isDraft: true, tagName: name }]

  await refuses(new RegExp(`already a draft, ${name}`))
})

test('has to be told which commit is live for the first release', async () => {
  change(1, 'feat: Add the map')

  await refuses(/no releases yet/)
})

test('stops when nothing changed since the last release', async () => {
  tag('v1.0.0', change(1, 'feat: Add the map'))

  await refuses(/Nothing new since v1\.0\.0/)
})

test('stops at a commit an earlier release already holds', async () => {
  const old = change(1, 'feat: Add the map')
  tag('v1.0.0', change(2, 'feat: Add search'))

  await refuses(/v1\.0\.0 already has/, old)
})

test('stops at a commit that isn’t on main', async () => {
  git(work, 'switch', '-c', 'other')
  const other = commit('feat: Not merged')
  git(work, 'push', 'origin', 'other')
  git(root, 'fetch', 'origin')

  await refuses(/isn’t on main/, other)
})

test('stops at a commit it has never heard of', async () => {
  await refuses(/No commit abc1234/, 'abc1234')
})

test('stops when a release is tagged off main', async () => {
  git(work, 'switch', '-c', 'other')
  commit('feat: Not merged')
  tag('v1.0.0', 'other')

  await refuses(/v1\.0\.0 is tagged on a commit that isn’t on main/)
})

test.each([[['--dryrun']], [['main', 'main']]])('stops at %j', async (args) => {
  await refuses(/Use npm run draft-release/, ...args)
})
