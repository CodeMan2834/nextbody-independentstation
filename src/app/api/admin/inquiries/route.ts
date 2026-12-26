import { NextRequest, NextResponse } from "next/server";
import { localEditingAllowed } from "@/lib/admin-auth";
import { ADMIN_COOKIE, authorised } from "@/lib/analytics/session";
import { listInquiries } from "@/lib/website-inquiries";

export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "private, no-store", "X-Robots-Tag": "noindex, nofollow" };

export async function GET(request: NextRequest) {
  const local = localEditingAllowed(request.nextUrl) && process.env.OUTREACH_DATABASE_URL?.startsWith("file:");
  if (!local && !(await authorised(request.cookies.get(ADMIN_COOKIE)?.value))) {
    return NextResponse.json({ error: "请使用网站管理员账号登录" }, { status: 401, headers });
  }
  const page = Number(request.nextUrl.searchParams.get("page") ?? 1);
  const source = request.nextUrl.searchParams.get("source") ?? "";
  if (!Number.isSafeInteger(page) || page < 1 || page > 1000000 || !["", "contact", "distributors"].includes(source)) {
    return NextResponse.json({ error: "无效的筛选条件" }, { status: 400, headers });
  }
  try {
    return NextResponse.json(await listInquiries(page, source), { headers });
  } catch {
    return NextResponse.json({ error: "暂时无法读取询盘，请稍后重试" }, { status: 503, headers });
  }
}
