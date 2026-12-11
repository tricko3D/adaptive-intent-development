# Issue tracker: GitHub

Tracker: github
Repository: <owner/name, confirmed with gh repo view>
Filing: draft-only | autonomous

Issues for this project live in GitHub Issues. Use the `gh` CLI, always with `--repo` set to the repository above, so that a fork never files into its upstream.

`Filing` is the developer's standing authority to write to the tracker. With `autonomous`, agents create, comment on, label and close issues as the conventions below describe. With `draft-only`, agents write each issue as a draft in `.agent-dev/issue-drafts/<slug>.md`, shaped like the `issue.md` template without the ID, list the drafts in their report, and never run a command that writes to GitHub. The developer files drafts and deletes them once filed.

## Conventions

- **Body:** the header lines and sections of the `issue.md` template (`Status` is replaced by the issue state and labels; the rest stays in the body).
- **Labels:** `solo:defect`, `solo:gap`, `solo:decision`, `solo:follow-up`, `solo:harness`, one per issue, matching its type.
- **Create:** `gh issue create --repo <repo> --title "..." --label solo:<type> --body-file -` with the body on standard input. Add `--blocked-by <n>,<n>` for blockers.
- **Read:** `gh issue view <n> --repo <repo> --json number,title,body,labels,state,comments`.
- **List open issues:** `gh issue list --repo <repo> --state open --label solo:<type> --json number,title,body,labels`. Filter by the `Feature:` line in the body.
- **Claim:** `gh issue edit <n> --repo <repo> --add-assignee @me` before any other work on it.
- **Block:** `gh issue edit <n> --repo <repo> --add-blocked-by <blocker>`. An issue is startable once every blocker is closed.
- **Comment:** `gh issue comment <n> --repo <repo> --body-file -`.
- **Close:** `gh issue close <n> --repo <repo> --comment "<resolution: what changed, revision, evidence>"`. For wontfix add `--reason "not planned"` and say who decided.

During a build, only the coordinator writes to the tracker. Workers report findings to it.

## When a skill says "file an issue"

With `autonomous`, create it as above. With `draft-only`, write the draft.

## When a skill says "read the open issues"

List open issues as above for the features in scope, and read any drafts in `.agent-dev/issue-drafts/`.
