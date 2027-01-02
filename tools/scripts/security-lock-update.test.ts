import { execFileSync, spawn } from 'node:child_process'
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { CommandResult } from './local-dependency-update'
import {
  parseSecurityLockArguments,
  updateSecurityLock,
} from './security-lock-update'

const day = 86_400_000
const now = new Date('2027-01-01T00:00:00.000Z')
const daysAgo = (days: number): string =>
  new Date(now.getTime() - days * day).toISOString()

const request = {
  advisory: 'GHSA-aaaa-bbbb-cccc',
  package: 'target',
  version: '1.1.0',
}
const advisory = {
  ghsa_id: request.advisory,
  type: 'reviewed',
  withdrawn_at: null as string | null,
  severity: 'high',
  vulnerabilities: [
    {
      package: { ecosystem: 'npm', name: 'target' },
      vulnerable_version_range: '>= 1.0.0, < 1.1.0',
    },
  ],
}
const publishTimes: Record<string, Record<string, string>> = {
  target: {
    '0.9.0': daysAgo(200),
    '1.0.0': daysAgo(90),
    '1.0.5': daysAgo(80),
    '1.1.0': daysAgo(1),
  },
  approved: { '2.0.0': daysAgo(3) },
}

const lock = (versions: Record<string, string>, note = ''): string =>
  JSON.stringify({
    lockfileVersion: 1,
    packages: Object.fromEntries(
      Object.entries(versions).map(([name, version]) => [
        name,
        [`${name}@${version}`, '', {}, `sha512-${name}-${version}${note}`],
      ]),
    ),
  })
const originalLock = lock({ target: '1.0.0', approved: '2.0.0' })
const updatedLock = lock({ target: '1.1.0', approved: '2.0.0' })

const blocked = (name: string, version: string): CommandResult => ({
  status: 1,
  stdout: '',
  stderr: `error: No version matching "${name}" found for specifier "${version}" (blocked by minimum-release-age: 604800 seconds)`,
  error: undefined,
})
const installed: CommandResult = {
  status: 0,
  stdout: 'Saved lockfile',
  stderr: '',
  error: undefined,
}

const readExcludes = (directory: string): string[] => {
  const config = readFileSync(path.join(directory, 'bunfig.toml'), 'utf8')
  return JSON.parse(
    /^minimumReleaseAgeExcludes = (.*)$/m.exec(config)?.[1] ?? 'null',
  )
}

describe('security lock update', () => {
  let root = ''
  let usedDirectories: string[] = []

  const git = (...args: string[]) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.invalid',
        '-c',
        'core.hooksPath=/dev/null',
        ...args,
      ],
      { cwd: root, stdio: 'pipe' },
    )
  const write = (file: string, content: string) => {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true })
    writeFileSync(path.join(root, file), content)
  }
  const read = (file: string) => readFileSync(path.join(root, file), 'utf8')

  /** 除外が足りない依存で止まり、揃えば result の lockfile を書く Bun の代役。 */
  const installer =
    (waiting: Record<string, string>, result: string) =>
    (directory: string): CommandResult => {
      usedDirectories.push(directory)
      const excludes = readExcludes(directory)
      const stopped = Object.entries(waiting).find(
        ([name]) => !excludes.includes(name),
      )
      if (stopped) {
        return blocked(...stopped)
      }
      writeFileSync(path.join(directory, 'bun.lock'), result)
      return installed
    }
  const update = async (
    install: (directory: string) => CommandResult,
    advisoryResponse: unknown = advisory,
  ) =>
    updateSecurityLock({
      root,
      request,
      install,
      now,
      fetchJson: async (url) =>
        url.startsWith('https://api.github.com/')
          ? advisoryResponse
          : { time: publishTimes[path.basename(url)] },
    })

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'security-lock-test-'))
    usedDirectories = []
    // 実際の待機設定を使い、設定側の変更でこの手順が壊れたら検出する。
    copyFileSync('bunfig.toml', path.join(root, 'bunfig.toml'))
    write(
      'package.json',
      JSON.stringify({ overrides: { target: '1.1.0', approved: '2.0.0' } }),
    )
    write('tools/legacy-tooling/package.json', '{}')
    write('bun.lock', originalLock)
    git('init', '--quiet')
    git('add', '.')
    git('commit', '--quiet', '-m', 'Base')
  })
  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('admits only the waiting target and approved locked versions, for one run', async () => {
    const config = read('bunfig.toml')
    const result = await update(
      installer({ target: '1.1.0', approved: '2.0.0' }, updatedLock),
    )

    expect(result).toEqual({
      ...request,
      exceptions: [
        {
          package: 'target',
          version: '1.1.0',
          reason: 'security-target',
          publishedAt: daysAgo(1),
          waitEndsAt: daysAgo(-6),
        },
        {
          package: 'approved',
          version: '2.0.0',
          reason: 'already-locked',
          publishedAt: daysAgo(3),
          waitEndsAt: daysAgo(-4),
        },
      ],
      added: ['target@1.1.0'],
      removed: ['target@1.0.0'],
    })
    expect(read('bun.lock')).toBe(updatedLock)
    expect(read('bunfig.toml')).toBe(config)
    expect(usedDirectories).not.toContain(root)
    expect(new Set(usedDirectories).size).toBe(1)
    expect(() => readdirSync(usedDirectories[0] ?? '')).toThrow('ENOENT')
  })

  it('uses no exception when the normal wait already admits the update', async () => {
    const result = await update(installer({}, updatedLock))
    expect(result.exceptions).toEqual([])
    expect(read('bun.lock')).toBe(updatedLock)
  })

  it('reads the blocked package from both Bun diagnostic orders', async () => {
    const result = await update((directory) => {
      if (!readExcludes(directory).includes('target')) {
        return blocked('1.1.0', 'target')
      }
      writeFileSync(path.join(directory, 'bun.lock'), updatedLock)
      return installed
    })
    expect(result.exceptions.map((entry) => entry.package)).toEqual(['target'])
  })

  it.each([
    [
      'a new dependency that is still waiting',
      installer({ newcomer: '9.0.0' }, updatedLock),
      /outside this security update is still waiting/,
    ],
    [
      'another version of an excluded dependency',
      installer(
        { approved: '2.0.0' },
        lock({ target: '1.1.0', approved: '2.1.0' }),
      ),
      /would also admit approved@2\.1\.0/,
    ],
    [
      'another version of the target',
      installer(
        { target: '1.1.0' },
        JSON.stringify({
          packages: {
            target: ['target@1.1.0'],
            'parent/target': ['target@2.0.0'],
          },
        }),
      ),
      /would also admit target@2\.0\.0/,
    ],
    [
      'changed contents for a locked version',
      installer({}, lock({ target: '1.1.0', approved: '2.0.0' }, '-changed')),
      /locked contents of approved@2\.0\.0 changed/,
    ],
    [
      'a lockfile without the fixed version',
      installer({}, originalLock),
      /does not resolve target@1\.1\.0/,
    ],
    [
      'an unrelated install failure',
      () => ({ ...installed, status: 1, stderr: 'ECONNRESET' }),
      /bun install failed:\nECONNRESET/,
    ],
  ])('rejects %s and keeps the lockfile', async (_name, install, message) => {
    await expect(update(install)).rejects.toThrow(message)
    expect(read('bun.lock')).toBe(originalLock)
    expect(git('status', '--porcelain').toString()).toBe('')
  })

  it.each([
    [
      'an advisory for another package',
      {
        ...advisory,
        vulnerabilities: [
          {
            package: { ecosystem: 'npm', name: 'other' },
            vulnerable_version_range: '< 9.0.0',
          },
        ],
      },
      /does not affect the locked target/,
    ],
    [
      'a target that is still affected',
      {
        ...advisory,
        vulnerabilities: [
          {
            package: { ecosystem: 'npm', name: 'target' },
            vulnerable_version_range: '<= 1.1.0',
          },
        ],
      },
      /still affected/,
    ],
    [
      'a withdrawn advisory',
      { ...advisory, withdrawn_at: daysAgo(1) },
      /not an active reviewed advisory/,
    ],
    [
      'an unreviewed advisory',
      { ...advisory, type: 'unreviewed' },
      /not an active reviewed advisory/,
    ],
    [
      'a medium severity advisory',
      { ...advisory, severity: 'medium' },
      /not High or Critical/,
    ],
    [
      'a low severity advisory',
      { ...advisory, severity: 'low' },
      /not High or Critical/,
    ],
    [
      'an advisory of unknown severity',
      { ...advisory, severity: 'unknown' },
      /not High or Critical/,
    ],
    [
      'an advisory without a severity',
      { ...advisory, severity: undefined },
      /severity/,
    ],
  ])('rejects %s before resolving', async (_name, response, message) => {
    await expect(update(installer({}, updatedLock), response)).rejects.toThrow(
      message,
    )
    expect(usedDirectories).toEqual([])
  })

  it('admits a critical advisory like a high one', async () => {
    const result = await update(installer({ target: '1.1.0' }, updatedLock), {
      ...advisory,
      severity: 'critical',
    })
    expect(result.exceptions.map((entry) => entry.package)).toEqual(['target'])
    expect(read('bun.lock')).toBe(updatedLock)
  })

  /** 別の依存の下に、対象の版が入れ子で解決されている lockfile を作る。 */
  const withNested = (content: string, version: string): string => {
    const parsed = JSON.parse(content)
    parsed.packages['parent/target'] = [
      `target@${version}`,
      '',
      {},
      `sha512-nested-${version}`,
    ]
    return JSON.stringify(parsed)
  }
  const commitNested = (version: string): string => {
    const base = withNested(originalLock, version)
    write('bun.lock', base)
    git('commit', '--all', '--quiet', '-m', 'Nested target')
    return base
  }

  it.each(['1.0.0', '1.0.5'])(
    'rejects a nested target@%s that stays vulnerable and keeps the lockfile',
    async (version) => {
      const base = commitNested(version)
      await expect(
        update(
          installer({ target: '1.1.0' }, withNested(updatedLock, version)),
        ),
      ).rejects.toThrow(`still affects the resolved target@${version}`)
      expect(read('bun.lock')).toBe(base)
      expect(git('status', '--porcelain').toString()).toBe('')
    },
  )

  it('keeps a nested target outside the vulnerable range', async () => {
    commitNested('0.9.0')
    const updated = withNested(updatedLock, '0.9.0')
    await update(installer({ target: '1.1.0' }, updated))
    expect(read('bun.lock')).toBe(updated)
  })

  it('requires the manifest update and the committed wait policy', async () => {
    const install = installer({}, updatedLock)
    write('package.json', JSON.stringify({ overrides: { target: '^1.1.0' } }))
    await expect(update(install)).rejects.toThrow(/No manifest declares target/)

    write(
      'bunfig.toml',
      read('bunfig.toml').replace('Excludes = []', 'Excludes = ["target"]'),
    )
    await expect(update(install)).rejects.toThrow(/must match HEAD/)
    git('commit', '--all', '--quiet', '-m', 'Persist an exception')
    await expect(update(install)).rejects.toThrow(/empty exclude list/)
    expect(usedDirectories).toEqual([])
  })

  it('accepts exactly one advisory, package and exact version', () => {
    const args = [
      '--advisory',
      request.advisory,
      '--package',
      request.package,
      '--version',
      request.version,
    ]
    expect(parseSecurityLockArguments(args)).toEqual(request)
    for (const invalid of [
      [],
      args.slice(2),
      args.with(1, 'CVE-2026-0001'),
      args.with(5, '^1.1.0'),
      [...args, '--package', 'other'],
      [...args, '--minimum-release-age', '0'],
    ]) {
      expect(() => parseSecurityLockArguments(invalid)).toThrow(
        /Usage|Unexpected argument/,
      )
    }
  })

  it('updates a lockfile that the pinned Bun refuses under the normal wait', async () => {
    const releases: Record<string, Record<string, number>> = {
      target: { '1.0.0': 90, '1.1.0': 1 },
      approved: { '2.0.0': 3 },
    }
    const published = Date.now()
    let registry = ''
    const server = createServer((incoming, response) => {
      const name = (incoming.url ?? '').slice(1)
      const versions = Object.entries(releases[name] ?? {})
      response.setHeader('content-type', 'application/json')
      response.end(
        JSON.stringify({
          name,
          'dist-tags': { latest: versions.at(-1)?.[0] },
          time: Object.fromEntries(
            versions.map(([version, days]) => [
              version,
              new Date(published - days * day).toISOString(),
            ]),
          ),
          versions: Object.fromEntries(
            versions.map(([version]) => [
              version,
              {
                name,
                version,
                dist: {
                  tarball: `${registry}/${name}-${version}.tgz`,
                  integrity: `sha512-${Buffer.alloc(64, `${name}${version}`).toString('base64')}`,
                },
              },
            ]),
          ),
        }),
      )
    })
    // 同じプロセスの registry が応答できるように、Bun は非同期で起動する。
    const bun = async (
      directory: string,
      ...args: string[]
    ): Promise<CommandResult> =>
      new Promise((resolve, reject) => {
        const child = spawn(
          'bun',
          [
            'install',
            '--lockfile-only',
            '--ignore-scripts',
            '--registry',
            registry,
            '--cache-dir',
            path.join(root, '.git/bun-cache'),
            ...args,
          ],
          { cwd: directory, env: { ...process.env, NO_COLOR: '1' } },
        )
        let stdout = ''
        let stderr = ''
        child.stdout.on('data', (data: Buffer) => {
          stdout += data.toString()
        })
        child.stderr.on('data', (data: Buffer) => {
          stderr += data.toString()
        })
        child.on('error', reject)
        child.on('close', (status) =>
          resolve({ status, stdout, stderr, error: undefined }),
        )
      })
    const declare = (version: string) =>
      write(
        'package.json',
        JSON.stringify({
          name: 'security-lock-verification',
          dependencies: { target: version, approved: '2.0.0' },
        }),
      )

    try {
      await new Promise<void>((resolve, reject) => {
        server.once('error', reject)
        server.listen(0, '127.0.0.1', resolve)
      })
      const address = server.address()
      if (address === null || typeof address === 'string') {
        throw new Error('The registry must listen on a local TCP port')
      }
      registry = `http://127.0.0.1:${address.port}`

      rmSync(path.join(root, 'bun.lock'))
      declare('1.0.0')
      const base = await bun(root, '--minimum-release-age', '0')
      expect(base).toMatchObject({ status: 0 })
      git('add', '.')
      git('commit', '--quiet', '-m', 'Real lockfile')
      const baseLock = read('bun.lock')

      declare('1.1.0')
      const refused = await bun(root)
      expect(refused.status).not.toBe(0)
      expect(refused.stderr).toContain('blocked by minimum-release-age')
      write('bun.lock', baseLock)

      const result = await updateSecurityLock({
        root,
        request,
        install: async (directory) => bun(directory),
        fetchJson: async (url) =>
          url.startsWith('https://api.github.com/')
            ? advisory
            : (await fetch(`${registry}/${path.basename(url)}`)).json(),
      })

      expect(result.exceptions).toContainEqual(
        expect.objectContaining({
          package: 'target',
          version: '1.1.0',
          reason: 'security-target',
        }),
      )
      expect(result.added).toEqual(['target@1.1.0'])
      expect(result.removed).toEqual(['target@1.0.0'])
      expect(read('bun.lock')).toContain('approved@2.0.0')
      // 更新後の lockfile は、例外なしの通常設定でそのまま再現できる。
      const frozen = await bun(root, '--frozen-lockfile')
      expect(frozen).toMatchObject({ status: 0 })
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()))
    }
  })
})
