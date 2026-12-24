'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { plural } from '@/lib/format';
import { render, resultFile, wornItems } from '@/lib/render';
import type { BodyView } from '@/server/services/profile';
import type { SessionView } from '@/server/services/tryon';
import { StageView, TurnButtons, useBody, useStage } from '../stage.tsx';

/** The avatar on the home screen, wearing what was tried on last. */
export function HomeStage({ body, last, children }: { body: BodyView; last: { id: string } | null; children?: React.ReactNode }) {
  const stage = useStage({ gestures: 'page', ruler: true, insets: { top: 26, bottom: typeof matchMedia === 'function' && matchMedia('(min-width: 900px)').matches ? 116 : 30 } }), { studio } = stage, shown = useBody(studio, body), [worn, setWorn] = useState<SessionView['items'] | null>(null), main = worn?.find((i) => i.source === 'selected');
  useEffect(() => {
    if (!studio || !shown || !last) return; const stop = new AbortController();
    (async () => { try { const s = await api<SessionView>('GET', `/tryons/${last.id}`), j = await render(last.id, '3d', () => {}, stop.signal), look = await studio.loadLook(await resultFile(j.id), wornItems(s.items)); if (stop.signal.aborted) return look.dispose(); studio.wear(look); setWorn(s.items); } catch { /* the base layer stays on */ } })();
    return () => stop.abort();
  }, [studio, shown, last?.id]);
  return <div className="home-stage"><StageView stage={stage} ready={shown} label={worn ? `Your body wearing ${worn.map((i) => i.product.name).join(', ')}` : 'Your body'}><TurnButtons studio={studio} zoom={false} /></StageView><div className="home-info">{children}{last && worn && main && <Link className="home-last small" href={`/try/${last.id}`}><span className="muted">Last tried on</span><b>{main.product.name}</b>{worn.length > 1 && <span className="muted">with {plural(worn.length - 1, 'other piece')}</span>}</Link>}</div></div>;
}
