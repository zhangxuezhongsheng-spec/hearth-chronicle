import {expect,it} from 'vitest'
import {newGame} from '@/engine/state'
import {enterLocation,getArea,placeAt,canTravelHere,walkable} from '@/engine/grid'

it.each([
 ['tidehaven','docks','market',0,11],
 ['coast_ferry','ferry','village',0,12],
 ['coral_bay','docks','town',17,0],
 ['canglue','gate','market',2,9],
 ['ashport','port','market',12,0],
 ['quanzhou','fanfang','shibo',13,0],
 ['pingjiang','shuixiang','zhifang',12,17],
] as const)('%s spawns on a clear road connected to the port',(town,port,district,x,y)=>{
 const state=newGame({name:'巡路',race:'human',classId:'rogue',birthplace:'tidehaven',seed:838})
 state.location=town
 enterLocation(state)
 const key=town+'/'+district
 expect(state.position?.area).toBe(key)
 expect(canTravelHere(state)).toBe(true)
 const area=getArea(state,key),w=area.width
 const start=state.position!.y*w+state.position!.x
 expect(area.cells[start]?.kind).toBe('gate')
 const step=state.position!.x<w/2?1:-1
 for(let i=1;i<=5;i++){
  const c=area.cells[start+i*step]!
  expect(walkable(c)&&!c.bldg, key+' step '+i+' '+c.kind).toBe(true)
 }
 const seen=new Set([start])
 for(const n of seen)for(const m of [n-w,n+w,n-1,n+1]){
  if(Math.abs(n%w-m%w)>1)continue
  const c=area.cells[m]
  if(c&&walkable(c))seen.add(m)
 }
 expect([...seen].some(n=>area.cells[n]?.link?.area===town+'/'+port)).toBe(true)
 expect(area.cells.some(c=>c.kind==='board')).toBe(true)
 const dock=getArea(state,town+'/'+port)
 expect(dock.cells.some(c=>c.kind==='gate')).toBe(false)
 placeAt(state,dock,x,y)
 expect(canTravelHere(state)).toBe(false)
})



