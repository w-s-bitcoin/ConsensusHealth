/** Screen-space captions only: never feeds back into layout, camera fit or avatar sizes. */
import type { StanceKey } from "../config/proposalPresentation";

export const CLOUD_LABEL_FONT = "600 12px system-ui, sans-serif";
export const CLOUD_LABEL_HEIGHT = 16;
const EDGE = 8;
const GAP = 10;

type Avatar = { x: number; y: number; side: number; stance: StanceKey };
type Rect = { x: number; y: number; width: number; height: number };
export type CloudLabel = Rect & { stance: StanceKey; text: string };

export function placeCloudLabels(
  avatars: readonly Avatar[],
  width: number,
  height: number,
  text: Record<StanceKey, string>,
  measure: (text: string) => number,
): CloudLabel[] {
  const valid = avatars.filter((a) =>
    [a.x, a.y, a.side].every(Number.isFinite) && a.side > 0);
  const obstacles: Rect[] = valid.map((a) => ({ x: a.x, y: a.y, width: a.side, height: a.side }));
  const result: CloudLabel[] = [];
  for (const stance of ["against", "neutral", "approve"] as const) {
    const group = valid.filter((a) => a.stance === stance);
    if (!group.length) continue;
    const left = Math.min(...group.map((a) => a.x));
    const right = Math.max(...group.map((a) => a.x + a.side));
    const top = Math.min(...group.map((a) => a.y));
    // Centre over the visible avatar area, not the two most extreme portraits:
    // a tiny outlier should not pull the caption away from the cloud's bulk.
    const maxSide = Math.max(...group.map((a) => a.side));
    let weightedX = 0;
    let totalWeight = 0;
    for (const a of group) {
      const weight = (a.side / maxSide) ** 2;
      weightedX += (a.x + a.side / 2) * weight;
      totalWeight += weight;
    }
    const centerX = weightedX / totalWeight;
    // Let captions leave the viewport with their cloud, rather than pinning them
    // over unrelated content while the user pans/zooms.
    if (right <= 0 || left >= width || top >= height) continue;
    const labelWidth = Math.ceil(measure(text[stance]));
    if (!(labelWidth > 0) || labelWidth > width - EDGE * 2) continue;
    const label: CloudLabel = {
      stance, text: text[stance], width: labelWidth, height: CLOUD_LABEL_HEIGHT,
      x: Math.max(EDGE, Math.min(width - EDGE - labelWidth, centerX - labelWidth / 2)),
      y: top - GAP - CLOUD_LABEL_HEIGHT,
    };
    // Closely spaced tiny clouds can have wider captions than portraits. Move
    // only the caption upward until it clears other captions and avatar bodies.
    const occupied = [...obstacles, ...result];
    for (let i = 0; i <= occupied.length; i++) {
      const hits = occupied.filter((r) =>
        label.x < r.x + r.width + 4 && label.x + label.width + 4 > r.x &&
        label.y < r.y + r.height + 4 && label.y + label.height + 4 > r.y);
      if (!hits.length) break;
      label.y = Math.min(...hits.map((r) => r.y)) - GAP - label.height;
    }
    if (label.y >= EDGE && label.y + label.height <= height - EDGE) result.push(label);
  }
  return result;
}
