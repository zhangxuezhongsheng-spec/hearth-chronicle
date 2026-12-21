import {cellName} from '@/engine/grid'
// Single-cell scenery. Walkable points are marked along their back edge.
export function worldProp({area,B,label,lamps,x,z,k,tub,flowers}) {
 const town=area.key.split('/')[0],n=Math.abs(Math.round(x*13+z*37))
 const wood=0x61372b,oak=0xa36a40,cream=0xffe4ae,gold=0xe6ad53,iron=0x383442
 const dye=/silvermoon|windsp|moss|tide|coral|cang/.test(town)?0x267e80:/snow|iron|grey/.test(town)?0x425474:0xb54132
 const b=(u,y,v,w,h,d,c,r=0)=>B(x+u,y,z+v,w,h,d,c,r)
 const pair=[-1,1]
 function roof(y,v){
  for(let i=-3;i<=3;i++){
   const color=i%2?dye:cream
   b(i*.166,y,v,.168,.085,.76,color)
   b(i*.166,y-.09,v+.36,.163,.16,.06,color)
  }
 }
 if(k==='smithy'||k==='tailor'){
  const forge=k==='smithy'
  for(const a of pair){
   b(a*.46,.96,-.44,.09,1.92,.095,wood)
   b(a*.35,1.69,-.44,.074,.48,.082,oak,-a*.68)
  }
  b(0,1.93,-.38,1.15,.09,.14,wood)
  b(0,.3,-.39,1,.6,.22,wood)
  b(0,.65,-.36,1.04,.095,.29,oak)
  if(forge){
   for(let j=0;j<6;j++)b(.27,.73+j*.18,-.465,.32,.17,.19,j%2?iron:0x594949)
   b(.26,.91,-.34,.34,.43,.08,0x2e2024)
   for(let i=-2;i<=2;i++)b(.26+i*.056,.8,-.28,.055,.22-.046*Math.abs(i),.06,i%2?0xff842a:0xffdb58)
   b(-.22,.81,-.3,.21,.24,.15,iron)
   b(-.23,.96,-.3,.42,.085,.17,0x818492)
   b(-.16,1.24,-.405,.065,.51,.072,oak,.58)
   b(-.32,1.46,-.405,.32,.16,.14,iron,.58)
   for(let i=0;i<4;i++)b(0,2.01+i*.065,-.29,1.23-i*.22,.085,.65,iron)
   lamps.push([x,z,.96])
  }else{
   roof(1.98,-.31)
   for(let i=0;i<5;i++){
    const color=[dye,0xc9a466,0x466d79,0xc25d51,cream][i]
    b(-.36+i*.18,.86,-.32,.16,.36,.16,color)
    b(-.36+i*.18,.97,-.32,.164,.045,.17,gold)
   }
   for(const a of pair)b(a*.215,1.42,-.37,.3,.53,.045,a<0?dye:cream)
  }
  label(x,1.73,z-.18,cellName(k)).scale.setScalar(.63)
  return
 }
 if(k==='plant')return flowers(x,z,.7)
 if(k==='barrel')return tub(x,z,.62)
 if(k==='stall'||k==='stable'){
  const horse=k==='stable'
  for(const a of pair)b(a*.5,.83,-.47,.066,1.66,.08,wood)
  roof(1.69,-.26)
  b(0,.33,-.43,1,.66,.23,wood)
  for(let i=-4;i<=4;i++)b(i*.11,.32,-.304,.095,.6,.04,oak)
  b(0,.68,-.4,1.06,.08,.32,cream)
  if(horse){
   b(0,.97,-.47,.35,.65,.3,oak)
   b(0,1.19,-.27,.39,.4,.44,oak)
   b(0,1,-.1,.37,.23,.23,wood)
   for(const a of pair){
    b(.135*a,1.43,-.31,.09,.21,.09,wood,-.25*a)
    b(.108*a,1.21,-.039,.056,.06,.03,iron)
   }
   b(0,1.1,-.018,.4,.04,.03,gold)
  }else for(let i=-3;i<=3;i++)b(i*.123,.79,-.36,.116,.13,.16,[0xbd422c,0x85a043,gold][(i+3+n)%3],.18*i)
 }else if(k==='fountain'||k==='well'){
  for(let i=0;i<12;i++){
   const t=i*Math.PI/6
   b(.43*Math.cos(t),.19,.43*Math.sin(t),.23,.38,.23,i%2?0xac9984:0xd2b999)
  }
  b(0,.25,0,.67,.12,.67,0x40979e)
  if(k==='well'){
   for(const a of pair)b(a*.43,.92,0,.08,1.14,.12,wood)
   b(0,1.36,0,.91,.09,.09,oak)
   b(0,1.02,0,.026,.62,.026,cream)
   b(0,.76,0,.25,.25,.24,wood)
   roof(1.54,0)
  }else{
   b(0,.6,0,.18,.72,.18,cream)
   b(0,.93,0,.54,.1,.54,gold)
   for(const a of pair)for(const j of pair)b(.235*a,.65,.235*j,.04,.66,.04,0xa0e8ec)
   b(0,1.13,0,.08,.33,.08,0xb2f2fe)
  }
 }else if(k==='cart'||k==='crate'){
  const y=k==='cart'?.37:0
  b(0,y+.24,0,.78,.48,.65,oak)
  for(const a of pair){
   b(0,y+.24+a*.19,.34,.81,.077,.04,wood)
   if(y)for(let i=0;i<12;i++){const t=i*Math.PI/6;b(.229*Math.cos(t),.26+.229*Math.sin(t),.36*a,.135,.064,.067,iron,t+Math.PI/2);if(i%3===0)b(0,.26,.36*a,.44,.045,.048,wood,t)}
  }
  b(0,y+.24,.37,.76,.07,.04,wood,.53)
 }else if(k==='fence'){
  for(const a of pair){b(.46*a,.39,0,.09,.78,.12,wood);b(0,.37+a*.17,0,1,.09,.08,oak)}
 }else if(k==='board'){
  for(const a of pair)b(.36*a,.65,-.42,.08,1.3,.08,wood)
  b(0,1,-.42,1,.65,.1,oak)
  for(const a of pair)b(.19*a,.99,-.35,.31,.42,.03,cream,a*.1)
 }else if(k==='fireplace'){
  for(let i=-3;i<=3;i++)b(i*.127,.22,0,.12,.68-.13*Math.abs(i),.26,i%2?gold:0xf96825,.08*i)
  lamps.push([x,z,.7])
 }else if(k.startsWith('lm_')){
  const tower=/tower|beacon|pillar|lighthouse/.test(k)
  const y=tower?3.1:2.05
  for(const a of pair){
   b(a*.51,y/2,-.46,.092,y,.14,wood)
   b(a*.51,.24,-.46,.195,.48,.25,0xcdb695)
   b(a*.51,y,-.46,.18,.23,.19,gold,Math.PI/4)
   b(a*.49,y-.62,-.39,.22,.76,.05,dye)
   b(a*.49,y-.63,-.35,.11,.11,.02,gold,Math.PI/4)
  }
  b(0,y,-.45,1.4,.13,.2,oak)
  for(const a of pair)b(.37*a,y+.22,-.45,.9,.1,.43,dye,-a*.43)
  b(0,y+.45,-.45,.17,.17,.16,gold,.785)
  if(tower){b(0,y-.72,-.45,.45,1,.26,0xffbb64);lamps.push([x,z,y-.72])}
  label(x,y-.15,z-.29,cellName(k)).scale.setScalar(.73)
 }
}

