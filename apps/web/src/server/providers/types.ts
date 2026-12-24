import type { BodyShape, GarmentInput, ShoeSpec } from '@bodyid/engine';
import type { ProductColour } from '../db/schema.ts';
import type { ProductRow } from '../engine.ts';

export interface TryOnItem { product: ProductRow; colour: ProductColour; size: string | null; tucked: boolean }
export interface TryOnInput {
  body: { shape: BodyShape; version: number };
  /** Every piece being worn. */
  items: TryOnItem[];
  /** The same pieces prepared for the 3D engine. */
  garments: GarmentInput[];
  shoes: ShoeSpec | null;
  /** Only for photo providers: the shopper's own picture, decrypted in memory. */
  photo?: { data: Uint8Array; mime: string };
  /** Loads a product image. Goes through the server, so providers never see shopper data. */
  productImage?: { data: Uint8Array; mime: string };
}
export interface ProviderStatus {
  status: 'queued' | 'processing' | 'completed' | 'failed';
  progress?: number;
  result?: { data: Uint8Array; mime: string };
  /** Safe to show to a shopper. */
  error?: string;
  ms?: number;
}
/**
 * One try-on engine. Everything specific to a vendor (addresses, names of fields, status words) stays inside its adapter;
 * the rest of the app only ever sees this interface.
 */
export interface TryOnProvider {
  readonly id: string;
  readonly kind: '3d' | 'photo';
  readonly label: string;
  /** True when no real simulation or model runs. The interface must say so. */
  readonly demo: boolean;
  /** Personal data leaves our servers, so the shopper has to agree first. */
  readonly external: boolean;
  available(): boolean;
  generateTryOn(input: TryOnInput): Promise<{ jobId: string }>;
  getJobStatus(jobId: string): Promise<ProviderStatus>;
  /** Optional: drops a job that has not started yet. Returns whether it was dropped. */
  cancelJob?(jobId: string): boolean;
}
