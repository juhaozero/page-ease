import { describe, expect, it } from "vitest";

import { UndoManager } from "./undo-manager";

describe("undo manager", () => {
  it("undoes entries in LIFO order and reports empty state", () => {
    const manager = new UndoManager();
    const calls: string[] = [];

    expect(manager.undoLast()).toEqual({ status: "nothing-to-undo" });
    manager.push({
      label: "first",
      source: "rules",
      undo: () => {
        calls.push("first");
      },
    });
    manager.push({
      label: "second",
      source: "manual",
      undo: () => {
        calls.push("second");
      },
    });

    expect(manager.size()).toBe(2);
    expect(manager.undoLast()).toMatchObject({
      status: "undone",
      label: "second",
    });
    expect(manager.undoLast()).toMatchObject({
      status: "undone",
      label: "first",
    });
    expect(calls).toEqual(["second", "first"]);
    expect(manager.undoLast()).toEqual({ status: "nothing-to-undo" });
  });

  it("undoes only matching sources and leaves manual entries intact", () => {
    const manager = new UndoManager();
    const calls: string[] = [];

    manager.push({
      label: "rule-1",
      source: "rules",
      undo: () => {
        calls.push("rule-1");
      },
    });
    manager.push({
      label: "manual",
      source: "manual",
      undo: () => {
        calls.push("manual");
      },
    });
    manager.push({
      label: "rule-2",
      source: "rules",
      undo: () => {
        calls.push("rule-2");
      },
    });

    const results = manager.undoMatching((entry) => entry.source === "rules");
    expect(results.map((result) => result.status)).toEqual([
      "undone",
      "undone",
    ]);
    expect(calls).toEqual(["rule-2", "rule-1"]);
    expect(manager.size()).toBe(1);
    expect(manager.undoLast()).toMatchObject({
      status: "undone",
      label: "manual",
    });
  });

  it("reports failed undo callbacks without throwing", () => {
    const manager = new UndoManager();
    manager.push({
      label: "throws",
      source: "rules",
      undo: () => {
        throw new Error("boom");
      },
    });
    manager.push({
      label: "returns false",
      source: "rules",
      undo: () => false,
    });

    expect(manager.undoLast()).toMatchObject({
      status: "undo-failed",
      label: "returns false",
    });
    expect(manager.undoLast()).toMatchObject({
      status: "undo-failed",
      label: "throws",
    });
    expect(manager.size()).toBe(0);
  });

  it("bounds stored entries", () => {
    const manager = new UndoManager();
    for (let index = 0; index < 60; index += 1) {
      manager.push({ source: "rules", undo: () => undefined });
    }
    expect(manager.size()).toBe(50);
  });
});
