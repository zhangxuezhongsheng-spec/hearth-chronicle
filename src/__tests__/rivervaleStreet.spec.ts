import {it,expect} from 'vitest'
import {newGame} from '../engine/state'
import {getArea,crossLink,placeAt,walkable,currentArea} from '../engine/grid'
import {findSmoothPath} from '../engine/freeMove'
import {arrive} from '../engine/travel'
import {bridgeHeight} from '../components/tabletop/riverQuarter.js'

it('Rivervale streets, quays, upper district and nine interiors',()=>{
 const s=newGame({name:'旅人',race:'human',classId:'fighter',birthplace:'soriel',seed:1991} as any)
 s.location='rivervale'
 arrive(s,{gate:false})
 let doors=0
 for(const id of ['bank','upper']){
  const a=getArea(s,'rivervale/'+id)
  const w=a.width
  const start=a.cells.findIndex(c=>id==='bank'?c.kind==='gate':c.link?.area==='rivervale/bank')
  expect(start).toBeGreaterThan(0)
  const seen=new Set([start])
  for(const i of seen)for(const j of [i+1,i-1,i-w,i+w])if(walkable(a.cells[j]))seen.add(j)
  const missing=a.cells.flatMap((c,i)=>walkable(c)&&!seen.has(i)?[[i%w,Math.floor(i/w),c.kind]]:[])
  expect(missing).toEqual([])
  for(const [i,c] of a.cells.entries()){
   if(!c.link)continue
   const x=i%w,y=Math.floor(i/w)
   expect(findSmoothPath(a,{x:start%w+.5,y:Math.floor(start/w)+.5},{x:x+.5,y:y+.5},{allowGoalSnap:false}),c.name).not.toBeNull()
   placeAt(s,a,x,y);crossLink(s,{x,y})
   expect(currentArea(s).key).toBe(c.link.area)
   if(c.doorKind){doors++;expect(currentArea(s).indoor).toBeTruthy()}
   crossLink(s)
   expect(currentArea(s).key).toBe(a.key)
  }
 }
 expect(doors).toBe(9)
 expect(bridgeHeight(14,11)).toBeCloseTo(1.18)
 expect(bridgeHeight(6.5,11)).toBe(0)
 expect(bridgeHeight(21.5,11)).toBeCloseTo(0)
},60000)
