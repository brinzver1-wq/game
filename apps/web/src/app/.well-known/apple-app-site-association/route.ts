/** Lets iOS open `/t/…` links in the app. Set IOS_TEAM_ID and IOS_BUNDLE_ID. */
import { env } from '@/server/env.ts';
export const dynamic = 'force-dynamic';
export const GET = () => (env.ios.teamId ? Response.json({ applinks: { details: [{ appIDs: [`${env.ios.teamId}.${env.ios.bundleId}`], components: [{ '/': '/t/*', comment: 'Links from shops' }] }] } }) : Response.json({ applinks: { details: [] } }));
