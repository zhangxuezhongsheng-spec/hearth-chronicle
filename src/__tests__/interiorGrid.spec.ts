import maps from '@data/world/maps.json'
import {it,expect} from 'vitest'
import {settlementArea,walkable} from '@/engine/grid'
it('keeps expanded service rooms connected from their original door',()=>{
 const failures:string[]=[]
 let count=0
 for(const [town,city] of Object.entries(maps.maps)) for(const b of city.blocks){
  if(!('indoor' in b && b.indoor))continue
  const key=town+'/'+b.id
  const a=settlementArea(key)!
  const w=a.width
  if(w===b.grid[0]!.length)continue
  count++
  const seen=new Set([a.cells.findIndex(c=>c.link)])
  for(const i of seen)for(const j of [i-1,i+1,i-w,i+w])if(walkable(a.cells[j])&&Math.abs(i%w-j%w)<=1)seen.add(j)
  a.cells.forEach((c,i)=>{
   if((i%w>=b.grid[0]!.length-1 || c.kind!=='floor')&&walkable(c)&&!seen.has(i)) failures.push(key+' '+c.kind+' '+i%w+','+Math.floor(i/w))
  })
 }
 expect(failures.slice(0,20)).toEqual([])
 expect(count).toBeGreaterThan(230)
})

