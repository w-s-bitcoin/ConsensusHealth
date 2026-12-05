/** Paint-only marker: never participates in avatar sizing, layout or hit testing. */
export function drawExplanationBadge(
  ctx: CanvasRenderingContext2D,
  explanation: { canonical_url?: string } | null | undefined,
  x: number,
  y: number,
  side: number,
  scale = 1,
): boolean {
  if (!explanation?.canonical_url || ![x, y, side, scale].every(Number.isFinite) || side <= 0 || scale <= 0) return false;
  const size = Math.min(16 / scale, side * 0.38);
  const inset = Math.min(2 / scale, side * 0.06);
  ctx.save();
  ctx.translate(x + side - size - inset, y + side - size - inset);
  ctx.scale(size, size);
  // A dark circular backing keeps the white speech bubble legible on any photo.
  ctx.fillStyle = "#0f172a";
  ctx.beginPath();
  ctx.arc(0.5, 0.5, 0.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#f1f5f9";
  ctx.beginPath();
  ctx.moveTo(0.2, 0.23);
  ctx.lineTo(0.8, 0.23);
  ctx.lineTo(0.8, 0.65);
  ctx.lineTo(0.47, 0.65);
  ctx.lineTo(0.27, 0.82);
  ctx.lineTo(0.27, 0.65);
  ctx.lineTo(0.2, 0.65);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  return true;
}
