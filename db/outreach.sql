CREATE TABLE IF NOT EXISTS outreach_companies (
  domain TEXT PRIMARY KEY,
  company TEXT NOT NULL COLLATE NOCASE UNIQUE,
  email TEXT COLLATE NOCASE,
  profile TEXT NOT NULL CHECK(json_valid(profile)),
  progress TEXT NOT NULL CHECK(json_valid(progress)),
  subject TEXT NOT NULL, body TEXT NOT NULL,
  mail_state TEXT NOT NULL CHECK(mail_state IN ('draft','queued','sending','sent','uncertain')),
  message_id TEXT UNIQUE, submitted_at TEXT, blocked INTEGER NOT NULL DEFAULT 0,
  revision INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS outreach_email ON outreach_companies(email) WHERE email IS NOT NULL;
CREATE TABLE IF NOT EXISTS outreach_history (
  id INTEGER PRIMARY KEY, domain TEXT NOT NULL REFERENCES outreach_companies(domain),
  at TEXT NOT NULL, summary TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS outreach_received (
  id TEXT PRIMARY KEY, domain TEXT REFERENCES outreach_companies(domain),
  at TEXT NOT NULL, kind TEXT NOT NULL, subject TEXT NOT NULL, excerpt TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS outreach_sync (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS outreach_mail_links (
  id TEXT PRIMARY KEY REFERENCES outreach_received(id),
  peer TEXT NOT NULL, suggested TEXT REFERENCES outreach_companies(domain),
  reason TEXT NOT NULL, ticket TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS outreach_mail_peer ON outreach_mail_links(peer);
CREATE INDEX IF NOT EXISTS outreach_mail_ticket ON outreach_mail_links(ticket,peer);
