import React, { useEffect, useMemo, useRef, useState } from "react";
import { stanceLabels } from "../config/proposalPresentation";
import {
  assertHaloAvatarAdmin,
  haloAvatarFilename,
  haloColorForStance,
  isHaloAvatarAdmin,
  normalizeHaloStance,
} from "../utils/haloAvatarAdmin";
import {
  HALO_AVATAR_OUTPUT_SIZE,
  haloAvatarPngFile,
  loadHaloAvatarImage,
  renderHaloAvatarPngBlob,
} from "../utils/haloAvatarCanvas";

function accountHandle(user) {
  return String(user?.handle ?? user?.username ?? user?.screen_name ?? "")
    .trim()
    .replace(/^@+/, "")
    .toLowerCase();
}

/**
 * Compact admin-only modal: preview + download a stance-halo PNG of the
 * current consensus.health avatar. Canvas work starts only after open.
 */
export function HaloAvatarModal({
  open,
  onClose,
  user,
  avatarSrc,
  stance,
  /** Active proposal; drives the stance label and (for topics) the white middle answer. */
  proposal = null,
}) {
  const [previewUrl, setPreviewUrl] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const revokePreviewRef = useRef(null);

  const stanceKey = useMemo(() => normalizeHaloStance(stance), [stance]);
  const haloColor = useMemo(() => haloColorForStance(stanceKey, proposal), [stanceKey, proposal]);
  const labels = useMemo(() => stanceLabels(proposal), [proposal]);
  const downloadName = useMemo(
    () => haloAvatarFilename(stanceKey, accountHandle(user)),
    [stanceKey, user]
  );

  useEffect(() => {
    if (!open) return undefined;
    let cancelled = false;

    async function buildPreview() {
      setError("");
      setBusy(true);
      try {
        assertHaloAvatarAdmin(user);
        if (!avatarSrc) throw new Error("No avatar URL is available for export.");
        const img = await loadHaloAvatarImage(avatarSrc);
        if (cancelled) return;
        const blob = await renderHaloAvatarPngBlob({
          image: img,
          stanceColor: haloColor,
          size: HALO_AVATAR_OUTPUT_SIZE,
        });
        if (cancelled) return;
        if (revokePreviewRef.current) revokePreviewRef.current();
        // Named File + object URL used by the <a download> control (no async on click).
        const file = haloAvatarPngFile(blob, downloadName);
        const url = URL.createObjectURL(file);
        revokePreviewRef.current = () => URL.revokeObjectURL(url);
        setPreviewUrl(url);
      } catch (err) {
        if (!cancelled) {
          setPreviewUrl("");
          setError(err?.message || "Unable to prepare halo avatar preview.");
        }
      } finally {
        if (!cancelled) setBusy(false);
      }
    }

    buildPreview();
    return () => {
      cancelled = true;
    };
  }, [open, user, avatarSrc, haloColor, downloadName]);

  useEffect(() => {
    if (open) return undefined;
    if (revokePreviewRef.current) {
      revokePreviewRef.current();
      revokePreviewRef.current = null;
    }
    setPreviewUrl("");
    setError("");
    setBusy(false);
    return undefined;
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  if (!isHaloAvatarAdmin(user)) return null;

  function onDownloadClick(e) {
    setError("");
    try {
      assertHaloAvatarAdmin(user);
      if (!previewUrl) {
        e.preventDefault();
        setError("Preview is not ready yet. Wait a moment and try again.");
      }
      // Do not await anything here. Native <a download={name} href={blobUrl}>
      // must run under the user gesture or Chrome saves as "untitled".
    } catch (err) {
      e.preventDefault();
      setError(err?.message || "Unable to download halo avatar PNG.");
    }
  }

  return (
    <div
      style={styles.backdrop}
      onClick={() => onClose?.()}
      role="presentation"
    >
      <div
        style={styles.card}
        role="dialog"
        aria-modal="true"
        aria-label="Download Halo Avatar"
        onClick={(e) => e.stopPropagation()}
      >
        <div style={styles.headerRow}>
          <div>
            <div style={styles.title}>Download Halo Avatar</div>
            <div style={styles.subtitle}>
              {labels[stanceKey]} halo · {HALO_AVATAR_OUTPUT_SIZE}×{HALO_AVATAR_OUTPUT_SIZE} PNG
            </div>
          </div>
          <button type="button" className="toolbarBtn" onClick={() => onClose?.()} aria-label="Close">
            Close
          </button>
        </div>

        <div style={styles.previewWrap}>
          {previewUrl ? (
            <img
              src={previewUrl}
              alt={`Halo avatar preview (${downloadName})`}
              style={styles.previewImg}
            />
          ) : (
            <div style={styles.previewPlaceholder}>
              {busy ? "Preparing preview…" : "Preview unavailable"}
            </div>
          )}
        </div>

        <div style={styles.metaRow}>
          <span style={{ ...styles.swatch, background: haloColor }} aria-hidden="true" />
          <span style={styles.metaText}>Stance color: {labels[stanceKey]}</span>
        </div>

        {error ? (
          <div style={styles.error} role="alert">
            {error}
          </div>
        ) : null}

        <div style={styles.actions}>
          {/*
            Real anchor + download attribute under the user click. Async regenerate
            after await loses user activation and Chrome saves as "untitled".
          */}
          <a
            className="toolbarBtn toolbarBtn--primary"
            href={previewUrl || "#"}
            download={downloadName}
            aria-disabled={busy || !previewUrl ? "true" : "false"}
            onClick={onDownloadClick}
            style={{
              ...styles.downloadLink,
              opacity: busy || !previewUrl ? 0.55 : 1,
              pointerEvents: busy || !previewUrl ? "none" : "auto",
            }}
          >
            {busy ? "Working…" : "Download PNG"}
          </a>
        </div>
      </div>
    </div>
  );
}

const styles = {
  backdrop: {
    position: "fixed",
    inset: 0,
    zIndex: 240,
    background: "rgba(2, 6, 23, 0.72)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    padding: 16,
  },
  card: {
    width: "min(420px, 100%)",
    borderRadius: 16,
    border: "1px solid rgba(255,255,255,0.12)",
    background: "rgba(15,23,42,0.96)",
    boxShadow: "0 24px 64px rgba(0,0,0,0.55)",
    padding: 16,
    display: "grid",
    gap: 14,
  },
  headerRow: {
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: 12,
  },
  title: {
    fontWeight: 800,
    fontSize: 15,
    color: "#f8fafc",
  },
  subtitle: {
    marginTop: 4,
    fontSize: 12,
    color: "rgba(226,232,240,0.72)",
  },
  previewWrap: {
    display: "flex",
    justifyContent: "center",
    padding: "8px 0",
  },
  previewImg: {
    width: 220,
    height: 220,
    // Full-bleed square export; circular crop mirrors how X displays it.
    borderRadius: "50%",
    objectFit: "cover",
    background: "transparent",
  },
  previewPlaceholder: {
    width: 220,
    height: 220,
    borderRadius: "50%",
    border: "1px dashed rgba(255,255,255,0.18)",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: "rgba(226,232,240,0.7)",
    fontSize: 12,
    textAlign: "center",
    padding: 16,
  },
  metaRow: {
    display: "flex",
    alignItems: "center",
    gap: 8,
  },
  swatch: {
    width: 12,
    height: 12,
    borderRadius: 999,
    boxShadow: "0 0 0 1px rgba(255,255,255,0.2)",
  },
  metaText: {
    fontSize: 12,
    color: "rgba(226,232,240,0.82)",
    fontWeight: 700,
  },
  error: {
    borderRadius: 10,
    border: "1px solid rgba(251,113,133,0.35)",
    background: "rgba(127,29,29,0.35)",
    color: "#fecdd3",
    fontSize: 12,
    padding: "10px 12px",
  },
  actions: {
    display: "flex",
    justifyContent: "flex-end",
  },
  downloadLink: {
    textDecoration: "none",
    display: "inline-flex",
    alignItems: "center",
    justifyContent: "center",
  },
};
