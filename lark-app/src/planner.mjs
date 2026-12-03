export const textValue = value => typeof value === 'string' ? value
  : Array.isArray(value) ? value.map(v => v.text || '').join('') : '';
export const normalize = value => textValue(value).normalize('NFKC').replace(/\s+/gu, '').toLowerCase();

export function validateFields(items, config) {
  const result = {};
  const types = { task: [1], project: [3, 4], owner: [11], priority: [3, 4], deadline: [5] };
  for (const [key, accepted] of Object.entries(types)) {
    const field = items.find(f => f.field_id === config.fields[key]);
    if (!field || !accepted.includes(field.type)) throw new Error(`FIELD_TYPE_${key}`);
    result[key] = field;
  }
  return result;
}

export function validISODate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00+08:00`);
  return Number.isFinite(+date) && new Date(+date + 8 * 3600000).toISOString().slice(0, 10) === value;
}

export function deadlineValue(raw, meetingDate) {
  if (!raw) return null;
  if (validISODate(raw)) return Date.parse(`${raw}T00:00:00+08:00`);
  const offsets = { '今天': 0, '明天': 1, '后天': 2, '今日': 0, '明日': 1, '後天': 2 };
  if (validISODate(meetingDate) && Object.hasOwn(offsets, raw)) {
    return Date.parse(`${meetingDate}T00:00:00+08:00`) + offsets[raw] * 86400000;
  }
  return null;
}

const options = field => (field.property?.options || []).map(option => option.name);
const labelValue = (field, label) => field.type === 4 ? [label] : label;

export function makePlan(tasks, transcript, meetingDate, fields, existing, config, reviews = {}) {
  if (!Array.isArray(tasks) || tasks.length > config.max_tasks) throw new Error('INVALID_MODEL_TASKS');
  const ready = [], blocked = [], skipped = [], excluded = [];
  const existingIds = new Set(existing.map(r => r.record_id));
  const titles = new Set(existing.map(r => normalize(r.fields?.[fields.task.field_name])));
  tasks.forEach((task, index) => {
    const review = reviews[index + 1];
    if (review?.decision === 'exclude') {
      excluded.push({ index: index + 1, task: task?.task || '', reason: '提交人已确认不导入', review });
      return;
    }
    if (review?.decision === 'import') task = { ...task, decision_status: 'action' };
    const skip = reason => skipped.push({ index: index + 1, task: task.task, reason,
      ...(review?.decision === 'skip' ? { review } : {}) });
    const fail = reason => blocked.push({ index: index + 1, task: typeof task?.task === 'string' ? task.task.slice(0, 500) : '', reason });
    if (!task || typeof task.task !== 'string' || !task.task.trim() || task.task.length > 500) return fail('任务标题无效');
    if (typeof task.evidence !== 'string' || !task.evidence.trim() || task.evidence.length > 2000 || !transcript.includes(task.evidence)) return fail('缺少可核对的逐字原文证据，或引用超过 2000 字符');
    if (task.decision_status !== 'action') return fail('仍是建议或未确定行动');
    if (task.duplicate_of) {
      if (!existingIds.has(task.duplicate_of)) return fail('相似任务记录 ID 无法核实');
      return skip(`模型建议与 ${task.duplicate_of} 语义重复，保守跳过；需人工核对`);
    }
    const title = normalize(task.task);
    if (titles.has(title)) return skip('已有同名任务或本批重复');
    if (!Array.isArray(task.owners) || !task.owners.length || task.owners.some(name => !config.owners[name]?.verified || !task.evidence.includes(name))) {
      return fail('负责人未在该任务原文证据中明确出现或未配置同应用账号');
    }
    const owners = [...new Set(task.owners.map(name => config.owners[name].open_id))];
    if (fields.owner.property?.multiple === false && owners.length > 1) return fail('人员字段不支持多人');
    if (!options(fields.project).includes(task.project)) return fail('项目不属于现有选项');
    const priority = config.priorities[task.priority];
    if (!priority || !options(fields.priority).includes(priority)) return fail('优先级未映射到现有选项');
    const values = {
      [fields.task.field_name]: task.task.trim(), [fields.project.field_name]: labelValue(fields.project, task.project),
      [fields.owner.field_name]: owners.map(id => ({ id })), [fields.priority.field_name]: labelValue(fields.priority, priority),
    };
    if (task.deadline_raw != null && task.deadline_raw !== '') {
      if (typeof task.deadline_raw !== 'string' || !task.evidence.includes(task.deadline_raw)) return fail('截止日没有原文证据');
      const deadline = deadlineValue(task.deadline_raw, meetingDate);
      if (deadline === null) return fail('截止日期有歧义，需要明确日期后重新提取');
      values[fields.deadline.field_name] = deadline;
    }
    titles.add(title);
    ready.push({ index: index + 1, ...(review?.decision === 'import' ? { review } : {}), task: task.task.trim(), owners: task.owners, project: task.project, priority,
      deadline: values[fields.deadline.field_name] ?? null, evidence: task.evidence, fields: values });
  });
  return { ready, blocked, skipped, excluded };
}

export function equalField(value, expected, field) {
  if (field.type === 1) return textValue(value).trim() === expected.trim();
  if (field.type === 11) return JSON.stringify((value || []).map(v => v.id).sort()) === JSON.stringify(expected.map(v => v.id).sort());
  if (field.type === 4) return JSON.stringify([...(value || [])].sort()) === JSON.stringify([...expected].sort());
  return value === expected;
}

export function verifiedRecords(records, submitted, fields) {
  if (!Array.isArray(records) || records.length !== submitted.length) return false;
  return records.every((record, i) => Object.entries(submitted[i].fields).every(([name, expected]) => {
    const field = Object.values(fields).find(f => f.field_name === name);
    return field && equalField(record.fields?.[name], expected, field);
  }));
}
