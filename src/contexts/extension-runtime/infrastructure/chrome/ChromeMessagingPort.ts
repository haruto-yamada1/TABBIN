/**
 * MessagingPort の Chrome adapter。
 * `chrome.runtime.onMessage` / `onConnect` への登録はこのファイルだけが
 * 行い、Chrome の Port 型は application 向けの最小 DTO へ変換して渡す。
 * onConnect が存在しない環境では登録を静かにスキップする（従来契約）。
 */
import type {
  MessagingPort,
  RuntimeStreamPort,
} from '@/contexts/extension-runtime/application/ports/RuntimePorts'

type RuntimeOnConnect = {
  addListener: (listener: (port: chrome.runtime.Port) => void) => void
}

const isRuntimeOnConnect = (value: unknown): value is RuntimeOnConnect =>
  typeof value === 'object' &&
  value !== null &&
  typeof Reflect.get(value, 'addListener') === 'function'

const toStreamPort = (port: chrome.runtime.Port): RuntimeStreamPort => ({
  disconnect: () => {
    port.disconnect()
  },
  name: port.name,
  onDisconnect: {
    addListener: (listener) => {
      port.onDisconnect.addListener(listener)
    },
  },
  onMessage: {
    addListener: (listener) => {
      port.onMessage.addListener(listener)
    },
  },
  postMessage: (message) => {
    port.postMessage(message)
  },
  sender: port.sender,
})

/** Chrome runtime messaging を使う MessagingPort を生成する。 */
export const createChromeMessagingPort = (): MessagingPort => ({
  onConnectAddListener: (listener) => {
    const onConnect: unknown = Reflect.get(chrome.runtime, 'onConnect')
    if (!isRuntimeOnConnect(onConnect)) {
      return
    }
    onConnect.addListener((port) => {
      listener(toStreamPort(port))
    })
  },
  onMessageAddListener: (listener) => {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) =>
      listener(message, sender, sendResponse),
    )
  },
  runtimeId: chrome.runtime.id,
})
