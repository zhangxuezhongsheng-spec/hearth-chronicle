import {eastBays} from './eastBays.js'
import {eastPlan} from './eastPlan.js'
import {northBays} from './northBays.js'
import {northPlan} from './northPlan.js'
import {southBays} from './southBays.js'
import {southPlan} from './southPlan.js'
// Roof section studies: leaf )^(   bell /‾‾\   crown |_|_|   cloud \__^__/   sail |\_   bone >Λ<
// Each row defines silhouette, masonry, roof tile, beam, metal and glass.
// All parts join the street instancing pass so that signs and trim fade together.
const styles={
 silvermoon:'leaf e6ebd7 457c91 365868 f6d98d 95ffeb',
 mosswhisper:'cap efca90 a84e33 633e32 ffd170 ffe591',
 windspeak:'watch c39363 285f53 48332c cfb574 c2e7cd',
 canglue:'shell e1ede4 769aca 3a6b86 f8dbaf 80fffd',
 tidehaven:'sail f5dec3 267681 6c4034 efbb55 ffd698',
 coral_bay:'shell f6d4ba cb5445 714536 fdd890 9af9f1',
 ironforge:'kiln 887675 86452e 383441 efad5d ff8a3c',
 greyrock:'keep 979ca7 3d5067 494658 c8b294 ffca78',
 snowridge:'needle b6a996 42587d 4b3841 f0f6fa ffbd62',
 windhammer:'timber c19268 755040 433337 d9ae69 ffe490',
 bloodplume:'thorn 75616a 7e2032 302137 d69763 ff6449',
 moltenhold:'kiln 65505a 56283e 302639 f17841 ff6322',
 silent_tomb:'needle a79ba4 414059 423951 c6bab0 9ee5ed',
 shadow_vale:'thorn 786187 432e60 241f39 b78aca e3a2fa',
 bone_hills:'bone b58863 703c33 412d29 f5dbb1 ff9d4a',
 rotmarsh:'stilt 937e62 607047 403739 b29868 cefe83',
 ashport:'sail 928789 494254 47333b c39762 ecb878',
 sandcastle:'keep e4b77d c17442 884f36 fbc676 6cdbcb',
 stilltide_oasis:'dome f5d499 218d91 68423a ecb44f 99fff1',
 sunscorch:'tent d69c58 9b4932 6c3d24 f7d895 ffe657',
 longan:'eaves eacda6 405267 913627 eeb95b ffd886',
 pingjiang:'eaves f7edd9 3d4e57 473938 958772 ffd785',
 quanzhou:'eaves e9b690 9e4235 602724 f3ad56 ffe991',
 qingqiu:'eaves ead2aa 617252 744132 eac18c ffe4ac',
 jinzhang:'tent ecd5b2 c28a3c 612f25 f6c663 ffdf7e',
 yinghe:'tent cdb38c 475477 532d30 c48c50 ffbb74',
 coast_ferry:'sail e6bf94 935040 704835 e2a757 ffde90',
 albena:'timber ecd7b7 576882 674038 dda461 ffdd96'
}
const palettes=Object.fromEntries(Object.entries(styles).map(([id,v])=>{
 const [shape,...cs]=v.split(' ')
 return [id,[shape,...cs.map(c=>parseInt(c,16))]]
}))
function tint(c,r){
 const k=n=>Math.min(255,Math.round((n&255)*r))
 return (k(c>>16)<<16)|(k(c>>8)<<8)|k(c)
}
export function worldHouse({climate,area,B,boxes,roofs,label,x,z,w,d,kind,name,seed,lamps}){
 const [id,zone]=area.key.split('/')
 const [shape,base,tile,beam,gold,glass]=palettes[id]||palettes.albena
 const n=(seed+Array.from(zone||'').reduce((a,c)=>a+c.charCodeAt(0),0))>>>0
 const wall=tint(base,.90+n%6*.037),roof=tint(tile,.84+(n>>3)%6*.064),dark=tint(beam,.58)
 const major=/^lm_|guild|temple|palace|academy|church|castle/.test(kind)
 const shop=/smithy|shop|general|butcher|apothecary|stable|market|herb|stall/.test(kind)
 const high=major||/inn|tavern/.test(kind)||(!shop&&n%4===0)
 const h=(high?3.34:2.16)+(n%3)*.13+(major?.5:0)
 const start=boxes.length,f=z+d/2,r=w/2
 const box=(u,y,v,a,b,c,col,angle=0)=>B(x+u,y,f+v,a,b,c,col,angle)
 const band=(y,a,b,c,col)=>box(0,y,-d/2,a,b,c,col)
 const sides=[-1,1]
 function beamTo(a,b,c,e,v,t,col){box((a+c)/2,(b+e)/2,v,Math.hypot(c-a,e-b)+.03,t,t,col,Math.atan2(e-b,c-a))}
 function ring(u,y,v,R,col,s=12){
  for(let i=0;i<s;i++){
   const a=i*Math.PI*2/s
   box(u+Math.sin(a)*R,y+Math.cos(a)*R,v,R*6.55/s,.052,.06,col,-a)
  }
 }
 function spire(u,y,v,radius,H,col){
  for(let i=0;i<10;i++)box(u,y+H*(i+.5)/10,v,radius*(10-i)/5,H*.102,radius*(10-i)/5,tint(col,i%2?.94:1.07))
  box(u,y+H+.04,v,.092,.29,.092,gold)
 }
 const back=shop?Math.min(.78,d*.52):0
 const raised=['stilt','watch'].includes(shape)
 box(0,(h+(raised?.36:0))/2,-(d+back)/2,w,h-(raised?.36:0),d-back,wall)
 if(!raised)box(0,.15,-(d+back)/2,w+.04,.3,d-back+.05,tint(wall,.67))
 else for(let i=0;i<3;i++)box(0,.06+i*.12,-back+.18-i*.11,.9,.12,.38,beam)
 for(const s of sides){
  box(s*(r-.048),h/2,-d/2,.115,h,d+.08,beam)
  box(s*(r-.048),h/2,.03,.14,h,.14,beam)
  for(const y of [.19,h-.22]) box(s*(r-.048),y,.03,.19,.11,.19,gold)
  if(raised)beamTo(s*(r-.05),.34,s*r*.4,1,.03,.105,beam)
 }
 band(h-.06,w+.14,.14,d+.14,beam)
 band(h+.02,w+.21,.065,d+.21,gold)
 function window(u,y,a,v){
  box(u,y,v,a,.79,.08,beam)
  box(u,y,v+.05,a*.77,.62,.05,glass)
  box(u,y,v+.09,.042,.68,.05,beam)
  box(u,y+.06,v+.09,a,.052,.05,beam)
  box(u,y-.41,v+.04,a+.1,.075,.17,gold)
  if(['leaf','thorn','needle','shell'].includes(shape))for(const s of sides)beamTo(u+s*a/2,y+.35,u,y+.56,v,.075,beam)
 }
 if(!shop){
  box(0,.78,.055,.87,1.56,.12,dark)
  for(let j=-2;j<=2;j++)box(j*.145,.735,.124,.135,1.43,.056,tint(beam,1.32+.08*(j%2)))
  for(const y of [.24,1.2])box(0,y,.16,.74,.057,.04,dark)
  box(.22,.77,.19,.09,.09,.055,gold)
  if(w>2.18)for(const s of sides)window(s*(r*.5+.2),1,Math.min(.68,r-.68),.06)
 }else{
  const forge=kind==='smithy'
  box(0,.37,-.05,w-.32,.74,.4,beam)
  box(0,.76,-.06,w-.22,.095,.46,tint(beam,1.42))
  if(forge){
   box(0,1.2,-back+.08,w*.63,.92,.17,dark)
   for(let j=-4;j<=4;j++){
    const a=.19+.085*((n+j*7)%5+5)% .45
    box(j*w*.051,.83+a/2,-back+.19,w*.054,a,.09,j%2?0xff7729:0xffdb55)
   }
   lamps?.push([x,f,1.15])
  }else{
   for(const y of [.86,1.27]){
    box(0,y,-back+.14,w-.31,.055,.28,beam)
    for(let j=-3;j<=3;j++)box(j*w*.105,y+.14,-back+.12,.13,.15+((n+j+4)%4)*.044,.15,[tile,gold,glass,0xc96947][(n+j+4)%4])
   }
  }
  for(let i=0;i<9;i++)box((i-4)*w/9,1.88,.2,w/9,.16,.55,i%2?roof:0xf6e2ba)
 }
 if(high){
  band(2.05,w+.16,.13,d+.14,beam)
  const count=Math.max(1,Math.min(4,Math.floor((w-.3)/.78)))
  for(let j=0;j<count;j++)window((j-(count-1)/2)*(w-.21)/count,2.68,Math.min(.58,w*.32),.075)
 }
 let H=Math.min(2.2,.73+w*.18+(major?.45:0))
 if(['leaf','thorn','needle','bone'].includes(shape))H*=1.42
 if(shape==='keep'||shape==='kiln'){
  band(h+.16,w+.17,.24,d+.17,roof)
  const cnt=Math.ceil(w/.49)
  for(let i=0;i<cnt;i++)box((i-(cnt-1)/2)*w/cnt,h+.4,.03,w/cnt*.64,.31,.24,wall)
  for(const s of sides){
   const a=s*r*.7,Y=shape==='kiln'?.98+(s+1)*.19:.43
   box(a,h+Y/2,-d*.52,.42,Y,.46,beam)
   box(a,h+Y,-d*.52,.5,.13,.54,gold)
   box(a,h+Y+.08,-d*.52,.36,.055,.39,dark)
   if(shape==='kiln')box(a,h+Y-.18,-d*.28,.17,.23,.052,glass)
  }
  if(major)spire(0,h+.26,-d*.58,Math.min(.8,d*.45),1.33,roof)
 }else{
  const round=['dome','tent','cap','shell'].includes(shape)
  const leaf=shape==='leaf',east=shape==='eaves'
  for(let i=0;i<14;i++){
   const t=i/14
   let scale=round?Math.sqrt(1-t*t):1-t
   if(leaf||east||shape==='thorn')scale=(1-t)**1.65
   if(shape==='tent')scale=1-t*.84
   const a=(w+.42)*scale,b=round?(d+.38)*scale:east?d*(1-t*.6)+.36:d+.27
   band(h+.07+(i+.5)*H/14,a,H/14+.012,b,i===0?beam:tint(roof,i%3===0?.84:1.05))
   // Snow has thickness on stepped pitches; leave the vertical gable exposed.
   if(climate?.snow>.22){
    const depth=climate.snow*(.68+.26*Math.sin(i*1.78+n))
    const thick=.025+depth*H/14
    band(h+.081+(i+1)*H/14-thick*.44,a+.034,thick,b+(round||east?.039:0),i%4===0?0xc6d9ea:0xe2ebf4)
    if(i===0&&climate.snow>.66){
     for(const side of sides)for(let j=0;j<4;j++){
      const len=.12+((n+j*53)%17)*.015
      const u=side*(a*.49-j*.108)
      for(let v=0;v<3;v++)box(u,h+.1-len*(v+.5)/3,(b-d)*.5+.03,.066-v*.021,len/3,.057-v*.015,v?0xd8effa:0xb3cbdc)
     }
    }
   }
   if(!round&&!east){
    box(0,h+.07+(i+.5)*H/14,.139,a*.89,H/14+.012,.025,wall)
    for(const s of sides)box(s*a*.46,h+.07+(i+.5)*H/14,.16,.109,H/14+.015,.09,leaf?gold:beam)
   }
   if(round&&i%3===0)band(h+.09+i*H/14,a+.02,.044,b+.02,gold)
  }
  if(round){
   if(shape==='shell')for(let j=-3;j<=3;j++)beamTo(0,h+.1,j*r*.29,h+H*(1-.07*j*j),.22,.055,gold)
   if(shape==='cap')for(let j=-2;j<=2;j++)box(j*r*.38,h+.35+(j%2)*.14,.14,.21,.14,.09,0xffdfac)
   if(shape==='tent'||shape==='dome')box(0,h+H+.14,-d/2,.19,.47,.19,gold)
  }else if(east){
   for(const s of sides){
    beamTo(s*r*.67,h+.12,s*(r+.32),h+.38,.2,.11,roof)
    box(s*r*.84,h-.28,.19,.15,.36,.15,0xdd4424)
    box(s*r*.84,h-.48,.19,.12,.07,.12,gold)
   }
   band(h+H+.04,w*.28,.11,d*.65,beam)
   if(id==='longan'||major)spire(0,h+H,-d/2,.54,.68,roof)
  }else{
   box(0,h+.37,.185,.31,.31,.06,beam,Math.PI/4)
   box(0,h+.37,.224,.21,.21,.04,glass,Math.PI/4)
   if(leaf||shape==='thorn'||shape==='bone'){
    for(const s of sides){
     const u=s*r*.85
     beamTo(u,h-.05,s*r*.59,h+.52,.235,.095,gold)
     beamTo(s*r*.59,h+.52,s*r*.61,h+.85,.235,.059,gold)
     if(leaf){
      beamTo(s*r,.2,s*r*.72,h-.42,.18,.105,beam)
      beamTo(s*r*.72,h-.42,0,h+.17,.18,.088,gold)
      box(s*r*.76,h+.19,.26,.14,.34,.091,glass,s*.43)
     }
    }
    if(leaf){
     ring(0,h+H+.23,-d*.5,.235,gold)
     box(0,h+H+.23,-d*.5,.14,.14,.14,glass,.785)
    }
   }
   if(shape==='sail'||shape==='watch'){
    box(-r*.62,h+.55,-d*.6,.085,2.38,.085,beam)
    for(let j=0;j<7;j++)box(-r*.62+.053*j,h+1.58-.034*j,-d*.6,.11,.58-.07*j,.044,j%2?gold:wall)
   }
   if(major||shape==='thorn')for(const s of sides)spire(s*r*.83,h,-.32,.37,H*.93,roof)
   if(shape==='timber')for(const s of sides)beamTo(s*r*.72,h,0,h+.88,.185,.086,beam)
  }
 }
 // Street-level architectural vocabulary remains visible below the HUD.
 if(!shop)for(const a of sides){
  const u=a*(r-.13)
  if(shape==='leaf'||shape==='cap'||shape==='watch'){
   for(let i=0;i<9;i++){
    const t=i/8,dx=u-a*(.13*Math.sin(t*5)+t*t*(r-.34))
    box(dx,.2+t*1.84,.208,.122,.284,.128,beam,a*t*.76)
    for(const b of sides)box(dx+.105*b,.31+t*1.84,.272,.105,.239,.065,i%3===0?0x98d492:0x388b69,b*.76)
   }
   box(.56*a,1.29,.244,.122,.28,.126,glass,.785)
   if(high)for(let j=0;j<5;j++)box(u*.84,3.3-j*.156,.22,.08,.2,.08,j===4?glass:gold)
  }else if(shape==='eaves'){
   for(let j=0;j<3;j++)box(u*.82,1.55+j*.12,.2,.2+j*.19,.094,.32+j*.1,beam)
   box(.62*a,1.46,.355,.04,.52,.04,beam)
   for(let j=-2;j<=2;j++)box(.62*a,1.23+.09*j,.36,.235-.025*Math.abs(j),.09,.21,Math.abs(j)===2?gold:id==='pingjiang'?glass:0xe04522)
   if(a>0)for(let j=0;j<4;j++)box(0,1.96+j*.07,.49-j*.13,w+.15-j*.08,.08,.16,j%2?tile:roof)
  }else if(['kiln','keep','timber'].includes(shape)){
   box(a*.49,.77,.14,.15,1.54,.21,dark)
   for(let j=0;j<5;j++){
    box(a*.49,.17+j*.3,.26,.084,.084,.074,gold,.785)
    box(u,j*.38+.19,.1,.29,.36,.27,j%2?wall:tint(wall,.78))
   }
   beamTo(u,1.29,u*.55,1.96,.16,.13,beam)
  }else if(shape==='tent'){
   for(let j=0;j<6;j++)box(u*.81,.27+j*.25,.14,.27,.27,.11,j%2?gold:roof,.785)
   box(0,1.99,.13,w,.14,.22,roof)
  }else if(shape==='sail'||shape==='shell'||shape==='stilt'){
   for(let j=0;j<3;j++)box(u,.22+j*.093,.11,.21,.052,.23,gold)
   ring(u,1.61,.2,.178,gold)
   beamTo(u,1.31,u*.54,1.88,.19,.081,beam)
  }else{
   beamTo(u,.05,u*.88,1.99,.19,.16,beam)
   box(u*.83,1.29,.23,.16,.53,.145,glass,.12*a)
   for(const b of sides)box(u*.83,1.29+b*.28,.23,.21,.13,.18,gold,.785)
  }
 }
 const bay=eastPlan[area.key]?eastBays:northPlan[area.key]?northBays:southPlan[area.key]?southBays:null
 if(climate?.family==='arid'&&id!=='moltenhold'&&id!=='bone_hills'){
  // Woven sun screens extend in the hot season. Tied up in the cool months.
  const full=climate.season==='summer'
  const dye={spring:0x359588,summer:0x29547a,autumn:0x9d3522,winter:0x553349}[climate.season]
  const length=full?.91:.24
  for(let j=-4;j<=4;j++){
   const u=j*w*.085,tone=j%2?dye:0xefd49e
   for(let k=0;k<3;k++)box(u,1.96-k*length*.09,.18+length*(k+.5)/3,w*.086,.055,length/3+.012,tone)
   box(u,1.89-length*.18,.18+length,w*.085,.14,.051,tone)
   if(j%2)box(u,1.79-length*.18,.18+length,.033,.102,.04,gold)
  }
 }
 bay?.({id,zone,shape,w,d,h,r,n,box,beamTo,ring,window,wall,roof,beam,gold,glass,dark,shop,major,high,kind})
 const board=name&&kind!=='house'?label(x,shop?2.06:1.78,f+.44,name):null
 if(board?.scale)board.scale.setScalar(Math.min(1,w*.46))
 roofs.push({start,end:boxes.length,x,z,w,f,h:h+H,name,board,arcade:true})
}
