import type { RegisteredRule } from "../../rules/registry/types";
import type {
  RuleAction,
  RuleActionType,
  SiteRule,
} from "../../rules/schema/rule-schema";
import {
  planRuleExecution,
  type ActionConflictDiagnostic,
} from "../../core/planner/rule-planner";
import {
  isSiteEnabled,
  type PageEaseSettings,
  type SitePreferences,
} from "../../shared/settings/settings";
import { executeAction } from "../executors/execute-action";
import { createActionResult, type ActionResult } from "../executors/types";
import type { UndoManager } from "../undo/undo-manager";

export interface RunRulesOptions {
  settings: PageEaseSettings;
  sitePreferences: SitePreferences;
  allowRemoveElement?: boolean;
}

export interface RuleRunOutcome {
  results: ActionResult[];
  conflicts: ActionConflictDiagnostic[];
  plannedRuleIds: string[];
}

export function runRules(
  document: Document,
  url: string,
  registeredRules: readonly RegisteredRule[],
  undoManager: UndoManager,
  options: RunRulesOptions,
): RuleRunOutcome {
  if (
    !options.settings.enabled ||
    !isSiteEnabled(options.settings, options.sitePreferences)
  ) {
    return { results: [], conflicts: [], plannedRuleIds: [] };
  }

  const gatedRules = filterRulesBySettings(
    registeredRules,
    options.settings,
    options.sitePreferences,
  );

  const plan = planRuleExecution({ url, rules: gatedRules });
  const results: ActionResult[] = [];

  for (const diagnostic of plan.diagnostics) {
    const actionType = findActionType(
      gatedRules,
      diagnostic.ruleId,
      diagnostic.actionId,
    );
    results.push(
      createActionResult(
        diagnostic.ruleId,
        {
          id: diagnostic.actionId,
          type: actionType ?? "hide-element",
        },
        "skipped",
        "ACTION_CONFLICT",
      ),
    );
  }

  for (const planned of plan.actions) {
    results.push(
      executeAction(
        {
          document,
          undoManager,
          undoSource: "rules",
          allowRemoveElement: options.allowRemoveElement ?? false,
        },
        planned.action,
        planned.ruleId,
      ),
    );
  }

  return {
    results,
    conflicts: plan.diagnostics,
    plannedRuleIds: [...new Set(plan.actions.map((action) => action.ruleId))],
  };
}

export function filterRulesBySettings(
  registeredRules: readonly RegisteredRule[],
  settings: PageEaseSettings,
  sitePreferences: SitePreferences,
): RegisteredRule[] {
  const gated: RegisteredRule[] = [];

  for (const entry of registeredRules) {
    if (!entry.enabled) continue;

    if (entry.source === "user") {
      if (!settings.manualRulesEnabled) continue;
      gated.push(entry);
      continue;
    }

    if (!settings.autoRepairEnabled) continue;
    const actions = entry.rule.actions.filter((action) =>
      isActionEnabledForSite(action, sitePreferences),
    );
    if (actions.length === 0) continue;
    gated.push({
      ...entry,
      rule: { ...entry.rule, actions },
    });
  }

  return gated;
}

function isActionEnabledForSite(
  action: RuleAction,
  sitePreferences: SitePreferences,
): boolean {
  switch (action.type) {
    case "hide-element":
    case "remove-element":
    case "restore-scroll":
      return sitePreferences.features.cleanupOverlays;
    case "restore-selection":
      return sitePreferences.features.restoreSelection;
    case "restore-copy":
      return sitePreferences.features.restoreCopy;
    case "restore-context-menu":
      return sitePreferences.features.restoreContextMenu;
    default:
      return false;
  }
}

function findActionType(
  rules: readonly RegisteredRule[],
  ruleId: string,
  actionId: string,
): RuleActionType | undefined {
  const rule: SiteRule | undefined = rules.find(
    (entry) => entry.rule.id === ruleId,
  )?.rule;
  return rule?.actions.find((action) => action.id === actionId)?.type;
}
