'use client';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { api, messageOf } from '@/lib/api';
import { Button, CopyButton, Dialog, IconButton, Notice, useToast } from '../ui.tsx';
import { SecretBox } from './store-form.tsx';

export function Code({ children, label }: { children: string; label: string }) { return <div className="code"><pre tabIndex={0} aria-label={label}><code>{children}</code></pre><CopyButton text={children} label="Copy" /></div>; }

export function AddProducts({ storeId, example }: { storeId: string; example: string }) {
  const [open, setOpen] = useState(false), [text, setText] = useState(example), [error, setError] = useState<string | null>(null), [busy, setBusy] = useState(false), router = useRouter(), toast = useToast();
  const send = async (e: React.FormEvent) => {
    e.preventDefault(); setError(null); let data: unknown; try { data = JSON.parse(text); } catch (x) { setError(`This is not valid JSON: ${(x as Error).message}`); return; }
    setBusy(true); try { const r = await api<{ created: number; updated: number }>('POST', `/stores/${storeId}/products`, Array.isArray(data) ? { products: data } : data, { base: '/api/console' }); toast(`${r.created} added, ${r.updated} updated`); setOpen(false); router.refresh(); } catch (x) { setError(messageOf(x)); } setBusy(false);
  };
  return <><Button icon="plus" onClick={() => setOpen(true)}>Add products</Button><Dialog wide open={open} onClose={() => setOpen(false)} title="Add products"><form className="stack" onSubmit={send}><p className="muted">Paste a list of up to 100 products as JSON. A product with an id you already use is updated. For regular updates, let your shop system call the API instead.</p><div className="field"><label htmlFor="json">Products</label><textarea id="json" className="input mono" rows={16} spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} /></div>{error && <Notice kind="bad" icon="warn"><span style={{ whiteSpace: 'pre-line' }}>{error}</span></Notice>}<div className="row wrap"><Button type="submit" busy={busy}>Add products</Button><Button kind="line" onClick={() => setText(example)}>Reset example</Button></div></form></Dialog></>;
}
export function RemoveProduct({ storeId, id, name }: { storeId: string; id: string; name: string }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), router = useRouter(), toast = useToast();
  const go = async () => { setBusy(true); try { await api('DELETE', `/stores/${storeId}/products/${encodeURIComponent(id)}`, undefined, { base: '/api/console' }); toast(`${name} removed`); setOpen(false); router.refresh(); } catch (e) { toast(messageOf(e)); } setBusy(false); };
  return <><IconButton name="trash" size={20} label={`Remove ${name}`} onClick={() => setOpen(true)} /><Dialog open={open} onClose={() => setOpen(false)} title={`Remove ${name}?`}><div className="stack"><p>The button stops working for this product. Looks that people already saved keep it.</p><div className="row wrap"><Button kind="danger" busy={busy} onClick={go}>Remove</Button><Button kind="line" onClick={() => setOpen(false)}>Keep it</Button></div></div></Dialog></>;
}
export function RotateSecret({ storeId }: { storeId: string }) {
  const [open, setOpen] = useState(false), [secret, setSecret] = useState<string | null>(null), [busy, setBusy] = useState(false), toast = useToast(), router = useRouter();
  const go = async () => { setBusy(true); try { setSecret((await api<{ secret: string }>('POST', `/stores/${storeId}/secret`, undefined, { base: '/api/console' })).secret); setOpen(false); router.refresh(); } catch (e) { toast(messageOf(e)); } setBusy(false); };
  return <>{secret && <SecretBox secret={secret} />}<div><Button kind="line" small onClick={() => setOpen(true)}>Create a new secret key</Button></div><Dialog open={open} onClose={() => setOpen(false)} title="Create a new secret key?"><div className="stack"><p>The current key stops working immediately. Product updates from your server fail until you put the new key there.</p><div className="row wrap"><Button kind="danger" busy={busy} onClick={go}>Create new key</Button><Button kind="line" onClick={() => setOpen(false)}>Cancel</Button></div></div></Dialog></>;
}
