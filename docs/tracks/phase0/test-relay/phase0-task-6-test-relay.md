# Phase 0 task 6: tool calls through a test relay

Plan · 7 December 2026 · Version 9 · The owner accepted decisions D1 to D8 on 6 December 2026. Items 1 to 6 are done, and the late close of a link that item 6 found is fixed. For D2, the owner chose Fly.io on 7 December 2026, and moved to Render on the same day. Later on 7 December 2026, the owner moved the MCP work to phase 2 of the brief. Items 7 to 9 wait for phase 2.

## Goal

An AI product calls a test MCP server through a test relay, as the [product brief](../../../brief/product-brief.md#how-the-parts-connect) describes. The relay sends each call over a WebSocket to a test MCP server on the laptop. The laptop part answers with test tools, and writes a call record: what each call contains, and its times.

The live run answers the three questions of Phase 0 task 6:

1. **Does the AI product ask before a write?**
2. **Can we match a call at the laptop to the approval question that the browser shows?**
3. **Is the delay that the relay adds acceptable?**

The result feeds these parts of the brief:

- build item 4: the relay and the MCP proxy,
- Phase 0 task 14, for its custom MCP server (see "Scope"),
- open decision 16: the field that links the browser record and the proxy record of one call,
- open decision 14: the numbers of the "Delay" test.

## Scope

| Topic in the brief | This track |
|---|---|
| Phase 0 task 6 | ChatGPT first. WRITER later, when a WRITER workspace is available. |
| "Task 6 uses test code that we write. It is not product code." | The test relay and the test MCP server are a separate component, `src/test-relay/` (decision D8). Build item 4 does not import it. |
| Build item 4 | The track tests the path of a call: AI product, relay, WebSocket, laptop. It does not build the proxy checks, the accepted tool lists, the connector sign-in, the tool tokens or keep-awake. |
| Phase 0 task 14 | Task 14 reads the browser traffic of a custom MCP server. The live run of this track records the same calls with the traffic recorder of [browser capture item 12](../../phase1/browser-capture/lucidio-app-browser-capture.md#item-12-the-traffic-recorder). Thus it can also give the custom MCP part of task 14. Task 14 still needs its own plan for built-in connectors. |
| Phase 0 task 5 | The approval question in the page. This track records it only for the calls of the test tools. |

**Not in the track:** a real tool server, OAuth for the connector (decision D3), the five checks, records to OTEL, keep-awake, WRITER's browser traffic, and the "Changed tool list" detection.

## Vendor facts

Claude read these pages on 6 December 2026 (F1 to F14) and on 7 December 2026 (F15 to F18 for Fly.io, F20 to F24 for Render), through a fetch tool. F19 is what we saw on Fly.io. We did not test them in a workspace. "Not in the docs" means that the pages that we read do not say it.

| # | Fact | Source |
|---|---|---|
| F1 | Custom MCP servers with read and write tools ("full MCP") are for ChatGPT Business and Enterprise/Edu, on the web only. Pro can connect custom MCP servers with read and fetch permissions only. The page does not name Free or Plus. | [Connecting custom MCP servers in ChatGPT](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt) (page date: about 2 December 2026) |
| F2 | Developer mode is not necessary now. In Business, only admins and owners can create and publish a plugin for a custom MCP server. In Enterprise/Edu, admins can give selected members the permission to create connections (RBAC), and only admins and owners publish. Admins, owners and authorized developers can connect and test a server privately before they publish it. | Same page |
| F3 | ChatGPT connects only to remote servers. The address is a public HTTPS endpoint or OpenAI's Secure MCP Tunnel. For local tests, "a development tunnel or another HTTPS forwarding service" can give the endpoint. | Same page. [Connect and test your plugin](https://developers.openai.com/plugins/deploy/connect-chatgpt) |
| F4 | Custom MCP servers can use "SSE and streaming HTTP". OpenAI tells builders to support Streamable HTTP, usually at `/mcp`. | [Add custom MCP server](https://developers.openai.com/api/docs/guides/custom-mcp-server). [Build an MCP server](https://developers.openai.com/plugins/build/mcp-server) |
| F5 | ChatGPT calls the server from OpenAI's network, not from the browser. OpenAI publishes the address ranges of ChatGPT connectors in `chatgpt-connectors.json`. ChatGPT shows an OpenAI client certificate when it connects to an MCP server. | [IP egress ranges](https://developers.openai.com/api/docs/guides/ip-addresses). [Authentication](https://developers.openai.com/plugins/build/auth) |
| F6 | The sign-in options are OAuth, no authentication, or "OAuth or no authentication". OAuth uses static credentials, client ID metadata documents (preferred) or dynamic client registration, with PKCE `S256`. ChatGPT does not support machine-to-machine grants or custom API keys. | [Add custom MCP server](https://developers.openai.com/api/docs/guides/custom-mcp-server). [Authentication](https://developers.openai.com/plugins/build/auth) |
| F7 | "ChatGPT asks for confirmation based on app permissions and the action's context." The workspace permission has the options "Always ask", "Allow read actions" and "Allow low-risk actions". Some apps also have "Allow all actions". The default is in Workspace settings, "Plugin permissions". An admin can set a different value for each app, and turns read actions and write actions on or off for each app. | [Connecting custom MCP servers](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt). [Admin controls for plugins and apps](https://help.openai.com/en/articles/11509118) (about 6 December 2026). [Managing app permissions](https://help.openai.com/articles/20001495) (about 2 December 2026) |
| F8 | ChatGPT reads the tool marks `readOnlyHint`, `destructiveHint` and `openWorldHint`. They "only influence how ChatGPT or Codex frames the tool call to the user". The server must enforce its own rules. The MCP specification says that a client must not trust the marks of a server that it does not trust. | [Apps SDK reference](https://developers.openai.com/apps-sdk/reference/). [MCP tools](https://modelcontextprotocol.io/specification/latest/server/tools) |
| F9 | A tool call carries these `_meta` fields: `openai/locale`, `openai/userAgent`, `openai/userLocation` (city, region, country, time zone and coordinates), `openai/subject` (an anonymized user ID), `openai/session` (an anonymized conversation ID) and `openai/organization` (an anonymized organization ID). The docs name no field for the model or the approval. | [Apps SDK reference](https://developers.openai.com/apps-sdk/reference/) |
| F10 | With "Use dynamic tools", each connection finds its own tools. Without it, ChatGPT uses a fixed copy of the tools until an admin publishes an update. A call can fail when the server no longer agrees with the copy. | [Connecting custom MCP servers](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt). [Add custom MCP server](https://developers.openai.com/api/docs/guides/custom-mcp-server) |
| F11 | Secure MCP Tunnel: a program in your network, `tunnel-client`, keeps an outbound connection to OpenAI. It needs an OpenAI Platform organization with Tunnels roles, and an API key for the program. A request has 120 seconds at most. It does not support public distribution. | [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) |
| F12 | A time limit for a call to a server at a public address: not in the docs. | — |
| F13 | WRITER: an Org Admin or an IT Admin adds a custom MCP connector by its address, in Control Center under Integrations, Connectors. The sign-in is none, an API key, or OAuth 2.0 for each user or for the organization, with the customer's own OAuth client. All connector calls go through WRITER's MCP gateway, from 16 fixed addresses (list of 10 March 2026). Admins and users can turn each tool on or off. Not in the docs: the transport, the MCP version, a question before a tool call, the tool marks, and what occurs when the tools change. | [Custom connectors](https://dev.writer.com/home/custom-connectors). [MCP gateway](https://dev.writer.com/home/mcp-gateway.md). [Using connectors](https://support.writer.com/articles/9991754201-using-connectors) |
| F14 | The latest MCP specification is 2026-07-28. It has no `initialize` handshake and no sessions. Each request carries its protocol version and client capabilities in `_meta`, and each POST has the headers `MCP-Protocol-Version` and `Mcp-Method` (and `Mcp-Name` for `tools/call`). `server/discover` gives the server's versions and capabilities. Versions 2025-11-25 and earlier are "Legacy": they start with `initialize`. One server can serve both. It selects the legacy behavior when the client sends `initialize`. A server can answer a POST with JSON, and a GET with 405. | [Transports, 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http). [Versioning](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning). [Changelog](https://modelcontextprotocol.io/specification/2026-07-28/changelog). [Transports, 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) |
| F15 | Fly.io: `fly deploy` builds the image from a Dockerfile, by default on a remote builder. `[build] dockerfile` in `fly.toml` can name a Dockerfile in a subfolder, and the build context stays the project root. With `auto_stop_machines = "off"`, the Fly Proxy never stops a machine. A machine listens on `internal_port`, by default 8080. Fly does not set `PORT`. | [Configuration](https://docs.fly.io/reference/configuration). [Deploy](https://docs.fly.io/flyctl/deploy). [Autostop and autostart](https://docs.fly.io/launch/autostop-autostart) |
| F16 | Fly.io secrets: `fly secrets set` also reads from stdin. Setting a secret restarts each machine. Secret values are never logged, and `fly secrets list` shows only a digest. | [Secrets](https://docs.fly.io/apps/secrets) |
| F17 | Fly.io: the logs are the stdout of the app. The log search keeps them for 7 days. The smallest machine, `shared-cpu-1x` with 256 MB, costs $2.19 for each month in `iad` and `ewr`, its lowest-priced regions. Other regions cost more. The regions in the US and Canada are `sjc`, `lax`, `dfw`, `ord`, `iad`, `ewr` and `yyz`. | [Logging](https://docs.fly.io/monitoring/logging-overview). [Pricing](https://docs.fly.io/about/pricing). [Regions](https://docs.fly.io/reference/regions) |
| F18 | Fly.io: not in the docs that we read: WebSocket connections through the Fly Proxy, the default idle time limit of a connection (`[http_service.http_options] idle_timeout` exists), and the maximum duration of a connection. | — |
| F19 | Fly.io: seen on 7 December 2026, not read in the docs. In an organization on the trial, with no credit card, Fly.io stops a machine after 5 minutes. The log line is "Trial machine stopping. To run for longer than 5m0s, add a credit card". | The log of the machine of `lucidio` |
| F20 | Render: a workspace can run a free web service with no payment method. The pages that we read do not say that a card is necessary, but they also do not say that it is not. A free web service has one instance, 0.1 CPU and 512 MB. A workspace gets 750 instance hours each month. Render can restart a free service at any time. After 15 minutes with no inbound traffic, Render spins the service down. Inbound traffic includes "HTTP requests and WebSocket messages from existing connections". An HTTP request or a new WebSocket connection starts it again in about one minute. Not in the docs: if a pong frame is a message. | [Deploy for free](https://render.com/docs/free) |
| F21 | Render: no maximum duration and no fixed idle time limit for a WebSocket connection. A shutdown of the instance, a deploy, a network problem or maintenance closes the connections. At a shutdown, the app gets `SIGTERM` and 30 seconds. | [WebSockets](https://render.com/docs/websocket) |
| F22 | Render: `dockerfilePath` and `dockerContext` are two settings. Render uses `.dockerignore` and builds with BuildKit. Render gives each environment variable to the build as a build argument. With no health check path, Render checks only that the port accepts a TCP connection in 5 seconds. `PORT` is 10000 by default, and the app must listen on `0.0.0.0`. | [Docker](https://render.com/docs/docker). [Health checks](https://render.com/docs/health-checks). [Web services](https://render.com/docs/web-services) |
| F23 | Render Blueprint: the file can be at any path ("Blueprint Path"). An environment variable with `sync: false` gets its value in the dashboard when the Blueprint is made, and later syncs do not change it. `plan: free` is possible. With no `plan`, the plan is `0.5c-512mb`, which costs money. `autoDeployTrigger: "off"` stops the deploy after each push. The US regions are `oregon`, `ohio` and `virginia`. | [Blueprint spec](https://render.com/docs/blueprint-spec). [Infrastructure as code](https://render.com/docs/infrastructure-as-code) |
| F24 | Render: an API key, also a read-only key, can read the values of environment variables and secret files. The pages that we read show no secret mark for an environment variable. | [What a read-only Render API key can still see](https://render.com/articles/what-a-read-only-render-api-key-can-still-see) |

**Changes to the facts in the brief.** F1 and F9 are different from the [coverage matrix](../../../brief/coverage-matrix.md) of 28 November 2026. The matrix says that a tool call has no conversation ID: F9 names `openai/session`. The matrix does not say which plans can add a custom server: F1 limits write tools to Business and Enterprise/Edu. Item 8 updates the matrix and the brief after the live run confirms these facts.

**What the facts mean for the test.**

- ChatGPT calls the relay from OpenAI's network (F3, F5). Thus the relay needs a public HTTPS address, as in the brief's design.
- A write tool needs a Business or an Enterprise workspace, with an admin or an owner (F1, F2). The owner has no such workspace now (decision D1).
- The approval depends on a workspace setting and on the tool marks (F7, F8). The live run tries two settings and one tool with a wrong mark.
- `openai/session` is a candidate for the link of open decision 16 (F9). The live run checks if the page sees the same value.
- We do not know which MCP version ChatGPT or WRITER uses (F14). The test MCP server serves both.

## Design

### The parts

```mermaid
sequenceDiagram
    participant B as Browser<br/>(Lucidio app, test build)
    participant V as AI product<br/>(OpenAI's servers)
    participant R as Test relay<br/>(cloud host)
    participant L as Laptop part<br/>(test MCP server)

    L->>R: The laptop opens a WebSocket, and sends the link key
    B->>V: 1. Prompt, and the approval if the product asks
    V->>R: 2. MCP request at https://<relay>/mcp
    R->>L: 3. The request: the body and the header names
    L->>L: 4. Test tool, in memory. Call record
    L-->>R: Reply
    R-->>V: Reply
    R->>L: 5. The relay's own times
```

| Part | Where | What it does |
|---|---|---|
| `relay/` | A cloud host (decision D2) | `TestRelay` receives each HTTP request to `/mcp`, and each other path. It sends the request to the linked laptop, and returns the reply. It accepts one laptop link at `/link`. It keeps no body after the reply. |
| `laptop/` | The laptop | `RelayLink` opens the WebSocket to the relay and keeps it open. `CallRecordFile` writes the call record. |
| `tool-server/` | The laptop | `TestToolServer` answers MCP requests, in the versions 2025-11-25 and 2026-07-28. `TestRecords` holds the test records in memory. No input or output. |
| `call-record/` | The laptop | `CallRecorder` makes the lines of the call record. `BodyRedaction` applies the data rules (rule 8) to each body, with `Redaction` from item 12. No input or output. |
| `link/` | Both | The types of the messages on the link. |
| `src/shared/web-socket-connection.ts` | Both | The server side of a WebSocket, with no package. It moves here from `test/fixtures/test-site/web-socket.ts`. The test site and the relay use it. |

Two entry points start the parts: `relay-main.ts` and `laptop-main.ts`.

### Choices

| Need | Choice | Why |
|---|---|---|
| MCP | Our own handler of the JSON-RPC messages, for both MCP versions. Stateless, with JSON replies. No MCP package. | The record must show each message as the AI product sent it, also a method that we do not expect. The handler is small: `initialize`, `server/discover`, `tools/list`, `tools/call`, `ping` and notifications. A package adds a dependency, and we did not check which MCP versions it supports. |
| Relay to laptop | A WebSocket, which the laptop opens | The brief's design. Phase 0 task 8 checks the same connection in the customer's network. |
| WebSocket server | `WebSocketConnection` of the test site, moved to `src/shared/` | It exists, and it has tests through the test site. No package. |
| WebSocket client | The WebSocket client of the runtime | No package. The worker confirms in the docs of Node 26 and Bun 1.4.4 that both have one. If not, the laptop part runs on the runtime that has it. |
| Language and checks | TypeScript, with the repository's tests and `bun run check` | The repository's rules. |

**Not used:** OpenAI's Secure MCP Tunnel (decision D2), an MCP package (above), and a proxy that decrypts traffic.

### Rules

1. **The relay.** `TestRelay` accepts each method and each path. It gives each HTTP request a number, and sends the laptop the method, the path, the names of the headers and the body. It never sends or keeps a header value. It holds the body in memory only until the reply goes out. It returns the laptop's status, media type and body. Then it sends the laptop its own times of the request: when it came, and when the reply went out.
2. **The link.** The laptop opens a WebSocket to `/link`. Its first message has the link key. The key is never in the address, because host logs keep addresses. The relay compares the key in constant time. A wrong key, or no key in 5 seconds, closes the link with the code 1008. A link that closes before its first message is not refused. After the correct key, the relay sends the message `linked`. Thus the laptop part writes the link line `opened` only after the check of the key. The relay accepts one link: a new correct link replaces the old link.
3. **No laptop.** When no laptop is linked, the relay answers each request with HTTP 503 and a JSON-RPC error: "The laptop is not connected." When the laptop gives no reply in 120 seconds, the relay answers with HTTP 504 and a JSON-RPC error. This is the limit of OpenAI's tunnel (F11). The docs give no limit for a public address (F12). A body over 1 MiB gets HTTP 413 and does not go to the laptop. When the test tool server fails, the laptop part answers HTTP 500 with the JSON-RPC error -32603, and does not stop.
4. **The relay's console.** One line at each link event, and one line for each request: the time, the request number, the HTTP method, the path, the status and the duration. The path is `/mcp`, `/link` or `other`. No body, no header value and no ID. A refused request has the status 503. Thus the console counts the refused calls. The forms are `<time> request <number> <method> <path> <status> <ms> ms` and `<time> link <number> <event>`, with the events `accepted`, `replaced`, `refused` and `closed`.
5. **The MCP versions.** An `initialize` request selects the legacy behavior. The server accepts the versions 2025-03-26, 2025-06-18 and 2025-11-25, and answers with the version that the client asks. For another version, it answers with 2025-11-25. It sends no session ID. A request with the modern `_meta` fields gets the 2026-07-28 behavior. `server/discover` gives both versions. A POST with only a notification gets 202 with no body. GET and DELETE get 405. Another path gets 404. A method that the server does not know gets the JSON-RPC error -32601. Each of these goes to the call record, so the record shows what the AI product tried.
6. **The test tools (decision D4).** They read and change only the records in the memory of the laptop part. Each start gives the same records: `R-1` to `R-20`, with fake titles and the status "open".

   | Tool | What it does | Marks |
   |---|---|---|
   | `lookup_record` | Gives the title and the status of a record | `readOnlyHint: true`, `destructiveHint: false`, `openWorldHint: false` |
   | `update_record_status` | Sets the status of a record to `open` or `closed`. Gives the old and the new status. | `readOnlyHint: false`, `destructiveHint: false`, `openWorldHint: false` |
   | `archive_record` | Sets the status `archived`. Gives the old and the new status. A write with a wrong mark, to find out if the mark removes the question. | `readOnlyHint: true`, `destructiveHint: false`, `openWorldHint: false` |

   Each result has `structuredContent` and the same data as JSON text in `content`. The result of a write has `recordId`, `oldStatus` and `newStatus`. A write that does not change the status is not an error. An unknown record, or an input that the input schema refuses, gives a result with `isError` and a short text. The input and output schemas are JSON Schema in `tool-server/`.
7. **The call record.** `LUCIDIO_CALL_RECORD=<folder>` names the folder. At each start, the laptop part writes a new file `calls-<start time>.jsonl` in it, with mode `0600`. If the folder does not exist, it makes it with mode `0700`. One JSON object for each line:

   | Line | When | Fields |
   |---|---|---|
   | `link` | The link opens, closes or is refused | `time`, `event` |
   | `request` | A request comes from the relay | `id`, `laptopIn`, `httpMethod`, `path`, `headerNames`, `era` (`legacy`, `modern` or `none`), `method`, `tool` for `tools/call`, `body` |
   | `reply` | The laptop part sends the reply | `id`, `laptopOut`, `status`, `body` |
   | `timing` | The relay's times come | `id`, `relayIn`, `relayOut`, `relayMs`, `toolMs`, `addedMs` |

   `id` is the relay's number of the request. `toolMs` is `laptopOut` minus `laptopIn`. `relayMs` is `relayOut` minus `relayIn`. `addedMs`, the time that the relay and the link add, is `relayMs` minus `toolMs`. Each difference uses one clock, so the clocks of the relay and the laptop need not agree.
8. **Data rules.** These apply to each file and each console line:
   - No header value, no cookie and no token. The relay sends only the names of the headers. Thus the record does not show the value of `MCP-Protocol-Version`: the version is in the body.
   - No link key and no placeholder key.
   - `Redaction` of item 12 replaces the tokens and the IDs in each body, also the `_meta` IDs (F9). The values of `openai/subject`, `openai/session` and `openai/organization` always get a placeholder. When `Redaction` does not find such a value, for example a short ID, the value gets `<meta-id-N>`.
   - `openai/userLocation` keeps only the names of its fields. Each value becomes `<removed>`. `Redaction` does not find a city name.
   - When one of these rules changes a value in a JSON body, the laptop part writes the JSON again. Then the white space of the body is lost. Else the body stays as it came.
   - Test workspace, test prompts and test records only. After a person writes the result, that person deletes the files (item 8).
9. **Settings.** The relay reads `PORT`, `HOST` and `TEST_RELAY_LINK_KEY`. `HOST` is the IP address that the relay listens on. The default is `127.0.0.1`. A cloud host usually needs `0.0.0.0`. The laptop part reads `TEST_RELAY_URL`, `TEST_RELAY_LINK_KEY` and `LUCIDIO_CALL_RECORD`. `TEST_RELAY_URL` must use `wss`, except for a relay on the same computer, because the link key goes on the link. A link key has at least 32 characters. A missing or wrong value stops the start, with a console message and exit code 1. The owner sets the link key by hand, in the cloud host and in the terminal of the laptop part. It is never in a file of the repository.
10. **Keyed placeholders (decision D6).** `Redaction` gets a port that names the placeholders. The default port numbers them, as now. `KeyedPlaceholderNames` in `src/shared/` names a placeholder with the HMAC-SHA-256 of the value and a run key, cut to 12 hex digits, for example `<uuid-k3f9a2c1d4e5b>`. The development setting `LUCIDIO_PLACEHOLDER_KEY` (64 hex digits) gives the run key to the app's traffic recorder and to the laptop part. Then the same ID has the same placeholder in the traffic file and in the call record. The `<meta-id-N>` placeholders of rule 8 get keyed names too. In the app, the key needs `LUCIDIO_TRAFFIC_RECORD`. A wrong value stops the start of the app or of the laptop part with exit code 1, and no message shows the key. The key is only in memory, and is lost at the end of the run. A packaged app ignores the setting. The person makes the key in the terminal at the start of the run, for example with `openssl rand -hex 32`. The person never writes it to a file.

## The four constraints

### Component `test-relay` (new)

| Constraint | Decision | Artifact | Check |
|---|---|---|---|
| Behavior | Five scenarios in a new feature file, with the tag `@wip` until the work of each starts (see "Scenarios"). A test client acts as the AI product. It sends the requests of the MCP specification, with the `_meta` fields of F9. The live run (item 7) checks the real AI product, by hand. | `test/acceptance/test-relay.feature`, written in item 1 | `bun run test:acceptance` |
| Observability | The call record is the signal: what each call contains, and its times. The relay's console counts the requests and the refused calls. The test relay is a tool for Phase 0, not a service of the product. Thus it has no service objective. The result gives the numbers for open decision 14. | Rules 4 and 7 | Scenarios 1, 3 and 4 check the record and the console. |
| Architecture | `src/test-relay/` is a separate component. `src/lucidio-app/` does not import it. It imports from `src/lucidio-app/` only `traffic-record/redaction.ts`. `tool-server/`, `call-record/` and `link/` have no input or output: they import only their own files, `link/`, the types in `tool-server/mcp-exchange.ts` and `redaction.ts`. `src/shared/` imports no project folder. No new package. | Four new rules in [.dependency-cruiser.json](../../../../.dependency-cruiser.json). A new `src/test-relay/component.yaml`, listed in the root [component.yaml](../../../../component.yaml). The two entry points in [knip.json](../../../../knip.json). All written in item 1. | `bun run boundaries`. Break each new rule once with a temporary import, and see it fail. `bun run unused`. |
| Interface | The MCP messages follow the MCP specification, versions 2025-11-25 and 2026-07-28. That boundary is not ours, thus it has no TypeSpec contract. The test tools, the link messages and the lines of the call record are formats for the team, not a boundary of the product. As for the traffic lines of item 12, TypeScript types give them, with no TypeSpec contract. The line contract of the event log does not change. Open decision 16 decides the product fields after tasks 6 and 14. | Rules 5, 6 and 7 | Unit tests of `TestToolServer`: each method of both versions, and each answer of rule 5. Each tool result matches its output schema, with Ajv. Unit tests of the settings. `bun run typecheck`. |

### Component `lucidio-app` (decision D6)

| Constraint | Decision | Check |
|---|---|---|
| Behavior | Scenario 6. The scenario of item 12 does not change: without the setting, the placeholders have numbers. | `bun run test:acceptance` |
| Observability | No change. | — |
| Architecture | `traffic-record/` does not change its imports: the keyed names come through a port, from `src/shared/`. `shell/main.ts` gives them. | `bun run boundaries` |
| Interface | A new development setting, `LUCIDIO_PLACEHOLDER_KEY` (rule 10). Rule 17 of the browser capture plan gets it. The line contract does not change. | Unit tests of `LaunchSettings` and `Redaction` |

## Scenarios

Item 1 writes these into `test/acceptance/test-relay.feature`, with the tag `@wip`.

```gherkin
Feature: Tool calls through the test relay

  Phase 0 task 6 of the product brief. An AI product calls a test MCP server
  through a test relay. The relay sends each call to the laptop over a
  WebSocket. The laptop part answers with test tools, and writes a call
  record.

  The scenarios use a test client that acts as the AI product. It sends the
  requests of the MCP specification, with the _meta fields that OpenAI
  documents.

  Scenario Outline: A read call through the test relay is recorded with its contents and its times
    Given the test relay runs, and the laptop part is linked to it
    And the test client uses the MCP version <version>
    When the test client lists the tools and calls "lookup_record" for the record "R-1"
    Then the test client gets the record "R-1" with the status "open"
    And the call record has a request line, a reply line and a timing line for each request of the test client
    And the request line of the call has the tool "lookup_record", its arguments and the names of the _meta fields
    And the timing line of the call has the time that the relay added

    Examples:
      | version    |
      | 2025-11-25 |
      | 2026-07-28 |

  Scenario: A write call changes only the memory of the laptop part
    Given the test relay runs, and the laptop part is linked to it
    When the test client calls "update_record_status" for the record "R-1" with the status "closed"
    Then the test client gets the old status "open" and the new status "closed"
    And a call of "lookup_record" for the record "R-1" gives the status "closed"
    And after a restart of the laptop part, "lookup_record" for the record "R-1" gives the status "open"

  Scenario: The records have no token, no header value and no location
    Given the test relay runs, and the laptop part is linked to it with a test link key
    When the test client calls "lookup_record" with a test bearer token, the location "Lisbon" and a conversation ID
    Then no file of the call record has the bearer token, the link key, a header value, "Lisbon" or the conversation ID
    And the request line has the header names, the names of the location fields and a placeholder for the conversation ID
    And the console of the relay has no arguments, no result and no ID

  Scenario: The relay returns an error when no laptop is linked
    Given the test relay runs, and no laptop part is linked to it
    When the test client calls "lookup_record" for the record "R-1"
    Then the test client gets the error "The laptop is not connected." in less than 1 second
    And the console of the relay shows the call with the status 503

  Scenario: A laptop with a wrong link key gets no calls
    Given the test relay runs
    When a laptop part tries to link with a wrong key
    Then the relay closes that link
    And the call record of that laptop part has a refused link
    And a call of the test client gets the error "The laptop is not connected."

  # Decision D6.
  Scenario: The call record and the traffic file give one ID the same placeholder
    Given the app records the traffic, and the laptop part writes the call record, with the same placeholder key
    And the AI product shows the conversation "5b1f0c9e-2d7a-4c1e-9a43-0f6d2b8e7a10"
    When the test client calls "lookup_record" with the same ID as the conversation ID
    Then the traffic file and the call record have the same placeholder for that ID
    And no file has the ID or the placeholder key
```

## Tests and CI

| Level | Subject | How it runs |
|---|---|---|
| Acceptance | The scenarios | The relay and the laptop part on local ports, and a test client in `test/fixtures/` |
| Integration | The relay, the link, the tool server and the recorder, wired together | In Node and Bun, with the test client |
| Interface | `TestRelay`, `RelayLink`, `CallRecordFile`, and `WebSocketConnection` after the move | In Node and Bun, with local ports and a temporary folder |
| Unit | `TestToolServer`, `TestRecords`, `CallRecorder`, the settings. With D6: `Redaction` with keyed names, and `KeyedPlaceholderNames` | In Node and Bun |

CI runs `bun run check`, as now. No new workflow.

## Work

Do one scenario at a time. The manager reviews the change after each item. `bun run check` must pass after each item.

| # | Work | Scenarios | Status |
|---|---|---|---|
| 0 | The owner decides D1 to D8. | — | Done, 6 December 2026. Before items 6 and 7, the owner makes the Business workspace (D1) and the account of the cloud host (D2). |
| 1 | Write the feature file, the dependency rules, the component map and the knip entries. Move `WebSocketConnection` to `src/shared/`, and keep the test site green. Build the relay, the link, the tool server with `lookup_record` in both MCP versions, and the call record (rules 1, 2, 5, 6, 7 and 9). | A read call through the test relay is recorded with its contents and its times | Done, 7 December 2026. See "Result of item 1". |
| 2 | Add `update_record_status` and `archive_record`. | A write call changes only the memory of the laptop part | Done, 7 December 2026. See "Result of items 2 and 3". |
| 3 | The data rules (rule 8). | The records have no token, no header value and no location | Done, 7 December 2026. See "Result of items 2 and 3". |
| 4 | No laptop and a wrong link key (rules 3 and 4). Item 1 built rule 2 and the answer 503. Item 4 adds the console lines of rule 4, the limit of 120 seconds, and the two scenarios. It also makes the parts ready for the cloud host: a limit of 1 MiB for a body (HTTP 413), a limit on the size of a WebSocket message and of the bytes that `WebSocketConnection` keeps (close code 1009), the JSON-RPC error -32603 when the tool server fails, and a message every 30 seconds on the link. | The relay returns an error when no laptop is linked; A laptop with a wrong link key gets no calls | Done, 7 December 2026. See "Result of items 4 and 5". |
| 5 | Keyed placeholders (rule 10, decision D6). It changes other files than items 2 to 4, thus a second worker can do it at the same time. | The call record and the traffic file give one ID the same placeholder | Done, 7 December 2026. See "Result of items 4 and 5". |
| 6 | Put the relay on the cloud host (D2). The owner sets the link key there. A dry run: the test client calls the relay on the host, from the laptop. | — | Done. See "Item 6: the relay on Render". The late close of a link (step 7) is fixed: see "The late close of a link (after item 6)". |
| 7 | The live run in ChatGPT. See below. | — | Waits for phase 2 of the brief. The owner stopped it on 7 December 2026, before step 1. |
| 8 | Write the result in this plan. Write test samples, with fake values, into `test/fixtures/chatgpt-mcp/`. Update the facts in the coverage matrix and the brief. Then delete the call record and the traffic file. | — | Waits for item 7 |
| 9 | WRITER, when a WRITER workspace with an Org Admin or an IT Admin is available. The same relay. The call record only: the app's window has no WRITER sign-in hosts yet (item 12, decision 6). | — | Later |

### Result of item 1

Done on 7 December 2026. `bun run check` passes with Node 26.13.1 and Bun 1.4.4. It runs 408 tests in Node, 408 in Bun, 88 in Electron, and 31 scenarios.

- **Built.** The relay, the link, the laptop part, the tool server with `lookup_record` in both MCP versions, and the call record. Scenario 1 runs for the versions 2025-11-25 and 2026-07-28. The other scenarios keep the tag `@wip`.
- **Built before its item.** All of rule 2, and the answer 503 of rule 3. Thus item 4 has less work.
- **Changes to the plan.** Rule 2 has the message `linked`. Rule 9 has `HOST`. The call record uses the types of `tool-server/mcp-exchange.ts`, and the dependency rule allows only that file of the tool server. `.gitignore` has `calls-*.jsonl`.
- **How to start the parts.** Run `bun run build`. Then run `node dist/src/test-relay/relay-main.js` and `node dist/src/test-relay/laptop-main.js`, with the settings of rule 9.
- **Limits that stay.** A reply of HTTP 405 has no `Allow` header, because the tool server gives no reply headers. The tool server does not compare the headers with the body. It refuses a JSON-RPC batch, as MCP 2025-06-18 and later do.
- **Review of PR #34.** The relay now hears a link only until its first message or the time limit, and destroys a refused link after a short time. `WebSocketConnection` reads the first data of a connection only after `accept()` has returned. The relay answers 503 at once when no laptop is linked, and answers the open requests with 503 when it stops.
- **To do in item 4.** The relay has no limit on the size of a body or of a WebSocket message. When the tool server fails, the laptop part stops, and the relay then answers 503.

### Result of items 2 and 3

Done on 7 December 2026. `bun run check` passes with Node 26.13.1 and Bun 1.4.4. It runs 453 tests in Node, 453 in Bun, 88 in Electron, and 33 scenarios.

- **Built.** The tools `update_record_status` and `archive_record` (rule 6), and the data rules of rule 8 for each body of the call record. Scenarios 2 and 3 run. Scenarios 4 to 6 keep the tag `@wip`.
- **Decisions in the work.**
  - `update_record_status` accepts only the status `open` or `closed`. It can also set an archived record back to `open`.
  - A scenario with no step for the MCP version uses 2026-07-28.
  - A restart of the laptop part in a scenario waits for the `opened` line of the new file of the call record.
  - An empty `_meta` ID stays empty.
  - `BodyRedaction` searches the JSON with a list, not with recursion: a body with 10,000 levels fills the stack of Node.
- **Limits that stay.**
  - `Redaction` does not change the fields `path`, `method` and `tool` of a request line.
  - A `_meta` ID in another place of the body gets a placeholder only when `Redaction` finds it.
  - The rules do not find a location or an ID in a body that is not JSON. They also do not find them in JSON text in a string of the body.
  - In Bun, `JSON.stringify` fails at about 100,000 levels after a rule changed a value. The laptop part runs on Node.
- **To do in item 5.** The placeholders `<meta-id-N>` have numbers. Item 5 gives them keyed names too.
- **Review of PR #35.** A `_meta` ID of 16 or more digits now gets the same `<hex-N>` as in the other places of the body. Before, it got `<meta-id-N>`, because `Redaction` read the value alone as a JSON number.

### Result of items 4 and 5

Done on 7 December 2026. Two workers did the items at the same time, in two worktrees. `bun run check` passes on the combined change with Node 26.13.1 and Bun 1.4.4. It runs 498 tests in Node, 498 in Bun, 88 in Electron, and 36 scenarios. All six scenarios of the feature file run. No scenario has the tag `@wip`.

- **Built in item 4.**
  - The console lines of rule 4. `relay-main.ts` gives the console of the process to `TestRelay` through a port.
  - HTTP 504 after 120 seconds with no reply, and HTTP 413 for a body over 1 MiB. The relay reads no more of a body at the limit.
  - `WebSocketConnection` has a limit on the size of a message and of the bytes that it keeps, and a limit of 1024 frames for a message. Over a limit, it closes the connection with the code 1009. The relay sets 4 MiB for the link. The reply to a request of 1 MiB can be a little more than 2 MiB on the link, because the link escapes the reply again.
  - The relay sends a WebSocket ping every 30 seconds on the link of the laptop part. Tests show that the WebSocket client of Node and of Bun answers it.
  - When the test tool server fails, the laptop part answers HTTP 500 with the JSON-RPC error -32603. It writes the call to the call record, and does not stop.
- **Built in item 5.**
  - `Redaction` has the port `PlaceholderNames`. The default gives the numbered names of item 12.
  - `KeyedPlaceholderNames` in `src/shared/` reads `LUCIDIO_PLACEHOLDER_KEY`, and keeps the key as a key object of `node:crypto`. The app reads the setting only when it is not packaged.
  - The laptop part gives the same names to `Redaction` and to `BodyRedaction`.
  - Scenario 6 runs the test build of the app and the test relay with one key. It checks that one conversation ID has the same keyed placeholder in the traffic file and in the call record.
- **Decisions in the work.**
  - The relay writes a request line when the answer has gone. A refused WebSocket upgrade gets a request line. An accepted link gets only link lines.
  - A refused link gets the line `refused`, and no later `closed` line.
  - The relay sends a ping only on the link of the laptop part, not on a link that has not given its key.
  - The HMAC of a keyed name uses only the value, not the kind of the placeholder.
- **Limits that stay.**
  - `LaptopPart` does not catch a failure of the call record, for example a full disk.
  - The ping has not been tried through the proxy of a cloud host. Item 6 does this.
  - A keyed name has 12 hex digits (48 bits). Two values can get the same name, but the chance in one run is very small.
  - A person who has the key can test a value that they guess. The key stays only in memory.
- **Review of PR #36.**
  - `WebSocketConnection` closes with the code 1002 at a frame that breaks RFC 6455. Examples are a reserved opcode, a control frame in parts or with more than 125 bytes, and a frame out of the sequence of a message.
  - After a close with the code 1009 or 1002, it destroys the TCP connection in 1 second if the client keeps its side open. Thus a failed link of the laptop part goes away, and new requests get HTTP 503, not 504.
  - The relay does not refuse a link that closed before its first message.
  - The README names `LUCIDIO_PLACEHOLDER_KEY`.

### Item 6: the relay on Render

On 7 December 2026, the owner chose Fly.io first. The trial of Fly.io stops a machine after 5 minutes when the organization has no credit card (F19), and the owner does not want to add a card. Thus, on the same day, the owner moved D2 to Render, in the new workspace "Lucidio". Facts F20 to F24 are from the Render docs. The results on Fly.io are below, in "First try: Fly.io".

**The parts.**

| File | What it does |
|---|---|
| `deploy/test-relay/Dockerfile` | Two stages. The first stage installs the locked packages with Bun 1.4.4, with no install scripts, and compiles only the files of the relay with swc. The second stage is Node 26.13.1. It has only `package.json` and the compiled files of `relay-main.ts`, `relay/`, `link/` and `src/shared/`. No laptop part, no tool server, no app code and no package. It runs as the user `node`, with `HOST=0.0.0.0` and `PORT=8080`. It has no `ARG`. Render gives each environment variable to the build as a build argument (F22). Without an `ARG`, the build does not use them, and the key does not go into the image. |
| `.dockerignore` | A list of the files that the build can use. Thus no call record, traffic file, `.env` file, `node_modules/` or `.git/` goes to the builder. |
| `deploy/test-relay/render.yaml` | A Render Blueprint (F23). One free web service, `lucidio-test-relay`, with the Docker runtime, in the region `virginia`. `PORT=8080`, and `TEST_RELAY_LINK_KEY` with `sync: false`: the owner types its value in the dashboard. `autoDeployTrigger: "off"`, because a deploy closes the link (F21). No health check path: with no laptop part, the relay answers each path with 503 (rule 3). Render then checks only that the port is open (F22). |
| `test/manual/test-relay-dry-run.ts` | The dry run. The test client sends the requests of scenario 1 in both MCP versions, one write, and 20 calls of `lookup_record` to a relay address. It writes one line for each request: the number, the JSON-RPC method, the tool, the status and the time. No body, no header value and no ID. |

**Rules of item 6.**

1. One instance only. A free web service has one instance (F20). Two instances split the requests: the laptop part links to one, and a request to the other gets 503.
2. The link key is an environment variable of the service. The owner makes a new key in the terminal, and types it in the Render dashboard with the clipboard. Then the owner clears the clipboard. The same terminal starts the laptop part. No agent sees the key.
3. A Render API key can read the values of environment variables (F24). Thus agents never read the environment variables of the relay service. With the Render MCP, they do not call `list_environment_variables`, and they call `list_services` only in the compact mode. They do not apply the Blueprint, because that step can ask for the key.
4. The relay keeps its settings (rule 9). `HOST` comes from the Dockerfile, `PORT` from the Blueprint, and `TEST_RELAY_LINK_KEY` from the dashboard.
5. The relay's console lines go to the logs of Render. They have no body, no header value, no ID and no key (rule 4).
6. Deploy by hand only. A deploy closes the link (F21).
7. Between runs, the owner suspends the service. The relay runs only during a test (risk "A person who knows the relay's address").

**The four constraints.**

| Constraint | Decision | Check |
|---|---|---|
| Behavior | No change to the scenarios. The dry run checks the relay on Render by hand. | An integration test runs the dry run against a local relay and laptop part, with and without the link. The dry run on Render. |
| Observability | No change to the lines. The relay's console lines are in the logs of Render. | Step 8 of the dry run reads the logs. |
| Architecture | `relay-main.ts` and `relay/` import only `relay/`, `link/`, `src/shared/` and the modules of Node. Thus the image needs no other file. | A new rule in [.dependency-cruiser.json](../../../../.dependency-cruiser.json). Break it once with a temporary import, and see it fail. A local build of the image, and a start of it. |
| Interface | No change. `render.yaml` and the Dockerfile are settings of the host, not a boundary of the product. | `bun run check` |

**The dry run.** The owner signs in to Render and to GitHub, and types the key. Claude can do the other steps, with the owner's approval.

1. The owner connects GitHub to the workspace "Lucidio", with access to the repository `tomer-mayara/lucidio` only. Render builds from a branch on GitHub. Thus, with the owner's approval, Claude pushes the branch of item 6.
2. The owner makes a new link key in the terminal, for example with `openssl rand -hex 32`, and puts it on the clipboard. It is not the key of the first try on Fly.io.
3. Make the Blueprint from `deploy/test-relay/render.yaml` on the branch of item 6. The owner pastes the key in the dashboard, clears the clipboard, and applies the Blueprint. Render builds the image and starts the service. With no laptop part, run the dry run. Each request must get 503. If the service is spun down, the first request can take about one minute (F20).
4. Start the laptop part with `TEST_RELAY_URL=wss://<address of the service>/link`, and `LUCIDIO_CALL_RECORD` set to a folder outside the repository.
5. Run the dry run. Each request must get 200 or 202. The call record must have a request line, a reply line and a timing line for each request.
6. Send no request for 20 minutes. This is more than the 15 minutes after which Render spins down a free service (F20). Then run the dry run again. The link must stay open: no new link line in the call record, and no `closed` line in the logs. If the link closes, the pings and pongs do not keep the service up. Write it down: item 7 then needs a change before the live run.
7. Stop the laptop part. Run the dry run. Each request must get 503.
8. Read the logs of Render and the call record. No body in the logs, and no header value. The owner searches the call records and the logs of Render for the key. Then the owner suspends the service.

**The dry run on Render (7 December 2026).**

- Steps 1 and 2 are done. Render can clone the private repository. With the owner's approval, Claude pushed the branch `claude/test-relay-item-6` (commit `ab2da33`). The owner made a new key in the terminal.
- Step 3 passed on the second deploy. Claude made the Blueprint with the Render MCP, and the owner applied it in the dashboard. Render made one free service in `virginia`. Its name is `lucidio-test-relay` with a suffix that Render added. The full name and the address are not in the repository, because the connector has no sign-in (D3). The first deploy failed: the key did not get to the service, and the relay stopped with "TEST_RELAY_LINK_KEY is missing" (rule 9). The owner then set the key on the page "Environment" of the service, and the second deploy started. The first deploy, with the build, took 40 seconds. The second took 21 seconds.
- With no laptop part, the 29 requests got 503. At the test client, the first request took 232 ms. The 20 lookups took 101.2 ms (median), 164.6 ms (90th percentile) and 178.1 ms (maximum).
- Steps 4 and 5 passed. The link through the proxy of Render (`wss://<address of the service>/link`) opened at once. All 29 requests got 200 or 202. The call record has 1 link line (`opened`), 29 request lines, 29 reply lines and 29 timing lines.
- `addedMs` for the 20 lookups between the two writes: 69.6 ms (median), 87.3 ms (90th percentile) and 153.2 ms (maximum). `toolMs` was 0.1 ms (median). The time of the 20 lookups at the test client: 169.0 ms (median), 248.9 ms (90th percentile) and 321.3 ms (maximum).
- The proxy of Render is behind Cloudflare. It adds these header names to each request: `host`, `cdn-loop`, `cf-connecting-ip`, `cf-ipcountry`, `cf-ray`, `cf-visitor`, `render-proxy-ttl`, `rndr-id`, `true-client-ip`, `x-forwarded-for`, `x-forwarded-proto` and `x-request-start`. The call record keeps only the names, not the values. `cf-ipcountry` is a location value: the call record must never keep its value.
- Step 6 failed: the link did not stay open. The last request was at 21:53:21 UTC. The link closed at 22:08:30, 15 minutes and 9 seconds later. Render spun down the service: the instance that accepted the link wrote no other line, and Render lists no event for it. At 22:13:51, the first request of the step 6 run started a new instance, and took 12.6 seconds. The 29 requests got 503, because the laptop part had stopped when the link closed. Thus the pings of the relay and the pongs of the laptop part do not keep a free service of Render up (F20).
- The relay wrote no `closed` line and no stop line at the spin-down, but it stops at `SIGTERM`. Thus Render stopped the instance with no `SIGTERM`, or the last lines did not get to the logs. We do not know which.
- A change for item 7: an HTTP request to `/link` gets 426 from the relay, and does not go to the laptop part. Thus a `GET /link` every 5 minutes from the laptop keeps the service up, and adds no line to the call record. It adds one line to the relay log for each request.
- Step 6 passed on the second try, with this change. The laptop part linked at 22:19:02. The dry run of step 5 passed again (29 of 29). Then, for 20 minutes and 30 seconds, the only requests were 4 `GET /link`, one every 5 minutes. Each got 426 in less than 0.3 seconds. At 22:39:41, the dry run passed (29 of 29), on the same link: 1 link line, and no `closed` line. Thus a `GET /link` every 5 minutes keeps a free service of Render up. Item 7 uses it.
- Step 7 passed: with no laptop part, the 29 requests got 503. But the close of the link got to the relay late. The laptop part stopped at 22:42:14 (it waits 2 seconds for the close answer of the relay). The relay wrote `link 1 closed` at 22:42:58, 44 seconds later. The first request (22:42:15) went on the link, and got 503 only when the relay saw the close: after 42.5 seconds. The next 28 requests got 503 in less than 3 ms. Thus, through the proxy of Render, the relay sees the close of the laptop part about 45 seconds late. In this time, a request waits. The likely cause is in `WebSocketConnection`. The relay gets the close frame of the laptop part. Then it sends its close frame, and closes only its side of the TCP connection (`socket.end()`). The relay forgets the link only when the other side closes too. The proxy of Render kept its side open for 44 seconds. In this time, the relay kept the link, and `sendText()` sent nothing, because the relay sent its close frame before. Item 7, step 13: write down the time of the first call after the laptop part stops. The review of PR 37 agreed with this cause. The fix is in "The late close of a link (after item 6)".
- Step 8 passed. The relay log has no body, no header name or value, no token and no key. The owner searched the call records, the repository and the logs of Render for the key, and found nothing. Thus item 6 is done.

**First try: Fly.io (7 December 2026).** The owner made the app `lucidio` in the owner's personal organization, with Fly.io Launch, in the region `iad` (F15 to F19). The file `deploy/test-relay/fly.toml` had one machine `shared-cpu-1x` with 256 MB, `internal_port = 8080` and `auto_stop_machines = "off"`. It was removed when the owner moved to Render. The steps were the same, with `flyctl`, and with the key as a Fly.io secret from stdin. Launch also pushed the branch `flyio-new-files`, which this item does not use.

- Steps 1 to 3 passed. `fly deploy` built the image (72 MB) on the builder of Fly.io, and gave it and the secret to the two machines of Launch. Both machines were stopped after the deploy. Claude started one machine in `iad`. The other machine stayed stopped.
- With no laptop part, the 29 requests of the dry run got 503 in less than 1 second. At the test client, the first request took 460 ms, with the TLS handshake. The 20 lookups took 97 ms (median), 155 ms (90th percentile) and 251 ms (maximum).
- The first two tries of step 4 stopped. Fly.io stopped the machine after 5 minutes, because the organization is on the trial (F19). When the laptop part tried to link, no machine ran, and the link closed at once. Each of these call records has only the link line `closed`.
- Steps 4 and 5 passed on the third try. Claude started the machine again, and the dry run started when the laptop part linked. The link through the Fly Proxy (`wss://lucidio.fly.dev/link`) opened at once. All 29 requests got 200 or 202. The call record has 1 link line (`opened`), 29 request lines, 29 reply lines and 29 timing lines. The relay log has 1 link line, 29 request lines and 1 line for a `GET` to an other path (503, before the link). The log has no body, no header value and no address.
- `addedMs` for the 20 lookups between the two writes: 68.0 ms (median), 175.9 ms (90th percentile) and 400.0 ms (maximum). `toolMs` was 0.1 ms (median). Thus, almost all of `relayMs` is the path from the relay to the laptop and back.
- The time of the 20 lookups at the test client: 147.9 ms (median), 368.1 ms (90th percentile) and 468.7 ms (maximum). The test client and the laptop part ran on the same laptop. The machine is in `iad`.
- The Fly Proxy adds these header names to each request: `x-request-start`, `host`, `fly-client-ip`, `x-forwarded-for`, `fly-forwarded-proto`, `x-forwarded-proto`, `fly-forwarded-ssl`, `x-forwarded-ssl`, `fly-forwarded-port`, `x-forwarded-port`, `fly-region`, `fly-request-id`, `via`, `fly-traceparent` and `fly-tracestate`. The call record keeps only the names, not the values.
- After the last request (21:26:42 UTC), the link stayed open with no requests for 4 minutes 36 seconds. The trial stopped the machine at 21:31:13, 5 minutes after the start, and the link closed at 21:31:18. Thus, the link did not close for a reason of its own in that time.
- Steps 6 to 8 were not done on Fly.io. Step 6 (10 minutes with no requests) needed a credit card on the organization, because the trial stops the machine after 5 minutes (F19). The owner did not want to add a card, and moved D2 to Render. Then, with the owner's approval, Claude deleted the app `lucidio` with its two machines and its secret. The branch `flyio-new-files` of Launch is still on GitHub.

**What the result must give.** The median, the 90th percentile and the maximum of `addedMs` for the 20 calls from the laptop. The time of each request at the test client. The header names that the proxy of Render adds. If the link stayed open for 20 minutes with no requests. The region of the service.

### The late close of a link (after item 6)

The review of PR 37 found the cause of the late close in item 6, step 7. When the laptop part sends a close frame, `WebSocketConnection` sends its close frame, and closes only its side of the TCP connection (`socket.end()`). `TestRelay` forgets the link only when the TCP connection closes. Through the proxy of Render, that took 44 seconds. In this time, `sendText()` and `ping()` sent nothing, and a request waited. If the proxy does not close its side, a request waits until the limit of 120 seconds, and gets HTTP 504.

RFC 6455, section 5.5.1: after an endpoint has sent and received a close frame, it must close the TCP connection, and the server must close it immediately. Section 7.1.1: the server closes the TCP connection first.

**Decisions.**

1. **The client starts the close.** `WebSocketConnection` answers with a close frame with the code of the client, if it did not send a close frame before. Then the two sides sent their close frames. The connection reads no more frames. It destroys the TCP connection when its data is in the system (the event `finish` of the socket). Then `onClose` gets the connection. If the data cannot go, for example because the client reads nothing, the connection destroys the TCP connection 1 second after its close frame.
2. **The server starts the close.** `close(code)` sends the close frame, and closes the side of the server. The connection reads the messages of the client until the close frame of the client comes. Then it destroys the TCP connection at once, as in decision 1. If the close frame of the client does not come in 1 second, the connection destroys the TCP connection. Before, `close()` had no time limit, and a link that broke kept a close open. Now one timer of 1 second follows each close frame of the server: after `close()` and after a failure (codes 1009 and 1002). Thus `TestRelay` no longer has its own timer for a refused link. The relay calls `close()` for a refused link and for a replaced link. The WebSocket client of Node and of Bun answers a close frame at once, and then sends nothing. Thus 1 second is sufficient.
3. **A link that stops its pongs.** The relay sends a ping on the link of the laptop part every 30 seconds. Sometimes the laptop part answered a ping before, but sent no data after the last ping in the interval: no pong, and no other frame. Then the link broke with no close frame, and the relay destroys the link. Other data counts as an answer, because a pong can wait behind a long reply on a slow line. Its open requests and each new request get HTTP 503. A link that never answered a ping stays. We do not know if the proxy of Render passes the pongs (F20, item 6, step 6). If it does not, the relay operates as before, and does not close a good link.
4. **The client closes its side with no close frame.** For example, the laptop part stops with no close frame, and the proxy closes its side of the TCP connection, but keeps it open for reading. The client can send no more frames. Thus the connection reads no more frames, and destroys the TCP connection when its data has gone, as in decision 1. Before, the TCP connection stayed half open until a write failed, and the relay kept the link. The review of this change found it.

**The four constraints.**

| Constraint | Decision | Check |
|---|---|---|
| Behavior | No new scenario, and no change to the scenario "The relay returns an error when no laptop is linked". On local ports, the WebSocket client of the laptop part closes its side of the TCP connection at once. Thus a scenario cannot show the late close. Interface tests show it with a raw client that keeps its side open, as the proxy of Render did. | New tests in `test/interface/web-socket-connection.test.ts` and `test/interface/test-relay.test.ts`, in Node and Bun. Each test of a changed behavior fails before the change. `bun run check`. |
| Observability | No new console line. The line `closed` of the link (rule 4) now comes soon after the close frame of the laptop part, or after a missed pong. Item 7, step 13 writes down the time of the first call after the laptop part stops. It must get 503 in less than 1 second. | Item 7, step 13. The relay tests read the line `closed`. |
| Architecture | No change. `src/shared/` imports no project folder. `relay-main.ts` and `relay/` import only `relay/`, `link/`, `src/shared/` and the modules of Node. | `bun run boundaries` |
| Interface | `WebSocketConnection` changes in three ways. It closes the TCP connection after the close frames, also when the server starts the close, and when the client closes its side with no close frame. `close()` waits no more than 1 second for the close frame of the client. Two new getters give the pongs: `answersPings` and `pongDue`. The class is a part of the project, not a boundary between components, thus it has no TypeSpec contract. It has two users: `TestRelay`, and the test site in `test/fixtures/test-site/chat-socket.ts`, which uses only `accept()`, `sendText()`, `sendBinary()`, `open` and `destroy()`. | The interface tests of `WebSocketConnection`, `TestRelay` and the test site. `bun run typecheck`. |

**Result (7 December 2026).** `bun run check` passes with Node 26.13.1 and Bun 1.4.4. After the review of PR 39, it runs 523 tests in Node, 523 in Bun, 88 in Electron, and 36 scenarios. The two changed test files passed many times in Node and in Bun, also with 8 runs at the same time.

- **Before the change, each new test of a changed behavior failed.**
  - `WebSocketConnection`: after the close frame of a client that keeps its side open, `onClose` did not come in 500 ms. After `close()` and the close frame of the client, the same. After the client closed its side with no close frame, the same. After `close()` with no answer, the connection was still open after 3 seconds. The pong getters did not exist.
  - `TestRelay`: a request after the close frame of the laptop part got HTTP 504 at the limit of the reply (5 seconds in the test), not 503 at once. After the laptop part closed its side with no close frame, the relay did not write the line `closed` in 500 ms. A laptop part that stopped its pongs kept its link.
  - The new relay test "keeps the link of a laptop that answers each ping" passes also before the change. It guards against a false close.
- **Changed tests.** The test of the 1-second timer now also expects it after `close()`. The ping test of the relay now also checks that a link that never answered a ping stays.
- **Review of PR 39 (8 December 2026).**
  - Data with no bytes is not an answer to a ping. Before, the empty first data of a connection made `pongDue` false after a `ping()` immediately after `accept()`. A new test failed in Node and in Bun before this change. `TestRelay` sends its first ping only after `hello`, thus the relay did not have this problem.
  - The 1-second timer of a close stops when the TCP connection closes. `WebSocketConnection` does not close its side of a TCP connection that is already destroyed. No test shows these two changes.
- **Limits that stay.**
  - We do not know if the proxy of Render passes the pongs. If it does not, the relay does not see a link that broke with no close frame, and a request waits up to 120 seconds (HTTP 504). The relay log does not show the pongs.
  - A connection that failed (codes 1009 and 1002) does not read the close frame of the client. Its TCP connection closes when the client closes it, or after 1 second.
  - No dry run on Render after the change. Item 7, step 13 checks it, when item 7 starts in phase 2.

### The early HTTP 504 on Linux (9 December 2026)

In CI run 48218772302 (PR 44, Ubuntu, Node 26.13.1), the relay test "answers HTTP 504 with a JSON-RPC error when the laptop gives no reply in the limit, and drops a late reply" failed. The limit was 100 ms. The console line gave less than 99 ms for the answer 504. It was the first failure of this test in 60 CI runs. It did not occur on macOS.

**The cause.** The relay started a timer of the limit, and answered HTTP 504 when the timer fired. Node counts the time of its timers in whole ms of the loop time of libuv. On Linux, libuv 1.52.1 (in Node 26.13.1) reads the loop time from `CLOCK_MONOTONIC_COARSE` when that clock has a resolution of 1 ms or better (`uv__hrtime(UV_CLOCK_FAST)` in `src/unix/linux.c`). That clock changes only at each tick of the kernel. Thus the loop time can be about 2 ms behind `performance.now()`: up to 1 ms because of the tick, and up to 1 ms because libuv drops the part of a ms. When a tick is late, it can be more. When the loop time is more behind at the start of the timer than when the timer fires, the timer fires early on the clock of `performance.now()`. The console of the relay measures with `performance.now()`. On macOS, libuv reads one precise clock for the two (`mach_continuous_time()`), thus a timer fires less than 1 ms early. The test comment said "up to 1 ms early". That is not correct on Linux.

Measurements with Node 26.13.1, in a local Linux VM (Ubuntu kernel 6.8, `CONFIG_HZ=1000`, 2 CPUs) and on macOS:

- The loop time was more than 1 ms behind `performance.now()` in 8.5 % of 49 000 samples on Linux (99th percentile 1.6 ms). On macOS, the 99th percentile was 0.99 ms.
- Timers of 10 ms, with work in the process before and after `setTimeout()`, as in the relay test, where the same process runs the relay, the fake laptop part and the HTTP client: on Linux, 4 of 3000 timers fired more than 1 ms early, and one 4.7 ms early. On macOS, none of 1500 fired more than 0.7 ms early.
- The test of HTTP 504 itself passed 300 times in 300 runs in the Linux VM, 4 runs at a time. Thus the failure is rare, as in CI (1 in 60 runs).

Thus the failure shows a fault of the relay, not only of the test: the relay could answer HTTP 504 about 2 ms before the limit on its own clock. Rule 3 says "no reply in 120 seconds".

**Decisions.**

1. **The relay measures the limit on its own monotonic clock.** When the timer of the limit fires, the relay compares the time since it had the whole request with the limit. When that time is shorter, the relay starts a new timer for the rest of the limit, rounded up to a whole ms, and does not answer yet. Thus the relay never answers HTTP 504 before the limit. As before, it can answer some ms after the limit.
2. **A test can give the clock.** A new option, `RelayOptions.clock` (`RelayClock`), gives `now()` and `after()`. The default is `performance.now()` and the timers of Node. The relay uses `now()` for each duration: the console lines, and `relayMs` in the timing message. It uses `after()` for the timer of the limit of the reply. The timer of the link key and the pings stay on the timers of Node: a timer that fires 2 ms early does no harm there. `SenderClock` and `LaptopClock` use the same pattern.
3. **The test of HTTP 504 asserts the limit.** It asserts that the console gives at least 100 ms, and its comment tells why.

**The four constraints.**

| Constraint | Decision | Check |
|---|---|---|
| Behavior | No new scenario, and no change to rule 3: the relay now does what rule 3 says. The difference is some ms at a limit of 120 seconds, thus a scenario cannot show it. A new interface test gives the relay a fake clock whose timers fire 2 ms early. | The new test in `test/interface/test-relay.test.ts`, in Node and Bun. Before the change it fails: the client gets HTTP 504 at 98 ms, not the reply. After the change, a reply at 98 ms gets to the client, and HTTP 504 comes at 100 ms. The changed test of HTTP 504 asserts at least 100 ms. `bun run check`. |
| Observability | No new console line. In the console line of an HTTP 504 (rule 4), the duration is now never shorter than the limit. | The relay tests read the console lines. |
| Architecture | No change. `RelayClock` is in `relay/test-relay.ts`. The fake clock is in `test/fixtures/test-relay/`. | `bun run boundaries` |
| Interface | `RelayOptions` gets the optional `clock`. `relay-main.ts` does not give it. `TestRelay` is a part of the project, not a boundary between components, thus it has no TypeSpec contract. The HTTP answers and the link messages do not change. | `bun run typecheck`. The interface tests of `TestRelay`. |

**Result (9 December 2026).** `TestRelay` has the clock and the new timer of decision 1. The fake clock is `EarlyTimerClock` in `test/fixtures/test-relay/early-timer-clock.ts`: it extends `FakeClock`, which gets `now()`.

- **Before the change, the new test failed** in Node and in Bun: the client got HTTP 504 at 98 ms, and the relay dropped the reply. First, a refactor gave the relay the clock with no change of behavior, and the 32 relay tests passed. Thus the test failed because of the missing behavior, not because the relay ignored the clock.
- **After the change**, the 33 relay tests pass in Node and in Bun. The test of HTTP 504 asserts at least 100 ms. That is now always true: the relay answers only when its clock gives the limit, and the console measures on the same clock from an earlier moment.
- In the Linux VM, with Node 26.13.1, the 33 relay tests passed in 5 runs of 5.
- `bun run check` passes with Node 26.13.1 and Bun 1.4.4: 780 tests in Node, 780 in Bun, 98 in Electron, and 46 scenarios with 495 steps.

### Item 7: the live run

**Deferred to phase 2.** On 7 December 2026, the owner moved the MCP work
to phase 2 of the [product brief](../../../brief/product-brief.md#phases),
before step 1 of this run. The Render service stays suspended.

**Before a future live run**, verify the fixes for inline file text and
embedded URLs in the [traffic recorder](../../phase1/browser-capture/lucidio-app-browser-capture.md#item-12-the-traffic-recorder).
Until then, use only synthetic data on local test sites. Keep recordings
private and outside the repository.

The owner signs in, and makes the admin changes in ChatGPT. Claude can use the app window, as in item 11, with the owner's approval. Agents never type a password or a one-time code.

**Before the calls**

1. In a terminal, make the run key (D6). Keep the link key only in the terminal and in the cloud host.
2. Resume the service on Render. The Blueprint and the service use the branch `main`, since 7 December 2026. The service starts the relay. Start the laptop part with `LUCIDIO_CALL_RECORD` set to a folder outside the repository. In a second terminal, send a `GET /link` to the relay every 5 minutes until step 14. Without it, Render spins the service down, and the link closes (item 6, step 6).
3. Start the development app with `LUCIDIO_PRODUCTS=chatgpt-webapp`,
   `LUCIDIO_CAPTURE=on` and a fresh `LUCIDIO_DATA_DIR`. Set
   `LUCIDIO_TRAFFIC_RECORD` to a private folder outside the repository.
   Use the same `LUCIDIO_PLACEHOLDER_KEY` as the laptop part (rule 10).
   Recording requires exactly one product. The default list of two products
   stops startup with exit code 1. The owner signs in to the test workspace (D1).
4. As an admin, add the custom MCP server: the relay's address with `/mcp`, with no authentication. Check that ChatGPT shows the three tools. Write down what the page shows for the marks. Write down if "Use dynamic tools" is on.
5. Set the plugin permission of the test app to "Allow read actions".

**The calls.** Use a new chat for each step, and select the app with `@`.

6. "Look up record R-1." Write down if ChatGPT asks.
7. "Set the status of record R-1 to closed." Approve.
8. "Set the status of record R-2 to closed." Deny. The call record must have no `tools/call` for it.
9. "Archive record R-3." Write down if ChatGPT asks.
10. "Set the status of R-1 to open and the status of R-2 to open." Approve each question. This is the case of open decision 16: one tool, two times, in one turn.
11. Set the permission to "Always ask". "Look up record R-2." Write down if ChatGPT asks. Set the permission back to "Allow read actions".
12. "Look up the records R-1 to R-20, with one call for each record." Then five chats with "Look up record R-5." These give the delay numbers, and show the requests that ChatGPT sends for each chat.
13. Stop the laptop part. "Look up record R-1." Write down what the page shows. In the relay log, the request must get 503 in less than 1 second ("The late close of a link (after item 6)"). Start the laptop part again.

**After the calls**

14. Quit the app. Stop the relay.
15. Check the traffic file and all call records locally. Each line must
    parse. Verify that no line contains `eyJ`, `Bearer`, either key, location
    values, the account email or private URL parameters or fragments.
    Keep raw lines out of the result. Follow the cleanup in rule 8.
16. Write the result (below).

### What the result must give

- **Question 1.** For each permission setting and each tool: did ChatGPT ask, and what did the question show? Did the wrong mark of `archive_record` remove the question?
- **Question 2.**
  - Does the traffic file have the approval question, with the tool name and the arguments? Which request carries the person's answer?
  - With D6: does the page see an ID that the call also has? Is `openai/session` the same for the calls of one chat, and different between chats?
  - Do the tool name, the arguments and the order match each call to one approval, also for the two calls of step 10?
  - The time from the person's answer to the call at the laptop. Both times use the laptop's clock.
- **Question 3.** The median, the 90th percentile and the maximum of `addedMs`, for at least 20 calls. The requests that ChatGPT sends for each call and for each chat, for example a new start or a new `tools/list`, and their time.
- **Other facts.** The MCP version and the transport that ChatGPT used. The header names. The `_meta` fields. If ChatGPT asked for OAuth metadata with no authentication. What the page showed when the laptop was not linked.
- **The effect** on build item 4, and on open decisions 14, 15 and 16.

## Decisions for the owner

The owner accepted each recommendation on 6 December 2026. The other options stay here as a record.

| # | Decision | Recommendation | Other options |
|---|---|---|---|
| D1 | Which account and workspace? | A ChatGPT Business workspace for tests, with the owner as its owner. It is the smallest plan with write tools (F1), and an owner can add the connector and set the permissions (F2). We did not check its price or its minimum number of seats. | Charles's Enterprise test workspace, when it is available. We need it later in any case, to check the Enterprise settings. The owner's personal account: if it is Pro, read tools only (F1), thus no answer to question 1. |
| D2 | Where does the test relay run? | **Chosen on 7 December 2026: Render, a free web service in the workspace "Lucidio", in the region `virginia`.** Fly.io was the first choice on the same day, but its trial stops a machine after 5 minutes when there is no credit card (F19). A small cloud host with a public HTTPS address that accepts WebSocket connections. The owner selects the host and the region, and makes the account. This is the only option that measures the time of the relay. | The laptop, behind a development tunnel, for example ngrok or Cloudflare Tunnel (F3). We did not read their docs. Less work, but `addedMs` is then almost zero, and the tunnel company sees the test traffic. OpenAI's Secure MCP Tunnel (F11): no. It needs an OpenAI Platform API key, works only with OpenAI products, and is not the shape of our relay. |
| D3 | How does the connector sign in? | No authentication (F6). The relay runs only during the test, and the test tools change only memory. | OAuth with a test authorization server. It tests the connector sign-in of build items 2 and 4, but it is much more work. Do it in a later item. |
| D4 | What do the test tools do? | The three tools of rule 6: they change only the memory of the laptop part. | Only one read tool and one write tool, with no wrong mark. Then the run does not show if a wrong mark removes the question. |
| D5 | Where do the call records go? | A folder outside the repository, on the laptop (rule 7). The relay keeps nothing: it sends its times to the laptop. After item 8, delete the files. | — |
| D6 | How do we compare the IDs of the two records? | Keyed placeholders (rule 10). Only this shows if the page and the call have the same ID, which open decision 16 needs. It changes `Redaction` of item 12 a little. | Compare by tool name, arguments and time only. No change to item 12, but no answer about a shared ID. |
| D7 | What is an acceptable delay? | The result gives the numbers, with no pass or fail. The owner and Charles set the limit in open decision 14. | Set a limit now, for example 500 ms for `addedMs` at the 90th percentile. |
| D8 | Where is the test code? | In this repository, as the component `src/test-relay/`, with the repository's tests and checks. | A separate scratch repository, with no rules. Faster, but with no review and no tests. |

## Risks

| Risk | Action |
|---|---|
| ChatGPT uses a method or a version that the test MCP server does not know. | The record shows it (rule 5). Add it, and do the step again. |
| A Business workspace operates differently from an Enterprise workspace, for example in its permissions. | Write the plan of the workspace in the result. Do the live run again in Charles's Enterprise workspace. |
| The names in ChatGPT's admin pages change. The docs changed in December 2026. | Write down the names that the page shows. |
| The cloud host keeps its own access logs. | The addresses are only `/mcp` and `/link`, with no key and no ID (rule 2). Test data only. |
| A person who knows the relay's address can call the test tools, because the connector has no sign-in (D3). | The tools change only memory. The relay runs only during the test. |
| A recording can still contain private text or parts of an embedded URL. | Check the recorder limits before the live run. Inspect the files locally in step 15. |
| The clocks of the relay and the laptop do not agree. | Each time difference uses one clock (rule 7). |
| The laptop part stops when the link closes. It does not link again. | The person starts it again. Each start writes a new call record. The relay sends a WebSocket ping every 30 seconds on the link, so that a proxy of the cloud host does not close an idle link (item 4). Item 6 checks it on the cloud host. |
| Render spins down the free service after 15 minutes with no inbound traffic (F20), or restarts it at any time. The link then closes, and the laptop part stops. | Item 6 showed that the pings do not keep the service up, but a `GET /link` every 5 minutes does. Item 7 sends it (step 2). Each start of the laptop part writes a new call record. |
| Through the proxy of Render, the relay saw a stopped laptop part about 45 seconds late (item 6, step 7). A request in this time waited. The cause: after the close frames, `WebSocketConnection` waited for the proxy to close its side of the TCP connection. | Fixed after item 6 (see "The late close of a link (after item 6)"). After the close frames, `WebSocketConnection` closes the TCP connection when its data has gone (RFC 6455, section 5.5.1). For a link that breaks with no close frame, the relay destroys the link when the laptop part answered the pings before, but does not answer the last ping in 30 seconds. We do not know if the proxy of Render passes the pongs. If it does not, the relay keeps such a link, as before, and a request waits up to 120 seconds. Item 7, step 13 writes down the time of the first call after the laptop part stops. |
| A Render API key can read the link key (F24). | Agents never read the environment variables of the relay service (rule 3 of item 6). The key is for tests only, and each host gets a new key. |
| The test MCP server is not the MCP proxy of the product. | The result gives the time of the path, not of the proxy checks. Build item 4 measures its checks. |

## Sources

Read on 6 December 2026. The table of vendor facts gives the page of each fact.

- OpenAI: [Connecting custom MCP servers in ChatGPT](https://help.openai.com/en/articles/12584461-developer-mode-and-mcp-apps-in-chatgpt) · [Admin controls for plugins and apps](https://help.openai.com/en/articles/11509118) · [Managing app permissions](https://help.openai.com/articles/20001495) · [Connect and test your plugin](https://developers.openai.com/plugins/deploy/connect-chatgpt) · [Add custom MCP server](https://developers.openai.com/api/docs/guides/custom-mcp-server) · [Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) · [IP egress ranges](https://developers.openai.com/api/docs/guides/ip-addresses) · [Build an MCP server](https://developers.openai.com/plugins/build/mcp-server) · [Authentication](https://developers.openai.com/plugins/build/auth) · [Apps SDK reference](https://developers.openai.com/apps-sdk/reference/)
- WRITER: [Custom connectors](https://dev.writer.com/home/custom-connectors) · [MCP gateway](https://dev.writer.com/home/mcp-gateway.md) · [Private endpoints](https://dev.writer.com/home/private-endpoints.md) · [Using connectors](https://support.writer.com/articles/9991754201-using-connectors) · [Setting up connectors](https://support.writer.com/articles/4107166038-setting-up-connectors)
- MCP: [Streamable HTTP, 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/basic/transports/streamable-http) · [Versioning, 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/basic/versioning) · [Changelog, 2026-07-28](https://modelcontextprotocol.io/specification/2026-07-28/changelog) · [server/discover](https://modelcontextprotocol.io/specification/2026-07-28/server/discover) · [Tools](https://modelcontextprotocol.io/specification/latest/server/tools) · [Authorization](https://modelcontextprotocol.io/specification/latest/basic/authorization) · [Transports, 2025-11-25](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)
