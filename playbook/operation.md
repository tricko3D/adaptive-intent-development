# Operation: decomposition and supervision

An operation turns an approved mission into accepted features by running many builds at once. The human sets the mission, approves upcoming work and accepts results, talking only to the CEO; the CTO keeps every engineering front moving in between, through Tech Leads who each deliver one backlog item (`playbook/organization.md`). Approving the mission is the human's authorization to start building: every item that later becomes ready within the mission and its envelope is dispatched without asking again, while refinement continues in parallel under the Product Manager. Read with `playbook/contract.md` and `playbook/adaptive-harness.md`; nothing here relaxes them.

## Definition of success

The operation succeeds when every backlog item ends `accepted` or deliberately `held`, at the approved verification standard, while the human spends attention only on decisions. It is measured, not asserted (`solo-check operation status` and `solo-check metrics`):

- **Nothing is lost:** every item is accepted, held by the human or visibly waiting on a named decision; none is silently dropped or rescoped.
- **No false completion:** nothing is released as completed or integrated while its worktree fails validation, holds uncommitted changes or lacks verified requirements; the integration branch always validates.
- **Capacity is used:** after each CTO turn, `dispatch` is empty unless capacity is full, the operation is capped or paused, or every remaining item waits on a decision.
- **Silence is caught:** no assignment stays `stalled`, or `stopped` without review, across two CTO turns.
- **Human effort falls:** engineering interventions per accepted backlog item (avoidable and mechanical work, defect reports, corrective code changes) and their avoidable share trend down; decisions reach the human through the CEO, batched, as neutral packets or the command that records them. Product ownership (intent, requests, decisions) is not effort to reduce.
- **Rework is visible:** the replacement rate, integration failure rate and supervision interventions per assignment are recorded with their reasons, and repeated causes become harness fixes.
- **Invariants hold:** agents never grant, consume or bypass an approval, never change the mission or its envelope, and never move the base branch except through an acceptance that covers `merge`.

## Records

- `.agent-dev/mission.md` (`templates/mission.md`): intent, outcomes, priorities, constraints and the operating envelope (concurrency, branches, merge and refinement authority, dispatch mode, stall threshold, attempt budget, ceilings). Revision-bound: the human approves it with `solo-check approve --kind mission --target mission`, and any edit needs a new approval.
- `.agent-dev/backlog.yaml` (`templates/backlog.yaml`): the items, their kinds, priorities, typed dependencies and ownership. Status is never stored; `solo-check backlog` derives it from specs, contracts, approvals, evidence and the operation log. Feature intent stays in the PFS, the users' view in feature issues, decisions in decision issues; the backlog only orders and connects them.
- `.agent-dev/contracts/C-<n>.md` (`templates/contract.md`): shared interfaces. Revision-bound: agreed with `solo-check approve --kind contract --target C-<n>`.
- `.agent-dev/operation/events.jsonl`: the append-only operation log, written only through `solo-check operation`. Assignments, attachments, supervision, releases, integrations and pauses are events; the state is their fold, so a crashed CTO session resumes by reading it.
- `.agent-dev/worktrees/<item>`: one git worktree per build item on branch `solo/<item>`, and `_integration` on the integration branch. Their records travel with their branches. They read approvals from the main project's ledger, never from their branch copy, and a branch that changes the ledger is never integrated.

## Decomposition

- **Vertical capabilities.** Each item is a narrow, complete path through every layer that is independently implementable and verifiable, a tracer bullet, sized so one feature agent can finish it in a fresh context. Prefer several thin items to one wide one; prefactoring that makes later items easy comes first.
- **Typed dependencies.** `blocked_by` is a hard dependency: the item cannot be built or verified without the other's integrated implementation (data it creates, a migration it needs). `contracts` is an interface dependency: the item needs an agreed contract, and its implementation if a contract item provides one, but not the other side's feature. `connects` belongs to an integration item: it waits until the items it joins are integrated.
- **Contracts over hard edges.** When features depend on each other at runtime but the interface can be stated now, write a contract, build both sides concurrently against it and its stubs, and add an integration item that connects them. Keep a hard edge only when no stable contract exists.
- **Contracts first.** A contract is agreed by the human and implemented by its contract item (types, stubs, contract tests) before its consumers start, so concurrent work shares one definition.
- **Explicit integration.** Every runtime connection between items is an integration item naming the requirement IDs it delivers. It becomes ready by itself when the items it connects are integrated.
- **Ownership.** Each item lists the paths its agents may change. Items that may run at the same time do not overlap; a shared file belongs to one item or to a contract item. Overlap is allowed but serializes the items.
- **Wide changes.** A mechanical change across the codebase is expand, migrate in batches by blast radius, then contract: each batch blocked by the expand, the contract step blocked by every batch.
- **Progressive refinement.** Refine just ahead of capacity: keep roughly twice `concurrency` items ready, refine the next ones in batches that share their questions, and leave later items as rows in the feature map and the backlog until they are needed.

## Roles and dispatch

Roles are responsibilities, not mandatory agents. One agent per assignment, each in its own context:

- **CTO** (`cto`): started by the CEO (or by the human directly); owns the backlog's execution, the verdicts, dispatch, integration, cross-item dependencies, and the decisions it reports to the CEO. It never writes product code, never leads an item itself, never approves or accepts, never edits the mission, specs or contracts, never loosens a gate, and never merges into the base branch.
- **Tech Leads** for feature, contract and integration assignments: one item each, in its worktree, through `tech-lead`, the build rules (`playbook/build.md`) and the worker rules below. Each leads its own Developers, Reviewers and QA Engineers for that item.
- **Reviewers and QA Engineers** for review assignments: fresh context, read-only, through `reviewer` and `qa-engineer`.
- **Product Analyst drafters** for refinement assignments (only with `draft_refinement: yes`): draft specs and verification strategies for unrefined items and list their open questions. They never mark anything approved; the human refines with the Product Analyst and QA Lead and approves.

`solo-check operation assign` reserves an assignment, prepares its worktree and prints the brief. Claude Code's sandbox makes `.git/worktrees` read-only, so `operation assign`, `commit`, `integrate` and `base` run outside it: the settings `setup` writes name `solo operation assign *`, `solo operation commit *`, `solo operation integrate *` and `solo operation base *`. Every worker saves work with `solo operation commit --item <ID> --message <text>`, because `git commit` in a worktree is blocked; it commits only that open assignment's worktree and branch, refuses the approval ledger and runs no git hooks, so checks run through `solo-check record`. Before the first integration, `assign` refuses an item whose approved records are not on the integration branch, without using an attempt: tell the human in plain words that the agents would get an outdated copy, and with their OK commit the records in the main checkout and run `solo operation base --revision HEAD`. Run them with the installed `solo` command, each as a command of its own; a path to `solo-check.mjs`, or anything chained before or after, keeps it in the sandbox and it fails with "could not create directory of '.git/worktrees/…': Operation not permitted". That failure means the project's settings lack those entries: report the exact entries (`solo claude-settings` prints them) as an access request. Never create, move or remove a worktree with `git` yourself, and never ask the human to: the operation log would not know it; the CTO starts the worker with that brief and records the host's agent ID with `operation attach`. In Claude Code, workers are background subagents. Their completion notification reaches the main session, not the CTO, when the CTO itself is an agent: the CEO forwards it to the CTO as one line (`child <agent> stopped: <report>`), finding the parent with `solo-check swarm --agent`. When the human runs `/solo:cto` in their own session, notifications reach it directly. The CTO reaches a running or finished worker with `SendMessage`, which resumes it with its context, and the plugin's `SubagentStop` hook records every stop and refuses a worker's stop until it reports, and until any `done` matches the evidence in its worktree. Subagents may nest up to `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` layers (three by default), so with `dispatch: nested` a Tech Lead starts its own Developers, Reviewers and QA Engineers, and the tree stays within the depth `playbook/organization.md` allows. Where nesting is unavailable (another host, or depth 1), use `dispatch: central`: Tech Leads report the review or help they need, and the CTO starts it as a `review` assignment and routes the findings back, so the logical roles stay separate. Agent teams are not required; their teammates cannot start teams and do not run in non-interactive sessions.

## Supervision

- **Event-driven.** Act when a worker stops, when the CEO (or the human) writes, and on a fallback heartbeat every `stall_minutes` that exists only to catch silence. Agents cannot schedule wake-ups, so the main session keeps that heartbeat with a self-paced loop and resumes the CTO with it. Read the state from `solo-check operation status`, not from memory or by asking workers how it is going.
- **Judge by side effects.** Progress is commits on the branch, run events, check records and validation in the worktree. A summary, a status line or a confident report without them is no progress, and "a gap does not count as a pass".
- **Challenge,** with `SendMessage` and the specific evidence gap, and record it with `operation note --action challenge`: a claim without evidence, a rationalization from the table below, completion with checks unrun or slices unverified, a blocker reported without its reproduction, cause, attempts and the exact decision or access needed, the same failure retried without a new hypothesis, a change outside the item's ownership, any change to the approval ledger.
- **Then redirect, assist or replace,** in that order unless the evidence says otherwise. Redirect with a narrower scope or a different approach. Assist by supplying context, fixing shared harness friction, or assigning a reviewer or helper. Replace when a worker stays stalled after a challenge, repeats unsupported claims, has exhausted its context or keeps a rejected approach: release it as `replaced` with the reason, and assign the item again. The new assignment reuses the worktree, branch and run ID, so the work, the evidence and the consumed counters carry over; the brief adds what was tried. Prefer a fresh worker to resuming a confused one.
- **Release on evidence.** `operation release --outcome completed` refuses work whose worktree fails validation, has uncommitted changes, changes the ledger or lacks verified requirements. `blocked`, `failed`, `capped` and `cancelled` need a reason; their issues go to the tracker.
- **Integrate early.** With `merge_to_integration: yes`, integrate each verified item at once (`operation integrate`), so dependents unblock. A conflict or invalid merge is undone and logged; assign an integration agent for it.
- **Budgets persist.** Attempts per item are counted across replacements, repair counters live in the item's run plan, and an exhausted item goes to the human as a decision instead of being dispatched again. A capped operation stops dispatching and reports.
- **Resolve friction.** Fix shared operational friction under the adaptive-harness rules, or assign it; friction that recurs across workers becomes a `harness` issue for the Platform Engineer (`platform-engineer`).
- **Consolidate decisions without waiting on them.** `operation status` lists the human's pending decisions (mission, contracts, refinement batches, acceptances, decision issues, exhausted budgets) one entry per independent decision, with the command that records it and the items each blocks. Report them together to the CEO when the list changes, which presents them to the human; keep dispatching everything they do not block, and flag at once only authority or safety.
- **Intent changes mid-operation.** When an approved spec, strategy or contract changes, every assignment built on the old revision shows as `invalidated` in `operation status`. Release it as `cancelled` with the reason, keeping its worktree, branch and counters; the item waits until the amended record is approved and is then dispatched again. `solo-check impact` lists what a change touches. Unaffected work continues.
- **Replenish.** After every release, integration or decision, dispatch up to capacity. When fewer items are ready than capacity allows, draft refinement for the next items (if allowed) or ask for the next refinement batch.
- **Recover.** After a restart, read `operation status`; a worker the host no longer runs is stalled or stopped, so review its worktree and replace it.
- **Stop** dispatching when the operation is paused or capped. The operation ends when `operation status` reports every item accepted or held, or when only human decisions remain, which it presents before waiting.

## Worker rules

- The brief is the whole assignment: its item, worktree, branch, ownership and done condition. Add no scope and no extra gates; drop none of the build rules either.
- Work only in the assigned worktree and change only owned paths; a needed change elsewhere is reported, not made.
- Never ask the human anything and never wait on them. Make reversible choices and report them; send decisions, access needs and blockers to the CTO in the report.
- Run checks with `solo-check record`, commit after each verified unit, keep the run plan and VFS current. The CTO reads these, not your summary.
- Never write the approval ledger, merge, push to the base branch, mark anything accepted or approve anything. Approvals are read from the main project.
- With `dispatch: central`, do not start agents; report `blocked` with the review or help you need.
- End with `SOLO-REPORT: done | blocked | failed — <one sentence>`, then the evidence paths. `done` means the brief's done condition holds in the worktree; `blocked` names what was tried, the cause found and the exact decision or access needed.

## CTO rationalizations

| Rationalization | Required response |
|---|---|
| The worker says it is done. | Read its worktree: validation, commits, check records, run plan. Release only on that evidence. |
| It is probably still working. | Look at its last commit, run event and check record. Idle past `stall_minutes` is a stall; challenge it. |
| I'll write this fix myself, it is quicker. | Assign or redirect. The CTO owns verdicts, not code. |
| These two items touch the same files, but they will merge fine. | Ownership overlap serializes them; narrow ownership in the backlog or wait. |
| The consumer can start; we'll agree the interface as we go. | Agree the contract and integrate its implementation first. |
| A fresh worker gets a fresh budget. | Attempts and repair counters carry over; an exhausted item is the human's decision. |
| The human is busy, so I'll decide this. | Queue it as a decision with its command and keep the unrelated work moving. |
| Everything is blocked, so I'll wait for the human. | Dispatch whatever is not blocked, draft refinement if allowed, and present the decision batch once. |
| It passed on the branch, so the integration is fine. | Integrate and validate on the integration branch; dependents start from there. |
| Merging to main is the obvious next step. | Only an acceptance that covers `merge`, for exactly that revision. |
| I'll check every worker again just in case. | Act on notifications and the fallback timer; polling adds cost, not evidence. |
| The worker is stuck, so I'll give it more instructions. | Find out why from its artifacts; redirect once, then replace with a handoff. |
| More agents will finish sooner. | Capacity is the approved `concurrency`; parallelism comes from decomposition, not from extra agents on one item. |
| This blocker is the environment's fault. | Investigate and fix it under the friction rules, or request the specific access; log it as a limitation. |
