/**
 * ClockPort の実時計 adapter。実時刻の取得はこのファイルだけが行う。
 */
import type { ClockPort } from '@/contexts/extension-runtime/application/ports/RuntimePorts'

/** 実時計を使う ClockPort を生成する。 */
export const createSystemClockPort = (): ClockPort => ({
  now: () => Date.now(),
})
