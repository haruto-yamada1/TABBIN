import { readFileSync } from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

const projectRoot = path.resolve(import.meta.dirname, '..', '..')

const readProjectFile = (relativePath: string): string =>
  readFileSync(path.join(projectRoot, relativePath), 'utf8')

describe('coverage completion contract matches vitest.ci.config.ts', () => {
  it('repository guidelines do not require coverage 100% as a fixed threshold', () => {
    const guidelines = readProjectFile(
      '.apm/instructions/repository-guidelines.instructions.md',
    )
    expect(guidelines).not.toContain('coverage 100%')
    // The threshold source of truth must be vitest.ci.config.ts.
    expect(guidelines).toContain('vitest.ci.config.ts')
  })

  it('test-selection skill does not claim a 100% threshold is configured', () => {
    const skill = readProjectFile('.apm/skills/test-selection/SKILL.md')
    expect(skill).not.toContain('coverage 100% を報告')
    expect(skill).not.toContain('100% threshold が指定')
    expect(skill).not.toMatch(/coverage 100% の扱い/)
  })

  it('instruction wording does not contradict the actual vitest global thresholds', async () => {
    const configModule = await import(
      path.join(projectRoot, 'vitest.ci.config.ts')
    )
    const config = configModule.default as {
      test?: {
        coverage?: {
          thresholds?: {
            statements?: number
            branches?: number
            functions?: number
            lines?: number
          }
        }
      }
    }
    const thresholds = config.test?.coverage?.thresholds
    expect(thresholds).toBeDefined()
    expect(thresholds?.statements).toBeLessThan(100)
    expect(thresholds?.lines).toBeLessThan(100)

    const guidelines = readProjectFile(
      '.apm/instructions/repository-guidelines.instructions.md',
    )
    // No fixed "100%" completion condition may remain.
    expect(guidelines).not.toMatch(/coverage\s*100%/)
  })
})

describe('apm compilation excludes nested worktree sources', () => {
  it('apm.yml compilation.exclude contains .worktrees/** so stale worktree primitives do not leak into generated artifacts', () => {
    const apmYml = readProjectFile('apm.yml')
    const excludeIndex = apmYml.indexOf('exclude:')
    const compilationIndex = apmYml.indexOf('compilation:')
    expect(compilationIndex).toBeGreaterThanOrEqual(0)
    expect(excludeIndex).toBeGreaterThan(compilationIndex)
    const excludeSection = apmYml.slice(excludeIndex)
    expect(excludeSection).toContain('- .worktrees/**')
  })
})

describe('OpenCode implementation contract', () => {
  const project = JSON.parse(readProjectFile('opencode.json')) as {
    agents: Record<string, { model: string; permissions?: Rule[] }>
    default_agent: string
    mcp: { servers: Record<string, { disabled?: boolean }> }
    model: string
    permissions: Rule[]
    policies: Rule[]
  }
  const globalConfig = JSON.parse(
    readProjectFile('docs/maintenance/opencode-global.json'),
  ) as { policies: Rule[] }

  it('keeps all configured MCP servers enabled', () => {
    expect(project.mcp.servers).toHaveProperty('playwright')
    expect(project.mcp.servers).toHaveProperty('context7')
    expect(
      Object.entries(project.mcp.servers)
        .filter(([, server]) => server.disabled === true)
        .map(([name]) => name),
    ).toEqual([])
  })

  it('does not deny MCP server use in project policy', () => {
    expect(
      project.policies.filter(
        ({ action, effect }) => action === 'mcp.use' && effect === 'deny',
      ),
    ).toEqual([])
  })

  it('keeps shared instructions short and avoids automatic run capture', () => {
    for (const path of ['AGENTS.md', 'CLAUDE.md']) {
      const guide = readProjectFile(path)
      expect(guide.trimEnd().split('\n').length).toBeLessThan(200)
      expect(Buffer.byteLength(guide)).toBeLessThanOrEqual(8000)
      expect(guide).toContain('$tabbin-task')
    }
    const hooks = readProjectFile('.apm/hooks/claude-quality-hooks.json')
    expect(hooks).not.toMatch(
      /harness-(event-capture|session-context|profile-gate)/,
    )
    expect(hooks).toContain('publish-verify.sh')
    expect(hooks).toContain('harness-config-protection.sh')
  })

  it('pins normal, risk, planning and maintenance agents to the free model', () => {
    expect(project.default_agent).toBe('tabbin')
    expect(project.model).toBe('opencode/deepseek-v4.1-flash-free')
    for (const name of [
      'tabbin',
      'tabbin-risk',
      'plan',
      'summary',
      'title',
      'compaction',
    ]) {
      expect(project.agents[name]?.model).toBe(project.model)
    }
    expect(project.agents['tabbin-risk']?.permissions).toEqual([
      { action: 'edit', resource: '*', effect: 'deny' },
    ])
  })

  const permissionEffect = (
    action: 'edit' | 'shell',
    resource: string,
    agent = 'tabbin',
  ): string => {
    const policy = lastEffect(
      [...project.policies, ...globalConfig.policies],
      'tool.use',
      `${action}:${resource}`,
    )
    if (policy === 'deny') {
      return policy
    }
    return (
      lastEffect(
        [...project.permissions, ...(project.agents[agent]?.permissions ?? [])],
        action,
        resource,
      ) ?? 'ask'
    )
  }

  const shellEffect = (command: string, agent = 'tabbin'): string =>
    permissionEffect('shell', command, agent)

  it('allows edits only to the two authorized manifests for tabbin', () => {
    // The owner approved editing existing dependency declarations in these two
    // manifests. The project default and the risk agent still deny both paths.
    for (const manifest of [
      'package.json',
      'tools/legacy-tooling/package.json',
    ]) {
      expect(permissionEffect('edit', manifest)).toBe('allow')
      for (const agent of ['tabbin-risk', 'plan', 'title']) {
        expect(permissionEffect('edit', manifest, agent)).toBe('deny')
      }
      for (const command of [
        'git diff --',
        'git diff --cached --',
        'git add --',
      ]) {
        expect(shellEffect(`${command} ${manifest}`)).toBe('allow')
      }
    }

    for (const path of [
      'other/package.json',
      'wxt.config.ts',
      'nested/wxt.config.ts',
      'bun.lock',
      'bunfig.toml',
      '.ncurc.json',
      'opencode.json',
      '.git/hooks/pre-commit',
      '.apm/instructions/harness.instructions.md',
      'tools/scripts/tabbin-pr.ts',
    ]) {
      expect([path, permissionEffect('edit', path)]).toEqual([path, 'deny'])
    }
    // Keep the per-task ask available for the existing risk-agent workflow.
    expect(project.permissions).toContainEqual({
      action: 'shell',
      resource: '*wxt.config.ts*',
      effect: 'deny',
    })
    expect(project.policies).not.toContainEqual({
      action: 'tool.use',
      resource: 'shell:*wxt.config.ts*',
      effect: 'deny',
    })
  })

  it('allows only tabbin to edit, diff and stage the root CI workflow', () => {
    const workflow = '.github/workflows/ci.yml'
    expect(permissionEffect('edit', workflow)).toBe('allow')
    for (const command of [
      'git diff --',
      'git diff --cached --',
      'git add --',
    ]) {
      expect(shellEffect(`${command} ${workflow}`)).toBe('allow')
      for (const agent of ['tabbin-risk', 'plan', 'title', 'build']) {
        expect(shellEffect(`${command} ${workflow}`, agent)).toBe('deny')
      }
    }
    for (const agent of ['tabbin-risk', 'plan', 'title', 'build']) {
      expect(permissionEffect('edit', workflow, agent)).toBe('deny')
    }
  })

  it('denies other workflow paths and shell commands for tabbin', () => {
    const workflow = '.github/workflows/ci.yml'
    const otherWorkflow = '.github/workflows/release.yml'
    for (const path of [
      otherWorkflow,
      `${workflow}.bak`,
      `nested/${workflow}`,
    ]) {
      expect(permissionEffect('edit', path)).toBe('deny')
      for (const command of [
        'git diff --',
        'git diff --cached --',
        'git add --',
      ]) {
        expect(shellEffect(`${command} ${path}`)).toBe('deny')
      }
    }
    for (const command of [
      `git add -- ${workflow} ${otherWorkflow}`,
      `git add -- ${workflow} README.md`,
      `git restore -- ${workflow}`,
      `cat ${workflow}`,
    ]) {
      expect(shellEffect(command)).toBe('deny')
    }
  })

  it('allows routine commands without prompting only for the implementation agent', () => {
    for (const command of [
      'git log --oneline -20',
      'git log --oneline -20 -- package.json bun.lock docs/maintenance/dependency-updates.md',
      'bun --version',
      'bun run apm:sync',
      'bun run deps:check',
      'bun install --frozen-lockfile',
      'bun run quality:check',
      'bun run test:coverage',
      'bun run security:audit',
      'bun tools/scripts/tabbin-pr.ts push',
      'bun tools/scripts/tabbin-pr.ts create',
      'gh pr create --base develop',
      'vercel --version',
    ]) {
      expect([command, shellEffect(command)]).toEqual([command, 'allow'])
    }
    expect(shellEffect('bun --version', 'tabbin-risk')).toBe('ask')
    expect(shellEffect('bun --version', 'plan')).toBe('deny')
  })

  it('allows the documented dependency refresh commands for tabbin', () => {
    const legacyArgs =
      '-- --packageFile tools/legacy-tooling/package.json --configFilePath .'
    for (const command of [
      'bun run deps:check',
      'bun run deps:update',
      'bun run deps:verify',
      'bun run deps:install',
      'bun run verify:toolchain-versions',
      'bun run security:audit',
      'bun run quality:check',
      'bun run test:coverage',
      'bun install',
      'git diff -- package.json tools/legacy-tooling/package.json bun.lock',
      'git restore -- package.json tools/legacy-tooling/package.json bun.lock',
      `bun run deps:check ${legacyArgs}`,
      `bun run deps:update ${legacyArgs}`,
    ]) {
      expect([command, shellEffect(command)]).toEqual([command, 'allow'])
      expect(shellEffect(command, 'plan')).toBe('deny')
    }
    expect(shellEffect('bun install', 'tabbin-risk')).toBe('deny')
  })

  it('allows Bun update and install by name only for tabbin', () => {
    for (const command of [
      'bun update',
      'bun update playwright-core',
      'bun update @playwright/test',
      'bun i',
      'bun i some-package',
      'bun i @playwright/test',
    ]) {
      expect([command, shellEffect(command)]).toEqual([command, 'allow'])
      expect(shellEffect(command, 'tabbin-risk')).toBe('ask')
      expect(shellEffect(command, 'plan')).toBe('deny')
    }
  })

  it('blocks Bun update and install options and explicit versions', () => {
    for (const command of [
      'bun update playwright-core@1.66.1',
      'bun update @playwright/test@latest',
      'bun update --latest',
      'bun update playwright-core --latest',
      'bun update -l',
      'bun update -L',
      'bun update -i',
      'bun update --interactive',
      'bun update --minimum-release-age=0',
      'bun update --config other.toml',
      'bun update -c other.toml',
      'bun update github:owner/package',
      'bun update owner/package',
      'bun update @playwright/test owner/package',
      'bun update package.json',
      'bun i some-package@1.0.0',
      'bun i @playwright/test@latest',
      'bun i some-package --minimum-release-age=0',
      'bun i --minimum-release-age=0 some-package',
      'bun i -c other.toml some-package',
      'bun i --registry https://example.invalid some-package',
      'bun i github:owner/package',
      'bun i owner/package',
      'bun i @playwright/test ./package',
      'bun i package.json',
    ]) {
      expect([command, shellEffect(command)]).toEqual([command, 'deny'])
    }
  })

  it('keeps direct publication and protected changes blocked by shell rules', () => {
    for (const command of [
      'git push origin HEAD:develop',
      'git push --force-with-lease origin topic',
      'gh pr merge',
      'gh release create v1.0.0',
      'npm publish',
      'bun publish',
      'yarn publish',
      'pnpm publish',
      'wrangler deploy',
      'vercel',
      'vercel deploy',
      'vercel --yes',
      'vercel -y',
      'vercel --yes --prod',
      'vercel --prod --yes',
      'bun run deploy',
      'bun install some-package',
      'bun add some-package',
      'bun remove some-package',
      'bun run deps:update -- --packageFile another/package.json',
      'bun run --silent deps:update',
      'bun --silent run deps:update',
      'bun deps:update',
      'git add -- other/package.json',
      'git add -- wxt.config.ts',
      'git add -- package.json wxt.config.ts',
      'git restore -- package.json other/package.json bun.lock',
      'git diff -- other/package.json',
      'git add -- bunfig.toml',
      'git add -- .ncurc.json',
      'bun install --no-save some-package',
      'git diff -- opencode.json',
      'curl https://example.invalid',
      'bun tools/scripts/tabbin-pr.ts push --force',
    ]) {
      expect([command, shellEffect(command)]).toEqual([command, 'deny'])
    }
    expect(project.permissions).toContainEqual({
      action: 'shell',
      resource: '*tabbin-pr.ts*',
      effect: 'deny',
    })
    expect(project.policies).toContainEqual({
      action: 'tool.use',
      resource: 'edit:*tools/scripts/tabbin-pr.ts',
      effect: 'deny',
    })
  })

  it('keeps non-overridable user rules separate from agent permissions', () => {
    expect(
      globalConfig.policies.every(
        ({ action, effect }) => action === 'tool.use' && effect === 'deny',
      ),
    ).toBe(true)
    for (const resource of [
      'external_directory:*',
      'shell:git push *',
      'shell:*npm publish *',
      'shell:*gh pr merge *',
      'shell:*gh release *',
    ]) {
      expect(globalConfig.policies).toContainEqual({
        action: 'tool.use',
        resource,
        effect: 'deny',
      })
    }
    const denies = project.policies.filter(({ effect }) => effect === 'deny')
    for (const flag of ['--prod', '--yes', '-y']) {
      expect(denies).toContainEqual({
        action: 'tool.use',
        resource: `shell:*vercel *${flag} *`,
        effect: 'deny',
      })
    }
    expect(denies).toContainEqual({
      action: 'tool.use',
      resource: 'shell:*opencode-task-permissions.ts*',
      effect: 'deny',
    })
    for (const path of [
      'tools/scripts/opencode-task-permissions.ts',
      'opencode.json',
      'opencode.jsonc',
      '.opencode/*',
      '.apm/*',
      '.codex/*',
      '.claude/*',
      'AGENTS.md',
      'CLAUDE.md',
      'GEMINI.md',
      '.git/*',
      '.husky/*',
      '.githooks/*',
    ]) {
      expect(denies).toContainEqual({
        action: 'tool.use',
        resource: `edit:*${path}`,
        effect: 'deny',
      })
    }
    for (const resource of ['rtk', 'context-mode']) {
      expect(denies).toContainEqual({
        action: 'skill.use',
        resource,
        effect: 'deny',
      })
    }
    expect(project.policies.filter(({ effect }) => effect === 'allow')).toEqual(
      [
        { action: 'provider.use', resource: 'opencode', effect: 'allow' },
        {
          action: 'tool.use',
          resource: 'edit:.github/workflows/ci.yml',
          effect: 'allow',
        },
        {
          action: 'tool.use',
          resource: 'shell:bun install',
          effect: 'allow',
        },
        {
          action: 'tool.use',
          resource: 'shell:bun install --frozen-lockfile',
          effect: 'allow',
        },
        {
          action: 'tool.use',
          resource: 'shell:git diff -- .github/workflows/ci.yml',
          effect: 'allow',
        },
        {
          action: 'tool.use',
          resource: 'shell:git diff --cached -- .github/workflows/ci.yml',
          effect: 'allow',
        },
        {
          action: 'tool.use',
          resource: 'shell:git add -- .github/workflows/ci.yml',
          effect: 'allow',
        },
      ],
    )
  })
})

type Rule = { action: string; effect: string; resource: string }

const matchesResource = (pattern: string, value: string): boolean => {
  const regex = pattern
    .replace(/[.+^${}()|[\]\\]/g, String.raw`\$&`)
    .replace(/\*/g, '.*')
    .replace(/\?/g, '.')
  return (
    new RegExp(`^${regex}$`).test(value) ||
    (pattern.endsWith(' *') && matchesResource(pattern.slice(0, -2), value))
  )
}

const lastEffect = (rules: Rule[], action: string, resource: string) =>
  rules.findLast(
    (rule) =>
      rule.action === action && matchesResource(rule.resource, resource),
  )?.effect
