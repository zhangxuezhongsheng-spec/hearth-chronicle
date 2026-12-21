// Local axes are relative to the face, with the sign at +.44.
// Leave the threshold free and keep low supports against the corner posts.
export function eastBays({id,zone,w,d,h,r,n,box,beamTo,ring,wall,roof,beam,gold,glass,dark,shop,major,high}){
 const side=n%2?1:-1, ends=[-1,1], edge=r-.12
 const cornice=high?2.24:h+.13
 const rail=(u,y,width,num,paint)=>{
  box(u,y,.19,width,.09,.42,beam)
  box(u,y+.32,.37,width,.054,.06,paint)
  for(let i=0;i<num;i++)box(u+width*((i+.5)/num-.5),y+.16,.37,.052,.32,.054,i%2?beam:paint)
 }
 const pier=(x,y,c)=>{
  box(x,y/2,.19,.14,y,.18,c)
  for(const Y of [.15,y-.12])box(x,Y,.19,.21,.16,.24,gold)
 }
 switch(id){
 case 'longan':{ // projecting theatre balconies and processional colonnades
  const y=zone==='washe'&&high?2.31:cornice
  for(const s of ends){
   pier(s*edge,y,beam)
   for(let i=0;i<3;i++)box(s*(edge-.05*i),y-.31+i*.1,.21,.2+i*.17,.094,.22+i*.068,i===2?gold:beam)
   beamTo(s*edge,y-.55,s*edge*.49,y,.24,.075,beam)
  }
  rail(0,y,w,major?11:7,gold)
  if(zone==='yujie'||zone==='palace')for(const s of ends)box(s*edge*.8,y+.18,.29,.11,.28,.11,glass)
  break
 }
 case 'pingjiang':{ // canal window bay or open silk drying balcony
  const y=high?2.22:h+.13
  rail(0,y,w-.08,9,dark)
  for(const s of ends){
   beamTo(edge*s,y-.64,edge*s*.54,y,.18,.079,beam)
   box(s*edge,y-.42,.16,.099,.85,.18,beam)
   if(high)box(s*edge,y+.49,.28,.064,.96,.06,dark)
  }
  if(zone==='zhifang'){
   for(let i=0;i<4;i++){
    const t=(i-1.5)*(w-.3)/4
    box(t,y+.24,.39,(w-.3)/5,.41,.031,[0x98c6be,0xe3a18c,0xbda7c5,0xf1d398][i])
   }
  }else if(high){
   box(0,y+.64,.17,.7,.72,.28,wall)
   ring(0,y+.63,.33,.295,gold,9)
   box(0,y+.63,.33,.075,.54,.036,beam)
  }
  break
 }
 case 'quanzhou':{ // thick arcade with stepped spandrels
  const y=high?2.5:h+.23
  for(const s of ends){
   pier(edge*s,y-.24,wall)
   for(let i=0;i<7;i++){
    const a=i*Math.PI/14
    box(s*edge*Math.cos(a),y-.38+.39*Math.sin(a),.24,.12+edge*.2,.15,.29,i%2?wall:gold)
   }
  }
  box(0,y,.23,.18,.26,.33,beam)
  if(zone==='shibo')for(let i=-2;i<=2;i++)box(i*edge*.43,y+.16,.11,.11,.23,.25,beam)
  break
 }
 case 'qingqiu':{ // forked elm trunks supporting the front gallery
  for(const s of ends){
   const x=s*edge
   beamTo(x*.89,0,x,1.36,.23,.16,beam)
   beamTo(x,1.27,x*.52,h,.24,.093,beam)
   for(let j=0;j<4;j++){
    const a=x*(.96-j*.1),b=1.55+j*.17
    box(a,b,.32,.14,.25,.11,j%2?0x729c54:0x426b49,s*.84)
    box(a+s*.086,b+.085,.34,.076,.082,.09,0xf1c4b6)
   }
  }
  rail(0,h+.09,w-.08,5,roof)
  break
 }
 case 'jinzhang':{ // crossed felt lattice and paired guy posts
  for(const s of ends){
   const x=edge*s
   pier(x,h,beam)
   for(let j=0;j<4;j++)for(const a of ends)
    beamTo(x,.23+j*.39+a*.17,x*.68,.23+j*.39-a*.17,.265,.049,wall)
   box(x,h+.28,.08,.07,.81,.09,beam)
   box(x,h+.67,.08,.16,.16,.12,gold,.785)
   if(zone==='beiyuan'||zone==='nanyuan')box(x*.88,h+.45,.12,.22,.32,.052,roof)
  }
  box(0,h+.12,.12,w,.11,.25,gold)
  break
 }
 case 'yinghe':{ // asymmetric falcon loft or tea-brick racks
  const x=side*(r-.43),y=high?2.28:h+.11
  box(x,y+.31,.16,.78,.62,.37,dark)
  box(x,y+.68,.17,.87,.1,.43,beam)
  for(let j=-2;j<=2;j++)box(x+j*.15,y+.33,.36,.045,.62,.06,gold)
  rail(x,y,.84,5,beam)
  pier(-edge*side,y,beam)
  if(zone==='chama'){
   for(let j=0;j<5;j++)box(-side*edge,.18+.22*j,.29,.24,.18,.19,j%2?0xac754a:0x87462d)
  }else beamTo(-edge*side,y-.55,0,y+.63,.19,.088,beam)
  break
 }
 case 'tidehaven':{ // projecting cargo gantry with tackle
  const x=side*edge,y=high?2.3:h+.12
  pier(x,y+.52,dark)
  beamTo(x,y-.69,x*.37,y,.26,.11,beam)
  box(x*.49,y,.25,edge+.15,.11,.34,beam)
  box(x*.28,y+.19,.25,.035,.39,.04,gold)
  ring(x*.28,y+.35,.29,.144,gold,8)
  rail(-x*.45,y,edge,5,beam)
  if(zone==='market'||zone==='docks')box(-x*.45,y+.25,.2,.48,.4,.25,wall)
  break
 }
 case 'coral_bay':{ // fishing net screens and shell balcony
  const y=high?2.31:h+.12
  rail(0,y,w-.09,7,wall)
  for(const s of ends){
   pier(s*edge,y,beam)
   for(let j=0;j<5;j++){
    const x=s*edge*(.5+.104*j)
    if(zone==='docks')beamTo(x,y,s*edge*(.72+.05*j),y+.57,.27,.036,wall)
    else beamTo(s*edge*.65,y,x,y+.47-.034*(j-2)**2,.29,.074,j%2?wall:roof)
   }
  }
  break
 }
 case 'coast_ferry':{ // raised storm shutters and signal lantern
  for(const s of ends){
   const x=s*edge
   pier(x,cornice,beam)
   for(let i=0;i<5;i++)box(x*.91,.43+i*.185,.31,.31,.144,.12,i%2?roof:beam)
   beamTo(x,1.34,x*.52,cornice,.22,.1,beam)
  }
  const x=side*edge*.74
  box(x,cornice+.26,.21,.33,.58,.27,zone==='ferry'?glass:wall)
  for(const k of [0,.57])box(x,cornice+k,.21,.43,.078,.38,dark)
  break
 }
 case 'canglue':{ // scalloped reef buttresses and pearl fan
  for(const s of ends){
   for(let j=0;j<6;j++){
    const a=j/5
    box(s*edge*(.88+.12*Math.sin(a*Math.PI)),(.5+j)*h/6,.18,.2+.14*a*a,h/6+.02,.27,j===4?gold:wall)
   }
   for(let j=0;j<5;j++)beamTo(s*edge*.8,h-.22,s*edge*(.32+j*.16),h+.32-.047*(j-2)**2,.32,.068,j%2?gold:glass)
  }
  if(zone==='market'||major)ring(0,h+.18,.22,.24,gold,10)
  break
 }
 }
}
