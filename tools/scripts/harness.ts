#!/usr/bin/env bun

import {
  buildHarnessAudit,
  buildHarnessSecurityAudit,
  buildHarnessSurfaceAudit,
  buildHarnessStatusMarkdown,
  checkpointHarnessRun,
  evaluateHarnessRun,
  initializeHarnessRun,
  planHarnessRun,
  validateHarnessRun,
  writeHarnessStatusSnapshot,
} from '#harness-state'
import { runWorktreeCli } from '#harness-worktrees'

if (process.argv[2] === 'worktree') {
  try {
    await runWorktreeCli(process.cwd(), process.argv.slice(3))
  } catch (error) {
    console.error(
      `worktree: error: ${error instanceof Error ? error.message : 'operation failed'}`,
    )
    process.exitCode = 1
  }
  process.exit(process.exitCode ?? 0)
}

const COMMAND_NAMES = [
  'audit',
  'checkpoint',
  'evaluate',
  'plan',
  'security-audit',
  'start',
  'status',
  'surface-audit',
  'validate',
] as const

type CommandName = (typeof COMMAND_NAMES)[number]

const isCommandName = (value: unknown): value is CommandName =>
  typeof value === 'string' && COMMAND_NAMES.some((name) => name === value)

const args = process.argv.slice(2)
const command = isCommandName(args[0]) ? args[0] : undefined
const projectRoot = process.cwd()
const runId = readOption('--run')
const runOptions = {
  projectRoot,
  ...(runId !== undefined ? { runId } : {}),
}

if (!command) {
  printUsage()
  process.exit(1)
}

if (command === 'start') {
  const task = readOption('--task') ?? args.slice(1).join(' ').trim()
  if (!task) {
    console.error('harness: start には --task または task text が必要です。')
    process.exit(1)
  }

  const result = initializeHarnessRun({
    ...runOptions,
    task,
  })
  console.log(`harness: started (${result.runId})`)
  console.log(result.runDirectory)
  process.exit(0)
}

if (command === 'validate') {
  const result = validateHarnessRun(runOptions)
  if (result.ok) {
    console.log(`harness: valid (${result.runId ?? 'unknown'})`)
    process.exit(0)
  }

  console.error(`harness: invalid (${result.runId ?? 'no active run'})`)
  for (const issue of result.issues) {
    console.error(`- ${issue.file}${issue.path}: ${issue.message}`)
  }
  process.exit(1)
}

if (command === 'plan') {
  const summary = readOption('--summary')
  const nextAction = readOption('--next-action')
  const result = planHarnessRun({
    ...runOptions,
    ...(summary !== undefined ? { summary } : {}),
    ...(nextAction !== undefined ? { nextAction } : {}),
    tasks: readOptions('--task'),
  })
  console.log(`harness: planner updated (${result.path})`)
  process.exit(0)
}

if (command === 'checkpoint') {
  const commandText = readOption('--command')
  const notes = readOption('--notes')
  const status = readOption('--status') ?? 'recorded'
  const nextAction = readOption('--next-action')
  const summary = readOption('--summary')
  if (!commandText || !notes) {
    console.error('harness: checkpoint には --command と --notes が必要です。')
    process.exit(1)
  }

  const result = checkpointHarnessRun({
    command: commandText,
    notes,
    ...runOptions,
    status,
    ...(nextAction !== undefined ? { nextAction } : {}),
    ...(summary !== undefined ? { summary } : {}),
  })
  console.log(`harness: checkpoint recorded (${result.path})`)
  process.exit(0)
}

if (command === 'evaluate') {
  const summary = readOption('--summary')
  const nextAction = readOption('--next-action')
  const result = evaluateHarnessRun({
    ...runOptions,
    ...(summary !== undefined ? { summary } : {}),
    ...(nextAction !== undefined ? { nextAction } : {}),
  })
  console.log(`harness: evaluator prepared (${result.path})`)
  process.exit(0)
}

if (command === 'status') {
  if (args.includes('--write')) {
    const result = writeHarnessStatusSnapshot(runOptions)
    console.log(`harness: status snapshot written (${result.path})`)
    process.exit(0)
  }
  console.log(buildHarnessStatusMarkdown(runOptions))
  process.exit(0)
}

if (command === 'audit') {
  console.log(buildHarnessAudit(runOptions))
  process.exit(0)
}

if (command === 'surface-audit') {
  console.log(buildHarnessSurfaceAudit(runOptions))
  process.exit(0)
}

console.log(buildHarnessSecurityAudit(runOptions))

function readOption(name: string) {
  const index = args.indexOf(name)
  if (index === -1) {
    return undefined
  }

  return args[index + 1]
}

function readOptions(name: string) {
  const values: string[] = []
  for (let index = 0; index < args.length; index += 1) {
    const value = args[index + 1]
    if (args[index] === name && value) {
      values.push(value)
    }
  }
  return values
}

function printUsage() {
  console.error(
    [
      'usage: bun tools/scripts/harness.ts <command> [--run <id>]',
      '',
      'commands:',
      '  start     run を作成し、ACTIVE / task.md / orchestrator.json を初期化する',
      '  plan      planner.json と orchestrator.json の plan を更新する',
      '  checkpoint generator.json に検証 checkpoint を追記する',
      '  evaluate  fresh-context Evaluator 起動用の evaluator.json を準備する',
      '  validate  ACTIVE run の JSON 状態を schema 検証する',
      '  status    ACTIVE run の Markdown handoff を出力する',
      '  audit     変更ファイル、証跡、follow-up 候補を確認する',
      '  surface-audit deterministic scorecard と APM 同期を確認する',
      '  security-audit agent surface の危険な hook / prompt / skill を確認する',
      '',
      'examples:',
      '  bun tools/scripts/harness.ts start --task "X 投稿機能を作る"',
      '  bun tools/scripts/harness.ts start --run run-x-post --task "X 投稿機能を作る"',
    ].join('\n'),
  )
}
