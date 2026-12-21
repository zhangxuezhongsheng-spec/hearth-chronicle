import {it,expect} from 'vitest'
import {newGame} from '../engine/state'
import {getArea,walkable} from '../engine/grid'
import {buildMoon} from '../components/tabletop/silverQuarter.js'
import {buildWorld} from '../components/tabletop/worldQuarter.js'
import {worldCity} from '../components/tabletop/worldCities.js'
import data from '../../data/world/maps.json'
it('builds every regional street with finite geometry and its planned building groups',()=>{
 const s=newGame({name:'旅人',race:'human',classId:'fighter',birthplace:'soriel',seed:1991} as any)
 let count=0,total=0
 for(const [town,m] of Object.entries(data.maps)){
 if(!worldCity(town))continue
 for(const b of m.blocks){
 if('indoor' in b&&b.indoor)continue
 const area=getArea(s,town+'/'+b.id),boxes:number[]=[],roofs:any[]=[]
 if(town!=='silvermoon'){
   const {cells,width}=area
   const start=cells.findIndex(c=>walkable(c)&&(town!=='pingjiang'||c.kind==='bridge'))
   expect(start).toBeGreaterThan(-1)
   const seen=new Set([start])
   for(const i of seen)for(const j of [i-width,i+width,i-1,i+1])
    if(Math.abs(i%width-j%width)<=1&&walkable(cells[j]))seen.add(j)
   const missed=cells.filter((c,i)=>walkable(c)&&!seen.has(i))
   for(const c of cells){
    if(!c.link)continue
    const dst=getArea(s,c.link.area)
    const ret=dst.cells[c.link.y*dst.width+c.link.x]
    expect(walkable(ret),area.key+' to '+c.link.area).toBe(true)
    expect(ret?.link?.area,area.key+' return from '+c.link.area).toBe(area.key)
   }
   expect.soft(missed,area.key+JSON.stringify(missed.slice(0,2))).toHaveLength(0)
 }
 const B=(...args:number[])=>{if(!args.every(Number.isFinite))throw Error(area.key+': '+args.join(','));boxes.push(args[0])}
 const build=town==='silvermoon'?buildMoon:buildWorld
 const result=build({area,B,boxes,roofs,label:()=>({scale:{setScalar(){}}}),tub:()=>{},flowers:()=>{},pick:(a:number[])=>a[0],rand:()=>.5})
 for(let i=0;i<area.height;i++)expect(Number.isFinite(result.floor(i-10))).toBe(true)
 const ids=new Set(area.cells.flatMap(c=>c.bldg?[c.bldg.id]:[]))
 expect(roofs.length,area.key).toBeGreaterThanOrEqual(ids.size)
 expect(ids.size,area.key).toBeGreaterThan(0)
 total+=ids.size;count++
 }}
 console.log(count,total)
 expect(count).toBe(68)
})


