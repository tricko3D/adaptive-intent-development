# Domain context

Layout: single-context | multi-context

How the SoloFactory skills read and write this project's domain vocabulary and decisions.

## Before exploring, read these

- **Single-context:** `GLOSSARY.md` at the repository root.
- **Multi-context:** `GLOSSARY-MAP.md` at the repository root, which points to one `GLOSSARY.md` per bounded context. Read each one relevant to the work.
- **`docs/adr/`:** the architecture decision records that touch the area in scope. In a multi-context repository, also `<context>/docs/adr/` for decisions scoped to one context.

If a file does not exist, carry on without flagging it. `product-analyst` creates them when a term or decision is actually settled.

## Use the glossary's vocabulary

Name domain concepts in specs, requirement text, issue titles, test names and review findings with the glossary's terms. Do not drift to synonyms it lists as avoided. A concept the glossary lacks is either invented language (reconsider it) or a real gap (add it during `product-analyst`, with the human).

## Writing

- **Glossary entry:** term, one-sentence definition, terms to avoid, and the feature or ADR where it was settled.
- **ADR:** `docs/adr/NNNN-<slug>.md`, numbered from `0001`, with context, decision, consequences and the alternatives rejected. Record one only for a material decision that is costly to reverse. Cite it from the PFS `Decisions and constraints` section.

## Flag ADR conflicts

When work contradicts an existing ADR, say so explicitly and escalate it as a decision instead of silently overriding it:

> Contradicts ADR-0007 (event-sourced orders); reopening needs a human decision because…
