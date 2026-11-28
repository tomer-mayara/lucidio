# Hello world starter

Running `bun run start` prints one line and exits successfully.

| Constraint | Starter decision | Check |
| --- | --- | --- |
| Behavior | The [scenario](../../test/acceptance/hello.feature) expects the exact text `hello world` followed by a newline. | `bun run test` runs the greeting through Node, Bun and Cucumber. |
| Observability | Standard output and the exit status report the result. The command has no service-level target. | The [smoke test](../../test/acceptance/hello.test.ts) captures stdout and fails if the process exits with an error. |
| Architecture | The [component map](../../component.yaml) locates the entry point and the `test/` directory. The [import rule](../../.dependency-cruiser.json) keeps tests out of production code. | `bun run boundaries` |
| Interface | The command takes no input and writes plain text. The scenario specifies its output. Structured contracts are outside this example. | Cucumber runs the SWC build and checks its output. |

The pull-request workflow runs `bun run check` to build the starter, run the tests and check the code.
