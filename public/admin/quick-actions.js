/* Navigate through the collection list so Decap loads a fresh entry editor. */
(() => {
  const dialog = document.getElementById('quick-actions');
  const status = document.getElementById('quick-status');
  const cmsRoot = () => document.getElementById('nc-root') || document.getElementById('cms');
  const routes = {
    carousel: ['homepage', 'homepage-experience', ['hero', 'media']],
    x60: ['products', 'products', ['products'], / · nexbody-x60$/],
    f20: ['products', 'products', ['products'], / · f20-foot-scanner$/],
    onescan: ['products', 'products', ['products'], / · onescan-gait-analysis$/],
    solutions: ['editorial', 'editorial', ['solutions']],
    'solution-type': ['settings', 'site-settings', ['typography', 'modules', 'solutionsCatalog', 'headingScale']],
    blog: ['posts', null, []],
    distributors: ['pages', 'distributors', ['title']],
    social: ['settings', 'site-settings', ['socialLinks']],
    logo: ['settings', 'site-settings', ['branding']],
  };
  const expand = 'button[data-testid="expand-button"][aria-label="Expand"]';
  let current;
  let clearStatus;

  function announce(message, timeout) {
    clearTimeout(clearStatus);
    status.textContent = message;
    status.hidden = !message;
    if (timeout) clearStatus = setTimeout(() => announce(''), timeout);
  }

  // Decap builds control IDs from schema field names and a per-editor counter.
  function visibleField(scope, name) {
    return [...scope.querySelectorAll('label[for^="' + name + '-field-"]')]
      .find(label => label.getClientRects().length && document.getElementById(label.htmlFor));
  }

  function waitFor(find, signal) {
    return new Promise(resolve => {
      const clock = setInterval(check, 80);
      const timeout = setTimeout(() => finish(null), 30000);
      function finish(result) {
        clearInterval(clock);
        clearTimeout(timeout);
        signal.removeEventListener('abort', cancel);
        resolve(result);
      }
      const cancel = () => finish(null);
      function check() {
        if (signal.aborted) return cancel();
        const result = find();
        if (result) finish(result);
      }
      signal.addEventListener('abort', cancel, {once: true});
      check();
    });
  }

  async function go([collection, entry, fields, item], signal) {
    const list = '#/collections/' + collection;
    if (!entry) {
      if (location.hash !== list) location.hash = list;
      return !!await waitFor(() => location.hash === list && cmsRoot().querySelector('a[href^="' + list + '/entries/"]'), signal);
    }
    const target = list + '/entries/' + entry;
    if (location.hash !== target) {
      if (location.hash !== list) location.hash = list;
      const link = await waitFor(() =>
        location.hash === list && cmsRoot().querySelector('a[href="' + target + '"]'), signal);
      if (!link || signal.aborted) return false;
      link.click();
    }

    let scope = cmsRoot();
    let label;
    for (const name of fields) {
      label = await waitFor(() => location.hash === target && visibleField(scope, name), signal);
      if (!label || signal.aborted) return false;
      const control = document.getElementById(label.htmlFor);
      // Lists keep their item summaries visible, so only expand object groups here.
      if (label.parentElement.parentElement.getAttribute('aria-label') === 'object field') {
        control.querySelector(expand)?.click();
      }
      scope = control;
    }

    let focus = scope.matches('input, select, textarea') ? scope : null;
    let anchor = label;
    if (item) {
      const summary = await waitFor(() => [...scope.querySelectorAll('[class*="-NestedObjectLabel"]')]
        .find(row => item.test(row.textContent)), signal);
      if (!summary || signal.aborted) return false;
      const row = summary.parentElement;
      if (!visibleField(row, 'name')) {
        summary.previousElementSibling?.querySelector('button')?.click();
      }
      const nameLabel = await waitFor(() => visibleField(row, 'name'), signal);
      if (!nameLabel) return false;
      focus = document.getElementById(nameLabel.htmlFor);
      anchor = summary;
    }
    if (signal.aborted) return false;
    anchor.scrollIntoView({block: 'start'});
    if (!focus) anchor.tabIndex = -1;
    (focus || anchor).focus({preventScroll: true});
    return true;
  }

  document.getElementById('quick-open').addEventListener('click', () => dialog.showModal());
  dialog.addEventListener('click', async event => {
    const action = event.target.closest('[data-quick]');
    if (!action) return;
    current?.abort();
    const route = routes[action.dataset.quick];
    const entryHash = route[1] ? '#/collections/' + route[0] + '/entries/' + route[1] : '#/collections/' + route[0];
    if (location.hash !== entryHash && cmsRoot().querySelector('[class*="-BackStatusChanged"]')) {
      dialog.close();
      announce('当前内容有未保存的修改。请先保存，或用编辑器左上角的返回按钮离开。', 6500);
      return;
    }
    current = new AbortController();
    const {signal} = current;
    dialog.close();
    announce('正在打开编辑区…');
    const succeeded = await go(route, signal);
    if (signal.aborted) return;
    announce(succeeded ? '' : '如后台还在加载或有未保存内容，请先完成登录、保存或放弃修改，再试一次。', 6500);
  });
})();
