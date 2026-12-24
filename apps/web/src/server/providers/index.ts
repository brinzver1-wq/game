import 'server-only';
import { drapeProvider } from './drape.ts';
import { fashnProvider } from './fashn.ts';
import { mockPhotoProvider } from './mock-photo.ts';
import type { TryOnProvider } from './types.ts';

/** Order matters: the first available provider of a kind is used. Add a new engine by adding its adapter here. */
const PROVIDERS: TryOnProvider[] = [drapeProvider, fashnProvider, mockPhotoProvider];
export const providerFor = (kind: '3d' | 'photo'): TryOnProvider => PROVIDERS.find((p) => p.kind === kind && p.available())!;
export const providerById = (id: string): TryOnProvider | undefined => PROVIDERS.find((p) => p.id === id);
export type { TryOnInput, TryOnItem, TryOnProvider, ProviderStatus } from './types.ts';
