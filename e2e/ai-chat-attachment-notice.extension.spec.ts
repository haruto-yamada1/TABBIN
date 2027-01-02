import type { Page } from '@playwright/test'

import {
  createBaseSeed,
  expect,
  getExtensionUrl,
  seedStorage,
  test,
  waitForPersistenceV2Ready,
} from './helpers/extension'

const textFile = (name: string, size = 10) => ({
  buffer: Buffer.alloc(size, 'a'),
  mimeType: 'text/plain',
  name,
})

const rejections = [
  {
    files: [
      {
        buffer: Buffer.from('%PDF-1.4'),
        mimeType: 'application/pdf',
        name: 'sample.pdf',
      },
    ],
    message: 'Only text files and image files are supported.',
    title: '対応外の形式',
  },
  {
    files: [textFile('large.txt', 2 * 1024 * 1024 + 1)],
    message: 'Attachments must be 2 MB or smaller.',
    title: '2MB超',
  },
  {
    files: [
      textFile('ok.txt'),
      {
        buffer: Buffer.from('%PDF-1.4'),
        mimeType: 'application/pdf',
        name: 'sample.pdf',
      },
    ],
    message: 'Only text files and image files are supported.',
    title: '対応形式との混在',
  },
  {
    files: Array.from({ length: 6 }, (_, index) => textFile(`${index}.txt`)),
    message: 'You can attach up to 5 files.',
    title: '6件目',
  },
]

const attach = async (page: Page, files: ReturnType<typeof textFile>[]) => {
  await page.locator('input[type="file"]').setInputFiles(files)
}

for (const { files, message, title } of rejections) {
  test(`AI チャット専用ページは添付を受け付けない理由を1回だけ表示する (${title})`, async ({
    extensionId,
    page,
    serviceWorker,
  }) => {
    const seed = createBaseSeed()
    await seedStorage(serviceWorker, {
      ...seed,
      userSettings: { ...seed.userSettings, language: 'en' },
    })
    await waitForPersistenceV2Ready(serviceWorker)
    await page.goto(getExtensionUrl(extensionId, 'app.html#/ai-chat'))

    await attach(page, files)

    await expect(page.getByText(message)).toHaveCount(1)
    await expect(page.getByText(message)).toBeVisible()
    await expect(page.locator('[data-sonner-toaster]')).toHaveCount(1)
  })
}

test('AI チャットは OS の種類判定が違う CSV と YAML を添付でき、文字コード不明なら送信時に通知する', async ({
  extensionId,
  page,
  serviceWorker,
}) => {
  const seed = createBaseSeed()
  await seedStorage(serviceWorker, {
    ...seed,
    userSettings: {
      ...seed.userSettings,
      language: 'en',
      ollamaModel: 'test-model',
    },
  })
  await waitForPersistenceV2Ready(serviceWorker)
  await page.goto(getExtensionUrl(extensionId, 'app.html#/ai-chat'))

  await attach(page, [
    {
      // EUC-JP の「日本語」
      buffer: Buffer.from('c6fccbdcb8ec', 'hex'),
      mimeType: 'application/vnd.ms-excel',
      name: 'report.csv',
    },
    {
      buffer: Buffer.from('a: 1'),
      mimeType: 'application/yaml',
      name: 'config.yaml',
    },
  ])
  await expect(page.getByText('report.csv', { exact: true })).toBeVisible()
  await expect(page.getByText('config.yaml', { exact: true })).toBeVisible()

  await page.locator('textarea').fill('Summarize')
  await page.locator('textarea').press('Enter')
  await expect(
    page.getByText('Could not read report.csv because'),
  ).toBeVisible()
  await expect(page.getByText('config.yaml', { exact: true })).toBeVisible()
})
