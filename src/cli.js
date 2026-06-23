import { createServer as createHttpServer } from "node:http";
import { unlinkSync, existsSync } from "node:fs";
import { WebSocketServer } from "ws";
import { CodexAppServer } from "./server.js";

export async function runCli(argv) {
  const command = argv[0];
  if (command === "help" || argv.includes("--help") || argv.includes("-h")) {
    printHelp();
    return;
  }

  if (command === "daemon" || command === "proxy" || command === "generate-ts" || command === "generate-json-schema") {
    throw new Error(`Unsupported app-server subcommand in Pi backend: ${command}`);
  }

  const listen = readOption(argv, "--listen") ?? "stdio://";
  const server = new CodexAppServer();

  if (listen === "off") {
    return;
  }
  if (listen === "stdio://") {
    server.attachStdio(process.stdin, process.stdout);
    return new Promise(() => {});
  }
  if (listen.startsWith("ws://")) {
    await listenWebSocket(server, listen);
    return new Promise(() => {});
  }
  if (listen.startsWith("unix://")) {
    await listenUnixSocket(server, listen);
    return new Promise(() => {});
  }

  throw new Error(`Unsupported --listen URL: ${listen}`);
}

function readOption(argv, name) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === name) return argv[i + 1];
    if (arg.startsWith(`${name}=`)) return arg.slice(name.length + 1);
  }
  return undefined;
}

function printHelp() {
  console.log(`Pi implementation of the Codex app-server JSON-RPC backend

Usage:
  pi-codex-app-server [OPTIONS]
  codex app-server [OPTIONS]

Options:
  --listen <URL>    stdio://, ws://IP:PORT, unix://PATH, or off
                   default: stdio://
  -h, --help       Print help

Environment:
  PI_CODEX_APP_SERVER_HOME   Storage directory for threads and config
  PI_CODEX_APP_SERVER_PI     Pi executable path, default: pi
  PI_CODEX_APP_SERVER_ARGS   Extra JSON array of args passed before the prompt
  PI_CODEX_APP_SERVER_MODEL  Default Pi model passed to --model
`);
}

async function listenWebSocket(server, listen) {
  const url = new URL(listen);
  const port = Number(url.port);
  if (!Number.isInteger(port) || port <= 0) {
    throw new Error(`WebSocket listen URL must include a port: ${listen}`);
  }

  const host = url.hostname || "127.0.0.1";
  const wss = new WebSocketServer({ host, port });
  wss.on("connection", (socket) => server.attachWebSocket(socket));
  await new Promise((resolve) => wss.once("listening", resolve));
  console.error(`pi-codex-app-server listening on ${listen}`);
}

async function listenUnixSocket(server, listen) {
  const socketPath = listen === "unix://" ? defaultUnixSocketPath() : listen.slice("unix://".length);
  if (!socketPath) throw new Error("unix:// listener requires a socket path");
  if (existsSync(socketPath)) unlinkSync(socketPath);

  const httpServer = createHttpServer();
  const wss = new WebSocketServer({ server: httpServer });
  wss.on("connection", (socket) => server.attachWebSocket(socket));

  await new Promise((resolve, reject) => {
    httpServer.once("error", reject);
    httpServer.listen(socketPath, resolve);
  });
  console.error(`pi-codex-app-server listening on unix://${socketPath}`);
}

function defaultUnixSocketPath() {
  return process.platform === "win32"
    ? "\\\\.\\pipe\\pi-codex-app-server"
    : "/tmp/pi-codex-app-server.sock";
}
