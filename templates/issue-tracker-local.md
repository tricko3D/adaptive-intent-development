# Issue tracker: local markdown

Tracker: local
Filing: autonomous
Template version: 4

Issues for this project live as one markdown file each in `.agent-dev/issues/`, shaped like the `issue.md` template that ships with the SoloFactory skills. `solo-check validate` checks them. A local tracker is part of the repository, so filing is always autonomous.

## Conventions

- **Create:** take the highest `I-NNNN` in `.agent-dev/issues/`, add one, and write `.agent-dev/issues/I-NNNN-<slug>.md`, shaped like `issue.md`, or `feature-issue.md` for a feature issue. The heading is `# I-NNNN: <title>`. Fill every header line; write `none` rather than leaving one out.
- **Read:** open the file. A reference such as `I-0007` names `.agent-dev/issues/I-0007-*.md`.
- **List open issues:** every file whose `Status` is not `resolved` or `wontfix`. Filter by the `Feature`, `Type` or `Requirements` lines.
- **Claim:** set `Status: in-progress` and append a comment naming the run, before any other work on it.
- **Block:** list the blocking issue IDs on `Blocked by` and set `Status: blocked`. Give an external blocker its own issue, usually of type `decision`. An issue is startable once every issue it lists is `resolved` or `wontfix`.
- **Split and group:** set `Parent:` to the larger issue this one is part of, such as a gap under its feature's issue. A child of a feature issue names the same `Feature`.
- **Feature issues:** `Type: feature` issues describe a feature to its users and are linked from the feature's row in `.features/index.md` (`Feature issues` column). Never put requirement statuses, evidence or acceptance checklists in them, and never close one from a verification result. The human decides when the feature has shipped: their acceptance of the feature covering `ship` (`solo-check approve --kind acceptance --target <feature ID> --covers ship`), or a decision approval for the issue, authorizes closing it; you set `Approval:` to that approval's ID, write the `## Resolution` naming the release or revision, and set `Status: resolved`.
- **Comment:** append a dated entry under `## Comments`. Never rewrite earlier entries.
- **Close:** write `## Resolution` with what changed, the revision and the evidence, or why it will not be done. Then set `Status: resolved` or `Status: wontfix`. Closing as wontfix, or resolving a `decision` or `feature` issue, is the human's call: they record it with `solo-check approve --kind decision --target I-NNNN`, you find it with `solo-check approval-status --kind decision --target I-NNNN` and set `Approval:` to its ID.

During a build, only the Tech Lead writes issue files. Workers report findings to it.

## When a skill says "file an issue"

Create a file as above, then run `solo-check validate`.

## When a skill says "read the open issues"

List open issues as above for the features in scope.
