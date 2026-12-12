# Running SoloFactory across hosts

SoloFactory owns the project. Its roles, approval history, mission, backlog, assignments, check records, feature map and decisions survive a change of host. A native conversation, process, notification subscription and model login stay with the host that created them.

Use **one active host per checkout**. Multiple integrations may be installed. Handover requires a human to stop the old host and reconcile its work. There is no distributed lock, session transfer or support for simultaneous cross-host execution.

## Capability matrix

This table describes the supported **integration**, including its limits. A vendor feature alone does not establish that it is available safely in SoloFactory.

- **Live** means the named binary performed the specific operation on this machine. Model responses in the local probes were deterministic fixtures.
- **Test** means the adapter or hook ran against simulated native events or local Git and project records.
- **Docs** means official documentation or release source describes the native capability. It still needs an end-to-end session test.
- **Operator** means a trusted person performs the step outside agent tools. **Off** means the adapter withholds that authority.

| Capability | Claude Code | Codex | OpenCode | Google Antigravity |
|---|---|---|---|---|
| Distribution | Live marketplace and plugin validation, local plugin load | Live project config, hook and skill discovery | Live project plugin and permission load, v1.19.6 | Live native plugin validation, installation, inventory and removal. Test workspace hook layout |
| Skills | Live 16 plugin skills, `/solo:ceo` | Live 16 skills, `$solo-ceo` | Live 16 skills, request `solo-ceo` | Live 16 definitions, Docs slash skill `/solo-ceo` replaces legacy workflows |
| Custom roles | Live 9 plugin agents | Test 9 project TOML agents, Docs inherited sandbox | Live 9 Markdown subagents | Live CEO primary agent discovery and 9 validated subagent definitions. Docs read-only tool lists |
| Foreground and background work | Docs foreground waves and background workers | Docs primary session and background subagents on the default read-only profile | Live foreground reviewer task, Docs background task | Docs primary conversation and concurrent subagents |
| Nested delegation | Test role tree and central route, Docs native depth settings | Test central only. No children in the assignment launcher | Test nested or central. Children stay read-only | Test central only. Each child has a read-only tool list |
| Resume and cancel | Docs native message/resume and stop | Operator stops via host. Fresh worker on replacement | Test same parent and role for `task_id`, operator stops | Docs native conversation resume and stop. No automatic child reattachment |
| Identity and parentage | Test native IDs and pairing by request order | Test session and reported child ID. Shared, ambiguous callers lose write and delegation authority | Live verified session parent from native client | Test conversation ID. Child lineage unavailable to this adapter |
| Lifecycle and stop | Live plugin routing surface, Test stop and worker evidence gate | Live context, tool and Stop events. Test child events | Live plugin and child idle notification. Idle cannot veto completion | Test session, pre-invocation, tool and stop hooks. No dependable worker report in stop |
| Tool interception and modification | Live denied read, Test snapshots and protected writes | Live scoped patch and denied calls. Docs input replacement possible | Live read, write and task callbacks with denials. Docs mutable arguments | Test allow, force review and deny. Docs overwrite possible |
| Permissions and sandbox | Test generated sandbox rules, operator enables settings | Live scoped local sandbox. Hooks require explicit trust | Live V1 tool permissions and plugin. No OS boundary supplied here | Docs native permissions and terminal sandbox, Test generated limits |
| Structured human decisions | Test native question and answer capture | Operator uses tested terminal presenter | Operator uses tested terminal presenter | Operator uses tested terminal presenter outside the app |
| Context injection | Test prompt routing, native skill loading | Live command-hook context | Live system transform | Test session and pre-invocation system steps |
| Long-running execution | Docs native background and CEO heartbeat | Operator supervisor turns | Docs task notifications, operator supervisor turns | Docs subagent panel, operator supervisor turns |
| Isolated host predictor | Live fresh CLI invocation with a local provider | Off | Live isolated 1.19.6 run with the bundled compatible provider and local endpoint | Off |
| Model and inference | Live single-model predictor result, Test CLI model and effort | Live pinned model and launch identity. Test native argument translation. Provider and reasoning unconfirmed | Live provider, model and inference parameters with fixture | Test model pin and hook model name. Provider and effort unknown |
| Session persistence | Native sessions, shared project log | Native sessions, shared project log | Native sessions, shared project log | Native conversations, shared project log |
| Automatic delegated decisions | Test existing policy, audit and revocation path | Off | Off | Off |

The adapters never rewrite a tool request to widen its privileges. Skill authority, approval for an interop invocation, native permission prompts, human choices and a recorded SoloFactory approval are separate decisions.

### Evidence for host behavior

- Claude Code documents [plugins](https://code.claude.com/docs/en/plugins), [skills](https://code.claude.com/docs/en/skills), [subagents](https://code.claude.com/docs/en/sub-agents), [hooks](https://code.claude.com/docs/en/hooks), [sandboxing](https://code.claude.com/docs/en/sandboxing) and the [CLI](https://code.claude.com/docs/en/cli-reference).
- Codex documents [skills](https://developers.openai.com/codex/skills/), [subagents](https://developers.openai.com/codex/subagents/), [hook trust and tool coverage](https://developers.openai.com/codex/hooks/), [permissions](https://developers.openai.com/codex/permissions/), [configuration](https://developers.openai.com/codex/config-reference/) and the [app server](https://developers.openai.com/codex/app-server/). Compare the [pre-tool event implementation](https://github.com/openai/codex/blob/main/codex-rs/hooks/src/events/pre_tool_use.rs) with the installed version before relying on optional fields.
- OpenCode support targets the verified [V1 plugin interface](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/plugin/src/index.ts), [agent loader](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/opencode/src/agent/agent.ts), [task tool](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/opencode/src/tool/task.ts), [provider implementation](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/opencode/src/provider/provider.ts), [session tools](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/opencode/src/session/tools.ts) and [runtime settings](https://github.com/anomalyco/opencode/blob/v1.19.6/packages/opencode/src/effect/runtime-flags.ts). The [V2 migration guide](https://opencode.ai/docs/build/plugins/migrate-v1) describes a different interface. Do not assume the same callback or permission semantics in other releases.
- Antigravity documents [hooks across app, IDE and CLI](https://antigravity.google/docs/hooks/), [custom subagents](https://antigravity.google/docs/subagents/), [skills](https://antigravity.google/docs/skills/), [workflow migration](https://antigravity.google/docs/migration/workflows-to-skills/), [plugin packaging](https://antigravity.google/docs/build-plugins), [permissions](https://antigravity.google/docs/permissions/) and [CLI settings](https://antigravity.google/docs/cli-settings/).

## Install, update and remove

Use Node 26 or newer. Git is needed for operations, worktree checks and provenance. The SoloFactory package has no runtime dependencies. Keep the executable and adapter code outside the writable product workspace. Use a reviewed release or a pinned commit. Running an installer from a checkout you will later let workers modify makes that checkout part of your trust boundary.

```sh
npm install -g github:tricko3D/solofactory
solo --version
solo host capabilities
```

For an unreleased checkout, run `npm pack` in the SoloFactory source and install the printed tarball with `npm install -g /absolute/path/to/solofactory-<version>.tgz`. The examples below run in the **product repository root**.

### Claude Code

```text
/plugin marketplace add tricko3D/solofactory
/plugin install solo@solofactory
/solo:setup
```

Existing projects require no setup or reinitialization. Leave the local selector absent for Claude-only use. After using another integration, run `solo host switch claude` before restarting Claude Code. Review the existing sandbox settings with `solo claude-settings`. The existing installation, `/solo:*` namespace, native agents, tracker integration, heartbeat, approval commands and record format remain in place. Use the plugin manager to update the marketplace and the installed plugin, or uninstall `solo@solofactory`.

The existing `npx skills@latest add tricko3D/solofactory --skill '*'` path continues to distribute self-contained, unprefixed skills. Use the skills CLI to update or remove them. Installing skills alone cannot enable hooks, capture verified answers or enforce protected operations.

### Codex

```sh
solo host install codex
solo host check codex
solo host switch codex
codex
```

Review `.codex/config.toml`, `.codex/hooks.json` and `.codex/agents/solo_*.toml`. Trust the project and review each generated hook in `/hooks`. Codex skips untrusted definitions. Confirm the active profile is `solo` with approval policy `never` and the read-only base. Keep external tools disabled unless independently contained. Use `$solo-setup` or `$solo-ceo`. No API key or separate paid provider is required by SoloFactory. Subscription authentication stays with Codex.

After reviewing and trusting the project hooks, run `solo host check codex --live` in another terminal. It queries the local app server for discovered skills, enabled and trusted hooks, the approval policy and effective profile. It rejects a legacy `sandbox_mode` override, writable scope outside the expected profile, or additional trusted pre-tool hooks that could change the request. The worker launcher repeats this check with its actual arguments. Do not bypass hook trust.

Normal primary sessions are read-only even when a draft passes shared policy. Ask for the proposed text. Use the assignment launcher for scoped product edits. It disables subagents in the worker session, keeps the sandbox and denies escalation. Peer review therefore needs a separate fresh session. The normal manager session can use the generated `solo_<role>` agents.

### OpenCode

```sh
solo host install opencode
solo host check opencode
solo host switch opencode
opencode debug config
opencode debug skill
solo host check opencode --live
opencode
```

Check for the SoloFactory plugin, role files, native denials and `solo-*` skills. Review `.opencode/opencode.json`, `.opencode/agents/` and `.opencode/plugins/solo.js`. Use the native skill tool to load `solo-setup` or `solo-ceo`. Configure credentials and provider models with OpenCode. The adapter supplies no default vendor. The live check requires version 1.19.6, the expected local plugin, restricted role definitions and the generated permission rule order. Use an isolated configuration if unrelated plugins or user rules change it. The launcher checks again before it starts a worker. Extra role grants, task rules outside the organization and legacy tool or mode overrides block verification. OpenCode may install its own dependencies when inspecting configuration.

### Antigravity

Use a workspace installation for the app or IDE, especially when several host integrations coexist.

```sh
solo host install antigravity
solo host permissions antigravity
solo host check antigravity
solo host switch antigravity
```

Open this **single workspace** in the Antigravity app or IDE, or launch the local CLI. Inspect Customizations and Hooks in the app or `/hooks` in the CLI. Review `.agents/hooks.json`, `.agents/agents/` and `.agents/skills/`. Use `/solo-setup` or `/solo-ceo`. You can operate the decision terminal separately from the editor. A browser artifact, plan review or chat confirmation cannot record a SoloFactory approval. Only the optional assignment launcher requires `agy` on PATH. It enables the terminal sandbox and requests strict tool review for that session. Remote agents, automatic permission modes and multi-root workspaces have no verified configuration here.

The permissions command prints supplementary Ask and Deny lists for the current root and its existing worktrees. Review and apply them in the host's permission settings without discarding existing denials. Repeat after changing worktrees. The CLI worker launcher requests these restrictions with `--settings`, retaining global Ask and Deny rules from `~/.gemini/antigravity-cli/settings.json`. It denies shell, MCP and URL tools and requires review of writes. Native permission evaluation in an authenticated Antigravity session still needs confirmation. There is no live settings check for the editor.

For the CLI, an alternative with verified discovery is the native local plugin. Build it in a new directory outside the product and keep the installed SoloFactory runtime at its original path. Use one Antigravity installation method at a time.

```sh
solo host bundle antigravity /absolute/path/to/solofactory
agy plugin validate /absolute/path/to/solofactory --strict --json
agy plugin install /absolute/path/to/solofactory
agy plugin list --json
agy agents
solo host check antigravity
solo host switch antigravity
agy --agent solo-ceo --sandbox --settings '{"toolPermission":"strict"}'
```

Check for an enabled plugin named `solofactory`, 16 skills, the primary `solo-ceo` agent, nine role subagents and the hook group. The primary CEO has read and delegation tools. For an assigned worker use the separate launcher. The plugin is installed for the local user. Its hooks pass unrelated workspaces through to the normal host policy and restrict SoloFactory work to the selected root. Do not mount a subdirectory or multiple roots. Verify the active hook group locally before accessing private state. `solo host check antigravity` checks the workspace installation first and otherwise verifies the enabled CLI plugin's generated files.

To remove the CLI plugin, stop the host, complete handover, then run `agy plugin uninstall solofactory`. For an update, generate a fresh directory with the updated runtime, validate it, remove the old plugin and install the new one. Check again before restarting. Avoid duplicate skill discovery if other integrations already supply `.agents/skills/solo-*/`.

### Upgrades and coexistence

Reinstall the CLI at the desired revision, then repeat `solo host install HOST` and `solo host check HOST`. Restart each host and review trusted definitions again. Use the same procedure after moving a checkout or changing the Node installation. Hook commands point to the installed runtime and a specific project. Review the implementation itself on upgrade even if a hook command string has not changed.

All three project installers share one generated `.agents/skills/solo-*/` tree and one local ownership manifest, `.agents/solofactory.json`. They refuse unmanaged files, edited generated content and unsafe links. If a target is already configured, stop and reconcile the settings in a dedicated checkout before installing. The installer cannot merge an arbitrary permission policy. Never overwrite an existing policy to clear an installer error.

Keep generated files and `.agent-dev/host.local.json*` local. In a Git checkout, installation adds exact paths to Git's local `info/exclude` file. Removal cleans up the installer’s entries. Switching reserves exclusions for the selector and its two transition files. A tracked local file blocks the corresponding operation. If Git was initialized after installation, repeat the install and switch before committing. Inspect `git status` before sharing a checkout. Do not ignore the entire `.agent-dev/` tree or unrelated native settings. Keep the approval ledger available on every checkout. Where decision history is private, transfer it through your own trusted backup channel.

After handover to another host, run `solo host remove codex`, `solo host remove opencode` or `solo host remove antigravity`. The last removal deletes the shared generated files. It leaves project records, host-owned caches and unmanaged files alone. Remove the CLI last with `npm uninstall -g solofactory`.

## Role delegation

The CEO keeps the main conversation and delegates to distinct sessions. Use the same [role tree](../playbook/organization.md) across hosts. A skill supplies instructions. The host starts the agent. Prefer installed role agents and verify their IDs in `solo swarm --json`. A manager without nesting support can run in a separate primary session to dispatch its team. Keep the approved dispatch mode and use a fresh context for independent review.

For skills alone, give each fresh native agent its role skill and brief. Register actual sessions as they start. This example uses illustrative IDs for a CEO and two managers. Start the CTO when engineering work is authorized. Replace `solo` with `node /path/to/skills/ceo/scripts/solo-check.mjs` when using the bundled checker.

```sh
solo swarm start codex:main ceo
solo swarm start codex:discovery product-manager codex:main
solo swarm start codex:engineering cto codex:main
solo swarm --agent codex:engineering --json
```

After confirmed exit, run `solo swarm stop codex:engineering` and do the same for discovery before stopping the CEO. Use fresh IDs for replacements. Active reports block host changes. On a guarded installation, the operator can report a missing child event under an already bound primary. Use the bound parent's prefixed ID and skip registering the CEO again. Never report a denied spawn or promote a child to a bound primary.

Reports live in `.agent-dev/ceo/reported-swarm.jsonl`. They appear as `reported` in text and carry `"source": "reported"` in JSON. They grant no tool permissions and provide no proof of work or independence. Only native records and authorized bindings participate in enforcement.

### Formal decisions with skills alone

With the SoloFactory CLI installed and both predictors disabled, the human can run `solo host present D-0001` for an existing frozen packet without selecting a host. The presenter records a human terminal answer with no host attribution. It leaves the host selector and running agents alone. A chat answer remains provisional until the human confirms the choice. Configured predictors require a selected integration.

## Run a supervised project

The following procedure applies to Codex, OpenCode and Antigravity. Use the same skills and records throughout. Run the commands from a terminal controlled by the human, outside the agent's tool environment. The names and IDs below are examples.

1. **Start a new primary conversation.** Confirm the active installation and check `solo host status`. Compare the observed session with the actual native ID in the host. A host-provided ID is evidence of a session, never proof that the human authorized a role. Do not bind a delegated child as a new primary or use a conversation that already worked on the material it would review.
2. **Bind a role.** Run `solo host bind SESSION ceo` with the raw native ID, omitting the `codex:`, `opencode:` or `antigravity:` prefix. Use the full prefixed ID for `solo host unbind HOST:SESSION`. A session gets one role for its lifetime. Terminate it in the host before unbinding it. A native stop notification does not release a reservation.
3. **Discover and refine.** The CEO routes the request. The Product Manager owns discovery, the refined vision, mission and backlog. The Product Analyst and QA Lead draft specs and verification strategies. A bound primary can propose new records within its role and native permissions. Existing files, the tracker, configuration, approved records and protected state require independent operator action. If an edit is unavailable, the agent returns a proposed patch. The human reviews and applies it in a trusted environment. Use `solo validate`, `solo lifecycle` and `solo backlog` to see what is missing.
4. **Decide and approve.** Use the [decision flow](#formal-decisions-and-predictions) for each approval. Use the ordinary `solo approve` command for the exact target and current revision. Preserve independent review and verification. A permission prompt to run a tool never grants an approval.
5. **Dispatch.** A CTO supervises the operation. Select `central` in the mission before approval where nesting is unavailable. The supervised template defaults to central. Only the CTO routes build assistance in central mode. An existing approved nested envelope is not rewritten. If it is incompatible, get a new approval for a compatible mission or keep that operation on a capable host.
6. **Build.** Reserve the item first, then launch a fresh primary worker. A Tech Lead can implement or coordinate read-only Developers as authorized. The launcher accepts only a reserved assignment, validates the mission and branch, and rejects unsafe ownership patterns. A concrete path or directory prefix with an optional trailing `/**` is supported. Launch checks ownership again after inspecting the host. A change before binding requires a new launch. After binding, both the original and current ownership rules must allow each edit. It does not expand broad globs into wider write access. Open another trusted terminal to bind the new session to the reservation. Wait for the session and launch ID to appear together in `solo host status`. If needed, start with an inspection-only message to trigger context loading. A worker launched by the CLI must report the original launch ID. If this fails, stop and reconcile the reservation. Supply the printed brief if the host has not injected the bound role yet.
7. **Verify independently.** Use fresh Reviewer and QA Engineer contexts with the approved verification strategy and a specific revision. The operator runs the actual checks under the project's independent execution controls, captures output with `solo record`, reviews the evidence and commits the records. Never execute untrusted repository code with write access to the primary approval ledger or sealed data. If a safe check environment or independent reviewer is missing, keep the gate blocked.
8. **Close and accept.** Stop and unbind each session, inspect `solo operation status`, then release only with the outcome the evidence supports. Integrate with the existing operation command when authorized. Use `solo acceptance` and the acceptance skill for the human's remaining decisions. Acceptance, merge authority and shipping authority remain distinct.

A typical assignment spans two terminals. The first terminal stays attached to the native host.

```sh
solo operation status
solo operation assign --item B-001
solo host launch W-1
```

In the second terminal, after confirming the ID, bind the session, review its changes and commit the observed work. Run these steps as work progresses.

```sh
solo host status
solo host bind SESSION tech-lead W-1
solo swarm --agent HOST:SESSION --json
solo host commit W-1 "Implement the agreed interface"
solo operation status
```

`solo host commit` is for changes observed through matching pre-tool and post-tool events. It checks session, worktree, branch, ownership, Git object hashes and staged contents. An unpaired event, mixed authorship, an extra staged file, or a filter that changes the bytes can prevent attribution. Inspect the worktree and index before retrying. Record authored changes separately from human-authored evidence. Commits outside this path may lack attribution. Never manufacture an observation or certify authorship from a trailer.

If the host has no reliable worker-stop report, the operator checks the branch, checks and evidence directly. A `SOLO-REPORT`, idle event or successful host exit alone cannot establish completion. Run `solo operation release --assignment W-1 --outcome completed` only after review. Use `solo operation --help` for alternative outcomes. A build claiming a concrete contract interface also needs that interface present in its worktree.

## Formal decisions and predictions

```sh
solo decision open D-0001
solo host present D-0001
solo decision history --json
solo calibration --json
```

The presenter requires an interactive TTY. It dispatches configured predictors against the opened payload, shows the frozen proposal, question and ordered choices, and records the operator's selected number or free response with the packet hash, payload hash, host, local username and presentation session. Enter cancels. A request for a recommendation keeps the decision open and assisted. Have the framing role supply its recommendation in Exploration, then present the same packet again. A changed proposal, stale approval target, ambiguous choice or replay cannot silently become an unassisted vote. The approval ledger still requires a separate human command.

Claude Code retains its native pre-presentation and post-answer checks, decision IDs and `solo decision predict` interception. The hook matches the presentation to the session and tool call. Use the existing [decision examples](ceo/decisions.md). On the supervised integrations, direct chat and native questions remain useful for exploration. The terminal is the supported formal channel. A TTY check prevents piping an answer, but cannot distinguish a human from an unrestricted process that controls a terminal. Protect it accordingly.

New supervised installations supply a template with both predictor slots off. Existing `.agent-dev/predictors.yaml` stays untouched. An optional command predictor can be any trusted executable implementing [the predictor protocol](../templates/predictors.yaml). HTTP POST uses the same canonical JSON bytes. Header values come from the named environment variables. Do not commit credentials. A host predictor can also be requested explicitly.

```yaml
ceo:
  transport: host
  host: claude
  model: opus
  timeout_seconds: 180
external: null
```

- The legacy `transport: claude` remains valid. It cannot run silently on a different host. `transport: host` selects the active adapter. Supply the requested model. Optional `host`, `provider` and `model_id` pins reject an incompatible host or mismatched reported identity. Use `model_id` for the expected actual ID when the requested model is an alias.
- The Claude invocation uses a fresh directory, a dedicated system prompt and schema, no session persistence, no operational tools, strict MCP configuration and safe mode. The local fixture verified the protocol and tool surface. Managed policies, provider routing and the local environment remain trusted. Disable prediction if they add context. Codex and Antigravity have no verified tool-free, context-free native transport here. An attempted host prediction records a failure. No paid API or substitute model is selected.
- Each command runs in a separate empty directory with contextual variables filtered. This is **not process isolation**. A command or endpoint with arbitrary access could read private records, remember prior requests or share information. Use independently trusted, context-free implementations with restricted access. Both slots receive the same frozen request. Neither receives the other result or an answer through this protocol.
- A failed attempt is recorded. The presenter can proceed after the required attempts. A successful prior prediction for that payload is reused. Calibration excludes assisted, late, rewritten and otherwise ineligible outcomes under the existing rules. The recorded execution host, adapter version, reported provider, model/version and inference configuration enter the cohort hash alongside the slot, transport, task and context policy. Pre-upgrade cohorts remain separate. Existing calibration history stays intact, but a new cohort can take time to qualify for delegation. No guarded integration exercises standing delegation.

### Isolated prediction through OpenCode

The normal OpenCode integration inherits your provider choices. The **optional predictor** uses a narrower, verified configuration. It requires the 1.19.6 binary and its bundled `@ai-sdk/openai-compatible` transport. This can point to your own local model. Supply exactly one trusted provider and model in a separate JSON file controlled by the operator, outside the project. Adapt these example names and limits to your actual provider.

```json
{
  "provider": {
    "local": {
      "name": "Local inference",
      "npm": "@ai-sdk/openai-compatible",
      "options": { "baseURL": "http://127.0.0.1:8000/v1", "apiKey": "{env:SOLO_PREDICT_AUTH}" },
      "models": { "my-model-v1": { "name": "My model", "limit": { "context": 64000, "output": 1024 } } }
    }
  }
}
```

Set `SOLO_OPENCODE_PREDICT_CONFIG` to that file's absolute path in the **human terminal**. Supply the credential through the named `SOLO_PREDICT_*` environment variable or omit `apiKey` if the provider needs none. Use a protected transport for a remote provider. Do not put credentials in the file, URL, product records or logs. Configure the corresponding slot in `.agent-dev/predictors.yaml`.

```yaml
ceo:
  transport: host
  host: opencode
  provider: local
  model: my-model-v1
  timeout_seconds: 90
external: null
```

Each prediction gets a disposable home, configuration, working directory and session. The adapter disables project discovery, default plugins, external skills, tools and compaction. A dedicated plugin admits one fresh text message, substitutes the frozen envelope, replaces the system context with the predictor prompt and checks the native model before dispatch. The result requires a matching session, model and provider with a single completed text turn. Operational configuration, file expansion, arbitrary plugins, inline credentials, unverified model aliases and variants are unsupported. A missing or mismatched configuration records a failure. The runtime captures the provider configuration digest, model ID, host version and observed inference parameters. Pin an immutable model ID. A remote server can still misrepresent what it ran.

### Task models

Use `solo host launch W-1 path/to/profile.yaml` with the [task profile](../templates/task-execution-profile.yaml). `effort.requirement` and the rationale describe the job. `provider`, `model_id` and `native_setting` request a concrete mapping. A native effort needs a model and `mapping_evidence_ref`. Omitting the mapping inherits host settings. An explicit profile setting is a constraint. The supervised launcher refuses pins that the integration cannot verify. OpenCode takes a provider/model pair and an optional configured variant. Codex and Antigravity workers can pin a model ID. Their current hooks do not establish provider or reasoning settings, so configure those natively as preferences only. Claude Code workers continue to use native agent definitions and the existing plugin hierarchy. Use native Claude Code selection for those sessions.

The launch request and profile hash are recorded separately from observed execution in `.agent-dev/ceo/swarm.jsonl`. The adapter checks explicit pins at binding and on subsequent observations. Missing or changed required values block intercepted work. Attributed commits carry the settings observed at edit time and identify mixed executions. Check the reported model and provider before relying on an experiment. Missing telemetry stays unknown. CLI model aliases, backend fallbacks and provider internals are not independently verifiable. Do not run a constrained experiment when the required identity cannot be confirmed.

## Handover and interrupted work

Run these steps from the main checkout. They preserve the original operation log and all recorded attempts.

1. Pause new dispatch if needed with `solo operation pause --reason "host handover"`. Stop native processes, children and background jobs **in the old host**. Confirm that no timers or remote agents will resume work. A terminal command cannot cancel them by changing a file.
2. Run `solo host status`, `solo operation status --json`, `solo swarm --json` and `solo validate`. Check the ledger, item branch heads, assigned worktrees, evidence and any uncommitted changes. A paused operation stays paused across a switch.
3. Save reviewed changes before releasing the assignment. Resolve incomplete Git operations, missing worktrees, changed branches, malformed logs and unknown worktrees. Never delete an unrecognized worktree or discard changes to make the check pass. Stop and unbind children before parents. For a confirmed stale native agent run `solo host unbind HOST:SESSION`, or use the original unprefixed agent ID for legacy Claude records. For an unmatched spawn use `solo host unbind request:INDEX` only after confirming that the request never started or has been cancelled. If a launcher crashed, confirm that its process and children are gone, then run `solo host unbind launch:ID` using the UUID in `solo host status`. This closes the launch entry only. Unbind any stopped sessions separately. The operator stop record does not attest success.
4. Release each open reservation through normal operation commands. For example, `solo operation release --assignment W-1 --outcome cancelled --reason "handover after saving partial work"`. Use the actual outcome. Existing attempt, replacement, cancellation and budget accounting applies.
5. Check the destination integration and run `solo host switch opencode`, substituting the chosen ID. The CLI checks guarded installations before activation. The switch validates the project and rejects open assignments, unfinished launches, live tracked agents, pending requests, dirty or misplaced operation worktrees and interrupted Git operations. Check `solo host status` again. Start a fresh session and reserve the item again when eligible. A replacement can reuse the branch, worktree and run without inheriting the old identity. Resume the operation explicitly when authorized.

The selector is `.agent-dev/host.local.json`. Changes use exclusive creation of a sibling `.lock` file and rename a complete `.next` file. A lock blocks guarded transitions and hooks. If the machine stopped during a change, inspect the lock's PID and timestamp, confirm no live process, preserve both selector files outside the checkout, and reconcile them with the operation and swarm logs. Only the operator should move stale lock or pending files aside after that inspection. Never assume a partially written binding was granted. A crash between an append and a selector update may leave an orphaned start or attachment. Inspect it, confirm the stop, unbind and reconcile the reservation before retrying.

This protects local transitions. It cannot revoke a previously launched process, detect every unobserved background task or serialize arbitrary CLI invocations. Do not start a second host concurrently, share a selector between machines, or use an old plugin that ignores the selector in a multi-host checkout.

## Trust boundaries

| Layer | What it can check | What remains outside it |
|---|---|---|
| Shared runtime | Role relationships, dispatch, assignment scope, approval revision, packet identity, evidence paths, Git branch and record validity | Whether reported observations are honest or whether the underlying machine is compromised |
| Native restrictions | Host-specific file, tool, process and network access on covered execution paths | Other processes, administrative policy, user-granted exceptions, other extensions and any uncovered path |
| Adapter hooks | Normalized intercepted calls, observed edits, allowed actions, session and parent checks | Disabled, untrusted, crashed or skipped hooks and unreported child identities |
| Trusted operator | Binding, cancellation confirmation, execution of checks, formal answers, protected records, approval and integration | A shared unrestricted shell cannot authenticate a human |
| Skill text | Responsibilities, evidence obligations, routing, escalation and recommendations | No deterministic enforcement |

**Claude Code.** Keep the [existing plugin sandbox](../README.md#trust-boundary). File checks, Bash snapshots, post-failure restoration, append-only checks, tracker rules, approval uses, interop restrictions and stop checks remain in the native path. The selector and its transition files join the protected snapshot set. Background processes, arbitrary external tools and same-user changes remain outside hook-only protection. The existing hook pairs same-type agent starts by request order. Inspect ambiguous concurrent starts before relying on lineage.

**Codex.** A pre-tool denial is effective on covered calls. Failure, timeout or malformed hook output can allow execution. Input to an already-open shell and some hosted tools lack equivalent coverage. Use the named read-only profile with deny rules for Git and sealed state. The assignment launcher scopes writes to concrete ownership paths and disables native subagents. If effective settings differ, stop. No rule here proves that a host extension cannot bypass the shell sandbox.

**OpenCode.** V1 native rules deny shell and external directory access, require edit approval and constrain tasks and skills. The plugin checks caller, paths and parentage. Other plugins can affect arguments and policy. Idle is a notification, never proof of a successful worker. Enforce isolation independently where the plugin cannot protect a resource.

**Antigravity.** Hooks use camel-case event fields and require a single mounted workspace. Approved intercepted commands, edits and spawns request native review. The CLI launcher also requests strict review. The terminal sandbox alone does not protect all IDE writes. Configure native deny rules for the sealed directory, Git internals and protected writes. Verify permissions, hook activation and tool lists locally. Do not infer completion, child identity or a formal answer from a conversation artifact.

**Common restrictions.** On the guarded surface an unbound session has read-only access. New drafts are limited by role. Assigned product writes require the bound Tech Lead, matching active assignment, approved mission, correct branch and owned path. An intercepted shell command must be an exact permitted inspection. Unsupported tools, daemon execution, escalation, unverified resumes, writes to protected state and paths through links are denied. Child agents have no write authority. A missing hook, unknown bypass, untrusted plugin or insufficient filesystem restriction means **no access to protected work**. Use an independently restricted environment or give the host only sanitized material for a proposal and have a trusted operator validate the result. Never certify a proposal as independent verification or replace an enforcement gap with a prompt.

## Implementation and maintenance

The original host dependencies included the plugin and marketplace layouts, role frontmatter, skill namespace and tool names, subagent depth and message routing, command-specific sandbox exclusions, hook environment variables and snapshots, question/answer schemas, prediction invocation, Git attribution, heartbeat and the generated per-skill checker. These now meet the shared core at a few entry points.

| Source | Responsibility |
|---|---|
| [Playbook](../playbook/organization.md), [skills](../skills/), [templates](../templates/) and [agent definitions](../agents/) | One methodology, role contracts and record templates. The researcher brief is the agent body. Other role bodies live in their skills |
| [Project runtime](../runtime/solo-lib.mjs) and [decision runtime](../runtime/solo-ceo.mjs) | Canonical state, validation, lifecycle, worktrees, scheduling, authority, packets, calibration, trust and provenance reports |
| [Policy](../runtime/solo-policy.mjs), [handover](../runtime/solo-handover.mjs), [attribution](../runtime/solo-provenance.mjs) | Shared actions, role and worker checks, operator bindings, ownership and observed edits |
| [Prediction](../runtime/solo-predict.mjs) | Frozen envelope, command and HTTP transports, adapter invocation, pin checks, isolation failures and cohort separation |
| [Adapter registry](../hosts/index.mjs) and [terminal](../hosts/terminal.mjs) | Native identity, events, hook responses, installation, model translation and formal interaction |
| [Catalog](../hosts/catalog.mjs), [generator](../hosts/install.mjs) and [sync](../scripts/sync.mjs) | Role and skill generation, localized references, consistency checks, install ownership, updates and removal |

The old `runtime/solo-hook.mjs` entry point loads the Claude adapter so existing plugin commands still resolve. `runtime/claude-settings.mjs` implements the adapter command exposed by the installed CLI. Existing `solo:` names and the `claude` transport remain accepted at the compatibility boundaries. The checker can still run without any host executable. No record format migration is required.

### Adding a host

Register an independent adapter with an ID, version, capabilities, native event mapping, model/launch translation, installation artifacts and instructions. Translate native events to context, inference, before/after, start/finish and stop where supported. Translate a tool into a read, edit, inspection, command, skill or spawn with its actual identity and targets. Unsupported actions lose access. Implement a native response or raise the host's supported rejection. Keep richer native controls local, as in the Claude snapshot and question handlers. A native predictor is optional and requires an isolated, attributable invocation. Add fixtures and a probe before declaring capabilities. Keep role rules, approval decisions and statistical policy in the runtime.

### Verification

```sh
node scripts/sync.mjs --check
npm test
npm run probe -- claude codex opencode antigravity
SOLO_PROBE_CLAUDE_TOOLS=1 SOLO_PROBE_CODEX_TOOLS=1 SOLO_PROBE_OPENCODE_TOOLS=1 npm run probe
```

Run these commands in a source checkout. The normal suite uses Node, temporary Git repositories, native event fixtures, a mocked HTTP response, local command predictors and an npm pack/install/uninstall round trip. The optional `scripts/probe-hosts.mjs` requires local executables. Set `SOLO_PROBE_CLAUDE`, `SOLO_PROBE_CODEX`, `SOLO_PROBE_OPENCODE` or `SOLO_PROBE_ANTIGRAVITY` to an absolute binary path to select a version. The last command requires loopback permission. Probes use disposable homes and dummy projects. They do not use a paid inference endpoint. Hosts may still perform their own dependency lookup.

| Binary checked on macOS | Verified | Still unverified |
|---|---|---|
| Claude Code 2.1.332 | Marketplace and plugin validation, loaded plugin, ordinary and sealed reads, fresh structured predictor with local Messages fixture | Authenticated inference, real user questions, heartbeat delivery and background tree under load. Validator flagged the missing icon and undeclared network hosts |
| Codex CLI 0.177.1 | App-server skill, hook trust and effective scoped profile checks. Verified launch ID and model pin. Local Responses fixture exercised context, allowed and denied reads, owned patch, neighboring patch rejection, Git attribution and a blocked worker report through Stop. A separate local sandbox experiment allowed a scoped write and rejected neighboring, ledger and config writes and a sealed read | Authenticated subscription runs, end-to-end child lifecycle and native UI. No claim for hosted or remote Codex environments |
| OpenCode 1.19.6 | Effective agent config, permission order and skills, V1 plugin load, context, provider/model, allowed read, denied sealed read, approved owned write, rejected neighbor, attributed commit, reviewer task with verified first-turn role, parent and idle event, isolated single-turn predictor through a loopback endpoint with exact message equality and a rejected model mismatch | External providers, nested waves, background notifications, resume and cancellation under a live model |
| Antigravity CLI 1.5.29 and 1.5.30 | Strict validation, native plugin install and removal, 10 agents, 16 skills and one hook group in the installed inventory. `agy agents` listed the primary CEO. A missing logo was informational | Workspace-only agent discovery was inconclusive. App, IDE and CLI model execution, permission prompts, callbacks, child behavior and authenticated sessions remain unverified |

The original 148 tests passed with the machine's global Git signing settings isolated. The extended suite passed 206 tests across 34 suites with no skips. The sync check covered all 16 skills. Tests isolate Git settings for temporary projects without changing user configuration.

These probes exercise host plumbing. They do not measure model quality or demonstrate a fully autonomous four-host mission. A disposable interactive terminal also exercised cancellation and numbered selection without writing an approval. The shared tests cover event normalization, authority, human capture, payload equality, supervision, worktree reuse, cancelled and interrupted operations, tamper attempts and ledger continuity. One test follows a single approved contract through Claude selection, Codex edits, read-only OpenCode inspection with an operator-run check, Antigravity integration and return to Claude. The Git worktrees, check, commits, merge and ledger comparison are real. Native callbacks in that test are fixtures.
