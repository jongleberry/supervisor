import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

const REQUIRED_FILES = [
  'package.json',
  'README.md',
  'LICENSE',
  'dist/cli/index.js',
  'dist/cli/index.d.ts',
  'schemas/config.json',
  'schemas/state.json',
  'agents/supervisor-classifier.md',
  'skills/supervisor-classify/SKILL.md',
  'skills/supervisor-classify/references/classifier.md',
  'skills/supervisor-loop/SKILL.md',
  'skills/supervisor-loop/references/config.md',
  'skills/supervisor-merge-check/SKILL.md',
  'skills/supervisor-pr/SKILL.md',
  'skills/supervisor-sweep/SKILL.md',
  'skills/supervisor-triage-prs/SKILL.md',
  'plugin.json',
  '.mcp.json',
  '.claude-plugin/plugin.json',
  '.claude-plugin/marketplace.json',
  '.codex-plugin/plugin.json',
  '.agents/plugins/marketplace.json',
]

const manifest = JSON.parse(readFileSync('package.json', 'utf8')) as {
  name: string
  exports: Record<string, string | { types: string; default: string }>
}
const PUBLIC_FILES = Object.values(manifest.exports)
  .flatMap((target) => (typeof target === 'string' ? [target] : [target.types, target.default]))
  .map((path) => path.slice('./'.length))

const FORBIDDEN_PATTERNS = [
  /^src\//,
  /^test\//,
  /^docs\//,
  /^evals\//,
  /^examples\//,
  /^scripts\//,
  /^\.github\//,
  /\.map$/,
  /^\.env/,
  /^tsconfig/,
  /^vitest\.config/,
  /^codecov\.yml$/,
]

const raw = execFileSync('pnpm', ['pack', '--dry-run', '--json'], { encoding: 'utf8' })
const parsed = JSON.parse(raw) as { files?: Array<{ path: string }> }
const files = (parsed.files ?? []).map((entry) => entry.path)

if (files.length === 0) {
  console.error('pnpm pack --dry-run reported zero files')
  process.exit(1)
}

const fileSet = new Set(files)
const missing = [...REQUIRED_FILES, ...PUBLIC_FILES].filter((req) => !fileSet.has(req))
const forbidden = files.filter((file) => FORBIDDEN_PATTERNS.some((re) => re.test(file)))

if (missing.length > 0) {
  console.error(`Missing required files in package tarball: ${missing.join(', ')}`)
  process.exit(1)
}
if (forbidden.length > 0) {
  console.error(`Forbidden files in package tarball: ${forbidden.join(', ')}`)
  process.exit(1)
}

// Loads the built files through the package's own name, as a consumer does.
const importPaths = Object.keys(manifest.exports).filter((path) => path !== './package.json')
for (const path of importPaths) {
  await import(path.replace('.', manifest.name))
}

console.log(
  `pack:check passed (${files.length} files verified, ${importPaths.length} import paths loaded)`,
)
