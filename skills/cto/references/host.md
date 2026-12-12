# Running the organization

SoloFactory defines the roles and reporting lines. The active host provides sessions, tools and notifications. Use the [organization](organization.md) for every delegation. Read any execution instructions supplied by the active integration before setup or dispatch. Follow its permissions and use its installed names.

## Delegation

Keep the CEO in the main conversation. Start the Product Manager for discovery and the CTO for approved engineering work in separate contexts. Each manager does the same for its allowed children. Loading another role's skill in the current conversation does not start an agent.

1. Choose the role from the organization tree. Check the approved dispatch mode, available depth and permissions. In central dispatch a Tech Lead requests help through the CTO.
2. Start the installed role agent. In a skills-only installation, use a fresh native agent when custom roles are unavailable. Give it the exact role, the path to its installed skill, the manager's ID, the assignment brief, limits, evidence requirements and return destination. Require it to load its own skill before work. For a researcher, give a read-only investigation brief requiring sources and unresolved questions.
3. Verify the child ID and parent in `solo swarm` through the active integration. Track each child until it reports. Forward results to its manager and verify the evidence. Report whether work ran in this context or in separate sessions, and how the sessions were tracked.
4. If nesting is unavailable, use a separate primary session for the manager to dispatch its team under the same brief. Preserve its reporting line to the CEO. If the host cannot isolate sessions, report the blocked role. Never simulate a worker or claim an independent review in the author's context.

## Skills without an integration

Use the bundled checker with `node ../scripts/solo-check.mjs` (resolve the path relative to this guide) from the project directory. When native lifecycle tracking is absent, the manager records each actual session with these commands. Use the host name and the native ID or a unique session label when the host hides IDs. Pass the recorded ID to the child. Serialize updates and reuse existing registrations across turns.

- Register the main conversation once with `solo-check swarm start HOST:SESSION ceo`.
- After a successful spawn, run `solo-check swarm start HOST:CHILD ROLE HOST:PARENT`. Check `solo-check swarm --agent HOST:CHILD` before relying on the handoff.
- On confirmed exit run `solo-check swarm stop HOST:CHILD`, children first. Stop the CEO when its session ends. Use a fresh ID for a replacement.

These reports describe coordination only. They cannot bind a session, prove execution, attach a worker, grant permissions or satisfy evidence gates. Never use them to bypass an integration denial. If registration fails, reconcile the session before continuing delegation.

## Formal decisions

With predictors disabled, freeze each decision with `solo-check decision open <ID>`. Have the human run `solo host present <ID>` in their own interactive terminal using the installed CLI. This works without installing an adapter or switching hosts. Check the recorded outcome before resuming the asker. An existing open packet can be presented directly. Never replay a chat answer as terminal input. Configured predictors require a selected integration.

For setup, inspect existing project instructions and preserve unrelated text. Confirm routing, tracker access, local server access and approved record storage with the human. Leave predictors disabled until configured with consent. Without verified runtime support, keep protected actions and delegated decisions blocked. Never treat a chat reply as a recorded approval. Use explicit supervisor turns when scheduled wake-ups are unavailable.
