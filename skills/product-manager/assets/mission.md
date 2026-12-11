# Mission: <name>

Status: draft | approved
Revision: <output of `solo-check hash` on this file; any later edit changes it and needs a new approval>
Approval: <approval record ID from `solo-check approve --kind mission --target mission`, or pending>

## Intent
<The part of the approved refined vision (.agent-dev/refined-vision.md, cite its Revision) this operation pursues, and why now. Cite the refined vision instead of restating it.>

## Outcomes
<Checkable statements that say the mission is achieved, such as the features accepted or the journeys users can complete. A duration is not an outcome.>

## Non-goals
<What this mission deliberately does not do.>

## Priorities
<What comes first when work competes, and why.>

## Constraints
<Architecture decisions, standards, dependencies, environments and dates that bound every item. Cite ADRs.>

## Operating envelope
| Setting | Value |
|---|---|
| concurrency | 2 |
| base_branch | main |
| integration_branch | solo/integration |
| merge_to_integration | no |
| draft_refinement | no |
| dispatch | nested |
| stall_minutes | 60 |
| max_attempts_per_item | 3 |
| time_limit_hours | none |
| cost_limit | none |

`concurrency` is how many assignments run at once. `merge_to_integration` lets agents merge verified items into the integration branch (never into `base_branch`, which needs an acceptance covering merge). `draft_refinement` lets agents draft specs for unrefined items for you to refine and approve. `dispatch` is `nested` when Tech Leads may start their own Developers, Reviewers and QA Engineers, `central` when only the CTO starts agents. `stall_minutes` and `max_attempts_per_item` are provisional until measured; `time_limit_hours` and `cost_limit` are hard ceilings or `none`. Approving the mission approves this envelope; agents never change it.

## Human decisions
<How you want decisions batched and when to be interrupted, for example "batch refinement and contracts once a day; interrupt only for authority or safety".>
