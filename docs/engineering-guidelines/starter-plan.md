# Vanilla project

A developer can start the API with Node, run the collector with Bun, and read one validated health report from standard output.

| Component | Behavior | Observability | Architecture | Interface |
| --- | --- | --- | --- | --- |
| API | Serve the current health report at `GET /health`. | Log the listening URL to the console and the API log. | May use the shared packages. | Return the TypeSpec `Health` model as JSON. |
| Collector | Print the report on success. Exit with status 1 and empty standard output if collection fails. | Log success or failure to standard error and the collector log. | May use the shared packages. Access the API over HTTP. | Read the origin from `API_URL` and validate the response. |
| Contracts | Reject responses with missing fields, a different status, or an invalid timestamp. | Return validation details to the caller. | Independent of the applications and logging. | Generate OpenAPI 3.1, JSON Schema, and a TypeScript type from the model. |
| Logging | Write each event to the console and to a JSON Lines file. | Each application has its own file in `LOG_DIR`. | Independent of the applications and contracts. | Wrap tslog in a shared logger. |

The [acceptance scenarios](../../test/acceptance/health.feature) cover the public commands and their observable output. The [TypeSpec service](../../packages/contracts/main.tsp) and [emitter settings](../../packages/contracts/tspconfig.yaml) define the HTTP interface. The [dependency rules](../../.dependency-cruiser.mjs) and [component map](../../component.yaml) describe the source boundaries. This starter introduces no service-level target.

The pull-request check runs `bun run check`. Its build generates the contracts and compiles TypeScript with SWC. Its type check uses tsrs. Node and Bun tests cover the library interfaces and the SQLite environment. Cucumber checks both commands together. Dependency-cruiser enforces the import rules, alongside Oxlint, ESLint, Knip, and jscpd. Habit Hooks runs locally.
