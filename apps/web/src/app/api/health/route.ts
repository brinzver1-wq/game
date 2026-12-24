import { sql } from 'drizzle-orm';
import { db } from '@/server/db/client.ts';
import { json, route } from '@/server/http.ts';
export const dynamic = 'force-dynamic';
export const GET = route(async () => { await (await db()).execute(sql`select 1`); return json({ ok: true }); });
