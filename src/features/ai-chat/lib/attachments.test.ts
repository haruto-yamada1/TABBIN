import type { FileUIPart } from 'ai'
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  buildTextAttachmentContext,
  convertPromptInputFilesToAiChatAttachments,
  getAiChatAttachmentInputAccept,
} from './attachments'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('convertPromptInputFilesToAiChatAttachments', () => {
  it('text の data URL をテキスト添付へ変換する', async () => {
    const files: FileUIPart[] = [
      {
        filename: 'memo.txt',
        mediaType: 'text/plain',
        type: 'file',
        url: 'data:text/plain;base64,44GT44KT44Gr44Gh44Gv',
      },
    ]

    await expect(
      convertPromptInputFilesToAiChatAttachments(files),
    ).resolves.toStrictEqual([
      {
        content: 'こんにちは',
        filename: 'memo.txt',
        kind: 'text',
        mediaType: 'text/plain',
      },
    ])
  })

  it('image の data URL は画像添付として保持する', async () => {
    const files: FileUIPart[] = [
      {
        filename: 'image.png',
        mediaType: 'image/png',
        type: 'file',
        url: 'data:image/png;base64,AAAA',
      },
    ]

    await expect(
      convertPromptInputFilesToAiChatAttachments(files),
    ).resolves.toStrictEqual([
      {
        content: 'data:image/png;base64,AAAA',
        filename: 'image.png',
        kind: 'image',
        mediaType: 'image/png',
      },
    ])
  })

  it('非対応の mediaType は例外にする', async () => {
    const files: FileUIPart[] = [
      {
        filename: 'archive.zip',
        mediaType: 'application/zip',
        type: 'file',
        url: 'data:application/zip;base64,AAAA',
      },
    ]

    await expect(
      convertPromptInputFilesToAiChatAttachments(files),
    ).rejects.toThrow('archive.zip')
  })

  it('base64 ではない text data URL もデコードする', async () => {
    const files: FileUIPart[] = [
      {
        filename: 'query.txt',
        mediaType: 'text/plain',
        type: 'file',
        url: 'data:text/plain,hello%20world',
      },
    ]

    await expect(
      convertPromptInputFilesToAiChatAttachments(files),
    ).resolves.toStrictEqual([
      {
        content: 'hello world',
        filename: 'query.txt',
        kind: 'text',
        mediaType: 'text/plain',
      },
    ])
  })

  it('不正な charset は utf-8 fallback で読む', async () => {
    const files: FileUIPart[] = [
      {
        filename: 'memo.txt',
        mediaType: 'text/plain',
        type: 'file',
        url: 'data:text/plain;charset=invalid-charset;base64,44GT44KT44Gr44Gh44Gv',
      },
    ]

    await expect(
      convertPromptInputFilesToAiChatAttachments(files),
    ).resolves.toStrictEqual([
      {
        content: 'こんにちは',
        filename: 'memo.txt',
        kind: 'text',
        mediaType: 'text/plain',
      },
    ])
  })

  it('不正な text URL は読み取りエラーにする', async () => {
    const files: FileUIPart[] = [
      {
        filename: 'memo.txt',
        mediaType: 'text/plain',
        type: 'file',
        url: 'blob:not-supported-here',
      },
    ]

    await expect(
      convertPromptInputFilesToAiChatAttachments(files),
    ).rejects.toThrow('添付ファイルを読み取れませんでした。')
  })

  it('atob が無い環境では Buffer fallback で base64 を読む', async () => {
    vi.stubGlobal('atob', undefined)

    const files: FileUIPart[] = [
      {
        filename: 'memo.txt',
        mediaType: 'text/plain',
        type: 'file',
        url: 'data:text/plain;base64,SGVsbG8=',
      },
    ]

    await expect(
      convertPromptInputFilesToAiChatAttachments(files),
    ).resolves.toStrictEqual([
      {
        content: 'Hello',
        filename: 'memo.txt',
        kind: 'text',
        mediaType: 'text/plain',
      },
    ])
  })

  it('data URL に media type が無くてもデコードできる', async () => {
    const files: FileUIPart[] = [
      {
        filename: 'memo.txt',
        mediaType: 'text/plain',
        type: 'file',
        url: 'data:,plain%20text',
      },
    ]

    await expect(
      convertPromptInputFilesToAiChatAttachments(files),
    ).resolves.toStrictEqual([
      {
        content: 'plain text',
        filename: 'memo.txt',
        kind: 'text',
        mediaType: 'text/plain',
      },
    ])
  })

  it('空 filename と空 mediaType は fallback 名と default mediaType を使う', async () => {
    const files: FileUIPart[] = [
      {
        filename: '   ',
        mediaType: '',
        type: 'file',
        url: 'data:,plain%20text',
      },
    ]

    await expect(
      convertPromptInputFilesToAiChatAttachments(files),
    ).rejects.toThrow('attachment は現在の AI チャットで扱えません')
  })
})

const bytesFile = (
  hex: string,
  {
    filename = 'memo.txt',
    mediaType = 'text/plain',
    parameters = '',
  }: { filename?: string; mediaType?: string; parameters?: string } = {},
): FileUIPart => ({
  filename,
  mediaType,
  type: 'file',
  url: `data:${mediaType || 'application/octet-stream'}${parameters};base64,${Buffer.from(hex.replaceAll(' ', ''), 'hex').toString('base64')}`,
})

const readText = async (file: FileUIPart) => {
  const [attachment] = await convertPromptInputFilesToAiChatAttachments([file])
  return attachment?.content
}

describe('テキスト添付の文字コード', () => {
  // 実装とは別に用意した、各文字コードの実際のバイト列。
  it.each([
    [
      'Shift_JIS の文章',
      '93fa967b8cea82cc83658358836782c582b781420d0a',
      '日本語のテストです。\r\n',
    ],
    ['CP932 の拡張文字', '8740 fbfc 8160 ed40', '①髙～纊'],
    ['2 バイト目が ASCII のカタカナだけ', '8365 8358 8367', 'テスト'],
    ['単独の漢字だけの CSV', '8c8e 2c 89ce 2c 9085 0a', '月,火,水\n'],
    ['第二水準漢字から始まる語', 'e0e5 8ccb', '瑯戸'],
    ['半角カナだけ', 'd4cfc0de 2c b1b2b3 0a', 'ﾔﾏﾀﾞ,ｱｲｳ\n'],
    ['UTF-8 の日本語', 'e697a5e69cace8aa9e', '日本語'],
    ['UTF-8 の半角カナ', 'efbdb1efbdb2', 'ｱｲ'],
    ['BOM 付き UTF-8', 'efbbbf e697a5', '日'],
    ['BOM 付き UTF-16LE', 'fffe e565 2c67', '日本'],
    ['BOM 付き UTF-16BE', 'feff 65e5 672c', '日本'],
    ['ASCII だけの文書', '612c620a', 'a,b\n'],
    ['空のファイル', '', ''],
  ])('%s を読む', async (_title, hex, expected) => {
    await expect(readText(bytesFile(hex))).resolves.toBe(expected)
  })

  it('指定された文字コードを優先し、指定が誤りなら判別する', async () => {
    await expect(
      readText(bytesFile('c6fccbdcb8ec', { parameters: ';charset=euc-jp' })),
    ).resolves.toBe('日本語')
    await expect(
      readText(bytesFile('93fa967b8cea', { parameters: ';charset=utf-8' })),
    ).resolves.toBe('日本語')
  })

  it.each([
    ['EUC-JP', 'c6fccbdcb8ec a4c7a4b9'],
    ['Shift_JIS と EUC-JP のどちらにも読める半角カナ', 'b1b2'],
    ['Big5', 'a741a66ea141a540acc9a143b36fac4fa440add3b4fab8d5c0c9aed7a143'],
    ['ISO-2022-JP', '1b2442467c4b5c386c1b2842'],
    ['途中が壊れた UTF-8', 'e38182 e38184 e3'],
    ['途中が壊れた BOM 付き UTF-8', 'efbbbf e38182 e3'],
    ['途中で切れた UTF-16', 'fffe e565 2c'],
    ['BOM のない UTF-16', '61002c00 e565'],
    ['欧文 (windows-1252) の引用符', '4974 92 73 20 6f6b'],
    ['欧文 (windows-1252) のアクセント文字', '72e973756de9'],
    ['途中で切れた Shift_JIS', '93fa967b8c'],
    ['NUL を含むバイナリ', '504b0304 00000000'],
  ])('%s は文字化けしたまま渡さず通知する', async (_title, hex) => {
    await expect(readText(bytesFile(hex))).rejects.toThrow(
      'memo.txt の文字コードを判別できず、読み取れませんでした。',
    )
  })
})

describe('CSV と YAML の受け付け', () => {
  it.each([
    ['data.csv', 'application/vnd.ms-excel', 'text/csv'],
    ['DATA.CSV', '', 'text/csv'],
    ['data.csv', 'text/csv', 'text/csv'],
    ['config.yaml', 'application/yaml', 'application/yaml'],
    ['config.yml', 'application/x-yaml', 'application/yaml'],
    ['config.yaml', '', 'application/yaml'],
  ])('%s (%s) をテキストとして読む', async (filename, mediaType, expected) => {
    await expect(
      convertPromptInputFilesToAiChatAttachments([
        bytesFile('93fa967b', { filename, mediaType }),
      ]),
    ).resolves.toStrictEqual([
      { content: '日本', filename, kind: 'text', mediaType: expected },
    ])
  })

  it('拡張子だけ CSV の Excel ファイルは読まない', async () => {
    await expect(
      readText(
        bytesFile('d0cf11e0a1b11ae1 0000000000000000', {
          filename: 'book.csv',
          mediaType: 'application/vnd.ms-excel',
        }),
      ),
    ).rejects.toThrow('book.csv')
  })

  it.each(['book.xls', 'csv', 'data.csv.zip'])(
    '対象外の拡張子 %s は受け付けない',
    async (filename) => {
      await expect(
        readText(
          bytesFile('612c62', {
            filename,
            mediaType: 'application/vnd.ms-excel',
          }),
        ),
      ).rejects.toThrow('現在の AI チャットで扱えません')
    },
  )

  it('ファイル選択でも拡張子を受け付ける', () => {
    expect(getAiChatAttachmentInputAccept().split(',')).toStrictEqual(
      expect.arrayContaining(['.csv', '.yaml', '.yml']),
    )
  })
})

describe('buildTextAttachmentContext', () => {
  it('テキスト添付だけを AI 用コンテキスト文字列にまとめる', () => {
    expect(
      buildTextAttachmentContext([
        {
          content: 'alpha',
          filename: 'a.txt',
          kind: 'text',
          mediaType: 'text/plain',
        },
        {
          content: 'data:image/png;base64,AAAA',
          filename: 'image.png',
          kind: 'image',
          mediaType: 'image/png',
        },
      ]),
    ).toContain('a.txt')
  })

  it('text 添付が無ければ空文字を返す', () => {
    expect(
      buildTextAttachmentContext([
        {
          content: 'data:image/png;base64,AAAA',
          filename: 'image.png',
          kind: 'image',
          mediaType: 'image/png',
        },
      ]),
    ).toBe('')
  })
})
