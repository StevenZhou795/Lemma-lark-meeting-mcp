export const FILE_DEFAULTS = { maxBytes: 2 * 1024 * 1024, maxChars: 200000 };

export function validTxtAttachment(attachment) {
  return !!attachment && typeof attachment.file_name === 'string' && attachment.file_name.length <= 255
    && /\.txt$/i.test(attachment.file_name) && typeof attachment.file_key === 'string'
    && /^file_[A-Za-z0-9_-]{1,500}$/.test(attachment.file_key);
}

export function displayFileName(name) {
  return name.split(/[\\/]/).at(-1).replace(/[\u0000-\u001F\u007F]/g, '').slice(0, 255);
}

export async function collectStream(stream, maxBytes, timeoutMs = 30000) {
  if (!stream || typeof stream[Symbol.asyncIterator] !== 'function' || typeof stream.destroy !== 'function') throw new Error('FILE_INVALID_STREAM');
  const chunks = []; let size = 0;
  const timer = setTimeout(() => stream.destroy(new Error('FILE_DOWNLOAD_TIMEOUT')), timeoutMs);
  try {
    for await (const chunk of stream) {
      const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += bytes.length;
      if (size > maxBytes) throw new Error('FILE_TOO_LARGE');
      chunks.push(bytes);
    }
    return Buffer.concat(chunks, size);
  } finally { clearTimeout(timer); }
}

export function decodeTranscript(bytes, maxChars = FILE_DEFAULTS.maxChars) {
  let encoding = 'utf-8', text;
  if (bytes[0] === 0xFF && bytes[1] === 0xFE) encoding = 'utf-16le';
  else if (bytes[0] === 0xFE && bytes[1] === 0xFF) encoding = 'utf-16be';
  try { text = new TextDecoder(encoding, { fatal: true }).decode(bytes).replace(/\r\n?/g, '\n').trim(); }
  catch { throw new Error('FILE_ENCODING_UNSUPPORTED'); }
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(text)) throw new Error('FILE_NOT_PLAIN_TEXT');
  if (text.length < 10) throw new Error('FILE_EMPTY_OR_SHORT');
  if (text.length > maxChars) throw new Error('FILE_TRANSCRIPT_TOO_LONG');
  return { text, encoding, bytes: bytes.length };
}
