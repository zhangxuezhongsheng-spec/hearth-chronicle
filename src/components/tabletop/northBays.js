export function northBays({id,zone,w,d,h,r,n,box,beamTo,ring,wall,roof,beam,gold,glass,dark,shop,major,high}){
 const s=n%2?1:-1,u=s*(r-.26),both=[-1,1],y=h-.08
 const post=(x,top,b,c,v=.19)=>box(x,top/2,v,b,top,b,c)
 const arch=(x,Y,R,v,c)=>{
  for(let i=0;i<7;i++){
   const t=Math.PI*(i+.5)/7
   box(x+R*Math.cos(t),Y+R*Math.sin(t),v,.47*R,.105,.12,c,t-Math.PI/2)
  }
 }
 const balcony=(X,Y,W,c)=>{
  box(X,Y,.17,W,.14,.48,c)
  for(const a of both){
   beamTo(X+a*W*.42,Y-.38,X+a*W*.26,Y,.17,.095,c)
   box(X+a*W*.46,Y+.24,.37,.09,.55,.09,c)
  }
  box(X,Y+.49,.37,W,.072,.09,c)
  for(let i=-2;i<=2;i++)box(X+i*.15*W,Y+.25,.37,.045,.44,.05,gold)
 }
 switch(id){
 case 'ironforge':{
  const foundry=zone==='forge'||zone==='market'
  const H=h+(foundry?1.09:.53)
  box(u,H/2,-.24,.48,H,.65,dark)
  for(let i=0;i<5;i++)box(u,H*(i+.45)/5,-.22,.53,.09,.7,beam)
  for(let i=-1;i<=1;i++)box(u+i*.118,H-.34,.101,.066,.35,.025,foundry?0xff7c1a:glass)
  box(u,H,-.22,.59,.13,.71,gold)
  box(u,H+.09,-.22,.38,.09,.49,dark)
  if(foundry){
   box(u*.35,y+.27,.23,Math.abs(u)*1.5,.13,.17,beam)
   ring(-u*.28,y+.18,.34,.21,gold,9)
   box(-u*.28,y+.18,.34,.17,.17,.14,beam,.785)
  }else for(const a of both){
   beamTo(a*(r-.12),1.19,a*r*.44,y,.23,.125,beam)
   box(a*r*.44,y,.29,.18,.18,.14,gold,.785)
  }
  break
 }
 case 'greyrock':{
  for(const a of zone==='outer'?both:[s]){
   const x=a*(r-.21)
   post(x,h,.36,wall,.13)
   for(let i=0;i<4;i++)box(x,(i+.5)*h/4,.27,.39,.067,.12,beam)
   box(x,y,.14,.52,.52,.56,wall)
   box(x,y,.43,.075,.28,.03,dark)
   for(const b of both)box(x+b*.17,y+.35,.31,.14,.19,.25,wall)
  }
  if(zone==='inner')balcony(-u*.6,y+.08,.77,beam)
  break
 }
 case 'snowridge':{
  const H=h+.93
  for(const a of both){
   const X=u+a*.19
   post(X,H,.087,beam,.2)
   box(X,H-.29,.23,.095,.31,.13,glass)
   beamTo(X,H,u,H+.34,.21,.095,roof)
  }
  for(let i=0;i<4;i++)beamTo(u-.19,1.7+i*.32,u+.19,2.02+i*.32,.24,.067,beam)
  for(const Y of [y,H-.52,H])box(u,Y,.18,.58,.095,.42,beam)
  box(u,H-.28,.19,.29,.39,.24,0xffba55)
  box(u,H+.35,.22,.21,.11,.25,0xfaf4ed)
  break
 }
 case 'windhammer':
  balcony(0,high?2.13:y+.16,w-.1,beam)
  for(const a of both){
   post(a*(r-.11),h,.14,beam)
   beamTo(a*(r-.11),1.32,a*r*.63,2.08,.23,.12,beam)
  }
  for(let j=0;j<6;j++)box((j-2.5)*w*.142,high?2.38:y+.41,.37,.128,.28,.046,j%2?gold:roof,.18)
  break
 case 'windspeak':
  balcony(u*.62,h+.07,Math.min(1.04,r),beam)
  for(const a of both){
   beamTo(a*(r-.14),.14,a*r*.64,h,.17,.11,beam)
   beamTo(a*r*.64,h,0,h+.85,.19,.09,gold)
   box(a*r*.68,h+.16,.19,.13,.48,.12,glass,.38*a)
  }
  box(0,h+.86,.21,.24,.24,.15,glass,.785)
  break
 case 'mosswhisper':
  for(const a of both){
   const x=a*(r-.26)
   for(let i=0;i<7;i++){
    const t=i/6
    box(x,y+.7*t,.17,.19+.37*Math.sin(t*Math.PI),.12,.38,t<.25?beam:0x568947)
   }
   box(x,y+.31,.38,.21,.29,.055,glass)
   beamTo(x,y+.12,a*(r-.1),1.23,.2,.1,beam)
   arch(x,y+.42,.15,.39,gold)
  }
  break
 case 'albena':
  if(zone==='river'){
   box(u,y+.24,.09,.15,.18,.99,beam)
   beamTo(u,1.21,u*.34,y+.24,.22,.09,beam)
   box(u,y-.11,.47,.035,.65,.035,dark)
   ring(u,y-.48,.47,.13,gold,8)
  }else{
   balcony(0,high?2.11:h+.07,w-.1,beam)
   for(const a of both){
    post(a*(r-.13),h,.13,beam)
    beamTo(a*(r-.13),1.32,a*r*.55,1.99,.18,.1,beam)
   }
   if(zone==='gate')arch(0,h+.42,.38,.23,gold)
   else for(let i=-4;i<=4;i++)box(i*w/9,y+.64,.18,w/9,.09,.44,i%2?roof:wall)
  }
  break
 case 'sandcastle':
  if(zone==='camp'){
   box(u,h*.53,-.11,.46,h*1.06,.67,wall)
   for(let i=0;i<5;i++)box(u,.31+i*.4,.23,.48,.08,.12,beam)
   box(u,h+.26,-.11,.53,.44,.7,wall)
   for(const a of both)box(u+a*.11,h+.29,.257,.093,.24,.035,dark)
  }else for(const a of both){
   post(a*(r-.14),h,.132,wall,.22)
   arch(a*r*.58,y,.31,.24,wall)
   box(a*r*.58,y+.13,.19,.35,.19,.14,roof)
   box(a*r*.58,y+.11,.31,.085,.22,.05,gold)
  }
  break
 case 'sunscorch':
  for(const a of both){
   beamTo(a*(r-.08),0,a*r*.48,h+.66,.18,.094,beam)
   for(let i=0;i<6;i++)box(a*(r-.13-i*.039),.3+i*.26,.23,.14,.088,.15,i%2?gold:roof)
   beamTo(a*r*.48,h+.66,0,h+.33,.17,.05,dark)
   for(let i=0;i<4;i++)box(a*r*(.42-.11*i),h+.48-.075*i,.18,.11,.25,.055,i%2?gold:0xba4431)
  }
  break
 case 'stilltide_oasis':
  for(const a of both){
   post(a*(r-.12),h,.145,beam,.19)
   for(let j=0;j<3;j++)box(a*(r-.12),.24+j*.18,.19,.2,.07,.21,gold)
   beamTo(a*(r-.12),1.36,a*r*.54,h,.21,.098,beam)
  }
  balcony(u*.59,h,.86,beam)
  arch(u*.59,h+.53,.38,.28,gold)
  break
 }
}
