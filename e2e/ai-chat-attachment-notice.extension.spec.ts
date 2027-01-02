import type { Page } from '@playwright/test'

import {
  createBaseSeed,
  expect,
  getExtensionUrl,
  seedStorage,
  test,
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
    message: 'Only text, markdown, JSON, and CSV files can be attached.',
    title: '対応外の形式',
  },
  {
    files: [textFile('large.txt', 2 * 1024 * 1024 + 1)],
    message: 'Attachments must be 2MB or smaller.',
    title: '2MB超',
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
    context,
    extensionId,
    serviceWorker,
  }) => {
    await seedStorage(serviceWorker, createBaseSeed({ language: 'en' }))
    const page = await context.newPage()
    await page.goto(getExtensionUrl(extensionId, 'app.html#/ai-chat'))

    await attach(page, files)

    await expect(page.getByText(message)).toHaveCount(1)
    await expect(page.getByText(message)).toBeVisible()
    await expect(page.locator('[data-sonner-toaster]')).toHaveCount(1)
  })
}
