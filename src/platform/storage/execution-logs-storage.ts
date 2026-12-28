import {
  MAX_EXECUTION_LOGS,
  parseExecutionLogEntry,
  parseExecutionLogs,
  type ExecutionLogEntry,
} from "../../shared/diagnostics/execution-log";
import type { LocalStorageArea } from "./storage-area";

export const EXECUTION_LOGS_STORAGE_KEY = "executionLogs";

export async function readExecutionLogsFromStorage(
  storage: LocalStorageArea,
): Promise<ExecutionLogEntry[]> {
  const stored = await storage.get([EXECUTION_LOGS_STORAGE_KEY]);
  return parseExecutionLogs(stored[EXECUTION_LOGS_STORAGE_KEY]);
}

export async function appendExecutionLogsToStorage(
  storage: LocalStorageArea,
  rawEntries: readonly unknown[],
): Promise<ExecutionLogEntry[]> {
  const current = await readExecutionLogsFromStorage(storage);
  const nextEntries: ExecutionLogEntry[] = [];
  for (const raw of rawEntries) {
    const entry = parseExecutionLogEntry(raw);
    if (entry) nextEntries.push(entry);
  }

  const combined = [...current, ...nextEntries].slice(-MAX_EXECUTION_LOGS);
  await storage.set({ [EXECUTION_LOGS_STORAGE_KEY]: combined });
  return combined;
}

export async function clearExecutionLogsInStorage(
  storage: LocalStorageArea,
): Promise<void> {
  await storage.set({ [EXECUTION_LOGS_STORAGE_KEY]: [] });
}
