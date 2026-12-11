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

With `npx skills`, the skills are not namespaced, so `code-review` replaces Claude Code's built-in `/code-review`, and may clash with another library's `code-review`, `build` or `setup`. Use the plugin if that matters.

**The `solo` command (any terminal, no Claude Code needed)**

Needs Node 26 or later. Installed from GitHub; the package is not on the npm registry.

```
npm install -g github:tricko3D/solofactory          # latest main
npm install -g github:tricko3D/solofactory#v0.8.0   # a tag, branch or commit
solo --version
```

- **Update:** run the same install command again (or with a newer tag).
- **Uninstall:** `npm uninstall -g solofactory`
- **Offline or pinned copy:** in a clone, `npm pack` writes `solofactory-<version>.tgz`; install it with `npm install -g ./solofactory-<version>.tgz`.

The CLI runs the same `runtime/solo-check.mjs` that the plugin and the skills run, so `solo <command>` and `node solo-check.mjs <command>` behave identically. See [The solo command](#the-solo-command).

## Lifecycle

`/setup` (once per project) → intent → `/refine` → `/refine-verification` → `/build [slice <id-or-description>]` → reconciliation → developer acceptance.

Plugin installs prefix each command with `solo:`, for example `/solo:refine`.

Setup records where the project tracks issues, whether agents may file them, and where its glossary and ADRs live. Refinement establishes approved behaviour, authority, acceptance criteria, effort and execution expectations. Build coordinates implementation, verification, risk-based review and feature-map maintenance. `/code-review` and `/e2e-review` can also be invoked directly.

`/improve-harness` addresses observed friction. `/audit-harness` challenges existing mechanisms and recalibrates them as models change. Both preserve invariants and require evidence for changes.

## Skills

| Skill | Invoked by | Responsibility |
|---|---|---|
| `setup` | You | Configure the issue tracker, filing authority and domain docs, and offer issues for features that already exist. |
| `refine` | You | Resolve intent, decisions, authority and task execution profiles. |
| `refine-verification` | You | Establish verification strategy and proof requirements. |
| `build` | You | Implement and verify approved scope. |
| `orchestrate` | Agent, from build | Coordinate execution and persistent state. |
| `tdd` | Agent, from build, or you | Build test-first at agreed seams with independent expected values. |
| `code-review` | You or agent | Challenge material correctness and quality claims. |
| `e2e-review` | You or agent | Explore real application behaviour. |
| `maintain-feature-map` | Agent or you | Maintain observed behaviour and verification drivers. |
| `interop-tools` | Agent or you | Build composable application capabilities with enforced approval boundaries. |
| `improve-harness` | You | Improve the harness using observed friction and metrics. |
| `audit-harness` | You | Test assumptions and propose simplification or recalibration. |

The "You" restriction relies on `disable-model-invocation`, which not every agent honours.

## Issues and domain context

`/setup` picks the issue tracker. Skills file defects, unrepaired findings, verification gaps, deferred decisions and harness proposals there, and read the open issues before refining or building.

- **GitHub** is the source of truth for its issues. Agents use `gh` with labels (`solo:feature`, `solo:defect`, `solo:gap`, `solo:decision`, `solo:follow-up`, `solo:harness`), native blocking and sub-issues. `solo sync-issues` mirrors every labelled issue into `.agent-dev/issues/GH-<number>.md`, so agents read issue context without the network and `solo validate` checks each issue's links offline. Add a `solo:<type>` label to bring a human-filed issue into the workflow.
- **Local markdown** keeps one validated file per issue in `.agent-dev/issues/`.
- **GitLab** uses `glab`; its issues are not mirrored, so only the format of references to them is checked.

Every feature also gets a `feature` issue: a short description of the feature for its users, with links to its PFS, VFS and feature-map row. `/refine` creates it while the PFS is a draft; `/setup` offers to create the missing ones for existing features. It holds no verification state, verification never updates it, and it closes only when the developer records that the feature has shipped (a `decision` approval for the issue). A feature may have several feature issues under a main one, and its gaps, defects and decisions may be sub-issues. The feature map's `Feature issues` column is the only place a feature links to them, so linking never changes an approved spec.

Issues link both ways: an issue names its feature, requirements and blockers, and the PFS `Issues` line, the VFS `Issue` column and `issue_refs` in run plans and replay sessions cite issues. Closing an issue as wontfix, or settling a decision, cites the developer's `decision` approval for that issue ID. `Filing: draft-only` keeps agents from writing to a remote tracker; they leave drafts in `.agent-dev/issue-drafts/` instead. `.agent-dev/domain.md` points every skill at the glossary and ADRs. The tracker file records the `Template version` it was written from, and `validate` warns when a newer template has changed the conventions; run `/setup` again to pick them up.

## Enforcement

The record checker (Node 26 or later, no dependencies) checks the records mechanically. It is the `solo` command when installed from npm, and `solo-check.mjs` in each skill's `scripts/` folder and in `runtime/`; both take the same commands, described in [The solo command](#the-solo-command).

`validate` rejects, among other things: an approved spec without a matching developer approval or changed since approval; a verified claim, slice or replay session without its revision or with evidence that does not exist; a feature folder missing from the index; an interop flag that is not a YAML boolean; `developer_acceptance_required: false`; a retired mechanism without measurements; an active mechanical architecture rule without a check command; an issue tracker without a known `Tracker`, a `Filing` policy or, for GitHub and GitLab, a `Repository`; a local or mirrored GitHub issue with an unknown status, type, feature, requirement or blocker, a blocked issue that names no blocker, a closed issue without a resolution, or a wontfix or settled decision without the developer's `decision` approval; an issue cited by a PFS `Issues` line, a VFS `Issue` column, a slice's or replay session's `issue_refs` that does not exist; a slice marked verified or accepted while an open defect issue covers one of its requirements; a feature issue without a feature, description or `## Feature records`, or with evidence, checklists or requirement-status tables; a `Feature issues` cell listing a non-feature issue or another feature's issue; a PFS `Issues` line citing a feature issue; a shipped feature issue without the developer's `decision` approval; a parent issue that does not exist.

The Claude Code plugin also installs hooks (`hooks/hooks.json`), active only in projects that have `.agent-dev/` or `.features/`:

- **PreToolUse** denies Write, Edit, MultiEdit and NotebookEdit on `.agent-dev/approvals.jsonl` and `.agent-dev/approval-uses.jsonl`, resolving symlinks, hard links and case variants. It requires a usable developer approval, granted for the manifest's current revision, each time a Bash command runs an interop tool whose manifest sets `developer_approval_required: true` (or a missing or malformed flag), and records the use. It blocks manifest edits that loosen a tool's authority without an `interop-permission` approval. When `.agent-dev/issue-tracker.md` sets `Filing: draft-only` for GitHub or GitLab, it blocks `gh` and `glab` commands that write issues or labels, and it blocks hand edits to the `GH-<number>.md` mirror files. Before every Bash command it snapshots the ledger.
- **PostToolUse / PostToolUseFailure** compare the ledger with that snapshot after every Bash command. Any change other than appended uses is restored and reported to Claude, whatever made it: a redirection, a script, `solo approve` run by the agent, or a git operation.
- **Stop** runs `solo-check validate` and asks Claude to continue, once, while records are invalid.

Reading approval records is never restricted: use the Read tool, any shell command, or `solo approvals` and `solo approval-status`.

### Trust boundary

The agent's shell runs with your operating-system permissions, so the hooks are guards, not a security boundary. The Bash check cannot see processes that outlive the command, Monitor commands, MCP tools or changes made outside Claude Code. Without a sandbox, an agent could also alter the hook's snapshot store. For an operating-system boundary, the project's `.claude/settings.json` needs at least [`templates/claude-settings.json`](templates/claude-settings.json):

```json
{
  "permissions": { "deny": ["Edit(/.agent-dev/approvals.jsonl)", "Edit(/.agent-dev/approval-uses.jsonl)"] },
  "sandbox": {
    "enabled": true,
    "allowUnsandboxedCommands": false,
    "filesystem": { "denyWrite": [".agent-dev/approvals.jsonl", ".agent-dev/approval-uses.jsonl"] }
  }
}
```

With these settings, Bash commands run in Claude Code's sandbox and cannot write the ledger, and the agent cannot rerun a command outside the sandbox. Hooks and your own terminal stay outside the sandbox, so `solo approve` and use recording keep working. Git operations that rewrite the ledger, such as checkout or pull, then fail inside the sandbox, so run those yourself.

Plugins cannot install settings, so `/setup` writes them. `solo claude-settings [--local-servers]` prints your existing `.claude/settings.json` with everything SoloFactory needs merged in, keeping every key and list entry you already have and naming on stderr any value it replaces. Beyond the base above, it adds:

- **`sandbox.excludedCommands`** for a GitHub or GitLab tracker. Inside the sandbox, `gh` and `glab` cannot use your login (on macOS, the keychain and the system TLS trust service), so the tracker commands that the tracker file prescribes run outside it: `gh repo view`, `gh label list|create`, `gh issue list|view|create|edit|comment|close` (and the `glab` equivalents), plus `solo sync-issues` on GitHub. With `Filing: draft-only` only the read commands are listed, so an agent never gets an unsandboxed write; the hook blocks the writes as well. A call leaves the sandbox only when every command in it matches, so agents run each tracker command on its own and pass issue bodies through files under `$TMPDIR` rather than pipes. `solo sync-issues` must be the installed `solo` command: a path to `solo-check.mjs` in the settings would only work on one machine.
- **`sandbox.network.allowLocalBinding: true`**, with `--local-servers`, when verification starts dev or preview servers. On macOS, sandboxed commands otherwise cannot listen on a port; the setting also lets them connect to any local port, so it is opt-in. It has no effect on Linux.

`sandbox.enableWeakerNetworkIsolation` is not needed: Claude Code documents it for Go tools such as `gh` behind a TLS-intercepting proxy with a custom CA, and otherwise recommends excluding those tools, which the entries above do.

Commit `.claude/settings.json` and the approval ledger (`.agent-dev/approvals.jsonl` and `.agent-dev/approval-uses.jsonl`). `validate` checks approved specs, closed decisions and exceptions against the ledger, so a clone without it fails, and a clone without the settings has no boundary. Skills installed with `npx skills`, or used in another agent, get `solo-check` but not the hooks; there the approval gate is instruction-only.

## The solo command

```
solo validate [--root DIR] [--json]                 # every record; exit 1 on errors
solo stale [--root DIR] [--since REV] [--json]      # verified claims whose source entry points changed; unmapped changes (needs git)
solo metrics [--root DIR] [--json]                  # friction and run metrics as rates with numerators and denominators
solo hash FILE [--json]                             # the Revision to set in a planned.md or verification.md
solo sync-issues [--root DIR] [--json]              # mirror solo-labelled GitHub issues into .agent-dev/issues/ (needs gh; read-only on GitHub)
solo claude-settings [--local-servers] [--root DIR] [--json]   # .claude/settings.json merged with the settings SoloFactory needs (read-only)
solo approval-status --kind KIND --target ID [--revision REV] [--id ID] [--root DIR] [--json]
                                                   # the usable approval, or why none is; exit 1 if none
solo approvals [--kind KIND] [--target ID] [--root DIR] [--json]   # every approval record and its validity
solo approve --kind KIND --target ID [--by NAME] [--revision REV] [--scope TEXT]
            [--uses N] [--expires ISO-DATETIME] [--root DIR] [--json]   # developer only
solo --help | solo <command> --help | solo help <command> | solo --version
```

Without `--root`, a command acts on the nearest directory at or above the current one that holds `.agent-dev/` or `.features/`, so it works from any subdirectory of the project. `--json` prints machine-readable output; for `approve` it is the record that was written. Unknown commands, options and extra arguments are rejected.

| Exit code | Meaning |
|---|---|
| 0 | Success |
| 1 | The check found problems: `validate` errors, `stale` claims, no usable approval for `approval-status`, or an invalid ledger for `approvals` |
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

Agents find approvals themselves; you never relay an ID:

```
$ solo approval-status --kind pfs --target F-001
valid A-20261210T120000Z-0a1b (pfs F-001 @ sha256:0123456789abcdef) decided by Developer Name at 2026-12-10T12:00:00.000Z
```

With `--json` the result carries `status`, `valid`, `kind`, `target`, `revision`, the `approval` record, `uses_remaining`, every `candidates` record with the reasons it was rejected, and `ledger_problems`.

`solo-check` decides validity from the ledger alone:

- An approval matches its kind and target.
- `pfs` and `strategy` approvals must carry the spec's current revision. `interop-invocation` approvals carry the manifest's revision; records from before 0.6.0 have none and are not revision-bound.
- It must not have expired or used up its uses.
- Status `stale`, `expired`, `exhausted`, `scope-mismatch` (the ID belongs to another kind or target) or `missing` explains a rejection.
- A malformed record (`malformed`) or a duplicated ID (`ambiguous`) is never usable. An unreadable ledger, or a use of an unknown approval (`ledger-invalid`), makes every approval unusable until you repair it.

Only the SoloFactory hook records uses. To withdraw an approval early, set its `expires_at` to the current time; deleting a line that has recorded uses invalidates the whole ledger.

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
.agent-dev/approval-uses.jsonl                     # appended only by the hook
.agent-dev/runs/<run-id>/plan.yaml
.agent-dev/runs/<run-id>/events.jsonl
.agent-dev/runs/<run-id>/metrics.json
.agent-dev/evidence/<run-id>/<session-id>.replay.yaml
.agent-dev/friction.csv
.agent-dev/issue-tracker.md                        # written by /setup
.agent-dev/domain.md                               # written by /setup
.agent-dev/issues/I-NNNN-<slug>.md                 # local tracker
.agent-dev/issues/GH-<number>.md                   # GitHub tracker: read-only mirror written by solo sync-issues
.agent-dev/issue-drafts/<slug>.md                  # remote tracker with Filing: draft-only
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
