import { redeemLink } from '@/server/api/app.ts';
import { route } from '@/server/http.ts';
export const POST = route((req) => redeemLink(req));
