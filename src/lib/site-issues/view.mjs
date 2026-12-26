const logo = '<img src="/brand/nexbody-logo-white.svg" width="136" height="23" alt="NEXBODY">';

function loginView() {
  return `<main class="login">
    <section aria-labelledby="title">
      <div class="masthead">${logo}<span>网站运维</span></div>
      <div class="login-body">
        <h1 id="title">登录网站问题通知</h1>
        <p>请使用问题通知专用密钥。官网后台、CRM 和拓客账号无法用于此处。</p>
        <form id="login" method="post">
          <label for="access-key">访问密钥</label>
          <input id="access-key" type="password" autocomplete="current-password" spellcheck="false" required maxlength="256" placeholder="输入专用密钥">
          <button class="primary" disabled>安全连接</button>
          <p id="error" role="alert"></p>
        </form>
      </div>
    </section>
  </main>`;
}

function reportView(session) {
  const canSend = session.canSend === true;
  const role = session.role === 'dot' ? 'Dot' : '运维人员';
  return `<header class="masthead">
    <div class="wrap">
      ${logo}<span class="area">网站运维</span>
      <span class="role">${role} · ${canSend ? '可发送' : '仅检查'}</span>
      <button id="logout" type="button" disabled>退出</button>
    </div>
  </header>
  <main class="wrap">
    <h1>网站问题通知</h1>
    <p class="intro">每次提交一个问题。请勿填写密码、密钥或客户隐私信息。</p>
    <form id="report" method="post" data-permission="${canSend ? 'send' : 'check'}" autocomplete="off">
      <fieldset>
        <legend>问题详情</legend>
        <label for="description">问题描述</label>
        <textarea id="description" name="description" rows="3" maxlength="2000" required placeholder="说明遇到的现象、复现步骤及影响"></textarea>
        <label for="pageUrl">页面链接</label>
        <input id="pageUrl" name="pageUrl" required type="url" maxlength="500" spellcheck="false" aria-describedby="page-hint" placeholder="https://nexbodyfit.com/contact">
        <small id="page-hint">仅填写官网 HTTPS 地址，去掉问号和井号及其后面的内容。</small>
        <label for="commits">GitHub 提交记录</label>
        <textarea id="commits" name="commits" rows="2" maxlength="3000" required spellcheck="false" aria-describedby="commit-hint" placeholder="提交链接或 7–40 位提交编号，可在空格后加上标题"></textarea>
        <small id="commit-hint">官网仓库 CodeMan2834/nextbody-independentstation，每行一条，最多 10 条。</small>
        <label for="suggestion">修复建议</label>
        <textarea id="suggestion" name="suggestion" rows="3" maxlength="3000" required placeholder="建议如何修复，以及修复后如何验证"></textarea>
      </fieldset>
      <section class="delivery" aria-label="邮件通知">
        <h2>通知设置</h2>
        <dl class="addresses">
          <dt>发件人</dt><dd><!--email_off-->info@nexbodyfit.com<!--/email_off--></dd>
          <dt>固定收件人</dt><dd><!--email_off-->lynn@nexbodyfit.com<!--/email_off--></dd>
        </dl>
        <div id="result" role="status" aria-live="polite" aria-atomic="true" data-tone="neutral">
          <strong id="state">等待检查</strong>
          <p id="message">系统按页面路径和问题描述去重。仅检查不会发送邮件。</p>
          <small id="reference"></small>
        </div>
        <div class="actions">
          <button id="check" class="primary" type="submit" disabled>仅检查</button>
          <button id="send" type="button" disabled>发送通知</button>
        </div>
        <p class="footnote">${canSend ? '检查通过后请在 10 分钟内确认发送。修改内容后需重新检查。' : '当前密钥仅允许检查，无法发送邮件。'}</p>
        <a href="/admin/site-issues" id="reconnect" hidden>重新登录</a>
      </section>
    </form>
    ${canSend ? `<dialog id="confirm" aria-labelledby="confirm-title" aria-describedby="confirm-text">
      <h2 id="confirm-title">确认发送通知？</h2>
      <p id="confirm-text">将本次检查的问题详情发送给 <strong><!--email_off-->lynn@nexbodyfit.com<!--/email_off--></strong>。邮件发送后无法撤回。</p>
      <div class="actions">
        <button type="button" id="cancel" autofocus>取消</button>
        <button type="button" id="confirm-send" class="primary">确认发送</button>
      </div>
    </dialog>` : ''}
  </main>`;
}

export function renderIssuePage(session) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="robots" content="noindex,nofollow">
  <meta name="referrer" content="no-referrer">
  <title>网站问题通知 · NEXBODY</title>
  <link rel="stylesheet" href="/admin/site-issues.css">
  <script defer src="/admin/site-issues.js"></script>
</head>
<body>
  <noscript>请启用 JavaScript 后重新加载页面。</noscript>
  ${session ? reportView(session) : loginView()}
</body>
</html>`;
}
