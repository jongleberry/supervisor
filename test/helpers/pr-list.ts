import { runCli, type CliIo } from '../../src/cli/run.js'
import type { RunProcess } from '../../src/state/process.js'

export const REPO = 'example-org/example-repo'

export interface CommentInput {
  body: string
  author?: string | null
}

export interface PullNodeInput {
  number: number
  title: string
  author?: string | null
  isDraft?: boolean
  body?: string
  comments: Array<string | CommentInput>
  hasNextComments?: boolean
  commentsEndCursor?: string | null
}

function toAuthor(login: string | null | undefined, fallback: string | null) {
  const value = login === undefined ? fallback : login
  return value === null ? null : { login: value }
}

export function makePullNode(input: PullNodeInput) {
  const prAuthor = input.author === undefined ? 'jonathanong' : input.author
  return {
    number: input.number,
    title: input.title,
    url: `https://github.com/${REPO}/pull/${input.number}`,
    isDraft: input.isDraft ?? false,
    body: input.body ?? '',
    author: toAuthor(prAuthor, null),
    comments: {
      pageInfo: {
        hasNextPage: input.hasNextComments ?? false,
        endCursor: input.commentsEndCursor ?? null,
      },
      nodes: input.comments.map((entry) =>
        typeof entry === 'string'
          ? { body: entry, author: toAuthor(prAuthor, null) }
          : { body: entry.body, author: toAuthor(entry.author, prAuthor) },
      ),
    },
  }
}

export async function runPrCli(
  args: string[],
  runProcess: RunProcess,
  env: Record<string, string> = {},
) {
  const stdout: string[] = []
  const stderr: string[] = []
  const io: CliIo = {
    env,
    stdout: (text) => stdout.push(text),
    stderr: (text) => stderr.push(text),
    startMcp: async () => undefined,
    runProcess,
    shepherdStatus: async () => {
      throw new Error('unexpected pr-shepherd call')
    },
    now: () => new Date(0),
  }
  const code = await runCli(args, io)
  return { code, stdout: stdout.join(''), stderr: stderr.join('') }
}
