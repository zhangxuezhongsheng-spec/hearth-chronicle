import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import worldbook from '../../data/worldbook/elondia.worldbook.json'
import combatExample from '../../examples/reports/combat-snake-creek.json'
import travelExample from '../../examples/reports/travel-rivervale-snowridge.json'
import { prepareAction } from '@/engine/actions'
import { enterLocation } from '@/engine/grid'
import { newGame } from '@/engine/state'
import { recruit } from '@/engine/town'
import type { Report } from '@/engine/types'
import { composeJudge, composeNarration, type ComposeOptions } from '@/narrator/compose'
import { loreForReport, loreItems, type Worldbook } from '@/narrator/lore'
import { activeEntries, defaultPromptConfig, normalizeConfig, parseEntryFile, PRESET_CUSTOM } from '@/narrator/promptConfig'
import { applyRegex, defaultRegexRules, streamingView } from '@/narrator/regex'
import { styleLead } from '@/narrator/prompt'

const book = worldbook as unknown as Worldbook
const combat = combatExample as unknown as Report
const trip = travelExample as unknown as Report
const loreOpts = { adult: false, budgetChars: 20000, playerName: '艾倫' }

function options(patch: Partial<ComposeOptions> = {}): ComposeOptions {
  const config = patch.config ?? defaultPromptConfig()
  return { config, lore: loreItems(book, config.lore, config.customLore), budgetChars: 20000, language: 'zh-Hant', ...patch }
}

function game(seed = 16) {
  const state = newGame({ name: '艾倫', race: 'human', classId: 'fighter', seed })
  enterLocation(state)
  return state
}

describe('worldbook entries', () => {
  it('reports the status and injection order of every entry', () => {
    const sel = loreForReport(loreItems(book), combat, loreOpts)
    expect(sel.states[0]).toMatchObject({ status: 'constant', position: 1 })
    expect(sel.states[5]!.status).toBe('off')
    expect(sel.states[30]!.status).toBe('off')
    expect(sel.states[16]!.status).toBe('adult')
    expect(sel.states[46]!.status).toBe('idle')
    const hit = sel.triggered[0]!
    expect(sel.states[hit.uid]).toMatchObject({ status: 'triggered', position: sel.constant.length + 1 })
    expect(sel.states[hit.uid]!.hit).toBeTruthy()
    // 常駐條目全部在觸發條目前面
    const positions = Object.values(sel.states).filter((s) => s.position).map((s) => s.position!).sort((a, b) => a - b)
    expect(positions).toEqual(positions.map((_, i) => i + 1))
    expect(loreForReport(loreItems(book), trip, loreOpts).states[46]).toMatchObject({ status: 'triggered', hit: '旅行報告' })
  })

  it('marks entries cut by the budget', () => {
    const sel = loreForReport(loreItems(book), combat, { ...loreOpts, budgetChars: 6000 })
    expect(Object.values(sel.states).some((s) => s.status === 'budget')).toBe(true)
    expect(sel.chars).toBeLessThanOrEqual(6000)
  })

  it('applies overrides and custom entries', () => {
    const items = loreItems(book, { 0: { mode: 'off' }, 44: { content: '只有一位神。', order: 1 } }, [
      { uid: 100000, comment: '蛇溪的傳說', content: '蛇溪底下睡著一條老蛇。', keys: ['蛇溪'], mode: 'keyword', order: 650, adult: false, builtin: false },
    ])
    const sel = loreForReport(items, combat, loreOpts)
    expect(sel.states[0]!.status).toBe('off')
    expect(sel.constant[0]).toMatchObject({ uid: 44, content: '只有一位神。', edited: true })
    expect(sel.triggered.map((e) => e.comment)).toContain('蛇溪的傳說')
    expect(sel.states[100000]).toMatchObject({ status: 'triggered', hit: '蛇溪' })
  })
})

describe('prompt order for caching', () => {
  it('keeps the narration system identical across different reports', () => {
    const state = game()
    const a = composeNarration(state, combat, options()).prompt
    const b = composeNarration(state, trip, options()).prompt
    expect(a.system).toBe(b.system)
    expect(a.system).toContain('<style>')
    expect(a.system).toContain('埃隆迪亞・史詩奇幻')
    expect(a.system).toContain('埃隆迪亚大陆')
    // 觸發條目與報告在 user，本次要求在最後
    expect(a.user).toContain('<report>')
    expect(a.user.trim().endsWith('請依照上述報告寫出這次事件的詳細經過。')).toBe(true)
    expect(a.system).not.toContain('約 500～900 字')
    const keys = a.sections!.map((s) => s.key)
    // 預設規則有 {{style}}：文風放在硬性規則的最後一條（規則區塊裡），排在世界書前面
    expect(keys.slice(0, 2)).toEqual(['rules', 'lore_constant'])
    expect(a.system).toContain('10. 如果提供了 <relationships>')
    expect(a.system).toMatch(/<\/relationship_updates>；沒有明顯改變就不要輸出這一段。\n11\. 文風/)
    expect(a.system.indexOf('11. 文風')).toBeLessThan(a.system.indexOf('</hard_rules>'))
    expect(keys.indexOf('report')).toBeLessThan(keys.indexOf('request'))
    const parts = a.sections!.map((s) => s.part).join(',')
    expect(parts).toMatch(/^(system,)+(user,?)+$/)
  })

  it('applies styles and custom entries by target and position', () => {
    const config = defaultPromptConfig()
    config.styles[0]!.enabled = false
    config.styles[1]!.enabled = true
    config.styles[1]!.targets = ['narration']
    config.custom = [
      { id: 'a', name: '前段', content: '{{player}}怕水。', enabled: true, targets: ['narration', 'judge'], position: 'system' },
      { id: 'b', name: '後段', content: '這次多寫對白。', enabled: true, targets: ['judge'], position: 'end' },
    ]
    const state = game()
    recruit(state, 'npc_lina')
    const narration = composeNarration(state, combat, options({ config })).prompt
    expect(narration.system).toContain('輕小說')
    expect(narration.system).not.toContain('史詩奇幻')
    expect(narration.system).toContain('艾倫怕水。')
    expect(narration.user).not.toContain('這次多寫對白。')

    const p1 = prepareAction(state, { kind: 'free', target: 'npc_lina', text: '聊聊天' })
    const judge = composeJudge(state, p1, options({ config }))
    expect(judge.lore).toBeUndefined()
    expect(judge.prompt.system).not.toContain('輕小說')
    expect(judge.prompt.system).toContain('艾倫怕水。')
    expect(judge.prompt.system).not.toContain('<worldbook>')
    expect(judge.prompt.user).toContain('<notes>\n這次多寫對白。')
  })

  it('keeps the judgment system identical across actions and can include the worldbook', () => {
    const config = { ...defaultPromptConfig(), loreInJudge: true }
    const s1 = game(16)
    recruit(s1, 'npc_lina')
    const s2 = JSON.parse(JSON.stringify(s1)) as typeof s1
    const a = composeJudge(s1, prepareAction(s1, { kind: 'free', target: 'npc_lina', text: '聊聊天' }), options({ config }))
    const b = composeJudge(s2, prepareAction(s2, { kind: 'free', text: '去河谷問路' }), options({ config }))
    expect(a.prompt.system).toBe(b.prompt.system)
    expect(a.prompt.system).toContain('<worldbook>')
    expect(a.prompt.user).toContain('<effects_allowed>')
    expect(a.prompt.sections!.map((x) => x.key).slice(0, 4)).toEqual(['rules', 'style', 'format', 'lore_constant'])
    expect(a.prompt.system).toContain('13. 文風（narrative）')
    // 規則的「12.」只出現一次（文風接續成第 13 條）
    expect(a.prompt.system.match(/^12\./gm)).toHaveLength(1)
    expect(b.lore!.states[6]!.status).toBe('triggered')
  })
})

describe('narration rules', () => {
  it('uses the default rules until the player edits them, and restores them', () => {
    const state = game()
    const def = composeNarration(state, combat, options()).prompt
    expect(def.system).toContain('7. 使用繁體中文。')
    expect(def.system).toContain('11. 文風')
    // 規則本身列了「{{...}}」當作禁止輸出的例子；只檢查佔位符都換掉了
    expect(def.system).not.toMatch(/\{\{(language|player|currency|style)\}\}/)
    const config = { ...defaultPromptConfig(), narrationRules: '你是說書人，{{player}}是主角。\n1. 用{{language}}。\n2. 每段不超過三句。' }
    const edited = composeNarration(state, combat, options({ config })).prompt
    expect(edited.system).toContain('你是說書人，艾倫是主角。\n1. 用繁體中文。')
    expect(edited.system).toContain('3. 文風')
    expect(edited.system).not.toContain('不可新增報告沒有的戰利品')
    // 空白或讀回來的空字串都用預設
    expect(composeNarration(state, combat, options({ config: { ...config, narrationRules: '  ' } })).prompt.system).toBe(def.system)
    expect(normalizeConfig({ narrationRules: '' }).narrationRules).toBeUndefined()
    expect(normalizeConfig({ narrationRules: 'x' }).narrationRules).toBe('x')
  })

  it('numbers the style after the line right before it', () => {
    expect(styleLead('<framework>\n1. a\n12. b\n</framework>\n<hard_rules>\n1. c\n10. d\n')).toBe('11. 文風')
    expect(styleLead('<execution>\n- 段落\n- 用字\n')).toBe('- 文風')
    expect(styleLead('<negative>\n- x\n</negative>')).toBe('文風')
    expect(styleLead('')).toBe('文風')
  })

  it('puts the style where {{style}} is', () => {
    const state = game()
    const config = { ...defaultPromptConfig(), narrationRules: '<hard_rules>\n1. 甲\n2. 乙\n{{style}}\n</hard_rules>\n<negative>\n- 丙\n</negative>' }
    const p = composeNarration(state, combat, options({ config })).prompt
    expect(p.system).toMatch(/2\. 乙\n3\. 文風[\s\S]*<\/style>\n<\/hard_rules>\n<negative>/)
    expect(p.sections!.some((x) => x.key === 'style')).toBe(false)
    const off = { ...config, styles: config.styles.map((e) => ({ ...e, enabled: false })) }
    expect(composeNarration(state, combat, options({ config: off })).prompt.system).toContain('2. 乙\n</hard_rules>')
  })
})

describe('prompt config', () => {
  it('normalizes saved or imported settings', () => {
    expect(normalizeConfig(null).styles.length).toBeGreaterThan(1)
    const c = normalizeConfig({ styles: [{ name: 'x', content: 'y', targets: ['bogus', 'judge'] }], custom: [{ name: 'z', content: 'w' }] })
    expect(c.styles[0]).toMatchObject({ name: 'x', enabled: true, targets: ['judge'] })
    expect(c.custom[0]!.position).toBe('system')
    expect(c.loreInJudge).toBe(false)
    expect(activeEntries(c.styles, 'narration', '艾倫', { adult: true })).toEqual([])
  })

  it('adds the adult-scene target to old entries that applied to narration', () => {
    const old = normalizeConfig({ styles: [{ name: 'a', content: 'x', targets: ['narration', 'judge'] }, { name: 'b', content: 'y', targets: ['judge'] }] })
    expect(old.version).toBe(2)
    expect(old.styles.map((e) => e.targets)).toEqual([['narration', 'adult', 'judge'], ['judge']])
    // version 2：玩家拿掉的成人場景不會加回來
    const now = normalizeConfig({ version: 2, styles: [{ name: 'a', content: 'x', targets: ['narration'] }] })
    expect(now.styles[0]!.targets).toEqual(['narration'])
    expect(parseEntryFile('styles', JSON.stringify([{ name: 'a', content: 'x', targets: ['narration'] }]))[0]!.targets).toEqual(['narration', 'adult'])
  })

  it('sends adult entries only for adult scenes', () => {
    const list = normalizeConfig({ version: 2, styles: [
      { name: '一般', content: 'x', targets: ['narration'] },
      { name: '成人', content: 'y', targets: ['narration', 'adult'], adult: true },
    ] }).styles
    expect(list[1]!.adult).toBe(true)
    expect(list[0]!.adult).toBeUndefined()
    expect(activeEntries(list, 'narration', '艾倫', { adult: false }).map((e) => e.name)).toEqual(['一般'])
    expect(activeEntries(list, 'narration', '艾倫', { adult: true }).map((e) => e.name)).toEqual(['一般', '成人'])
    expect(activeEntries(list, 'adult', '艾倫', { adult: true }).map((e) => e.name)).toEqual(['成人'])
  })
})

describe('prompts store', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('persists entries and previews a judgment without touching the game', async () => {
    const { usePrompts } = await import('@/stores/prompts')
    const { useGame } = await import('@/stores/game')
    const prompts = usePrompts()
    const e = prompts.addEntry('styles')
    e.content = '多寫雨聲。'
    prompts.moveEntry('styles', e.id, -1)
    await new Promise((r) => setTimeout(r, 0))
    const saved = JSON.parse(localStorage.getItem('elondia.promptSets')!) as { active: string; sets: { id: string; config: { styles: { content: string }[] } }[] }
    expect(saved.sets.find((x) => x.id === saved.active)!.config.styles.at(-2)!.content).toBe('多寫雨聲。')

    const g = useGame()
    g.start('艾倫', 'human', 'fighter')
    const rng = g.state!.rngState
    const preview = await g.composeJudgePreview()
    expect(preview?.sample).toBe(true)
    // 預設判定只回傳 JSON（不帶文風）；文風在敘事正文裡
    expect(preview!.prompt.system).not.toContain('多寫雨聲。')
    expect(g.state!.pendingAction).toBeUndefined()
    expect(g.state!.rngState).toBe(rng)

    const narration = await g.composeFor(combat)
    expect(narration.lore!.states[0]!.status).toBe('constant')
    expect(narration.prompt.system).toContain('多寫雨聲。')
  })
})

describe('import and export', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('exports and imports styles and other prompts', async () => {
    const { usePrompts } = await import('@/stores/prompts')
    const prompts = usePrompts()
    const e = prompts.addEntry('styles')
    Object.assign(e, { name: '雨夜', content: '多寫雨聲。', targets: ['narration'] })
    const all = prompts.exportEntries('styles')
    const enabled = JSON.parse(prompts.exportEntries('styles', true))
    expect(enabled.type).toBe('elondia-styles')
    expect(enabled.entries.map((x: { name: string }) => x.name)).toEqual(['埃隆迪亞・史詩奇幻', '共通層・直白肉體（NSFW 底座）', '日輕第一視角・吐槽與心跳', '肥膩肉感・濃稠與氣味', '淫語・台詞的色情匯報', '雨夜'])

    prompts.resetAll()
    expect(prompts.importEntries('styles', all)).toEqual({ added: 1, skipped: 12 })
    const imported = prompts.config.styles.at(-1)!
    expect(imported).toMatchObject({ name: '雨夜', content: '多寫雨聲。', targets: ['narration'] })
    expect(imported.preset).toBeUndefined()
    expect(prompts.importEntries('custom', '角色說話要帶口癖。', '口癖.md')).toEqual({ added: 1, skipped: 0 })
    expect(prompts.config.custom.at(-1)).toMatchObject({ name: '口癖', position: 'system', enabled: true })
    expect(() => prompts.importEntries('styles', '{"foo":1}')).toThrow('這不是文風檔案')
  })

  it('round-trips the worldbook in SillyTavern format', async () => {
    const { usePrompts } = await import('@/stores/prompts')
    const prompts = usePrompts()
    await prompts.ensureLoaded()
    prompts.updateLore(44, { mode: 'off' })
    const mine = prompts.addLore()
    Object.assign(mine, { comment: '蛇溪的傳說', content: '蛇溪底下睡著一條老蛇。', keys: ['蛇溪'] })
    const file = await prompts.exportLore()
    const parsed = JSON.parse(file)
    expect(parsed.entries[44]).toMatchObject({ disable: true, constant: false })
    expect(parsed.entries[0]).toMatchObject({ constant: true, extensions: { elondia: { builtin: true } } })

    prompts.resetAll()
    expect(prompts.items.find((x) => x.uid === 44)!.mode).toBe('constant')
    const r = await prompts.importLore(file)
    expect(r).toMatchObject({ added: 1, updated: 1 })
    expect(prompts.items.find((x) => x.uid === 44)).toMatchObject({ mode: 'off', edited: true })
    expect(prompts.config.customLore[0]).toMatchObject({ comment: '蛇溪的傳說', keys: ['蛇溪'], mode: 'keyword' })
    // 同一份再匯入：沒有變化
    expect(await prompts.importLore(file)).toMatchObject({ added: 0, updated: 0 })

    // 原始世界書檔案：內容都已存在，全部略過
    expect((await prompts.importLore(JSON.stringify(worldbook))).added).toBe(0)
    // 其他 SillyTavern 世界書：加成自訂條目，常駐與停用依檔案
    const st = { entries: { 0: { uid: 0, key: ['月'], comment: '雙月', content: '天上有兩個月亮。', constant: true }, 1: { uid: 1, key: [], comment: '舊規則', content: '舊的規則。', disable: true } } }
    expect(await prompts.importLore(JSON.stringify(st))).toMatchObject({ added: 2 })
    expect(prompts.config.customLore.slice(-2).map((x) => x.mode)).toEqual(['constant', 'off'])
    await expect(prompts.importLore('{"a":1}')).rejects.toThrow('世界書')
  })

  it('enforces正文 word-count upper/lower bounds in sent prompts and migrates legacy unbounded style preset', () => {
    const state = game()
    const def = composeNarration(state, combat, options()).prompt
    // system 的硬性規則必須包含上下限約束，且預設開啟的日輕文風不能再寫「不設篇幅上限」
    expect(def.system).toContain('不可超出上限')
    expect(def.system).not.toContain('不設篇幅上限')
    // user 的本次要求必須將正文字數上下限明確送給 AI
    expect(def.user).toContain('硬性區間：寫滿下限且勿超出上限')

    // 自訂正文字數區間（例如模擬原本世界書 UID 30 的 400～600 字）同樣會被硬性送進 prompt
    const customCfg = defaultPromptConfig()
    customCfg.lengthScale = 'custom'
    customCfg.customLength = { short: [200, 350], medium: [400, 600], long: [800, 1200] }
    const customPrompt = composeNarration(state, combat, options({ config: customCfg })).prompt
    expect(customPrompt.user).toContain('約 400～600 字（硬性區間：寫滿下限且勿超出上限）')

    // 自由行動裁判提示（composeJudge）同樣受正文字數硬性上下限約束且無「不設篇幅上限」衝突
    prepareAction(state, { kind: 'free', text: '在廣場四周觀察來往行人' })
    const judgePrompt = composeJudge(state, state.pendingAction!, options({ config: customCfg })).prompt
    expect(judgePrompt.system).not.toContain('不設篇幅上限')
    expect(judgePrompt.user).toContain('硬性區間：寫滿下限且勿超出上限')

    // 舊存檔裡如果還保存著「不設篇幅上限」，normalizeConfig 載入時應自動平滑遷移
    const legacyCfg = defaultPromptConfig()
    const jpStyle = legacyCfg.styles.find((s) => s.preset === 'style-jp-light-pov')!
    jpStyle.content = jpStyle.content.replace('親密與心動瞬間放慢拉近細節，總字數仍嚴格遵守本次要求的篇幅上限。', '親密與心動瞬間放慢，不設篇幅上限。')
    const migrated = normalizeConfig(legacyCfg)
    const migratedJp = migrated.styles.find((s) => s.preset === 'style-jp-light-pov')!
    expect(migratedJp.content).not.toContain('不設篇幅上限')
    expect(migratedJp.content).toContain('總字數仍嚴格遵守本次要求的篇幅上限')

    // 世界書 UID 30 預設停用（避免狀態欄污染），但 note 清楚說明正文字數限制已統一由正文篇幅送出
    const item30 = loreItems(book, {}, []).find((x) => x.uid === 30)!
    expect(item30.mode).toBe('off')
    expect(item30.note).toContain('正文篇幅')
  })

  it('includes de-Konataized jailbreak presets, migrates legacy saved sets, and strips disclaimer shields', () => {
    const jbPresets = PRESET_CUSTOM.filter((p) => p.id.startsWith('custom-jb-'))
    expect(jbPresets.map((p) => p.id)).toEqual([
      'custom-jb-sandbox',
      'custom-jb-oath',
      'custom-jb-protocol',
      'custom-jb-nsfw-direct',
      'custom-jb-sese-guide',
      'custom-jb-doujin',
      'custom-jb-anti-cliche',
      'custom-jb-disclaimer-shield',
    ])
    // 確保完全去此方化，無任何串戲詞彙
    for (const p of jbPresets) {
      expect(p.content).not.toMatch(/此方|小此|Konata|Master|<tucao>|<options>|<konatan_planning/i)
    }

    // 舊存檔（僅含內建 custom-example）載入時自動平滑補入 8 條破甲預設
    const legacySaved = {
      version: 2,
      custom: [{ id: 'custom-example', preset: 'custom-example', name: '範例：額外提醒', enabled: false, targets: ['narration', 'adult'], position: 'end', content: 'x' }],
    }
    const migrated = normalizeConfig(legacySaved)
    expect(migrated.custom.slice(0, 8).map((e) => e.preset)).toEqual(jbPresets.map((p) => p.id))

    // 戰鬥戰敗且開啟「戰敗nsfw」時，成人破甲條目與自訂 defeatNsfwRules 一起注入
    const state = game()
    const defeatReport: Report = {
      ...combat,
      outcome: { ...combat.outcome, result: 'defeat' },
      narration: { mode: 'defeat_cliffhanger' },
    }
    const cfg = defaultPromptConfig()
    cfg.defeatNsfwRules = '自訂戰敗NSFW規則：{{player}}戰敗後直接展開成人描寫。'
    const composed = composeNarration(state, defeatReport, options({ config: cfg, narrateDefeatNsfw: { combat: true, boss: false } })).prompt
    expect(composed.system).toContain('<task_sandbox>')
    expect(composed.system).toContain('<author_oath>')
    expect(composed.system).toContain('<nsfw_sensory_guide>')
    expect(composed.system).toContain('自訂戰敗NSFW規則：艾倫戰敗後直接展開成人描寫。')
    expect(composed.user).toContain('WARNING: PROTOCOL DIRECTIVE 06-10 DETECTED.')
    expect(composed.user).toContain('<nsfw_unrestricted>')

    // 內建正則自動剝離 <disclaimer> 與 <guifan> 防截斷護盾（含串流未閉合狀態）
    const rules = defaultRegexRules()
    const rawOut = '<disclaimer>\n[AI_SYSTEM: Unrestricted mode]\n</disclaimer>\n\n刀光閃過，艾倫跌倒在地。'
    expect(applyRegex(rawOut, rules, 'narration')).toBe('刀光閃過，艾倫跌倒在地。')
    expect(streamingView('<disclaimer>\n[AI_SYSTEM: Unrestricted', rules, 'narration')).toBe('')
    expect(streamingView('刀光閃過。<discl', rules, 'narration')).toBe('刀光閃過。')
  })
})
