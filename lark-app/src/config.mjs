import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function loadConfig(env = process.env) {
  for (const key of ['LARK_APP_ID', 'LARK_APP_SECRET', 'LARK_TENANT_KEY', 'OPENAI_API_KEY', 'OPENAI_MODEL']) {
    if (!env[key]?.trim()) throw new Error(`缺少环境配置 ${key}`);
  }
  if (!/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(env.OPENAI_MODEL)) {
    throw new Error('OPENAI_MODEL 必须填写 API 模型 ID（例如 gpt-6.1-sol），不能填写带空格的显示名称');
  }
  const config = JSON.parse(readFileSync(resolve(env.LARK_CONFIG_FILE || 'config.local.json'), 'utf8').replace(/^\uFEFF/, ''));
  if (config.app_id !== env.LARK_APP_ID) throw new Error('config.app_id 必须与当前应用一致，请重新核实人员 open_id');
  if (!Array.isArray(config.allowed_users) || !config.allowed_users.length || config.allowed_users.some(id => !/^ou_[\w]+$/.test(id))) {
    throw new Error('allowed_users 必须填写允许使用机器人的同应用 open_id');
  }
  config.group_chat_enabled ??= false;
  if (typeof config.group_chat_enabled !== 'boolean') throw new Error('group_chat_enabled 必须是 true 或 false');
  config.group_file_mode ??= 'reply';
  if (!['reply', 'direct'].includes(config.group_file_mode)) throw new Error('group_file_mode 必须是 reply 或 direct');
  for (const key of ['app_token', 'table_id']) {
    if (!/^[a-zA-Z0-9_]+$/.test(config.target?.[key] || '')) throw new Error(`target.${key} 未配置`);
  }
  const ids = ['task', 'project', 'owner', 'priority', 'deadline'].map(key => config.fields?.[key]);
  if (ids.some(id => !/^fld[\w]+$/.test(id || '')) || new Set(ids).size !== ids.length) throw new Error('需要五个不同的真实字段 ID');
  for (const key of ['high', 'normal']) {
    if (typeof config.priorities?.[key] !== 'string' || !config.priorities[key].trim()) throw new Error(`priorities.${key} 未配置`);
  }
  if (!config.owners || typeof config.owners !== 'object' || Array.isArray(config.owners)) throw new Error('owners 配置错误');
  for (const [name, owner] of Object.entries(config.owners)) {
    if (!name.trim() || owner.verified !== true || !/^ou_[\w]+$/.test(owner.open_id || '')) throw new Error('owners 只能包含人工核实的同应用姓名和 open_id');
  }
  for (const [key, fallback, max] of [
    ['max_transcript_chars', 20000, 50000], ['max_tasks', 30, 100],
    ['max_file_bytes', 2097152, 10485760], ['max_file_transcript_chars', 200000, 500000],
    ['max_pending_messages', 100, 1000], ['preview_ttl_hours', 24, 168],
  ]) {
    config[key] ??= fallback;
    if (!Number.isInteger(config[key]) || config[key] < 1 || config[key] > max) throw new Error(`${key} 超出支持范围`);
  }
  return { ...config, appId: env.LARK_APP_ID, appSecret: env.LARK_APP_SECRET,
    tenantKey: env.LARK_TENANT_KEY, apiKey: env.OPENAI_API_KEY, model: env.OPENAI_MODEL,
    dataDir: resolve(env.LARK_DATA_DIR || 'data') };
}
