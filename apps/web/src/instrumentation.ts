/** Runs once when the server starts: checks the settings, keeps values out of the log, registers the demo shops and starts the clean-up timer. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NEXT_PHASE === 'phase-production-build') return;
  (await import('./server/log.ts')).cleanConsole();
  const { env } = await import('./server/env.ts');
  void env.authSecret; void env.encryptionKey; // stops here when a secret is missing or too short
  if (env.production && !env.mail) console.warn('No mail service is connected (RESEND_API_KEY). Nobody can recover a password, and email addresses are not confirmed.');
  if (env.production && !env.databaseUrl) console.warn('No database server is connected (DATABASE_URL). Data is kept in a local folder and lost if this server is replaced.');
  const [{ seedDemoStores }, { sweep }] = await Promise.all([import('./server/demo.ts'), import('./server/services/privacy.ts')]);
  await seedDemoStores();
  const run = () => sweep().catch((e) => console.error('[clean-up]', e));
  void run(); setInterval(run, 10 * 60_000).unref();
}
