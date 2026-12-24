/**
 * Proves with a 6-digit code that an email address belongs to the person who signed up. Without this, a typing mistake
 * would let a stranger reset the password of an account with body data. Only for accounts created while emails can be sent.
 */
import 'server-only';
import { randomInt } from 'node:crypto';
import { and, eq, gt, isNotNull, sql } from 'drizzle-orm';
import { id, same, sha256 } from '../crypto.ts';
import { db, t } from '../db/client.ts';
import { env } from '../env.ts';
import { ApiError } from '../http.ts';
import { sendMail } from '../mail.ts';

const MINUTES = 15, TRIES = 5;
/** Unconfirmed accounts are removed after a week. They hold no body, and would block the address for its real owner. */
export const CONFIRM_WITHIN = 7 * 86_400_000;
const key = (userId: string) => `confirm-email:${userId}`, hash = (userId: string, code: string) => sha256(`${userId}:${code}:${env.authSecret}`);
const { value, identifier, expiresAt } = t.verification, used = sql`split_part(${value}, ':', 1)::int`;
const open = (userId: string) => and(eq(identifier, key(userId)), gt(expiresAt, new Date()), sql`${used} < ${TRIES}`);

export async function sendCode(userId: string, email: string): Promise<void> {
  const d = await db(), code = String(randomInt(1_000_000)).padStart(6, '0');
  await d.delete(t.verification).where(eq(identifier, key(userId)));
  await d.insert(t.verification).values({ id: id('ver'), identifier: key(userId), value: `0:${hash(userId, code)}`, expiresAt: new Date(Date.now() + MINUTES * 60_000) });
  await sendMail(email, `${code} is your BODY ID code`, `Enter this code in BODY ID to confirm your email address:\n\n${code}\n\nIt works for ${MINUTES} minutes. If you did not create a BODY ID account, you can ignore this email.`);
}
/** Whether a code is on its way that can still be entered. */
export const codeWaiting = async (userId: string): Promise<boolean> => !!(await (await db()).select({ id: t.verification.id }).from(t.verification).where(open(userId)))[0];
export async function confirmCode(userId: string, code: string): Promise<void> {
  const d = await db();
  // The try is counted before the comparison and in one statement, so guessing in parallel does not give more tries.
  const [row] = await d.update(t.verification).set({ value: sql`(${used} + 1)::text || ':' || split_part(${value}, ':', 2)` }).where(open(userId)).returning();
  if (!row) throw new ApiError(410, 'code_expired', 'This code has expired or was tried too often. Send a new one.');
  if (!same(row.value.split(':')[1], hash(userId, code))) throw new ApiError(400, 'wrong_code', 'This code is not correct. Check the latest email from BODY ID.');
  await d.update(t.user).set({ emailVerified: true, confirmBy: null, updatedAt: new Date() }).where(eq(t.user.id, userId));
  await d.delete(t.verification).where(eq(identifier, key(userId)));
}
/** Corrects a mistyped address. Only possible before it is confirmed. */
export async function changeAddress(userId: string, email: string): Promise<void> {
  const d = await db();
  if ((await d.select({ id: t.user.id }).from(t.user).where(eq(t.user.email, email)))[0]) throw new ApiError(409, 'address_taken', 'There is already an account with this email address. Log out and log in there, or reset its password.');
  await d.update(t.user).set({ email, updatedAt: new Date() }).where(and(eq(t.user.id, userId), isNotNull(t.user.confirmBy)));
  // Someone at the old address may have asked for a new password in the meantime. That link must not open this account.
  await d.delete(t.verification).where(eq(value, userId));
}
