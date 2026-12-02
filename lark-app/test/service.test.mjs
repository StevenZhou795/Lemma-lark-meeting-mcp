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
