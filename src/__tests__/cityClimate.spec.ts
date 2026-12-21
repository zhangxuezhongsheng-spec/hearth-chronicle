import {expect,it} from 'vitest'
import maps from '@data/world/maps.json'
import {settlementArea} from '@/engine/grid'
import {cityClimate,dressVerge} from '../components/tabletop/cityClimate.js'
import {seasonCrown} from '../components/tabletop/seasonFlora.js'

it('builds four seasonal ground passes for every outdoor district without mutating navigation',()=>{
 let districts=0
 for(const [town,map] of Object.entries(maps.maps))for(const block of map.blocks){
  if(('indoor' in block && block.indoor)||town==='dawnlight'&&block.id==='palace')continue
  const key=town+'/'+block.id
  const area=settlementArea(key)!
  const before=area.cells.map(c=>c.kind)
  const colors=new Set<number>()
  for(const season of ['spring','summer','autumn','winter']){
   const climate=cityClimate(key,season)!
   expect(climate,key).toBeTruthy()
   colors.add(climate.turf[1]!)
   dressVerge(area,climate,(...v:number[])=>{
    if(!v.every(Number.isFinite))throw Error(key+' invalid geometry')
   },()=>0)
  }
  expect(colors.size,key).toBe(4)
  expect(area.cells.map(c=>c.kind)).toEqual(before)
  districts++
 }
 expect(districts).toBeGreaterThanOrEqual(81)
})

it('retains snow on alpine slopes but not at the oasis; winter trees lose foliage',()=>{
 expect(cityClimate('snowridge/main','summer')!.snow).toBeGreaterThan(0)
 expect(cityClimate('stilltide_oasis/main','winter')!.snow).toBe(0)
 function coverage(season:string){
  const points=new Set<number>()
  seasonCrown((_w:number,_h:number,draw:Function)=>draw((x:number,y:number)=>points.add(Math.floor(y)*176+Math.floor(x))),0,cityClimate('dawnlight/gate',season)!)
  return points.size
 }
 expect(coverage('summer')).toBeGreaterThan(coverage('winter'))
})
