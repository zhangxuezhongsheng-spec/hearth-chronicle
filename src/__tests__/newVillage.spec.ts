import {heightAt} from '../components/tabletop/lanePlan.js'
import {findSmoothPath} from '../engine/freeMove'
import {it,expect} from 'vitest'
import {newGame} from '../engine/state'
import {startJourney,finishJourney} from '../engine/road'
import {buildWorldGraph} from '../components/worldmap/worldMapData'
import {peopleHere} from '../engine/population'
import {crossLink,currentArea,placeAt} from '../engine/grid'
it('village doors',()=>{
 const s=newGame({name:'旅人',race:'human',classId:'fighter',birthplace:'soriel',seed:1991} as any)
 const v='novice_village'
 const graph=buildWorldGraph()
 expect(graph.nodeMap.get(v)?.name).toBe('新手村')
 expect(graph.routes.filter(r=>r.a.id===v||r.b.id===v)).toHaveLength(3)
 startJourney(s,v)
 finishJourney(s)
 expect(s.location).toBe(v)
 const a=currentArea(s)
 expect(a.cells[21*a.width+16]?.kind).toBe('gate')
 const doors=a.cells.flatMap((c,i)=>c.doorKind?[i]:[])
 for(const [x,z] of [[-9,21],[-9,25],[-2,20],[18,0],[28,0],[30,20],[19,12],[0,10]] as const)
   expect(findSmoothPath(a,{x:16.5,y:21.5},{x:x+16.5,y:z+10.5},{allowGoalSnap:false})?.length).toBeGreaterThan(0)
 // The smith and general merchant now trade outside, without a room transition.
 expect(doors.map(i=>a.cells[i]!.doorKind).sort()).toEqual(
  ['guild','temple','tailor','jeweler','tavern','informant','magic','brothel','inn','bank'].sort())
 for(const kind of ['smithy','shop'])expect(a.cells.some(c=>c.kind===kind&&!c.link)).toBe(true)
 for(const i of doors){
 const x=i%a.width,y=Math.floor(i/a.width)
 const path=findSmoothPath(a,{x:16.5,y:21.5},{x:x+.5,y:y+.5},{allowGoalSnap:false})
 expect(path?.length,a.cells[i]?.name).toBeGreaterThan(0)
 placeAt(s,a,x,y);crossLink(s,{x,y}); expect(currentArea(s).indoor).toBeTruthy();peopleHere(s); crossLink(s); expect(currentArea(s).key).toBe(a.key)
 }
 expect(Object.values(s.npcs??{}).filter(n=>n.location===s.location)).toHaveLength(20)
},60000)


it('terrace ends at the masonry and both staircases descend one tread at a time',()=>{
 for(const [x,z] of [[-6,25],[-6,26],[-2,18],[0,20],[-9,27]]) expect(heightAt(z,x)).toBe(0)
 expect(heightAt(21,-9)).toBeCloseTo(2.16)
 for(let i=0;i<12;i++){
  expect(heightAt(20,-4.5+(i+.5)/3)).toBeCloseTo(2.07-i*.18)
  expect(heightAt(23.5+(i+.5)/4,-9)).toBeCloseTo(2.07-i*.18)
 }
})
