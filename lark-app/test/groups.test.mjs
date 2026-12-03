import test from 'node:test';
import assert from 'node:assert/strict';
import { decodeEvent, MeetingService } from '../src/service.mjs';
import { Store } from '../src/store.mjs';

const config = {
  appId: 'cli_group', tenantKey: 't', group_chat_enabled: true, group_file_mode: 'direct', botOpenId: 'ou_bot', allowed_users: ['ou_a', 'ou_b'],
  target: { app_token: 'base', table_id: 'table' }, fields: { task: 'fldTask', project: 'fldProject', owner: 'fldOwner', priority: 'fldPriority', deadline: 'fldDeadline' },
  priorities: { high: 'P0', normal: 'P1' }, owners: { Alice: { verified: true, open_id: 'ou_a' } },
  max_tasks: 30, max_transcript_chars: 20000, preview_ttl_hours: 24,
};
function event(text = '@_user_1 帮助') {
  return { tenant_key: 't', sender: { sender_type: 'user', sender_id: { open_id: 'ou_a' } }, message: {
    message_id: 'om1', chat_id: 'oc_group', chat_type: 'group', message_type: 'text', content: JSON.stringify({ text }),
    mentions: [{ key: '@_user_1', id: { open_id: 'ou_bot' } }],
  } };
}

test('group commands require an actual mention of this bot and remove only its mention token', () => {
  assert.equal(decodeEvent(event(), config).text, '帮助');
  assert.equal(decodeEvent(event('@_user_1'), config).text, '帮助');
  const other = event('@_user_2 帮助');
  other.message.mentions = [{ key: '@_user_2', id: { open_id: 'ou_other_bot' } }];
  assert.equal(decodeEvent(other, config), null);
  assert.equal(decodeEvent(event('帮助 without mention token'), config), null);
  const noMetadata = event(); noMetadata.message.mentions = [];
  assert.equal(decodeEvent(noMetadata, config), null);
  assert.equal(decodeEvent(event('@_user_1 提取\nAlice 和 @_user_2 的任务'), config).text, '提取\nAlice 和 @_user_2 的任务');
});

test('disabled groups, missing bot identity and non-allowlisted members stay blocked', () => {
  assert.equal(decodeEvent(event(), { ...config, group_chat_enabled: false }), null);
  assert.equal(decodeEvent(event(), { ...config, botOpenId: undefined }), null);
  assert.equal(decodeEvent(event(), { ...config, allowed_users: ['ou_b'] }), null);
  const file = event(); file.message.message_type = 'file';
  assert.equal(decodeEvent(file, config), null);
  const privateEvent = event('帮助'); privateEvent.message.chat_type = 'p2p'; privateEvent.message.mentions = [];
  assert.equal(decodeEvent(privateEvent, { ...config, botOpenId: undefined }).text, '帮助');
});

test('group chat type survives queue persistence; old text messages default to private', t => {
  const store = new Store(':memory:'); t.after(() => store.close());
  store.enqueue(decodeEvent(event(), config), 100);
  assert.equal(store.next().chat_type, 'group');
  store.enqueue({ id: 'legacy', sender: 'ou_a', chat: 'oc_private', text: '帮助', scope: 's' }, 100);
  assert.equal(store.next().chat_type, 'p2p');
});

test('group previews and confirmations reply in the same group and retain submitter/chat ownership', async t => {
  const store = new Store(':memory:'); t.after(() => store.close());
  const fields = Object.entries(config.fields).map(([name, id]) => ({ field_id: id, field_name: name,
    type: { task: 1, project: 3, owner: 11, priority: 3, deadline: 5 }[name],
    property: { multiple: true, options: (name === 'project' ? ['Demo'] : ['P0', 'P1']).map(name => ({ name })) } }));
  let creates = 0; let rows = []; const sent = [];
  const gateway = { fields: async () => fields, records: async () => rows, send: async (chat, text) => sent.push({ chat, text }),
    create: async records => { creates++; rows = records.map((r, i) => ({ ...r, record_id: `rec${i}` })); return rows.map(r => r.record_id); },
    getRecords: async () => rows };
  const transcript = '会议决定由 Alice 完成群聊功能验收清单。';
  const service = new MeetingService({ config: { ...config }, store, gateway, extract: async () => [{ task: '群聊功能验收',
    owners: ['Alice'], project: 'Demo', priority: 'normal', evidence: transcript, decision_status: 'action', deadline_raw: null }] });
  const input = decodeEvent(event(`@_user_1 提取\n${transcript}`), config);
  await service.handle(input);
  const [job] = store.listJobs('ou_a', 'oc_group'); assert.equal(job.state, 'preview');
  const confirm = { ...input, text: `确认导入 ${job.id}` };
  await service.handle({ ...confirm, sender: 'ou_b' }); assert.equal(creates, 0);
  await service.handle({ ...confirm, chat: 'oc_other' }); assert.equal(creates, 0);
  await service.handle(confirm); await service.handle(confirm); assert.equal(creates, 1);
  assert.equal(store.getJob(job.id).state, 'done');
  assert.equal(sent.filter(item => item.chat !== 'oc_other').every(item => item.chat === 'oc_group'), true);
});

test('queued group commands are ignored after group support is disabled', async t => {
  const store = new Store(':memory:'); t.after(() => store.close());
  let sends = 0;
  const localConfig = { ...config };
  const service = new MeetingService({ config: localConfig, store, gateway: { send: async () => sends++ }, extract: async () => [] });
  const queued = decodeEvent(event(), localConfig);
  localConfig.group_chat_enabled = false;
  await service.handle(queued);
  assert.equal(sends, 0);
});

function fileEvent() {
  const value = event();
  value.message.message_type = 'file'; value.message.mentions = [];
  value.message.content = JSON.stringify({ file_name: '群会议.txt', file_key: 'file_group' });
  return value;
}

test('group TXT uploads without mentions persist once and preserve their source group', t => {
  const store = new Store(':memory:'); t.after(() => store.close());
  const message = decodeEvent(fileEvent(), config);
  assert.equal(message.chat_type, 'group'); assert.equal(message.attachment.file_name, '群会议.txt');
  assert.equal(store.enqueue(message, 100), true); assert.equal(store.enqueue(message, 100), false);
  const queued = store.next(); assert.equal(queued.chat, 'oc_group'); assert.equal(queued.attachment.file_key, 'file_group');
});

test('group TXT upload, extraction and confirmation run end to end in the same group', async t => {
  const store = new Store(':memory:'); t.after(() => store.close());
  const fields = Object.entries(config.fields).map(([name, id]) => ({ field_id: id, field_name: name,
    type: { task: 1, project: 3, owner: 11, priority: 3, deadline: 5 }[name],
    property: { multiple: true, options: (name === 'project' ? ['Demo'] : ['P0', 'P1']).map(name => ({ name })) } }));
  const transcript = '会议决定由 Alice 整理群文件验收报告，明天提交。';
  let downloads = 0, models = 0, creates = 0, rows = []; const sent = [];
  const gateway = { send: async (chat, text) => sent.push({ chat, text }), fields: async () => fields, records: async () => rows,
    downloadText: async (messageId, fileKey) => {
      assert.equal(messageId, 'om1'); assert.equal(fileKey, 'file_group'); downloads++;
      return { text: transcript, encoding: 'utf-8', bytes: Buffer.byteLength(transcript) };
    }, create: async records => { creates++; rows = records.map((record, i) => ({ ...record, record_id: `rec${i}` })); return rows.map(row => row.record_id); },
    getRecords: async () => rows };
  const service = new MeetingService({ config, store, gateway, extract: async () => { models++;
    return [{ task: '群文件验收报告', owners: ['Alice'], project: 'Demo', priority: 'normal', evidence: transcript,
      decision_status: 'action', deadline_raw: '明天', duplicate_of: null }]; } });
  await service.handle(decodeEvent(fileEvent(), config));
  const [job] = store.listJobs('ou_a', 'oc_group');
  assert.equal(job.state, 'uploaded'); assert.equal(downloads, 1); assert.equal(models, 0); assert.equal(creates, 0);
  assert.match(sent.at(-1).text, /@选择器/);
  const extract = decodeEvent(event(`@_user_1 提取文件 ${job.id} 2026-12-02`), config);
  await service.handle({ ...extract, sender: 'ou_b' }); assert.equal(models, 0);
  await service.handle({ ...extract, chat: 'oc_other' }); assert.equal(models, 0);
  await service.handle(extract); assert.equal(models, 1); assert.equal(creates, 0);
  assert.equal(store.getJob(job.id).state, 'preview'); assert.match(sent.at(-1).text, /2026-12-03/);
  const confirm = decodeEvent(event(`@_user_1 确认导入 ${job.id}`), config);
  await service.handle({ ...confirm, sender: 'ou_b' }); assert.equal(creates, 0);
  await service.handle(confirm); await service.handle(confirm); assert.equal(creates, 1);
  assert.equal(store.getJob(job.id).state, 'done');
  assert.equal(sent.filter(item => item.chat !== 'oc_other').every(item => item.chat === 'oc_group'), true);
});

test('group file intake retains tenant, sender and type restrictions while ignoring unmentioned text', () => {
  assert.equal(decodeEvent(fileEvent(), { ...config, group_chat_enabled: false }), null);
  assert.equal(decodeEvent(fileEvent(), { ...config, allowed_users: ['ou_b'] }), null);
  const crossTenant = fileEvent(); crossTenant.tenant_key = 'other'; assert.equal(decodeEvent(crossTenant, config), null);
  const pdf = fileEvent(); pdf.message.content = JSON.stringify({ file_name: 'other.pdf', file_key: 'file_pdf' });
  assert.equal(decodeEvent(pdf, config), null);
  assert.equal(decodeEvent(event('plain group discussion'), config), null);
  // File intake does not infer a bot identity from a mention: it uses the current
  // app's authenticated resource API; @text commands still require bot identity.
  assert.equal(decodeEvent(fileEvent(), { ...config, botOpenId: undefined }).attachment.file_key, 'file_group');
});
