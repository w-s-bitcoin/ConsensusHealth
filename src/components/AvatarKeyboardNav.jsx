import { useEffect, useId, useState } from "react";

/**
 * Keyboard access to canvas avatars: one tab stop (a listbox) whose options are
 * the visible avatars. Arrow keys / Home / End move a drawn focus ring on the
 * canvas (via onActiveChange); Enter or Space opens the same details as a click.
 * Never takes focus on its own and only handles its own keys.
 */
export default function AvatarKeyboardNav({ options, selectedKey, onActivate, onActiveChange, label, hintRef }) {
  const [active, setActive] = useState(null);
  const [focused, setFocused] = useState(false);
  const idBase = useId();
  const optionId = (key) => `${idBase}-avatar-${key}`;
  const fallback = options.some((o) => o.key === selectedKey) ? selectedKey : options[0]?.key ?? null;
  // The remembered avatar may leave the roster (filters, edits); fall back deterministically.
  const current = active != null && options.some((o) => o.key === active) ? active : fallback;

  // Mirror the focused avatar to the canvas focus ring (an external system).
  useEffect(() => {
    onActiveChange(focused ? current : null);
  }, [focused, current, onActiveChange]);

  function onKeyDown(e) {
    if (!options.length || e.altKey || e.ctrlKey || e.metaKey) return;
    const i = Math.max(0, options.findIndex((o) => o.key === current));
    let next = null;
    switch (e.key) {
      case "ArrowRight":
      case "ArrowDown":
        next = options[Math.min(options.length - 1, i + 1)].key;
        break;
      case "ArrowLeft":
      case "ArrowUp":
        next = options[Math.max(0, i - 1)].key;
        break;
      case "Home":
        next = options[0].key;
        break;
      case "End":
        next = options[options.length - 1].key;
        break;
      case "Enter":
      case " ":
        e.preventDefault();
        if (current != null) onActivate(current);
        return;
      default:
        return;
    }
    e.preventDefault();
    setActive(next);
  }

  const currentOption = focused && current != null ? options.find((o) => o.key === current) : null;

  return (
    <>
    <div
      className="avatarKeyboardNav"
      role="listbox"
      aria-label={label}
      tabIndex={options.length ? 0 : -1}
      aria-activedescendant={focused && current != null ? optionId(current) : undefined}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onKeyDown={onKeyDown}
    >
      {options.map((o) => (
        <div
          key={o.key}
          id={optionId(o.key)}
          role="option"
          aria-selected={o.key === selectedKey}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onActivate(o.key)}
        >
          {o.label}
        </div>
      ))}
    </div>
    {currentOption ? (
      // Sighted keyboard users always see what is focused, even when the avatar
      // is culled or panned off screen (draw() sets data-offscreen).
      <div ref={hintRef} className="avatarKeyboardNav__hint" aria-hidden="true" data-offscreen="0">
        <span className="avatarKeyboardNav__hintLabel">{currentOption.label}</span>
        <span className="avatarKeyboardNav__hintKeys">Enter to open · arrows to move</span>
        <span className="avatarKeyboardNav__hintOff">Off screen — zoom out or pan to see it</span>
      </div>
    ) : null}
    </>
  );
}
