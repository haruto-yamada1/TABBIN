import { useMemo } from 'react'
import type { StreamdownProps, StreamdownTranslations } from 'streamdown'

import { useI18nText } from '@/features/i18n/lib/useI18nText'

import { MermaidErrorNotice } from './mermaid-error-notice'

const mermaidOptions = { errorComponent: MermaidErrorNotice }

/** Streamdown が自前で描く操作名や確認文を、選択中の言語にする。 */
export const useStreamdownI18nProps = (): Pick<
  StreamdownProps,
  'mermaid' | 'remarkRehypeOptions' | 'translations'
> => {
  const t = useI18nText()

  return useMemo(() => {
    const translations: StreamdownTranslations = {
      close: t('markdown.close'),
      copied: t('markdown.copied'),
      copyCode: t('markdown.copyCode'),
      copyLink: t('markdown.copyLink'),
      copyTable: t('markdown.copyTable'),
      copyTableAsCsv: t('markdown.copyTableAsCsv'),
      copyTableAsMarkdown: t('markdown.copyTableAsMarkdown'),
      copyTableAsTsv: t('markdown.copyTableAsTsv'),
      downloadDiagram: t('markdown.downloadDiagram'),
      downloadDiagramAsMmd: t('markdown.downloadDiagramAsMmd'),
      downloadDiagramAsPng: t('markdown.downloadDiagramAsPng'),
      downloadDiagramAsSvg: t('markdown.downloadDiagramAsSvg'),
      downloadFile: t('markdown.downloadFile'),
      downloadImage: t('markdown.downloadImage'),
      downloadTable: t('markdown.downloadTable'),
      downloadTableAsCsv: t('markdown.downloadTableAsCsv'),
      downloadTableAsMarkdown: t('markdown.downloadTableAsMarkdown'),
      errorMermaid: t('markdown.errorMermaid'),
      exitFullscreen: t('markdown.exitFullscreen'),
      externalLinkWarning: t('markdown.externalLinkWarning'),
      imageNotAvailable: t('markdown.imageNotAvailable'),
      // patches/streamdown@2.8.4.patch で追加した項目。
      loadingMermaid: t('markdown.loadingMermaid'),
      mermaidAriaLabel: t('markdown.mermaidAriaLabel'),
      mermaidFormatMmd: t('markdown.mermaidFormatMmd'),
      mermaidFormatPng: t('markdown.mermaidFormatPng'),
      mermaidFormatSvg: t('markdown.mermaidFormatSvg'),
      openExternalLink: t('markdown.openExternalLink'),
      openLink: t('markdown.openLink'),
      resetView: t('markdown.resetView'),
      tableFormatCsv: t('markdown.tableFormatCsv'),
      tableFormatMarkdown: t('markdown.tableFormatMarkdown'),
      tableFormatTsv: t('markdown.tableFormatTsv'),
      viewFullscreen: t('markdown.viewFullscreen'),
      zoomIn: t('markdown.zoomIn'),
      zoomOut: t('markdown.zoomOut'),
    }

    return {
      mermaid: mermaidOptions,
      // 脚注の見出しは Streamdown の translations の対象外。
      remarkRehypeOptions: { footnoteLabel: t('markdown.footnotes') },
      translations,
    }
  }, [t])
}
