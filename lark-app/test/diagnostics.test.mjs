import test from 'node:test';
import assert from 'node:assert/strict';
import { safeError } from '../src/diagnostics.mjs';
import { LarkGateway } from '../src/lark.mjs';

test('HTTP diagnostics keep codes and trace ID but exclude credentials and provider text', () => {
  const error = Object.assign(new Error('SECRET provider error with transcript'), {
    code: 'ERR_BAD_REQUEST', config: { headers: { Authorization: 'Bearer SECRET' } },
    response: { status: 403, data: { code: 99991672, msg: 'SECRET body', error: { log_id: 'trace_123' } }, headers: { authorization: 'SECRET' } },
  });
  assert.deepEqual(safeError(error, 'messages.send'), { operation: 'messages.send', http_status: 403,
    lark_code: 99991672, network_code: 'ERR_BAD_REQUEST', request_id: 'trace_123' });
  assert.equal(JSON.stringify(safeError(error)).includes('SECRET'), false);
  assert.deepEqual(safeError(new Error('SECRET')), { operation: 'unknown', local_code: 'UNCLASSIFIED' });
});

test('API failures returned at HTTP 200 preserve the operation and Lark code', async () => {
  const reports = [];
  const client = { im: { message: { create: async () => ({ code: 230001, msg: 'SECRET', error: { log_id: 'trace_456' } }) } } };
  const gateway = new LarkGateway(client, { target: {} }, details => reports.push(details));
  await assert.rejects(gateway.send('oc_test', 'PRIVATE'), error => {
    assert.equal(safeError(error).operation, 'messages.send');
    assert.equal(safeError(error).lark_code, 230001);
    return true;
  });
  assert.equal(reports.length, 1);
  assert.equal(JSON.stringify(reports).includes('SECRET'), false);
  assert.equal(JSON.stringify(reports).includes('PRIVATE'), false);
});
