import type { PendingProduct } from '@/server/page';
/** Shows that the product from the shop is not lost while someone signs up. */
export function Waiting({ pending }: { pending: PendingProduct | null }) {
  return pending && <div className="waiting">{pending.product.image && <img src={pending.product.image} alt="" referrerPolicy="no-referrer" />}<p className="small"><b>{pending.product.name}</b><br /><span className="muted">from {pending.store.name} is waiting for you</span></p></div>;
}
