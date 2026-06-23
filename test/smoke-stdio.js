import { RpcProcess } from "./jsonrpc-client.js";

const rpc = new RpcProcess({
  PI_CODEX_APP_SERVER_HOME: process.env.PI_CODEX_APP_SERVER_HOME,
});

try {
  const init = await rpc.call("initialize", { clientInfo: { name: "smoke" } });
  const thread = await rpc.call("thread/start", {
    cwd: process.cwd(),
    experimentalRawEvents: false,
    persistExtendedHistory: false,
  });
  console.log(JSON.stringify({ ok: true, userAgent: init.userAgent, threadId: thread.thread.id }, null, 2));
} finally {
  rpc.close();
}
