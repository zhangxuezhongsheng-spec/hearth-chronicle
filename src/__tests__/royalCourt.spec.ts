import {it,expect} from 'vitest'
import {settlementArea,walkable} from '@/engine/grid'
import {findSmoothPath} from '@/engine/freeMove'

it('keeps palace security and a return path from all wings',()=>{
 const a=settlementArea('dawnlight/palace')!
 expect(a.zone).toBe('palace')
 const gate=settlementArea('dawnlight/gate')!
 const entry=gate.cells.find(c=>c.link?.area===a.key)!.link!
 const out=a.cells[entry.y*a.width+entry.x]!.link!
 expect(gate.cells[out.y*gate.width+out.x]!.link).toEqual(entry)
 for(const [x,y] of [[16,4],[5,5],[27,4],[5,16],[27,16],[8,21],[24,21]] as const){
  expect(findSmoothPath(a,{x:entry.x+.5,y:entry.y+.5},{x:x+.5,y:y+.5},{allowGoalSnap:false})).not.toBeNull()
 }
 const seen=new Set([entry.y*a.width+entry.x])
 for(const i of seen)for(const k of [i-1,i+1,i-a.width,i+a.width])if(walkable(a.cells[k]))seen.add(k)
 expect(seen.size).toBe(a.cells.filter(c=>walkable(c)).length)
})
