# Issue tracker: GitLab

Tracker: gitlab
Repository: <group/name, confirmed with glab repo view>
Filing: draft-only | autonomous

Issues for this project live in GitLab Issues. Use the `glab` CLI, always with `--repo` set to the repository above. GitLab issues are not mirrored locally (only GitHub is, by `solo sync-issues`), so `solo-check validate` checks only the format of `#<n>` references to them, not their links.

`Filing` is the developer's standing authority to write to the tracker. With `autonomous`, agents create, comment on, label and close issues as the conventions below describe. With `draft-only`, agents write each issue as a draft in `.agent-dev/issue-drafts/<slug>.md`, shaped like the `issue.md` template without the ID, list the drafts in their report, and never run a command that writes to GitLab. The developer files drafts and deletes them once filed.

## Conventions

- **Description:** the header lines and sections of the `issue.md` template (`Status` is replaced by the issue state and labels; the rest stays in the description).
- **Labels:** `solo:defect`, `solo:gap`, `solo:decision`, `solo:follow-up`, `solo:harness`, one per issue, matching its type.
- **Create:** `glab issue create --repo <repo> --title "..." --label solo:<type> --description-file - --yes` with the description on standard input.
- **Read:** `glab issue view <n> --repo <repo> --comments`.
- **List open issues:** `glab issue list --repo <repo> --label solo:<type> -O json`. Filter by the `Feature:` line in the description.
- **Claim:** `glab issue update <n> --repo <repo> --assignee +<username>` before any other work on it.
- **Block:** post `/blocked_by #<blocker>` as a note. Native blocking links need GitLab Premium; otherwise put `Blocked by: #<n>` in the description. An issue is startable once every blocker is closed.
- **Comment:** `glab issue note <n> --repo <repo> --message "..."`.
- **Close:** post the resolution (what changed, revision, evidence) with `glab issue note`, then `glab issue close <n> --repo <repo>`. `glab issue close` takes no comment. Closing without a fix, or closing a `decision`, is the developer's call: they record it with `solo-check approve --kind decision --target "#<n>"`, and the resolution note cites that approval ID.

During a build, only the coordinator writes to the tracker. Workers report findings to it.

## When a skill says "file an issue"

With `autonomous`, create it as above. With `draft-only`, write the draft.

## When a skill says "read the open issues"

List open issues as above for the features in scope, and read any drafts in `.agent-dev/issue-drafts/`.
