# Contributing

1. Fork the repository and create a branch.
2. Run `bun install`. This also sets up the git hooks.
3. Make your change and add tests for it.
4. Run `bun run check`, `bun run typecheck`, `bun test src` and `bun run test:e2e`.
5. Write commit messages in the [Conventional Commits](https://www.conventionalcommits.org) format, like `feat: add a pulls command`.
6. Open a pull request. Every check must pass before it can be merged.

Code style: TypeScript, arrow functions, no comments, and an `index.ts` barrel in every folder. Biome formats and lints everything.
