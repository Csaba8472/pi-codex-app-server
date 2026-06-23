import assert from "node:assert/strict";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { RpcProcess } from "./jsonrpc-client.js";

test("initialize returns app-server compatible metadata", async () => {
  const home = await mkdtemp(join(tmpdir(), "pi-codex-home-"));
  const rpc = new RpcProcess({ PI_CODEX_APP_SERVER_HOME: home });
  try {
    const result = await rpc.call("initialize", {
      clientInfo: { name: "test" },
      capabilities: { experimentalApi: true },
    });
    assert.match(result.userAgent, /^pi-codex-app-server\//);
    assert.equal(result.codexHome, home);
    assert.ok(result.platformFamily);
    assert.ok(result.platformOs);
  } finally {
    rpc.close();
  }
});

test("codex shim accepts global config before app-server", () => {
  const result = spawnSync(process.execPath, [
    "./bin/codex.js",
    "--config",
    "shell_environment_policy.inherit=all",
    "app-server",
    "--help",
  ], {
    cwd: process.cwd(),
    encoding: "utf8",
  });

  assert.equal(result.status, 0);
  assert.match(result.stdout, /Pi implementation of the Codex app-server/);
});

test("thread lifecycle persists and lists threads", async () => {
  const home = await mkdtemp(join(tmpdir(), "pi-codex-home-"));
  const rpc = new RpcProcess({ PI_CODEX_APP_SERVER_HOME: home });
  try {
    const started = await rpc.call("thread/start", {
      cwd: process.cwd(),
      model: "pi/test",
      experimentalRawEvents: false,
      persistExtendedHistory: false,
    });
    assert.equal(started.model, "pi/test");
    assert.equal(started.thread.status.type, "idle");

    await rpc.call("thread/name/set", { threadId: started.thread.id, name: "Test Thread" });
    const read = await rpc.call("thread/read", { threadId: started.thread.id, includeTurns: true });
    assert.equal(read.thread.name, "Test Thread");

    const listed = await rpc.call("thread/list", { limit: 10 });
    assert.equal(listed.data.length, 1);
    assert.equal(listed.data[0].id, started.thread.id);
  } finally {
    rpc.close();
  }
});

test("ephemeral threads stay available for the server process", async () => {
  const home = await mkdtemp(join(tmpdir(), "pi-codex-home-"));
  const rpc = new RpcProcess({ PI_CODEX_APP_SERVER_HOME: home });
  try {
    const started = await rpc.call("thread/start", {
      cwd: process.cwd(),
      ephemeral: true,
      experimentalRawEvents: false,
      persistExtendedHistory: false,
    });
    assert.equal(started.thread.ephemeral, true);

    const read = await rpc.call("thread/read", { threadId: started.thread.id, includeTurns: true });
    assert.equal(read.thread.id, started.thread.id);

    const loaded = await rpc.call("thread/loaded/list", {});
    assert.deepEqual(loaded.threadIds, [started.thread.id]);
  } finally {
    rpc.close();
  }
});

test("filesystem and command methods work without codex", async () => {
  const home = await mkdtemp(join(tmpdir(), "pi-codex-home-"));
  const workspace = await mkdtemp(join(tmpdir(), "pi-codex-work-"));
  const rpc = new RpcProcess({ PI_CODEX_APP_SERVER_HOME: home });
  try {
    const file = join(workspace, "hello.txt");
    await rpc.call("fs/writeFile", {
      path: file,
      dataBase64: Buffer.from("hello").toString("base64"),
    });
    assert.equal(await readFile(file, "utf8"), "hello");

    const read = await rpc.call("fs/readFile", { path: file });
    assert.equal(Buffer.from(read.dataBase64, "base64").toString("utf8"), "hello");

    const command = process.platform === "win32"
      ? ["cmd", "/c", "echo command-ok"]
      : ["sh", "-lc", "echo command-ok"];
    const result = await rpc.call("command/exec", { command, cwd: workspace });
    assert.equal(result.exitCode, 0);
    assert.match(result.stdout, /command-ok/);
  } finally {
    rpc.close();
  }
});

test("turn/start runs a Pi-compatible runner and emits Codex notifications", async () => {
  const home = await mkdtemp(join(tmpdir(), "pi-codex-home-"));
  const runner = join(home, "runner.js");
  await writeFile(runner, "console.log('runner saw: ' + process.argv.at(-1));\n", "utf8");
  const rpc = new RpcProcess({
    PI_CODEX_APP_SERVER_HOME: home,
    PI_CODEX_APP_SERVER_RUNNER: process.execPath,
    PI_CODEX_APP_SERVER_RUNNER_ARGS: JSON.stringify([runner]),
  });
  try {
    const started = await rpc.call("thread/start", {
      cwd: process.cwd(),
      experimentalRawEvents: false,
      persistExtendedHistory: false,
    });
    const result = await rpc.call("turn/start", {
      threadId: started.thread.id,
      input: [{ type: "text", text: "hello pi", text_elements: [] }],
    });

    assert.equal(result.turn.status, "inProgress");
    const completed = await rpc.waitForNotification("turn/completed");
    assert.equal(completed.params.turn.status, "completed");
    assert.match(completed.params.turn.items.at(-1).text, /runner saw: hello pi/);
    assert.ok(rpc.notifications.some((item) => item.method === "turn/started"));
    assert.ok(rpc.notifications.some((item) => item.method === "turn/completed"));
    assert.ok(rpc.notifications.some((item) => item.method === "item/agentMessage/delta"));
  } finally {
    rpc.close();
  }
});

test("turn/start responds before the Pi runner finishes", async () => {
  const home = await mkdtemp(join(tmpdir(), "pi-codex-home-"));
  const runner = join(home, "slow-runner.js");
  await writeFile(runner, [
    "setTimeout(() => {",
    "  console.log('slow runner done: ' + process.argv.at(-1));",
    "}, 1500);",
  ].join("\n"), "utf8");
  const rpc = new RpcProcess({
    PI_CODEX_APP_SERVER_HOME: home,
    PI_CODEX_APP_SERVER_RUNNER: process.execPath,
    PI_CODEX_APP_SERVER_RUNNER_ARGS: JSON.stringify([runner]),
  });
  try {
    const started = await rpc.call("thread/start", {
      cwd: process.cwd(),
      experimentalRawEvents: false,
      persistExtendedHistory: false,
    });

    const start = performance.now();
    const result = await rpc.call("turn/start", {
      threadId: started.thread.id,
      input: [{ type: "text", text: "slow hello", text_elements: [] }],
    });
    const elapsedMs = performance.now() - start;

    assert.equal(result.turn.status, "inProgress");
    assert.ok(elapsedMs < 1000, `turn/start took ${elapsedMs}ms`);

    const completed = await rpc.waitForNotification("turn/completed");
    assert.match(completed.params.turn.items.at(-1).text, /slow runner done: slow hello/);
  } finally {
    rpc.close();
  }
});
