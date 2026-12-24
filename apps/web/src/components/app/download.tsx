'use client';
import { useState, type ReactNode } from 'react';
import { Icon } from '../icons.tsx';
import { useToast } from '../ui.tsx';

/** Set by the phone app around the page. */
interface Shell { ReactNativeWebView?: { postMessage(message: string): void } }
const base64 = (b: Blob) => new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] ?? ''); r.onerror = () => no(r.error); r.readAsDataURL(b); });

/** A download. The phone app cannot save files from a page, so there the file is handed over and ends up in the share sheet. */
export function Download({ href, name, children }: { href: string; name: string; children: ReactNode }) {
  const [busy, setBusy] = useState(false), toast = useToast();
  return <a className="btn line" href={href} download={name} aria-busy={busy || undefined} onClick={async (e) => {
    const app = (window as Shell).ReactNativeWebView; if (!app) return; e.preventDefault(); if (busy) return; setBusy(true);
    try { const r = await fetch(href); if (!r.ok) throw new Error(String(r.status)); app.postMessage(JSON.stringify({ type: 'file', name, base64: await base64(await r.blob()) })); } catch { toast('The file could not be prepared. Please try again.'); } finally { setBusy(false); }
  }}>{busy ? <span className="spin" /> : <Icon name="download" size={20} />}{children}</a>;
}
