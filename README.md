# Lucidio

The TypeScript 6.0.2 entry point in `src/index.ts` prints `hello world`.

```sh
bun install --frozen-lockfile
bun run start
```

Use Bun 1.4.4 and Node.js 26.13.1. With nvm, run `nvm use` from the repository root. To run the compiled program with Node, use `bun run build` followed by `node dist/src/index.js`.

## Run the checks

- `bun run test` builds with SWC and runs the greeting checks in `test/` with Node, Bun and Cucumber.
- `bun run check` runs the tests, tsrs, Oxlint, ESLint, dependency-cruiser, Knip and jscpd. GitHub Actions runs this command on pull requests.
- `bun run habits` runs Habit Hooks locally. With `uv` and `jq` on your path, install it with `uv tool install 'habit-hooks[typescript]==1.3.1'`.

The development dependencies include Ajv 8, `ajv-formats` and `better-sqlite3` for future contract and database work. To generate OpenAPI 3.1 and JSON Schema from a TypeSpec file, pass its path to `bun run generate`.
