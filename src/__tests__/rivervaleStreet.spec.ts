import {it,expect} from 'vitest'
import {newGame} from '../engine/state'
import {getArea,crossLink,placeAt,walkable,currentArea} from '../engine/grid'
import {findSmoothPath} from '../engine/freeMove'
import {arrive} from '../engine/travel'
import {bridgeHeight} from '../components/tabletop/riverQuarter.js'

it('Rivervale streets, quays, upper district and seven street entrances',()=>{
 const s=newGame({name:'旅人',race:'human',classId:'fighter',birthplace:'soriel',seed:1991} as any)
 s.location='rivervale'
 arrive(s,{gate:false})
 let doors=0
 for(const id of ['bank','upper']){
  const a=getArea(s,'rivervale/'+id)
  const w=a.width
  const start=a.cells.findIndex(c=>id==='bank'?c.kind==='gate':c.link?.area==='rivervale/bank')
  expect(start).toBeGreaterThan(0)
  const seen=new Set([start])
  for(const i of seen)for(const j of [i+1,i-1,i-w,i+w])if(walkable(a.cells[j]))seen.add(j)
  const missing=a.cells.flatMap((c,i)=>walkable(c)&&!seen.has(i)?[[i%w,Math.floor(i/w),c.kind]]:[])
  expect(missing).toEqual([])
  for(const [i,c] of a.cells.entries()){
   if(!c.link)continue
   const x=i%w,y=Math.floor(i/w)
   expect(findSmoothPath(a,{x:start%w+.5,y:Math.floor(start/w)+.5},{x:x+.5,y:y+.5},{allowGoalSnap:false}),c.name).not.toBeNull()
   placeAt(s,a,x,y);crossLink(s,{x,y})
   expect(currentArea(s).key).toBe(c.link.area)
   if(c.doorKind){doors++;expect(currentArea(s).indoor).toBeTruthy()}
   crossLink(s)
   expect(currentArea(s).key).toBe(a.key)
  }
 }
 expect(doors).toBe(7)
 expect(bridgeHeight(14,11)).toBeCloseTo(1.18)
 expect(bridgeHeight(6.5,11)).toBe(0)
 expect(bridgeHeight(21.5,11)).toBeCloseTo(0)
},60000)

import {setFlag} from '../engine/storyFlags'
import {enterLandmark} from '../engine/landmarks'
import {leaveSpecial} from '../engine/specialMaps'

it('keeps the stage visible while the backstage entrance is story gated',()=>{
 const s=newGame({name:'林恩',race:'human',classId:'fighter',birthplace:'rivervale',seed:4})
 arrive(s,{gate:false})
 const bank=()=>getArea(s,'rivervale/bank')
 const a=bank()
 expect(a.cells.filter(c=>c.bldg?.id==='b_bank_idol_stage')).toHaveLength(21)
 expect(a.cells[18*a.width+11]?.kind).toBe('floor')
 setFlag(s,'group_idols_done',true)
 s.time.hour=21
 const unlocked=bank()
 expect(unlocked.cells[18*a.width+11]?.kind).toBe('lm_idol_backstage')
 expect(findSmoothPath(unlocked,{x:10.5,y:21.5},{x:11.5,y:18.5},{allowGoalSnap:false})?.length).toBeGreaterThan(0)
 placeAt(s,unlocked,11,18)
 enterLandmark(s)
 const room=currentArea(s)
 expect(room.key).toBe('sm/sm_idol_backstage')
 expect(room.cells[4*room.width+3]?.kind).toBe('exit')
 leaveSpecial(s)
 expect(s.position).toMatchObject({area:a.key,x:11,y:18})
},60000)

import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {peopleHere,syncTownNpcMovement} from '../engine/population'
import {advanceTime} from '../engine/state'

it('matches the stage stairs to the rendered treads without lifting the plaza',async()=>{
 const {concertStage}=await import('../components/tabletop/starlightStage.js')
 const floor=concertStage({x:0,z:0,boxes:[],roofs:[],lamps:[],signs:[],
  B:()=>{},label:()=>({rotation:{x:0},scale:{set:()=>{},setScalar:()=>{}}})})
 for(const x of [-.61,2.83]){
  expect(floor(x,1.87)).toBeCloseTo(.164)
  expect(floor(x,1.694)).toBeCloseTo(.319)
  expect(floor(x,1.518)).toBeCloseTo(.474)
  expect(floor(x,2)).toBe(0)
 }
 expect(floor(1.5,1.87)).toBe(0)
})

it('drives Rivervale NPC authoritative daily schedules across time without conflicts',()=>{
 const s=newGame({name:'林恩',race:'human',classId:'fighter',birthplace:'rivervale',seed:42} as any)
 s.location='rivervale'
 arrive(s,{gate:false})
 const npcs=peopleHere(s)
 expect(npcs.length).toBeGreaterThan(3)
 // 在不同整點推進時鐘，驗證河谷鎮 NPC 權威移動座標與活動狀態均正常產出
 const movedIds=new Set<string>()
 const initialPos=new Map<string,string>()
 syncTownNpcMovement(s)
 for(const n of npcs){
  const mv=s.npcMovement?.[n.rec.id]
  if(mv)initialPos.set(n.rec.id,`${mv.position.area}:${mv.position.x.toFixed(2)},${mv.position.y.toFixed(2)}`)
 }
 for(let step=0;step<16;step++){
  advanceTime(s,0.5)
  syncTownNpcMovement(s)
  for(const [id,mv] of Object.entries(s.npcMovement??{})){
   if(!mv.position.area.startsWith('rivervale/'))continue
   const cur=`${mv.position.area}:${mv.position.x.toFixed(2)},${mv.position.y.toFixed(2)}`
   if(mv.status==='moving'||(initialPos.has(id)&&initialPos.get(id)!==cur)){
    movedIds.add(id)
   }
  }
 }
 expect(movedIds.size).toBeGreaterThan(0)
},60000)

it('aligns 2.5D VillageStreet and villageScene with 2D sandbox systems',()=>{
 const vueSrc=readFileSync(resolve(__dirname,'../components/tabletop/VillageStreet.vue'),'utf8')
 const sceneSrc=readFileSync(resolve(__dirname,'../components/tabletop/villageScene.js'),'utf8')
 // 切換自機 & 列隊跟隨
 expect(vueSrc).toContain('usePartyControl')
 expect(vueSrc).toContain('orderPartyForMap')
 expect(vueSrc).toContain('setPartySprites')
 expect(sceneSrc).toContain('rebuildFollowers')
 expect(sceneSrc).toContain('recordLeaderTrail')
 // 自動尋路 & 鏡頭聚焦
 expect(vueSrc).toContain('game.npcMapCommand')
 expect(vueSrc).toContain('game.placeMapCommand')
 expect(vueSrc).toContain('game.activeAutoRoute')
 expect(sceneSrc).toContain('walkToGrid')
 expect(sceneSrc).toContain('walkToNpc')
 expect(sceneSrc).toContain('focusCamera')
 // 河谷鎮 NPC 權威生活日程 & 投影氣泡
 expect(sceneSrc).toContain('syncAuthoritativeNpcPositions')
 expect(sceneSrc).toContain('stepAuthGoalWalks')
 expect(sceneSrc).toContain('movingClockIds')
 expect(vueSrc).toContain('so-bubble')
 // 城內怪物 & 動態交互 & 室內返回標籤修正 & 世界暫停
 expect(sceneSrc).toContain('syncMonsters')
 expect(vueSrc).toContain('engageLiveMonster')
 expect(vueSrc).toContain('openNearbyChest')
 expect(vueSrc).toContain('searchProp')
 expect(vueSrc).toContain('playStoryNode')
 expect(vueSrc).toContain('linkAreaShortName')
 expect(vueSrc).not.toContain("'返回三桥街'")
 expect(sceneSrc).toContain("e.code==='Space'")
})


import { migrate } from '../engine/state'
import { currentFacilityKind } from '../engine/grid'
import { prebuildTradeStaff } from '../engine/trade'
it('serves customers outdoors and relocates legacy shop visits and opened loot',()=>{
 const s=newGame({name:'旅人',race:'human',classId:'fighter',birthplace:'rivervale',seed:33})
 s.location='rivervale'
 arrive(s,{gate:false})
 prebuildTradeStaff(s)
 for(const kind of ['smithy','shop','stable','butcher','apothecary']){
  const a=getArea(s,'rivervale/bank')
  const i=a.cells.findIndex(c=>c.kind===kind)
  expect(i,kind).toBeGreaterThan(0)
  expect(a.cells[i]?.link).toBeUndefined()
  expect(walkable(a.cells[i+a.width])).toBe(true)
  placeAt(s,a,i%a.width,Math.floor(i/a.width))
  expect(currentFacilityKind(s)).toBe(kind)
  expect(currentArea(s).key).toBe('rivervale/bank')
 }
 for(const [id,x,y] of [['bank_f_in',16,33],['bank_s_in',48,15]] as const){
  s.position={area:'rivervale/'+id,x:4,y:3}
  migrate(s)
  expect(s.position).toEqual({area:'rivervale/bank',x,y})
 }
 const loot=()=>getArea(s,'rivervale/bank').cells[15*61+49]?.kind
 expect(loot()).toBe('chest')
 ;(s.flags??={})['opened:rivervale/bank_s_in:7,5']=true
 migrate(s)
 expect(loot()).toBe('floor')
})
