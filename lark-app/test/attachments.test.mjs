import test from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { collectStream, decodeTranscript } from '../src/attachments.mjs';
import { LarkGateway } from '../src/lark.mjs';
import { Store } from '../src/store.mjs';
import { MeetingService, decodeEvent } from '../src/service.mjs';

const transcript = '会议决定由 Alice 整理价格表，明天提交。';

test('TXT decodes UTF-8 BOM and UTF-16 LE/BE BOM without guessing legacy encodings', () => {
  assert.equal(decodeTranscript(Buffer.from('\uFEFF' + transcript)).text, transcript);
  const little = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(transcript, 'utf16le')]);
  assert.equal(decodeTranscript(little).text, transcript);
  const big = Buffer.concat([Buffer.from([0xfe, 0xff]), Buffer.from(transcript, 'utf16le').swap16()]);
  assert.equal(decodeTranscript(big).text, transcript);
  assert.throws(() => decodeTranscript(Buffer.from([0x81, 0xff, 0xa0])), /ENCODING/);
  assert.throws(() => decodeTranscript(Buffer.from('abc\0defghijklmnop')), /PLAIN_TEXT/);
  assert.throws(() => decodeTranscript(Buffer.from(transcript), 10), /TRANSCRIPT_TOO_LONG/);
});

test('stream reading rejects byte overflow and stops a stalled resource', async () => {
  const large = Readable.from([Buffer.alloc(10), Buffer.alloc(10)]);
  await assert.rejects(collectStream(large, 15), /FILE_TOO_LARGE/);
  assert.equal(large.destroyed, true);
  const stalled = new Readable({ read() {} });
  await assert.rejects(collectStream(stalled, 100, 10), /DOWNLOAD_TIMEOUT/);
  assert.equal(stalled.destroyed, true);
});

test('gateway downloads the exact message resource with type=file and returns decoded text', async () => {
  let called;
  const client = { im: { messageResource: { get: async payload => {
    called = payload; return { headers: {}, getReadableStream: () => Readable.from([Buffer.from(transcript)]) };
  } } } };
  const gateway = new LarkGateway(client, { target: {} });
  assert.equal((await gateway.downloadText('om1', 'file_test')).text, transcript);
  assert.deepEqual(called, { path: { message_id: 'om1', file_key: 'file_test' }, params: { type: 'file' } });
});

test('streamed resource permission errors retain safe API code without file key or secret body', async () => {
  const reports = [];
  const client = { im: { messageResource: { get: async () => { throw Object.assign(new Error('SECRET'), {
    code: 'ERR_BAD_REQUEST', response: { status: 400, headers: {},
      data: Readable.from([Buffer.from(JSON.stringify({ code: 99991672, msg: 'SECRET', error: { log_id: 'trace_resource' } }))]) },
  }); } } } };
  const gateway = new LarkGateway(client, { target: {} }, value => reports.push(value));
  await assert.rejects(gateway.downloadText('om1', 'file_PRIVATE'), /DOWNLOAD_FAILED/);
  assert.equal(reports[0].operation, 'messages.resource.get');
  assert.equal(reports[0].lark_code, 99991672);
  assert.equal(JSON.stringify(reports).includes('SECRET'), false);
  assert.equal(JSON.stringify(reports).includes('PRIVATE'), false);
});

function fixture(t) {
  const config = { appId: 'cli_test', tenantKey: 't', allowed_users: ['ou_a', 'ou_b'],
    target: { app_token: 'base', table_id: 'table' }, fields: { task: 'fldTask', project: 'fldProject', owner: 'fldOwner', priority: 'fldPriority', deadline: 'fldDeadline' },
    owners: { Alice: { verified: true, open_id: 'ou_a' } }, priorities: { high: 'P0', normal: 'P1' },
    max_tasks: 30, max_transcript_chars: 20000, preview_ttl_hours: 24 };
  const fields = Object.entries(config.fields).map(([key, id]) => ({ field_id: id, field_name: key,
    type: { task: 1, project: 3, owner: 11, priority: 3, deadline: 5 }[key],
    property: { multiple: true, options: (key === 'project' ? ['Demo'] : ['P0', 'P1']).map(name => ({ name })) } }));
  const store = new Store(':memory:'); t.after(() => store.close());
  const sent = []; let downloads = 0, models = 0;
  const gateway = { send: async (_chat, text) => sent.push(text), fields: async () => fields, records: async () => [],
    downloadText: async () => { downloads++; return { text: transcript, encoding: 'utf-8', bytes: Buffer.byteLength(transcript) }; } };
  const service = new MeetingService({ config, store, gateway, extract: async () => { models++;
    return [{ task: '整理价格表', owners: ['Alice'], project: 'Demo', priority: 'normal', decision_status: 'action',
      evidence: transcript, deadline_raw: '明天', duplicate_of: null }]; } });
  const event = { tenant_key: 't', sender: { sender_type: 'user', sender_id: { open_id: 'ou_a' } },
    message: { message_id: 'om1', chat_id: 'oc1', chat_type: 'p2p', message_type: 'file', content: JSON.stringify({ file_name: '会议.TXT', file_key: 'file_test' }) } };
  return { config, store, service, gateway, event, sent, downloads: () => downloads, models: () => models };
}

test('file events survive the durable queue and uploads do not call the model or write Base', async t => {
  const f = fixture(t); const event = decodeEvent(f.event, f.config);
  assert.equal(event.attachment.file_name, '会议.TXT');
  assert.equal(f.store.enqueue(event, 100), true); assert.equal(f.store.enqueue(event, 100), false);
  const queued = f.store.next(); assert.equal(queued.attachment.file_key, 'file_test');
  await f.service.handle(queued);
  assert.equal(f.downloads(), 1); assert.equal(f.models(), 0);
  const [job] = f.store.listJobs('ou_a', 'oc1');
  assert.equal(job.state, 'uploaded'); assert.match(f.sent.at(-1), /提取文件/);
  assert.equal(f.store.getJob(job.id).payload.transcript, transcript);
});

test('only the uploader can extract a TXT batch with an explicit meeting date', async t => {
  const f = fixture(t); const event = decodeEvent(f.event, f.config); await f.service.handle(event);
  const [job] = f.store.listJobs('ou_a', 'oc1');
  const command = { ...event, attachment: undefined, text: `提取文件 ${job.id} 2026-12-02` };
  await f.service.handle({ ...command, sender: 'ou_b' }); assert.equal(f.models(), 0);
  await f.service.handle(command); assert.equal(f.models(), 1);
  assert.equal(f.store.getJob(job.id).state, 'preview'); assert.match(f.sent.at(-1), /2026-12-03/);
  assert.equal(f.store.getJob(job.id).payload.sourceFile.name, '会议.TXT');
  await f.service.handle(command); assert.equal(f.models(), 1);
});

test('unsupported files, length failures and cancelled uploads never invoke the model', async t => {
  const f = fixture(t); const event = decodeEvent(f.event, f.config);
  await f.service.handle({ ...event, attachment: { ...event.attachment, file_name: 'report.pdf' } });
  assert.equal(f.downloads(), 0); assert.equal(f.models(), 0);
  f.gateway.downloadText = async () => { throw new Error('FILE_TRANSCRIPT_TOO_LONG'); };
  await f.service.handle(event); assert.match(f.sent.at(-1), /不会自动截断/);
  assert.equal(f.store.listJobs('ou_a', 'oc1').length, 0);
  f.gateway.downloadText = async () => ({ text: transcript, encoding: 'utf-8', bytes: 80 });
  await f.service.handle(event); const [job] = f.store.listJobs('ou_a', 'oc1');
  await f.service.handle({ ...event, attachment: undefined, text: `取消 ${job.id}` });
  await f.service.handle({ ...event, attachment: undefined, text: `提取文件 ${job.id}` });
  assert.equal(f.models(), 0); assert.equal(f.store.getJob(job.id).state, 'cancelled');
});
