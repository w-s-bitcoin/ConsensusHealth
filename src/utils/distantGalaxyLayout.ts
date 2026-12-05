/**
 * Fixed distant-galaxy placement by proposal ID.
 * Slots never reshuffle when the active proposal changes — only the active
 * BIP’s button is hidden; the other galaxies stay put.
 */

export type DistantGalaxyPose = {
  x: number;
  y: number;
  scale: number;
  rotate: number;
};

/** Canonical row-major slots for the known galaxies (percent of viewport). */
export const CANONICAL_DISTANT_SLOTS: Record<string, DistantGalaxyPose> = {
  bip110: { x: 7, y: 17, scale: 0.72, rotate: -3.2 }, // top-left
  bip54: { x: 93, y: 17, scale: 0.68, rotate: 2.4 }, // top-right
  bip448: { x: 7, y: 36, scale: 0.7, rotate: 4.1 }, // second row, left
  bip460: { x: 93, y: 36, scale: 0.66, rotate: -2.8 }, // second row, right
  // Non-BIP landing topic: third row, left. Added without moving the four BIP slots.
  "quantum-freeze": { x: 7, y: 55, scale: 0.7, rotate: -1.6 },
};

/** Extra row-major slots for future BIPs; canonical slots never move. */
const FALLBACK_DISTANT_SLOTS: DistantGalaxyPose[] = [
  { x: 7, y: 55, scale: 0.64, rotate: 1.2 },
  { x: 93, y: 55, scale: 0.62, rotate: -1.5 },
  { x: 7, y: 74, scale: 0.6, rotate: 2.8 },
  { x: 93, y: 74, scale: 0.6, rotate: -2.2 },
];

function hashSeed(text: string): number {
  return [...text].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
}

/**
 * Pose for a proposal. Index is ignored — positions are ID-stable only.
 * Unknown BIPs get a deterministic fallback that does not move the canonical four.
 */
export function distantLayout(proposalId: unknown, _index?: number): DistantGalaxyPose {
  const id = String(proposalId ?? "")
    .trim()
    .toLowerCase();
  const canonical = CANONICAL_DISTANT_SLOTS[id];
  if (canonical) return { ...canonical };

  const seed = hashSeed(id || "unknown");
  const slot = FALLBACK_DISTANT_SLOTS[seed % FALLBACK_DISTANT_SLOTS.length]!;
  // Tiny per-id jitter inside the fallback cell so two unknowns don’t stack.
  const xJitter = ((seed % 7) - 3) * 0.35;
  const yJitter = ((Math.floor(seed / 7) % 7) - 3) * 0.35;
  return {
    x: Math.min(93, Math.max(7, slot.x + xJitter)),
    y: Math.min(86, Math.max(12, slot.y + yJitter)),
    scale: slot.scale,
    rotate: slot.rotate + ((seed % 5) - 2) * 0.4,
  };
}
