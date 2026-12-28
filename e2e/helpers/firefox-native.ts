import type { FirefoxExtensionSession } from '#firefox-extension-session'
import { expect } from '@playwright/test'
import { z } from 'zod'

import { PERSISTENCE_DATABASE_VERSION } from '@/contexts/saved-tabs/public-api'

import { writePersistenceSeed } from './extension'
import type { PersistenceV2SavedTabsSeed } from './extension'

export const seedFirefox = async (
  session: FirefoxExtensionSession,
  fixture: {
    storage: Record<string, unknown>
    persistence: PersistenceV2SavedTabsSeed
  },
) => {
  await expect
    .poll(async () =>
      session.evaluate(
        'return indexedDB.databases().then(dbs=>dbs.some(db=>db.name==="tabbin-persistence-v2" && db.version===arguments[0]))',
        [PERSISTENCE_DATABASE_VERSION],
      ),
    )
    .toBe(true)
  await session.evaluate(
    'return browser.storage.local.clear().then(()=>browser.storage.local.set(arguments[0]))',
    [fixture.storage],
  )
  await session.evaluate(
    `return (${writePersistenceSeed.toString()})(arguments[0])`,
    [fixture.persistence],
  )
}

const elementKey = 'element-6066-11e4-a52e-4f735466cecf'
const reference = z.object({ [elementKey]: z.string() })

export const clickFirefox = async (
  session: FirefoxExtensionSession,
  selector: string,
) => {
  const id = reference.parse(
    await session.webdriver('/element', {
      using: 'css selector',
      value: selector,
    }),
  )[elementKey]
  await session.webdriver(`/element/${id}/click`, {})
}

export const typeFirefox = async (
  session: FirefoxExtensionSession,
  selector: string,
  text: string,
) => {
  await session.evaluate('document.querySelector(arguments[0]).select()', [
    selector,
  ])
  await session.webdriver('/actions', {
    actions: [
      {
        type: 'key',
        id: 'search-keyboard',
        actions: Array.from(text).flatMap((value) => [
          { type: 'keyDown', value },
          { type: 'keyUp', value },
        ]),
      },
    ],
  })
}
