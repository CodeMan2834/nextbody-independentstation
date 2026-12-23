import { defaults, evaluateCycle, cooldownUntil } from './cycle.mjs';

export const ranges = { limit: [2, 10], gap: [1, 15], wait: [1, 30], grace: [1, 15], cooldown: [1, 180] };
export function validateRules(input) {
  const result = {};
  for (const [key, [lo, hi]] of Object.entries(ranges)) {
    const value = input?.[key];
    if (!Number.isInteger(value) || value < lo || value > hi) fail('请按范围输入整数。');
    result[key] = value;
  }
  return result;
}
function fail(message, status = 400) {
  throw Object.assign(new Error(message), { publicMessage: message, status });
}
export function releaseBlock(c, data) {
  if (c.status === '已停联' || c.stopReason) return '停联客户不能回收。';
  if (c.pool?.state === 'public' || !c.owner) return '仅可回收已分配客户。';
  if (c.mailHold) return c.mailHold;
  if (c.status === '待我方回复') return '先处理客户来信，再决定是否回收。';
  if (data.deals.some((d) => d.customerId === c.id && d.stage !== '已失单'))
    return '存在在谈或已赢商机，不能回收。';
  if (data.meetings.some((m) => m.customerId === c.id && ['已确认', '邀约中'].includes(m.status)))
    return '请先处理已约或邀约中的会议。';
  if (data.tasks?.some((t) => t.customerId === c.id && !t.done)) return '请先处理未完成的任务。';
  return '';
}
export function publicStatus(c, now = Date.now()) {
  if (c.status === '已停联' || c.stopReason) return '已停联';
  if (c.mailHold) return '待核实';
  if (
    c.history.some(
      (h) =>
        ['收到回信', '历史回信', '客户回复'].includes(h.kind) &&
        Date.parse(h.at) > Date.parse(c.pool.releasedAt),
    ) ||
    c.mailEvents?.some((h) => h.kind === 'reply' && Date.parse(h.at) > Date.parse(c.pool.releasedAt))
  )
    return '客户来信';
  return Date.parse(c.pool.availableAt) <= now ? '可分配' : '冷却中';
}
export function canRecycle(c, data, now = Date.now()) {
  return !releaseBlock(c, data) && evaluateCycle(c, data, data.rules || defaults, now).stage === 'auto';
}
export function transition(data, op, actor, admin, now = Date.now(), automatic = false) {
  if (op.type === 'rules') {
    if (!admin) fail('仅主管可修改规则。', 403);
    return { ...data, rules: validateRules(op.value) };
  }
  const c = data.customers.find((x) => x.id === op.id);
  if (!c || (!admin && c.owner !== actor)) fail('无权查看或操作此客户。', 403);
  const at = new Date(now).toISOString();
  const result = { ...c, initialOwner: c.initialOwner || c.owner, next: '', due: '' };
  const rules = data.rules || defaults;
  let entry;
  if (op.type === 'release') {
    const block = releaseBlock(c, data);
    if (block) fail(block);
    const reason = typeof op.value === 'string' ? op.value.trim() : '';
    if (!reason || reason.length > 300) fail('请填写回收原因，最多 300 字。');
    const cycle = evaluateCycle(c, data, rules, now);
    if (automatic && !canRecycle(c, data, now)) fail('未达到回收条件。');
    result.pool = {
      state: 'public',
      priorOwner: c.owner,
      releasedAt: at,
      reason,
      times: (c.pool?.times || 0) + 1,
      availableAt: cooldownUntil(c.country, at, rules.cooldown),
    };
    result.owner = '';
    entry = {
      at,
      kind: '转入公海',
      text: [c.owner, reason, '本轮计入 ' + cycle.count + ' 封', actor].join(' · '),
    };
  } else if (op.type === 'assignPool') {
    if (!admin) fail('仅主管可分配公海客户。', 403);
    if (c.pool?.state !== 'public' || !['可分配', '客户来信'].includes(publicStatus(c, now)))
      fail('当前不满足分配条件。');
    if (
      !data.members?.some((m) => m.active && m.role !== 'operations' && m.name === op.value) ||
      c.pool.priorOwner === op.value
    )
      fail('请选择与原负责人不同的在职成员。');
    result.owner = op.value;
    result.pool = { ...c.pool, state: 'assigned', assignedAt: at };
    result.status = publicStatus(c, now) === '客户来信' ? '待我方回复' : '待首次联系';
    result.due = new Date(now).toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
    result.next = result.status === '待我方回复' ? '处理公海期间来信' : '查阅历史记录，确认跟进方式';
    entry = {
      at,
      kind: '公海分配',
      text: [result.owner, '原负责人 ' + c.pool.priorOwner, actor].join(' · '),
    };
  } else fail('未识别的操作。');
  result.history = [entry, ...c.history];
  return { ...data, customers: data.customers.map((x) => (x === c ? result : x)) };
}
