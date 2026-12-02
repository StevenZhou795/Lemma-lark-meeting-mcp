import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Store } from '../src/store.mjs';
import { DatabaseSync } from 'node:sqlite';

test('restart preserves deduplication and receipts without replaying interrupted writes', () => {
  const directory = mkdtempSync(join(tmpdir(), 'lark-meeting-recovery-'));
  let store;
  try {
    const path = join(directory, 'test.sqlite');
    store = new Store(path);
    const message = { id: 'm1', sender: 'ou_a', chat: 'oc1', scope: 'test', text: '提取\n测试逐字稿' };
    store.enqueue(message, 100); store.next();
    for (const state of ['extracting', 'importing', 'submitted']) {
      store.createJob({ id: state, sender: 'ou_a', chat: 'oc1', state, payload: { recordIds: state === 'submitted' ? ['rec1'] : [] } });
    }
    store.close(); store = new Store(path);
    assert.equal(store.enqueue(message, 100), false);
    assert.equal(store.next(), null);
    assert.equal(store.getJob('extracting').state, 'interrupted');
    assert.equal(store.getJob('importing').state, 'uncertain');
    assert.equal(store.getJob('submitted').state, 'submitted');
    assert.deepEqual(store.getJob('submitted').payload.recordIds, ['rec1']);
  } finally {
    store?.close();
    rmSync(directory, { recursive: true, force: true });
  }
});

test('file-message schema migration preserves a pre-existing text queue and job', () => {
  const directory = mkdtempSync(join(tmpdir(), 'lark-meeting-migration-'));
  let store;
  try {
    const path = join(directory, 'test.sqlite');
    const legacy = new DatabaseSync(path);
    legacy.exec(`CREATE TABLE messages (id TEXT PRIMARY KEY,sender TEXT NOT NULL,chat TEXT NOT NULL,text TEXT NOT NULL,
      scope TEXT NOT NULL,state TEXT NOT NULL DEFAULT 'pending',created INTEGER NOT NULL);
      CREATE TABLE jobs (id TEXT PRIMARY KEY,sender TEXT NOT NULL,chat TEXT NOT NULL,state TEXT NOT NULL,payload TEXT NOT NULL,created INTEGER NOT NULL);`);
    legacy.prepare('INSERT INTO messages VALUES(?,?,?,?,?,?,?)').run('old1', 'ou_a', 'oc1', '帮助', 'scope', 'pending', 1);
    legacy.prepare('INSERT INTO jobs VALUES(?,?,?,?,?,?)').run('batch1', 'ou_a', 'oc1', 'submitted', '{"recordIds":["rec1"]}', 1);
    legacy.close(); store = new Store(path);
    assert.equal(store.next().text, '帮助');
    assert.deepEqual(store.getJob('batch1').payload.recordIds, ['rec1']);
    store.enqueue({ id: 'file1', sender: 'ou_a', chat: 'oc1', text: '', scope: 'scope',
      attachment: { file_name: 'test.txt', file_key: 'file_test' } }, 100);
    assert.equal(store.next().attachment.file_name, 'test.txt');
  } finally { store?.close(); rmSync(directory, { recursive: true, force: true }); }
});
