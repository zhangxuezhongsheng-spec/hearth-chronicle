import {expect,it} from 'vitest'
import {Matrix4} from 'three'
import maps from '@data/world/maps.json'
import {settlementArea,walkable} from '@/engine/grid'
import {buildGates} from '../components/tabletop/cityGates.js'

it('models every city exit and groups adjacent exit tiles',()=>{
 const towns=new Set<string>()
 let count=0
 for(const [town,city] of Object.entries(maps.maps))for(const block of city.blocks){
  if(('indoor' in block&&block.indoor)||town==='dawnlight'&&block.id==='palace')continue
  const key=town+'/'+block.id
  const area=settlementArea(key)!
  const boxes:[Matrix4,number][]=[]
  function B(x:number,y:number,z:number,w:number,h:number,d:number,c:number,a=0){
   if(![x,y,z,w,h,d,c,a].every(Number.isFinite)||Math.min(w,h,d)<=0)throw Error(key)
   boxes.push([new Matrix4().makeRotationZ(a).setPosition(x,y,z),c])
  }
  const gates=buildGates(area,()=>0,B,boxes)
  const cells=area.cells.filter(c=>c.kind==='gate')
  expect(gates.reduce((n:number,g:{span:number})=>n+g.span,0),key).toBe(cells.length)
  if(!cells.length)continue
  expect(cells.every(c=>walkable(c)),key).toBe(true)
  expect(boxes.length,key).toBeGreaterThan(0)
  if(key==='rivervale/bank')expect(gates.length).toBe(2)
  if(key==='tidehaven/market')expect(gates.length).toBe(1)
  towns.add(town)
  count+=gates.length
 }
 expect(towns.size).toBe(33)
 expect(count).toBe(34)
})

