# supervisor

- Prefer `pnpm` over `npm`.
- Write TypeScript only (ESM, Node >=24); do not add Python.
- Keep every source file at or under 200 lines (`oxlint` enforces `max-lines`).
- Each folder of `src/` is one module. A module never imports `src/cli` or `src/mcp`, and no two modules import each other, directly or through others; `test/module-boundaries.test.ts` checks both. Put a helper that several modules need in `src/lib`.
- Read source code only with ast-grep (`@ast-grep/napi`); never parse it with a regex or a hand-written scanner. For a judgment about a change, add a narrow question to `src/diffcheck/questions.ts` with eval cases instead of a rule that reads code.
- Maintain 100% test coverage across lines, branches, functions, and statements (enforced by Vitest and Codecov).
- This repository is public: never include private repository names, owner names other than `jonathanong` and `jongleberry`, hostnames, emails, or other personal logins anywhere.
- Use `pr-shepherd` for pull requests; do not use `gh pr checks`.

## References

- [docs/library.md](docs/library.md): read before changing what a module's `index.ts` exports; each public function is listed there with its command, and a rename is a breaking change.
- [docs/use-cases.md](docs/use-cases.md): read when designing supervisor features or checking real agent failure modes.
- [evals/AGENTS.md](evals/AGENTS.md): read when adding, changing, running, or recording eval cases.
