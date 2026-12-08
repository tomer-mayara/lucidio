# Coverage matrix: ChatGPT Enterprise and WRITER

**Scope.** The nine customer requirements in the [product brief](product-brief.md), for the web apps of ChatGPT Enterprise and WRITER.

**Status of the facts.** The vendor facts come from vendor documents that we read on 28 November 2026. We did not test them in a live workspace. The facts about the app's own browser come from the [browser capture spike](../tracks/phase1/browser-capture/lucidio-app-browser-capture.md), with a personal ChatGPT account.

## Table of contents

- [How to read the matrix](#how-to-read-the-matrix)
  - [Coverage](#coverage)
  - [Who does it](#who-does-it)
  - [Other labels](#other-labels)
- [The matrix](#the-matrix)
- [Conditions for the plan](#conditions-for-the-plan)
- [What the matrix shows](#what-the-matrix-shows)
- [Notes for each requirement](#notes-for-each-requirement)
  - [1. Approve MCP servers](#1-approve-mcp-servers)
  - [2. Control model access](#2-control-model-access)
  - [3. Limit tools by user, product and model](#3-limit-tools-by-user-product-and-model)
  - [4. Inspect inputs](#4-inspect-inputs)
  - [5. Inspect outputs and actions](#5-inspect-outputs-and-actions)
  - [6. Audit by person](#6-audit-by-person)
  - [7. Detect risky behavior](#7-detect-risky-behavior)
  - [8. Respond immediately](#8-respond-immediately)
  - [9. Sandbox test of MCP servers and skills](#9-sandbox-test-of-mcp-servers-and-skills)
- [Notes on the conditions](#notes-on-the-conditions)
- [Questions and tests](#questions-and-tests)
- [Sources](#sources)

## How to read the matrix

Each cell gives the **coverage**, then who does the control or makes the record.

### Coverage

| Coverage | Meaning | Example |
|---|---|---|
| **Prevent** | The control stops the action before it occurs. | An employee who is not in the approved group cannot use the connector. |
| **Detect** | The action occurs and a record shows it. Nothing stops it. | An employee sends a prompt with customer data. The log shows it some minutes later. |
| **Partial** | The control prevents or detects some cases only. The cell says what is missing. | The product checks typed prompts. It does not check the data that a connector gets. |
| **None** | We found no control in the vendor documents. | |
| **Not checked** | We did not look for this in the vendor documents. | |

### Who does it

| Name | Meaning |
|---|---|
| Vendor setting | A control in the vendor's admin pages. The vendor enforces it. |
| Vendor logs | Logs that the vendor makes available. |
| Lucidio app | The app on the employee's device. It has its own browser, which shows the vendor's real site. It does the checks. The browser capture spike built the browser and the records of ChatGPT traffic, and tested them with a personal account. The checks are not built. Not tested with ChatGPT Enterprise or WRITER. |
| MCP proxy | Part of the Lucidio app on each laptop. The AI product reaches it through Lucidio's relay. Each tool server is a custom connector. Not built and not tested. It comes in phase 2 of the product brief. |
| Sandbox | An isolated environment that runs an MCP server or a skill before approval. Later. Not built and not tested. |
| Customer side | The customer's identity provider or network. |
| Other system | The system that a tool reads or changes. |

### Other labels

- **In the product.** "Yes": the product includes the requirement. "Partly": it includes a part. "Later": a later version includes it. The product brief gives the detail.
- **Group.** A set of employees. ChatGPT calls it a group. WRITER calls it a team.
- **Evidence.** *Read twice*: two independent readers read the vendor page. *Read once*: one reader. *Not in the documents*: the vendor documents say nothing. *Design not tested*: this is our own proposal.

## The matrix

| # | Requirement | In the product | ChatGPT Enterprise | WRITER |
|---|---|---|---|---|
| 1 | Approve MCP servers | Yes | **Prevent** · vendor setting, for each group | **Prevent** · vendor setting, for each group |
| 2 | Control model access | Yes | **Prevent** · vendor setting, for each group | **Prevent** · vendor setting, for each group |
| 3 | Limit tools by user, product and model | Yes | **Partial** · vendor setting, for each group. We found no rule that links a tool to a model | **Partial** · vendor setting, for each group. No control for one person. We found no rule that links a tool to a model |
| 4 | Inspect inputs | Yes | **Detect** · vendor logs. To **prevent**, the Lucidio app is necessary | **Prevent** · vendor setting, for prompts and uploads only |
| 5 | Inspect outputs and actions | Yes. Answers, and tool calls through the MCP proxy. For other tools, records of what the page receives | **Partial** · vendor logs show answers. One switch blocks all writes for a connector. No check of content | **Partial** · a Bedrock or Azure guardrail can check answers. A switch turns each tool on or off. No check of the content of tool calls or connector data |
| 6 | Audit by person | Yes | **Detect** · vendor logs | **Partial** · vendor logs do not always name the person or the tool |
| 7 | Detect risky behavior | Partly. Analysis across conversations is in the console add-on | **Detect** · analysis of vendor logs, some minutes late | **Partial** · vendor guardrails act during model calls. The logs limit analysis across conversations |
| 8 | Respond immediately | Partly. No stop of a job | **Partial** · removal of access: yes. Stop of a job in progress: not checked | **Partial** · removal of access: yes. Stop of a job: only for jobs that WRITER's MCP server started |
| 9 | Sandbox test of MCP servers and skills | Partly. Records of skill events from phase 1. One place to accept each tool server from phase 2. No sandbox test | **Partial** · vendor setting controls who publishes, keeps approved tools fixed, and scans uploaded skills. No sandbox test | **Partial** · vendor setting limits who adds connectors, and can require approval before a skill is shared. No new approval when a server or a skill changes. No sandbox test |

## Conditions for the plan

These are not customer requirements. The plan depends on them.

| Condition | Necessary for | ChatGPT Enterprise | WRITER |
|---|---|---|---|
| A program interface for tool and model settings | Control of tools and models. If there is none, an admin sets them by hand | **None** found. An admin sets roles in the admin pages. A program can make groups | **None** found. An admin sets models and connectors in Control Center |
| One permitted way to the product | The Lucidio app | **Prevent** · single sign-on is mandatory, and the workspace accepts only one IP address | **Partial** · single sign-on can be the only sign-in. WRITER documents no IP lock, thus the lock must be at sign-in |
| A block of personal accounts on the real site | The customer's network | **Prevent** · customer side, with a header that the vendor documents | **Not checked** |
| A hook for the customer's own checks | An alternative to the checks in the Lucidio app | **None** | **None** · fixed providers only |
| The vendor's answer about an app that has its own browser | The Lucidio app | No answer yet | No answer yet |
| Sign-in works in an app that has its own browser | The Lucidio app | **Not checked** for company single sign-on. A personal account with Google sign-in worked in the browser capture spike | **Not checked** |
| Group sync from the identity provider | The response across vendors | **Yes** · the identity provider syncs users and groups. Roles attach to synced groups | **Yes** · the identity provider syncs users. Each group maps to a WRITER group and a role |
| A setting that makes the product ask before an action | The approval check | **Yes** · a permission for each app: always ask, permit read actions, or permit low-risk actions | **Partial** · approval steps for playbook steps. Not checked for the agent chat |
| The site shows the model and the approval question | The model check and the approval check | **Partial** · the request of a prompt names the model, with a personal account (browser capture spike). Not checked: the approval question, and ChatGPT Enterprise | **Not checked** |
| A custom MCP server as a connector, with a sign-in for each employee | The MCP proxy | **Yes** · an admin or an owner publishes it for the workspace | **Yes** · an admin adds it by URL. The sign-in is for each user or for the organization |
| The admin can turn off built-in connectors | The MCP proxy | **Yes** · off by default. An admin turns each one on for a role | **Yes** · an admin gives each connector to all users or to selected groups |
| A tool call names the person, the conversation and the model | The join of the MCP proxy with the browser | **Partial** · an anonymous user ID. We found no conversation and no model | **Not checked** |
| The product asks before a tool that has a write mark | The approval check | **Partial** · the product uses the mark. The mark is not a guarantee | **Not checked** |

## What the matrix shows

1. **Vendor settings already do tool and model control (rows 1 to 3).** They work for each group, not for one person. Row 3 is partial. An admin sets them by hand.
2. **Input checks (row 4) are the largest difference between the vendors.** WRITER blocks sensitive prompts and uploads. ChatGPT documents no check before the model gets the prompt. To block prompts in ChatGPT, a check in the employee's browser is the only method that we found.
3. **Neither vendor inspects the content of tool calls and connector data (row 5).** These occur in the vendor's cloud, thus a browser on the device sees only what the page receives. The vendors' controls are the switches. The MCP proxy can inspect them, for tools that connect through it.
4. **ChatGPT's logs name the person (row 6). WRITER's logs possibly do not.** A test in a live workspace must confirm this.
5. **Neither vendor has a sandbox test (row 9).** Both have an approval step. In ChatGPT, an admin can download a skill. In WRITER, the owner can export it.

## Notes for each requirement

### 1. Approve MCP servers

- **ChatGPT.** A role permission controls who can make a custom MCP connector. An admin gives each group access to a published connector. Roles add permissions. A refusal in one role does not cancel a permission in a different role. *Read once.*
- **WRITER.** An admin adds custom MCP and OpenAPI connectors and gives them to groups. *Read once.* A connector is for all users or for selected groups. Users in other groups must ask for access. *Read twice.*
- **Not included.** MCP servers that run on the employee's laptop.

### 2. Control model access

- **ChatGPT.** An admin sets the models for the workspace or for each role. *Read once.* We did not check what the settings do when the vendor selects the model automatically.
- **WRITER.** An admin turns models on or off for the organisation, and gives them to groups. There is no control for one person. *Read once.*

### 3. Limit tools by user, product and model

- **By user.** Both products use groups. ChatGPT sets each connector for each role, with separate read and write switches. *Read once.* WRITER turns each tool in a connector on or off. One example is read-only tools. *Read twice.* Both products can express the example in the brief: read an expense record, refuse the change.
- **By product.** We did not look for a rule that depends on the app. The lock permits the work account only in the Lucidio app.
- **By model.** We found no rule that permits a tool only with one model. We did not search for this specifically, thus we did not confirm it.

### 4. Inspect inputs

- **ChatGPT.** There is no hook that lets a customer inspect or block a prompt before the model gets it. *Read once.* The compliance logs show the prompt after the event. To block typed text, pasted text and uploads before the employee sends them, the Lucidio app is necessary. *Design not tested.*
- **WRITER.** The built-in data loss prevention guardrail checks prompt text and uploaded files before the model call. It blocks the full request. It does not hide parts of the text. The customer selects what occurs when the guardrail is not available: block the request or permit it. *Read twice.*
- **WRITER limits.** The guardrail does not inspect data that connectors get, tool calls, or Knowledge Graph. *Read twice.* A guardrail is for the organisation or for selected groups. It is not for one person.

### 5. Inspect outputs and actions

The brief names three different events. The coverage is different for each.

| Event | ChatGPT Enterprise | WRITER |
|---|---|---|
| The answer that the employee sees | The compliance logs show it. The documents describe no block before display. *Read once.* | A guardrail can check the answer after the model call and before the employee sees it. The built-in guardrail runs before the call only. Thus this check needs the Bedrock or Azure guardrail. *Read twice. We did not confirm which of the two supports this check.* |
| The data that a tool returns to the model | One third-party page says that the app logs contain connector input and output. *Low confidence.* | The built-in guardrail does not inspect it. The event logs do not mention it. *Read twice.* |
| A change in another system | The write switch of the connector blocks all writes. There is no check of content. *Read once.* | The switch for a tool blocks that tool. There is no check of content. *Read twice.* |

Only the other system can show if a change occurred.

### 6. Audit by person

- **ChatGPT.** The compliance logs contain conversation messages, sign-in events, admin events and connector activity, with the user. The vendor does not send them. A log tool must get them. They arrive some minutes after the event. The vendor keeps them for 30 days. *Read once. Part of the field list comes from a third-party page.*
- **WRITER event logs.** They contain model calls only. They show the user only when WRITER knows the user. They hide the text of prompts and answers by default. *Read twice.* The export interface is five minutes late and keeps 90 days. Its record format has no field for the user or for tool calls. *Read once.*
- **WRITER agent session logs.** This is WRITER's name for its record of an agent conversation. They are off by default. They do not include earlier activity. An admin exports them by hand. *Read once.*
- **Shared connections.** WRITER permits one account for the full organisation for a connector. *Read twice.* Then the other system sees one account for all employees. This is our conclusion. It is not a vendor statement.

### 7. Detect risky behavior

- **ChatGPT.** The documents describe no check during the conversation. Thus detection uses the logs, some minutes late.
- **WRITER.** Azure Prompt Shields and Bedrock guardrails can act during model calls. *Read twice.* The missing user and tool fields (row 6) limit analysis across conversations.

### 8. Respond immediately

| Action | ChatGPT Enterprise | WRITER |
|---|---|---|
| Remove future access | Removal of the user through group sync removes access. *Read once.* | Removal of the user through group sync deactivates the user. *Read once.* |
| End a signed-in state | With the Lucidio app only. The app ends the session. *Design not tested.* A change to the IP allowlist takes 5 to 15 minutes. *Read once.* | With the Lucidio app only. The app ends the session. *Design not tested.* WRITER sets the length of a sign-in. The identity provider does not. *Read twice.* |
| Stop a job in progress | Not checked. | Only WRITER's MCP server can cancel a job, and only a job that it started. *Read twice.* For other jobs, the documents give two options: turn off the trigger, or turn off the playbook. *Read once.* |

### 9. Sandbox test of MCP servers and skills

The customer wants a sandbox test of each MCP server and each skill before approval. This applies also when the source is trusted. The customer calls this "detonation".

A skill is a package of instructions, scripts and files. The agent follows it with the employee's access. Thus a person who reads the skill cannot be sure what it will do.

All rows in this table: *read once*.

| Question | ChatGPT Enterprise | WRITER |
|---|---|---|
| Who can add an MCP server? | Admins and owners publish it. Selected members can connect and test it privately first. | Admins make a custom connector from a server URL. Access is for all groups or for selected groups. |
| What occurs when the server changes later? | The approved tools and inputs stay fixed. A change waits until an admin reviews it and publishes an update. | Not in the documents. The documents describe no review and no new approval. |
| Does the vendor check the server? | No. OpenAI does not verify custom apps. The documents warn about prompt injection from servers that you do not trust. | Not in the documents. No check and no warning. |
| Who can add a skill? | There are permissions for each role: use, upload, share, publish and install. | Members can upload a package or import one from GitHub. The "limited team member" role cannot create, share or export. |
| What check occurs before a skill is usable? | ChatGPT scans an uploaded skill. The result can be "Needs Review" or "Blocked". The documents say that the scan does not replace your own review. They describe no approval before a share. | Admins can require approval before a skill goes to new viewers or collaborators. The documents do not say if this includes the owner's own use, imports or later changes. A change updates the skill for all people who have it. |
| Is there a sandbox test? | Not in the documents. | Not in the documents. |
| Can a person get the package out for a test? | An admin can download a skill. | The owner can export a skill. |

**Skill monitoring is not the sandbox test.** Monitoring records the installed skills, the skill changes and the skill use. It is in phase 1 of the [product brief](product-brief.md). Copies of skill files in the customer's file store come later. The sandbox test comes later too, through a partner. Phase 0 task 15 shows which skill events the browser can see.

**What a sandbox test would add.** *Design not tested.*

- **The test.** Get the skill package, or connect to the server. Run it with a model, with false data and false tools. Record what it reads, writes and sends.
- **Where it connects.** The vendor's approval step.

**Limits to tell the customer**

- **One test is evidence. It is not proof.** The behavior changes with the model and the task. A person can write a skill that acts only in special conditions.
- **The sandbox is not the vendor's environment.** A server can answer the sandbox differently.
- **Approval is for the definitions, not for the content.** A server can return instructions in a later call. See row 5: neither vendor inspects that content.

## Notes on the conditions

- **Program interface.** For ChatGPT, the documents describe role settings only in the admin pages. A release note of September 2026 describes a program interface for groups. For WRITER, the documents describe model, connector and role settings only in Control Center. *From search summaries only. Not confirmed on the vendor pages.*
- **ChatGPT, one permitted way.** When single sign-on is mandatory, password and social sign-in fail for members on a verified domain. When the IP allowlist is on, the vendor blocks requests from other addresses, also with correct credentials. *Read twice.* The documents do not mention one-time codes by email.
- **WRITER, one permitted way.** When the admin turns off direct password sign-in, password and social sign-in are blocked. *Read twice.* We found no IP restriction for incoming access. The lock would be a rule in the customer's identity provider. The rule permits WRITER sign-in only from Lucidio's IP address. *Design not tested.*
- **Personal accounts on ChatGPT.** The customer's network can add the `ChatGPT-Allowed-Workspace-Id` header to limit the workspaces that load. To do this, the customer's network must inspect encrypted traffic. *Read twice.*
- **Group sync.** ChatGPT syncs users and groups from the identity provider. An admin attaches roles to synced groups. WRITER maps each identity provider group to a WRITER group and a role. *Read once.* In ChatGPT, roles add permissions. Thus a person must leave the usual group to get less access. The program interface for group members is in the customer's identity provider. We did not check it.
- **Approval setting.** ChatGPT has a permission that controls when it asks before it uses an app. The options are: always ask, permit read actions, and permit low-risk actions. Some apps also have "permit all actions". The workspace has a default, and each app can be different. *Read once.* A WRITER release note of September 2026 describes approval steps for playbook steps. *Read once.*
- **Custom MCP server.** In ChatGPT, an admin or an owner publishes a custom MCP server for the workspace. The approved tool list stays fixed until an admin publishes an update. *Read once.* In WRITER, an admin adds a custom connector from an MCP server URL. The sign-in options are: none, an API key, or OAuth for each user or for the organization. *Read once.* ChatGPT also has a tunnel to an MCP server in a private network. *From search summaries only.*
- **Data in a tool call.** ChatGPT sends an anonymous user ID with a tool call. We found no conversation ID and no model. *From search summaries only.* Thus the MCP proxy gets the person from the connector token that Lucidio issues.
- **Write mark.** An MCP server can mark a tool as read-only or as destructive. OpenAI says that the marks change only how ChatGPT shows the call to the person. The server must enforce its own rules. *From search summaries only.*
- **Sign-in in an embedded browser.** Google blocks its sign-in in embedded webviews. *From search summaries only.* On 1 December 2026, the browser capture spike signed in to chatgpt.com with Google and its 2-Step Verification. The app uses Electron, with its default user agent. Google did not refuse it. This was a personal account. We did not test company single sign-on, passkeys or WRITER.
- **Alias accounts.** The plan does not use them. ChatGPT's documents warn that an alias email can go to the wrong account or make a second account. One WRITER sign-on connection is for all claimed domains. *Read twice.*

## Questions and tests

**Ask both vendors**

1. Is there a program interface for role, group, model and connector settings?
2. Do you permit your web app in a customer app that has its own browser? The app reads the page and can block a request.
3. Do you plan a hook that asks a customer server before a prompt or a tool call?
4. What does a tool call to a custom MCP server contain? Does it name the conversation or the model?

**Ask OpenAI**

1. Can one verified domain have its own single sign-on connection?
2. Does the approval rule for a "model-access intermediary" apply to a tool that only one customer's employees use?
3. What does the scan of uploaded skills check? Does it also run for skills made in ChatGPT or installed from a plugin?
4. For each subagent in an answer, the app sends one request for its final response. A later answer that starts the same subagent again gets its own request. At most two of these requests are open at the same time. The request has the same form as the page's request when the employee opens the subagent. It uses the sign-in headers of the page. Do you permit this?

**Ask WRITER**

1. Is there an IP restriction for incoming access to the web app?
2. Which identity does a scheduled job use? Can an admin cancel a job that started in the web app?
3. The agreement prohibits framing or mirroring of access for a third party. A breach of its restrictions has no liability limit. Does this apply to an app on the employee's device that shows the real site? *Liability clause: read once.*
4. Does WRITER read the tools of a custom MCP server again at each use? Is there a new approval when they change?
5. Does skill approval include imported skills, the owner's own use, and later changes?

**Test in a live workspace**

1. Phase 0. Export one WRITER agent session log. Check if it shows the user, the tool calls and the results.
2. Phase 0. Get the ChatGPT compliance logs. Confirm which connector fields they contain.
3. Lock. Sign in to ChatGPT from an address that is not in the allowlist. Confirm that no data loads on web, desktop and mobile.
4. Later. Get one skill out of each product. Confirm that the package is complete and can run in a different environment.
5. Phase 0. In each product, select a model and cause an approval question. Record what the site sends and shows.
6. Phase 0. Add a test MCP server as a custom connector in each product. Record what a tool call contains. Record if the product asks before a write tool.
7. Phase 0. Open each product in a test app that has its own browser. Sign in with the customer's sign-in method.
8. Phase 0. In each web app, run a built-in connector and a custom MCP server. Run one read that runs with no question, and one write that asks for approval. Read all the browser traffic for the tool name, the full inputs, the raw results and background calls. This is Phase 0 task 14. Use the data rules of task 14 in the product brief.
9. Phase 0. In each web app, open the list of skills. Install, upload, import, edit and remove a skill. Use a skill by hand, and let the agent select one. Record what the browser traffic shows for the list, the changes, the use and the files of a skill, and the IDs that name a skill. This is Phase 0 task 15, with the same data rules.

## Sources

**OpenAI:** [SSO setup](https://help.openai.com/en/articles/9534785) · [SSO troubleshooting](https://help.openai.com/en/articles/10489721) · [IP allowlisting](https://help.openai.com/en/articles/12111596) · [workspace header](https://help.openai.com/en/articles/20001323) · [network guidance](https://help.openai.com/en/articles/9247338) · [roles](https://help.openai.com/en/articles/11750701) · [groups](https://help.openai.com/en/articles/9083985-managing-groups-and-group-managers-in-chatgpt-enterprise-and-edu) · [release notes](https://help.openai.com/en/articles/10128477-chatgpt-enterprise-and-edu-release-notes) · [connectors](https://help.openai.com/en/articles/11509118) · [SCIM](https://help.openai.com/en/articles/10011769) · [compliance](https://help.openai.com/en/articles/9261474) · [skills](https://help.openai.com/en/articles/20001066-skills-in-chatgpt) · [custom MCP servers](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt) · [Services Agreement](https://openai.com/policies/services-agreement) · [Usage Policies](https://openai.com/policies/usage-policies) · [plugin reference](https://developers.openai.com/plugins/reference) · [MCP tool annotations](https://blog.modelcontextprotocol.io/posts/2026-03-16-tool-annotations/)

**WRITER:** [SSO setup](https://support.writer.com/article/43-setting-up-saml-sso) · [domain access](https://support.writer.com/articles/8254814662-setting-up-domain-access) · [roles and permissions](https://support.writer.com/articles/5831006655-understanding-roles-and-permissions-in-writer) · [model management](https://support.writer.com/articles/6412248971-model-selection-and-management) · [connectors](https://dev.writer.com/home/mcp-gateway) · [guardrails](https://dev.writer.com/home/guardrails.md) · [data loss prevention guardrail](https://dev.writer.com/home/guardrails-dlp.md) · [event logs](https://dev.writer.com/home/event-logs.md) · [logs export](https://dev.writer.com/home/logs-export.md) · [WRITER MCP](https://dev.writer.com/home/writer-mcp.md) · [skills](https://support.writer.com/articles/7290747426-understanding-skills-in-writer-agent) · [release notes](https://support.writer.com/articles/1313908954-what-s-new-at-writer) · [custom connectors](https://dev.writer.com/home/custom-connectors.md) · [custom connectors overview](https://support.writer.com/article/323-custom-connectors) · [Platform Services Agreement](https://writer.com/legal/platform-services/)

**Other:** [Google on embedded webviews](https://developers.googleblog.com/en/upcoming-security-changes-to-googles-oauth-20-authorization-endpoint-in-embedded-webviews/) · [OpenAI Secure MCP Tunnel](https://developers.openai.com/api/docs/guides/secure-mcp-tunnels) · [Chrome content scripts](https://developer.chrome.com/docs/extensions/reference/manifest/content-scripts)

The statements about vendor terms are our reading of the published terms. They are not legal advice.
