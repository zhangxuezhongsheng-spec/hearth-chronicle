import {it,expect} from 'vitest'
import {newGame,migrate} from '../engine/state'
import {getArea,placeAt,crossLink,currentFacilityKind,walkable} from '../engine/grid'
it('keeps workshops outdoors and the moon court traversable even after a pass expires',()=>{
 const s=newGame({name:'森',race:'elf',classId:'ranger',birthplace:'silvermoon',seed:909})
 s.location='silvermoon'
 const [gate,market,noble,palace,hall]=['gate','market','noble','palace','moon_hall'].map(id=>getArea(s,'silvermoon/'+id))
 const streets=[gate,market,noble,palace].flatMap(a=>a.cells)
 expect(streets.filter(c=>c.kind==='stall')).toHaveLength(10)
 expect(streets.filter(c=>c.kind==='fountain')).toHaveLength(7)
 for(const [x,y,k] of [[36,22,'smithy'],[14,15,'shop']] as const){
  placeAt(s,gate,x,y)
  expect(currentFacilityKind(s)).toBe(k)
  expect(gate.cells[y*45+x].link).toBeUndefined()
 }
 s.position={area:'silvermoon/gate_s_in',x:2,y:1}
 s.flags['opened:silvermoon/gate_s_in:7,5']=true
 migrate(s)
 expect(s.position.area).toBe(gate.key)
 expect(getArea(s,gate.key).cells[16*45+15].kind).toBe('floor')
 s.palacePass={silvermoon:s.time.day}
 placeAt(s,palace,22,12)
 crossLink(s)
 expect(s.position.area).toBe(hall.key)
 const seen=new Set<number>(),q=[30*39+19]
 while(q.length){
  const i=q.pop()!
  if(seen.has(i)||!walkable(hall.cells[i]))continue
  seen.add(i)
  q.push(i-1,i+1,i+39,i-39)
 }
 expect(seen.size).toBe(hall.cells.filter(c=>walkable(c)).length)
 s.palacePass={}
 placeAt(s,hall,19,30)
 crossLink(s)
 expect(s.position.area).toBe(palace.key)
})
