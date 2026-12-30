// Batas dunia: tembok beton bergaris di sekeliling kota.
import { box } from './BuildingFactory.js';

export const BOUND = 301;
const THICKNESS = 3;

export function isOutOfBounds(x, z) {
  return !Number.isFinite(x) || !Number.isFinite(z) || Math.abs(x) > BOUND + 2 || Math.abs(z) > BOUND + 2;
}

export function buildWorldBounds(batcher, collision) {
  const outer = BOUND + THICKNESS;
  collision.addBox(-outer, outer, BOUND, outer, 4);
  collision.addBox(-outer, outer, -outer, -BOUND, 4);
  collision.addBox(BOUND, outer, -outer, outer, 4);
  collision.addBox(-outer, -BOUND, -outer, outer, 4);

  const step = 6;
  for (let p = -BOUND; p < BOUND; p += step) {
    const color = Math.round((p + BOUND) / step) % 2 ? '#c7cbd1' : '#b3261e';
    const c = p + step / 2;
    for (const side of [-1, 1]) {
      const edge = side * (BOUND + 0.6);
      batcher.add('paint', box(step, 1.2, 1.2, c, 0.6, edge, color), c, edge);
      batcher.add('paint', box(1.2, 1.2, step, edge, 0.6, c, color), edge, c);
    }
  }
}
