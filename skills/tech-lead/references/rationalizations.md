# Common rationalizations and responses

Treat these as review triggers, not forbidden words. Identify actual skipped safeguards and record evidence in `friction.csv`.

| Rationalization | Required response |
|---|---|
| I'll work out the design as I code. | Resolve decisions that affect behaviour or authority first; build within the approved contract. |
| The plan is obvious. | Persist the smallest plan that preserves state across handoffs; use a dependency graph only when meaningful. |
| I can test everything at the end. | Verify each complete vertical increment before dependent changes accumulate. |
| It's too small for a test. | A behavioural change needs durable proof proportional to its risk. |
| I ran it manually, so it's covered. | Record the actual proof and preserve a regression test when feasible. |
| The test is probably wrong. | Diagnose test vs. product against approved intent; never suppress it merely to pass. |
| All tests pass, so it's done. | Show that checks cover the contract and satisfy approved review and runtime verification requirements. |
| The code looks right. | Challenge material claims with observable evidence and independent review where risk or the approved policy requires it. |
| I'll fix it later. | Stop dependent work, record the defect and resolve or explicitly escalate. |
| A reviewer would be expensive. | Bound the review to material risk; record any authorized omission. |
| Another agent agreed with me. | Agreement is not evidence; classify findings against the artifact and contract. |
| I'll rerun the same successful command. | Rerun after relevant changes, changed conditions or a meaningful nondeterminism hypothesis, not for reassurance. |
| I'll just disable the rule for this change. | Preserve the quality bar; any exception requires explicit authorization and recorded scope. |
| The feature map is stale, so I'll update it. | Prove the observed behaviour and distinguish drift from a regression against approved intent. |
| The interop call worked, so the UI is verified. | Claim only the covered path; exercise the real UI for bypassed interactions. |
| I'll retry with a new agent. | Charge the same defect's persistent budget; escalate when exhausted. |
| This refactor is necessary, so I can expand scope. | Check delegated authority; request an amendment if the scope or architecture is outside it. |
| I added a tool, so I can invoke it. | Register it and enforce its approval flag under previously agreed authority. |
| The recording from the previous build is good enough. | Tie evidence to the exact tested revision; re-prove impacted paths. |
| More prompt instructions will fix recurring mistakes. | Prefer executable safeguards and better tools when the rule is mechanically enforceable. |
| The model will know this is a long-running task. | State the expected execution horizon, effort, definition of done and stop conditions explicitly in the dispatched task brief. |
| The estimate says I should stop, rush or keep going. | An estimate is not a completion condition, deadline or minimum. Judge completeness against acceptance criteria and required proof: stop at verified completion, continue while requirements remain, and revise the estimate rather than skipping checks. |
| I still have time left, so I can improve unrelated code. | Duration does not expand scope or authority. Record unrelated findings without implementing them. |
| A hard limit is approaching, so I should declare a partial result complete. | Preserve evidence and continuation state. At the enforced limit report capped or timed out, never verified completion unless all required proof exists. |
| This model is stronger, so the guard is redundant. | Protect invariants; test any adaptive removal on the failure the mechanism addressed. |
| More sub-agents must improve quality. | Delegate for a real constraint or measured benefit, not role names or habit. |
| I'll compute the expected value with the same helper. | Take expected values from a source independent of the code under test; a recomputed value passes by construction. |
| I'll snapshot the current output as the expected result. | Check the captured value against the spec or a worked example first; unchecked output is not an oracle. |
| This is just wiring, so it needs no proof. | Record the no-oracle classification and the alternative proof that exercises the wiring. |
| I'll write all the tests first, then the code. | Work one behaviour at a time: one failing test, the code it needs, green, then the next. |
| This seam is easier to test at. | Test only at agreed seams; escalate a missing seam as a strategy amendment. |
