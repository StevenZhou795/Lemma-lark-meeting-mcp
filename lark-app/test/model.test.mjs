import test from 'node:test';
import assert from 'node:assert/strict';
import { extractTasks } from '../src/model.mjs';
import { loadConfig } from '../src/config.mjs';
import { safeError } from '../src/diagnostics.mjs';
import { routePrompt } from '../src/prompt.mjs';

const input = { transcript: 'PRIVATE_TRANSCRIPT', meetingDate: null, fields: { project: { property: { options: [] } }, task: { field_name: 'Task' } },
  existing: [], config: { owners: {}, max_tasks: 30, apiKey: 'SECRET_KEY', model: 'gpt-6.1-sol' } };

test('intent model sends bounded metadata and rejects non-allowlisted operations', async () => {
  let request;
  const fetchImpl = async (_url, options) => { request = JSON.parse(options.body);
    return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{"action":"shell"}' } }] })); };
  await assert.rejects(routePrompt({ text: '你好', jobs: [], hasReply: false, config: input.config, fetchImpl }), /MODEL_INVALID_JSON/);
  assert.equal(request.store, false);
  assert.equal(request.model, input.config.model);
  assert.equal(request.messages.some(m => m.content.includes('SECRET_KEY')), false);
});

test('intent errors identify routing and suppress provider content', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ error: { code: 'insufficient_quota', message: 'SECRET_KEY' } }), { status: 429 });
  await assert.rejects(routePrompt({ text: '你好', jobs: [], config: input.config, fetchImpl }), error => {
    assert.equal(safeError(error).operation, 'model.route');
    assert.equal(JSON.stringify(safeError(error)).includes('SECRET_KEY'), false);
    return true;
  });
});

test('invalid model display names fail configuration before credentials or network are used', () => {
  assert.throws(() => loadConfig({ LARK_APP_ID:'app', LARK_APP_SECRET:'secret', LARK_TENANT_KEY:'t',
    OPENAI_API_KEY:'key', OPENAI_MODEL:'GPT-6.1 Sol' }), /API/);
});

test('model 400 preserves safe parameter diagnostics but never provider message or transcript', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ error: { code: 'unsupported_parameter', type: 'invalid_request_error',
    param: 'response_format', message: 'SECRET_KEY PRIVATE_TRANSCRIPT' } }), { status: 400, headers: { 'x-request-id': 'req_123' } });
  await assert.rejects(extractTasks({ ...input, fetchImpl }), error => {
    const details = safeError(new Error('wrapper', { cause: error }));
    assert.deepEqual(details, { operation: 'model.extract', http_status: 400, local_code: 'MODEL_HTTP_400',
      model_code: 'unsupported_parameter', model_type: 'invalid_request_error', parameter: 'response_format', request_id: 'req_123' });
    assert.equal(JSON.stringify(details).includes('SECRET'), false);
    assert.equal(JSON.stringify(details).includes('PRIVATE'), false);
    return true;
  });
});

test('model extraction sends the configured API ID and accepts only a complete JSON response', async () => {
  let request;
  const fetchImpl = async (_url, options) => { request = JSON.parse(options.body);
    return new Response(JSON.stringify({ choices: [{ finish_reason: 'stop', message: { content: '{"tasks":[]}' } }] })); };
  assert.deepEqual(await extractTasks({ ...input, fetchImpl }), []);
  assert.equal(request.model, 'gpt-6.1-sol');
  assert.equal(request.store, false);
});

test('429 diagnostics distinguish official credit and spend errors from throttling without retries', async () => {
  for (const [code, type, category] of [
    ['credit_balance_exhausted', 'insufficient_quota', 'quota'],
    ['organization_spend_limit_exceeded', 'insufficient_quota', 'quota'],
    ['project_spend_limit_exceeded', 'insufficient_quota', 'quota'],
    ['organization_usage_limit_exceeded', 'insufficient_quota', 'quota'],
    ['rate_limit_exceeded', 'tokens', 'rate_limit'], ['slow_down', 'rate_limit_error', 'rate_limit'],
  ]) {
    let calls = 0;
    const fetchImpl = async () => { calls++;
      return new Response(JSON.stringify({ error: { code, type, message: 'SECRET' } }), { status: 429, headers: { 'retry-after': '30' } }); };
    await assert.rejects(extractTasks({ ...input, fetchImpl }), error => {
      const details = safeError(error);
      assert.equal(details.model_code, code); assert.equal(details.model_type, type);
      assert.equal(details.model_category, category); assert.equal(details.retry_after_seconds, 30);
      assert.equal(JSON.stringify(details).includes('SECRET'), false);
      return true;
    });
    assert.equal(calls, 1);
  }
});

test('unknown 429 body values are not reflected or classified as billing failures', async () => {
  const fetchImpl = async () => new Response(JSON.stringify({ error: { code: 'SECRET', type: 'SECRET' } }),
    { status: 429, headers: { 'retry-after': 'SECRET' } });
  await assert.rejects(extractTasks({ ...input, fetchImpl }), error => {
    const details = safeError(error);
    assert.equal(details.model_category, undefined); assert.equal(details.retry_after_seconds, undefined);
    assert.equal(JSON.stringify(details).includes('SECRET'), false); return true;
  });
});
