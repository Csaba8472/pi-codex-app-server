import { mkdir, readFile, readdir, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { homedir } from "node:os";

export class ThreadStore {
  constructor(root = defaultHome()) {
    this.root = root;
    this.threadsDir = join(root, "threads");
  }

  async ensure() {
    await mkdir(this.threadsDir, { recursive: true });
  }

  async save(record) {
    await this.ensure();
    const file = this.threadPath(record.thread.id);
    const tmp = `${file}.tmp`;
    await writeFile(tmp, JSON.stringify(record, null, 2), "utf8");
    await rename(tmp, file);
  }

  async get(threadId) {
    await this.ensure();
    const text = await readFile(this.threadPath(threadId), "utf8");
    return JSON.parse(text);
  }

  async list() {
    await this.ensure();
    const files = await readdir(this.threadsDir);
    const records = [];
    for (const file of files) {
      if (!file.endsWith(".json")) continue;
      try {
        const text = await readFile(join(this.threadsDir, file), "utf8");
        records.push(JSON.parse(text));
      } catch {
        // Ignore corrupt records; clients can still work with valid threads.
      }
    }
    return records;
  }

  threadPath(threadId) {
    return join(this.threadsDir, `${safeFileName(threadId)}.json`);
  }
}

export function defaultHome() {
  return (
    process.env.PI_CODEX_APP_SERVER_HOME ??
    process.env.CODEX_HOME ??
    join(homedir(), ".pi", "codex-app-server")
  );
}

function safeFileName(value) {
  return String(value).replace(/[^a-zA-Z0-9_.-]/g, "_");
}
