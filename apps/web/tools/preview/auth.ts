/** Same names as `src/server/auth.ts`. There is no login: one person uses this page. */
import { eq } from 'drizzle-orm';
import { db, t } from '../../src/server/db/client.ts';
import { id } from './crypto.ts';
import { files } from './storage.ts';

const person = async () => (await (await db()).select().from(t.user).limit(1))[0];
export const auth = async () => ({ api: { getSession: async (_: unknown) => { const user = await person(); return user ? { user } : null; } } });

/** A demo visitor or someone with their own body. Like in the app, a visitor who goes on keeps their looks but not the demo body. */
export async function begin(guest: boolean): Promise<void> {
  const d = await db(), u = await person();
  if (!u) { await d.insert(t.user).values({ id: id('usr'), name: guest ? 'Guest' : 'You', email: 'Not needed in this preview', isAnonymous: guest, adultConfirmedAt: guest ? null : new Date() }); return; }
  if (guest || !u.isAnonymous) return;
  await d.delete(t.tryOnJob).where(eq(t.tryOnJob.userId, u.id)); await d.delete(t.bodyProfile).where(eq(t.bodyProfile.userId, u.id)); await files.removeUser(u.id);
  await d.update(t.savedOutfit).set({ thumbKey: null, jobId: null }).where(eq(t.savedOutfit.userId, u.id));
  await d.update(t.user).set({ isAnonymous: false, name: 'You', adultConfirmedAt: new Date() }).where(eq(t.user.id, u.id));
}
export async function leave(): Promise<void> { const u = await person(); if (!u) return; await files.removeUser(u.id); await (await db()).delete(t.user).where(eq(t.user.id, u.id)); }
