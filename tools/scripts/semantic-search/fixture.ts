export type BenchmarkDocument = {
  readonly id: string
  readonly title: string
  readonly url: string
  readonly domain: string
  readonly memberships: readonly string[]
  readonly favorite: boolean
}

export type BenchmarkQuery = {
  readonly query: string
  readonly kind: 'exact' | 'ambiguous'
  /** Document IDs in descending order of relevance. */
  readonly relevant: readonly string[]
  readonly membership?: string
  readonly favoritesOnly?: boolean
  readonly expectedFirst?: string
}

const examples: readonly Omit<BenchmarkDocument, 'domain'>[] = [
  {
    id: 'react-context',
    title: 'A practical guide to React Context',
    url: 'https://frontend-lab.example/react/context',
    memberships: ['work', 'reading'],
    favorite: true,
  },
  {
    id: 'react-zustand',
    title: 'Zustand 入門 — React state を分割して購読する',
    url: 'https://frontend-lab.example/react/zustand',
    memberships: ['work'],
    favorite: false,
  },
  {
    id: 'react-server',
    title: 'React Server Components の境界を設計する',
    url: 'https://frontend-lab.example/react/server-components',
    memberships: ['work'],
    favorite: false,
  },
  {
    id: 'react-testing',
    title: 'ユーザー操作から考えるフロントエンドのテスト',
    url: 'https://frontend-lab.example/react/testing',
    memberships: ['work', 'reading'],
    favorite: false,
  },
  {
    id: 'offline-notes',
    title: 'Local-first notes with IndexedDB',
    url: 'https://app-journal.example/indexeddb/notes',
    memberships: ['work'],
    favorite: true,
  },
  {
    id: 'backup-restore',
    title: 'メモアプリのエクスポートと復元を検証する',
    url: 'https://app-journal.example/notes/backup',
    memberships: ['work', 'reading'],
    favorite: true,
  },
  {
    id: 'offline-assets',
    title: 'サービスワーカーで再訪時の読み込みを高速化する',
    url: 'https://app-journal.example/pwa/asset-cache',
    memberships: ['work'],
    favorite: false,
  },
  {
    id: 'quota',
    title: 'What happens when browser storage is full?',
    url: 'https://app-journal.example/storage/quota',
    memberships: ['work', 'reading'],
    favorite: false,
  },
  {
    id: 'japanese-honorifics',
    title: '敬語の使い分け — 尊敬語と謙譲語',
    url: 'https://language-corner.example/japanese/keigo',
    memberships: ['language', 'reading'],
    favorite: true,
  },
  {
    id: 'japanese-particles',
    title: 'When to use は or が',
    url: 'https://language-corner.example/japanese/particles',
    memberships: ['language'],
    favorite: false,
  },
  {
    id: 'english-vowels',
    title: '英語の ship と sheep を聞き分ける練習',
    url: 'https://language-corner.example/english/vowels',
    memberships: ['language'],
    favorite: true,
  },
  {
    id: 'vocabulary-cards',
    title: 'Spaced repetition for vocabulary',
    url: 'https://language-corner.example/study/flashcards',
    memberships: ['language', 'reading'],
    favorite: false,
  },
  {
    id: 'apartment-light',
    title: '窓が一つの部屋でも明るく見せる間接照明',
    url: 'https://small-home.example/lighting/reflected-light',
    memberships: ['home'],
    favorite: true,
  },
  {
    id: 'apartment-noise',
    title: 'Reducing desk noise in shared apartments',
    url: 'https://small-home.example/workspace/sound-dampening',
    memberships: ['home'],
    favorite: false,
  },
  {
    id: 'plant-soil',
    title: '根腐れを防ぐ観葉植物の植え替え',
    url: 'https://small-home.example/plants/repotting',
    memberships: ['home', 'reading'],
    favorite: false,
  },
  {
    id: 'hike-layers',
    title: 'Layering for cold mountain hikes',
    url: 'https://ridge-notes.example/gear/insulation',
    memberships: ['outdoors', 'travel'],
    favorite: true,
  },
  {
    id: 'hike-rain',
    title: '雨天でも蒸れにくい登山用シェルの選び方',
    url: 'https://ridge-notes.example/gear/rain-shells',
    memberships: ['outdoors'],
    favorite: false,
  },
  {
    id: 'hike-navigation',
    title: '道迷いを防ぐ紙地図とコンパス',
    url: 'https://ridge-notes.example/navigation/compass',
    memberships: ['outdoors', 'travel'],
    favorite: true,
  },
  {
    id: 'trail-report',
    title: '白樺の森を歩く日帰りコース',
    url: 'https://ridge-notes.example/trips/birch-loop',
    memberships: ['travel'],
    favorite: false,
  },
  {
    id: 'sourdough',
    title: 'Reviving a neglected sourdough starter',
    url: 'https://pantry-table.example/bread/starter',
    memberships: ['food', 'reading'],
    favorite: true,
  },
  {
    id: 'bread-proving',
    title: 'パン生地の発酵を見極める指押しテスト',
    url: 'https://pantry-table.example/bread/proving',
    memberships: ['food'],
    favorite: false,
  },
  {
    id: 'cold-brew',
    title: '水出しコーヒーの基本',
    url: 'https://pantry-table.example/drinks/cold-brew',
    memberships: ['food'],
    favorite: true,
  },
  {
    id: 'coffee-grind',
    title: 'Dialing in the grind for espresso',
    url: 'https://pantry-table.example/drinks/espresso',
    memberships: ['food'],
    favorite: false,
  },
  {
    id: 'coffee-storage',
    title: '焙煎した豆を香りよく保存する',
    url: 'https://pantry-table.example/drinks/coffee-storage',
    memberships: ['food', 'reading'],
    favorite: true,
  },
  {
    id: 'moon-phases',
    title: 'Why the Moon changes shape',
    url: 'https://night-bridge.example/astronomy/moon-phases',
    memberships: ['science', 'reading'],
    favorite: true,
  },
  {
    id: 'meteor-showers',
    title: '流星群の観察に適した時期と場所',
    url: 'https://night-bridge.example/astronomy/meteor-showers',
    memberships: ['science', 'travel'],
    favorite: false,
  },
  {
    id: 'light-pollution',
    title: 'A map of dark sky observation sites',
    url: 'https://night-bridge.example/astronomy/dark-sky',
    memberships: ['science', 'travel'],
    favorite: true,
  },
  {
    id: 'interview-stories',
    title: '面接で使える STAR 法の組み立て方',
    url: 'https://career-desk.example/interviews/star',
    memberships: ['career', 'reading'],
    favorite: true,
  },
  {
    id: 'resume-numbers',
    title: 'Measurable outcomes for your résumé',
    url: 'https://career-desk.example/resume/outcomes',
    memberships: ['career'],
    favorite: false,
  },
  {
    id: 'interview-questions',
    title: 'Questions to ask a prospective employer',
    url: 'https://career-desk.example/interviews/questions',
    memberships: ['career'],
    favorite: true,
  },
  {
    id: 'closed-tabs',
    title: 'Restore',
    url: 'https://browser-handbook.example/tabs/reopen-closed',
    memberships: ['work', 'reading'],
    favorite: true,
  },
  {
    id: 'bookmark-import',
    title: 'Chrome と Firefox のブックマークを移行する',
    url: 'https://browser-handbook.example/bookmarks/import-export',
    memberships: ['work'],
    favorite: false,
  },
  {
    id: 'browser-shortcuts',
    title: 'Keyboard shortcuts',
    url: 'https://browser-handbook.example/shortcuts/tabs?fixture=synthetic#jump',
    memberships: ['work'],
    favorite: true,
  },
  {
    id: 'editor-shortcuts',
    title: 'Keyboard shortcuts',
    url: 'https://editor-handbook.example/shortcuts/selection',
    memberships: ['reading'],
    favorite: false,
  },
  {
    id: 'train-reservation',
    title: '夜行列車の寝台を予約する手順',
    url: 'https://trip-planner.example/train/sleeper-berths',
    memberships: ['travel'],
    favorite: true,
  },
  {
    id: 'travel-packing',
    title: 'Carry-on packing for a week away',
    url: 'https://trip-planner.example/packing/one-bag',
    memberships: ['travel', 'outdoors'],
    favorite: false,
  },
  {
    id: 'train-local',
    title: '各駅停車で巡る海沿いの町',
    url: 'https://trip-planner.example/train/coastal-route',
    memberships: ['travel', 'reading'],
    favorite: false,
  },
]

export const documents: readonly BenchmarkDocument[] = examples.map(
  (entry) => ({
    ...entry,
    domain: new URL(entry.url).hostname,
  }),
)

export const queries: readonly BenchmarkQuery[] = [
  {
    query: '以前見た、一番奥の子コンポーネントまで値を渡す記事',
    kind: 'ambiguous',
    relevant: ['react-context', 'react-zustand'],
  },
  {
    query: 'How can a small React app share state without prop drilling?',
    kind: 'ambiguous',
    relevant: ['react-context', 'react-zustand'],
    membership: 'work',
  },
  {
    query: 'React state',
    kind: 'ambiguous',
    relevant: ['react-zustand', 'react-context'],
  },
  {
    query: 'Which parts of the view should render on the server?',
    kind: 'ambiguous',
    relevant: ['react-server'],
  },
  {
    query: 'どんなときに内部実装よりもクリックを再現して確認する？',
    kind: 'ambiguous',
    relevant: ['react-testing'],
  },
  {
    query: '通信が途切れても書きかけのメモを保存したい',
    kind: 'ambiguous',
    relevant: ['offline-notes'],
    favoritesOnly: true,
  },
  {
    query: 'メモアプリ',
    kind: 'ambiguous',
    relevant: ['backup-restore', 'offline-notes'],
  },
  {
    query: 'オフラインで画面の画像やスクリプトをキャッシュしたい',
    kind: 'ambiguous',
    relevant: ['offline-assets', 'offline-notes'],
  },
  {
    query: '保存スペースの上限に達したときブラウザはどうする？',
    kind: 'ambiguous',
    relevant: ['quota'],
  },
  {
    query: 'Polite Japanese for talking to a client',
    kind: 'ambiguous',
    relevant: ['japanese-honorifics'],
  },
  {
    query: 'topic marker と subject marker のどちらを選ぶ？',
    kind: 'ambiguous',
    relevant: ['japanese-particles'],
  },
  {
    query: 'Practice telling a short English vowel from a longer one',
    kind: 'ambiguous',
    relevant: ['english-vowels'],
    membership: 'language',
  },
  {
    query: '忘れそうな頃に単語を出題してくれる勉強法',
    kind: 'ambiguous',
    relevant: ['vocabulary-cards'],
  },
  {
    query: 'Make a dim room feel brighter without overhead lamps',
    kind: 'ambiguous',
    relevant: ['apartment-light'],
  },
  {
    query: '集合住宅で机の振動や打鍵音が隣人に響かないようにしたい',
    kind: 'ambiguous',
    relevant: ['apartment-noise'],
  },
  {
    query: 'My indoor plant has soggy roots and needs a new pot',
    kind: 'ambiguous',
    relevant: ['plant-soil'],
  },
  {
    query: '雪の山で冷えないよう重ね着をするには',
    kind: 'ambiguous',
    relevant: ['hike-layers'],
    membership: 'outdoors',
    favoritesOnly: true,
  },
  {
    query: 'Breathable waterproof jacket for walking in bad weather',
    kind: 'ambiguous',
    relevant: ['hike-rain', 'hike-layers'],
    membership: 'outdoors',
  },
  {
    query: 'How do I find my way on a hike when my phone dies?',
    kind: 'ambiguous',
    relevant: ['hike-navigation'],
  },
  {
    query: '森の中を歩いて夕方までに帰れるルートを探す',
    kind: 'ambiguous',
    relevant: ['trail-report'],
    membership: 'travel',
  },
  {
    query: 'しばらく放置したサワードウの種を元気にしたい',
    kind: 'ambiguous',
    relevant: ['sourdough'],
  },
  {
    query: 'How to tell when dough is ready to bake by touching it',
    kind: 'ambiguous',
    relevant: ['bread-proving'],
  },
  {
    query: 'Make iced coffee overnight without boiling water',
    kind: 'ambiguous',
    relevant: ['cold-brew'],
    favoritesOnly: true,
  },
  {
    query: 'エスプレッソの抽出が速すぎるときの粉の粒度',
    kind: 'ambiguous',
    relevant: ['coffee-grind'],
  },
  {
    query: 'コーヒー',
    kind: 'ambiguous',
    relevant: ['cold-brew', 'coffee-storage', 'coffee-grind'],
  },
  {
    query: '月が三日月や満月に見える仕組み',
    kind: 'ambiguous',
    relevant: ['moon-phases'],
  },
  {
    query: 'dark sky',
    kind: 'ambiguous',
    relevant: ['light-pollution', 'meteor-showers'],
    membership: 'travel',
  },
  {
    query: 'Give a concrete example of resolving a problem in a job interview',
    kind: 'ambiguous',
    relevant: ['interview-stories'],
  },
  {
    query: '職務経歴書に数字を使って成果の大きさを示したい',
    kind: 'ambiguous',
    relevant: ['resume-numbers'],
  },
  {
    query: '面接',
    kind: 'ambiguous',
    relevant: ['interview-stories', 'interview-questions'],
  },
  {
    query: 'さっき間違えて閉じたブラウザのページを元に戻す',
    kind: 'ambiguous',
    relevant: ['closed-tabs'],
  },
  {
    query: 'Firefox へ引っ越すときお気に入りを移す',
    kind: 'ambiguous',
    relevant: ['bookmark-import'],
  },
  {
    query: 'Book a bed on an overnight railway trip',
    kind: 'ambiguous',
    relevant: ['train-reservation'],
  },
  {
    query: '飛行機に持ち込める荷物だけで一週間出かける',
    kind: 'ambiguous',
    relevant: ['travel-packing'],
  },
  {
    query: 'A practical guide to React Context',
    kind: 'exact',
    relevant: ['react-context'],
    expectedFirst: 'react-context',
  },
  {
    query: 'Zustand',
    kind: 'exact',
    relevant: ['react-zustand'],
    expectedFirst: 'react-zustand',
  },
  {
    query: '水出しコーヒーの基本',
    kind: 'exact',
    relevant: ['cold-brew'],
    expectedFirst: 'cold-brew',
  },
  {
    query: 'Restore',
    kind: 'exact',
    relevant: ['closed-tabs'],
    membership: 'reading',
    expectedFirst: 'closed-tabs',
  },
  {
    query: 'Keyboard shortcuts',
    kind: 'exact',
    relevant: ['editor-shortcuts'],
    membership: 'reading',
    expectedFirst: 'editor-shortcuts',
  },
  {
    query: 'Keyboard shortcuts',
    kind: 'exact',
    relevant: ['browser-shortcuts'],
    favoritesOnly: true,
    expectedFirst: 'browser-shortcuts',
  },
  {
    query:
      'https://browser-handbook.example/shortcuts/tabs?fixture=synthetic#jump',
    kind: 'exact',
    relevant: ['browser-shortcuts'],
    expectedFirst: 'browser-shortcuts',
  },
  {
    query: 'night-bridge.example',
    kind: 'exact',
    relevant: ['meteor-showers', 'light-pollution'],
    membership: 'travel',
  },
]
