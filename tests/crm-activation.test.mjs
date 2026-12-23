import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';
import { freshProgress, insertRow } from '../src/lib/outreach/store.mjs';

// Route every database constructor to the same in-memory fixture, even when
// exercising the hosted environment gates. No credentials or network needed.
const { outputFiles } = await build({
  stdin: {
    contents: "export * from './service.mjs'; export { db, opens } from '@libsql/client';",
    resolveDir: fileURLToPath(new URL('../src/lib/crm/', import.meta.url)),
  },
  format: 'esm',
  platform: 'node',
  bundle: true,
  write: false,
  plugins: [
    {
      name: 'memory-only',
      setup(b) {
        b.onResolve({ filter: /^@libsql\/client$/ }, () => ({
          path: 'fixture',
          namespace: 'memory',
        }));
        b.onLoad({ filter: /.*/, namespace: 'memory' }, () => ({
          contents: `
            import { createClient as memory } from 'sqlite-fixture';
            export const db = memory({url:':memory:'});
            export let opens = 0;
            export function createClient() {
              opens++;
              return {
                execute: db.execute.bind(db), batch: db.batch.bind(db),
                transaction: db.transaction.bind(db), close: () => {}
              };
            }
          `,
        }));
        b.onResolve({ filter: /^(sqlite-fixture|resend|zod)$/ }, ({ path }) => ({
          path: import.meta.resolve(path === 'sqlite-fixture' ? '@libsql/client/sqlite3' : path),
          external: true,
        }));
      },
    },
  ],
});
const service = await import(
  'data:text/javascript;base64,' + Buffer.from(outputFiles[0].contents).toString('base64')
);

test('activation requires production, does not reset opt-outs, and never implies automatic recycling', async (t) => {
  const { db, bootstrap, reconcile, workspace } = service;
  const env = process.env;
  t.after(() => {
    process.env = env;
    db.close();
  });
  const now = Date.parse('2026-11-30T08:00:00Z');
  t.mock.method(Date, 'now', () => now);
  process.env = {
    CRM_TEAM_ENABLED: 'true',
    CRM_ADMIN_MEMBER_ID: '101',
    CRM_ADMIN_NAME: 'Manager',
    CRM_ADMIN_EMAIL: 'manager@nexbodyfit.com',
    OUTREACH_DATABASE_URL: 'libsql://synthetic.example',
    OUTREACH_DATABASE_TOKEN: 'synthetic',
    VERCEL_ENV: 'preview',
  };
  assert.equal(bootstrap().notify, false);
  process.env.CRM_ADMIN_MEETING_NOTIFY = 'true';
  process.env.CRM_NOTIFICATION_MODE = 'all';
  assert.equal(bootstrap().notify, false);
  process.env.CRM_NOTIFICATION_MODE = 'meetings';
  assert.equal(bootstrap().notify, true);
  assert.deepEqual(await reconcile(true), { enabled: false });
  await assert.rejects(workspace('101'), { status: 503 });
  assert.equal(service.opens, 0);
  process.env.VERCEL_ENV = 'production';
  await db.executeMultiple(readFileSync(new URL('../db/outreach.sql', import.meta.url), 'utf8'));
  const company = {
    domain: 'trial.example',
    company: 'Trial',
    country: 'UAE',
    message_id: 'first',
    submitted_at: '2026-11-02T08:00:00Z',
  };
  await db.execute(insertRow(company, { ...freshProgress, owner: 'Manager' }, 'sent', '2026-11-01'));
  for (const day of ['05', '10', '13', '18']) {
    await db.execute({
      sql: "INSERT INTO outreach_received VALUES (?,'trial.example',?,'销售已回信','Follow-up','Hello')",
      args: ['out' + day, '2026-11-' + day + 'T08:00:00Z'],
    });
  }
  await db.execute({
    sql: "INSERT INTO outreach_sync VALUES ('checked',?)",
    args: [new Date(now - 60000).toISOString()],
  });
  const first = await workspace('101');
  assert.equal(first.data.members[0].notify, true);
  await workspace('101', {
    version: first.version,
    ops: [{ type: 'notify', id: '101', value: false }],
  });
  assert.equal((await workspace('101')).data.members[0].notify, false);
  assert.equal((await reconcile(true)).recycled, 0);
  process.env.CRM_AUTO_RECYCLE_ENABLED = 'false';
  assert.equal((await reconcile(true)).recycled, 0);
  process.env.CRM_AUTO_RECYCLE_ENABLED = 'true';
  assert.equal((await reconcile(false)).recycled, 0);
  // Automated leads cannot enter the pool. Explicitly admit the assigned company first.
  assert.equal((await workspace('101')).data.customers.length, 0);
  assert.equal((await reconcile(true)).recycled, 0);
  const value = service.teamSnapshot.single({
    ...company,
    owner: 'Manager',
    mail_state: 'sent',
  });
  delete value.history;
  await workspace('101', {
    version: (await workspace('101')).version,
    ops: [{ type: 'customers', id: company.domain, value, link: company.domain }],
  });
  assert.equal((await workspace('101')).data.customers[0].pool, undefined);
  assert.equal((await reconcile(true)).recycled, 1);
  assert.equal((await workspace('101')).data.customers[0].pool.state, 'public');
});
