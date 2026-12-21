// Local origin is the front sill. Keep the middle open below the shop sign.
export function southBays({id,zone,r,w,d,h,n,box,beamTo,wall,roof,beam,gold,glass,dark,shop,major,high,kind}){
 const side=n%2?1:-1, pair=[-1,1], depth=.28+.035*(n%4)
 const post=(x,y,z,t,H,c)=>box(x,y+H/2,z,t,H,t,c)
 switch(id){
 case 'bloodplume':{
  // Ribbed oriels on stone corbels, paired on the ceremonial avenue.
  const R=Math.min(.48,r*.34), y=high?2.16:1.25
  for(const s of (w>3||major||zone==='palace')?pair:[side]){
   const x=s*(r-R)
   box(x,y,.12,2*R,.13,depth+.24,dark)
   box(x,y+.42,.14,R*1.75,.77,depth,zone==='slums'?beam:wall)
   box(x,y+.46,.17+depth/2,R*1.35,.57,.06,glass)
   for(const i of pair){
    const u=x+i*R*.79
    beamTo(u,y-.43,x+i*R*.48,y,.21,.108,beam)
    post(u,y,.2+depth/2,.075,.69,dark)
    beamTo(u,y+.69,x,y+1.07,.2+depth/2,.095,dark)
    box(u,y+.85,.12,.086,.52,.105,gold)
   }
   box(x,y+.41,.23+depth/2,.046,.65,.055,gold)
   box(x,y+.91,.125,R*1.25,.26,depth+.08,roof)
   box(x,y+1.07,.125,R*.73,.16,depth,roof)
   if(zone==='market'||zone==='noble')box(x,y+.69,.27+depth/2,.14,.14,.055,0xde3753,.785)
  }
  break
 }
 case 'shadow_vale':{
  // Split, staggered prism towers with a suspended lintel.
  for(const s of pair){
   const x=s*(r-.18),H=h+(s===side?.75:.15)+(zone==='low'?.54:0)
   box(x,H/2,-.12,.36,H,.69,dark)
   for(let j=0;j<3;j++){
    const y=.17+j*(H-.25)/3
    box(x,y,.17,.39,.105,.24,beam)
    box(x,y+.12,.24,.075,(H-.25)/4,.08,zone==='low'?roof:glass)
   }
   box(x,H,.01,.29,.29,.45,wall,.785)
   box(x,H,.25,.18,.18,.085,gold,.785)
   beamTo(x,H-.25,s*r*.32,h+.11,.24,.106,beam)
  }
  box(0,h+.13,.23,w-.32,.12,.15,dark)
  if(zone==='market')for(let j=-2;j<=2;j++)box(j*r*.26,h+.13,.33,.13,.13,.075,j%2?gold:glass,.785)
  break
 }
 case 'silent_tomb':{
  const H=zone==='cathedral'?h+.37:h-.12
  for(const s of pair){
   const x=s*(r-.135)
   post(x,0,.164,.19,H,wall)
   for(const y of [.12,H-.29,H])box(x,y,.155,.28,.15,.38,beam)
   for(let j=0;j<4;j++){
    const a=j*.39,b=a+.39
    beamTo(x*Math.cos(a),H+.47*Math.sin(a),x*Math.cos(b),H+.47*Math.sin(b),.18,.114,wall)
   }
   box(x,H+.23,.152,.132,.31,.151,glass)
   box(x,H+.42,.15,.177,.177,.185,gold,.785)
   if(zone==='gate')box(x,.63,.19,.24,1.2,.22,wall)
  }
  box(0,H+.47,.18,.22,.29,.2,gold)
  break
 }
 case 'moltenhold':{
  const x=side*(r-.204),H=h+.55+(n%4)*.14
  box(x,H/2,-.13,.408,H,.76,dark)
  for(let j=0;j<5;j++)box(x,.24+j*(H-.34)/4,.04,.45,.12,.64,beam)
  for(let j=0;j<4;j++)box(x,.48+j*.17,.26,.25,.064,.055,glass)
  const u=-side*(r-.13)
  post(u,0,.18,.16,h,beam)
  for(const y of [h-.17,h+.065])box(0,y,.2,w-.16,.122,.231,dark)
  const R=zone==='keep'||kind==='smithy'?.32:.245
  for(let j=0;j<8;j++){
   const a=j*Math.PI/4
   box(x+Math.cos(a)*R,h+Math.sin(a)*R,.367,.128,.228,.16,gold,a)
  }
  box(x,h,.396,R*1.18,R*1.18,.13,roof,.785)
  box(x,h,.49,.104,.104,.09,glass)
  break
 }
 case 'bone_hills':{
  const ivory=0xe3ce9f
  for(const s of pair){
   const x=s*(r-.13)
   for(let j=0;j<6;j++){
    const a=j/6,b=(j+1)/6
    beamTo(x*(1-a*a*.8),a*(h+.45),x*(1-b*b*.8),b*(h+.45),.18,.235-.024*j,j%2?ivory:0xc09b74)
   }
   for(const y of [.34,.5])box(x,y,.17,.24,.088,.255,dark)
   beamTo(x,h-.18,x*.71,h+.64,.11,.127,ivory)
  }
  box(0,h+.39,.2,.42,.39,.27,ivory,.785)
  for(const s of pair)box(s*.103,h+.4,.344,.086,.111,.054,dark,s*.34)
  break
 }
 case 'rotmarsh':{
  const y=high?2.17:1.97
  box(0,y,.18,w,.135,.52,beam)
  for(const s of pair){
   const x=s*(r-.12)
   post(x,0,.209,.14,y+.46,beam)
   beamTo(x,y-.55,x*.51,y,.25,.1,beam)
   for(const t of [.22,.38,y+.38])box(x,t,.2,.18,.074,.19,gold)
   for(let j=0;j<3;j++)post(s*(r-.11),-.02,-d*(j+.5)/3,.19,.49,dark)
   for(let j=0;j<3;j++){
    const u=x*(.62+.15*j)
    box(u,y+.23,.38,.048,.38,.056,beam)
    box(u,y+.37,.42,.157,.24,.119,j%2?0xb2ab4b:0x72a04c,s*.4)
   }
  }
  box(0,y+.44,.38,w,.06,.08,beam)
  break
 }
 case 'ashport':{
  // Warehouse loading loft with cantilever and double tackle.
  const x=side*(r-.24),Y=h+.29
  post(x,0,.15,.185,Y,dark)
  box(x,Y,.02,.18,.145,1.02,beam)
  beamTo(x,Y-.68,x*.52,Y,.23,.125,beam)
  box(x,Y,.47,.21,.24,.145,gold,.785)
  for(const dx of [-.056,.056])post(x+dx,Y-.61,.49,.023,.57,dark)
  box(x,Y-.64,.47,.22,.065,.135,gold)
  box(0,h-.06,.176,w,.13,.44,beam)
  const count=zone==='market'?5:3
  for(let i=0;i<count;i++){
   const u=(i-(count-1)/2)*w/count
   box(u,h+.21,.204,w/count-.026,.41,.21,wall)
   beamTo(u-w/count*.43,h+.04,u+w/count*.43,h+.38,.32,.069,dark)
  }
  if(!shop)for(const s of pair)post(s*(r-.093),0,.165,.118,h,beam)
  break
 }
 }
}
