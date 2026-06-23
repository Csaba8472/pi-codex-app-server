import { id, nowSeconds } from "./ids.js";

export const defaultSandbox = {
  type: "workspaceWrite",
  writableRoots: [],
  networkAccess: true,
  excludeTmpdirEnvVar: false,
  excludeSlashTmp: false,
};

export function makeThread(params = {}, options = {}) {
  const now = nowSeconds();
  const cwd = params.cwd || process.cwd();
  const threadId = options.threadId ?? id("thread");
  return {
    id: threadId,
    sessionId: options.sessionId ?? threadId,
    forkedFromId: options.forkedFromId ?? null,
    preview: options.preview ?? "",
    ephemeral: Boolean(params.ephemeral),
    modelProvider: params.modelProvider ?? inferProvider(params.model) ?? "pi",
    createdAt: options.createdAt ?? now,
    updatedAt: now,
    status: { type: "idle" },
    path: options.path ?? null,
    cwd,
    cliVersion: `pi-codex-app-server/${process.env.npm_package_version ?? "0.1.0"}`,
    source: "appServer",
    threadSource: params.threadSource ?? null,
    agentNickname: null,
    agentRole: null,
    gitInfo: null,
    name: options.name ?? null,
    turns: options.turns ?? [],
  };
}

export function makeTurn(items = [], status = "inProgress") {
  const now = nowSeconds();
  return {
    id: id("turn"),
    items,
    itemsView: "full",
    status,
    error: null,
    startedAt: now,
    completedAt: status === "inProgress" ? null : now,
    durationMs: null,
  };
}

export function makeModel(modelId, isDefault = false) {
  return {
    id: modelId,
    model: modelId,
    upgrade: null,
    upgradeInfo: null,
    availabilityNux: null,
    displayName: modelId,
    description: "Model routed through Pi",
    hidden: false,
    supportedReasoningEfforts: ["minimal", "low", "medium", "high"],
    defaultReasoningEffort: "medium",
    inputModalities: ["text"],
    supportsPersonality: false,
    additionalSpeedTiers: [],
    serviceTiers: [],
    defaultServiceTier: null,
    isDefault,
  };
}

export function threadStartResponse(thread, params = {}) {
  const model = params.model ?? process.env.PI_CODEX_APP_SERVER_MODEL ?? "pi/default";
  return {
    thread: { ...thread, turns: [] },
    model,
    modelProvider: params.modelProvider ?? inferProvider(model) ?? "pi",
    serviceTier: params.serviceTier ?? null,
    cwd: thread.cwd,
    runtimeWorkspaceRoots: params.runtimeWorkspaceRoots ?? [thread.cwd],
    instructionSources: [],
    approvalPolicy: params.approvalPolicy ?? "never",
    approvalsReviewer: params.approvalsReviewer ?? "user",
    sandbox: normalizeSandbox(params.sandbox ?? params.sandboxPolicy),
    activePermissionProfile: params.permissions ? { id: params.permissions, source: "explicit" } : null,
    reasoningEffort: params.effort ?? null,
  };
}

export function normalizeSandbox(value) {
  if (!value) return defaultSandbox;
  if (typeof value === "string") {
    if (value === "danger-full-access" || value === "full") return { type: "dangerFullAccess" };
    if (value === "read-only" || value === "none") return { type: "readOnly", networkAccess: true };
    return defaultSandbox;
  }
  if (value.type) return value;
  return defaultSandbox;
}

export function inferProvider(model) {
  return typeof model === "string" && model.includes("/") ? model.split("/")[0] : null;
}
