# I-0001: <the feature's user-facing name, in the glossary's vocabulary>

Status: open | in-progress | blocked | resolved | wontfix
Type: feature
Feature: <feature ID from .features/index.md>
Requirements: <none for the whole feature; the requirement IDs this part covers when the human splits the feature into several issues>
Blocked by: <issue IDs this cannot start before, or none>
Parent: <for a part of a split feature: the feature's main issue; otherwise none>
Source: <skill that filed it, for example refine or setup>
Approval: <once the feature has shipped: the human's acceptance of the feature that covers ship (`solo-check approve --kind acceptance --target <feature ID> --covers ship`), or a decision approval for this issue (`solo-check approve --kind decision --target <issue ID>`), which is also how it is abandoned; otherwise none>

## Description
<What the feature does and for whom, written for its users. The main things a user can do with it and where they find it. No implementation detail, requirement statuses, tested revisions, evidence or acceptance checklists.>

## Feature records
- Planned Feature Spec: `.features/<feature ID>/planned.md`
- Verified Feature Spec: `.features/<feature ID>/verified.md`
- Feature map: `.features/index.md`, row <feature ID>

## Comments
<Append dated entries: date, role, note. Never rewrite earlier entries.>

## Resolution
<Required once Status is resolved or wontfix: the release or revision in which the feature shipped, or why it was abandoned, and that the human decided.>
