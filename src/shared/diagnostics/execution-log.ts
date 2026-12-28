export type ExecutionStatus = "applied" | "skipped" | "failed";

export interface ExecutionLogEntry {
  timestamp: number;
  host: string;
  ruleId?: string;
  actionId?: string;
  status: ExecutionStatus;
  code: string;
}

export const MAX_EXECUTION_LOGS = 100;

export function parseExecutionLogEntry(
  value: unknown,
): ExecutionLogEntry | null {
  if (!isRecord(value)) return null;
  if (
    typeof value.timestamp !== "number" ||
    !Number.isFinite(value.timestamp) ||
    value.timestamp < 0
  ) {
    return null;
  }
  if (!isSafeText(value.host, 260)) return null;
  if (!isExecutionStatus(value.status)) return null;
  if (!isSafeText(value.code, 100)) return null;

  const entry: ExecutionLogEntry = {
    timestamp: value.timestamp,
    host: value.host,
    status: value.status,
    code: value.code,
  };

  if (value.ruleId !== undefined) {
    if (!isSafeText(value.ruleId, 100)) return null;
    entry.ruleId = value.ruleId;
  }
  if (value.actionId !== undefined) {
    if (!isSafeText(value.actionId, 100)) return null;
    entry.actionId = value.actionId;
  }
  return entry;
}

export function parseExecutionLogs(value: unknown): ExecutionLogEntry[] {
  if (!Array.isArray(value)) return [];
  const entries: ExecutionLogEntry[] = [];
  for (const raw of value) {
    const entry = parseExecutionLogEntry(raw);
    if (entry) entries.push(entry);
  }
  return entries.slice(-MAX_EXECUTION_LOGS);
}

function isSafeText(value: unknown, maxLength: number): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= maxLength &&
    !/[\s]/.test(value)
  );
}

function isExecutionStatus(value: unknown): value is ExecutionStatus {
  return value === "applied" || value === "skipped" || value === "failed";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
