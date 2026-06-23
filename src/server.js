import { Buffer } from "node:buffer";
import { createInterface } from "node:readline";
import { watch as watchFile } from "node:fs";
import { mkdir, readFile, readdir, rm, stat, writeFile, cp } from "node:fs/promises";
import { spawn } from "node:child_process";
import { platform } from "node:os";
import { id, nowSeconds } from "./ids.js";
import { failure, JsonRpcError, JsonRpcErrorCode, success } from "./jsonrpc.js";
import { inputToText, textToUserInput } from "./input.js";
import { runPiPrompt } from "./pi-runner.js";
import { makeModel, makeThread, makeTurn, threadStartResponse } from "./shapes.js";
import { defaultHome, ThreadStore } from "./store.js";

export class CodexAppServer {
  constructor(options = {}) {
    this.store = options.store ?? new ThreadStore(options.home);
    this.memory = new Map();
    this.processes = new Map();
    this.watchers = new Map();
  }

  attachStdio(stdin, stdout) {
    const connection = new Connection((message) => stdout.write(`${JSON.stringify(message)}\n`));
    const lines = createInterface({ input: stdin });
    lines.on("line", (line) => this.handleLine(connection, line));
  }

  attachWebSocket(socket) {
    const connection = new Connection((message) => socket.send(JSON.stringify(message)));
    socket.on("message", (data) => this.handleLine(connection, data.toString("utf8")));
    socket.on("close", () => connection.abortAll());
  }

  async handleLine(connection, line) {
    let request;
    try {
      request = JSON.parse(line);
    } catch (error) {
      connection.send(failure(null, new JsonRpcError(JsonRpcErrorCode.ParseError, "Parse error")));
      return;
    }

    if (!request || typeof request !== "object" || typeof request.method !== "string") {
      connection.send(failure(request?.id ?? null, new JsonRpcError(JsonRpcErrorCode.InvalidRequest, "Invalid request")));
      return;
    }

    if (request.id === undefined || request.id === null) {
      await this.handleNotification(connection, request.method, request.params);
      return;
    }

    try {
      const result = await this.dispatch(connection, request.method, request.params ?? {});
      connection.send(success(request.id, result));
    } catch (error) {
      connection.send(failure(request.id, error));
    }
  }

  async handleNotification(_connection, method, _params) {
    if (method === "initialized") return;
  }

  async dispatch(connection, method, params) {
    switch (method) {
      case "initialize":
        return {
          userAgent: `pi-codex-app-server/${process.env.npm_package_version ?? "0.1.0"}`,
          codexHome: defaultHome(),
          platformFamily: process.platform === "win32" ? "windows" : "unix",
          platformOs: platform(),
        };
      case "thread/start":
        return this.threadStart(connection, params);
      case "thread/resume":
      case "thread/read":
        return this.threadRead(params);
      case "thread/fork":
        return this.threadFork(connection, params);
      case "thread/list":
        return this.threadList(params);
      case "thread/loaded/list":
        return { threadIds: (await this.listRecords()).map((record) => record.thread.id) };
      case "thread/archive":
        return this.setArchived(params.threadId, true);
      case "thread/unarchive":
        return this.setArchived(params.threadId, false);
      case "thread/name/set":
        return this.threadNameSet(params);
      case "thread/goal/set":
        return this.threadGoalSet(params);
      case "thread/goal/get":
        return this.threadGoalGet(params);
      case "thread/goal/clear":
        return this.threadGoalClear(params);
      case "thread/turns/list":
        return this.threadTurnsList(params);
      case "thread/turns/items/list":
        return this.threadTurnsItemsList(params);
      case "thread/compact/start":
      case "thread/backgroundTerminals/clean":
      case "thread/unsubscribe":
      case "thread/inject_items":
      case "thread/settings/update":
      case "thread/memoryMode/set":
      case "thread/metadata/update":
      case "thread/increment_elicitation":
      case "thread/decrement_elicitation":
      case "thread/approveGuardianDeniedAction":
      case "memory/reset":
        return {};
      case "thread/rollback":
        return this.threadRollback(params);
      case "thread/shellCommand":
        return this.threadShellCommand(params);
      case "turn/start":
        return this.turnStart(connection, params);
      case "turn/steer":
        return this.turnSteer(params);
      case "turn/interrupt":
        return this.turnInterrupt(connection, params);
      case "command/exec":
        return this.commandExec(connection, params);
      case "command/exec/write":
        return this.commandWrite(params);
      case "command/exec/terminate":
        return this.commandTerminate(params);
      case "command/exec/resize":
        return {};
      case "process/spawn":
        return this.processSpawn(connection, params);
      case "process/writeStdin":
        return this.processWrite(params);
      case "process/kill":
        return this.processKill(params);
      case "process/resizePty":
        return {};
      case "fs/readFile":
        return { dataBase64: (await readFile(params.path)).toString("base64") };
      case "fs/writeFile":
        await writeFile(params.path, Buffer.from(params.dataBase64, "base64"));
        return {};
      case "fs/createDirectory":
        await mkdir(params.path, { recursive: Boolean(params.recursive) });
        return {};
      case "fs/getMetadata":
        return this.fsGetMetadata(params);
      case "fs/readDirectory":
        return this.fsReadDirectory(params);
      case "fs/remove":
        await rm(params.path, { recursive: Boolean(params.recursive), force: Boolean(params.force) });
        return {};
      case "fs/copy":
        await cp(params.sourcePath, params.destinationPath, { recursive: Boolean(params.recursive), force: true });
        return {};
      case "fs/watch":
        return this.fsWatch(connection, params);
      case "fs/unwatch":
        return this.fsUnwatch(params);
      case "model/list":
        return this.modelList();
      case "modelProvider/capabilities/read":
        return { capabilities: {} };
      case "config/read":
        return { config: { backend: "pi", home: defaultHome() }, layers: [] };
      case "config/value/write":
      case "config/batchWrite":
      case "config/mcpServer/reload":
        return {};
      case "configRequirements/read":
        return { requirements: null };
      case "skills/list":
        return { data: [], nextCursor: null };
      case "hooks/list":
        return { data: [], nextCursor: null };
      case "app/list":
        return { data: [], nextCursor: null };
      case "plugin/list":
        return { plugins: [], marketplaceLoadErrors: [], featuredPluginIds: [], data: [], nextCursor: null };
      case "plugin/installed":
        return { plugins: [], data: [], nextCursor: null };
      case "marketplace/add":
        return { rootPath: params.url ?? "", alreadyPresent: false };
      case "marketplace/remove":
      case "marketplace/upgrade":
      case "plugin/install":
      case "plugin/uninstall":
      case "skills/config/write":
      case "experimentalFeature/enablement/set":
      case "environment/add":
      case "feedback/upload":
      case "externalAgentConfig/import":
      case "account/logout":
      case "account/login/cancel":
      case "account/sendAddCreditsNudgeEmail":
        return {};
      case "experimentalFeature/list":
        return { data: [], nextCursor: null };
      case "permissionProfile/list":
        return { data: [], nextCursor: null };
      case "collaborationMode/list":
        return { data: [], nextCursor: null };
      case "remoteControl/status/read":
      case "remoteControl/enable":
      case "remoteControl/disable":
        return { status: "disabled", serverName: "pi-codex-app-server", environmentId: null };
      case "mcpServerStatus/list":
        return { servers: [], data: [], nextCursor: null };
      case "mcpServer/resource/read":
        return { contents: [] };
      case "mcpServer/tool/call":
        return { content: [], isError: false };
      case "mcpServer/oauth/login":
        return { authorizationUrl: "" };
      case "windowsSandbox/readiness":
        return { readiness: "unsupported" };
      case "windowsSandbox/setupStart":
        return { started: false };
      case "account/read":
      case "getAuthStatus":
        return { status: "unknown", mode: "pi" };
      case "account/rateLimits/read":
        return { rateLimits: [] };
      case "externalAgentConfig/detect":
        return { items: [] };
      case "review/start":
        return this.turnStart(connection, { threadId: params.threadId, input: textToUserInput("Review this workspace.") });
      case "getConversationSummary":
        return this.getConversationSummary(params);
      case "gitDiffToRemote":
        return { diff: "" };
      case "fuzzyFileSearch":
        return { matches: [] };
      case "fuzzyFileSearch/sessionStart":
        return { sessionId: id("fuzzy") };
      case "fuzzyFileSearch/sessionUpdate":
        return { matches: [] };
      case "fuzzyFileSearch/sessionStop":
        return {};
      default:
        throw new JsonRpcError(JsonRpcErrorCode.MethodNotFound, `Method not found: ${method}`);
    }
  }

  async threadStart(connection, params) {
    const thread = makeThread(params);
    const record = { thread, turns: [], archived: false, goal: null, settings: params };
    await this.saveRecord(record);
    connection.notify("thread/started", { thread: { ...thread, turns: [] } });
    return threadStartResponse(thread, params);
  }

  async threadRead(params) {
    const record = await this.getRecord(params.threadId);
    const includeTurns = params.includeTurns !== false;
    return { thread: { ...record.thread, turns: includeTurns ? record.turns : [] } };
  }

  async threadFork(connection, params) {
    const source = await this.getRecord(params.threadId);
    const thread = makeThread({ ...source.settings, ...params }, {
      forkedFromId: source.thread.id,
      preview: source.thread.preview,
      name: source.thread.name,
      turns: params.excludeTurns ? [] : source.turns,
    });
    const record = { thread, turns: thread.turns, archived: false, goal: source.goal, settings: source.settings };
    await this.saveRecord(record);
    connection.notify("thread/started", { thread: { ...thread, turns: [] } });
    return threadStartResponse(thread, params);
  }

  async threadList(params = {}) {
    const records = await this.listRecords();
    const search = String(params.searchTerm ?? "").toLowerCase();
    const includeArchived = Boolean(params.archived);
    const data = records
      .filter((record) => includeArchived || !record.archived)
      .filter((record) => !search || `${record.thread.preview} ${record.thread.name ?? ""}`.toLowerCase().includes(search))
      .sort((a, b) => b.thread.updatedAt - a.thread.updatedAt)
      .slice(0, params.limit ?? 50)
      .map((record) => ({ ...record.thread, turns: [] }));
    return { data, nextCursor: null, backwardsCursor: data.length ? "start" : null };
  }

  async setArchived(threadId, archived) {
    const record = await this.getRecord(threadId);
    record.archived = archived;
    await this.saveRecord(record);
    return archived ? {} : { thread: { ...record.thread, turns: [] } };
  }

  async threadNameSet(params) {
    const record = await this.getRecord(params.threadId);
    record.thread.name = params.name;
    record.thread.updatedAt = nowSeconds();
    await this.saveRecord(record);
    return {};
  }

  async threadGoalSet(params) {
    const record = await this.getRecord(params.threadId);
    record.goal = { text: params.goal, status: "active" };
    await this.saveRecord(record);
    return { goal: record.goal };
  }

  async threadGoalGet(params) {
    const record = await this.getRecord(params.threadId);
    return { goal: record.goal };
  }

  async threadGoalClear(params) {
    const record = await this.getRecord(params.threadId);
    record.goal = null;
    await this.saveRecord(record);
    return {};
  }

  async threadTurnsList(params) {
    const record = await this.getRecord(params.threadId);
    return { data: record.turns ?? [], nextCursor: null, backwardsCursor: null };
  }

  async threadTurnsItemsList(params) {
    const record = await this.getRecord(params.threadId);
    const turn = record.turns.find((candidate) => candidate.id === params.turnId);
    return { data: turn?.items ?? [], nextCursor: null, backwardsCursor: null };
  }

  async threadRollback(params) {
    const record = await this.getRecord(params.threadId);
    record.turns = record.turns.slice(0, Math.max(0, record.turns.length - Number(params.turnCount ?? 1)));
    record.thread.turns = record.turns;
    record.thread.updatedAt = nowSeconds();
    await this.saveRecord(record);
    return { thread: { ...record.thread, turns: record.turns } };
  }

  async threadShellCommand(params) {
    await this.commandExec(new Connection(() => {}), {
      command: process.platform === "win32" ? ["cmd", "/c", params.command] : ["sh", "-lc", params.command],
      cwd: (await this.getRecord(params.threadId)).thread.cwd,
    });
    return {};
  }

  async turnStart(connection, params) {
    const record = await this.getRecord(params.threadId);
    const prompt = inputToText(params.input);
    const userItem = { type: "userMessage", id: id("item"), content: Array.isArray(params.input) ? params.input : textToUserInput(prompt) };
    const agentItem = { type: "agentMessage", id: id("item"), text: "", phase: null, memoryCitation: null };
    const turn = makeTurn([userItem, agentItem], "inProgress");
    const started = Date.now();
    const abort = new AbortController();
    connection.trackTurn(turn.id, abort);

    record.thread.status = { type: "active", activeFlags: [] };
    record.thread.preview ||= prompt.slice(0, 120);
    record.thread.updatedAt = nowSeconds();
    record.turns.push(turn);
    await this.saveRecord(record);

    connection.notify("turn/started", { threadId: record.thread.id, turn });
    connection.notify("item/started", { item: userItem, threadId: record.thread.id, turnId: turn.id, startedAtMs: started });
    connection.notify("item/completed", { item: userItem, threadId: record.thread.id, turnId: turn.id, completedAtMs: started });
    connection.notify("item/started", { item: agentItem, threadId: record.thread.id, turnId: turn.id, startedAtMs: Date.now() });

    this.completeTurnInBackground(connection, {
      record,
      turn,
      agentItem,
      prompt,
      cwd: params.cwd ?? record.thread.cwd,
      model: params.model,
      abort,
      started,
    });

    return { turn };
  }

  completeTurnInBackground(connection, context) {
    void (async () => {
      const { record, turn, agentItem, prompt, cwd, model, abort, started } = context;
      const result = await runPiPrompt({
        prompt,
        cwd,
        model,
        signal: abort.signal,
        onStdout: (delta) => {
          agentItem.text += delta;
          connection.notify("item/agentMessage/delta", {
            threadId: record.thread.id,
            turnId: turn.id,
            itemId: agentItem.id,
            delta,
          });
        },
        onStderr: () => {},
      });

      let latestRecord = record;
      try {
        latestRecord = await this.getRecord(record.thread.id);
      } catch {
        // Keep the in-memory record if persistence was removed while running.
      }

      const latestTurn = latestRecord.turns.find((candidate) => candidate.id === turn.id) ?? turn;
      latestTurn.items = turn.items;
      latestTurn.status = result.exitCode === 0 ? "completed" : abort.signal.aborted ? "interrupted" : "failed";
      latestTurn.completedAt = nowSeconds();
      latestTurn.durationMs = Date.now() - started;
      latestTurn.error = latestTurn.status === "failed"
        ? { message: result.stderr || `Pi exited with code ${result.exitCode}`, codexErrorInfo: null, additionalDetails: result.stderr || null }
        : null;
      agentItem.text ||= result.stdout;
      latestRecord.thread.status = { type: "idle" };
      latestRecord.thread.updatedAt = nowSeconds();
      await this.saveRecord(latestRecord);

      connection.notify("item/completed", { item: agentItem, threadId: latestRecord.thread.id, turnId: latestTurn.id, completedAtMs: Date.now() });
      connection.notify("turn/completed", { threadId: latestRecord.thread.id, turn: latestTurn });
      connection.untrackTurn(latestTurn.id);
    })().catch(async (error) => {
      const { record, turn, agentItem, started } = context;
      turn.status = "failed";
      turn.completedAt = nowSeconds();
      turn.durationMs = Date.now() - started;
      turn.error = {
        message: error instanceof Error ? error.message : String(error),
        codexErrorInfo: null,
        additionalDetails: null,
      };
      record.thread.status = { type: "idle" };
      await this.saveRecord(record).catch(() => {});
      connection.notify("item/completed", { item: agentItem, threadId: record.thread.id, turnId: turn.id, completedAtMs: Date.now() });
      connection.notify("turn/completed", { threadId: record.thread.id, turn });
      connection.untrackTurn(turn.id);
    });
  }

  async turnSteer(params) {
    return { turnId: params.turnId ?? id("turn") };
  }

  async turnInterrupt(connection, params) {
    connection.abortTurn(params.turnId);
    return {};
  }

  async commandExec(connection, params) {
    const command = Array.isArray(params.command) ? params.command : [String(params.command)];
    if (command.length === 0) {
      throw new JsonRpcError(JsonRpcErrorCode.InvalidParams, "command must not be empty");
    }

    const processId = params.processId ?? id("process");
    const child = spawn(command[0], command.slice(1), {
      cwd: params.cwd ?? process.cwd(),
      env: mergeEnv(params.env),
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.processes.set(processId, child);

    let stdout = "";
    let stderr = "";
    const stream = Boolean(params.streamStdoutStderr && params.processId);
    const encode = (chunk) => chunk.toString("base64");

    child.stdout.on("data", (chunk) => {
      if (stream) connection.notify("command/exec/outputDelta", { processId, stream: "stdout", deltaBase64: encode(chunk), capReached: false });
      else stdout += chunk.toString("utf8");
    });
    child.stderr.on("data", (chunk) => {
      if (stream) connection.notify("command/exec/outputDelta", { processId, stream: "stderr", deltaBase64: encode(chunk), capReached: false });
      else stderr += chunk.toString("utf8");
    });

    return new Promise((resolve) => {
      child.on("error", (error) => {
        stderr += error.message;
        this.processes.delete(processId);
        resolve({ exitCode: 1, stdout, stderr });
      });
      child.on("exit", (code) => {
        this.processes.delete(processId);
        resolve({ exitCode: code ?? 0, stdout: stream ? "" : stdout, stderr: stream ? "" : stderr });
      });
    });
  }

  async commandWrite(params) {
    const child = this.processes.get(params.processId);
    if (!child) return {};
    child.stdin.write(Buffer.from(params.dataBase64, "base64"));
    return {};
  }

  async commandTerminate(params) {
    this.processes.get(params.processId)?.kill("SIGTERM");
    return {};
  }

  async processSpawn(connection, params) {
    const processHandle = params.processHandle ?? id("process");
    const child = spawn(params.command[0], params.command.slice(1), {
      cwd: params.cwd ?? process.cwd(),
      env: mergeEnv(params.env),
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.processes.set(processHandle, child);
    child.stdout.on("data", (chunk) => connection.notify("process/outputDelta", { processHandle, stream: "stdout", deltaBase64: chunk.toString("base64") }));
    child.stderr.on("data", (chunk) => connection.notify("process/outputDelta", { processHandle, stream: "stderr", deltaBase64: chunk.toString("base64") }));
    child.on("exit", (exitCode) => {
      this.processes.delete(processHandle);
      connection.notify("process/exited", { processHandle, exitCode: exitCode ?? 0 });
    });
    return { processHandle };
  }

  async processWrite(params) {
    this.processes.get(params.processHandle)?.stdin.write(Buffer.from(params.dataBase64, "base64"));
    return {};
  }

  async processKill(params) {
    this.processes.get(params.processHandle)?.kill("SIGTERM");
    return {};
  }

  async fsGetMetadata(params) {
    const pathStat = await stat(params.path);
    return {
      isDirectory: pathStat.isDirectory(),
      isFile: pathStat.isFile(),
      isSymlink: pathStat.isSymbolicLink(),
      createdAtMs: pathStat.birthtimeMs,
      modifiedAtMs: pathStat.mtimeMs,
    };
  }

  async fsReadDirectory(params) {
    const entries = await readdir(params.path, { withFileTypes: true });
    return {
      entries: entries.map((entry) => ({
        fileName: entry.name,
        isDirectory: entry.isDirectory(),
        isFile: entry.isFile(),
      })),
    };
  }

  async fsWatch(connection, params) {
    const watcher = watchFile(params.path, { recursive: false }, (_eventType, filename) => {
      connection.notify("fs/changed", { watchId: params.watchId, changedPaths: filename ? [filename] : [params.path] });
    });
    this.watchers.set(params.watchId, watcher);
    return { path: params.path };
  }

  async fsUnwatch(params) {
    this.watchers.get(params.watchId)?.close();
    this.watchers.delete(params.watchId);
    return {};
  }

  modelList() {
    const configured = (process.env.PI_CODEX_APP_SERVER_MODELS ?? process.env.PI_CODEX_APP_SERVER_MODEL ?? "pi/default")
      .split(",")
      .map((item) => item.trim())
      .filter(Boolean);
    return { data: configured.map((model, index) => makeModel(model, index === 0)), nextCursor: null };
  }

  async getConversationSummary(params) {
    const record = await this.getRecord(params.threadId);
    return { summary: record.thread.preview || record.thread.name || "" };
  }

  async getRecord(threadId) {
    return this.memory.get(threadId) ?? this.store.get(threadId);
  }

  async saveRecord(record) {
    if (record.thread.ephemeral) {
      this.memory.set(record.thread.id, record);
      return;
    }
    await this.store.save(record);
  }

  async listRecords() {
    return [...this.memory.values(), ...(await this.store.list())];
  }
}

class Connection {
  constructor(send) {
    this.send = send;
    this.turns = new Map();
  }

  notify(method, params) {
    this.send({ method, params });
  }

  trackTurn(turnId, abortController) {
    this.turns.set(turnId, abortController);
  }

  untrackTurn(turnId) {
    this.turns.delete(turnId);
  }

  abortTurn(turnId) {
    if (turnId) this.turns.get(turnId)?.abort();
    if (!turnId) for (const controller of this.turns.values()) controller.abort();
  }

  abortAll() {
    for (const controller of this.turns.values()) controller.abort();
  }
}

function mergeEnv(overrides = null) {
  const env = { ...process.env };
  for (const [key, value] of Object.entries(overrides ?? {})) {
    if (value === null) delete env[key];
    else env[key] = value;
  }
  return env;
}
