/** Turning photos into measurements. Kept separate from try-on: a different kind of vendor with different data. */
import 'server-only';
import type { BodyInput, MeasureKey } from '@bodyid/engine';
import { env } from '../../env.ts';

/** Everything a scan service asks for. Nothing is filled in for the person: what is missing is asked for before a photo is sent. */
export interface BodyScanInput { basics: BodyInput & { weightKg: number }; age: number; scanAs: 'female' | 'male'; front: { data: Uint8Array; mime: string }; right: { data: Uint8Array; mime: string } }
export interface BodyScanResult { measurements: Partial<Record<MeasureKey, number>>; provider: string }
export interface BodyScanProvider { readonly id: string; readonly label: string; available(): boolean; measure(input: BodyScanInput): Promise<BodyScanResult> }

/** Vendor measurement names -> ours. Girths arrive in millimetres. */
const BODYGRAM: Record<string, MeasureKey> = { bustGirth: 'chest', waistGirth: 'waist', hipGirth: 'hips', underBustGirth: 'underbust', topHipGirth: 'highHip', thighGirthR: 'thigh', upperArmGirthR: 'upperArm', calfGirthR: 'calf', neckGirth: 'neck', insideLegHeight: 'inseam' };

/**
 * Bodygram Platform API. Written from public documentation extracts, without access to the service: check the header
 * format and field names against your account's documentation before relying on it.
 */
export const bodygramProvider: BodyScanProvider = {
  id: 'bodygram', label: 'Bodygram',
  available: () => !!env.bodygram,
  async measure({ basics, age, scanAs, front, right }) {
    const c = env.bodygram!;
    const r = await fetch(`${c.base}/api/orgs/${encodeURIComponent(c.org)}/scans`, {
      method: 'POST', headers: { authorization: c.key, 'content-type': 'application/json' }, signal: AbortSignal.timeout(60_000),
      body: JSON.stringify({ photoScan: { age, gender: scanAs, height: Math.round(basics.heightCm * 10), weight: Math.round(basics.weightKg * 1000), frontPhoto: Buffer.from(front.data).toString('base64'), rightPhoto: Buffer.from(right.data).toString('base64') } }),
    });
    const j = (await r.json().catch(() => null)) as { entry?: { status?: string; measurements?: { name: string; unit: string; value: number }[] } } | null;
    if (!r.ok || j?.entry?.status !== 'success' || !j.entry.measurements?.length) throw new Error(`Body scan service answered ${r.status}`);
    const measurements: BodyScanResult['measurements'] = {};
    for (const m of j.entry.measurements) { const k = BODYGRAM[m.name]; if (k && m.unit === 'mm' && m.value > 100) measurements[k] = Math.round(m.value) / 10; }
    return { measurements, provider: this.id };
  },
};
export const bodyScanProvider = (): BodyScanProvider | null => [bodygramProvider].find((p) => p.available()) ?? null;
