# Pi Codex App Server

Use the Pi-backed Codex app-server compatibility backend when a client expects the `codex app-server` JSON-RPC protocol but the agent backend should be Pi.

Useful commands:

```bash
pi-codex-app-server --listen stdio://
pi-codex-app-server --listen ws://127.0.0.1:17321
codex app-server --listen stdio://
```

Prefer the direct `pi-codex-app-server` binary unless a workflow hard-codes `codex app-server`.

Migration:

```yaml
# old
command: codex --config shell_environment_policy.inherit=all app-server

# new direct backend
command: pi-codex-app-server
args:
  - --listen
  - stdio://
```

For model routing, set `PI_CODEX_APP_SERVER_MODEL` or pass a `model` field in `thread/start` or `turn/start`.
