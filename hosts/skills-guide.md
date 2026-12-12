## Skills without an integration

Use the bundled checker with `node runtime/solo-check.mjs` (resolve the path relative to this guide) from the project directory. When native lifecycle tracking is absent, the manager records each actual session with these commands. Use the host name and the native ID or a unique session label when the host hides IDs. Pass the recorded ID to the child. Serialize updates and reuse existing registrations across turns.

- Register the main conversation once with `solo-check swarm start HOST:SESSION ceo`.
- After a successful spawn, run `solo-check swarm start HOST:CHILD ROLE HOST:PARENT`. Check `solo-check swarm --agent HOST:CHILD` before relying on the handoff.
- On confirmed exit run `solo-check swarm stop HOST:CHILD`, children first. Stop the CEO when its session ends. Use a fresh ID for a replacement.

These reports describe coordination only. They cannot bind a session, prove execution, attach a worker, grant permissions or satisfy evidence gates. Never use them to bypass an integration denial. If registration fails, reconcile the session before continuing delegation.

## Formal decisions

With predictors disabled, freeze each decision with `solo-check decision open <ID>`. Have the human run `solo host present <ID>` in their own interactive terminal using the installed CLI. This works without installing an adapter or switching hosts. Check the recorded outcome before resuming the asker. An existing open packet can be presented directly. Never replay a chat answer as terminal input. Configured predictors require a selected integration.

For setup, inspect existing project instructions and preserve unrelated text. Confirm routing, tracker access, local server access and approved record storage with the human. Leave predictors disabled until configured with consent. Without verified runtime support, keep protected actions and delegated decisions blocked. Never treat a chat reply as a recorded approval. Use explicit supervisor turns when scheduled wake-ups are unavailable.
