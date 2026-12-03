import test from 'node:test';
import assert from 'node:assert/strict';
import * as lark from '@larksuiteoapi/node-sdk';
import { Readable } from 'node:stream';
import { LarkGateway } from '../src/lark.mjs';

test('installed official SDK supports the exact gateway routes and payloads without network', async () => {
  const calls = [];
  const logger = Object.fromEntries(['trace', 'debug', 'info', 'warn', 'error'].map(key => [key, () => {}]));
  const httpInstance = { request: async request => {
    calls.push(request);
    if (request.url.endsWith('/bot/v3/info')) return { code: 0, bot: { open_id: 'ou_bot', app_name: 'Test Bot' } };
    if (request.url.endsWith('/messages/om_quoted')) return { code: 0, data: { items: [{ message_id: 'om_quoted', msg_type: 'file', chat_id: 'oc1' }] } };
    if (request.url.includes('/resources/')) return { data: Readable.from([Buffer.from('会议决定由 Alice 整理价格表。')]), headers: {} };
    if (request.url.endsWith('/batch_create')) return { code: 0, data: { records: [{ record_id: 'rec1' }] } };
    if (request.url.endsWith('/records/rec1')) return { code: 0, data: { record: { record_id: 'rec1', fields: { Task: 'Demo' } } } };
    return { code: 0, data: { items: [], has_more: false } };
  } };
  const client = new lark.Client({ appId: 'cli_offline', appSecret: 'offline-test-only', domain: lark.Domain.Lark, httpInstance, logger });
  // Bypass token acquisition only in this offline test; exercise actual generated SDK route methods.
  client.formatPayload = async payload => ({ path: payload.path || {}, params: payload.params || {}, data: payload.data || {}, headers: {} });
  const gateway = new LarkGateway(client, { target: { app_token: 'base1', table_id: 'tbl1' } });
  await gateway.fields(); await gateway.records();
  assert.deepEqual(await gateway.create([{ fields: { Task: 'Demo' } }]), ['rec1']);
  assert.equal((await gateway.getRecords(['rec1']))[0].fields.Task, 'Demo');
  await gateway.send('oc1', '离线测试');
  assert.equal(calls[0].url, 'https://open.larksuite.com/open-apis/bitable/v1/apps/base1/tables/tbl1/fields');
  assert.equal(calls[1].params.user_id_type, 'open_id');
  assert.equal(calls[2].method, 'POST');
  assert.deepEqual(calls[2].data, { records: [{ fields: { Task: 'Demo' } }] });
  assert.equal(calls.at(-1).url, 'https://open.larksuite.com/open-apis/im/v1/messages');
  assert.equal(calls.at(-1).data.receive_id, 'oc1');
  assert.equal(typeof lark.WSClient, 'function');
  assert.equal(typeof lark.EventDispatcher, 'function');
  assert.equal(typeof lark.defaultHttpInstance.defaults, 'object');
  assert.match((await gateway.downloadText('om1', 'file_test')).text, /Alice/);
  assert.equal(calls.at(-1).url, 'https://open.larksuite.com/open-apis/im/v1/messages/om1/resources/file_test');
  assert.equal(calls.at(-1).params.type, 'file');
  assert.equal(calls.at(-1).responseType, 'stream');
  assert.equal(await gateway.botOpenId(), 'ou_bot');
  assert.equal(calls.at(-1).url, 'https://open.larksuite.com/open-apis/bot/v3/info');
  assert.equal(calls.at(-1).method, 'GET');
  assert.equal((await gateway.getMessage('om_quoted')).message_id, 'om_quoted');
  assert.equal(calls.at(-1).url, 'https://open.larksuite.com/open-apis/im/v1/messages/om_quoted');
  assert.equal(calls.at(-1).params.user_id_type, 'open_id');
});
