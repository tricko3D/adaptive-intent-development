---
name: setup
description: "Configure a project for the SoloFactory skills: where issues are tracked, whether agents may file them, issues for features that already exist, and where domain vocabulary and decisions live. Run once before the other skills, or again to switch tracker or file the missing feature issues."
disable-model-invocation: true
---

# /setup

This is a capability rather than a role ([organization](references/organization.md)): you configure the project on the human's request and hold no other authority.

Read the [shared contract](references/contract.md). This skill writes the per-project configuration that every other skill reads: `.agent-dev/issue-tracker.md` and `.agent-dev/domain.md`, the Claude Code settings in `.claude/settings.json`, plus a short pointer block in the agent instructions file. Explore first, present what you found, ask one section at a time, show drafts, and write only after the human confirms. Do not implement product code.

## 1. Explore

Read what exists; do not assume:

- `git remote -v`: is there a GitHub or GitLab remote, and which repository?
- `CLAUDE.md` and `AGENTS.md` at the repository root, and whether either already has an `## Agent skills` section.
- `.agent-dev/issue-tracker.md`, `.agent-dev/domain.md`, `.agent-dev/issues/` and `.agent-dev/issue-drafts/`: earlier output of this skill, and issues already filed.
- `.features/index.md`: features that already exist, and which of them have no feature issue in the `Feature issues` column. On a remote tracker, also search it for issues that already describe those features, so you link them instead of duplicating them.
- `GLOSSARY.md`, `GLOSSARY-MAP.md`, `docs/adr/` and any `*/docs/adr/`. Also legacy names such as `CONTEXT.md` or `CONTEXT-MAP.md`; offer to `git mv` them to the glossary names.
- Bounded contexts in the domain-driven design sense. Almost every repository has one.
- `.claude/settings.json`, and whether git tracks or ignores it and the approval ledger: `git ls-files .claude/settings.json .agent-dev/approvals.jsonl .agent-dev/approval-uses.jsonl` and `git check-ignore -v` on the same paths.
- Whether verification will start local servers: dev or preview scripts in the package manifest, a Playwright or Cypress configuration, a verification driver that launches the app.
- For a GitHub tracker, whether the `solo` command is installed (`solo --version`); agents run `solo sync-issues`, and the sandbox settings name that command.

## 2. Ask, one section at a time

Summarize what is present and missing. Then take the sections in order, one answer each. Lead with the recommendation so the human can accept it in a word, and skip a section that exploration already settled.

**A. Issue tracker.** Where issues for this project live. Skills file defects, unresolved review findings, verification gaps, deferred decisions and harness proposals there, so they outlive the session and the PR. Recommend GitHub when a remote points at GitHub, GitLab when one points at GitLab, and local markdown otherwise. Options:

- **GitHub:** GitHub Issues through `gh`, with labels, native blocking and sub-issues; `solo sync-issues` mirrors issues labelled `solo:<type>` into `.agent-dev/issues/` so their links are validated offline ([template](assets/issue-tracker-github.md)).
- **GitLab:** GitLab Issues through `glab`, not mirrored, so links to them are not validated ([template](assets/issue-tracker-gitlab.md)).
- **Local markdown:** one file per issue in `.agent-dev/issues/`, validated by `solo-check` ([template](assets/issue-tracker-local.md), [issue shape](assets/issue.md)). Good for solo work or a repository without a remote.
- **Other** (Jira, Linear and so on): the human describes the workflow in a paragraph, and you write it as prose under `Tracker: other`, covering the same conventions as the templates.

A GitHub or GitLab tracker needs a reachable repository. Confirm it with `gh repo view <repo> --json nameWithOwner` or `glab repo view <repo>` from this directory, and record it as `Repository:`. In a fork, confirm with the human which repository receives issues. If the check fails, stop and say what is missing.

**B. Filing authority.** Only for a GitHub, GitLab or other remote tracker; a local tracker is part of the repository and is always `autonomous`. Writing to a remote tracker is publishing outside the repository, so it needs the human's standing authority. Recommend `draft-only`: agents write drafts to `.agent-dev/issue-drafts/` and list them, and the human files them. `autonomous` lets agents create, comment on and close issues themselves. Record the answer as `Filing:`. Never infer it. In Claude Code, the SoloFactory hook blocks commands that write to GitHub or GitLab while `Filing` is `draft-only`.

**C. Feature issues.** Only when `.features/index.md` lists features without a feature issue. Every feature gets an issue that describes it to its users ([shape](assets/feature-issue.md)); features refined before the tracker existed have none. List those features and recommend creating one issue each, written from the intent of its PFS (or, without a PFS, from its feature-map row), or linking an existing issue that already describes it. The human may decline, choose a subset, or split a feature into several issues. Explain that the link goes in the feature map's `Feature issues` column, outside every hashed spec, so approved specs keep their revision and approval: never add a feature issue to a PFS `Issues:` line, and never edit an approved PFS to link one.

**D. Local servers.** Only when exploration found that verification starts local servers. Claude Code's sandbox stops sandboxed commands from listening on ports on macOS, so a dev or preview server started by `qa-engineer` fails without `sandbox.network.allowLocalBinding`. Recommend allowing it, and say the trade-off: sandboxed commands may then also connect to any local port. It has no effect on Linux.

**E. Decision history.** The CEO keeps decision records (`.agent-dev/decisions/`) and its runtime records (`.agent-dev/ceo/`): the frozen decision payloads, the human's answers, the shadow predictions, delegated decisions, the agent tree and the commits agents made. They describe the human's judgment and conversations. Recommend keeping them local: git-ignored, on this machine only, lost with the checkout unless backed up. The alternative is committing them, for example to publish them for research. The approval ledger stays committed either way.

**F. Shadow predictors.** Before the human sees each formal decision, the runtime can ask predictors how the human will decide, to measure over time how well they learn the human's judgment. They never influence the human, each other or any decision. Draft `.agent-dev/predictors.yaml` from the [template](assets/predictors.yaml): the `ceo` slot runs the CEO's model in a fresh, tool-less `claude -p` call, which costs one short model call per decision; the `external` slot is for a decision model the human hosts themselves, reached by a command or an HTTP endpoint that speaks the contract in the template. Recommend enabling `ceo` and leaving `external` off until the human gives its endpoint. Never invent an endpoint, a model or a credential; header values come from environment variables the human names.

**G. Domain context.** Default to single-context: one `GLOSSARY.md` and `docs/adr/` at the root. Write it without asking. Offer multi-context, with a root `GLOSSARY-MAP.md` pointing to one glossary per context, only when exploration found several bounded contexts, and confirm the layout. Do not create the glossary or ADR files now; `product-analyst` creates them when a term or decision is settled ([template](assets/domain.md)).

## 3. Confirm

Show the human drafts of `.agent-dev/issue-tracker.md` and `.agent-dev/domain.md`, built from the templates with the placeholders and alternatives resolved, and of this block for the agent instructions file:

```markdown
## Agent skills

### Issue tracker

<one line: where issues live and whether agents file them or draft them>. See `.agent-dev/issue-tracker.md`.

### Domain docs

<single-context or multi-context>. See `.agent-dev/domain.md`.

### Routing

Talk to SoloFactory in plain language. Every request from the human goes through the `ceo` skill, which routes it to the right role; agents that another agent started follow their brief instead. Decision history is <local | committed>.
```

If the human chose feature issues in section C, show the draft of each: title, the user-facing description, and the `## Feature records` paths. On a GitHub or GitLab tracker with `autonomous` filing, also list the `solo:<type>` labels the tracker lacks, `solo:feature` included, and ask whether to create them now. With `draft-only`, give the human the commands instead. Let the human edit the drafts before anything is written.

## 4. Write

Write the two files, and `.agent-dev/predictors.yaml` as the human confirmed it in section F. Then run [`solo-check`](scripts/solo-check.mjs) `claude-settings`, with `--local-servers` if the human chose it in section D. It reads the tracker file you just wrote, prints the existing `.claude/settings.json` with SoloFactory's entries merged in, and lists on stderr every existing value it would replace. Show the human the result, explain each entry from the trust boundary in the contract, and point out existing entries SoloFactory no longer needs, such as a machine-specific path to `solo-check.mjs`, for them to keep or drop. Once they confirm, write `.claude/settings.json` with your file-writing tool; the sandbox does not let shell commands write Claude Code's settings. Do this before creating labels or issues: the tracker commands only work outside the sandbox once the settings name them, and if they still fail, ask the human to restart the session. For a local decision history (section E), add `/.agent-dev/decisions/` and `/.agent-dev/ceo/` to `.gitignore`; for a committed one, make sure no rule ignores them. Edit `CLAUDE.md` if it exists, otherwise `AGENTS.md`; if neither exists, ask which one to create. Never create one when the other exists. Replace an existing `## Agent skills` section in place rather than appending a second one, and leave the rest of the file untouched. Create labels only if the human said yes in step 3. Then handle the feature issues the human chose, following `Filing`: with `autonomous` or a local tracker, create each one as its tracker file describes and add its ID to the feature's `Feature issues` cell in `.features/index.md`, adding the column to the table if it is missing; with `draft-only`, write the drafts to `.agent-dev/issue-drafts/` and tell the human to add each ID to the `Feature issues` column once they have filed it. Never put verification state in a feature issue. On GitHub, run `solo sync-issues` as a standalone command to build the mirror; it only reads from GitHub. If `solo` is not installed, request permission to install it yourself with the install command from the README, which needs the network and the global npm prefix; if the human declines, stop before syncing. Existing issues join the mirror once they carry a `solo:<type>` label, so tell the human which open issues they may want to label.

Run [`solo-check`](scripts/solo-check.mjs) `validate` and report what it finds, including a warning that `.agent-dev/issue-tracker.md` was written from an older template. Switching from local markdown to a remote tracker leaves `.agent-dev/issues/` in place; ask whether to migrate the open issues (filing them under the new policy) or keep them as history.

## 5. Report

Say what was written. Tell the human to commit `.claude/settings.json` and the approval ledger (`.agent-dev/approvals.jsonl`, and `.agent-dev/approval-uses.jsonl` once it exists): without them a fresh clone has no sandbox boundary, and `validate` rejects every approved spec because the approvals it cites are missing. If `.gitignore` excludes any of them, say which rule does, and recommend removing it. Then tell the human the next step is just to talk: describe the product, point at a vision file, ask for a feature or report a bug. In Claude Code, the plugin routes each message to the CEO; elsewhere, the routing block does, and `/ceo` invokes it explicitly. The human can edit `.agent-dev/issue-tracker.md` and `.agent-dev/domain.md` directly later; running this skill again is only needed to switch tracker, file feature issues for features that lack them, or start over.
