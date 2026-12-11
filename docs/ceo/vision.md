# SoloFactory: CEO, Unified Product Lifecycle and Calibrated Decision Authority

Original product intent, preserved verbatim as the human wrote it. The refined direction is in `direction.md`; the reasoning behind each change is in `decisions.md`.

## Context

SoloFactory currently provides an engineering organization composed of specialized agent roles, persistent engineering records, deterministic verification, approval mechanisms and adaptive harnesses.

However, there is a fundamental problem with its user experience: the human is still responsible for orchestrating the engineering workflow by manually invoking the Product Manager, Product Analyst, QA Lead, CTO and other skills.

This contradicts SoloFactory's philosophy that humans establish intent while agents determine execution.

I want to introduce a CEO role that becomes the unified human-facing entry point into SoloFactory, alongside a measurable, progressively earned system of delegated decision-making authority.

## 1. Unified entry point

The intended user experience should be as simple as:

```text
/solo:setup
/solo:ceo
```

The human can provide a product vision, reference an existing `vision.md`, describe a feature, report a defect, request a change or express an outcome in natural language.

The CEO determines which existing skills need to be invoked and coordinates their execution.

Eventually, explicitly invoking `/solo:ceo` should not even be necessary. The project-local `CLAUDE.md` and `AGENTS.md` should establish SoloFactory's routing workflow so that ordinary human requests are handled appropriately.

The human should never need to understand or manually coordinate the internal engineering organization to use SoloFactory effectively.

Existing specialized skills must remain available for explicit invocation.

## 2. CEO responsibilities

The CEO is an extension of the human's intent and judgment.

It is responsible for:

- Understanding the human's request and identifying its intent.
- Selecting and invoking the appropriate existing skills.
- Coordinating transitions between product discovery, refinement, verification, execution and acceptance.
- Identifying missing prerequisites and resolving them through the appropriate roles.
- Ensuring consequential changes cascade through all affected engineering records.
- Facilitating human decisions and approvals.
- Identifying opportunities to begin autonomous execution.
- Maintaining accountability for the outcomes of the entire engineering organization.

The CEO must not duplicate the responsibilities of existing roles. It coordinates them.

The CEO is not another persistent supervisory agent sitting above the CTO. Once an engineering operation is authorized and ready, it hands operational control to the CTO.

The CEO becomes active again when the human introduces new intent, asks a question or requests something that requires lifecycle coordination.

## 3. Product-wide discovery

When the human provides a product vision, the factory must not immediately begin decomposing individual features in isolation.

The first objective is establishing a comprehensive bird's-eye view of the product.

This discovery phase should identify:

- The product's purpose and intended users.
- Its complete landscape of capabilities.
- Relationships and dependencies between capabilities.
- Architectural implications.
- Hidden assumptions and contradictions.
- Technical feasibility and constraints.
- Unknown unknowns.
- Unexplored product opportunities.
- Decisions that could materially affect other features.

Unknown unknowns are particularly important because discovering them later may invalidate decisions made about already understood features.

The CEO should invoke the appropriate existing skills to conduct this discovery.

The factory must actively challenge the original vision. It should research alternatives, investigate assumptions, identify superior approaches, present supporting sources and propose changes where appropriate.

The human should be encouraged to read relevant findings and consider the implications before making consequential decisions.

The original vision is a starting point for discovery, not an unquestionable implementation contract.

## 4. Persistent vision and decision history

Product discovery must produce durable records.

### `vision.md`

The original human-defined product vision. Preserve it as the initial expression of intent.

### `refined-vision.md`

The resulting product vision after discovery, research, challenges, discussions and agreed decisions.

This document represents the refined product direction and should evolve when the human subsequently introduces changes through the proper workflow.

### Decision logs

Maintain durable decision records containing the conversations, research, alternatives, disagreements, rejected proposals and reasoning that led to the refined vision.

The refined vision captures what was decided. The decision logs capture why it was decided.

These records should become a source of context for future agents and for the CEO's understanding of the human's judgment.

Avoid unnecessary duplication between the decision logs, architectural decision records, feature specifications and existing SoloFactory records.

## 5. Progressive refinement and autonomous execution

After product-wide discovery establishes sufficient understanding, the CEO coordinates the appropriate existing skills to produce the mission, backlog, shared contracts, feature specifications and verification strategies.

Planning should progress as far as reasonably possible without introducing speculative implementation detail.

When sufficiently refined, approved and independently buildable work becomes available, the CEO should proactively propose starting development.

For example:

> While we continue refining the remaining parts of your product, several capabilities have already been sufficiently defined, approved and verified as ready for implementation. Are you comfortable with starting their development now?

The human must explicitly authorize the commencement of autonomous execution.

Once this authorization is granted, it remains applicable within the approved mission and operating envelope.

Newly refined features that receive the necessary approvals and satisfy their dependencies should automatically become eligible for CTO dispatch. The human must not be asked to authorize each individual dispatch again.

Product refinement and engineering execution should therefore be capable of progressing concurrently.

The CEO hands operational control to the CTO. The existing CTO, Tech Lead, Developer, Reviewer and QA Engineer responsibilities remain intact.

## 6. Changes during active development

The human must be able to introduce new intent while the factory is actively building the product.

When new intent affects existing or ongoing work, the CEO must coordinate with the CTO to:

- Identify affected features, contracts, architectural assumptions and active assignments.
- Suspend affected work where necessary.
- Allow unaffected, authorized work to continue.
- Invoke the appropriate skills to refine the changed intent.
- Update the refined vision and decision history where applicable.
- Reconcile the backlog, dependencies, contracts, feature specifications, verification strategies and affected evidence.
- Obtain any required approvals.
- Return the affected scope to the CTO for replanning and execution.

All cascading skill invocations, amendments, records and verification requirements must follow the existing SoloFactory methodology.

The CEO must not introduce a shortcut around established engineering safeguards.

Its purpose is to automate coordination, not eliminate necessary engineering work.

## 7. CEO evaluation and decision calibration

I want the CEO to progressively learn how the human makes decisions.

Initially, the CEO operates without independent approval authority. However, whenever a human approval or decision is required, the CEO should privately predict what decision the human will make.

This is an evaluation mechanism, analogous to evaluating model predictions against ground truth.

For each eligible decision:

1. The CEO examines the current context and relevant historical decisions.
2. It independently predicts the human's decision.
3. It records that prediction and its confidence before receiving the human's answer.
4. The human receives an impartial presentation of the decision.
5. The human makes their decision without seeing the CEO's prediction or recommendation.
6. The actual decision is recorded and compared against the CEO's prediction.
7. The result contributes to the CEO's calibration history.

The CEO must never reveal its prediction or attempt to influence the human toward agreeing with it before the human decides.

Where necessary, isolate prediction generation from the presentation of the decision to preserve impartiality and prevent evaluation contamination.

This does not prohibit agents from researching, challenging assumptions and proposing alternatives during product discovery. It specifically means the CEO's prediction of the human's decision must remain concealed, and the evaluation itself must be impartial.

Decision records should preserve the relevant context, available alternatives, predicted decision, confidence, actual human decision, agreement or disagreement, decision category, rationale where available and applicable model identity.

The CEO should be able to retrieve historical decision records when making future predictions.

The initial learning mechanism should be contextual learning from persistent records, not model fine-tuning.

## 8. Confidence, accuracy and trust

Distinguish between the following concepts:

- **Confidence:** The CEO's estimated probability that its current prediction matches the human's decision.
- **Accuracy:** Observed agreement between CEO predictions and actual human decisions.
- **Calibration:** The relationship between predicted confidence and observed correctness.
- **Revert rate:** How frequently autonomous decisions subsequently require human correction or reversal.
- **Trust:** The accumulated reliability of the CEO and the engineering organization, accounting for successful outcomes and the severity of failures.

Confidence alone must never establish authority.

Evaluate confidence against actual decision outcomes. Consider appropriate calibration and prediction-loss metrics, rather than relying exclusively on raw accuracy.

The system should eventually be capable of presenting a proposal such as:

> Over the past 200 relevant decisions, my predictions have demonstrated a measurable level of agreement with your judgment. Decisions made within a particular confidence range have achieved a corresponding observed accuracy.
>
> Would you like to delegate a narrowly defined category of decisions when my confidence and demonstrated historical precision satisfy an agreed threshold?

For example, the human might authorize decisions where the CEO expresses at least 99.99% confidence and has demonstrated 100% observed precision across a qualifying history of 200 relevant decisions.

These numerical thresholds are illustrative, not finalized requirements or statistically proven reliability guarantees.

The evaluation methodology must distinguish observed performance from statistical certainty. A finite history of successful predictions does not establish perfect future reliability.

Thresholds, minimum evidence requirements and the calculation of trust must be explicitly defined, measurable and approved by the human.

## 9. Progressively earned decision authority

The CEO should eventually be capable of autonomously making narrowly scoped decisions that would otherwise require human approval.

This authority must be earned through demonstrated calibration and explicitly granted by the human.

The intended progression is:

```text
Human decides everything
        ↓
CEO privately predicts decisions
        ↓
Decision history accumulates
        ↓
Calibration becomes measurable
        ↓
CEO proposes narrowly scoped delegated authority
        ↓
Human explicitly authorizes delegation
        ↓
CEO autonomously decides eligible cases
```

Decisions outside the delegated scope, below the required confidence threshold or lacking sufficient historical evidence must continue to be presented to the human.

The CEO cannot grant itself authority, expand its own delegation or change the conditions under which it is permitted to act.

Autonomous decisions must be recorded with their confidence, context, applicable delegation authority and subsequent outcomes.

The existing approval system must be adapted to represent human-granted CEO delegation without confusing an autonomous CEO decision with a direct human approval.

Do not simply give the CEO unrestricted access to the human approval ledger.

## 10. Non-delegable decisions

Certain decisions must remain exclusively human-controlled regardless of CEO confidence, calibration or historical performance.

Establish sensible default non-delegable categories, including:

- Fundamental product vision changes.
- Expansion of agent authority.
- Changes to security boundaries.
- Increasing approved expenditure or budgets.
- Weakening required verification.
- Changing CEO calibration or delegation thresholds.
- Final product acceptance.
- Production deployment.
- Irreversible destructive operations.

Routine product decisions, minor behavioural decisions, reversible low-risk decisions and architectural decisions within approved constraints may become eligible for delegation.

Non-delegable boundaries are invariants, not adaptive mechanisms the CEO may independently optimize away.

## 11. Trust accumulation and revocation

Trust should behave similarly to trust within a human engineering organization.

It is earned slowly through repeated successful outcomes and can be destroyed rapidly by significant failures.

Once the CEO has delegated authority, its decisions should continue to be recorded. Human corrections, reversals, regressions and other consequential failures must contribute negative signals.

An absence of reversals should not be misrepresented as independently verified agreement with the human.

Historical successful decisions should continue contributing to the CEO's understanding and calibration after a failure. The system should not discard its accumulated decision history or necessarily reset its entire statistical evaluation window.

However, setbacks should reduce trust disproportionately according to their severity.

For example, a CEO with an illustrative trust score of 98% might experience a significant organizational failure, such as an authentication regression preventing users from accessing the product for two hours. Such a failure might reduce its trust score to 30%.

These values illustrate the intended behaviour, not a finalized mathematical formula.

The CEO is ultimately accountable for the entire engineering organization. Failures introduced by Developers, Tech Leads, Reviewers or other roles still affect CEO trust.

Root-cause analysis remains useful for improving the factory, but it does not remove CEO accountability.

## 12. Full revocation and recalibration

When a human rejects or reverses an autonomous CEO decision, its delegated decision-making authority must be revoked in full, not merely for the affected category.

A sufficiently significant organizational failure or loss of trust should likewise revoke delegated decision-making authority.

The consequence must remain simple:

**The CEO resumes asking the human for approval.**

It continues predicting decisions, recording confidence, learning from historical decisions and accumulating new calibration evidence.

Once sufficient trust and calibration have been re-established, it may propose delegated authority again. The human must explicitly grant it.

Do not introduce additional operational consequences such as:

- Automatically reducing CTO execution autonomy.
- Increasing mandatory review frequency.
- Changing verification strategies.
- Introducing new engineering approval gates.
- Interrupting unaffected, previously authorized work.

Loss of CEO trust changes who makes decisions. It does not change the rest of the engineering methodology.

## 13. Long-term direction

The accumulated decision history may eventually enable the development of a product-specific decision model trained to approximate the human's product judgment, engineering preferences and decision-making behaviour.

This is a future possibility, not part of the immediate implementation.

The current architecture should preserve useful, structured decision data without prematurely introducing model training infrastructure.

As foundation models improve, the CEO should benefit from their increased reasoning capabilities and better utilization of historical decision context.

## 14. Architectural integration

Before implementing this vision, inspect the existing SoloFactory repository comprehensively.

Pay particular attention to:

- Role ownership and reporting boundaries.
- Skill invocation restrictions.
- Delegation depth.
- Human-only approval rules.
- CTO operation lifecycle and state.
- Existing setup behaviour.
- Project-local `CLAUDE.md` and `AGENTS.md` integration.
- Approval ledger integrity.
- Feature refinement and verification amendments.
- Friction, revert and evaluation metrics.
- Canonical playbooks, templates and generated skill assets.
- Runtime hooks, deterministic validation and tests.

The introduction of the CEO will require revisiting existing assumptions that humans manually initiate certain roles and that only direct human decisions can authorize particular actions.

Resolve these conflicts coherently rather than layering contradictory instructions over the existing system.

Prefer deterministic enforcement for authority boundaries, calibration eligibility and revocation wherever mechanically enforceable.

Keep agent judgment responsible for intent discovery, contextual reasoning, research and prediction.

Preserve SoloFactory's existing philosophy of adapting mechanisms according to evidence while protecting invariants.

## 15. Expected outcome

The resulting human experience should be a conversation with an engineering organization, not a sequence of manually managed skill invocations.

The human provides intent, participates in meaningful discovery, reads research, resolves consequential decisions and accepts results.

The CEO coordinates the appropriate roles, learns the human's judgment and progressively earns permission to resolve routine decisions.

The CTO autonomously executes approved engineering work.

The remaining organization implements, challenges, verifies and improves the product and its development harness.

Over time, the human's involvement should decrease as demonstrated reliability increases, without surrendering fundamental authority over the product.

## Your assignment

Treat this document as my product intent for the next evolution of SoloFactory.

Inspect the repository, challenge the proposed architecture, identify contradictions, missing requirements, implementation constraints and unknown unknowns.

Research relevant existing approaches where useful.

Establish a comprehensive understanding of the proposed system before decomposing it into implementation work.

Ask me about consequential unresolved decisions rather than inventing answers.

Produce a coherent implementation direction that integrates the CEO, unified lifecycle orchestration and calibrated decision authority into SoloFactory without unnecessarily increasing its complexity.

Do not treat illustrative confidence thresholds, trust scores or evaluation sample sizes as finalized decisions. Their precise methodology remains to be refined.

The guiding objective is simple:

**The human should direct the product, while the factory increasingly learns how to operate on their behalf.**
