# Verified Feature Spec: <feature ID and title>

Status: unverified
Planned revision: <PFS reference>
Last observed revision: none

Status is one of unverified, partial, verified, failed, stale; verified only when every observed requirement is verified.

## Observed behaviour
No claims verified yet. Create rows only when there is an actual observation. Unverified requirements may be listed with no evidence; never copy a planned expectation as an observed fact.

| Requirement ID | Journey and entrypoint | Observed outcome | Status | Tested revision | Evidence reference | Issue |
|---|---|---|---|---|---|---|

Allowed statuses: unverified, verified, failed, unreachable, stale. Verified and failed rows need the tested git revision and evidence that exists in the project (project-relative paths, or Markdown links relative to this file). Unreachable requires evidence of a concrete attempted route and missing prerequisite. `Issue` cites the tracker issue for a failed or unreachable claim (`I-0007` locally, `#123` on GitHub or GitLab); it must exist, and a failed or unreachable claim without one is reported. `solo-check validate` enforces this.

## Navigation (user POV)
<How a user reaches each journey, in the words a user or bug report would use: screen, menu, route, shortcut, command. Include common names for the same surface.>

## Source entry points
Last mapped revision: <git revision>

| Path or glob | Role |
|---|---|

`solo-check stale` marks a verified claim stale when any of these paths changed after its tested revision. Map entry points and owned folders, not every file.

## Interop and driving notes
<Actual invocation, prerequisites, covered seam, bypassed paths>

## Gotchas and limits
<Observed constraints and known coverage gaps>

## Discrepancies
<Product regression, harness gap, documentation drift, unapproved behaviour, contract ambiguity>

## Evidence history
<Run IDs, recording/trace/replay references and actual revision. Keep old proof associated with its original revision.>
