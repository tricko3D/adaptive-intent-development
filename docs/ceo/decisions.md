# CEO refinement: decision log

Why the direction in `direction.md` is what it is. One entry per decision: what was asked or found, the alternatives, who decided, and the reasoning. `Decided by: human` entries quote or paraphrase the human; `Proposed` entries are the refinement's own choices, open to challenge until the human confirms the direction.

## D-001 Neutral packets for prediction-eligible decisions

- **Status:** decided. **Decided by:** human, 2026-12-11.
- **Question:** The contract requires every question to the human to carry a concrete recommendation (`skills/product-analyst/SKILL.md:35,45`, `skills/product-manager/SKILL.md:35`, `skills/accept/SKILL.md:34-35`). A predictor can then score well by predicting "the human takes the recommendation", which measures deference, not judgment.
- **Alternatives considered:** keep recommendations and score against a follow-the-recommendation baseline; neutral packets; randomly withhold recommendations.
- **Decision (human):** "I want neutral decision packets for all prediction-eligible decisions." Discovery stays exploratory: agents challenge, research and propose. Formal decisions that feed calibration are presented with options, evidence, risks, trade-offs and consequences, without a recommendation or the CEO's prediction. A decision where the human already saw a recommendation for that specific choice, or asked for one before deciding, is **assisted**: kept for contextual learning, excluded from independent calibration.
- **Reason (human):** "The objective is to measure how accurately the CEO understands my judgment, not how accurately it predicts my willingness to follow an agent's recommendation."
- **Consequence noted in refinement:** discovery decisions will mostly be assisted, because discovery proposes alternatives by design. Independent calibration data will come mainly from refinement questions, where packets can be neutral from the start.

## D-002 Reconcile the contract instead of layering CEO rules on top

- **Status:** decided. **Decided by:** human, 2026-12-11.
- **Decision:** Audit the contract, organization and operation playbooks, the affected skills and the runtime against the CEO vision. Resolve these seven contradictions in place: human-only approvals, manual orchestration, mandatory recommendations, sources of truth, human involvement metrics, trust and revocation, and decision accountability. Preserve evidence-based verification, independent expected results and review independence, revision-bound intent, bounded execution authority, persistent knowledge, human-controlled final acceptance, friction resolved at source, and evidence-based adaptation. Reuse before adding.
- **Acceptance criterion (human):** "whether I can interact with SoloFactory primarily as a product owner and user, rather than as an engineer managing its internal development process."

## D-003 Product ownership is not a negative signal

- **Status:** decided. **Decided by:** human, 2026-12-11.
- **Decision:** Feature requests and normal product evolution never reduce trust. A defect report is a negative reliability signal. The human having to inspect or modify product code is a substantially greater failure of engineering autonomy. Git history is an evaluation signal, but a missing co-author trailer is not proof of human intervention. Voluntary experimentation is distinguished from necessary corrective work.
- **Finding in refinement:** trailers cannot carry this signal in practice. The human's global instructions tell agents not to add AI attribution. DeltaPad's three most recent commits (`462f87e`, `224211d`, `b0b7b0b`) are agent record maintenance with no trailer, while earlier agent commits have one. Provenance therefore has to come from runtime-recorded agent commits (`direction.md`, Human involvement).

## D-004 DeltaPad is the evaluation project

- **Status:** decided. **Decided by:** human, 2026-12-11.
- **Decision:** The human provides DeltaPad's `vision.md` (today `docs/vision.md` in DeltaPad) and the factory builds as much of the product as it can. The human mostly uses DeltaPad, requests features, clarifies intent and reports bugs.

## D-005 The CEO is a role of the human-facing session, not a supervisor agent

- **Status:** superseded by D-014 (human, 2026-12-11): one session holding every role would accumulate the whole product's work in one context.
- **Finding:** Claude Code nests subagents at most three layers below the main conversation by default. Today the CTO is the main session, with Tech Leads one layer and Developers two layers below it. A CEO that started the CTO as a subagent would use all three layers with no headroom. A subagent CTO also cannot address the human, and the CEO waiting on it would be the persistent supervisor above the CTO that the vision rules out.
- **Proposal:** The main session holds the CEO role. It takes the PM, PA and QA Lead roles in place when their work needs the human, and the CTO role when an operation runs. Worker delegation is unchanged. A role handoff in the same session is not delegation.

## D-006 Keep role skills user-only; the CEO adopts roles by reading them

- **Status:** superseded by D-014. Reading a role file costs the same context as invoking the skill; the concern was where the work runs, not how instructions load.
- **Finding:** `disable-model-invocation: true`, enforced for PM, PA, QA Lead, CTO, accept, setup, platform-engineer and audit-harness by `scripts/sync.mjs:23-40`, blocks the Skill tool and subagent preloading (Claude Code skills and subagents docs). A CEO cannot invoke those skills as they are configured today.
- **Alternatives:** drop the flag from every role skill, so the model may auto-invoke any of them, subagents included; or keep it, make only `ceo` model-invocable, and have the CEO adopt a role by reading the sibling `SKILL.md`.
- **Proposal:** the second. It keeps today's protection against unrequested work, works on hosts without a Skill tool, and adds one model-invocable skill. A hook refuses the `ceo` skill inside subagents.

## D-007 Product-wide discovery belongs to the Product Manager

- **Status:** decided. **Decided by:** human, 2026-12-11 (accepted as proposed).
- **Alternatives:** a new Product Strategist role; or extend the Product Manager, which already owns the mission draft and product-level decomposition.
- **Proposal:** extend the Product Manager, so no new role is needed. Under D-014 the Product Manager is a manager and starts its own researchers, Product Analysts and QA Leads.

## D-008 "Start development" is the existing mission approval

- **Status:** decided. **Decided by:** human, 2026-12-11 (accepted as proposed).
- **Finding:** An approved mission already authorizes the CTO to dispatch every backlog item whose PFS, strategy and contracts are approved. New items become dispatchable without another approval (`runtime/solo-lib.mjs` `operationStatus`, `assignWork`).
- **Proposal:** the CEO's "shall we start building?" is the mission approval, offered when `operation status` shows a non-empty frontier and no approved mission. No new authorization mechanism.

## D-009 Statistical framing of delegation thresholds

- **Status:** decided. **Decided by:** human, 2026-12-11 (accepted as proposed; the method is decided, the numbers stay unset).
- **Finding:** 200 correct predictions out of 200 bound the error rate at about 1.5% (one-sided 95% Clopper–Pearson lower bound on accuracy ≈ 98.5%). Showing 99.99% accuracy at that confidence takes about 30,000 consecutive correct predictions. Verbal confidence from language models is known to be poorly calibrated and clusters at round values, so a raw threshold such as "99.99% confidence" carries little information until the confidences are recalibrated against outcomes.
- **Proposal:** eligibility is a lower confidence bound on precision among predictions above a confidence cut-off, per category, plus skill over a base-rate predictor, plus a minimum sample. Report Brier score, log loss, reliability bins and risk–coverage, not accuracy alone.

## D-010 Ground truth is runtime-captured only

- **Status:** decided. **Decided by:** human, 2026-12-11.
- **Decision:** Only ledger approvals and answers captured by the trusted hook (the human's `AskUserQuestion` choices) count toward calibration and delegation eligibility. Answers the CEO session transcribes itself are kept as prediction context only.
- **Reason:** the agent being evaluated must not write its own grading data. Accepted cost: calibration data accumulates more slowly.
- **Dependency, resolved 2026-12-11:** spike S1 confirmed that `PostToolUse` for `AskUserQuestion` receives the human's selected answers. The transcript's structured `answers` field is a fallback; agent transcription is never one.

## D-011 Blind audit sampling under delegation

- **Status:** decided. **Decided by:** human, 2026-12-11.
- **Decision:** While a delegation is active, a random fraction of delegation-eligible decisions still goes to the human as a neutral packet, without the CEO's choice. A disagreement counts as a reversal and revokes delegated authority in full. The sampling rate is a measured value in `delegation.yaml`, approved with the delegation.
- **Reason:** without it, outcomes stop arriving exactly for the cases the CEO decides, and "no reversals" would be read as agreement.

## D-012 First delegation scope: refinement questions only

- **Status:** decided. **Decided by:** human, 2026-12-11.
- **Decision:** The first delegation the runtime supports covers routine PM, PA and QA Lead refinement questions. PFS, strategy, contract, mission and every other approval remain direct human approvals, so the human still reviews each resulting record as a whole. Widening the scope is a later human decision informed by data.

## D-013 Decision history is local by default, published per project

- **Status:** decided. **Decided by:** human, 2026-12-11.
- **Decision:** D-records, predictions, outcomes, delegated decisions and agent-commit provenance are git-ignored by default. A project setting makes them committed. DeltaPad publishes them for research purposes.
- **Consequences:** `setup` asks the question once (`Decision history: local | committed` in `.agent-dev/domain.md` or a sibling config) and writes the matching `.gitignore` entries. Like the ledger, the stores are read from the main project root (`ledgerRoot`), never from a worktree's copy, so operation worktrees see them in local mode too. In local mode they are lost with the checkout; `setup` says so.

## D-014 Hierarchical swarm: managers spawn, in a deeper fixed tree

- **Status:** decided. **Decided by:** human, 2026-12-11.
- **Question:** The human raised the context window against D-005/D-006: a main session that plays CEO, PM, PA, QA Lead and CTO accumulates days of discovery, refinement and supervision in one context.
- **Measured:** role instructions are small. The shared playbook references are about 17k tokens, loaded once, and each role's `SKILL.md` is 1.5–2.5k. The work is what grows: research, discussion, code reading and worktree inspection.
- **Decision (human):** "what I ideally want is swarms of agents working with hierarchical spawning and control." Confirmed reading:
  - many agents work in parallel;
  - managers break work down and start agents for the pieces;
  - authority only narrows going down; reports and decisions go up;
  - each agent holds only its own piece;
  - the CEO is the thin root the human talks to.
- **Who spawns:** "Managers can spawn": the CEO, CTO, Product Manager and Tech Leads. Everyone else is a leaf.
- **Depth:** "a deeper fixed tree for now is better". The tree is fixed and enforced; unlimited depth is out of scope for now.
- **Consequence:** `playbook/organization.md` Delegation changes from "only the CTO and Tech Leads start agents; at most human → CTO → Tech Lead → worker" to the fixed tree in `direction.md` §3.

## D-015 How manager agents supervise their children

- **Status:** decided: hybrid. **Decided by:** human, 2026-12-11 ("just do C, we'll see later... the fog of war is thick").
- **Finding (S4, S5):** A manager agent cannot wait for background children. Their completion notifications go to the root session, and agents cannot schedule wake-ups. Foreground waves run in parallel and return every result to the manager together. `SendMessage` resumes any finished agent with its context, including a manager.
- **Alternatives:**
  - **Waves everywhere.** Each manager dispatches a parallel foreground wave, judges the results by evidence, then dispatches the next wave. It is simple and needs no routing. A wave waits for its slowest member, though, nobody can intervene mid-flight, and the CTO cannot refill capacity the moment one Tech Lead finishes.
  - **Root as event router.** Background children; the root forwards each completion to the manager that started it, using a spawn registry the hooks write, and owns the stall timer. This keeps the CTO's current design: continuous dispatch, stall detection, challenge, replace. The root carries one line per event and judges nothing.
  - **Hybrid.** The CTO's Tech Leads run in the background and the root routes their events. The Product Manager and Tech Leads use foreground waves, because refinement batches and slice rounds are wave-shaped already.
- **Decision:**
  - The CTO's Tech Leads run in the background. The root session forwards each completion to the CTO, using the hook-written spawn registry, and owns the stall timer through `/loop`.
  - The Product Manager and the Tech Leads use foreground waves.
  - Revisit with evidence from DeltaPad.
- **Deferred alternative (Option D):** the CTO as its own top-level interactive session running `/loop`. It gets its own notifications, timer and context, and the CEO messages it across sessions. This build lists local peer sessions (`ListAgents`), but delivery, waking and replies are untested (spike S8), the human would open the session once per operation, and the feature may not exist on every host. Reconsider if routing load or context in the root session proves a problem.

## D-016 Independent dual-model decision prediction in shadow mode

- **Status:** decided. **Decided by:** human, 2026-12-11 (specification "Independent Dual-Model Decision Prediction and Calibration"); implementation choices below were made in refinement and are open to challenge.
- **Decision (human):** run two independent predictors of the human's decisions side by side, the CEO's own model and an external decision model the human hosts (Clef, a JEPA model, a classifier, another LLM), both strictly in shadow mode. The harness builds one complete, immutable, hashed payload and gives it identically to both. Neither predictor retrieves context, sees the other's predictions or evaluations, sees the answer, or influences the presentation. Failures are recorded, never substituted. No voting, ensembles, model selection, training or new authority. "The evidence determines what happens next."
- **Finding in refinement:** the 0.12 `predictor` agent could not meet this. It read files, ran `decision history` (which exposed earlier predictions and how they fared), and its context came from whatever it chose to read. A subagent also returns its output to its parent, so a tool-less subagent would leak its prediction to the presenter.
- **Choices made:**
  - **Both predictors are invoked by the runtime, not by agents.** The hook intercepts `solo decision predict D-n`, the same pattern as `decide`, dispatches both in parallel, and writes each record itself (`predictions-ceo.jsonl`, `predictions-external.jsonl`, hook-written and sealed). The `predictor` agent is retired.
  - **The CEO slot is an isolated `claude -p` call:** `--safe-mode --tools "" --setting-sources "" --strict-mcp-config --disable-slash-commands --no-session-persistence`, a JSON schema built from the option IDs, in an empty temporary directory with the project's environment variables removed. A spike on Claude Code 2.1.332 confirmed it saw only the structured-output tool and no CLAUDE.md. It still receives the host's automatic account context (the user's email), which carries no decision information.
  - **One generic interface for the external slot:** `command` (JSON over stdin and stdout) or `http` (JSON POST), protocol `solo-predict/1`, documented in `templates/predictors.yaml`. Model identity, version, configuration, metadata and telemetry are carried as data. A change of model, version or `config`, of the task text, or of the context policy starts a new cohort.
  - **The payload is built at `decision open`** from the record's new `## Context` section (Product, Constraints, Evidence, Uncertainties, Excerpts; excerpts from project files are checked to be present in their source), the refined vision, and the human's answered decisions in the same category or feature or named in `Related:`, excluding the decision's own `Revises:` chain. It is canonical JSON, content-addressed under `.agent-dev/ceo/payloads/`. The evaluation class (`Evaluation:`) and exposure stay outside it.
  - **Presentation is gated on dispatch:** the hook refuses `AskUserQuestion` for a packet until every configured predictor has a record (a prediction or a failure).
  - **Existing delegation is kept, bound to the CEO slot's current cohort.** It still needs the human's explicit `delegation` approval, which has not been granted. The external predictor can never ground a delegation in this version.
- **Revisit with DeltaPad evidence:** the history-retrieval rule (it may grow large for small external models; any reduction must be a new shared payload for both), whether to keep separate logs once an external model is live, and the cost of one CEO-model call per decision.

## D-017 Human-facing proposals, separate from the governance record

- **Status:** decided. **Decided by:** human, 2026-12-11 ("Machine-facing rigor must not translate into human-facing bureaucracy"); implementation choices below were made in refinement.
- **Observed (DeltaPad, 2026-12-11):** the Product Manager asked for approval of the refined vision, the mission and four contracts. The request listed files to read and three decisions made of approval mechanics. Every option carried Evidence, Risks, Trade-offs and Consequences, including "Evidence: the reasons, if the human gives them". The four contracts could only be approved or rejected together. The human could not decide from the message. The full case is in `examples/discovery-approvals.md`.
- **Root cause, across the harness:**
  - **Runtime:** it required four fields on every option. It modelled an approval as a two-option choice, so the fields described the mechanics of approving.
  - **Template:** it had no place for the substance of a proposal. The five-part Context from D-016 added a second set of slots to fill.
  - **CEO skill:** it showed the record "verbatim, with nothing added", and gave a command "with a one-line description".
  - **Batching:** `operation status`, the Product Manager, the Product Analyst and the QA Lead each turned batching into one approval for several documents.
- **Decision:**
  - **Proposal section:** a decision record gains a `## Proposal`. It is what the human reads, written in the framing role's professional voice, self-contained, and shaped by the communication aims in the shared contract (Talking to the human), not by fields.
  - **Packet:** options need only a label and a one-line description. Context becomes optional supporting material, with verified excerpts.
  - **Approvals:** each approval decision covers one target, with the options "Approve as presented" and "Request changes".
  - **Presentation:** the CEO shows the Proposals, asks several independent decisions together in one question set, and gives `solo approve` commands only for what the human chose.
  - **Partial changes:** a requested change goes back as a change to that part only.
- **Mechanical checks** (`decision open`; `validate` for records not yet opened):
  - the Proposal is present;
  - it has at least 40 words besides file names and links;
  - no revision hash appears in what the human reads;
  - an approval decision has one target;
  - an approval Proposal does not tell the human to approve.
  
  Judging whether a Proposal is clear stays with the role and the CEO, whose first step is to read it as the human would.
- **Unchanged:** revision-bound approvals, the ledger and its enforcement, decision IDs, the presentation hash check, dependency tracking, ownership, envelopes and the shadow predictions. The predictors now also receive the Proposal. The context policy and payload schema changed (`solo-context/2`, `solo-decision-payload/2`), so earlier predictions stay in their own cohort.
- **Legacy:** records opened before 0.14.0 still parse, and "Not as presented" is still accepted. Communication problems on an already-opened record are warnings, not errors, so no live session is blocked.

## D-018 Operation workers save their work through the runtime

- **Status:** proposed, from DeltaPad's first operation, 2026-12-11.
- **Observed:** Claude Code's sandbox keeps `.git/worktrees` read-only, so workers could edit and test in their worktrees but never commit. Separately, B-001 and B-002 were assigned from an integration branch that lacked the canvas and the approved records, which cost each an attempt with no work done.
- **Alternatives:** `sandbox.filesystem.allowWrite` for `.git/worktrees` was tried in a live session and does not lift the restriction. Excluding `git commit` itself would run project hooks, which agents can edit, outside the sandbox, on any branch.
- **Choice:** `solo operation commit` leaves the sandbox and commits only an open assignment's own worktree and branch. It refuses the approval ledger and folders that are not this project's worktrees. `operation assign` refuses an item whose approved records are missing from the integration branch, before recording an attempt. `operation base` moves the integration branch forward to the main checkout's history, only before anything is integrated.
- **Corrected:** since 0.14.1, `assign` and `integrate` ran outside the sandbox with git hooks enabled. Hooks kept in the working tree could have run there. The runtime now disables hooks and the file-system monitor in every git command it runs.
- **Accepted cost:** project commit hooks do not run on operation commits. Required checks run through `solo-check record`.
- **Verified:** in a live sandboxed session, `git commit` in a worktree and a write to `.git/config` were refused, and `solo operation commit` succeeded.

## D-019 SoloFactory's own failures do not cost a task its attempts

- **Status:** proposed, from DeltaPad's second dispatch, 2026-12-11.
- **Observed:** B-001's Tech Lead ran `cd <worktree> && solo operation commit`, against its brief, so the command stayed in the sandbox and failed; it reported a missing permission. B-001 could never complete, because F-001.R13 is a measurement only the human can make. Two cancelled assignments, caused by an outdated base, had each cost an attempt.
- **Choice:**
  - the hook refuses a worktree command that would stay in the sandbox, and says how to run it;
  - `cancelled` assignments cost no attempt;
  - `awaiting-human` releases an item whose only open requirements need the human. It requires everything else verified and committed, costs no attempt and lists the check among the human's decisions.
- **Also corrected:** B-001's work was planned under `R-20261210-1`, before the operation existed, but its assignments expected `R-B-001`, so no release could ever find its plan. An assignment now continues the single earlier run that planned its features.
- **Accepted cost:** a CTO could cancel a failed assignment to keep its attempt. The reason is recorded and the rules forbid it; nothing enforces it.
- **Verified:** in a live sandboxed session, an excluded command left the sandbox alone, with a multi-line message and with `2>&1`; it stayed inside after `cd … &&`, before `&&` or a pipe, and with `$(…)` in an argument.
