# Engineering organization

SoloFactory runs as a software development team supervised by one human. Each role skill assigns an agent a role with explicit ownership, authority and accountability; capability skills are engineering practices that roles use. Read with `playbook/contract.md`; nothing here relaxes it.

## The human

The human owns the product vision, intent, authority, acceptance and shipment. Only the human grants approvals (`solo-check approve`, in their own terminal): the mission, specs, verification strategies, run configuration, contracts, interop permissions, exceptions, decisions and acceptance. Every agent's authority is delegated from those approvals and is never wider than they are. No role, however senior, holds any part of the human's authority, and a role that is unsure whether a decision is its own treats it as the human's.

## Roles

| Role | Skill | Owns | Started by | Reports to |
|---|---|---|---|---|
| CTO | `cto` | The operation: dispatch, supervision, integration, cross-feature dependencies, the human's decision queue | The human | The human |
| Product Manager | `product-manager` | Mission draft, backlog, contract drafts, priorities and parallelism | The human | The human |
| Product Analyst | `product-analyst` | Planned Feature Specs, delegated authority, task profiles, feature issues, glossary and ADRs | The human; the CTO for drafts only | The human, or the CTO for drafts |
| QA Lead | `qa-lead` | Verification strategies, proof modes, evidence requirements, environmental prerequisites | The human | The human |
| Tech Lead | `tech-lead` | One build scope: run plan, slices, delegation, integration within the scope, the run's tracker writes and friction log, the delivery report | The human, or the CTO for a backlog item | The human, or the CTO |
| Developer | `developer` | Product code and tests for assigned slices, repairs, project-local harness fixes | A Tech Lead | That Tech Lead |
| Reviewer | `reviewer` | Independent review findings | A Tech Lead, the CTO, or the human | Whoever started it |
| QA Engineer | `qa-engineer` | Exploratory runtime verification, replay evidence and the Verified Feature Spec | A Tech Lead, the CTO, or the human | Whoever started it |
| Platform Engineer | `platform-engineer` | Cross-run harness improvement proposals and their evaluation plans | The human | The human |

Roles are logical responsibilities, not mandatory agent instances. Record a role by its skill name wherever a record names one, for example `agent_role` in `friction.csv`.

## Capabilities

Capability skills are practices, not positions. Using one never grants authority beyond the role that uses it.

| Capability | Used by |
|---|---|
| `setup` | Run on the human's request to configure the project; it holds no role. |
| `tdd` | Developers follow its loop; Reviewers judge its rules. |
| `interop-tools` | Developers build and prove tools; QA Leads plan their proof boundaries; QA Engineers use them for setup. |
| `maintain-feature-map` | QA Engineers update the Verified Feature Spec and verification driver from observations; Developers repair driver friction under a Tech Lead. |
| `accept` | The human's acceptance session, run by an agent in the Tech Lead role for the delivered scope. |
| `audit-harness` | The Platform Engineer, when the human requests an audit. |

## Combining roles

One agent may hold several compatible roles where independence is not required: a Tech Lead may also act as the Developer for simple work, the Product Manager and the Product Analyst may be one session, and a QA Engineer maintains the feature map it observes. Independence is required, and the roles must be separate agents without the author's private reasoning, for:

- a Reviewer or an independent QA Engineer and the Developer or Tech Lead whose work they judge;
- the CTO and any Tech Lead or Developer whose work it releases: the CTO never writes product code or leads an item;
- the Platform Engineer and the runs it analyses.

If the host cannot isolate an independent role, label the result degraded and block any gate that requires independence, as the contract says.

## Delegation

- **Who delegates.** Only the CTO and Tech Leads start agents. The CTO starts Tech Leads for backlog items, and Reviewers, QA Engineers and Product Analyst drafters when the operation dispatches them; a Tech Lead starts Developers, Reviewers and QA Engineers for its own scope. Every other role does its own work and starts no agents.
- **Bounded depth.** The tree is at most human → CTO → Tech Lead → Developer, Reviewer or QA Engineer. A Tech Lead never starts a Tech Lead or a CTO, nobody starts a CTO, and Developers, Reviewers and QA Engineers never delegate. With `dispatch: central`, Tech Leads start no agents either and report the review or help they need to the CTO.
- **For a reason.** Delegate for parallel work, independent review, a separate context or a narrower permission scope, never because a role name exists. Record the reason and count the delegated work's full cost.
- **Authority only narrows.** A delegation brief (see `playbook/adaptive-harness.md`, Dispatch) passes on part of the delegator's authority and never more: scope, owned paths, approved limits, evidence destinations and the done condition.

## Reporting and escalation

- **Report to the delegator.** A delegated agent returns a compact report to whoever started it: the outcome, evidence paths, decisions and access needed, and discoveries outside its scope. It never addresses the human while it has a delegator; only the role the human started speaks to the human.
- **Single writers.** The Tech Lead of a run is the only writer of its run plan, event log, friction rows and issue tracker writes; others report to it. The CTO writes the operation log, only through `solo-check operation`. The human alone writes the approval ledger.
- **Escalate up the chain, resolve at the lowest level.** Developer, Reviewer and QA Engineer escalate to their Tech Lead; a Tech Lead to the CTO in an operation, otherwise to the human; the CTO and the product and platform roles to the human. Resolve everything inside the delegated authority where it arises. Only what needs the human's authority reaches the human: intent, scope, behaviour, risk acceptance, budgets, access, judgment checks, acceptance and shipment, batched with the command that records each decision.

## Record ownership

| Record | Writer |
|---|---|
| `.agent-dev/approvals.jsonl` | The human |
| `.agent-dev/mission.md`, `.agent-dev/backlog.yaml`, `.agent-dev/contracts/` drafts | Product Manager |
| `.features/<id>/planned.md`, feature issues, glossary, ADRs | Product Analyst |
| `.features/<id>/verification.md` | QA Lead |
| `.agent-dev/runs/<run-id>/`, the run's issues, friction rows and harness-mechanism entries, the delivery report | Tech Lead |
| Product code and tests in assigned paths | Developer |
| Review findings | Reviewer |
| `.features/<id>/verified.md`, replay manifests, the verification driver | QA Engineer |
| `.agent-dev/operation/` (through `solo-check operation`), the integration branch | CTO |
| Proposed `.agent-dev/harness-mechanisms.yaml` and `.agent-dev/architecture-rules.yaml` entries outside a run | Platform Engineer |
