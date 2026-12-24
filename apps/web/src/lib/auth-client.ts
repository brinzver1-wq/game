import { anonymousClient, inferAdditionalFields } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';

export const authClient = createAuthClient({ plugins: [anonymousClient(), inferAdditionalFields({ user: { adultConfirmedAt: { type: 'date', required: false, input: true } } })] });
/** Accounts are protected by a password. The preview page has no accounts and replaces this file, see tools/preview. */
export const PASSWORDS: boolean = true;
