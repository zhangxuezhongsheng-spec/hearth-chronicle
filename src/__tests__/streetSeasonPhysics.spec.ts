import {expect,it} from 'vitest'
import {Scene} from 'three'
import {worldPhysics,streetDebris} from '../components/tabletop/worldPhysics.js'
import {settlementArea,walkable} from '@/engine/grid'
import maps from '@data/world/maps.json'

it('blocks street walls while leaving steps and landings traversable in every city',async()=>{
 const scene=new Scene()
 const failures:string[]=[]
 for(const [town,city] of Object.entries(maps.maps))for(const block of city.blocks){
  if(('indoor' in block&&block.indoor)||town==='dawnlight'&&block.id==='palace')continue
  const area=settlementArea(town+'/'+block.id)!
  const p=worldPhysics(scene,area,(z:number)=>z*.2,walkable,undefined,[])
  try{
   await p.ready
   area.cells.forEach((cell,i)=>{
    const x=i%area.width-16,z=Math.floor(i/area.width)-10
    if(p.blocked(x,z)===walkable(cell))failures.push(town+' '+i)
    if(walkable(cell)&&i>=area.width&&walkable(area.cells[i-area.width])&&p.sweep(x,z,x,z-1))failures.push(town+' stairs '+i)
   })
  }finally{p.dispose()}
 }
 expect(failures.slice(0,10)).toEqual([])
 expect(scene.children.length).toBe(0)
},30000)

it('prevents tunnelling through novice village railings',async()=>{
 const p=worldPhysics(new Scene(),{key:'novice_village/gate',width:3,height:1,cells:[1,1,1]},()=>0,()=>true,undefined,[[-15,-10,.26,.71]])
 try{
  await p.ready
  expect(p.sweep(-16,-10,-14,-10)).toBe(true)
  expect(p.sweep(-16,-10,-15.4,-10)).toBe(false)
 }finally{p.dispose()}
})

it('uses physical snow in cold winters and keeps desert dust',()=>{
 expect(streetDebris('soriel',{season:'winter',snow:.9})[5]).toBe('snow')
 expect(streetDebris('sunscorch',{season:'winter',snow:0})[5]).toBe('sand')
 expect(streetDebris('greyrock',{season:'summer'})[5]).toBe('leaf')
})
