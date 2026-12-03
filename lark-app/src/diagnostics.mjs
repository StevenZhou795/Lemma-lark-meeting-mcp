const operations = new Set(['fields.list', 'records.list', 'records.create', 'records.get', 'messages.send', 'messages.resource.get', 'messages.get', 'bot.info']);
const networkCodes = new Set(['ECONNRESET', 'ETIMEDOUT', 'ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN', 'ECONNABORTED', 'ERR_NETWORK', 'ERR_BAD_RESPONSE', 'ERR_BAD_REQUEST']);
const number = value => typeof value === 'number' && Number.isFinite(value) ? value : undefined;
const requestId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(value) ? value : undefined;

export function safeError(error, operation) {
  // Only explicitly selected scalar fields may leave this boundary. Never log
  // error.message, response bodies, HTTP request configs or credential headers.
  for (let depth = 0; error && depth < 4; depth++, error = error.cause) {
    if (error.safeDetails) return error.safeDetails;
    const httpStatus = number(error.response?.status);
    const larkCode = number(error.larkCode) ?? number(error.response?.data?.code) ?? number(error.code);
    const networkCode = networkCodes.has(error.code) ? error.code : undefined;
    const id = requestId(error.requestId) ?? requestId(error.response?.data?.error?.log_id)
      ?? requestId(error.response?.data?.log_id) ?? requestId(error.response?.headers?.['x-tt-logid']);
    const localCode = typeof error.message === 'string' && /^(?:LARK_[A-Z_]+|FILE_(?:INVALID_STREAM|DOWNLOAD_TIMEOUT|TOO_LARGE|ENCODING_UNSUPPORTED|NOT_PLAIN_TEXT|EMPTY_OR_SHORT|TRANSCRIPT_TOO_LONG|DOWNLOAD_FAILED)|FIELD_TYPE_(?:task|project|owner|priority|deadline)|MODEL_HTTP_\d{3}|MODEL_(?:INCOMPLETE|INVALID_JSON)|INVALID_MODEL_TASKS|TABLE_TOO_LARGE_FOR_MODEL)$/.test(error.message)
      ? error.message : undefined;
    if (httpStatus !== undefined || larkCode !== undefined || networkCode || id || localCode) {
      return { operation: operations.has(operation) ? operation : 'unknown',
        ...(httpStatus !== undefined ? { http_status: httpStatus } : {}),
        ...(larkCode !== undefined ? { lark_code: larkCode } : {}),
        ...(networkCode ? { network_code: networkCode } : {}),
        ...(id ? { request_id: id } : {}), ...(localCode ? { local_code: localCode } : {}) };
    }
  }
  return { operation: operations.has(operation) ? operation : 'unknown', local_code: 'UNCLASSIFIED' };
}
