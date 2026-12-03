import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, openSync, closeSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';

export function acquireLock(directory) {
  mkdirSync(directory, { recursive: true });
  const path = join(directory, 'service.lock');
  let fd;
  try { fd = openSync(path, 'wx', 0o600); }
  catch { throw new Error('数据目录已锁定。确认旧进程完全停止后，才可移除 data/service.lock 并重启'); }
  return () => { closeSync(fd); unlinkSync(path); };
}

export class Store {
  constructor(path) {
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;
      CREATE TABLE IF NOT EXISTS messages (
        id TEXT PRIMARY KEY, sender TEXT NOT NULL, chat TEXT NOT NULL,
        text TEXT NOT NULL, scope TEXT NOT NULL, state TEXT NOT NULL DEFAULT 'pending', created INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS jobs (
        id TEXT PRIMARY KEY, sender TEXT NOT NULL, chat TEXT NOT NULL,
        state TEXT NOT NULL, payload TEXT NOT NULL, created INTEGER NOT NULL
      );`);
    // Additive migration for databases created before file messages were supported.
    if (!this.db.prepare('PRAGMA table_info(messages)').all().some(column => column.name === 'attachment')) {
      this.db.exec('ALTER TABLE messages ADD COLUMN attachment TEXT');
    }
    if (!this.db.prepare('PRAGMA table_info(messages)').all().some(column => column.name === 'chat_type')) {
      this.db.exec("ALTER TABLE messages ADD COLUMN chat_type TEXT NOT NULL DEFAULT 'p2p'");
    }
    if (!this.db.prepare('PRAGMA table_info(messages)').all().some(column => column.name === 'reply_to')) {
      this.db.exec('ALTER TABLE messages ADD COLUMN reply_to TEXT');
    }
    // A crash may have occurred after a remote write. Never automatically replay it.
    this.db.exec(`UPDATE messages SET state='interrupted' WHERE state='processing';
      UPDATE jobs SET state='uncertain' WHERE state='importing';
      UPDATE jobs SET state='interrupted' WHERE state='extracting';`);
  }
  enqueue(message, limit) {
    if (this.db.prepare('SELECT id FROM messages WHERE id=?').get(message.id)) return false;
    if (this.db.prepare("SELECT COUNT(*) AS n FROM messages WHERE state IN ('pending','processing')").get().n >= limit) {
      throw new Error('QUEUE_FULL'); // Do not ACK: allow platform redelivery.
    }
    this.db.prepare('INSERT INTO messages(id,sender,chat,text,scope,created,attachment,chat_type,reply_to) VALUES(?,?,?,?,?,?,?,?,?)')
      .run(message.id, message.sender, message.chat, message.text, message.scope, Date.now(), message.attachment ? JSON.stringify(message.attachment) : null, message.chat_type || 'p2p', message.reply_to || null);
    return true;
  }
  next() {
    const item = this.db.prepare("SELECT * FROM messages WHERE state='pending' ORDER BY created,id LIMIT 1").get();
    if (!item) return null;
    this.db.prepare("UPDATE messages SET state='processing' WHERE id=?").run(item.id);
    return { ...item, ...(item.attachment ? { attachment: JSON.parse(item.attachment) } : {}) };
  }
  finishMessage(id, state = 'done') { this.db.prepare('UPDATE messages SET state=? WHERE id=?').run(state, id); }
  createJob(job) {
    this.db.prepare('INSERT INTO jobs(id,sender,chat,state,payload,created) VALUES(?,?,?,?,?,?)')
      .run(job.id, job.sender, job.chat, job.state, JSON.stringify(job.payload), Date.now());
    return this.getJob(job.id);
  }
  getJob(id) {
    const job = this.db.prepare('SELECT * FROM jobs WHERE id=?').get(id);
    return job ? { ...job, payload: JSON.parse(job.payload) } : null;
  }
  listJobs(sender, chat) {
    return this.db.prepare('SELECT id,state FROM jobs WHERE sender=? AND chat=? ORDER BY created DESC LIMIT 10').all(sender, chat);
  }
  findFileJob(sender, chat, messageId, fingerprint) {
    const row = this.db.prepare(`SELECT id FROM jobs WHERE sender=? AND chat=?
      AND json_extract(payload,'$.sourceFile.messageId')=? AND json_extract(payload,'$.fingerprint')=?
      ORDER BY created DESC LIMIT 1`).get(sender, chat, messageId, fingerprint);
    return row ? this.getJob(row.id) : null;
  }
  updateJob(id, state, payload) {
    this.db.prepare('UPDATE jobs SET state=?,payload=? WHERE id=?').run(state, JSON.stringify(payload), id);
    return this.getJob(id);
  }
  close() { this.db.close(); }
}
