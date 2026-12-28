import { createCapturePlan as createPlan } from '@/contexts/extension-runtime/public-api'
import type { CapturePlan as DomainCapturePlan } from '@/contexts/extension-runtime/public-api'

export { TabFilteringError } from '@/contexts/extension-runtime/public-api'
export type { CaptureScope } from '@/contexts/extension-runtime/public-api'
export type CapturePlan = DomainCapturePlan<chrome.tabs.Tab>

/** Chrome snapshotを純粋なcapture policyに渡す。 */
export const createCapturePlan = createPlan<chrome.tabs.Tab>
