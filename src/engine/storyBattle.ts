import type { GameState } from './types'
import { startCombat } from './combat'
import { findKind, generateLayer, storeArea, layerKey, placeAt, getArea } from './grid'
import { locationById } from './data'
import { withRng } from './state'
import { inDarkness } from './light'
import { chapterName } from './dungeonStory'

export function beginStoryFight(s:GameState){
  const q=s.dungeonStory
  if(!q||q.id!==s.location||s.road||s.combat||q.phase!=='ready'||(!q.foes?.length&&!q.opponent))throw Error('目前沒有待開始的戰鬥')
  const target=q.opponent?s.npcs?.[q.opponent]:undefined
  if(q.opponent&&(!target||target.dead||!target.hostile||s.party.some(c=>c.id===q.opponent)))throw Error('當事人已離場')
  const loc=locationById(q.id)
  const layer=q.chapter+1
  const key=layerKey(q.id,layer)
  const area=s.areas?.[key]??withRng(s,r=>generateLayer(s,loc,layer,r))
  storeArea(s,area)
  const boss=q.kind==='boss'
  const tile=boss?findKind(area,'boss'):null
  if(boss&&!tile)throw Error('本層缺少層主，請檢查遭遇表')
  startCombat(s,target?[]:q.foes,{npcs:target?[target.id]:undefined,scene:loc.name+' · '+chapterName(q),deploy:true,dark:inDarkness(s,area),
    ...(tile?{cell:{area:key,...tile}}:{})})
  q.phase='battle'
}

export function exitStory(s:GameState){
  if(!s.dungeonStory||s.combat||s.road||s.dungeonStory.id!==s.location)return
  const entry=getArea(s,layerKey(s.location,0))
  const exit=findKind(entry,'exit')
  if(exit)placeAt(s,entry,exit.x,exit.y)
  if(s.dungeonStory.phase==='complete')delete s.dungeonStory
}
