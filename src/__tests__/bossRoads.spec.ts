import {it,expect} from 'vitest'
import {specialMaps,enemies} from '@/engine/data'
import {ALL_WORLD_BOSSES} from '@/engine/worldBoss'
import {newGame} from '@/engine/state'
import {getArea,walkable} from '@/engine/grid'
import {bossRelief} from '../components/tabletop/bossRelief.js'

const state=newGame({name:'Scout',race:'human',classId:'rogue',birthplace:'rivervale',seed:78})
it.each(ALL_WORLD_BOSSES)('$specialMapId connects all encounters and camps with continuous terrain', boss=>{
 const def=specialMaps[boss.specialMapId]!
 expect(def.bosses?.[0]?.group).toEqual(boss.group)
 for(const [id] of boss.group)expect(enemies[id],id).toBeTruthy()
 const area=getArea(state,'sm/'+boss.specialMapId)
 const {cells,width:w}=area
 const floor=bossRelief(area)
 const at=(i:number)=>floor(Math.floor(i/w)-10,i%w-16)
 const start=def.entry!.x+def.entry!.y*w
 const seen=new Set([start])
 let maxSlope=0,high=0
 for(const i of seen){
  high=Math.max(high,at(i))
  for(const j of [i-1,i+1,i-w,i+w]){
   if(Math.abs(j%w-i%w)>1||!walkable(cells[j]))continue
   maxSlope=Math.max(maxSlope,Math.abs(at(i)-at(j)))
   seen.add(j)
  }
 }
 expect(maxSlope).toBeLessThan(.45)
 expect(high).toBeGreaterThan(.7)
 expect(cells[boss.at.x+boss.at.y*w]?.kind).toBe('boss')
 expect(cells.flatMap((c,i)=>walkable(c)&&!seen.has(i)?[i]:[])).toEqual([])
 expect(cells.flatMap((c,i)=>c.kind==='bridge'&&at(i)!==0?[i]:[])).toEqual([])
 expect(cells.some(c=>c.kind==='link'||c.kind==='exit')).toBeTruthy()
})
