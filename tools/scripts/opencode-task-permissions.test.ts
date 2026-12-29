import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import type * as NodeFs from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  preparePermissions,
  recoverReceipt,
  removePermissions,
} from './opencode-task-permissions'

vi.mock('node:fs', async (original) => {
  const fs = await original<typeof NodeFs>()
  return {
    ...fs,
    writeFileSync: vi.fn(fs.writeFileSync),
    linkSync: vi.fn(fs.linkSync),
  }
})

const roots: string[] = []
const fixture = () => {
  const root = mkdtempSync(path.join(tmpdir(), 'tabbin-permissions-'))
  roots.push(root)
  writeFileSync(path.join(root, '.git'), 'gitdir: ../worktrees/fixture')
  mkdirSync(path.join(root, '.opencode'))
  return { root, config: path.join(root, '.opencode/opencode.json') }
}

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe('OpenCode のタスク限定権限', () => {
  const spec = 'e2e/options.a11y.extension.spec.ts'
  const unit = 'src/features/options/routes/OptionsRoute.test.tsx'
  const component = 'src/features/options/OptionsColorSettings.tsx'
  const formatter = './node_modules/.bin/oxfmt'
  const e2e = `bun run e2e ${spec} --project=extension --workers=1 --reporter=line`

  it('一括整形と対象1件の再整形を許可し、同じ一覧から指示書を作る', () => {
    const { root, config } = fixture()
    const { commands, receipt } = preparePermissions(root, [
      component,
      unit,
      spec,
      unit,
    ])
    const files = [component, unit, spec].join(' ')
    expect(commands).toEqual([
      `${formatter} ${files}`,
      `./node_modules/.bin/vitest run --config vitest.ci.config.ts ${unit}`,
      `./node_modules/.bin/oxlint ${files}`,
      `${e2e} --list`,
      e2e,
    ])
    const resources = [
      ...commands,
      ...[component, unit, spec].map((file) => `${formatter} ${file}`),
    ]
    expect(JSON.parse(readFileSync(config, 'utf8'))).toEqual({
      agents: {
        tabbin: {
          permissions: resources.map((resource) => ({
            action: 'shell',
            resource,
            effect: 'allow',
          })),
        },
      },
    })
    removePermissions(root, receipt)
    expect(existsSync(config)).toBe(false)
  })

  it('部分書き込みに失敗しても設定を有効化せず、同じ場所で再試行できる', async () => {
    const { root, config } = fixture()
    const fs = await vi.importActual<typeof NodeFs>('node:fs')
    vi.mocked(writeFileSync).mockImplementationOnce((file, data, options) => {
      if (typeof data !== 'string') {
        throw new TypeError('Expected JSON text')
      }
      fs.writeFileSync(file, data.slice(0, 128), options)
      throw new Error('EFBIG')
    })
    expect(() => preparePermissions(root, [component])).toThrow('EFBIG')
    expect(readdirSync(path.dirname(config))).toEqual([])
    const { receipt } = preparePermissions(root, [component])
    removePermissions(root, receipt)
    expect(readdirSync(path.dirname(config))).toEqual([])
  })

  it.each(['', 'c'])(
    '有効化直前に作られた opencode.json%s を上書きも撤去もしない',
    async (suffix) => {
      const { root, config } = fixture()
      const fs = await vi.importActual<typeof NodeFs>('node:fs')
      vi.mocked(linkSync).mockImplementationOnce((source, destination) => {
        fs.writeFileSync(`${config}${suffix}`, 'other')
        fs.linkSync(source, destination)
      })
      expect(() => preparePermissions(root, [component])).toThrow(/EEXIST|既存/)
      expect(readFileSync(`${config}${suffix}`, 'utf8')).toBe('other')
      expect(readdirSync(path.dirname(config))).toEqual([
        `opencode.json${suffix}`,
      ])
    },
  )

  it('通知前の中断でも控えを復元し、同じ設定だけを撤去できる', () => {
    const { root, config } = fixture()
    preparePermissions(root, [spec])
    const receipt = recoverReceipt(root)
    expect(existsSync(config)).toBe(true)
    removePermissions(root, receipt)
    expect(readdirSync(path.dirname(config))).toEqual([])
  })

  it('既存設定や変更後の設定に新たな控えを発行しない', () => {
    const { root, config } = fixture()
    writeFileSync(config, 'unrelated')
    expect(() => recoverReceipt(root)).toThrow('確認できません')
    expect(readFileSync(config, 'utf8')).toBe('unrelated')
    unlinkSync(config)
    preparePermissions(root, [spec])
    writeFileSync(config, 'changed')
    expect(() => recoverReceipt(root)).toThrow('確認できません')
    expect(readFileSync(config, 'utf8')).toBe('changed')
  })

  it('同じ内容の別ファイルに置き換えられても控えを復元しない', () => {
    const { root, config } = fixture()
    const { receipt } = preparePermissions(root, [spec])
    const text = readFileSync(config)
    unlinkSync(config)
    writeFileSync(config, text)
    expect(() => recoverReceipt(root)).toThrow('確認できません')
    expect(() => removePermissions(root, receipt)).toThrow('作成時の控え')
    expect(readFileSync(config)).toEqual(text)
  })

  it('単一ファイルだけなら余分なテストや重複権限を作らない', () => {
    const { root, config } = fixture()
    const { commands } = preparePermissions(root, [component])
    expect(commands).toEqual([
      `${formatter} ${component}`,
      `./node_modules/.bin/oxlint ${component}`,
    ])
    expect(readFileSync(config, 'utf8').match(/"allow"/g)).toHaveLength(2)
  })

  it.each([
    '',
    '../src/test.ts',
    'src/../config.ts',
    'src/.apm/test.ts',
    '/tmp/test.ts',
    'src/a.ts && git push',
    'src/a*.ts',
    'src/a?.ts',
    'src/--config.ts',
    'src/$HOME.ts',
    'src/wxt.config.ts',
    'src/package.json/child.ts',
    'src/tools/wxt.config.ts.test.ts',
    'src/node_modules/test.ts',
    'src/vitest.ci.config.ts',
    'src/a.ts\n',
    'src/functions;id.ts',
    'e2e/file.spec.ts',
    'package.json',
    'opencode.json',
    '.opencode/commands/demo.ts',
    'tools/scripts/opencode-task-permissions.ts',
  ])('パスやコマンドの範囲外を拒否する %j', (file) => {
    const { root, config } = fixture()
    expect(() => preparePermissions(root, [component, file])).toThrow(
      '許可対象外のパス',
    )
    expect(existsSync(config)).toBe(false)
  })

  it('空の範囲や既存ファイルのリンクは拒否する', () => {
    const { root, config } = fixture()
    expect(() => preparePermissions(root, [])).toThrow('対象ファイル')
    mkdirSync(path.join(root, 'src'))
    symlinkSync(path.join(root, '.git'), path.join(root, 'src', 'link.ts'))
    expect(() => preparePermissions(root, ['src/link.ts'])).toThrow('リンク')
    expect(existsSync(config)).toBe(false)
  })

  it('元の checkout とリンク先に書かない', () => {
    const { root, config } = fixture()
    const other = mkdtempSync(path.join(tmpdir(), 'tabbin-other-'))
    roots.push(other)
    expect(() => preparePermissions(other, [component])).toThrow(
      '専用 worktree',
    )
    symlinkSync(other, path.join(root, 'src'), 'dir')
    expect(() => preparePermissions(root, [component])).toThrow(
      'リンクまたは不正',
    )
    rmSync(path.dirname(config), { recursive: true })
    symlinkSync(other, path.dirname(config), 'dir')
    expect(() => preparePermissions(root, [spec])).toThrow('専用 worktree')
    expect(existsSync(path.join(other, 'opencode.json'))).toBe(false)
  })

  it.each(['', 'c'])('既存の個別設定を上書きしない %s', (suffix) => {
    const { root, config } = fixture()
    writeFileSync(config + suffix, 'existing')
    expect(() => preparePermissions(root, [spec])).toThrow('既存の')
    expect(readFileSync(config + suffix, 'utf8')).toBe('existing')
  })

  it('別の作業の控えや作成後に変更された設定では削除しない', () => {
    const { root, config } = fixture()
    const other = fixture()
    const { receipt } = preparePermissions(root, [spec])
    const second = preparePermissions(other.root, [spec])
    expect(() => removePermissions(root, second.receipt)).toThrow(
      '作成時の控え',
    )
    writeFileSync(config, 'changed')
    expect(() => removePermissions(root, receipt)).toThrow('作成時の控え')
    expect(readFileSync(config, 'utf8')).toBe('changed')
  })
})
