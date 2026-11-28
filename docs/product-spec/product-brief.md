# Lucidio product brief

AI security harness · Product and engineering · 28 November 2026 · Version 3

**Status of the facts.** The vendor facts come from vendor documents that we read on 28 November 2026. We did not test them in a live workspace. The [coverage matrix](coverage-matrix.md) gives the detail and the sources.

## Table of contents

- [Summary](#summary)
- [Decision for the team](#decision-for-the-team)
- [Words used in this document](#words-used-in-this-document)
- [Customer and requirements](#customer-and-requirements)
  - [Three facts about one action](#three-facts-about-one-action)
- [Phase 0: checks without code](#phase-0-checks-without-code)
- [MVP (Phase 1)](#mvp-phase-1)
  - [Goal](#goal)
  - [Scope](#scope)
  - [Who does what](#who-does-what)
  - [How it works for each vendor](#how-it-works-for-each-vendor)
  - [What each requirement gets](#what-each-requirement-gets)
  - [Limits](#limits)
  - [What Phase 1 needs](#what-phase-1-needs)
  - [Tests](#tests)
  - [Open decisions](#open-decisions)
- [Phase 2: remote browser](#phase-2-remote-browser)
  - [What it is](#what-it-is)
  - [When it is necessary](#when-it-is-necessary)
  - [What it needs](#what-it-needs)
  - [What it costs](#what-it-costs)
  - [Open decision](#open-decision)
  - [Other approaches](#other-approaches)
- [Later](#later)
- [Risks](#risks)
- [Changes from version 2](#changes-from-version-2)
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

Lucidio helps a security team to control and to record how employees use AI products. The first products are ChatGPT Enterprise and WRITER.

The plan has three phases:

1. **Phase 0: checks without code.** We use the controls and logs that the vendors already have. We measure what is missing.
2. **Phase 1: the MVP.** One log for both products, and a check of that log against one policy.
3. **Phase 2: a remote browser.** We build it only if Phase 0 shows that it is necessary.

Three facts from the vendor documents shape this plan:

- Both vendors already control tools and models for each group. An admin sets this by hand. We found no program interface for these settings.
- ChatGPT's logs show the prompts and answers of each person. WRITER's logs possibly do not.
- Many security companies already read the vendors' logs. See the appendix.

## Decision for the team

Approve Phase 0. It needs no code and no new software. Its results tell us what to build.

| Phase 0 result | Decision |
|---|---|
| The vendor settings do the control. But to find the activity of one person in both products by hand is slow or incomplete. | Build Phase 1. |
| WRITER's logs cannot show who did what. Or the customer puts "block prompts in ChatGPT" near the top of the list. | Plan Phase 2 for that product. Start only after the vendor agrees in writing. |
| The vendor settings, the vendor logs and the customer's web gateway satisfy the top requirements. | Stop. |

## Words used in this document

Each word has one meaning in this document.

| Word | Meaning |
|---|---|
| Policy | The full set of rules that a security admin writes. |
| Rule | One line of the policy. It names a group, and the tools and models that the group can use. |
| Group | A set of employees. ChatGPT calls it a group. WRITER calls it a team. |
| Tool | A function that an AI product can call. Connectors and MCP servers give tools to the product. |
| MCP server | A server that gives tools to an AI product. MCP is the Model Context Protocol. |
| Skill | A package of instructions, scripts and files that an AI agent follows. |
| Conversation | One chat between an employee and an AI product. |
| Log | The store of records. A record is one entry in the log. |
| Remote browser | A browser that Lucidio operates in its cloud. It shows the vendor's real site to the employee. |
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

Phase 1 records fact 1. It records fact 2 only when the vendor's log shows it. It does not record fact 3.

## Principles

These principles guide the product. The table says if each one is an advantage over competitors and over the vendors' own controls. The appendix gives the evidence.

| # | Principle | Advantage? | Why |
|---|---|---|---|
| 1 | The employee keeps the vendor's own interface. Lucidio does not replace it. | No. It is necessary. | Browsers, extensions and gateways also keep the vendor's interface. |
| 2 | The customer installs nothing on employee devices. | Yes, against enterprise browsers and browser extensions. | Gateway vendors also sell remote browsers, thus this is not an advantage against them. |
| 3 | In Phase 2, sensitive data and the signed-in state stay in Lucidio's cloud. | Yes. | Extensions and enterprise browsers put the data on the device. This helps most for contractors and for devices without company management. |
| 4 | Lucidio has one integration for each AI product, in depth. | Yes, if we keep each integration current. | Gateways use general checks for thousands of products. Lucidio can use the product's own terms: models, tools and skills. |
| 5 | One policy and one log for all vendors. | Yes, for products that competitors do not include. | For ChatGPT, the log is not new. WRITER is a product that no competitor names. |
| 6 | The vendor enforces where it can. Lucidio adds only what the vendor cannot do. | This is a rule, not an advantage. | The vendors enforce group rules at the source. Lucidio adds rules for one person, rules by content, and rules that link a tool to a model. These need Phase 2. |

### What we must not claim

- **"We see everything."** Lucidio sees what the employee sends and reads. It does not see tool calls or connector data in the vendor's cloud.
- **"Nothing on the device" for desktop agents.** A view of the device needs software on the device. Without that software, Lucidio can only use the customer's device management to send model traffic through Lucidio.
- **"No proxy."** In Phase 2, Lucidio is the service between the employee and the vendor. The customer installs nothing, but must trust Lucidio with the signed-in state.
- **"We change employees to a less expensive model."** This is not possible for web products with a price for each seat. It is possible for agents with a price for each use, which is a later topic.

### What can remove the advantage

- **Vendor hooks.** Claude Enterprise lets a customer server permit or refuse each prompt and tool call. If OpenAI and WRITER add a hook, the remote browser is not necessary.
- **Vendor permission.** No vendor has said that it permits a remote browser.
- **An existing gateway.** A customer with a web gateway already has a proxy. Principle 2 is less important for that customer.

## Phase 0: checks without code

Phase 0 uses only what the customer has today. We do these checks with Charles.

| # | Check | What we do | What it tells us |
|---|---|---|---|
| 1 | Plans | Confirm that the customer has the enterprise plan of each product, with single sign-on and group sync. | If the vendor controls in this plan are available. |
| 2 | Priorities | Ask Charles to rank the nine requirements. Ask for one real task that is blocked, slow or examined by hand today. Ask if devices without company management are important. Ask if rules for groups are sufficient. | Which checks are most important. Which principles are important to this customer. |
| 3 | Control by hand | Write a test policy for two groups. Set it by hand in both products. Try each permitted and each refused tool and model. | If the vendor settings can do the control. |
| 4 | Logs by hand | Do a scripted test in both products. Get the logs. In each record, look for the person, the conversation, the model, the tool and the text. | If WRITER's logs show who did what. |
| 5 | Web gateway | Do checks 3 and 4 again with only the customer's web gateway. | If the gateway is already sufficient. |
| 6 | Investigation by hand | Give an admin the name of a person and a date. Measure the time to find what that person asked in both products. | The baseline for the MVP. |
| 7 | Vendor questions | Send each vendor the questions in the coverage matrix. | If a program can set the settings. If the vendor permits a remote browser. |

After Phase 0, the team uses the decision table at the start of this document.

## MVP (Phase 1)

You can read this section without the other sections.

### Goal

Give a security team two things for ChatGPT Enterprise and WRITER:

1. One log that shows what each employee sent to each product, and what the product answered.
2. One policy that says which group can use which tools and models, and a check that the products obey it.

A group is a set of employees. WRITER calls a group a team.

### Scope

| Topic | In Phase 1 | Not in Phase 1 |
|---|---|---|
| Products | ChatGPT Enterprise and WRITER, on their enterprise plans | Other AI products |
| Accounts | Work accounts | Personal accounts |
| Control | Rules for each group, set in the vendor's admin pages | Rules for one person. A block of a prompt because of its content |
| Records | Prompts, uploads and answers that the vendor's logs contain | The content of tool calls. The data that a connector gets. The result in another system |
| Employee apps | No change. Employees keep the web, desktop and mobile apps | A remote browser |
| Installation | Nothing on employee devices | |
| Requirements | 1 to 6, as the table below shows | 7, 8 and 9 |

We read the vendor documents for the web apps. We did not check if the settings and logs include the desktop and mobile apps in the same way.

### Who does what

| Who | What they do |
|---|---|
| Security admin | Writes the policy in Lucidio. Reads the report. Searches the log. |
| IT admin | Sets the roles and groups in each vendor's admin pages. Lucidio gives the list of settings. Connects each vendor's logs to Lucidio. |
| Vendor | Enforces the settings. Writes its logs. |
| Lucidio | Makes the list of settings for each vendor. Shows the rules that a vendor cannot express. Gets the vendor logs and puts them in one log. Compares the log with the policy. Reports each use that the policy does not permit. |
| Employee | Sees no change. |

### How it works for each vendor

| Part | ChatGPT Enterprise | WRITER |
|---|---|---|
| Tool and model control | Roles on groups. Each role sets the models, the connectors and the custom MCP servers. Read and write are separate switches for each connector. | Each group gets its models and its connectors. Each tool in a connector is on or off. |
| Group members | The customer's identity provider syncs the groups. | The customer's identity provider syncs the groups. |
| Logs | Compliance logs. They arrive some minutes after the event. The vendor keeps them for 30 days, thus Lucidio stores them. | Event logs. They contain model calls only. They hide the text unless the customer changes a setting. They do not always name the person or the tool. |

An admin sets the tool and model settings by hand. We found no program interface for them in the vendor documents.

### What each requirement gets

| Level | Meaning |
|---|---|
| **Prevent** | The vendor stops the action before it occurs. |
| **Detect** | The action occurs and a record shows it. |
| **Partial** | The vendor prevents or detects some cases only. |
| **None** | We found no control in the vendor documents. |

| # | Requirement | ChatGPT today | WRITER today | Lucidio adds in Phase 1 |
|---|---|---|---|---|
| 1 | Approve MCP servers | **Prevent**, for each group | **Prevent**, for each group | The list of settings. A report of each use that the policy does not permit. |
| 2 | Control model access | **Prevent**, for each group | **Prevent**, for each group | The same. |
| 3 | Limit tools by user, product and model | **Partial** | **Partial** | The same. Also a list of the rules that a vendor cannot express. |
| 4 | Inspect inputs | **Detect** | **Prevent**, for prompts and uploads | Prompts and uploads from both products in one log. |
| 5 | Inspect outputs and actions | **Partial** | **Partial** | Answers from both products in one log. No inspection of tool content. |
| 6 | Audit by person | **Detect** | **Partial** | One log for each person across both products. |
| 7 | Detect risky behavior | **Detect**, from logs only | **Partial** | Nothing. |
| 8 | Respond immediately | **Partial** | **Partial** | Nothing. An admin removes the person from the group. |
| 9 | Sandbox test of MCP servers and skills | **Partial** | **Partial** | Nothing. |

### Limits

- **Rules are for groups, not for one person.** In ChatGPT, roles add permissions. A refusal in one role does not cancel a permission in a different role.
- **The policy check finds a wrong use after it occurs.** It does not prevent it. The vendor settings prevent.
- **The policy check needs the model and the tool in the vendor's record.** If a record does not name them, Lucidio cannot check that record. We do not know yet if the vendor records name the tool. Phase 0 check 4 gives the answer.
- **Records arrive late.** ChatGPT's records arrive some minutes after the event.
- **WRITER's records are possibly incomplete.** Phase 0 check 4 gives the answer.
- **Lucidio stores the text of employee conversations.** The admin must be able to set what Lucidio stores, what it hides, and for how long.

### What Phase 1 needs

- The enterprise plan of each product, with single sign-on and group sync.
- Access to ChatGPT's compliance logs.
- WRITER's content export option, to get the text of prompts and answers.
- A legal check in each country before Lucidio stores conversation text. Some countries have rules for the monitoring of employees.

### Tests

The numbers are proposals. Confirm them with the customer.

| Test | Pass condition |
|---|---|
| Control | We make a test policy with two groups. In both products, each tool and each model behaves as the policy says. |
| Complete log | We do a scripted test. Each prompt, upload and answer is in the Lucidio log in 15 minutes or less. Each record names the correct person. |
| Policy check | We set one vendor setting incorrectly on purpose. A test user uses that model or tool. Lucidio reports the use in 30 minutes or less. |
| Investigation | An admin finds the conversations of one person on one date in both products in 10 minutes or less. The admin does not open a vendor's admin pages. |
| Value | The investigation is faster than the Phase 0 baseline. |

Two tests depend on Phase 0 check 4:

- If WRITER's logs are incomplete, the "Complete log" test applies to ChatGPT only.
- The "Policy check" test applies only where the vendor's record names the model or the tool.

### Open decisions

1. The pass numbers.
2. One shared service, or one installation for each customer.
3. How long Lucidio keeps conversation text.

## Phase 2: remote browser

We build Phase 2 only if Phase 0 shows that it is necessary. We start only after the vendor agrees in writing.

### What it is

Lucidio operates a browser in its cloud. The browser opens the vendor's real site. The employee uses that browser through a Lucidio link.

### When it is necessary

| Phase 0 result | Product | What the remote browser adds |
|---|---|---|
| WRITER's logs cannot show who did what. | WRITER | A record of each prompt, upload and answer, with the person. |
| The customer must block some prompts before the model gets them. | ChatGPT | A check of prompts and uploads before the employee sends them. WRITER already has this check. |

### What it needs

All employees must use the product through the remote browser. If not, the records are incomplete. Each vendor needs a different lock:

| Vendor | Lock |
|---|---|
| ChatGPT | Single sign-on is mandatory. The workspace accepts only Lucidio's IP address. |
| WRITER | Password sign-in is off. The customer's identity provider permits WRITER sign-in only from Lucidio's IP address. WRITER documents no IP lock of its own. We did not test this design. |

Other needs:

- One IP address for each customer.
- Employees use their own work accounts. Their history and connectors stay as they are.
- No alias accounts. ChatGPT's documents warn that an alias email can go to the wrong account. In WRITER, one sign-on connection is for all domains.
- Lucidio stores no vendor passwords.

### What it costs

- **Employees lose the desktop and mobile apps** for that product.
- **The product is slower.** File uploads go through the remote browser.
- **Lucidio holds the signed-in state of each employee.** This makes Lucidio an attractive target for attackers.
- **The vendor terms are a risk.** Both vendors prohibit some types of access. WRITER's agreement has no liability limit for a breach of these terms.
- **A vendor change can stop the records.** Lucidio must give an alarm when records stop.

### Open decision

Where does the employee sign in to the identity provider? In the remote browser, or on their own device with Lucidio between the two?

### Other approaches

| Approach | Decision | Reason |
|---|---|---|
| A reverse proxy that shows the vendor's site from a Lucidio address | No | Phishing tools use this method, thus vendors defend against it. It also reads private interfaces that change without notice. |
| The customer's web gateway | Customer side | It can block personal accounts. Phase 0 measures it. |
| A model API gateway | No | The web products send model calls through the vendor's own servers. |
| Software on employee devices | Later | It is necessary only for desktop agents and local MCP servers. |

## Later

- **Sandbox tests** of MCP servers and skills. Other companies already sell this for skills. Find a partner before we build.
- **Detection of risky behavior**, and **a stop for jobs in progress**.
- **Desktop agents and local MCP servers.** These need software on employee devices.
- **More products.** Claude Enterprise has a hook that lets a customer server permit or refuse each prompt and tool call. Lucidio can use that hook without a remote browser.

## Risks

| Risk | Effect | Action |
|---|---|---|
| The MVP is small | Many security companies already read vendor logs. The MVP adds the WRITER records, the policy check and one view. | Phase 0 measures the value before we write code. |
| No program interface for settings | An admin sets the settings by hand and can make a mistake. | The policy check finds the mistake. Ask the vendors for an interface. |
| Vendors add these controls themselves | The differences between vendors decrease. | Keep the work for each vendor small. |
| One customer | The plan depends on Charles. | Interview five more customers during Phase 0. |
| Stored conversation text | The text is sensitive. Some countries have rules for the monitoring of employees. | Do a legal check. Let the admin set storage and retention. |
| Incomplete WRITER logs | Phase 1 cannot show who did what in WRITER. | Phase 0 check 4. Then Phase 2, or a request to WRITER. |
| Phase 2 | See "What it costs" in Phase 2. | Build it only when Phase 0 shows the need. |

## Changes from version 2

| Change | Reason |
|---|---|
| The remote browser moved from the MVP to Phase 2. | The two MVP goals do not need it. It had the largest costs. |
| An admin sets the vendor settings by hand. Lucidio makes the list and checks the log. | We found no program interface for these settings. |
| Phase 0 is new. The decision comes after Phase 0. | The old pilot needed the product before the team decided to build it. |
| A record contains less. | The old record promised the rule, the result and the block. The vendor logs do not give these. |
| The sandbox test is in "Later". | Version 2 gave it four different states. |
| There is one scope table, one test list and one risk table. | Version 2 repeated them, and the copies did not agree. |
| Each word has one meaning. | "Session" had four meanings in version 2. |
| No test of the remote browser before the vendor agrees. | Version 2 put the test before the permission. |
| The "Principles" section is new. | It says which principles are advantages, and which claims we must not make. |

## Related documents

- [Coverage matrix](coverage-matrix.md): what each vendor documents for each requirement, with evidence labels, vendor questions and sources.
- First brief: "AI security harness product brief", PDF, 28 November 2026.

## Appendix: competitor analysis

**Status of the facts.** We read vendor pages and press articles on 28 November 2026. The statements about products are the vendors' own claims. We did not test them. *Read twice* means that two independent readers read the source. *Read once* means one reader.

### What the analysis shows

1. **The AI vendors are the strongest competitors for control.** All three products in the table below let an admin set tools and models for each group.
2. **Many companies already read vendor logs.** OpenAI names eight compliance partners. Anthropic names more than 100. For ChatGPT, the Phase 1 log is not new.
3. **We found no competitor that sets tool and model rules in the AI product for each group.** Competitors enforce rules in their own browser, extension or gateway. Or they read vendor data and then report. A possible reason: the vendors give no program interface for these settings.
4. **Almost all competitors need software on the device or control of the network.** Phase 1 needs neither.
5. **Sandbox tests for skills are already available.** Zenity and Okta offer them. We found none for MCP servers.
6. **No competitor that we checked names WRITER.**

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
| 1 | Zenity | Security platform for AI agents. Independent. | Reads ChatGPT Enterprise and Claude Enterprise through their compliance interfaces. Governs custom GPTs, tools, MCP servers and skills. Offers a sandbox test for skills. | It does not name WRITER. We found no policy for tools and models for each group. |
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

1. **Say clearly what is new.** For ChatGPT, the log is not new. The new parts are the WRITER records, the policy check, and one view across vendors.
2. **Use "no installation" as an advantage.** Phase 1 needs no software on devices and no control of the network.
3. **Find a partner for sandbox tests.** Do not build them first.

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
