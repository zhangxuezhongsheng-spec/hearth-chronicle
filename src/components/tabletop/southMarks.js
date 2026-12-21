// The seven silhouettes follow outputs/south-marks.svg.  Walkable landmarks have
// no solid centre. Their large counterparts stand beyond the navigation plane.
const hues={
 bloodplume:[0x522039,0x992f47,0xff7143],shadow_vale:[0x38294c,0x705182,0xc18bff],
 silent_tomb:[0x424759,0x92919b,0x96f4e6],moltenhold:[0x493436,0xa64b33,0xff9c36],
 bone_hills:[0x673631,0xad664c,0xff7847],rotmarsh:[0x443932,0x58815b,0xbbf06f],
 ashport:[0x384556,0x4a7380,0x87edd9]
}
export function southMarks({B,town,zone,x,z,k}){
 const [wall,tile,fire]=hues[town]
 const gold=0xd8a86b,ivory=0xf6dab0,black=0x221e2c,sides=[-1,1]
 const b=(u,y,v,w,h,d,c,t=0)=>B(x+u,y,z+v,w,h,d,c,t)
 function rod(u,y,U,Y,v,r,c,d=r){
  b((u+U)/2,(y+Y)/2,v,Math.hypot(u-U,y-Y)+.01,r,d,c,Math.atan2(Y-y,U-u))
 }
 function circle(u,y,v,r,c,t=.09){
  for(let i=0;i<20;i++){const a=i*Math.PI/10;b(u+r*Math.cos(a),y+r*Math.sin(a),v,t,r*.326,t,c,a)}
 }
 function flame(u,y,v,r){
  for(let j=-3;j<=3;j++){
   const h=r*(.28+.14*(3-Math.abs(j))+.1*(j&1))
   b(u+j*r*.111,y+h/2,v,r*.115,h,r*.18,j%2?fire:0xffcc77,-.18)
  }
 }
 function tower(u,h,r,v,needle=true){
  b(u,h/2,v-r,r*2,h,r*2,wall)
  for(const s of sides){
   b(u+s*r*.94,h*.48,v,r*.18,h*.97,.32,tile)
   for(let j=0;j<3;j++){
    b(u+s*r*.47,h*(.2+j*.27),v,r*.21,h*.15,.16,black)
    b(u+s*r*.47,h*(.2+j*.27),v+.08,r*.082,h*.12,.06,fire)
   }
  }
  for(let j=0;j<3;j++)b(u,h-.5+j*.24,v-r,2*r+j*.19,.22,2*r+j*.19,j===1?gold:black)
  if(needle){
   for(let j=0;j<14;j++){
    const w=.12+2.31*r*(1-j/14)**1.33
    b(u,h+.16+r*j*.197,v-r,w,r*.2,w,j%4===0?gold:tile)
   }
   b(u,h+r*2.87,v-r,.13,r*.72,.13,gold)
  }else flame(u,h+.13,v-r,r*2)
 }
 function horn(u,y,v,r,s){
  const pt=j=>[u+s*r*(j*.23-j*j*.008),y+r*j*j*.023]
  for(let j=0;j<8;j++)rod(...pt(j),...pt(j+1),v,r*(.41-j*.05),j===2?gold:ivory)
 }
 function skull(y,r,v){
  for(const s of sides){
   horn(.31*s*r,y+.2*r,v,r,s)
   b(s*r*.27,y,v,.52*r,.62*r,.35*r,ivory,.15*s)
   b(s*.26*r,y+.03*r,v+.21*r,.28*r,.14*r,.12*r,black,.28*s)
   b(s*.26*r,y+.03*r,v+.28*r,.08*r,.07*r,.04*r,fire)
   b(s*.16*r,y-.33*r,v,.21*r,.44*r,.27*r,ivory)
  }
 }
 function tension(u,y,U,Y,v){
  for(let j=0;j<10;j++){
   const pt=i=>[u+(U-u)*i/10,y+(Y-y)*i/10-.85*Math.sin(i*Math.PI/10)]
   rod(...pt(j),...pt(j+1),v,.06,gold)
  }
 }
 if(k==='skyline'){
  if(town==='bloodplume'){
   const h={gate:7,market:9,slums:6,noble:11,palace:14}[zone]||8
   tower(0,h,2.6,-3)
   for(const s of sides){
    for(let j=0;j<3;j++){
     const u=s*(4.4+4.2*j),H=h*(j===1?.64:.84)
     tower(u,H,1.41,-1-j)
     tension(u,H,s*j*4.2,h*.78,-1)
     b(u,H*.65,-.68-j,1.15,H*.48,.13,0x9c1536)
     b(u,H*.68,-.57-j,.65,.65,.12,gold,.785)
    }
    for(let j=0;j<7;j++)rod(s*(1+j*.51),h*.45+j*.49,s*(3+j*.68),h*.79+j*.56,0,.34-j*.031,ivory)
   }
   skull(h*.64,2.2,-2.4)
  }else if(town==='shadow_vale'){
   const h=zone==='low'?18:zone==='market'?12:8
   for(let j=-4;j<=4;j++){
    const H=h/(Math.abs(j)*.24+1)
    for(let n=0;n<15;n++){
     const w=1.8+Math.cos(n*.38)*.87
     b(j*3.8+.46*Math.sin(n*.41),H*n/15,-Math.abs(j),w,H*.074,w,n%5?wall:tile)
    }
    circle(j*3.8,H,-Math.abs(j),1.44,fire,.14)
    b(j*3.8,H,-Math.abs(j),.51,1.18,.44,gold,.785)
    if(j<4)tension(j*3.8,H*.75,(j+1)*3.8,H*.67,.1)
   }
  }else if(town==='silent_tomb'){
   const H=zone==='cathedral'?13:zone==='gate'?8:6
   b(0,H*.42,-3,22,H*.84,4,wall)
   for(let j=-5;j<=5;j++){
    const u=j*2
    b(u,H*.35,-.79,1.55,H*.62,.33,black)
    for(const s of sides){
     rod(u+s*.84,H*.59,u,H*.77,-.5,.16,ivory)
     b(u+s*.84,H*.3,-.52,.17,H*.6,.32,tile)
     b(u+s*.28,H*.34,-.57,.12,H*.5,.12,fire)
    }
   }
   for(const s of sides){tower(s*12,H,1.74,0);rod(0,H+2,10*s,H*.84,-1,.4,tile)}
   circle(0,H*.81,-.14,1.65,gold,.24)
   circle(0,H*.81,0,1.28,fire,.15)
  }else if(town==='moltenhold'){
   for(let j=-4;j<=4;j++){
    const h=(zone==='keep'?7:4)+(j%2?1:4)
    tower(j*3.7,h,1.2,-1,false)
    b(j*3.7,h*.27,-.72,1,h*.55,.3,fire)
    b(j*3.7,h*.61,-.71,3.8,.22,.33,gold)
    if(j%2===0)circle(j*3.7,h*.61,-.34,1.06,tile,.32)
   }
  }else if(town==='bone_hills'){
   for(let i=0;i<8;i++)for(const s of sides){
    const u=s*(3+i*1.51)
    rod(u,0,u*.81,5+i*.43,-i,.77,ivory)
    rod(u*.81,5+i*.43,u*.29,8+i*.43,-i,.58,ivory)
    horn(u*.81,5+i*.43,-i,1.92,s)
   }
   skull(9,4.8,.4)
  }else if(town==='rotmarsh'){
   for(let i=-3;i<=3;i++){
    const u=i*5,H=3+Math.abs(i%3)*1.4
    for(const s of sides){
     b(u+1.65*s,H/2,0,.31,H,.31,wall)
     rod(u+s*2.63,H,u,H+4,0,.39,tile)
     horn(u+s*1.3,H+1.94,.19,1.12,s)
    }
    for(let j=0;j<12;j++)b(u,H+.32*j,-1,5-.38*j,.36,3,j%4?tile:wall)
    for(let j=0;j<7;j++)b(u+j*.51-1.53,H-.96,.22,.088,1.85-j*.13,.12,j%2?tile:fire)
   }
  }else{
   for(let j=-2;j<=2;j++){
    const u=j*6.3,H=(zone==='port'?11:7)+j%2*3
    b(u,H/2,-1,.18,H,.19,black)
    rod(u-2.46,H*.88,u+2.46,H*.88,-.95,.13,woodColor())
    for(let n=0;n<13;n++)b(u+.38*Math.sin(n*.24),H*(.85-.04*n),-.75,4.72-.16*n,.041*H,.22,n%4?tile:wall)
    for(const s of sides)rod(u+s*2.72,0,u,H,-.6,.056,gold)
    b(u,H*.65,-.47,.78,.78,.1,ivory,.785)
   }
  }
  return
 }
 function woodColor(){return 0x83503a}
 const post=(u,h)=>{b(u,h/2,-.42,.12,h,.13,wall);b(u,h,-.42,.23,.11,.24,gold)}
 if(k==='lm_mire_herb_beds'){
  for(let j=-6;j<=6;j++){
   const h=1.1+.56*Math.cos(j*2)
   rod(j*.083,.08,j*.108,h,-.36,.066,tile)
   for(const s of sides)b(j*.108+s*.065,h,-.36,.086,.28,.09,j%3?fire:0xc277cc,s*.49)
  }
  return
 }
 if(k==='lm_soulmelt_well'||k==='lm_blood_trial_ground'){
  for(let j=0;j<24;j++){
   const a=j*Math.PI/12
   b(.71*Math.cos(a),.065,.71*Math.sin(a),.16,.095,.16,j%2?gold:fire)
  }
  for(const s of sides){post(s*.63,1);flame(s*.63,1,-.43,.45)}
  return
 }
 for(const s of sides)post(.66*s,2.21)
 b(0,2.25,-.42,1.62,.19,.32,tile)
 if(k==='lm_bone_king_hall'||k==='lm_crimson_throne'){
  skull(2.69,.72,-.31)
 }else if(k==='lm_nightmare_maze'||k==='lm_evernight_tower'){
  for(let j=0;j<4;j++)b(0,2.87,-.33+j*.087,1.07-.22*j,1.07-.22*j,.094,j%2?wall:fire,j*.34)
  if(k==='lm_evernight_tower'){
   // The crown rests on a vault. The passage and its interaction point stay open.
   for(const s of sides){
    tower(s*1.37,4.08,.32,-.34)
    rod(s*1.35,3.14,s*.44,4.39,-.47,.21,gold)
    rod(s*1.34,3.01,s*.32,4.24,-.47,.3,wall)
   }
   for(let j=0;j<22;j++){
    const w=1.78+.21*Math.cos(j*.32)
    b(0,3.6+j*.14,-.68,w,.148,1.28,j%7?wall:gold)
   }
   for(const i of [-1,0,1]){
    b(i*.55,5.14,-.016,.34,1.75,.1,black)
    b(i*.55,5.14,.047,.095,1.55,.055,fire)
    for(const s of sides)rod(i*.55+s*.18,6,i*.55,6.32,.016,.053,gold)
   }
   for(let j=0;j<19;j++){
    const r=.08+2.44*(1-j/19)**1.64
    b(0,6.69+j*.13,-.66,r,.137,r*.84,j%6?tile:gold)
   }
   circle(0,9.45,-.66,.34,gold)
   b(0,9.46,-.66,.22,.22,.15,fire,.785)
  }
 }else if(k==='lm_blood_oath_valley'){
  for(const s of sides)for(let i=0;i<11;i++)b(s*.66,.36+i*.16,-.33,i%2?.1:.046,.044,.03,fire,i*.73)
  b(0,2.58,-.39,.54,.54,.15,gold,.785)
 }else if(k==='lm_golem_arena'){
  circle(0,2.66,-.38,.45,gold,.11)
  for(let j=0;j<8;j++)b(.49*Math.cos(j*.785),2.66+.49*Math.sin(j*.785),-.37,.17,.17,.16,tile,.785*j)
  b(0,2.66,-.31,.35,.15,.1,fire)
 }else if(k==='lm_thousand_forges'||k==='lm_ember_tower'){
  for(let j=-1;j<=1;j++)tower(j*.56,2.73+.49*(1-Math.abs(j)),.2,-.47,false)
 }else if(k==='lm_silent_corridor'){
  for(const s of sides)rod(s*.67,2.12,0,3,-.38,.15,ivory)
  circle(0,2.58,-.38,.23,fire)
  for(const s of sides){
   for(const dx of [1.55,3.1]){
    const u=s*dx
    b(u,1.19,-.46,.19,2.38,.22,ivory)
    for(const y of [.14,2.26])b(u,y,-.46,.34,.26,.38,tile)
    const mid=s*(dx-.775)
    for(const d of sides){
     rod(mid+d*.74,2.2,mid,3.05,-.46,.15,ivory)
     rod(mid+d*.68,2.06,mid,2.84,-.46,.067,gold)
    }
    b(mid,2.49,-.42,.07,.62,.08,gold)
    b(mid,2.16,-.42,.18,.23,.18,fire,.785)
   }
  }
  for(let j=0;j<7;j++)b(0,3.09+j*.062,-.51,6.62-j*.12,.069,1.28-j*.14,j%3?tile:ivory)
 }else if(k==='lm_greysail_pier'){
  post(.65,3.82)
  for(let i=0;i<10;i++)b(.52-i*.057,3.63-i*.126,-.38,.16+i*.115,.129,.09,i%2?tile:wall)
 }else if(k==='lm_abyss_exchange'){
  b(0,2.87,-.37,2,.077,.08,gold)
  for(const s of sides){
   for(const t of sides)rod(s*.82,2.88,s*.82+t*.15,2.48,-.3,.033,ivory)
   b(s*.82,2.46,-.3,.43,.086,.32,gold)
  }
 }else{
  for(let i=-4;i<=4;i++){
   const c=i%2?ivory:k==='lm_lust_park'?0xed7ba4:tile
   b(i*.192,2.37,-.27,.19,.17,.68,c)
   b(i*.192,2.25,.04,.16,.16,.16,c,.785)
  }
  for(const s of sides)b(.67*s,1.73,-.31,.22,.4,.22,fire)
  if(k==='lm_succubus_banquet')circle(0,2.77,-.38,.31,gold)
 }
}
