import {expect,it} from 'vitest'
import {outskirtsLayoutArea,walkable} from '@/engine/grid'
import {locationById} from '@/engine/data'
import outskirts from '@data/world/outskirts.json'

it.each(Object.keys(outskirts.maps))('%s has connected outdoor trails and accessible encounter sites',town=>{
 const area=outskirtsLayoutArea(locationById(town))!
 const {cells,width}=area
 const start=cells.findIndex(c=>c.kind==='exit')
 expect(start).toBeGreaterThanOrEqual(0)
 const seen=new Set([start])
 for(const n of seen)for(const m of [n-1,n+1,n-width,n+width]){
  if(Math.abs(m%width-n%width)<=1&&walkable(cells[m]))seen.add(m)
 }
 expect(seen.size).toBe(cells.filter(walkable).length)
 expect(cells.filter(c=>c.kind==='trail'||c.kind==='bridge').length).toBeGreaterThan(12)
})
