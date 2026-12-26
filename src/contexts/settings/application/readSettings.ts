/** 読み取り結果と既定値fallbackを区別する設定の契約。 */
export type StoredSettings<Settings> =
  | { readonly status: 'available'; readonly settings: Settings }
  | { readonly status: 'missing'; readonly settings: Settings }
  | { readonly status: 'invalid' }

export type SettingsReadResult<Settings> =
  | StoredSettings<Settings>
  | { readonly status: 'unavailable' }

/**
 * 未保存と破損を区別する。検証・正規化の実装は外側から注入する。
 * @example classifyStoredSettings(undefined, { isValid, normalize })
 */
export const classifyStoredSettings = <Settings>(
  stored: unknown,
  policy: {
    readonly isValid: (value: unknown) => boolean
    readonly normalize: (value: unknown) => Settings
  },
): StoredSettings<Settings> => {
  if (stored === undefined) {
    return { status: 'missing', settings: policy.normalize({}) }
  }
  if (!policy.isValid(stored)) {
    return { status: 'invalid' }
  }
  return { status: 'available', settings: policy.normalize(stored) }
}

/** 書き込みを許可するための読取結果。失敗を既定値へ丸めない。 */
export const requireVerifiedSettings = <Settings>(
  result: SettingsReadResult<Settings>,
  createError: (status: 'invalid' | 'unavailable') => Error,
): Settings => {
  if (result.status === 'invalid' || result.status === 'unavailable') {
    throw createError(result.status)
  }
  return result.settings
}
