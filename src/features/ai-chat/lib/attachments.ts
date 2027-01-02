import type { FileUIPart } from 'ai'

import type { AiChatAttachment } from '@/features/ai-chat/types'
import { getMessage } from '@/features/i18n/lib/language'
import type { AppLanguage } from '@/features/i18n/messages'

const TEXT_ATTACHMENT_MEDIA_TYPES = new Set([
  'application/javascript',
  'application/json',
  'application/xml',
  'text/javascript',
])

const IMAGE_ATTACHMENT_MEDIA_TYPE_PREFIX = 'image/'
const TEXT_ATTACHMENT_MEDIA_TYPE_PREFIX = 'text/'

// OS は CSV を application/vnd.ms-excel、YAML を application/yaml や空文字と
// みなすことがあるため、拡張子でも受け付ける。中身がテキストかは復号時に確かめる。
const TEXT_ATTACHMENT_EXTENSION_MEDIA_TYPES = new Map([
  ['.csv', 'text/csv'],
  ['.yaml', 'application/yaml'],
  ['.yml', 'application/yaml'],
])

const AI_CHAT_ATTACHMENT_FALLBACK_FILENAME = 'attachment'

const BYTE_ORDER_MARK_ENCODINGS = [
  { encoding: 'utf8', mark: '\u00EF\u00BB\u00BF' },
  { encoding: 'utf-16le', mark: '\u00FF\u00FE' },
  { encoding: 'utf-16be', mark: '\u00FE\u00FF' },
]

// 以下の正規表現は、1 文字 = 1 バイトの文字列 (atob の結果) を対象にする。
const NON_ASCII_BYTE = /[\u0080-\u00FF]/gu
const UTF8_JAPANESE_SEQUENCE = /[\u00E3-\u00E9][\u0080-\u00BF]{2}/gu
const UTF8_JAPANESE_SEQUENCE_LENGTH = 3
// Shift_JIS の全角 (2 バイト) と半角カナ (1 バイト) が続く区間。
const SHIFT_JIS_RUN =
  /(?:[\u0081-\u009F\u00E0-\u00FC][\u0040-\u00FC]|[\u00A1-\u00DF]){1,64}/gu
// 先頭バイトが 0x81-0x9F の全角 (かな・記号・第一水準漢字など) を含む区間。
// 2 バイト目が ASCII なら、欧文の「引用符 + 英字」と区別するため次の文字も求める。
const SHIFT_JIS_COMMON_CHARACTERS =
  /^(?:[\u00E0-\u00FC][\u0040-\u00FC]|[\u00A1-\u00DF])*[\u0081-\u009F](?:[\u0080-\u00FC]|[\u0040-\u007E][\u0081-\u00FC])/u
const HALF_WIDTH_KANA_RUN = /^[\u00A1-\u00DF]+$/u
const MIN_HALF_WIDTH_KANA_LENGTH = 3
// ISO-2022-JP は ASCII の範囲だけで書かれ、UTF-8 としても読めてしまう。
const ISO_2022_JP_ESCAPES = ['\u001B$@', '\u001B$B']

const decodeBase64 = (value: string): string =>
  typeof atob === 'function'
    ? atob(value)
    : Buffer.from(value, 'base64').toString('binary')

/** 1 バイトでも変換できない、または NUL を含む (= バイナリ) なら null を返す。 */
const decodeStrictly = (bytes: Uint8Array, encoding: string): string | null => {
  try {
    const text = new TextDecoder(encoding, { fatal: true }).decode(bytes)
    return text.includes('\0') ? null : text
  } catch {
    return null
  }
}

// 環境によっては、EUC-JP で未定義のバイトがエラーにならず制御文字になる。
const C1_CONTROL = /[\u0080-\u009F]/u
const isEucJp = (bytes: Uint8Array): boolean => {
  const text = decodeStrictly(bytes, 'euc-jp')
  return text !== null && !C1_CONTROL.test(text)
}

/**
 * 他の文字コードの文書も、Shift_JIS としてエラーなく変換できてしまうことがある。
 * EUC-JP とも読める場合、壊れた UTF-8 らしい場合、日本語らしい並びがない場合は
 * 曖昧とみなし、誤った文字を AI へ送らない。
 */
const looksLikeShiftJis = (binary: string, bytes: Uint8Array): boolean => {
  const nonAsciiLength = binary.match(NON_ASCII_BYTE)?.length ?? 0
  const utf8Length =
    (binary.match(UTF8_JAPANESE_SEQUENCE)?.length ?? 0) *
    UTF8_JAPANESE_SEQUENCE_LENGTH
  if (utf8Length * 2 > nonAsciiLength || isEucJp(bytes)) {
    return false
  }

  const runs = binary.match(SHIFT_JIS_RUN) ?? []
  return (
    runs.some((run) => SHIFT_JIS_COMMON_CHARACTERS.test(run)) ||
    // 半角カナだけの文書。Big5 などは、ここに第二水準漢字が混ざる。
    (runs.every((run) => HALF_WIDTH_KANA_RUN.test(run)) &&
      runs.some((run) => run.length >= MIN_HALF_WIDTH_KANA_LENGTH))
  )
}

/** 指定された文字コード、BOM、UTF-8、Shift_JIS (CP932) の順に試す。 */
const decodeText = (
  binary: string,
  charset: string | undefined,
): string | null => {
  const bytes = Uint8Array.from(binary, (char) => char.codePointAt(0) ?? 0)
  const declaredText = charset ? decodeStrictly(bytes, charset) : null
  if (declaredText !== null) {
    return declaredText
  }

  const marked = BYTE_ORDER_MARK_ENCODINGS.find(({ mark }) =>
    binary.startsWith(mark),
  )
  if (marked) {
    return decodeStrictly(bytes, marked.encoding)
  }

  const utf8Text = decodeStrictly(bytes, 'utf8')
  if (utf8Text !== null) {
    return ISO_2022_JP_ESCAPES.some((escape) => utf8Text.includes(escape))
      ? null
      : utf8Text
  }

  const shiftJisText = decodeStrictly(bytes, 'shift_jis')
  return shiftJisText !== null && looksLikeShiftJis(binary, bytes)
    ? shiftJisText
    : null
}

const parseDataUrl = (
  dataUrl: string,
): {
  charset?: string
  mediaType: string
  payload: string
  usesBase64: boolean
} | null => {
  const matched =
    /^data:(?<mediaType>[^;,]+)?(?:;charset=(?<charset>[^;,]+))?(?<base64>;base64)?,(?<payload>[\s\S]*)$/u.exec(
      dataUrl,
    )

  if (!matched?.groups || matched.groups.payload === undefined) {
    return null
  }

  return {
    ...(matched.groups.charset !== undefined
      ? { charset: matched.groups.charset }
      : {}),
    mediaType: matched.groups.mediaType ?? 'text/plain',
    payload: matched.groups.payload,
    usesBase64: matched.groups.base64 === ';base64',
  }
}

const isTextAttachment = (mediaType: string): boolean =>
  mediaType.startsWith(TEXT_ATTACHMENT_MEDIA_TYPE_PREFIX) ||
  TEXT_ATTACHMENT_MEDIA_TYPES.has(mediaType)

const isImageAttachment = (mediaType: string): boolean =>
  mediaType.startsWith(IMAGE_ATTACHMENT_MEDIA_TYPE_PREFIX)

const getExtensionMediaType = (filename: string): string | undefined => {
  const extension = /\.[^.]+$/u.exec(filename)?.[0].toLowerCase()
  return extension
    ? TEXT_ATTACHMENT_EXTENSION_MEDIA_TYPES.get(extension)
    : undefined
}

const resolveAttachmentType = (
  filename: string,
  mediaType: string,
): Pick<AiChatAttachment, 'kind' | 'mediaType'> | null => {
  if (isImageAttachment(mediaType)) {
    return { kind: 'image', mediaType }
  }
  if (isTextAttachment(mediaType)) {
    return { kind: 'text', mediaType }
  }

  // AI へ「Excel の種類」と伝えないよう、拡張子に合う種類へそろえる。
  const extensionMediaType = getExtensionMediaType(filename)
  return extensionMediaType
    ? { kind: 'text', mediaType: extensionMediaType }
    : null
}

const decodeTextDataUrl = (
  dataUrl: string,
  filename: string,
  language: AppLanguage,
): string => {
  const parsed = parseDataUrl(dataUrl)
  if (!parsed) {
    throw new Error(getMessage(language, 'aiChat.attachments.readError'))
  }

  if (parsed.usesBase64) {
    const text = decodeText(decodeBase64(parsed.payload), parsed.charset)
    if (text === null) {
      throw new Error(
        getMessage(language, 'aiChat.attachments.decodeError', undefined, {
          filename,
        }),
      )
    }
    return text
  }

  return decodeURIComponent(parsed.payload)
}

const getAttachmentFilename = (file: Pick<FileUIPart, 'filename'>): string =>
  file.filename?.trim() || AI_CHAT_ATTACHMENT_FALLBACK_FILENAME // eslint-disable-line typescript/prefer-nullish-coalescing -- empty filename should fall through

const getUnsupportedAttachmentError = (
  filename: string,
  mediaType: string,
  language: AppLanguage = 'ja',
) =>
  getMessage(language, 'aiChat.attachments.unsupportedTypeDetail', undefined, {
    filename,
    mediaType,
  })

const convertPromptInputFilesToAiChatAttachments = async (
  files: FileUIPart[],
  language: AppLanguage = 'ja',
  // eslint-disable-next-line typescript/require-await -- AI SDK attachments 仕様に同期
): Promise<AiChatAttachment[]> =>
  files.map((file) => {
    const filename = getAttachmentFilename(file)
    const mediaType = file.mediaType || 'application/octet-stream'
    const type = resolveAttachmentType(filename, mediaType)

    if (!type) {
      throw new Error(
        getUnsupportedAttachmentError(filename, mediaType, language),
      )
    }

    return {
      content:
        type.kind === 'text'
          ? decodeTextDataUrl(file.url, filename, language)
          : file.url,
      filename,
      kind: type.kind,
      mediaType: type.mediaType,
    }
  })

const buildTextAttachmentContext = (
  attachments: AiChatAttachment[],
  language: AppLanguage = 'ja',
): string => {
  const textAttachments = attachments.filter(
    (attachment) =>
      attachment.kind === 'text' && attachment.content.trim().length > 0,
  )

  if (textAttachments.length === 0) {
    return ''
  }

  return [
    getMessage(language, 'aiChat.attachments.contextTitle'),
    ...textAttachments.map((attachment, index) =>
      [
        `[${index + 1}] ${attachment.filename} (${attachment.mediaType})`,
        attachment.content,
      ].join('\n'),
    ),
  ].join('\n\n')
}

const getAiChatAttachmentInputAccept = (): string =>
  [
    'image/*',
    'text/*',
    'application/javascript',
    'application/json',
    'application/xml',
    'text/javascript',
    ...TEXT_ATTACHMENT_EXTENSION_MEDIA_TYPES.keys(),
  ].join(',')

export {
  buildTextAttachmentContext,
  convertPromptInputFilesToAiChatAttachments,
  getAiChatAttachmentInputAccept,
}
