import { relative, resolve } from 'node:path'

import * as ts from '#typescript-parser'
import { API } from 'typescript/unstable/sync'
import { describe, expect, it } from 'vitest'

import type { SavedTabsPresentationPorts } from '@/contexts/saved-tabs/application/ports/SavedTabsPresentationPorts'

// The compiler inspects this function. It is never executed against a browser.
const boundaryExamples = (
  ports: SavedTabsPresentationPorts,
  ui: { open: () => void },
) => {
  const send = ports.messagingPort.send
  const { saveTabGroups } = ports.categoryAssignmentPort
  void send({ action: 'saveAllOpenTabs' })
  void saveTabGroups([])
  const operation = 'open'
  void ports.browserTabPort[operation]({ url: 'https://example.org' })
  void ports.browserWindowPort?.openWithUrls({ urls: [] })
  ui.open()
  ports.storageChangePort.subscribe(() => {})
}

const protectedPorts = new Set([
  'messagingport.ts',
  'browsertabport.ts',
  'browserwindowport.ts',
  'categoryassignmentport.ts',
])
const root = process.cwd()
const config = resolve(root, 'tsconfig.json')
const fixture = 'src/contexts/saved-tabs/presentationPortBoundary.test.ts'

const scanCalls = () => {
  const api = new API({ cwd: root })
  const violations: string[] = []
  const controls: string[] = []
  try {
    const snapshot = api.updateSnapshot({ openProjects: [config] })
    try {
      const project = snapshot.getProject(config)
      if (!project) {
        throw new Error('Saved Tabs tsconfig not loaded')
      }
      const { program, checker } = project
      const files = program.getSourceFileNames().filter((file) => {
        const path = relative(root, file).replaceAll('\\', '/')
        return (
          path === fixture ||
          (path.startsWith('src/contexts/saved-tabs/presentation/') &&
            !/\.(?:stories|test)\.tsx?$/.test(path))
        )
      })
      for (const file of files) {
        const path = relative(root, file).replaceAll('\\', '/')
        const source = program.getSourceFile(file)
        if (!source) {
          throw new Error('Missing presentation source')
        }
        const visit = (node: ts.Node): void => {
          if (ts.isCallExpression(node)) {
            const target = checker
              .getResolvedSignature(node)
              ?.declaration?.path.replaceAll('\\', '/')
              .toLowerCase()
            if (
              target &&
              protectedPorts.has(target.split('/').at(-1) ?? '') &&
              target.includes('/saved-tabs/application/ports/')
            ) {
              if (path === fixture) {
                controls.push(node.expression.getText(source))
              } else {
                violations.push(
                  [path, node.expression.getText(source)].join(' '),
                )
              }
            }
          }
          ts.forEachChild(node, visit)
        }
        visit(source)
      }
      return { controls, violations, count: files.length }
    } finally {
      snapshot.dispose()
    }
  } finally {
    api.close()
  }
}

describe('Saved Tabs presentation operations', () => {
  const result = scanCalls()

  it('recognizes aliases and computed access while allowing subscriptions and unrelated UI methods', () => {
    expect(boundaryExamples).toBeTypeOf('function')
    expect(result.controls).toEqual([
      'send',
      'saveTabGroups',
      'ports.browserTabPort[operation]',
      'ports.browserWindowPort?.openWithUrls',
    ])
  })

  it('routes business operations through Application', () => {
    expect(result.count).toBeGreaterThan(100)
    expect(result.violations).toEqual([])
  })
})
