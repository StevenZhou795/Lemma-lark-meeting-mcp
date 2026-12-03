import { randomBytes, createHash } from 'node:crypto';
import { makePlan, validateFields, validISODate, verifiedRecords } from './planner.mjs';
import { validTxtAttachment, displayFileName, FILE_DEFAULTS } from './attachments.mjs';
import { routePrompt, PROMPT_ACTIONS } from './prompt.mjs';

const HELP = `会议任务助手（固定团队表）
可以直接用自然语言提出请求；群内先 @本机器人。例如“请提取下面的会议任务：……”或“查看最新批次”。
提取任务：发送「提取」换行后粘贴会议逐字稿。
已知会议日期：首行使用「提取 2026-11-25」。
文件：直接上传 .txt，收到批次号后回复「提取文件 批次号 [会议日期]」。
预览：预览 批次号
逐项确认：确认任务 批次号 任务编号（只更新预览）
排除任务：不导入 批次号 任务编号
确认跳过：审核跳过 批次号 任务编号
审核历史：审核记录 批次号
导入：确认导入 批次号
取消：取消 批次号
查看状态：状态 批次号
最近批次：我的批次
重试读回：核对 批次号
只读配置检查：检查连接
群文件：上传 TXT 后，回复该文件消息并 @本机器人发送「识别文件」，再按批次号提取。
群聊：每条文字命令都需要 @本机器人；仍须在用户白名单中。
支持私聊和群聊的文字命令、TXT；音频及文档链接暂不读取。文件接收本身不调用模型，提取时内容会发送到配置的 OpenAI API。`;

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
  if (!['p2p', 'group'].includes(message?.chat_type)) return reject('unsupported_chat_type');
  const group = message.chat_type === 'group';
  if (group && !config.group_chat_enabled) return reject('group_chat_disabled');
  if (group && message.message_type === 'file' && (config.group_file_mode || 'reply') !== 'direct') return reject('group_file_requires_reply_command');
  const user = sender.sender_id?.open_id;
  if (!config.allowed_users.includes(user)) return reject('user_not_allowed', /^ou_[\w]+$/.test(user || '') ? user : undefined);
  if (!message.message_id || !message.chat_id) return reject('missing_message_metadata');
  let botMentions = [];
  if (group && message.message_type === 'text') {
    if (!config.botOpenId) return reject('group_bot_identity_unavailable');
    botMentions = (Array.isArray(message.mentions) ? message.mentions : []).filter(mention =>
      mention.id?.open_id === config.botOpenId && typeof mention.key === 'string' && mention.key.length > 0 && mention.key.length <= 128);
    if (!botMentions.length) return reject('group_bot_not_mentioned');
  } else if (group && message.message_type !== 'file') {
    return reject('group_message_type_unsupported');
  }
  let text = '帮助', attachment;
  if (message.message_type === 'text') {
    try { text = JSON.parse(message.content).text; } catch { text = null; }
    if (typeof text !== 'string') return reject('invalid_text_content');
    if (group) {
      if (!botMentions.some(mention => text.includes(mention.key))) return reject('group_bot_not_mentioned');
      for (const mention of botMentions) text = text.replaceAll(mention.key, '');
      if (!text.trim()) text = '帮助';
    }
  } else if (message.message_type === 'file') {
    let content;
    try { content = JSON.parse(message.content); } catch { return reject('invalid_file_content'); }
    if (typeof content?.file_name !== 'string' || content.file_name.length > 255
      || typeof content.file_key !== 'string' || !/^file_[A-Za-z0-9_-]{1,500}$/.test(content.file_key)) return reject('invalid_file_content');
    attachment = { file_name: content.file_name, file_key: content.file_key };
    // Group files cannot normally carry an @mention. Explicitly accept only TXT
    // from an already authenticated and allowlisted sender; ignore other files.
    if (group && !validTxtAttachment(attachment)) return reject('group_txt_required');
    text = '';
  }
  const replyId = message.parent_id || message.root_id;
  const replyTo = typeof replyId === 'string' && /^[A-Za-z0-9_-]{1,256}$/.test(replyId) ? replyId : null;
  return { id: message.message_id, sender: user, chat: message.chat_id, chat_type: message.chat_type, text: text.trim(), scope: configFingerprint(config),
    ...(attachment ? { attachment } : {}), ...(replyTo ? { reply_to: replyTo } : {}) };
}

function preview(job) {
  const { plan } = job.payload;
  if (!plan) return `批次 ${job.id} 状态：${job.state}`;
  const submitted = ['importing', 'uncertain', 'submitted', 'done'].includes(job.state);
  const lines = [`批次 ${job.id}｜状态 ${job.state}`, `${submitted ? '提交计划' : '可导入'} ${plan.ready.length}，跳过 ${plan.skipped.length}（已审核 ${plan.skipped.filter(task => task.review?.decision === 'skip').length}），待确认 ${plan.blocked.length}，已确认不导入 ${plan.excluded?.length || 0}。`];
  if (job.payload.sourceFile) lines.push(`来源文件：${job.payload.sourceFile.name}`);
  plan.ready.forEach((task, i) => lines.push(`\n[${task.index ?? i + 1}] ${submitted ? '提交计划项' : task.review ? '已确认导入（待提交）' : '可导入'}：${task.task}\n负责人：${task.owners.join('、')}｜项目：${task.project}｜建议优先级：${task.priority}\n截止日：${task.deadline === null ? '未填写' : new Date(task.deadline + 8 * 3600000).toISOString().slice(0, 10)}\n依据：${task.evidence}`));
  plan.skipped.forEach(task => lines.push(`\n[${task.index ?? '?'}] ${task.review ? '已审核跳过' : '跳过（未审核）'}：${task.task}\n原因：${task.reason}`));
  plan.blocked.forEach(task => lines.push(`\n[${task.index}] 待确认：${task.task}\n原因：${task.reason}${job.payload.reviews?.[task.index]?.decision === 'import' ? '\n已确认导入意向，但校验未通过，仍不写入。' : ''}`));
  (plan.excluded || []).forEach(task => lines.push(`\n[${task.index}] 已确认不导入：${task.task}`));
  if (job.state === 'preview') lines.push(`\n逐项审核：确认任务 ${job.id} 编号 / 不导入 ${job.id} 编号 / 审核跳过 ${job.id} 编号。查看历史：审核记录 ${job.id}。`);
  if (job.state === 'preview' && plan.ready.length) lines.push(`\n仅导入上述可导入项：回复「确认导入 ${job.id}」。取消：回复「取消 ${job.id}」。`);
  if (job.payload.chatType === 'group') lines.push('群聊操作请先通过 @选择器选中本机器人，再发送上述命令。');
  lines.push('截止日未明确则留空；修改任务需修正原文或配置后重新提取。');
  return lines.join('\n');
}

export class MeetingService {
  constructor({ config, store, gateway, extract, route = routePrompt }) {
    Object.assign(this, { config, store, gateway, extract, route });
    this.fingerprint = configFingerprint(config);
  }
  async handle(message) {
    // A queued event may outlive a permission or destination configuration change.
    if (!this.config.allowed_users.includes(message.sender) || message.scope !== this.fingerprint) return;
    if (message.chat_type === 'group' && !this.config.group_chat_enabled) return;
    if (message.chat_type === 'group' && message.attachment && (this.config.group_file_mode || 'reply') !== 'direct') return;
    if (message.attachment) return this.receiveFile(message);
    const text = message.text;
    const reviewCommand = /^(确认任务|不导入|审核跳过|审核记录) ([a-f0-9]{16})(?: ([1-9]\d{0,2}))?$/.exec(text);
    if (reviewCommand) {
      const job = this.store.getJob(reviewCommand[2]);
      if (!job || job.sender !== message.sender || job.chat !== message.chat) return this.gateway.send(message.chat, '未找到属于当前会话和提交人的批次。');
      if (job.payload.fingerprint !== this.fingerprint) return this.gateway.send(message.chat, '此批次配置已变更，请使用原配置核对。');
      if (reviewCommand[1] === '审核记录' && !reviewCommand[3]) {
        const labels = { import: '确认导入意向', exclude: '不导入', skip: '已审核跳过' };
        const history = job.payload.reviewHistory || [];
        return this.gateway.send(message.chat, `批次 ${job.id} 审核记录\n` + (history.length ? history.map(item =>
          `[${item.index}] ${labels[item.decision]}｜${item.at}｜${item.actor}`).join('\n') : '暂无逐项审核记录。'));
      }
      if (!reviewCommand[3] || reviewCommand[1] === '审核记录') return this.gateway.send(message.chat, HELP);
      return this.review(job, reviewCommand[1], Number(reviewCommand[3]), message.sender);
    }
    if (['识别文件', '读取TXT'].includes(text)) return this.readReferencedFile(message);
    if (text === '我的批次') {
      const jobs = this.store.listJobs(message.sender, message.chat);
      return this.gateway.send(message.chat, jobs.length ? jobs.map(job => `${job.id}：${job.state}`).join('\n') : '当前会话还没有你的批次。');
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
      if (!job || job.sender !== message.sender || job.chat !== message.chat) return this.gateway.send(message.chat, '未找到属于当前会话和提交人的批次。');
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
    if (!input) {
      if (text === '帮助' || message.routed || /^(?:提取|提取文件|预览|状态|确认导入|取消|核对|确认任务|不导入|审核跳过|审核记录)(?:\s|$)/u.test(text)) return this.gateway.send(message.chat, HELP);
      return this.handlePrompt(message);
    }
    if (input[1] && !validISODate(input[1])) return this.gateway.send(message.chat, '会议日期无效，请使用 YYYY-MM-DD。');
    if (input[2].trim().length < 10 || input[2].length > this.config.max_transcript_chars) {
      return this.gateway.send(message.chat, `会议稿应为 10 至 ${this.config.max_transcript_chars} 字符，请整理后重新发送。`);
    }
    const job = this.store.createJob({ id: randomBytes(8).toString('hex'), sender: message.sender, chat: message.chat,
      state: 'extracting', payload: { transcript: input[2], meetingDate: input[1] || null, fingerprint: this.fingerprint, chatType: message.chat_type || 'p2p' } });
    return this.extractJob(job);
  }
  async handlePrompt(message) {
    if (!message.text.trim() || message.text.length > this.config.max_transcript_chars) {
      return this.gateway.send(message.chat, `输入不能为空且不能超过 ${this.config.max_transcript_chars} 字符。`);
    }
    const jobs = this.store.listJobs(message.sender, message.chat).map(item => this.store.getJob(item.id))
      .filter(job => job.payload.fingerprint === this.fingerprint)
      .map(job => ({ id: job.id, state: job.state, file: Boolean(job.payload.sourceFile) }));
    const intent = await this.route({ text: message.text, jobs, hasReply: Boolean(message.reply_to), config: this.config });
    if (!intent || !PROMPT_ACTIONS.has(intent.action)) throw new Error('MODEL_INVALID_JSON');
    if (intent.action === 'answer') return this.gateway.send(message.chat,
      typeof intent.reply === 'string' && intent.reply.trim() ? intent.reply.slice(0, 4000) : '请补充会议原文，或说明要操作的批次及任务编号。');
    const dispatch = text => this.handle({ ...message, text, routed: true });
    if (intent.action === 'list') return dispatch('我的批次');
    if (intent.action === 'check') return dispatch('检查连接');
    if (intent.meeting_date != null && !validISODate(intent.meeting_date)) return this.gateway.send(message.chat, '会议日期无效，请明确提供 YYYY-MM-DD，或省略会议日期。');
    // Even a valid model-produced date must appear literally in this request.
    if (intent.meeting_date && !message.text.includes(intent.meeting_date)) return this.gateway.send(message.chat, '请在消息中明确提供会议日期，不能由模型推测。');
    const date = intent.meeting_date ? ` ${intent.meeting_date}` : '';
    if (intent.action === 'extract') return dispatch(`提取${date}\n${message.text}`);
    if (intent.action === 'read_file') {
      if (!message.reply_to) return this.readReferencedFile(message);
      await this.readReferencedFile(message);
      const job = this.store.findFileJob(message.sender, message.chat, message.reply_to, this.fingerprint);
      if (job && ['uploaded', 'failed', 'interrupted'].includes(job.state)) return dispatch(`提取文件 ${job.id}${date}`);
      return;
    }
    const job = jobs.find(item => item.id === intent.batch_id);
    if (!job) return this.gateway.send(message.chat, '请明确提供本人在当前会话的批次号；可发送「我的批次」查询。');
    const commands = { extract_file: '提取文件', preview: '预览', status: '状态', history: '审核记录',
      verify: '核对', approve: '确认任务', exclude: '不导入', skip: '审核跳过' };
    // Free-form model classification alone never authorizes a final mutation.
    if (intent.action === 'confirm' || intent.action === 'cancel') {
      await dispatch(`预览 ${job.id}`);
      return this.gateway.send(message.chat, `请核实预览后发送「${intent.action === 'confirm' ? '确认导入' : '取消'} ${job.id}」完成操作。`);
    }
    if (['approve', 'exclude', 'skip'].includes(intent.action)) {
      if (!Number.isInteger(intent.task_index) || intent.task_index < 1 || intent.task_index > 999
        || !new RegExp(`(?:^|[^0-9])${intent.task_index}(?:[^0-9]|$)`, 'u').test(message.text)) {
        return this.gateway.send(message.chat, '请明确写出预览中方括号内的任务编号。');
      }
      return dispatch(`${commands[intent.action]} ${job.id} ${intent.task_index}`);
    }
    return dispatch(`${commands[intent.action]} ${job.id}${intent.action === 'extract_file' ? date : ''}`);
  }
  async readReferencedFile(message) {
    if (!message.reply_to) return this.gateway.send(message.chat, '请使用 Lark 的“回复”功能选中刚上传的 TXT 文件消息，再 @本机器人发送「识别文件」。单独发送识别指令无法确定是哪份文件。');
    const existing = this.store.findFileJob(message.sender, message.chat, message.reply_to, this.fingerprint);
    if (existing) return this.gateway.send(message.chat, this.status(existing) + `\n已识别过该文件，不会重复下载或调用模型。需要提取时发送「提取文件 ${existing.id} [实际会议日期]」，群聊请先 @本机器人。`);
    let source;
    try { source = await this.gateway.getMessage(message.reply_to); }
    catch (error) {
      if (error.safeDetails) return this.gateway.send(message.chat, '无法读取被回复的消息。@指令已收到，但读取原消息仍受 Lark 的消息读取权限控制；请查看后台 messages.get 错误码。当前未申请或绕过群全部消息权限，可改为私聊上传 TXT。');
      throw error;
    }
    if (source.message_id !== message.reply_to || source.chat_id !== message.chat || source.deleted
      || source.sender?.sender_type !== 'user' || source.sender?.id_type !== 'open_id' || source.sender.id !== message.sender
      || (source.sender.tenant_key && source.sender.tenant_key !== this.config.tenantKey)) {
      return this.gateway.send(message.chat, '只能识别你本人在当前会话上传且未撤回的 TXT 文件消息，请回复原文件重试。');
    }
    let attachment;
    try { attachment = JSON.parse(source.body?.content); } catch { /* Report unsupported content below. */ }
    if (source.msg_type !== 'file' || !validTxtAttachment(attachment)) return this.gateway.send(message.chat, '回复的消息不是受支持的 TXT 文件；请直接回复原 TXT，不要回复文字、合并转发或其他格式附件。');
    return this.receiveFile({ ...message, id: source.message_id,
      attachment: { file_name: attachment.file_name, file_key: attachment.file_key } });
  }
  async receiveFile(message) {
    if (!validTxtAttachment(message.attachment)) return this.gateway.send(message.chat, '目前只接受 .txt 会议逐字稿，请将文件另存为 TXT 后重新上传。');
    const existing = this.store.findFileJob(message.sender, message.chat, message.id, this.fingerprint);
    if (existing) return this.gateway.send(message.chat, this.status(existing) + '\n该文件消息已识别，不重复创建批次。');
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
      state: 'uploaded', payload: { transcript: decoded.text, meetingDate: null, fingerprint: this.fingerprint, chatType: message.chat_type || 'p2p',
        sourceFile: { name: displayFileName(message.attachment.file_name), messageId: message.id, encoding: decoded.encoding, bytes: decoded.bytes } } });
    return this.gateway.send(message.chat, `TXT 已读取：${job.payload.sourceFile.name}\n批次：${job.id}\n原文 ${decoded.text.length} 字符，编码 ${decoded.encoding}。尚未调用模型或写表。\n提取：回复「提取文件 ${job.id}」；已知会议日期则回复「提取文件 ${job.id} YYYY-MM-DD」。日期未知会保留相对截止日为待确认。${message.chat_type === 'group' ? '\n群聊中请先通过 @选择器选中本机器人，再发送提取命令。' : ''}`);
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
  async review(job, command, index, actor) {
    // Closed imports may still record decisions on unwritten items. Never rebuild
    // their submitted plan: readback must retain the original ordered fields.
    if (['submitted', 'done'].includes(job.state) && command !== '确认任务') {
      const source = command === '审核跳过' ? job.payload.plan?.skipped : job.payload.plan?.blocked;
      const item = source?.find(task => task.index === index);
      const decision = command === '审核跳过' ? 'skip' : 'exclude';
      if (job.payload.reviews?.[index]?.decision === decision) return this.gateway.send(job.chat, preview(job));
      if (!item) return this.gateway.send(job.chat, '只能审核未写入的跳过项，或将待确认项标记为不导入；已写入记录不能通过此命令修改。');
      const entry = { index, decision, actor, at: new Date().toISOString() };
      const plan = { ...job.payload.plan };
      if (decision === 'skip') plan.skipped = source.map(task => task.index === index ? { ...task, review: entry } : task);
      else {
        plan.blocked = source.filter(task => task.index !== index);
        plan.excluded = [...(plan.excluded || []), { ...item, reason: '提交人已确认不导入', review: entry }];
      }
      return this.gateway.send(job.chat, preview(this.store.updateJob(job.id, job.state, { ...job.payload, plan,
        reviews: { ...job.payload.reviews, [index]: entry }, reviewHistory: [...(job.payload.reviewHistory || []), entry] })));
    }
    if (job.state !== 'preview') return this.gateway.send(job.chat, this.status(job) + '\n逐项审核须在确认导入前完成；已提交批次不能再次导入。需补充任务时请修正原文并重新提取。');
    if (Date.now() - job.created > this.config.preview_ttl_hours * 3600000) {
      return this.gateway.send(job.chat, this.status(this.store.updateJob(job.id, 'expired', job.payload)));
    }
    if (!job.payload.tasks?.[index - 1]) return this.gateway.send(job.chat, '任务编号无效，请使用预览中方括号内的固定编号。');
    const fields = validateFields(await this.gateway.fields(), this.config);
    const existing = await this.gateway.records();
    const current = makePlan(job.payload.tasks, job.payload.transcript, job.payload.meetingDate, fields, existing, this.config, job.payload.reviews);
    if (command === '审核跳过' && !current.skipped.some(task => task.index === index)) {
      return this.gateway.send(job.chat, '该编号当前不是跳过项，请先查看预览；不导入待确认任务请使用「不导入」。');
    }
    const decision = { 确认任务: 'import', 不导入: 'exclude', 审核跳过: 'skip' }[command];
    if (job.payload.reviews?.[index]?.decision === decision) return this.gateway.send(job.chat, preview(job));
    const entry = { index, decision, actor, at: new Date().toISOString() };
    const reviews = { ...job.payload.reviews, [index]: entry };
    const plan = makePlan(job.payload.tasks, job.payload.transcript, job.payload.meetingDate, fields, existing, this.config, reviews);
    const next = this.store.updateJob(job.id, 'preview', { ...job.payload, reviews,
      reviewHistory: [...(job.payload.reviewHistory || []), entry], plan });
    return this.gateway.send(job.chat, preview(next));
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
    const plan = makePlan(job.payload.tasks, job.payload.transcript, job.payload.meetingDate, fields, existing, this.config, job.payload.reviews);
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
