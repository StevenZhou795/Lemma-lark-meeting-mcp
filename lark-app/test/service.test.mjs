import test from 'node:test';
import assert from 'node:assert/strict';
import { Store } from '../src/store.mjs';
import { LarkGateway } from '../src/lark.mjs';
import { MeetingService, decodeEvent } from '../src/service.mjs';
import { deadlineValue, makePlan, validateFields } from '../src/planner.mjs';

function fixture(t) {
  const config = { appId: 'cli_test', tenantKey: 'tenant_test', target: { app_token: 'base', table_id: 'table' },
    fields: { task: 'fldTask', project: 'fldProject', owner: 'fldOwner', priority: 'fldPriority', deadline: 'fldDeadline' },
    priorities: { high: 'P0', normal: 'P1' }, owners: { Alice: { verified: true, open_id: 'ou_alice' } },
    allowed_users: ['ou_alice', 'ou_bob'], max_tasks: 30, max_transcript_chars: 20000, preview_ttl_hours: 24 };
  const fieldItems = Object.entries(config.fields).map(([key, id]) => ({ field_id: id, field_name: key,
    type: { task: 1, project: 3, owner: 11, priority: 3, deadline: 5 }[key],
    property: { multiple: true, options: (key === 'project' ? ['Demo'] : ['P0', 'P1']).map(name => ({ name })) } }));
  const transcript = '会议决定由 Alice 完成价格表核对，明天提交。';
  const tasks = [{ task: '核对价格表', owners: ['Alice'], project: 'Demo', priority: 'normal',
    decision_status: 'action', evidence: transcript, deadline_raw: '明天', duplicate_of: null }];
  const store = new Store(':memory:'); t.after(() => store.close());
  const sent = []; let created = 0; let records = []; let throwCreate = false; let throwRead = false;
  const gateway = {
    fields: async () => fieldItems, records: async () => records,
    create: async submitted => { created++; if (throwCreate) throw new Error('timeout');
      records = submitted.map((record, i) => ({ ...record, record_id: `rec${i}` })); return records.map(r => r.record_id); },
    getRecords: async ids => { if (throwRead) throw new Error('read unavailable'); return ids.map(id => records.find(r => r.record_id === id)); },
    send: async (chat, text) => { sent.push({ chat, text }); },
  };
  const service = new MeetingService({ config, store, gateway, extract: async () => tasks });
  const message = { id: 'm1', sender: 'ou_alice', chat: 'oc_one', scope: service.fingerprint, text: `提取 2026-11-25\n${transcript}` };
  return { config, fieldItems, tasks, transcript, store, gateway, service, message, sent,
    created: () => created, failCreate: () => { throwCreate = true; }, failRead: value => { throwRead = value; } };
}

test('tenant, private-chat and sender allowlist are enforced before queueing', () => {
  const config = { tenantKey: 't', allowed_users: ['ou_a'] };
  const event = { sender: { sender_type: 'user', tenant_key: 't', sender_id: { open_id: 'ou_a' } },
    message: { message_id: 'm', chat_id: 'c', chat_type: 'p2p', message_type: 'text', content: '{"text":"帮助"}' } };
  assert.equal(decodeEvent(event, config).sender, 'ou_a');
  assert.equal(decodeEvent({ ...event, sender: { ...event.sender, tenant_key: 'other' } }, config), null);
  assert.equal(decodeEvent({ ...event, message: { ...event.message, chat_type: 'group' } }, config), null);
  assert.equal(decodeEvent(event, { ...config, allowed_users: ['ou_other'] }), null);
});

test('message redelivery is deduplicated durably and queued before handling', t => {
  const f = fixture(t);
  assert.equal(f.store.enqueue(f.message, 1), true);
  assert.equal(f.store.enqueue(f.message, 1), false);
  assert.equal(f.store.next().id, 'm1');
  assert.equal(f.store.next(), null);
});

test('rejection diagnostics reveal only a fixed reason and same-tenant sender id', () => {
  const config = { tenantKey: 't', allowed_users: ['ou_a'] };
  const event = { sender: { sender_type: 'user', tenant_key: 't', sender_id: { open_id: 'ou_steven' } },
    message: { message_id: 'm', chat_id: 'c', chat_type: 'p2p', message_type: 'text', content: '{"text":"private transcript"}' } };
  const rejected = [];
  assert.equal(decodeEvent(event, config, item => rejected.push(item)), null);
  assert.deepEqual(rejected, [{ reason: 'user_not_allowed', sender_open_id: 'ou_steven' }]);
  rejected.length = 0;
  decodeEvent({ ...event, sender: { ...event.sender, tenant_key: 'other' } }, config, item => rejected.push(item));
  assert.deepEqual(rejected, [{ reason: 'tenant_mismatch', received_tenant_key: 'other' }]);
});

test('SDK top-level tenant is accepted when sender tenant is absent, without weakening tenant checks', () => {
  const config = { tenantKey: 't', allowed_users: ['ou_a'] };
  const event = { tenant_key: 't', sender: { sender_type: 'user', sender_id: { open_id: 'ou_a' } },
    message: { message_id: 'm', chat_id: 'c', chat_type: 'p2p', message_type: 'text', content: '{"text":"帮助"}' } };
  assert.equal(decodeEvent(event, config).sender, 'ou_a');
  assert.equal(decodeEvent({ ...event, tenant_key: 'other' }, config), null);
  assert.equal(decodeEvent({ ...event, sender: { ...event.sender, tenant_key: 'other' } }, config), null);
  assert.equal(decodeEvent({ ...event, tenant_key: undefined }, config), null);
});

test('preview performs no write; another user cannot confirm; repeated confirmation writes once', async t => {
  const f = fixture(t); await f.service.handle(f.message);
  const [job] = f.store.listJobs('ou_alice', 'oc_one');
  assert.equal(f.created(), 0);
  assert.match(f.sent.at(-1).text, /2026-11-26/);
  await f.service.handle({ ...f.message, sender: 'ou_bob', text: `确认导入 ${job.id}` });
  assert.equal(f.created(), 0);
  await f.service.handle({ ...f.message, text: `确认导入 ${job.id}` });
  await f.service.handle({ ...f.message, text: `确认导入 ${job.id}` });
  assert.equal(f.created(), 1);
  assert.equal(f.store.getJob(job.id).state, 'done');
});

test('uncertain writes are never automatically retried', async t => {
  const f = fixture(t); await f.service.handle(f.message);
  const [job] = f.store.listJobs('ou_alice', 'oc_one'); f.failCreate();
  await f.service.handle({ ...f.message, text: `确认导入 ${job.id}` });
  assert.equal(f.store.getJob(job.id).state, 'uncertain');
  await f.service.handle({ ...f.message, text: `确认导入 ${job.id}` });
  assert.equal(f.created(), 1);
});

test('readback failures retain record ids and reconciliation only reads', async t => {
  const f = fixture(t); await f.service.handle(f.message);
  const [job] = f.store.listJobs('ou_alice', 'oc_one'); f.failRead(true);
  await f.service.handle({ ...f.message, text: `确认导入 ${job.id}` });
  assert.equal(f.store.getJob(job.id).state, 'submitted');
  f.failRead(false);
  await f.service.handle({ ...f.message, text: `核对 ${job.id}` });
  assert.equal(f.created(), 1);
  assert.equal(f.store.getJob(job.id).state, 'done');
});

test('unverified owners, fabricated evidence and unknown relative dates are blocked', t => {
  const f = fixture(t); const fields = validateFields(f.fieldItems, f.config);
  const plan = task => makePlan([task], f.transcript, '2026-11-25', fields, [], f.config);
  assert.equal(plan({ ...f.tasks[0], owners: ['Bob'] }).ready.length, 0);
  assert.equal(plan({ ...f.tasks[0], evidence: 'fabricated' }).ready.length, 0);
  assert.equal(deadlineValue('明天', null), null);
  assert.equal(deadlineValue('2026-02-30', null), null);
});

test('new records arriving between preview and confirmation are skipped', async t => {
  const f = fixture(t); await f.service.handle(f.message);
  const [job] = f.store.listJobs('ou_alice', 'oc_one');
  f.gateway.records = async () => [{ record_id: 'existing', fields: { task: '核对价格表' } }];
  await f.service.handle({ ...f.message, text: `确认导入 ${job.id}` });
  assert.equal(f.created(), 0);
  assert.equal(f.store.getJob(job.id).state, 'done');
});

test('queued messages cannot cross changed configuration or revoked users', async t => {
  const f = fixture(t);
  await f.service.handle({ ...f.message, scope: 'old-target' });
  assert.equal(f.store.listJobs('ou_alice', 'oc_one').length, 0);
  f.config.allowed_users = ['ou_bob'];
  await f.service.handle(f.message);
  assert.equal(f.store.listJobs('ou_alice', 'oc_one').length, 0);
});

test('SDK gateway follows all pages and refuses repeating page tokens', async () => {
  const pages = [ { code: 0, data: { items: [{ record_id: '1' }], has_more: true, page_token: 'next' } },
    { code: 0, data: { items: [{ record_id: '2' }], has_more: false } } ];
  const gateway = new LarkGateway({}, { target: {} });
  assert.equal((await gateway.listAll(async () => pages.shift())).length, 2);
  await assert.rejects(gateway.listAll(async () => ({ code: 0, data: { items: [], has_more: true, page_token: 'same' } })), /PAGINATION/);
});

test('pending action can be explicitly approved, but only final confirmation writes', async t => {
  const f = fixture(t); f.tasks[0].decision_status = 'pending';
  await f.service.handle(f.message);
  const [job] = f.store.listJobs('ou_alice', 'oc_one');
  await f.service.handle({ ...f.message, text: `确认任务 ${job.id} 1` });
  assert.equal(f.created(), 0);
  assert.equal(f.store.getJob(job.id).payload.plan.ready[0].index, 1);
  assert.equal(f.tasks[0].decision_status, 'pending');
  await f.service.handle({ ...f.message, text: `确认导入 ${job.id}` });
  assert.equal(f.created(), 1);
});

test('approval does not bypass owner or evidence checks', async t => {
  const f = fixture(t); f.tasks[0].decision_status = 'pending'; f.tasks[0].owners = ['Bob'];
  await f.service.handle(f.message);
  const [job] = f.store.listJobs('ou_alice', 'oc_one');
  await f.service.handle({ ...f.message, text: `确认任务 ${job.id} 1` });
  assert.equal(f.store.getJob(job.id).payload.plan.blocked.length, 1);
  await f.service.handle({ ...f.message, text: `确认导入 ${job.id}` });
  assert.equal(f.created(), 0);
});

test('exclude survives import revalidation and duplicate commands preserve one audit entry', async t => {
  const f = fixture(t); await f.service.handle(f.message);
  const [job] = f.store.listJobs('ou_alice', 'oc_one');
  for (let i = 0; i < 2; i++) await f.service.handle({ ...f.message, text: `不导入 ${job.id} 1` });
  assert.equal(f.store.getJob(job.id).payload.plan.excluded.length, 1);
  assert.equal(f.store.getJob(job.id).payload.reviewHistory.length, 1);
  await f.service.handle({ ...f.message, text: `确认导入 ${job.id}` });
  assert.equal(f.created(), 0);
  assert.equal(f.store.getJob(job.id).payload.plan.excluded.length, 1);
});

test('duplicate review is persisted, never overrides duplicate prevention, and works after submission', async t => {
  const f = fixture(t);
  f.tasks.push({ ...f.tasks[0] });
  await f.service.handle(f.message);
  const [job] = f.store.listJobs('ou_alice', 'oc_one');
  await f.service.handle({ ...f.message, text: `确认任务 ${job.id} 2` });
  assert.equal(f.store.getJob(job.id).payload.plan.skipped[0].index, 2);
  await f.service.handle({ ...f.message, text: `确认导入 ${job.id}` });
  await f.service.handle({ ...f.message, text: `审核跳过 ${job.id} 2` });
  assert.equal(f.store.getJob(job.id).payload.plan.skipped[0].review.decision, 'skip');
  await f.service.handle({ ...f.message, text: `核对 ${job.id}` });
  assert.equal(f.store.getJob(job.id).state, 'done');
  assert.equal(f.created(), 1);
});

test('review commands enforce ownership, chat, index and expiry', async t => {
  const f = fixture(t); await f.service.handle(f.message);
  const [job] = f.store.listJobs('ou_alice', 'oc_one');
  for (const extra of [{ sender: 'ou_bob' }, { chat: 'oc_other' }, { text: `不导入 ${job.id} 99` }]) {
    await f.service.handle({ ...f.message, text: `不导入 ${job.id} 1`, ...extra });
    assert.equal(f.store.getJob(job.id).payload.reviewHistory, undefined);
  }
  f.config.preview_ttl_hours = -1;
  await f.service.handle({ ...f.message, text: `不导入 ${job.id} 1` });
  assert.equal(f.store.getJob(job.id).state, 'expired');
});

test('closed batches allow excluding pending tasks without changing submitted fields', async t => {
  const f = fixture(t); f.tasks.push({ ...f.tasks[0], task: '待决定任务', decision_status: 'pending' });
  await f.service.handle(f.message);
  const [job] = f.store.listJobs('ou_alice', 'oc_one');
  await f.service.handle({ ...f.message, text: `确认导入 ${job.id}` });
  await f.service.handle({ ...f.message, text: `不导入 ${job.id} 2` });
  assert.equal(f.store.getJob(job.id).payload.plan.excluded[0].index, 2);
  await f.service.handle({ ...f.message, text: `审核记录 ${job.id}` });
  assert.match(f.sent.at(-1).text, /不导入.*ou_alice/);
  await f.service.handle({ ...f.message, text: `确认任务 ${job.id} 2` });
  await f.service.handle({ ...f.message, text: `核对 ${job.id}` });
  assert.equal(f.store.getJob(job.id).state, 'done');
  assert.equal(f.created(), 1);
});

test('natural text preserves the exact source and enters preview without writing', async t => {
  const f = fixture(t); let routed = 0, extracted;
  f.service.route = async ({ text, jobs }) => { routed++; assert.deepEqual(jobs, []); return { action: 'extract', meeting_date: '2026-11-25' }; };
  f.service.extract = async input => { extracted = input; return f.tasks; };
  const text = `请提取2026-11-25的会议任务：${f.transcript}`;
  await f.service.handle({ ...f.message, text });
  assert.equal(routed, 1);
  assert.equal(extracted.transcript, text);
  assert.equal(extracted.meetingDate, '2026-11-25');
  assert.equal(f.created(), 0);
});

test('fixed commands and malformed command arguments do not invoke the intent model', async t => {
  const f = fixture(t); f.service.route = async () => { throw new Error('unexpected model'); };
  for (const text of ['帮助', '我的批次', '检查连接', '确认导入 bad-id', '确认任务']) await f.service.handle({ ...f.message, text });
  assert.equal(f.created(), 0);
});

test('natural import request only shows preview and asks for explicit final command', async t => {
  const f = fixture(t); await f.service.handle(f.message);
  const [job] = f.store.listJobs('ou_alice', 'oc_one');
  f.service.route = async () => ({ action: 'confirm', batch_id: job.id });
  await f.service.handle({ ...f.message, text: '把刚才的任务导入吧' });
  assert.equal(f.created(), 0);
  assert.match(f.sent.at(-1).text, new RegExp(`确认导入 ${job.id}`));
});

test('intent cannot access another user batch, invent dates or invent task numbers', async t => {
  const f = fixture(t); await f.service.handle(f.message);
  const [job] = f.store.listJobs('ou_alice', 'oc_one');
  f.service.route = async () => ({ action: 'preview', batch_id: job.id });
  await f.service.handle({ ...f.message, sender: 'ou_bob', text: '查看他的批次' });
  assert.match(f.sent.at(-1).text, /本人在当前会话/);
  f.service.route = async () => ({ action: 'extract', meeting_date: '2026-01-01' });
  await f.service.handle({ ...f.message, text: '请整理会议任务' });
  assert.match(f.sent.at(-1).text, /不能由模型推测/);
  f.service.route = async () => ({ action: 'exclude', batch_id: job.id, task_index: 1 });
  await f.service.handle({ ...f.message, text: '不要导入那条' });
  assert.equal(f.store.getJob(job.id).payload.reviewHistory, undefined);
  assert.match(f.sent.at(-1).text, /明确写出/);
});

test('natural review uses existing authorization and persists the audit decision', async t => {
  const f = fixture(t); await f.service.handle(f.message);
  const [job] = f.store.listJobs('ou_alice', 'oc_one');
  f.service.route = async () => ({ action: 'exclude', batch_id: job.id, task_index: 1 });
  await f.service.handle({ ...f.message, text: '第1条任务不导入了' });
  assert.equal(f.store.getJob(job.id).payload.plan.excluded[0].index, 1);
  assert.equal(f.created(), 0);
});

test('natural reply to TXT reads and extracts only the referenced authorized file', async t => {
  const f = fixture(t);
  f.service.route = async () => ({ action: 'read_file', meeting_date: '2026-11-25' });
  f.gateway.getMessage = async id => ({ message_id: id, chat_id: f.message.chat, msg_type: 'file',
    sender: { sender_type: 'user', id_type: 'open_id', id: f.message.sender },
    body: { content: JSON.stringify({ file_name: 'meeting.txt', file_key: 'file_test' }) } });
  f.gateway.downloadText = async () => ({ text: f.transcript, encoding: 'utf8', bytes: 100 });
  await f.service.handle({ ...f.message, text: '请提取这份2026-11-25的会议文件', reply_to: 'om_file' });
  const [job] = f.store.listJobs('ou_alice', 'oc_one');
  assert.equal(f.store.getJob(job.id).state, 'preview');
  assert.equal(f.store.getJob(job.id).payload.sourceFile.messageId, 'om_file');
  assert.equal(f.created(), 0);
});
