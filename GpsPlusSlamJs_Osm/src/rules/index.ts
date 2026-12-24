/**
 * Rules module — the policy layer. Loads and validates the affordance rule
 * table; contains no scoring logic itself.
 */

export type {
  RefusedCell,
  RuleTable,
  RuleKey,
  SkippedRule,
} from "./rule-table.js";
export {
  parseRuleTable,
  ruleValue,
  thresholdFor,
  ruleTableKeys,
  DEFAULT_THRESHOLD,
} from "./rule-table.js";

export type {
  RuleTableLoaderOptions,
  LoadedRuleTable,
} from "./rule-table-loader.js";
export {
  loadRuleTable,
  snapshotRuleTable,
  RULE_TABLE_CSV_URL,
} from "./rule-table-loader.js";

export {
  IGNORED_TAG_PREFIXES,
  isIgnoredTagKey,
  interestingUnmappedTags,
} from "./ignored-tags.js";

export { parseCsv, parseCsvObjects, CsvParseError } from "./csv.js";
