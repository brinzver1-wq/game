import { anonymousClient, inferAdditionalFields } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';

export const authClient = createAuthClient({ plugins: [anonymousClient(), inferAdditionalFields({ user: { adultConfirmedAt: { type: 'date', required: false, input: true } } })] });
