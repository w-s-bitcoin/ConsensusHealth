import {
  adjacentProposals,
  listEnabledProposals,
  parseProposalFromPathname,
  proposalPath,
  resolveLandingProposalId,
  resolveProposalId,
  type ProposalConfig,
  type ProposalId,
} from "../config/proposals";
import { isOverviewPath, OVERVIEW_PATH } from "./consensusOverview";

/** Galaxy for the current location (landing for `/` and unknown paths). */
export function readProposalIdFromLocation(catalog?: ProposalConfig[]): ProposalId {
  if (typeof window === "undefined") return resolveLandingProposalId(catalog);
  return parseProposalFromPathname(window.location.pathname, catalog);
}

export function readShowOverviewFromLocation(): boolean {
  if (typeof window === "undefined") return false;
  return isOverviewPath(window.location.pathname);
}

export function writeProposalIdToLocation(
  id: ProposalId,
  replace = false,
  catalog?: ProposalConfig[]
): void {
  if (typeof window === "undefined") return;
  const next = proposalPath(id, catalog);
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const target = `${next}${window.location.search}${window.location.hash}`;
  if (current === target) return;
  if (replace) window.history.replaceState({ proposalId: id }, "", target);
  else window.history.pushState({ proposalId: id }, "", target);
}

export function writeOverviewToLocation(replace = false): void {
  if (typeof window === "undefined") return;
  const current = `${window.location.pathname}${window.location.search}${window.location.hash}`;
  const target = `${OVERVIEW_PATH}${window.location.search}${window.location.hash}`;
  if (current === target) return;
  if (replace) window.history.replaceState({ overview: true }, "", target);
  else window.history.pushState({ overview: true }, "", target);
}

export function getAdjacent(id: ProposalId, catalog?: ProposalConfig[]) {
  return adjacentProposals(id, catalog);
}

export function normalizeIncomingProposalId(
  raw: unknown,
  _allowMultiGalaxy: boolean,
  catalog?: ProposalConfig[]
): ProposalId {
  const list = listEnabledProposals(catalog);
  const landing = resolveLandingProposalId(list);
  const id = resolveProposalId(raw, list, landing);
  if (list.some((p) => p.id === id)) return id;
  return landing;
}
