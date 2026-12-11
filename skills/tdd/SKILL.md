---
name: tdd
description: "Build a behaviour or fix a bug test-first at agreed seams, with expected values that come from an independent source. Use when the Tech Lead implements a slice, or the human asks for test-first or red-green work."
---

# /tdd

Read the [shared contract](references/contract.md) and [rationalizations](references/rationalizations.md). This skill holds the rules of the loop. It is a capability, not a role: Developers follow its loop and Reviewers judge its rules ([organization](references/organization.md)). It does not drive a session: a Developer, or the human, runs the slice and applies them. Refactoring is not part of the loop. It belongs to `reviewer` findings and to separately authorized refactoring under `tech-lead`.

## Seams

Test only at seams agreed in the approved verification strategy (its seam and entrypoint column). A seam is a public boundary where behaviour can be observed without reaching inside. When a needed seam is missing, stop and escalate it as a strategy amendment; do not add a test at an unagreed seam. When invoked without an approved strategy, name the seams you intend to test at, say what each catches and misses and what it costs to run, and wait for the human's confirmation before writing any test.

## Is the loop worth running?

Classify the change before writing a test. The loop applies when the behaviour has an input, an observable output and an expected result that exists independently of the code: business logic, a request/response contract, a transformation, validation, a bug with a known correct outcome. Configuration, wiring, glue, type annotations and plain delegation usually have no independent oracle. A unit test of them can only restate the implementation. For those, record the classification, the reason and the alternative proof (type check, build, an existing integration test, an e2e journey through the wiring) in the slice record. `reviewer` judges that classification. Never classify a change as having no oracle just to avoid writing a test: if the PFS states an expected outcome, the oracle exists.

## The loop

Work in vertical slices. Write one test at one agreed seam, run it, and confirm it fails for the expected reason: a missing behaviour or wrong value, not an import error, typo or broken fixture. Write only the code that test needs, then run it green. Then the next behaviour. The first cycle is a tracer bullet that proves one path end to end. Never write a batch of tests before the implementation that satisfies them; bulk tests verify imagined behaviour and lock in a structure before it is understood. Slow runtime journeys (browser, device, full-stack) do not drive the red-green cycle. They come after the behaviour works, through the verification strategy and `qa-engineer`.

## Expected values

The expected value in an assertion must come from a source other than the code under test. Acceptable sources are a known-good literal, a worked example derived by hand, the PFS or verification strategy, an external standard or reference implementation, or an observed defect's correct outcome. Each must be traceable: a reader can tell where the value came from without re-running the code. A test is tautological when it passes by construction:

- the expected value is computed by calling the code under test, a helper it uses, or a copy of its algorithm;
- the expected value, snapshot or golden file was captured from the code's own output and not checked against an independent source;
- the assertion holds for any implementation, for example it checks only that a result exists, has a type or matches its own input;
- the test asserts what a mock was told to return.

Before going green, ask whether a plausible wrong implementation would fail the test. If none would, the test is not evidence. Replace it, or reclassify the change under the rules above.

## Coupling and mocks

Assert observable behaviour at the seam, not internals. A test should survive renaming or restructuring internal code when behaviour does not change. Do not assert call counts or call order on your own collaborators, mock your own modules, or query storage directly to verify a result the interface exposes. Mock only at system boundaries: external services, time, randomness, and the filesystem or database when the real one is impractical. Name tests after the capability they prove, not the function they call.

## Evidence

For each slice, record the test names, the requirement IDs they cover, the source of each expected value when it is not obvious from the test, the observed red result and the green result on the current revision. Any slice where test-first was not followed, or the loop was skipped, gets the reason and the alternative proof in its record. Never weaken an assertion, delete a test or edit an expected value to get green without authorization.
