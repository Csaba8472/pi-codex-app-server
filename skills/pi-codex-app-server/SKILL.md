---
name: pi-codex-app-server
description: Use the Pi-backed Codex app-server compatible JSON-RPC backend.
---

# Pi Codex App Server

This package implements a Codex `app-server` compatible backend using Pi.

Start it as either:

```bash
pi-codex-app-server --listen stdio://
codex app-server --listen stdio://
```

The second form is a compatibility shim from this package, not the OpenAI Codex CLI.

Prefer `pi-codex-app-server` directly when workflows can be changed. Use the `codex app-server` shim only for clients that hard-code the Codex command name.

Existing Codex-style workflow commands can be migrated from:

```yaml
command: codex --config shell_environment_policy.inherit=all app-server
```

to:

```yaml
command: pi-codex-app-server
args:
  - --listen
  - stdio://
```

The `--config shell_environment_policy.inherit=all` flag is ignored by the shim because this backend inherits the process environment by default.

## Runtime

- `turn/start` executes `pi --print --no-session --mode text`.
- Threads and turns are stored under `PI_CODEX_APP_SERVER_HOME`, or `~/.pi/codex-app-server`.
- Filesystem, command, model, config, and common thread methods use native Node implementations.
- Unsupported Codex-specific cloud/plugin APIs return empty compatible responses where possible.

## Environment

- `PI_CODEX_APP_SERVER_PI`: Pi executable path, default `pi`.
- `PI_CODEX_APP_SERVER_MODEL`: model passed to `pi --model`.
- `PI_CODEX_APP_SERVER_MODELS`: comma-separated model catalog returned by `model/list`.
- `PI_CODEX_APP_SERVER_ARGS`: JSON array of extra Pi CLI args before the prompt.
- `PI_CODEX_APP_SERVER_RUNNER`: custom executable for `turn/start`, replacing `pi`.
- `PI_CODEX_APP_SERVER_RUNNER_ARGS`: JSON array of args passed to the custom runner.
