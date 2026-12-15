import { beforeEach, describe, expect, it } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { settleCampFarkleMatch } from '@/engine/campActivities'
import { evaluatePanRound, summarizePanSession } from '@/engine/cookingDice'
import { parseCutsceneScriptLines } from '@/engine/cutsceneScript'
import { finalizeFreeCooking } from '@/engine/freeCooking'
import { ensureLifeSkills } from '@/engine/lifeSkills'
import { intimateReport } from '@/engine/sexRecord'
import { addItem, commitReport, newGame, newReportId } from '@/engine/state'
import { ensureRelationship } from '@/engine/social'
import { buildGalgameContext, extractGalgameReturnMeta } from '@/narrator/galgameContext'
import { useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'

describe('Galgame／夜話記憶與性行為回寫 + 骰子棋局與炒菜正文敘事整合', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })

  it('舊版設定沒有 routes.cutscene 時會自動繼承 routes.narration，不掉回來源 1', () => {
    localStorage.setItem('elondia.settings', JSON.stringify({
      sources: [
        { name: '來源 1', provider: 'anthropic', configs: {} },
        { name: '來源 2', provider: 'openai_compatible', configs: { openai_compatible: { apiKey: 'k2', model: 'm2', baseURL: 'https://example.com/v1' } } },
      ],
      routes: { narration: 1, judge: 1 },
    }))
    const settings = useSettings()
    expect(settings.sourceIndex('cutscene')).toBe(1)
    expect(settings.ready('cutscene')).toBe(true)
  })

  it('buildGalgameContext 完整注入 NPC 記憶、夜話重要事件與近期冒險日誌正文，並解析雙格式回寫標記', () => {
    const s = newGame({ name: '亞瑟', gender: 'male', classId: 'fighter' })
    const rel = ensureRelationship(s, { id: 'npc_leia', name: '蕾婭' })
    rel.affinity = 65
    rel.toPlayer = '曾於灰石堡地牢並肩逃生，對主角抱有複雜的信賴'
    s.campLog = [
      { id: 'c1', day: 2, kind: 'boss_victory', title: '擊潰地牢守衛', summary: '眾人聯手打倒強敵', priority: 8, consumed: false },
    ]
    const prevRep = commitReport(s, {
      schema_version: '0.1',
      report_id: newReportId(s),
      kind: 'combat',
      time: { start: { ...s.time }, end: { ...s.time } },
      location: { at: s.location, region: 'central', scene: '灰石堡地牢' },
      party: [],
      timeline: [],
      outcome: { result: 'success', summary: '擊敗地牢哥布林巡邏隊' },
      changes: {},
    })
    const narrations = {
      [prevRep.report_id]: { text: '火把在潮濕石壁上劇烈搖曳，蕾婭收劍入鞘，低聲說道：「總算把這群雜魚清乾淨了。」', status: 'done' },
    }

    const bundle = buildGalgameContext({
      state: s,
      participants: ['pc', 'npc_leia'],
      narrations,
      includeContinuity: true,
      continuityCount: 3,
      includeCampHistory: true,
      jsonMode: true,
      adult: true,
    })

    expect(bundle.userContextBlock).toContain('<protagonist>')
    expect(bundle.userContextBlock).toContain('<relationships>')
    expect(bundle.userContextBlock).toContain('蕾婭')
    expect(bundle.userContextBlock).toContain('<camp_important_events>')
    expect(bundle.userContextBlock).toContain('擊潰地牢守衛')
    expect(bundle.userContextBlock).toContain('<recent_story_continuity>')
    expect(bundle.userContextBlock).toContain('火把在潮濕石壁上劇烈搖曳')
    expect(bundle.systemAddendum).toContain('relationship_updates')
    expect(bundle.systemAddendum).toContain('intimate_scene')

    const meta = extractGalgameReturnMeta(
      '<think>內心思考未閉合前不應外洩</think>「今晚別走太遠。」\n<relationship_updates>[{"id":"npc_leia","to_player":"暗生情愫的戰友"}]</relationship_updates>\n<intimate_scene>亞瑟與蕾婭在營火旁相擁纏綿</intimate_scene>',
      { relationship_updates: [{ id: 'npc_rune', to_player: '患難與共的兄弟' }] },
    )
    expect(meta.text).toBe('「今晚別走太遠。」')
    expect(meta.updates).toHaveLength(2)
    expect(meta.intimate).toContain('亞瑟與蕾婭')
  })

  it('parseCutsceneScriptLines 容錯解析 1. / 1、/ 1| / JSON 陣列等多種模型輸出格式', () => {
    const dotted = parseCutsceneScriptLines('1. 火光映亮洞壁。\n2、魯恩壓低聲音。\n3) 蕾婭按住劍柄。', 3)
    expect(dotted).toEqual(['火光映亮洞壁。', '魯恩壓低聲音。', '蕾婭按住劍柄。'])
    const jsonArr = parseCutsceneScriptLines('["第一句台詞", "第二句台詞"]', 2)
    expect(jsonArr).toEqual(['第一句台詞', '第二句台詞'])
  })

  it('commitGalgameNarrative 將過場／夜話正文寫入冒險日誌、回寫 NPC 記憶提議並標記親密場景', () => {
    const game = useGame()
    game.start('亞瑟', 'human', 'fighter')
    const s = game.state!
    ensureRelationship(s, { id: 'npc_leia', name: '蕾婭' })

    const r1 = game.commitGalgameNarrative({
      sceneKey: 'test_leia_night',
      sceneTitle: '長休夜話・爐火私語',
      summary: '與蕾婭在爐火旁促膝長談',
      text: '蕾婭望著跳動的爐火，神色罕見地柔和下來。',
      kind: 'rest',
      participants: [{ id: 'npc_leia', name: '蕾婭' }],
      updates: [{ id: 'npc_leia', to_player: '卸下防備、願意敞開心扉的親密同伴' }],
    })
    expect(r1).toBeTruthy()
    expect(game.narrations[r1!.report_id]?.text).toContain('爐火')
    expect(s.suggestions?.some((u) => u.npc === 'npc_leia' && u.text.includes('敞開心扉'))).toBe(true)

    const r2 = game.commitGalgameNarrative({
      sceneKey: 'test_leia_night',
      sceneTitle: '長休夜話・爐火私語',
      summary: '與蕾婭在爐火旁共度親密一夜',
      text: '夜色漸深，兩人在暖毯間相擁親吻並發生了親密關係。',
      kind: 'rest',
      participants: [{ id: 'npc_leia', name: '蕾婭' }],
      intimate: '亞瑟與蕾婭在營地發生親密關係',
    })
    expect(r2!.report_id).toBe(r1!.report_id)
    expect(game.narrations[r1!.report_id]?.text).toContain('相擁親吻')
    expect(intimateReport(r2!)).toBe(true)
  })

  it('骰子棋局（Farkle）將雙方逐手擲骰、拿分組合、熱骰與爆骰完整寫入冒險日誌時間線', () => {
    const s = newGame({ name: '亞瑟', gender: 'male', classId: 'fighter' })
    const res = settleCampFarkleMatch(s, {
      opponentId: 'npc_rune',
      opponentName: '魯恩',
      outcome: 'win',
      playerScore: 2150,
      opponentScore: 1400,
      targetScore: 2000,
      stakeCc: 20,
      playerSpecialDice: ['幸運黃銅骰'],
      turns: [
        { round: 1, actor: 'player', actorName: '亞瑟', rolled: [1, 4, 4, 4, 2, 6], kind: 'pick', picked: [4, 4, 4], comboLabel: '三連 4 (+400)', gainedPoints: 400, turnPointsAfter: 400 },
        { round: 1, actor: 'player', actorName: '亞瑟', rolled: [1, 5, 1], kind: 'bank', picked: [1, 5, 1], comboLabel: '雙 1 (+200)＋單 5 (+50)', gainedPoints: 250, turnPointsAfter: 650, totalAfter: 650 },
        { round: 1, actor: 'npc', actorName: '魯恩', rolled: [2, 3, 4, 6, 2, 4], kind: 'bust', turnPointsAfter: 300, totalAfter: 0 },
      ],
    })
    expect(res.report).toBeTruthy()
    expect(s.reports.some((r) => r.report_id === res.report.report_id)).toBe(true)
    const actions = res.report.timeline.map((t) => t.action).join('\n')
    expect(actions).toContain('幸運黃銅骰')
    expect(actions).toContain('三連 4 (+400)')
    expect(actions).toContain('爆骰（Farkle）')
    expect(actions).toContain('落袋 +650')
  })

  it('平底鍋九骰炒菜將逐輪下鍋食材、風味骰、救火重投與是否糊鍋完整寫入冒險日誌時間線', () => {
    const s = newGame({ name: '亞瑟', gender: 'male', classId: 'fighter' })
    const cook = s.party[0]!
    addItem(s.inventory, '帶皮五花肉', 2)
    addItem(s.inventory, '粗海鹽', 2)
    const r1 = evaluatePanRound(1, [1, 1, 4], {
      ingredients: ['帶皮五花肉'],
      rerolls: [{ slot: 2, from: 6, to: 4 }],
    })
    const r3 = evaluatePanRound(3, [2, 4, 6], {
      ingredients: ['粗海鹽×2'],
    })
    const panSummary = summarizePanSession([r1, r3], cook, 1, { mainKindsCount: 1, seasoningCount: 2 })
    const res = finalizeFreeCooking(
      s,
      cook,
      [{ name: '帶皮五花肉', qty: 1 }],
      [{ name: '粗海鹽', qty: 2 }],
      { dc: 12, verdict: '香氣四溢', dishHint: '焦香五花肉', missingSeasoning: false, chaosStew: false, fromAi: false },
      { natural: 14, total: 18, dc: 12, degree: 'success', advantage: false, parts: [] },
      { name: '猛火鹽煎五花肉', desc: '外焦裡嫩', course: 'main', temp_hp: 6 },
      { panSummary },
    )
    const actions = res.report.timeline.map((t) => t.action).join('\n')
    expect(actions).toContain('第 1 輪下鍋主材')
    expect(actions).toContain('帶皮五花肉')
    expect(actions).toContain('廚藝救火重投')
    expect(actions).toContain('由 💀糊鍋 改投為 ✨鮮味')
    expect(actions).toContain('第 3 輪終段撒調料')
    expect(actions).toContain('蓋鍋蒸騰彙總')
    expect(actions).toContain('自由烹飪檢定')
  })

  it('buildGalgameContext 在 compactContinuity 與 includeLifeSkills:false 模式下大幅精簡前情與夜話事件長度', () => {
    const s = newGame({ name: '亞瑟', gender: 'male', classId: 'fighter' })
    ensureLifeSkills(s.party[0]!).skills.cooking.level = 3
    s.campLog = Array.from({ length: 6 }, (_, i) => ({
      id: `c_${i}`,
      day: i + 1,
      kind: 'boss_victory' as const,
      title: `事件${i + 1}`,
      summary: `這是第${i + 1}條非常詳細的事件回顧內容`.repeat(8),
      priority: 5,
      consumed: false,
    }))
    const longNarr = '這是一段很長的前情敘事正文。'.repeat(80)
    const r1 = commitReport(s, {
      schema_version: '0.1',
      report_id: newReportId(s),
      kind: 'combat',
      time: { start: { ...s.time }, end: { ...s.time } },
      location: { at: s.location, region: 'central', scene: '舊城區' },
      party: [],
      timeline: [],
      outcome: { result: 'success', summary: '擊敗第一波敵人' },
      changes: {},
    })
    const r2 = commitReport(s, {
      schema_version: '0.1',
      report_id: newReportId(s),
      kind: 'combat',
      time: { start: { ...s.time }, end: { ...s.time } },
      location: { at: s.location, region: 'central', scene: '鐘樓' },
      party: [],
      timeline: [],
      outcome: { result: 'success', summary: '擊敗第二波敵人' },
      changes: {},
    })
    const narrations = {
      [r1.report_id]: { text: '第一段長敘事。'.repeat(60), status: 'done' },
      [r2.report_id]: { text: longNarr, status: 'done' },
    }

    const full = buildGalgameContext({
      state: s,
      participants: ['pc'],
      narrations,
      includeContinuity: true,
      continuityCount: 3,
      includeCampHistory: true,
      includeLifeSkills: true,
    })
    const slim = buildGalgameContext({
      state: s,
      participants: ['pc'],
      narrations,
      includeContinuity: true,
      continuityCount: 1,
      compactContinuity: true,
      includeCampHistory: true,
      campHistoryLimit: 3,
      includeLifeSkills: false,
    })

    expect(slim.userContextBlock.length).toBeLessThan(full.userContextBlock.length)
    expect(slim.userContextBlock).not.toContain('更早事件節錄')
    expect(slim.userContextBlock).toContain('事件6')
    expect(slim.userContextBlock).toContain('事件4')
    expect(slim.userContextBlock).not.toContain('事件1')
    expect(slim.userContextBlock).not.toContain('生活技藝')
  })
})
