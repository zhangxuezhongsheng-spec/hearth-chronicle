import type { GameState, NpcRecord } from './types'
import { generateNpc, characterFor, npcTitle } from './npcs'
import { raceName, genderName } from './data'
import { player } from './state'
import type { Rng } from './rng'

// Rules constrain settlement; the narrator invents the actual situation.
const families={
  battle:['當地敵群','敵對冒險者'],
  chest:['直接獎勵','機關獎勵','隱藏獎勵'],
  stranger:['普通冒險者','傷者','迷途者','競爭者','求助者','情報人','尋寶人','逃亡者'],
  mystery:['詛咒','陷阱','環境危機','行商','異常現象','古代機關','幻覺','儀式','時空異變','遺跡線索','兩難處境'],
  refuge:['休整','補給','庇護','祝福'],
} as const
type Family=keyof typeof families
export type Kind=Family|'boss'|'find'|'hazard'
export type Rule=typeof families[Family][number]
export interface Scene {
  rule:Rule
  dc?:number
  npcId?:string
  price?:number
}
export function drawScene(s:GameState,rng:Rng,last:Kind,used:Rule[],chapter:number){
  const kind=rng.pick((Object.keys(families) as Family[]).filter(k=>k!==last))
  const options:Rule[]=[...families[kind]]
  const fresh=options.filter(x=>!used.includes(x))
  const rule=rng.pick(fresh.length?fresh:options)
  const scene:Scene={rule}
  if(rule==='機關獎勵'||rule==='隱藏獎勵')scene.dc=rng.pick([10,14,18])
  if(rule==='行商')scene.price=20+chapter*10
  let npc:NpcRecord|undefined
  if(kind==='stranger'||rule==='敵對冒險者'||rule==='行商'){
    // Stage generation on a detached registry until both model calls succeed.
    npc=generateNpc({...s,npcs:{...s.npcs}},rng,{
      level:Math.max(1,player(s).level+rng.int(-1,1)),
      class:rule==='傷者'&&rng.int(0,1)?'cleric':undefined
    },'folio')
    scene.npcId=npc.id
    if(rule==='傷者'){
      npc.character=characterFor(s,npc)
      npc.character.hp=Math.max(1,Math.floor(npc.character.maxHp*.45))
    }
    if(rule==='敵對冒險者')npc.hostile=true
  }
  return {kind,scene,npc}
}
export function describeNpc(n?:NpcRecord){
  if(!n)return
  return {姓名:n.name,職業:npcTitle(n),等級:n.level,種族:raceName(n.race),性別:genderName(n.gender),
    性格:n.personality,外表:n.appearance,狀態:n.hostile?'敵對':n.character&&n.character.hp<n.character.maxHp?'受傷':'非敵對'}
}
export const judgeRules='額外回傳 intent 欄位，依玩家實際行動分類：attack 主動襲擊眼前人物，open 取走或開啟獎勵，search 主動調查可疑之處，buy 確認購買行商藥劑，leave 明確略過事件，other 其他。假設、否定、威嚇、救治、詢價都不是攻擊或購買。人物談崩引發戰鬥用 fight，直接對在場人物動手用 attack。機關獎勵按手段選屬性。隱藏獎勵須主動搜查，單純經過不可視作搜查。詛咒發作用 curse。'
export const narrativeRules='額外回傳 title，為當前場景依正文取四至十字短標題，不能劇透隱藏獎勵。規則僅限制玩法，不要照抄規則名稱。依地形、章節、前情與變化因子創作新的成因、環境細節、動機與後果，銜接前文。未轉場時沿用當事人。遇人必須使用給定姓名、身分、傷勢和立場，不可虛構替代對象或新增可互動人物。新獎勵場景僅鋪陳，直接獎勵可直接取走，機關獎勵呈現阻礙，隱藏獎勵只描寫自然的異常細節，未成功前不可揭示。行商按標價提供一瓶微弱治療藥劑。對方轉為敵對時以敵群和本回合結算為準，保留原身分。先寫上個行動的結算，再描寫新場景。'
