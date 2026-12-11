# CEO, unified lifecycle and calibrated decision authority: implementation direction

Status: direction agreed 2026-12-11 (D-001 to D-016); phases 1–4 implemented in SoloFactory 0.12.0, dual shadow prediction (D-016) in 0.13.0, not yet exercised on DeltaPad (§14, §15). Inputs: `vision.md` (original intent), `decisions.md` (why), and an audit of SoloFactory 0.11.0 on `main` (`c027e07`). Nothing here is implemented yet. Illustrative numbers stay illustrative; every threshold is a measured value the human approves later.

**Acceptance criterion:** the human interacts with SoloFactory primarily as a product owner and user (D-002). Everything below is judged by whether it removes engineering-process work from the human without weakening an invariant.

## 1. The human's experience, end to end (DeltaPad)

1. `/solo:setup` once. It writes the routing block, the settings and the tracker, as today, plus the CEO routing (§3).
2. The human writes in plain language: "here is `docs/vision.md`", "I want handwriting recognition", "erasing a stroke on iPad leaves a ghost". No skill names.
3. **Discovery** (§4). The CEO starts the Product Manager, which reads the vision, starts researchers in parallel, and challenges the vision with sources. The human reads findings and discusses them. Formal decisions arrive as neutral packets. The output is `refined-vision.md` for the human to approve, plus decision records.
4. **Refinement** runs in parallel batches, just ahead of capacity. The Product Manager starts Product Analysts and QA Leads; their questions reach you through the CEO. Questions are neutral packets; approvals are still one `solo approve` command each.
5. **"Several capabilities are ready to build. Start?"** This is the existing mission approval (D-008). From then on the CTO dispatches every item that becomes ready, without asking again.
6. Refinement (under the Product Manager) and execution (under the CTO) run at the same time in separate branches of the tree. Your session stays a thin conversation with the CEO.
7. The human uses DeltaPad, reports bugs, asks for changes. The CEO routes each one: a defect to the CTO's queue, new intent to refinement, a change to approved intent to an amendment (§7).
8. Acceptance stays human and per feature (`/accept` packet, neutral).

What the human never does: name a role, choose a skill, sequence handoffs, relay an approval ID, run a command other than `solo approve`, read code.

## 2. What stays exactly as it is

Evidence and `solo-check record`; independent expected results; required review independence; revision-bound PFS, strategy, mission and contracts; the approval ledger and its three-layer trust boundary (`playbook/contract.md:40-57`); the CTO's operation log, dispatch, supervision, worktrees and budgets; the Tech Lead build rules; the worker rules; friction resolved at source; the Platform Engineer's evidence-based adaptation; human acceptance with `merge`/`ship` coverage. Revocation of CEO authority (§8) touches none of these.

## 3. The organization as a hierarchical swarm (D-014)

The CEO is the thin root you talk to. Managers break work down and start agents for the pieces. Authority only narrows going down; reports and decisions go up. Each agent holds only its own piece, so no context has to hold the whole product.

**The fixed tree.** Only managers spawn. It is three levels below the main session, which is exactly Claude Code's default nesting limit, so no setting changes:

```text
depth 0  CEO (your main session; the only agent that talks to you)
depth 1  ├─ CTO ................................. manager
depth 2  │  ├─ Tech Lead per backlog item ......... manager
depth 3  │  │  └─ Developer, Reviewer, QA Engineer  leaf
depth 2  │  └─ independent review assignment ..... leaf
depth 1  ├─ Product Manager ..................... manager
depth 2  │  ├─ Product Analyst per feature batch .. leaf
depth 2  │  ├─ QA Lead per feature batch .......... leaf
depth 2  │  └─ researcher ......................... leaf
depth 1  └─ researcher .......................... leaf
```

- Today the CTO is the main session and the tree reaches two levels below it. Here the CTO becomes a depth-1 agent and reports to the CEO, not to you.
- A Product Analyst or QA Lead that needs research asks its Product Manager.
- The fixed table of who may start whom lives in runtime code, as an invariant. A deeper tree later means editing that table and raising `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` together.

**Enforcement is deterministic.** A `PreToolUse` hook on the `Agent` tool checks the caller's `agent_type` (none = the main session = CEO) against the table, and refuses any other spawn. The same hook already refuses `ceo` inside subagents (S2).

Each role ships as a plugin agent definition (`agents/cto.md`, `agents/product-manager.md`, …) that preloads its role skill. Preloading requires the skill to be model-invocable, so the user-only flag is lifted from the role skills. A `PreToolUse` hook on `Skill` then admits a role skill only from the main session or the matching `agent_type`. Explicit `/solo:cto` and the others keep working.

**Talking to you.** Only the main session can show the question picker, and the hook captures your answer there (S1). Deeper agents never talk to you:
1. An agent writes its question as a packet file (`.agent-dev/decisions/D-n.md`), states it is waiting on it, and stops.
2. The packet travels up in reports to the CEO, which presents it.
3. The answer goes back down by resuming the agent that asked, with its own context intact.

Exploratory discussion works the same way, through the CEO. The cost is relay instead of direct conversation.

**Supervision.** Each manager supervises its children by evidence, as the CTO does today: worktrees, commits, check records, validation, never summaries. The CTO's operation log, dispatch, budgets and release rules are unchanged; only its parent changes. The CEO supervises the CTO and Product Manager by the same records (`operation status`, the lifecycle report) and never waits on them.

**Capacity.** The mission's approved `concurrency` and `cost_limit` cover the whole tree, not only Tech Leads. Runtime counts every open agent against them, and Claude Code's own concurrent-agent limit is a host constraint to record.

**Routing.** These are deterministic where the host allows it:
- Claude Code: a plugin `UserPromptSubmit` hook adds context such as "SoloFactory project: handle this through the `ceo` skill" in SoloFactory projects.
- Other hosts: `setup` adds a `### Routing` line to the `## Agent skills` block in `CLAUDE.md`/`AGENTS.md`. Instruction-only there; say so.

**Lifecycle backbone.** The CEO should not improvise what comes next. `operation status` already derives the human's decisions, but as command strings (`runtime/solo-lib.mjs:2271,2273` emit `/product-analyst …`, `/accept …`). Generalize it into a `solo-check lifecycle` report (an extension of `operationStatus`, not a parallel model). It returns the next actions with their owning manager:
- vision missing or unapproved;
- discovery questions open;
- mission unapproved while a frontier exists;
- refinement and strategy batches;
- dispatch;
- acceptance;
- open decision packets.

The CEO starts or resumes the owning manager for each. It decides only routing, batching and order, which is the scheduling authority the contract already grants (`playbook/contract.md:25`).

**Host behaviour measured (spikes S4–S7, 2026-12-11, Claude Code 2.1.332, headless, one run each; hook logs confirm):**
- **Depth 3 works.** CTO → Tech Lead → worker ran; the worker's file was written.
- **S6 passed.** `PreToolUse` on `Agent` carries the caller's `agent_id`/`agent_type` (none for the root) and the requested `subagent_type`. The spawn table can be enforced.
- **S4: background children do not report to a manager agent.** A manager that starts background children and waits ends its turn and returns to its parent. Every child's completion notification goes to the **root session**, not to the manager that started it.
- **S4b: foreground waves work.** Several foreground `Agent` calls in one message run in parallel: two 20 s Tech Leads finished together after about 25 s. The manager receives every result when the wave completes.
- **Resume works.** `SendMessage` to a finished agent resumes it with its context intact ("APPLE"). A message to a manager that already finished also resumes the manager: a child can wake its parent.
- **S5: no timers below the root.** `ScheduleWakeup` is not available to agents. `CronCreate` is, but it is session-level. Stall timers belong to the root.
- **S7 passed.** An answer reaches a depth-2 agent either directly from the root or relayed through its manager, with context intact. A relayed message carries no authority by itself, so answers cite the hook-recorded outcome ID (D-010) and the receiving agent checks it in `outcomes.jsonl`.

**How managers supervise (D-015, hybrid):**
- **CTO: background Tech Leads, routed by the root.** A hook records parent and child at every spawn (S6 shows the caller and the requested type). When a completion notification reaches the root (S4), the root resumes the CTO with one line, `child W-n stopped: <SOLO-REPORT line>`. The CTO then judges by evidence exactly as today. The root's `/loop` heartbeat replaces the CTO's `stall_minutes` timer (S5): each tick resumes the CTO for a status turn. The root forwards; it never judges.
- **Product Manager and Tech Leads: foreground waves (S4b).** Each starts a parallel wave, receives every result, judges it, and starts the next. Refinement batches and slice rounds already have this shape. A child that needs a human answer ends its turn with its packet ID, and the answer resumes it (S7).
- **Deferred: the CTO as its own top-level session** (Option D, spike S8 not run).

## 4. Discovery and persistent product records

**Ownership (D-007).** The Product Manager's mission becomes "vision → refined vision → mission → backlog". Discovery covers: purpose and users, the capability landscape and its dependencies, architectural implications, feasibility, contradictions, unknown unknowns and opportunities. The CEO starts `researcher` agents, read-only with web access, for alternatives and sources, and for feasibility spikes that read the codebase. No new role.

**Records, without duplication:**

| Record | Holds | Writer | Authority |
|---|---|---|---|
| `vision.md` (where the human put it; DeltaPad: `docs/vision.md`, recorded as `Vision:` in the refined vision) | Original intent, never edited by agents | Human | Source of intent |
| `.agent-dev/refined-vision.md` (new template) | What was decided: purpose, users, capability landscape, constraints, non-goals, open questions | PM | Revision-bound; new approval kind `vision`; non-delegable |
| `.agent-dev/decisions/D-NNNN.md` (new template) | Why: exploration (research, sources, challenges, rejected proposals), the neutral packet, exposure, category, outcome, rationale | The role that frames it | Data, not authority |
| `.agent-dev/mission.md` | One operation's scope and envelope. `## Intent` cites the refined-vision revision instead of restating it | PM | Unchanged (`mission`) |
| ADRs, glossary | Unchanged. An ADR cites the D-record that produced it instead of repeating the debate | PA | Unchanged |
| `decision` issues | Unchanged: a decision deliberately **deferred** in the tracker. When settled, it cites its D-record | Unchanged | Unchanged (`decision` approval) |

The decision log is the set of D-records. No second log. The refined vision states outcomes; D-records hold the reasoning.

## 5. Exploration vs formal decisions (D-001)

The contract replaces "each question with a concrete recommendation" with two modes:

- **Exploration** (discovery, challenges, design discussion): agents propose, challenge, recommend and cite sources freely. It is recorded in the D-record's exploration section.
- **Formal decision**: a neutral packet, meaning the question, options (each with evidence, risks, trade-offs and consequences in the same structure), and what each option commits the product to. No recommendation, no ordering cue such as "(Recommended)", no prediction. The packet is written to the D-record and hashed before anything else happens (§6).

**Exposure** is recorded per decision: `neutral` or `assisted`.
- It is `assisted` when the exploration section contains a proposal for that specific choice, or the human asked for a recommendation. This is conservative: when in doubt, mark it assisted.
- Asking is always available: every packet offers "I'd like a recommendation first". Choosing it marks the decision assisted, and the presenting role then recommends.
- Assisted decisions are kept and used as prediction context, but excluded from calibration and eligibility.

Contradictions this resolves: `product-analyst` lines 35, 45 and 56; `product-manager` lines 22, 35 and 58; `accept` lines 34-35; Tech Lead and CTO escalations. Workers still recommend **to their delegator**. When an escalation reaches the human, the CEO re-presents it as a neutral packet, and the worker's recommendation goes in the exploration section, so the decision is assisted if the human sees it.

**Not prediction-eligible:** `setup` configuration, access requests, and anything non-delegable (§8). These keep their recommendations, so the human gets advice where calibration doesn't apply.

## 6. Prediction and ground truth

*Superseded in part by D-016 (§15): predictions now come from runtime-invoked shadow predictors given a frozen payload, not from a `predictor` agent. The ground-truth and ordering rules below still hold.*

**Order is the impartiality mechanism: present-then-predict.**

1. The presenting role writes the packet. `solo-check decision open D-n` records the packet hash, category and exposure.
2. The CEO starts the plugin agent `solo:predictor` (fresh context, pinned `model`, tools Read and Bash). A hook keyed on `agent_type` refuses every command except `solo-check decision predict` (S3). It reads the packet and resolved history only. It records a probability for every option, plus its model ID, and returns only "recorded".
3. The session presents exactly the hashed packet. A `PreToolUse` hook on `AskUserQuestion` checks the hash and refuses a recommendation marker.
4. The outcome is captured (below) and the prediction is revealed and scored.

The presentation is fixed before any prediction exists, so the prediction cannot shape it. The presenter never learns the prediction:
- A hook denies the Read tool on the unresolved-predictions store from the main session.
- `solo-check` reports only resolved predictions.
- A Bash `cat` remains possible. As with the ledger, this guards against mistakes, not a determined agent, and the trust-boundary section says so.

**Ordering proof.** `predictions.jsonl` is append-only, guarded like `approval-uses.jsonl` (the hook restores any non-append change). Each outcome record stores the hash of the predictions file at the moment the outcome is captured. A prediction counts only if it is inside that prefix, so a prediction written after the answer can never count. Only the first prediction per packet counts.

**Ground truth channels (D-010).** Only runtime-captured answers count:
- Ledger approvals. Approved at the packet's revision = yes; a different revision approved later = "not as presented". Already tamper-guarded.
- Hook-captured structured answers: the human's choice in `AskUserQuestion`, written by the hook to a protected `outcomes.jsonl`. S1 confirmed that `PostToolUse` receives the answers; the transcript is the fallback.
- Agent-transcribed conversational answers are prediction context only; they never count.

**Calibration report** (`solo-check calibration`, per category and overall, neutral decisions only). It reports:
- n, accuracy, Brier score, log loss, and reliability bins (expected calibration error);
- a risk–coverage curve (precision among predictions at or above each confidence cut-off);
- a Clopper–Pearson lower bound on that precision;
- skill over a base-rate predictor that always picks the human's historically most frequent answer for the category, since "always approve" may already score 95%.

Raw verbal confidence is recalibrated on the history before any threshold uses it (D-009). The report states what it cannot show; for example, 200/200 bounds accuracy at about 98.5%, not 99.99%.

## 7. Change during development

New intent that touches approved or in-flight work becomes an amendment through the existing roles. Three small mechanical additions make the cascade deterministic instead of remembered:

- **`solo-check impact --feature F-n | --contract C-n`** lists the affected items from the backlog's typed edges, contracts and consumers, the feature map, VFS claims and open assignments.
- **Assignments record the approved PFS, strategy and contract revisions they were assigned at.** `operation status` marks an assignment `invalidated` when any of those is no longer the approved revision. The CTO releases it as `cancelled` with reason `superseded by D-n`. The worktree, branch and counters are kept, as on any release.
- **Suspension needs no new authority.** An item whose spec is back in draft is no longer `ready` (status is derived), so it stops being dispatched by itself, and unaffected items keep running. The backlog `hold` field stays the human's explicit parking decision.

The CEO then hands off to the PA, QA Lead or PM for the amendment. Approval goes through the normal ledger, the item becomes ready again, and the CTO dispatches it. There is no shortcut, and no step the human has to sequence.

## 8. Delegated authority, trust and revocation

**Three kinds of authority, kept distinct (contract "Authority and approvals" rewritten):**

| | Record | Writer |
|---|---|---|
| Direct human approval | `approvals.jsonl` | Human (`solo approve`), unchanged |
| Standing delegation | `approvals.jsonl`, new kind `delegation`, revision-bound to `.agent-dev/delegation.yaml` (categories, thresholds, audit rate) | Human |
| CEO decision under delegation | `.agent-dev/delegated-decisions.jsonl`, IDs `DD-…`, guarded like the ledger | Trusted runtime only |

A CEO decision is the sealed prediction's top option, executed by runtime; the presenter never chooses.
1. `solo-check decision decide D-n` is intercepted by the `PreToolUse` hook, which runs outside the sandbox, like a gated interop invocation.
2. The hook checks eligibility and appends the record itself:
   - a usable `delegation` approval;
   - no revocation since it was granted;
   - a category that is delegable and inside the delegation;
   - a sealed prediction at or above the recalibrated cut-off;
   - calibration and trust thresholds met.
3. A record that needs approval may cite `DD-…` wherever the delegation's category allows. `validate` labels the result `delegated`, never `approved by <human>`.

Without the plugin's hooks (other hosts), delegation is unavailable: it fails closed.

**Non-delegable, in runtime code as an invariant.** `delegation.yaml` can only add to this list:
- the vision;
- the mission and envelope (agent authority, budgets, concurrency);
- `interop-permission`, sandbox and settings changes (security boundaries);
- any strategy change that removes a check, lowers a proof mode or weakens independence (detected by diff against the approved revision);
- `delegation` itself and the calibration policy;
- `acceptance`, including `merge` and `ship`;
- production deployment;
- irreversible destructive operations;
- any packet the CEO cannot place in a category with certainty.

Categories are classified by the presenting role and checked by the hook against the record kind. A human who sees a misclassification can reverse it.

**First delegable scope (D-012):** routine PM, PA and QA Lead refinement questions only. Every approval, including PFS, strategy, contract and mission, stays a direct human approval, so `DD-…` citations in approval headers are a later extension, not phase 3. Non-semantic re-approvals (three of DeltaPad's six) are the obvious next candidate once data supports it.

**Trust.** Trust is separate from calibration. Calibration asks whether the CEO predicts the human; trust asks whether the factory is reliable. An illustrative, explainable form: a Beta posterior where each verified good outcome adds 1 to α and each failure adds a severity weight to β. At α = 196, β = 4 (98%), a critical failure weighted about 450 drops trust to 30% (196 / 653). That reproduces the vision's example, and history is never discarded. Weights and floor are measured values the human approves.

| Signal | Effect |
|---|---|
| Feature request, clarification, change of intent, vision change | None. Product ownership (D-003) |
| Delegated decision upheld under blind audit | Positive |
| Defect reported by the human | Negative, by severity |
| Corrective human code change (§9) | Strongly negative, by severity |
| Accepted feature later reopened, reverted merge, regression found after acceptance | Negative, by severity |
| Rejected acceptance or failed judgment check | Negative |
| Reversal of a delegated decision | Full revocation |

Every role's failures count against the CEO (organizational accountability). Root-cause attribution is recorded for the Platform Engineer and changes no trust weight.

**Revocation.** Revocation is complete and simple:
- **Triggers:** a human `reversal` record (new ledger kind, target `DD-…`), or trust below the delegation's floor. Both are computed by `evaluateApproval`, so every `delegation` approval becomes unusable at once.
- **Effect:** the CEO asks the human again, and keeps predicting.
- **Never changed by revocation:** CTO autonomy, review cadence, strategies, gates and running work.
- **Re-granting** is a new `delegation` approval.

**Monitoring under delegation (D-011):** blind audit sampling. A random fraction of delegation-eligible decisions still reaches the human as a neutral packet. The runtime draws the sample, not the CEO. A disagreement counts as a reversal, so it revokes in full. The rate is set in `delegation.yaml` and approved with the delegation.

## 9. Human involvement and Git provenance

**Friction events:** `playbook/contract.md:96-103` and `HUMAN_EVENT_TYPES` gain three ownership-aware types. The existing three stay.
- `human-intent`: a feature request, clarification or vision change. Never counted as an intervention.
- `human-defect-report`: the human found a defect. A reliability signal, with severity.
- `human-code-change`: a human commit to product paths, with `voluntary`, `corrective` or `unclassified`.

`human-decision` stays for formal decisions; `human-avoidable` and `human-mechanical` stay as engineering interventions.

**Metrics:** `solo-check metrics` separates **product-ownership time** (intent and decisions) from **engineering intervention** (avoidable, mechanical, corrective code changes, defect reports). The success measures in `playbook/operation.md:13` ("Human effort falls") and the Platform Engineer's targets refer to engineering intervention only, so a human who requests many features is never scored as friction.

**Git provenance:**
- A `PostToolUse` hook on Bash records every commit an agent creates. It records the SHA, session, `agent_id` and role into `.agent-dev/agent-commits.jsonl`, in the main session and in worktrees. This is append-only, and the hook guards it.
- `solo-check provenance` classifies commits on product paths. A commit absent from the log is human or external.
- Absent trailers are never evidence (D-003). This fits the human's no-AI-attribution rule.
- `voluntary` vs `corrective` is inferred conservatively: a change to files covered by an open defect, or soon after a defect report, is `corrective`; otherwise `unclassified`. The human may tag a commit `Solo-Intent: experiment` or `Solo-Intent: correction`. That is optional, and they are never asked.

## 10. Contract, playbook, skill and runtime changes

| Where | Today | Change |
|---|---|---|
| `contract.md:27` | Approval is not inferred from an agent's confidence | Keep. Add: a CEO decision is not an approval; it is runtime-checked use of a human `delegation` approval, and confidence is necessary, never sufficient |
| `contract.md:29-38` | Approval lifecycle: human grants only | Add the `delegation`, `reversal` and `vision` kinds, the delegated-decisions record, and citation rules |
| `contract.md:13-21` | Sources of truth | Add vision, refined vision, D-records, predictions, outcomes and delegation, by the §4 table |
| `contract.md:25,66` | Ask with recommendations | Exploration vs formal decision (§5) |
| `contract.md:96-103` | Friction types | §9 types; ownership vs intervention |
| `organization.md:7` | "Only the human grants approvals" | Only the human grants approvals **and delegations**; the CEO exercises delegations only through runtime |
| `organization.md` roles table, Started by and Reports to | "The human" for PM, PA, QA Lead, CTO | CEO for CTO and PM; PM for PA, QA Lead and researchers; explicit `/solo:*` by the human still works |
| `organization.md:50-51` | Only the CTO and Tech Leads start agents; at most human → CTO → Tech Lead → worker | Managers (CEO, CTO, PM, Tech Lead) start agents; the fixed tree in §3, enforced by a hook on `Agent` |
| `operation.md:13,57` | Human effort; decision batches with commands | Engineering intervention only; decisions as packets routed by the CEO |
| `product-manager` | Mission and backlog, recommends | Manager role: discovery and refined vision; starts PAs, QA Leads and researchers; neutral packets |
| `product-analyst`, `qa-lead` | Recommend each answer | Neutral packets; exploration recorded in D-records |
| `accept` | Recommendation on coverage | Neutral packet (acceptance stays human) |
| `tech-lead:49`, `cto` | "Tell the human `/accept`", command strings | CTO reports to the CEO; the lifecycle report routes |
| `setup` | Routing block | Add `### Routing`; plugin hooks register routing |
| New: `skills/ceo`; plugin `agents/` for CTO, PM, PA, QA Lead, Tech Lead, Developer, Reviewer, QA Engineer, predictor and researcher | — | Each preloads its role skill. `sync.mjs` drops the user-only flag from role skills and registers `ceo`; the `Skill` hook admits a role skill only from its own `agent_type` or the main session |
| `solo-lib.mjs` | `APPROVAL_KINDS` | Add `vision`, `delegation`, `reversal`. Add lifecycle, impact, decision open/predict/decide/outcome, calibration, trust and provenance. Add assignment revisions and `invalidated` |
| `solo-hook.mjs` | Ledger guard, interop gate | Guard `predictions`, `outcomes`, `delegated-decisions` and `agent-commits` as append-only. Gate `decision decide`. Hook `AskUserQuestion` (hash, outcome capture), `Skill` (refuse `ceo` in subagents), `UserPromptSubmit` (routing), Bash commits |
| `templates/` | — | `refined-vision.md`, `decision-record.md`, `delegation.yaml` |
| `tests/solo.test.mjs` | — | Every deterministic rule above gets a test, including ordering proofs, revocation and the non-delegable diff |

## 11. Remaining contradictions and unknowns

1. **Most discovery decisions will be assisted** (D-001). Discovery calibration data will be thin by design; refinement provides most neutral data.
2. **Decision volume.** DeltaPad recorded six ledger approvals in two days. Ledger-only ground truth will take months to reach a few hundred per category. With runtime-captured ground truth (D-010), the pace depends on how many refinement questions go through `AskUserQuestion` (S1 passed), and so on routing refinement questions through it by default.
3. **Privacy (D-013).** Decision history is git-ignored by default and committed by project setting; DeltaPad publishes it. Stores are read from the main project root, like the ledger. Local mode loses them with the checkout.
4. **Selection bias after delegation.** Addressed by blind audit sampling (D-011). The audit rate trades the human's attention against measurement power, so it needs measuring.
5. **Drift.** The human's preferences change. Calibration needs a recency view as well as all-history. This is a reporting choice, not a reset.
6. **Optional stopping.** Re-checking eligibility after every decision inflates false confidence. Evaluate at proposal time with a conservative bound, or adopt anytime-valid bounds later.
7. **Non-Claude hosts.** Routing, sealing, outcome capture, delegation and provenance are hook-based. Elsewhere: instruction-only routing, no delegation, predictions labelled unverified.
8. **Session length.** One session holds the CEO, product roles and CTO. It relies on the records being resumable, which the CTO design already assumes, and on compaction. Measure it on DeltaPad before considering a split.

**Spikes (run 2026-12-11, Claude Code 2.1.332, throwaway project; results confirmed in the hook logs):**
- **S1 passed.** An interactive `AskUserQuestion` answered by the human gave `PostToolUse` `tool_response.answers = {"<question>": "Whole stroke vanishes"}`; `PreToolUse` sees no answers. The transcript also stores the answers as structured data (`toolUseResult.answers`), a usable fallback. `AskUserQuestion` does not exist in headless (`claude -p`) sessions, so outcome capture is interactive-only.
- **S2 passed.** `PreToolUse` fires for `Skill`. Main-session calls carry no `agent_id`. A worker's call carried `agent_id` and `agent_type: general-purpose`, and a hook exiting 2 refused it; the worker saw the message and did not retry.
- **S3: hook needed.** An agent definition's `tools: Read, Bash(solo-check decision predict:*)` removes tools it omits (Write was unavailable), but it does **not** narrow Bash: `ls` and `touch` ran. A `PreToolUse` hook keyed on `agent_type: predictor` that refuses every other command blocked both, and let the prediction command through. The predictor's restriction is therefore a hook rule, not agent metadata.

## 12. Delivery order

Each phase is usable on DeltaPad on its own.

1. **Unified entry and baseline.** The CEO skill, routing, the lifecycle report, the manager tree and its spawn hook, discovery records, the §9 friction types and Git provenance. DeltaPad starts here and produces the baseline: engineering interventions per accepted feature, and corrective human commits.
2. **Neutral decisions and prediction.** D-records, the packet hash, the predictor, ordering proofs, outcome capture and the calibration report. Observation only: no authority changes.
3. **Delegation.** `delegation.yaml`, the `delegation`/`reversal` kinds, the hook-gated `decide`, the non-delegable invariants, trust and revocation.
4. **Change cascade.** `impact`, assignment revisions and `invalidated`. Could come before phase 3 if DeltaPad hits mid-build changes early.

Release as SoloFactory 0.12 (phase 1), 0.13 (phase 2), and so on.

## 13. Decisions

Settled by the human: D-001 to D-004 and D-007 to D-016 (`decisions.md`). D-005 and D-006 are superseded by D-014.

Deliberately left for later, all measured values approved with a future `delegation`:
- calibration cut-offs, minimum sample and lower-bound level;
- trust weights and floor;
- audit rate;
- severity rubric. Proposal: agents assign severity from a rubric (security, data loss and access loss are critical), the human can override, and a defect the human reports is never rated below the rubric.

## 14. Implementation status (SoloFactory 0.12.0)

All four phases are implemented. The new runtime module is `runtime/solo-ceo.mjs`.

| Phase | What exists |
|---|---|
| 1. Entry and baseline | The `ceo` skill. Plugin agents for every role in the tree, plus the predictor and researcher. The spawn table and the hook gate on `Agent`, and the role-skill gate on `Skill`. The `swarm` registry and `solo swarm` for routing completions. `UserPromptSubmit` routing and the `setup` routing block. `solo lifecycle`. The refined vision with the `vision` approval kind, and the decision-record template. Friction types `human-intent`, `human-defect-report`, `human-correction` and `human-experiment`, with `severity`. Ownership is reported apart from intervention in `solo metrics`. Agent-commit provenance and `solo provenance`. |
| 2. Neutral decisions and prediction | `solo decision open` (neutrality and completeness lint; packet hash, logged append-only). `solo decision predict` (the predictor only; prints `recorded`). The hook refuses any `AskUserQuestion` presentation of a packet that differs from what was logged, and captures the answer. Prediction stamps prove ordering. `Need a recommendation` marks the decision assisted. Approval decisions resolve from the ledger. `solo calibration` reports accuracy, Brier score, log loss, ECE, uniform-baseline skill, coverage and Clopper–Pearson bounds, and excluded counts. Predictions are sealed from the file tools, and the predictor's final message is limited to `recorded <ID>`. |
| 3. Delegation | `.agent-dev/delegation.yaml` and the `delegation` and `reversal` approval kinds. `solo decision decide` is admitted only by the hook: a delegable kind, a delegated category, a neutral packet, the cutoff, minimum count, precision lower bound and skill, and an unrevoked delegation. Blind audit draws are made by the runtime. Trust is a Beta posterior weighted by severity, with a correction factor. Revocation is total on a reversal, an audit disagreement or trust below the floor. `solo delegation` reports it all. |
| 4. Change cascade | Assignments record approved revisions; `invalidated` appears in `operation status`. `solo impact`. |

**Protection.** The hook journals every record it writes, so a concurrent Bash command can never cause it to revert the hook's own entries, and restores any other change. The new hook-written logs are in the sandbox write-deny list.

**Verified:**
- 133 automated tests pass. The CEO behaviour is covered in `tests/ceo.test.mjs`, and the cascade test is in `tests/solo.test.mjs`.
- `scripts/sync.mjs --check` passes.
- A live smoke test with Claude Code 2.1.332 and `--plugin-dir` (headless) showed:
  - the routing context reaches the main session;
  - plugin agents appear as `solo:<role>` and preload their role skill (with `skills: [cto]`);
  - the spawn gate refused a CTO starting a general-purpose agent;
  - the swarm log recorded each agent with its parent.

**Not yet verified:**
- The full interactive loop on a real project: discovery waves, packets answered through the picker, the CEO forwarding Tech Lead completions to a background CTO, and the `/loop` heartbeat.
- Behaviour across long sessions.
- That the CEO actually follows the skill under real load, rather than doing managers' work itself.

These are the questions for the DeltaPad evaluation.

**Known limits, stated honestly:**
- The predictions seal stops the file tools, not a shell `cat`.
- Pairing an agent with its parent is by type and order. It is unambiguous for every edge in the tree except researchers started concurrently by the CEO and the Product Manager.
- Delegation and outcome capture need the plugin's hooks, and fail closed elsewhere.
- Corrective/voluntary classification without a trailer is a heuristic: "suspected corrective" near a defect.


## 15. Independent dual-model prediction (D-016, SoloFactory 0.13.0)

**Flow for one decision** (DeltaPad: "what happens to the rest of a stroke when you erase across it?"):

1. *(Since 0.14.0, D-017: the record also has a human-facing `## Proposal`, which the predictors receive too, and Context is optional free text with verified excerpts.)* The Product Analyst writes D-0007 with its packet and a `## Context`: DeltaPad is a handwriting notebook; every erase can be undone; the human once said "it should feel like paper", quoted under Evidence; the eraser section of the PFS, quoted under Excerpts. `Evaluation: preference-application`.
2. `solo decision open D-0007` checks the excerpt against the PFS file, adds the refined vision and the human's earlier eraser decisions with their rationale, and freezes the payload as `payloads/<sha256>.json`.
3. The CEO runs `solo decision predict D-0007`. The hook sends the same bytes to the CEO model (a fresh `claude -p` with no tools, in an empty directory) and to the external model's endpoint. Both records land in separate sealed logs. The CEO sees only `ceo: recorded`, `external: timeout`.
4. The hook now lets the CEO present the packet. The human picks "Split into two pieces"; the hook records it.
5. `solo calibration` scores each predictor in its own cohort, and the pair on matched decisions. Here the external model's timeout is counted as missing, not dropped.

**Evaluation report:** per predictor and cohort: accuracy by category and evaluation class; Brier score, log loss and skill where a full distribution exists; ECE, reliability, precision, coverage and Clopper–Pearson bounds for the selected option's probability and for reported confidence separately; false approval and rejection rates; latency, cost and token telemetry; availability per payload. Matched comparison: agreement rate, accuracy when the two agree, and who was right when they disagree. Excluded decisions (assisted, revised) and missing predictions (unpredicted, failed, late, rewritten) are counted.

**Verified:** 138 automated tests, including identical request bytes for both predictors, the CEO model's isolation flags and empty working directory, no prediction or evaluation fields in any payload, exclusion of the decision's revision chain from its history, refusal to predict after an answer (including a ledger approval recorded first), the presentation gate, sealing, forged-record restoration, and the comparative metrics. A live run with Claude Code 2.1.332 dispatched a real `claude -p` prediction through the hook: about 2.8 s and about $0.01, with probability and confidence recorded separately.

**Not yet verified:** a real external model; the full interactive loop in a live CEO session; the hook's 330 s timeout under a slow predictor in Claude Code itself.
