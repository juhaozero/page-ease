import type { RuntimeCandidateSummary } from "../messages/runtime-messages";

export const MAX_VISIBLE_CANDIDATES = 3;

export interface HiddenCandidateView {
  id: string;
  kind: RuntimeCandidateSummary["kind"];
  areaRatio: number;
  index: number;
}

export type CandidateListItem =
  | {
      type: "candidate";
      key: string;
      candidate: RuntimeCandidateSummary;
    }
  | {
      type: "hidden";
      key: string;
      kind: RuntimeCandidateSummary["kind"];
      areaRatio: number;
    };

export function buildCandidateItems(
  candidates: readonly RuntimeCandidateSummary[],
  hidden: HiddenCandidateView | null,
): CandidateListItem[] {
  const items: CandidateListItem[] = candidates.map((candidate) => ({
    type: "candidate",
    key: candidate.id,
    candidate,
  }));
  if (!hidden) return items;

  const insertAt = Math.min(Math.max(hidden.index, 0), items.length);
  items.splice(insertAt, 0, {
    type: "hidden",
    key: `hidden-${hidden.id}`,
    kind: hidden.kind,
    areaRatio: hidden.areaRatio,
  });
  return items;
}

export function getVisibleCandidateItems(
  items: readonly CandidateListItem[],
  showAll: boolean,
): CandidateListItem[] {
  return showAll ? [...items] : items.slice(0, MAX_VISIBLE_CANDIDATES);
}

export function countMoreCandidateItems(totalItems: number): number {
  return Math.max(0, totalItems - MAX_VISIBLE_CANDIDATES);
}
