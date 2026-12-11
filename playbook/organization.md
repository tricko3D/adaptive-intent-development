# Engineering organization

SoloFactory runs as a software development team supervised by one human. Each role skill assigns an agent a role with explicit ownership, authority and accountability; capability skills are engineering practices that roles use. Read with `playbook/contract.md`; nothing here relaxes it.

## The human

The human owns the product vision, intent, authority, acceptance and shipment, and works as a product owner and user: they state intent, answer decisions, use the product and accept results. Only the human grants approvals (`solo-check approve`, in their own terminal): the refined vision, the mission, specs, verification strategies, run configuration, contracts, interop permissions, exceptions, decisions, acceptance, reversals and the standing delegation of decisions to the CEO. Every agent's authority is delegated from those approvals and is never wider than they are. The CEO may decide a decision itself only under that delegation, and only when the runtime admits it (`playbook/contract.md`, Authority and approvals); such a decision is recorded as the CEO's, never as the human's. No role, however senior, holds any other part of the human's authority, and a role that is unsure whether a decision is its own treats it as the human's.

## Roles

| Role | Skill | Owns | Started by | Reports to |
|---|---|---|---|---|
| CEO | `ceo` | The human's single entry point: routing intent across the lifecycle, presenting decisions as neutral packets, the sealed predictions, delegated decisions, accountability for the whole organization | The human's main session (routed automatically) | The human |
| CTO | `cto` | The operation: dispatch, supervision, integration, cross-feature dependencies | The CEO, or the human | The CEO, or the human who started it |
| Product Manager | `product-manager` | Product-wide discovery, the refined vision, mission draft, backlog, contract drafts, priorities and parallelism | The CEO, or the human | The CEO, or the human |
| Product Analyst | `product-analyst` | Planned Feature Specs, delegated authority, task profiles, feature issues, glossary and ADRs | The Product Manager, the CTO for drafts, or the human | Whoever started it |
| QA Lead | `qa-lead` | Verification strategies, proof modes, evidence requirements, environmental prerequisites | The Product Manager, or the human | Whoever started it |
| Tech Lead | `tech-lead` | One build scope: run plan, slices, delegation, integration within the scope, the run's tracker writes and friction log, the delivery report | The CTO for a backlog item, or the human | Whoever started it |
| Developer | `developer` | Product code and tests for assigned slices, repairs, project-local harness fixes | A Tech Lead | That Tech Lead |
| Reviewer | `reviewer` | Independent review findings | A Tech Lead, the CTO, or the human | Whoever started it |
| QA Engineer | `qa-engineer` | Exploratory runtime verification, replay evidence and the Verified Feature Spec | A Tech Lead, the CTO, or the human | Whoever started it |
| Platform Engineer | `platform-engineer` | Cross-run harness improvement proposals and their evaluation plans | The human | The human |

One read-only helper holds no role: the **researcher** (started by the CEO or the Product Manager; it investigates one question with sources). The shadow predictors are not agents or roles either: the runtime invokes them with a decision's frozen payload and nothing else, and they hold no authority (`.agent-dev/predictors.yaml`).

Roles are logical responsibilities, not mandatory agent instances. Record a role by its skill name wherever a record names one, for example `agent_role` in `friction.csv`.

## Capabilities

Capability skills are practices, not positions. Using one never grants authority beyond the role that uses it.

| Capability | Used by |
|---|---|
| `setup` | Run on the human's request to configure the project; it holds no role. |
| `tdd` | Developers follow its loop; Reviewers judge its rules. |
| `interop-tools` | Developers build and prove tools; QA Leads plan their proof boundaries; QA Engineers use them for setup. |
| `maintain-feature-map` | QA Engineers update the Verified Feature Spec and verification driver from observations; Developers repair driver friction under a Tech Lead. |
| `accept` | The human's acceptance session, run in the main session by the CEO (or by whoever the human invoked it with) for the delivered scope. |
| `audit-harness` | The Platform Engineer, when the human requests an audit. |

## Combining roles

One agent may hold several compatible roles where independence is not required: a Tech Lead may also act as the Developer for simple work, the Product Manager and the Product Analyst may be one session, and a QA Engineer maintains the feature map it observes. Independence is required, and the roles must be separate agents without the author's private reasoning, for:

- a Reviewer or an independent QA Engineer and the Developer or Tech Lead whose work they judge;
- the CTO and any Tech Lead or Developer whose work it releases: the CTO never writes product code or leads an item;
- the Platform Engineer and the runs it analyses.

If the host cannot isolate an independent role, label the result degraded and block any gate that requires independence, as the contract says.

## Delegation

- **Who delegates.** Only managers start agents, in a fixed tree that the runtime enforces (`SPAWN_TABLE` in `runtime/solo-ceo.mjs`; the plugin hook refuses any other spawn):

  ```text
  human
  └─ CEO (the human's main session)
     ├─ CTO ─────────────── Tech Lead ── Developer, Reviewer, QA Engineer
     │                    ├ Reviewer, QA Engineer (review assignments)
     │                    └ Product Analyst (refinement drafters)
     ├─ Product Manager ─── Product Analyst, QA Lead, researcher
     └─ researcher
  ```

  Developers, Reviewers, QA Engineers, Product Analysts, QA Leads and researchers never start agents. When the human invokes a role directly (`/solo:tech-lead`, for example), their session holds that role and starts what the role may start.
- **Bounded depth.** The tree is three levels below the human's session at most. A deeper tree is a change to the runtime's table and to the host's nesting limit together, never an agent's choice. With `dispatch: central`, Tech Leads start no agents either and report the review or help they need to the CTO.
- **Role handoff is not delegation.** The CEO never takes a manager's role in its own context; it starts or resumes the manager. Only the `accept` capability runs in the main session, because acceptance is the human's.
- **How managers wait.** Claude Code delivers a background agent's completion to the main session, not to the agent that started it, and only the main session can schedule wake-ups. So the CTO starts Tech Leads in the background and the CEO forwards each completion to the CTO with one line, using the agent tree the hook records (`solo-check swarm --agent`), and keeps the operation's heartbeat. The Product Manager and Tech Leads start their children as foreground waves, several at once, and judge every result before the next wave.
- **For a reason.** Delegate for parallel work, independent review, a separate context or a narrower permission scope, never because a role name exists. Record the reason and count the delegated work's full cost.
- **Authority only narrows.** A delegation brief (see `playbook/adaptive-harness.md`, Dispatch) passes on part of the delegator's authority and never more: scope, owned paths, approved limits, evidence destinations and the done condition.

## Reporting and escalation

- **Report to the delegator.** A delegated agent returns a compact report to whoever started it: the outcome, evidence paths, decisions and access needed, and discoveries outside its scope. It never addresses the human while it has a delegator; only the main session speaks to the human. A question for the human travels up as a decision record (`.agent-dev/decisions/D-NNNN.md`): the agent ends its turn with `WAITING ON D-NNNN`, and is resumed with the answer.
- **Single writers.** The Tech Lead of a run is the only writer of its run plan, event log, friction rows and issue tracker writes; others report to it. The CTO writes the operation log, only through `solo-check operation`. The human alone writes the approval ledger. Only the runtime writes the human's answers, the predictions, delegated decisions, the agent tree and the record of agent commits.
- **Escalate up the chain, resolve at the lowest level.** Developer, Reviewer and QA Engineer escalate to their Tech Lead; a Tech Lead to the CTO; Product Analysts and QA Leads to the Product Manager; the CTO and the Product Manager to the CEO, which presents to the human; the platform roles to the human. Resolve everything inside the delegated authority where it arises. Only what needs the human's authority reaches the human: intent, scope, behaviour, risk acceptance, budgets, access, judgment checks, acceptance and shipment, each explained in its own Proposal and presented together, with the command that records it given after the human decides.

- **Accountability.** The CEO answers to the human for the whole organization: a failure introduced by any role counts against organizational trust. Root-cause attribution still goes to the Platform Engineer to improve the factory; it removes no accountability.

## Record ownership

| Record | Writer |
|---|---|
| `.agent-dev/approvals.jsonl` | The human |
| The human's original vision (wherever they keep it, named by the refined vision's `Vision:` line) | The human; agents never edit it |
| `.agent-dev/refined-vision.md`, `.agent-dev/mission.md`, `.agent-dev/backlog.yaml`, `.agent-dev/contracts/` drafts | Product Manager |
| `.agent-dev/decisions/D-NNNN.md` | The role that frames the decision |
| `.agent-dev/delegation.yaml` draft | CEO; it binds only once the human approves it |
| `.agent-dev/predictors.yaml` | The human (`setup` drafts it) |
| `.agent-dev/ceo/packets.jsonl` (append-only), `.agent-dev/ceo/payloads/` (content-addressed) | `solo-check decision open` |
| `.agent-dev/ceo/predictions-ceo.jsonl`, `predictions-external.jsonl`, `predictor-inputs/`, `outcomes.jsonl`, `prediction-stamps.jsonl`, `delegated-decisions.jsonl`, `swarm.jsonl`, `agent-commits.jsonl` | The plugin hook only |
| `.features/<id>/planned.md`, feature issues, glossary, ADRs | Product Analyst |
| `.features/<id>/verification.md` | QA Lead |
| `.agent-dev/runs/<run-id>/`, the run's issues, friction rows and harness-mechanism entries, the delivery report | Tech Lead |
| Product code and tests in assigned paths | Developer |
| Review findings | Reviewer |
| `.features/<id>/verified.md`, replay manifests, the verification driver | QA Engineer |
| `.agent-dev/operation/` (through `solo-check operation`), the integration branch | CTO |
| Proposed `.agent-dev/harness-mechanisms.yaml` and `.agent-dev/architecture-rules.yaml` entries outside a run | Platform Engineer |
