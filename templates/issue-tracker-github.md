# Issue tracker: GitHub

Tracker: github
Repository: <owner/name, confirmed with gh repo view>
Filing: draft-only | autonomous
Template version: 4

Issues for this project live in GitHub Issues, which is the source of truth. Use the `gh` CLI, always with `--repo` set to the repository above, so that a fork never files into its upstream.

In Claude Code, `.claude/settings.json` runs the `gh` commands below, and `solo sync-issues`, outside the sandbox so they can use the human's `gh` login; under `draft-only`, only the read commands. The sandbox lets a call out only when every command in it matches, so run each `gh` command as one standalone call: no pipes, `&&`, `;`, redirections, `cd` or `$(...)`. Pass text through files, not standard input.

`solo sync-issues` mirrors every issue labelled `solo:<type>` into `.agent-dev/issues/GH-<number>.md`, read-only. Agents read issue context from the mirror, and `solo-check validate` checks each mirrored issue's feature, requirements, blockers and closing decision against the feature map and the approval ledger. Never edit a mirror file; change the issue on GitHub and sync again. An issue without a `solo:<type>` label is not mirrored; adding the label is how a human-filed issue enters the SoloFactory workflow.

`Filing` is the human's standing authority to write to GitHub. With `autonomous`, agents create, comment on, label, link and close issues as described below. With `draft-only`, agents write each issue as a draft in `.agent-dev/issue-drafts/<slug>.md`, shaped like the `issue.md` template without the ID, list the drafts in their report, and never run a command that writes to GitHub; in Claude Code the SoloFactory hook blocks those commands. The human files drafts and deletes them once filed.

## Conventions

- **Body:** the header lines and sections of the `issue.md` template, or of `feature-issue.md` for a feature issue. `Status` is not written; the mirror derives it from the issue state, assignees and open blockers. `Parent` is not written either; use GitHub's sub-issues. Keep `Feature`, `Requirements`, `Source` and `Approval` as lines at the top of the body so the mirror and `validate` can read them.
- **Labels:** exactly one of `solo:feature`, `solo:defect`, `solo:gap`, `solo:decision`, `solo:follow-up`, `solo:harness`, matching the issue's type.
- **Create:** write the body to a new file under `$TMPDIR` with your file-writing tool, then run `gh issue create --repo <repo> --title "..." --label solo:<type> --body-file <path>`. Add `--blocked-by <n>,<n>` for blockers and `--parent <n>` to make it a sub-issue of a larger one.
- **Read:** the mirror file `.agent-dev/issues/GH-<n>.md`. For the live issue, `gh issue view <n> --repo <repo> --json number,title,body,labels,state,comments,blockedBy,parent`.
- **List open issues:** the mirror files whose `Status` is not `resolved` or `wontfix`, filtered by `Feature`, `Type` or `Requirements`. Sync first when the mirror may be out of date.
- **Claim:** `gh issue edit <n> --repo <repo> --add-assignee @me` before any other work on it. The mirror shows an assigned open issue as `in-progress`.
- **Block:** GitHub's native dependencies: `gh issue edit <n> --repo <repo> --add-blocked-by <blocker>`. The mirror shows an issue with an open blocker as `blocked`. An issue is startable once every blocker is closed.
- **Sub-issues:** split work with `gh issue create --parent <n>` or `gh issue edit <parent> --add-sub-issue <child>`. The mirror records `Parent: #<n>`. A gap, defect or decision about a feature may be a sub-issue of the feature's issue.
- **Comment:** write the comment to a file under `$TMPDIR` as for **Create**, then `gh issue comment <n> --repo <repo> --body-file <path>`.
- **Close:** `gh issue close <n> --repo <repo> --comment "<resolution: what changed, revision, evidence>"`; the mirror uses the body's `## Resolution` section, or else the last comment, as the resolution. Closing as not planned (`--reason "not planned"`), or closing a `decision` or `feature` issue, is the human's call: they record it with `solo-check approve --kind decision --target "#<n>"`, and the body's `Approval:` line cites that approval ID before the issue is closed.
- **Feature issues:** `solo:feature` issues describe a feature to its users and are linked from the feature's row in `.features/index.md` (`Feature issues` column). Never put requirement statuses, evidence or acceptance checklists in them, and never close one from a verification result or with a closing keyword such as `Closes #<n>` in a pull request. The human decides when the feature has shipped: their acceptance of the feature covering `ship` (`solo-check approve --kind acceptance --target <feature ID> --covers ship`), or a decision approval for the issue, authorizes closing it; the body's `Approval:` line cites that approval, and the issue is closed with a comment naming the release or revision.
- **After any write:** in Claude Code the SoloFactory hook refreshes the mirror after every successful `gh` write; elsewhere, run `solo sync-issues` so the mirror, and everything `validate` checks against it, reflects the change.

During a build, only the Tech Lead writes to GitHub. Workers report findings to it.

## References

Other SoloFactory records cite a GitHub issue as `#<n>`: the feature map's `Feature issues` column, the VFS `Issue` column, a run plan slice's `issue_refs`, a replay manifest's `issue_refs` and the PFS `Issues` line. `validate` warns about a cited issue that is not in the mirror.

## When a skill says "file an issue"

With `autonomous`, create it as above and sync. With `draft-only`, write the draft.

## When a skill says "read the open issues"

Sync, then list open issues from the mirror for the features in scope, and read any drafts in `.agent-dev/issue-drafts/`.
