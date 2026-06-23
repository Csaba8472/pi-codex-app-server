#!/usr/bin/env node
import { runCli } from "../src/cli.js";

const args = process.argv.slice(2);
const appServerIndex = args.indexOf("app-server");

if (appServerIndex !== -1) {
  const globalArgs = args.slice(0, appServerIndex);
  const appServerArgs = args.slice(appServerIndex + 1);
  runCli([...stripCodexGlobalArgs(globalArgs), ...appServerArgs]).catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
} else {
  console.error("This Pi package only implements `codex app-server`.");
  console.error("Use: codex app-server [--listen stdio://|ws://IP:PORT|unix://PATH]");
  process.exitCode = 2;
}

function stripCodexGlobalArgs(args) {
  const passthrough = [];
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === "-c" || arg === "--config" || arg === "--enable" || arg === "--disable") {
      i += 1;
      continue;
    }
    if (
      arg.startsWith("-c=") ||
      arg.startsWith("--config=") ||
      arg.startsWith("--enable=") ||
      arg.startsWith("--disable=") ||
      arg === "--strict-config"
    ) {
      continue;
    }
    passthrough.push(arg);
  }
  return passthrough;
}
