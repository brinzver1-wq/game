'use client';
/** Only used when the layout itself fails, so it cannot rely on any shared styles. */
export default function GlobalError({ reset }: { reset: () => void }) {
  return <html lang="en"><body style={{ font: '16px/1.5 system-ui, sans-serif', background: '#efefec', color: '#16181a', padding: 32 }}><h1>BODY ID could not start</h1><p>Please try again in a moment.</p><button type="button" onClick={reset} style={{ font: 'inherit', padding: '12px 20px' }}>Try again</button></body></html>;
}
