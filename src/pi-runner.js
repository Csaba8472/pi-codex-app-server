import { spawn } from "node:child_process";

export function runPiPrompt({ prompt, cwd, model, signal, onStdout, onStderr }) {
  const runner = process.env.PI_CODEX_APP_SERVER_RUNNER;
  const command = runner ?? process.env.PI_CODEX_APP_SERVER_PI ?? "pi";
  const args = runner ? parseJsonStringArray(process.env.PI_CODEX_APP_SERVER_RUNNER_ARGS, []) : ["--print", "--no-session", "--mode", "text"];

  if (!runner && (model || process.env.PI_CODEX_APP_SERVER_MODEL)) {
    args.push("--model", model ?? process.env.PI_CODEX_APP_SERVER_MODEL);
  }

  const extra = runner ? [] : parseJsonStringArray(process.env.PI_CODEX_APP_SERVER_ARGS, []);
  args.push(...extra, prompt);

  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: cwd || process.cwd(),
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
    });

    let stdout = "";
    let stderr = "";
    let settled = false;

    const finish = (exitCode) => {
      if (settled) return;
      settled = true;
      resolve({ exitCode: exitCode ?? 1, stdout, stderr });
    };

    child.stdout.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      stdout += text;
      onStdout?.(text);
    });

    child.stderr.on("data", (chunk) => {
      const text = chunk.toString("utf8");
      stderr += text;
      onStderr?.(text);
    });

    child.on("error", (error) => {
      stderr += error.message;
      onStderr?.(error.message);
      finish(1);
    });

    child.on("exit", (code) => finish(code ?? 0));

    signal?.addEventListener("abort", () => {
      child.kill("SIGTERM");
      finish(130);
    });
  });
}

function parseJsonStringArray(raw, fallback) {
  if (!raw) return [];
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== "string")) {
    throw new Error("Expected a JSON array of strings");
  }
  return parsed;
}
