import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

export class RpcProcess {
  constructor(env = {}) {
    this.child = spawn(process.execPath, ["./bin/pi-codex-app-server.js", "--listen", "stdio://"], {
      cwd: process.cwd(),
      env: { ...process.env, ...env },
      stdio: ["pipe", "pipe", "pipe"],
      windowsHide: true,
    });
    this.nextId = 1;
    this.pending = new Map();
    this.notifications = [];
    this.stderr = "";

    const lines = createInterface({ input: this.child.stdout });
    lines.on("line", (line) => {
      const message = JSON.parse(line);
      if ("id" in message) {
        const pending = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) pending.reject(new Error(message.error.message));
        else pending.resolve(message.result);
      } else {
        this.notifications.push(message);
      }
    });

    this.child.stderr.on("data", (chunk) => {
      this.stderr += chunk.toString("utf8");
    });
  }

  call(method, params = {}) {
    const id = this.nextId++;
    this.child.stdin.write(`${JSON.stringify({ id, method, params })}\n`);
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      setTimeout(() => reject(new Error(`Timed out waiting for ${method}: ${this.stderr}`)), 10000);
    });
  }

  close() {
    this.child.kill("SIGTERM");
  }

  async waitForNotification(method, timeoutMs = 10000) {
    const existing = this.notifications.find((message) => message.method === method);
    if (existing) return existing;

    const start = Date.now();
    while (Date.now() - start < timeoutMs) {
      await new Promise((resolve) => setTimeout(resolve, 25));
      const found = this.notifications.find((message) => message.method === method);
      if (found) return found;
    }
    throw new Error(`Timed out waiting for notification ${method}`);
  }
}
