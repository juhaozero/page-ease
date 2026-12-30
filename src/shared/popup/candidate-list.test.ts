import { describe, expect, it } from "vitest";

import type { RuntimeCandidateSummary } from "../messages/runtime-messages";
import {
  buildCandidateItems,
  countMoreCandidateItems,
  getVisibleCandidateItems,
  MAX_VISIBLE_CANDIDATES,
  type HiddenCandidateView,
} from "./candidate-list";

function candidate(
  id: string,
  overrides: Partial<RuntimeCandidateSummary> = {},
): RuntimeCandidateSummary {
  return {
    id,
    kind: "dialog-prompt",
    confidence: "medium",
    areaRatio: 0.12,
    autoEligible: false,
    ...overrides,
  };
}

function hidden(
  overrides: Partial<HiddenCandidateView> = {},
): HiddenCandidateView {
  return {
    id: "candidate-1",
    kind: "blocking-overlay",
    areaRatio: 0.34,
    index: 1,
    ...overrides,
  };
}

describe("popup candidate list", () => {
  it("wraps remaining candidates in order", () => {
    const items = buildCandidateItems(
      [candidate("candidate-1"), candidate("candidate-2")],
      null,
    );
    expect(items.map((item) => item.type)).toEqual(["candidate", "candidate"]);
    expect(items.map((item) => item.key)).toEqual([
      "candidate-1",
      "candidate-2",
    ]);
  });

  it("inserts the hidden confirmation at the original position", () => {
    const items = buildCandidateItems(
      [candidate("candidate-2"), candidate("candidate-3")],
      hidden(),
    );
    expect(items.map((item) => item.key)).toEqual([
      "candidate-2",
      "hidden-candidate-1",
      "candidate-3",
    ]);
    expect(items[1]).toMatchObject({
      type: "hidden",
      kind: "blocking-overlay",
      areaRatio: 0.34,
    });
  });

  it("clamps the hidden position when the list shrinks", () => {
    const items = buildCandidateItems(
      [candidate("candidate-2")],
      hidden({ index: 9 }),
    );
    expect(items.map((item) => item.type)).toEqual(["candidate", "hidden"]);
    expect(buildCandidateItems([], hidden({ index: -4 }))[0]?.type).toBe(
      "hidden",
    );
  });

  it("shows three items at a time and expands on request", () => {
    const candidates = Array.from({ length: 7 }, (_, index) =>
      candidate(`candidate-${index + 1}`),
    );
    const items = buildCandidateItems(candidates, null);
    const visible = getVisibleCandidateItems(items, false);
    expect(visible).toHaveLength(MAX_VISIBLE_CANDIDATES);
    expect(visible.map((item) => item.key)).toEqual([
      "candidate-1",
      "candidate-2",
      "candidate-3",
    ]);
    expect(getVisibleCandidateItems(items, true)).toHaveLength(7);
  });

  it("keeps an inline hidden row inside the first three visible items", () => {
    const items = buildCandidateItems(
      [candidate("candidate-1"), candidate("candidate-3")],
      hidden({ index: 0 }),
    );
    const visible = getVisibleCandidateItems(items, false);
    expect(visible.map((item) => item.key)).toEqual([
      "hidden-candidate-1",
      "candidate-1",
      "candidate-3",
    ]);
  });

  it("counts only items beyond the first three", () => {
    expect(countMoreCandidateItems(0)).toBe(0);
    expect(countMoreCandidateItems(3)).toBe(0);
    expect(countMoreCandidateItems(4)).toBe(1);
    expect(countMoreCandidateItems(7)).toBe(4);
  });
});
