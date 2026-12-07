import { describe, expect, it } from 'vitest'
import { prepareAction, resolveAction } from '@/engine/actions'
import { finishCombat } from '@/engine/combat'
import { itemDef, stories } from '@/engine/data'
import { createQuestChainTestSave } from '@/engine/demoSave'
import { answerDungeonEvent } from '@/engine/dungeonEvents'
import { blockKeys, enterLocation, getArea, placeAt } from '@/engine/grid'
import {
  buildFallbackQuestChain, buildPresetChainRewards, evaluateChainTier, extractJsonObject, offerQuestChain, sanitizeDynamicQuestChain,
} from '@/engine/questChain'
import { currentStamina } from '@/engine/stamina'
import { newGame } from '@/engine/state'
import { activeNodes, nodeRef, playNode, registerAndStartDynamicStory, setupStoryCheck, storyDef } from '@/engine/story'
import { setFlag } from '@/engine/storyFlags'
import { buildQuestChainPrompt } from '@/narrator/questChainPrompt'

describe('動態 AI 任務鏈引擎（questChain）', () => {
  it('預設三檔報酬表：金 > 銀 > 銅，環數愈長報酬愈高，且所有預設禮包物品皆合法', () => {
    const g3 = buildPresetChainRewards('E', 3, 'combat', 'gold')
    const s3 = buildPresetChainRewards('E', 3, 'combat', 'silver')
    const b3 = buildPresetChainRewards('E', 3, 'combat', 'bronze')
    const g5 = buildPresetChainRewards('E', 5, 'combat', 'gold')

    expect(g3.money).toBeGreaterThan(s3.money)
    expect(s3.money).toBeGreaterThan(b3.money)
    expect(g3.xp).toBeGreaterThan(s3.xp)
    expect(g5.money).toBeGreaterThan(g3.money)

    for (const theme of ['combat', 'mystery', 'diplomacy', 'treasure'] as const) {
      for (const tier of ['gold', 'silver', 'bronze'] as const) {
        const bundle = buildPresetChainRewards('C', 4, theme, tier)
        for (const it of bundle.items) {
          expect(itemDef(it.name), `${theme}/${tier} 物品 ${it.name} 應存在`).toBeDefined()
        }
      }
    }
  })

  it('清洗外部 AI 回傳的 JSON：支援雙屬性檢定、選項開戰、失敗翻臉開戰與非法值防呆，且單存檔隔離', () => {
    const state = newGame({ name: '測試者', race: 'human', classId: 'fighter', seed: 101 })
    const beforeGlobalCount = stories.length
    const offer = offerQuestChain(state, {
      source: 'dungeon',
      title: '鐵籠裡的少女',
      summary: '救下瑟瑟發抖的少女並拿到灰鴉銅牌。',
      location: 'dawnlight',
      area: 'dawnlight/gate',
    })!

    const rawAiReply = `\`\`\`json
    {
      "chain_of_thought": "先用說服或威嚇開場，第二環進戰典，第三環結算。",
      "title": "灰鴉追影",
      "summary": "追查灰鴉團夥的 3 環冒險。",
      "theme": "diplomacy",
      "nodes": [
        {
          "title": "暗巷盤問",
          "kind": "choice",
          "at": { "where": "cell", "location": "dawnlight", "cell": "not_a_real_cell" },
          "text": "攔住可疑的線人。",
          "options": [
            { "label": "曉之以理", "check": { "attrs": ["cha", "int"], "dc": 99 }, "success_text": "說服成功", "fail_text": "對方拒絕" },
            { "label": "直接拔劍", "type": "combat", "enemies": [["fake_boss_xyz", 2]], "success_text": "戰勝逼供" }
          ]
        },
        {
          "title": "據點突襲",
          "kind": "combat",
          "at": { "where": "outskirts", "location": "dawnlight" },
          "text": "突入據點。",
          "enemies": [["bandit", 2]]
        },
        {
          "title": "回城交差",
          "kind": "story",
          "at": { "where": "settlement", "location": "dawnlight" },
          "text": "順利結案。"
        }
      ]
    }
    \`\`\``

    const parsed = extractJsonObject(rawAiReply)
    const def = sanitizeDynamicQuestChain(state, parsed, offer, 'ai')

    expect(def.nodes).toHaveLength(3)
    expect(def.dynamic.maxFailures).toBe(2) // 3 環容錯 2 次
    expect(def.dynamic.debugCot).toBeUndefined() // 正常遊玩絕不開思維鏈顯示
    expect(def.nodes[0]!.options![0]!.check?.attrs).toEqual(['cha', 'int'])
    expect(def.nodes[0]!.options![0]!.check?.dc).toBeLessThanOrEqual(20) // DC 被安全鉗制
    expect(def.nodes[0]!.options![1]!.combat?.enemies?.[0]?.[0]).toBeTruthy()
    expect(def.nodes[0]!.options![1]!.combat?.enemies?.[0]?.[0]).not.toBe('fake_boss_xyz') // 非法怪物已自動替換

    registerAndStartDynamicStory(state, def)
    expect(stories.length).toBe(beforeGlobalCount) // 不污染全域 stories
    expect(storyDef(def.id, state)?.title).toBe('灰鴉追影')
    expect(storyDef(def.id)).toBeUndefined() // 其他存檔看不到
  })

  it('多次檢定失敗導致任務鏈直接失敗並承擔聲望／體力代價；完美通過獲得金檔報酬', () => {
    // 1) 多次失敗崩盤路徑（3 環上限 2 次失敗）
    const failState = createQuestChainTestSave()
    delete failState.dungeonEvent
    failState.location = 'dawnlight'
    enterLocation(failState)
    const offer1 = offerQuestChain(failState, {
      source: 'town',
      title: '失竊的貨單',
      summary: '酒館裡傳出失竊事件。',
      location: 'dawnlight',
      area: failState.position?.area ?? 'dawnlight/gate',
    })!
    const raw3 = {
      chain_of_thought: '三環檢定測試',
      title: '三環壓力測試',
      summary: '測試多次失敗崩盤。',
      theme: 'mystery',
      nodes: [
        {
          title: '第一環',
          kind: 'choice',
          at: { where: 'settlement', location: 'dawnlight' },
          text: '第一步',
          options: [{ label: '魅力+智力說服', check: { attrs: ['cha', 'int'], dc: 12 }, success_text: '過關', fail_text: '失手一次' }],
        },
        {
          title: '第二環',
          kind: 'choice',
          at: { where: 'settlement', location: 'dawnlight' },
          text: '第二步',
          options: [{ label: '力量壓制', check: { attr: 'str', dc: 12 }, success_text: '過關', fail_text: '再次失手' }],
        },
        {
          title: '終局',
          kind: 'story',
          at: { where: 'settlement', location: 'dawnlight' },
          text: '收尾',
        },
      ],
    }
    const defFail = sanitizeDynamicQuestChain(failState, raw3, offer1, 'ai')
    registerAndStartDynamicStory(failState, defFail)
    const moneyBeforeFail = failState.money_cc
    const staminaBeforeFail = currentStamina(failState.party[0]!)

    // 確認雙屬性檢定拆解生效（設 cha 18 (+4), int 10 (+0) → 平均 +2，相對 cha +4 差值 -2）
    failState.party[0]!.attrs.cha = 18
    failState.party[0]!.attrs.int = 10
    const setup1 = setupStoryCheck(failState, `${nodeRef(defFail.id, 'n1')}:0`)
    expect(setup1.situational.some((p) => p.label.includes('複合平均') && p.value === -2)).toBe(true)

    // 連續 2 次檢定失敗
    prepareAction(failState, { kind: 'story', target: `${nodeRef(defFail.id, 'n1')}:0`, text: '' })
    resolveAction(failState, { attr: 'cha', dc: 12, degree: 'fail', effects: [], relationship_updates: [] })
    expect(failState.stories![defFail.id]!.status).toBe('active')
    expect(failState.stories![defFail.id]!.chainStats?.checksFailed).toBe(1)

    prepareAction(failState, { kind: 'story', target: `${nodeRef(defFail.id, 'n2')}:0`, text: '' })
    resolveAction(failState, { attr: 'str', dc: 12, degree: 'fail', effects: [], relationship_updates: [] })
    expect(failState.stories![defFail.id]!.status).toBe('failed')
    expect(failState.stories![defFail.id]!.chainStats?.tier).toBe('failed')
    expect(failState.money_cc).toBe(moneyBeforeFail) // 失敗無完成獎金
    expect(currentStamina(failState.party[0]!)).toBeLessThan(staminaBeforeFail) // 承受體力代價

    // 2) 零失誤完美通關 → 獲得金檔預設報酬
    const winState = createQuestChainTestSave()
    delete winState.dungeonEvent
    winState.location = 'dawnlight'
    enterLocation(winState)
    const offer2 = offerQuestChain(winState, {
      source: 'town',
      title: '失竊的貨單',
      summary: '酒館裡傳出失竊事件。',
      location: 'dawnlight',
      area: winState.position?.area ?? 'dawnlight/gate',
    })!
    const defWin = sanitizeDynamicQuestChain(winState, raw3, offer2, 'ai')
    registerAndStartDynamicStory(winState, defWin)
    const moneyBeforeWin = winState.money_cc

    prepareAction(winState, { kind: 'story', target: `${nodeRef(defWin.id, 'n1')}:0`, text: '' })
    resolveAction(winState, { attr: 'cha', dc: 12, degree: 'success', effects: [], relationship_updates: [] })
    prepareAction(winState, { kind: 'story', target: `${nodeRef(defWin.id, 'n2')}:0`, text: '' })
    resolveAction(winState, { attr: 'str', dc: 12, degree: 'success', effects: [], relationship_updates: [] })
    playNode(winState, nodeRef(defWin.id, 'n3'))

    const expectedGold = buildPresetChainRewards(defWin.rank ?? 'E', 3, 'mystery', 'gold')
    expect(winState.stories![defWin.id]!.status).toBe('completed')
    expect(winState.stories![defWin.id]!.chainStats?.tier).toBe('gold')
    expect(winState.money_cc).toBe(moneyBeforeWin + expectedGold.money)
    expect(evaluateChainTier(winState.stories![defWin.id]!.chainStats, 2)).toBe('gold')
  })

  it('測試存檔（地牢少女奇遇）：解救少女後觸發任務鏈提議、可組裝提示詞、並支援直接開戰選項與測試思維鏈', () => {
    const state = createQuestChainTestSave()
    expect(state.dungeonEvent?.template).toBe('dn_caged_maiden')
    expect(state.flags.__quest_chain_debug_cot).toBe(true)

    // 模擬玩家點「撬開鐵籠救出少女」
    const report = answerDungeonEvent(state, 0)
    expect(report.outcome.summary).toContain('灰鴉銅牌')
    const offer = offerQuestChain(state, {
      source: 'dungeon',
      title: '鐵籠裡的少女',
      summary: report.outcome.summary,
      location: state.location,
      area: state.position?.area ?? '',
      debugCot: !!state.flags.__quest_chain_debug_cot,
    })!
    expect(offer.debugCot).toBe(true)

    const prompt = buildQuestChainPrompt(state, offer)
    expect(prompt.user).toContain('鐵籠裡的少女')
    expect(prompt.system).toContain('chain_of_thought')

    const def = buildFallbackQuestChain(state, offer)
    expect(def.nodes).toHaveLength(4)
    expect(def.dynamic.debugCot).toBe(true)
    expect(def.dynamic.chainOfThought).toContain('事件錨點拆解')
    registerAndStartDynamicStory(state, def)
    expect(activeNodes(state).some((n) => n.def.id === def.id && n.node.id === 'n1')).toBe(true)

    // 測試第 2 環的「直接拔劍開戰」選項能切入戰鬥並順利推進
    const n2 = def.nodes[1]!
    for (const fl of n2.requires?.flags ?? []) setFlag(state, fl)
    state.stories![def.id]!.done.push('n1')
    const targetLoc = n2.at.location ?? 'dawnlight'
    state.location = targetLoc
    enterLocation(state)
    // 找到符合 n2.at.cell（如 tavern）的設施格並站上去
    for (const key of blockKeys(targetLoc)) {
      const area = getArea(state, key)
      const idx = area.cells.findIndex((c) => c.kind === (n2.at.cell ?? 'tavern'))
      if (idx >= 0) {
        placeAt(state, area, idx % area.width, Math.floor(idx / area.width))
        break
      }
    }
    const combatOptIndex = n2.options!.findIndex((o) => !!o.combat)
    expect(combatOptIndex).toBeGreaterThanOrEqual(0)
    const combatState = playNode(state, nodeRef(def.id, 'n2'), combatOptIndex)
    expect('combatants' in combatState).toBe(true)
    // 模擬戰鬥獲勝結算
    for (const c of state.combat!.combatants) if (c.side === 'enemy') c.hp = 0
    state.combat!.status = 'victory'
    finishCombat(state)
    expect(state.stories![def.id]!.done).toContain('n2')
    expect(state.stories![def.id]!.chainStats?.combatsWon).toBe(1)
  })
})
