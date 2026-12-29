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
    model: string
    permissions: Rule[]
    policies: Rule[]
  }
  const globalConfig = JSON.parse(
    readProjectFile('docs/maintenance/opencode-global.json'),
  ) as { policies: Rule[] }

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
    for (const path of ['package.json', 'wxt.config.ts']) {
      expect(project.permissions).toContainEqual({
        action: 'edit',
        resource: path,
        effect: 'deny',
      })
      // A task-specific ask must be able to narrow both edit and staging.
      expect(project.permissions).toContainEqual({
        action: 'shell',
        resource: `*${path}*`,
        effect: 'deny',
      })
      expect(project.policies).not.toContainEqual({
        action: 'tool.use',
        resource: `shell:*${path}*`,
        effect: 'deny',
      })
    }
  })

  it('allows only the two TABBIN publishing commands on the implementation agent', () => {
    expect(project.agents.tabbin?.permissions).toEqual(
      ['push', 'create'].map((operation) => ({
        action: 'shell',
        resource: `bun tools/scripts/tabbin-pr.ts ${operation}`,
        effect: 'allow',
      })),
    )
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
      'shell:*gh pr create *',
    ]) {
      expect(globalConfig.policies).toContainEqual({
        action: 'tool.use',
        resource,
        effect: 'deny',
      })
    }
    const denies = project.policies.filter(({ effect }) => effect === 'deny')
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
      [{ action: 'provider.use', resource: 'opencode', effect: 'allow' }],
    )
  })
})

type Rule = { action: string; effect: string; resource: string }
