import { describe, expect, it } from 'vitest'

import type { CaptureScope } from './capture-plan'
import { createCapturePlan } from './capture-plan'

const tab = (
  id: number,
  url: string,
  properties: Partial<chrome.tabs.Tab> = {},
): chrome.tabs.Tab =>
  ({ id, url, active: false, pinned: false, ...properties }) as chrome.tabs.Tab

const policy = {
  excludePinnedTabs: true,
  excludePatterns: ['about:', '   blocked   ', ' '],
}

describe('capture plan', () => {
  it.each<{
    scope: CaptureScope
    included: number[]
  }>([
    { scope: 'saveCurrentTab', included: [1] },
    { scope: 'saveSameDomainTabs', included: [1, 2] },
    { scope: 'saveWindowTabs', included: [1, 2, 3] },
    { scope: 'saveAllWindowsTabs', included: [1, 2, 3, 8] },
    { scope: 'selectedTabs', included: [2, 3] },
  ])(
    '$scope keeps close targets within its eligible source IDs',
    ({ scope, included }) => {
      const active = tab(1, 'https://example.test/active', { active: true })
      const sameDomain = tab(2, 'http://example.test/same-domain')
      const anotherDomain = tab(3, 'https://other.test/')
      const pinned = tab(4, 'https://example.test/pinned', { pinned: true })
      const excluded = tab(5, 'https://example.test/blocked')
      const invalid = tab(6, 'not an absolute URL')
      const extension = tab(7, 'moz-extension://tabbin/saved-tabs.html')
      const anotherWindow = tab(8, 'https://another.test/')
      const currentWindow = [
        active,
        sameDomain,
        anotherDomain,
        pinned,
        excluded,
        invalid,
        extension,
      ]
      let source = currentWindow
      if (scope === 'selectedTabs') {
        source = [sameDomain, anotherDomain, pinned, excluded, extension]
      } else if (scope === 'saveAllWindowsTabs') {
        source = [...currentWindow, anotherWindow]
      }
      const plan = createCapturePlan(scope, source, policy)

      expect(plan.sourceTabIds).toEqual(source.map(({ id }) => id))
      expect(plan.includedTabIds).toEqual(included)
      expect(plan.closeTargetIds).toEqual(included)
    },
  )

  it('copies the policy and tab fields and records why tabs were ineligible', () => {
    const settings = { ...policy, excludePatterns: [...policy.excludePatterns] }
    const tabs = [
      tab(1, 'https://example.test/'),
      tab(2, 'https://example.test/', { pinned: true }),
      tab(3, 'https://example.test/blocked'),
      tab(4, 'https://example.test/', {
        pendingUrl: 'chrome-extension://tabbin/saved-tabs.html',
      }),
      tab(5, 'broken'),
    ]
    const plan = createCapturePlan('saveWindowTabs', tabs, settings)
    const active = tabs[0]
    if (active) {
      active.url = 'https://example.test/changed'
    }
    tabs.push(tab(6, 'https://example.test/late'))
    settings.excludePatterns.push('example.test')

    expect(plan.includedTabs[0]?.url).toBe('https://example.test/')
    expect(plan.sourceTabIds).toEqual([1, 2, 3, 4, 5])
    expect(plan.settingsPolicy.excludePatterns).toEqual(policy.excludePatterns)
    expect(plan.excludedReasons).toEqual([
      { tabId: 2, reason: 'pinned' },
      { tabId: 3, reason: 'url-policy' },
      { tabId: 4, reason: 'extension-page' },
      { tabId: 5, reason: 'url-policy' },
    ])
    expect(Object.isFrozen(plan.includedTabs[0])).toBe(true)
  })

  it('supports save-only and preserves pinned or unidentified tabs', () => {
    const settings = { ...policy, excludePinnedTabs: false }
    const targets = [
      tab(1, 'https://example.test/'),
      tab(2, 'https://example.test/pinned', { pinned: true }),
      tab(-1, 'https://example.test/unknown-id'),
    ]
    const standard = createCapturePlan('selectedTabs', targets, settings)
    const saveOnly = createCapturePlan('selectedTabs', targets, settings, {
      closeAfterSave: false,
    })

    expect(standard.includedTabs).toHaveLength(3)
    expect(standard.includedTabIds).toEqual([1, 2])
    expect(standard.closeTargetIds).toEqual([1])
    expect(saveOnly.includedTabs).toEqual(standard.includedTabs)
    expect(saveOnly.closeTargetIds).toEqual([])
    // review を指定しない限りプレビュー行は生成しない。
    expect(standard.reviewRows).toEqual([])
    expect(saveOnly.reviewRows).toEqual([])
  })

  // anchor も active タブも無い same-domain では hostname を決めず全件を対象外にする。
  it('has no hostname for saveSameDomainTabs without an anchor or active tab', () => {
    const plan = createCapturePlan(
      'saveSameDomainTabs',
      [tab(1, 'https://example.test/'), tab(2, 'https://other.test/')],
      policy,
    )
    expect(plan.hostname).toBeUndefined()
    expect(plan.includedTabIds).toEqual([])
  })

  // 拡張 URL 判定は大文字小文字と前後の空白を吸収する。
  it('excludes extension pages regardless of casing or surrounding spaces', () => {
    const plan = createCapturePlan(
      'saveWindowTabs',
      [tab(1, ' Chrome-Extension://tabbin/saved-tabs.html ')],
      policy,
    )
    expect(plan.includedTabIds).toEqual([])
    expect(plan.excludedReasons).toEqual([
      { tabId: 1, reason: 'extension-page' },
    ])
  })

  // 保存のみ（closeAfterSave: false）のプレビュー行は keep と投影する。
  it('projects keep for reviewed tabs when not closing after save', () => {
    const plan = createCapturePlan(
      'saveWindowTabs',
      [tab(1, 'https://example.test/', { title: 'One', windowId: 3 })],
      policy,
      { closeAfterSave: false, review: true },
    )
    expect(plan.reviewRows).toEqual([
      {
        key: 'tab-1',
        title: 'One',
        hostname: 'example.test',
        windowId: 3,
        state: 'keep',
      },
    ])
    expect(plan.closeTargetIds).toEqual([])
  })

  // タイトルが無いタブのプレビュー行は空文字で投影する。
  it('projects an empty title for a reviewed tab without a title', () => {
    const plan = createCapturePlan(
      'saveWindowTabs',
      [tab(1, 'https://example.test/', { windowId: 3 })],
      policy,
      { review: true },
    )
    expect(plan.reviewRows).toEqual([
      {
        key: 'tab-1',
        title: '',
        hostname: 'example.test',
        windowId: 3,
        state: 'close',
      },
    ])
  })

  it('keeps non-web tabs open even when the selected capture has no exclusions', () => {
    const targets = [
      tab(1, 'about:config'),
      tab(2, 'chrome://settings/'),
      tab(3, 'edge://settings/'),
      tab(4, 'https://example.test/'),
    ]
    const plan = createCapturePlan('selectedTabs', targets, {
      ...policy,
      excludePatterns: [],
    })

    expect(plan.includedTabIds).toEqual([4])
    expect(plan.closeTargetIds).toEqual([4])
    expect(plan.excludedReasons).toEqual([
      { tabId: 1, reason: 'not-reopenable' },
      { tabId: 2, reason: 'url-policy' },
      { tabId: 3, reason: 'url-policy' },
    ])
  })

  it.each<CaptureScope>([
    'saveCurrentTab',
    'saveSameDomainTabs',
    'saveWindowTabs',
    'saveAllWindowsTabs',
    'selectedTabs',
  ])('%s neither saves nor closes tabs that cannot be reopened', (scope) => {
    const urls = [
      'file:///tmp/notes.txt',
      'data:text/html,inline',
      'blob:https://example.test/0b0e7f0e-0000-4000-8000-000000000000',
      'view-source:https://example.test/',
    ]
    for (const url of urls) {
      const plan = createCapturePlan(
        scope,
        [tab(1, url, { active: true })],
        policy,
      )
      expect(plan.includedTabIds).toEqual([])
      expect(plan.closeTargetIds).toEqual([])
      expect(plan.excludedReasons).toEqual([
        { tabId: 1, reason: 'not-reopenable' },
      ])
    }
  })

  it('reports a matching exclusion pattern before the URL type', () => {
    const plan = createCapturePlan(
      'saveWindowTabs',
      [tab(1, 'file:///tmp/blocked.txt')],
      policy,
    )
    expect(plan.excludedReasons).toEqual([{ tabId: 1, reason: 'url-policy' }])
  })

  it('projects reviewed tab titles, domains and reasons in window order', () => {
    const plan = createCapturePlan(
      'saveAllWindowsTabs',
      [
        tab(1, 'https://one.test/private?q=x', { title: 'One', windowId: 10 }),
        tab(2, 'https://one.test/pinned', {
          title: 'Pin',
          windowId: 10,
          pinned: true,
        }),
        tab(3, 'https://two.test/blocked', { title: 'Blocked', windowId: 20 }),
        tab(4, 'about:config', { title: 'Browser', windowId: 20 }),
        tab(5, 'https://two.test/loading', {
          title: 'Loading',
          windowId: 20,
          status: 'loading',
        }),
      ],
      policy,
      { review: true },
    )

    expect(plan.includedTabIds).toEqual([1])
    expect(plan.closeTargetIds).toEqual([1])
    expect(plan.reviewRows).toEqual([
      {
        key: 'tab-1',
        title: 'One',
        hostname: 'one.test',
        windowId: 10,
        state: 'close',
      },
      {
        key: 'tab-2',
        title: 'Pin',
        hostname: 'one.test',
        windowId: 10,
        state: 'pinned',
      },
      {
        key: 'tab-3',
        title: 'Blocked',
        hostname: 'two.test',
        windowId: 20,
        state: 'url-policy',
      },
      {
        key: 'tab-4',
        title: 'Browser',
        hostname: '',
        windowId: 20,
        state: 'url-policy',
      },
      {
        key: 'tab-5',
        title: 'Loading',
        hostname: 'two.test',
        windowId: 20,
        state: 'changing',
      },
    ])
  })

  it('uses the existing window-capture URL policy in a reviewed plan', () => {
    const sources = [
      tab(1, 'https://example.test/notes', { title: 'Web', windowId: 10 }),
      tab(2, 'file:///tmp/notes.txt', { title: 'Notes', windowId: 10 }),
    ]

    const immediate = createCapturePlan('saveWindowTabs', sources, policy)
    const reviewed = createCapturePlan('saveWindowTabs', sources, policy, {
      review: true,
    })

    expect(reviewed.includedTabs).toEqual(immediate.includedTabs)
    expect(reviewed.closeTargetIds).toEqual(immediate.closeTargetIds)
    expect(reviewed.includedTabIds).toEqual([1])
    expect(reviewed.reviewRows).toMatchObject([
      { title: 'Web', state: 'close' },
      { title: 'Notes', state: 'not-reopenable' },
    ])
  })

  // レビュー時は遷移中・シークレット・無効な ID のタブを閉じない。
  it('excludes unstable tabs from reviewed close targets', () => {
    const plan = createCapturePlan(
      'saveWindowTabs',
      [
        tab(0, 'https://example.test/', { windowId: 0 }),
        tab(1, 'https://example.test/', {
          windowId: 0,
          incognito: true,
        }),
        tab(2, 'https://example.test/', {
          windowId: 0,
          pendingUrl: 'https://other.test/',
        }),
        tab(3, 'https://example.test/', { windowId: -1 }),
        tab(-1, 'https://example.test/', { windowId: 0 }),
        tab(4, 'https://example.test/', { windowId: 0.5 }),
        tab(0.5, 'https://example.test/', { windowId: 0 }),
        tab(5, 'https://example.test/', {
          windowId: 0,
          pendingUrl: 'https://example.test/',
        }),
      ],
      policy,
      { review: true },
    )

    // pendingUrl が現在の URL と同じ場合は遷移中とは見なさない。
    expect(plan.includedTabIds).toStrictEqual([0, 5])
    expect(plan.closeTargetIds).toStrictEqual([0, 5])
    expect(plan.excludedReasons).toStrictEqual([
      { tabId: 1, reason: 'changing' },
      { tabId: 2, reason: 'changing' },
      { tabId: 3, reason: 'changing' },
      { tabId: -1, reason: 'changing' },
      { tabId: 4, reason: 'changing' },
      { tabId: 0.5, reason: 'changing' },
    ])
  })

  it('fails closed on malformed exclusion patterns', () => {
    const settings = { ...policy, excludePatterns: [42] as unknown as string[] }
    expect(() => createCapturePlan('saveWindowTabs', [], settings)).toThrow(
      expect.objectContaining({ reason: 'invalid-exclude-patterns' }),
    )
    // 失敗診断の name / message は入力を含まない固定文言にする。
    expect(() => createCapturePlan('saveWindowTabs', [], settings)).toThrow(
      expect.objectContaining({
        message: 'Tab filtering could not be completed.',
        name: 'TabFilteringError',
      }),
    )
  })
})
