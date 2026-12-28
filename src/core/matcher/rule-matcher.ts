import type { SiteRule } from "../../rules/schema/rule-schema";
import { hostLabelCount, matchHost, type HostMatchKind } from "./host";
import { parsePageUrl } from "./page-location";
import { getPathPatternSpecificity, matchPathPattern } from "./path";

export interface MatchSpecificity {
  hostKind: HostMatchKind;
  hostLabelCount: number;
  host: string;
  pathDeclared: boolean;
  pathLiteralLength: number;
  pathWildcardCount: number;
  pathPattern: string | null;
}

export function matchRuleToUrl(
  rule: SiteRule,
  url: string,
): MatchSpecificity | null {
  const location = parsePageUrl(url);
  if (!location) return null;

  let best: MatchSpecificity | null = null;

  for (const match of rule.matches) {
    const hostKind = matchHost(
      match.host,
      match.includeSubdomains,
      location.host,
    );
    if (!hostKind) continue;

    const hostFields: Pick<
      MatchSpecificity,
      "hostKind" | "hostLabelCount" | "host"
    > = {
      hostKind,
      hostLabelCount: hostLabelCount(match.host),
      host: match.host,
    };

    if (!match.paths) {
      const candidate: MatchSpecificity = {
        ...hostFields,
        pathDeclared: false,
        pathLiteralLength: 0,
        pathWildcardCount: 0,
        pathPattern: null,
      };
      if (!best || compareMatchSpecificity(candidate, best) > 0) {
        best = candidate;
      }
      continue;
    }

    for (const pattern of match.paths) {
      if (!matchPathPattern(pattern, location.pathname)) continue;
      const pathSpecificity = getPathPatternSpecificity(pattern);
      const candidate: MatchSpecificity = {
        ...hostFields,
        pathDeclared: true,
        pathLiteralLength: pathSpecificity.literalLength,
        pathWildcardCount: pathSpecificity.wildcardCount,
        pathPattern: pattern,
      };
      if (!best || compareMatchSpecificity(candidate, best) > 0) {
        best = candidate;
      }
    }
  }

  return best;
}

export function compareMatchSpecificity(
  left: MatchSpecificity,
  right: MatchSpecificity,
): number {
  const hostKindDifference =
    hostKindRank(left.hostKind) - hostKindRank(right.hostKind);
  if (hostKindDifference !== 0) return hostKindDifference;

  if (left.hostLabelCount !== right.hostLabelCount) {
    return left.hostLabelCount - right.hostLabelCount;
  }

  if (left.host !== right.host) return left.host < right.host ? 1 : -1;

  if (left.pathDeclared !== right.pathDeclared) {
    return left.pathDeclared ? 1 : -1;
  }
  if (left.pathLiteralLength !== right.pathLiteralLength) {
    return left.pathLiteralLength - right.pathLiteralLength;
  }
  if (left.pathWildcardCount !== right.pathWildcardCount) {
    return right.pathWildcardCount - left.pathWildcardCount;
  }

  const leftPattern = left.pathPattern ?? "";
  const rightPattern = right.pathPattern ?? "";
  if (leftPattern !== rightPattern) return leftPattern < rightPattern ? 1 : -1;
  return 0;
}

function hostKindRank(kind: HostMatchKind): number {
  return kind === "exact" ? 2 : 1;
}
