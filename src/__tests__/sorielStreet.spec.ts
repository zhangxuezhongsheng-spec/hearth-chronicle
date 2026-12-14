import {expect, it} from 'vitest'
import {getArea,enterLocation} from '@/engine/grid'
import {findSmoothPath} from '@/engine/freeMove'
import {newGame} from '@/engine/state'
import {sorielFloor} from '@/components/tabletop/sorielQuarter.js'

it('routes from each Soriel arrival to every service, landmark and house lot across continuous flights',()=>{
 const state=newGame({name:'旅人',race:'human',classId:'fighter',birthplace:'soriel',seed:303})
 enterLocation(state)
 let doors=0
 for(const key of ['pilgrim','market','sanctum','harbor']){
  const area=getArea(state,'soriel/'+key)
  const point=(i:number)=>({x:i%area.width+.5,y:Math.floor(i/area.width)+.5})
  const start=area.cells.findIndex(c=>key==='pilgrim'?c.kind==='gate':c.link?.area==='soriel/pilgrim')
  expect(start).toBeGreaterThanOrEqual(0)
  area.cells.forEach((c,i)=>{
   if(!c.link && !c.kind.startsWith('lm_') && !['stall','lot','chest'].includes(c.kind))return
   expect(findSmoothPath(area,point(start),point(i),{allowGoalSnap:false}),key+' '+i+' '+c.kind).not.toBeNull()
   if(c.link && c.bldg)doors++
  })
  for(let j=1;j<area.height*12;j++){
   const z=j/12-10
   const dy=sorielFloor(key,z-1/12)-sorielFloor(key,z)
   expect(dy>=0 && dy<.051).toBe(true)
  }
 }
 expect(doors).toBe(19)
})
