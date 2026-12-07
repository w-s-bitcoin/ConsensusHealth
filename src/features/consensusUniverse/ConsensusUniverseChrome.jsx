import React from "react";
import { GalaxyHeaderNav } from "../../components/GalaxyHeaderNav";
import { GalaxyTravelOverlay } from "../../components/GalaxyTravelOverlay";

/** Lazy-loaded multi-galaxy chrome (header + overlays). */
export default function ConsensusUniverseChrome({
  slot,
  proposalId,
  catalog,
  disabled,
  onNavigate,
  onOverview,
  onPrefetch,
  reducedMotion,
  parallaxRef,
  travel,
  fromProposal,
  toProposal,
}) {
  if (slot === "header") {
    return (
      <GalaxyHeaderNav
        proposalId={proposalId}
        catalog={catalog}
        disabled={disabled}
        onNavigate={onNavigate}
        onOverview={onOverview}
        onPrefetch={onPrefetch}
      />
    );
  }

  return (
    <>
      {/* Background galaxy shortcuts were removed (owner decision 2026-12-07); every
          galaxy stays reachable from the header dropdown and the Overview. */}
      <div ref={parallaxRef} className="galaxyParallaxLayer" aria-hidden="true" />
      <GalaxyTravelOverlay
        active={Boolean(travel)}
        fromProposal={fromProposal}
        toProposal={toProposal}
        progress={travel?.progress || 0}
        reducedMotion={reducedMotion}
      />
    </>
  );
}
