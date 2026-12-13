import {startJourney,finishJourney} from '@/engine/road'
﻿import {describe,it,expect} from 'vitest'
import {newGame} from '@/engine/state'
import {arrive} from '@/engine/travel'
import {battlePrompt,writeBattle,storyPrompt,enterStory,planTurn,commitTurn,settleStory,decide,eligible} from '@/engine/dungeonStory'
import {beginStoryFight,exitStory} from '@/engine/storyBattle'
import {afterCombat,canTravelHere} from '@/engine/grid'
import {finishCombat} from '@/engine/combat'
import {dungeonEncounters} from '@/engine/data'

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
