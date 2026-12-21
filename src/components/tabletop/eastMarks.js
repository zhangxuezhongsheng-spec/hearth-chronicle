// Regional silhouettes and traversable street details. +z faces the road.
export function eastMarks({B,town,zone,x,z,k,name,seed}){
 const sky=k==='skyline',gold=0xeeb458,light=0xffdf8a,red=0xb1392a,wood=0x66372a,dark=0x273548,ivory=0xf2e4c2,sea=0x23768c,foam=0x8ce6da,rose=0xdf7568
 const sides=[-1,1],pi=Math.PI
 const b=(a,y,v,w,h,d,c,r=0)=>B(x+a,y,z+v,w,h,d,c,r)
 const beam=(a,y,A,Y,v,r,c)=>b((a+A)/2,(y+Y)/2,v,Math.hypot(A-a,Y-y)+.02,r,r,c,Math.atan2(Y-y,A-a))
 function ring(a,y,v,r,c,N=16){for(let i=0;i<N;i++){const t=2*pi*i/N;b(a+r*Math.cos(t),y+r*Math.sin(t),v,.07*r+.027,r*6.4/N,.11,c,t)}}
 function bulb(a,y,v,r,c){for(let i=-3;i<=3;i++)b(a,y+i*r*.28,v,r*Math.sqrt(4-i*i*.34),.30*r,r*1.4,i*i===9?gold:c)}
 function flag(a,y,v,c,r=1){
  b(a,y/2,v,.08,y,.08,wood)
  for(let j=0;j<7;j++)b(a+.09*r*(j+1),y-.38-j*.022,v+.07*Math.sin(j),.104,.61-j*.045,.05,j===1?gold:c)
  b(a,y,v,.17,.17,.17,gold,.785)
 }
 function roof(a,y,v,r,c){
  for(let j=0;j<8;j++){
   const u=j/8
   b(a,y+r*u*.44,v,r*2*(1-.73*u),r*.074,r*(.86-.55*u),j===0?gold:j%2?c:dark)
  }
  for(const s of sides){
   beam(a+s*r*.67,y,a+s*r*1.08,y+r*.16,v+r*.42,.09,gold)
   bulb(a+s*r*.86,y-r*.15,v+r*.36,r*.092,red)
  }
 }
 function pagoda(a,v,r,n,c){
  for(let i=0;i<n;i++){
   const y=i*r*.76,R=r*(1-i*.105)
   b(a,y+r*.37,v,R*1.36,r*.74,R*.66,ivory)
   for(let j=-3;j<=3;j++){
    b(a+j*R*.187,y+r*.36,v+R*.345,R*.145,r*.4,.1,j===0?wood:light)
    b(a+j*R*.193,y+r*.35,v+R*.4,.09,r*.7,.16,red)
   }
   roof(a,y+r*.69,v,R,c)
  }
  bulb(a,n*r*.76+r*.31,v,.22,gold)
 }
 function sail(a,v,R,c){
  for(let i=0;i<6;i++)b(a,(i+.5)*R*.058,v,R*(1.3+i*.14),R*.063,R*.6,i===5?gold:wood)
  for(const s of [-1,0,1]){
   const u=a+s*R*.61,H=R*(s?1.31:1.83)
   b(u,H/2,v,.085,H,.1,wood)
   for(let j=0;j<10;j++)b(u,H*(.36+.056*j),v+R*.11*Math.sin(j*.35),R*(.58-j*.018),H*.059,.091,j%4?c:gold)
   beam(u,H,a+s*R*.985,.35*R,v,.038,wood)
  }
 }
 function tent(a,v,r,c){
  for(let i=0;i<16;i++){
   const t=i*pi/8
   b(a+r*.83*Math.sin(t),r*.24,v+r*.83*Math.cos(t),r*.39,r*.48,r*.39,i%4?ivory:c)
  }
  for(let i=0;i<14;i++){
   const R=r*(.19+.94*(1-i/14)**1.7)
   b(a,r*(.5+i*.047),v,2*R,r*.053,1.8*R,i%5?c:gold)
  }
  b(a,.25*r,v+r*.98,r*.45,.5*r,.14,wood)
  flag(a,r*1.55,v,red)
 }
 function shell(a,v,r,c){
  for(let j=-6;j<=6;j++){
   const t=j*.17
   b(a+r*.45*Math.sin(t),r*(.65+.27*Math.cos(t)),v+.14*Math.abs(j),r*.18,r*(1.6-.08*Math.abs(j)),r*.6,j%2?c:ivory,-t)
  }
  bulb(a,r*.69,v+1,r*.42,foam)
  ring(a,r*.69,v+1+r*.34,r*.46,gold)
 }
 function tower(a,v,R,c){
  for(let i=0;i<13;i++)b(a,R*(i+.5)*.21,v,R*(1.1-i*.044),R*.22,R*(1.1-i*.044),i%6<2?c:ivory)
  for(let j=0;j<5;j++)b(a,R*(2.78+.14*j),v,R*(j%4?.72:1.06),R*.149,R*(j%4?.72:1.06),j%4?light:dark)
  for(let j=0;j<6;j++)b(a,R*(3.44+j*.085),v,R*(1-j*.16),R*.089,R*(1-j*.16),c)
 }
 function elm(a,v,r){
  b(a,r*.51,v,r*.21,r*1.1,r*.26,wood)
  for(let i=-4;i<=4;i++){
   const u=a+i*r*.2,y=r*(1.24-.025*i*i)
   beam(a,r*.33,u,y,v,r*.094,wood)
   for(let j=0;j<7;j++)b(u+r*.19*Math.sin(j),y+r*.105*Math.cos(i+j),v+.37*Math.cos(j),.39*r,.35*r,.54*r,[0x405f3e,0x5b833e,0x91ac57][j%3],.3*Math.sin(i+j))
   b(u,y-.23*r,v+.42*r,.08,r*.38,.065,red,i*.05)
  }
 }
 const wharf=/ferry|docks|port|shibo/.test(zone)
 if(sky){
  const n=Array.from(zone).reduce((s,c)=>s+c.charCodeAt(0),0)
  for(let i=-3;i<=3;i++){
   const a=i*8,v=-Math.abs(i)*1.25-4,R=i===0?5.4:2.7+((n+Math.abs(i)*3)%7)*.22
   switch(town){
    case 'longan':pagoda(a,v,R,i?1+(n+i+3)%2:zone==='palace'?4:zone==='yujie'?3:2,zone==='palace'?gold:0x37647a);break
    case 'pingjiang':if(zone==='yuanlin'&&i%2)elm(a,v,R);else pagoda(a,v,R,zone==='zhifang'?1:i?1:2,0x486168);break
    case 'quanzhou':if(i%2||wharf&&!i)sail(a,v,R,red);else pagoda(a,v,R,2,red);break
    case 'qingqiu':if(!i||i%2)elm(a,v,R*1.46);else pagoda(a,v,R,1,wood);break
    case 'jinzhang':tent(a,v,R*(zone==='palace'&&!i?1.6:1),zone==='beiyuan'?ivory:zone==='nanyuan'?red:gold);break
    case 'yinghe':if(i||zone==='chama')tent(a,v,R,sea);else for(const s of sides){beam(0,5,s*6,8,0,.33,wood);for(let j=0;j<9;j++)b(s*(1+j*.58),5.1+j*.29,0,.62,2-j*.105,.46,j%2?ivory:dark,-s*.37)}break
    case 'canglue':shell(a,v,R*(zone==='palace'?1.45:1),[sea,rose,foam,0xb496d2][(n+i+3)%4]);break
    case 'tidehaven':if(!i&&zone==='noble')pagoda(a,v,R,2,sea);else sail(a,v,R,zone==='lower'?dark:zone==='palace'?gold:ivory);break
    case 'coral_bay':if(i%2||zone==='town')shell(a,v,R,rose);else sail(a,v,R,rose);break
    case 'coast_ferry':if(i||!wharf)sail(a,v,R,ivory);else tower(a,v,3,red)
   }
  }
  return
 }
 const match=r=>r.test(k)
 if(match(/old_elm|bamboo_lake|ping_garden/)){elm(0,-1.2,2.3);return}
 if(match(/lighthouse|reef_light/)){tower(0,-1,1.14,town==='canglue'?sea:red);return}
 if(match(/spirit_shrine|pearl_bath|tide_mirror|four_seasons/)){shell(0,-1.1,1.65,town==='coral_bay'?rose:sea);return}
 if(match(/pier|pearl_dock|pleasure_boat/)){sail(0,-1,1.82,town==='pingjiang'?red:ivory);return}
 if(match(/rainbow_bridge/)){
  for(let j=-10;j<=10;j++)for(const y of [.19,.73])b(j*.21,y+.77-j*j*.007,-.96,.23,.085,y<.4?1:.07,y<.4?wood:red,-j*.067)
  for(let j=-4;j<=4;j++)b(j*.49,.41+.77-j*j*.038,-.96,.07,.61,.07,gold)
  return
 }
 if(match(/tent|south_court|wild_horse/)){tent(0,-1.85,1.7,match(/golden/)?gold:sea);return}
 if(match(/ovoo|naadam|falconry|post_station|tea_horse/)){
  for(const s of sides)flag(s*.94,2.86,-.81,s<0?sea:red,s)
  if(match(/ovoo/))for(let j=0;j<7;j++)b(0,.1+j*.2,-.92,1.4-j*.18,.21,1.24-j*.15,j%2?0x957e79:0x75605c)
  if(match(/falconry/))for(const s of sides){beam(0,2.1,s*.91,2.6,-.9,.18,wood);b(0,2.08,-.9,.23,.45,.28,ivory)}
  return
 }
 const dye=match(/taimiao|xuande|xiantang/)?gold:match(/faceless|gunpowder/)?dark:match(/seven_tides|lingxu|weaving/)?sea:red
 for(const s of sides){
  b(s*.92,1.25,-.67,.125,2.5,.136,dye)
  for(const y of [.15,2.13,2.39])b(s*.92,y,-.67,.27,.14,.26,gold)
  bulb(s*.69,1.97,-.57,.145,match(/night_market|goulan/)?red:light)
 }
 roof(0,2.42,-.78,1.37,dye)
 if(match(/xuande|taifei|taixue/))roof(0,2.92,-.83,1.08,sea)
 if(match(/night_market|goulan|seven_tides/))for(let i=-3;i<=3;i++)bulb(i*.36,2.25,-.1,.11,i%2?red:light)
 if(match(/weaving|huji|jinyu|shangqin/))for(const s of sides)for(let j=0;j<3;j++)b(s*(.85+j*.135),1.22,-.84,.135,1.67-j*.15,.07,[dye,ivory,gold][j])
}
