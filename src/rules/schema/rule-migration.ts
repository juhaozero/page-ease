import { RULE_SCHEMA_VERSION, type RuleDiagnostic } from "./rule-schema";

export interface RuleMigrationResult {
  rule: unknown;
  migrated: boolean;
  diagnostics: RuleDiagnostic[];
}

type RuleMigrationStep = (value: Record<string, unknown>) => unknown;

/**
 * Ordered migration steps keyed by the schema version they upgrade from.
 *
 * schemaVersion 1 is the current format, so no steps are registered yet.
 * Future format changes must add explicit steps here and tests proving that
 * failing migrations report diagnostics without discarding stored rules.
 */
export const RULE_MIGRATION_STEPS: ReadonlyMap<number, RuleMigrationStep> =
  new Map();

export function migrateRuleToCurrent(value: unknown): RuleMigrationResult {
  if (!isRecord(value)) {
    return { rule: value, migrated: false, diagnostics: [] };
  }

  const version = value.schemaVersion;
  if (version === RULE_SCHEMA_VERSION) {
    return { rule: value, migrated: false, diagnostics: [] };
  }

  if (typeof version !== "number" || !Number.isInteger(version)) {
    return {
      rule: null,
      migrated: false,
      diagnostics: [
        {
          code: "UNSUPPORTED_SCHEMA_VERSION",
          ruleId: typeof value.id === "string" ? value.id : undefined,
          field: "schemaVersion",
          message: `Only schemaVersion ${RULE_SCHEMA_VERSION} is supported.`,
        },
      ],
    };
  }

  if (version > RULE_SCHEMA_VERSION) {
    return {
      rule: null,
      migrated: false,
      diagnostics: [
        {
          code: "UNSUPPORTED_SCHEMA_VERSION",
          ruleId: typeof value.id === "string" ? value.id : undefined,
          field: "schemaVersion",
          message: `Rule schemaVersion ${version} is newer than supported schemaVersion ${RULE_SCHEMA_VERSION}.`,
        },
      ],
    };
  }

  const ruleId = typeof value.id === "string" ? value.id : undefined;
  let current: unknown = value;
  let currentVersion = version;

  while (currentVersion < RULE_SCHEMA_VERSION) {
    const step = RULE_MIGRATION_STEPS.get(currentVersion);
    if (!step || !isRecord(current)) {
      return migrationFailure(
        ruleId,
        `No migration path is available from schemaVersion ${currentVersion}.`,
      );
    }

    let next: unknown;
    try {
      next = step(current);
    } catch {
      return migrationFailure(
        ruleId,
        `Migration from schemaVersion ${currentVersion} failed.`,
      );
    }

    if (!isRecord(next)) {
      return migrationFailure(
        ruleId,
        `Migration from schemaVersion ${currentVersion} produced invalid data.`,
      );
    }

    const nextVersion = next.schemaVersion;
    if (
      typeof nextVersion !== "number" ||
      !Number.isInteger(nextVersion) ||
      nextVersion <= currentVersion
    ) {
      return migrationFailure(
        ruleId,
        `Migration from schemaVersion ${currentVersion} did not advance the schema version.`,
      );
    }

    current = next;
    currentVersion = nextVersion;
  }

  if (currentVersion !== RULE_SCHEMA_VERSION) {
    return migrationFailure(
      ruleId,
      `Migration ended at unsupported schemaVersion ${currentVersion}.`,
    );
  }

  return { rule: current, migrated: true, diagnostics: [] };
}

function migrationFailure(
  ruleId: string | undefined,
  message: string,
): RuleMigrationResult {
  return {
    rule: null,
    migrated: false,
    diagnostics: [
      {
        code: "MIGRATION_FAILED",
        ruleId,
        field: "schemaVersion",
        message,
      },
    ],
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
