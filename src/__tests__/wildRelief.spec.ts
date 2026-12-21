import {expect,it} from 'vitest'
import {Scene} from 'three'
import {relief} from '../components/tabletop/wildLandscape.js'
import {worldPhysics} from '../components/tabletop/worldPhysics.js'
import {outskirtsLayoutArea,walkable} from '@/engine/grid'
import {locationById} from '@/engine/data'
import outskirts from '@data/world/outskirts.json'

it.each(Object.keys(outskirts.maps))('%s keeps collision and terrain aligned on both walking axes',async town=>{
 const area=outskirtsLayoutArea(locationById(town))!
 const scene=new Scene()
 const floor=relief(area)
 const physics=worldPhysics(scene,area,floor,walkable,undefined,[])
 const errors:string[]=[]
 try{
  await physics.ready
  area.cells.forEach((cell,n)=>{
   const x=n%area.width-16,z=Math.floor(n/area.width)-10
   if(physics.blocked(x,z)===walkable(cell)||!Number.isFinite(floor(z,x)))errors.push('cell '+n)
   if(cell.kind==='bridge'&&floor(z,x)!==0)errors.push('bridge '+n)
   if(!walkable(cell))return
   for(const [dx,dz] of [[1,0],[0,1]] as const){
    if(dx&&n%area.width===area.width-1)continue
    if(walkable(area.cells[n+dx+dz*area.width])&&physics.sweep(x,z,x+dx,z+dz))errors.push('path '+n)
   }
  })
 }finally{physics.dispose()}
 expect(errors).toEqual([])
})
