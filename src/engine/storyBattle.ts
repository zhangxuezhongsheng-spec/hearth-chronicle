import type { GameState } from './types'
import { startCombat } from './combat'
import { findKind, generateLayer, storeArea, layerKey, placeAt, getArea } from './grid'
import { DUNGEON_LAYER_IDS, locationById } from './data'
import { withRng } from './state'
import { inDarkness } from './light'
import { chapterBossIds, chapterName } from './dungeonStory'

export function beginStoryFight(s:GameState){
  const q=s.dungeonStory
  if(!q||q.id!==s.location||s.road||s.combat||q.phase!=='ready'||(!q.foes?.length&&!q.opponent&&!q.activeTaskId))throw Error('目前沒有待開始的戰鬥')
  const task=q.activeTaskId?q.tasks?.find(t=>t.id===q.activeTaskId):undefined
  const target=q.opponent?s.npcs?.[q.opponent]:undefined
  if(q.opponent&&(!target||target.dead||!target.hostile||s.party.some(c=>c.id===q.opponent)))throw Error('當事人已離場')
  const loc=locationById(q.id)
  const taskLayerIdx=task?.layer?DUNGEON_LAYER_IDS.indexOf(task.layer):-1
  const layer=taskLayerIdx>=0?taskLayerIdx:q.chapter+1
  const key=layerKey(q.id,layer)
  const area=s.areas?.[key]??withRng(s,r=>generateLayer(s,loc,layer,r))
  storeArea(s,area)
  const taskNpcs=task?.npcs?.filter(id=>{
    const rec=s.npcs?.[id]
    return !rec||(!rec.dead&&!s.party.some(m=>m.id===id))
  })
  const npcs=target?[target.id]:(taskNpcs?.length?taskNpcs:undefined)
  const storySplit=task?.source==='story'&&task.storyRef?task.storyRef.split(':'):undefined
  const storyOpt=storySplit&&storySplit.length>=2?{id:storySplit[0]!,node:storySplit.slice(1).join(':')}:undefined
  const foes=target?[]:(q.foes??task?.enemies??[])
  if(!foes.length&&!npcs?.length)throw Error('目前沒有待開始的戰鬥')
  const bossIds=new Set(chapterBossIds(q.id,q.chapter))
  const boss=q.kind==='boss'||task?.questKind==='boss_hunt'||task?.questKind==='drop_boss'||foes.some(([id])=>bossIds.has(id))
  const bossTile=findKind(area,'boss')
  const tile=boss
    ? (bossTile ?? findKind(area,'encounter') ?? findKind(area,'floor') ?? { x: 1, y: 1 })
    : (findKind(area,'encounter') ?? findKind(area,'floor') ?? { x: 1, y: 1 })
  if(q.kind==='boss'&&!task&&!bossTile)throw Error('本層缺少層主，請檢查遭遇表')
  startCombat(s,foes,{
    ...(npcs?{npcs}:{}),
    ...(storyOpt?{story:storyOpt,subdueFoes:true}:{}),
    ...(task?.source==='guild'&&task.questId&&task.questKind==='clear_dungeon'?{questId:task.questId}:{}),
    scene:loc.name+' · '+(task?task.title:chapterName(q)),
    deploy:true,
    dark:inDarkness(s,area),
    ...(tile?{cell:{area:key,...tile}}:{}),
  })
  q.phase='battle'
}

export function exitStory(s:GameState){
  if(!s.dungeonStory||s.combat||s.road||s.dungeonStory.id!==s.location)return
  const entry=getArea(s,layerKey(s.location,0))
  const exit=findKind(entry,'exit')
  if(exit)placeAt(s,entry,exit.x,exit.y)
  if(s.dungeonStory.phase==='complete')delete s.dungeonStory
}
