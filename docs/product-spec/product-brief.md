# Lucidio product brief

AI security harness · Product and engineering · 29 November 2026 · Version 10

**Status of the facts.** The vendor facts come from vendor documents that we read on 28 November 2026. We did not test them in a live workspace. The [coverage matrix](coverage-matrix.md) gives the detail and the sources.

## Table of contents

- [Summary](#summary)
- [Decision for the team](#decision-for-the-team)
- [Words used in this document](#words-used-in-this-document)
- [Customer and requirements](#customer-and-requirements)
  - [Three facts about one action](#three-facts-about-one-action)
- [Threats](#threats)
- [Principles](#principles)
  - [What we must not claim](#what-we-must-not-claim)
  - [What can remove the advantage](#what-can-remove-the-advantage)
- [Phase 0: checks before the build](#phase-0-checks-before-the-build)
  - [What Phase 0 can change](#what-phase-0-can-change)
- [The product](#the-product)
  - [Goal](#goal)
  - [The five checks](#the-five-checks)
  - [An example policy](#an-example-policy)
  - [Scope](#scope)
  - [The parts](#the-parts)
  - [How each check works](#how-each-check-works)
  - [How the two parts work together](#how-the-two-parts-work-together)
  - [Where the data is](#where-the-data-is)
  - [The admin screen](#the-admin-screen)
  - [Response levels](#response-levels)
  - [Detections](#detections)
  - [Who does what](#who-does-what)
  - [How it works for each vendor](#how-it-works-for-each-vendor)
  - [What each requirement gets](#what-each-requirement-gets)
  - [The Corp AI app: needs and costs](#the-corp-ai-app-needs-and-costs)
  - [The tool gateway: needs and costs](#the-tool-gateway-needs-and-costs)
  - [Updates of the app](#updates-of-the-app)
  - [Limits](#limits)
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
- [Changes from version 9](#changes-from-version-9)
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

Lucidio helps a security team to control what employees do with AI agents. The first products are ChatGPT Enterprise and WRITER.

An AI agent acts for a person. Thus the access question has more parts than before. For each action, Lucidio checks five things:

1. **The right person.**
2. **The right model.**
3. **The right action.** A draft of an email is different from a sent email.
4. **The right approval.** For some actions, the person must approve first.
5. **A person with no detection.** Lucidio has a list of specific detections. It applies them across all AI products that the person uses.

The design keeps the decisions and the data on the employee's device. Lucidio has three parts:

- **The Corp AI app.** It is on each employee device, and it has its own browser. Employees use all approved AI products in it. The app does all checks and all detections. It makes all records.
- **A tool gateway.** The AI product calls tools through it. It is a small central part. For each call, it asks the app on the person's device for the decision.
- **A control service.** It is a small central part. It holds the policy and the response level of each person.

The records go to the company's own log tools, through OTEL. Lucidio holds the policy. It does not hold the data.

A later add-on, the console, gives an investigation screen and detections that compare many employees. The customer selects where it runs.

The go-to-market plan is a free product with a paid tier. A frontline security person can start without a budget. See "Go-to-market".

When a detection finds risky use in one product, Lucidio can restrict or suspend the person in all AI products.

The claim for the first commercial offer:

> One app gives employees secure access to all AI products of the company. For each action of an AI agent, the app checks the person, the model, the action and the approval. By default, your data stays on your devices and in your own systems. You choose if Lucidio hosts the console.

Eight facts shape the plan:

- The main threat is an AI agent that is compromised or that acts outside its task. See "Threats".
- Both vendors already control tools and models for each group. An admin sets this by hand. We found no program interface for these settings. But a program can change the members of a group.
- The system that receives an action cannot see the model or the person's approval. A browser that Lucidio controls can see them.
- A browser cannot see what the agent does in the vendor's cloud. A tool gateway can, for tools that connect through it.
- Both vendors accept a custom MCP server as a connector, with a sign-in for each employee.
- For web products, the vendor's cloud calls the tool. Thus the tool gateway needs one central address.
- Neither ChatGPT Enterprise nor WRITER has a hook for a customer server. Claude Enterprise has one.
- Enterprise browsers and MCP gateways are already available from other companies. See the appendix.

## Decision for the team

On 28 November 2026, the team decided seven things:

- The five checks are the core of the product.
- The first delivery is the Corp AI app on each employee device.
- The checks, the detections and the records are on the device. The records go to the company's OTEL.
- Two small parts are central: the tool gateway and the control service. The customer can operate them.
- A later add-on, the console, gives an investigation screen and central detections. It runs at the customer or at Lucidio.
- Lucidio uses the vendor's hook where there is one.
- The product protects against a rogue agent and against an employee's mistake. It does not protect against an employee who attacks the app.

On 29 November 2026, the team decided the go-to-market plan: a free product, with a paid tier. See "Go-to-market".

Phase 0 starts first. It needs no product code. Its results decide the details of the build. See "What Phase 0 can change".

One decision is open and is urgent: which browser is in the Corp AI app? See "Open decisions". The tool gateway does not wait for that decision.

## Words used in this document

Each word has one meaning in this document.

| Word | Meaning |
|---|---|
| Policy | The full set of rules that a security admin writes. |
| Rule | One line of the policy. It names a group, an AI product, the models, the actions, and the approval for each action. |
| Group | A set of employees. ChatGPT calls it a group. WRITER calls it a team. |
| Identity provider | The customer's system for sign-in and for groups. |
| Tool | A function that an AI product can call. Connectors and MCP servers give tools to the product. |
| Action | One operation that an AI agent does with a tool. Examples: read a record, make an email draft, send an email. |
| Approval | The person's answer when the AI product asks before an action. |
| MCP server | A server that gives tools to an AI product. MCP is the Model Context Protocol. |
| Built-in connector | A connector that the vendor makes. It goes directly from the vendor to the other system. |
| Custom connector | A connector that the customer adds. It points to an MCP server. |
| Corp AI app | The Lucidio app on the employee's device. It has its own browser. The employee uses the company's AI products in it. "Corp AI app" is a working name. |
| Tool gateway | A small central service between the AI product and the tools. The customer adds it as a custom connector. |
| Control service | A small central service. It holds the policy and the response level of each person. It sends app updates. |
| Admin screen | The screen of the control service. It shows the policy, the detection events and the response levels. It shows no conversation text. |
| Console | A later add-on to the control service. It gets a copy of the records. It has an investigation screen and central detections. |
| Free product | The parts that a customer can use with no payment. |
| Paid tier | The parts that a customer pays for. The console is one of them. |
| Pilot mode | A free start for one team. The Corp AI app is on the devices of that team, with no lock. |
| Desktop agent | An AI agent that runs on the employee's device, for example a coding agent. |
| Box | A closed environment on the device. The Corp AI app runs a desktop agent in it. This is a later part. |
| Skill | A package of instructions, scripts and files that an AI agent follows. |
| Conversation | One chat between an employee and an AI product. |
| Session | One period in which an employee uses an AI product in the Corp AI app. |
| Record | One entry about one action or one detection. The Corp AI app and the tool gateway make records. |
| Log tools | The customer's own systems that store and search records. |
| OTEL | OpenTelemetry. An open standard that sends records to a company's log tools. |
| Hook | An interface of the vendor. The vendor asks a customer server before it acts. |
| Remote browser | A browser that Lucidio operates in its cloud. Version 6 used it. It is now a later option. |
| Detection | A rule that finds one specific event or pattern. |
| Response level | The access of one person: Normal, Restricted or Suspended. |
| Sandbox test | A test that runs an MCP server or a skill in an isolated environment before approval. The customer calls this "detonation". |

## Customer and requirements

Charles's organization uses ChatGPT and WRITER. He gave eight requirements in an interview. He added a ninth later.

This plan depends on one customer. We do not know if other customers have the same requirements.

Lucidio is a separate product concept. It does not depend on Thermus.

| # | Requirement | Meaning |
|---|---|---|
| 1 | Approve MCP servers | Only approved MCP servers are available. |
| 2 | Control model access | A group can use only the models that the policy names. |
| 3 | Limit tools by user, product and model | Example: a finance analyst can read an expense record but cannot change it. |
| 4 | Inspect inputs | Check prompts, pasted text and uploads before the model gets them. |
| 5 | Inspect outputs and actions | Check the answer, the data that a tool returns, and each change in another system. |
| 6 | Audit by person | Show who did what, with the product, the model and the tool. |
| 7 | Detect risky behavior | Find known bad patterns, and unusual behavior across conversations. |
| 8 | Respond immediately | Remove access, close a sign-in, and stop a job that is in progress. |
| 9 | Sandbox test of MCP servers and skills | Run each MCP server and each skill in a sandbox before approval. |

All nine requirements use two abilities: to **record** what occurs, and to **prevent** an action before it occurs.

### Three facts about one action

An AI agent asks to change a record in another system. There are three different facts:

1. **The request.** The conversation shows it.
2. **The decision.** Something permitted the action or refused it.
3. **The result.** Only the other system can show if the record changed.

What the records show:

- **Fact 1.** The Corp AI app sees the request and the person's approval.
- **Facts 2 and 3, for tools that connect through the tool gateway.** The app makes the decision. The tool gateway sees the answer of the other system.
- **Facts 2 and 3, for other tools.** Only the vendor's logs can show the decision. Nothing shows the result.

## Threats

| Threat | In the plan? | Main control |
|---|---|---|
| An AI agent that is compromised. Example: hidden instructions in a document or in tool data change what it does. | Yes | The tool gateway, the approval check and the detections |
| An AI agent that acts outside its task. | Yes | The action check and the approval check |
| An employee's mistake. Example: a credential in a prompt. | Yes | The input check in the Corp AI app |
| An AI agent or an extension in the employee's usual browser that reaches the AI products. | Yes | The Corp AI app keeps its sessions separate. The lock stops other browsers. |
| An employee who attacks the Corp AI app on purpose. | No | The employee controls the device. |
| An attack on the vendor or on the model. | No | The vendor's responsibility. |

## Principles

These principles guide the product. The table says if each one is an advantage over competitors and over the vendors' own controls. The appendix gives the evidence.

| # | Principle | Advantage? | Why |
|---|---|---|---|
| 1 | The employee keeps the vendor's own interface. Lucidio does not replace it. | No. It is necessary. | Browsers, extensions and gateways also keep the vendor's interface. |
| 2 | One installation gives access to all approved AI products. Later, it also controls desktop agents. | Possibly. | An extension cannot control a desktop agent. Island also has products for the browser and for the device. |
| 3 | By default, the customer's data stays on its devices and in its own log tools. Lucidio holds the policy, not the data. | Yes, against gateways and remote browsers. | Their clouds get the customer's AI traffic. We did not check where enterprise browsers do their checks. |
| 4 | The checks in the app do not depend on Lucidio's cloud. | Yes, against gateways. | If Lucidio's service stops, the app continues with the last policy. An inline gateway is in the path of each request. |
| 5 | Lucidio has one integration for each AI product, in depth. | Yes, if we keep each integration current. | Gateways use general checks for thousands of products. Lucidio can use the product's own terms: models, actions and approvals. |
| 6 | One record format and one response for all vendors. | Yes, for products that competitors do not include. Possibly for the response. | No competitor names WRITER. We did not look for a response across vendors in the competitor research. |
| 7 | The vendor enforces where it can. Lucidio adds only what the vendor cannot do. | This is a rule, not an advantage. | The vendors enforce group rules at the source. The tool gateway uses the vendors' own feature for custom connectors. |
| 8 | Lucidio knows the model and the approval, and uses them before an action. | Possibly. | The system that receives the action cannot see them. Island has a browser and an MCP gateway. We did not check if a competitor joins the two. |
| 9 | The AI sessions are separate from the employee's usual browser. | Yes, against browser extensions. | An extension shares the browser with other extensions and with browser agents. Enterprise browsers also keep sessions separate. |

Principle 3 is the main message for a buyer. A customer does not want its AI conversations at one more third party.

### What we must not claim

- **"Nothing to install."** The Corp AI app needs an installation on each device.
- **"One person can deploy it."** In pilot mode, one person can start with one team. The full product needs IT and the vendor admins.
- **"All parts are on the device."** Two small parts are central: the tool gateway and the control service.
- **"We never see your data."** By default, this is true for the sign-in state, the conversation text and the records. Tool data goes through the tool gateway. If Lucidio operates the tool gateway or the console, Lucidio gets that data.
- **"We see everything."** The app sees what the employee sends and reads. It sees the tool calls that go through the tool gateway. It does not see built-in connectors.
- **"We make the product ask for approval."** The vendor decides when the product asks. The tool gateway can put a write mark on a tool, and the vendor can use that mark. The mark is not a guarantee.
- **"We stop each risky action immediately."** This is possible in the Corp AI app and at the tool gateway. A change of group takes some minutes, and a job in progress continues.
- **"We protect against an employee who attacks the app."** This is not in the threat list.
- **"No proxy."** The app sends its traffic through a Lucidio address for the lock. Lucidio sees only encrypted traffic.
- **"We change employees to a less expensive model."** This is not possible for web products with a price for each seat.

### What can remove the advantage

- **Vendor hooks.** Claude Enterprise lets a customer server permit or refuse each prompt and tool call. If OpenAI and WRITER add a hook, the checks in the app are less necessary.
- **An enterprise browser at the customer.** A customer with Island or with Palo Alto's browser possibly does not want a second app.
- **An existing MCP gateway.** A customer with an MCP gateway already has a tool gateway.

## Phase 0: checks before the build

Phase 0 uses what the customer has today. We do these checks with Charles.

| # | Check | What we do | What it tells us |
|---|---|---|---|
| 1 | Plans, devices and log tools | Confirm the enterprise plan of each product, with single sign-on and group sync. Ask which operating systems employees use. Ask how the customer installs software. Ask which log tools the customer uses. Ask if the customer prefers to operate the central parts. | If the vendor controls are available. Which operating system is first. If the log tools accept OTEL. Who operates the central parts. |
| 2 | Priorities | Ask Charles to rank the nine requirements. Ask which actions must have approval. Ask which tools the agents use. Ask which desktop agents are important, and when. Ask who must approve a free tool, and who can install it. | Which checks, detections and tools are most important. How soon the box for desktop agents is necessary. If pilot mode is possible at this customer. |
| 3 | Control by hand | Write a test policy for two groups. Set it by hand in both products. Make a restricted group. Set one write tool to "always ask". | If the vendor settings can do the control, the approval and the Restricted level. |
| 4 | Logs by hand | Do a scripted test in both products. Get the logs. In each record, look for the person, the conversation, the model, the tool and the text. | What the vendor's logs add to an investigation. |
| 5 | Model and approval in the site | In each product, select a model and cause an approval question. Look at what the site sends and shows. | If the Corp AI app can read the model and the approval question. |
| 6 | Tool call by hand | Add a test MCP server as a custom connector in both products. Call a read tool and a write tool. Record what each call contains. | If a call names the person. If the product asks before a write. If the app can match a call to an approval. |
| 7 | Response by hand | Move a test user between groups in the identity provider. Measure the time until each product applies the change. | If the response across vendors is possible, and its speed. |
| 8 | Web gateway | Do checks 3 and 4 again with only the customer's web gateway. | What the gateway already records and blocks. |
| 9 | Investigation by hand | Give an admin the name of a person and a date. Measure the time to find what that person did in both products. | The baseline for the product. |
| 10 | Vendor questions | Send each vendor the questions in the coverage matrix. | If the vendor permits its web app in an app with its own browser. If a program can set the settings. |
| 11 | Sign-in in a test app | Open each product in a test app that has its own browser. Sign in with the customer's sign-in method. | If sign-in and passkeys work in the Corp AI app. |

Checks 6 and 11 use test code that we write. It is not product code.

### What Phase 0 can change

| Phase 0 result | Effect on the plan |
|---|---|
| Sign-in does not work in an app that has its own browser. | Use the fallback in "Other approaches": a launcher that opens the customer's own browser. |
| The customer cannot install the app on some devices. | Those devices get the tool gateway only. The remote browser is a later option for them. |
| The customer's log tools do not accept OTEL. | Add a second record format for those tools. |
| The customer does not want to operate a central part. | Lucidio operates the tool gateway and the control service. Then Lucidio sees tool data on its way. |
| Desktop agents are important soon. | Build the box for desktop agents before the detections. |
| The site does not show the model or the approval question in a stable form. | For that vendor, that check becomes a detection after the event. |
| A tool call does not name the person. | The tool gateway cannot ask the correct app. It enforces the action only, from the policy. |
| The customer must keep a built-in connector. | The tool gateway does not include that tool. The app sees only what the page shows. |
| A change of group takes too long. | The Corp AI app and the tool gateway do the immediate block. The change of group follows. |
| Charles does not put these checks near the top. | Examine the plan again before the build starts. |

## The product

You can read this section without the other sections.

### Goal

Give employees one app for all AI products that the company approves. For each action that an employee does with an AI agent, check five things and make a record. Refuse the action when a check fails, where Lucidio can. When a detection finds risky use, respond in all AI products.

Keep the decisions and the data on the employee's device.

The first products are ChatGPT Enterprise and WRITER.

### The five checks

| # | Check | Question |
|---|---|---|
| 1 | Person | Is this the right person? |
| 2 | Model | Does the policy permit this model for this person? |
| 3 | Action | Does the policy permit this action? |
| 4 | Approval | Did the person approve, if the policy requires approval? |
| 5 | Detections | Is the person's response level Normal in all AI products? |

Some words in this section:

- **Group.** A set of employees. WRITER calls a group a team.
- **Action.** One operation that an AI agent does with a tool, for example "send an email".
- **Approval.** The person's answer when the AI product asks before an action.
- **Detection.** A rule that finds one specific event or pattern.
- **Corp AI app.** The Lucidio app on the employee's device. It has its own browser. This is a working name.
- **Tool gateway.** A small central service between the AI product and the tools. The customer adds it as a custom connector.
- **Control service.** A small central service. It holds the policy and the response level of each person.
- **Built-in connector.** A connector that the vendor makes. It does not go through the tool gateway.
- **Session.** One period in which an employee uses an AI product in the Corp AI app.
- **Record.** One entry about one action or one detection.
- **Log tools.** The customer's own systems that store and search records.
- **OTEL.** OpenTelemetry. An open standard that sends records to a company's log tools.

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
| Apps | The web apps of the AI products, in the Corp AI app | Desktop agents and local MCP servers. They are a later part, in a box |
| Devices | Computers with the Corp AI app. The first operating system is open decision 5 | Phones and tablets |
| Tools | Tools that connect through the tool gateway | Built-in connectors. Tools that the vendor operates, for example web search |
| Checks | The five checks, for each action that the app can see. For a job with no session, the policy at the tool gateway only | |
| Records | A record of each action and each detection. The records go to the customer's log tools | A store of records and an investigation screen. They are in the console add-on |
| Response | Restrict or suspend a person in all products. An immediate block in the Corp AI app and at the tool gateway | A stop of a job that is in progress |
| Requirements | 1 to 7, and parts of 8 and 9 | The sandbox test in 9 |

### The parts

| Part | Where | What it does |
|---|---|---|
| Corp AI app | On each employee device | It has its own browser and its own sign-in state. It shows all approved AI products. It does the checks and the detections. It makes the records. It can block one request and end a session. |
| Tool gateway | Central, small | It is between the AI product and the tools. For each call, it asks the app for the decision. It can refuse a call. It keeps the tool list of each MCP server fixed. It stores no tool data. |
| Control service | Central, small | It holds the policy and the response level of each person. It changes groups in the identity provider. It sends app updates. It has the admin screen. |
| Policy | Control service, with a copy in each app | The rules. Each rule names a group, an AI product, the models, the actions, and the approval for each action. |
| Records | The customer's log tools | One record for each action and each detection. The app and the tool gateway send them through OTEL. |
| Detections | In the app and at the tool gateway | A list of specific rules. Each rule finds one event or pattern. |
| Response | All three parts | Three levels for each person. The app and the tool gateway enforce the level. The control service changes the person's group. |

Where a vendor has a hook, Lucidio can also use it. The first two products have none.

### How each check works

| # | Check | Corp AI app | Tool gateway | Limit |
|---|---|---|---|---|
| 1 | Person | The employee signs in to the app with the work account. Each record names the person. | Each employee signs in to the connector. Each call names the person. | With one shared sign-in for the organization, the tool gateway does not know the person. |
| 2 | Model | The app sees the model that the employee selects. It can block the request. | No. A tool call does not name the model. The app has it. | If the vendor selects the model automatically, the app sees "automatic". |
| 3 | Action | The app sees the action in the approval question. It also gets each tool call from the tool gateway. | It gets each call before the tool gets it. It sends the call to the app for the decision. It sees the result. | The tool gateway sees only the tools that connect through it. |
| 4 | Approval | The app sees the approval question and the employee's answer. It compares each tool call with the approved action. | No. The app has it. The tool gateway puts a write mark on each write tool. | The vendor decides when the product asks. The write mark is not a guarantee. |
| 5 | Detections | The app runs the detections on what the employee sends and reads, and on tool calls. It can end the session immediately. | It refuses calls for a person who is not Normal. It runs the policy for calls with no session. | Desktop agents are a later part. |

- **Record.** The app makes a record of each check: the person, the model, the action, the approval and the time.
- **How the app sees and blocks.** The app owns its browser. It reads each request below the page, before the request leaves the device.
- **When a check cannot read the site.** The app gives an alarm. See open decision 2.

### How the two parts work together

A tool call does not name the model or the approval. The Corp AI app knows them. Thus the tool gateway asks the app for the decision.

1. The employee asks the agent to do an action. The employee does this in the Corp AI app.
2. The AI product asks the person for approval, if its settings require this. The app keeps the answer on the device.
3. The AI product calls the tool gateway. The call names the person and the action.
4. The tool gateway sends the call to the app on that person's device.
5. The app does the checks. Is the person in a session? Is the model permitted? Did the person approve this action?
6. If the app says yes, the tool gateway sends the call to the real tool. If not, it refuses the call.
7. The app and the tool gateway send records to the customer's log tools.

- **The match is on the device.** The app has the session, the approval and the call in one place. We did not test how exact the match is. Phase 0 check 6 looks at this.
- **A call that is different from the approval.** The app compares the call with the approved action. This finds an agent that asks for one thing and does a different thing.
- **Jobs with no session.** The person's app is off, or the person has no session. Then the tool gateway uses the policy. See open decision 3.
- **Tools that do not connect through the tool gateway.** They get the checks of the Corp AI app only.

### Where the data is

| Data | Where it is | Does Lucidio hold it? |
|---|---|---|
| The sign-in state for the AI products | In the Corp AI app, on the device | No |
| Conversation text: prompts, uploads and answers | On the device | No |
| The records | The customer's log tools. With the console add-on, a copy goes to the console | No, unless Lucidio hosts the console |
| Tool calls and tool data | They go through the tool gateway. It does not store them | No, if the customer operates the tool gateway. If Lucidio operates it, Lucidio sees them on their way |
| The access to the tools | The tool gateway | The same |
| The policy, and the response level of each person | The control service | Yes, if Lucidio operates the control service |
| Detection events | The control service | The same. An event names the person, the detection and the time. It has no text |
| The state of each app: its version, and if it is online | The control service | The same |

- **The customer selects what a record contains.** A record can have the facts only, or the facts and the text. See open decision 10.
- **The lock uses a Lucidio address.** The app sends its traffic to the AI products through that address. Lucidio sees only encrypted traffic.
- **Vendor logs go directly to the customer's log tools.** Lucidio does not get them.

### The admin screen

The control service has a screen for the security admin. It is part of the first product. It shows four things:

- **The policy.** The admin writes and changes the rules.
- **Detection events.** Each event names the person, the detection and the time.
- **Response levels.** The admin sees the level of each person and approves each change.
- **The apps.** The screen shows the version of each app, and if it is online.

The admin screen shows no conversation text and no tool data. For these, the admin uses the company's log tools. Later, the console add-on gives an investigation screen.

### Response levels

| Level | Meaning | How |
|---|---|---|
| Normal | The person has the usual access. | The person is in the usual group. |
| Restricted | The person has fewer models and read-only tools. | The app and the tool gateway refuse the person's write actions. The control service moves the person into a restricted group. An admin makes that group one time in each product. |
| Suspended | The person has no access. | The app ends the person's sessions. The tool gateway refuses the person's calls. The control service removes the person from all groups that give access. |

A detection in one product changes the level in all products.

- **From a detection to a response.** The app sends a detection event to the control service. The control service changes the level.
- **Approval by an admin.** At the start, an admin approves each change of level. Later, the customer can make trusted detections automatic.
- **Immediate block.** The tool gateway applies a new level immediately. The app applies it when it is online.
- **Change of group.** It takes some minutes. Phase 0 check 7 measures it. It applies to built-in connectors. A job in progress continues.
- **ChatGPT.** Roles add permissions. Thus the control service must remove the person from the usual group. It is not sufficient to add the restricted group.

### Detections

This is the first list. It is a proposal. Phase 0 and the customer set the final list.

| Detection | Corp AI app | Tool gateway | Proposed response |
|---|---|---|---|
| A credential or a secret in a prompt | Yes, before the vendor gets it | No | Block the request. Tell the employee why. |
| A bulk upload, or an unusual volume | Yes | Yes, for tool calls with no session | Restrict the person. |
| A model or an action that the policy does not permit | Yes. The model for each request. The action for each tool call | Yes, for tool calls with no session | Block the request or refuse the call. |
| A tool call that is different from the approved action | Yes | No. It sends the call to the app | Refuse the call. Restrict the person. |
| Suspicious tool calls by the agent | Yes | Yes, for tool calls with no session | Refuse the call. Restrict the person. |
| A change in the tools of an MCP server | No | Yes | Refuse calls to that server. |

- **What the app cannot see.** It cannot see what the agent does in the vendor's cloud. It sees the tool calls that go through the tool gateway.
- **Vendor logs.** They are a second source for an investigation. The detections do not use them. The console add-on can use them later.
- **Detections that compare many employees.** They are not in the first product. The customer's log tools can do them with the records. The console add-on has them later.

### Who does what

| Who | What they do |
|---|---|
| Security admin | Writes the policy. Selects the detections. Approves each change of level. Searches the records in the company's log tools. |
| IT admin | Installs the Corp AI app on employee devices. Gives the app the address of the company's OTEL. Sets the roles, the groups and the approval settings in each vendor's admin pages. Adds the tool gateway as a custom connector. Turns off the built-in connectors that it replaces. Connects the identity provider to the control service. |
| Vendor | Enforces its settings. Asks the person for approval. Calls the tool gateway. Writes its logs. |
| Lucidio | Makes and updates the Corp AI app. Operates the tool gateway and the control service, if the customer does not. |
| Employee | Opens the Corp AI app and selects an AI product. Uses the vendor's own interface. Signs in to the tool gateway one time. Approves actions when the product asks. |

### How it works for each vendor

| Part | ChatGPT Enterprise | WRITER |
|---|---|---|
| Tool and model control | Roles on groups. Each role sets the models, the connectors and the custom MCP servers. Read and write are separate switches for each connector. | Each group gets its models and its connectors. Each tool in a connector is on or off. |
| Setting that makes the product ask | A permission for each app: always ask, permit read actions, or permit low-risk actions. | Approval steps for playbook steps. We did not check the agent chat. |
| Custom connector for the tool gateway | An admin or an owner publishes a custom MCP server for the workspace. The approved tool list stays fixed until an admin publishes an update. | An admin adds a custom connector from an MCP server URL. The sign-in is for each user or for the organization. |
| A tool gateway in a private network | ChatGPT has a tunnel to an MCP server in a private network. | Not checked. |
| Built-in connectors | Off by default. An admin turns each one on for a role. | An admin gives each connector to all users or to selected groups. |
| Data in a tool call | An anonymous user ID. We found no conversation and no model in the documents. | Not checked. |
| Write mark on a tool | The product uses the mark when it shows the call to the person. The mark is not a guarantee. | Not checked. |
| Group members | The customer's identity provider syncs the groups. The control service changes the members. | The customer's identity provider syncs the groups. The control service changes the members. |
| Vendor logs | Compliance logs. They arrive some minutes after the event. The vendor keeps them for 30 days. | Event logs. They contain model calls only. They hide the text unless the customer changes a setting. They do not always name the person or the tool. |
| Hook for a customer server | None in the documents. | None. WRITER's guardrails use fixed providers only. |
| Lock for the Corp AI app | Single sign-on is mandatory. The workspace accepts only the Lucidio address that the app uses. | Password sign-in is off. The identity provider permits WRITER sign-in only from that Lucidio address. WRITER documents no IP lock of its own. We did not test this design. |

An admin sets the vendor settings by hand. We found no program interface for them in the vendor documents.

### What each requirement gets

| Level | Meaning |
|---|---|
| **Prevent** | The vendor stops the action before it occurs. |
| **Detect** | The action occurs and a record shows it. |
| **Partial** | The vendor prevents or detects some cases only. |
| **None** | We found no control in the vendor documents. |

| # | Requirement | ChatGPT today | WRITER today | Lucidio adds |
|---|---|---|---|---|
| 1 | Approve MCP servers | **Prevent**, for each group | **Prevent**, for each group | The tool gateway sends calls only to approved MCP servers. It keeps each tool list fixed and reports a change. |
| 2 | Control model access | **Prevent**, for each group | **Prevent**, for each group | The model check for each request, in the Corp AI app. |
| 3 | Limit tools by user, product and model | **Partial** | **Partial** | The action check for each tool call, with the model and the approval. The Restricted level for one person. |
| 4 | Inspect inputs | **Detect** | **Prevent**, for prompts and uploads | A check of the input in the app, before the vendor gets it. A block of one request. |
| 5 | Inspect outputs and actions | **Partial** | **Partial** | A check of answers in the app. For tools at the tool gateway: a check of each call and its data, a block before the action, and the result. |
| 6 | Audit by person | **Detect** | **Partial** | One record format for both products, with the person, the model, the action, the approval and the result. The records are in the customer's log tools. |
| 7 | Detect risky behavior | **Detect**, from logs only | **Partial** | The list of detections, in the app and at the tool gateway. |
| 8 | Respond immediately | **Partial** | **Partial** | One response in all products. An immediate block in the app and at the tool gateway. No stop of a job, but the tool gateway refuses its calls. |
| 9 | Sandbox test of MCP servers and skills | **Partial** | **Partial** | No sandbox test. The tool gateway gives one place to approve each MCP server. |

### The Corp AI app: needs and costs

The Corp AI app is an app on the employee's device. It has its own browser. The browser opens the vendor's real site. The employee sees one list of the AI products that the company approves.

The app has the logic of the product: the checks, the detections and the records.

**Why an app, and not a browser extension**

- **It controls more.** The app owns its browser. It reads each request below the page, and the page cannot undo this.
- **It keeps the sessions separate.** Other extensions and browser agents in the employee's usual browser cannot reach them.
- **It can control desktop agents later.** An extension cannot do this.

**Needs**

- An installation on each employee device, and updates.
- The address of the company's OTEL, for the records.
- The lock for each vendor. The table above gives it. Then the work account opens only in the app.
- Employees use their own work accounts. Their history and connectors stay as they are.
- Sign-in must work in the app's browser. Phase 0 check 11 tests this.
- Lucidio stores no vendor passwords.

**Costs**

- **The build is large.** Each operating system needs its own build, its own installer and its own tests.
- **A bad update can stop AI use on all devices.** See "Updates of the app".
- **Lucidio must keep the browser in the app secure.** How much work this is depends on open decision 1.
- **Sign-in is a risk.** Google blocks its sign-in in embedded browsers. Passkeys possibly do not work.
- **Employees change how they work.** The AI products are in a separate window. A link from a different app must open in the Corp AI app.
- **Employees lose the vendor's desktop and mobile apps** for the locked products.
- **A vendor change can stop a check.** The checks read the vendor's site. The app must give an alarm when it cannot read the site.
- **Enterprise browsers already do parts of this.** Island and Palo Alto sell them.

### The tool gateway: needs and costs

The tool gateway is an MCP server. The AI product calls it as a custom connector. The tool gateway then calls the real tool.

- **It is central.** For web products, the vendor's cloud calls the tool, and the connector is one address for the workspace.
- **It is small.** When the person has a session, it makes no decision. It asks the app.
- **The customer can operate it.** Then tool data does not go to Lucidio. See open decision 4.
- **It needs no special permission from the vendor.** Custom connectors are a usual feature of both vendors.

**Needs**

- An admin adds the tool gateway as a custom connector in each AI product.
- Each employee signs in to the tool gateway. One shared sign-in for the organization does not name the person.
- Each tool needs a connection behind the tool gateway. Where the tool has its own MCP server, the tool gateway uses it.
- The admin turns off the built-in connector for each tool that the tool gateway replaces.
- The policy says what the tool gateway does for a call with no session.

**Costs**

- **Employees can lose features.** A built-in connector can do more than the tool behind the tool gateway.
- **Tool data goes through it, and it holds access to the tools.** Thus the party that operates it must protect it.
- **Each tool is work.** Each tool needs a connection and tests.
- **A change of the tool list needs an admin in ChatGPT.** The approved list stays fixed until an admin publishes an update.
- **The tool gateway alone is not new.** Many companies sell MCP gateways. The new part is the join with the Corp AI app.

### Updates of the app

The lock sends all AI use through the Corp AI app. Thus a bad update can stop AI use in the company. These safeguards are part of the first product:

- **A small group first.** Each update goes to a small group of devices. It goes to all devices only when that group has no problem.
- **The customer can hold a version.** The customer decides when a new version goes to its devices.
- **The rules that read the vendor's page are separate from the app.** Lucidio signs them and sends them as data. A change of these rules does not need a new app version.
- **A quick way back.** The app keeps the last version of the app and of the rules. It can go back to them without a new installation.
- **An emergency procedure.** The admin can remove the lock for a short time. Then employees can use the AI products without the app.

The emergency procedure removes the checks for that time. Thus the control service makes a record of each use.

### Limits

- **The first product has no investigation screen.** The admin uses the company's log tools. The console add-on gives a screen later.
- **Detections that compare many employees are not in the first product.** The console add-on has them later.
- **An employee with admin rights can change the app.** This is not in the threat list.
- **Only tools that connect through the tool gateway get the action check.** Built-in connectors and the vendor's own tools do not.
- **The approval check needs the vendor to ask.** If the product does not ask the person, there is no approval to check.
- **The app does not always see the model.** If the vendor selects the model automatically, the app sees "automatic".
- **Jobs with no session get the policy at the tool gateway only.** A scheduled job is one example.
- **The app must be online to get a new policy or a new level.** Without a connection, it uses the last policy.
- **A change of group is not immediate.** It takes some minutes, and a job in progress continues.
- **An incorrect detection stops a person's work.** Thus an admin approves each change of level at the start.
- **Vendor rules are for groups, not for one person.** In ChatGPT, roles add permissions. A refusal in one role does not cancel a permission in a different role.

### What the product needs

- The enterprise plan of each product, with single sign-on and group sync.
- A method to install the Corp AI app on employee devices.
- Log tools at the customer that accept OTEL.
- Custom connectors in each product, with a sign-in for each employee.
- A vendor setting that makes the product ask before an action.
- An identity provider with a program interface for group members.
- A legal check in each country. The topics are the monitoring of employees, and automatic decisions about one person.

### Build order

| Step | What we build | Checks that it gives | It depends on |
|---|---|---|---|
| 1 | The tool gateway for one tool, with records to OTEL | 1 and 3, from the policy | Phase 0 checks 1, 2 and 6 |
| 2 | The control service: the policy and the response levels | The response for check 5 | Phase 0 check 7 |
| 3 | The Corp AI app for one operating system: sign-in, the list of products, the lock and the update safeguards | 1, for the web apps | Open decisions 1 and 5. Phase 0 checks 1 and 11 |
| 4 | The input, model and approval checks in the app, with records to OTEL | 2 and 4 | Step 3 and Phase 0 check 5 |
| 5 | The join: the tool gateway asks the app for the decision | 2, 3 and 4 together | Steps 1 and 4 |
| 6 | Detections | 5 | Steps 1 to 5 |
| 7 | The box for desktop agents | The checks for desktop agents | Phase 0 check 2 |

Steps 1 and 2 do not wait for the Corp AI app.

### Tests

The numbers are proposals. Confirm them with the customer.

| Test | Pass condition |
|---|---|
| Person and lock | Each record of a scripted test names the correct person. A sign-in to the work account outside the Corp AI app loads no data. |
| Input | A test user types a test credential and sends it. The app blocks the request. The vendor's log does not show the prompt. |
| Model | A test user selects a model that the policy does not permit. The app blocks the request. |
| Approval | A test user asks the agent to send an email. The product asks for approval. The app makes a record of the question and the answer. |
| Refused action | The policy refuses "send an email". The agent calls the tool. The tool gateway refuses the call. The email system shows no sent email. |
| Join | The policy permits the action only with Model A and with approval. The tool gateway sends the call only when both are true. |
| Different call | The person approves an email to one address. The call names a different address. The app says no, and the tool gateway refuses the call. |
| No session | A scheduled job calls a write tool with no session. The tool gateway does what the policy says. |
| Changed tool list | We change a tool of a test MCP server. The tool gateway reports the change and refuses calls to that server. |
| Response across vendors | A detection in one product restricts the test user in both products in 15 minutes or less. The records show the change in each product. |
| Immediate block | The Corp AI app ends the test user's sessions in 1 minute or less. The tool gateway refuses the next call. |
| No data at Lucidio | After a scripted test, Lucidio's services have no conversation text and no stored tool data. The customer's log tools have the records. |
| Lucidio's service stops | We stop the control service. The checks in the app continue with the last policy. |
| Bad update | We send a bad update to a test group. Those devices go back to the last version. Other devices do not get the update. |
| Incorrect alarms | We count the alarms that the admin rejects in one week of normal use. The customer sets the limit. |
| Investigation | An admin finds each action of one person on one date in the company's log tools. This takes 10 minutes or less. |

### Open decisions

1. **Which browser is in the Corp AI app?** Lucidio can put a full browser in the app. Then the control is the same on each operating system, but Lucidio must release each browser security fix. Or the app can use the browser part of the operating system. Then the operating system keeps it secure, but the control is weaker on some systems.
2. **What does the app do when it cannot read the model or the approval question?** It can block the request, or it can permit it and give an alarm.
3. **What does the tool gateway do for a call with no session?** Our proposal: it permits read actions and refuses write actions.
4. **Who operates the central parts?** These are the tool gateway, the control service and, later, the console. If the customer operates them, Lucidio holds no customer data. If Lucidio operates them, the customer has less work.
5. Which operating system is first?
6. Which tools connect through the tool gateway first?
7. Does the tool gateway hold the access to each tool, or does each employee sign in to each tool?
8. Which changes of level are automatic, and which need the approval of an admin?
9. The final list of detections, and the list of actions that need approval.
10. Does a record contain the conversation text, or the facts only? Also the pass numbers.
11. The final split between the free product and the paid tier. Is there a limit on free use, for example a number of devices?
12. Do we publish the source code of the Corp AI app? Then customers can check the data claim. But competitors can copy it.

### Other approaches

| Approach | Decision | Reason |
|---|---|---|
| All checks and a store of records in Lucidio's cloud | No | The customer's data would go to one more third party. |
| The tool gateway on each device, for web products | No, for now | It still needs a central relay. It stops jobs with no person present. The decision is already on the device. |
| A remote browser in Lucidio's cloud | Later, for devices with no installation | It needs no installation. But it costs much, Lucidio holds the sign-in state, and the vendors have not permitted it. |
| A browser extension | No, for now | It costs less. But it controls less, it shares the browser with other agents, and it cannot control desktop agents. |
| A launcher that opens the customer's own browser, with a managed profile and an extension | Fallback | Use it if sign-in does not work in the app's browser. |
| A reverse proxy that shows the vendor's site from a Lucidio address | No | It breaks often. Phishing tools use this method, thus vendors defend against it. |
| The vendor's site in a frame on a Lucidio page | No | Both vendors send headers that prohibit this. We read the headers on 28 November 2026. |
| The customer's web gateway | Customer side | It can block personal accounts. Phase 0 measures it. |
| A model API gateway | No | The web products send model calls through the vendor's own servers. |

We write the code that reads the vendor's page one time. The Corp AI app uses it now. An extension or a remote browser can use it later.

## Console add-on

The console is a later add-on. It is not in the first product.

The first product has two costs. The admin has no investigation screen, and no detection compares many employees. The console removes both.

| Topic | Console add-on |
|---|---|
| What it is | The top level of the control service. It adds a store of records, an investigation screen and central detections. |
| How it gets the records | The Corp AI app and the tool gateway already send records through OTEL. The console gets a copy. The app does not change. |
| Vendor logs | The console also gets the vendors' logs. Thus it shows jobs with no session, and built-in connectors. |
| Investigation screen | It shows the actions of one person in order: the model, the approval, the tool call and the result. |
| Central detections | They compare many employees and many conversations. Some of them use an LLM. |
| Response | A detection in the console changes the response level, in the same way as a detection in the app. |
| Where it runs | At the customer, or at Lucidio. The customer selects. |
| Price | It is part of the paid tier. See "Go-to-market". |

**Where it runs**

| Topic | At the customer | At Lucidio |
|---|---|---|
| Who holds the records | The customer | Lucidio |
| The data claim | It stays true. | It is not true for this customer. The customer must agree to this. |
| Work for the customer | The customer operates the console. | None |
| The LLM for detections | A model that the customer provides | A model that Lucidio provides |
| What Lucidio must have | A package that the customer can install and update | Security certificates and data agreements |

**Rules for the design**

- **The screen is narrow.** It shows AI actions. It does not replace the company's log tools.
- **A detection in the console is after the event.** It can restrict a person. It cannot block the first action.
- **A detection LLM reads text that an attacker can write.** It has no tools. Its result is a signal. A rule or an admin makes the decision.
- **One hosting option first.** Two options double the support work. Phase 0 check 1 asks the customer which one it prefers.
- **The name is "console".** In security, "C&C" is the name for the servers of an attacker.

## Go-to-market

This plan is a proposal. It comes from the team's talks with security people. We did not test it with customers.

Some security people do not get the budget for the vendors that they want. Application security tools often get the budget first. A free product lets a frontline security person start without a budget. When the use covers the company, the security leader buys the paid tier.

### Why this design fits

- **A free user costs Lucidio little.** The checks and the data are on the customer's devices. Lucidio stores no records.
- **The data claim makes a free tool acceptable.** Security teams often distrust free tools, because such tools send data out. Lucidio does not.
- **The path from free to paid is natural.** A frontline team shows the value on its own. Then the security leader buys the paid tier for the company.

### Free and paid

This split is a proposal. See open decision 11.

| Part | Free product | Paid tier |
|---|---|---|
| The Corp AI app, with the five checks | Yes | |
| Detections in the app and at the tool gateway | Yes | |
| Records to the company's OTEL | Yes | |
| The control service and the admin screen, operated by Lucidio | Yes | |
| The tool gateway, operated by the customer | Yes | |
| The response in the app and at the tool gateway | Yes | |
| The response through the identity provider | | Yes |
| The console add-on | | Yes |
| Lucidio operates the tool gateway and the console | | Yes |
| Support with response times | | Yes |

- **The control service is free, and Lucidio operates it.** It holds the policy and the detection events, but no conversation text. Thus the data claim stays true. Without it, a frontline person must operate a server before the first use.
- **The response across vendors is free in the app.** The app shows all AI products. Thus a block in the app applies to all of them. The paid tier adds the identity provider. Then the response also reaches built-in connectors and devices without the app.
- **The console must give what the customer's log tools cannot.** These are the AI actions of one person in order, detections across employees, and the vendors' logs. If not, the customer's own log tools are sufficient.

### Pilot mode

The full product needs IT and the vendor admins. A person who cannot get a budget possibly cannot get these rights either. Pilot mode is a free start that one security person can do.

| Step | Who does it | In pilot mode? |
|---|---|---|
| Install the Corp AI app on the devices of one team | The security person, or the team | Yes |
| Write the policy in the admin screen | The security person | Yes |
| Send the records to a log tool | The security team | Yes |
| The lock in each vendor | The workspace owner and the identity provider admin | No |
| Add the tool gateway as a custom connector | The workspace admin | No |
| The response through the identity provider | The identity provider admin | No |

- **What pilot mode gives.** The person, model and approval checks. The input check. The detections in the app. Records for each person who uses the app.
- **What pilot mode does not give.** Without the lock, employees can use the AI products outside the app. Without the tool gateway, there is no action check at the tool.
- **The purpose of pilot mode is evidence.** The security person uses it to get approval for the lock and the tool gateway.
- **One group only.** We did not check if a vendor lock can apply to one group only.

### How we measure it

- The number of pilots that start.
- The number of pilots that add the lock and the tool gateway, and the time to do it.
- The number of companies that buy the paid tier.

## Later

- **Desktop agents, in a box.** The Corp AI app starts each desktop agent in a box. The box makes a local part of the tool gateway the only MCP endpoint. The box limits the agent's network to the model and the tool gateway. The operating system must enforce the box, because the agent is on the same device as the app.
- **The console add-on.** See "Console add-on".
- **Ready searches for common log tools.** They help the admin to investigate in the company's own tools.
- **Sandbox tests** of MCP servers and skills. Other companies already offer this for skills. Find a partner before we build.
- **More operating systems, and phones.**
- **More tools behind the tool gateway.**
- **A remote browser** for devices with no installation.
- **A stop for jobs in progress.**
- **More products.** Claude Enterprise has a hook for each prompt and tool call.
- **Proof for tools that do not connect through the tool gateway.** New standards for agents and identity can carry it. See the appendix.

## Risks

| Risk | Effect | Action |
|---|---|---|
| The app is a large build | Each operating system is work. The first release takes longer than an extension. | Start with one operating system. Build the tool gateway first. |
| A bad update of the app | It can stop AI use on all devices. | The safeguards in "Updates of the app". |
| Sign-in in the app's browser | Employees cannot sign in, or passkeys do not work. | Phase 0 check 11 tests this. The launcher is the fallback. |
| The browser in the app | An old browser has known security problems. | Open decision 1. Release fixes quickly, or use the browser part of the operating system. |
| The first product is less visible | It has the admin screen, but no investigation screen. | Give ready searches for common log tools. Build the console add-on later. |
| The console at Lucidio | Lucidio holds the customer's records. This is different from the main message. | The customer selects this. Lucidio gets security certificates and data agreements first. |
| A detection LLM in the console | It reads text that an attacker can write. | It has no tools. Its result is only a signal. |
| The free product costs Lucidio | The app is a large build. Free users need browser security fixes and support. | Give free users support through documents. Measure the cost of each free customer. |
| A free tool can stop AI use in a company | A bad update affects free customers too. | The safeguards in "Updates of the app" apply to free customers too. |
| Trust in a free app from a new vendor | Security teams examine a free app on each device closely. | Publish the security design. See open decision 12. |
| The paid tier does not sell | The customer's own log tools can be sufficient. | The console must give what log tools cannot. See "Free and paid". |
| Employees do not use the app | They try their usual browser and the lock stops them. | Make links open in the app. Measure this with the customer. |
| Built-in connectors | They do not go through the tool gateway. They get no action check. | The admin turns off the built-in connector for each tool that needs the check. Phase 0 check 2 lists them. |
| The vendor's site changes | A check can stop without notice. | The app gives an alarm when it cannot read the model or the approval question. |
| Others sell the same parts | Island and Palo Alto sell enterprise browsers. Many companies sell MCP gateways. Island has both. | The differences are the five checks, the join of the two parts, and where the data is. Check competitors before we claim them. |
| Vendor terms | Both vendors prohibit some types of access. The app reads the vendor's page. | Ask both vendors. Phase 0 check 10. |
| An incorrect detection | It stops a person's work. | An admin approves each change of level at the start. |
| The central parts have much access | The tool gateway holds access to tools. The control service can change groups in the identity provider. | Limit the access to the AI groups and to the necessary tools. The customer can operate both parts. |
| One customer | The plan depends on Charles. | Interview five more customers during Phase 0. Ask them about the free product. |
| Laws about employees | The product records what each person does, and makes decisions about one person. | Do a legal check in each country. |

## Changes from version 9

| Change | Reason |
|---|---|
| "Go-to-market" is a new section. | The team decided a free product with a paid tier on 29 November 2026. |
| Pilot mode is new. | One security person can start it without IT. |
| The control service is free, and Lucidio operates it. | A frontline person must not need to operate a server before the first use. |
| Phase 0 check 2 asks about the free product. | We do not know who must approve a free tool. |
| There are two new open decisions. | The split between free and paid, and the source code of the app, decide the plan. |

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
| Tools and models for each group | Yes. Read and write switches for each connector | Yes. Each tool is on or off | Yes. Each tool is permitted, needs approval, or is blocked |
| Approval of MCP servers | An admin publishes. Approved tools stay fixed until a new review | An admin adds. No new review in the documents | An owner adds. No new review in the pages that we read |
| Skills | Permissions for each role. A scan of uploads | Optional approval before a share. No scan in the documents | Optional review before a share. A scan of uploads and changes |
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

1. **Say clearly what is new.** The log, detection on vendor data, an enterprise browser and an MCP gateway are not new. The possible new parts are the join of the Corp AI app with the tool gateway, and the response across vendors. The WRITER records are also new.
2. **Check the new parts against competitors before we claim them.** We did not look for them in this analysis.
3. **Do not claim "no installation".** The Corp AI app needs an installation. The claim is now different. By default, the customer's data stays on its devices and in its own log tools.
4. **Find a partner for sandbox tests.** Do not build them first.
5. **Say where the data is.** Gateway vendors get the customer's AI traffic in their cloud. Lucidio does not. We did not check where enterprise browsers do their checks.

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
