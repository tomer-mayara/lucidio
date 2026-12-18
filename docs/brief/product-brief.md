# Lucidio product brief

AI security harness · Product and engineering · 7 December 2026 · Version 15

**Status of the facts.** The vendor facts come from vendor documents that we read on 28 November 2026. We did not test them in a live workspace. The [coverage matrix](coverage-matrix.md) gives the detail and the sources. The facts about what ChatGPT's site sends come from the [browser capture spike](../tracks/phase1/browser-capture/lucidio-app-browser-capture.md). It read chatgpt.com from 30 November to 6 December 2026, with a personal account. It did not test ChatGPT Enterprise, WRITER, connectors or skill events.

## Table of contents

- [Summary](#summary)
- [Decisions](#decisions)
- [Words used in this document](#words-used-in-this-document)
- [Customer and requirements](#customer-and-requirements)
  - [Three facts about one action](#three-facts-about-one-action)
- [Threats](#threats)
  - [Threats and detections](#threats-and-detections)
- [Principles](#principles)
  - [What we must not claim](#what-we-must-not-claim)
  - [What can remove the advantage](#what-can-remove-the-advantage)
- [Phases](#phases)
- [Phase 0: tasks before the build](#phase-0-tasks-before-the-build)
  - [What Phase 0 can change](#what-phase-0-can-change)
- [Phase 1: Local Only](#phase-1-local-only)
  - [What phase 1 shows and does not show](#what-phase-1-shows-and-does-not-show)
  - [Work for phase 1](#work-for-phase-1)
  - [Observe mode](#observe-mode)
- [Phase 1.25: Detections](#phase-125-detections)
- [Phase 1.5: WRITER](#phase-15-writer)
- [Phase 2: MCP](#phase-2-mcp)
- [The product](#the-product)
  - [An example policy](#an-example-policy)
  - [The parts](#the-parts)
  - [How the parts connect](#how-the-parts-connect)
  - [How each check works](#how-each-check-works)
  - [Tool servers and tool lists](#tool-servers-and-tool-lists)
  - [Sign-in to tools](#sign-in-to-tools)
  - [When the laptop is closed](#when-the-laptop-is-closed)
  - [Where the data is](#where-the-data-is)
  - [The admin screen](#the-admin-screen)
  - [Response levels](#response-levels)
  - [Detections](#detections)
  - [Who does what](#who-does-what)
  - [What each requirement gets](#what-each-requirement-gets)
  - [Updates of the app](#updates-of-the-app)
  - [What the product needs](#what-the-product-needs)
  - [Build order](#build-order)
  - [Tests](#tests)
  - [Open decisions](#open-decisions)
  - [Other approaches](#other-approaches)
- [Console add-on](#console-add-on)
- [Go-to-market](#go-to-market)
  - [Why this design fits](#why-this-design-fits)
  - [Free and paid](#free-and-paid)
  - [Pilot mode](#pilot-mode)
  - [How we measure it](#how-we-measure-it)
- [Later](#later)
- [Risks](#risks)
- [Changes from version 14](#changes-from-version-14)
- [Related documents](#related-documents)
- [Appendix: competitor analysis](#appendix-competitor-analysis)
  - [What the analysis shows](#what-the-analysis-shows)
  - [Controls in the AI products](#controls-in-the-ai-products)
  - [The five nearest competitors](#the-five-nearest-competitors)
  - [Other companies to monitor](#other-companies-to-monitor)
  - [Sandbox tests of skills and MCP servers](#sandbox-tests-of-skills-and-mcp-servers)
  - [What this means for Lucidio](#what-this-means-for-lucidio)
  - [Limits of this analysis](#limits-of-this-analysis)
  - [Sources for the appendix](#sources-for-the-appendix)

## Summary

Lucidio helps a security team to see and control what employees do with AI agents. The first AI products are ChatGPT Enterprise and WRITER.

**Lucidio in one picture**

![One app for your AI products. Five checks on each agent action. Your conversations and tool tokens stay with you.](images/lucidio-in-one-picture.png)

The green area is your company. The employee laptop runs the Lucidio app, with its browser and its MCP proxy. The app checks each action that passes through it. Tool calls pass through Lucidio's relay, which keeps no tool inputs or results. "How the parts connect" shows the full flow of a tool call. The picture shows the product after phase 2. Phase 1 has only the app, with its browser.

<!-- The picture comes from images/lucidio-in-one-picture.svg. Edit that file, and then make the PNG again at double size. -->

An AI agent acts for a person. Thus access control must check more than the person. For each action, Lucidio checks five things:

1. **The right person.**
2. **The right model.**
3. **The right action.** A draft of an email is different from a sent email.
4. **The right approval.** For some actions, the person must approve first.
5. **No detection.** Lucidio has a list of specific detections. A detection in one AI product counts in all AI products.

Lucidio has three parts:

- **The Lucidio app**, on each employee laptop. It has its own browser and, from phase 2, an MCP proxy. Employees use the AI products in the browser. The AI agents call their tools through the proxy. The app does the checks and the detections, and it makes the records.
- **A relay**, in Lucidio's cloud, from phase 2. The AI product calls each tool at a Lucidio address. The relay sends the call to the proxy on the person's laptop.
- **A control service**, in Lucidio's cloud, from phase 2. It holds the policy and the accepted tool lists. It signs in each person to the connectors.

With the lock, a fourth part is necessary: the exit address. See "The parts".

The records go to the company's own log tools, through OTEL. Conversation text and tool tokens stay inside the company. See "Where the data is".

**The work is in phases.** Phase 1, "Local Only", is the first release. It shows what employees and AI agents do in ChatGPT, with the Lucidio app only: the person, the model, the approval, and the tool calls and skill events that the page shows. Phase 1.25 adds the detections, and phase 1.5 adds WRITER. Phase 2, "MCP", adds the relay, the MCP proxy and the control service. Then the app also sees the full inputs and results of the tool calls through the proxy. The phases before phase 3 do not block. See "Phases".

A later add-on, the console, gives an investigation screen and detections that compare many employees. The go-to-market plan is a free product with a paid tier. See "Go-to-market".

The claim for the first commercial offer, in phase 1:

> One app for ChatGPT. It shows each action that the ChatGPT page shows: the person, the model, the approval, the tool calls and the skills. Conversation text stays inside your company. The records go only to your own log tools.

Phase 2 adds this to the claim:

> Tool calls through Lucidio's connectors reach the app, with their full inputs and results. Tool tokens stay inside your company. Lucidio's relay keeps no tool inputs or results.

Eight facts shape the plan:

- The main threat is an AI agent that is compromised or that acts outside its task. See "Threats".
- Both vendors already control tools and models for each group. An admin sets this by hand. We found no program interface for these settings. But a program can change the members of a group.
- The system that receives an action cannot see the model or the person's approval. A browser that Lucidio controls can see the model in ChatGPT's request, with a personal account. Phase 0 task 5 tests the approval, and both enterprise products.
- A browser sees only what the vendor's cloud sends to the page, for example some tool calls and results. An MCP proxy sees all inputs and results, for tools that connect through it.
- Both vendors accept a custom MCP server as a connector, with a sign-in for each employee.
- For web products, the vendor's cloud calls the tool. It cannot reach a laptop directly. Thus a relay is necessary.
- Neither ChatGPT Enterprise nor WRITER has a hook for a customer server. Claude Enterprise has one.
- Enterprise browsers and MCP gateways are already available from other companies. See the appendix.

## Decisions

We decided these things on 28 and 29 November 2026:

- The five checks are the core of the product.
- The first delivery is the Lucidio app on each employee laptop. It has its own browser. From phase 2, it also has an MCP proxy.
- The checks, the detections and the records are on the laptop. The records go to the company's OTEL.
- The AI products reach the proxy through a relay that Lucidio operates. The relay keeps no tool inputs or results.
- Each tool server is a separate connector, with its real tools. The sign-in is split, thus the tool tokens stay on the laptop.
- A tool call to a closed laptop returns an error. The app keeps the laptop awake while an agent works.
- Visibility comes first, for ChatGPT and WRITER, web only. Blocking comes later, in phase 3.
- A later add-on, the console, gives an investigation screen and central detections.
- The go-to-market plan is a free product, with a paid tier.
- The product protects against a rogue agent and against an employee's mistake. It does not protect against an employee who attacks the app.
- Lucidio uses the vendor's hook where there is one.

On 7 December 2026, the product owner decided these things:

- The work is in phases. From phase 1, each phase gives a release. See "Phases".
- Phase 1 is "Local Only". It is ChatGPT monitoring with the Lucidio app only, end to end. It includes what the app can see of tool calls and skills with no relay and no MCP proxy.
- Phase 2 is "MCP": the relay and the MCP proxy. This closes open decision 15.
- Phase 1 has no control service. The policy is a file on the laptop. The control service comes in phase 2.
- The MCP work of Phase 0 task 6 waits for phase 2.
- The Phase 0 tasks of phase 1 use an Enterprise test workspace from Charles. They wait for it.

Later on 7 December 2026, the product owner decided these things in an interview about the open decisions:

- **macOS is the first operating system. Electron is the browser on each operating system** (open decisions 5 and 1).
- **The lock is not in phase 1.** We decide its phase after the first pilot (open decision 4).
- **In phase 1, the updates go through MDM only.** Lucidio puts signed versions on a download page. IT sends each version, and sends the previous version again to go back. The app does not update itself.
- **The policy is a file for each group, in a system folder that only an admin can change** (open decision 18).
- **The app sends the records to the company's OTEL itself.** The local log file is the send buffer. The app deletes a line when OTEL accepts it.
- **By default, a record has the facts and the text** (open decision 10). The customer can turn off the text in the policy. Until phase 1.25, the text goes as it is, also a secret in a prompt.
- **Phase 1.25 adds the detections in the browser, with the full list. Phase 1.5 adds WRITER, with the app only.** Both come before phase 2 (open decisions 9 and 17).
- **Each record gets the field `source` before the first release,** with the values `browser` and `mcp-proxy` (open decision 16).
- **The first pilot starts after phase 1.** Its security team can read the source code of the app under a non-disclosure agreement (open decision 13).
- **The open decisions that phase 1 does not need wait for the phase that needs them.** See "Open decisions".

In a second interview on 7 December 2026, the product owner decided the record contract and the detections (open decisions 16 and 9):

- **The result of checks 2 to 4 is a field on the line of the event.** From phase 1.25, the detections are a field on the same line.
- **Each line names the workspace of the account.** The policy file lists the company's workspaces.
- **Skill events and approval questions get their own line types.** The app records the full list of skills one time in each session.
- **In OTEL, the body of each log record is the line as it is.**
- **A spike selects a well-known library for secrets and personal data.** It checks all text of a record.
- **Volume has a baseline for each person,** with fixed limits for the first 2 weeks.
- **Two rules make a tool call suspicious.** The actions that need approval wait for Charles.

Each Phase 0 task comes before the phase that needs its result. The tasks need no new product code. Their results decide the details of the build.

The first need of phase 1 is the Enterprise test workspace from Charles. While we wait for it, we build the macOS installer, the policy file and the records to OTEL. See "Work for phase 1".

## Words used in this document

Each word has one meaning in this document.

| Word | Meaning |
|---|---|
| Policy | The full set of rules that a security admin writes. |
| Rule | One line of the policy. It names a group, an AI product, the models, the actions, and the approval for each action. |
| Group | A set of employees. ChatGPT calls it a group. WRITER calls it a team. |
| Laptop | The employee's computer. The Lucidio app runs on it. |
| Identity provider | The customer's system for sign-in and for groups. |
| Tool | A function that an AI product can call, for example "send an email". |
| Tool server | A server that gives tools: an MCP server or a program interface. Examples are Gmail and a customer records system (CRM). |
| MCP server | A tool server that uses the Model Context Protocol (MCP). |
| Action | One operation that an AI agent does with a tool. Examples: read a record, make an email draft, send an email. |
| Approval | The person's answer when the AI product asks before an action. |
| Approval question | The question that the AI product shows to the person before an action. |
| Accept | What an admin does to a tool list before agents can use it. |
| Built-in connector | A connector that the vendor makes. It goes directly from the vendor to the tool server. |
| Custom connector | A connector that the customer adds. It points to an MCP server. |
| Lucidio app | The app on the employee's laptop. It has its own browser and, from phase 2, the MCP proxy. Earlier drafts called it the "Corp AI app". |
| MCP proxy | The part of the Lucidio app that receives tool calls and calls the real tool server. |
| Relay | A Lucidio service in the cloud. It sends each tool call to the MCP proxy on the correct laptop. |
| WebSocket | A network connection that stays open. The app opens one to the relay. |
| Connector address | The address of one tool server at Lucidio, for example `acme.mcp.lucidio.ai/<tool server>/mcp`. |
| Connector token | The token that the AI product uses for one connector address. The control service issues it. |
| Tool token | The token that the MCP proxy uses to call one tool server. It stays on the laptop. |
| Control service | A Lucidio service in the cloud. It holds the policy and the accepted tool lists, and it issues connector tokens. |
| Lock | Vendor settings that let the work account open only in the Lucidio app. |
| Exit address | With the lock, the network address through which the app's browser reaches the AI products. |
| Admin screen | The screen of the control service. It shows no conversation text. |
| Console | A later add-on to the control service, with an investigation screen. |
| Pilot mode | A free start for one group of employees, with no lock and no custom connectors. |
| Policy file | In phase 1, the file on the laptop that holds the policy for the laptop's group, and the address of the company's OTEL. |
| Observe mode | Each check records what the policy would decide, and permits each action. |
| Step-up | A request for more proof or approval before an action. It comes in phase 3. |
| Phase | A part of the plan. Phases 1 to 5 each give a release. Phase 1 is "Local Only" and phase 2 is "MCP". Phase 0 has the tasks before the build. See "Phases". |
| Detection | A rule that finds one specific event or pattern. |
| Response level | The access of one person: Normal, Restricted or Suspended. It comes in phase 4. |
| Record | One entry about one event: an action, a skill event or a detection. |
| Log tools | The customer's own systems that store and search records. |
| OTEL | OpenTelemetry. An open standard that sends records to a company's log tools. |
| MDM | Mobile device management. The customer's system that installs software on laptops. |
| Hook | An interface of the vendor. The vendor asks a customer server before it acts. |
| Agent hook | A setting of a desktop agent that runs a program before or after its actions, for example in Claude Code. |
| LLM | A large language model. |
| Desktop agent | An AI agent that runs on the laptop, for example a coding agent. |
| Box | A closed environment on the laptop for a desktop agent. It comes later. |
| Skill | A package of instructions, scripts and files that an AI agent follows. |
| File store | A storage service that the customer owns, for example S3, GCS or Azure Blob. Later, it keeps copies of skill files. |
| Session | One period in which an employee uses an AI product in the app's browser. |
| Conversation | One chat between an employee and an AI product. |
| Sandbox test | A test that runs an MCP server or a skill in an isolated environment, before an admin accepts it. The customer calls this "detonation". |

## Customer and requirements

Charles's organization uses ChatGPT and WRITER. He gave the nine requirements below. The plan depends on this one customer: see "Risks".

Lucidio is a separate product concept. It does not depend on Thermus.

| # | Requirement | Meaning |
|---|---|---|
| 1 | Approve MCP servers | Only accepted MCP servers are available. |
| 2 | Control model access | A group can use only the models that the policy names. |
| 3 | Limit tools by user, product and model | Example: a finance analyst can read an expense record but cannot change it. |
| 4 | Inspect inputs | Check prompts, pasted text and uploads before the model gets them. |
| 5 | Inspect outputs and actions | Check the answer, the data that a tool returns, and each change in another system. |
| 6 | Audit by person | Show who did what, with the product, the model and the tool. |
| 7 | Detect risky behavior | Find known bad patterns, and unusual behavior across conversations. |
| 8 | Respond immediately | Remove access, close a sign-in, and stop a job that is in progress. |
| 9 | Sandbox test of MCP servers and skills | Run each MCP server and each skill in a sandbox, before an admin accepts it. |

All nine requirements use two abilities: to **record** what occurs, and to **prevent** an action before it occurs.

### Three facts about one action

An AI agent asks to change a record in another system. There are three different facts:

1. **The request.** The conversation shows it.
2. **The decision.** Something permitted the action or refused it.
3. **The result.** Only the other system can show if the record changed.

What the records show:

- **Fact 1.** The browser in the Lucidio app sees the request and the person's approval.
- **Facts 2 and 3, for tools that connect through the MCP proxy (from phase 2).** The proxy makes the decision. It sees the answer of the other system.
- **Facts 2 and 3, for other tools.** Only the vendor's logs can show the decision. The browser sees the answer of the other system only if the page receives it, and possibly only a part of it. Phase 0 task 14 shows how much.

## Threats

| Threat | In the plan? | Main control |
|---|---|---|
| An AI agent that is compromised. Example: hidden instructions in a document or in tool data change what it does. | Yes | The MCP proxy (from phase 2), the approval check and the detections |
| An AI agent that acts outside its task. | Yes | The action check and the approval check |
| An employee's mistake. Example: a credential in a prompt. | Yes | The detection of secrets and personal data in the text, in the Lucidio app (from phase 1.25) |
| An AI agent or an extension in the employee's usual browser that reaches the AI products. | Partly | The Lucidio app keeps its sessions separate. Only the lock stops the work account in other browsers. |
| An attacker who controls a Lucidio service: the download page of the app (from phase 1), the relay or the control service (from phase 2). | Partly | Signed app versions. The relay holds no tool tokens. Short token lives, and blocking from phase 3. See "Risks". |
| An employee who attacks the Lucidio app on purpose. | No | The employee controls the laptop. |
| An attack on the vendor or on the model. | No | The vendor's responsibility. |

### Threats and detections

This table shows which detection finds which threat, and the first phase of each. "Detections" describes each detection.

| Detection | A compromised AI agent | An AI agent outside its task | An employee's mistake |
|---|---|---|---|
| A secret or personal data in the text | — | — | Phase 1.25, in the browser |
| A bulk upload, or an unusual volume | Phase 2, for tool calls at the proxy | Phase 2, for tool calls at the proxy | Phase 1.25, in the browser |
| A model or an action that the policy does not permit | Phase 2, the action at the proxy | Phase 2, the action at the proxy | Phase 1.25, the model in the browser |
| A tool call that is different from the approved action | Phase 2, at the proxy | Phase 2, at the proxy | — |
| Suspicious tool calls by the agent | Phase 1.25, in the browser, after the event. Phase 2, at the proxy | — | — |
| A change in the tools of a tool server | Phase 2, at the proxy | — | — |

"—" means that the detection is not for that threat.

The two threats that the plan covers partly have no detection:

- **An AI agent or an extension in the employee's usual browser.** The detections run only in the Lucidio app. They do not see other browsers.
- **An attacker who controls a Lucidio service.** No detection is for this threat. But a false tool call from the relay also goes to the proxy on the laptop. Thus from phase 2, the proxy detections also check it.

What the detections do not find:

- **Before phase 1.25.** No detection runs. A secret in a prompt reaches the log tools as it is. See "Risks".
- **Before phase 2.** The browser sees only the tool calls that the page receives, and only after the event. Thus most detections against a compromised agent come with the proxy. See "What phase 1 shows and does not show".
- **Built-in connectors.** Their calls do not go through the proxy. Thus the proxy detections do not check them. The admin turns off the built-in connector for each tool that needs the check.
- **An action with no approval question.** The vendor decides when the product asks. With no approval, the detection "A tool call that is different from the approved action" has nothing to compare.
- **The content of an upload.** The app records only the name, size and type of an upload. Thus the detection of secrets and personal data does not check the file.
- **Before phase 3.** No detection stops an action. The vendor gets the prompt, and the tool call runs.

## Principles

These principles guide the product. The table says if each one is an advantage over competitors and over the vendors' own controls. The appendix gives the evidence.

| # | Principle | Advantage? | Why |
|---|---|---|---|
| 1 | The employee keeps the vendor's own interface. Lucidio does not replace it. | No. It is necessary. | Browsers, extensions and gateways also keep the vendor's interface. |
| 2 | One installation gives access to the AI products and their tools. Later, it also controls desktop agents. | Possibly. | An extension cannot control a desktop agent. Island also has products for the browser and for the laptop. |
| 3 | Conversation text and tool tokens stay inside the company. Lucidio holds the policy and the facts that it needs to operate. | Yes, against web gateways and browsers in a vendor's cloud. | Their clouds decrypt the customer's AI traffic. Lucidio's relay sees tool calls on their way, but keeps no tool inputs or results. MCP gateways also see tool calls on their way. |
| 4 | Lucidio has one integration for each AI product, in depth. | Yes, if we keep each integration current. | Gateways use general checks for thousands of products. Lucidio can use the product's own terms: models, actions and approvals. |
| 5 | One record format and one response for all vendors. | Yes, for products that competitors do not include. Possibly for the response. | No competitor names WRITER. We did not look for a response across vendors in the competitor research. |
| 6 | The vendor enforces where it can. Lucidio adds only what the vendor cannot do. | This is a rule, not an advantage. | The vendors enforce group rules at the source. The MCP proxy uses the vendors' own feature for custom connectors. |
| 7 | Lucidio knows the model and the approval, and uses them before an action. | Possibly. Phase 0 tests it. | The system that receives the action cannot see them. In Lucidio, the browser and the proxy are in one app. We did not test the match between them. Island has a browser and an MCP gateway. We did not check if it joins the two. |
| 8 | The AI sessions are separate from the employee's usual browser. | Yes, against browser extensions. | An extension shares the browser with other extensions and with browser agents. Enterprise browsers also keep sessions separate. |
| 9 | The AI vendor holds only a connector token, not the tool tokens. | Yes, against built-in connectors. | With a built-in connector, the vendor holds the token for Gmail or for the CRM. With Lucidio, the control service can revoke the connector token at any time, and the proxy checks it. |

Principle 3 is the main message for a buyer. A customer does not want its AI conversations at one more third party.

### What we must not claim

- **"Nothing to install."** The Lucidio app needs an installation on each laptop.
- **"One person can deploy it."** In phase 1, each employee of the group installs the app, and a log tool must accept the records. From phase 2, pilot mode also needs one step by the identity provider admin. The full product needs IT and the vendor admins.
- **"All parts are on the laptop."** In phase 1, the app gets its signed versions from Lucidio. From phase 2, the relay and the control service are central. With the lock, the exit address is central too.
- **"Lucidio stores nothing."** From phase 2, the relay sees tool calls and results on their way, and keeps their facts. The control service keeps detection events that name a person.
- **"Tool calls work when the laptop is closed."** A call to a closed laptop returns an error.
- **"We see everything." "We see full tool inputs and results without the MCP proxy."** The app sees what the employee sends and reads, and, from phase 2, the full tool calls that go through the proxy. For other tools, it sees only what the page receives. Raw tool results and background jobs can stay in the vendor's cloud. For example, ChatGPT's page gets only the start and the end of a subagent, and its final response when the employee opens it.
- **"We save skill files."** The phases before phase 3 record skill events only. Copies of skill files come later.
- **"We record each skill change, and who made it."** The app records the changes that the employee makes in the app. A change by an admin or by another person shows only as a different list, the next time that the app loads the list. That record possibly does not say who made the change.
- **"We block risky actions."** Blocking comes in phase 3. The phases before it record only.
- **"We make the product ask for approval."** The vendor decides when the product asks. The proxy can put a write mark on a tool, and the vendor can use that mark. The mark is not a guarantee.
- **"We stop each risky action immediately."** Later, this is possible in the app, at the proxy and at the relay. A change of group takes some minutes, and a job in progress continues.
- **"We protect against an employee who attacks the app."** This is not in the threat list.
- **"No proxy."** With the lock, the browser's traffic leaves through the exit address. Tool calls pass through the relay.
- **"We change employees to a less expensive model."** This is not possible for web products with a price for each seat.

### What can remove the advantage

- **Vendor hooks.** Claude Enterprise lets a customer server permit or refuse each prompt and tool call. If OpenAI and WRITER add a hook, the checks in the app and the proxy are less necessary.
- **An enterprise browser at the customer.** A customer with Island or with Palo Alto's browser possibly does not want a second app.
- **An existing MCP gateway.** A customer with an MCP gateway already has a central place for tool calls.

## Phases

The work is in phases. From phase 1, each phase gives a release that a customer can use.

| Phase | Name | What it gives | Build items |
|---|---|---|---|
| 0 | Tasks before the build | The facts that decide the details of each phase. Each task names the phase that needs it | — |
| 1 | Local Only | ChatGPT monitoring with the Lucidio app only, end to end. Checks 1, 2 and 4 in observe mode, and check 3 after the event. Tool records and skill records from the browser. Records to OTEL | 1 and 3 |
| 1.25 | Detections | The detections in the browser, in observe mode. Check 5, recorded | 5 in the browser |
| 1.5 | WRITER | Phases 1 and 1.25 for WRITER, with the Lucidio app only | 3 and 5 for WRITER |
| 2 | MCP | The relay, the MCP proxy and the control service. Full tool inputs and results for custom connectors. Check 3 at the proxy, in observe mode. Accepted tool lists | 2, 4, and 5 at the proxy |
| 3 | Blocking | The checks in the path, then blocking and step-up. The five checks, enforced | 7 |
| 4 | Response | Response levels, and the response through the identity provider | 8 |
| 5 | Desktop agents | Local visibility, then the box | 9 |

- **The phases before phase 3 are visibility.** They record only. Blocking starts in phase 3.
- **The first pilot starts after phase 1.** See "Pilot mode".
- **Phase 2 starts after phase 1.5.** Then the MCP work covers ChatGPT and WRITER.
- **The order after phase 2 is a proposal.**
- **The lock** (build item 6) is not in phase 1. We decide its phase after the first pilot (open decision 4).
- **The console add-on and the other parts in "Later"** have no phase yet.

## Phase 0: tasks before the build

Phase 0 uses what the customer has today. We do these tasks with Charles. The "For phase" column names the phase that needs the result. We do the tasks for phase 1 first. The WRITER part of each task is for phase 1.5.

| # | Task | What we do | What it tells us | For phase |
|---|---|---|---|---|
| 1 | Plans, laptops and log tools | Confirm the enterprise plan of each product, with single sign-on and group sync. Ask which operating systems the laptops use. Ask how the customer installs software. Ask which log tools the customer uses, and if laptops outside the office can send records to them. Ask where the console must run, later. | If the vendor controls are available. Which operating system is first. If the log tools accept OTEL from each laptop. Where the console must run. | 1 |
| 2 | Priorities | Ask Charles to rank the nine requirements. Ask which actions must have approval. Ask which tool servers and built-in connectors the agents use. Ask which desktop agents are important, and when. Ask who must give permission for a free tool, and who can install it. | Which checks, detections and tool servers are most important. How soon the box for desktop agents is necessary. If pilot mode is possible at this customer. | 1 |
| 3 | Control by hand | Write a test policy for two groups. Set it by hand in both products. Make a restricted group. Set one write tool to "always ask". | If the vendor settings can do the control, the approval and the Restricted level. | 1, and 4 for the restricted group |
| 4 | Logs by hand | Do a scripted test in both products. Get the logs. In each record, look for the person, the conversation, the model, the tool and the text. | What the vendor's logs add to an investigation. | 1 |
| 5 | Model and approval in the site | In each product, select a model and cause an approval question. Look at what the site sends and shows. | If the Lucidio app can read the model and the approval question. | 1 |
| 6 | Tool call through a test relay | Run a test relay and a test MCP server. Add it as a custom connector in both products. Call a read tool and a write tool. Record what each call contains, and its time. | If the product asks before a write. If we can match a call to an approval question. If the delay is acceptable. | 2 |
| 7 | Response by hand | Move a test user between groups in the identity provider. Measure the time until each product applies the change. | If the response across vendors is possible, and its speed. | 4 |
| 8 | Network and web gateway | Do tasks 3 and 4 again with only the customer's web gateway. Check if the network lets the app keep a WebSocket open to the relay. | What the gateway already records and blocks. If the app can reach the relay. | 1 and 2 |
| 9 | Investigation by hand | Give an admin the name of a person and a date. Measure the time to find what that person did in both products. | The baseline for the product. | 1 |
| 10 | Vendor questions | Send each vendor the questions in the coverage matrix. | If the vendor permits its web app in an app with its own browser. If a program can set the settings. | 1 |
| 11 | Sign-in in a test app | Open each product in a test app that has its own browser. Sign in with the customer's sign-in method. Find how the page names the workspace of the account. | If sign-in and passkeys work in the Lucidio app. If the app can tell a work account from a personal account with the same email. | 1 |
| 12 | Jobs with no person present | Ask which scheduled jobs and long agent tasks the groups use. Look at their schedules. | How often a closed laptop will cause an error. | 2 |
| 13 | A client in each tool | Try to register a sign-in client in Google and in the CRM, as the customer and as Lucidio. | Which tools review a client, and how long the review takes. | 2 |
| 14 | Connectors in the browser | In ChatGPT Enterprise and WRITER, run a built-in connector and a custom MCP server. Run one read that runs with no question, and one write that asks for approval. Read all the browser traffic. Check if it shows the tool name, the full inputs, the raw results and background calls. | What the browser sees with no MCP proxy. Thus what phase 1 can record of tool calls. | 1. The custom MCP server: 2 |
| 15 | Skills in the browser | In ChatGPT Enterprise and WRITER, read the browser traffic for three things. A person opens the list of skills. A person installs, uploads, imports (from GitHub in WRITER), edits or removes a skill. A person uses a skill, or the agent selects one. Check if the traffic has the files of a skill, or if only the vendor's export gives them. | Which skill events phase 1 can record reliably. If the browser shows when the agent selects a skill. Which IDs name a skill, its version and its scope: personal, workspace or GitHub. How to get the files of a skill later. | 1 |

Task 6 uses test code that we write. It is not product code. Tasks 11, 14 and 15 can use the app from the browser capture spike. For tasks 14 and 15, a test build of the app records the traffic, with these rules:

- Use a test workspace or test accounts, with test prompts and test files only.
- Keep no header value and no cookie. Replace tokens and IDs.
- Delete the raw traffic after we write the test samples.

Tasks 5, 11, 14 and 15 need a ChatGPT Enterprise workspace in which we are an admin, with a built-in connector and skills. The spike had only a personal account. We use a test workspace from Charles (decided on 7 December 2026), and these tasks wait for it. Their WRITER parts need a WRITER workspace. We ask Charles for it after phase 1.25.

Task 6 has its own [plan](../tracks/phase0/test-relay/phase0-task-6-test-relay.md). Its items 1 to 6 are done: a test relay and a test MCP server, with a dry run on Render. Its live run in ChatGPT (item 7) waits for phase 2. That run also records the browser traffic, and thus gives the custom MCP part of task 14.

### What Phase 0 can change

| Phase 0 result | Effect on the plan |
|---|---|
| Sign-in does not work in an app that has its own browser. | Use the fallback in "Other approaches": a launcher that opens the customer's own browser. |
| Most of the customer's laptops use Windows (task 1). | Examine open decision 5 again: the Windows installer can come first. The app's code is the same, because Electron is the browser on each system. |
| The customer cannot install the app on some laptops. | In phase 1, the app makes no records for those people. From phase 2, they cannot use the connectors through Lucidio. A browser in Lucidio's cloud is a later option for them. |
| The customer's log tools do not accept OTEL. | Add a second record format for those tools. |
| Many tool calls arrive when laptops are closed. | Examine a central MCP proxy that the customer operates, for those jobs. |
| A tool does not accept a client from Lucidio, or its review takes too long. | The customer registers its own client in that tool. |
| Desktop agents are important soon. | Start phase 5 (desktop agents) earlier. |
| The site does not show the model or the approval question in a stable form. | For that vendor, that check becomes a detection after the event. |
| We cannot match tool calls to approval questions reliably. | The approval check for tool calls waits for a better method. |
| Charles does not put these checks near the top. | Examine the plan again before build item 3. |
| The page does not name the workspace of the account (task 11). | The records cannot tell a work account from a personal account with the same email. Write this as a limit. Only the lock keeps personal accounts out. |
| Task 14 shows what the browser sees of connector calls. | Phase 1 records what the browser sees. If this is very little, write the limit in the log structure, and examine if phase 2 must come sooner. |
| The browser does not show when the agent selects a skill. | Phase 1 records the list of installed skills, the changes in the browser and the skills that a person selects. Write the automatic use as a limit for that vendor. |

## Phase 1: Local Only

Phase 1 is the first release. It shows what employees and AI agents do in ChatGPT, with the Lucidio app only. It has no relay, no MCP proxy and no control service. It does not block. Pilot mode is phase 1 for one group. The first pilot starts after phase 1.

| Topic | In phase 1 | Not in phase 1 |
|---|---|---|
| Products | ChatGPT Enterprise. Work accounts only | WRITER: phase 1.5. Other AI products. Personal accounts |
| Apps | The web app, in the Lucidio app | Desktop agents: phase 5 |
| Laptops | macOS | Other operating systems, phones and tablets |
| Person | The account of the AI product, and its workspace (Phase 0 task 11) | The app's own sign-in: phase 2 |
| Checks | Checks 1, 2 and 4 in observe mode, and check 3 after the event | Check 5, the detections: phase 1.25. Check 3 before the action: phase 2. The checks in the path, and blocking: phase 3 |
| Policy | A policy file for the laptop's group, in a system folder that only an admin can change | The control service and the admin screen: phase 2 |
| Records | The app sends them to the company's OTEL. They have the facts and the text, unless the policy turns off the text | A store of records and an investigation screen: the console add-on |
| Lucidio's cloud | A download page for the signed versions of the app. No Lucidio service runs while the app works | The relay and the control service: phase 2 |
| Lock | — | Its phase comes after the first pilot (open decision 4) |
| Distribution | MDM sends the app and each new version. In pilot mode, the person installs them | Updates through the control service: phase 2 |
| Price | Free | The paid tier |

### What phase 1 shows and does not show

| Topic | Phase 1 shows | Phase 1 does not show |
|---|---|---|
| Conversations | The person, the AI product, the model, the prompts and the answers. The name, size and type of each upload. The notes that the page shows while the model works | The content of an upload. Hidden reasoning |
| Approvals | Each approval question, the action that it names and the person's answer, if Phase 0 task 5 shows them | |
| Tool calls | Each tool call that the page receives, with what the page receives of the inputs and the result. This can be a tool of the vendor, for example web search, or a built-in or custom connector. Each tool record has the source `browser` | The full inputs and the raw results. The calls that the page does not receive, for example background jobs. A check before the vendor's cloud runs the call. These come with the MCP proxy in phase 2 |
| Skills | The list of installed skills, when the page loads it. Each install, upload, edit or removal that the person makes in the app. Each use that the person selects, and the agent's choice if Phase 0 task 15 shows it | Copies of skill files. Who made a change outside the app |

The log tools compare the lists of skills over time. Open decision 16 decides how often the app records the full list.

### Work for phase 1

This is the order of the work for ChatGPT. The [phase 1 checklist](../tracks/phase1/checklist.md) shows the status of each item.

1. **Done: the browser capture spike.** ChatGPT opens in the app's browser. The app writes one line to a local log for each prompt, answer, tool call, file and error, with the account email. A test build records the traffic. See the [spike](../tracks/phase1/browser-capture/lucidio-app-browser-capture.md).
2. **Ask Charles for an Enterprise test workspace,** with a built-in connector and skills, in which we are an admin.
3. **While we wait for the workspace:**
   - the Phase 0 tasks for phase 1 that need no workspace, with Charles: tasks 1, 2, 3, 4, 8, 9 and 10;
   - build item 1: the macOS installer and the signed versions;
   - the parts of build item 3 that need no workspace: the policy file, the `source` field and the records to OTEL.
4. **In the workspace:** Phase 0 tasks 5, 11, 14 and 15, with the test build that records the traffic. Then the rest of open decision 16: the contract of the new records.
5. **The rest of build item 3:** the checks in observe mode, and the tool records and the skill records from the browser.
6. **The phase 1 tests** in "Tests". Then the first pilot.

### Observe mode

- **Until phase 3, the browser checks read the traffic and do not hold it.** The decision is always "permit", and the app makes a record. The MCP proxy of phase 2 is in the path, because each call goes through it.
- **The record says what the policy would decide.** This shows the value, and the rate of incorrect detections, before blocking starts.
- **From phase 2, some controls enforce from the start, because the design needs them.** The relay checks each connector token. It refuses tool servers that the customer did not accept. The proxy shows only accepted tools.
- **Phase 3 puts the request checks in the path.** It measures the delay that each check adds before blocking starts. Then the admin changes the policy to start blocking, with messages to the employee and step-up (build item 7).

## Phase 1.25: Detections

Phase 1.25 adds the detections in the browser (build item 5), in observe mode. It is an update of phase 1, for ChatGPT. It does not block.

- **The detections:** the four browser detections in "Detections". They find secrets and personal data in the text, and a bulk upload or an unusual volume. They also find a model or an action that the policy does not permit, and suspicious tool calls by the agent, after the event.
- **From phase 1.25, a record never contains a secret or personal data that a detection finds.** It contains a masked form. In phase 1, the text goes as it is.
- **Before phase 1.25:** a spike selects the library for secrets and personal data. See "Detections" and the [DLP library spike](../tracks/phase1/dlp-library/dlp-library-spike.md).
- **The numbers:** the first pilot gives the data to set the limits of open decision 9.
- **The admin finds incorrect detections in the records.** The mark in the admin screen comes in phase 2.

## Phase 1.5: WRITER

Phase 1.5 gives phases 1 and 1.25 for WRITER, with the Lucidio app only. It comes before phase 2.

- **The Phase 0 tasks in WRITER:** the WRITER parts of tasks 3, 4, 5, 11, 14 and 15. They need a WRITER workspace. We ask Charles for it after phase 1.25.
- **The app reads WRITER's site,** and makes the same records as for ChatGPT. WRITER adds its own parts, for example the import of a skill from GitHub.
- **Phase 2 starts after phase 1.5.** Then the MCP work covers both products.

## Phase 2: MCP

Phase 2 adds the relay, the MCP proxy and the control service (build items 2 and 4). Custom connectors then go through the MCP proxy on the laptop. This is the main control against a compromised agent (see "Threats"). Phase 2 starts after phase 1.5. It does not block.

| Topic | In phase 2 |
|---|---|
| Products | ChatGPT and WRITER |
| Tools | Custom connectors through the MCP proxy, with full records. Split sign-in: the tool tokens stay on the laptop. Accepted tool lists (requirement 1). Keep-awake |
| Checks | Check 3 at the proxy, in observe mode. The proxy part of checks 4 and 5. The check for a different call |
| Control service | The policy, the accepted tool lists, the admin screen, the employee's sign-in to the app and the connector sign-in |
| Detections | Also at the proxy. The admin marks incorrect detections in the admin screen |

What phase 2 adds to the records:

- **For each tool call through the proxy:** the person, the AI product, the tool server, the tool, the inputs, the result and the approval.
- **The source of each tool record:** `browser` (partial: only what the page receives) or `mcp-proxy` (the full inputs and result). A call at the proxy does not name the model or the approval. The app gets them from the browser, and marks them as "matched", not as certain. In the same way, it links the proxy's record of a call to the browser's record of the same call. Thus one call can have two tool records. Open decision 16 decides how a log query counts the call one time.


## The product

The sections from "An example policy" to "Updates of the app" describe the product after phase 2. "The parts" says which phase adds each part.

### An example policy

| Group | AI product | Model | Action | Approval |
|---|---|---|---|---|
| Finance | ChatGPT Enterprise | Model A only | Make an email draft | Not necessary |
| Finance | ChatGPT Enterprise | Model A only | Send an email | The person must approve |
| All other groups | All products | All models | Send an email | Refused |

No vendor can express these rules across products. "How each check works" says where Lucidio enforces each part.

### The parts

| Part | Where | From phase | What it does |
|---|---|---|---|
| Browser | In the Lucidio app | 1 | It has its own sign-in state. It shows the AI products that the company selects. It sees what the employee sends before the vendor gets it, and what the vendor returns. |
| MCP proxy | In the Lucidio app | 2 | It receives each tool call. It checks the call and records it. It calls the real tool server with the person's own tool token. The app runs in the background, thus the proxy works when the app's window is closed. |
| Relay | Lucidio's cloud | 2 | It receives each tool call at the connector address. It checks the connector token and sends the call to the person's main laptop over a WebSocket. It answers the vendor's request for a tool list from the accepted copy. It keeps no tool inputs, results or tool tokens. |
| Control service | Lucidio's cloud | 2 | It holds the policy and the accepted tool lists, and sends a copy to each app. It signs in each person to the connectors and issues the connector tokens. It says which app version each laptop gets. It has the admin screen. Later, it changes groups in the identity provider. |
| Download page | Lucidio's cloud | 1 | It gives the signed versions of the app. In phase 1, IT gets each version from it and sends it with MDM. It gets no customer data. |
| Exit address | Lucidio's cloud, or the customer's network | Open decision 4 | Only with the lock. The app's browser reaches the AI products through it. It accepts traffic only from the customer's apps. It sees only encrypted traffic. |

### How the parts connect

This flow starts in phase 2. In phase 1, the browser records what the page receives, and the app sends the records to the company's log tools.

```mermaid
sequenceDiagram
    participant C as Control service<br/>(Lucidio cloud)
    participant B as Browser<br/>(Lucidio app)
    participant V as AI agent<br/>(ChatGPT or WRITER)
    participant R as Relay<br/>(Lucidio cloud)
    participant P as MCP proxy<br/>(Lucidio app)
    participant T as Tool server<br/>(for example Gmail)
    participant L as Company log tools

    C->>P: Policy and accepted tool lists
    P->>R: The app opens a connection and keeps it open
    B->>V: 1. Prompt, and the approval if the product asks
    V->>R: 2. Tool call at the connector address
    R->>P: 3. The relay sends the call to the correct laptop
    P->>P: 4. The proxy checks the call
    P->>T: 5. The proxy calls the tool with the tool token
    T-->>P: Result
    P-->>R: Result
    R-->>V: Result
    P->>L: 6. Record of the action
```

1. **The employee works in the browser of the Lucidio app.** The browser sees the prompt, the model and the answer. If the product asks for approval, the browser keeps the answer on the laptop.
2. **The AI agent calls a tool** at the connector address. The call carries the connector token.
3. **The relay checks the token.** It sends the call to the person's main laptop, through the WebSocket that the app opened from inside the company network.
4. **The MCP proxy checks the call:** the token, the inputs against the accepted tool list, the session, the model and the approval. In phase 2, it permits the call and records what the policy would decide.
5. **The proxy calls the real tool server with the person's tool token.** The result goes back the same way.
6. **The app sends a record of the call and the result** to the company's log tools.

- **The match is on the laptop.** The browser and the proxy are in one app. Phase 0 task 6 measures how exact the match is.
- **A call that is different from the approval.** The proxy compares the call with the approved action. This finds an agent that asks for one thing and does a different thing.
- **A call with no browser session.** The laptop is on, but the person has no session, for example during a scheduled job. The policy says what the proxy does. See open decision 3.
- **A closed laptop.** The relay returns an error. See "When the laptop is closed".
- **Tools that do not connect through the proxy.** They get the checks of the browser only.
- **The lock.** With the lock, the browser's traffic to the AI product also leaves through the exit address. The diagram does not show this.

### How each check works

| # | Check | Browser | MCP proxy | Limit |
|---|---|---|---|---|
| 1 | Person | The browser reads the account of the AI product, and its workspace. From phase 2, the employee also signs in to the app with the work account. | The connector token names the person. | A person can use the connectors only from a laptop with the app. |
| 2 | Model | The browser sees the model that the employee selects. | A tool call does not name the model. The proxy gets it from the browser, in the same app. | If the vendor selects the model automatically, the app sees "automatic". |
| 3 | Action | The browser sees the action in the approval question, and in the tool calls that the page receives. | The proxy sees each call before the tool server gets it. It also sees the result. | The proxy sees only the tools that connect through it. The browser cannot stop a call that the vendor's cloud runs. It sees only what the page receives. |
| 4 | Approval | The browser sees the approval question and the employee's answer. | The proxy compares each call with the approved action. | The vendor decides when the product asks. |
| 5 | Detections | The app runs the detections on what the employee sends and reads. | The app runs the detections on tool calls and tool data. | Desktop agents are a later part. |

- **Record.** The app makes a record of each check: the person, the model, the action, the approval and the time.
- **How the browser sees.** The app reads each network request in the browser, outside the page's code. The page cannot stop this.
- **The phases.** Check 5 in the browser starts in phase 1.25. The MCP proxy column starts in phase 2. Until phase 3, each check only makes a record. From phase 3, the browser can block a request, and the proxy can refuse a call.
- **When a check cannot read the site.** The app gives a warning. See open decision 2.

### Tool servers and tool lists

Each tool server is a separate custom connector. Its connector address is at Lucidio. Two examples:

- `acme.mcp.lucidio.ai/workspace.google.com/mcp` for Gmail
- `acme.mcp.lucidio.ai/api.salesforce.com/mcp` for a CRM

The design for the tool lists:

- **Real tools.** The AI product sees each tool server's real tools, descriptions and icon. The model uses them well, and approval questions make sense to the person.
- **One connector for each tool server.** Thus the vendor's own controls work for each connector. An admin gives each connector to selected groups. ChatGPT's read and write switches work for each action.
- **How a list reaches Lucidio.** An admin connects each tool server one time in the app. The app reads the tool list and sends it to the control service. The list contains no tool data.
- **An accepted copy of each list.** The admin accepts the copy in the admin screen. The relay answers the vendor from that copy.
- **A change in a list.** The proxy compares each tool server's current list with the accepted copy. A change waits until the admin accepts it, and a detection fires.
- **A second review in ChatGPT.** ChatGPT keeps each list fixed until an admin publishes an update.
- **A check of descriptions.** Descriptions can carry hidden instructions. The control service marks text that looks like instructions, before the admin accepts the list.
- **Read and write marks.** Lucidio sets the mark where the tool server's mark is missing or wrong. The vendor's approval question depends on it.
- **Only accepted tool servers.** The relay refuses each address that is not on the customer's list. Thus the relay cannot become an open path to any server.
- **One host for each customer.** It separates customers.
- **Program interfaces with no MCP server.** For these, Lucidio generates typed tools.

### Sign-in to tools

Each tool call uses two separate tokens.

| Token | Between | Where it is |
|---|---|---|
| Connector token | The AI product and Lucidio, for one connector address | At the AI vendor. The relay and the proxy check it. |
| Tool token | The MCP proxy and the tool server | On the laptop, in the system's secure store |

1. The admin adds the connector, with a sign-in for each person.
2. On first use, the AI product asks the person to sign in. The person uses the company identity. The control service issues a connector token for that one address.
3. The proxy has no tool token yet. It tells the agent to connect the tool, and the app shows the request.
4. The person connects the tool one time in the app. The app signs in to the tool server as its own client.
5. After that, the tool token never leaves the laptop.

- **The person keeps the same permissions** as with their own account.
- **Employees use their own work accounts in the AI products.** Lucidio stores no vendor passwords.
- **Each tool needs a registered client.** See open decision 7.
- **One main laptop for each person, in phase 2.** The relay sends the person's calls to that laptop. A second laptop must connect each tool again.
- **A lost laptop has tool tokens on it.** The customer revokes them in each tool. The control service tells the app to delete them.

### When the laptop is closed

- **A tool call to a closed or offline laptop returns an error.** The relay counts these errors.
- **The app keeps the laptop awake while an agent works.** It starts when the page shows an agent task in progress. It continues for some minutes after each tool call.
- **This stops idle sleep only.** When the person closes the lid, the laptop sleeps.
- **The screen still turns off and locks as usual.** Only the system stays awake.
- **The app stops this after a time limit.** It also stops on battery, below a percentage that the admin sets.
- **The app cannot know about a scheduled job before it starts.** A job that starts while the laptop sleeps gets an error. Phase 0 task 12 measures how often this occurs.

### Where the data is

This table is the source for each claim about data.

| Data | Where it is | Does Lucidio hold it? |
|---|---|---|
| The sign-in state for the AI products | In the app, on the laptop | No |
| Conversation text: prompts, uploads and answers | On the laptop | No |
| The counts for the volume baseline, from phase 1.25 | On the laptop, for 30 days. They have no text | No |
| The records, also the skill records | The customer's log tools | No. With a console that Lucidio hosts: yes |
| Tool inputs and results | They pass through the relay to the proxy | No. The relay sees them on their way, but does not keep them |
| Tool tokens | On the laptop | No |
| Connector tokens | At the AI vendor | Lucidio issues them and can revoke them. They work only through the relay |
| The facts of each tool call: time, customer, person, tool server and result | The relay | Yes, for a limited time. See open decision 11 |
| The policy and the accepted tool lists | The control service | Yes |
| Detection events: the person, the detection and the time | The control service | Yes. They contain no conversation text |
| The state of each app: its version, and if it is online | The control service | Yes |
| Browser traffic, with the lock | It passes through the exit address | No. The exit address sees only encrypted traffic |
| Copies of skill files, later | The customer's file store | No |

- **By default, a record has the facts and the text.** The customer can turn off the text in the policy, for each group. See open decision 10.
- **From phase 1.25, a record never contains a secret or personal data that a detection finds.** It contains a masked form. In phase 1, the text goes as it is.
- **The app keeps a record on the laptop only until the company's OTEL accepts it.**
- **Vendor logs go directly to the customer's log tools.** Lucidio gets them only if it hosts the console.
- **In phase 1, Lucidio holds none of the data in this table.**

### The admin screen

The control service has a screen for the security admin. It comes in phase 2. In phase 1, the admin uses the records in the company's log tools. The screen shows five things:

- **The policy.** The admin writes and changes the rules.
- **The tool lists.** The admin accepts the copy of each list.
- **Detection events.** Each event names the person, the detection and the time. The admin can mark an event as incorrect.
- **Response levels.** Later, the admin sees the level of each person and confirms each change.
- **The apps.** The screen shows the version of each app, and if it is online.

The admin screen shows no conversation text and no tool data. For these, the admin uses the company's log tools. Later, the console add-on gives an investigation screen.

### Response levels

Response levels come in phase 4. Before that, a detection makes a record and, from phase 2, an event.

| Level | Meaning | How |
|---|---|---|
| Normal | The person has the usual access. | The person is in the usual group. |
| Restricted | The person has fewer models and read-only tools. | The proxy refuses the person's write actions. The control service moves the person into a restricted group. An admin makes that group one time in each product. |
| Suspended | The person has no access. | The app ends the person's sessions. The relay refuses the person's tool calls. The control service removes the person from all groups that give access. |

A detection in one product changes the level in all products.

- **From a detection to a response.** The app sends a detection event to the control service. The control service changes the level.
- **Confirmation by an admin.** At the start, an admin confirms each change of level. Later, the customer can make trusted detections automatic.
- **Immediate block.** The relay applies a new level immediately, also when the laptop is closed. The app applies it when it is online.
- **Change of group.** It takes some minutes. Phase 0 task 7 measures it. It applies to built-in connectors. A job in progress continues.
- **ChatGPT.** Roles add permissions. Thus the control service must remove the person from the usual group. It is not sufficient to add the restricted group.

### Detections

This is the list. The detections in the browser come in phase 1.25, and the detections at the proxy in phase 2. Open decision 9 sets their limits and definitions. "Threats and detections" shows which threat each detection finds.

| Detection | Browser | MCP proxy | Proposed response, later |
|---|---|---|---|
| A secret or personal data in the text | Yes, in all text of a record. From phase 3, before the vendor gets a prompt | No | Block the request. Tell the employee why. |
| A bulk upload, or an unusual volume | Yes | Yes, for tool calls | Restrict the person. |
| A model or an action that the policy does not permit | The model for each request | The action for each tool call | Block the request or refuse the call. |
| A tool call that is different from the approved action | Gives the approved action | Yes | Refuse the call. Restrict the person. |
| Suspicious tool calls by the agent | After the event, for tool calls that the page receives | Yes | Refuse the call. Restrict the person. |
| A change in the tools of a tool server | No | Yes, against the accepted copy | Refuse calls to that tool server. |

- **Secrets and personal data.** Before phase 1.25, a spike selects a well-known library for secret detection and data loss prevention (DLP). The library runs in the app and sends no text out. It does not check if a key is live, because that sends the key to its provider. It checks all text of a record: prompts, pasted text, answers, and the tool inputs and results that the page receives.
- **Volume, with a baseline for each person.** The app keeps counts for each day on the laptop, for 30 days, with no text. For the first 2 weeks, the fixed limits in the policy apply. Then a large change from the person's usual day is a detection. Each laptop has its own baseline.
- **Suspicious tool calls, after the event.** Two rules. In one turn, the agent reads content that other people can write, and then calls a write or send tool. Examples of such content are a web page, an uploaded file, and an email or a document from a connector. Or a tool input has a secret or a long encoded string, for example in a web address that the agent opens.
- **A would-block result of checks 2 to 4 is also a detection:** "a model or an action that the policy does not permit".
- **Until phase 4, each detection makes a record.** From phase 2, it also makes an event in the admin screen. The response column is for phase 3 and later.
- **Vendor logs.** They are a second source for an investigation. The detections do not use them. The console add-on can use them later.
- **Detections that compare many employees.** They are not in the app. The customer's log tools can do them with the records. The console add-on has them later.

### Who does what

| Who | What they do |
|---|---|
| Security admin | Writes the policy. Accepts each tool list. Selects the detections. Marks incorrect detections. Later, confirms each change of level. Searches the records in the company's log tools. |
| IT admin | Installs the Lucidio app with MDM. Registers the app and the control service in the identity provider. Gives the app the address of the company's OTEL. Sets the roles, the groups and the approval settings in each vendor's admin pages. Adds a custom connector for each tool server. Registers a client in each tool, if the customer owns the clients. Turns off the built-in connectors that the proxy replaces. |
| Vendor | Enforces its settings. Asks the person for approval. Calls the connector address. Writes its logs. |
| Lucidio | Makes and updates the Lucidio app. Operates the relay and the control service. |
| Employee | Opens the Lucidio app and selects an AI product. Uses the vendor's own interface. Signs in to each connector, and connects each tool one time. Approves actions when the product asks. |

In phase 1, the security admin writes a policy file for each group. The IT admin sends the app, each new version and the policy files with MDM. The other work in this table starts in phase 2.

### What each requirement gets

The product covers requirements 1 to 6, and parts of 7, 8 and 9. The [coverage matrix](coverage-matrix.md) gives what each vendor does today, and the vendor facts that this plan uses.

| # | Requirement | Phases 1 to 1.5 | Phase 2 and later |
|---|---|---|---|
| 1 | Approve MCP servers | Only the vendor's own settings | Each tool server is a connector at Lucidio. The relay accepts only tool servers on the customer's list. An admin accepts each tool list, and a change waits until the admin accepts it |
| 2 | Control model access | The model check for each request, in the browser | From phase 3, a block of the request |
| 3 | Limit tools by user, product and model | A check after the event, of the tool calls that the page receives | The action check for each tool call at the proxy, with the model and the approval. From phase 4, the Restricted level for one person |
| 4 | Inspect inputs | The name, size and type of each upload. From phase 1.25, a check of the text for secrets and personal data | From phase 3, a block of one request, before the vendor gets it. The content of uploads: later |
| 5 | Inspect outputs and actions | A record of what the page receives of each tool call. From phase 1.25, a check of answers | For tools through the proxy: a check of each call, its data and its result. From phase 3, a block before the action |
| 6 | Audit by person | One record format, with the person, the model, the action, the approval and the result. The records are in the customer's log tools | The full tool records of the proxy |
| 7 | Detect risky behavior | From phase 1.25, the list of detections, in the browser | The detections at the proxy. Analysis across conversations is in the console add-on |
| 8 | Respond immediately | — | From phase 4: one response in all products, and an immediate block in the app and at the relay. No stop of a job, but the relay refuses its calls |
| 9 | Sandbox test of MCP servers and skills | Skill records | One place to accept each tool server. Later, copies of skill files, and a sandbox test through a partner |

### Updates of the app

From phase 2, all tool calls through the connectors go through the app. With the lock, all AI use goes through the app too. Thus a bad update can stop AI use in the company. In phase 1 without the lock, a bad update stops only the records. Employees can still use the AI products outside the app.

- **Signed versions.** Lucidio signs each version, with a key that is not on the download page. A fix to the reading of the vendor's page is a new version.
- **A small group first.** Each update goes to a small group of laptops. It goes to all laptops only when that group has no problem.
- **The customer can hold a version.** The customer decides when a new version goes to its laptops.
- **A quick way back.** The laptops can go back to the previous version.

In phase 1, IT does these steps with MDM. The app does not update itself, and no Lucidio service runs while the app works. From phase 2, the control service says which version each laptop gets.

From phase 2, or with the lock, these safeguards also apply:

- **The rules that read the vendor's page are separate from the app.** Lucidio signs them and sends them as data. A change of these rules does not need a new app version.
- **An emergency procedure.** The admin removes the lock by hand in each vendor, for a short time. Employees can then use the AI products without the app. Tool calls through the connectors still need the app.

The admin records who removed the lock, and for how long. Use in that time shows only in the vendor's logs.

From phase 2, without a connection to the control service, the app uses the last policy that it got.

### What the product needs

- The enterprise plan of each product, with single sign-on and group sync.
- Log tools at the customer that accept OTEL, from each laptop, also outside the office.
- From phase 2, a network that permits the app's connection to the relay.
- The IT admin's work in "Who does what".
- A legal check in each country. See "Risks".
- Later, for response levels: an identity provider with a program interface for group members.
- Later, for copies of skill files: a file store that the customer owns.

### Build order

The "Phase" column says which phase has each item. The numbers of the items do not change.

| # | What we build | What it gives | Phase | It depends on |
|---|---|---|---|---|
| 1 | The Lucidio app for macOS: the installer and the signed versions, which IT sends with MDM. In phase 2: the employee's sign-in to the app, and the other update safeguards | The browser | 1 | Phase 0 tasks 1 and 11 |
| 3 | The policy file, and the browser checks in observe mode, with records to OTEL. The tool records and the skill records from the browser | Checks 1, 2 and 4, recorded. Check 3 after the event. Partial tool records. Skill records | 1 | Item 1. Phase 0 tasks 5, 11, 14 and 15. Open decision 16 |
| 5 | Detections in observe mode, and the mark for incorrect detections | Check 5, recorded | 1.25 in the browser. 2 at the proxy, and the mark | Item 3. Open decision 9. Items 2 and 4 for the detections at the proxy and the mark |
| 2 | The control service: the policy, the admin screen and the connector sign-in | The policy and the sign-in, in one place | 2 | Phase 0 task 1 |
| 4 | The relay and the MCP proxy for one tool server, with split sign-in, accepted tool lists and keep-awake | Check 3, recorded. Requirement 1 | 2 | Items 1 and 2. Phase 0 tasks 6, 8, 12 and 13 |
| 7 | The checks in the path, then blocking and step-up | The five checks, enforced | 3 | The phases before it, and the customer's agreement |
| 8 | Response levels, and the response through the identity provider | The response across vendors | 4 | Phase 0 tasks 3 and 7 |
| 9 | Desktop agents: local visibility, then the box | The checks for desktop agents | 5 | Phase 0 task 2 |
| 6 | The lock and the exit address | One permitted way to the AI products | See open decision 4 | Open decision 4 |

Phase 1.5 does build items 3 and 5 again, for WRITER.

### Tests

The numbers are proposals. See open decision 14. The "Phase" column names the first phase that has the test. WRITER adds its own parts in phase 1.5, for example the import of a skill from GitHub.

| Test | Phase | Pass condition |
|---|---|---|
| Person | 1 | Each record of a scripted test names the correct person. |
| Personal account | 1 | A test user uses a personal ChatGPT account in the app. Each record says that the account is not in the company workspace. This test applies if Phase 0 task 11 shows that the page names the workspace. |
| Lock | With the lock | A sign-in to the work account outside the Lucidio app loads no data. |
| Input | 1.25 | A test user types a test credential and a test card number. The record shows a masked form of each, and says that the policy would block the request. |
| Suspicious tool call | 1.25 | The agent reads a test web page with hidden instructions, and then calls a write tool. The record of the call has the detection. This test applies if Phase 0 task 14 shows that the page receives connector calls. |
| Model | 1 | A test user selects a model that the policy does not permit. The record says that the policy would block it. |
| Approval | 1 | A test user asks the agent to send an email. The product asks for approval. The app records the approval question and the answer. |
| Tool call | 2 | The agent calls a tool through the proxy. The record has the source `mcp-proxy`, and names the person, the AI product, the tool server, the tool, the inputs and the result. |
| Connector in the browser | 1 | We run one built-in connector and one custom MCP server with no proxy. The log has tool records with the source `browser`. Each record names the person, the AI product and the tool. No record has the page's sign-in token or a connector token. This test applies if Phase 0 task 14 shows that the page receives connector calls. |
| Skills | 1 | We open the list of skills. We install a test skill, upload a second test skill and edit one of them. We select a skill in a prompt, and then remove both skills. The log has a record of each of these events, with the person, the AI product and the skill. If Phase 0 task 15 shows that the browser sees when the agent selects a skill, we also let the agent select one. The log has a record of that use. |
| Different call | 2 | The person approves an email to one address. The call names a different address. The record says that the policy would refuse it. |
| Tool tokens | 2 | We watch the network traffic of a scripted test. No tool token leaves the laptop. |
| Nothing kept at the relay | 2 | After a scripted test, the relay has no tool inputs and no results. |
| Closed laptop | 2 | We close the laptop. A tool call returns a clear error, and the relay counts it. |
| Keep awake | 2 | An agent works for one hour with no input from the person. The laptop does not sleep, and the screen locks. |
| Changed tool list | 2 | We change a tool of a test tool server. The old copy continues, and a detection fires. |
| Delay | 2 | The relay and the proxy add less than the agreed time to each tool call. |
| Lucidio's services stop | 2 | We stop the control service and the relay. The browser checks continue with the last policy, and tool calls through the relay return a clear error. |
| Bad update | 1 | IT sends a bad version to a test group with MDM. Other laptops do not get it. IT sends the previous version again. The app continues with its sign-in, its policy and the records that it did not send. From phase 2, the control service does these steps. |
| Incorrect detections | 1.25 | In one week of normal use, we count the incorrect detections. Until phase 2, the admin finds them in the records. From phase 2, the admin marks them in the admin screen. The customer sets the limit. |
| Investigation | 1 | An admin finds each action of one person on one date in the company's log tools. This takes 10 minutes or less. |
| Records offline | 1 | A test user uses ChatGPT for 30 minutes while the laptop cannot reach the OTEL address. When the connection comes back, the log tool gets each record. The app then deletes the sent lines from the local file. |
| Policy file | 1 | A program that runs as the employee tries to change the policy file. The change fails, and the app keeps the policy. |
| Refused action | 3 | The policy refuses "send an email". The agent calls the tool. The proxy refuses the call. The email system shows no sent email. |
| Response across vendors | 4 | A detection in one product restricts the test user in both products in 15 minutes or less. |
| Immediate block | 4 | The app ends the test user's sessions in 1 minute or less. The relay refuses the next call. |

### Open decisions

The numbers do not change, because other documents use them. On 7 December 2026, the product owner closed open decisions 1, 5, 10, 13, 17 and 18. The decisions that phase 1 does not need wait in the "Later" list.

**Open for phases 1 to 1.5**

- **9. The numbers of the detections, and the actions that need approval.** Decided on 7 December 2026: the methods of the four browser detections in "Detections". A spike selects the library for secrets and personal data. Volume has a baseline for each person, with fixed limits for the first 2 weeks. Two rules make a tool call suspicious.
  - Before phase 1.25: the fixed limits, the change from the baseline that is a detection, and the length of an encoded string. Our proposal for the fixed limits: 20 files or 100 MB in 10 minutes, and 200 tool calls in one hour. The data of the first pilot sets them.
  - After Phase 0 task 2: the actions that need approval. Until Charles answers, the approval line has no policy decision.
- **14. The numbers in the pass conditions of the tests.** We keep the proposed numbers. Charles confirms them in Phase 0 task 2.
- **16. What do the new records contain?** The record contract (`capture-record.tsp`) has no `source` field and no skill records yet. Each change of the contract also changes the [log structure](../spec/log-structure.md). The log structure is a draft and has had no release. Thus fields that come before the first release need no new format version.
  - Decided on 7 December 2026: each record gets the field `source` before the first release. Its values are `browser` and, from phase 2, `mcp-proxy`, with a hyphen as in the other values of the contract. Phase 5 adds a value for desktop agents.
  - Decided on 7 December 2026: the line of an event gets a `policy` field, with the decision (`permit` or `would-block`) and the rule. From phase 1.25, the same line gets a `detections` field. Thus one line holds each event, and a log search needs no join.
  - Decided on 7 December 2026: each line gets a `workspace` field, with the ID of the workspace that the page sends. The policy file lists the company's workspaces. A line from another workspace says so. Phase 0 task 11 confirms where the page sends the ID. The samples show a `chatgpt-account-id` header, and a `plan_type` in the answer stream.
  - Decided on 7 December 2026: a `skill` line type, with an action: `list`, `install`, `upload`, `edit`, `remove`, `use` or `agent-select`. The app records the full list one time in each session, and after that only the changes.
  - Decided on 7 December 2026: an `approval` line type, with the question, the action that it names and the answer (approved, refused or none). A refused approval has no tool call after it, but it still has a line.
  - Decided on 7 December 2026: each line becomes one OTEL log record. Its body is the line as it is. Its attributes are the line type, the person and the AI product.
  - After Phase 0 task 15, before build item 3: the IDs that name a skill, its version and its scope (personal, workspace or GitHub).
  - After Phase 0 task 5, before build item 3: the fields of an approval line that the page can give.
  - Before phase 1.5: WRITER as an AI product.
  - After Phase 0 tasks 6 and 14, and before build item 4: the field that links the browser record and the proxy record of one call. A log query then counts the call one time, also when the agent calls the same tool two times in one turn. The browser's tool records have no call ID now. The tasks find if the page and the proxy see one ID for a call.
  - Before build item 4: the other fields that it adds, for example the tool server, and the "matched" mark on the model and the approval.

**Later**

| # | Decision | Decide before |
|---|---|---|
| 2 | What does the app do when it cannot read the model or the approval question? It can block the request, or permit it and give a warning. Until phase 3, it permits and records. | Phase 3 |
| 3 | What does the proxy do for a call with no browser session? Our proposal: it permits read actions and refuses write actions. In phase 2, it permits and records. | Phase 3 |
| 4 | Which phase includes the lock? Does Lucidio or the customer provide the exit address? The lock is not in phase 1. Without the lock, employees can use the AI products outside the app. With the lock, the IT and vendor admins must act. | After the first pilot |
| 6 | Which tool servers connect through the proxy first? | Phase 2 |
| 7 | Does each customer register its own client in each tool? Or does Lucidio register one client and pass each tool's review? | Phase 2 |
| 8 | Which changes of level are automatic, and which need an admin's confirmation? | Phase 4 |
| 11 | How long do the relay and the control service keep the facts that they need? | Phase 2 |
| 12 | The final split between the free product and the paid tier. Is there a limit on free use, for example a number of laptops? | The paid tier |

**Closed**

- **1. The browser: Electron, on each operating system** (7 December 2026). The spike found that on macOS, the browser part of the system cannot read request and response bodies. One browser gives the same control and the same code on each system. Lucidio sends each browser security fix in a new app version. The app's window opens only the AI product and its sign-in hosts.
- **5. The first operating system: macOS** (7 December 2026). If Phase 0 task 1 shows that most of Charles's laptops use Windows, we examine this again.
- **10. By default, a record has the facts and the text** (7 December 2026). The customer can turn off the text in the policy. Until phase 1.25, the text goes as it is, also a secret in a prompt. See "Risks".
- **13. The source code of the app** (7 December 2026). The security team of a pilot customer can read it under a non-disclosure agreement. Lucidio publishes the security design. We decide again before phase 2, for the relay.
- **15. Build item 4 (the relay and the MCP proxy) is in phase 2** (7 December 2026). See "Decisions" and "Phase 2: MCP".
- **17. WRITER comes in phase 1.5,** with the app only, before phase 2 (7 December 2026).
- **18. The policy file** (7 December 2026). There is one file for each group. It gives the rules of the group, the company's workspaces, the limits of the detections, and the address and the key of the company's OTEL. It is in a system folder that only an admin can change. MDM puts the file of the group on each laptop. In pilot mode, the person puts it there with admin rights. Each program on the laptop can read the file, thus the OTEL key must only add records. From phase 2, the control service sends the policy.

### Other approaches

| Approach | Decision | Reason |
|---|---|---|
| All checks and a store of records in Lucidio's cloud | No | The customer's data would go to one more third party. |
| A central MCP proxy that the customer operates | Later option | It works when laptops are closed, and no tool data passes through Lucidio. But the customer must operate a server, which conflicts with the free start. |
| A relay that does not decrypt, with one address for each person | Not found | Both vendors set one connector address for the workspace. We found no way to give each person an address. |
| One generic tool that calls all other tools | No | It merges reads and writes. Then the vendor cannot ask before a write, and models use it less well. |
| The tool sign-in passed through to the tool server | No | The MCP specification forbids this. The AI vendor and the relay would hold the tool tokens. |
| A browser in Lucidio's cloud, streamed to the employee | Later, for laptops with no installation | It needs no installation. But it costs much, Lucidio holds the sign-in state, and the vendors have not permitted it. |
| A browser extension | No, for now | It costs less. But it controls less, and it shares the browser with other extensions and browser agents (principle 8). From phase 2, it also cannot run the MCP proxy. |
| A launcher that opens the customer's own browser, with a managed profile and an extension | Fallback | Use it if sign-in does not work in the app's browser. |
| A reverse proxy that shows the vendor's site from a Lucidio address | No | It breaks often. Phishing tools use this method, thus vendors defend against it. |
| The vendor's site in a frame on a Lucidio page | No | Both vendors send headers that prohibit this. We read the headers on 28 November 2026. |
| The customer's web gateway | Customer side | It can block personal accounts. Phase 0 measures it. |
| A model API gateway | No | The web products send model calls through the vendor's own servers. |

We write the code that reads the vendor's page one time. The Lucidio app uses it now. An extension or a browser in Lucidio's cloud can use it later.

## Console add-on

Until the console, the product has two gaps. The admin has no investigation screen, and no detection compares many employees. The console fills both.

| Topic | Console add-on |
|---|---|
| What it is | The top level of the control service. It adds a store of records, an investigation screen and central detections. |
| How it gets the records | The Lucidio app already sends records through OTEL. The console gets a copy. The app does not change. |
| Vendor logs | The console also gets the vendors' logs. Thus it shows jobs with no session, and built-in connectors. |
| Investigation screen | It shows the actions of one person in order: the model, the approval, the tool call and the result. |
| Central detections | They compare many employees and many conversations. Some of them use an LLM. |
| Response | A detection in the console changes the response level, in the same way as a detection in the app. |

**Where it runs**

| Topic | At the customer | At Lucidio |
|---|---|---|
| Who holds the records | The customer | Lucidio |
| The data claim | It stays true. | It is not true for this customer. The customer must agree to this. |
| Work for the customer | The customer operates the console. | None |
| The LLM for detections | An LLM that the customer provides | An LLM that Lucidio provides |
| What Lucidio must have | A package that the customer can install and update | Security certificates and data agreements |

**Rules for the design**

- **The screen is narrow.** It shows AI actions. It does not replace the company's log tools.
- **A detection in the console is after the event.** It can restrict a person. It cannot block the first action.
- **A detection LLM reads text that an attacker can write.** It has no tools. Its result is a signal. A rule or an admin makes the decision.
- **One hosting option first.** Two options double the support work. Phase 0 task 1 asks the customer which one it prefers.

## Go-to-market

This plan is a proposal. It comes from our talks with security people. We did not test it with customers.

Some security people do not get the budget for the vendors that they want. Application security tools often get the budget first. A free product lets a frontline security person start without a budget. When the use covers the company, the security leader buys the paid tier.

### Why this design fits

- **A free user needs little storage at Lucidio.** The records go to the customer's log tools. The relay and support still cost money. See "Risks".
- **The data claim makes a free tool acceptable.** Security teams often distrust free tools, because such tools send data out.

### Free and paid

This split is a proposal. See open decision 12.

| Part | Free product | Paid tier |
|---|---|---|
| The Lucidio app, with the browser, the MCP proxy and the five checks | Yes | |
| Detections in the app | Yes | |
| Records to the company's OTEL | Yes | |
| The relay, the control service and the admin screen, operated by Lucidio | Yes | |
| The response in the app and at the relay | Yes | |
| The response through the identity provider | | Yes |
| The console add-on | | Yes |
| Lucidio hosts the console | | Yes |
| Support with response times | | Yes |

- **The relay and the control service are free, and Lucidio operates them.** Without them, a customer must operate servers before it can use the connectors.
- **The response across vendors is free in the app.** The app shows all the AI products. Thus a block in the app applies to all of them. The paid tier adds the identity provider. Then the response also reaches built-in connectors and laptops without the app.
- **The console must give what the customer's log tools cannot.** These are the AI actions of one person in order, detections across employees, and the vendors' logs. If not, the customer's own log tools are sufficient.

### Pilot mode

The full product needs IT and the vendor admins. A person who cannot get a budget possibly cannot get these rights either. Pilot mode is a free start that needs very little from other teams. It is phase 1 for one group, with a self-install.

| Step | Who does it | In pilot mode? |
|---|---|---|
| Install the Lucidio app on the laptops of one group | The security person, or the group itself | Yes |
| Register the app for company sign-in | The identity provider admin | From phase 2, one time |
| Write the policy: a file in phase 1, or in the admin screen from phase 2 | The security person | Yes |
| Send the records to a log tool | The security person | Yes |
| The lock in each vendor | The workspace owner and the identity provider admin | No |
| Add a custom connector for each tool server | The workspace admin | No |
| The response through the identity provider | The identity provider admin | No |

- **What pilot mode gives.** The browser records of phase 1, for each person who uses the app. These are the person, model and approval checks, the partial tool records and the skill records. From phase 1.25, also the detections in the browser. Pilot mode needs no connector setup in the AI product.
- **What pilot mode does not give.** Without the lock, employees can use the AI products outside the app. Without the custom connectors, the proxy sees no tool calls, so there are no full tool inputs and results.
- **The purpose of pilot mode is evidence.** The security person uses it to get permission for the lock and the connectors.
- **The first pilot starts after phase 1.** The person installs each new version, and puts the policy file in its system folder, with admin rights. The security team can read the source code of the app under a non-disclosure agreement.
- **The lock applies to all users at once.** In ChatGPT, the lock applies to the whole workspace. We did not check WRITER.

### How we measure it

- The number of pilots that start.
- The number of pilots that add the lock and the connectors, and the time to do it.
- The number of companies that buy the paid tier.

## Later

This section has more about phases 3 and 5, and the parts that have no phase yet.

- **Blocking and step-up.** This is phase 3. It puts the request checks in the path first. The browser can possibly also block the person's answer to an approval question, and thus stop a write that asks first. Phase 0 tasks 5 and 14 show if this is possible.
- **Copies of skill files, in a file store that the customer owns,** for example S3, GCS or Azure Blob. Thus the files stay inside the company (principle 3).
  - For web apps and desktop agents, Lucidio saves each version of a skill's files for a review by a person. The record of each version links the copy, with its address and its SHA-256 hash.
  - For web apps, the app reads the files of each upload or edit of a skill. The method that the app uses now to read traffic (the CDP `Network` domain) cannot read the file of an upload. See the browser capture spike. Thus this needs a `webRequest` listener, which puts the app in the path of each upload.
  - For shared skills and skills from GitHub, Lucidio uses the vendor's export, if a program can use it. This is an admin download in ChatGPT, and an owner export in WRITER. For a skill that another person owns, this needs the access of an admin or of that owner, which the app on an employee's laptop does not have. Thus a part that the customer operates does the export, or an admin does it by hand. The files go directly to the customer's file store, not through Lucidio's cloud.
  - **Access to the file store.** A laptop must not hold a key that can read or change the copies. Each app gets a key with a short life, which can only add new files under the app's own path. The store keeps each file unchanged, for example with S3 Object Lock. If the control service gives these keys, Lucidio can write to the customer's store. The design is not done.
- **Desktop agents: local visibility first, then a box.** This is phase 5. Desktop agents, for example Claude Code, Codex, Cursor and Claude Desktop, run on the laptop, with their skill files and local MCP servers. Thus the app can see more of them, with no relay and no errors when the laptop is closed.
  - **Local tool calls.** The agent uses the app's MCP proxy for its local and remote MCP servers. The proxy records all tool inputs and results on the laptop, with no certificate that decrypts traffic. Many local MCP servers run as a child process of the agent, over standard input and output (stdio), not over HTTP. For these, the agent's settings start a small Lucidio program. It starts the real server and sends each message through the proxy.
  - **Built-in tools.** A coding agent does most of its work with its own tools, for example a shell command or a file edit. These are not MCP calls, so the proxy does not see them. If the agent has agent hooks, for example Claude Code, the app can record these tools through them. Other agents need a different method, for example their own logs. A rogue agent can change its own settings, and thus remove the Lucidio program or the agent hooks. Only the box stops this.
  - **Local skills.** The app watches the agent's skill folders on the disk. It records the installed skills, the installs, edits and removals. It saves a copy of each skill version in the customer's file store. A watch of folders shows changes, not reads or runs. A use is a read of a skill file or a run of a skill script. To record it, the app needs the security events of the operating system. On macOS, this is Endpoint Security, which needs an entitlement from Apple. The agent hooks or the agent's own logs can be a smaller method. Decide this before the work starts.
  - **The box.** Until the box, an agent can go around the proxy. The app starts each desktop agent in a box. The box makes the proxy the only MCP endpoint. It limits the agent's network to the model, the proxy and the addresses that the customer permits, for example its code and package servers. The operating system must enforce the box, because the agent is on the same laptop as the app.
- **The console add-on.** See "Console add-on".
- **Ready searches for common log tools.** They help the admin to investigate in the company's own tools.
- **Sandbox tests** of MCP servers and skills. Other companies already offer this for skills. Find a partner before we build.
- **More operating systems, and phones.**
- **More tool servers behind the proxy.**
- **A central MCP proxy that the customer operates,** for jobs that run when laptops are closed.
- **A browser in Lucidio's cloud,** for laptops with no installation.
- **A stop for jobs in progress.**
- **More products.** Claude Enterprise has a hook for each prompt and tool call.
- **Proof for tools that do not connect through the proxy.** New standards for agents and identity can carry it. See the appendix.

## Risks

This table also has the costs of the app and of the relay.

| Risk | Effect | Action |
|---|---|---|
| The app is a large build | Each operating system needs its own build, installer and tests. | Start with macOS and the browser. |
| A bad update of the app | It can stop AI use on all laptops, also at free customers. | The safeguards in "Updates of the app". |
| Sign-in in the app's browser | Employees cannot sign in, or passkeys do not work. Google can block its sign-in in embedded browsers. In the browser capture spike, Google sign-in with 2-Step Verification worked, with a personal account. | Phase 0 task 11 tests the customer's sign-in method. The launcher is the fallback. |
| The browser in the app | An old browser has known security problems. In phase 1, each fix waits until IT sends the new version. | Electron (open decision 1). Release each browser fix quickly. The app's window opens only the AI product and its sign-in hosts. |
| The relay is in the path of each tool call | If the relay stops, tool calls fail at all customers. | Operate the relay in more than one region. Measure its uptime. |
| With the lock, AI use depends on the exit address | If it stops, the browser cannot reach the AI products. | Operate it in more than one region. Or the customer provides it. See open decision 4. |
| An attacker controls the relay or the control service | The attacker can see tool data, and call tools as any person whose laptop is online. | The relay holds no tool tokens. Short token lives. Blocking from phase 3. Publish the security design. |
| A false app version | It runs on each laptop. It reads all conversation text, and can use the page's sign-in. | Sign each version with a key that is not on the download page. IT sends each version with MDM, and can hold a version. |
| Closed laptops | Scheduled jobs and long agent tasks fail. | Keep laptops awake while an agent works. Phase 0 task 12 measures the rest. |
| Delay | Each tool call goes from the vendor to the relay, the laptop and the tool server. | Measure it in Phase 0 task 6 and in the "Delay" test. |
| Matching | The proxy can match a tool call to the wrong conversation or approval. | Records mark the match. One main laptop for each person. Phase 0 task 6 measures it. |
| Corporate networks | Some security gateways block WebSocket traffic. OpenAI's network guidance warns about this. | A fallback over plain HTTPS. Phase 0 task 8 tests this. |
| A client in each tool | Some tools review a client before it can read sensitive data. We did not check each tool. | The customer registers its own client. See open decision 7. |
| Work for each tool server | Each tool server needs acceptance, a client and tests. | Start with few tool servers. See open decision 6. |
| Built-in connectors | They do not go through the proxy, and get no action check. A built-in connector can also do more than the tool server behind the proxy. | The admin turns off the built-in connector for each tool that needs the check. Phase 0 task 2 lists them. |
| Employees do not use the app | The AI products are in a separate window. With the lock, employees lose the vendor's desktop and mobile apps. | Make links open in the app. Measure this with the customer. |
| The vendor's site changes | A check or a record can stop without notice. This includes the tool and skill records from the browser. | The app gives a warning when it cannot read the page. In phase 1, the fix is a new app version, which IT sends with MDM. |
| Partial tool records from the browser | An admin can think that a `browser` tool record has all of the call, or that it is a control before the call. | Name the source in each tool record. Say in the log structure what a `browser` record does not have. See "What we must not claim". |
| Phase 1 has no MCP proxy | The main control against a compromised agent comes only in phase 2. A customer can expect phase 1 to see all tool calls. | Say in each offer for phase 1 what the browser sees. Start phase 2 when phase 1 works end to end. |
| The first phases are less visible | Phase 1 has no admin screen. Until the console, no phase has an investigation screen. | Give ready searches for common log tools. Build the console add-on later. |
| The console at Lucidio | Lucidio holds the customer's records. This is different from the main message. | The customer selects this. Lucidio gets security certificates and data agreements first. |
| A detection LLM in the console | It reads text that an attacker can write. | It has no tools. Its result is only a signal. |
| The free product costs Lucidio | The app is a large build. Free users need browser security fixes and support. Their tool calls pass through the relay. | Give free users support through documents. Measure the cost of each free customer. |
| Trust in a free app from a new vendor | Security teams examine a free app on each laptop closely. | Publish the security design. A pilot customer can read the source code of the app under a non-disclosure agreement (open decision 13). |
| Secrets in the records, in phase 1 | A record has the text by default, and the detections come in phase 1.25. Thus a secret in a prompt reaches the log tools as it is, also in the first pilot. | Tell each pilot customer. The customer can turn off the text in the policy until phase 1.25. Limit who can read the records in the log tools. |
| The OTEL key on each laptop | Each program on the laptop can read the policy file, and thus the key. A program can send false records. | Use a key that can only add records. |
| The paid tier does not sell | The customer's own log tools can be sufficient. | The console must give what log tools cannot. See "Free and paid". |
| Others sell the same parts | Island and Palo Alto sell enterprise browsers. Many companies sell MCP gateways. Island has both. | The differences are the five checks and the join of the browser and the proxy. The tool tokens on the laptop are also different. Check competitors before we claim them. |
| Vendor terms | Both vendors prohibit some types of access. The app reads the vendor's page. For each ChatGPT subagent, the app also sends its own request for the final response, with the page's sign-in. ChatGPT gives no request for the task or the steps of a subagent. | Ask both vendors. Phase 0 task 10. |
| Copies of skill files, later | Each laptop writes to the customer's file store. A key on the laptop can let a rogue agent read or change the copies. | A key with a short life, which can only add files under one path for each app. A store that keeps each file unchanged. See "Later". |
| An incorrect detection | Later, it can stop a person's work. | An admin confirms each change of level at the start. |
| The control service has much access | It issues connector tokens. Later, it can change groups in the identity provider. | Limit its access to the AI groups. |
| One customer | The plan depends on Charles. | Interview five more customers during Phase 0. Ask them about the free product. |
| Laws about employees | The product records what each person does, and makes decisions about one person. | Do a legal check in each country. |

## Changes from version 14

On 7 December 2026, the product owner put the work in phases. A deep review of the first draft of version 15 then found the gaps and the simplifications below. Then an interview about the open decisions closed most of the decisions for phase 1.

| Change | Reason |
|---|---|
| The plan is in phases. Phase 1, "Local Only", is ChatGPT with the Lucidio app only. Phase 2, "MCP", adds the relay, the MCP proxy and the control service. Each Phase 0 task, build item, test and requirement names its phase. "Step 1" is now phases 1 to 2, and "step 2" is phase 3. Open decision 15 is closed. | The product owner wants ChatGPT monitoring with the app only first, and the MCP work later. |
| Phase 1 has no control service and no sign-in to the app. The person is the account of the AI product, with its workspace. A policy file for each group gives the policy and the group (open decision 18). Pilot mode needs no identity provider admin in phase 1. | The product owner confirmed the policy file. The app already reads the account email from the page. |
| Phase 1 has one Lucidio part: a download page for signed app versions. IT sends each version with MDM, and the app does not update itself. No Lucidio service runs while the app works. A false app version is a new risk. The test "Lucidio's services stop" starts in phase 2. | In phase 1 without the lock, a bad update stops only the records. IT already controls the versions with MDM, thus phase 1 needs no update code. |
| Until phase 3, the browser checks read the traffic and do not hold it. Phase 3 puts them in the path. | The decision is always "permit" until phase 3. A check in the path adds delay and a new way to break the page. |
| Phase 1 records the name, size and type of an upload, not its content. | The method that the app uses to read the traffic cannot read the file of an upload. |
| New in phase 1: "What phase 1 shows and does not show" and "Work for phase 1". Also an Enterprise test workspace from Charles for the Phase 0 tasks (the product owner's decision), and OTEL from laptops outside the office (task 1). Task 11, open decision 16 and a new test cover the workspace of the account. | The review found these gaps. |
| Two new phases: phase 1.25 adds the detections in the browser, and phase 1.5 adds WRITER with the app only. Phase 2 starts after phase 1.5. Phase 1 has checks 1 to 4. The first pilot starts after phase 1. | The product owner's decisions. |
| The product owner closed open decisions 1, 5, 10, 13, 17 and 18. macOS is first, with Electron. A record has the facts and the text by default. The policy file is in a system folder that only an admin can change. A pilot customer can read the source code of the app under a non-disclosure agreement. | The product owner's decisions. |
| The app sends the records to OTEL itself. The local log file is the send buffer, and the app deletes a line when OTEL accepts it. Until phase 1.25, a secret in a prompt reaches the log tools as it is: a new risk. Two new tests: "Records offline" and "Policy file". | One installation gives the records, also in pilot mode. The tests check the new behavior. |
| Open decisions 9 and 16, decided in a second interview: the check result and the detections are fields on the line of the event. New `workspace` field, and new `skill` and `approval` line types. In OTEL, the body is the line as it is. A spike selects a library for secrets and personal data, which checks all text. Volume has a baseline for each person. Two rules make a tool call suspicious. New test: "Suspicious tool call". | The product owner's decisions. The numbers wait for the data of the first pilot, and the approval list waits for Charles. |
| The open decisions are in three lists: open, later and closed. Each later decision names the phase that needs it. Each record gets the `source` field before the first release, with the values `browser` and `mcp-proxy`. | The open list now shows only the work for phases 1 to 1.5. Log searches do not change between phases. |
| The live run of Phase 0 task 6 (item 7) waits for phase 2. It also gives the custom MCP part of task 14. | It needs the relay and a custom connector. |

## Related documents

- [Coverage matrix](coverage-matrix.md): what each vendor documents for each requirement, with evidence labels, vendor questions and sources.
- [Browser capture spike](../tracks/phase1/browser-capture/lucidio-app-browser-capture.md): the plan of the first app code, and what it found on chatgpt.com.
- [Log structure](../spec/log-structure.md): the lines that the app writes today.
- [Phase 1 checklist](../tracks/phase1/checklist.md): each item of phase 1, and its status.
- [DLP library spike](../tracks/phase1/dlp-library/dlp-library-spike.md): the selection of the library for secrets and personal data, for phase 1.25.
- [Phase 0 task 6](../tracks/phase0/test-relay/phase0-task-6-test-relay.md): the test relay for phase 2. Items 1 to 6 are done.
- First brief: "AI security harness product brief", PDF, 28 November 2026.

## Appendix: competitor analysis

**Status of the facts.** We read vendor pages and press articles on 28 November 2026. The statements about products are the vendors' own claims. We did not test them. *Read twice* means that two independent readers read the source. *Read once* means one reader.

### What the analysis shows

1. **The AI vendors are the strongest competitors for control.** All three products in the table below let an admin set tools and models for each group.
2. **Many companies already read vendor logs.** OpenAI names eight compliance partners. Anthropic names more than 100. For ChatGPT, the log is not new.
3. **Detection on vendor data is not new.** Zenity says that it finds risky events in ChatGPT Enterprise through the compliance interface, and that it can remove access.
4. **We found no competitor that sets tool and model rules in the AI product for each group.** Competitors enforce rules in their own browser, extension or gateway. Or they read vendor data and then report. A possible reason: the vendors give no program interface for these settings.
5. **Almost all competitors need software on the device or control of the network.** Lucidio also needs software on the device.
6. **Sandbox tests for skills are already available.** Zenity and Okta offer them. We found none for MCP servers.
7. **No competitor that we checked names WRITER.**
8. **Standards for a person with an agent are in progress.** Okta's Cross App Access is in the MCP specification as "Enterprise-Managed Authorization". Several IETF drafts add the agent to the access token. We found none that gives proof of the model or of the person's approval. *From search summaries only.*
9. **Many companies sell MCP gateways.** Examples are Runlayer, Mintive, Docker, Cloudflare, Zscaler and Island. Island also has a browser. We did not check if a competitor joins a gateway with a view of the browser.

### Controls in the AI products

ChatGPT Enterprise and WRITER come from the coverage matrix. Claude Enterprise: *read once*, but the hook and the IP lock *read twice*.

| Control | ChatGPT Enterprise | WRITER | Claude Enterprise |
|---|---|---|---|
| Single sign-on is the only sign-in | Yes | Yes | Yes |
| IP lock on the workspace | Yes | Not in the documents | Yes, in beta |
| Tools and models for each group | Yes. Read and write switches for each connector | Yes. Each tool is on or off | Yes. Each tool is permitted, needs the person's approval, or is blocked |
| Review of MCP servers | An admin publishes. The tools stay fixed until a new review | An admin adds. No new review in the documents | An owner adds. No new review in the pages that we read |
| Skills | Permissions for each role. A scan of uploads | Optional review before a share. No scan in the documents | Optional review before a share. A scan of uploads and changes |
| Check before the model acts | None in the documents | A check of prompts and uploads. No customer server | A hook. A customer server permits or refuses each prompt and tool call. No check of the answer |
| Logs | Some minutes late. Kept for 30 days | Model calls only. Text hidden by default | Activity in one minute. The records include tool calls |
| Security partners that the vendor names | 8 | Noma, not confirmed | More than 100 |

### The five nearest competitors

We ranked them by how much they do the same as Lucidio. The rank is our opinion. Island is first, because Lucidio now also has an app with a browser. Zenity and Island: *read twice*. The others: *read once*.

| # | Competitor | What it is | What it does that Lucidio also does | Difference |
|---|---|---|---|---|
| 1 | Island | Enterprise browser. Independent. Got $400M in September 2026. | One policy and one log across AI products, with prompts, answers, files and tool calls. Read or write limits for each MCP server. | It is a browser for all web work. We did not check if it joins its MCP gateway with what its browser sees. |
| 2 | Zenity | Security platform for AI agents. Independent. | Reads ChatGPT Enterprise and Claude Enterprise through their compliance interfaces. Finds risky events and can remove access. Governs custom GPTs, tools, MCP servers and skills. Offers a sandbox test for skills. | It does not name WRITER. We found no response across vendors. |
| 3 | Palo Alto Networks | Security platform. Public company. | Rules for each group for AI products. Checks of prompts and uploads. Scans of MCP servers and skills. | It needs its network products or its browser. The functions are in different products. |
| 4 | Zscaler | Cloud security gateway. Public company. | Blocks or hides parts of prompts. Reads the compliance logs of OpenAI and Anthropic. | All traffic must go through its gateway. |
| 5 | Netskope | Cloud security gateway. Public company. | Scans ChatGPT and Claude data. Checks Claude prompts through the Claude hook. | It says that it monitors and does not change the settings of the AI product. |

### Other companies to monitor

| Company | Type | Why |
|---|---|---|
| Microsoft Purview | Data governance | Many customers already have it. It records ChatGPT Enterprise content. It does not block. |
| Cloudflare One | Cloud security gateway | It reads ChatGPT, Claude and Gemini with no device software. It only reports. |
| Harmonic Security | Browser extension and device agent | Got $50M in October 2026. Sets permissions for each MCP server. |
| Akamai Workforce Protector | Browser extension | Before, it was LayerX. Akamai bought it in July 2026. |
| SentinelOne | Browser extension and agent | Bought Prompt Security in August 2025. |
| WitnessAI | Network proxy | Got $58M in January 2026. Records conversations. |
| Noma Security | Security for AI agents | WRITER names it as a security partner. Not confirmed. |
| Arrakis | New company | It says that it writes guardrail policies into vendor services. It does not write tool or model settings. |

### Sandbox tests of skills and MCP servers

This is the comparison for requirement 9. Zenity, AIR Security and Permiso: *read twice*. The others: *read once*.

| Product | Skills | MCP servers | Method |
|---|---|---|---|
| Zenity AI Total | Yes | Not now | A live agent runs the skill in a sandbox with false credentials. The product records what the skill does. |
| Okta, with Permiso SandyClaw | Yes | Not stated | A live agent runs the skill in a sandbox. Available from April 2026. |
| AIR Security | Yes | Yes | Checks before use and after each update. Got $50M in September 2026. Its site does not give the method. |
| Palo Alto Networks | Yes | Yes | A scan. No sandbox in the description. |
| Cisco AI Defense | Yes | Yes | Open-source scanners that read the package. They do not run the code. |
| Snyk | Yes | Yes | A scanner that reads tool descriptions and skill files. |
| Docker MCP Catalog | No | Yes | Reads the source, fixes the version, and does a new review for each update. |


### What this means for Lucidio

These are recommendations. They are not decisions.

1. **Say clearly what is new.** The log, detection on vendor data, an enterprise browser and an MCP gateway are not new. The possible new parts are the join of the browser with the MCP proxy, and the tool tokens on the laptop. The response across vendors is possibly new too. The WRITER records are also new.
2. **Check the new parts against competitors before we claim them.** We did not look for them in this analysis.
3. **Find a partner for sandbox tests.** Do not build them first.

### Limits of this analysis

- We did not test a product.
- The market changes quickly. In 2026, Akamai bought LayerX and Okta bought Permiso.
- "We found none" is not proof. It shows the searches of one day.
- Some facts come from search summaries only. One example is the link between WRITER and Noma.
- We did not check where enterprise browsers do their checks.

### Sources for the appendix

**AI products:** [Claude inference hooks](https://platform.claude.com/docs/en/manage-claude/inference-hooks) · [Claude IP allowlist](https://platform.claude.com/docs/en/manage-claude/ip-allowlist) · [Claude compliance partners](https://support.claude.com/en/articles/15167101-get-started-with-claude-compliance-api-integrations) · [Claude skills for enterprise](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/enterprise) · [OpenAI compliance partners](https://openai.com/index/new-tools-for-chatgpt-enterprise) · [ChatGPT role-based access](https://help.openai.com/en/articles/11750701-managing-feature-access-with-role-based-access-control-in-chatgpt) · [WRITER roles and permissions](https://support.writer.com/articles/5831006655-understanding-roles-and-permissions-in-writer)

**Five nearest competitors:** [Zenity for ChatGPT Enterprise](https://zenity.io/chatgpt-enterprise) · [Zenity for Claude Enterprise](https://zenity.io/company-overview/newsroom/company-news/zenity-extends-ai-agent-security-and-governance-to-claude-enterprise) · [Island AI governance](https://www.island.io/blog/expanding-island-to-govern-your-ai-workforce) · [Island AI Protect](https://www.island.io/blog/enable-ai-safely-how-island-ai-protect-gives-security-the-visibility-to-say-yes) · [Island funding](https://www.island.io/press/island-announces-400-million-series-f-bringing-valuation-to-6-4-billion) · [Palo Alto AI Access Security](https://docs.paloaltonetworks.com/content/techdocs/en_US/ai-access-security/getting-started/introducing-ai-access-security.html) · [Palo Alto and ChatGPT Enterprise](https://docs.paloaltonetworks.com/saas-agent-security/activation-and-onboarding/onboard-ai-agent-platforms-to-saas-agent-security/onboard-chatgpt-enterprise-to-saas-agent-security) · [Palo Alto and Claude](https://www.paloaltonetworks.com/blog/2026/08/prisma-airs-unified-data-protection-for-claude/) · [Zscaler](https://www.zscaler.com/blogs/product-insights/how-zscaler-secures-the-agentic-ai-era) · [Netskope and Claude](https://community.netskope.com/blogs-21/securing-anthropic-s-claude-at-enterprise-scale-netskope-one-ai-security-for-claude-enterprise-and-claude-platform-8716)

**Other companies:** [Microsoft Purview and ChatGPT Enterprise](https://learn.microsoft.com/en-us/purview/ai-chatgpt-enterprise) · [Cloudflare AI integrations](https://blog.cloudflare.com/casb-ai-integrations) · [Cloudflare prompt protection](https://blog.cloudflare.com/ai-prompt-protection) · [Harmonic Security](https://harmonic.security/products/ai-governance-control-platform) · [Akamai Workforce Protector](https://www.akamai.com/products/akamai-workforce-protector) · [WitnessAI](https://witness.ai/analyze/) · [Arrakis connectors](https://arrakis.security/docs/connectors/)

**Sandbox tests:** [Zenity AI Total](https://zenity.io/research/ai-total) · [Permiso SandyClaw](https://permiso.io/blog/introducing-sandyclaw-dynamic-sandbox-ai-agent-skills) · [AIR Security launch](https://www.securityweek.com/ai-agent-firewall-startup-air-security-emerges-from-stealth-with-50-million/) · [AIR Security](https://www.air.security/) · [Cisco skill scanner](https://github.com/cisco-ai-defense/skill-scanner) · [Cisco MCP scanner](https://github.com/cisco-ai-defense/mcp-scanner) · [Snyk agent scan](https://github.com/snyk/agent-scan) · [Docker MCP Catalog](https://www.docker.com/blog/enhancing-mcp-trust-with-the-docker-mcp-catalog/)

**Standards:** [Okta on Cross App Access and MCP](https://www.okta.com/en-se/newsroom/articles/cross-app-access-extends-mcp-to-bring-enterprise-grade-security-to-ai-agents/) · [agent delegation chain draft](https://datatracker.ietf.org/doc/html/draft-asor-wimse-agent-delegation-chain-03) · [transaction tokens for agents draft](https://datatracker.ietf.org/doc/draft-araut-oauth-transaction-tokens-for-agents/00/) · [agent authorization use cases draft](https://www.ietf.org/archive/id/draft-chen-oauth-agent-authz-use-cases-05.html)

**MCP gateways:** [Runlayer](https://www.runlayer.com/) · [Mintive](https://www.mintmcp.com/blog/meet-mintive) · [Docker MCP gateway](https://www.docker.com/products/mcp-enterprise-gateway/) · [Cloudflare MCP server portals](https://developers.cloudflare.com/changelog/post/2026-09-24-mcp-portals-ga/)
