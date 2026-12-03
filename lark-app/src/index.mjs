import * as lark from '@larksuiteoapi/node-sdk';
import { join } from 'node:path';
import { loadConfig } from './config.mjs';
import { acquireLock, Store } from './store.mjs';
import { LarkGateway } from './lark.mjs';
import { extractTasks } from './model.mjs';
import { MeetingService, decodeEvent } from './service.mjs';
import { safeError } from './diagnostics.mjs';

// SDK errors can carry HTTP headers or request content. Never print raw objects.
const logger = Object.fromEntries(['trace', 'debug', 'info', 'warn', 'error'].map(level => [level, () => {
  if (['warn', 'error'].includes(level)) console.error(`[lark-sdk] ${level} (details suppressed)`);
}]));
const config = loadConfig();
const releaseLock = acquireLock(config.dataDir);
const store = new Store(join(config.dataDir, 'app.sqlite'));
const base = { appId: config.appId, appSecret: config.appSecret, domain: lark.Domain.Lark, logger };
// The SDK's default axios transport has no retry interceptor. Bound request time;
// the worker never retries an uncertain mutation.
const httpInstance = lark.defaultHttpInstance;
httpInstance.defaults.timeout = 30000;
const gateway = new LarkGateway(new lark.Client({ ...base, httpInstance }), config,
  details => console.error(`Lark API failed: ${JSON.stringify(details)}`));
const service = new MeetingService({ config, store, gateway, extract: extractTasks });
let stopping = false, active = false, timer;

async function tick() {
  if (stopping) return;
  active = true;
  try {
    const message = store.next();
    if (message) {
      try {
        await service.handle(message);
        store.finishMessage(message.id);
      } catch (error) {
        store.finishMessage(message.id, 'failed');
        console.error(`Message processing failed: ${JSON.stringify(safeError(error))}`);
        try { await gateway.send(message.chat, `处理未完成${error.batchId ? `，批次 ${error.batchId}` : ''}。请使用「状态 批次号」查看；提交结果不明时先人工查表，不要重复导入。`); }
        catch (noticeError) { console.error(`Could not deliver failure notice: ${JSON.stringify(safeError(noticeError))}`); }
      }
    }
  } finally {
    active = false;
    if (!stopping) timer = setTimeout(() => tick().catch(fatal), 500);
  }
}

const ws = new lark.WSClient(base);
const dispatcher = new lark.EventDispatcher({ logger }).register({
  'im.message.receive_v1': async data => {
    if (stopping) throw new Error('SERVICE_STOPPING');
    const message = decodeEvent(data, config, rejection => {
      // Log only a fixed reason and the same-app sender ID for allowlist repair.
      // Tenant keys/open_ids identify routing, not credentials. Never log message
      // bodies, App Secrets, access tokens or authorization headers.
      console.warn(`Message ignored: ${rejection.reason}${rejection.sender_open_id ? `; sender_open_id=${rejection.sender_open_id}` : ''}${rejection.received_tenant_key ? `; received_tenant_key=${rejection.received_tenant_key}` : ''}`);
    });
    // Persist before ACK; model calls and Base writes happen in the worker.
    if (message) {
      if (message.text.length > config.max_transcript_chars + 100) message.text = '帮助';
      store.enqueue(message, config.max_pending_messages);
    }
  },
});

function fatal() {
  console.error('Service stopped unexpectedly. Review durable batch states before restarting.');
  // Leave the lock after a fatal failure so an operator checks before restart.
  process.exit(1);
}
async function shutdown() {
  if (stopping) return;
  stopping = true;
  clearTimeout(timer);
  const deadline = Date.now() + 150000;
  while (active && Date.now() < deadline) await new Promise(resolve => setTimeout(resolve, 100));
  if (active) return fatal();
  store.close();
  releaseLock();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('uncaughtException', fatal);
process.on('unhandledRejection', fatal);
if (config.group_chat_enabled) {
  try {
    config.botOpenId = await gateway.botOpenId();
    console.log('Group @mention routing enabled for allowlisted users.');
  } catch (error) {
    // Text commands fail closed without a verified bot ID. Authenticated group
    // TXT uploads still use the tenant/user gate and the current app's resources.
    console.error(`Group routing unavailable: ${JSON.stringify(safeError(error, 'bot.info'))}`);
  }
}
await ws.start({ eventDispatcher: dispatcher });
console.log('Lark meeting worker started. Credentials and message content are not logged.');
await tick();
