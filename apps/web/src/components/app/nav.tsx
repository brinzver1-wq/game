'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon, type IconName } from '../icons.tsx';

const LINKS: { href: string; label: string; icon: IconName; also?: string }[] = [{ href: '/home', label: 'Home', icon: 'home' }, { href: '/discover', label: 'Shops', icon: 'shop', also: '/add' }, { href: '/looks', label: 'Looks', icon: 'looks' }, { href: '/wardrobe', label: 'Wardrobe', icon: 'hanger' }, { href: '/body', label: 'Body', icon: 'user' }];
export function Nav({ place }: { place: 'top' | 'tabs' }) {
  const path = usePathname();
  return <nav className={place === 'tabs' ? 'tabs' : 'top-links'} aria-label="Main">{LINKS.map((l) => { const on = path.startsWith(l.href) || (l.also && path.startsWith(l.also)); return <Link key={l.href} href={l.href} aria-current={on ? 'page' : undefined}>{place === 'tabs' && <Icon name={l.icon} />}<span>{l.label}</span></Link>; })}</nav>;
}
