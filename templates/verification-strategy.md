# Verification strategy: <feature ID>

Planned revision: <PFS Revision this strategy covers>
Status: draft | approved
Revision: <output of `solo-check hash` on this file, set when approved>
Approval: <approval record ID from `solo-check approve --kind strategy`, set by the human's decision>

## Coverage and proof
| Requirement ID | Seam and entrypoint | Setup | Action | Independent expected result | Evidence | Required? | Proof |
|---|---|---|---|---|---|---|---|

Proof is `automated` (a repository check), `agent` (an agent drives the real application and records evidence) or `human-judgment` (only the human can judge it, such as taste or fitness for purpose). A check that is objective but lacks infrastructure is `automated` or `agent`, with the missing capability under Environmental prerequisites; never `human-judgment`.

## Environmental prerequisites
| Prerequisite | Needed for | Provision | Issue |
|---|---|---|---|

Everything objective verification needs: services, devices, accounts, data, ports, tools, permissions. Provision is `exists`, `agent-builds` (agents build or configure it during the build), `access-request` (the human grants a specific permission or credential the agent names) or `unavailable` (cite the gap issue). Resolve each before build where possible.

## Automated checks
<Actual repository commands, test seams, expected red/green, baseline, affected regression tests. Each runs through `solo-check record` so its result, revision and environment are captured as evidence.>

## Exploratory charter
<Unscripted risks, variations and user paths; not just replay of automated cases>

## Runtime driver
<Launch, doctor/readiness, drive, observation, isolated state, teardown>

## Interop and proof boundaries
<Permitted setup shortcuts, UI steps that must actually be exercised, tool IDs>

## Recording and replay
<Video where applicable, action trace, side effects, environment, commit/tree identity, reproduction script, artifact location and retention>

## Verification task profiles
<Linked PFS task IDs, effort and reason, active duration estimates and basis, explicit long-running intent where appropriate, required independence and rationale, soft targets and approved hard limits. Update estimates without silently changing authority.>

## Constraints and exceptions
<Explicitly approved omissions, unreachable prerequisites, risks and remaining gaps>
