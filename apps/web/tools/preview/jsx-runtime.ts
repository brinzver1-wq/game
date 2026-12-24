/** React's own runtime, except that pictures are found: `/img/…` and shop addresses are files next to this page, `/api/…` is answered inside it. */
import { createElement, useEffect, useState, type ComponentProps, type ElementType, type Key } from 'react';
import * as R from 'react/jsx-runtime';
import { shopFile } from './hosts.ts';

function Stored({ src, ...p }: ComponentProps<'img'>) {
  const [url, set] = useState<string>();
  useEffect(() => { let mine: string | undefined, on = true; void fetch(src as string).then((r) => (r.ok ? r.blob() : null)).then((b) => { if (b && on) set((mine = URL.createObjectURL(b))); }); return () => { on = false; if (mine) URL.revokeObjectURL(mine); }; }, [src]);
  return createElement('img', { ...p, src: url });
}
const find = (type: ElementType, props: Record<string, unknown>): [ElementType, Record<string, unknown>] => {
  const src = props.src; if (type !== 'img' || typeof src !== 'string') return [type, props];
  return src.startsWith('/api/') ? [Stored, props] : ['img', { ...props, src: shopFile(src)?.file ?? src.replace(/^\/img\//, 'img/') }];
};
export const Fragment = R.Fragment;
export const jsx = (type: ElementType, props: Record<string, unknown>, key?: Key) => R.jsx(...find(type, props), key);
export const jsxs = (type: ElementType, props: Record<string, unknown>, key?: Key) => R.jsxs(...find(type, props), key);
