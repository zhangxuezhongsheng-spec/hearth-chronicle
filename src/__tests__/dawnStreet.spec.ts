import {it, expect} from 'vitest'
import {settlementArea} from '@/engine/grid'
import {findSmoothPath} from '@/engine/freeMove'
import {sorielFloor} from '@/components/tabletop/sorielQuarter.js'

it('keeps both capitals’ landmarks and stables on their interactive tiles before story filtering',()=>{
 const sites: [string,number,number,string][]=[
  ['dawnlight/gate',16,11,'lm_dawn_sanctum'],['dawnlight/gate',23,6,'lm_healers_academy'],
  ['dawnlight/gate',27,22,'lm_maid_cafe'],['dawnlight/gate',4,6,'lm_odd_tower'],
  ['soriel/sanctum',17,9,'lm_holy_ring_cathedral'],['soriel/sanctum',7,14,'lm_judgment_cloister'],
  ['soriel/pilgrim',25,20,'lm_pilgrim_bath'],['soriel/harbor',5,8,'stable'],['dawnlight/gate',21,28,'stable']
 ]
 for(const [key,x,y,kind] of sites){
  const a=settlementArea(key)!
  expect(a.cells[y*a.width+x]?.kind,key+' '+kind).toBe(kind)
 }
})

it('connects the south gate to all Dawnlight services, lots, chests and special landmarks',()=>{
 const a=settlementArea('dawnlight/gate')!
 expect(new Set(a.cells.map(c=>c.bldg?.id).filter(Boolean)).size).toBe(36)
 expect(a.cells.filter(c=>c.kind==='stall')).toHaveLength(8)
 expect(a.cells.filter(c=>c.link)).toHaveLength(20)
 a.cells.forEach((c,i)=>{
  if(!c.link&&!c.kind.startsWith('lm_')&&!['stall','stable','lot','chest','manor','board','well','fountain'].includes(c.kind))return
  const goal={x:i%a.width+.5,y:Math.floor(i/a.width)+.5}
  const offsets=['manor','board','well','fountain'].includes(c.kind)?[[1,0],[0,1],[-1,0],[0,-1]]:[[0,0]]
  expect(offsets.some(([dx,dy])=>findSmoothPath(a,{x:15.5,y:30.5},{x:goal.x+dx!,y:goal.y+dy!},{allowGoalSnap:false})),c.kind+' '+i).toBe(true)
 })
 for(let i=1;i<a.height*12;i++){
  const z=i/12-10
  expect(Math.abs(sorielFloor('gate',z-1/12)-sorielFloor('gate',z))).toBeLessThan(.083)
 }
})

