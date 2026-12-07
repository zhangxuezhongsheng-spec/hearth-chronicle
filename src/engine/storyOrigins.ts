// 過場動畫後的故事與模式選擇定義：
// 三條人工設計的長線劇情故事（新手冒險者／一無所有者／魔法學院學生）＋ 自由沙盒模式。

export type StoryOriginId = 'rookie_adventurer' | 'deprived' | 'arcane_student' | 'sandbox'

export interface StoryOriginDef {
  id: StoryOriginId
  kind: 'story' | 'sandbox'
  /** 頂部章節／類型眉標 */
  eyebrow: string
  /** 卡片主標題 */
  title: string
  /** 英文裝飾副標 */
  enTitle: string
  /** 一句話詩意副標 */
  tagline: string
  /** 故事／模式簡介 */
  summary: string
  /** 對應的高清像素角色精靈 ID */
  spriteId: string
  /** 卡片主題色調 */
  theme: 'amber' | 'crimson' | 'arcane' | 'emerald'
  /** 體驗關鍵標籤 */
  tags: readonly string[]
  /** 特色亮點（底部詳情列展示） */
  highlights: readonly string[]
  /** 難度／節奏提示 */
  paceLabel: string
  /** 尚未開放、暫時禁用的故事線（介面顯示「即將推出」並禁止選取啟程） */
  comingSoon?: boolean
  /** 進入建立角色時的預設引導建議（留給後續各長線故事持續擴展） */
  defaults?: {
    classId?: string
    birthplace?: string
    background?: string
  }
}

export const STORY_ORIGINS: readonly StoryOriginDef[] = [
  {
    id: 'rookie_adventurer',
    kind: 'story',
    eyebrow: '長線故事・其一',
    title: '新手冒險者',
    enTitle: 'THE ROOKIE ADVENTURER',
    tagline: '懷揣第一枚銅牌，在晨光城踏出成為傳奇的第一步',
    summary:
      '背上嶄新行囊與一紙公會推薦信，你以最經典的冒險者身分走進熱鬧的城邦——結識可靠同伴、接下委託、跨城遠行、直面高風險戰棋交鋒，循序熟悉整座大陸的脈動。',
    spriteId: 'hero',
    theme: 'amber',
    tags: ['新手引導', '公會委託', '夥伴同行'],
    highlights: [
      '循序體驗城邦探索、AI 自由判定、大世界趕路與小隊戰棋',
      '以經典王道冒險節奏結識核心夥伴並組建四人小隊',
      '起點物資與裝備齊全，適合初次踏入埃隆迪亞的旅人',
    ],
    paceLabel: '推薦初次遊玩・王道冒險',
    comingSoon: true,
    defaults: {
      classId: 'fighter',
      birthplace: 'dawnlight',
      background: '剛在冒險者公會領取銅牌的新人冒險者，懷著對廣闊大陸的憧憬踏上旅途。',
    },
  },
  {
    id: 'deprived',
    kind: 'story',
    eyebrow: '長線故事・其二',
    title: '一無所有者',
    enTitle: 'THE DEPRIVED',
    tagline: '身無長物，命如草芥，卻擁有一切可能',
    summary:
      '沒有出身、沒有盤纏，也沒有人記得你的名字。你將以最赤裸的底層身分墜入殘酷而真實的埃隆迪亞，從掙一口飯、活過第一夜開始，憑機智、斡旋與孤勇一步步改寫命運。',
    spriteId: 'commoner_m',
    theme: 'crimson',
    tags: ['底層求生', '高自由抉擇', '逆境崛起'],
    highlights: [
      '白手起家的極致沉浸開局，每一枚銅幣與每次檢定都至關重要',
      '深度展現自由輸入做法、AI 動態裁判與多分支命運走向',
      '從無名之輩掙扎崛起，親手走出屬於自己的長線史詩',
    ],
    paceLabel: '高張力沉浸・硬核求生',
    defaults: {
      classId: 'rogue',
      birthplace: 'dawnlight',
      background: '身無分文、來歷不明的無名漂泊者，除了活下去的執念之外一無所有。',
    },
  },
  {
    id: 'arcane_student',
    kind: 'story',
    eyebrow: '長線故事・其三',
    title: '魔法學院學生',
    enTitle: 'THE ARCANE SCHOLAR',
    tagline: '高塔星輝與象牙長廊之下，暗湧著無人敢言的秘術',
    summary:
      '以見習法師之身步入秘法學府，白天研習法術、周旋於導師與同窗派系之間，夜晚追查失控魔網與古老禁書的線索——知識是你的武器，也是最危險的誘惑。',
    spriteId: 'wizard_f',
    theme: 'arcane',
    tags: ['奧術解謎', '學院派系', '法術構築'],
    highlights: [
      '聚焦施法構築、知識檢定、調查推演與學院人際博弈',
      '在日常課業試煉與暗流湧動的秘術事件間自由周旋',
      '體驗高魔奇幻視角下的埃隆迪亞歷史與秘辛',
    ],
    paceLabel: '推理解謎・奧術奇譚',
    comingSoon: true,
    defaults: {
      classId: 'wizard',
      birthplace: 'soriel',
      background: '懷抱求知欲與秘密的魔法學院見習生，渴望在高塔與古籍中觸及奧術真理。',
    },
  },
] as const

export const SANDBOX_ORIGIN: StoryOriginDef = {
  id: 'sandbox',
  kind: 'sandbox',
  eyebrow: '自由模式',
  title: '自由沙盒模式',
  enTitle: 'OPEN SANDBOX',
  tagline: '不受既定主線束縛，隨心定義出身、規則與整片大陸的命運',
  summary:
    '直接進入完整角色建立與世界規則配置，自由挑選種族、職業、出身城邦、特質、難度與自訂世界模組，在開放式埃隆迪亞大陸完全按照自己的節奏譜寫冒險。',
  spriteId: 'ranger_f',
  theme: 'emerald',
  tags: ['完全自由', '完整自訂創角', '全大陸開放'],
  highlights: [
    '自由配置種族、職業、屬性、出生地、初始裝備與各項規則難度',
    '無固定主線牽制，隨時探索全大陸城邦、地下城與動態事件',
    '完整支援角色預設存取與自訂世界書／模組內容',
  ],
  paceLabel: '高自由度・開放世界',
}

export const ALL_ORIGINS: readonly StoryOriginDef[] = [...STORY_ORIGINS, SANDBOX_ORIGIN]

export function storyOriginById(id: StoryOriginId | string | undefined | null): StoryOriginDef {
  return ALL_ORIGINS.find((o) => o.id === id) ?? SANDBOX_ORIGIN
}
