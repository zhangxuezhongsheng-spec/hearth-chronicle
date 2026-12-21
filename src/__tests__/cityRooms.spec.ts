import {it,expect} from 'vitest'
import {settlementArea,blockKeys,walkable} from '@/engine/grid'
it('connects the entrances, beds and service tiles of the three street cities',()=>{
 let rooms=0, stairs=0
 for(const city of ['rivervale','dawnlight','soriel'])for(const key of blockKeys(city)){
  const a=settlementArea(key)!
  if(!a?.indoor&&key!=='dawnlight/palace')continue
  rooms++
  const w=a.width,start=a.cells.findIndex(c=>c.link)
  expect(start,key).toBeGreaterThan(-1)
  const seen=new Set([start])
  for(const i of seen)for(const j of [i-1,i+1,i-w,i+w])if(walkable(a.cells[j])&&Math.abs(i%w-j%w)<=1)seen.add(j)
  a.cells.forEach((c,i)=>{
   if(c.link||walkable(c)&&!['floor','carpet'].includes(c.kind))expect.soft(seen.has(i),key+' '+c.kind+' '+i).toBe(true)
   if(c.dir==='up'&&c.link){
    stairs++
    const b=settlementArea(c.link.area)!
    expect(b.cells[c.link.y*b.width+c.link.x]?.link).toEqual({area:key,x:i%w,y:Math.floor(i/w)})
   }
  })
 }
 expect(rooms).toBe(42) // Outdoor services no longer create separate rooms.
 expect(stairs).toBe(5)
})

