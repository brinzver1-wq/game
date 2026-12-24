import { auth } from '@/server/auth.ts';
const handler = async (req: Request) => (await auth()).handler(req);
export { handler as GET, handler as POST };
