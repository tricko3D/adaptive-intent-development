---
name: refine-verification
description: "Establish how an approved feature will be proved before implementation."
disable-model-invocation: true
---

# /refine-verification

Read the [shared contract](references/contract.md), the PFS, existing VFS, project constraints and current tests/verification tools. Identify every requirement and affected existing journey. Investigate how the real app runs, is driven, observed, isolated and cleaned up. Prefer existing public seams. Discuss material verification trade-offs with the developer; record agreed scope and any explicit exceptions. Avoid asking for discoverable facts.

Create the verification strategy: requirement IDs, independent expected results, highest useful test seams, fixtures, success and failure conditions, regression paths, environmental prerequisites, concrete test/check commands, exploratory charter, evidence and replay formats, and what remains manual. Design the smallest durable tests that actually discriminate wrong implementations; avoid tests that duplicate implementation logic or assert only internals. Capture a baseline before changing product code when feasible. A new or missing harness is a deliverable, not an excuse to claim verification.

Starting shapes for the records you write: [`verification-strategy.md`](assets/verification-strategy.md), [`task-execution-profile.yaml`](assets/task-execution-profile.yaml), [`replay-manifest.yaml`](assets/replay-manifest.yaml).

Consider interop at each seam: identify which lengthy setup steps can be compressed, which real interfaces must still be exercised, and the authority necessary for new tools. Separate setup, action and observation. Record proof boundaries so the tool does not silently replace a required user journey. Require session recording for runtime verification and exploratory review, including trace and replay where supported.

Refine the effort and runtime estimates for verification tasks based on the actual driver, test and recording requirements. Identify which checks need independence and why, using the approved risk policy; never remove a required check to fit an estimate. If the strategy changes a hard ceiling, cost commitment, required independence or acceptance condition, obtain a developer-approved amendment. Otherwise record updated estimates and their basis in the strategy and link them to the task profiles.

Save the strategy linked to the approved PFS revision. Mark it approved only after the developer records the approval in their own terminal with `solo-check approve --kind strategy --target <feature-id>`, then set the Status, Revision and Approval lines it prints. Run [`solo-check`](scripts/solo-check.mjs) `validate` before you finish. Keep the VFS unverified until real observations exist. Do not implement product code. If a necessary proof is impossible with available infrastructure, record the gap and seek an authority decision if it changes acceptance.
