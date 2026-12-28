import { createHash } from 'node:crypto'
import {
  lstatSync,
  readFileSync,
  realpathSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import path from 'node:path'

const stat = (file: string) => lstatSync(file, { throwIfNoEntry: false })

const configPath = (root: string) => {
  const directory = path.join(root, '.opencode')
  if (
    !stat(path.join(root, '.git'))?.isFile() ||
    !stat(directory)?.isDirectory()
  ) {
    throw new Error('APM 同期済みの専用 worktree で実行してください。')
  }
  return path.join(directory, 'opencode.json')
}

// コマンドはシェルと OpenCode のワイルドカードの両方でリテラルになる形に絞る。
const checkTarget = (root: string, file: string) => {
  const segments = file.split('/')
  const isSource = file.startsWith('src/') && /\.tsx?$/.test(file)
  const isSpec = file.startsWith('e2e/') && file.endsWith('.extension.spec.ts')
  if (
    !(isSource || isSpec) ||
    /(?:\.config\.tsx?$|wxt\.config\.ts|package\.json)/i.test(file) ||
    segments.some(
      (part) =>
        !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(part) ||
        part.toLowerCase() === 'node_modules',
    )
  ) {
    throw new Error(`許可対象外のパスです: ${file}`)
  }
  const target = path.join(root, file)
  let current = root
  for (const part of segments) {
    current = path.join(current, part)
    const entry = stat(current)
    if (entry && !(current === target ? entry.isFile() : entry.isDirectory())) {
      throw new Error(`リンクまたは不正なパスです: ${file}`)
    }
  }
}

const makeCommands = (files: string[]) => {
  const targets = files.join(' ')
  const unit = files.filter(
    (file) => file.startsWith('src/') && /\.test\.tsx?$/.test(file),
  )
  const commands = [`./node_modules/.bin/oxfmt ${targets}`]
  if (unit.length > 0) {
    commands.push(
      `./node_modules/.bin/vitest run --config vitest.ci.config.ts ${unit.join(' ')}`,
    )
  }
  commands.push(`./node_modules/.bin/oxlint ${targets}`)
  for (const spec of files.filter((file) => file.startsWith('e2e/'))) {
    const test = `bun run e2e ${spec} --project=extension --workers=1 --reporter=line`
    commands.push(`${test} --list`, test)
  }
  return commands
}

const fingerprint = (file: string) => {
  const entry = stat(file)
  if (!entry?.isFile()) {
    throw new Error('一時設定が通常ファイルではありません。')
  }
  return createHash('sha256')
    .update(realpathSync(file))
    .update(`:${entry.ino}:${entry.birthtimeMs}:`)
    .update(readFileSync(file))
    .digest('hex')
}

/**
 * 設計担当が確認した通常タスクの対象だけに検証権限を設定する。
 * コマンドやモデルは実行しない。
 * @example preparePermissions(process.cwd(), ['src/example.ts'])
 */
export const preparePermissions = (root: string, targets: string[]) => {
  const config = configPath(root)
  if (stat(config) || stat(`${config}c`)) {
    throw new Error('既存の .opencode/opencode.json(c) は変更しません。')
  }
  const files = [...new Set(targets)]
  if (files.length === 0) {
    throw new Error('対象ファイルを指定してください。')
  }
  for (const file of files) {
    checkTarget(root, file)
  }
  const commands = makeCommands(files)
  const resources = new Set([
    ...commands,
    ...files.map((file) => `./node_modules/.bin/oxfmt ${file}`),
  ])
  const permissions = [...resources].map((resource) => ({
    action: 'shell',
    effect: 'allow',
    resource,
  }))
  const settings = { agents: { tabbin: { permissions } } }
  writeFileSync(config, `${JSON.stringify(settings, null, 2)}\n`, {
    flag: 'wx',
    mode: 0o600,
  })
  return { commands, receipt: fingerprint(config) }
}

/**
 * 同じ worktree で作成し、内容が変わっていない一時設定だけを撤去する。
 * @example removePermissions(process.cwd(), receipt)
 */
export const removePermissions = (root: string, receipt: string) => {
  const config = configPath(root)
  if (receipt !== fingerprint(config)) {
    throw new Error('作成時の控えと一致しないため設定を残しました。')
  }
  unlinkSync(config)
}

if (import.meta.main) {
  const [operation, ...args] = process.argv.slice(2)
  if (operation === 'prepare') {
    const { commands, receipt } = preparePermissions(process.cwd(), args)
    console.log(commands.join('\n'))
    console.error(
      `設計担当の撤去用: bun tools/scripts/opencode-task-permissions.ts remove ${receipt}`,
    )
  } else if (operation === 'remove' && args.length === 1 && args[0]) {
    removePermissions(process.cwd(), args[0])
  } else {
    throw new Error(
      'prepare <対象パス...> または remove <作成時の控え> を指定してください。',
    )
  }
}
