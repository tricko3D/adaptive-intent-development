---
name: accept
description: "Run human acceptance of built features as one resumable operation: finish the objective work first, present only the decisions that need the human, then carry out exactly what the acceptance covers."
argument-hint: "[feature-id ...]"
---

# /accept [feature-id ...]

This is the human's acceptance session, a capability rather than a role ([organization](references/organization.md)). It runs only in the human's main session, usually by the CEO, acting for the delivered scope as its Tech Lead would: you finish the objective work, present only the human's decisions and carry out exactly what the acceptance covers. You never decide acceptance yourself.

Read the [shared contract](references/contract.md). Acceptance is the human's decision, and this skill makes it the only thing they have to do. It is resumable: every step reads the records and the ledger again, so an interrupted acceptance continues from what was recorded, and nothing already done is repeated.

## 1. Scope

The features named in the arguments. Without arguments, the features whose requirements the most recent run's verified slices cover (`.agent-dev/runs/`). Ask only when that leaves more than one reasonable reading.

## 2. Compute the packet

When an operation built the features, their records and the revision to accept are on the integration branch: run every `solo-check` command below with `--root .agent-dev/worktrees/_integration`. Approvals still go to the main project's ledger, and an acceptance covering `merge` then covers merging that integration revision into the base branch.

Run [`solo-check`](scripts/solo-check.mjs) `acceptance --feature <ids> --json`. Each feature is in one phase: `objective-work`, `awaiting-human`, `reconcile` or `done`. Its `agent_work`, `human_decisions`, `reconciliation` and `known_gaps` lists are the agenda; do not rebuild them by hand. Run it again after every step.

## 3. Finish the objective work before asking

In `objective-work`, each `agent_work` item is yours. Verification work is in scope here: rerun checks through `solo-check record`, re-prove stale or unverified requirements with `maintain-feature-map` and `qa-engineer`, close defects whose requirements are now verified with a resolution citing that evidence, reconcile issues and fix invalid records. A missing capability is a prerequisite to build or a specific access request (contract, Human involvement), never a check for the human to run. Product changes are not in scope: a failed requirement or an open defect that needs a repair goes back to `tech-lead`, and an unapproved spec to `product-analyst` or `qa-lead`; say so and stop. Present an `access` item as soon as it appears, with the exact setting or permission, so the human's answer unblocks the work.

## 4. Present only the human's decisions

In `awaiting-human`, send one message:

- **What was verified:** a few lines with the revision under acceptance, requirement counts and links to the VFS and the check records. Known gaps by issue ID, without restating them.
- **Each judgment check:** what to judge, and everything needed to judge it at once: the running application started by you with its URL or command, the recording or screenshot path, the steps. The human only looks and decides.
- **Open decisions:** each as a decision record ([shape](assets/decision-record.md)) whose Proposal explains it, presented as the CEO presents decisions.
- **The acceptance command** from the packet, with what each coverage would authorize, neutrally. Frame the acceptance itself as an approval decision (`Approve as presented` or `Request changes`, with the revision under acceptance in the header) whose Proposal says what the feature now does for its users, what was verified, what was not and why so the shadow predictors predict it; the ledger records the answer. `merge` lets agents merge exactly the accepted revision. `ship` lets them close the feature issues as shipped; say whether merging this revision is how the feature reaches its users. Both are optional, and the human may cover neither.

Never ask the human to relay an approval ID or to restate a decision already in the ledger. If they reject the work or a judgment check fails, file the finding as a `defect` (or a `decision` issue) and stop; acceptance resumes once `tech-lead` has repaired it.

## 5. Carry out what the acceptance covers

Find the approval yourself with `solo-check approval-status --kind acceptance --target <feature-id> --json`. In `reconcile`, do each `reconciliation` item, following `.agent-dev/issue-tracker.md`:

- Mark each listed slice `accepted` with `acceptance_ref` set to the approval ID.
- Settle each decision issue the human decided, citing their approval.
- With `ship`: close the feature's feature issues, citing the approval on their `Approval:` line and naming the release or revision in the resolution.
- With `merge`: merge only when `solo-check approval-status --kind acceptance --target <feature-id> --revision <HEAD commit> --covers merge` exits 0 and the pull request's head is that commit, following the project's merge conventions. If HEAD moved after acceptance, do not merge; the new revision needs its own acceptance. If the host refuses the merge command, request that specific access.

An operation the acceptance does not cover stays undone; mention it once as available for a later decision. Run `solo-check validate`, then `acceptance` again, until every feature is `done`.

## 6. Record and report

Shapes of the records you update: [`run-plan.yaml`](assets/run-plan.yaml), [`friction.csv`](assets/friction.csv).


Log the session's human involvement in `.agent-dev/friction.csv`: a `human-decision` row for each judgment or decision given in conversation, and `human-avoidable` or `human-mechanical` rows for anything the human had to do that agents could have, with `human_seconds` when known. The approvals themselves are already counted from the ledger. Report the accepted features and revision, the operations performed, and the remaining gaps by issue ID.
