// What the publish and upload commands share. Node runs these files as they are.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline/promises'

/** Where things go. None of it is secret. */
export interface Publishing {
  backgroundMapUrl: string
  bucket: string
  siteUrl: string
}

export interface Command {
  ask: (question: string) => Promise<string>
  env: NodeJS.ProcessEnv
  log: (line: string) => void
  /** The repo's folder. */
  root: string
  run: Run
}

/** Runs a program. Its output is returned with `capture`, and shown otherwise. */
export type Run = (
  command: string,
  args: string[],
  options: { capture?: boolean; cwd: string; env?: NodeJS.ProcessEnv },
) => string

/** A reason not to go on, shown without a stack trace. */
export class Stop extends Error {}

export const run: Run = (command, args, { capture, cwd, env }) =>
  execFileSync(command, args, {
    cwd,
    encoding: 'utf8',
    env,
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
  })?.trim() ?? ''

export function readPublishing(root: string): Publishing {
  const file = JSON.parse(readFileSync(join(root, 'publishing.json'), 'utf8')) as Publishing
  const { backgroundMapUrl, bucket, siteUrl } = file
  const url = URL.canParse(backgroundMapUrl) ? new URL(backgroundMapUrl) : undefined
  if (url?.protocol !== 'https:' || !url.pathname.endsWith('.pmtiles')) {
    throw new Stop(
      'Set backgroundMapUrl in publishing.json to the map’s https://….pmtiles address.',
    )
  }
  if (!bucket || !siteUrl) throw new Stop('publishing.json needs a bucket and a siteUrl.')
  return { backgroundMapUrl, bucket, siteUrl }
}

export function saidYes(answer: string): boolean {
  return /^y(es)?$/i.test(answer.trim())
}

/** Runs a command from the terminal. Without one to type in, every answer is no. */
export async function main(command: (options: Command) => Promise<void>): Promise<void> {
  const ask = async (question: string) => {
    if (!process.stdin.isTTY) return ''
    const terminal = createInterface({ input: process.stdin, output: process.stdout })
    try {
      return await terminal.question(question)
    } finally {
      terminal.close()
    }
  }
  try {
    await command({
      ask,
      env: process.env,
      log: console.log,
      root: join(import.meta.dirname, '..'),
      run,
    })
  } catch (error) {
    if (!(error instanceof Stop)) throw error
    console.error(`Stopped. ${error.message}`)
    process.exitCode = 1
  }
}
