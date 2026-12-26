(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const endpoint = '/admin/site-issues';
  const reload = () => location.replace(endpoint);
  window.addEventListener('pageshow', event => { if (event.persisted) reload(); });

  async function post(body, key) {
    const headers = { 'Content-Type': 'application/json', Accept: 'application/json' };
    if (key) headers.Authorization = 'Bearer ' + key;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    try {
      const response = await fetch(endpoint, {
        method: 'POST', body: JSON.stringify(body), headers,
        signal: controller.signal, credentials: 'same-origin', redirect: 'error', cache: 'no-store',
      });
      if (response.status === 401) return { expired: true };
      const result = await response.json();
      if (!response.ok) {
        return { ok: false, message: result.message || '服务暂时不可用，请稍后再试。' };
      }
      return result;
    } finally {
      clearTimeout(timer);
    }
  }

  const login = byId('login');
  if (login) {
    const key = byId('access-key');
    const submit = login.querySelector('button');
    submit.disabled = false;
    login.addEventListener('submit', async event => {
      event.preventDefault();
      if (submit.disabled || !key.value.trim()) return;
      byId('error').textContent = '';
      submit.disabled = key.disabled = true;
      submit.textContent = '正在连接…';
      const pending = post({ action: 'login' }, key.value.trim());
      key.value = '';
      try {
        const result = await pending;
        if (result.ok) return reload();
        byId('error').textContent = result.expired ? '密钥无效或已失效，请核对后重试。' : '登录失败，请确认访问权限或稍后再试。';
      } catch {
        byId('error').textContent = '连接失败，请检查网络后重试。';
      }
      submit.disabled = key.disabled = false;
      submit.textContent = '安全连接';
      key.focus();
    });
    return;
  }

  const form = byId('report');
  const check = byId('check');
  const send = byId('send');
  const logout = byId('logout');
  const dialog = byId('confirm');
  const labels = {
    ready: ['检查通过', 'good'],
    duplicate: ['已通知，跳过重复问题', 'neutral'],
    pending: ['正在处理，请勿重复发送', 'warn'],
    uncertain: ['发信结果待核实', 'warn'],
    failed: ['通知失败', 'bad'],
    unconfigured: ['通知服务尚未配置', 'warn'],
    limited: ['已达到发送限制', 'warn'],
    accepted: ['邮件服务已受理', 'good'],
  };
  let ticket;
  let busy = false;
  let expired = false;

  function result(title, message, tone = 'neutral', reference = '') {
    byId('result').dataset.tone = tone;
    byId('state').textContent = title;
    byId('message').textContent = message;
    byId('reference').textContent = reference;
  }

  function update() {
    form.querySelector('fieldset').disabled = busy || expired;
    logout.disabled = check.disabled = busy || expired;
    send.disabled = busy || expired || !ticket;
    check.classList.toggle('primary', !ticket);
    send.classList.toggle('primary', Boolean(ticket));
  }

  function invalidate() {
    ticket = undefined;
    dialog?.close();
    if (!busy && !expired && byId('state').textContent !== '等待检查') {
      result('内容已修改', '请重新检查。检查不会发送邮件。');
    }
    update();
  }

  function fields() {
    return Object.fromEntries(new FormData(form));
  }

  async function submit(action) {
    if (busy || expired || !form.reportValidity()) return;
    const sending = action === 'send';
    const data = fields();
    const snapshot = JSON.stringify(data);
    if (sending && (!ticket || ticket.snapshot !== snapshot)) return invalidate();
    const payload = { action, ...data };
    if (sending) payload.confirmation = ticket.confirmation;
    ticket = undefined;
    busy = true;
    update();
    result(sending ? '正在发送…' : '正在检查…', sending ? '请等待邮件服务返回结果。' : '正在核对格式和重复记录。');
    try {
      const info = await post(payload);
      if (info.expired) {
        expired = true;
        byId('reconnect').hidden = false;
        return result('登录已失效', '请重新登录后再检查。', 'warn');
      }
      if (!Object.hasOwn(labels, info.status)) {
        return result(sending ? '发送未完成' : '检查未通过', info.message || '请核对状态后重试。', 'bad');
      }
      if (!sending && info.ok === true && form.dataset.permission === 'send' && info.status === 'ready'
        && info.canSend === true && typeof info.confirmation === 'string' && info.confirmation) {
        ticket = { snapshot, confirmation: info.confirmation };
      }
      const [title, tone] = labels[info.status];
      const reference = [];
      if (info.issueId) reference.push('问题编号 ' + info.issueId.slice(0, 12));
      const time = Date.parse(info.notifiedAt);
      if (Number.isFinite(time)) {
        reference.push('北京时间 ' + new Date(time).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false }));
      }
      result(title, info.status === 'accepted' ? '请核对收件箱。邮件服务受理后仍可能退信。' : info.message, tone, reference.join(' · '));
    } catch {
      if (sending) result('发信结果待核实', '连接中断，请先检查通知记录和收件箱，避免重复发送。', 'warn');
      else result('检查失败', '请检查网络后重试。没有发送邮件。', 'bad');
    } finally {
      busy = false;
      update();
      if (!expired && snapshot !== JSON.stringify(fields())) invalidate();
    }
  }

  form.addEventListener('submit', event => { event.preventDefault(); submit('check'); });
  form.addEventListener('input', invalidate);
  form.addEventListener('change', invalidate);
  if (dialog) {
    send.addEventListener('click', () => {
      if (ticket && ticket.snapshot === JSON.stringify(fields())) dialog.showModal();
      else invalidate();
    });
    byId('cancel').addEventListener('click', () => dialog.close());
    byId('confirm-send').addEventListener('click', () => {
      if (!dialog.open) return;
      dialog.close();
      submit('send');
    });
  }
  logout.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    ticket = undefined;
    update();
    try {
      const response = await post({ action: 'logout' });
      if (response.ok || response.expired) return reload();
    } catch { /* Keep logout available on network failure. */ }
    busy = false;
    update();
    result('退出失败', '请检查网络，然后重试退出。', 'bad');
  });
  update();
})();
