export const NATIVE_SAVED_TAB_TITLE_ACTION = 'tabbinNativeSavedTitle'

export type NativeSavedTabTitleResult = {
  baseTitle: string
  displayTitle: string
  url: string
}

/** Read-only ownership proof, serialized into the same isolated world. */
export const isCapturedTabTitleUnowned = (
  expectedUrl: string,
  expectedTitle: string,
): boolean =>
  window.top === window &&
  location.href === expectedUrl &&
  document.title === expectedTitle &&
  document.documentElement.getAttribute('data-tabbin-saved-title') !==
    expectedTitle &&
  !Reflect.has(globalThis, '__tabbinNativeSavedTitle')

/**
 * 拡張機能の更新で受け口を失ったタブの、元の題名を読む (#1335)。
 * ページに残した記録が表示中の題名と一致する場合だけ返す。
 */
export const readRecordedSavedTabBaseTitle = (
  expectedUrl: string,
  expectedTitle: string,
): string | null => {
  if (
    window.top !== window ||
    location.href !== expectedUrl ||
    document.title !== expectedTitle ||
    document.documentElement.getAttribute('data-tabbin-saved-title') !==
      expectedTitle
  ) {
    return null
  }
  if (expectedTitle === '✓') {
    return ''
  }
  return expectedTitle.startsWith('✓ ') ? expectedTitle.slice(2) : null
}

/** Runs in the tab's isolated world; keep all runtime dependencies inside it. */
export const applySavedTabTitle = (
  saved: boolean,
  expectedUrl: string,
): NativeSavedTabTitleResult | undefined => {
  if (window.top !== window || location.href !== expectedUrl) {
    return undefined
  }

  type TitleState = {
    baseTitle: string
    displayTitle: string
    removeListener: () => void
  }
  type MessageListener = (
    message: unknown,
    sender: unknown,
    sendResponse: (response: NativeSavedTabTitleResult) => void,
  ) => void

  const stateKey = '__tabbinNativeSavedTitle'
  // 更新後の処理が読めるように、書いた題名はページの DOM に残す (#1335)。
  const recordName = 'data-tabbin-saved-title'
  const root = document.documentElement
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === 'object' && value !== null && !Array.isArray(value)
  const isState = (value: unknown): value is TitleState =>
    isRecord(value) &&
    typeof value.baseTitle === 'string' &&
    typeof value.displayTitle === 'string' &&
    typeof value.removeListener === 'function'

  const record = (title: string): void => {
    if (root.getAttribute(recordName) !== title) {
      root.setAttribute(recordName, title)
    }
  }
  // 記録と表示が一致する場合だけ、先頭の印を TABBIN が付けたものとみなす。
  const readRecordedBaseTitle = (): string | undefined => {
    const title = document.title
    if (root.getAttribute(recordName) !== title) {
      return undefined
    }
    if (title === '✓') {
      return ''
    }
    return title.startsWith('✓ ') ? title.slice(2) : undefined
  }
  const read = (state: TitleState): NativeSavedTabTitleResult => ({
    baseTitle:
      document.title === state.displayTitle ? state.baseTitle : document.title,
    displayTitle: document.title,
    url: location.href,
  })
  const readUnmarked = (): NativeSavedTabTitleResult => ({
    baseTitle: document.title,
    displayTitle: document.title,
    url: location.href,
  })
  const restore = (state: TitleState): NativeSavedTabTitleResult => {
    if (document.title === state.displayTitle) {
      document.title = state.baseTitle
    }
    root.removeAttribute(recordName)
    state.removeListener()
    Reflect.deleteProperty(globalThis, stateKey)
    return readUnmarked()
  }

  const previousState: unknown = Reflect.get(globalThis, stateKey)
  const state = isState(previousState) ? previousState : undefined
  if (!saved) {
    if (state) {
      return restore(state)
    }
    const recordedBaseTitle = readRecordedBaseTitle()
    if (recordedBaseTitle === undefined) {
      return undefined
    }
    document.title = recordedBaseTitle
    root.removeAttribute(recordName)
    return readUnmarked()
  }

  if (state) {
    if (document.title === state.displayTitle) {
      record(state.displayTitle)
      return read(state)
    }
    state.baseTitle = read(state).baseTitle
    state.displayTitle = `✓ ${state.baseTitle}`
    document.title = state.displayTitle
    state.displayTitle = document.title
    record(state.displayTitle)
    return read(state)
  }

  const getRuntime = () => {
    const chromeValue: unknown = Reflect.get(globalThis, 'chrome')
    const runtime = isRecord(chromeValue) ? chromeValue.runtime : undefined
    const onMessage = isRecord(runtime) ? runtime.onMessage : undefined
    if (
      !isRecord(runtime) ||
      typeof runtime.id !== 'string' ||
      runtime.id.length === 0 ||
      !isRecord(onMessage)
    ) {
      return undefined
    }
    const { addListener, removeListener } = onMessage
    if (
      typeof addListener !== 'function' ||
      typeof removeListener !== 'function'
    ) {
      return undefined
    }
    return {
      id: runtime.id,
      addListener: (listener: MessageListener): void => {
        Reflect.apply(addListener, onMessage, [listener])
      },
      removeListener: (listener: MessageListener): void => {
        Reflect.apply(removeListener, onMessage, [listener])
      },
    }
  }
  const runtime = getRuntime()
  if (!runtime) {
    return undefined
  }

  const baseTitle = readRecordedBaseTitle() ?? document.title
  const nextState: TitleState = {
    baseTitle,
    displayTitle: `✓ ${baseTitle}`,
    removeListener: () => {
      runtime.removeListener(listener)
    },
  }
  const listener: MessageListener = (message, sender, sendResponse) => {
    if (
      !isRecord(sender) ||
      sender.id !== runtime.id ||
      !isRecord(message) ||
      Reflect.ownKeys(message).length !== 2 ||
      !Object.hasOwn(message, 'action') ||
      !Object.hasOwn(message, 'command') ||
      message.action !== 'tabbinNativeSavedTitle' ||
      (message.command !== 'read' && message.command !== 'restore')
    ) {
      return
    }
    sendResponse(
      message.command === 'restore' ? restore(nextState) : read(nextState),
    )
  }
  runtime.addListener(listener)
  Reflect.set(globalThis, stateKey, nextState)
  document.title = nextState.displayTitle
  nextState.displayTitle = document.title
  record(nextState.displayTitle)
  return read(nextState)
}
