# Issue tracker: GitLab

Tracker: gitlab
Repository: <group/name, confirmed with glab repo view>
Filing: draft-only | autonomous
Template version: 4

Issues for this project live in GitLab Issues. Use the `glab` CLI, always with `--repo` set to the repository above. GitLab issues are not mirrored locally (only GitHub is, by `solo sync-issues`), so `solo-check validate` checks only the format of `#<n>` references to them, not their links.

In Claude Code, `.claude/settings.json` runs the `glab` commands below outside the sandbox so they can use the human's `glab` login; under `draft-only`, only the read commands. The sandbox lets a call out only when every command in it matches, so run each `glab` command as one standalone call: no pipes, `&&`, `;`, redirections, `cd` or `$(...)`. Pass text through files or arguments, not standard input.

`Filing` is the human's standing authority to write to the tracker. With `autonomous`, agents create, comment on, label and close issues as the conventions below describe. With `draft-only`, agents write each issue as a draft in `.agent-dev/issue-drafts/<slug>.md`, shaped like the `issue.md` template without the ID, list the drafts in their report, and never run a command that writes to GitLab. The human files drafts and deletes them once filed.

## Conventions

- **Description:** the header lines and sections of the `issue.md` template, or of `feature-issue.md` for a feature issue (`Status` is replaced by the issue state and labels; the rest stays in the description).
- **Labels:** `solo:feature`, `solo:defect`, `solo:gap`, `solo:decision`, `solo:follow-up`, `solo:harness`, one per issue, matching its type.
- **Create:** write the description to a new file under `$TMPDIR` with your file-writing tool, then run `glab issue create --repo <repo> --title "..." --label solo:<type> --description-file <path> --yes`. Change a description the same way with `glab issue update <n> --repo <repo> --description-file <path>`.
- **Read:** `glab issue view <n> --repo <repo> --comments`.
- **List open issues:** `glab issue list --repo <repo> --label solo:<type> -O json`. Filter by the `Feature:` line in the description.
- **Claim:** `glab issue update <n> --repo <repo> --assignee +<username>` before any other work on it.
- **Block:** post `/blocked_by #<blocker>` as a note. Native blocking links need GitLab Premium; otherwise put `Blocked by: #<n>` in the description. An issue is startable once every blocker is closed.
- **Split and group:** make an issue part of a larger one, such as a gap under its feature's issue, by putting `Parent: #<n>` in the description, or with GitLab's child items where the plan offers them.
- **Feature issues:** `solo:feature` issues describe a feature to its users and are linked from the feature's row in `.features/index.md` (`Feature issues` column). Never put requirement statuses, evidence or acceptance checklists in them, and never close one from a verification result or with a closing pattern such as `Closes #<n>` in a merge request. The human decides when the feature has shipped: their acceptance of the feature covering `ship` (`solo-check approve --kind acceptance --target <feature ID> --covers ship`), or a decision approval for the issue, authorizes closing it; the description's `Approval:` line cites that approval, and the issue is closed with a note naming the release or revision.
- **Comment:** `glab issue note <n> --repo <repo> --message "..."`. `glab issue note` takes no file, so keep the note short enough to quote as one argument, and put longer material in the description.
- **Close:** post the resolution (what changed, revision, evidence) with `glab issue note`, then `glab issue close <n> --repo <repo>`. `glab issue close` takes no comment. Closing without a fix, or closing a `decision` or `feature` issue, is the human's call: they record it with `solo-check approve --kind decision --target "#<n>"`, and the resolution note cites that approval ID.

During a build, only the Tech Lead writes to the tracker. Workers report findings to it.

## When a skill says "file an issue"

With `autonomous`, create it as above. With `draft-only`, write the draft.

## When a skill says "read the open issues"

List open issues as above for the features in scope, and read any drafts in `.agent-dev/issue-drafts/`.
