import { z } from 'zod'

export const CAPTURE_PREVIEW_PATH = '/capture-preview.html'

const captureExclusionReasonSchema = z.enum([
  'outside-scope',
  'pinned',
  'extension-page',
  'url-policy',
  'not-reopenable',
  'changing',
])
export type CaptureExclusionReason = z.infer<
  typeof captureExclusionReasonSchema
>

const capturePreviewRowSchema = z.object({
  key: z.string(),
  title: z.string(),
  hostname: z.string(),
  windowId: z.number().nullable(),
  state: z.union([z.enum(['close', 'keep']), captureExclusionReasonSchema]),
})
export type CapturePreviewRow = z.infer<typeof capturePreviewRowSchema>

const capturePreviewSchema = z.object({
  scope: z.enum(['saveWindowTabs', 'saveAllWindowsTabs']),
  rows: z.array(capturePreviewRowSchema),
  included: z.number(),
  excluded: z.number(),
  close: z.number(),
})
export type CapturePreview = z.infer<typeof capturePreviewSchema>

const capturePreviewResultSchema = z.object({
  saved: z.number(),
  failed: z.number(),
  /** failed のうち、元のタイトルを確認できず開いたまま残したタブの件数 (#1276)。 */
  unverifiedTitle: z.number(),
  skipped: z.number(),
  closed: z.number(),
})
export type CapturePreviewResult = z.infer<typeof capturePreviewResultSchema>

export const capturePreviewMessageSchema = z.strictObject({
  action: z.literal('capturePreview'),
  command: z.enum(['read', 'cancel', 'saveOnly', 'saveAndClose']),
})
export type CapturePreviewMessage = z.infer<typeof capturePreviewMessageSchema>

export const capturePreviewResponseSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('ready'), preview: capturePreviewSchema }),
  z.object({ status: z.literal('done'), result: capturePreviewResultSchema }),
  z.object({ status: z.enum(['cancelled', 'unavailable', 'error']) }),
])
export type CapturePreviewResponse = z.infer<
  typeof capturePreviewResponseSchema
>
