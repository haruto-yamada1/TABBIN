import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import * as ts from '#typescript-parser'

const root = fileURLToPath(new URL('../../', import.meta.url))
const saved = 'src/contexts/saved-tabs'
const schemaNames = [
  'BackupV2EpochMillisecondsSchema',
  'PersistenceV2UrlSchema',
  'PersistenceV2CollectionSchema',
  'PersistenceV2CollectionMembershipSchema',
]

const declaration = (file: ts.SourceFile, name: string) => {
  const matches = file.statements
    .filter(ts.isVariableStatement)
    .flatMap((item) => [...item.declarationList.declarations])
    .filter((item) => ts.isIdentifier(item.name) && item.name.text === name)
  if (matches.length !== 1 || !matches[0]?.initializer) {
    throw new Error(`Expected one initialized mutation target: ${name}`)
  }
  return matches[0].initializer
}

/** Bind the four executable schema regions to declarations, not old line numbers. */
export const backupMutationRanges = (
  file: string,
  source: string,
): string[] => {
  const ast = ts.parseSourceFile(file, source)
  return schemaNames.map((name) => {
    const end = declaration(ast, name)
    let call = end
    if (name !== 'BackupV2EpochMillisecondsSchema') {
      if (
        !ts.isCallExpression(end) ||
        !ts.isPropertyAccessExpression(end.expression) ||
        end.expression.name.text !== 'transform'
      ) {
        throw new Error(`Missing backup transform: ${name}`)
      }
      call = end.expression.expression
    }
    if (
      !ts.isCallExpression(call) ||
      !ts.isPropertyAccessExpression(call.expression) ||
      call.expression.name.text !== 'refine'
    ) {
      throw new Error(`Missing backup refinement: ${name}`)
    }
    const first =
      ast.getLineAndCharacterOfPosition(call.expression.name.getStart(ast))
        .line + 1
    const last = ast.getLineAndCharacterOfPosition(end.end - 1).line + 1
    return `${file}:${first}-${last}`
  })
}

const readSource = (file: string) => readFileSync(path.join(root, file), 'utf8')
const present = (file: string) => existsSync(path.join(root, file))
const selectOwner = (
  context: string,
  current: string,
  legacy: string,
): string => {
  const selected = present(context) ? current : legacy
  if (!present(selected)) {
    throw new Error(`Missing mutation target: ${selected}`)
  }
  return selected
}

const resolveTargets = () => {
  const backup = selectOwner(
    'src/contexts/backup',
    'src/contexts/backup/application/BackupV2Schema.ts',
    'src/features/options/lib/import-export/v2/BackupV2Schema.ts',
  )
  const capture = selectOwner(
    'src/contexts/extension-runtime',
    'src/contexts/extension-runtime/domain/capturePlan.ts',
    'src/lib/background/capture-plan.ts',
  )
  const files = [
    `${saved}/domain/value-objects/Url.ts`,
    `${saved}/domain/services/UrlIdentityPolicy.ts`,
    `${saved}/domain/services/OpenedUrlRemovalPolicy.ts`,
    capture,
    `${saved}/domain/entities/TabGroup.ts`,
    `${saved}/domain/entities/CustomProject.ts`,
    `${saved}/infrastructure/composition/IndexedDbSavedTabsSessionService.ts`,
    `${saved}/infrastructure/composition/createNotifyingPersistenceV2UnitOfWork.ts`,
    'src/lib/persistence/jsonValue.ts',
  ]
  const aggregates = [
    'normalizeAggregateRecords',
    'normalizeCollectionMemberships',
  ].map((name) => `${saved}/domain/services/${name}.ts`)
  if (aggregates.some(present)) {
    files.push(...aggregates)
  }
  for (const file of files) {
    if (!present(file)) {
      throw new Error(`Missing mutation target: ${file}`)
    }
  }
  return { files, capture, backup }
}

export const requiredMutationFiles = () => {
  const { files, backup } = resolveTargets()
  return [...files, backup]
}

export const mutationTargets = () => {
  const { files, capture, backup } = resolveTargets()
  const captureFn = declaration(
    ts.parseSourceFile(capture, readSource(capture)),
    'createCapturePlan',
  )
  if (!ts.isArrowFunction(captureFn)) {
    throw new Error('Capture policy must resolve to its implementation')
  }
  return [...files, ...backupMutationRanges(backup, readSource(backup))]
}
