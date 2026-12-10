---
name: e2e-review
description: "Explore the real application as an independent agent and capture replayable behavioural evidence. Use when the build skill requires runtime verification or the developer asks for an exploratory end-to-end review."
---

# /e2e-review

Load the [shared contract](references/contract.md), approved PFS, verification strategy, current feature map and the project-local verification driver. Start fresh without the implementation agent's reasoning when independent exploratory review is invoked. Use the refined verification effort and duration profile; explicitly communicate long-running intent if the exploration requires sustained work. A deterministic replay may cover a narrowly scoped routine proof under the approved strategy, but cannot substitute for independent exploration when required. Never drop a required journey because its duration estimate was exceeded. Do not limit exploration to existing scripted tests. Pin exact build revision, environment and fixtures. Launch a verified isolated instance; run doctor before driving, after surprising failures and after reset. Confirm readiness is actual usability. If the driver does not exist, establish or repair it using `maintain-feature-map` and prove the driver before relying on it.

Run planned journeys through the real interfaces that are under test. Explore alternative routes, invalid inputs, state transitions, cancellation, reload/persistence, interruption, concurrency where relevant, and unexpected sequences chosen from risk and observations. Use interop tools for setup or a specifically scoped seam, never as proof of skipped UI interactions. Do not invoke gated tools without approval. Use normal production logic with isolated fixtures and safe external boundaries.

Record every runtime verification session: video or screen recording for visual surfaces when supported, action/observation trace, timestamps, tool calls, logs and assertions, build identity and replay instructions. For CLI/service, capture transcript or request/response trace and replay commands. Show trigger and stable outcome in the same evidence sequence, inspect meaningful side effects as applicable. Preserve failures and evidence before cleanup; do not claim visual recording if only trace is supported. If required replay capture is impossible, mark the gate blocked unless the developer explicitly accepts an alternative.

Starting shapes for the records you write: [`replay-manifest.yaml`](assets/replay-manifest.yaml). Save each as `.agent-dev/evidence/<run-id>/<session-id>.replay.yaml` and run [`solo-check`](scripts/solo-check.mjs) `validate`; a session marked verified needs its revision, times and a trace or recording that exists.

When a bug is found, record reproduction, expected/observed results, impact, requirement IDs and evidence. Reduce to a reliable regression test at the proper seam when feasible. Preserve the failing reproduction before repair. Report product defects to coordinator; do not repair product code in the independent review role. On fixed revision rerun the regression and affected journeys, record new evidence. Report unknown/unreachable paths with concrete reasons. Cleanup only owned resources; ensure evidence still exists.

Pass observed results to `maintain-feature-map`; do not mark unsupported claims verified. Return evidence manifest and coverage by requirement, plus findings and blockers. Exploratory review is additional to automated tests, not their replacement.
