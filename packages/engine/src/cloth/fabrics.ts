import type { Fabric } from './sim.ts';

/** How far, in cm, the chambers of a quilted garment bulge out over its cloth. */
export const PADDING = 1.7;

/** Physical presets. Values are tuned by eye against typical drape, not measured on fabric samples. */
export const FABRICS = {
  jersey: { stretch: 0.72, bend: 0.22, friction: 0.4, thickness: 0.4 },
  heavyJersey: { stretch: 0.8, bend: 0.36, friction: 0.4, thickness: 0.45 },
  rib: { stretch: 0.45, bend: 0.25, friction: 0.45, thickness: 0.4 },
  fleece: { stretch: 0.78, bend: 0.48, friction: 0.45, thickness: 0.6 },
  knit: { stretch: 0.62, bend: 0.42, friction: 0.5, thickness: 0.6 },
  poplin: { stretch: 0.97, bend: 0.4, friction: 0.35, thickness: 0.4 },
  denim: { stretch: 1, bend: 0.62, friction: 0.45, thickness: 0.5 },
  twill: { stretch: 0.97, bend: 0.5, friction: 0.42, thickness: 0.45 },
  wool: { stretch: 0.93, bend: 0.56, friction: 0.45, thickness: 0.6 },
  nylon: { stretch: 0.97, bend: 0.5, friction: 0.25, thickness: 0.5 },
  puffer: { stretch: 0.9, bend: 0.7, friction: 0.35, thickness: 1.3 },
  leather: { stretch: 1, bend: 0.72, friction: 0.45, thickness: 0.55 },
  satin: { stretch: 0.92, bend: 0.08, friction: 0.15, thickness: 0.35 },
} satisfies Record<string, Fabric>;
export type FabricName = keyof typeof FABRICS;
