---
name: maintain-feature-map
description: "Create or maintain the project-local verification driver and Verified Feature Spec from live evidence. Use after behaviour changes or live verification, or when no verification driver exists."
---

# Feature map and verification maintenance

Read the approved planned spec, existing observed map and verification contract, under the [shared contract](references/contract.md). It owns verification documents and harness helpers, not product code. Never alter approved intent to reconcile discrepancies.

If no application driver exists, inspect actual launch, readiness, drive, observation and isolation mechanisms. Generate a project-specific verification skill with exact launch, doctor, drive, evidence, cleanup and helper commands. Prefer stable semantic selectors and existing harnesses. Document verified tool/interop invocations and proof boundaries. Prove the generated driver by launching and exercising at least one real mapped feature, capturing durable evidence and cleaning up; an unexecuted driver is a draft. Record unreachable prerequisites and gaps honestly.

For maintenance, verify index integrity and stable IDs, and run [`solo-check`](scripts/solo-check.mjs) `stale --since <oldest Last mapped revision>`: it lists verified claims whose source entry points changed after their tested revision, and changed files that no feature maps. Mark those claims stale until re-driven, and map or report each unmapped user-facing surface. Use source readers for impacted features to map real entry points, potential drift and live recipes; record the entry points and owned folders in the VFS source table with the revision you mapped, and how users reach each journey in the navigation section. Source reading alone is not proof. Coordinate live verification across affected journeys; for a full audit cover each feature. Drive serially on shared instances or isolate independent sessions. Health-check before use and after unexpected behaviour. Capture proof, side effects and cleanup results. Do not replace a real user path with internal setters when claiming that path works.

Starting shapes for the records you write: [`feature-index.md`](assets/feature-index.md), [`verified-feature-spec.md`](assets/verified-feature-spec.md).

Update VFS only from observations. Record per requirement/journey status, route, preconditions, action, result, tool references, build and evidence. Mark impacted evidence stale after relevant changes. Separate proven documentation drift, harness gaps, product regressions and PFS ambiguity. Fix verification-layer drift or harness defects within authority and re-drive them. Report product defects to build coordinator and leave failing observed facts visible. Keep previously valid evidence linked to the revision it actually proved. Never mark a claim verified solely because source or tests appear correct. Run `solo-check validate` after updating; it rejects verified claims without a tested revision or with missing evidence. Return clean, changed or blocked with coverage and reasons.
