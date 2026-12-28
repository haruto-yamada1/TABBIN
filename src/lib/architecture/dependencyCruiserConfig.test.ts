import { execFileSync } from 'node:child_process'
import {
  cpSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

const projectRoot = path.resolve(import.meta.dirname, '../../..')
const configPath = path.join(projectRoot, '.dependency-cruiser.cjs')
const ciWorkflowPath = path.join(projectRoot, '.github/workflows/ci.yml')
const oxlintConfigPath = path.join(projectRoot, '.oxlintrc.json')
const depcruisePath = path.join(
  projectRoot,
  'tools/legacy-tooling/arch-check.mjs',
)
const fixtureDirectories: string[] = []

/**
 * cruise() はケースごとに dependency-cruiser の子プロセスを起動する。
 * コールドスタート（SWC native binding と設定評価）に加え、coverage
 * 実行時は並列 worker と CPU を奪い合うため、単発の起動が global の
 * testTimeout（15 秒）を超えることがある（#1192 の CI 失敗の再現値:
 * 16〜21 秒）。プロセス起動を伴うケースだけ既存の流儀
 * （persistenceStateMachine.test.ts の第 3 引数 timeout）に倣って
 * 個別に上限を広げる。
 */
const CRUISE_TEST_TIMEOUT_MS = 60_000

type FixtureFiles = Readonly<Record<string, string>>

const createFixture = (files: FixtureFiles) => {
  const fixtureRoot = mkdtempSync(path.join(tmpdir(), 'tabbin-depcruise-'))
  fixtureDirectories.push(fixtureRoot)

  writeFileSync(
    path.join(fixtureRoot, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { moduleResolution: 'Bundler' } }),
  )
  cpSync(configPath, path.join(fixtureRoot, '.dependency-cruiser.cjs'))
  symlinkSync(
    path.join(projectRoot, 'node_modules'),
    path.join(fixtureRoot, 'node_modules'),
  )

  for (const [relativePath, contents] of Object.entries(files)) {
    const filePath = path.join(fixtureRoot, relativePath)
    mkdirSync(path.dirname(filePath), { recursive: true })
    writeFileSync(filePath, contents)
  }

  return fixtureRoot
}

const cruise = (files: FixtureFiles) => {
  const fixtureRoot = createFixture(files)

  try {
    execFileSync(
      process.execPath,
      [
        depcruisePath,
        '--config',
        '.dependency-cruiser.cjs',
        'src',
        '--output-type',
        'err',
      ],
      { cwd: fixtureRoot, encoding: 'utf8', stdio: 'pipe' },
    )
    return { status: 0, output: '' }
  } catch (error) {
    const result = error as {
      stderr?: string
      stdout?: string
      status?: number
    }
    return {
      status: result.status ?? 1,
      output: `${result.stdout ?? ''}${result.stderr ?? ''}`,
    }
  }
}

const removeUndefinedFiles = (
  files: Readonly<Record<string, string | undefined>>,
): FixtureFiles => {
  const definedFiles: Record<string, string> = {}
  for (const [filePath, contents] of Object.entries(files)) {
    if (contents !== undefined) {
      definedFiles[filePath] = contents
    }
  }
  return definedFiles
}

afterEach(() => {
  for (const fixtureDirectory of fixtureDirectories.splice(0)) {
    rmSync(fixtureDirectory, { recursive: true, force: true })
  }
})

describe('dependency-cruiser architecture rules', () => {
  it(
    'permits a presentation DTO and infrastructure port in the same context',
    () => {
      const result = cruise({
        'src/contexts/foo/application/ports/Store.ts':
          'export interface Store {}\n',
        'src/contexts/foo/application/dto/View.ts':
          'export interface View {}\n',
        'src/contexts/foo/infrastructure/store.ts':
          "import type { Store } from '../application/ports/Store'\nexport type Adapter = Store\n",
        'src/contexts/foo/presentation/view.ts':
          "import type { View } from '../application/dto/View'\nexport type Model = View\n",
      })
      expect(result).toEqual({ status: 0, output: '' })
    },
    CRUISE_TEST_TIMEOUT_MS,
  )

  it(
    'permits the reviewed URL policy from Analytics application only',
    () => {
      expect(
        cruise({
          'src/contexts/analytics/application/read.ts':
            "import '../../../lib/url-filter'",
          'src/lib/url-filter.ts': 'export const filter = true',
        }),
      ).toEqual({ status: 0, output: '' })
    },
    CRUISE_TEST_TIMEOUT_MS,
  )

  it.each([
    {
      name: 'unrelated Domain importing the Analytics URL policy',
      rule: 'no-foo-domain-outside-allowlist',
      files: {
        'src/contexts/foo/domain/use.ts': "import '../../../lib/url-filter'",
        'src/lib/url-filter.ts': 'export const filter = true',
      },
    },
    {
      name: 'accepted URL policy re-exporting storage',
      rule: 'closed-contract-lib-url-filter',
      files: {
        'src/contexts/analytics/application/read.ts':
          "import '../../../lib/url-filter'",
        'src/lib/url-filter.ts': "export * from './storage/raw'",
        'src/lib/storage/raw.ts': 'export const secret = 1',
      },
    },
    {
      name: 'backup schema importing a platform module',
      rule: 'closed-contract-lib-persistence-backupSchema',
      files: {
        'src/lib/persistence/backupSchema.ts':
          "import type {Api} from '../browser/raw';export type Value=Api",
        'src/lib/browser/raw.ts': 'export type Api = string',
      },
    },
    {
      name: 'lookalike capture schema file',
      rule: 'no-extension-runtime-application-outside-allowlist',
      files: {
        'src/contexts/extension-runtime/application/a.ts':
          "import '../../../types/link-capture-old'",
        'src/types/link-capture-old.ts': 'export const x=true',
      },
    },
    {
      name: 'presentation reaching composition by a relative path',
      rule: 'no-foo-presentation-outside-allowlist',
      files: {
        'src/contexts/foo/presentation/view.ts':
          "import '../../../app/composition/root'\n",
        'src/app/composition/root.ts': 'export const root = 1\n',
      },
    },
    {
      name: 'presentation reaching a platform adapter through shared UI',
      rule: 'no-ui-shared-to-platform',
      files: {
        'src/contexts/foo/presentation/view.ts':
          "import '../../../components/ui/barrel'\n",
        'src/components/ui/barrel.ts':
          "export * from '../../lib/browser/writer'\n",
        'src/lib/browser/writer.ts': 'export const write = 1\n',
      },
    },
    {
      name: 'infrastructure reaching a legacy feature via dynamic import',
      rule: 'no-foo-infrastructure-outside-allowlist',
      files: {
        'src/contexts/foo/infrastructure/adapter.ts':
          "export const load = () => import('../../../features/other/legacy')\n",
        'src/features/other/legacy.ts': 'export const value = 1\n',
      },
    },
    {
      name: 'infrastructure reaching composition',
      rule: 'no-foo-infrastructure-outside-allowlist',
      files: {
        'src/contexts/foo/infrastructure/store.ts':
          "import '../../../app/composition/root'\n",
        'src/app/composition/root.ts': 'export const root = 1\n',
      },
    },
    {
      name: 'a global runtime package in the shared kernel',
      rule: 'no-inner-layer-to-external-runtime',
      files: {
        'src/contexts/shared/escape.ts': "import 'node:fs'\n",
        'src/contexts/foo/domain/value.ts': "import '../../shared/escape'\n",
      },
    },
    {
      name: 'shared kernel re-exporting a legacy adapter',
      rule: 'no-shared-contract-outside-allowlist',
      files: {
        'src/contexts/foo/application/reader.ts':
          "import '../../shared/escape'\n",
        'src/contexts/shared/escape.ts':
          "export * from '../../lib/browser/adapter'\n",
        'src/lib/browser/adapter.ts': 'export const adapter = 1\n',
      },
    },
    {
      name: 'public API re-exporting legacy services',
      rule: 'no-foo-public-api-outside-allowlist',
      files: {
        'src/contexts/foo/public-api.ts':
          "export * from '../../features/other/legacy'\n",
        'src/features/other/legacy.ts': 'export const value = 1\n',
      },
    },
    {
      name: 'inner layer to composition',
      rule: 'no-inner-layer-to-composition-or-entrypoints',
      files: {
        'src/contexts/foo/application/useCase.ts':
          "import '../../../app/composition/root'\n",
        'src/app/composition/root.ts': 'export const root = 1\n',
      },
    },
    {
      name: 'shared kernel to business public API',
      rule: 'no-context-shared-to-business-context',
      files: {
        'src/contexts/shared/helper.ts': "import '../foo/public-api'\n",
        'src/contexts/foo/public-api.ts': 'export const api = 1\n',
      },
    },
    {
      name: 'Academy domain to infrastructure',
      rule: 'no-domain-to-outer-layer',
      files: {
        'src/contexts/academy/domain/policy.ts':
          "import '../infrastructure/adapter'\n",
        'src/contexts/academy/infrastructure/adapter.ts':
          'export const adapter = 1\n',
      },
    },
    {
      name: 'domain dependencies on storage runtime outside the allowlist',
      rule: 'no-foo-domain-outside-allowlist',
      files: {
        'src/lib/storage/zod-storage.ts': 'export const schema = 1\n',
        'src/contexts/foo/domain/entity.ts':
          "import '../../../lib/storage/zod-storage'\n",
      },
    },
    {
      name: 'domain dependencies on a legacy feature outside the allowlist',
      rule: 'no-foo-domain-outside-allowlist',
      files: {
        'src/features/ai-chat/lib/presets.ts': 'export const presets = 1\n',
        'src/contexts/foo/domain/entity.ts':
          "import '../../../features/ai-chat/lib/presets'\n",
      },
    },
    {
      name: 'application dependencies on a legacy feature outside the allowlist',
      rule: 'no-foo-application-outside-allowlist',
      files: {
        'src/features/bar/baz.ts': 'export const baz = 1\n',
        'src/contexts/foo/application/useCase.ts':
          "import '../../../features/bar/baz'\n",
      },
    },
    {
      name: 'new context domain dependencies on shared UI (auto-applied allowlist)',
      rule: 'no-analytics-domain-outside-allowlist',
      files: {
        'src/components/Button.ts': 'export const Button = 1\n',
        'src/contexts/analytics/domain/entity.ts':
          "import '../../../components/Button'\n",
      },
    },
    {
      name: 'type-only inner layer dependencies on entrypoints',
      rule: 'no-inner-layer-to-composition-or-entrypoints',
      files: {
        'src/entrypoints/background.ts': 'export interface Root {}\n',
        'src/contexts/foo/application/useCase.ts':
          "import type { Root } from '../../../entrypoints/background'\nexport type UseCaseRoot = Root\n",
      },
    },
    {
      name: 'dynamic import of infrastructure from domain',
      rule: 'no-infrastructure-construction-outside-composition',
      files: {
        'src/contexts/foo/infrastructure/repository.ts':
          'export const repository = 1\n',
        'src/contexts/foo/domain/entity.ts':
          "export const load = () => import('../infrastructure/repository')\n",
      },
    },
    {
      name: 'public-api re-export of an infrastructure implementation',
      rule: 'no-public-api-to-outer-layer',
      files: {
        'src/contexts/foo/infrastructure/repository.ts':
          'export const repository = 1\n',
        'src/contexts/foo/public-api.ts':
          "export { repository } from './infrastructure/repository'\n",
      },
    },
    {
      name: 'public-api re-export of composition wiring',
      rule: 'no-public-api-to-outer-layer',
      files: {
        'src/app/composition/root.ts': 'export const root = 1\n',
        'src/contexts/foo/public-api.ts':
          "export { root } from '../../app/composition/root'\n",
      },
    },
    {
      name: 'public-api re-export of another context internal',
      rule: 'no-foo-to-other-context-internal',
      files: {
        'src/contexts/bar/domain/entity.ts': 'export const entity = 1\n',
        'src/contexts/foo/public-api.ts':
          "export { entity } from '../bar/domain/entity'\n",
      },
    },
    {
      name: 'pure shared utility dependencies on a business context',
      rule: 'no-pure-shared-to-business',
      files: {
        'src/contexts/foo/domain/entity.ts': 'export const entity = 1\n',
        'src/utils/helper.ts': "import '../contexts/foo/domain/entity'\n",
      },
    },
    {
      name: 'retired settings parser dependency',
      rule: 'no-saved-tabs-domain-outside-allowlist',
      files: {
        'src/contexts/saved-tabs/domain/services/UserSettingsDefaults.ts':
          "import '../../../../lib/storage/zod-storage'\n",
        'src/lib/storage/zod-storage.ts': 'export const parse = 1\n',
      },
    },
    {
      name: 'retired i18n dependency in shared constants',
      rule: 'no-pure-shared-to-business',
      files: {
        'src/constants/aiChatTools.ts':
          "import '../features/i18n/lib/language'\n",
        'src/features/i18n/lib/language.ts': 'export const language = 1\n',
      },
    },
    {
      name: 'aiChatTools dependencies on a feature outside i18n',
      rule: 'no-pure-shared-to-business',
      files: {
        'src/features/other/thing.ts': 'export const thing = 1\n',
        'src/constants/aiChatTools.ts': "import '../features/other/thing'\n",
      },
    },
    {
      name: 'aiChatTools dependencies on an unrecorded i18n file',
      rule: 'no-pure-shared-to-business',
      files: {
        'src/features/i18n/lib/other.ts': 'export const other = 1\n',
        'src/constants/aiChatTools.ts': "import '../features/i18n/lib/other'\n",
      },
    },
    {
      name: 'approved pure shared jsonValue dependencies on a business context',
      rule: 'no-pure-shared-to-business',
      files: {
        'src/contexts/foo/domain/entity.ts': 'export const entity = 1\n',
        'src/lib/persistence/jsonValue.ts':
          "import '../../contexts/foo/domain/entity'\n",
      },
    },
    {
      name: 'academy domain dependencies on composition',
      rule: 'no-academy-domain-outside-allowlist',
      files: {
        'src/app/composition/root.ts': 'export const root = 1\n',
        'src/contexts/academy/domain/policy.ts':
          "import '../../../app/composition/root'\n",
      },
    },
    {
      name: 'academy application dependencies on infrastructure',
      rule: 'no-academy-application-outside-allowlist',
      files: {
        'src/contexts/academy/infrastructure/adapter.ts':
          'export const adapter = 1\n',
        'src/contexts/academy/application/useCase.ts':
          "import '../infrastructure/adapter'\n",
      },
    },
    {
      name: 'production dependencies on a context testing fixture',
      rule: 'no-production-to-test-fixtures',
      files: {
        'src/contexts/foo/testing/fixture.ts': 'export const fixture = 1\n',
        'src/lib/prod.ts': "import '../contexts/foo/testing/fixture'\n",
      },
    },
    {
      name: 'production dependencies on a test file',
      rule: 'no-production-to-test-fixtures',
      files: {
        'src/lib/helper.test.ts': 'export const helperTest = 1\n',
        'src/lib/prod.ts': "import './helper.test'\n",
      },
    },
    {
      name: 'circular dependencies',
      rule: 'no-circular',
      files: {
        'src/a.ts': "import './b'\n",
        'src/b.ts': "import './a'\n",
      },
    },
    {
      name: 'unresolved dependencies',
      rule: 'no-unresolvable',
      files: { 'src/a.ts': "import './missing'\n" },
    },
    {
      name: 'domain dependencies on React (ui-packages)',
      rule: 'no-domain-to-ui-packages',
      files: {
        'src/contexts/foo/domain/entity.ts': "import 'react'\n",
      },
    },
    {
      name: 'domain dependencies on react-router-dom',
      rule: 'no-domain-to-ui-packages',
      files: {
        'src/contexts/foo/domain/entity.ts': "import 'react-router-dom'\n",
      },
    },
    {
      name: 'domain dependencies on sonner',
      rule: 'no-domain-to-ui-packages',
      files: {
        'src/contexts/foo/domain/entity.ts': "import 'sonner'\n",
      },
    },
    {
      name: 'domain dependencies on lucide-react',
      rule: 'no-domain-to-ui-packages',
      files: {
        'src/contexts/foo/domain/entity.ts': "import 'lucide-react'\n",
      },
    },
    {
      name: 'domain dependencies on @radix-ui scoped package',
      rule: 'no-domain-to-ui-packages',
      files: {
        'src/contexts/foo/domain/entity.ts':
          "import '@radix-ui/react-dialog'\n",
      },
    },
    {
      name: 'domain dependencies on @dnd-kit scoped package',
      rule: 'no-domain-to-ui-packages',
      files: {
        'src/contexts/foo/domain/entity.ts': "import '@dnd-kit/core'\n",
      },
    },
    {
      name: 'domain dependencies on motion',
      rule: 'no-domain-to-ui-packages',
      files: {
        'src/contexts/foo/domain/entity.ts': "import 'motion'\n",
      },
    },
    {
      name: 'domain dependencies on shared UI',
      rule: 'no-domain-to-ui',
      files: {
        'src/components/Button.ts': 'export const Button = 1\n',
        'src/contexts/foo/domain/entity.ts':
          "import '../../../components/Button'\n",
      },
    },
    {
      name: 'domain dependencies on shared storage types',
      rule: 'no-domain-to-storage-types',
      files: {
        'src/types/storage.ts': 'export const storageType = 1\n',
        'src/contexts/foo/domain/entity.ts':
          "import '../../../types/storage'\n",
      },
    },
    {
      name: 'domain dependencies on outer layers',
      rule: 'no-domain-to-outer-layer',
      files: {
        'src/contexts/foo/application/useCase.ts': 'export const useCase = 1\n',
        'src/contexts/foo/domain/entity.ts':
          "import '../application/useCase'\n",
      },
    },
    {
      name: 'domain dependencies on logging runtime',
      rule: 'no-domain-application-to-logging',
      files: {
        'src/contexts/foo/domain/entity.ts':
          "import '../../../lib/logging/logger'\n",
        'src/lib/logging/logger.ts': 'export const logger = 1\n',
      },
    },
    {
      name: 'application dependencies on logging runtime',
      rule: 'no-domain-application-to-logging',
      files: {
        'src/contexts/foo/application/useCase.ts':
          "import '../../../lib/logging/logger'\n",
        'src/lib/logging/logger.ts': 'export const logger = 1\n',
      },
    },
    {
      name: 'application dependencies on infrastructure',
      rule: 'no-infrastructure-construction-outside-composition',
      files: {
        'src/contexts/foo/application/useCase.ts':
          "import '../infrastructure/repository'\n",
        'src/contexts/foo/infrastructure/repository.ts':
          'export const repository = 1\n',
      },
    },
    {
      name: 'application dependencies on presentation',
      rule: 'no-application-to-presentation',
      files: {
        'src/contexts/foo/presentation/view.ts': 'export const view = 1\n',
        'src/contexts/foo/application/useCase.ts':
          "import '../presentation/view'\n",
      },
    },
    {
      name: 'application dependencies on React (ui-packages)',
      rule: 'no-application-to-ui-packages',
      files: {
        'src/contexts/foo/application/useCase.ts': "import 'react'\n",
      },
    },
    {
      name: 'application dependencies on react-router-dom',
      rule: 'no-application-to-ui-packages',
      files: {
        'src/contexts/foo/application/useCase.ts':
          "import 'react-router-dom'\n",
      },
    },
    {
      name: 'application dependencies on sonner',
      rule: 'no-application-to-ui-packages',
      files: {
        'src/contexts/foo/application/useCase.ts': "import 'sonner'\n",
      },
    },
    {
      name: 'application dependencies on lucide-react',
      rule: 'no-application-to-ui-packages',
      files: {
        'src/contexts/foo/application/useCase.ts': "import 'lucide-react'\n",
      },
    },
    {
      name: 'application dependencies on @radix-ui scoped package',
      rule: 'no-application-to-ui-packages',
      files: {
        'src/contexts/foo/application/useCase.ts':
          "import '@radix-ui/react-dialog'\n",
      },
    },
    {
      name: 'application dependencies on @dnd-kit scoped package',
      rule: 'no-application-to-ui-packages',
      files: {
        'src/contexts/foo/application/useCase.ts': "import '@dnd-kit/core'\n",
      },
    },
    {
      name: 'application dependencies on motion',
      rule: 'no-application-to-ui-packages',
      files: {
        'src/contexts/foo/application/useCase.ts': "import 'motion'\n",
      },
    },
    {
      name: 'application dependencies on shared UI',
      rule: 'no-application-to-ui',
      files: {
        'src/components/Button.ts': 'export const Button = 1\n',
        'src/contexts/foo/application/useCase.ts':
          "import '../../../components/Button'\n",
      },
    },
    {
      name: 'infrastructure dependencies on presentation',
      rule: 'no-infrastructure-to-presentation',
      files: {
        'src/contexts/foo/infrastructure/repository.ts':
          "import '../presentation/view'\n",
        'src/contexts/foo/presentation/view.ts': 'export const view = 1\n',
      },
    },
    {
      name: 'infrastructure dependencies on React',
      rule: 'no-infrastructure-to-react',
      files: {
        'src/contexts/foo/infrastructure/adapter.ts': "import 'react'\n",
      },
    },
    {
      name: 'infrastructure dependencies on shared UI',
      rule: 'no-infrastructure-to-ui',
      files: {
        'src/components/Button.ts': 'export const Button = 1\n',
        'src/contexts/foo/infrastructure/adapter.ts':
          "import '../../../components/Button'\n",
      },
    },
    {
      name: 'unrestricted writer from an arbitrary composition root',
      rule: 'no-unowned-indexeddb-writer',
      files: {
        'src/app/composition/anotherDataPlane.ts':
          "import '../../contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceUnitOfWork'\n",
        'src/contexts/saved-tabs/infrastructure/persistence/indexed-db/IndexedDbPersistenceUnitOfWork.ts':
          'export {}\n',
      },
    },
    {
      name: 'whole-model replacement outside backup recovery',
      rule: 'no-unowned-indexeddb-replacement',
      files: {
        'src/app/composition/anotherDataPlane.ts':
          "import '../../contexts/foo/infrastructure/persistence/indexed-db/IndexedDbPersistenceReplacementAdapter'\n",
        'src/contexts/foo/infrastructure/persistence/indexed-db/IndexedDbPersistenceReplacementAdapter.ts':
          'export {}\n',
      },
    },
    {
      name: 'presentation dependencies on infrastructure',
      rule: 'no-infrastructure-construction-outside-composition',
      files: {
        'src/contexts/foo/infrastructure/repository.ts':
          'export const repository = 1\n',
        'src/contexts/foo/presentation/view.ts':
          "import '../infrastructure/repository'\n",
      },
    },
    {
      name: 'type-only presentation dependencies on infrastructure',
      rule: 'no-infrastructure-construction-outside-composition',
      files: {
        'src/contexts/foo/infrastructure/repository.ts':
          'export interface Repository {}\n',
        'src/contexts/foo/presentation/view.ts':
          "import type { Repository } from '../infrastructure/repository'\nexport type ViewRepository = Repository\n",
      },
    },
    {
      name: 'domain dependencies on infrastructure',
      rule: 'no-infrastructure-construction-outside-composition',
      files: {
        'src/contexts/foo/infrastructure/repository.ts':
          'export const repository = 1\n',
        'src/contexts/foo/domain/entity.ts':
          "import '../infrastructure/repository'\n",
      },
    },
    {
      name: 'shared utility dependencies on infrastructure',
      rule: 'no-infrastructure-construction-outside-composition',
      files: {
        'src/contexts/foo/infrastructure/repository.ts':
          'export const repository = 1\n',
        'src/lib/helper.ts':
          "import '../contexts/foo/infrastructure/repository'\n",
      },
    },
    {
      name: 'presentation dependencies on domain',
      rule: 'no-presentation-to-domain',
      files: {
        'src/contexts/foo/domain/entity.ts': 'export const entity = 1\n',
        'src/contexts/foo/presentation/view.ts': "import '../domain/entity'\n",
      },
    },
    {
      name: 'type-only presentation dependencies on domain',
      rule: 'no-presentation-to-domain',
      files: {
        'src/contexts/foo/domain/entity.ts':
          'export interface DomainEntity {}\n',
        'src/contexts/foo/presentation/view.ts':
          "import type { DomainEntity } from '../domain/entity'\nexport type ViewEntity = DomainEntity\n",
      },
    },
    {
      name: 'presentation test dependencies on domain',
      rule: 'no-presentation-tests-to-domain',
      files: {
        'src/contexts/foo/domain/entity.ts': 'export const entity = 1\n',
        'src/contexts/foo/presentation/view.test.ts':
          "import '../domain/entity'\n",
      },
    },
    {
      name: 'type-only presentation test dependencies on domain',
      rule: 'no-presentation-tests-to-domain',
      files: {
        'src/contexts/foo/domain/entity.ts':
          'export interface DomainEntity {}\n',
        'src/contexts/foo/presentation/view.test.tsx':
          "import type { DomainEntity } from '../domain/entity'\nexport type ViewEntity = DomainEntity\n",
      },
    },
    {
      name: 'direct dependencies on another context internal file',
      rule: 'no-foo-to-other-context-internal',
      files: {
        'src/contexts/bar/domain/entity.ts': 'export const entity = 1\n',
        'src/contexts/foo/domain/entity.ts':
          "import '../../bar/domain/entity'\n",
      },
    },
    {
      name: 'type-only direct dependencies on another context internal file',
      rule: 'no-foo-to-other-context-internal',
      files: {
        'src/contexts/bar/domain/entity.ts':
          'export interface OtherContextEntity {}\n',
        'src/contexts/foo/domain/entity.ts':
          "import type { OtherContextEntity } from '../../bar/domain/entity'\nexport type FooEntity = OtherContextEntity\n",
      },
    },
    {
      name: 'legacy feature dependencies on context domain',
      rule: 'no-legacy-features-to-context-internals',
      files: {
        'src/contexts/saved-tabs/domain/entity.ts': 'export const entity = 1\n',
        'src/features/foo/bar.ts':
          "import '../../contexts/saved-tabs/domain/entity'\n",
      },
    },
    {
      name: 'legacy feature dependencies on context application',
      rule: 'no-legacy-features-to-context-internals',
      files: {
        'src/contexts/saved-tabs/application/useCase.ts':
          'export const useCase = 1\n',
        'src/features/foo/bar.ts':
          "import '../../contexts/saved-tabs/application/useCase'\n",
      },
    },
    {
      name: 'legacy feature dependencies on context infrastructure',
      rule: 'no-legacy-features-to-context-internals',
      files: {
        'src/contexts/saved-tabs/infrastructure/repo.ts':
          'export const repo = 1\n',
        'src/features/foo/bar.ts':
          "import '../../contexts/saved-tabs/infrastructure/repo'\n",
      },
    },
  ])(
    'rejects $name with $rule',
    ({ files, rule }) => {
      const result = cruise(removeUndefinedFiles(files))

      expect(result.status).not.toBe(0)
      expect(result.output).toContain(rule)
    },
    CRUISE_TEST_TIMEOUT_MS,
  )

  it(
    'allows dependencies that point inward from application to domain',
    () => {
      const result = cruise({
        'src/contexts/foo/application/useCase.ts':
          "import '../domain/entity'\n",
        'src/contexts/foo/domain/entity.ts': 'export const entity = 1\n',
      })

      expect(result).toEqual({ status: 0, output: '' })
    },
    CRUISE_TEST_TIMEOUT_MS,
  )

  it(
    'allows cross-context import through public-api.ts',
    () => {
      const result = cruise({
        'src/contexts/bar/public-api.ts': 'export const barApi = 1\n',
        'src/contexts/foo/application/useCase.ts':
          "import '../../bar/public-api'\n",
      })

      expect(result).toEqual({ status: 0, output: '' })
    },
    CRUISE_TEST_TIMEOUT_MS,
  )

  it(
    'allows legacy feature dependencies on context public API',
    () => {
      const result = cruise({
        'src/contexts/saved-tabs/public-api.ts':
          'export const savedTabsApi = 1\n',
        'src/features/foo/bar.ts':
          "import '../../contexts/saved-tabs/public-api'\n",
      })

      expect(result).toEqual({ status: 0, output: '' })
    },
    CRUISE_TEST_TIMEOUT_MS,
  )

  it(
    'allows legacy feature dependencies on context presentation entry point',
    () => {
      const result = cruise({
        'src/contexts/saved-tabs/presentation/route.tsx':
          'export const SavedTabsRoute = 1\n',
        'src/features/foo/bar.ts':
          "import '../../contexts/saved-tabs/presentation/route'\n",
      })

      expect(result).toEqual({ status: 0, output: '' })
    },
    CRUISE_TEST_TIMEOUT_MS,
  )

  it(
    'allows composition layer to wire infrastructure implementations',
    () => {
      const result = cruise({
        'src/contexts/foo/infrastructure/repository.ts':
          'export const repository = 1\n',
        'src/app/composition/wireRepositories.ts':
          "import '../../contexts/foo/infrastructure/repository'\n",
      })

      expect(result).toEqual({ status: 0, output: '' })
    },
    CRUISE_TEST_TIMEOUT_MS,
  )

  it(
    'allows type-only cross-context import through public-api.ts',
    () => {
      const result = cruise({
        'src/contexts/bar/public-api.ts': 'export interface BarApi {}\n',
        'src/contexts/foo/application/useCase.ts':
          "import type { BarApi } from '../../bar/public-api'\nexport type FooApi = BarApi\n",
      })

      expect(result).toEqual({ status: 0, output: '' })
    },
    CRUISE_TEST_TIMEOUT_MS,
  )

  it(
    'allows entrypoints to wire infrastructure implementations',
    () => {
      const result = cruise({
        'src/contexts/foo/infrastructure/repository.ts':
          'export const repository = 1\n',
        'src/entrypoints/background.ts':
          "import '../contexts/foo/infrastructure/repository'\n",
      })

      expect(result).toEqual({ status: 0, output: '' })
    },
    CRUISE_TEST_TIMEOUT_MS,
  )

  it(
    'allows cross-context import to shared kernel',
    () => {
      const result = cruise({
        'src/contexts/shared/kernel.ts': 'export const sharedKernel = 1\n',
        'src/contexts/foo/application/useCase.ts':
          "import '../../shared/kernel'\n",
      })

      expect(result).toEqual({ status: 0, output: '' })
    },
    CRUISE_TEST_TIMEOUT_MS,
  )

  it(
    'allows infrastructure to import from other infrastructure',
    () => {
      const result = cruise({
        'src/contexts/foo/infrastructure/repository.ts':
          'export const repository = 1\n',
        'src/contexts/foo/infrastructure/adapter.ts': "import './repository'\n",
      })

      expect(result).toEqual({ status: 0, output: '' })
    },
    CRUISE_TEST_TIMEOUT_MS,
  )

  it(
    'allows domain dependencies on approved pure shared types',
    () => {
      const result = cruise({
        'src/lib/persistence/jsonValue.ts': 'export type JsonValue = string\n',
        'src/contexts/foo/domain/entity.ts':
          "import type { JsonValue } from '../../../lib/persistence/jsonValue'\nexport type EntityValue = JsonValue\n",
      })

      expect(result).toEqual({ status: 0, output: '' })
    },
    CRUISE_TEST_TIMEOUT_MS,
  )

  it(
    'allows application dependencies on approved pure shared utilities',
    () => {
      const result = cruise({
        'src/utils/handlePromiseSettlement.ts':
          'export const settle = (): void => {}\n',
        'src/contexts/foo/application/useCase.ts':
          "import '../../../utils/handlePromiseSettlement'\n",
      })

      expect(result).toEqual({ status: 0, output: '' })
    },
    CRUISE_TEST_TIMEOUT_MS,
  )

  it(
    'allows academy application dependencies on a context public API',
    () => {
      const result = cruise({
        'src/contexts/saved-tabs/public-api.ts':
          'export interface SavedTabsApi {}\n',
        'src/contexts/academy/application/dto.ts':
          "import type { SavedTabsApi } from '../../../contexts/saved-tabs/public-api'\nexport type AcademyDto = SavedTabsApi\n",
      })

      expect(result).toEqual({ status: 0, output: '' })
    },
    CRUISE_TEST_TIMEOUT_MS,
  )

  it(
    'allows test files to depend on testing fixtures',
    () => {
      const result = cruise({
        'src/contexts/foo/testing/fixture.ts': 'export const fixture = 1\n',
        'src/lib/prod.test.ts': "import '../contexts/foo/testing/fixture'\n",
      })

      expect(result).toEqual({ status: 0, output: '' })
    },
    CRUISE_TEST_TIMEOUT_MS,
  )

  it('keeps the configuration CommonJS-compatible', () => {
    expect(readFileSync(configPath, 'utf8')).toContain('module.exports')
  })

  it('enables import/no-cycle in oxlint as early lint detection', () => {
    const oxlintConfig = JSON.parse(readFileSync(oxlintConfigPath, 'utf8')) as {
      rules: Record<string, unknown>
    }

    expect(oxlintConfig.rules['import/no-cycle']).toEqual([
      'error',
      { ignoreTypes: true, ignoreExternal: true, maxDepth: 10 },
    ])
  })

  it('keeps translation consumers independent of the settings adapter', () => {
    const view = 'src/contexts/sample/presentation/page.ts'
    const provider = 'src/features/i18n/context/I18nProvider.tsx'
    const context = 'src/features/i18n/context/I18nContext.ts'
    const adapter = 'src/features/i18n/context/StoredLanguageProvider.tsx'
    const files = {
      [view]: "import '../../../features/i18n/context/I18nProvider'",
      [provider]: "export {useI18n} from './I18nContext'",
      [context]: "export const useI18n = () => 'ja'",
      [adapter]: "import '../../../lib/storage/settings'",
      'src/lib/storage/settings.ts': "export const read = () => 'ja'",
    }
    expect(cruise(files).status).toBe(0)
    const direct = cruise({
      ...files,
      [view]: "import '../../../features/i18n/context/StoredLanguageProvider'",
    })
    expect(direct.status).not.toBe(0)
    expect(direct.output).toContain('no-presentation-to-language-storage')
    for (const file of [provider, context]) {
      const reexport = cruise({
        ...files,
        [file]: "export * from './StoredLanguageProvider'",
      })
      expect(reexport.status).not.toBe(0)
      expect(reexport.output).toContain('no-i18n-context-to-adapters')
    }
  })

  it('runs the architecture check in CI', () => {
    expect(readFileSync(ciWorkflowPath, 'utf8')).toContain(
      'run: bun run arch:check',
    )
  })
})
