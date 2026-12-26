import { createHash } from 'node:crypto';
import { z } from 'zod';

const text = max => z.string().trim().min(1).max(max)
  .refine(s => !/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F\u202A-\u202E\u2066-\u2069]/u.test(s));
const fields = {
  description: text(2000), pageUrl: text(500), commits: text(3000), suggestion: text(3000),
};
const requestSchema = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('check'), ...fields }),
  z.strictObject({ action: z.literal('send'), ...fields, confirmation: z.string().min(1).max(90) }),
]);
const repo = 'https://github.com/CodeMan2834/nextbody-independentstation/commit/';
const commitPattern = /^(?:https:\/\/github\.com\/CodeMan2834\/nextbody-independentstation\/commit\/)?([a-f0-9]{7,40})(?:[ \t]+(.+))?$/i;

function canonicalPage(value) {
  if (!/^https:\/\/(?:www\.)?nexbodyfit\.com(?:\/|$)/i.test(value) || /[\s?#\\]/.test(value)) return null;
  try {
    const url = new URL(value);
    const path = decodeURIComponent(url.pathname);
    if (/[\\?#\x00-\x1f\x7f]/.test(path) || path.includes('//') || path.includes('%')) return null;
    url.hostname = 'nexbodyfit.com';
    url.pathname = path.replace(/\/+$/, '') || '/';
    return url.href;
  } catch { return null; }
}

export function parseIssue(body) {
  const parsed = requestSchema.safeParse(body);
  if (!parsed.success) return { error: '请检查四项必填内容及长度，不接受额外字段。发送前请先执行「仅检查」。' };
  const { description, suggestion, commits, action, confirmation } = parsed.data;
  const pageUrl = canonicalPage(parsed.data.pageUrl);
  if (!pageUrl) return { error: '请填写 https://nexbodyfit.com/ 下的完整页面地址，去掉查询参数和锚点。' };
  const lines = commits.split(/\r\n?|\n/).map(s => s.trim()).filter(Boolean);
  if (!lines.length || lines.length > 10) return { error: '请填写 1 到 10 条提交记录，每行一条。' };
  const normalized = [];
  for (const line of lines) {
    const entry = commitPattern.exec(line);
    if (!entry) return { error: '仅支持官网仓库 GitHub 提交链接或 7–40 位提交 SHA，可在空格后附说明。' };
    normalized.push(repo + entry[1].toLowerCase() + (entry[2] ? ' ' + entry[2] : ''));
  }
  // A later commit or revised recommendation does not make an existing issue new.
  const key = description.normalize('NFKC').toLowerCase().replace(/\s+/gu, ' ').trim();
  const issueId = createHash('sha256').update(JSON.stringify([pageUrl, key])).digest('hex');
  return { action, confirmation, issue: { issueId, description, pageUrl, commits: normalized.join('\n'), suggestion } };
}
