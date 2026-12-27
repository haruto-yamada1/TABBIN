/// <reference types="node" />
const fs = process.getBuiltinModule('node:fs')
const path = process.getBuiltinModule('node:path')

const contextsDirectory = path.join(__dirname, 'src', 'contexts')

/** @param {string} value */
const escapeRegExp = (value) =>
  value.replaceAll(/[.*+?^${}()|[\]\\]/gu, String.raw`\$&`)

// UI / routing / notification / animation 系 npm package。
// domain / application 層はこれら UI 実装詳細に依存してはならない
// (issue #574)。infrastructure 層の adapter は許可する。
const uiPackagesPattern =
  '(^|/)node_modules/(react|react-dom|react-router-dom|sonner|lucide-react|@radix-ui|@dnd-kit|motion)(/|$)'

const getContextNames = () => {
  if (!fs.existsSync(contextsDirectory)) {
    return []
  }

  return fs
    .readdirSync(contextsDirectory, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith('.'))
    .map((entry) => entry.name)
}

// ──────────────────────────────────────────────────────────────────────
// Cross-context import policy (issue #585)
//
// A context may depend on another context ONLY through that context's
// public API file: src/contexts/{context-name}/public-api.ts
//
// Internal files (domain, application, infrastructure, presentation,
// testing, etc.) of another context must NOT be imported directly.
//
// src/contexts/shared/ is a shared kernel. Any context may import from
// it freely — no public-api.ts restriction applies.
// ──────────────────────────────────────────────────────────────────────
const noCrossContextRules = getContextNames().map((contextName) => {
  const escapedContextName = escapeRegExp(contextName)

  return {
    name: `no-${contextName}-to-other-context-internal`,
    comment: `${contextName} context must depend on another context only through its public-api.ts`,
    severity: 'error',
    from: {
      path: `^src/contexts/${escapedContextName}/`,
    },
    to: {
      path: `^src/contexts/(?!${escapedContextName}/)[^/]+/`,
      pathNot: [
        // shared kernel — freely importable by any context
        '^src/contexts/shared/',
        // public API entry point — the only allowed cross-context surface
        String.raw`^src/contexts/[^/]+/public-api\.ts$`,
      ],
    },
  }
})

// ──────────────────────────────────────────────────────────────────────
// Dependency allowlist (issue #1192)
//
// All four context layers are allowlisted: a production file in those
// layers may depend only on the targets listed in the rule's pathNot.
// Everything else under src/ is an error. The full matrix, the pure-shared
// approval criteria and the exception baseline live in
// docs/adr/0006-dependency-allowlist.md and
// src/lib/architecture/architecture-exception-baseline.ts.
//
// Test / story / fixture files are out of scope for the allowlist rules
// (tests legitimately wire the whole graph); dedicated test rules such as
// no-presentation-tests-to-domain still apply to them.
// ──────────────────────────────────────────────────────────────────────
const nonProductionPathNot = [
  String.raw`\.(test|spec)\.(ts|tsx|js|jsx)$`,
  String.raw`\.stories\.(ts|tsx|js|jsx)$`,
  String.raw`\.fixture\.(ts|tsx|js|jsx)$`,
  '/testing/',
]

// Pure shared targets approved for domain / application (reviewed in
// ADR 0006: type-only or pure functions, no runtime side effects, no
// dependency back into business code).
const approvedPureSharedPatterns = [
  String.raw`^src/lib/persistence/jsonValue\.ts$`,
  String.raw`^src/constants/fontSize\.ts$`,
  String.raw`^src/types/background\.ts$`,
  String.raw`^src/utils/handlePromiseSettlement\.ts$`,
]

// A contract is visible only to its declared layer. Every local edge out
// of the contract is checked, including type-only imports and re-exports.
/** @param {string} name */
const exactModule = (name) => `^src/${escapeRegExp(name)}\\.ts$`
const zodModule = '(^|/)node_modules/zod/'
/** @type {Record<string, string[]>} */
const contractImports = {
  'types/chart-spec': [],
  'types/capture-preview': [zodModule],
  'types/link-capture': [zodModule, exactModule('constants/linkCapture')],
  'constants/linkCapture': [],
  'constants/aiChatLimits': [],
  'constants/productionNetworkPolicy': [],
  'utils/domain-normalize': [],
  'lib/url-filter': [],
  'lib/persistence/backupSchema': [],
  'lib/persistence/backupMigrationPipeline': [
    zodModule,
    exactModule('lib/persistence/backupSchema'),
  ],
  'lib/persistence/backupResourcePolicy': [
    exactModule('constants/aiChatLimits'),
  ],
  'lib/persistence/capacity': [exactModule('lib/persistence/jsonValue')],
}
const contractRules = Object.entries(contractImports).map(
  ([name, imports]) => ({
    name: `closed-contract-${name.replaceAll('/', '-')}`,
    severity: 'error',
    from: { path: exactModule(name) },
    to: { path: '.', ...(imports.length ? { pathNot: imports } : {}) },
  }),
)
/** @type {Record<string, string[]>} */
const layerContracts = {
  'analytics/domain': ['types/chart-spec'],
  'analytics/application': ['lib/url-filter'],
  'settings/domain': ['constants/productionNetworkPolicy'],
  'saved-tabs/application': [
    'utils/domain-normalize',
    'lib/persistence/backupResourcePolicy',
  ],
  'extension-runtime/domain': ['lib/url-filter', 'types/capture-preview'],
  'extension-runtime/application': [
    'types/capture-preview',
    'types/link-capture',
  ],
  'backup/application': [
    'lib/persistence/backupResourcePolicy',
    'lib/persistence/backupSchema',
    'lib/persistence/backupMigrationPipeline',
    'lib/persistence/capacity',
  ],
}
/** @param {string} layer */
const contractsFor = (layer) =>
  (layerContracts[layer] ?? []).map((name) => {
    if (!Object.hasOwn(contractImports, name)) {
      throw new Error(`Missing contract rule for ${name}`)
    }
    return exactModule(name)
  })

const publicApiPattern = String.raw`^src/contexts/[^/]+/public-api\.ts$`
const sharedKernelPattern = '^src/contexts/shared/'

// Individual migration exceptions to the domain allowlist. Every entry
// must also be recorded in
// src/lib/architecture/architecture-exception-baseline.ts with a reason,
// an owner, an expiry date and a follow-up issue; the baseline test
// fails when the two drift apart.
const domainAllowlistExceptions = [
  {
    context: 'saved-tabs',
    file: 'domain/services/UserSettingsDefaults.ts',
    allowedTargets: [
      String.raw`^src/features/ai-chat/lib/systemPromptPresets\.ts$`,
      String.raw`^src/lib/storage/zod-storage\.ts$`,
    ],
  },
]

/** @param {{ context: string, file: string }} exception */
const exceptionFilePattern = (exception) =>
  `^src/contexts/${escapeRegExp(exception.context)}/${exception.file.replaceAll('.', String.raw`\.`)}$`

const businessContextNames = getContextNames().filter(
  (contextName) => contextName !== 'shared',
)

const noDomainAllowlistRules = businessContextNames.flatMap((contextName) => {
  const escapedContextName = escapeRegExp(contextName)
  const exceptions = domainAllowlistExceptions.filter(
    (exception) => exception.context === contextName,
  )
  const allowedTargets = [
    `^src/contexts/${escapedContextName}/domain/`,
    sharedKernelPattern,
    ...approvedPureSharedPatterns,
    ...contractsFor(`${contextName}/domain`),
  ]

  return [
    {
      name: `no-${contextName}-domain-outside-allowlist`,
      comment: `${contextName} domain may depend only on its own domain, the shared kernel and approved pure shared (issue #1192)`,
      severity: 'error',
      from: {
        path: `^src/contexts/${escapedContextName}/domain/`,
        pathNot: [
          ...nonProductionPathNot,
          ...exceptions.map(exceptionFilePattern),
        ],
      },
      to: { path: '^src/', pathNot: allowedTargets },
    },
    ...exceptions.map((exception) => ({
      name: `no-${contextName}-domain-outside-allowlist-exception-${(
        exception.file.split('/').at(-1) ?? ''
      )
        .replace(/\.ts$/u, '')
        .replaceAll(/([a-z0-9])([A-Z])/gu, '$1-$2')
        .toLowerCase()}`,
      comment: `Baselined domain allowlist exception for ${exception.file}; see architecture-exception-baseline.ts (issue #1192)`,
      severity: 'error',
      from: { path: exceptionFilePattern(exception) },
      to: {
        path: '^src/',
        pathNot: [...allowedTargets, ...exception.allowedTargets],
      },
    })),
  ]
})

const noApplicationAllowlistRules = businessContextNames.map((contextName) => {
  const escapedContextName = escapeRegExp(contextName)

  return {
    name: `no-${contextName}-application-outside-allowlist`,
    comment: `${contextName} application may depend only on its own domain/application, other contexts' public APIs, the shared kernel and approved pure shared (issue #1192)`,
    severity: 'error',
    from: {
      path: `^src/contexts/${escapedContextName}/application/`,
      pathNot: nonProductionPathNot,
    },
    to: {
      path: '^src/',
      pathNot: [
        `^src/contexts/${escapedContextName}/(domain|application)/`,
        publicApiPattern,
        sharedKernelPattern,
        ...approvedPureSharedPatterns,
        ...contractsFor(`${contextName}/application`),
      ],
    },
  }
})

// Context の外層も用途別の公開面だけを許可する。UI の便宜上
// lib/・features/ 全体や、配線を担当する app/composition/ は公開しない。
const presentationTargets = [
  '^src/components/ui/',
  String.raw`^src/components/KeyboardShortcutKeys\.tsx$`,
  String.raw`^src/assets/global\.css$`,
  String.raw`^src/features/i18n/(context/I18n(Context\.ts|Provider\.tsx)|lib/(language|useI18nText)\.ts)$`,
  String.raw`^src/features/navigation/lib/pageNavigation\.ts$`,
  String.raw`^src/hooks/(useKeyboardShortcuts|useReducedMotion)\.ts$`,
  String.raw`^src/lib/(keyboardShortcuts|reducedMotion|ui/createCompoundContext|utils|url-filter|logging/(logger|redact-url))\.ts$`,
  String.raw`^src/utils/(datetime\.tsx|(domain-normalize|localDateTime|relativeSavedTime)\.ts)$`,
]
const infrastructureTargets = [
  String.raw`^src/lib/browser/(chrome-global|chrome-storage)\.ts$`,
  String.raw`^src/lib/(persistence/capacity|storage/(settings|zod-storage)|logging/logger)\.ts$`,
  String.raw`^src/constants/productionNetworkPolicy\.ts$`,
]
// Keep exact exceptions bounded when new contexts are added.
/** @param {string} contextName */
const contextRoot = (contextName) =>
  `^src/contexts/${escapeRegExp(contextName)}/`

const outerLayerRules = businessContextNames.flatMap((contextName) => {
  const own = contextRoot(contextName)
  const shared = [sharedKernelPattern, ...approvedPureSharedPatterns]
  const applicationContracts = `${own}application/(dto|ports|commands|queries|errors)/`
  return [
    {
      name: `no-${contextName}-presentation-outside-allowlist`,
      severity: 'error',
      from: { path: `${own}presentation/`, pathNot: nonProductionPathNot },
      to: {
        path: '^src/',
        pathNot: [
          `${own}presentation/`,
          applicationContracts,
          `${own}application/use-cases/`,
          ...shared,
          ...presentationTargets,
          ...(contextName === 'saved-tabs'
            ? [
                String.raw`${own}application/(createSavedTabsUseCases|SavedTabsUseCases)\.ts$`,
                String.raw`${own}application/mappers/SavedTabs(Presentation|Snapshot)Mapper\.ts$`,
                String.raw`${own}application/services/(ParentCategoryReorder|SavedTabsCategorization|SavedTabsSearch|SemanticSearch)Service\.ts$`,
                String.raw`^src/features/ai-chat/components/LazySavedTabsChatWidget\.tsx$`,
              ]
            : []),
          ...(contextName === 'academy'
            ? [
                String.raw`${own}application/academyLessonGuide\.ts$`,
                String.raw`${own}application/services/(AcademyPractice|AcademyProgress|DomainPracticeAssessment)Service\.ts$`,
              ]
            : []),
        ],
      },
    },
    {
      name: `no-${contextName}-infrastructure-outside-allowlist`,
      severity: 'error',
      from: { path: `${own}infrastructure/`, pathNot: nonProductionPathNot },
      to: {
        path: '^src/',
        pathNot: [
          `${own}(domain|infrastructure)/`,
          applicationContracts,
          ...shared,
          ...infrastructureTargets,
          ...(contextName === 'saved-tabs'
            ? [
                String.raw`${own}application/(createSavedTabsUseCases|SavedTabsUseCases(Deps)?|IndexedDbSavedTabsDataPlaneDeps)\.ts$`,
                String.raw`${own}application/services/Persistence(Bootstrap|MutationCoordinator|OperationGate|Recovery|ReleasePolicy)Service\.ts$`,
              ]
            : []),
          ...(contextName === 'academy'
            ? [String.raw`${contextRoot('saved-tabs')}public-api\.ts$`]
            : []),
        ],
      },
    },
    {
      name: `no-${contextName}-public-api-outside-allowlist`,
      severity: 'error',
      from: { path: String.raw`${own}public-api\.ts$` },
      to: { path: '^src/', pathNot: [`${own}(domain|application)/`] },
    },
  ]
})

// 内層が信頼する shared の推移先も承認済み契約に閉じる。
const sharedContractTargets = [
  sharedKernelPattern,
  ...approvedPureSharedPatterns,
  exactModule('types/chart-spec'),
  String.raw`^src/types/(ai-chat-protocol|capture-preview)\.ts$`,
]

module.exports = {
  forbidden: [
    ...contractRules,
    {
      name: 'no-jsx-preview-outside-storybook',
      comment:
        'JSXPreview uses react-jsx-parser (a devDependency) and must stay in Storybook / dev-only code. See issue #658.',
      severity: 'error',
      from: {
        pathNot: String.raw`^src/lib/storybook/|^src/components/ai-elements/jsx-preview\.tsx$`,
      },
      to: {
        path: String.raw`^src/components/ai-elements/jsx-preview\.tsx$`,
      },
    },
    {
      name: 'no-i18n-context-to-adapters',
      severity: 'error',
      from: {
        path: String.raw`^src/features/i18n/context/(I18nProvider\.tsx|I18nContext\.ts)$`,
      },
      to: {
        path: '^src/',
        pathNot: [
          String.raw`^src/features/i18n/context/I18nContext\.ts$`,
          String.raw`^src/features/i18n/messages\.ts$`,
        ],
      },
    },
    {
      name: 'no-presentation-to-language-storage',
      severity: 'error',
      from: {
        path: String.raw`^src/contexts/[^/]+/presentation/(?!.*\.(test|stories)\.tsx?$)`,
      },
      to: {
        path: String.raw`^src/features/i18n/context/StoredLanguageProvider\.tsx$`,
      },
    },
    {
      name: 'no-circular',
      comment: 'Circular dependencies are not allowed',
      severity: 'error',
      from: { path: '^src/' },
      to: { circular: true },
    },
    {
      name: 'no-unresolvable',
      comment: 'Imports must resolve to an existing dependency',
      severity: 'error',
      from: { path: '^src/' },
      to: { couldNotResolve: true },
    },
    {
      name: 'no-shared-or-components-to-context',
      comment:
        'Shared and common component code must not depend on feature contexts',
      severity: 'error',
      from: {
        path: '^src/(shared|components)/',
      },
      to: {
        path: '^src/contexts/',
      },
    },
    {
      name: 'no-domain-to-ui-packages',
      comment:
        'Domain code must not depend on UI, routing, notification, or animation packages',
      severity: 'error',
      from: { path: '^src/contexts/[^/]+/domain/' },
      to: { path: uiPackagesPattern },
    },
    {
      name: 'no-domain-to-ui',
      comment: 'Domain code must not depend on UI or presentation code',
      severity: 'error',
      from: { path: '^src/contexts/[^/]+/domain/' },
      to: {
        path: '^src/components/|^src/features/[^/]+/components/|^src/contexts/[^/]+/presentation/',
      },
    },
    {
      name: 'no-domain-to-storage-types',
      comment:
        'Domain code must use domain DTOs instead of shared storage types',
      severity: 'error',
      from: { path: '^src/contexts/[^/]+/domain/' },
      to: { path: String.raw`^src/types/storage(?:/|\.)` },
    },
    {
      name: 'no-application-to-storage-types',
      comment:
        'Application code must use application DTOs instead of shared storage persistence types',
      severity: 'error',
      from: { path: '^src/contexts/[^/]+/application/' },
      to: { path: String.raw`^src/types/storage(?:/|\.)` },
    },
    {
      name: 'no-presentation-to-storage-types',
      comment:
        'Presentation code must use view models instead of shared storage persistence types',
      severity: 'error',
      from: { path: '^src/contexts/[^/]+/presentation/' },
      to: { path: String.raw`^src/types/storage(?:/|\.)` },
    },
    {
      name: 'no-domain-to-outer-layer',
      comment: 'Domain code must not depend on an outer context layer',
      severity: 'error',
      from: { path: '^src/contexts/[^/]+/domain/' },
      to: {
        path: '^src/contexts/[^/]+/(application|infrastructure|presentation)/',
      },
    },
    {
      name: 'no-application-to-presentation',
      comment: 'Application code must not depend on presentation',
      severity: 'error',
      from: { path: '^src/contexts/[^/]+/application/' },
      to: {
        path: '^src/contexts/[^/]+/presentation/',
      },
    },
    {
      name: 'no-application-to-ui-packages',
      comment:
        'Application code must not depend on UI, routing, notification, or animation packages',
      severity: 'error',
      from: { path: '^src/contexts/[^/]+/application/' },
      to: { path: uiPackagesPattern },
    },
    {
      name: 'no-application-to-ui',
      comment: 'Application code must not depend on UI components',
      severity: 'error',
      from: { path: '^src/contexts/[^/]+/application/' },
      to: {
        path: '^src/components/|^src/features/[^/]+/components/',
      },
    },
    {
      name: 'no-domain-application-to-logging',
      comment:
        'Domain and application code must not depend on the runtime logging transport',
      severity: 'error',
      from: { path: '^src/contexts/[^/]+/(domain|application)/' },
      to: { path: '^src/lib/logging/' },
    },
    {
      name: 'no-infrastructure-to-presentation',
      comment: 'Infrastructure code must not depend on presentation code',
      severity: 'error',
      from: { path: '^src/contexts/[^/]+/infrastructure/' },
      to: { path: '^src/contexts/[^/]+/presentation/' },
    },
    {
      name: 'no-infrastructure-to-react',
      comment: 'Infrastructure code must not depend on React',
      severity: 'error',
      from: { path: '^src/contexts/[^/]+/infrastructure/' },
      to: { path: '(^|/)node_modules/(react|react-dom)/' },
    },
    {
      name: 'no-infrastructure-to-ui',
      comment: 'Infrastructure code must not depend on UI components',
      severity: 'error',
      from: { path: '^src/contexts/[^/]+/infrastructure/' },
      to: {
        path: '^src/components/|^src/features/[^/]+/components/',
      },
    },
    {
      name: 'no-presentation-to-domain',
      comment:
        'Presentation code must use application DTOs/view-models instead of domain entities',
      severity: 'error',
      from: { path: '^src/contexts/[^/]+/presentation/' },
      to: { path: '^src/contexts/[^/]+/domain/' },
    },
    {
      name: 'no-infrastructure-construction-outside-composition',
      comment:
        'Infrastructure implementations must be wired only from composition, entrypoints, or infrastructure itself',
      severity: 'error',
      from: {
        path: '^src/(?!app/composition/|entrypoints/|contexts/[^/]+/infrastructure/)',
      },
      to: {
        path: '^src/contexts/[^/]+/infrastructure/',
      },
    },
    {
      name: 'no-unowned-indexeddb-writer',
      comment:
        'Production code must use a writer with a fixed set of owned stores',
      severity: 'error',
      from: {
        path: '^src/',
        pathNot: [
          String.raw`^src/contexts/[^/]+/infrastructure/composition/createOwnedPersistence\.ts$`,
          String.raw`^src/contexts/[^/]+/infrastructure/persistence/(indexed-db/benchmarkIndexedDbPersistence|stateful/persistenceRuntime\.fixture)\.ts$`,
          String.raw`\.test\.tsx?$`,
        ],
      },
      to: {
        path: String.raw`^src/contexts/[^/]+/infrastructure/persistence/indexed-db/IndexedDbPersistenceUnitOfWork\.ts$`,
      },
    },
    {
      name: 'no-unowned-indexeddb-replacement',
      comment:
        'Only backup recovery may replace the whole model or save a recovery snapshot',
      severity: 'error',
      from: {
        path: '^src/',
        pathNot: [
          String.raw`^src/app/composition/optionsBackupRecovery\.ts$`,
          String.raw`^src/contexts/[^/]+/infrastructure/persistence/stateful/persistenceRuntime\.fixture\.ts$`,
          String.raw`\.test\.tsx?$`,
        ],
      },
      to: {
        path: String.raw`^src/contexts/[^/]+/infrastructure/persistence/indexed-db/IndexedDbPersistence(ReplacementAdapter|RecoverySnapshotRepository)\.ts$`,
      },
    },
    {
      name: 'no-legacy-features-to-context-internals',
      comment:
        'Legacy feature code must not depend on context internals (domain, application, infrastructure). Use the context public API (public-api.ts), a facade, or a presentation entry point instead. See issue #588.',
      severity: 'error',
      from: {
        path: '^src/features/',
      },
      to: {
        path: '^src/contexts/[^/]+/(domain|application|infrastructure)/',
      },
    },
    {
      name: 'no-presentation-tests-to-domain',
      comment:
        'Presentation tests must use application DTO fixtures instead of domain entities',
      severity: 'error',
      from: {
        path: String.raw`^src/contexts/[^/]+/presentation/.*\.(test|spec)\.(ts|tsx)$`,
      },
      to: { path: '^src/contexts/[^/]+/domain/' },
    },
    {
      name: 'no-inner-layer-to-composition-or-entrypoints',
      comment:
        'Domain and application must not reach outer wiring or runtime entrypoints',
      severity: 'error',
      from: {
        path: '^src/(contexts/[^/]+|features/academy)/(domain|application)/',
        // Baselined exception (issue #1195): this Academy integration test
        // intentionally wires the production practice composition. Recorded
        // in src/lib/architecture/architecture-exception-baseline.ts.
        pathNot: [
          String.raw`^src/features/academy/application/lib/domainPracticeAssessment\.test\.ts$`,
        ],
      },
      to: { path: '^src/(app/composition|entrypoints)/' },
    },
    {
      name: 'no-academy-domain-outside-allowlist',
      comment:
        'Legacy Academy domain may depend only on its own domain, the shared kernel and approved pure shared until it moves to a context (issues #1192, #1195)',
      severity: 'error',
      from: {
        path: '^src/features/academy/domain/',
        pathNot: nonProductionPathNot,
      },
      to: {
        path: '^src/',
        pathNot: [
          '^src/features/academy/domain/',
          sharedKernelPattern,
          ...approvedPureSharedPatterns,
        ],
      },
    },
    {
      name: 'no-academy-application-outside-allowlist',
      comment:
        'Legacy Academy application may depend only on its own domain/application, context public APIs, the shared kernel and approved pure shared until it moves to a context (issues #1192, #1195)',
      severity: 'error',
      from: {
        path: '^src/features/academy/application/',
        pathNot: nonProductionPathNot,
      },
      to: {
        path: '^src/',
        pathNot: [
          '^src/features/academy/(domain|application)/',
          publicApiPattern,
          sharedKernelPattern,
          ...approvedPureSharedPatterns,
        ],
      },
    },
    {
      name: 'no-public-api-to-outer-layer',
      comment:
        'A context public-api.ts may re-export only domain and application surfaces, never infrastructure or presentation implementations, and never the composition or entrypoint wiring layers (issue #1192)',
      severity: 'error',
      from: { path: String.raw`^src/contexts/[^/]+/public-api\.ts$` },
      to: {
        path: String.raw`^src/contexts/[^/]+/(infrastructure|presentation)/|^src/(app/composition|entrypoints)/`,
      },
    },
    {
      name: 'no-pure-shared-to-business',
      comment:
        'Pure shared code (utils, types, constants, hooks) must not depend on business contexts or features (issue #1192)',
      severity: 'error',
      from: {
        path: String.raw`^src/(utils|types|constants|hooks)/|^src/lib/persistence/jsonValue\.ts$`,
        // Baselined exception (issue #1196): aiChatTools constants read
        // i18n messages until ai-chat becomes a context. Recorded in
        // src/lib/architecture/architecture-exception-baseline.ts and
        // bounded by no-ai-chat-tools-to-business-outside-i18n below.
        pathNot: [String.raw`^src/constants/aiChatTools\.ts$`],
      },
      to: { path: '^src/(contexts|features)/' },
    },
    {
      name: 'no-ai-chat-tools-to-business-outside-i18n',
      comment:
        'Baselined exception bound: aiChatTools may depend only on the i18n feature until ai-chat becomes a context (issues #1192, #1196)',
      severity: 'error',
      from: { path: String.raw`^src/constants/aiChatTools\.ts$` },
      to: {
        path: '^src/(contexts|features)/',
        // Bounded to the two baselined files recorded in
        // architecture-exception-baseline.ts; any other i18n file is a
        // violation until it is recorded there.
        pathNot: [
          String.raw`^src/features/i18n/lib/language\.ts$`,
          String.raw`^src/features/i18n/messages\.ts$`,
        ],
      },
    },
    {
      name: 'no-production-to-test-fixtures',
      comment:
        'Production code must not depend on test support, testing helpers or fixture files (issue #1192)',
      severity: 'error',
      from: {
        path: '^src/',
        pathNot: [...nonProductionPathNot, '^src/test/'],
      },
      to: {
        path: String.raw`^src/test/|/testing/|\.(test|spec|fixture)\.(ts|tsx|js|jsx)$`,
      },
    },
    ...outerLayerRules,
    {
      name: 'no-shared-contract-outside-allowlist',
      severity: 'error',
      from: { path: sharedContractTargets, pathNot: nonProductionPathNot },
      to: { path: '^src/', pathNot: sharedContractTargets },
    },
    {
      name: 'no-shared-to-composition',
      severity: 'error',
      from: {
        path: '^src/(shared|components/ui|types|constants|hooks|utils)/',
        pathNot: nonProductionPathNot,
      },
      to: { path: '^src/(app/composition|entrypoints)/' },
    },
    {
      name: 'no-saved-tabs-widget-outside-bridge',
      severity: 'error',
      from: {
        path: String.raw`${contextRoot('saved-tabs')}presentation/(?!components/SavedTabsChatWidgetBridge\.tsx$)`,
        pathNot: nonProductionPathNot,
      },
      to: {
        path: String.raw`^src/features/ai-chat/components/LazySavedTabsChatWidget\.tsx$`,
      },
    },
    {
      name: 'no-inner-layer-to-external-runtime',
      severity: 'error',
      from: {
        path: [
          '^src/(contexts/[^/]+|features/academy)/(domain|application)/',
          sharedKernelPattern,
          ...approvedPureSharedPatterns,
        ],
        pathNot: nonProductionPathNot,
      },
      to: { path: '^(?!src/)', pathNot: ['(^|/)node_modules/zod/'] },
    },
    {
      name: 'no-ui-shared-to-platform',
      severity: 'error',
      from: {
        path: [
          '^src/components/ui/',
          String.raw`^src/hooks/(useKeyboardShortcuts|useReducedMotion)\.ts$`,
          String.raw`^src/lib/(keyboardShortcuts|reducedMotion|ui/createCompoundContext|utils|url-filter|logging/(logger|redact-url))\.ts$`,
        ],
        pathNot: nonProductionPathNot,
      },
      to: {
        path: '^src/(app/composition|entrypoints|contexts|lib/(browser|background|persistence|storage))/',
        pathNot: [String.raw`^src/lib/storage/local-storage-adapter\.ts$`],
      },
    },
    {
      name: 'no-shared-ui-preferences-outside-sidebar',
      comment:
        'Only sidebar.tsx persists the sidebar preference on this UI surface',
      severity: 'error',
      from: {
        path: String.raw`^src/(components/ui/(?!sidebar\.tsx$)|hooks/|lib/(ui/|keyboardShortcuts\.ts$|reducedMotion\.ts$|utils\.ts$|url-filter\.ts$|logging/))`,
        pathNot: nonProductionPathNot,
      },
      to: { path: String.raw`^src/lib/storage/local-storage-adapter\.ts$` },
    },
    ...noDomainAllowlistRules,
    ...noApplicationAllowlistRules,
    {
      name: 'no-context-shared-to-business-context',
      comment:
        'The shared kernel cannot depend on a business context, even its public API',
      severity: 'error',
      from: { path: '^src/contexts/shared/' },
      to: { path: '^src/contexts/(?!shared/)[^/]+/' },
    },
    {
      name: 'no-academy-domain-to-outer-layer',
      comment:
        'Legacy Academy domain must remain independent of outer layers during migration',
      severity: 'error',
      from: { path: '^src/features/academy/domain/' },
      to: {
        path: '^src/features/academy/(application|infrastructure|presentation)/',
      },
    },
    ...noCrossContextRules,
  ],
  options: {
    builtInModules: { add: ['chrome'] },
    doNotFollow: { path: 'node_modules' },
    parser: 'swc',
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: {
      exportsFields: ['exports'],
      conditionNames: ['import', 'require', 'node', 'default', 'types'],
      extensions: ['.ts', '.tsx', '.js', '.jsx', '.json'],
    },
    reporterOptions: {
      dot: { collapsePattern: 'node_modules/[^/]+' },
    },
  },
}
