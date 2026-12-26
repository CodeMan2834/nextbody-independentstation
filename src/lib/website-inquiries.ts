import type { Client } from "@libsql/client";
import { database } from "@/lib/outreach/store.mjs";
import type { InquiryFormData } from "@/actions/submit-inquiry";

// This operational index is separate from both CRM accounts and visitor analytics.
// Never store the message, sender address, phone or contact name here.
const schema = `CREATE TABLE IF NOT EXISTS website_inquiries (
  id TEXT PRIMARY KEY,
  created_at TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN ('contact','distributors')),
  company TEXT NOT NULL,
  country TEXT NOT NULL,
  inquiry_type TEXT NOT NULL,
  business_type TEXT NOT NULL,
  product TEXT NOT NULL,
  notification TEXT NOT NULL CHECK (notification IN ('pending','accepted','failed'))
)`;

export async function beginInquiry(db: Client, id: string, data: InquiryFormData) {
  const { source, company, country, inquiryType, businessType, productInterest } = data;
  const results = await db.batch([
    schema,
    "CREATE INDEX IF NOT EXISTS website_inquiries_time ON website_inquiries(created_at DESC,id DESC)",
    {
      sql: `INSERT INTO website_inquiries
        (id,created_at,source,company,country,inquiry_type,business_type,product,notification)
        VALUES (?,?,?,?,?,?,?,?,'pending') ON CONFLICT(id) DO NOTHING`,
      args: [id, new Date().toISOString(), source, company, country, inquiryType, businessType, productInterest ?? ""],
    },
    { sql: "SELECT notification FROM website_inquiries WHERE id=?", args: [id] },
  ], "write");
  return results[3].rows[0].notification === "accepted";
}

export async function markNotification(db: Client, id: string, state: "accepted" | "failed") {
  await db.execute({
    sql: "UPDATE website_inquiries SET notification=? WHERE id=? AND notification <> 'accepted'",
    args: [state, id],
  });
}

export async function listInquiries(page: number, source: string) {
  const pageSize = 25;
  const db = database();
  try {
    // The first submission creates the table. A read alone must not modify storage.
    const check = await db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='website_inquiries'");
    if (!check.rows.length) return { items: [], page, total: 0, pageSize };
    const where = source ? " WHERE source=?" : "";
    const args = source ? [source] : [];
    const [count, records] = await db.batch([
      { sql: "SELECT COUNT(*) AS total FROM website_inquiries" + where, args },
      {
        sql: `SELECT id, created_at AS createdAt, source, company, country, inquiry_type AS inquiryType,
          business_type AS businessType, product AS productInterest, notification
          FROM website_inquiries${where} ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?`,
        args: [...args, pageSize, (page - 1) * pageSize],
      },
    ], "read");
    return { items: records.rows, page, total: Number(count.rows[0].total), pageSize };
  } finally {
    db.close();
  }
}
