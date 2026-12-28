import type { RuleAction } from "../../rules/schema/rule-schema";
import {
  compareMatchSpecificity,
  matchRuleToUrl,
  type MatchSpecificity,
} from "../matcher/rule-matcher";
import type { RegisteredRule } from "../../rules/registry/types";

export interface RulePlanInput {
  url: string;
  rules: readonly RegisteredRule[];
}

export interface PlannedRuleAction {
  ruleId: string;
  actionId: string;
  action: RuleAction;
  source: RegisteredRule["source"];
  priority: number;
  specificity: MatchSpecificity;
}

export interface ActionConflictDiagnostic {
  code: "ACTION_CONFLICT";
  ruleId: string;
  actionId: string;
  conflictsWith: {
    ruleId: string;
    actionId: string;
  };
}

export interface RulePlan {
  actions: PlannedRuleAction[];
  diagnostics: ActionConflictDiagnostic[];
}

interface MatchedRule {
  entry: RegisteredRule;
  specificity: MatchSpecificity;
}

export function planRuleExecution(input: RulePlanInput): RulePlan {
  const matched: MatchedRule[] = [];

  for (const entry of input.rules) {
    if (!entry.enabled) continue;
    const specificity = matchRuleToUrl(entry.rule, input.url);
    if (!specificity) continue;
    matched.push({ entry, specificity });
  }

  matched.sort(compareMatchedRules);

  const candidates: PlannedRuleAction[] = [];
  for (const { entry, specificity } of matched) {
    const sortedActions = [...entry.rule.actions].sort((left, right) =>
      compareStrings(left.id, right.id),
    );
    for (const action of sortedActions) {
      if (!action.enabled) continue;
      candidates.push({
        ruleId: entry.rule.id,
        actionId: action.id,
        action,
        source: entry.source,
        priority: entry.rule.priority,
        specificity,
      });
    }
  }

  const actions: PlannedRuleAction[] = [];
  const diagnostics: ActionConflictDiagnostic[] = [];
  const winners = new Map<string, { ruleId: string; actionId: string }>();

  for (const candidate of candidates) {
    const conflictKey = getConflictKey(candidate.action);
    const winner = winners.get(conflictKey);
    if (winner) {
      diagnostics.push({
        code: "ACTION_CONFLICT",
        ruleId: candidate.ruleId,
        actionId: candidate.actionId,
        conflictsWith: winner,
      });
      continue;
    }

    winners.set(conflictKey, {
      ruleId: candidate.ruleId,
      actionId: candidate.actionId,
    });
    actions.push(candidate);
  }

  return { actions, diagnostics };
}

function compareMatchedRules(left: MatchedRule, right: MatchedRule): number {
  if (left.entry.rule.priority !== right.entry.rule.priority) {
    return right.entry.rule.priority - left.entry.rule.priority;
  }

  const specificity = compareMatchSpecificity(
    left.specificity,
    right.specificity,
  );
  if (specificity !== 0) return -specificity;

  return compareStrings(left.entry.rule.id, right.entry.rule.id);
}

function getConflictKey(action: RuleAction): string {
  if (action.type === "hide-element" || action.type === "remove-element") {
    return `selector:${action.selector.trim().replace(/\s+/g, " ")}`;
  }
  return `interaction:${action.type}`;
}

function compareStrings(left: string, right: string): number {
  if (left === right) return 0;
  return left < right ? -1 : 1;
}
