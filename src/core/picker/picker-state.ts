export type PickerStateName =
  "idle" | "selecting" | "preview" | "applied" | "saved";

export type PickerEventName =
  "start" | "select" | "back" | "cancel" | "hide-once" | "save-rule" | "close";

export const pickerStateEvents: readonly PickerEventName[] = [
  "start",
  "select",
  "back",
  "cancel",
  "hide-once",
  "save-rule",
  "close",
];

export function transitionPickerState(
  state: PickerStateName,
  event: PickerEventName,
): PickerStateName | null {
  switch (state) {
    case "idle":
      return event === "start" ? "selecting" : null;
    case "selecting":
      if (event === "select") return "preview";
      if (event === "cancel") return "idle";
      return null;
    case "preview":
      if (event === "back") return "selecting";
      if (event === "hide-once") return "applied";
      if (event === "save-rule") return "saved";
      if (event === "cancel") return "idle";
      return null;
    case "applied":
    case "saved":
      return event === "close" || event === "cancel" ? "idle" : null;
    default:
      return null;
  }
}
