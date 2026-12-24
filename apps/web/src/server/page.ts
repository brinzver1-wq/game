/** Helpers for pages: who is looking, and what do they have. */
import 'server-only';
import { cookies, headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';
import { cache } from 'react';
import { appState, type AppState } from './api/app.ts';
import { auth } from './auth.ts';
import { ApiError, type CurrentUser } from './http.ts';
import { handoffView, PENDING_COOKIE, pendingHandoff } from './services/handoff.ts';

export const currentUser = cache(async (): Promise<CurrentUser | null> => { const s = await (await auth()).api.getSession({ headers: await headers() }); return s ? { id: s.user.id, name: s.user.name, email: s.user.email, guest: !!s.user.isAnonymous } : null; });
export async function pageUser(): Promise<CurrentUser> {
  const u = await currentUser(); if (u) return u;
  redirect(`/login?next=${encodeURIComponent((await headers()).get('x-path') ?? '/home')}`);
}
export const pageState = cache(async (): Promise<AppState> => appState(await pageUser()));
/** For screens that make no sense without a body. */
export async function pageBody(): Promise<AppState & { body: NonNullable<AppState['body']> }> { const s = await pageState(); if (!s.body) redirect('/body/new'); return s as AppState & { body: NonNullable<AppState['body']> }; }
/** Turns "not yours or does not exist" into the normal 404 page. */
export const or404 = <T>(p: Promise<T>): Promise<T> => p.catch((e) => { if (e instanceof ApiError && e.status === 404) notFound(); throw e; });
/** The product someone brought along from a shop before they had an account or a body. */
export const pendingProduct = cache(async () => { const h = await pendingHandoff((await cookies()).get(PENDING_COOKIE)?.value); return h ? handoffView(h) : null; });
export type PendingProduct = NonNullable<Awaited<ReturnType<typeof pendingProduct>>>;
