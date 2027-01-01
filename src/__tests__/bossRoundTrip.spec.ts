import {expect,it} from 'vitest'
import {WORLD_BOSSES} from '@/engine/worldBoss'
import {newGame} from '@/engine/state'
import {crossLink,enterLocation,getArea,placeAt,move} from '@/engine/grid'
import {specialMaps} from '@/engine/data'

it.each(WORLD_BOSSES)('$townId: return through the same gate and trigger the named boss', b=>{
 const s=newGame({name:'Scout',race:'human',classId:'fighter',birthplace:b.townId,seed:78})
 enterLocation(s)
 const key=b.townId+'/outskirts'
 const gate=specialMaps[b.specialMapId]!.connections!.find(c=>c.to.area===key)!.to
 const out=getArea(s,key)
 placeAt(s,out,gate.x,gate.y)
 crossLink(s)
 const target='sm/'+b.specialMapId
 expect(s.position?.area).toBe(target)
 crossLink(s)
 expect(s.position).toMatchObject({area:key,x:gate.x,y:gate.y})
 crossLink(s)
 const a=getArea(s,target)
 placeAt(s,a,b.at.x,b.at.y+1)
 const fight=move(s,0,-1).combat
 expect(fight?.combatants.some(c=>c.defId===b.id&&c.headliner)).toBe(true)
})
