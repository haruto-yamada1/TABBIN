import {
  createCustomCollectionFixture,
  createDomainCollectionFixture,
  createMembershipFixture,
  createUrlFixture,
} from '@/test/fixtures/persistenceBrowserFixtures'

/** 掲載画像を用意する言語。拡張機能の対応言語と揃える。 */
export const STORE_LISTING_LOCALES = ['ja', 'en'] as const
export type StoreListingLocale = (typeof STORE_LISTING_LOCALES)[number]

type Localized = Readonly<Record<StoreListingLocale, string>>

type ListingPage = {
  readonly path: string
  readonly title: Localized
  /** 子カテゴリ名。省略したページは「未分類」に並ぶ。 */
  readonly category?: Localized
}

type ListingSite = {
  /** 実在サイトに見えないよう、RFC 2606 の予約ドメイン `.example` だけを使う。 */
  readonly hostname: `${string}.example`
  readonly parent?: 'work' | 'research'
  readonly pages: readonly ListingPage[]
}

const SAVED_AT = Date.UTC(2026, 0, 1, 12)
const SORT_STEP = 1024

const specs = { ja: '仕様書', en: 'Specs' } as const
const meetings = { ja: '議事録', en: 'Meeting notes' } as const
const lodging = { ja: '宿', en: 'Places to stay' } as const
const transport = { ja: '交通', en: 'Getting around' } as const

const parents = {
  work: { ja: '仕事', en: 'Work' },
  research: { ja: '調べもの', en: 'Research' },
} as const satisfies Record<string, Localized>

const sites: readonly ListingSite[] = [
  {
    hostname: 'docs.example',
    parent: 'work',
    pages: [
      {
        path: '/specs/signup',
        title: { ja: '会員登録の仕様書', en: 'Sign-up flow spec' },
        category: specs,
      },
      {
        path: '/specs/notifications',
        title: { ja: '通知設定の仕様書', en: 'Notification settings spec' },
        category: specs,
      },
      {
        path: '/meetings/kickoff',
        title: { ja: 'キックオフ議事録', en: 'Kickoff meeting notes' },
        category: meetings,
      },
    ],
  },
  {
    hostname: 'tasks.example',
    parent: 'work',
    pages: [
      {
        path: '/board/this-week',
        title: { ja: '今週のタスク一覧', en: 'Task board for this week' },
      },
      {
        path: '/issues/checklist',
        title: { ja: '公開前チェックリスト', en: 'Pre-launch checklist' },
      },
    ],
  },
  {
    hostname: 'travel.example',
    parent: 'research',
    pages: [
      {
        path: '/kyoto/hotels',
        title: { ja: '京都の宿を比較する', en: 'Kyoto hotels compared' },
        category: lodging,
      },
      {
        path: '/kyoto/guesthouses',
        title: { ja: '京都の町家に泊まる', en: 'Kyoto townhouse stays' },
        category: lodging,
      },
      {
        path: '/kyoto/bus',
        title: { ja: '京都のバス路線図', en: 'Kyoto bus route map' },
        category: transport,
      },
    ],
  },
  {
    hostname: 'recipes.example',
    pages: [
      {
        path: '/soup',
        title: { ja: '野菜スープの作り方', en: 'Simple vegetable soup' },
      },
      {
        path: '/bread',
        title: { ja: 'こねないパンの焼き方', en: 'No-knead bread' },
      },
    ],
  },
]

/** カスタムモードで見せる、サイトをまたいだまとまり。 */
const projects: readonly { name: Localized; urls: readonly string[] }[] = [
  {
    name: { ja: '新機能の公開準備', en: 'Feature launch' },
    urls: [
      'docs.example/specs/signup',
      'docs.example/meetings/kickoff',
      'tasks.example/board/this-week',
      'tasks.example/issues/checklist',
    ],
  },
  {
    name: { ja: '京都旅行', en: 'Kyoto trip' },
    urls: [
      'travel.example/kyoto/hotels',
      'travel.example/kyoto/guesthouses',
      'travel.example/kyoto/bus',
    ],
  },
]

/**
 * 動画の冒頭で実際に開くタブを、保存データと同じ内容から作る。
 *
 * @param locale ページタイトルの言語
 * @returns 開く URL とタイトルの一覧
 * @example
 * const [firstTab] = createStoreListingTabs('en')
 */
export const createStoreListingTabs = (locale: StoreListingLocale) =>
  sites.flatMap(({ hostname, pages }) =>
    pages.map(({ path, title }) => ({
      title: title[locale],
      url: `https://${hostname}${path}`,
    })),
  )

/**
 * ストア掲載画像の撮影だけに使う、架空の保存データを作る。
 * 時刻・ID を固定し、何度撮っても同じ画面になるようにする。
 *
 * @param locale 表示するタイトルとカテゴリ名の言語
 * @returns 使い捨てプロファイルの IndexedDB へ書き込むレコード
 * @example
 * const persistence = createStoreListingFixture('ja')
 */
export const createStoreListingFixture = (locale: StoreListingLocale) => {
  const groupId = (key: keyof typeof parents) => `group:${key}`
  const categoryId = (hostname: string, name: Localized) =>
    `category:${hostname}:${name.en}`

  const categories = sites.flatMap(({ hostname, pages }) => {
    const names = new Set(
      pages.flatMap(({ category }) => (category ? [category] : [])),
    )
    return [...names].map((name, index) => ({
      id: categoryId(hostname, name),
      collectionId: hostname,
      name: name[locale],
      keywords: [],
      createdAt: SAVED_AT,
      updatedAt: SAVED_AT,
      sortOrder: index * SORT_STEP,
    }))
  })

  return {
    categories,
    collections: [
      ...sites.map(({ hostname, parent }, index) => ({
        ...createDomainCollectionFixture(
          hostname,
          hostname,
          SAVED_AT,
          index * SORT_STEP,
        ),
        ...(parent ? { groupId: groupId(parent) } : {}),
      })),
      ...projects.map(({ name }, index) =>
        createCustomCollectionFixture(
          `project:${name.en}`,
          name[locale],
          SAVED_AT,
          index * SORT_STEP,
        ),
      ),
    ],
    groups: (['work', 'research'] as const).map((key, index) => ({
      id: groupId(key),
      name: parents[key][locale],
      createdAt: SAVED_AT,
      updatedAt: SAVED_AT,
      sortOrder: index * SORT_STEP,
    })),
    memberships: [
      ...sites.flatMap(({ hostname, pages }) =>
        pages.map(({ category, path }, index) => ({
          ...createMembershipFixture(
            hostname,
            `${hostname}${path}`,
            SAVED_AT,
            index * SORT_STEP,
          ),
          ...(category ? { categoryId: categoryId(hostname, category) } : {}),
        })),
      ),
      ...projects.flatMap(({ name, urls }) =>
        urls.map((url, index) =>
          createMembershipFixture(
            `project:${name.en}`,
            url,
            SAVED_AT,
            index * SORT_STEP,
          ),
        ),
      ),
    ],
    urls: sites.flatMap(({ hostname, pages }) =>
      pages.map(({ path, title }) =>
        createUrlFixture(
          `${hostname}${path}`,
          `https://${hostname}${path}`,
          title[locale],
          SAVED_AT,
        ),
      ),
    ),
  }
}
