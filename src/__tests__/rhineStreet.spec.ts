import {it,expect} from 'vitest'
import {blockKeys,settlementArea,getArea,walkable} from '@/engine/grid'
import {findSmoothPath} from '@/engine/freeMove'
import {newGame} from '@/engine/state'
it('links Rhineburg districts, landmarks and rooms without breaking access',()=>{
 const state=newGame({name:'旅人',race:'human',classId:'fighter',birthplace:'rhineburg',seed:303})
 let buildings=0,landmarks=0
 for(const key of blockKeys('rhineburg')){
  const a=settlementArea(key)!
  const live=getArea(state,key)
  buildings+=new Set(a.cells.map(c=>c.bldg?.id).filter(Boolean)).size
  const w=a.width,start=a.cells.findIndex(c=>c.link||c.kind==='gate')
  if(!a.indoor){
   const seen=new Set([start])
   for(const i of seen){
    for(const n of [i-w,i+w,i-1,i+1]){
     if(Math.abs(i%w-n%w)<=1 && walkable(a.cells[n]))seen.add(n)
    }
   }
   expect.soft(a.cells.flatMap((c,i)=>walkable(c)&&!seen.has(i)?[[i%w,Math.floor(i/w)]]:[]),key).toEqual([])
  }
  const point=(i:number)=>({x:i%w+.5,y:Math.floor(i/w)+.5})
  live.cells.forEach((c,i)=>{if(c.kind==='lot')expect(findSmoothPath(live,point(start),point(i),{allowGoalSnap:false})).not.toBeNull()})
  a.cells.forEach((c,i)=>{
   if(c.kind.startsWith('lm_'))landmarks++
   if(c.link){
    const b=settlementArea(c.link.area)!
    expect.soft(b.cells[c.link.y*b.width+c.link.x]?.link?.area,key+' '+i).toBe(key)
   }
   if(c.link||c.kind.startsWith('lm_')||['stable','lot','stall','bed','gate','chest'].includes(c.kind))
    expect.soft(findSmoothPath(a,point(start),point(i),{allowGoalSnap:false}),key+' '+i+' '+c.kind).not.toBeNull()
  })
 }
 expect(blockKeys('rhineburg')).toHaveLength(25)
 expect(buildings).toBe(94)
 expect(landmarks).toBe(5)
})

