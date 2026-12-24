/** Decides which page a link opens and which addresses may load inside the app. Plain functions, so they can be tested without a phone. */

const ONE_TIME = /^\/t\/[A-Za-z0-9_-]{20,64}$/;

/**
 * The page for a link that opened the app, or null when it is not one of ours. Only one-time links from shops are
 * accepted, so another site or app can never steer BODY ID to a page of its choice.
 */
export function pageFor(link: string | null | undefined, app: string, testing = false): string | null {
  const plain = (link ?? '').split(/[?#]/)[0].replace(/\/$/, '');
  const path = plain.startsWith(`${app}/`) ? plain.slice(app.length)
    : /^bodyid:\/\/\/?t\//.test(plain) ? plain.replace(/^bodyid:\/\/\/?/, '/')
    : testing ? /^exps?:\/\/[^/]+\/--(\/t\/.+)$/.exec(plain)?.[1] : undefined; // Expo Go has its own kind of address
  return path && ONE_TIME.test(path) ? app + path : null;
}

/** Own pages stay in the app, shops and other sites open in the browser, everything else (javascript:, file:, intent:) is refused. */
export function whereTo(url: string, app: string): 'here' | 'browser' | 'nowhere' {
  if (url === app || url.startsWith(`${app}/`) || url === 'about:blank') return 'here';
  return /^(https?:\/\/[^/]|mailto:)/i.test(url) ? 'browser' : 'nowhere';
}

export interface PageFile { name: string; mime: string; base64: string }
/** A download the page hands over, because a web view cannot save files itself. Anything else is ignored. */
export function fileFrom(message: string): PageFile | null {
  try {
    const m: unknown = JSON.parse(message); if (typeof m !== 'object' || !m) return null; const { type, name, base64 } = m as Record<string, unknown>;
    if (type !== 'file' || typeof name !== 'string' || typeof base64 !== 'string' || !/^[\w-]{1,60}\.(json|glb)$/.test(name)) return null;
    return { name, mime: name.endsWith('.glb') ? 'model/gltf-binary' : 'application/json', base64 };
  } catch { return null; }
}
