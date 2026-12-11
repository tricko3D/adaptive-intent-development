# Regression example: DeltaPad's discovery approvals

On 2026-12-11 the Product Manager asked the human to approve DeltaPad's refined vision, its first mission and four interface contracts. The request named three files to read and then listed three approval decisions. Each was a choice between "Approve as presented" and "Not as presented", and each option carried Evidence, Risks, Trade-offs and Consequences:

> **D-0009:** Approve contracts C-1, C-2, C-3 and C-4 at the revisions presented?
>
> **Not as presented:** Do not approve any of the four contracts; they return for revision.
> - Evidence: the reasons, if the human gives them.
> - Risks: contract items stay blocked.
> - Trade-offs: concurrent work waits on the interfaces.
> - Consequences: product-manager revises the affected contracts.

From that message alone, the human could not tell what the vision, the mission or any contract said. The four contracts could only be accepted or rejected together.

**Root cause.** Four things in the harness produced this message, and no single role is to blame:

- **One record served two audiences.** The decision record was both the governance record and the message. The runtime required four fields on every option. An approval was modelled as a two-option choice, so the fields described the mechanics of approving, and "Not as presented" needed four lines of filler.
- **No place for the substance.** The record had a mandatory Context section in five parts, aimed at the predictors, but no place for the human-facing explanation of what was proposed.
- **The CEO showed the record as it was.** The CEO skill said to show "the packet's text verbatim, with nothing added", and to give the `solo approve` command "with a one-line description".
- **Batching became fusion.** The operation status emitted one command for all draft contracts. The Product Manager skill asked for "one command that agrees the contracts", and the Product Analyst and QA Lead skills approved batches with one command. "Batch them" became "approve them as one".

SoloFactory 0.14.0 separates the audiences:

- **The record:** the header, packet, revisions and logs stay machine-facing and keep every guarantee.
- **The Proposal:** a new `## Proposal` section is what the human reads, written in the framing role's own voice.
- **Options:** need only a label and a one-line description.
- **Context:** is optional.
- **Approvals:** each one targets one document, with the options "Approve as presented" and "Request changes".

Below are the six decisions the revised system presents for the same drafts. `tests/ceo.test.mjs` opens each of these records through the real runtime, and opens the old ones to show they are refused.

## How the CEO presents them

The CEO sends one message with each Proposal under a short title, and the record path on one line after each. It then makes two AskUserQuestion calls: the first with the vision, the mission, C-1 and C-2; the second with C-3 and C-4. Each answer is separate. After the human answers, the CEO gives the `solo approve` command only for what they approved, for example:

```
solo approve --kind vision --target vision
solo approve --kind contract --target C-1
solo approve --kind contract --target C-2
```

When the human asks for a change, for example "C-4: keep requests anonymous, no request id", only C-4 goes back to the Product Manager. The other five approvals stand. When C-4 returns, its Proposal opens with what changed.

## The records

```markdown
# Decision D-0007: The refined vision

Status: open
Kind: approval
Category: -
Exposure: neutral
Exposure reason: -
Evaluation: judgment-generalization
Asked by: product-manager
Feature: -
Approval target: vision vision
Approval revision: sha256:cda36985fbcdf294
Revises: -
Related: D-0001, D-0002, D-0003, D-0004, D-0005, D-0006

## Exploration

## Proposal
Discovery is finished, and this is the product I propose we build. DeltaPad is a mathematical workspace: an infinite canvas where you write by hand, draw and arrange your work, with computation and Picco there only when you ask for them. You are the first user; independent learners and school pupils come next. Success is still the test from your vision: you choose it over paper.

Your six answers shaped it like this:
- Handwriting recognition uses MyScript iink on the device. That is reuse rather than open source, and we need a commercial agreement before we distribute it.
- Picco is a cloud model offered under school or family contracts. That makes us, or the school, a processor of pupils' data, so consent under 13, retention and deletion become requirements on Picco and its backend.
- Checking work runs entirely in the browser, SymPy through Pyodide plus math.js, with no server. The cost is load time; we will measure it, and you set the budget before verification is accepted.
- We ship a web app now and decide about an iPad wrapper from real measurements on the device.
- The licence stays open until MyScript quotes its terms.

It rules out, for now: automatic typesetting of your handwriting, universal verification, teacher dashboards, proficiency models and monetisation.

Approving it makes these six features and their dependencies the plan the mission and backlog are built on. It does not approve any server, cloud model or commercial SDK; each of those still comes to you on its own. I am carrying four open questions rather than asking them now: MyScript's terms and accuracy on your handwriting, the Pyodide load budget, who hosts the assistant backend and at what cost, and whether Safari's seven-day storage limit applies to an installed iPad web app.

If one part is not what you want, say which; the rest stays as it is.

## Packet
Question: Should this refined vision become the plan for DeltaPad?

### Approve as presented
The six features and constraints above become the basis for the mission and backlog.

### Request changes
Tell me which part to change; everything else stays as it is.

## Rationale
```

```markdown
# Decision D-0008: The first mission

Status: open
Kind: approval
Category: -
Exposure: neutral
Exposure reason: -
Evaluation: judgment-generalization
Asked by: product-manager
Feature: -
Approval target: mission mission
Approval revision: sha256:b176b38c79de47eb
Revises: -
Related: D-0007

## Exploration

## Proposal
I propose a first operating cycle that finishes the canvas, then builds pen input and in-browser checking, with the shared interfaces agreed first so two pieces of work can run at once.

The cycle is done when:
- you have accepted the canvas, including drawing latency measured in Chrome on your computer;
- you can write 2x + 6 = 14 and then 2x = 8, and DeltaPad confirms they are equivalent and that x = 4; anything it cannot decide says "not verified" instead of guessing;
- SymPy and math.js load in the browser within a budget you set, measured in Chrome and on the iPad;
- the web app has been measured on a real iPad for pen input, latency and storage, and the wrapper question is answered from that;
- MyScript has quoted its terms, and the backend's duties as a processor of pupils' data are settled before any of that data moves.

Recognition and Picco do not ship in this cycle. Their direction is decided, but they wait on the licence, the processor terms and the backend.

The order is: accept the canvas, agree the interfaces, verification, iPad input, recognition, then Picco.

How much runs without you: two items at a time. More would add little until the canvas is accepted, because most items touch the same source folders. Agents do not merge into the integration branch until an acceptance allows it, and new specs come only from batches you review. Each item gets three attempts before it comes back to you, and an agent silent for an hour is noticed. There is no time or cost limit. That starts to matter with the assistant backend, which costs money per request, so you may want to set a cost limit now or before that item starts.

Approving it lets the CTO start on the canvas right away and pick up each further item as soon as its spec and interfaces are approved, without asking you again.

## Packet
Question: Should the first cycle run with these outcomes, this order and these limits?

### Approve as presented
The CTO starts on the canvas and dispatches each item as it becomes ready.

### Request changes
Tell me which outcome, priority or limit to change; the rest stays as it is.

## Rationale
```

```markdown
# Decision D-0010: Contract C-1, the core canvas interfaces

Status: open
Kind: approval
Category: -
Exposure: neutral
Exposure reason: -
Evaluation: judgment-generalization
Asked by: product-manager
Feature: -
Approval target: contract C-1
Approval revision: sha256:b052f10a81ddcd5f
Revises: -
Related: D-0008

## Exploration

## Proposal
C-1 fixes the shape of a stroke and the two ports every part of DeltaPad goes through: input coming in and storage going out. A stroke is the raw pen samples (position, pressure and time) plus a display offset and smoothing. The samples are never rewritten, and moving a stroke changes only its offset. Mouse, pen and touch sources only report press, move, release and cancel. Storage reports a failed save as a result instead of crashing. The core imports nothing from the browser.

It matters now because it lets pen input, the recogniser and a later iPad wrapper be built in parallel against the canvas instead of waiting for it. It mostly writes down what the canvas already does, so it changes little existing code.

What it locks in: adding optional fields stays free, but renaming or removing a field, or changing a range, comes back to you together with a backup-format decision.

It depends on nothing else. C-2, C-3 and C-4 build on its stroke ids.

## Packet
Question: Should C-1 be the agreed interface for strokes, input and storage?

### Approve as presented
Pen input, recognition and storage work can build against it from now on.

### Request changes
Tell me what to change in C-1; the other contracts are unaffected.

## Rationale
```

```markdown
# Decision D-0011: Contract C-2, how expressions are represented

Status: open
Kind: approval
Category: -
Exposure: neutral
Exposure reason: -
Evaluation: judgment-generalization
Asked by: product-manager
Feature: -
Approval target: contract C-2
Approval revision: sha256:f570a8cfe8b9670f
Revises: -
Related: D-0010

## Exploration

## Proposal
C-2 defines how DeltaPad represents a mathematical expression, so recognition, checking and Picco share one language. An expression is a tree of numbers, variables, operators, relations and groups. Each node points back to the strokes it came from without copying them, and says whether it was typed in or recognised, with a confidence. Checking must never treat recognised input as if you had entered it yourself. A check has three possible results: equivalent, not equivalent, or not verified with a reason, and "not verified" is what you see whenever the engine cannot decide.

It matters now because hand-entered expressions work before any recogniser exists, so verification can be built and tested first, as the mission orders it.

What it locks in: a new kind of node comes back to you, because recognition, checking and Picco would all have to handle it.

It depends on C-1's stroke ids.

## Packet
Question: Should C-2 be the shared representation of expressions?

### Approve as presented
Verification starts against it, and recognition and Picco will produce and read it.

### Request changes
Tell me what to change in C-2; the other contracts are unaffected unless you change stroke references.

## Rationale
```

```markdown
# Decision D-0012: Contract C-3, storing recognition beside your handwriting

Status: open
Kind: approval
Category: -
Exposure: neutral
Exposure reason: -
Evaluation: judgment-generalization
Asked by: product-manager
Feature: -
Approval target: contract C-3
Approval revision: sha256:415f1b778137abbe
Revises: -
Related: D-0010, D-0011

## Exploration

## Proposal
C-3 decides how recognition results are stored: beside your handwriting, never in place of it. Each result is keyed by the stroke, the recogniser and its version, holds the expression, and can be deleted without touching a single stroke. Recognition can therefore be rerun or replaced later, and your originals are never lost.

What it changes: the backup file moves to format version 2. Version 2 reads every existing version 1 backup, and an older DeltaPad refuses a version 2 file with a message instead of misreading it. We ship the new reader before anything writes the new format.

What it locks in: any further format change comes back to you with a backup-format approval.

It depends on C-1 and C-2, and it only matters once recognition is built, which is late in this cycle. Agreeing it now settles the backup format once; leaving it until recognition starts costs nothing today.

## Packet
Question: Should recognition results be stored this way, with backup format version 2?

### Approve as presented
Recognition will write results beside strokes, and backups move to version 2 when it ships.

### Request changes
Tell me what to change in C-3, or to leave it until recognition starts.

## Rationale
```

```markdown
# Decision D-0013: Contract C-4, the boundary between Picco and the assistant service

Status: open
Kind: approval
Category: -
Exposure: neutral
Exposure reason: -
Evaluation: judgment-generalization
Asked by: product-manager
Feature: -
Approval target: contract C-4
Approval revision: sha256:3d631483a75796b2
Revises: -
Related: D-0002, D-0011

## Exploration

## Proposal
C-4 is the boundary between Picco on the page and the assistant service in the cloud, and it is where the data rules for pupils live. Picco sends only the expressions and the question the learner chose to send, together with the school or family consent state; it never sends raw handwriting, and a request without consent is refused. The reply is a hint or a question, marked when it gives the answer away, and Picco shows it as its own work, apart from the learner's. Outages, refusals and quota limits are distinct errors, and none of them changes the canvas. Nothing is kept longer than the processor contract allows.

Not decided here: how the backend is built and what it runs on; the backend item decides that in its own spec. Checking work never uses this backend.

Picco is last in the mission, so this can wait. Agreeing it now fixes the consent and data rules before anyone builds against them.

It depends on C-2.

## Packet
Question: Should Picco and the assistant service be built to this boundary and these data rules?

### Approve as presented
The client and the service can later be built separately against these rules.

### Request changes
Tell me what to change in C-4, or to leave it until Picco starts.

## Rationale
```
