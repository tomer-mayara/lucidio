# Lucidio product brief

AI security harness · Product and engineering · 28 November 2026 · Version 5

**Status of the facts.** The vendor facts come from vendor documents that we read on 28 November 2026. We did not test them in a live workspace. The [coverage matrix](coverage-matrix.md) gives the detail and the sources.

## Table of contents

- [Summary](#summary)
- [Decision for the team](#decision-for-the-team)
- [Words used in this document](#words-used-in-this-document)
- [Customer and requirements](#customer-and-requirements)
  - [Three facts about one action](#three-facts-about-one-action)
- [Principles](#principles)
  - [What we must not claim](#what-we-must-not-claim)
  - [What can remove the advantage](#what-can-remove-the-advantage)
- [Phase 0: checks without code](#phase-0-checks-without-code)
  - [What Phase 0 can change](#what-phase-0-can-change)
- [The product](#the-product)
  - [Goal](#goal)
  - [The five checks](#the-five-checks)
  - [An example policy](#an-example-policy)
  - [Scope](#scope)
  - [The parts](#the-parts)
  - [How each check works](#how-each-check-works)
  - [Response levels](#response-levels)
  - [Detections](#detections)
  - [Who does what](#who-does-what)
  - [How it works for each vendor](#how-it-works-for-each-vendor)
  - [What each requirement gets](#what-each-requirement-gets)
  - [The remote browser: needs and costs](#the-remote-browser-needs-and-costs)
  - [Limits](#limits)
  - [What the product needs](#what-the-product-needs)
  - [Build order](#build-order)
  - [Tests](#tests)
  - [Open decisions](#open-decisions)
  - [Other approaches](#other-approaches)
- [Later](#later)
- [Risks](#risks)
- [Changes from version 4](#changes-from-version-4)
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

Lucidio does this in two places:

- **A remote browser, always.** Employees use the web apps through it. Lucidio sees what the employee sends and what the vendor returns.
- **The vendor's hook, where there is one.** Lucidio also reads the vendor's logs and compliance interfaces.

When a detection finds risky use in one product, Lucidio can restrict or suspend the person in all AI products.

The claim for the first commercial offer:

> For each action of an AI agent, Lucidio checks the person, the model, the action and the approval, and records the proof. One response follows the person across all AI products.

Four facts shape the plan:

- Both vendors already control tools and models for each group. An admin sets this by hand. We found no program interface for these settings. But a program can change the members of a group.
- The system that receives an action cannot see the model or the person's approval. The AI vendor sees them. The remote browser can also see them.
- Neither ChatGPT Enterprise nor WRITER has a hook for a customer server. Claude Enterprise has one.
- Many security companies already read the vendors' logs. See the appendix.

## Decision for the team

On 28 November 2026, the team decided three things:

- Lucidio always uses a remote browser for web apps.
- Lucidio uses the vendor's hook where there is one.
- The five checks are the core of the product.

Phase 0 starts first. It needs no code. Its results decide the details of the build. See "What Phase 0 can change".

One decision is open and is urgent: do we build the remote browser before the vendors answer? See "Open decisions".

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
| Skill | A package of instructions, scripts and files that an AI agent follows. |
| Conversation | One chat between an employee and an AI product. |
| Log | The store of records. A record is one entry in the log. |
| Hook | An interface of the vendor. The vendor asks a customer server before it acts. |
| Remote browser | A browser that Lucidio operates in its cloud. It shows the vendor's real site to the employee. It is a type of proxy. |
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
2. **The decision.** The vendor permitted the action or refused it.
3. **The result.** Only the other system can show if the record changed.

Lucidio records fact 1. With the remote browser, it also records the person's approval. It records fact 2 only when the vendor's data shows it. It does not record fact 3.

## Principles

These principles guide the product. The table says if each one is an advantage over competitors and over the vendors' own controls. The appendix gives the evidence.

| # | Principle | Advantage? | Why |
|---|---|---|---|
| 1 | The employee keeps the vendor's own interface. Lucidio does not replace it. | No. It is necessary. | Browsers, extensions and gateways also keep the vendor's interface. |
| 2 | The customer installs nothing on employee devices. | Yes, against enterprise browsers and browser extensions. | Gateway vendors also sell remote browsers, thus this is not an advantage against them. |
| 3 | With the remote browser, sensitive data and the signed-in state stay in Lucidio's cloud. | Yes. | Extensions and enterprise browsers put the data on the device. This helps most for contractors and for devices without company management. |
| 4 | Lucidio has one integration for each AI product, in depth. | Yes, if we keep each integration current. | Gateways use general checks for thousands of products. Lucidio can use the product's own terms: models, actions and approvals. |
| 5 | One log and one response for all vendors. | Yes, for products that competitors do not include. Possibly for the response. | For ChatGPT, the log is not new. No competitor names WRITER. We did not look for a response across vendors in the competitor research. |
| 6 | The vendor enforces where it can. Lucidio adds only what the vendor cannot do. | This is a rule, not an advantage. | The vendors enforce group rules at the source. Lucidio changes the members of a group. It does not replace the vendor's control. |
| 7 | Lucidio records proof of the model and of the person's approval. | Possibly. | The system that receives the action cannot see them. We did not look for this in the competitor research. |

### What we must not claim

- **"We see everything."** Lucidio sees what the employee sends and reads. It does not see tool calls or connector data in the vendor's cloud, unless the vendor's data shows them.
- **"We make the product ask for approval."** The vendor's setting does this. Lucidio sees the question and the answer, and it can stop the approval.
- **"We stop a risky action immediately."** This is possible only through a hook or the remote browser. A change of group takes some minutes, and a job in progress continues.
- **"Nothing on the device" for desktop agents.** A view of the device needs software on the device. Without that software, Lucidio can only use the customer's device management to send model traffic through Lucidio.
- **"No proxy."** The remote browser is a service between the employee and the vendor. The customer installs nothing, but must trust Lucidio with the signed-in state.
- **"We change employees to a less expensive model."** This is not possible for web products with a price for each seat. It is possible for agents with a price for each use, which is a later topic.

### What can remove the advantage

- **Vendor hooks.** Claude Enterprise lets a customer server permit or refuse each prompt and tool call. If OpenAI and WRITER add a hook, the remote browser is less necessary.
- **Vendor permission.** No vendor has said that it permits a remote browser.
- **An existing gateway.** A customer with a web gateway already has a proxy. Principle 2 is less important for that customer.

## Phase 0: checks without code

Phase 0 uses only what the customer has today. We do these checks with Charles.

| # | Check | What we do | What it tells us |
|---|---|---|---|
| 1 | Plans | Confirm that the customer has the enterprise plan of each product, with single sign-on and group sync. | If the vendor controls in this plan are available. |
| 2 | Priorities | Ask Charles to rank the nine requirements. Ask which actions must have approval. Ask if devices without company management are important. | Which checks and detections are most important. |
| 3 | Control by hand | Write a test policy for two groups. Set it by hand in both products. Make a restricted group. Set one write tool to "always ask". | If the vendor settings can do the control, the approval and the Restricted level. |
| 4 | Logs by hand | Do a scripted test in both products. Get the logs. In each record, look for the person, the conversation, the model, the tool and the text. | Which detections are possible with vendor data. |
| 5 | Model and approval in the site | In each product, select a model and cause an approval question. Look at what the site sends and shows. | If the remote browser can read the model and the approval question. |
| 6 | Response by hand | Move a test user between groups in the identity provider. Measure the time until each product applies the change. | If the response across vendors is possible, and its speed. |
| 7 | Web gateway | Do checks 3 and 4 again with only the customer's web gateway. | What the gateway already records and blocks. |
| 8 | Investigation by hand | Give an admin the name of a person and a date. Measure the time to find what that person did in both products. | The baseline for the product. |
| 9 | Vendor questions | Send each vendor the questions in the coverage matrix. | If the vendor permits a remote browser. If a program can set the settings. |

### What Phase 0 can change

| Phase 0 result | Effect on the plan |
|---|---|
| A vendor refuses the remote browser. | Lucidio cannot do the five checks for that vendor. It can only use vendor data, after the event. |
| The site does not show the model or the approval question in a stable form. | For that vendor, that check becomes a detection after the event. |
| A change of group takes too long. | The remote browser does the immediate block. The change of group follows. |
| The web gateway already records the prompts of each person. | Use the gateway's records as one more source. |
| Charles does not put these checks near the top. | Examine the plan again before the build starts. |

## The product

You can read this section without the other sections.

### Goal

For each action that an employee does with an AI agent, check five things and record the proof. When a detection finds risky use, respond in all AI products.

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

### An example policy

| Group | AI product | Model | Action | Approval |
|---|---|---|---|---|
| Finance | ChatGPT Enterprise | Model A only | Make an email draft | Not necessary |
| Finance | ChatGPT Enterprise | Model A only | Send an email | The person must approve |
| All other groups | All products | All models | Send an email | Refused |

No vendor can express these rules across products. "Limits" says what Lucidio can enforce.

### Scope

| Topic | In the product | Not in the product |
|---|---|---|
| Products | ChatGPT Enterprise and WRITER, on their enterprise plans | Other AI products |
| Accounts | Work accounts | Personal accounts |
| Apps | Web apps, always through the remote browser. Vendor data for all apps | Desktop agents and local MCP servers |
| Checks | The five checks, for each action that Lucidio can see | Jobs that run with no browser open |
| Records | Prompts, uploads, answers, the model and each approval. Tool calls, where the vendor's data shows them | The data that a connector gets. The result in another system |
| Response | Restrict or suspend a person in all products. An immediate block in the remote browser | A stop of a job that is in progress |
| Installation | Nothing on employee devices | |
| Requirements | 1 to 7, and part of 8 | 9 |

### The parts

| Part | What it does |
|---|---|
| Remote browser | Always, for web apps. Shows what the employee sends before the vendor gets it, and what the vendor returns. Can block one request. Can end the employee's use immediately. |
| Vendor integration | Uses the vendor's hook where there is one. Reads the vendor's logs and compliance interfaces. |
| Policy | The rules. Each rule names a group, an AI product, the models, the actions, and the approval for each action. |
| Log | One store of records for all products. Each record names the person, the model, the action and the approval. |
| Detections | A list of specific rules. Each rule finds one event or pattern in the log, in a hook call, or in the remote browser. |
| Response | Three levels for each person. Lucidio acts in the remote browser, and it changes the person's group in the identity provider. |

### How each check works

| # | Check | In the remote browser | With a hook | Limit |
|---|---|---|---|---|
| 1 | Person | The employee signs in through Lucidio. Each record names the person. | The hook names the user. Not confirmed. | It does not include jobs that run with no browser open. |
| 2 | Model | Lucidio sees the model that the employee selects. It can block the request. | Not confirmed. | If the vendor selects the model automatically, Lucidio sees "automatic". It does not see models that the vendor uses in its cloud. |
| 3 | Action | Lucidio sees the action in the approval question, and in what the product shows. | Lucidio sees each tool call before it runs. | With no approval question and no hook, Lucidio sees the action only after it occurs. |
| 4 | Approval | Lucidio sees the approval question and the employee's answer. It can stop the approval, or ask for more. | Not confirmed. | The vendor's setting must make the product ask. If the product does not ask, there is nothing to stop. |
| 5 | Detections | Lucidio runs the detections on what the employee sends and reads. It can end the employee's use immediately. | Lucidio runs the detections on prompts and tool calls. It can refuse a request. | Desktop agents are not included. |

- **Proof.** Lucidio records the result of each check: the person, the model, the action, the approval and the time.
- **Where the proof is.** It is in Lucidio's log. The system that receives the action does not get it.
- **When a check cannot read the site.** Lucidio gives an alarm. See open decision 2.

### Response levels

| Level | Meaning | How |
|---|---|---|
| Normal | The person has the usual access. | The person is in the usual group. |
| Restricted | The person has fewer models and read-only tools. | An admin makes a restricted group one time in each product. Lucidio moves the person into it. |
| Suspended | The person has no access. | Lucidio ends the person's use in the remote browser. It removes the person from all groups that give access. |

A detection in one product changes the level in all products.

- **Approval by an admin.** At the start, an admin approves each change of level. Later, the customer can make trusted detections automatic.
- **Immediate block.** In the remote browser, Lucidio ends the person's use immediately.
- **Change of group.** It takes some minutes. Phase 0 check 6 measures it. It applies to apps that are not in the remote browser. A job in progress continues.
- **ChatGPT.** Roles add permissions. Thus Lucidio must remove the person from the usual group. It is not sufficient to add the restricted group.

### Detections

This is the first list. It is a proposal. Phase 0 and the customer set the final list.

A detection works only where the data shows the signal.

| Detection | Vendor logs | Hook | Remote browser | Proposed response |
|---|---|---|---|---|
| A credential or a secret in a prompt | Yes, after the vendor got it | Yes, before | Yes, before | Block the request. Restrict the person. |
| A bulk upload, or an unusual volume | Yes | Yes | Yes | Restrict the person. |
| A model or an action that the policy does not permit | Only if the record names it | Yes | Model: yes. Action: at the approval question | Block the request. Report. |
| Suspicious tool calls by the agent | Claude: yes. ChatGPT: not confirmed. WRITER: no | Claude only | No | Restrict the person. |

The last row is important. The remote browser cannot see what the agent does in the vendor's cloud. Detections on agent actions use vendor data only.

### Who does what

| Who | What they do |
|---|---|
| Security admin | Writes the policy. Selects the detections. Approves each change of level. Searches the log. |
| IT admin | Sets the roles, the groups and the approval settings in each vendor's admin pages. Makes the restricted group. Connects the vendor's logs and the identity provider to Lucidio. |
| Vendor | Enforces its settings. Asks the person for approval. Writes its logs. |
| Lucidio | Operates the remote browser. Does the five checks and records the proof. Runs the detections. Changes the person's level after approval by an admin. |
| Employee | Uses the vendor's own interface through a Lucidio link. Approves actions when the product asks. |

### How it works for each vendor

| Part | ChatGPT Enterprise | WRITER |
|---|---|---|
| Tool and model control | Roles on groups. Each role sets the models, the connectors and the custom MCP servers. Read and write are separate switches for each connector. | Each group gets its models and its connectors. Each tool in a connector is on or off. |
| Setting that makes the product ask | A permission for each app: always ask, permit read actions, or permit low-risk actions. | Approval steps for playbook steps. We did not check the agent chat. |
| Group members | The customer's identity provider syncs the groups. Lucidio changes the members. | The customer's identity provider syncs the groups. Lucidio changes the members. |
| Logs | Compliance logs. They arrive some minutes after the event. The vendor keeps them for 30 days, thus Lucidio stores them. | Event logs. They contain model calls only. They hide the text unless the customer changes a setting. They do not always name the person or the tool. |
| Hook for a customer server | None in the documents. | None. WRITER's guardrails use fixed providers only. |
| Lock for the remote browser | Single sign-on is mandatory. The workspace accepts only Lucidio's IP address. | Password sign-in is off. The identity provider permits WRITER sign-in only from Lucidio's IP address. WRITER documents no IP lock of its own. We did not test this design. |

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
| 1 | Approve MCP servers | **Prevent**, for each group | **Prevent**, for each group | The action check. A detection of each use that the policy does not permit. |
| 2 | Control model access | **Prevent**, for each group | **Prevent**, for each group | The model check for each request. |
| 3 | Limit tools by user, product and model | **Partial** | **Partial** | The action check and the approval check. The Restricted level for one person. |
| 4 | Inspect inputs | **Detect** | **Prevent**, for prompts and uploads | A view of the input before the vendor gets it. A block of one request. |
| 5 | Inspect outputs and actions | **Partial** | **Partial** | Answers in one log. Proof of each approval. No inspection of tool content. |
| 6 | Audit by person | **Detect** | **Partial** | One log for each person, with the model, the action and the approval. |
| 7 | Detect risky behavior | **Detect**, from logs only | **Partial** | The list of detections. |
| 8 | Respond immediately | **Partial** | **Partial** | One response in all products. An immediate block in the remote browser. No stop of a job in progress. |
| 9 | Sandbox test of MCP servers and skills | **Partial** | **Partial** | Nothing. |

### The remote browser: needs and costs

Lucidio operates a browser in its cloud. The browser opens the vendor's real site. The employee uses that browser through a Lucidio link.

**Needs**

- All employees use the web apps through the remote browser. The table above gives the lock for each vendor.
- One IP address for each customer.
- Employees use their own work accounts. Their history and connectors stay as they are.
- No alias accounts. ChatGPT's documents warn that an alias email can go to the wrong account. In WRITER, one sign-on connection is for all domains.
- Lucidio stores no vendor passwords.

**Costs**

- **Employees lose the desktop and mobile apps** for that product.
- **The product is slower.** File uploads go through the remote browser.
- **Lucidio holds the signed-in state of each employee.** This makes Lucidio an attractive target for attackers.
- **The vendor terms are a risk.** Both vendors prohibit some types of access. WRITER's agreement has no liability limit for a breach of these terms.
- **A vendor change can stop a check.** The checks read the vendor's site. Lucidio must give an alarm when it cannot read the site.

### Limits

- **The approval check needs the vendor's setting.** If the product does not ask the person, Lucidio has nothing to stop.
- **Lucidio does not always see the model.** If the vendor selects the model automatically, Lucidio sees "automatic".
- **Lucidio does not see what the agent does in the vendor's cloud.** It sees tool calls only where a hook or the vendor's data shows them.
- **Jobs with no browser open get no check.** A scheduled job is one example.
- **The proof stays with Lucidio.** The system that receives the action cannot use it.
- **A change of group is not immediate.** It takes some minutes, and a job in progress continues.
- **An incorrect detection stops a person's work.** Thus an admin approves each change of level at the start.
- **Vendor rules are for groups, not for one person.** In ChatGPT, roles add permissions. A refusal in one role does not cancel a permission in a different role.
- **Lucidio stores the text of employee conversations.** The admin must be able to set what Lucidio stores, what it hides, and for how long.

### What the product needs

- The enterprise plan of each product, with single sign-on and group sync.
- A vendor setting that makes the product ask before an action.
- An identity provider with a program interface for group members.
- Access to ChatGPT's compliance logs.
- WRITER's content export option, to get the text of prompts and answers.
- A written answer from each vendor about the remote browser.
- A legal check in each country. The topics are the storage of conversation text, the monitoring of employees, and automatic decisions about one person.

### Build order

| Step | What we build | Checks that it gives | It depends on |
|---|---|---|---|
| 1 | The remote browser with sign-in, and the log | 1 | The vendor's answer. See open decision 1 |
| 2 | Vendor integrations: logs, compliance interfaces and hooks | Records from vendor data | Phase 0 checks 1 and 4 |
| 3 | The model, action and approval checks in the remote browser | 2, 3 and 4 | Step 1 and Phase 0 check 5 |
| 4 | Response levels | The response for check 5 | Phase 0 check 6 |
| 5 | Detections | 5 | Steps 1, 2 and 4 |

### Tests

The numbers are proposals. Confirm them with the customer.

| Test | Pass condition |
|---|---|
| Person | Each record of a scripted test names the correct person. A sign-in outside Lucidio loads no data. |
| Model | A test user selects a model that the policy does not permit. Lucidio blocks the request. |
| Action and approval | A test user asks the agent to send an email. The product asks for approval. Lucidio records the question and the answer. |
| Refused action | The policy refuses the action. The test user tries to approve. Lucidio stops the approval. |
| Detection | A scripted test causes each detection in the list. Lucidio reports each one. |
| Response across vendors | A detection in one product restricts the test user in both products in 15 minutes or less. Lucidio shows proof from each product. |
| Immediate block | Lucidio ends the test user's use in the remote browser in 1 minute or less. |
| Incorrect alarms | We count the alarms that the admin rejects in one week of normal use. The customer sets the limit. |
| Investigation | An admin finds each action of one person on one date, with its model and its approval. This takes 10 minutes or less. |

### Open decisions

1. **Do we build the remote browser before the vendors answer?** Our recommendation: not for WRITER, because its agreement has no liability limit.
2. **What does Lucidio do when it cannot read the model or the approval question?** It can block the request, or it can permit it and give an alarm.
3. Which changes of level are automatic, and which need the approval of an admin?
4. The final list of detections, and the list of actions that need approval.
5. Where does the employee sign in to the identity provider? In the remote browser, or on their own device with Lucidio between the two?
6. One shared service, or one installation for each customer.
7. The pass numbers, and how long Lucidio keeps conversation text.

### Other approaches

| Approach | Decision | Reason |
|---|---|---|
| A reverse proxy that shows the vendor's site from a Lucidio address | No | Phishing tools use this method, thus vendors defend against it. It also reads private interfaces that change without notice. |
| The customer's web gateway | Customer side | It can block personal accounts. Phase 0 measures it. |
| A model API gateway | No | The web products send model calls through the vendor's own servers. |
| Software on employee devices | Later | It is necessary only for desktop agents and local MCP servers. |

## Later

- **Sandbox tests** of MCP servers and skills. Other companies already offer this for skills. Find a partner before we build.
- **A stop for jobs in progress**, and checks for jobs that run with no browser open.
- **Detections of unusual behavior that need a baseline.** These need data from many weeks of use.
- **Desktop agents and local MCP servers.** These need software on employee devices.
- **More products.** Claude Enterprise has a hook for each prompt and tool call. Lucidio can use that hook without a remote browser.
- **Proof for the system that receives the action.** New standards for agents and identity can carry it. See the appendix.

## Risks

| Risk | Effect | Action |
|---|---|---|
| Vendor permission | A vendor can refuse the remote browser. WRITER's agreement has no liability limit. | Ask both vendors now. See open decision 1. |
| The vendor's site changes | A check can stop without notice. | Lucidio gives an alarm when it cannot read the model or the approval question. |
| Others do detection on the same data | Zenity says that it finds risky events in ChatGPT Enterprise and can remove access. | Use the five checks, depth for each vendor, and the response across vendors. Check competitors before we claim them. |
| Identity vendors | Okta and others build standards for a person with an agent. | Use these standards. Do not compete with them. |
| An incorrect detection | It stops a person's work. | An admin approves each change of level at the start. |
| Lucidio has much access | It holds signed-in states and conversation text. It can change groups in the identity provider. | Limit Lucidio's access to the AI groups only. Decide the installation model early. |
| Vendors add hooks and controls themselves | The remote browser becomes less necessary. | Use each hook when it comes. Keep the work for each vendor small. |
| One customer | The plan depends on Charles. | Interview five more customers during Phase 0. |
| Laws about employees | The product stores text and makes decisions about one person. | Do a legal check in each country. |

## Changes from version 4

| Change | Reason |
|---|---|
| The five checks are the core of the product. | The team decided this on 28 November 2026. |
| The remote browser is always part of the product for web apps. | The model, action and approval checks need it. |
| A rule now names a group, an AI product, the models, the actions and the approval. | An AI agent acts for a person, thus access has more parts. |
| Lucidio records proof of the model and of the approval. | The system that receives the action cannot see them. |
| Phase 0 has a new check of the vendor's site. | The model and approval checks depend on what the site shows. |
| The immediate block is in the remote browser. The change of group follows. | The remote browser is always there for web apps. |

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
6. **Almost all competitors need software on the device or control of the network.** Lucidio needs neither.
7. **Sandbox tests for skills are already available.** Zenity and Okta offer them. We found none for MCP servers.
8. **No competitor that we checked names WRITER.**
9. **Standards for a person with an agent are in progress.** Okta's Cross App Access is in the MCP specification as "Enterprise-Managed Authorization". Several IETF drafts add the agent to the access token. We found none that gives proof of the model or of the person's approval. *From search summaries only.*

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

We ranked them by how much they do the same as Lucidio. The rank is our opinion. Zenity and Island: *read twice*. The others: *read once*.

| # | Competitor | What it is | What it does that Lucidio also does | Difference |
|---|---|---|---|---|
| 1 | Zenity | Security platform for AI agents. Independent. | Reads ChatGPT Enterprise and Claude Enterprise through their compliance interfaces. Finds risky events and can remove access. Governs custom GPTs, tools, MCP servers and skills. Offers a sandbox test for skills. | It does not name WRITER. We found no response across vendors. |
| 2 | Island | Enterprise browser. Independent. Got $400M in September 2026. | One policy and one log across AI products, with prompts, answers, files and tool calls. Read or write limits for each MCP server. | It needs its browser or its extension on each device. |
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

1. **Say clearly what is new.** The log and detection on vendor data are not new. The possible new parts are the five checks with proof, the response across vendors, and the WRITER records.
2. **Check the new parts against competitors before we claim them.** We did not look for them in this analysis.
3. **Use "no installation" as an advantage.** Lucidio needs no software on devices and no control of the network.
4. **Find a partner for sandbox tests.** Do not build them first.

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
