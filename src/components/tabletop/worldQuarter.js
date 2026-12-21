import {eastPlan,eastDetail} from './eastPlan.js'
import {northPlan,northDetail} from './northPlan.js'
import {southPlan,southDetail} from './southPlan.js'
import {worldShip} from './worldShips.js'
import {worldCourt} from './worldCourts.js'
import {eastMarks} from './eastMarks.js'
import {northMarks} from './northMarks.js'
import {southMarks} from './southMarks.js'
import {cellName} from '@/engine/grid'
import {worldHouse} from './worldHouses.js'
import {worldProp} from './worldProps.js'

// Same cell centres as the district plates, physics and interaction anchors.
export function buildWorld(ctx){
 const {area,B,rand,pick}=ctx, {width:w,height:h,cells}=area
 const [town,zone]=area.key.split('/')
 const marks=/^(longan|pingjiang|quanzhou|qingqiu|jinzhang|yinghe|canglue|tidehaven|coral_bay|coast_ferry)$/.test(town)?eastMarks:
 /^(bloodplume|shadow_vale|silent_tomb|moltenhold|bone_hills|rotmarsh|ashport)$/.test(town)?southMarks:northMarks
 const trees=[],lamps=[],groups=new Map()
 const frost=/ironforge|snowridge|windhammer/.test(town), grove=/silvermoon|windspeak|mosswhisper|qingqiu/.test(town)
 const dunes=/sunscorch|sandcastle|stilltide/.test(town), gothic=/silent_tomb|shadow_vale|bloodplume|bone_hills|moltenhold/.test(town)
 const port=/docks|port|ferry|river|shibo|shuixiang/.test(zone)
 const court=/palace|noble|guizu|yuanlin|cathedral/.test(zone)
 const stone=court?0xe1d1b7:port?0x989994:grove?0xbbbaa3:frost?0x8894a1:dunes?0xe8b878:gothic?0x817682:0xb9a289
 const turf=ctx.climate?.turf[1]??(frost?0xcedee5:dunes?0xe4ae64:gothic?0x625258:grove?0x558468:0x85964e)
 const trim=grove?0x397574:gothic?0x892940:frost?0x315672:0xb55036
 const hash=s=>Array.from(s).reduce((n,c)=>(Math.imul(n,31)+c.charCodeAt(0))>>>0,17)
 const tint=(c,a)=>c+a*65793
 const treeKind=()=>frost?pick([5,6]):grove?pick([0,3,4]):pick([0,1,2])
 // Flat quays, terraced mountain wards and stepped upper courts.
 const rise=court?2.4:/albena|greyrock|snowridge|ironforge|windhammer|bloodplume|windspeak|moltenhold/.test(town)?1.92:
 port||/pingjiang|rotmarsh|coral_bay|canglue|stilltide/.test(town)?0:1.08
 const crest=h*(.29+hash(area.key)%14/100)
 const floor=z=>rise*(.6*Math.max(0,Math.min(1,(crest+1-z-10)/3))+.4*Math.max(0,Math.min(1,(h*.73-z-10)/2)))
 function raised(height){
  const draw=(x,y,...args)=>B(x,y+height,...args)
  return {...ctx,B:draw,tub:(x,z,h)=>ctx.tub(x,z,h,draw),flowers:(x,z,w)=>ctx.flowers(x,z,w,draw),label:(x,y,...args)=>ctx.label(x,y+height,...args),
   lamps:{push:([x,z,y])=>lamps.push([x,z,y+height])}}
 }
 const water=k=>['water','lava_pool','bog_mire'].includes(k)
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const c=cells[j*w+i],k=c.kind,x=i-16,z=j-10,seed=hash(area.key+':'+i+','+j)
  const y=floor(z)
  const B=(u,v,t,...args)=>ctx.B(u,v+y,t,...args)
  if(c.bldg){
   if(!groups.has(c.bldg.id))groups.set(c.bldg.id,[])
   groups.get(c.bldg.id).push({x,z,c})
  }
  if(water(k)||c.bldg?.id?.startsWith('b_ship_')){
   const lava=k==='lava_pool',bog=k==='bog_mire'
   B(x,-.29,z,1.005,.28,1.005,tint(lava?0xcf461e:bog?0x465f46:grove?0x28888b:0x347891,seed%11))
   for(let n=0;n<3;n++) B(x+rand()*.62-.31,-.145,z+rand()*.89-.44,.07+rand()*.29,.009,.025,pick(lava?[0xffdc65,0xff8621]:bog?[0x728345,0x61743e]:[0x79c8cc,0x479eaa]))
   continue
  }
  const wild=/grass|tree|bush|sand|snow|ground|rock|plant|stump/.test(k)
  const col=k==='sand'?(ctx.climate?.family==='arid'?({spring:0xd8bf81,summer:0xeac586,autumn:0xd69858,winter:0xc5aa84})[ctx.climate.season]:0xeac586):wild?turf:k==='bridge'?(town==='albena'?0xb4a490:0x926343):k==='alley'?0xb99372:k==='plaza'?0xd4b586:stone
  B(x,-.39,z,1.002,.55,1.002,wild?col:0x63534a)
  const slope=floor(z-.5)!==floor(z+.5)
  const rows=slope?4:wild?1:k==='bridge'?5:3
  for(let a=0;a<rows;a++){
   const cuts=wild||k==='bridge'?[0,1]:a%2?[0,.25,.75,1]:[0,.5,1]
   for(let b=1;b<cuts.length;b++)B(x-.5+(cuts[b]+cuts[b-1])/2,floor(z-.5+(a+.5)/rows)-y-.15,z-.5+(a+.5)/rows,cuts[b]-cuts[b-1]-.008,.297,1/rows-.009,tint(col,Math.floor(rand()*21)-10))
  }
  if(c.bldg)continue
  if(k.startsWith('lm_')&&town!=='silvermoon'){
   const start=ctx.boxes.length,name=cellName(k)
   marks({B,town,zone,x,z,k,name,seed})
   if(ctx.boxes.length>start){
    const board=ctx.label(x,y+2.28,z+.12,name)
    ctx.roofs.push({start,end:ctx.boxes.length,x,z,f:z+.1,w:3,h:5,name,board,arcade:true})
    lamps.push([x,z,1.7+y])
    continue
   }
  }
  if(k==='tree'||k==='snow_tree'){
   if(zone==='palace'&&Math.abs(i-(w-1)/2)<3){
    for(const u of [-.23,0,.23]){B(x+u,.21,z,.31,.42,.48,0x426445);B(x+u,.45,z,.14,.1,.15,0xffdc8a)}
   }else if(seed%3||j<3)trees.push([x,z,2.3+rand()*2,treeKind(),y])
  }else if(k==='bush'||k==='grass'){
   for(let a=0;a<(k==='bush'?10:3);a++){
    const u=x+rand()*.8-.4,v=z+rand()*.8-.4,l=k==='bush'?.14+rand()*.29:.055
    B(u,l/2,v,l*.86,l,l*.82,tint(turf,seed%32-13+a))
    if(k==='bush'&&a%3===0)B(u,l,v,.083,.095,.09,ctx.climate?.flowers[a%3]??(grove?0xfcbace:0xffdb74))
   }
  }else if(/wall|rampart|battlement/.test(k)){
   const nearExit=[-2,-1,1,2].some(d=>cells[(j+d)*w+i+ (i===0?2:-2)]?.kind==='gate') && (i===0||i===w-1)
   const H=nearExit?.25:k==='wall'?.65:1.3
   B(x,H/2,z,1,H,.72,stone);B(x,H,z,1,.1,.81,0xe3ceaa)
   if(i%2===0)B(x,H+.16,z,.47,.35,.68,stone)
  }else if(/rock|stump|dead_tree|tombstone/.test(k)){
   const dead=k==='dead_tree',color=dead?0x553933:0x645b5c
   B(x,.29,z,.65,.58,.52,color);B(x,.65,z,.42,dead?1.8:.18,.3,color)
   if(dead)for(const a of [-1,1])B(x+.22*a,1.28,z,.13,.78,.13,color,-a*.68)
  }else if(k==='gate')continue
  else if(k==='link'&&!c.doorKind){
   B(x,.004,z,.93,.014,.18,0xe3b960)
   for(let a=0;a<3;a++)B(x,.012,z+.14+a*.07,.42-a*.13,.02,.064,0xffe19c)
  }else worldProp({...raised(y),x,z,k,c,seed})
 }
 for(const [id,g] of groups){
  const door=g.find(p=>p.c.bldg.part==='door')
  const xs=g.map(p=>p.x),zs=g.map(p=>p.z)
  const L=Math.min(...xs),R=Math.max(...xs),back=Math.min(...zs)-.4
  const f=door?door.z-.28:Math.max(...zs)+.32
  const d=Math.max(1.2,f-back),x=(L+R)/2
  const args={id,...raised(floor(f)),x,z:f-d/2,w:Math.max(1.6,R-L+.81),d,kind:door?.c.doorKind||door?.c.kind||'house',name:g[0].c.bldg.name||'',seed:hash(area.key+id)%1000000}
  if(!worldShip(args)&&!worldCourt(args))worldHouse(args)
 }
 const plan=eastPlan[area.key]||northPlan[area.key]||southPlan[area.key]
 if(plan){
  const detail=eastPlan[area.key]?eastDetail:northPlan[area.key]?northDetail:southDetail
  const occupied=new Set()
  const annex=zone==='market'&&({shadow_vale:'low',silent_tomb:'cathedral'})[town]
  const plazas=annex?[...plan.squares.map(([u,v,r])=>[u*(w-13)/(w-1),v,r]),[100*(w-7)/(w-1),59,10]]:plan.squares
  for(const [u,v,size] of plazas){
   const i=Math.round((w-1)*u/100),j=Math.round((h-1)*v/100),r=Math.max(1.5,size*Math.min(w,h)/100)
   let best=Infinity,x,z
   for(let a=1;a<w-1;a++)for(let b=1;b<h-1;b++){
    const c=cells[b*w+a]
    if(c.bldg||!['plaza','floor','alley'].includes(c.kind)||occupied.has(b*w+a))continue
    const score=Math.hypot(a-i,b-j)+(c.kind==='plaza'?0:1)+Math.abs(floor(b-11)-floor(b-9))*1.8
    if(score<best){best=score;x=a-16;z=b-10}
   }
   if(!Number.isFinite(best))continue
   occupied.add((z+10)*w+x+16)
   const draw=(a,y,b,...args)=>B(a,floor(b)+y,b,...args)
   const section=annex&&i>=w-12?town+'/'+annex:area.key
   detail({area:{...area,key:section},plan:southPlan[section]||plan,B:draw,x,z,r,seed:hash(section)})
  }
 }
 const center=w/2-16.5

 // Continue the horizon behind the playable grid, including the water under the far ships.
 const coast=port||/tidehaven|coral_bay|coast_ferry|ashport|quanzhou|canglue/.test(town)
 // Continue the actual shore beyond the map, leaving the sea on the quay side.
 const mainland=coast&&cells.some(c=>c.kind==='gate')&&town!=='canglue'
 if((!mainland||town==='pingjiang')&&town!=='silvermoon')marks({B:raised(floor(-10)).B,town,zone,x:center,z:-12.2,k:'skyline',name:area.name,seed:hash(area.key)})
 const horizon=coast&&!mainland?0x32788d:turf
 const sea=0x32788d
 const southernSea=mainland&&cells.slice(-w).some(c=>water(c.kind))
 const backY=floor(-10)
 // Continue the surface beyond the south threshold instead of exposing the void.
 B(center,floor(h-11)-1.18,h-10+9.5,w+40,2,20,southernSea?sea:horizon)
 if(dunes&&ctx.climate){
  // Date groves outside the ramparts; never occupy paths or shop entrances.
  for(const sign of [-1,1])for(let row=0;row<h;row+=4){
   const n=hash(area.key+sign+':'+row)
   const z=row-10,nx=center+sign*(w/2+1+n%3)
   trees.push([nx,z,5+(n%37)*.1,n%2,floor(z)-.2])
  }
  for(let i=0;i<w;i+=3)trees.push([i-16,-13-i%4,6+i%5,i%2,backY-.2])
 }
 B(center,backY-1.17,-26.5,w+92,2,32,horizon)
 for(const side of [-1,1]){
  const edge=center+side*(w/2+10)
  for(let row=0;row<h;row++){
   B(edge,floor(row-10)-1.18,row-10,20,2,1.01,mainland&&water(cells[row*w+(side<0?0:w-1)].kind)?sea:horizon)
  }
 }
 for(let i=-36;i<=36;i++){
  const x=center+i
  if(coast&&!mainland){
   for(let j=0;j<4;j++)B(x,backY-.158,-11-j*3-(hash(area.key+i+':'+j)%29)*.09,.24+(i*i%11)*.056,.016,.055,j%2?0x89c9c6:0x559faa)
  }else{
   const H=.6+(hash(town+Math.floor(i/4))%13)*.15
   B(x,backY+H/2-.2,-13,1.01,H,3,tint(turf,i%6))
  }
 }
 // Distant skyline stays outside the navigable footprint.
 for(let i=-10;i<w+10;i++){
  const x=i-16
  if((!coast||mainland)&&Math.abs(i-w/2)>(mainland?3:7)&&(grove||!dunes&&i%3===0))trees.push([x,-12-rand()*3,5+rand()*7,treeKind(),backY])
  if(!coast&&Math.abs(i-w/2)>10&&i%5===0&&!grove){
   const y=backY+3+rand()*4
   B(x,(y-1)/2,-17,3.2,y+1,3,stone)
   for(let a=0;a<10;a++)B(x,y+.16+a*.32,-17,3.8-a*.36,.34,3.8-a*.36,trim)
   for(const u of [-.8,0,.8])B(x+u,y-1,-15.45,.23,1,.12,0x403641)
  }
 }
 const exits=cells.flatMap((c,n)=>c.kind==='gate'?[[n%w-16,Math.floor(n/w)-10]]:[])
 const visibleTrees=trees.filter(([x,z])=>!exits.some(([u,v])=>Math.abs(x-u)<2.5&&Math.abs(z-v)<2.3))
 return {trees:visibleTrees,lamps,floor}
}





