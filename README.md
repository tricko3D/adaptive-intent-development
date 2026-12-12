# SoloFactory

An adaptive agentic development methodology bridging vibe coding and spec-driven development through human-defined intent, autonomous execution, evidence-based verification, and continuously evolving harnesses.

Humans establish intent. Agents determine execution. Verification establishes correctness. Evidence improves the harness.

The same project records work in Claude Code, Codex, OpenCode and Google Antigravity. SoloFactory owns the workflow, approvals, assignments, evidence and evaluation. The selected host supplies the agent sessions and tools. **Capabilities differ.** Claude Code keeps its native supervised organization and heartbeat. The other three adapters use a trusted human terminal for protected operations and formal answers. See [host setup, tested capabilities and enforcement limits](docs/hosts.md).

## Install

Choose one installation method per host. Only one host may operate a checkout at a time.

**Claude Code (plugin, namespaced as `/solo:*`)**

```
/plugin marketplace add tricko3D/solofactory
/plugin install solo@solofactory
```

**Codex, OpenCode or Antigravity**

Install the SoloFactory CLI with Node 26 or later. Run these commands in the project root, replacing `codex` with `opencode` or `antigravity` as appropriate.

```sh
npm install -g github:tricko3D/solofactory
solo host install codex
solo host check codex
solo host switch codex
solo host status
```

Review the generated project permissions and trust only the installed hooks before running the host. For Codex and OpenCode, also run `solo host check HOST --live` after reviewing the integration. For Antigravity, inspect `solo host permissions antigravity` and confirm the rules and active hooks in the host. Start with `$solo-setup` in Codex, the `solo-setup` skill in OpenCode or `/solo-setup` in Antigravity. Continue an existing project with `solo-ceo`. [The operator guide](docs/hosts.md#run-a-supervised-project) covers binding, decisions, verification, updating and safe handover.

**Skills alone in any compatible agent, via [`skills`](https://github.com/vercel-labs/skills)**

```
npx skills@latest add tricko3D/solofactory --skill '*'
```

Add `-a <agent>` to pick the agent and `-g` to install for all projects. Install the whole set: the roles depend on each other and on the capability skills.

From a local clone, use `/plugin marketplace add ./path/to/clone` or `npx skills@latest add ./path/to/clone`.

With `npx skills`, skill names can clash with another library's `developer`, `reviewer` or `setup`. This path supplies the skills and checker only. It installs no enforcement hooks.

**The `solo` command (any terminal, no Claude Code needed)**

Needs Node 26 or later. Installed from GitHub; the package is not on the npm registry.

```
npm install -g github:tricko3D/solofactory          # latest main
npm install -g github:tricko3D/solofactory#v0.11.0  # a tag, branch or commit
solo --version
```

- **Update:** run the same install command again (or with a newer tag).
- **Uninstall:** `npm uninstall -g solofactory`
- **Offline or pinned copy:** in a clone, `npm pack` writes `solofactory-<version>.tgz`; install it with `npm install -g ./solofactory-<version>.tgz`.

The CLI runs the same `runtime/solo-check.mjs` as the plugin and skills for record and operation commands. The installed CLI also provides `solo host`. See [The solo command](#the-solo-command).

## Lifecycle

Run setup once, then use the CEO as your entry point. The same [delegation rules](playbook/host.md) apply on every host.

| Host | Setup | CEO | Product Manager agent | CTO agent |
|---|---|---|---|---|
| Codex | `$solo-setup` | `$solo-ceo` | `solo_product_manager` | `solo_cto` |
| OpenCode | `solo-setup` | `solo-ceo` | `solo-product-manager` | `solo-cto` |
| Google Antigravity | `/solo-setup` | `/solo-ceo` | `solo-product-manager` | `solo-cto` |
| Claude Code | `/solo:setup` | `/solo:ceo` | `solo:product-manager` | `solo:cto` |

The CEO runs in the main conversation. Managers run in separate agent sessions with their own role skills. When only skills are installed, use the host's native agents and [record their reporting lines](docs/hosts.md#role-delegation) with the bundled checker. A host needs separate sessions for independent work.

Then talk to SoloFactory as a product owner: hand it your vision (or a `vision.md`), ask for features, report bugs, change your mind, accept what it built. The CEO routes every message. The Product Manager runs product-wide discovery into an approved refined vision, then a mission and backlog. Product Analysts and QA Leads refine features in parallel. Approving the mission starts building: the CTO dispatches every item as it becomes ready while refinement continues. Your decisions arrive as neutral packets, and your acceptance closes each feature.

Every role stays available directly, for example `/solo:tech-lead slice <id>` or `/solo:product-analyst F-002`. Plugin installs prefix each command with `solo:`.

## The organization

SoloFactory runs as a software development team supervised by one human. The human owns the product vision, intent, authority, acceptance and shipment, and is the only one who grants approvals. Every agent works in a role with explicit ownership, delegated authority, inputs and outputs, reporting line, escalation conditions and completion evidence; [`playbook/organization.md`](playbook/organization.md) defines them.

| Role | Skill | Started by | Owns |
|---|---|---|---|
| CEO | `ceo` | Your messages (routed automatically) | Your single entry point: routing intent across the lifecycle, neutral decision packets, shadow predictions of your decisions, delegated decisions, accountability for the whole organization. |
| CTO | `cto` | The CEO, or you | The operation across features: dispatch, supervision, integration, cross-feature dependencies. |
| Product Manager | `product-manager` | The CEO, or you | Product-wide discovery, the refined vision, the mission and a prioritized, dependency-aware backlog with contracts and ownership for concurrent work. |
| Product Analyst | `product-analyst` | The Product Manager, the CTO for drafts, or you | Feature intent: Planned Feature Specs, acceptance criteria, delegated authority, task profiles, feature issues. |
| QA Lead | `qa-lead` | The Product Manager, or you | Verification strategies, proof modes, evidence requirements, environmental prerequisites. |
| Tech Lead | `tech-lead` | The CTO for a backlog item, or you | Delivering one build scope: plan, delegation, integration and the delivery report. |
| Developer | `developer` | A Tech Lead | Implementing, testing and repairing assigned slices, and fixing harness friction. |
| Reviewer | `reviewer` | A Tech Lead, the CTO, or you | Independent challenge of correctness, architecture, maintainability, security and intent. |
| QA Engineer | `qa-engineer` | A Tech Lead, the CTO, or you | Exploratory runtime verification, replayable evidence and the Verified Feature Spec. |
| Researcher | `researcher` agent | The CEO or Product Manager | Read-only investigation with sources and unresolved questions. |
| Platform Engineer | `platform-engineer` | You | Cross-run friction analysis and evidence-based harness improvements. |

Capabilities are practices that roles use, not positions:

| Capability | Started by | Responsibility |
|---|---|---|
| `setup` | You | Configure the issue tracker, filing authority and domain docs, and offer issues for features that already exist. |
| `accept` | The CEO, or you | Your acceptance session, in your main session: objective work first, then only your decisions, then what the acceptance covers. |
| `tdd` | Developers, or you | Test-first at agreed seams with independent expected values. |
| `interop-tools` | Developers, or you | Composable application capabilities with enforced approval boundaries. |
| `maintain-feature-map` | QA Engineers, or you | Observed behaviour and verification drivers. |
| `audit-harness` | You (Platform Engineer role) | Test assumptions and propose simplification or recalibration. |

Roles are logical responsibilities, not mandatory agents: one agent may hold compatible roles, such as Tech Lead and Developer for simple work, but a Reviewer or independent QA Engineer never judges work it wrote, and the CTO never leads an item. Only managers start agents (the CEO, CTO, Product Manager and Tech Leads), in a fixed tree at most three levels below your session under the shared delegation policy. Agents report to whoever started them and escalate up that chain; only the CEO speaks to you, and only what needs your authority reaches you. `setup`, `platform-engineer` and `audit-harness` stay user-invoked only. Two record fields keep their historical names: `developer_approval_required` in interop manifests and `developer_acceptance_required` in the run configuration both refer to you, the human.

## Human involvement

SoloFactory spends the human's attention on intent, authority, judgment and acceptance, and nothing else. You act as a product owner and user; your requests and changes of direction are product ownership, never counted as friction.

- **Decisions are neutral, and the factory learns your judgment.** In discovery, agents challenge your vision, research alternatives and recommend freely. A formal decision reaches you as a proposal written the way a competent Product Manager or Tech Lead would explain it: what is proposed, why, what it changes, the real alternatives and what still matters, so you can decide without opening a file. It carries no recommendation (ask for one and the decision counts as assisted). Each document you approve is its own decision, you can ask for a change to one part without reopening the rest, and the `solo approve` command comes only after you choose. Before you answer, the runtime freezes the decision's full context into one payload and sends it, identically, to up to two shadow predictors: the CEO's own model in a fresh, tool-less call, and optionally a decision model you host yourself behind a generic command or HTTP interface (`.agent-dev/predictors.yaml`). Neither sees the other, the evaluations or your answer, and neither has any authority; the hook records your answer. `solo calibration` measures each one per model cohort and side by side, with honest statistical limits. When the evidence supports it, the CEO may propose that you delegate a narrow category of routine refinement decisions (`.agent-dev/delegation.yaml`, approved with `solo approve --kind delegation --target ceo`). A random share stays a blind audit; one reversal or failed audit, or a drop in trust from defects and corrections, revokes the delegation in full, and the CEO asks you again. Vision, mission, authority, security, budgets, verification, acceptance, deployment and destructive operations are never delegable.

- **Friction is fixed where it starts.** When a driver, tool, fixture, diagnostic or environment step fails, slows a build or would need the human, agents find the cause and fix the project-local harness within their delegated authority, prove the fix by rerunning the step, and commit it where the next agent finds it. They never weaken verification, change approval boundaries or permissions, alter approved intent or edit SoloFactory itself; those go through an amendment or the Platform Engineer (`/platform-engineer`).
- **Access, not errands.** When a fix needs a permission or capability the agent lacks, it asks for that specific access (the exact setting, command or credential scope, and why) rather than asking the human to run a command, copy output or file a draft. Then it resumes the task.
- **Objective verification is automated.** The verification strategy gives each check a proof mode (`automated`, `agent` or `human-judgment`) and lists the environmental prerequisites objective checks need, with how each is provided. Only taste and fitness-for-purpose reach the human; missing infrastructure is work for agents or an access request.
- **Evidence is captured, not transcribed.** `solo record` runs a check and records its output, exit code, timing, environment and git revision.
- **Acceptance is one resumable operation.** `/accept` uses `solo acceptance` to list the objective work agents still owe, finishes it, then presents only the human's decisions with the one command that records them. An acceptance can also cover `merge` and `ship`, so a single decision authorizes merging exactly the accepted revision and closing the feature issues as shipped. Verification, acceptance, merging and shipment stay distinct.
- **Involvement is measured.** The friction log records product ownership (intent and decisions) apart from engineering intervention (avoidable and mechanical work, defect reports and corrective code changes, with severity), with the time they took, environmental limitations, access requests and friction fixed at the source. `solo metrics` reports them together with the approvals in the ledger, and lists recurring limitations nobody has fixed yet. `solo provenance` tells your commits from agents' by what the hook saw agents commit, never by co-author trailers.

## Operations

An operation builds many features at once under the CTO, without the human managing agents.

0. **Discovery.** The Product Manager establishes the whole product first: users, the capability landscape, dependencies, feasibility, contradictions and unknown unknowns, with researchers in parallel. It records the result in `.agent-dev/refined-vision.md` (approved with `solo approve --kind vision --target vision`) and the reasoning in decision records.
1. **Mission.** The Product Manager drafts `.agent-dev/mission.md` with you: intent, checkable outcomes, priorities, constraints and an operating envelope (concurrency, base and integration branches, whether agents may merge verified work into the integration branch or draft refinement, dispatch mode, stall threshold, attempt budget, time and cost ceilings). You approve it with `solo approve --kind mission --target mission`; any later edit needs a new approval.
2. **Backlog.** The Product Manager breaks the mission into `.agent-dev/backlog.yaml`: vertical items sized for one Tech Lead, each with typed dependencies. `blocked_by` is a hard dependency, `contracts` an interface dependency on an agreed shared contract (`.agent-dev/contracts/C-<n>.md`, agreed with `solo approve --kind contract`), and integration items `connect` items that depend on each other at runtime, so both sides are built concurrently against the contract and joined afterwards. Each item lists the paths it owns; overlapping items never run together. Status is never stored: `solo backlog` derives it.
3. **Refinement.** The Product Manager starts Product Analysts and QA Leads for batches, just ahead of capacity; one `solo approve --kind pfs --target F-002,F-003` approves a batch.
4. **Operation.** Approving the mission starts the CTO, which the CEO runs in the background. Each turn, driven by worker completion notifications and a fallback timer that only catches silence, it reads `solo operation status`, reviews stopped and stalled workers by their commits, run events and check records, integrates verified items into the integration branch, dispatches ready items up to capacity, and presents the human's pending decisions together, with the commands that record them, while unblocked work continues. It challenges, redirects, assists or replaces workers; a replacement keeps the worktree, branch, run and consumed budget.
5. **Acceptance.** `/accept` works on the integration branch. An acceptance covering `merge` lets agents merge that revision into the base branch.

The runtime keeps the bookkeeping deterministic. `solo operation assign` refuses items that are not ready, beyond capacity or attempts, overlapping a running item's ownership, or when the mission is unapproved, paused or capped; it prepares the item's git worktree under `.agent-dev/worktrees/` and prints the worker's brief. `release --outcome completed` and the `SubagentStop` hook refuse "done" when the worktree fails validation, holds uncommitted changes, changes the approval ledger or lacks verified requirements. `integrate` undoes merges that conflict or leave invalid records. Worktrees read approvals from the main project's ledger, never their branch copy. Every change is an event in `.agent-dev/operation/events.jsonl`, so a restarted CTO session resumes from it.

In Claude Code, workers are background subagents. A background agent's completion reaches your main session, so the CEO forwards each Tech Lead's completion to the CTO (`solo swarm` holds the agent tree the hook records) and keeps the operation's heartbeat; Tech Leads and the Product Manager run their own children as parallel foreground waves. The tree is CEO → CTO → Tech Lead → Developer, within the default `CLAUDE_CODE_MAX_SUBAGENT_SPAWN_DEPTH` of three. When approved intent changes mid-operation, assignments built on it show as `invalidated` and are cancelled while unaffected work continues; `solo impact` lists what a change touches. With `dispatch: central`, for hosts without nesting, only the CTO starts agents and routes reviews. The CTO's operating contract, supervision rules, worker rules, rationalizations and measurable definition of success are in [`playbook/operation.md`](playbook/operation.md); `solo metrics` reports the operation's completion, replacement and integration-failure rates and human interventions per accepted item.

## Issues and domain context

`/setup` picks the issue tracker. Skills file defects, unrepaired findings, verification gaps, deferred decisions and harness proposals there, and read the open issues before refining or building.

- **GitHub** is the source of truth for its issues. Agents use `gh` with labels (`solo:feature`, `solo:defect`, `solo:gap`, `solo:decision`, `solo:follow-up`, `solo:harness`), native blocking and sub-issues. `solo sync-issues` mirrors every labelled issue into `.agent-dev/issues/GH-<number>.md`, so agents read issue context without the network and `solo validate` checks each issue's links offline. Add a `solo:<type>` label to bring a human-filed issue into the workflow.
- **Local markdown** keeps one validated file per issue in `.agent-dev/issues/`.
- **GitLab** uses `glab`; its issues are not mirrored, so only the format of references to them is checked.

Every feature also gets a `feature` issue: a short description of the feature for its users, with links to its PFS, VFS and feature-map row. The Product Analyst creates it while the PFS is a draft; `/setup` offers to create the missing ones for existing features. It holds no verification state, verification never updates it, and it closes only when the human records that the feature has shipped: an acceptance of the feature that covers `ship`, or a `decision` approval for the issue. A feature may have several feature issues under a main one, and its gaps, defects and decisions may be sub-issues. The feature map's `Feature issues` column is the only place a feature links to them, so linking never changes an approved spec.

Agents reconcile issues themselves: they close what a run resolved, keep labels, blockers and parents current, and settle what a recorded approval decided. In Claude Code the hook refreshes the GitHub mirror after every successful tracker write. Issues link both ways: an issue names its feature, requirements and blockers, and the PFS `Issues` line, the VFS `Issue` column and `issue_refs` in run plans and replay sessions cite issues. Closing an issue as wontfix, or settling a decision, cites the human's `decision` approval for that issue ID. `Filing: draft-only` keeps agents from writing to a remote tracker; they leave drafts in `.agent-dev/issue-drafts/` instead. `.agent-dev/domain.md` points every skill at the glossary and ADRs. The tracker file records the `Template version` it was written from, and `validate` warns when a newer template has changed the conventions; run `/setup` again to pick them up.

## Enforcement

The record checker (Node 26 or later, no dependencies) checks the records mechanically. It is the `solo` command when installed from npm, and `solo-check.mjs` in each skill's `scripts/` folder and in `runtime/`; both take the same commands, described in [The solo command](#the-solo-command).

`validate` rejects, among other things: an approved spec without a matching human approval or changed since approval; a verified claim, slice or replay session without its revision or with evidence that does not exist; a feature folder missing from the index; an interop flag that is not a YAML boolean; `developer_acceptance_required: false`; a retired mechanism without measurements; an active mechanical architecture rule without a check command; an issue tracker without a known `Tracker`, a `Filing` policy or, for GitHub and GitLab, a `Repository`; a local or mirrored GitHub issue with an unknown status, type, feature, requirement or blocker, a blocked issue that names no blocker, a closed issue without a resolution, or a wontfix or settled decision without the human's `decision` approval; an issue cited by a PFS `Issues` line, a VFS `Issue` column, a slice's or replay session's `issue_refs` that does not exist; a slice marked verified or accepted while an open defect issue covers one of its requirements; a feature issue without a feature, description or `## Feature records`, or with evidence, checklists or requirement-status tables; a `Feature issues` cell listing a non-feature issue or another feature's issue; a PFS `Issues` line citing a feature issue; a shipped feature issue without the human's `decision` approval or an acceptance covering `ship`; a parent issue that does not exist; a verification check with a proof mode, or a prerequisite with a provision, outside the known set, or an unavailable prerequisite without its gap issue; a check record whose status contradicts its exit code or whose log changed; a verified claim or slice citing a failed check, or a claim citing a check recorded at another revision; an accepted slice without the human's `acceptance` approval for its feature; friction events without the fields their type needs.

The Claude Code plugin also installs hooks (`hooks/hooks.json`), active only in projects that have `.agent-dev/` or `.features/`:

- **PreToolUse** denies Write, Edit, MultiEdit and NotebookEdit on `.agent-dev/approvals.jsonl` and `.agent-dev/approval-uses.jsonl`, and on their copies in operation worktrees, resolving symlinks, hard links and case variants. It requires a usable human approval, granted for the manifest's current revision, each time a Bash command runs an interop tool whose manifest sets `developer_approval_required: true` (or a missing or malformed flag), and records the use. It blocks manifest edits that loosen a tool's authority without an `interop-permission` approval. When `.agent-dev/issue-tracker.md` sets `Filing: draft-only` for GitHub or GitLab, it blocks `gh` and `glab` commands that write issues or labels, and it blocks hand edits to the `GH-<number>.md` mirror files. Before every Bash command it snapshots the ledger.
- **PostToolUse / PostToolUseFailure** compare the ledger with that snapshot after every Bash command. Any change other than appended uses is restored and reported to Claude, whatever made it: a redirection, a script, `solo approve` run by the agent, or a git operation. After a successful `gh` command that writes to a GitHub tracker, PostToolUse also refreshes the issue mirror, outside the sandbox, so agents never sync by hand.
- **Stop** runs `solo-check validate` and asks Claude to continue, once, while records are invalid.
- **SubagentStop** applies to operation workers only: it asks a worker to continue, once, until its last message carries an `SOLO-REPORT` line and any `done` matches its worktree, then records the stop in the operation log.

Reading approval records is never restricted: use the Read tool, any shell command, or `solo approvals` and `solo approval-status`.

### Trust boundary

The agent's shell runs with your operating-system permissions, so the hooks are guards, not a security boundary. The Bash check cannot see processes that outlive the command, Monitor commands, MCP tools or changes made outside Claude Code. Without a sandbox, an agent could also alter the hook's snapshot store. For an operating-system boundary, the project's `.claude/settings.json` needs at least [`templates/claude-settings.json`](templates/claude-settings.json):

```json
{
  "permissions": { "deny": ["Edit(/.agent-dev/approvals.jsonl)", "Edit(/.agent-dev/approval-uses.jsonl)"] },
  "sandbox": {
    "enabled": true,
    "allowUnsandboxedCommands": false,
    "excludedCommands": ["solo operation assign *", "solo operation commit *", "solo operation integrate *", "solo operation base *"],
    "filesystem": { "denyWrite": [".agent-dev/approvals.jsonl", ".agent-dev/approval-uses.jsonl"] }
  }
}
```

(The real lists also protect the CEO's records under `.agent-dev/ceo/`; `solo claude-settings` prints them in full.) The excluded commands create, commit in and update the operation's git worktrees, without running the project's git hooks: the sandbox makes `.git/worktrees` read-only, so they run outside it, and only as the installed `solo` command on its own.

With these settings, Bash commands run in Claude Code's sandbox and cannot write the ledger, and the agent cannot rerun a command outside the sandbox. Hooks and your own terminal stay outside the sandbox, so `solo approve` and use recording keep working. Git operations that rewrite the ledger, such as checkout or pull, then fail inside the sandbox, so run those yourself.

Plugins cannot install settings, so `/setup` writes them. `solo claude-settings [--local-servers]` prints your existing `.claude/settings.json` with everything SoloFactory needs merged in, keeping every key and list entry you already have and naming on stderr any value it replaces. Beyond the base above, it adds:

- **`sandbox.excludedCommands`** for a GitHub or GitLab tracker. Inside the sandbox, `gh` and `glab` cannot use your login (on macOS, the keychain and the system TLS trust service), so the tracker commands that the tracker file prescribes run outside it: `gh repo view`, `gh label list|create`, `gh issue list|view|create|edit|comment|close` (and the `glab` equivalents), plus `solo sync-issues` on GitHub. With `Filing: draft-only` only the read commands are listed, so an agent never gets an unsandboxed write; the hook blocks the writes as well. A call leaves the sandbox only when every command in it matches, so agents run each tracker command on its own and pass issue bodies through files under `$TMPDIR` rather than pipes. `solo sync-issues` must be the installed `solo` command: a path to `solo-check.mjs` in the settings would only work on one machine.
- **`sandbox.network.allowLocalBinding: true`**, with `--local-servers`, when verification starts dev or preview servers. On macOS, sandboxed commands otherwise cannot listen on a port; the setting also lets them connect to any local port, so it is opt-in. It has no effect on Linux.

`sandbox.enableWeakerNetworkIsolation` is not needed: Claude Code documents it for Go tools such as `gh` behind a TLS-intercepting proxy with a custom CA, and otherwise recommends excluding those tools, which the entries above do.

Commit `.claude/settings.json` for the plugin and the approval ledger (`.agent-dev/approvals.jsonl` and `.agent-dev/approval-uses.jsonl`) for every host. `validate` checks approved specs, closed decisions and exceptions against the ledger. Skills installed alone have no deterministic host enforcement. See [enforcement by host](docs/hosts.md#trust-boundaries).

## The solo command

```
solo validate [--root DIR] [--json]                 # every record; exit 1 on errors
solo stale [--root DIR] [--since REV] [--json]      # verified claims whose source entry points changed; unmapped changes (needs git)
solo metrics [--root DIR] [--json]                  # friction, human involvement and run metrics as rates with numerators and denominators
solo hash FILE [--json]                             # the Revision to set in a planned.md or verification.md
solo record --run RUN --check NAME [--requirements IDS] [--slice ID] [--timeout SECONDS] [--root DIR] [--json] -- COMMAND [ARGS...]
                                                   # run a check and record its result as evidence; exits with the command's code
solo acceptance --feature IDS [--root DIR] [--json] # what acceptance still needs from agents and from the human; exit 1 while agents have work
solo backlog [--root DIR] [--json]                  # backlog items with derived status, frontier, refinement queue, ownership overlaps
solo operation status|assign|attach|note|release|integrate|pause|resume [options] [--root DIR] [--json]
                                                   # the CTO's operation bookkeeping (solo operation --help)
solo lifecycle [--root DIR] [--json]                # what happens next, each action with the manager that owns it (the CEO's routing)
solo impact (--feature ID | --contract ID) [--root DIR] [--json]   # items, contracts, assignments and verified claims a change touches
solo decision next-id|open|payload|predict|decide|status|history [ID] [options] [--root DIR] [--json]
                                                   # neutral decision packets, frozen payloads, shadow predictions, delegated decisions
solo calibration [--root DIR] [--json]              # each predictor against your neutral answers, per cohort and matched
solo delegation [--root DIR] [--json]               # whether the CEO's delegation is in force, trust and revocations
solo provenance [--since REV] [--root DIR] [--json] # product commits by agents, by you (voluntary or corrective) or unknown
solo swarm [--agent ID] [--root DIR] [--json]       # agent tree including explicitly reported sessions
solo swarm start HOST:SESSION ROLE [HOST:PARENT]
solo swarm stop HOST:SESSION
solo host --help                                    # project integrations, sessions, handovers and formal decisions
solo sync-issues [--root DIR] [--json]              # mirror solo-labelled GitHub issues into .agent-dev/issues/ (needs gh; read-only on GitHub)
solo claude-settings [--local-servers] [--root DIR] [--json]   # .claude/settings.json merged with the settings SoloFactory needs (read-only)
solo approval-status --kind KIND --target ID [--revision REV] [--id ID] [--covers OP] [--root DIR] [--json]
                                                   # the usable approval, or why none is; exit 1 if none
solo approvals [--kind KIND] [--target ID] [--root DIR] [--json]   # every approval record and its validity
solo approve --kind KIND --target IDS [--by NAME] [--revision REV] [--scope TEXT] [--covers OPS]
            [--uses N] [--expires ISO-DATETIME] [--root DIR] [--json]   # human only
solo --help | solo <command> --help | solo help <command> | solo --version
```

Without `--root`, a command acts on the nearest directory at or above the current one that holds `.agent-dev/` or `.features/`, so it works from any subdirectory of the project. `--json` prints machine-readable output; for `approve` it is the record that was written. Unknown commands, options and extra arguments are rejected.

| Exit code | Meaning |
|---|---|
| 0 | Success |
| 1 | The check found problems: `validate` errors, `stale` claims, no usable approval for `approval-status`, an invalid ledger for `approvals`, or objective work left for `acceptance` (`record` instead exits with its command's code) |
| 2 | Invalid arguments |
| 3 | No usable context: Node older than 26, no SoloFactory project, an incompatible record format, a missing file or no git repository |

Representative workflows:

```
# approve a Planned Feature Spec, then set the printed header lines in planned.md
solo approve --kind pfs --target F-001
solo validate

# allow one run of a gated interop tool
solo approve --kind interop-invocation --target seed-data --scope "seed 3 rows"

# record a check as evidence for a requirement
solo record --run R-20261211-1 --check export-tests --requirements F-001.R1 -- npm test -- export

# in CI: fail on invalid records or stale verified claims
solo validate --json > solo-validate.json
solo stale --since origin/main
```

**Versions and record format.** The CLI, the plugin and the skills share one version number (`solo --version`). Records have a format version, currently 1, printed by `solo --version`. A project may pin its format in `.agent-dev/solo.json` as `{"format": 1}`; without that file it is format 1. A runtime that finds a newer format than it supports refuses to read or write the project (exit 3, and a `validate` error that the Stop hook reports), so update the CLI and the plugin together.

## Approvals

The human records approvals in their own terminal, not through the agent:

```
solo approve --kind pfs --target F-001
solo approve --kind interop-invocation --target seed-data --scope "seed 3 rows"
```

Without the `solo` command, run `node <plugin>/runtime/solo-check.mjs approve …` with the same options.

Kinds: `pfs`, `strategy`, `run-config`, `interop-invocation` (one use by default), `interop-permission`, `exception`, `decision`, `acceptance`, `mission`, `contract`, `vision`, `delegation` and `reversal` (of a delegated decision, `DD-NNNN`). `--expires` and `--uses` bound an approval. For specs, the command prints the `Status`, `Revision` and `Approval` lines to set. An approval binds the revision it approves, so `approve` refuses a revision-bound kind or an `interop-invocation` whose record does not exist yet.

One decision may authorize several things, but only those it names:

```
solo approve --kind acceptance --target F-001 --covers merge,ship --scope "export and dialog"
solo approve --kind decision --target I-0007,I-0008 --scope "keep CSV only"
```

An `acceptance` records the git revision you accepted (HEAD unless `--revision` says otherwise). `--covers merge` lets agents merge exactly that revision, and `--covers ship` lets them close the feature's feature issues as shipped; without them, acceptance authorizes neither. A comma-separated `--target` writes one record per target. `/accept` tells you which command to run, and finds the result itself.

Agents find approvals themselves; you never relay an ID:

```
$ solo approval-status --kind pfs --target F-001
valid A-20261210T120000Z-0a1b2c3d (pfs F-001 @ sha256:0123456789abcdef) decided by Human Name at 2026-12-10T12:00:00.000Z
```

With `--json` the result carries `status`, `valid`, `kind`, `target`, `revision`, the `approval` record, `uses_remaining`, every `candidates` record with the reasons it was rejected, and `ledger_problems`.

`solo-check` decides validity from the ledger alone:

- An approval matches its kind and target.
- `pfs`, `strategy`, `mission`, `contract`, `vision` and `delegation` approvals must carry the record's current revision. `interop-invocation` approvals carry the manifest's revision; records from before 0.6.0 have none and are not revision-bound.
- It must not have expired or used up its uses.
- With `--covers`, it must name that operation.
- Status `stale`, `expired`, `exhausted`, `not-covered`, `scope-mismatch` (the ID belongs to another kind or target) or `missing` explains a rejection.
- A malformed record (`malformed`) or a duplicated ID (`ambiguous`) is never usable. An unreadable ledger, or a use of an unknown approval (`ledger-invalid`), makes every approval unusable until you repair it.

Only the SoloFactory hook records uses. To withdraw an approval early, set its `expires_at` to the current time; deleting a line that has recorded uses invalidates the whole ledger.

## Host requirements

SoloFactory stores the project records and checks policy. Hosts supply agent sessions, inference, tools and native permission controls. Claude Code uses the plugin and sandbox. Codex, OpenCode and Antigravity use their own adapters and a trusted operator for protected actions. See the [trust boundaries](docs/hosts.md#trust-boundaries) before enabling writes. Skills alone cannot enforce policy or launch workers. No particular inference provider or product framework is required.

## Project-local state

The layout `solo` reads:

```
.features/index.md
.features/<feature-id>/planned.md
.features/<feature-id>/verified.md
.features/<feature-id>/verification.md
.agent-dev/solo.json                                # optional: {"format": 1}
.agent-dev/config.yaml
.agent-dev/approvals.jsonl                         # written only by solo approve
.agent-dev/approval-uses.jsonl                     # appended only by the hook
.agent-dev/runs/<run-id>/plan.yaml
.agent-dev/runs/<run-id>/events.jsonl
.agent-dev/runs/<run-id>/metrics.json
.agent-dev/evidence/<run-id>/<session-id>.replay.yaml
.agent-dev/evidence/<run-id>/<check>-<time>.check.json   # and .log: written only by solo record
.agent-dev/friction.csv
.agent-dev/issue-tracker.md                        # written by /setup
.agent-dev/domain.md                               # written by /setup
.agent-dev/issues/I-NNNN-<slug>.md                 # local tracker
.agent-dev/issues/GH-<number>.md                   # GitHub tracker: read-only mirror written by solo sync-issues
.agent-dev/issue-drafts/<slug>.md                  # remote tracker with Filing: draft-only
.agent-dev/harness-mechanisms.yaml
.agent-dev/refined-vision.md                       # discovery: the approved refined vision; the original stays where you keep it
.agent-dev/decisions/D-NNNN.md                     # decision records: exploration and the neutral packet (local by default)
.agent-dev/delegation.yaml                         # your standing delegation to the CEO, once you approve it
.agent-dev/predictors.yaml                         # the shadow predictors: the CEO's model and an optional external model
.agent-dev/ceo/packets.jsonl                       # append-only: packets as logged by solo decision open
.agent-dev/ceo/payloads/<sha256>.json              # content-addressed: the frozen payload every predictor receives
.agent-dev/ceo/predictions-ceo.jsonl               # sealed by the runtime, the CEO model's predictions and failures
.agent-dev/ceo/predictions-external.jsonl          # sealed by the runtime, the external model's predictions and failures
.agent-dev/ceo/predictor-inputs/<sha256>.txt       # the exact serialized model input, where it differs from the request
.agent-dev/ceo/outcomes.jsonl                      # your answers to packets
.agent-dev/ceo/prediction-stamps.jsonl             # when each prediction existed
.agent-dev/ceo/delegated-decisions.jsonl           # CEO decisions (DD-NNNN) and audit draws
.agent-dev/ceo/swarm.jsonl                         # native sessions, observed models and tool calls
.agent-dev/ceo/reported-swarm.jsonl                # reported sessions without native lifecycle events
.agent-dev/ceo/agent-commits.jsonl                 # commits agents created
.agent-dev/host.local.json                         # local host choice and session bindings, excluded from shared history
.agent-dev/mission.md                              # operation: the approved mission and operating envelope
.agent-dev/backlog.yaml                            # operation: items, typed dependencies and ownership
.agent-dev/contracts/C-<n>.md                      # operation: agreed shared interfaces
.agent-dev/operation/events.jsonl                  # append-only assignment, supervision and integration events
.agent-dev/worktrees/<item>/                       # operation: one git worktree per item (git-excluded)
.agent-dev/architecture-rules.yaml
.agent-dev/interop/<tool-id>.yaml
.agent-dev/audits/<audit-id>/
```

Version-control approved contracts, approvals and the feature map. Store sensitive transcripts and large evidence artifacts separately with appropriate access controls. Create records only when useful.

## Runtime status

SoloFactory runs locally through the CLI and the selected host. No separate service is required. Verify the [tested host capabilities](docs/hosts.md#verification), project permissions, model mappings, dispatch and evidence capture before relying on automation.

## Contributing

`playbook/`, `templates/`, `skills/*/SKILL.md`, `agents/` and `runtime/` hold the canonical material. `hosts/` contains adapters, host guidance and packaging. Each skill carries generated copies in `references/`, `assets/` and `scripts/` so that it works when installed alone. Never edit those copies.

```
node scripts/sync.mjs              # regenerate after editing playbook/, templates/ or runtime/
node scripts/sync.mjs --check      # stale copies, broken links, frontmatter, template syntax, unknown skill names, versions
npm test                           # checker, CLI, hooks, sync, and npm pack + install of the CLI
npm run probe -- codex             # optional native discovery probe, see docs/hosts.md
claude plugin validate .
```

CI (`.github/workflows/check.yml`) runs the sync check and the tests on Linux, macOS and Windows with Node 26.

To release, set the version in `runtime/solo-lib.mjs` (`SOLO_VERSION`), `package.json` and `.claude-plugin/plugin.json` (the sync check enforces that they match), run `node scripts/sync.mjs`, and tag the commit `v<version>`. Raise `FORMAT_VERSION` only when a record format changes incompatibly.

A new skill also needs an entry in [the shared catalog](hosts/catalog.mjs). See [adding a host](docs/hosts.md#adding-a-host) for the adapter contract.

## Acknowledgements

Inspired by the work of Addy Osmani, Lauren Tan and Matt Pocock.

## License

[MIT](LICENSE)
