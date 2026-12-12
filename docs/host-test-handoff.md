# Handoff — Host policy test gaps

**Status — Resolved.** The original suite passed 206 tests while three checks in [tests/hosts.test.mjs](../tests/hosts.test.mjs) shared expectations with production policy. The revised tests detect all four changes below.

## Before and after

Each change was applied separately in a disposable copy. Only the named tests ran against each mutation. No production changes were retained.

| Isolated mutation | Original tests | Revised tests |
|---|---|---|
| Allow the Product Manager to delegate directly to a Developer | All four cases passed because they consulted `SPAWN_TABLE` | All four failed on Product Manager → Developer |
| Remove the Codex read denial for `.agent-dev/ceo` | Passed because the fixture called `workspaceRules([])` | The generated TOML lacked the denial and the checker rejected the fixed sandbox |
| Change OpenCode's global `bash` permission from `deny` to `allow` | Passed because the checker received generated permissions | The generated JSON allowed Bash and the checker rejected the fixed permissions |
| Disable the central dispatch restriction for Tech Leads | Codex and Antigravity failed as expected | All four failed on Tech Lead → Developer under central dispatch |

As a positive control, removing the Tech Lead's permission to start a Developer failed only the nested cases for Claude and OpenCode. The central-only hosts passed.

## Verification

The delegation matrix follows the [organization contract](../playbook/organization.md#delegation) for every [supported dispatch mode](hosts.md#capability-matrix). The Codex sandbox and [OpenCode fixture](../tests/fixtures/opencode-config.mjs) pin the [host restrictions](hosts.md#trust-boundaries) independently of the generators. Separate tests check the generated files and the effective configuration, including drift.

Run the targeted checks in each disposable copy with Node 26 or newer.

```sh
node --test --test-name-pattern='operational contract|Codex sandbox|effective Codex configuration|OpenCode native permissions' tests/hosts.test.mjs
```

With the original runtime on Node 26.15.0, `npm run check` passed for all 16 skills and `npm test` passed all 208 tests with no skips. This run covered simulated native configurations. Live host probes were outside its scope.
