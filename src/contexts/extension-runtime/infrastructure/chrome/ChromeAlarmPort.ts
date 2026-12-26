/**
 * AlarmPort の Chrome adapter。
 * `chrome.alarms` へのアクセスはこのファイルだけが行い、application へは
 * 最小 DTO（scheduledTime）だけを返す。get は Chrome の callback 契約を
 * そのまま写し、既存 message 応答の同期順序を変えない。
 */
import type {
  AlarmInfo,
  AlarmPort,
} from '@/contexts/extension-runtime/application/ports/RuntimePorts'

const toAlarmInfo = (
  alarm: chrome.alarms.Alarm | undefined,
): AlarmInfo | undefined =>
  alarm ? { scheduledTime: alarm.scheduledTime } : undefined

/** Chrome alarms を使う AlarmPort を生成する。 */
export const createChromeAlarmPort = (): AlarmPort => ({
  clear: async (name) =>
    new Promise<boolean>((resolve) => {
      chrome.alarms.clear(name, (wasCleared) => {
        resolve(wasCleared)
      })
    }),
  create: async (name, options) =>
    new Promise<void>((resolve) => {
      if (options.periodInMinutes !== undefined) {
        chrome.alarms.create(
          name,
          {
            periodInMinutes: options.periodInMinutes,
            ...(options.delayInMinutes !== undefined
              ? { delayInMinutes: options.delayInMinutes }
              : {}),
          },
          () => {
            resolve()
          },
        )
      } else if (options.delayInMinutes !== undefined) {
        chrome.alarms.create(
          name,
          { delayInMinutes: options.delayInMinutes },
          () => {
            resolve()
          },
        )
      } else {
        // Port の union 型が period / delay のどちらかを必須とするため到達しない。
        resolve()
      }
    }),
  get: (name, callback) => {
    chrome.alarms.get(name, (alarm) => {
      callback(toAlarmInfo(alarm))
    })
  },
})
