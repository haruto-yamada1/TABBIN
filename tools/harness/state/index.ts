// ハーネス state API
//
// 内部は責務単位で分割している。public な API は変えない。
//   - types     : 型 / 定数
//   - io        : ファイル I/O + JSON バリデーション
//   - schemas   : JSON schema 定義 + validator
//   - run       : run ライフサイクル (initialize/plan/checkpoint/evaluate/validate)
//   - scorecard : surface audit + source-of-truth チェック
//   - learning  : security findings + 再発防止候補の抽出
//   - markdown  : status / audit / surface / security の markdown 生成

export {
  buildHarnessAudit,
  buildHarnessSecurityAudit,
  buildHarnessSurfaceAudit,
  buildHarnessStatusMarkdown,
  findingLines,
  listLines,
  nextActionLines,
  oneLine,
  schemaStatusForOptionalRun,
  stateSummaryLine,
  stateSummaryLines,
  verificationLines,
  writeHarnessStatusSnapshot,
} from './markdown'

export {
  buildSurfaceAuditCategories,
  collectChangedFiles,
  collectOrphanSkillFindings,
  collectSourceOfTruthFindings,
  findingsForCategory,
  readPackageScriptNames,
  summarizeScore,
  surfaceAuditCategoryNames,
  topActionLines,
} from './scorecard'

export {
  checkpointHarnessRun,
  defaultRunId,
  evaluateHarnessRun,
  initializeHarnessRun,
  loadHarnessSnapshot,
  planHarnessRun,
  readActiveRun,
  requireHarnessRun,
  resolveHarnessRun,
  validateHarnessRun,
} from './run'

export {
  collectLearningCandidates,
  collectSecurityFindings,
  listFiles,
  safeRead,
  securityRelevantContent,
} from './learning'

export {
  deepEqual,
  getErrorMessage,
  isObject,
  joinPointer,
  readJsonFile,
  readStateIfExists,
  readTextIfExists,
  toProjectRelativePath,
  writeJsonFile,
} from './io'

export {
  harnessSchemas,
  matchesType,
  validateJsonSchema,
  validationIssueLines,
} from './schemas'

export type {
  AgentRecord,
  ChecklistRecord,
  FindingRecord,
  HarnessCheckpointOptions,
  HarnessEvaluateOptions,
  HarnessFileResult,
  HarnessPlanOptions,
  HarnessRunOptions,
  HarnessSnapshot,
  HarnessStateFile,
  HarnessStateStatus,
  HarnessValidationIssue,
  HarnessValidationResult,
  InitializeHarnessRunOptions,
  InitializeHarnessRunResult,
  JsonObject,
  JsonPrimitive,
  JsonSchema,
  JsonValue,
  PlanRecord,
  ScorecardRecord,
  SecurityFinding,
  VerificationRecord,
} from './types'
