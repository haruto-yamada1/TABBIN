/* eslint-disable playwright/expect-expect -- shared scenario asserts live browser state, query count, exact URL matching, and persistence */
import { getExtensionUrl, test } from './helpers/extension'
import {
  verifyAutoRemoveOpenTabs,
  verifyOpenTabDragging,
  verifyOpenTabs,
  verifyOpenTabsBulkDelete,
  verifyOpenTabsDisplaySetting,
} from './helpers/open-tabs'

test('auto-remove matches existing tabs and later navigation without an extension page', async ({
  extensionContext,
  extensionId,
  page,
  serviceWorker,
}) => {
  await verifyAutoRemoveOpenTabs({
    page,
    context: extensionContext,
    serviceWorker,
    appUrl: getExtensionUrl(extensionId, 'app.html'),
  })
})

test('currently open tabs display defaults on and preserves explicit choices', async ({
  extensionContext,
  extensionId,
  page,
}, testInfo) => {
  await verifyOpenTabsDisplaySetting({
    page,
    context: extensionContext,
    appUrl: getExtensionUrl(extensionId, 'app.html'),
    testInfo,
  })
})

test('open tabs bulk delete spans domains and restores with one Undo', async ({
  extensionContext,
  extensionId,
  page,
}) => {
  await verifyOpenTabsBulkDelete({
    page,
    context: extensionContext,
    appUrl: getExtensionUrl(extensionId, 'app.html'),
  })
})

for (const mode of ['domain', 'custom'] as const) {
  test(`${mode} saved URLs follow live tabs without repeated full queries or persistence changes`, async ({
    extensionContext,
    extensionId,
    page,
  }) => {
    await verifyOpenTabs({
      page,
      context: extensionContext,
      appUrl: getExtensionUrl(extensionId, 'app.html'),
      mode,
      screenshots: {
        desktop: `/tmp/tabbin-911-${mode}-en-desktop.png`,
        narrow: `/tmp/tabbin-911-${mode}-ja-narrow.png`,
      },
    })
  })

  test(`${mode} opened URL grip keeps pointer and keyboard dragging with durable order`, async ({
    extensionContext,
    extensionId,
    page,
  }) => {
    await verifyOpenTabDragging({
      page,
      context: extensionContext,
      appUrl: getExtensionUrl(extensionId, 'app.html'),
      mode,
    })
  })
}
