// Front sections (main and satellites):
// iron |▥╱◇╲▥|   blood /|/▲\|\   Longan ︿/︿   sea ((◉))   steppe /‾^‾\
export function worldCourt({area,B,boxes,roofs,label,x,z,w,d,name,lamps,id}){
 const main=id==='b_palace_main',town=area.key.split('/')[0]
 const palettes={
  ironforge:[0x514a49,0xa75a32,0xf1aa48,0xff7727],
  bloodplume:[0x372636,0x711939,0xba6670,0xff3146],
  longan:[0xa93529,0xe29531,0xffcf67,0xffe5a4],
  canglue:[0xb6ddd9,0x2a8197,0xffdb9d,0x89ffff],
  jinzhang:[0xe5cdaa,0xc58d32,0xffd165,0xffe08e]
 }
 if(!palettes[town]||(!main&&!id?.startsWith('b_palace_wing_')))return false
 const [stone,roof,gold,glass]=palettes[town],dark=0x202436,base=0x79726e
 const start=boxes.length,f=z+d/2,r=w/2,H=main?4.5:2.69,sides=[-1,1]
 const b=(u,y,v,W,h,D,c,a=0)=>B(x+u,y,f+v,W,h,D,c,a)
 const band=(y,W,h,D,c)=>b(0,y,-d*.5,W,h,D,c)
 const rod=(u,y,U,Y,v,t,c)=>b((u+U)/2,(y+Y)/2,v,Math.hypot(u-U,y-Y)+.024,t,t,c,Math.atan2(Y-y,U-u))
 function ring(u,y,v,R,c){
  for(let i=0;i<24;i++){const t=i*Math.PI/12;b(u+R*Math.sin(t),y+R*Math.cos(t),v,R*.273,.062,.09,c,-t)}
 }
 function spire(u,y,R,h,c){
  for(let j=0;j<15;j++)b(u,y+h*(j+.5)/15,-d*.48,R*(1-j/15),h/14,R*(1-j/15),j%5?c:gold)
  b(u,y+h+.14,-d*.48,.13,.41,.14,glass,.36)
 }
 for(let i=0;i<4;i++)band(.065+i*.13,w+.18-i*.06,.13,d+.14-i*.04,i===2?gold:base)
 band(H*.5+.21,w-.11,H-.42,d-.17,stone)
 for(const s of sides){
  b(s*.244,1.12,.01,.46,1.55,.13,dark)
  for(let j=0;j<4;j++)b(s*(.054+j*.109),1.14,.1,.059,1.45,.058,roof)
  b(s*.098,1.15,.155,.09,.09,.044,gold,.785)
  b(s*.558,1.22,.116,.12,1.74,.23,gold)
  if(main){
   lamps.push([x+s*.84,f+.2,1.8])
   for(const j of [1,2,3]){
    const u=s*r*(.32+j*.158)
    b(u,1.53,.028,.32,1.25,.12,dark)
    b(u,1.54,.101,.21,1.02,.067,glass)
    b(u,1.53,.157,.039,1.16,.049,stone)
    for(const a of sides)b(u,1.54+a*.6,.133,.39,.09,.15,gold)
   }
  }
 }
 band(H,w+.22,.18,d+.13,gold)
 if(main){
  band(2.56,w+.08,.18,d+.02,roof)
  for(let j=-4;j<=4;j++){
   b(j*w*.099,3.51,.04,.29,1.21,.16,dark)
   b(j*w*.099,3.51,.143,.163,1.05,.064,glass)
  }
  ring(0,3.53,.26,.71,gold)
  b(0,3.53,.27,.83,.83,.12,roof,.785)
  b(0,3.53,.34,.43,.43,.09,glass,.785)
 }
 if(town==='ironforge'){
  for(const s of sides){
   for(let i=0;i<10;i++)b(s*(r-.2),H*(i+.5)*.1,.06,.45,H*.093,.41,i%3?base:stone)
   b(s*r*.8,H+.51,-d*.5,.63,1.2,.7,dark)
   for(let j=0;j<4;j++)b(s*r*.8,H+.2+j*.28,-d*.5,.68,.09,.73,gold)
   rod(s*r,H+.06,0,H+1.44,.02,.21,roof)
  }
  for(let j=0;j<9;j++)band(H+.08+j*.15,w*(1-j*.104),.158,d,dark)
  ring(0,H+.48,.12,.4,gold)
  for(let j=0;j<8;j++)b(0,H+.48,.11,1.03,.064,.08,roof,j*Math.PI/8)
 }else if(town==='bloodplume'){
  spire(0,H,w*.79,main?3.9:2.15,roof)
  for(const s of sides){
   spire(s*r*.91,H+.69,.82,2.8,dark)
   b(s*r*.91,(H+.7)/2,-d*.48,.5,H+.7,d,stone)
   for(let j=0;j<5;j++){
    const X=s*(.55+j*.118)
    rod(X,.51,s*r*.96,H-.62+j*.19,.23,.088,j%2?roof:dark)
   }
   b(s*r*.91,H,.21,.29,.69,.11,glass,.22*s)
  }
 }else if(town==='longan'){
  for(const y of main?[2.53,H]:[H]){
   for(let j=0;j<9;j++){
    const D=y===H?d+.74-j*.181:.74-j*.072
    b(0,y+.13+j*.084,y===H?-d*.5:.31-j*.049,w+.59-j*.179,.093,D,j%3?roof:gold)
   }
   for(const s of sides){
    rod(s*(r-.46),y+.13,s*(r+.46),y+.51,.39,.126,gold)
    for(let j=0;j<3;j++)b(s*(r-.2),y-.36+j*.14,.21,.27+j*.18,.13,.42,stone)
    b(s*(r-.26),y-.66,.45,.26,.4,.24,0xf34b21)
    b(s*(r-.26),y-.93,.45,.044,.19,.06,gold)
   }
  }
  for(const s of sides)b(s*(r-.13),H*.5,.1,.18,H,.2,stone)
 }else if(town==='canglue'){
  for(let j=0;j<14;j++){
   const size=Math.sqrt(1-(j/14)**2)
   band(H+.089+j*.136,(w+.35)*size,.15,(d+.25)*size,j%4?roof:gold)
  }
  for(const s of sides){
   for(let j=0;j<6;j++)rod(s*.14,H+.16,s*r*j*.185,H+1.81-.046*j*j,.12,.073,j%2?stone:glass)
   rod(s*r*.83,.4,s*r,H+.52,.15,.14,gold)
   spire(s*r,H+.54,.45,1.22,glass)
  }
  ring(0,H+2,.03,.39,gold)
 }else{
  for(let j=0;j<14;j++)band(H+j*.136,(w+.46)*(1-j*.066),.153,(d+.34)*(1-j*.066),j%4?roof:gold)
  for(const s of sides){
   rod(0,H+1.9,s*(r+.26),H,.16,.1,stone)
   for(let j=0;j<5;j++)b(s*(r-.11),.69+j*.31,.11,.235,.235,.1,j%2?roof:0x9a3342,.785)
   rod(s*.27,H+1.87,s*.58,H+2.3,.1,.15,gold)
  }
  b(0,H+2.09,0,.18,.78,.12,gold)
 }
 const board=label(x,2.17,f+.29,name)
 board?.scale?.setScalar(Math.min(w*.38,1.25))
 roofs.push({start,end:boxes.length,x,z,w,f,h:H+4,name,board,arcade:true})
 return true
}
