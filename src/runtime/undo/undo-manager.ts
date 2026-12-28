export type UndoEntrySource = "rules" | "manual";

export interface UndoEntry {
  id: string;
  label?: string;
  source: UndoEntrySource;
  undo(): boolean | void;
}

export interface UndoResult {
  status: "undone" | "nothing-to-undo" | "undo-failed";
  entryId?: string;
  label?: string;
}

const MAX_UNDO_ENTRIES = 50;

export class UndoManager {
  private readonly entries: UndoEntry[] = [];
  private sequence = 0;

  push(entry: Omit<UndoEntry, "id">): string {
    const id = `undo-${++this.sequence}`;
    this.entries.push({ ...entry, id });
    if (this.entries.length > MAX_UNDO_ENTRIES) {
      this.entries.splice(0, this.entries.length - MAX_UNDO_ENTRIES);
    }
    return id;
  }

  size(): number {
    return this.entries.length;
  }

  undoLast(): UndoResult {
    const entry = this.entries.pop();
    if (!entry) return { status: "nothing-to-undo" };
    return this.runUndo(entry);
  }

  /**
   * Undo matched entries in LIFO order, e.g. all rule-applied modifications
   * when a site is paused or a rule set is refreshed.
   */
  undoMatching(predicate: (entry: UndoEntry) => boolean): UndoResult[] {
    const results: UndoResult[] = [];
    for (let index = this.entries.length - 1; index >= 0; index -= 1) {
      const entry = this.entries[index];
      if (!entry || !predicate(entry)) continue;
      this.entries.splice(index, 1);
      results.push(this.runUndo(entry));
    }
    return results;
  }

  private runUndo(entry: UndoEntry): UndoResult {
    try {
      const result = entry.undo();
      if (result === false) {
        return {
          status: "undo-failed",
          entryId: entry.id,
          label: entry.label,
        };
      }
      return { status: "undone", entryId: entry.id, label: entry.label };
    } catch {
      return {
        status: "undo-failed",
        entryId: entry.id,
        label: entry.label,
      };
    }
  }
}
