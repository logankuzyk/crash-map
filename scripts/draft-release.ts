// `npm run draft-release`: works out the next version and what changed since the last one and, if
// you agree, saves them as a draft release on GitHub. It makes no tag and publishes nothing.
// See docs/publishing.md.
import { type Command, main, type Release, releases, saidYes, Stop } from './publishing.ts'

const USE = 'Use npm run draft-release [-- [--dry-run] [commit on main]].'

/** A merged PR, as `gh pr list` gives it. */
interface Pull {
  baseRefName: string
  headRefName: string
  mergeCommit: { oid: string } | null
  number: number
  title: string
}

/** A commit on main, and the titles of the PRs that were squashed into it. */
interface Change {
  inside: string[]
  title: string
}

export async function draftRelease({
  args,
  ask,
  log,
  root,
  run,
}: Command & { args: string[] }): Promise<void> {
  const git = (...rest: string[]) => run('git', rest, { capture: true, cwd: root })
  const gh = <T>(...rest: string[]) =>
    JSON.parse(run('gh', rest, { capture: true, cwd: root })) as T

  const dryRun = args.includes('--dry-run')
  const [wanted, ...more] = args.filter((arg) => arg !== '--dry-run')
  if (more.length || wanted?.startsWith('-')) throw new Stop(USE)

  git('fetch', 'origin', 'main')
  // Newest first.
  const onMain = git('rev-list', '--first-parent', 'FETCH_HEAD').split('\n')
  const target = wanted ? findCommit(git, wanted) : onMain[0]!
  if (!onMain.includes(target)) throw new Stop(`${wanted} isn’t on main.`)

  const released = releases(git)
  const stray = released.find(({ commit }) => !onMain.includes(commit))
  if (stray) {
    throw new Stop(`${stray.name} is tagged on a commit that isn’t on main. Delete that tag first.`)
  }
  const last = released.at(-1)
  // Only Logan knows which commit is live, and that one starts the count.
  if (!last && !wanted) {
    throw new Stop(
      'There are no releases yet. Name the commit that is live: ' +
        'npm run draft-release -- <commit>.',
    )
  }
  if (last?.commit === target) throw new Stop(`Nothing new since ${last.name}.`)
  if (last && onMain.indexOf(last.commit) < onMain.indexOf(target)) {
    throw new Stop(`${last.name} already has ${wanted}.`)
  }

  const draft = gh<{ isDraft: boolean; tagName: string }[]>(
    ...['release', 'list', '--limit', '1000', '--json', 'isDraft,tagName'],
  ).find(({ isDraft }) => isDraft)
  if (draft) {
    throw new Stop(
      `There is already a draft, ${draft.tagName}. Publish it on GitHub, or delete it there and ` +
        'run this again.',
    )
  }

  const changes = changesIn(last ? `${last.commit}..${target}` : target)
  const version = nextVersion(
    last,
    changes.flatMap(({ inside, title }) => [title, ...inside]),
  )
  const notes = [
    last ? `## Changes since ${last.name}` : '## Changes',
    '',
    ...changes.flatMap(({ inside, title }) => [
      `- ${quiet(title)}`,
      ...inside.map((one) => `  - ${quiet(one)}`),
    ]),
  ].join('\n')

  log(`
Draft release ${version}
  Commit  ${git('log', '-1', '--format=%h %s', target)}

${notes}
`)
  if (dryRun) {
    log('Dry run: nothing was created.')
    return
  }
  if (!saidYes(await ask('Create this draft on GitHub? (y/N) '))) {
    log('Nothing was created.')
    return
  }
  run(
    'gh',
    [
      ...['release', 'create', version, '--draft', '--target', target],
      ...['--title', version, '--notes', notes],
    ],
    { cwd: root },
  )
  log(
    `Read it over and publish it on GitHub to make the ${version} tag. Then npm run publish-site.`,
  )

  /**
   * The commits of main in `range`, oldest first. A PR into main can hold PRs of its own, as a
   * phase does, and squashing leaves one commit. GitHub keeps the PR's head, which still has
   * their merges.
   */
  function changesIn(range: string): Change[] {
    const pulls = gh<Pull[]>(
      ...['pr', 'list', '--state', 'merged', '--limit', '5000'],
      ...['--json', 'baseRefName,headRefName,mergeCommit,number,title'],
    )
    const merged = new Map(pulls.map((pull) => [pull.mergeCommit?.oid, pull]))

    return git('log', '--first-parent', '--reverse', '--format=%H %s', range)
      .split('\n')
      .map((line) => {
        const [commit = '', ...words] = line.split(' ')
        const title = words.join(' ')
        const pull = merged.get(commit)
        if (!pull || !pulls.some((one) => one.baseRefName === pull.headRefName)) {
          return { inside: [], title }
        }
        git('fetch', 'origin', `refs/pull/${pull.number}/head`)
        const inside = git('rev-list', '--reverse', '--topo-order', 'FETCH_HEAD', `^${commit}^`)
          .split('\n')
          .flatMap((sha) => merged.get(sha) ?? [])
          // A sync PR brings in what main already lists.
          .filter((one) => !one.headRefName.startsWith('sync/'))
          .map((one) => `${one.title} (#${one.number})`)
        return { inside, title }
      })
  }
}

function findCommit(git: (...args: string[]) => string, name: string): string {
  try {
    return git('rev-parse', '--verify', `${name}^{commit}`)
  } catch {
    throw new Stop(`No commit ${name} here. ${USE}`)
  }
}

/**
 * The version after `last`, going by the titles' Conventional Commit types: a `!` makes it major,
 * a `feat` minor, and anything else a patch.
 */
function nextVersion(last: Release | undefined, titles: string[]): string {
  if (!last) return 'v1.0.0'
  const [major, minor, patch] = last.version
  if (titles.some((title) => /^\w+(\([^)]*\))?!:/.test(title))) return `v${major + 1}.0.0`
  if (titles.some((title) => /^feat(\([^)]*\))?:/.test(title))) return `v${major}.${minor + 1}.0`
  return `v${major}.${minor}.${patch + 1}`
}

/** A package such as @types/node in a title would mention a GitHub user in the notes. */
function quiet(title: string): string {
  // Code spans come first, so what they hold is left alone.
  return title.replace(/(`+).*?\1|(?<!\w)@[\w./-]*\w/g, (found, code) =>
    code ? found : `\`${found}\``,
  )
}

if (process.argv[1] === import.meta.filename) {
  await main((command) => draftRelease({ ...command, args: process.argv.slice(2) }))
}
