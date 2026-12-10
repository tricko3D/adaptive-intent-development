# SoloFactory

An adaptive agentic development methodology bridging vibe coding and spec-driven development through human-defined intent, autonomous execution, evidence-based verification, and continuously evolving harnesses.

Humans establish intent. Agents determine execution. Verification establishes correctness. Evidence improves the harness.

## Install

Use one of the two methods per agent. Installing both gives you every skill twice.

**Claude Code (plugin, namespaced as `/solo:*`)**

```
/plugin marketplace add tricko3D/solofactory
/plugin install solo@solofactory
```

**Any agent (Claude Code, Codex, Cursor and others), via [`skills`](https://github.com/vercel-labs/skills)**

```
npx skills@latest add tricko3D/solofactory --skill '*'
```

Add `-a <agent>` to pick the agent and `-g` to install for all projects. Install the whole set: `build` depends on its sibling skills.

From a local clone, use `/plugin marketplace add ./path/to/clone` or `npx skills@latest add ./path/to/clone`.

With `npx skills`, the skills are not namespaced, so `code-review` replaces Claude Code's built-in `/code-review`, and may clash with another library's `code-review` or `build`. Use the plugin if that matters.

## Lifecycle

Intent → `/refine` → `/refine-verification` → `/build [slice <id-or-description>]` → reconciliation → developer acceptance.

Plugin installs prefix each command with `solo:`, for example `/solo:refine`.

Refinement establishes approved behaviour, authority, acceptance criteria, effort and execution expectations. Build coordinates implementation, verification, risk-based review and feature-map maintenance. `/code-review` and `/e2e-review` can also be invoked directly.

`/improve-harness` addresses observed friction. `/audit-harness` challenges existing mechanisms and recalibrates them as models change. Both preserve invariants and require evidence for changes.

## Skills

| Skill | Invoked by | Responsibility |
|---|---|---|
| `refine` | You | Resolve intent, decisions, authority and task execution profiles. |
| `refine-verification` | You | Establish verification strategy and proof requirements. |
| `build` | You | Implement and verify approved scope. |
| `orchestrate` | Agent, from build | Coordinate execution and persistent state. |
| `code-review` | You or agent | Challenge material correctness and quality claims. |
| `e2e-review` | You or agent | Explore real application behaviour. |
| `maintain-feature-map` | Agent or you | Maintain observed behaviour and verification drivers. |
| `interop-tools` | Agent or you | Build composable application capabilities with enforced approval boundaries. |
| `improve-harness` | You | Improve the harness using observed friction and metrics. |
| `audit-harness` | You | Test assumptions and propose simplification or recalibration. |

The "You" restriction relies on `disable-model-invocation`, which not every agent honours.

## Enforcement

`solo-check` (Node 22 or later, no dependencies; shipped in each skill's `scripts/` folder and in `runtime/`) checks the records mechanically:

```
node solo-check.mjs validate [--root DIR]        # every record; exit 1 on errors
node solo-check.mjs stale [--since REV]          # verified claims whose source entry points changed; unmapped changes
node solo-check.mjs metrics                      # friction and run metrics as rates with numerators and denominators
node solo-check.mjs hash .features/F-001/planned.md
node solo-check.mjs approve --kind pfs --target F-001   # developer only
```

`validate` rejects, among other things: an approved spec without a matching developer approval or changed since approval; a verified claim, slice or replay session without its revision or with evidence that does not exist; a feature folder missing from the index; an interop flag that is not a YAML boolean; `developer_acceptance_required: false`; a retired mechanism without measurements; an active mechanical architecture rule without a check command.

The Claude Code plugin also installs hooks (`hooks/hooks.json`), active only in projects that have `.agent-dev/` or `.features/`:

- **PreToolUse** blocks agent writes to `.agent-dev/approvals.jsonl` and `.agent-dev/approval-uses.jsonl` and agent runs of `solo-check approve`; a Bash command that names either file runs only if every part of it is an allowlisted read (`cat`, `head`, `tail`, `grep`, `jq`, `wc`, `diff`, `git log`/`show`/`diff`, `solo-check validate`, …) with no output redirection, substitution or subshell. It also requires one unused developer approval each time a Bash command runs an interop tool whose manifest sets `developer_approval_required: true` (or a missing or malformed flag), and blocks manifest edits that loosen a tool's authority without an `interop-permission` approval.
- **Stop** runs `solo-check validate` and asks Claude to continue, once, while records are invalid.

The hooks are a guard, not a sandbox: a process with unrestricted shell access can still change files by routes the hook does not recognise. Use Claude Code permission rules or a sandbox for hard isolation. Skills installed with `npx skills`, or used in another agent, get `solo-check` but not the hooks; there the approval gate is instruction-only.

## Approvals

The developer records approvals in their own terminal, not through the agent:

```
node <plugin>/runtime/solo-check.mjs approve --kind pfs --target F-001
node <plugin>/runtime/solo-check.mjs approve --kind interop-invocation --target seed-data --scope "seed 3 rows"
```

Kinds: `pfs`, `strategy`, `run-config`, `interop-invocation` (one use by default), `interop-permission`, `exception`, `decision`. `--expires` and `--uses` bound an approval. For specs, the command prints the `Status`, `Revision` and `Approval` lines to set.

## Host requirements

The host supplies execution, persistence, tool dispatch and evidence capture. In Claude Code, the plugin's hooks enforce approvals as described above; elsewhere, approval enforcement is the host's job. Skills alone cannot launch workers. No particular provider, framework or programming language is required.

## Project-local state

The layout `solo-check` reads:

```
.features/index.md
.features/<feature-id>/planned.md
.features/<feature-id>/verified.md
.features/<feature-id>/verification.md
.agent-dev/config.yaml
.agent-dev/approvals.jsonl                         # written only by solo-check approve
.agent-dev/approval-uses.jsonl                     # written only by the hook
.agent-dev/runs/<run-id>/plan.yaml
.agent-dev/runs/<run-id>/events.jsonl
.agent-dev/runs/<run-id>/metrics.json
.agent-dev/evidence/<run-id>/<session-id>.replay.yaml
.agent-dev/friction.csv
.agent-dev/harness-mechanisms.yaml
.agent-dev/architecture-rules.yaml
.agent-dev/interop/<tool-id>.yaml
.agent-dev/audits/<audit-id>/
```

Version-control approved contracts, approvals and the feature map. Store sensitive transcripts and large evidence artifacts separately with appropriate access controls. Create records only when useful.

## Runtime status

SoloFactory provides skills, templates, a record checker and Claude Code hooks, not a deployed runtime. Effort mappings, execution estimates, limits, review policies and host integrations require project-specific approval and calibration. Validate the runtime's dispatch, permissions, time reporting and evidence capture before relying on automation.

## Contributing

`playbook/`, `templates/` and `runtime/` are the sources of truth. Each skill carries generated copies in `references/`, `assets/` and `scripts/` so that it works when installed alone. Never edit those copies.

```
node scripts/sync.mjs              # regenerate after editing playbook/, templates/ or runtime/
node scripts/sync.mjs --check      # stale copies, broken links, frontmatter, template syntax, unknown skill names
node --test tests/solo.test.mjs     # checker, hooks and sync behaviour
claude plugin validate .
```

CI (`.github/workflows/check.yml`) runs the first three on Node 22 and 24.

A new skill also needs an entry in `scripts/sync.mjs`.

## Acknowledgements

Inspired by the work of Addy Osmani, Laurent Tan and Matt Pocock.

## License

[MIT](LICENSE)
