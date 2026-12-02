import { randomBytes, createHash } from 'node:crypto';
import { makePlan, validateFields, validISODate, verifiedRecords } from './planner.mjs';
import { validTxtAttachment, displayFileName, FILE_DEFAULTS } from './attachments.mjs';

const HELP = `会议任务助手（固定团队表）
提取任务：发送「提取」换行后粘贴会议逐字稿。
已知会议日期：首行使用「提取 2026-11-25」。
文件：直接上传 .txt，收到批次号后回复「提取文件 批次号 [会议日期]」。
预览：预览 批次号
导入：确认导入 批次号
取消：取消 批次号
查看状态：状态 批次号
最近批次：我的批次
重试读回：核对 批次号
只读配置检查：检查连接
支持私聊文字和 .txt；音频及文档链接暂不读取。文件接收本身不调用模型，提取时内容会发送到配置的 OpenAI API。`;

export function configFingerprint(config) {
  return createHash('sha256').update(JSON.stringify({ appId: config.appId, tenant: config.tenantKey,
    target: config.target, fields: config.fields, owners: config.owners, priorities: config.priorities })).digest('hex');
}

export function decodeEvent(data, config, onReject = () => {}) {
  const { sender, message } = data || {};
  const reject = (reason, user, tenant) => {
    onReject({ reason, ...(user ? { sender_open_id: user } : {}),
      ...(typeof tenant === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(tenant) ? { received_tenant_key: tenant } : {}) });
    return null;
  };
  if (sender?.sender_type !== 'user') return reject('sender_not_user');
  // EventDispatcher flattens the authenticated event header into the top level.
  // sender.tenant_key is optional; if both exist, both must match our tenant.
  const tenant = data.tenant_key ?? sender.tenant_key;
  if (!tenant) return reject('tenant_missing');
  if (tenant !== config.tenantKey) return reject('tenant_mismatch', undefined, tenant);
  if (sender.tenant_key && sender.tenant_key !== config.tenantKey) return reject('sender_tenant_mismatch', undefined, sender.tenant_key);
  if (message?.chat_type !== 'p2p') return reject('not_private_chat');
  const user = sender.sender_id?.open_id;
  if (!config.allowed_users.includes(user)) return reject('user_not_allowed', /^ou_[\w]+$/.test(user || '') ? user : undefined);
  if (!message.message_id || !message.chat_id) return reject('missing_message_metadata');
  let text = '帮助', attachment;
  if (message.message_type === 'text') {
    try { text = JSON.parse(message.content).text; } catch { text = null; }
    if (typeof text !== 'string') return reject('invalid_text_content');
  } else if (message.message_type === 'file') {
    let content;
    try { content = JSON.parse(message.content); } catch { return reject('invalid_file_content'); }
    if (typeof content?.file_name !== 'string' || content.file_name.length > 255
      || typeof content.file_key !== 'string' || !/^file_[A-Za-z0-9_-]{1,500}$/.test(content.file_key)) return reject('invalid_file_content');
    attachment = { file_name: content.file_name, file_key: content.file_key };
    text = '';
  }
  return { id: message.message_id, sender: user, chat: message.chat_id, text: text.trim(), scope: configFingerprint(config), ...(attachment ? { attachment } : {}) };
}

function preview(job) {
  const { plan } = job.payload;
  if (!plan) return `批次 ${job.id} 状态：${job.state}`;
  const lines = [`批次 ${job.id}｜状态 ${job.state}`, `可导入 ${plan.ready.length}，跳过 ${plan.skipped.length}，待确认 ${plan.blocked.length}。`];
  if (job.payload.sourceFile) lines.push(`来源文件：${job.payload.sourceFile.name}`);
  plan.ready.forEach((task, i) => lines.push(`\n${i + 1}. ${task.task}\n负责人：${task.owners.join('、')}｜项目：${task.project}｜建议优先级：${task.priority}\n截止日：${task.deadline === null ? '未填写' : new Date(task.deadline + 8 * 3600000).toISOString().slice(0, 10)}\n依据：${task.evidence}`));
  plan.skipped.forEach(task => lines.push(`\n跳过：${task.task}\n原因：${task.reason}`));
  plan.blocked.forEach(task => lines.push(`\n待确认：${task.task}\n原因：${task.reason}`));
  if (job.state === 'preview' && plan.ready.length) lines.push(`\n仅导入上述可导入项：回复「确认导入 ${job.id}」。取消：回复「取消 ${job.id}」。`);
  lines.push('截止日未明确则留空；修改任务需修正原文或配置后重新提取。');
  return lines.join('\n');
}

export class MeetingService {
  constructor({ config, store, gateway, extract }) {
    Object.assign(this, { config, store, gateway, extract });
    this.fingerprint = configFingerprint(config);
  }
  async handle(message) {
    // A queued event may outlive a permission or destination configuration change.
    if (!this.config.allowed_users.includes(message.sender) || message.scope !== this.fingerprint) return;
    if (message.attachment) return this.receiveFile(message);
    const text = message.text;
    if (text === '我的批次') {
      const jobs = this.store.listJobs(message.sender, message.chat);
      return this.gateway.send(message.chat, jobs.length ? jobs.map(job => `${job.id}：${job.state}`).join('\n') : '当前私聊还没有批次。');
    }
    if (text === '检查连接') {
      const fields = validateFields(await this.gateway.fields(), this.config);
      const records = await this.gateway.records();
      return this.gateway.send(message.chat, `只读连接成功：五个字段类型匹配，全表共 ${records.length} 条记录，已收齐分页。\n任务字段：${fields.task.field_name}\n未写入数据。`);
    }
    const command = /^(预览|确认导入|取消|状态|核对|提取文件) ([a-f0-9]{16})(?: (\d{4}-\d{2}-\d{2}))?$/.exec(text);
    if (command) {
      if (command[3] && command[1] !== '提取文件') return this.gateway.send(message.chat, HELP);
      const job = this.store.getJob(command[2]);
      if (!job || job.sender !== message.sender || job.chat !== message.chat) return this.gateway.send(message.chat, '未找到属于当前私聊和提交人的批次。');
      if (job.payload.fingerprint !== this.fingerprint) return this.gateway.send(message.chat, '此批次配置已变更，禁止跨应用或目标表处理。请管理员使用原配置核对历史批次。');
      if (command[1] === '提取文件') {
        if (!job.payload.sourceFile) return this.gateway.send(message.chat, '该批次不是上传的 TXT 文件。');
        if (!['uploaded', 'failed', 'interrupted'].includes(job.state)) return this.gateway.send(message.chat, this.status(job));
        if (command[3] && !validISODate(command[3])) return this.gateway.send(message.chat, '会议日期无效，请使用 YYYY-MM-DD。');
        if (Date.now() - job.created > this.config.preview_ttl_hours * 3600000) {
          return this.gateway.send(message.chat, this.status(this.store.updateJob(job.id, 'expired', job.payload)));
        }
        if (job.payload.transcript.length > (this.config.max_file_transcript_chars ?? FILE_DEFAULTS.maxChars)) {
          return this.gateway.send(message.chat, '文件原文超过当前长度限制，请拆分后上传，不会自动截断。');
        }
        return this.extractJob(this.store.updateJob(job.id, 'extracting', { ...job.payload, meetingDate: command[3] || null }));
      }
      if (command[1] === '预览') return this.gateway.send(message.chat, preview(job));
      if (command[1] === '状态') return this.gateway.send(message.chat, this.status(job));
      if (command[1] === '取消') {
        if (['uploaded', 'preview'].includes(job.state)) this.store.updateJob(job.id, 'cancelled', job.payload);
        return this.gateway.send(message.chat, this.status(this.store.getJob(job.id)));
      }
      if (command[1] === '核对') return this.verify(job);
      return this.confirm(job);
    }
    const input = /^提取(?: (\d{4}-\d{2}-\d{2}))?\r?\n([\s\S]+)$/.exec(text);
    if (!input) return this.gateway.send(message.chat, HELP);
    if (input[1] && !validISODate(input[1])) return this.gateway.send(message.chat, '会议日期无效，请使用 YYYY-MM-DD。');
    if (input[2].trim().length < 10 || input[2].length > this.config.max_transcript_chars) {
      return this.gateway.send(message.chat, `会议稿应为 10 至 ${this.config.max_transcript_chars} 字符，请整理后重新发送。`);
    }
    const job = this.store.createJob({ id: randomBytes(8).toString('hex'), sender: message.sender, chat: message.chat,
      state: 'extracting', payload: { transcript: input[2], meetingDate: input[1] || null, fingerprint: this.fingerprint } });
    return this.extractJob(job);
  }
  async receiveFile(message) {
    if (!validTxtAttachment(message.attachment)) return this.gateway.send(message.chat, '目前只接受 .txt 会议逐字稿，请将文件另存为 TXT 后重新上传。');
    let decoded;
    try {
      decoded = await this.gateway.downloadText(message.id, message.attachment.file_key, {
        maxBytes: this.config.max_file_bytes ?? FILE_DEFAULTS.maxBytes,
        maxChars: this.config.max_file_transcript_chars ?? FILE_DEFAULTS.maxChars,
      });
    } catch (error) {
      const tips = {
        FILE_TOO_LARGE: `TXT 超过文件大小限制（${this.config.max_file_bytes ?? FILE_DEFAULTS.maxBytes} 字节），请拆分后上传。`,
        FILE_TRANSCRIPT_TOO_LONG: `TXT 超过原文长度限制（${this.config.max_file_transcript_chars ?? FILE_DEFAULTS.maxChars} 字符），请拆分后上传，不会自动截断。`,
        FILE_ENCODING_UNSUPPORTED: '无法解码 TXT，请另存为 UTF-8 后重新上传。',
        FILE_NOT_PLAIN_TEXT: '文件包含非纯文本内容，请另存为 UTF-8 TXT 后重新上传。',
        FILE_EMPTY_OR_SHORT: 'TXT 内容为空或不足 10 字符，请检查文件。',
        FILE_DOWNLOAD_TIMEOUT: '下载 TXT 超时，请稍后重新上传；尚未调用模型或写表。',
        FILE_DOWNLOAD_FAILED: '无法下载 TXT。请查看后台 messages.resource.get 错误码，并核对应用的“获取消息中的资源文件”权限及发布状态；尚未调用模型或写表。',
      };
      if (!tips[error.message]) throw error;
      return this.gateway.send(message.chat, tips[error.message]);
    }
    const job = this.store.createJob({ id: randomBytes(8).toString('hex'), sender: message.sender, chat: message.chat,
      state: 'uploaded', payload: { transcript: decoded.text, meetingDate: null, fingerprint: this.fingerprint,
        sourceFile: { name: displayFileName(message.attachment.file_name), messageId: message.id, encoding: decoded.encoding, bytes: decoded.bytes } } });
    return this.gateway.send(message.chat, `TXT 已读取：${job.payload.sourceFile.name}\n批次：${job.id}\n原文 ${decoded.text.length} 字符，编码 ${decoded.encoding}。尚未调用模型或写表。\n提取：回复「提取文件 ${job.id}」；已知会议日期则回复「提取文件 ${job.id} YYYY-MM-DD」。日期未知会保留相对截止日为待确认。`);
  }
  async extractJob(job) {
    try {
      const fields = validateFields(await this.gateway.fields(), this.config);
      const existing = await this.gateway.records();
      const tasks = await this.extract({ transcript: job.payload.transcript, meetingDate: job.payload.meetingDate, fields, existing, config: this.config });
      const plan = makePlan(tasks, job.payload.transcript, job.payload.meetingDate, fields, existing, this.config);
      const readyJob = this.store.updateJob(job.id, 'preview', { ...job.payload, tasks, plan });
      // If sending fails, retain the completed preview for the status/preview commands.
      await this.gateway.send(job.chat, preview(readyJob));
    } catch (error) {
      if (this.store.getJob(job.id).state === 'extracting') this.store.updateJob(job.id, 'failed', job.payload);
      // Do not include provider errors: they can contain credentials or transcript data.
      throw Object.assign(new Error('EXTRACTION_OR_PREVIEW_FAILED', { cause: error }), { batchId: job.id });
    }
  }
  status(job) {
    const labels = { uploaded: 'TXT 已读取，待提取', extracting: '提取中', preview: '待确认', cancelled: '已取消', expired: '已过期', failed: '提取失败',
      interrupted: '处理中断，未自动重试', importing: '正在提交，禁止重复提交', uncertain: '提交结果不明，需人工查表，禁止再次导入',
      submitted: '已返回记录 ID，尚未完成读回核对', done: '已读回核对成功', changed: '字段或任务计划已变更，需要重新提取' };
    return `批次 ${job.id}：${labels[job.state] || job.state}\n${job.payload.recordIds?.length ? `本批记录 ID：${job.payload.recordIds.join('、')}` : ''}${job.state === 'done' ? `\n已验证新增 ${job.payload.recordIds?.length || 0} 条；未新增的重复项 ${job.payload.plan?.skipped.length || 0} 条。` : ''}`;
  }
  async confirm(job) {
    if (job.state !== 'preview') return this.gateway.send(job.chat, this.status(job));
    if (Date.now() - job.created > this.config.preview_ttl_hours * 3600000) {
      return this.gateway.send(job.chat, this.status(this.store.updateJob(job.id, 'expired', job.payload)));
    }
    const fields = validateFields(await this.gateway.fields(), this.config);
    const existing = await this.gateway.records();
    const plan = makePlan(job.payload.tasks, job.payload.transcript, job.payload.meetingDate, fields, existing, this.config);
    const approved = new Map(job.payload.plan.ready.map(task => [task.task, JSON.stringify(task.fields)]));
    // New duplicates may be skipped, but changed data is never silently confirmed.
    if (plan.blocked.length !== job.payload.plan.blocked.length || plan.ready.some(task => approved.get(task.task) !== JSON.stringify(task.fields))) {
      return this.gateway.send(job.chat, this.status(this.store.updateJob(job.id, 'changed', { ...job.payload, plan })));
    }
    const payload = { ...job.payload, plan, submittedFields: fields };
    if (!plan.ready.length) {
      this.store.updateJob(job.id, 'done', { ...payload, recordIds: [] });
      return this.gateway.send(job.chat, '本批没有可新增任务，未写表；已有任务已跳过。');
    }
    // Persist intent before the first remote mutation. A failure stays uncertain.
    this.store.updateJob(job.id, 'importing', payload);
    let ids;
    try { ids = await this.gateway.create(plan.ready.map(task => ({ fields: task.fields }))); }
    catch {
      return this.gateway.send(job.chat, this.status(this.store.updateJob(job.id, 'uncertain', payload)));
    }
    const submitted = this.store.updateJob(job.id, 'submitted', { ...payload, recordIds: ids });
    return this.verify(submitted);
  }
  async verify(job) {
    if (!['submitted', 'done'].includes(job.state) || !job.payload.recordIds) return this.gateway.send(job.chat, this.status(job));
    if (!job.payload.recordIds.length) return this.gateway.send(job.chat, this.status(job));
    let valid = false;
    try {
      const records = await this.gateway.getRecords(job.payload.recordIds);
      valid = verifiedRecords(records, job.payload.plan.ready, job.payload.submittedFields);
    } catch { /* A read failure must never retry creation. */ }
    const next = this.store.updateJob(job.id, valid ? 'done' : 'submitted', job.payload);
    return this.gateway.send(job.chat, this.status(next) + (valid ? '' : '\n回读失败或字段不一致；可回复「核对 批次号」仅重试读取，切勿重新导入。'));
  }
}
