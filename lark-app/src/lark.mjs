import { safeError } from './diagnostics.mjs';
import { collectStream, decodeTranscript, FILE_DEFAULTS } from './attachments.mjs';

const checked = response => {
  if (response?.code !== 0) throw Object.assign(new Error('LARK_API_FAILED'), {
    larkCode: response?.code, requestId: response?.error?.log_id ?? response?.log_id,
  });
  return response.data;
};

export class LarkGateway {
  constructor(client, config, reportError = () => {}) { this.client = client; this.path = config.target; this.reportError = reportError; }
  async request(operation, invoke) {
    try { return checked(await invoke()); }
    catch (cause) {
      const details = safeError(cause, operation);
      this.reportError(details);
      throw Object.assign(new Error('LARK_REQUEST_FAILED', { cause }), { safeDetails: details });
    }
  }
  async botOpenId() {
    const bot = await this.request('bot.info', async () => {
      const result = await this.client.request({ method: 'GET', url: '/open-apis/bot/v3/info' });
      // This legacy API uses "bot", rather than the usual "data" envelope.
      return { ...result, data: result?.bot };
    });
    if (!/^ou_[\w]+$/.test(bot?.open_id || '')) throw new Error('LARK_INVALID_BOT_INFO');
    return bot.open_id;
  }
  async getMessage(messageId) {
    const data = await this.request('messages.get', () => this.client.im.message.get({
      path: { message_id: messageId }, params: { user_id_type: 'open_id' },
    }));
    const message = data?.items?.find(item => item.message_id === messageId);
    if (!message) throw new Error('LARK_INVALID_MESSAGE');
    return message;
  }
  async listAll(method, extra = {}, operation = 'records.list') {
    const items = [], tokens = new Set();
    let page_token;
    do {
      const data = await this.request(operation, () => method({ path: this.path, params: { page_size: 100, ...extra, ...(page_token ? { page_token } : {}) } }));
      if (!Array.isArray(data?.items)) throw new Error('LARK_INCOMPLETE_PAGE');
      items.push(...data.items);
      if (!data.has_more) return items;
      page_token = data.page_token;
      if (!page_token || tokens.has(page_token)) throw new Error('LARK_INVALID_PAGINATION');
      tokens.add(page_token);
    } while (tokens.size < 10000);
    throw new Error('LARK_PAGINATION_LIMIT');
  }
  fields() { return this.listAll(args => this.client.bitable.appTableField.list(args), {}, 'fields.list'); }
  records() { return this.listAll(args => this.client.bitable.appTableRecord.list(args), { user_id_type: 'open_id' }); }
  async create(records) {
    const data = await this.request('records.create', () => this.client.bitable.appTableRecord.batchCreate({ path: this.path,
      params: { user_id_type: 'open_id' }, data: { records } }));
    if (!Array.isArray(data?.records) || data.records.length !== records.length || data.records.some(r => !r.record_id)) throw new Error('LARK_UNCERTAIN_CREATE');
    return data.records.map(r => r.record_id);
  }
  async getRecords(ids) {
    const records = [];
    for (const record_id of ids) {
      const data = await this.request('records.get', () => this.client.bitable.appTableRecord.get({ path: { ...this.path, record_id }, params: { user_id_type: 'open_id' } }));
      if (!data?.record || data.record.record_id !== record_id) throw new Error('LARK_INCOMPLETE_READBACK');
      records.push(data.record);
    }
    return records;
  }
  async send(chat, text) {
    // Keep below IM text payload limits, including non-ASCII text.
    const chunks = []; let chunk = '';
    for (const char of text) {
      if (Buffer.byteLength(chunk + char, 'utf8') > 10000) { chunks.push(chunk); chunk = ''; }
      chunk += char;
    }
    if (chunk) chunks.push(chunk);
    for (const part of chunks) await this.request('messages.send', () => this.client.im.message.create({ params: { receive_id_type: 'chat_id' },
      data: { receive_id: chat, msg_type: 'text', content: JSON.stringify({ text: part }) } }));
  }
  async downloadText(messageId, fileKey, { maxBytes = FILE_DEFAULTS.maxBytes, maxChars = FILE_DEFAULTS.maxChars } = {}) {
    try {
      const resource = await this.client.im.messageResource.get({
        path: { message_id: messageId, file_key: fileKey }, params: { type: 'file' },
      });
      const stream = resource.getReadableStream();
      const contentLength = Number(resource.headers?.['content-length']);
      if (Number.isFinite(contentLength) && contentLength > maxBytes) {
        stream.destroy(); throw new Error('FILE_TOO_LARGE');
      }
      return decodeTranscript(await collectStream(stream, maxBytes), maxChars);
    } catch (cause) {
      // The resource SDK uses responseType=stream, including error responses.
      // Parse only a small error body for the existing safe code-only logger.
      let diagnosticCause = cause;
      if (cause.response?.data?.[Symbol.asyncIterator]) {
        try {
          const body = JSON.parse((await collectStream(cause.response.data, 16384, 5000)).toString('utf8'));
          diagnosticCause = { code: cause.code, response: { status: cause.response.status, headers: cause.response.headers, data: body } };
        } catch { /* No raw body or file key is logged. */ }
      }
      const details = safeError(diagnosticCause, 'messages.resource.get');
      this.reportError(details);
      const local = details.local_code?.startsWith('FILE_') ? details.local_code : 'FILE_DOWNLOAD_FAILED';
      throw Object.assign(new Error(local, { cause }), { safeDetails: details });
    }
  }
}
