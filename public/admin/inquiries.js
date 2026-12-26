(() => {
  const byId = id => document.getElementById(id);
  const sources = document.querySelectorAll('[data-source]');
  const labels = { contact: '联系页', distributors: '经销商申请页' };
  const notifications = { accepted: '已受理', pending: '待确认', failed: '通知失败' };
  const date = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  });
  let source = '';
  let page = 1;
  let request;

  function element(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }

  function row(item) {
    const tr = document.createElement('tr');
    const company = tr.insertCell();
    company.append(element('strong', item.company), element('small', item.country));
    for (const [label, value] of [['咨询类型', item.inquiryType], ['客户类型', item.businessType], ['来源', labels[item.source]]]) {
      const cell = tr.insertCell();
      cell.dataset.label = label;
      cell.textContent = value;
    }
    tr.lastElementChild.append(element('small', item.productInterest || '未指定产品'));

    const state = element('span', notifications[item.notification] || '待核实');
    state.className = 'state ' + item.notification;
    tr.insertCell().append(state);
    const submitted = tr.insertCell();
    submitted.dataset.label = '北京时间';
    const time = element('time', date.format(new Date(item.createdAt)));
    time.dateTime = item.createdAt;
    const reference = document.createElement('small');
    reference.append(element('code', item.id.slice(0, 10).toUpperCase()));
    submitted.append(time, reference);
    return tr;
  }

  function notice(title, hint = '', login = false) {
    byId('status').textContent = title;
    byId('hint').textContent = hint;
    byId('login').hidden = !login;
    byId('notice').classList.remove('visually-hidden');
  }

  function clearResults() {
    byId('records').hidden = true;
    byId('rows').replaceChildren();
    byId('pagination').hidden = true;
    byId('guide').hidden = true;
    byId('count').textContent = '';
  }

  async function load(target = 1, paging = false) {
    request?.abort();
    const controller = new AbortController();
    request = controller;
    const { signal } = controller;
    const params = new URLSearchParams({ page: String(target) });
    if (source) params.set('source', source);
    const timer = setTimeout(() => controller.abort(), 20000);
    byId('refresh').disabled = true;
    clearResults();
    notice('正在读取询盘…');
    try {
      const response = await fetch('/api/admin/inquiries?' + params, {
        cache: 'no-store', credentials: 'same-origin', signal,
      });
      if (signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        byId('tools').hidden = true;
        notice('登录后查看网站询盘', '请使用有官网仓库写入权限的 GitHub 账号登录。', true);
        return;
      }
      if (!response.ok) throw new Error('unavailable');
      const data = await response.json();
      if (signal.aborted) return;
      if (!data.items.length && data.total && target > 1) return load();
      page = data.page;
      const pages = Math.ceil(data.total / data.pageSize);
      byId('tools').hidden = false;
      byId('count').textContent = '共 ' + data.total + ' 条';
      if (!data.items.length) {
        notice(source ? labels[source] + '暂无询盘' : '暂无询盘', source ? '选择「全部来源」查看其他页面的提交。' : '客户在联系页或经销商申请页提交表单后，记录会显示在这里。');
        return;
      }
      byId('rows').replaceChildren(...data.items.map(row));
      byId('records').hidden = false;
      byId('guide').hidden = false;
      byId('page').textContent = '第 ' + page + ' / ' + pages + ' 页';
      byId('previous').disabled = page <= 1;
      byId('next').disabled = page >= pages;
      byId('pagination').hidden = pages <= 1;
      byId('notice').classList.add('visually-hidden');
      byId('status').textContent = (labels[source] || '全部来源') + '共 ' + data.total + ' 条，第 ' + page + ' 页。';
      if (paging) {
        byId('records').focus({ preventScroll: true });
        byId('tools').scrollIntoView({ block: 'start' });
      }
    } catch {
      if (controller !== request) return;
      clearResults();
      notice('暂时无法读取询盘', '请点击「刷新」重试。如仍无法加载，请联系管理员检查数据库连接。');
    } finally {
      clearTimeout(timer);
      if (controller === request) byId('refresh').disabled = false;
    }
  }

  for (const button of sources) {
    button.addEventListener('click', () => {
      source = button.dataset.source;
      for (const option of sources) option.setAttribute('aria-pressed', String(option === button));
      load();
    });
  }
  byId('refresh').addEventListener('click', () => load());
  byId('previous').addEventListener('click', () => load(page - 1, true));
  byId('next').addEventListener('click', () => load(page + 1, true));
  window.addEventListener('pagehide', () => {
    request?.abort();
    request = null;
    clearResults();
    notice('正在读取询盘…');
  });
  window.addEventListener('pageshow', event => { if (event.persisted) load(); });
  load();
})();
