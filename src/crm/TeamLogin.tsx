import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  ArrowRight,
  ArrowUpRight,
  CalendarClock,
  CircleAlert,
  Inbox,
  KeyRound,
  Mail,
  UsersRound,
} from 'lucide-react';
import './team-login.css';

const wait = 60;
const lifetime = 10 * 60;

// Keep the login address and code out of URLs, storage and server error messages.
function safeError(error: unknown, fallback = '') {
  if (
    typeof error !== 'string' ||
    !error.trim() ||
    error.length > 150 ||
    /<|https?:|bearer\s|[\w-]{32}/i.test(error)
  )
    return fallback;
  return error.replace(/[^\s@]+@[^\s@]+/g, '该邮箱').replace(/\d{8,}/g, '········');
}

export default function TeamLogin({ initialError }: { initialError?: string }) {
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [sentTo, setSentTo] = useState('');
  const [pending, setPending] = useState<'request' | 'verify' | null>(null);
  const [error, setError] = useState(() => safeError(initialError));
  const [sentAt, setSentAt] = useState(0);
  const [age, setAge] = useState(0);
  const [lastAddress, setLastAddress] = useState('');
  const [resent, setResent] = useState(false);
  const lock = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  const address = email.trim().toLowerCase();
  const verifying = !!sentTo;
  const expired = verifying && age >= lifetime;
  const countdown = sentAt && address === lastAddress ? Math.max(0, wait - age) : 0;
  const busy = pending !== null;

  useEffect(() => {
    if (!sentAt) return;
    const timer = window.setInterval(() => {
      const elapsed = Math.floor((Date.now() - sentAt) / 1000);
      setAge(elapsed);
      if (elapsed >= lifetime) window.clearInterval(timer);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [sentAt]);

  async function send(action: 'request' | 'verify') {
    if (lock.current || (action === 'request' && countdown)) return;
    if (action === 'verify' && (!/^\d{8}$/.test(code) || expired)) {
      setError(expired ? '验证码已过期，请重新获取。' : '请输入 8 位数字验证码。');
      return;
    }
    lock.current = true;
    setPending(action);
    setError('');
    setResent(false);
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 25000);
    try {
      const response = await fetch('/api/crm/login', {
        method: 'POST',
        mode: 'same-origin',
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        referrerPolicy: 'same-origin',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          action === 'request' ? { action, email: address } : { action, email: sentTo, code },
        ),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || result?.ok !== true) {
        setError(safeError(result?.error, '暂时无法完成登录，请稍后再试。'));
        if (action === 'verify') {
          setCode('');
          field.current?.focus();
        }
        return;
      }
      if (action === 'verify') {
        setCode('');
        location.reload();
        return;
      }
      setCode('');
      setSentTo(address);
      setLastAddress(address);
      setAge(0);
      setSentAt(Date.now());
      setResent(verifying);
    } catch {
      setError('连接超时或网络不可用，请稍后重试。');
    } finally {
      window.clearTimeout(timer);
      setPending(null);
      lock.current = false;
    }
  }
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(verifying ? 'verify' : 'request');
  }

  return (
    <main className="team-login">
      <aside className="tl-brand">
        <div className="tl-logo">
          <svg width="30" height="27" viewBox="0 0 32 28" aria-hidden="true">
            <path d="M0 26 7 2H14L7 26Z" fill="currentColor" />
            <path d="M7 2H15L25 26H17Z" fill="#a9a1ff" />
            <path d="M17 26 24 2H32L25 26Z" fill="#eeeaff" />
          </svg>
          NEXBODY <span>CRM</span>
        </div>
        <div className="tl-story">
          <h2>
            从询盘到商机，
            <br />
            一起跟进每一步。
          </h2>
          <p>查看客户来信，安排下次会面，记录每次跟进的结果。</p>
          <div className="tl-flow" aria-hidden="true">
            <svg viewBox="0 0 400 96" preserveAspectRatio="none">
              <path
                d="M0 48H400M0 10H400M0 86H400"
                stroke="currentColor"
                strokeDasharray="2 7"
                opacity=".4"
              />
              <path
                d="M0 10C90 10 86 48 155 48H245C314 48 310 10 400 10"
                fill="none"
                stroke="#a899ff"
                strokeWidth="2"
              />
              <path
                d="M0 86C90 86 86 48 155 48H245C314 48 310 86 400 86"
                fill="none"
                stroke="#7ad9d4"
                strokeWidth="2"
              />
            </svg>
            <Inbox size={24} />
            <UsersRound size={26} />
            <CalendarClock size={24} />
          </div>
        </div>
        <small>NEXBODY　/　销售团队工作空间</small>
      </aside>
      <section className="tl-access" aria-labelledby="tl-title">
        <div className="tl-panel">
          <div className="tl-eyebrow">NEXBODY CRM</div>
          <h1 id="tl-title">{verifying ? '验证企业邮箱' : '登录团队空间'}</h1>
          <p className="tl-intro" role="status">
            {verifying ? (
              <>
                请查看{' '}
                <strong>
                  {sentTo.slice(0, 1)}***@{sentTo.split('@')[1]}
                </strong>{' '}
                的收件箱。{resent ? '请使用最新验证码。' : '验证码 10 分钟内有效。'}
              </>
            ) : (
              '请使用主管已登记的企业邮箱登录。'
            )}
          </p>
          <form onSubmit={submit} method="post" aria-busy={busy}>
            <div className="tl-label">
              <label htmlFor="tl-field">{verifying ? '8 位验证码' : '企业邮箱'}</label>
              {verifying && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setSentTo('');
                    setError('');
                    setCode('');
                    setResent(false);
                  }}
                >
                  更换邮箱
                </button>
              )}
            </div>
            <div className="tl-field">
              {verifying ? <KeyRound size={19} /> : <Mail size={19} />}
              {verifying ? (
                <input
                  ref={field}
                  key={sentAt}
                  type="password"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  required
                  id="tl-field"
                  placeholder="输入邮件中的验证码"
                  value={code}
                  readOnly={busy || expired}
                  aria-invalid={!!error}
                  aria-describedby="tl-note"
                  onChange={(e) => {
                    setError('');
                    setCode(e.target.value.normalize('NFKC').replace(/\D/g, '').slice(0, 8));
                  }}
                />
              ) : (
                <input
                  key="email"
                  id="tl-field"
                  type="email"
                  autoComplete="email"
                  inputMode="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  required
                  maxLength={120}
                  readOnly={busy}
                  placeholder="name@nexbodyfit.com"
                  value={email}
                  aria-describedby="tl-note"
                  onChange={(e) => {
                    setError('');
                    setEmail(e.target.value);
                  }}
                />
              )}
            </div>
            <div id="tl-note">
              {(error || expired) && (
                <p className="tl-error" role="alert">
                  <CircleAlert size={16} />
                  {expired ? '验证码已过期，请重新获取。' : error}
                </p>
              )}
            </div>
            <button
              type="submit"
              className="btn primary tl-submit"
              disabled={busy || expired || (!verifying && !!countdown)}
            >
              {verifying
                ? pending === 'verify'
                  ? '正在验证…'
                  : '验证并登录'
                : pending
                  ? '正在发送…'
                  : countdown
                    ? countdown + ' 秒后可重新发送'
                    : '获取验证码'}
              {!busy && <ArrowRight size={17} />}
            </button>
            {verifying && (
              <div className="tl-resend">
                <span>未收到邮件？请检查垃圾邮件。</span>
                <button type="button" disabled={busy || !!countdown} onClick={() => void send('request')}>
                  {pending === 'request'
                    ? '正在发送…'
                    : countdown
                      ? '重新发送（' + countdown + ' 秒）'
                      : '重新发送'}
                </button>
              </div>
            )}
          </form>
          <footer>
            <a href="/admin/crm.html">
              使用演示数据体验 <ArrowUpRight size={15} />
            </a>
            <span>演示操作仅保存在本机</span>
          </footer>
        </div>
      </section>
    </main>
  );
}
