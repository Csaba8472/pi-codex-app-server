export default function (pi: any) {
  pi.registerCommand?.("codex-app-server-help", {
    description: "Show how to start the Pi-backed Codex app-server replacement",
    handler: async (_args: unknown, ctx: any) => {
      ctx.ui?.setWidget?.("codex-app-server", [
        "Pi-backed Codex app-server replacement",
        "Start with: pi-codex-app-server --listen stdio://",
        "Drop-in shim: codex app-server --listen stdio://",
        "WebSocket: pi-codex-app-server --listen ws://127.0.0.1:17321",
      ]);
    },
  });

  pi.registerCommand?.("codex-app-server-env", {
    description: "Show environment variables for the Pi-backed app-server",
    handler: async (_args: unknown, ctx: any) => {
      ctx.ui?.setWidget?.("codex-app-server", [
        `PI_CODEX_APP_SERVER_HOME=${process.env.PI_CODEX_APP_SERVER_HOME ?? "(default ~/.pi/codex-app-server)"}`,
        `PI_CODEX_APP_SERVER_PI=${process.env.PI_CODEX_APP_SERVER_PI ?? "pi"}`,
        `PI_CODEX_APP_SERVER_MODEL=${process.env.PI_CODEX_APP_SERVER_MODEL ?? "(pi default)"}`,
        `PI_CODEX_APP_SERVER_ARGS=${process.env.PI_CODEX_APP_SERVER_ARGS ?? "[]"}`,
      ]);
    },
  });
}
