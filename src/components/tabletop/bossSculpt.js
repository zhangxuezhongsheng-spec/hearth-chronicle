// Viewed from the south. North wall at -3, trim at -2; the two rows in front stay clear.
//      left buttress | heraldry / relic | right buttress
//      ---------------- apron ----------------
//                    guardian
//            approach from the south
export function bossSculpt({B,beam,boss}){
 const gold=0xe8b659,stone=0x837782,night=0x363044,wood=0x634033,bone=0xf4dba8,ice=0xa4ebff,fire=0xff712e,jade=0x65dfbf,red=0xb42c43,purple=0xb67fee
 const sides=f=>{for(const s of [-1,1])f(s)}
 const block=(x,y,w,h,c,d=.4,z=-2.52)=>B(x,y,z,w,h,d,c)
 const line=(x,y,u,v,w,c,z=-2.27)=>beam(x,y,z,u,v,z,w,c)
 const path=(pts,w,c,z)=>pts.slice(1).forEach(([x,y],i)=>line(...pts[i],x,y,w,c,z))
 function arc(x,y,r,c,w=.11,a=0,b=2*Math.PI,h=r,z=-2.28){
  path(Array.from({length:25},(_,i)=>[x+r*Math.cos(a+(b-a)*i/24),y+h*Math.sin(a+(b-a)*i/24)]),w,c,z)
 }
 function gem(x,y,r,c,z=-2.03){
  for(let i=-4;i<=4;i++)block(x+r*i*.135,y,r*.152,r*(2-Math.abs(i)*.39),i<0?c:i===0?0xfff2bc:c,.19,z+(.05-Math.abs(i)*.013))
  line(x-r*.37,y,x,y+r*.66,r*.075,0xfff9dd,z+.13)
 }
 function pillar(x,h,c,t){
  block(x,h*.5-.35,.56,h+.7,c,.69)
  for(let i=0;i<3;i++)block(x,i*.15,1.04-i*.13,.16,i===1?t:c,.92-i*.08)
  for(const [v,w,col] of [[h-.32,.68,t],[h-.19,.82,c],[h-.05,.93,t]])block(x,v,w,.14,col,w)
  block(x,h*.46,.22,h*.55,night,.05,-2.16)
  gem(x,h*.57,.16,t,-2.1)
 }
 function flag(x,h,c,t=gold){
  line(x,-.65,x,h,.115,wood)
  line(x-.62,h-.32,x+.62,h-.32,.09,t)
  gem(x,h,.19,t)
  for(let i=-4;i<=4;i++){
   const l=1.43-Math.abs(i)*.109
   block(x+i*.11,h-.36-l*.5,.115,l,Math.abs(i)===4?t:c,.06,-2.18+.055*Math.sin(i))
  }
  gem(x,h-.87,.28,t,-2)
 }
 function rays(y,r,n,c){
  arc(0,y,r,c,.13)
  for(let i=0;i<n;i++){
   const a=i*Math.PI*2/n,x=Math.cos(a),v=Math.sin(a)
   line(x*r,y+v*r,x*(r+(i%2?.27:.51)),y+v*(r+(i%2?.27:.51)),.1,c)
  }
 }
 function wing(s,c,t,down=0){
  path([[s*.27,1.45],[s*1.43,2.4],[s*3.75,3.12-down]],.18,t)
  for(let i=0;i<10;i++){
   const x=.64+i*.29,y=1.6+.26*i-.015*i*i
   line(x*s,y-down*i/11,(x+.68)*s,y-1.13+i*.055-down,.27,i%3?c:t,-2.41)
   line(x*s,y+.13-down*i/11,(x+.39)*s,y-.49-down*i/11,.19,t,-2.17)
  }
 }
 function icePeak(x,h,c){
  for(let i=0;i<8;i++)block(x,h*(i+.5)/8-.15,(9-i)*.12,h/8+.02,c,(9-i)*.105)
  line(x-.44,.25,x,h-.25,.09,0xe9faff,-2.02)
 }
 function sail(x,h,c,slant){
  line(x,-.45,x+slant,h,.18,wood)
  for(let i=0;i<8;i++){
   const y=h-.48-i*.24
   block(x+slant*y/h,y,2.3-i*.09,.245,i%4===0?bone:c,.1,-2.47+.36*Math.sin(i*.43))
  }
  line(x+slant-1.45,h-.32,x+slant+1.45,h-.32,.12,wood)
  sides(s=>line(x+slant,h,x+2*s,.03,.045,bone,-2.81))
 }
 function crown(c,t,n){
  arc(0,1.04,2,t,.14,Math.PI,2*Math.PI,.53)
  for(let i=-n;i<=n;i++){
   const a=i/n,h=2.24+.56*Math.cos(i*Math.PI)
   line(a*1.65,.62,a*2,h,.23,c)
   gem(a*2,h,.23,t)
  }
  arc(0,1.46,1.83,t,.15,Math.PI,2*Math.PI,.4,-2.08)
 }
 function gate(c,t){
  sides(s=>pillar(s*3.25,2.67,c,t))
  for(let i=0;i<4;i++){
   block(0,2.71+i*.13,7.35+i*.22,.14,i===0?t:night,.87)
   sides(s=>line(s*(3.62+i*.1),2.71+i*.13,s*(4.21+i*.08),2.99+i*.13,.15,night))
  }
  sides(s=>{line(s*2,2.62,s*2,2.07,.05,t);gem(s*2,1.9,.32,red)})
 }
 switch(boss.specialMapId?.startsWith("sm_mythic_")?boss.specialMapId:boss.townId){
 case 'dawnlight':
  sides(s=>{
   path([[s*3.8,-.53],[s*2.7,1.25],[s*2.4,2.31],[s*.73,3.1]],.56,wood)
   for(let i=0;i<6;i++){
    const x=(1.2+i*.54)*s,y=3.07-i*.13
    line(2.8*s,1.25,x,y,.18,wood)
    block(x,y,.83,.42,i%2?0x678645:0x354c3e,.86)
    line(x,y,x,y-.61-i%3*.3,.057,0x456630)
   }
  });crown(wood,jade,2);break
 case 'soriel':
  sides(s=>{pillar(s*3.2,3.03,0xbda889,gold);flag(s*1.95,2.69,0x395488)})
  rays(1.84,1.02,12,gold);gem(0,1.84,.73,ice);break
 case 'rhineburg':
  sides(s=>{pillar(s*3.36,2.94,night,fire);for(let j=0;j<4;j++)block(s*2.19,.52+j*.44,1.2,.19,fire)})
  rays(1.7,1.14,14,stone);arc(0,1.7,.84,fire);block(0,1.65,1.13,.6,night);line(0,.46,0,1.56,.21,gold);break
 case 'albena':
  sides(s=>{flag(s*3.6,3.42,red);wing(s,night,red,.68)})
  arc(0,2.02,.79,gold);gem(0,2,.68,red);break
 case 'rivervale':
  for(let i=-3;i<=3;i++){
   const x=i*1.2
   if(i%2)flag(x,3.24-Math.abs(i)*.34,i<0?red:0x33455e)
   else {line(x,-.36,x+.25,1.92,.16,stone);line(x-.29,1.55,x+.74,1.4,.14,gold);gem(x+.25,2,.15,gold)}
  }break
 case 'coast_ferry':sail(-1.29,3.35,0x918271,-.71);sail(1.15,2.72,0x5d524e,.54)
  for(let i=0;i<4;i++)block(0,.1+i*.2,5.3+i*.55,.19,wood,.64,-2.14);break
 case 'ironforge':
  for(const x of [-3.54,-1.77,0,1.77,3.54]){
   const y=3.26-.32*Math.abs(x)
   pillar(x,y,night,jade);path([[x-.37,1],[x,1.72],[x+.37,1],[x,.61],[x-.37,1]],.089,jade,-1.95)
  }break
 case 'greyrock':sides(s=>{pillar(s*3.51,2.84,stone,ice);wing(s,stone,night,.4)});icePeak(0,2.78,ice);break
 case 'windhammer':
  sides(s=>{for(let i=0;i<4;i++)icePeak(s*(1.58+i*.78),i%2?1.78:2.64,i%2?ice:0x608cc0)})
  arc(0,1.85,1.23,bone,.22,.25,Math.PI*1.75);gem(0,1.85,.39,ice);break
 case 'snowridge':sides(s=>icePeak(s*3.34,3.52,ice));crown(0x5484b6,ice,3);gem(0,1.6,.36,purple,-1.85);break
 case 'bloodplume':sides(s=>wing(s,red,fire));crown(night,gold,1);break
 case 'moltenhold':
  for(let i=-4;i<=4;i++){
   const h=1.24+Math.abs(i)*.46+.29*Math.sin(i*5)
   block(i,h/2-.4,.96,h+.8,night,.96);line(i-.24,h,i+.16,.12,.13,fire,-1.98)
  }rays(1.98,.74,9,fire);gem(0,1.98,.63,gold);break
 case 'shadow_vale':
  sides(s=>{pillar(s*3.34,3.4,night,purple)
   for(let i=0;i<8;i++)arc(s*(3.27-i*.315),3-.39*i+.022*i*i,.19,stone,.06,0,Math.PI*2,.15,-2)
  });arc(0,1.61,1.23,night,.35);arc(0,1.61,1.17,purple,.084,0,Math.PI*2,1.17,-2.02);gem(0,1.61,.83,night);break
 case 'bone_hills':
  sides(s=>{for(let i=0;i<4;i++){
   const x=s*(4-i*.92),h=1.23+.51*i
   path([[x,-.24],[x-s*.43,h*.62],[x-s*.42,h*.86],[x,h],[x+s*.37,h+.12]],.21,bone)
  }});break
 case 'silent_tomb':
  sides(s=>pillar(s*3.1,3.12,night,stone));block(0,3.18,7.16,.29,wood)
  for(let i=0;i<9;i++)block(0,2.86-i*.18,1.26+i*i*.019,.185,i%4===0?gold:0x946442,1.13)
  gem(0,1.07,.36,gold);break
 case 'rotmarsh':
  for(let i=-4;i<=4;i++){
   const x=i*.92,h=2.26+.54*Math.sin(i*4)
   path([[x,-.2],[x-.36,.81],[x+.31,h-.46],[x,h]],.27,0x3b614a)
   block(x,h,.67,.42,0x78af58,.56);gem(x,h,.13,0xeaf290,-2.17)
  }break
 case 'ashport':
 case 'sm_mythic_abyssal_trench':
  sides(s=>{for(let i=0;i<3;i++){
   const x=s*(1.33+i*1.28),y=1.86+i*.41
   path([[x,-.53],[x-s*.59,.82],[x,y],[x+s*.62,y+.15],[x+s*.8,y-.36]],.32,i===1?0x527d86:0x493853)
   for(let j=0;j<4;j++)block(x-s*(.54-j*.12),.93+j*.25,.14,.14,jade,.09,-2.066)
  }})
  if(boss.specialMapId==='sm_mythic_abyssal_trench'){arc(0,1.8,1.27,ice,.21);gem(0,1.8,.78,jade)}
  else sail(0,2.69,night,.62);break
 case 'silvermoon':
  sides(s=>{pillar(s*3.57,2.24,0xb7a1cc,gold);gem(s*3.57,2.61,.44,jade)})
  for(let i=0;i<5;i++)arc(.13*i,1.88,1.38-.08*i,i===4?gold:ice,.14,.83,5.45)
  gem(.36,1.91,.69,purple);break
 case 'mosswhisper':
  for(let i=-2;i<=2;i++){
   const x=i*1.78,h=2.55-.63*Math.abs(i)+.2*Math.sin(i)
   line(x-.21,-.48,x,h,.47,bone)
   for(let j=0;j<4;j++)block(x,h+j*.18,2.02-j*.37,.2,j===0?jade:i%2?0x648893:0x9e5aa3,1.42-j*.26)
   for(let j=-1;j<=1;j++)block(x+j*.53,h+.23,.19,.12,bone,.07,-1.91)
  }break
 case 'windspeak':sides(s=>wing(s,bone,jade));arc(0,1.87,.68,gold);gem(0,1.87,.43,jade);break
 case 'tidehaven':
  sides(s=>flag(s*3.05,3.23,0x2a628c))
  line(0,-.31,0,3.24,.24,gold)
  sides(s=>{path([[0,1.02],[s*1.14,1.48],[s*1.14,2.56]],.19,gold);gem(s*1.14,2.56,.31,ice)})
  gem(0,3.18,.42,ice);break
 case 'coral_bay':
  sides(s=>{for(let i=0;i<3;i++){
   const x=(1.48+i*1.17)*s,h=1.7+i*.5,c=i%2?0xff9180:0xd35450
   path([[x,-.5],[x,.7],[x+.54,h-.38],[x+.54,h]],.2,c)
   path([[x,.62],[x-.47,1],[x-.47,h-.57]],.16,c)
  }});gem(0,1.24,.83,ice);break
 case 'canglue':gate(0x316276,jade);arc(0,1.48,.85,gold);gem(0,1.48,.64,ice);break
 case 'sandcastle':
  sides(s=>{pillar(s*3.5,3.17,0xc58e52,gold);wing(s,0x20587a,gold,.79)})
  rays(2.18,.69,10,gold);gem(0,2.18,.56,fire);break
 case 'sunscorch':
  sides(s=>{for(let i=0;i<3;i++)pillar(s*(1.98+i),1.37+i*.76,0xbb6135,0xeba156)})
  rays(1.82,1.02,19,fire);arc(0,1.82,.77,gold,.21);break
 case 'stilltide_oasis':
  sides(s=>{arc(s*2.4,1.6,1.32,gold,.29,-.88,4.14);gem(s*2.4,1.6,.59,jade)})
  icePeak(0,3.37,0xd29459);break
 case 'longan':gate(red,gold);sides(s=>flag(s*1.26,2.69,night));gem(0,2.81,.49,gold);break
 case 'pingjiang':
  for(let i=-4;i<=4;i++){
   const x=i*.89,h=2.82-.44*Math.abs(i)
   line(0,.16,x,h,.36,0xb42c59);line(0,.35,x,h+.3,.13,0xff89a2,-2.038)
  }gem(0,1.06,.64,gold,-1.86);break
 case 'quanzhou':sail(0,3.41,red,.03);sides(s=>sail(s*2.73,2.37,red,s*.38));break
 case 'qingqiu':
  for(let i=-4;i<=4;i++){
   const x=i*.86,y=3.05-i*i*.085
   path([[0,.14],[x*.69,y*.46],[x,y-.39],[x-.24,y]],.43,0xfff4ef)
   gem(x-.24,y,.23,red)
  }break
 case 'jinzhang':for(let i=-2;i<=2;i++)flag(i*1.68,3.62-.52*Math.abs(i),i%2?0x32576e:red)
  arc(0,1.84,1,gold,.11,0,Math.PI*2,1,-1.84);break
 case 'yinghe':sides(s=>{wing(s,ice,0x527191);icePeak(s*4,1.79,ice)});gem(0,1.56,.76,bone);break
 case 'sm_mythic_ashen_throne':sides(s=>wing(s,night,fire));rays(1.87,1.17,16,gold);gem(0,1.87,.89,night);break
 case 'sm_mythic_chronos_rift':
  sides(s=>{rays(1.83,s===1?1.21:.83,12,s===1?gold:jade);pillar(3.39*s,3.08,night,gold)})
  line(0,1.81,.58,2.39,.11,gold);line(0,1.81,-.41,1.68,.12,ice);break
 case 'sm_mythic_crimson_altar':sides(s=>{flag(s*3.71,3.12,night,red);wing(s,red,night,.53)})
  crown(red,gold,3);gem(0,1.65,.66,red,-1.74);break
 case 'sm_mythic_astral_terminus':
  for(let i=0;i<4;i++)arc(0,1.82,1.19+i*.78,i%2?purple:ice,.085,0,Math.PI*2,1.55-.36*i)
  for(let i=-3;i<=3;i++)gem(i*1.26,1.82+.59*Math.sin(i*2),i===0?.94:.21,i%2?gold:purple)
  break
 }
}

