import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.mjs';
import { MeetingService, decodeEvent } from '../src/service.mjs';

function fixture(t) {
  const config = { appId: 'cli_test', tenantKey: 't', group_chat_enabled: true, group_file_mode: 'reply', botOpenId: 'ou_bot',
    allowed_users: ['ou_a', 'ou_b'], target: {}, fields: {}, owners: {}, priorities: {}, preview_ttl_hours: 24 };
  const source = { message_id: 'om_file', chat_id: 'oc_group', msg_type: 'file', deleted: false,
    sender: { id: 'ou_a', id_type: 'open_id', sender_type: 'user', tenant_key: 't' },
    body: { content: JSON.stringify({ file_name: 'meeting.txt', file_key: 'file_test' }) } };
  const event = { tenant_key: 't', sender: { sender_type: 'user', sender_id: { open_id: 'ou_a' } },
    message: { message_id: 'om_command', parent_id: 'om_file', root_id: 'om_root', chat_id: 'oc_group', chat_type: 'group',
      message_type: 'text', content: JSON.stringify({ text: '@_user_1 识别文件' }), mentions: [{ key: '@_user_1', id: { open_id: 'ou_bot' } }] } };
  const store = new Store(':memory:'); t.after(() => store.close());
  const sent = []; let reads = 0, downloads = 0, models = 0;
  const gateway = { send: async (chat, text) => sent.push({ chat, text }),
    getMessage: async id => { reads++; assert.equal(id, 'om_file'); return source; },
    downloadText: async (messageId, fileKey) => { downloads++; assert.equal(messageId, 'om_file'); assert.equal(fileKey, 'file_test');
      return { text: '会议决定由 Alice 完成会议稿验收清单。', encoding: 'utf-8', bytes: 70 }; } };
  const service = new MeetingService({ config, store, gateway, extract: async () => { models++; return []; } });
  return { config, source, event, store, gateway, service, sent, reads: () => reads, downloads: () => downloads, models: () => models };
}

test('reply mode ignores unsolicited group files and preserves the exact parent reference in the queue', t => {
  const f = fixture(t);
  const directFile = { ...f.event, message: { ...f.event.message, message_type: 'file', content: f.source.body.content } };
  assert.equal(decodeEvent(directFile, f.config), null);
  const reply = decodeEvent(f.event, f.config);
  assert.equal(reply.reply_to, 'om_file');
  f.store.enqueue(reply, 100); assert.equal(f.store.next().reply_to, 'om_file');
  const noMention = { ...f.event, message: { ...f.event.message, mentions: [] } };
  assert.equal(decodeEvent(noMention, f.config), null);
});

test('reply recognition reads just the referenced file once and creates an uploaded batch without model calls', async t => {
  const f = fixture(t); const command = decodeEvent(f.event, f.config);
  await f.service.handle(command);
  assert.equal(f.reads(), 1); assert.equal(f.downloads(), 1); assert.equal(f.models(), 0);
  const [job] = f.store.listJobs('ou_a', 'oc_group'); assert.equal(job.state, 'uploaded');
  assert.equal(f.store.getJob(job.id).payload.sourceFile.messageId, 'om_file');
  await f.service.handle({ ...command, id: 'om_command2' });
  assert.equal(f.reads(), 1); assert.equal(f.downloads(), 1);
  assert.equal(f.store.listJobs('ou_a', 'oc_group').length, 1);
  assert.equal(f.sent.every(item => item.chat === 'oc_group'), true);
});

test('recognition rejects missing references, cross-chat files, other uploaders, withdrawn and non-TXT messages', async t => {
  const f = fixture(t); const command = decodeEvent(f.event, f.config);
  await f.service.handle({ ...command, reply_to: undefined }); assert.equal(f.reads(), 0);
  const original = structuredClone(f.source);
  for (const patch of [
    { chat_id: 'oc_other' }, { message_id: 'om_wrong' }, { deleted: true },
    { sender: { ...original.sender, id: 'ou_b' } }, { sender: { ...original.sender, tenant_key: 'other' } },
    { msg_type: 'text' }, { body: { content: JSON.stringify({ file_name: 'report.pdf', file_key: 'file_pdf' }) } },
  ]) {
    Object.assign(f.source, structuredClone(original), patch);
    await f.service.handle(command);
  }
  assert.equal(f.downloads(), 0); assert.equal(f.models(), 0);
  assert.equal(f.store.listJobs('ou_a', 'oc_group').length, 0);
});

test('a platform permission denial is reported without a fallback history scan or automatic permission change', async t => {
  const f = fixture(t);
  f.gateway.getMessage = async () => { throw Object.assign(new Error('LARK_REQUEST_FAILED'),
    { safeDetails: { operation: 'messages.get', http_status: 400, lark_code: 99991672 } }); };
  await f.service.handle(decodeEvent(f.event, f.config));
  assert.match(f.sent.at(-1).text, /读取原消息仍受 Lark/);
  assert.match(f.sent.at(-1).text, /私聊上传/);
  assert.equal(f.downloads(), 0); assert.equal(f.models(), 0);
});

test('queued direct uploads are not downloaded after changing to reply mode', async t => {
  const f = fixture(t);
  await f.service.handle({ ...decodeEvent(f.event, f.config), attachment: { file_name: 'test.txt', file_key: 'file_test' } });
  assert.equal(f.reads(), 0); assert.equal(f.downloads(), 0);
});
