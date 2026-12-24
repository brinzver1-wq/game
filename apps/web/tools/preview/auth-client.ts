/** Same names as `src/lib/auth-client.ts`, as far as the screens in the preview use them. */
import { begin, leave } from './auth.ts';
import { remember } from './server.ts';

export const PASSWORDS = false;
const run = async (what: Promise<void>) => { await what; await remember(); return { error: null }; };
export const authClient = { signIn: { anonymous: () => run(begin(true)) }, signOut: () => run(leave()), deleteUser: (_: unknown) => run(leave()) };
