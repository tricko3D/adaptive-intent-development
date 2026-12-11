---
name: setup
description: "Configure a project for the SoloFactory skills: where issues are tracked, whether agents may file them, and where domain vocabulary and decisions live. Run once before the other skills, or again to switch tracker."
disable-model-invocation: true
---

# /setup

Read the [shared contract](references/contract.md). This skill writes the per-project configuration that every other skill reads: `.agent-dev/issue-tracker.md` and `.agent-dev/domain.md`, plus a short pointer block in the agent instructions file. Explore first, present what you found, ask one section at a time, show drafts, and write only after the developer confirms. Do not implement product code.

## 1. Explore

Read what exists; do not assume:

- `git remote -v`: is there a GitHub or GitLab remote, and which repository?
- `CLAUDE.md` and `AGENTS.md` at the repository root, and whether either already has an `## Agent skills` section.
- `.agent-dev/issue-tracker.md`, `.agent-dev/domain.md`, `.agent-dev/issues/` and `.agent-dev/issue-drafts/`: earlier output of this skill, and issues already filed.
- `GLOSSARY.md`, `GLOSSARY-MAP.md`, `docs/adr/` and any `*/docs/adr/`. Also legacy names such as `CONTEXT.md` or `CONTEXT-MAP.md`; offer to `git mv` them to the glossary names.
- Bounded contexts in the domain-driven design sense. Almost every repository has one.

## 2. Ask, one section at a time

Summarize what is present and missing. Then take the sections in order, one answer each. Lead with the recommendation so the developer can accept it in a word, and skip a section that exploration already settled.

**A. Issue tracker.** Where issues for this project live. Skills file defects, unresolved review findings, verification gaps, deferred decisions and harness proposals there, so they outlive the session and the PR. Recommend GitHub when a remote points at GitHub, GitLab when one points at GitLab, and local markdown otherwise. Options:

- **GitHub:** GitHub Issues through `gh`, with labels, native blocking and sub-issues; `solo-check sync-issues` mirrors issues labelled `solo:<type>` into `.agent-dev/issues/` so their links are validated offline ([template](assets/issue-tracker-github.md)).
- **GitLab:** GitLab Issues through `glab`, not mirrored, so links to them are not validated ([template](assets/issue-tracker-gitlab.md)).
- **Local markdown:** one file per issue in `.agent-dev/issues/`, validated by `solo-check` ([template](assets/issue-tracker-local.md), [issue shape](assets/issue.md)). Good for solo work or a repository without a remote.
- **Other** (Jira, Linear and so on): the developer describes the workflow in a paragraph, and you write it as prose under `Tracker: other`, covering the same conventions as the templates.

A GitHub or GitLab tracker needs a reachable repository. Confirm it with `gh repo view <repo> --json nameWithOwner` or `glab repo view <repo>` from this directory, and record it as `Repository:`. In a fork, confirm with the developer which repository receives issues. If the check fails, stop and say what is missing.

**B. Filing authority.** Only for a GitHub, GitLab or other remote tracker; a local tracker is part of the repository and is always `autonomous`. Writing to a remote tracker is publishing outside the repository, so it needs the developer's standing authority. Recommend `draft-only`: agents write drafts to `.agent-dev/issue-drafts/` and list them, and the developer files them. `autonomous` lets agents create, comment on and close issues themselves. Record the answer as `Filing:`. Never infer it. In Claude Code, the SoloFactory hook blocks commands that write to GitHub or GitLab while `Filing` is `draft-only`.

**C. Domain context.** Default to single-context: one `GLOSSARY.md` and `docs/adr/` at the root. Write it without asking. Offer multi-context, with a root `GLOSSARY-MAP.md` pointing to one glossary per context, only when exploration found several bounded contexts, and confirm the layout. Do not create the glossary or ADR files now; `refine` creates them when a term or decision is settled ([template](assets/domain.md)).

## 3. Confirm

Show the developer drafts of `.agent-dev/issue-tracker.md` and `.agent-dev/domain.md`, built from the templates with the placeholders and alternatives resolved, and of this block for the agent instructions file:

```markdown
## Agent skills

### Issue tracker

<one line: where issues live and whether agents file them or draft them>. See `.agent-dev/issue-tracker.md`.

### Domain docs

<single-context or multi-context>. See `.agent-dev/domain.md`.
```

On a GitHub or GitLab tracker with `autonomous` filing, also list the `solo:<type>` labels the tracker lacks and ask whether to create them now. With `draft-only`, give the developer the commands instead. Let the developer edit the drafts before anything is written.

## 4. Write

Write the two files. Edit `CLAUDE.md` if it exists, otherwise `AGENTS.md`; if neither exists, ask which one to create. Never create one when the other exists. Replace an existing `## Agent skills` section in place rather than appending a second one, and leave the rest of the file untouched. Create labels only if the developer said yes in step 3. On GitHub, run [`solo-check`](scripts/solo-check.mjs) `sync-issues` to build the mirror; it only reads from GitHub. Existing issues join the mirror once they carry a `solo:<type>` label, so tell the developer which open issues they may want to label.

Run [`solo-check`](scripts/solo-check.mjs) `validate` and report what it finds. Switching from local markdown to a remote tracker leaves `.agent-dev/issues/` in place; ask whether to migrate the open issues (filing them under the new policy) or keep them as history.

## 5. Report

Say what was written. The developer can edit `.agent-dev/issue-tracker.md` and `.agent-dev/domain.md` directly later; running this skill again is only needed to switch tracker or start over.
