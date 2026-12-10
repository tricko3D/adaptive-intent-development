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

**The `solo` command (any terminal, no Claude Code needed)**

Needs Node 26 or later. Installed from GitHub; the package is not on the npm registry.

```
npm install -g github:tricko3D/solofactory          # latest main
npm install -g github:tricko3D/solofactory#v0.5.0   # a tag, branch or commit
solo --version
```

- **Update:** run the same install command again (or with a newer tag).
- **Uninstall:** `npm uninstall -g solofactory`
- **Offline or pinned copy:** in a clone, `npm pack` writes `solofactory-<version>.tgz`; install it with `npm install -g ./solofactory-<version>.tgz`.

The CLI runs the same `runtime/solo-check.mjs` that the plugin and the skills run, so `solo <command>` and `node solo-check.mjs <command>` behave identically. See [The solo command](#the-solo-command).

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

The record checker (Node 26 or later, no dependencies) checks the records mechanically. It is the `solo` command when installed from npm, and `solo-check.mjs` in each skill's `scripts/` folder and in `runtime/`; both take the same commands, described in [The solo command](#the-solo-command).

`validate` rejects, among other things: an approved spec without a matching developer approval or changed since approval; a verified claim, slice or replay session without its revision or with evidence that does not exist; a feature folder missing from the index; an interop flag that is not a YAML boolean; `developer_acceptance_required: false`; a retired mechanism without measurements; an active mechanical architecture rule without a check command.

The Claude Code plugin also installs hooks (`hooks/hooks.json`), active only in projects that have `.agent-dev/` or `.features/`:

- **PreToolUse** blocks agent writes to `.agent-dev/approvals.jsonl` and `.agent-dev/approval-uses.jsonl` and agent runs of `solo approve` or `solo-check approve` under any of their names; a Bash command that names either file runs only if every part of it is an allowlisted read (`cat`, `head`, `tail`, `grep`, `jq`, `wc`, `diff`, `git log`/`show`/`diff`, `solo validate`, …) with no output redirection, substitution or subshell. It also requires one unused developer approval each time a Bash command runs an interop tool whose manifest sets `developer_approval_required: true` (or a missing or malformed flag), and blocks manifest edits that loosen a tool's authority without an `interop-permission` approval.
- **Stop** runs `solo-check validate` and asks Claude to continue, once, while records are invalid.

The hooks are a guard, not a sandbox: a process with unrestricted shell access can still change files by routes the hook does not recognise. Use Claude Code permission rules or a sandbox for hard isolation. Skills installed with `npx skills`, or used in another agent, get `solo-check` but not the hooks; there the approval gate is instruction-only.

## The solo command

```
solo validate [--root DIR] [--json]                 # every record; exit 1 on errors
solo stale [--root DIR] [--since REV] [--json]      # verified claims whose source entry points changed; unmapped changes (needs git)
solo metrics [--root DIR] [--json]                  # friction and run metrics as rates with numerators and denominators
solo hash FILE [--json]                             # the Revision to set in a planned.md or verification.md
solo approve --kind KIND --target ID [--by NAME] [--revision REV] [--scope TEXT]
            [--uses N] [--expires ISO-DATETIME] [--root DIR] [--json]   # developer only
solo --help | solo <command> --help | solo help <command> | solo --version
```

Without `--root`, a command acts on the nearest directory at or above the current one that holds `.agent-dev/` or `.features/`, so it works from any subdirectory of the project. `--json` prints machine-readable output; for `approve` it is the record that was written. Unknown commands, options and extra arguments are rejected.

| Exit code | Meaning |
|---|---|
| 0 | Success |
| 1 | The check found problems: `validate` errors or `stale` claims |
| 2 | Invalid arguments |
| 3 | No usable context: Node older than 26, no SoloFactory project, an incompatible record format, a missing file or no git repository |

Representative workflows:

```
# approve a Planned Feature Spec, then set the printed header lines in planned.md
solo approve --kind pfs --target F-001
solo validate

# allow one run of a gated interop tool
solo approve --kind interop-invocation --target seed-data --scope "seed 3 rows"

# in CI: fail on invalid records or stale verified claims
solo validate --json > solo-validate.json
solo stale --since origin/main
```

**Versions and record format.** The CLI, the plugin and the skills share one version number (`solo --version`). Records have a format version, currently 1, printed by `solo --version`. A project may pin its format in `.agent-dev/solo.json` as `{"format": 1}`; without that file it is format 1. A runtime that finds a newer format than it supports refuses to read or write the project (exit 3, and a `validate` error that the Stop hook reports), so update the CLI and the plugin together.

## Approvals

The developer records approvals in their own terminal, not through the agent:

```
solo approve --kind pfs --target F-001
solo approve --kind interop-invocation --target seed-data --scope "seed 3 rows"
```

Without the `solo` command, run `node <plugin>/runtime/solo-check.mjs approve …` with the same options.

Kinds: `pfs`, `strategy`, `run-config`, `interop-invocation` (one use by default), `interop-permission`, `exception`, `decision`. `--expires` and `--uses` bound an approval. For specs, the command prints the `Status`, `Revision` and `Approval` lines to set.

## Host requirements

The host supplies execution, persistence, tool dispatch and evidence capture. In Claude Code, the plugin's hooks enforce approvals as described above; elsewhere, approval enforcement is the host's job. Skills alone cannot launch workers. No particular provider, framework or programming language is required.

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

`playbook/`, `templates/` and `runtime/` are the sources of truth; `bin/solo.mjs` only starts `runtime/solo-check.mjs`. Each skill carries generated copies in `references/`, `assets/` and `scripts/` so that it works when installed alone. Never edit those copies.

```
node scripts/sync.mjs              # regenerate after editing playbook/, templates/ or runtime/
node scripts/sync.mjs --check      # stale copies, broken links, frontmatter, template syntax, unknown skill names, versions
npm test                           # checker, CLI, hooks, sync, and npm pack + install of the CLI
claude plugin validate .
```

CI (`.github/workflows/check.yml`) runs the sync check and the tests on Linux, macOS and Windows with Node 26.

To release, set the version in `runtime/solo-lib.mjs` (`SOLO_VERSION`), `package.json` and `.claude-plugin/plugin.json` (the sync check enforces that they match), run `node scripts/sync.mjs`, and tag the commit `v<version>`. Raise `FORMAT_VERSION` only when a record format changes incompatibly.

A new skill also needs an entry in `scripts/sync.mjs`.

## Acknowledgements

Inspired by the work of Addy Osmani, Laurent Tan and Matt Pocock.

## License

[MIT](LICENSE)
