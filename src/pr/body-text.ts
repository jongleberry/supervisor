const CLOSING_ISSUE_RE =
  /\b(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)\s+(?:([\w.-]+\/[\w.-]+))?#([1-9]\d{0,9})\b/gi

/** Removes fenced code blocks (backtick or tilde) so headings or issue refs inside them are ignored. */
export function stripCodeFences(markdown: string): string {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n')
  const out: string[] = []
  let fenceChar = ''
  let fenceLen = 0
  for (const line of lines) {
    const match = /^\s{0,3}(`{3,}|~{3,})/.exec(line)
    if (fenceChar === '') {
      if (match) {
        fenceChar = match[1]![0]!
        fenceLen = match[1]!.length
      } else {
        out.push(line)
      }
    } else if (
      match &&
      match[1]![0] === fenceChar &&
      match[1]!.length >= fenceLen &&
      line.trim() === match[1]!
    ) {
      fenceChar = ''
      fenceLen = 0
    }
  }
  return out.join('\n')
}

/** Returns the first same-repository issue number closed by `body`, or undefined if none. */
export function extractClosingIssue(body: string, repository: string): number | undefined {
  const stripped = stripCodeFences(body)
  const lowerRepo = repository.toLowerCase()
  for (const match of stripped.matchAll(CLOSING_ISSUE_RE)) {
    const refRepo = match[1]
    if (refRepo === undefined || refRepo.toLowerCase() === lowerRepo) {
      return Number(match[2]!)
    }
  }
  return undefined
}
