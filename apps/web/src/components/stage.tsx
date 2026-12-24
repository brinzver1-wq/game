'use client';
import type { AttachOptions, Studio } from '@bodyid/viewer/studio';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import type { BodyView } from '@/server/services/profile';
import { Mark } from './icons.tsx';
import { IconButton } from './ui.tsx';

let instance: Promise<Studio> | null = null;
/** The 3D code and the body model are loaded once, on first use, and kept while someone moves through the app. */
export const loadStudio = (): Promise<Studio> => (instance ??= import('@bodyid/viewer/studio').then((m) => m.Studio.create('/api/model')).catch((e) => { instance = null; throw e; }));

export interface Stage { host: RefObject<HTMLDivElement | null>; studio: Studio | null; failed: 'webgl' | 'load' | null }
export function useStage(options: AttachOptions = {}): Stage {
  const host = useRef<HTMLDivElement>(null), first = useRef(options), [studio, setStudio] = useState<Studio | null>(null), [failed, setFailed] = useState<Stage['failed']>(null);
  useEffect(() => {
    let alive = true, off: (() => void) | undefined;
    loadStudio().then((s) => { if (alive && host.current) { off = s.attach(host.current, first.current); setStudio(s); } }, (e: Error) => { console.error('[3d]', e); if (alive) setFailed(e.message === 'webgl-unavailable' ? 'webgl' : 'load'); });
    return () => { alive = false; off?.(); };
  }, []);
  return { host, studio, failed };
}
/** Puts someone's own body on the stage. */
export function useBody(studio: Studio | null, body: Pick<BodyView, 'shape' | 'avatar'> | null) {
  const [shown, set] = useState(false);
  useEffect(() => { if (!studio || !body) return; studio.setAvatar(body.avatar); studio.setBody(body.shape); studio.turn(0); set(true); }, [studio, body]);
  return shown;
}
export function StageView({ stage, ready, label, children, className = '' }: { stage: Stage; ready: boolean; label: string; children?: ReactNode; className?: string }) {
  return <div className={`stage ${className}`}>
    <div ref={stage.host} className="stage-canvas" role="group" tabIndex={0} aria-label={`${label}. Drag or use the left and right arrow keys to turn, plus and minus to zoom.`} data-ready={ready || undefined} />
    {!ready && <div className="stage-wait" role="status">{stage.failed ? <p>{stage.failed === 'webgl' ? 'This browser cannot show 3D. Sizes and fit advice still work.' : 'The 3D view could not be loaded. Reload the page to try again.'}</p> : <><Mark size={64} /><span>Loading your body</span></>}</div>}
    {children}
  </div>;
}
export function TurnButtons({ studio, zoom = true }: { studio: Studio | null; zoom?: boolean }) {
  const [, again] = useState(0), bump = () => again((n) => n + 1);
  useEffect(() => { if (studio) studio.onView = bump; return () => { if (studio) studio.onView = null; }; }, [studio]);
  const back = studio?.facing === 'back';
  return <div className="stage-tools">
    <IconButton float name="turn" label={back ? 'Show the front' : 'Show the back'} disabled={!studio} onClick={() => { studio?.turn(back ? 0 : Math.PI); bump(); }} />
    {zoom && <><IconButton float name="zoomIn" label="Zoom in" disabled={!studio || studio.zoom >= 5} onClick={() => { studio?.zoomBy(1.6); bump(); }} /><IconButton float name="zoomOut" label="Zoom out" disabled={!studio || studio.zoom <= 1} onClick={() => { studio?.zoomBy(1 / 1.6); bump(); }} /></>}
  </div>;
}
