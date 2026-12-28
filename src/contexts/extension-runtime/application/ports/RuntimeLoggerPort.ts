/**
 * application 層が使う最小ロガー契約。
 * 実 transport（`@/lib/logging/logger`）へは wiring 側だけが依存し、
 * application は logging 実装へ直接依存しない。記録できる文脈は
 * transport が安全に扱える項目だけに限定する。
 */
export type RuntimeLogFields = {
  readonly action?: string
  readonly errorCode?: string
  readonly url?: unknown
}

/** ログ event 名。transport と同じく区切り文字を含む名前だけを許可する。 */
export type RuntimeLogEvent = `${string}_${string}`

/** 構造化ログの最小契約。event 名は transport 側の規則に従う。 */
export type RuntimeLogger = {
  readonly debug: (event: RuntimeLogEvent, fields?: RuntimeLogFields) => void
  readonly error: (
    event: RuntimeLogEvent,
    error?: unknown,
    fields?: RuntimeLogFields,
  ) => void
  readonly info: (event: RuntimeLogEvent, fields?: RuntimeLogFields) => void
  readonly warn: (event: RuntimeLogEvent, fields?: RuntimeLogFields) => void
}
