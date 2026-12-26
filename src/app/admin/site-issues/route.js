import { createIssueHandler } from '@/lib/site-issues/handler.mjs';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const handle = createIssueHandler();
export const GET = handle;
export const POST = handle;
