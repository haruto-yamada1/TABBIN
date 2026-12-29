import { createHash } from 'node:crypto'
import {
  linkSync,
  lstatSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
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

const fingerprint = (file: string, config = file) => {
  const entry = stat(file)
  if (!entry?.isFile()) {
    throw new Error('一時設定が通常ファイルではありません。')
  }
  return createHash('sha256')
    .update(
      path.join(realpathSync(path.dirname(config)), path.basename(config)),
    )
    .update(`:${entry.ino}:${entry.birthtimeMs}:`)
    .update(readFileSync(file))
    .digest('hex')
}

// 控えの名前に作成時の指紋を残す。設定の内容やファイル自体が変わると一致しない。
const receiptPath = (config: string, receipt: string) =>
  path.join(path.dirname(config), `.tabbin-permissions-${receipt}`)

const sameFile = (left: string, right: string) => {
  const a = stat(left)
  const b = stat(right)
  return a?.isFile() && b?.isFile() && a.dev === b.dev && a.ino === b.ino
}

// 未完成の JSON は OpenCode の探索対象外に置く。link は既存の宛先を置換しない。
const publishPermissions = (config: string, content: string) => {
  const directory = mkdtempSync(
    path.join(path.dirname(config), '.tabbin-prepare-'),
  )
  const pending = path.join(directory, 'pending')
  try {
    writeFileSync(pending, content, { flag: 'wx', mode: 0o600 })
    const receipt = fingerprint(pending, config)
    const marker = receiptPath(config, receipt)
    linkSync(pending, marker)
    try {
      if (stat(`${config}c`)) {
        throw new Error('既存の .opencode/opencode.jsonc は変更しません。')
      }
      linkSync(pending, config)
    } catch (error) {
      if (sameFile(marker, pending)) {
        unlinkSync(marker)
      }
      throw error
    }
    return receipt
  } finally {
    rmSync(directory, { recursive: true, force: true })
  }
}

/**
 * 通知前の中断時に、作成時から変わっていない一時設定の控えだけを再表示する。
 * @example recoverReceipt(process.cwd())
 */
export const recoverReceipt = (root: string) => {
  const config = configPath(root)
  const receipt = fingerprint(config)
  if (!sameFile(config, receiptPath(config, receipt))) {
    throw new Error(
      '一時設定の作成時の控えを確認できません。設定を残しました。',
    )
  }
  return receipt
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
  const receipt = publishPermissions(
    config,
    `${JSON.stringify(settings, null, 2)}\n`,
  )
  return { commands, receipt }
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
  const marker = receiptPath(config, receipt)
  const owned = sameFile(config, marker)
  unlinkSync(config)
  if (owned) {
    unlinkSync(marker)
  }
}

if (import.meta.main) {
  const [operation, ...args] = process.argv.slice(2)
  if (operation === 'prepare') {
    const { commands, receipt } = preparePermissions(process.cwd(), args)
    console.log(commands.join('\n'))
    console.error(
      `設計担当の撤去用: bun tools/scripts/opencode-task-permissions.ts remove ${receipt}`,
    )
  } else if (operation === 'recover' && args.length === 0) {
    console.log(recoverReceipt(process.cwd()))
  } else if (operation === 'remove' && args.length === 1 && args[0]) {
    removePermissions(process.cwd(), args[0])
  } else {
    throw new Error(
      'prepare <対象パス...>、recover または remove <作成時の控え> を指定してください。',
    )
  }
}
