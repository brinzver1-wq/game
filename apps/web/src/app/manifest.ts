import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return { name: 'BODY ID', short_name: 'BODY ID', description: 'Your body. Your wardrobe. Every store.', start_url: '/start', display: 'standalone', background_color: '#e4e4e0', theme_color: '#e4e4e0', icons: [{ src: '/img/icon-192.png', sizes: '192x192', type: 'image/png' }, { src: '/img/icon-512.png', sizes: '512x512', type: 'image/png' }, { src: '/img/icon-mask.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' }] };
}
