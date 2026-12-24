import 'server-only';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { APIError, createAuthMiddleware } from 'better-auth/api';
import { anonymous } from 'better-auth/plugins';
import { eq } from 'drizzle-orm';
import { id } from './crypto.ts';
import { db, t } from './db/client.ts';
import { env } from './env.ts';
import { sendMail } from './mail.ts';
import { files } from './storage.ts';

async function create() {
  return betterAuth({
    appName: 'BODY ID',
    baseURL: env.appUrl,
    secret: env.authSecret,
    database: drizzleAdapter(await db(), { provider: 'pg', schema: t }),
    emailAndPassword: {
      enabled: true, minPasswordLength: 10, maxPasswordLength: 200, revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, url }) => { await sendMail(user.email, 'Reset your BODY ID password', `Open this link to choose a new password. It works once and expires in one hour.\n\n${url}\n\nIf you did not ask for this, you can ignore this email.`); },
    },
    session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
    user: {
      additionalFields: { adultConfirmedAt: { type: 'date', required: false, input: true } },
      deleteUser: { enabled: true, beforeDelete: async (u) => { await files.removeUser(u.id); } },
      changeEmail: { enabled: false },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // Accounts hold body data, so sign-up is for adults. We keep the confirmation, not a date of birth.
        if (ctx.path === '/sign-up/email' && !ctx.body?.adultConfirmedAt) throw new APIError('BAD_REQUEST', { message: 'Please confirm that you are 18 or older.', code: 'ADULT_REQUIRED' });
      }),
    },
    rateLimit: { enabled: process.env.BODYID_RATE_LIMIT !== '0', window: 60, max: 60, customRules: { '/sign-in/email': { window: 60, max: 8 }, '/sign-up/email': { window: 60, max: 6 }, '/request-password-reset': { window: 300, max: 4 } } },
    plugins: [anonymous({
      generateName: () => 'Guest',
      // A guest who signs up keeps the product they were looking at. The demo body is not carried over: it is not theirs.
      onLinkAccount: async ({ anonymousUser, newUser }) => { await keepGuestWork(anonymousUser.user.id, newUser.user.id); },
    })],
    // On a phone in the same network the app is opened by IP address, so development also trusts the address it is served from.
    trustedOrigins: (req) => (env.production || !req ? [env.appUrl] : [env.appUrl, new URL(req.url).origin, `http://${req.headers.get('host')}`]),
    advanced: { cookiePrefix: 'bodyid', useSecureCookies: env.appUrl.startsWith('https://') },
    // Sessions do not record IP addresses.
    databaseHooks: { session: { create: { before: async (s) => ({ data: { ...s, ipAddress: null } }) } } },
    telemetry: { enabled: false },
  });
}
async function keepGuestWork(guest: string, user: string): Promise<void> {
  const d = await db();
  await d.update(t.tryOnSession).set({ userId: user }).where(eq(t.tryOnSession.userId, guest));
  await d.update(t.savedOutfit).set({ userId: user, thumbKey: null, jobId: null }).where(eq(t.savedOutfit.userId, guest));
  const stores = await d.select().from(t.connectedStore).where(eq(t.connectedStore.userId, guest));
  if (stores.length) await d.insert(t.connectedStore).values(stores.map((c) => ({ ...c, id: id('cst'), userId: user }))).onConflictDoNothing();
  await files.removeUser(guest);
}
export type Auth = Awaited<ReturnType<typeof create>>;
const store = globalThis as typeof globalThis & { __bodyidAuth?: Promise<Auth> };
export const auth = (): Promise<Auth> => (store.__bodyidAuth ??= create());
