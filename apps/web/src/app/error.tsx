'use client';
import { useEffect } from 'react';
import { Button } from '@/components/ui';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => { console.error(error); }, [error]);
  return <main id="main" className="page stack narrow" style={{ '--gap': '18px', paddingTop: 96 }}><h1>Something went wrong</h1><p className="muted">Nothing you saved is lost. Try again, and if it keeps happening, tell us this code: {error.digest ?? 'none'}</p><div className="row wrap"><Button onClick={reset}>Try again</Button><a className="btn line" href="/home">Go to home</a></div></main>;
}
