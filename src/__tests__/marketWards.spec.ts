import {it,expect} from 'vitest'
import {newGame} from '../engine/state'
import {effectiveKind,getArea,walkable,settlementArea} from '../engine/grid'
import {migrateMarketWards} from '../engine/marketWards'
import data from '../../data/world/maps.json'
import lore from '../../data/world/landmarks.json'
const fresh=()=>newGame({name:'旅人',race:'human',classId:'fighter',birthplace:'soriel',seed:1991} as any)
it('retains local facilities and checks each street front',()=>{
 const s=fresh()
 for(const [town,m] of Object.entries(data.maps)){
  const services=new Set<string>()
  for(const b of m.blocks){
   if('indoor' in b&&b.indoor)continue
   const key=town+'/'+b.id,area=getArea(s,key),{cells,width}=area
   const start=cells.findIndex(c=>c.kind==='gate'||(c.kind==='link'&&!c.dir))
   expect(start,key).toBeGreaterThanOrEqual(0)
   const seen=new Set([start])
   for(const i of seen)for(const j of [i-width,i+width,i-1,i+1])
    if(Math.abs(i%width-j%width)<=1&&walkable(cells[j]))seen.add(j)
   const kinds=new Set<string>()
   for(const [i,c] of cells.entries()){
    if(!seen.has(i)){
     if(c.doorKind||c.kind==='link'||c.kind==='lot')expect.soft(false,key+' blocked '+i+' '+effectiveKind(c)).toBe(true)
     continue
    }
    const k=effectiveKind(c)
    if(k) {kinds.add(k);services.add(k)}
   }
   const marks=lore.landmarks.filter(l=>l.at.area===key)
   for(const l of marks){
    const i=l.at.y*width+l.at.x
    expect.soft(settlementArea(key)?.cells[i]?.kind,l.id).toBe(l.id)
    expect.soft(seen.has(i),l.id+' access').toBe(true)
   }
   console.log('WARD '+JSON.stringify([key,[...kinds],marks.map(l=>l.name)]))
  }
  for(const kind of ['inn','guild','shop','smithy','tailor','tavern'])expect.soft(services.has(kind),town+' '+kind).toBe(true)
 }
})
it('migrates old streets, property, chest flags and return links only once',()=>{
 for(const [key,x,y,tx,ty] of [['shadow_vale/low',13,8,33,14],['silent_tomb/cathedral',9,8,31,14]] as const){
  const s=fresh(),a=key.split('/')[0]+'/market'
  Object.assign(s,{position:{area:key,x:11,y:8},flags:{['opened:'+key+':2,13']:true},homes:{test:{lot:{area:key,x,y,street:{x,y:y+1}},areas:{floor:{cells:[{link:{area:key,x,y:y+1}}]}}}}})
  migrateMarketWards(s);migrateMarketWards(s)
  expect(s.position?.area).toBe(a)
  const home=s.homes!.test!
  expect(home.lot).toEqual({area:a,x:tx,y:ty,street:{x:tx,y:ty+1}})
  expect(home.areas.floor!.cells[0]!.link).toEqual({area:a,x:tx,y:ty+1})
  if(key.startsWith('shadow'))expect(s.flags!['opened:'+a+':28,15']).toBe(true)
 }
})
import {initializeWorldPopulation} from '../engine/population'
import {prebuildTradeStaff,shopState} from '../engine/trade'
import {isPointWalkable} from '../engine/freeMove'
it('can stand and trade at the new open workshops',()=>{
 const s=fresh()
 initializeWorldPopulation(s)
 prebuildTradeStaff(s)
 let total=0
 for(const town of ['windspeak','mosswhisper','stilltide_oasis','rotmarsh','qingqiu','snowridge','bone_hills','sunscorch','windhammer']){
  s.location=town
  const area=getArea(s,town+'/main')
  for(const [i,c] of area.cells.entries()){
   if(c.kind!=='smithy'&&c.kind!=='tailor')continue
   const x=i%area.width,y=Math.floor(i/area.width)
   s.position={area:area.key,x,y}
   expect(isPointWalkable(area,x+.5,y+.5,.16),town).toBe(true)
   const shop=shopState(s,c.kind)
   expect.soft(shop.keeper,town+' '+c.kind).toBeTruthy()
   expect.soft(shop.deals.length,town+' '+c.kind).toBeGreaterThan(0)
   total++
  }
 }
 expect(total).toBe(11)
})
