import {startJourney,finishJourney} from '@/engine/road'
import {describe,it,expect} from 'vitest'
import {newGame,addItem} from '@/engine/state'
import {arrive} from '@/engine/travel'
import {MAX_EVENT_TURNS,OPENING_DECISION,battlePrompt,writeBattle,storyPrompt,enterStory,planTurn,commitTurn,settleStory,skipStoryTask,decide,eligible,collectDungeonTasks} from '@/engine/dungeonStory'
import {beginStoryFight,exitStory} from '@/engine/storyBattle'
import {afterCombat,canTravelHere} from '@/engine/grid'
import {finishCombat} from '@/engine/combat'
import {dungeonEncounters,enemies} from '@/engine/data'
import {captureStoryFoeAsCaptive,resolveCaptive} from '@/engine/captives'
import {joinParty,partyMax,partyRoom} from '@/engine/party'
import {generateNpc,registerNpc} from '@/engine/npcs'
import {Rng} from '@/engine/rng'
import * as social from '@/engine/social'
import {startStory,playNode} from '@/engine/story'
import {pendingEvents} from '@/components/events/eventQueue'
import {defaultPromptConfig} from '@/narrator/promptConfig'
import {initDeprivedPrologue} from '@/engine/deprivedPrologue'
import {setFlag} from '@/engine/storyFlags'
import {enterSpecial} from '@/engine/specialMaps'

const d=decide(JSON.stringify({check:'none',dc:10,success:{end:true,effect:'none'},failure:{end:false,effect:'none'}}))
function setup(){
 const s=newGame({name:'旅人',race:'human',classId:'fighter',birthplace:'soriel',seed:1991})
 s.location='mist_abbey'
 arrive(s)
 return s
}
const prose=JSON.stringify({text:'兩聲鐘響。',memory:'記得鐘聲'})
describe('dungeon book',()=>{
 it('four real layer battles, exit/revisit, save and return to sandbox',()=>{
   let s=setup()
   const seen:string[]=[]
   for(let chapter=0;chapter<4;chapter++){
     s=JSON.parse(JSON.stringify(s))
     const q=s.dungeonStory!
     expect(q.chapter).toBe(chapter)
     q.limit=chapter===0?10:5
     for(let i=0;i<q.limit;i++){
       const plan=planTurn(s,q,{...d,intent:'leave'})
       commitTurn(s,q,'略過，繼續前進',plan,prose)
       expect(q.events.length).toBe(i+1)
       if(q.phase==='ready'){
         if(q.kind==='boss')seen.push(q.foes![0]![0])
         beginStoryFight(s)
         expect(s.combat).toBeTruthy()
         for(const c of s.combat!.combatants)if(c.side==='enemy')c.hp=0
         s.combat!.status='victory'
         const report=finishCombat(s)
         settleStory(s,report.outcome.result,report.outcome.summary)
         afterCombat(s,report)
       }
     }
     expect(q.phase).toBe(chapter===3?'complete':'won')
     expect(s.storyClears?.mist_abbey).toBe(chapter+1)
     exitStory(s)
     expect(canTravelHere(s)).toBe(true)
     if(chapter%2===0)enterStory(s)
     else arrive(s)
   }
   expect(seen).toEqual(['mad_bellringer','heretic_saint','fallen_abbot','forbidden_saint'])
   expect(s.dungeonStory).toBeUndefined()
 })
 it('does not advance on a continuing scene or pay twice on a broken response',()=>{
   const s=setup(),q=s.dungeonStory!
   q.phase='play';q.events=['石棺'];q.kind='mystery'
   const branch={end:false,effect:'item' as const}
   const plan=planTurn(s,q,{check:'per',dc:12,success:branch,failure:branch})
   expect(plan.result).toContain('感知')
   expect(plan.item).toBe('')
   expect(()=>commitTurn(s,q,'查看',plan,'bad')).toThrow()
   expect(q.pages).toHaveLength(0)
   commitTurn(s,q,'查看',plan,prose)
   expect(q.events).toHaveLength(1)
   expect(()=>decide('{}')).toThrow()
 })
 it('retries the same chapter after defeat; only four-boss dungeons qualify',()=>{
   const s=setup()
   s.storyClears={mist_abbey:1}
   enterStory(s)
   s.dungeonStory!.phase='battle'
   settleStory(s,'defeat','敗北')
   expect(s.dungeonStory!.phase).toBe('failed')
   arrive(s)
   expect(s.dungeonStory!.chapter).toBe(1)
   expect(Object.keys(dungeonEncounters).filter(eligible).length).toBeGreaterThanOrEqual(16)
   expect(eligible('park_beast')).toBe(false)
 })
})

it('opens on arrival by road',()=>{
 const s=newGame({name:'Hero',race:'human',classId:'fighter',birthplace:'dawnlight',seed:1991})
 arrive(s,{gate:false})
 startJourney(s,'mist_abbey')
 expect(s.road).toBeTruthy()
 finishJourney(s)
 expect(s.dungeonStory?.chapter).toBe(0)
})
it('commits loot exactly once',()=>{
 const s=setup(),q=s.dungeonStory!
 q.phase='play';q.kind='chest';q.events=['chest']
 const plan=planTurn(s,q,{...d,success:{end:true,effect:'item'}})
 const qty=()=>s.inventory.find(i=>i.name===plan.item)?.qty??0
 const before=qty()
 expect(()=>commitTurn(s,q,'open',plan,'bad')).toThrow()
 expect(qty()).toBe(before)
 commitTurn(s,q,'open',plan,prose)
 expect(()=>commitTurn(s,q,'open',plan,prose)).toThrow()
 expect(qty()).toBe(before+1)
})

it('resolves one d20 against DC including ties and rejects invalid dice',()=>{
 const s=setup(),q=s.dungeonStory!
 q.phase='play';q.kind='mystery';q.events=['door']
 const decision={...d,check:'str' as const,dc:12}
 for(let face=1;face<=20;face++){
   const plan=planTurn(s,q,decision,[face])
   expect(plan.passed).toBe(face+plan.roll!.bonus>=12)
   expect(plan.roll!.needed).toBe(12-plan.roll!.bonus)
 }
 const plan=planTurn(s,q,decision,[19])
 for(const invalid of [[3,6],[21],[0],[]])expect(()=>planTurn(s,q,decision,invalid)).toThrow()
 expect(storyPrompt(s,q,'open').system).toContain('1d20')
 const prompt=storyPrompt(s,q,'open',plan)
 expect(JSON.parse(prompt.user).玩家本人).toBe('旅人')
 expect(prompt.system).toContain('嚴禁場外提問')
 commitTurn(s,q,'open',plan,prose)
 expect(q.pages[0]?.roll?.faces).toEqual([19])
})

function encounter(rule:string){
 const s=setup(),q=s.dungeonStory!
 for(let seed=7919;seed<100000000;seed+=104729){
   q.seed=seed
   const plan=planTurn(s,q,d)
   if(plan.scene?.rule!==rule)continue
   const text=JSON.stringify({title:'新來的旅人',text:'霧裡傳來腳步聲',memory:'霧'})
   expect(()=>commitTurn(s,q,'enter',plan,'bad')).toThrow()
   if(plan.npc)expect(s.npcs?.[plan.npc.id]).toBeUndefined()
   commitTurn(s,q,'enter',plan,text)
   return s
 }
 throw Error(rule)
}
it.each(['傷者','行商','普通冒險者','敵對冒險者'])('uses the actual %s as the opponent across reloads',rule=>{
 const s=encounter(rule),q=s.dungeonStory!
 const id=q.scene!.npcId!,npc=s.npcs![id]!
 expect(q.events[0]).toBe('新來的旅人')
 if(rule!=='敵對冒險者'){
   expect(npc.hostile).toBeFalsy()
   const talk=planTurn(s,q,{...d,success:{end:false,effect:'none'}})
   commitTurn(s,q,'問候',talk,prose)
   expect(q.scene?.npcId).toBe(id)
   const attack=planTurn(s,q,{...d,intent:'attack',check:'str'})
   expect(attack.roll).toBeUndefined()
   expect(attack.foes).toBeUndefined()
   commitTurn(s,q,'攻擊',attack,prose)
 }
 expect(npc.hostile).toBe(true)
 expect(q.phase).toBe('ready')
 expect(q.events).toHaveLength(1)
 const loaded=JSON.parse(JSON.stringify(s)) as typeof s
 beginStoryFight(loaded)
 const targets=loaded.combat!.combatants.filter(c=>c.side==='enemy')
 expect(targets.map(c=>c.npcId)).toEqual([id])
 expect(targets[0]?.name).toBe(npc.name)
 if(rule==='傷者')expect(targets[0]!.hp).toBeLessThan(targets[0]!.maxHp)
 targets[0]!.hp=0
 loaded.combat!.status='victory'
 const report=finishCombat(loaded)
 settleStory(loaded,report.outcome.result,report.outcome.summary)
 expect(loaded.dungeonStory!.phase).toBe('opening')
 expect(loaded.dungeonStory!.pages.at(-1)?.action).toContain(npc.name)
})
it('distinguishes plain, locked and actively discovered rewards',()=>{
 const s=setup(),q=s.dungeonStory!
 q.phase='play';q.kind='chest';q.events=['test']
 q.scene={rule:'直接獎勵'}
 const free=planTurn(s,q,{...d,check:'dex',intent:'open'})
 expect(free.roll).toBeUndefined()
 expect(free.item).toBeTruthy()
 for(const dc of [10,14,18]){
   q.scene={rule:'機關獎勵',dc}
   const opened=planTurn(s,q,{...d,intent:'open'},[20])
   expect(opened.roll?.dc).toBe(dc)
   expect(opened.item).toBeTruthy()
 }
 q.scene={rule:'隱藏獎勵',dc:18}
 const passive=planTurn(s,q,{...d,intent:'open',success:{end:true,effect:'coins'}})
 expect(passive.roll).toBeUndefined()
 expect(passive.coins).toBe(0)
 expect(passive.end).toBe(false)
 const search=planTurn(s,q,{...d,intent:'search',check:'str'},[20])
 expect(search.roll?.stat).toBe('智力')
 expect(search.item).toBeTruthy()
 expect(planTurn(s,q,{...d,intent:'search'},[1]).item).toBe('')
 expect(planTurn(s,q,{...d,intent:'leave'}).end).toBe(true)
})
it('requires confirmed purchases and applies curses once',()=>{
 const s=encounter('行商'),q=s.dungeonStory!
 s.money_cc=0
 const buy={...d,intent:'buy' as const}
 expect(planTurn(s,q,buy).item).toBe('')
 s.money_cc=100
 const sale=planTurn(s,q,buy)
 commitTurn(s,q,'買',sale,prose)
 expect(s.money_cc).toBe(80)
 expect(sale.item).toBe('微弱治療藥劑')
 q.scene={rule:'詛咒'};q.phase='play'
 const curse=planTurn(s,q,{...d,success:{end:false,effect:'curse'}})
 commitTurn(s,q,'碰觸',curse,prose)
 const test=planTurn(s,q,{...d,check:'str'},[10])
 expect(test.roll?.parts).toContain('詛咒-2')
 expect(test.curse).toBe(false)
})

it('keeps a named legacy encounter out of the monster table',()=>{
 const s=setup(),q=s.dungeonStory!
 q.phase='play';q.events=['遇見旅人'];q.kind='stranger'
 q.pages=[{event:1,text:'牧師莉娜走過來。',action:'',result:''}]
 const plan=planTurn(s,q,{...d,intent:'attack',legacyName:'莉娜'})
 commitTurn(s,q,'攻擊莉娜',plan,prose)
 beginStoryFight(s)
 expect(s.combat!.combatants.filter(c=>c.side==='enemy').map(c=>c.name)).toEqual(['莉娜'])
})

it.each(['victory','defeat','fled'] as const)('writes the battle log once without advancing on %s',result=>{
 const s=encounter('敵對冒險者'),q=s.dungeonStory!
 beginStoryFight(s)
 const enemy=s.combat!.combatants.find(c=>c.side==='enemy')!
 s.combat!.timeline.push({seq:99,round:2,actor:s.party[0]!.id,target:enemy.id,action:'試驗招式',result:'success'})
 s.combat!.status=result
 const report=finishCombat(s)
 settleStory(s,result,report.outcome.summary!,report)
 const loaded=JSON.parse(JSON.stringify(s)) as typeof s
 const book=loaded.dungeonStory!
 const prompt=JSON.parse(battlePrompt(loaded,book).user)
 expect(prompt.戰鬥日誌.join('')).toContain('試驗招式')
 expect(prompt.戰鬥日誌.join('')).toContain(enemy.name)
 const id=book.aftermath!.id
 expect(()=>writeBattle(loaded,book,id,'bad')).toThrow()
 expect(book.aftermath).toBeTruthy()
 writeBattle(loaded,book,id,prose)
 expect(book.pages.at(-1)?.text).toBe('兩聲鐘響。')
 expect(book.events).toHaveLength(1)
 expect(book.phase).toBe(result==='victory'?'opening':'failed')
 expect(()=>writeBattle(loaded,book,id,prose)).toThrow()
})

describe('story mode quest chain, pacing, memory, captives, and cave exit fixes', () => {
  it('integrates dungeon guild quests & special dungeon story nodes into Story Mode task chain and completes them', () => {
    const s = newGame({ name: '勇者', race: 'human', classId: 'fighter', birthplace: 'soriel', seed: 2026 })
    s.quests.push(
      {
        id: 'q-clear-mist', title: '清剿晨霧修道院淺層魔物', rank: 'E', kind: 'clear_dungeon',
        area: 'dungeon', layer: 'shallow', giver: 'dawnlight', target: 'mist_abbey',
        goal: 2, progress: 0, reward_cc: 120, status: 'accepted',
      },
      {
        id: 'q-gather-mist', title: '採集晨霧修道院的夜光苔（2 份）', rank: 'E', kind: 'gather_dungeon',
        area: 'dungeon', layer: 'shallow', giver: 'dawnlight', target: 'mist_abbey',
        item: '夜光苔', goal: 2, progress: 0, reward_cc: 90, status: 'accepted',
      },
      {
        id: 'q-boss-mist', title: '討伐瘋狂的敲鐘人', rank: 'D', kind: 'boss_hunt',
        area: 'dungeon', layer: 'shallow', giver: 'dawnlight', target: 'mist_abbey',
        monster: 'mad_bellringer', goal: 1, progress: 0, reward_cc: 200, status: 'accepted',
      },
    )
    startStory(s, 'epic_bellringer')
    s.location = 'mist_abbey'
    arrive(s)
    const q = s.dungeonStory!
    expect(q.tasks?.length).toBeGreaterThanOrEqual(4)
    expect(collectDungeonTasks(s, 'mist_abbey').map((t) => t.source)).toContain('story')

    // 1) 開場直接切入第一個戰鬥任務（1 個會話就緒開戰）
    const p1 = planTurn(s, q, d)
    commitTurn(s, q, '踏入修道院', p1, prose)
    expect(q.phase).toBe('ready')
    expect(q.activeTaskId).toBe('guild:q-clear-mist')
    beginStoryFight(s)
    for (const c of s.combat!.combatants) if (c.side === 'enemy') c.hp = 0
    s.combat!.status = 'victory'
    const r1 = finishCombat(s)
    settleStory(s, r1.outcome.result, r1.outcome.summary!, r1)
    expect(s.quests.find((x) => x.id === 'q-clear-mist')!.status).toBe('ready')
    expect(q.pages.at(-1)?.completedTask).toContain('清剿')
    expect(q.pages.at(-1)?.result).toContain('任務完成')

    // 2) 下一個進入採集事件類任務，最多 3 個會話強制講完並發放委託物資與「任務完成」
    const p2 = planTurn(s, q, d)
    commitTurn(s, q, '繼續推進', p2, prose)
    expect(q.phase).toBe('play')
    expect(q.activeTaskId).toBe('guild:q-gather-mist')

    const hold = decide(JSON.stringify({ check: 'none', dc: 10, success: { end: false, effect: 'none' }, failure: { end: false, effect: 'none' } }))
    for (let turn = 1; turn <= MAX_EVENT_TURNS; turn++) {
      const pt = planTurn(s, q, hold)
      if (turn < MAX_EVENT_TURNS) {
        expect(pt.end).toBe(false)
      } else {
        expect(pt.end).toBe(true)
        expect(pt.completedTask).toContain('夜光苔')
      }
      commitTurn(s, q, `搜尋第${turn}步`, pt, prose)
    }
    expect(s.inventory.find((i) => i.name === '夜光苔')?.qty ?? 0).toBeGreaterThanOrEqual(2)
    expect(q.tasks!.find((t) => t.id === 'guild:q-gather-mist')!.status).toBe('done')

    // 3) 測試「跳過此任務」按鈕：強制略過當前任務進入下一個任務
    expect(q.activeTaskId).toBe('guild:q-boss-mist')
    skipStoryTask(s)
    expect(q.tasks!.find((t) => t.id === 'guild:q-boss-mist')!.status).toBe('skipped')
    expect(q.phase).toBe('opening')
    const pNext = planTurn(s, q, d)
    commitTurn(s, q, '繼續下一個任務', pNext, prose)
    expect(q.activeTaskId).toBe('story:epic_bellringer:bell')
  })

  it('injects protagonist profile, companion relationships/memories, equipment, and player prompt styles into Story Mode narration prompts while slimming judge prompts and capping output to 1000-1500 chars', () => {
    const s = setup()
    const rng = new Rng(77)
    const ally = generateNpc(s, rng, { name: '艾莉絲', level: 3 }, 'test')
    registerNpc(s, ally)
    joinParty(s, ally, 'voluntary')
    social.addMemory(s, {
      time: { day: 1, hour: 12, minute: 0 },
      location: 'mist_abbey',
      participants: ['pc', ally.id],
      summary: '兩人曾在雨夜鐘樓互相掩護擊退石像鬼。',
      importance: 3,
      pinned: true,
    })
    s.inventory.push(
      { name: '微弱治療藥劑', qty: 2 },
      { name: '新鮮番茄', qty: 5 },
      { name: '粗海鹽', qty: 3 },
    )
    const q = s.dungeonStory!
    q.pages.push(
      { action: '探查外庭', text: '外庭石階'.repeat(260), result: '無事', event: 1 },
      { action: '推開鐵門', text: '鐵門後方'.repeat(260), result: '進入中堂', event: 1 },
      { action: '點燃火把', text: '幽暗長廊'.repeat(260), result: '發現異響', event: 1 },
    )
    const cfg = defaultPromptConfig()

    // 1) 裁定階段（judge）：砍掉長文偏好、歷史長正文、角色長期記憶與生鮮買菜食材
    const judgePrompt = storyPrompt(s, q, '推開大門', undefined, cfg)
    const judgeUser = JSON.parse(judgePrompt.user)
    expect(judgeUser.主角檔案).toBeUndefined()
    expect(judgeUser.隊伍關係與記憶).toBeUndefined()
    expect(judgeUser.隊伍戰力.length).toBe(2)
    expect(judgeUser.上頁摘要?.上頁結尾?.length ?? 0).toBeLessThanOrEqual(182)
    expect(judgePrompt.system).not.toContain('玩家文風偏好')
    expect(judgeUser.關鍵物品.some(([n]: [string, number]) => n === '微弱治療藥劑')).toBe(true)
    expect(judgeUser.關鍵物品.some(([n]: [string, number]) => n === '新鮮番茄' || n === '粗海鹽')).toBe(false)

    // 2) 正文階段（narration）：完整保留主角檔案、裝備、關係記憶與玩家文風，且 1000～1500 硬約束壓尾在文風之後
    const plan = planTurn(s, q, decide(JSON.stringify({ check: 'none', dc: 10, success: { end: false, effect: 'none' }, failure: { end: false, effect: 'none' } })))
    const prosePrompt = storyPrompt(s, q, '推開大門', plan, cfg)
    const userObj = JSON.parse(prosePrompt.user)
    expect(userObj.主角檔案).toContain('旅人')
    expect(userObj.隊伍裝備與狀態.length).toBe(2)
    expect(userObj.隊伍關係與記憶).toContain('艾莉絲')
    expect(userObj.隊伍關係與記憶).toContain('雨夜鐘樓互相掩護')
    expect(userObj.同行者).toBeUndefined()
    expect(userObj.隊員).toBeUndefined()
    expect(userObj.近況.length).toBe(2)
    expect(prosePrompt.system).toContain('玩家文風偏好')
    expect(prosePrompt.system).toContain('1000～1500 字')
    expect(prosePrompt.system.lastIndexOf('1000～1500 字')).toBeGreaterThan(prosePrompt.system.indexOf('玩家文風偏好'))
    expect(judgePrompt.user.length).toBeLessThan(prosePrompt.user.length)

    // 3) 戰後正文（battlePrompt）：抽樣壓縮長戰鬥日誌並壓尾鎖定 1000～1500 字
    q.aftermath = {
      id: 'rep_battle_long',
      lines: Array.from({ length: 50 }, (_, i) => `第${i + 1}回合 ${i % 9 === 0 ? '艾莉絲暴擊重創敵人' : '雙方試探交鋒'}`),
      participants: ['旅人', '艾莉絲', '石像鬼 倒地'],
      loot: '{}',
    }
    const bPrompt = battlePrompt(s, q, cfg)
    const bUser = JSON.parse(bPrompt.user)
    expect(bUser.戰鬥日誌.length).toBeLessThanOrEqual(29)
    expect(bPrompt.system).toContain('1000～1500 字')
    expect(bPrompt.system.lastIndexOf('1000～1500 字')).toBeGreaterThan(bPrompt.system.indexOf('玩家文風偏好'))
  })

  it('suppresses pending events in Story Mode and allows capturing defeated enemies even with a full party', () => {
    const s = setup()
    const rng = new Rng(99)
    while (partyRoom(s) > 0) {
      const ally = generateNpc(s, rng, { level: 2 }, 'full')
      registerNpc(s, ally)
      joinParty(s, ally, 'voluntary')
    }
    expect(partyRoom(s)).toBe(0)
    expect(s.party.length).toBe(partyMax(s))

    s.townEvent = { template: 'test', location: 'mist_abbey' } as never
    s.pendingDefeat = { foes: [], location: 'mist_abbey', scene: 'test', report: 'r0' } as never
    expect(pendingEvents(s)).toEqual([])
    delete s.townEvent
    delete s.pendingDefeat

    const capNpc = generateNpc(s, rng, { name: '黑衣盜賊', level: 2 }, 'foe')
    registerNpc(s, capNpc)
    s.captives = { npcs: [capNpc.id], aggressor: 'npc', location: 'mist_abbey', area: 'dungeon/mist_abbey/1', day: 1 }
    resolveCaptive(s, capNpc.id, 'abduct')
    expect(s.party.some((m) => m.id === capNpc.id && m.bond === 'captive' && m.nonCombatant)).toBe(true)
    expect(partyRoom(s)).toBe(0)

    const capNpc2 = generateNpc(s, rng, { name: '修道院異端信徒', level: 3 }, 'foe')
    registerNpc(s, capNpc2)
    captureStoryFoeAsCaptive(s, { npcId: capNpc2.id, name: capNpc2.name, level: capNpc2.level })
    expect(s.party.some((m) => m.id === capNpc2.id && m.bond === 'captive' && m.nonCombatant)).toBe(true)
    expect(s.party.length).toBe(partyMax(s) + 2)
  })

  it('allows clicking/triggering prologue cave exit quest node from 1 tile adjacent', () => {
    const s = newGame({ name: '流民', race: 'human', classId: 'fighter', origin: 'deprived', birthplace: 'rivervale', seed: 1234 })
    initDeprivedPrologue(s)
    setFlag(s, 'deprived_leia_resolved', true)
    enterSpecial(s, 'sm_deprived_cave')
    s.position = { area: 'sm/sm_deprived_cave', x: 19, y: 7 }
    const rep = playNode(s, 'deprived_prologue:cave_to_rivervale')
    expect(rep).toBeTruthy()
    expect(s.flags['story:deprived_reached_rivervale']).toBe(true)
    expect(s.pendingCutscene).toBe('deprived_cave_exit_farewell')
  })

  it('tolerates raw newlines, missing memory, disclaimer shields, truncated JSON, and plain-text prose in Story Mode', () => {
    // 1) 裸換行 + 尾隨逗號 + <think_nya> / <disclaimer> 護盾
    const s1 = setup(), q1 = s1.dungeonStory!
    const p1 = planTurn(s1, q1, OPENING_DECISION)
    const rawNewlineJson = `<think_nya>先構思一下序章</think_nya>\n\`\`\`json\n{"text": "晨霧在修道院殘垣間緩慢流動。\n\n石階盡頭傳來低沉的鐘鳴。",}\n\`\`\`\n<disclaimer>{safe}</disclaimer>`
    commitTurn(s1, q1, '踏入這一層', p1, rawNewlineJson)
    expect(q1.pages).toHaveLength(1)
    expect(q1.pages[0]!.text).toContain('晨霧在修道院殘垣間緩慢流動。')
    expect(q1.pages[0]!.text).toContain('石階盡頭傳來低沉的鐘鳴。')
    expect(q1.memory).toContain('晨霧')

    // 2) JSON 內含未轉義英文雙引號，且截斷在結尾缺少 "}
    const s2 = setup(), q2 = s2.dungeonStory!
    const p2 = planTurn(s2, q2, OPENING_DECISION)
    const truncated = `{"text": "你推開腐朽的木門，門後有人低喊："別過來！"隨即火把猛地亮起，照出一排斑駁的祭壇。`
    commitTurn(s2, q2, '踏入這一層', p2, truncated)
    expect(q2.pages).toHaveLength(1)
    expect(q2.pages[0]!.text).toContain('別過來！')

    // 3) 模型受破甲／文風預設影響直接輸出純敘事長正文（未套 JSON）
    const s3 = setup(), q3 = s3.dungeonStory!
    const p3 = planTurn(s3, q3, OPENING_DECISION)
    const plainProse = `<think>分析場景</think>\n山風捲著潮濕的霧氣穿過暮鐘前庭，你握緊手中的長劍，沿著佈滿青苔的石板路緩步向前。遠處禮拜堂的彩繪玻璃已經碎裂大半，一道微弱的燭火在廊柱背後搖曳不定。`
    commitTurn(s3, q3, '踏入這一層', p3, plainProse)
    expect(q3.pages).toHaveLength(1)
    expect(q3.pages[0]!.text).toContain('暮鐘前庭')
    expect(q3.pages[0]!.text).not.toContain('<think>')

    // 4) 只有思考標籤無正文時應明確報錯而非寫入空白
    const s4 = setup(), q4 = s4.dungeonStory!
    const p4 = planTurn(s4, q4, OPENING_DECISION)
    expect(() => commitTurn(s4, q4, '踏入這一層', p4, '<think>只思考沒輸出正文</think>')).toThrow()
    expect(q4.pages).toHaveLength(0)

    // 5) decide 容錯：字串 dc、大小寫欄位、字串布林、尾隨逗號
    const looseDec = decide(`<think>ok</think>{"check":"PER","dc":"14","success":{"end":"true","effect":"CLUE",},"failure":{"end":"false","effect":"NONE"},}`)
    expect(looseDec).toEqual({
      check: 'per',
      dc: 14,
      success: { end: true, effect: 'clue' },
      failure: { end: false, effect: 'none' },
    })
  })

  it('blocks capturing all dungeon monsters (bosses, beasts, and humanoid monsters) in Story Mode, allowing only defeated NPCs', () => {
    const s = setup()
    const q = s.dungeonStory!
    const bossId = dungeonEncounters.mist_abbey!.bosses!.shallow![0]![0]!
    const bossDef = enemies[bossId]!
    const beastDef = Object.values(enemies).find((e) => e.kind === 'beast')!
    const humanoidDef = Object.values(enemies).find(
      (e) => e.kind === 'humanoid' && !Object.values(dungeonEncounters).some((d) => d.boss?.[0]?.[0] === e.id || Object.values(d.bosses ?? {}).some((g) => g?.[0]?.[0] === e.id)),
    )!

    // 1) 層主 BOSS 戰勝利後，postBattleCaptives 不得包含 BOSS
    q.phase = 'battle'
    q.kind = 'boss'
    q.foes = [[bossId, 1]]
    settleStory(s, 'victory', '擊敗了層主', {
      schema_version: '0.1',
      report_id: 'r_boss_test',
      kind: 'combat',
      time: { start: s.time, end: s.time },
      location: { at: s.location, region: 'west', scene: '層主祭壇' },
      party: [],
      others: [{ id: 'foe_1', name: bossDef.name, level: bossDef.level, hp: [0, 0], monster: bossId }],
      outcome: { result: 'success', summary: '勝利', tags: [] },
      changes: {},
    })
    expect(q.postBattleCaptives).toBeUndefined()

    // 2) 直接呼叫 captureStoryFoeAsCaptive 試圖抓 BOSS 或任何一般怪物（含人形怪）必須全部攔截報錯
    expect(() =>
      captureStoryFoeAsCaptive(s, { name: bossDef.name, level: bossDef.level, monster: bossId }),
    ).toThrow(/BOSS/)
    expect(() =>
      captureStoryFoeAsCaptive(s, { name: bossDef.name, level: bossDef.level }),
    ).toThrow(/BOSS/)
    expect(() =>
      captureStoryFoeAsCaptive(s, { name: beastDef.name, level: beastDef.level, monster: beastDef.id }),
    ).toThrow(/怪物/)
    expect(() =>
      captureStoryFoeAsCaptive(s, { name: humanoidDef.name, level: humanoidDef.level, monster: humanoidDef.id }),
    ).toThrow(/怪物/)

    // 3) 一般遭遇戰：無論野獸還是人形怪（如墮落的見習修士）都不會進入可抓名單；只有真正的敵對 NPC 才可抓為俘虜
    const rng = new Rng(99)
    const hostileNpc = generateNpc(s, rng, { name: '黑袍掠奪者', level: 3 }, 'foe')
    registerNpc(s, hostileNpc)
    q.phase = 'battle'
    q.kind = 'fight'
    q.foes = [[beastDef.id, 1], [humanoidDef.id, 1]]
    settleStory(s, 'victory', '擊敗了伏兵', {
      schema_version: '0.1',
      report_id: 'r_mix_test',
      kind: 'combat',
      time: { start: s.time, end: s.time },
      location: { at: s.location, region: 'west', scene: '修道院走廊' },
      party: [],
      others: [
        { id: 'foe_beast', name: beastDef.name, level: beastDef.level, hp: [0, 0], monster: beastDef.id },
        { id: 'foe_human', name: humanoidDef.name, level: humanoidDef.level, hp: [0, 0], monster: humanoidDef.id },
        { id: hostileNpc.id, name: hostileNpc.name, level: hostileNpc.level, hp: [0, 0] },
      ],
      outcome: { result: 'success', summary: '勝利', tags: [] },
      changes: {},
    })
    expect(q.postBattleCaptives?.map((c) => c.npcId)).toEqual([hostileNpc.id])
    captureStoryFoeAsCaptive(s, { npcId: hostileNpc.id, name: hostileNpc.name, level: hostileNpc.level })
    expect(s.party.some((m) => m.id === hostileNpc.id && m.bond === 'captive')).toBe(true)
  })

  it('marks the current layer boss as defeated when defeated via a guild boss_hunt quest (e.g. Mad Bellringer)', () => {
    // 情境 A：開局只接了「晉升考核：討伐晨霧修道院遺址的瘋狂的敲鐘人」
    const s1 = newGame({ name: '勇者', race: 'human', classId: 'fighter', birthplace: 'soriel', seed: 3030 })
    s1.quests.push({
      id: 'q-promo-bell',
      title: '晉升考核（E 級）：討伐晨霧修道院遺址的瘋狂的敲鐘人',
      rank: 'E',
      kind: 'boss_hunt',
      area: 'dungeon',
      layer: 'shallow',
      giver: 'dawnlight',
      target: 'mist_abbey',
      monster: 'mad_bellringer',
      goal: 1,
      progress: 0,
      reward_cc: 200,
      status: 'accepted',
    })
    s1.location = 'mist_abbey'
    arrive(s1)
    const q1 = s1.dungeonStory!
    expect(s1.storyClears?.mist_abbey ?? 0).toBe(0)

    const p1 = planTurn(s1, q1, d)
    commitTurn(s1, q1, '踏入修道院', p1, prose)
    expect(q1.phase).toBe('ready')
    expect(q1.kind).toBe('boss')
    expect(q1.activeTaskId).toBe('guild:q-promo-bell')

    beginStoryFight(s1)
    for (const c of s1.combat!.combatants) if (c.side === 'enemy') c.hp = 0
    s1.combat!.status = 'victory'
    const r1 = finishCombat(s1)
    settleStory(s1, r1.outcome.result, r1.outcome.summary!, r1)

    // 打完敲鐘人：委託達成、層主立刻記為已討伐（1/4），且直接通關本層（won）！
    expect(s1.quests.find((x) => x.id === 'q-promo-bell')!.status).toBe('ready')
    expect(s1.storyClears?.mist_abbey).toBe(1)
    expect(q1.chapterBossDefeated).toBe(true)
    expect(q1.phase).toBe('won')
    expect(q1.pages.at(-1)?.result).toContain('本層層主已討伐')
    expect(q1.postBattleCaptives).toBeUndefined()

    // 情境 B：同時接了「討伐敲鐘人」+「收集墮落的見習修士材料」，自動先排小怪任務、再打敲鐘人；打完後兩者皆完成且層主 1/4 通關
    const s2 = newGame({ name: '勇者', race: 'human', classId: 'fighter', birthplace: 'soriel', seed: 3031 })
    s2.quests.push(
      {
        id: 'q-promo-bell-2',
        title: '晉升考核（E 級）：討伐晨霧修道院遺址的瘋狂的敲鐘人',
        rank: 'E',
        kind: 'boss_hunt',
        area: 'dungeon',
        layer: 'shallow',
        giver: 'dawnlight',
        target: 'mist_abbey',
        monster: 'mad_bellringer',
        goal: 1,
        progress: 0,
        reward_cc: 200,
        status: 'accepted',
      },
      {
        id: 'q-drop-monk',
        title: '收集晨霧修道院遺址淺層墮落的見習修士的破舊念珠',
        rank: 'F',
        kind: 'drop_dungeon',
        area: 'dungeon',
        layer: 'shallow',
        giver: 'dawnlight',
        target: 'mist_abbey',
        monster: 'fallen_novice',
        item: '破舊念珠',
        goal: 1,
        progress: 0,
        reward_cc: 80,
        status: 'accepted',
      },
    )
    s2.location = 'mist_abbey'
    arrive(s2)
    const q2 = s2.dungeonStory!
    expect(q2.tasks?.map((t) => t.id)).toEqual(['guild:q-drop-monk', 'guild:q-promo-bell-2'])
  })
})
