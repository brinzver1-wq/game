/** Runs once when the server starts: keeps values out of the log, registers the demo shops and starts the clean-up timer. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs' || process.env.NEXT_PHASE === 'phase-production-build') return;
  (await import('./server/log.ts')).cleanConsole();
  const [{ seedDemoStores }, { sweep }] = await Promise.all([import('./server/demo.ts'), import('./server/services/privacy.ts')]);
  await seedDemoStores();
  const run = () => sweep().catch((e) => console.error('[clean-up]', e));
  void run(); setInterval(run, 10 * 60_000).unref();
}
