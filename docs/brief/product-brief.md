# Lucidio product brief

AI security harness · Product and engineering · 3 December 2026 · Version 13

**Status of the facts.** The vendor facts come from vendor documents that we read on 28 November 2026. We did not test them in a live workspace. The [coverage matrix](coverage-matrix.md) gives the detail and the sources. The facts about what ChatGPT's site sends come from the [browser capture spike](../tracks/browser-capture/lucidio-app-browser-capture.md). It read chatgpt.com in the Lucidio app from 30 November to 2 December 2026.

## Table of contents

- [Summary](#summary)
- [Decisions](#decisions)
- [Words used in this document](#words-used-in-this-document)
- [Customer and requirements](#customer-and-requirements)
  - [Three facts about one action](#three-facts-about-one-action)
- [Threats](#threats)
- [Principles](#principles)
  - [What we must not claim](#what-we-must-not-claim)
  - [What can remove the advantage](#what-can-remove-the-advantage)
- [Phase 0: tasks before the build](#phase-0-tasks-before-the-build)
  - [What Phase 0 can change](#what-phase-0-can-change)
- [Step 1: visibility](#step-1-visibility)
  - [What step 1 shows](#what-step-1-shows)
  - [Observe mode](#observe-mode)
- [The product](#the-product)
  - [Goal](#goal)
  - [The five checks](#the-five-checks)
  - [An example policy](#an-example-policy)
  - [Scope](#scope)
  - [The parts](#the-parts)
  - [How the parts connect](#how-the-parts-connect)
  - [How each check works](#how-each-check-works)
  - [How a tool call works](#how-a-tool-call-works)
  - [Tool servers and tool lists](#tool-servers-and-tool-lists)
  - [Sign-in to tools](#sign-in-to-tools)
  - [When the laptop is closed](#when-the-laptop-is-closed)
  - [Where the data is](#where-the-data-is)
  - [The admin screen](#the-admin-screen)
  - [Response levels](#response-levels)
  - [Detections](#detections)
  - [Who does what](#who-does-what)
  - [How it works for each vendor](#how-it-works-for-each-vendor)
  - [What each requirement gets](#what-each-requirement-gets)
  - [Why an app, and not a browser extension](#why-an-app-and-not-a-browser-extension)
  - [Why a relay](#why-a-relay)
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
- [Changes from version 12](#changes-from-version-12)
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

The green area is your company. The employee laptop runs the Lucidio app, with its browser and its MCP proxy. The app checks each action that passes through it. Tool calls pass through Lucidio's relay, which keeps no tool inputs or results. "How the parts connect" shows the full flow of a tool call.

The picture comes from [lucidio-in-one-picture.svg](images/lucidio-in-one-picture.svg). Edit that file, and then make the PNG again at double size.

An AI agent acts for a person. Thus access control must check more than the person. For each action, Lucidio checks five things:

1. **The right person.**
2. **The right model.**
3. **The right action.** A draft of an email is different from a sent email.
4. **The right approval.** For some actions, the person must approve first.
5. **No detection.** Lucidio has a list of specific detections. A detection in one AI product counts in all AI products.

Lucidio has three parts:

- **The Lucidio app**, on each employee laptop. It has its own browser and an MCP proxy. Employees use the AI products in the browser. The AI agents call their tools through the proxy. The app does the checks and the detections, and it makes the records.
- **A relay**, in Lucidio's cloud. The AI product calls each tool at a Lucidio address. The relay sends the call to the proxy on the person's laptop.
- **A control service**, in Lucidio's cloud. It holds the policy and the accepted tool lists. It signs in each person to the connectors.

With the lock, a fourth part is necessary: the exit address. See "The parts".

The records go to the company's own log tools, through OTEL. Conversation text and tool tokens stay inside the company. See "Where the data is".

**Step 1 is visibility.** It shows which person, with which AI agent, calls which tool, with which model and which approval. It does not block yet. See "Step 1: visibility".

A later add-on, the console, gives an investigation screen and detections that compare many employees. The go-to-market plan is a free product with a paid tier. See "Go-to-market".

The claim for the first commercial offer:

> One app for the company's AI products. It shows each action that passes through the app: the person, the model, the tool and the approval. Conversation text and tool tokens stay inside your company. Tool calls pass through Lucidio's relay, which keeps no tool inputs or results.

Eight facts shape the plan:

- The main threat is an AI agent that is compromised or that acts outside its task. See "Threats".
- Both vendors already control tools and models for each group. An admin sets this by hand. We found no program interface for these settings. But a program can change the members of a group.
- The system that receives an action cannot see the model or the person's approval. A browser that Lucidio controls possibly can. Phase 0 task 5 tests this.
- A browser cannot see what the agent does in the vendor's cloud. An MCP proxy can, for tools that connect through it.
- Both vendors accept a custom MCP server as a connector, with a sign-in for each employee.
- For web products, the vendor's cloud calls the tool. It cannot reach a laptop directly. Thus a relay is necessary.
- Neither ChatGPT Enterprise nor WRITER has a hook for a customer server. Claude Enterprise has one.
- Enterprise browsers and MCP gateways are already available from other companies. See the appendix.

## Decisions

We decided these things on 28 and 29 November 2026:

- The five checks are the core of the product.
- The first delivery is the Lucidio app on each employee laptop. It has its own browser and an MCP proxy.
- The checks, the detections and the records are on the laptop. The records go to the company's OTEL.
- The AI products reach the proxy through a relay that Lucidio operates. The relay keeps no tool inputs or results.
- Each tool server is a separate connector, with its real tools. The sign-in is split, thus the tool tokens stay on the laptop.
- A tool call to a closed laptop returns an error. The app keeps the laptop awake while an agent works.
- Step 1 is visibility for ChatGPT and WRITER, web only. Blocking comes later.
- A later add-on, the console, gives an investigation screen and central detections.
- The go-to-market plan is a free product, with a paid tier.
- The product protects against a rogue agent and against an employee's mistake. It does not protect against an employee who attacks the app.
- Lucidio uses the vendor's hook where there is one.

Phase 0 comes first. It needs no product code. Its results decide the details of the build.

The most urgent open decision is the browser in the Lucidio app. See "Open decisions".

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
| Lucidio app | The app on the employee's laptop. It has its own browser and the MCP proxy. Earlier drafts called it the "Corp AI app". |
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
| Pilot mode | A free start for one group of employees, with no lock and no connectors. |
| Observe mode | Each check records what the policy would decide, and permits each action. |
| Step-up | A request for more proof or approval before an action. It comes after step 1. |
| Step 2 | The release after step 1: blocking and step-up (build item 7). |
| Detection | A rule that finds one specific event or pattern. |
| Response level | The access of one person: Normal, Restricted or Suspended. It comes after step 1. |
| Record | One entry about one action or one detection. |
| Log tools | The customer's own systems that store and search records. |
| OTEL | OpenTelemetry. An open standard that sends records to a company's log tools. |
| MDM | Mobile device management. The customer's system that installs software on laptops. |
| Hook | An interface of the vendor. The vendor asks a customer server before it acts. |
| LLM | A large language model. |
| Desktop agent | An AI agent that runs on the laptop, for example a coding agent. |
| Box | A closed environment on the laptop for a desktop agent. It comes later. |
| Skill | A package of instructions, scripts and files that an AI agent follows. |
| File store | A storage service that the customer owns, for example S3, GCS or Azure Blob. Later, it keeps copies of skill files. |
| Session | One period in which an employee uses an AI product in the app's browser. |
| Conversation | One chat between an employee and an AI product. |
| Sandbox test | A test that runs an MCP server or a skill in an isolated environment, before an admin accepts it. The customer calls this "detonation". |

## Customer and requirements

Charles's organization uses ChatGPT and WRITER. He gave eight requirements in an interview. He added a ninth later.

This plan depends on one customer. We do not know if other customers have the same requirements.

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
- **Facts 2 and 3, for tools that connect through the MCP proxy.** The proxy makes the decision. It sees the answer of the other system.
- **Facts 2 and 3, for other tools.** Only the vendor's logs can show the decision. Nothing shows the result.

## Threats

| Threat | In the plan? | Main control |
|---|---|---|
| An AI agent that is compromised. Example: hidden instructions in a document or in tool data change what it does. | Yes | The MCP proxy, the approval check and the detections |
| An AI agent that acts outside its task. | Yes | The action check and the approval check |
| An employee's mistake. Example: a credential in a prompt. | Yes | The detection of secrets in prompts, in the Lucidio app |
| An AI agent or an extension in the employee's usual browser that reaches the AI products. | Partly | The Lucidio app keeps its sessions separate. Only the lock stops the work account in other browsers. |
| An attacker who controls Lucidio's relay or the control service. | Partly | The relay holds no tool tokens. But it sees connector tokens, and step 1 permits each call. Thus such an attacker can call tools as any person whose laptop is online. Short token lives reduce this. Blocking, after step 1, reduces it more. |
| An employee who attacks the Lucidio app on purpose. | No | The employee controls the laptop. |
| An attack on the vendor or on the model. | No | The vendor's responsibility. |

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
- **"One person can deploy it."** Pilot mode needs one step by the identity provider admin. The full product needs IT and the vendor admins.
- **"All parts are on the laptop."** The relay and the control service are central. With the lock, the exit address is central too.
- **"Lucidio stores nothing."** The relay sees tool calls and results on their way, and keeps their facts. The control service keeps detection events that name a person.
- **"Tool calls work when the laptop is closed."** A call to a closed laptop returns an error.
- **"We see everything."** The app sees what the employee sends and reads, and the tool calls that go through the proxy. For built-in connectors and the vendor's own tools, it sees only what the page receives.
- **"We see full tool inputs and results without the MCP proxy."** For web apps, the raw results of a tool ("from MCP") and background jobs often stay in the vendor's cloud. They never reach the browser. For example, the page did not receive the work of a ChatGPT subagent.
- **"We save skill files in step 1."** Step 1 records the names of skills, their changes and their use only. Copies of skill files come later.
- **"We block risky actions."** Step 1 records only. Blocking comes later.
- **"We make the product ask for approval."** The vendor decides when the product asks. The proxy can put a write mark on a tool, and the vendor can use that mark. The mark is not a guarantee.
- **"We stop each risky action immediately."** Later, this is possible in the app, at the proxy and at the relay. A change of group takes some minutes, and a job in progress continues.
- **"We protect against an employee who attacks the app."** This is not in the threat list.
- **"No proxy."** With the lock, the browser's traffic leaves through the exit address. Tool calls pass through the relay.
- **"We change employees to a less expensive model."** This is not possible for web products with a price for each seat.

### What can remove the advantage

- **Vendor hooks.** Claude Enterprise lets a customer server permit or refuse each prompt and tool call. If OpenAI and WRITER add a hook, the checks in the app and the proxy are less necessary.
- **An enterprise browser at the customer.** A customer with Island or with Palo Alto's browser possibly does not want a second app.
- **An existing MCP gateway.** A customer with an MCP gateway already has a central place for tool calls.

## Phase 0: tasks before the build

Phase 0 uses what the customer has today. We do these tasks with Charles.

| # | Task | What we do | What it tells us |
|---|---|---|---|
| 1 | Plans, laptops and log tools | Confirm the enterprise plan of each product, with single sign-on and group sync. Ask which operating systems the laptops use. Ask how the customer installs software. Ask which log tools the customer uses. Ask where the console must run, later. | If the vendor controls are available. Which operating system is first. If the log tools accept OTEL. Where the console must run. |
| 2 | Priorities | Ask Charles to rank the nine requirements. Ask which actions must have approval. Ask which tool servers and built-in connectors the agents use. Ask which desktop agents are important, and when. Ask who must give permission for a free tool, and who can install it. | Which checks, detections and tool servers are most important. How soon the box for desktop agents is necessary. If pilot mode is possible at this customer. |
| 3 | Control by hand | Write a test policy for two groups. Set it by hand in both products. Make a restricted group. Set one write tool to "always ask". | If the vendor settings can do the control, the approval and the Restricted level. |
| 4 | Logs by hand | Do a scripted test in both products. Get the logs. In each record, look for the person, the conversation, the model, the tool and the text. | What the vendor's logs add to an investigation. |
| 5 | Model and approval in the site | In each product, select a model and cause an approval question. Look at what the site sends and shows. | If the Lucidio app can read the model and the approval question. |
| 6 | Tool call through a test relay | Run a test relay and a test MCP server. Add it as a custom connector in both products. Call a read tool and a write tool. Record what each call contains, and its time. | If the product asks before a write. If we can match a call to an approval question. If the delay is acceptable. |
| 7 | Response by hand | Move a test user between groups in the identity provider. Measure the time until each product applies the change. | If the response across vendors is possible, and its speed. |
| 8 | Network and web gateway | Do tasks 3 and 4 again with only the customer's web gateway. Check if the network lets the app keep a WebSocket open to the relay. | What the gateway already records and blocks. If the app can reach the relay. |
| 9 | Investigation by hand | Give an admin the name of a person and a date. Measure the time to find what that person did in both products. | The baseline for the product. |
| 10 | Vendor questions | Send each vendor the questions in the coverage matrix. | If the vendor permits its web app in an app with its own browser. If a program can set the settings. |
| 11 | Sign-in in a test app | Open each product in a test app that has its own browser. Sign in with the customer's sign-in method. | If sign-in and passkeys work in the Lucidio app. |
| 12 | Jobs with no person present | Ask which scheduled jobs and long agent tasks the groups use. Look at their schedules. | How often a closed laptop will cause an error. |
| 13 | A client in each tool | Try to register a sign-in client in Google and in the CRM, as the customer and as Lucidio. | Which tools review a client, and how long the review takes. |
| 14 | Connectors in the browser | In ChatGPT Enterprise and WRITER, run a built-in connector and a custom MCP server: one read that runs with no question, and one write that asks for approval. Read the browser traffic: HTTP, event streams and the WebSocket hand-off. Check if it shows the tool name, the full inputs ("to MCP"), the raw results ("from MCP") and background calls. | What the browser sees with no MCP proxy. If build item 4 (the relay and the MCP proxy) must stay in step 1, or can move to step 2. |
| 15 | Skills in the browser | In ChatGPT Enterprise and WRITER, read the browser traffic for three things. A person opens the list of skills. A person installs, uploads, imports (from GitHub in WRITER), edits or removes a skill. A person uses a skill, or the agent selects one. Check if the traffic has the files of a skill, or if they need an admin export interface. | Which skill events step 1 can record reliably. If the browser shows when the agent selects a skill. How to get the files of a skill later. |

Tasks 6 and 11 use test code that we write. It is not product code. Tasks 14 and 15 can use the Lucidio app with a recorder of the traffic, as the browser capture spike did.

### What Phase 0 can change

| Phase 0 result | Effect on the plan |
|---|---|
| Sign-in does not work in an app that has its own browser. | Use the fallback in "Other approaches": a launcher that opens the customer's own browser. |
| The customer cannot install the app on some laptops. | Those people cannot use the connectors through Lucidio. A browser in Lucidio's cloud is a later option for them. |
| The customer's log tools do not accept OTEL. | Add a second record format for those tools. |
| The network blocks the WebSocket to the relay. | The app uses a fallback over plain HTTPS. |
| Many tool calls arrive when laptops are closed. | Examine a central MCP proxy that the customer operates, for those jobs. |
| A tool does not accept a client from Lucidio, or its review takes too long. | The customer registers its own client in that tool. |
| Desktop agents are important soon. | Build the box for desktop agents earlier. |
| The site does not show the model or the approval question in a stable form. | For that vendor, that check becomes a detection after the event. |
| We cannot match tool calls to approval questions reliably. | The approval check for tool calls waits for a better method. |
| The customer must keep a built-in connector. | That tool does not go through the proxy. The app sees only what the page shows. |
| A change of group takes too long. | Later, the app, the proxy and the relay do the immediate block. The change of group follows. |
| Charles does not put these checks near the top. | Examine the plan again before the build starts. |
| The browser sees enough connector inputs and results for step 1. | Examine a move of build item 4 (the relay and the MCP proxy) to step 2. Then step 1 is a release with the browser only, and comes sooner. This also moves requirement 1 (accepted tool lists), the tool tokens on the laptop and the check for a different call to step 2. See open decision 15. |
| The browser does not see the raw connector results ("from MCP"), or the inputs of calls that run with no question. | Keep build item 4 in step 1 for custom connectors. Browser records are partial visibility for built-in connectors and in pilot mode. |
| The browser does not show when the agent selects a skill. | Step 1 records the list of installed skills, the changes in the browser and the skills that a person selects. Write the automatic use as a limit for that vendor. |

## Step 1: visibility

Step 1 is the first release. It shows what AI agents do. It does not block.

| Topic | In step 1 | Later |
|---|---|---|
| Products | ChatGPT Enterprise and WRITER | More products |
| Apps | The web apps, in the Lucidio app | Desktop agents, in a box |
| Checks | All five checks, in observe mode | Blocking and step-up |
| Tools | Custom connectors for tool servers, through the MCP proxy, with full records. Built-in connectors and the vendor's tools, with records of what the page receives | Built-in connectors, if the customer replaces them |
| Skills | Records of the installed skills, skill changes and skill use. No files | Copies of skill files in the customer's file store. Sandbox tests |
| Records | To the company's OTEL | The console add-on |
| Response | Detection events in the admin screen | Response levels, and the response through the identity provider |
| Lock | Optional. See open decision 4 | Part of the full product |
| Distribution | MDM, or a self-install in pilot mode | |
| Price | Free | The paid tier |

### What step 1 shows

- **For each conversation:** the person, the AI product, the model, the prompts, the uploads and the answers.
- **For each tool call through the proxy:** the person, the AI product, the tool server, the tool, the inputs, the result and the approval.
- **For each tool call that the page receives:** the person, the AI product, the tool, and what the page receives of the inputs and the result. This includes built-in connectors and custom MCP servers, also with no proxy. Each tool record names its source: `browser` (partial: only what the web app receives) or `mcp_proxy` (the full inputs and result).
- **For skills (events only):**
  - **Installed skills:** the list of skills, when the web app loads it for the person. The app does not compare lists. The log tools compare them over time.
  - **Skill changes:** each install, upload, import, edit or removal of a skill in the app.
  - **Skill use:** each conversation that uses a skill: when the person selects it, and when the agent selects it, if Phase 0 task 15 shows that the browser sees this.
  - **Not in step 1:** the bytes of uploaded skill files, their hashes, and a file store. CDP does not give the body of an uploaded file without a `webRequest` listener.
- **What the policy would decide.** Each record says if the policy would permit or block the action.

A tool call does not name the model or the approval. Thus the record marks them as "matched", not as certain.

Build item 4 (the relay and the MCP proxy) stays in step 1, with one exception. Phase 0 task 14 can show that the browser records are enough for step 1. If the team then accepts what moves to step 2, item 4 moves to step 2. See "What Phase 0 can change" and open decision 15.

### Observe mode

- **Each check is in the path of the request from the start.** In step 1, the decision is always "permit", and the app makes a record.
- **The record says what the policy would decide.** This shows the value, and the rate of incorrect detections, before blocking starts.
- **Some controls enforce from the start, because the design needs them.** The relay checks each connector token. It refuses tool servers that the customer did not accept. The proxy shows only accepted tools.
- **The app measures the delay that each check adds.**
- **To start blocking, the admin changes the policy.** Messages to the employee and step-up come in build item 7.

## The product

### Goal

Give employees one app for the AI products that the company selects. For each action that an employee does with an AI agent, check five things and make a record. Refuse the action when a check fails, where Lucidio can. When a detection fires, respond in all AI products.

Keep conversation text and tool tokens inside the company.

Step 1 makes records only. See "Step 1: visibility".

### The five checks

| # | Check | Question |
|---|---|---|
| 1 | Person | Is this the right person? |
| 2 | Model | Does the policy permit this model for this person? |
| 3 | Action | Does the policy permit this action? |
| 4 | Approval | Did the person approve, if the policy requires approval? |
| 5 | Detections | Did a detection fire for this person, in any AI product? |

### An example policy

| Group | AI product | Model | Action | Approval |
|---|---|---|---|---|
| Finance | ChatGPT Enterprise | Model A only | Make an email draft | Not necessary |
| Finance | ChatGPT Enterprise | Model A only | Send an email | The person must approve |
| All other groups | All products | All models | Send an email | Refused |

No vendor can express these rules across products. "How each check works" says where Lucidio enforces each part.

### Scope

| Topic | In the product | Not in the product |
|---|---|---|
| Products | ChatGPT Enterprise and WRITER, on their enterprise plans | Other AI products |
| Accounts | Work accounts | Personal accounts |
| Apps | The web apps of the AI products, in the Lucidio app | Desktop agents and local MCP servers. They are a later part, in a box |
| Laptops | Laptops with the Lucidio app. The first operating system is open decision 5 | Phones and tablets |
| Tools | Tool servers with a custom connector through the MCP proxy, with full records. Built-in connectors and tools that the vendor operates, for example web search, with partial records from the browser | Checks before the action, and full inputs and results, for tools that do not go through the proxy |
| Skills | Records of the installed skills, skill changes and skill use | Skill files and their storage. They come later |
| Checks | The five checks, for each action that the app can see | Tool calls when the laptop is closed. They return an error |
| Records | A record of each action and each detection. The records go to the customer's log tools | A store of records and an investigation screen. They are in the console add-on |
| Response | Restrict or suspend a person in all products | A stop of a job that is in progress |
| Requirements | 1 to 6, and parts of 7, 8 and 9 | Analysis across conversations in 7. The sandbox test in 9 |

### The parts

| Part | Where | What it does |
|---|---|---|
| Browser | In the Lucidio app | It has its own sign-in state. It shows the AI products that the company selects. It sees what the employee sends before the vendor gets it, and what the vendor returns. |
| MCP proxy | In the Lucidio app | It receives each tool call. It checks the call and records it. It calls the real tool server with the person's own tool token. The app runs in the background, thus the proxy works when the app's window is closed. |
| Relay | Lucidio's cloud | It receives each tool call at the connector address. It checks the connector token and sends the call to the person's main laptop over a WebSocket. It answers the vendor's request for a tool list from the accepted copy. It keeps no tool inputs, results or tool tokens. |
| Control service | Lucidio's cloud | It holds the policy and the accepted tool lists. It signs in each person to the connectors and issues the connector tokens. It sends app updates. It has the admin screen. Later, it changes groups in the identity provider. |
| Exit address | Lucidio's cloud, or the customer's network | Only with the lock. The app's browser reaches the AI products through it. It accepts traffic only from the customer's apps. It sees only encrypted traffic. |
| Policy | The control service, with a copy in each app | The rules. Each rule names a group, an AI product, the models, the actions, and the approval for each action. |
| Records | The customer's log tools | One record for each action and each detection. The app sends them through OTEL. |
| Detections | In the app | A list of specific rules. Each rule finds one event or pattern. |
| Response | All parts | Three levels for each person. Later, the app, the proxy and the relay enforce the level. |

Where a vendor has a hook, Lucidio can also use it. The first two products have none.

### How the parts connect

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

Before the first call, the control service sends the policy and the accepted tool lists to the app. The app opens a connection to the relay from inside the company network, and keeps it open.

1. **The employee works in the browser of the Lucidio app.** The browser sees the prompt, the model and the answer. It also sees the approval, if the AI product asks for one.
2. **The AI agent calls a tool.** The vendor's cloud sends the call to the connector address at Lucidio's relay.
3. **The relay sends the call to the correct laptop**, through the open connection.
4. **The MCP proxy checks the call.** In step 1, it only records what the policy would decide.
5. **The proxy calls the real tool server with the person's tool token.** The result goes back the same way.
6. **The app sends a record of the action** to the company's log tools.

With the lock, the browser's traffic to the AI product also leaves through the exit address. The diagram does not show this.

### How each check works

| # | Check | Browser | MCP proxy | Limit |
|---|---|---|---|---|
| 1 | Person | The employee signs in to the app with the work account. | The connector token names the person. | A person can use the connectors only from a laptop with the app. |
| 2 | Model | The browser sees the model that the employee selects. | A tool call does not name the model. The proxy gets it from the browser, in the same app. | If the vendor selects the model automatically, the app sees "automatic". |
| 3 | Action | The browser sees the action in the approval question. | The proxy sees each call before the tool server gets it. It also sees the result. | The proxy sees only the tools that connect through it. |
| 4 | Approval | The browser sees the approval question and the employee's answer. | The proxy compares each call with the approved action. | The vendor decides when the product asks. |
| 5 | Detections | The app runs the detections on what the employee sends and reads. | The app runs the detections on tool calls and tool data. | Desktop agents are a later part. |

- **Record.** The app makes a record of each check: the person, the model, the action, the approval and the time.
- **How the browser sees.** The app reads each network request before it leaves the laptop.
- **Step 1 and later.** In step 1, each check only makes a record. Later, the browser can block a request, and the proxy can refuse a call.
- **When a check cannot read the site.** The app gives a warning. See open decision 2.

### How a tool call works

1. The employee asks the agent to do an action, in the browser of the Lucidio app.
2. The AI product asks the person for approval, if its settings require this. The browser keeps the answer on the laptop.
3. The AI product calls the tool at the connector address. The call carries the connector token.
4. The relay checks the token. It sends the call to the person's main laptop, over the laptop's WebSocket.
5. The MCP proxy checks the token again. It checks the inputs against the accepted tool list.
6. The proxy does the checks. Is the person in a session? Is the model permitted? Did the person approve this action?
7. In step 1, the proxy always permits, and records what the policy would decide.
8. The proxy calls the real tool server with the person's tool token. It records the call and the result, and it returns the result.

- **The match is on the laptop.** The browser and the proxy are in one app. Phase 0 task 6 measures how exact the match is.
- **A call that is different from the approval.** The proxy compares the call with the approved action. This finds an agent that asks for one thing and does a different thing.
- **A call with no browser session.** The laptop is on, but the person has no session, for example during a scheduled job. The policy says what the proxy does. See open decision 3.
- **A closed laptop.** The relay returns an error. See "When the laptop is closed".
- **Tools that do not connect through the proxy.** They get the checks of the browser only.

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
- **The AI vendor and the relay never see a tool token.**
- **Employees use their own work accounts in the AI products.** Lucidio stores no vendor passwords.
- **Each tool needs a registered client.** Either the customer registers its own client in each tool, or Lucidio registers one and passes each tool's review. See open decision 7.
- **One main laptop for each person, in step 1.** The relay sends the person's calls to that laptop. A second laptop must connect each tool again.
- **A lost laptop has tool tokens on it.** The customer revokes them in each tool. The control service tells the app to delete them.
- **We do not pass the sign-in through to the tool server.** The MCP specification forbids this. Also, the AI vendor and the relay would then hold the tool tokens.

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
| The records | The customer's log tools | No. With a console that Lucidio hosts: yes |
| Tool inputs and results | They pass through the relay to the proxy | No. The relay sees them on their way, but does not keep them |
| Tool tokens | On the laptop | No |
| Connector tokens | At the AI vendor | Lucidio issues them and can revoke them. They work only through the relay |
| The facts of each tool call: time, customer, person, tool server and result | The relay | Yes, for a limited time. See open decision 11 |
| The policy and the accepted tool lists | The control service | Yes |
| Detection events: the person, the detection and the time | The control service | Yes. They contain no conversation text |
| The state of each app: its version, and if it is online | The control service | Yes |
| Browser traffic, with the lock | It passes through the exit address | No. The exit address sees only encrypted traffic |
| Skill records: the installed list, the changes and the use | The customer's log tools, through OTEL | No. Lucidio does not store the files of a skill |

- **The customer selects what a record contains.** A record can have the facts only, or the facts and the text. See open decision 10.
- **A record never contains a secret that a detection finds.** It contains a masked form.
- **Vendor logs go directly to the customer's log tools.** Lucidio gets them only if it hosts the console.

### The admin screen

The control service has a screen for the security admin. It is part of step 1. It shows five things:

- **The policy.** The admin writes and changes the rules.
- **The tool lists.** The admin accepts the copy of each list.
- **Detection events.** Each event names the person, the detection and the time. The admin can mark an event as incorrect.
- **Response levels.** Later, the admin sees the level of each person and confirms each change.
- **The apps.** The screen shows the version of each app, and if it is online.

The admin screen shows no conversation text and no tool data. For these, the admin uses the company's log tools. Later, the console add-on gives an investigation screen.

### Response levels

Response levels come after step 1. In step 1, a detection makes an event only.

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

This is the first list. It is a proposal. Phase 0 and the customer set the final list.

| Detection | Browser | MCP proxy | Proposed response, later |
|---|---|---|---|
| A credential or a secret in a prompt | Yes, before the vendor gets it | No | Block the request. Tell the employee why. |
| A bulk upload, or an unusual volume | Yes | Yes, for tool calls | Restrict the person. |
| A model or an action that the policy does not permit | The model for each request | The action for each tool call | Block the request or refuse the call. |
| A tool call that is different from the approved action | Gives the approved action | Yes | Refuse the call. Restrict the person. |
| Suspicious tool calls by the agent | No | Yes | Refuse the call. Restrict the person. |
| A change in the tools of a tool server | No | Yes, against the accepted copy | Refuse calls to that tool server. |

- **In step 1, each detection makes an event and a record.** The response column is for later.
- **What the app cannot see.** It cannot see what the agent does in the vendor's cloud. It sees the tool calls that go through the proxy.
- **Vendor logs.** They are a second source for an investigation. The detections do not use them. The console add-on can use them later.
- **Detections that compare many employees.** They are not in step 1. The customer's log tools can do them with the records. The console add-on has them later.

### Who does what

| Who | What they do |
|---|---|
| Security admin | Writes the policy. Accepts each tool list. Selects the detections. Marks incorrect detections. Later, confirms each change of level. Searches the records in the company's log tools. |
| IT admin | Installs the Lucidio app with MDM. Registers the app and the control service in the identity provider. Gives the app the address of the company's OTEL. Sets the roles, the groups and the approval settings in each vendor's admin pages. Adds a custom connector for each tool server. Registers a client in each tool, if the customer owns the clients. Turns off the built-in connectors that the proxy replaces. |
| Vendor | Enforces its settings. Asks the person for approval. Calls the connector address. Writes its logs. |
| Lucidio | Makes and updates the Lucidio app. Operates the relay and the control service. |
| Employee | Opens the Lucidio app and selects an AI product. Uses the vendor's own interface. Signs in to each connector, and connects each tool one time. Approves actions when the product asks. |

### How it works for each vendor

| Part | ChatGPT Enterprise | WRITER |
|---|---|---|
| Tool and model control | Roles on groups. Each role sets the models, the connectors and the custom MCP servers. Read and write are separate switches for each connector. | Each group gets its models and its connectors. Each tool in a connector is on or off. |
| Setting that makes the product ask | A permission for each app: always ask, permit read actions, or permit low-risk actions. | Approval steps for playbook steps. We did not check the agent chat. |
| Custom connector for each tool server | An admin or an owner publishes a custom MCP server for the workspace. The tool list stays fixed until an admin publishes an update. | An admin adds a custom connector from an MCP server URL. The sign-in is for each user or for the organization. |
| Built-in connectors | Off by default. An admin turns each one on for a role. | An admin gives each connector to all users or to selected groups. |
| Data in a tool call | An anonymous user ID. We found no conversation and no model in the documents. | Not checked. |
| Write mark on a tool | The product uses the mark when it shows the call to the person. The mark is not a guarantee. | Not checked. |
| Group members | The customer's identity provider syncs the groups. The control service changes the members. | The customer's identity provider syncs the groups. The control service changes the members. |
| Vendor logs | Compliance logs. They arrive some minutes after the event. The vendor keeps them for 30 days. | Event logs. They contain model calls only. They hide the text unless the customer changes a setting. They do not always name the person or the tool. |
| Hook for a customer server | None in the documents. | None. WRITER's guardrails use fixed providers only. |
| Lock for the Lucidio app | Single sign-on is mandatory. The workspace accepts only the exit address. The lock applies to the whole workspace. | Password sign-in is off. The identity provider permits WRITER sign-in only from the exit address. WRITER documents no IP lock of its own. We did not test this design. |

An admin sets the vendor settings by hand. We found no program interface for them in the vendor documents.

### What each requirement gets

| Coverage | Meaning |
|---|---|
| **Prevent** | The vendor stops the action before it occurs. |
| **Detect** | The action occurs and a record shows it. |
| **Partial** | The vendor prevents or detects some cases only. |
| **None** | We found no control in the vendor documents. |

| # | Requirement | ChatGPT today | WRITER today | Lucidio adds |
|---|---|---|---|---|
| 1 | Approve MCP servers | **Prevent**, for each group | **Prevent**, for each group | Each tool server is a connector at Lucidio. The relay accepts only tool servers on the customer's list. An admin accepts each tool list, and a change waits until the admin accepts it. |
| 2 | Control model access | **Prevent**, for each group | **Prevent**, for each group | The model check for each request, in the browser. |
| 3 | Limit tools by user, product and model | **Partial** | **Partial** | The action check for each tool call at the proxy, with the model and the approval. Later, the Restricted level for one person. |
| 4 | Inspect inputs | **Detect** | **Prevent**, for prompts and uploads | A check of the input in the app, before the vendor gets it. Later, a block of one request. |
| 5 | Inspect outputs and actions | **Partial** | **Partial** | A check of answers in the app. For tools through the proxy: a check of each call, its data and its result. For other tools: a record of what the page receives. Later, a block before the action. |
| 6 | Audit by person | **Detect** | **Partial** | One record format for both products, with the person, the model, the action, the approval and the result. The records are in the customer's log tools. |
| 7 | Detect risky behavior | **Detect**, from logs only | **Partial** | The list of detections, in the app. Analysis across conversations is in the console add-on. |
| 8 | Respond immediately | **Partial** | **Partial** | Later: one response in all products, and an immediate block in the app and at the relay. No stop of a job, but the relay refuses its calls. |
| 9 | Sandbox test of MCP servers and skills | **Partial** | **Partial** | No sandbox test. An admin accepts each tool server in one place, and a change waits until the admin accepts it. In step 1, records of the installed skills, skill changes and skill use. Later, copies of skill files, and a sandbox test through a partner. |

### Why an app, and not a browser extension

The Lucidio app has its own browser and the MCP proxy. The browser opens the vendor's real site. The employee sees one list of the AI products that the company selects.

- **It controls more.** The app owns its browser. It reads each network request before it leaves the laptop. The page cannot undo this.
- **It keeps the sessions separate.** Other extensions and browser agents in the employee's usual browser cannot reach them.
- **It runs the MCP proxy.** An extension cannot do this.
- **It can control desktop agents later.** An extension cannot do this either.

The costs of the app are in "Risks".

### Why a relay

For web products, the vendor's cloud calls the tool, and a laptop has no public address. Thus the relay is necessary.

- **The app opens a WebSocket to the relay** from inside the company network. Where the network blocks WebSockets, the app uses plain HTTPS. OpenAI's network guidance warns that some security gateways block or close WebSocket traffic.
- **The relay must decrypt each call to find the person.** All employees use the same connector address.
- **The relay keeps no tool inputs, results or tool tokens.** It keeps only the facts that it needs to operate.
- **The proxy needs no special permission from the vendor.** Custom connectors are a usual feature of both vendors.

The costs of the relay are in "Risks".

### Updates of the app

All tool calls through the connectors go through the app. With the lock, all AI use goes through the app too. Thus a bad update can stop AI use in the company. These safeguards are part of step 1:

- **A small group first.** Each update goes to a small group of laptops. It goes to all laptops only when that group has no problem.
- **The customer can hold a version.** The customer decides when a new version goes to its laptops.
- **The rules that read the vendor's page are separate from the app.** Lucidio signs them and sends them as data. A change of these rules does not need a new app version.
- **A quick way back.** The app keeps the last version of the app and of the rules. It can go back to them without a new installation.
- **An emergency procedure.** The admin removes the lock by hand in each vendor, for a short time. Employees can then use the AI products without the app. Tool calls through the connectors still need the app.

The admin records who removed the lock, and for how long. Use in that time shows only in the vendor's logs.

Without a connection to the control service, the app uses the last policy that it got.

### What the product needs

- The enterprise plan of each product, with single sign-on and group sync.
- MDM to install the Lucidio app, or a self-install in pilot mode.
- A registration of the app and the control service in the identity provider.
- Log tools at the customer that accept OTEL.
- Custom connectors in each product, with a sign-in for each employee.
- A registered client in each tool.
- The built-in connector turned off for each tool that the proxy replaces.
- A network that permits the app's connection to the relay.
- A vendor setting that makes the product ask before an action.
- Later, for response levels: an identity provider with a program interface for group members.
- A legal check in each country. The topics are the monitoring of employees, and automatic decisions about one person.

### Build order

Items 1 to 5 make step 1. Item 4 can move to step 2: see open decision 15. Item 6 is in step 1 only if open decision 4 says so. Item 7 makes step 2.

| # | What we build | What it gives | It depends on |
|---|---|---|---|
| 1 | The Lucidio app for one operating system: sign-in, the list of AI products, and the update safeguards | The browser | Open decisions 1 and 5. Phase 0 tasks 1 and 11 |
| 2 | The control service: the policy, the connector sign-in and the admin screen | The policy and the sign-in | Phase 0 task 1 |
| 3 | The browser checks in observe mode, with records to OTEL. Browser records of tool calls, also of connectors, and of skills: the installed list, changes and use | Checks 1, 2 and 4, recorded. Partial tool records with no proxy. Skill records | Items 1 and 2. Phase 0 tasks 5, 14 and 15 |
| 4 | The relay and the MCP proxy for one tool server, with split sign-in, accepted tool lists and keep-awake | Check 3, recorded. Requirement 1 | Item 2. Phase 0 tasks 6, 12 and 13. Phase 0 task 14 decides if it is in step 1 or step 2: see open decision 15 |
| 5 | Detections in observe mode, and the mark for incorrect detections | Check 5, recorded | Items 3 and 4 |
| 6 | The lock and the exit address | One permitted way to the AI products | Open decision 4 |
| 7 | Blocking and step-up | The five checks, enforced | Step 1, and the customer's agreement |
| 8 | Response levels, and the response through the identity provider | The response across vendors | Phase 0 task 7 |
| 9 | The box for desktop agents | The checks for desktop agents | Phase 0 task 2 |

### Tests

The numbers are proposals. See open decision 14.

| Test | When | Pass condition |
|---|---|---|
| Person | Step 1 | Each record of a scripted test names the correct person. |
| Lock | With the lock | A sign-in to the work account outside the Lucidio app loads no data. |
| Input | Step 1 | A test user types a test credential. The record shows a masked form, and says that the policy would block it. |
| Model | Step 1 | A test user selects a model that the policy does not permit. The record says that the policy would block it. |
| Approval | Step 1 | A test user asks the agent to send an email. The product asks for approval. The app records the approval question and the answer. |
| Tool call | Step 1 | The agent calls a tool. The record names the person, the AI product, the tool server, the tool, the inputs and the result. |
| Connector in the browser | Step 1 | We run one built-in connector and one custom MCP server with no proxy. The log has tool records with the source `browser`. |
| Skills | Step 1 | We open the list of skills, install a test skill, use it in a prompt and remove it. The log has records of the list, the install, the use and the removal. |
| Different call | Step 1 | The person approves an email to one address. The call names a different address. The record says that the policy would refuse it. |
| Tool tokens | Step 1 | We watch the network traffic of a scripted test. No tool token leaves the laptop. |
| Nothing kept at the relay | Step 1 | After a scripted test, the relay has no tool inputs and no results. |
| Closed laptop | Step 1 | We close the laptop. A tool call returns a clear error, and the relay counts it. |
| Keep awake | Step 1 | An agent works for one hour with no input from the person. The laptop does not sleep, and the screen locks. |
| Changed tool list | Step 1 | We change a tool of a test tool server. The old copy continues, and a detection fires. |
| Delay | Step 1 | The relay and the proxy add less than the agreed time to each tool call. |
| Lucidio's services stop | Step 1 | We stop the control service and the relay. The browser checks continue with the last policy. Tool calls return a clear error. |
| Bad update | Step 1 | We send a bad update to a test group. Those laptops go back to the last version. Other laptops do not get the update. |
| Incorrect detections | Step 1 | In one week of normal use, we count the detections that the admin marks as incorrect. The customer sets the limit. |
| Investigation | Step 1 | An admin finds each action of one person on one date in the company's log tools. This takes 10 minutes or less. |
| Refused action | Later | The policy refuses "send an email". The agent calls the tool. The proxy refuses the call. The email system shows no sent email. |
| Response across vendors | Later | A detection in one product restricts the test user in both products in 15 minutes or less. |
| Immediate block | Later | The app ends the test user's sessions in 1 minute or less. The relay refuses the next call. |

### Open decisions

1. **Which browser is in the Lucidio app?** Lucidio can put a full browser in the app. Then the control is the same on each operating system, but Lucidio must release each browser security fix. Or the app can use the browser part of the operating system. Then the operating system keeps it secure, but the control is weaker on some systems.
2. **What does the app do when it cannot read the model or the approval question?** It can block the request, or it can permit it and give a warning. In step 1, it permits and records.
3. **What does the proxy do for a call with no browser session?** Our proposal: it permits read actions and refuses write actions. In step 1, it permits and records.
4. **Does step 1 include the lock?** Without the lock, employees can use the AI products outside the app. With the lock, the IT and vendor admins must act. Also: does Lucidio or the customer provide the exit address?
5. Which operating system is first?
6. Which tool servers connect through the proxy first?
7. Does each customer register its own client in each tool? Or does Lucidio register one client and pass each tool's review?
8. Which changes of level are automatic, and which need an admin's confirmation?
9. The final list of detections, and the list of actions that need approval.
10. Does a record contain the conversation text, or the facts only?
11. How long do the relay and the control service keep the facts that they need?
12. The final split between the free product and the paid tier. Is there a limit on free use, for example a number of laptops?
13. Do we publish the source code of the Lucidio app and the relay? Then customers can check the data claim. But competitors can copy it.
14. The numbers in the pass conditions of the tests.
15. **Does build item 4 (the relay and the MCP proxy) stay in step 1, or move to step 2?** Decide after Phase 0 task 14. Compare a faster step 1 with what moves to step 2: accepted tool lists, tool tokens on the laptop, and the full results of tools ("from MCP").

### Other approaches

| Approach | Decision | Reason |
|---|---|---|
| All checks and a store of records in Lucidio's cloud | No | The customer's data would go to one more third party. |
| A central MCP proxy that the customer operates | Later option | It works when laptops are closed, and no tool data passes through Lucidio. But the customer must operate a server, which conflicts with the free start. |
| A relay that does not decrypt, with one address for each person | Not found | Both vendors set one connector address for the workspace. We found no way to give each person an address. |
| One generic tool that calls all other tools | No | It merges reads and writes. Then the vendor cannot ask before a write, and models use it less well. |
| The tool sign-in passed through to the tool server | No | The MCP specification forbids this. The AI vendor and the relay would hold the tool tokens. |
| A browser in Lucidio's cloud, streamed to the employee | Later, for laptops with no installation | It needs no installation. But it costs much, Lucidio holds the sign-in state, and the vendors have not permitted it. |
| A browser extension | No, for now | It costs less. But it controls less, it shares the browser with other agents, and it cannot run the MCP proxy. |
| A launcher that opens the customer's own browser, with a managed profile and an extension | Fallback | Use it if sign-in does not work in the app's browser. |
| A reverse proxy that shows the vendor's site from a Lucidio address | No | It breaks often. Phishing tools use this method, thus vendors defend against it. |
| The vendor's site in a frame on a Lucidio page | No | Both vendors send headers that prohibit this. We read the headers on 28 November 2026. |
| The customer's web gateway | Customer side | It can block personal accounts. Phase 0 measures it. |
| A model API gateway | No | The web products send model calls through the vendor's own servers. |

We write the code that reads the vendor's page one time. The Lucidio app uses it now. An extension or a browser in Lucidio's cloud can use it later.

## Console add-on

The console is a later add-on. It is not in step 1.

Step 1 has two gaps. The admin has no investigation screen, and no detection compares many employees. The console fills both.

| Topic | Console add-on |
|---|---|
| What it is | The top level of the control service. It adds a store of records, an investigation screen and central detections. |
| How it gets the records | The Lucidio app already sends records through OTEL. The console gets a copy. The app does not change. |
| Vendor logs | The console also gets the vendors' logs. Thus it shows jobs with no session, and built-in connectors. |
| Investigation screen | It shows the actions of one person in order: the model, the approval, the tool call and the result. |
| Central detections | They compare many employees and many conversations. Some of them use an LLM. |
| Response | A detection in the console changes the response level, in the same way as a detection in the app. |
| Where it runs | At the customer, or at Lucidio. The customer will select. The first release has one option. |
| Price | It is part of the paid tier. See "Go-to-market". |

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
- **The name is "console".** In security, "C&C" is the name for the servers of an attacker.

## Go-to-market

This plan is a proposal. It comes from our talks with security people. We did not test it with customers.

Some security people do not get the budget for the vendors that they want. Application security tools often get the budget first. A free product lets a frontline security person start without a budget. When the use covers the company, the security leader buys the paid tier.

### Why this design fits

- **A free user needs little storage at Lucidio.** The records go to the customer's log tools. The relay and support still cost money. See "Risks".
- **The data claim makes a free tool acceptable.** Security teams often distrust free tools, because such tools send data out. Lucidio keeps no conversation text and no tool inputs or results.
- **The path from free to paid is natural.** A frontline security team shows the value on its own. Then the security leader buys the paid tier for the company.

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

- **The relay and the control service are free, and Lucidio operates them.** Without them, a customer must operate servers before it can use the connectors. The control service holds no conversation text. The relay keeps no tool inputs or results.
- **The response across vendors is free in the app.** The app shows all the AI products. Thus a block in the app applies to all of them. The paid tier adds the identity provider. Then the response also reaches built-in connectors and laptops without the app.
- **The console must give what the customer's log tools cannot.** These are the AI actions of one person in order, detections across employees, and the vendors' logs. If not, the customer's own log tools are sufficient.

### Pilot mode

The full product needs IT and the vendor admins. A person who cannot get a budget possibly cannot get these rights either. Pilot mode is a free start that needs very little from other teams.

| Step | Who does it | In pilot mode? |
|---|---|---|
| Install the Lucidio app on the laptops of one group | The security person, or the group itself | Yes |
| Register the app for company sign-in | The identity provider admin | Yes, one time |
| Write the policy in the admin screen | The security person | Yes |
| Send the records to a log tool | The security person | Yes |
| The lock in each vendor | The workspace owner and the identity provider admin | No |
| Add a custom connector for each tool server | The workspace admin | No |
| The response through the identity provider | The identity provider admin | No |

- **What pilot mode gives.** The person, model and approval checks. The detections in the browser, for example secrets in prompts. Records for each person who uses the app. Tool records from the browser (partial, also for built-in connectors), and skill records (the installed list, changes and use), with no connector setup in the AI product.
- **What pilot mode does not give.** Without the lock, employees can use the AI products outside the app. Without the connectors, the proxy sees no tool calls, so pilot mode has no guaranteed raw tool inputs and results ("from MCP"). It has no blocking.
- **The purpose of pilot mode is evidence.** The security person uses it to get permission for the lock and the connectors.
- **The lock applies to all users at once.** In ChatGPT, the lock applies to the whole workspace. We did not check WRITER.

### How we measure it

- The number of pilots that start.
- The number of pilots that add the lock and the connectors, and the time to do it.
- The number of companies that buy the paid tier.

## Later

- **Blocking and step-up.** This is the next release after step 1. The checks are already in the path of each request.
- **Copies of skill files, in a file store that the customer owns (web apps and desktop agents).**
  - The customer connects its own file store, for example S3, GCS or Azure Blob. Thus skill files stay inside the customer's company (principle 3).
  - Lucidio saves each version of a skill's files (instructions, scripts and other files) for a review by a person. The event record links each saved copy, with its storage address and its SHA-256 hash.
  - For web apps, the app gets the files when a person uploads or edits a skill, with a `webRequest` listener where CDP cannot read the file. For shared skills and skills that come from GitHub, it uses the vendor's admin export interface, where there is one.
- **Local desktop AI apps, with full local visibility, before or with the box.** Desktop agents, for example Claude Code, Codex, Cursor and Claude Desktop, run on the employee's laptop. The agent, its skill files and its local MCP servers are all on the laptop. Thus Lucidio gets full visibility on the laptop, with no relay in the cloud and no errors when the laptop is closed.
  - **Full local MCP visibility ("to MCP" and "from MCP").** The desktop agent uses the local MCP proxy of the Lucidio app. This is for local MCP servers (`stdio` or HTTP) and for remote MCP servers. The proxy records all tool inputs and results on the laptop, with no relay and no certificate that decrypts traffic. This can come before the box makes sure that the agent cannot go around the proxy.
  - **Full local skill monitoring.** The app watches the agent's skill folders on the disk. It records the installed skills, the installs, edits and removals, and each use: when the agent reads a skill file or runs a skill script. It saves a full copy of each skill version in the customer's file store, for a review by a person.
- **Desktop agents, in a box.** The Lucidio app starts each desktop agent in a box. The box makes the MCP proxy the only MCP endpoint. The box limits the agent's network to the model and the proxy. The operating system must enforce the box, because the agent is on the same laptop as the app.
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
| The app is a large build | Each operating system needs its own build, installer and tests. | Start with one operating system and the browser. |
| A bad update of the app | It can stop AI use on all laptops. | The safeguards in "Updates of the app". |
| Sign-in in the app's browser | Employees cannot sign in, or passkeys do not work. Google blocks its sign-in in embedded browsers. | Phase 0 task 11 tests this. The launcher is the fallback. |
| The browser in the app | An old browser has known security problems. | Open decision 1. Release fixes quickly, or use the browser part of the operating system. |
| The relay is in the path of each tool call | If the relay stops, tool calls fail at all customers. | Operate the relay in more than one region. Measure its uptime. |
| With the lock, AI use depends on the exit address | If it stops, the browser cannot reach the AI products. | Operate it in more than one region. Or the customer provides it. See open decision 4. |
| An attacker controls the relay or the control service | The attacker can see tool data, and call tools as any person whose laptop is online. | The relay holds no tool tokens. Short token lives. Blocking after step 1. Publish the security design. |
| Closed laptops | Scheduled jobs and long agent tasks fail. | Keep laptops awake while an agent works. Phase 0 task 12 measures the rest. |
| Delay | Each tool call goes from the vendor to the relay, the laptop and the tool server. | Measure it in Phase 0 task 6 and in the "Delay" test. |
| Matching | The proxy can match a tool call to the wrong conversation or approval. | Records mark the match. One main laptop for each person. Phase 0 task 6 measures it. |
| Corporate networks | Some security gateways block WebSocket traffic. | A fallback over plain HTTPS. Phase 0 task 8 tests this. |
| A client in each tool | Some tools review a client before it can read sensitive data. We did not check each tool. | The customer registers its own client. See open decision 7. |
| Work for each tool server | Each tool server needs acceptance, a client and tests. | Start with few tool servers. See open decision 6. |
| Built-in connectors | They do not go through the proxy, and get no action check. A built-in connector can also do more than the tool server behind the proxy. | The admin turns off the built-in connector for each tool that needs the check. Phase 0 task 2 lists them. |
| Employees do not use the app | The AI products are in a separate window. With the lock, employees lose the vendor's desktop and mobile apps. | Make links open in the app. Measure this with the customer. |
| The vendor's site changes | A check can stop without notice. | The app gives a warning when it cannot read the model or the approval question. |
| Step 1 is less visible | It has the admin screen, but no investigation screen. | Give ready searches for common log tools. Build the console add-on later. |
| The console at Lucidio | Lucidio holds the customer's records. This is different from the main message. | The customer selects this. Lucidio gets security certificates and data agreements first. |
| A detection LLM in the console | It reads text that an attacker can write. | It has no tools. Its result is only a signal. |
| The free product costs Lucidio | The app is a large build. Free users need browser security fixes and support. Their tool calls pass through the relay. | Give free users support through documents. Measure the cost of each free customer. |
| A free tool can stop AI use in a company | A bad update affects free customers too. | The safeguards in "Updates of the app" apply to free customers too. |
| Trust in a free app from a new vendor | Security teams examine a free app on each laptop closely. | Publish the security design. See open decision 13. |
| The paid tier does not sell | The customer's own log tools can be sufficient. | The console must give what log tools cannot. See "Free and paid". |
| Others sell the same parts | Island and Palo Alto sell enterprise browsers. Many companies sell MCP gateways. Island has both. | The differences are the five checks and the join of the browser and the proxy. The tool tokens on the laptop are also different. Check competitors before we claim them. |
| Vendor terms | Both vendors prohibit some types of access. The app reads the vendor's page. | Ask both vendors. Phase 0 task 10. |
| An incorrect detection | Later, it can stop a person's work. | An admin confirms each change of level at the start. |
| The control service has much access | It issues connector tokens. Later, it can change groups in the identity provider. | Limit its access to the AI groups. |
| One customer | The plan depends on Charles. | Interview five more customers during Phase 0. Ask them about the free product. |
| Laws about employees | The product records what each person does, and makes decisions about one person. | Do a legal check in each country. |

## Changes from version 12

| Change | Reason |
|---|---|
| Step 1 has tool records from the browser, also for built-in connectors and custom MCP servers with no proxy. Each tool record names its source: `browser` or `mcp_proxy`. | The browser capture spike records tool calls and responses of ChatGPT's web search and code tools. Version 12 assumed that the app sees tool calls only through the MCP proxy. |
| Step 1 has skill records: the installed list, the changes and the use. It saves no skill files. | Version 12 had skills only in the sandbox test, which comes later. |
| Phase 0 has task 14 (connectors in the browser) and task 15 (skills in the browser). Three rows in "What Phase 0 can change" use their results. | We must measure what the browser sees before we decide what step 1 needs. |
| Build item 4 (the relay and the MCP proxy) can move to step 2. Open decision 15 decides this after Phase 0 task 14. | A step 1 with the browser only can come sooner. The plan must say what then moves to step 2. |
| Two new claims that we must not make: full tool data with no proxy, and saved skill files in step 1. | The browser does not get all tool data, and step 1 saves no files. |
| "Later" has copies of skill files in a file store that the customer owns, and full local visibility for desktop agents, before or with the box. | Skill files must stay inside the customer's company. Desktop agents run on the laptop, so the app can see all their tool calls and skill files there. |
| The words "step 2" and "file store" are in "Words used in this document". | The new text uses them. |

## Related documents

- [Coverage matrix](coverage-matrix.md): what each vendor documents for each requirement, with evidence labels, vendor questions and sources.
- First brief: "AI security harness product brief", PDF, 28 November 2026.

## Appendix: competitor analysis

**Status of the facts.** We read vendor pages and press articles on 28 November 2026. The statements about products are the vendors' own claims. We did not test them. *Read twice* means that two independent readers read the source. *Read once* means one reader.

### What the analysis shows

1. **The AI vendors are the strongest competitors for control.** All three products in the table below let an admin set tools and models for each group.
2. **Many companies already read vendor logs.** OpenAI names eight compliance partners. Anthropic names more than 100. For ChatGPT, the log is not new.
3. **Detection on vendor data is not new.** Zenity says that it finds risky events in ChatGPT Enterprise through the compliance interface, and that it can remove access.
4. **We did not look for a response across vendors.** We do not know if a competitor has it.
5. **We found no competitor that sets tool and model rules in the AI product for each group.** Competitors enforce rules in their own browser, extension or gateway. Or they read vendor data and then report. A possible reason: the vendors give no program interface for these settings.
6. **Almost all competitors need software on the device or control of the network.** Lucidio now also needs software on the device.
7. **Sandbox tests for skills are already available.** Zenity and Okta offer them. We found none for MCP servers.
8. **No competitor that we checked names WRITER.**
9. **Standards for a person with an agent are in progress.** Okta's Cross App Access is in the MCP specification as "Enterprise-Managed Authorization". Several IETF drafts add the agent to the access token. We found none that gives proof of the model or of the person's approval. *From search summaries only.*
10. **Many companies sell MCP gateways.** Examples are Runlayer, Mintive, Docker, Cloudflare, Zscaler and Island. Island also has a browser. We did not check if a competitor joins a gateway with a view of the browser.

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

We found no commercial product that runs an MCP server in a sandbox and gives a result.

### What this means for Lucidio

These are recommendations. They are not decisions.

1. **Say clearly what is new.** The log, detection on vendor data, an enterprise browser and an MCP gateway are not new. The possible new parts are the join of the browser with the MCP proxy, and the tool tokens on the laptop. The response across vendors is possibly new too. The WRITER records are also new.
2. **Check the new parts against competitors before we claim them.** We did not look for them in this analysis.
3. **Do not claim "no installation".** The Lucidio app needs an installation. The claim is now different. Conversation text and tool tokens stay inside the company.
4. **Find a partner for sandbox tests.** Do not build them first.
5. **Say where the data is.** Gateway vendors get the customer's AI traffic in their cloud. Lucidio's relay sees only tool calls, and keeps no tool inputs or results. We did not check where enterprise browsers do their checks.

### Limits of this analysis

- We did not test a product.
- The market changes quickly. In 2026, Akamai bought LayerX and Okta bought Permiso.
- "We found none" is not proof. It shows the searches of one day.
- Some facts come from search summaries only. One example is the link between WRITER and Noma.

### Sources for the appendix

**AI products:** [Claude inference hooks](https://platform.claude.com/docs/en/manage-claude/inference-hooks) · [Claude IP allowlist](https://platform.claude.com/docs/en/manage-claude/ip-allowlist) · [Claude compliance partners](https://support.claude.com/en/articles/15167101-get-started-with-claude-compliance-api-integrations) · [Claude skills for enterprise](https://platform.claude.com/docs/en/agents-and-tools/agent-skills/enterprise) · [OpenAI compliance partners](https://openai.com/index/new-tools-for-chatgpt-enterprise) · [ChatGPT role-based access](https://help.openai.com/en/articles/11750701-managing-feature-access-with-role-based-access-control-in-chatgpt) · [WRITER roles and permissions](https://support.writer.com/articles/5831006655-understanding-roles-and-permissions-in-writer)

**Five nearest competitors:** [Zenity for ChatGPT Enterprise](https://zenity.io/chatgpt-enterprise) · [Zenity for Claude Enterprise](https://zenity.io/company-overview/newsroom/company-news/zenity-extends-ai-agent-security-and-governance-to-claude-enterprise) · [Island AI governance](https://www.island.io/blog/expanding-island-to-govern-your-ai-workforce) · [Island AI Protect](https://www.island.io/blog/enable-ai-safely-how-island-ai-protect-gives-security-the-visibility-to-say-yes) · [Island funding](https://www.island.io/press/island-announces-400-million-series-f-bringing-valuation-to-6-4-billion) · [Palo Alto AI Access Security](https://docs.paloaltonetworks.com/content/techdocs/en_US/ai-access-security/getting-started/introducing-ai-access-security.html) · [Palo Alto and ChatGPT Enterprise](https://docs.paloaltonetworks.com/saas-agent-security/activation-and-onboarding/onboard-ai-agent-platforms-to-saas-agent-security/onboard-chatgpt-enterprise-to-saas-agent-security) · [Palo Alto and Claude](https://www.paloaltonetworks.com/blog/2026/08/prisma-airs-unified-data-protection-for-claude/) · [Zscaler](https://www.zscaler.com/blogs/product-insights/how-zscaler-secures-the-agentic-ai-era) · [Netskope and Claude](https://community.netskope.com/blogs-21/securing-anthropic-s-claude-at-enterprise-scale-netskope-one-ai-security-for-claude-enterprise-and-claude-platform-8716)

**Other companies:** [Microsoft Purview and ChatGPT Enterprise](https://learn.microsoft.com/en-us/purview/ai-chatgpt-enterprise) · [Cloudflare AI integrations](https://blog.cloudflare.com/casb-ai-integrations) · [Cloudflare prompt protection](https://blog.cloudflare.com/ai-prompt-protection) · [Harmonic Security](https://harmonic.security/products/ai-governance-control-platform) · [Akamai Workforce Protector](https://www.akamai.com/products/akamai-workforce-protector) · [WitnessAI](https://witness.ai/analyze/) · [Arrakis connectors](https://arrakis.security/docs/connectors/)

**Sandbox tests:** [Zenity AI Total](https://zenity.io/research/ai-total) · [Permiso SandyClaw](https://permiso.io/blog/introducing-sandyclaw-dynamic-sandbox-ai-agent-skills) · [AIR Security launch](https://www.securityweek.com/ai-agent-firewall-startup-air-security-emerges-from-stealth-with-50-million/) · [AIR Security](https://www.air.security/) · [Cisco skill scanner](https://github.com/cisco-ai-defense/skill-scanner) · [Cisco MCP scanner](https://github.com/cisco-ai-defense/mcp-scanner) · [Snyk agent scan](https://github.com/snyk/agent-scan) · [Docker MCP Catalog](https://www.docker.com/blog/enhancing-mcp-trust-with-the-docker-mcp-catalog/)

**Standards:** [Okta on Cross App Access and MCP](https://www.okta.com/en-se/newsroom/articles/cross-app-access-extends-mcp-to-bring-enterprise-grade-security-to-ai-agents/) · [agent delegation chain draft](https://datatracker.ietf.org/doc/html/draft-asor-wimse-agent-delegation-chain-03) · [transaction tokens for agents draft](https://datatracker.ietf.org/doc/draft-araut-oauth-transaction-tokens-for-agents/00/) · [agent authorization use cases draft](https://www.ietf.org/archive/id/draft-chen-oauth-agent-authz-use-cases-05.html)

**MCP gateways:** [Runlayer](https://www.runlayer.com/) · [Mintive](https://www.mintmcp.com/blog/meet-mintive) · [Docker MCP gateway](https://www.docker.com/products/mcp-enterprise-gateway/) · [Cloudflare MCP server portals](https://developers.cloudflare.com/changelog/post/2026-09-24-mcp-portals-ga/)
