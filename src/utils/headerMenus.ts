/**
 * Pure helpers for header menus, search and Escape ownership. Parts of the
 * behaviour (search close control, Enter-to-select, Options viewport clamp,
 * Escape-to-deselect) were proposed in contributor PR #3 (w-s-bitcoin); the
 * ownership rules here are stricter than that PR.
 */

/**
 * Horizontal shift that brings [left, right] inside [margin, viewportWidth -
 * margin]. A box wider than the room is aligned to the left margin.
 */
export function clampIntoViewportDx(left: number, right: number, viewportWidth: number, margin = 8): number {
  if (![left, right, viewportWidth].every(Number.isFinite)) return 0;
  let dx = 0;
  if (right + dx > viewportWidth - margin) dx = viewportWidth - margin - right;
  if (left + dx < margin) dx = margin - left;
  return dx;
}

/**
 * Enter in search selects only a result that is in the CURRENT result list: the
 * hovered handle if it is still listed, else the first result. A stale hover
 * (from an earlier query) or an empty list selects nothing.
 */
export function pickSearchEnterResult(hovered: string | null | undefined, results: readonly string[]): string | null {
  if (!results.length) return null;
  if (hovered && results.includes(hovered)) return hovered;
  return results[0] ?? null;
}

export type EscapeOwnerState = {
  /** The key event was already handled by an owner (preventDefault). */
  defaultPrevented: boolean;
  /** The event target is a text control (input, textarea, select, contentEditable). */
  targetIsTextControl: boolean;
  /** Any open dialog, menu, disclosure, search or hover card. */
  ownersOpen: readonly boolean[];
};

/**
 * Escape deselects the selected avatar only when nothing else owns the key:
 * dialogs, menus, disclosures, search, hover/history cards and text controls
 * handle (and consume) Escape first.
 */
export function escapeMayDeselect(state: EscapeOwnerState): boolean {
  if (state.defaultPrevented) return false;
  if (state.targetIsTextControl) return false;
  return !state.ownersOpen.some(Boolean);
}

export function isTextControl(target: unknown): boolean {
  const el = target as { tagName?: string; isContentEditable?: boolean } | null;
  if (!el) return false;
  if (el.isContentEditable) return true;
  return /^(INPUT|TEXTAREA|SELECT)$/.test(String(el.tagName || "").toUpperCase());
}
