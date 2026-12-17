# Manager and workers

- **Manager.** The top-level agent owns the plan, cross-component decisions, and
  final review. Delegate implementation in bounded tasks. Give each worker its
  constraints and checks, with at most four workers active at once.
- **Workers.** Stay within the assignment. Report what changed, which checks
  passed or failed, and any blockers. Delegate further only when the manager asks.

Use lower reasoning effort for small tasks (for example, GPT-6.2 Astra Medium
in Codex). Claude agents also follow [CLAUDE.md](CLAUDE.md).

# Feature workflow

1. **Plan before coding.** The manager records all four constraint decisions,
   writes the changed constraints, and names their checks. Follow [New feature planning](docs/engineering-guidelines/new-feature-planning.md).
2. **Implement one scenario at a time.** Workers follow the written constraints
   and use red–green–refactor at each relevant test level. Follow [Coding principles](docs/engineering-guidelines/coding-principles.md).
3. **Review the combined change.** The manager compares the result with the plan,
   runs the affected checks, and reports the results and any remaining gaps.

Preserve unrelated local changes. Use plain language in docs, tickets, and
comments, following ASD-STE100 where practical.

When the user requests a PR, open a draft with the problem, result, contract
changes, and check results. If asked to mark it ready, review the full diff
first. If asked to merge, verify the required checks and reviews have passed.

# Ticket board

Only the manager creates issues and updates the
[Lucidio board](https://github.com/users/tomer-mayara/projects/1/views/1).
Workers report progress and blockers to the manager. Never add PRs to the board.

Board updates with `gh` require the `project` scope. Check `gh auth status`.
`read:project` permits reads only. If `project` is missing, ask the user
to run `gh auth refresh -s project`. Use the board in a browser only if the
user asks. Verify each board update and report any update you cannot make
or verify.

## Issues

Use one issue in `tomer-mayara/lucidio` per ticket, including tickets in plans.
Search open and closed issue titles for the exact ticket ID, such as `ER07`.
Reuse the issue if it exists. Otherwise, create one with the ID at the start
of the title. Add the issue to the board if it is missing.

Keep the ticket text in Markdown and the status only on the board. In the
issue body, link to the ticket section without copying its text.

Issues are public. Include only information in the public documentation.
Never include tokens, connector IDs or data from live runs, logs or recordings.

## Ticket status

- Set new tickets to `Todo`. If another issue prevents work from starting,
  keep the ticket in `Todo`. You can mark it as `blocked by` that issue.
- Move the ticket to `In Progress` when work starts.
- Write `Closes #N` only in the description of the PR that completes the
  ticket on `main`. When that PR merges into `main`, GitHub closes issue
  `#N` and moves the card to `Done`.
- Write `Part of #N` in all other PR descriptions for that ticket,
  including stacked PRs that target another branch.
- Move the card to `Done` by hand only when no PR completes the ticket,
  for example after a decision. This also closes the issue.
