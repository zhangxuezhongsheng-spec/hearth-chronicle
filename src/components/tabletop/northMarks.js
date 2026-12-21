// Foreground reliefs and distant silhouettes use the same local architectural vocabulary.
export function northMarks({B,town,zone,x,z,k}){
 const far=k==='skyline',S=far?2.65:.71
 const gold=0xe5b457,brass=0xae6e35,oak=0x673e30,ice=0xa0efed,deep=0x243044,
 slate=0x65748a,snow=0xe2edf0,stone=0x938f86,rust=0xaa4433,sand=0xdeae76,leaf=0x3d8463,white=0xffebc3
 let off=0,lift=0
 function b(u,y,v,w,h,d,c,a=0){B(x+(u+off)*S,y*S+lift,z+(v-(far?1.6:.69))*S,w*S,h*S,d*S,c,a)}
 const sides=[-1,1]
 function rod(u,y,U,Y,d,t,c){b((u+U)/2,(y+Y)/2,d,Math.hypot(U-u,Y-y)+.03,t,t,c,Math.atan2(Y-y,U-u))}
 function circle(u,y,v,r,col,n=20){
  for(let i=0;i<n;i++){let a=i*Math.PI*2/n;b(u+r*Math.sin(a),y+r*Math.cos(a),v,6.42*r/n,.072,.1,col,-a)}
 }
 function flame(y){
  for(let i=0;i<5;i++)b(0,y+i*.093,0,1+i*.21,.12,.64, i===4?gold:deep)
  for(let i=-6;i<=6;i++){
   const h=.62+Math.cos(i*3)*.24+.52*(1-Math.abs(i)/6)
   b(i*.128,y+.4+h/2,0,.17,h,.38,0xff6422,-.13)
   b(i*.128,y+.4+h*.31,.21,.134,h*.63,.12,0xffdc59,.15)
  }
 }
 function tower(H,C,cone=false){
  b(0,H*.5,-.5,1.73,H,1.12,C)
  for(const s of sides)b(.8*s,H/2,.11,.23,H,.22,deep)
  for(let i=.35;i<H-.5;i+=1.22){
   b(0,i,.08,1.87,.125,.27,brass)
   for(let j=-1;j<=1;j++){
    b(j*.46,i+.58,.11,.27,.68,.08,deep)
    b(j*.46,i+.59,.165,.11,.5,.05,0xffcb70)
   }
  }
  b(0,H,-.43,2.13,.31,1.52,C)
  if(cone){
   for(let i=0;i<12;i++)b(0,H+.18+i*.143,-.44,2.42-i*.198,.16,1.98-i*.15,i%2?deep:slate)
   b(0,H+2,-.44,.1,.76,.1,gold)
  }else for(let i=-2;i<=2;i++)b(i*.428,H+.31,.08,.23,.39,.46,C)
 }
 function tent(y,w,c){
  for(let j=0;j<12;j++)b(0,y+j*.112,-.25,w*(12-j)/12,.117,(12-j)*.091,j%4===0?gold:c)
  for(const s of sides){
   rod(0,y+1.3,s*w*.49,y,.33,.084,white)
   rod(s*w*.44,y,s*w*.51,0,-.05,.14,oak)
   for(let i=0;i<4;i++)b(s*(w*.44-.12*i),y-.16,.28,.09,.32,.07,i%2?white:c)
  }
 }
 function crest(y,c){
  circle(0,y,.42,.42,gold)
  b(0,y,.44,.42,.42,.09,c,.785)
  b(0,y,.51,.18,.18,.08,white,.785)
 }
 const id=far?({ironforge:{forge:'heartfire_forge',gate:'ironforge_onsen',noble:'elder_hall',market:'miner',palace:'anvil'},greyrock:{outer:'granite_rampart',inner:'guard'},sandcastle:{camp:'sandcastle_keep',bazaar:'tent_ring_bazaar'},albena:{river:'windoath_tower',gate:'charter',market:'free_market'}}[town]?.[zone]||{snowridge:'everlit_beacon',windhammer:'wind_hammer',windspeak:'star_platform',mosswhisper:'whispering_ring',sunscorch:'redmane_council',stilltide_oasis:'stillspring_altar'}[town]):k.slice(3)
 if(!id)return
 if(far){
  for(const a of [-3,-2,-1,1,2,3]){
   off=a*3.6
   const h=1.4+((a+4)*7%5)*.53
   if(['windspeak','mosswhisper','stilltide_oasis'].includes(town)){
    rod(0,0,a*.24,h+1,0,.51,oak)
    for(let j=-4;j<=4;j++)b(a*.24+j*.34,h+1+Math.cos(j*.5),-.35,.8,1.36,1.31,[leaf,0x729c52,0x295f58][Math.abs(j)%3])
    if(town==='windspeak')rod(-1.85,h,1.85,h-.42,.28,.17,oak)
   }else if(['sunscorch','sandcastle'].includes(town))tent(h*.53,3.51,a%2?rust:sand)
   else{
    b(0,.56,-1,3.68,1.12,1.2,stone)
    tower(h+(town==='greyrock'?1:0),town==='albena'?white:slate,town==='albena'||town==='snowridge')
   }
  }
  off=0
 }
 switch(id){
 case 'heartfire_forge':case 'anvil':case 'miner':
  for(const s of sides){
   off=s*1.48;tower(id==='miner'?3.3:4,slate);off=0
   for(let i=0;i<4;i++)b(s*1.48,3.85+i*.27,-.26,.7,.28,.69,i%2?brass:deep)
   rod(s*1.36,2.15,0,3.28,.32,.27,brass)
  }
  b(0,1.18,-.42,1.91,2.36,.37,deep)
  if(id==='miner'){circle(0,1.46,.12,1.07,gold);for(let i=0;i<6;i++)b(0,1.46,.1,2.17,.085,.09,oak,i*Math.PI/6)}
  else flame(.45)
  crest(3.21,rust);break
 case 'ironforge_onsen':
  for(let i=0;i<6;i++)b(0,.08+i*.14,0,2.54-i*.14,.14,.74,i===5?ice:slate)
  for(let i=-2;i<=2;i++){b(i*.42,1.21,-.16,.26,1,.3,stone);b(i*.42,1.32,.03,.13,.68,.09,ice)}
  tent(2.45,3.5,rust);break
 case 'elder_hall':case 'granite_rampart':case 'guard':case 'sandcastle_keep':case 'charter':
  for(const s of sides){off=s*1.91;tower(id==='guard'?5:3.13,id==='sandcastle_keep'?sand:stone,id==='charter');off=0}
  for(let i=0;i<4;i++)b(0,2.36+i*.23,0,2.56,.235,.56,i===0?brass:stone)
  if(id==='elder_hall'||id==='charter')tent(3.25,4.28,slate)
  else if(id==='sandcastle_keep'){
   lift=3.17*S;tower(1.48,sand);lift=0
   for(let j=-3;j<=3;j++)b(j*.21,2.04,.19,.06,.5+.16*Math.cos(j*2),.05,white)
  }else for(let j=-2;j<=2;j++)b(j*.43,3.42,0,.23,.4,.43,slate)
  crest(2.96,rust);break
 case 'everlit_beacon':
  tower(3.4,slate);flame(3.69)
  for(let i=0;i<5;i++)b(0,.15+i*.14,0,3.15-.25*i,.14,.68,i===4?snow:stone)
  break
 case 'wind_hammer':
  b(0,1.54,0,.53,3.08,.49,slate)
  for(let i=0;i<8;i++)b(0,.23+i*.28,0,.61,.089,.58,i%3?oak:gold)
  for(const s of sides){
   for(const a of sides)b(.92*s,3.37+a*.48,0,1.85,.31,.59,stone)
   b(1.76*s,3.37,0,.41,1.43,.72,slate)
   b(1.51*s,3.37,0,.14,1.36,.74,gold)
   circle(s*1.04,3.37,.32,.32,gold,12)
  }
  b(0,3.37,0,1.36,1.28,.58,slate);crest(3.37,deep);break
 case 'whispering_ring':
  for(const s of sides){
   rod(s*1.5,0,s*1.27,2.63,0,.35,oak);rod(s*1.27,2.63,0,3.36,0,.25,oak)
   for(let i=0;i<23;i++){
    const n=i/22
    b(s*(1.54*(1-n**4)+Math.sin(i)*.18),n*3.48,.21,.31,.42,.31,[leaf,0x8cb65d,0x276253][i%3],n*s)
    if(i%4===0)b(s*(1.48*(1-n**4)),n*3.45,.41,.13,.19,.09,ice,.65)
   }
  }
  crest(3.25,leaf);break
 case 'star_platform':case 'stillspring_altar':
  for(let j=0;j<6;j++)b(0,.16+j*.14,0,1.27+j*.38,.15,.78,j===5?gold:slate)
  for(let i=-3;i<=3;i++)b(i*.38,1.14+Math.abs(i)*.11,0,.32,.49,.54,ice)
  if(id==='star_platform'){
   circle(0,2.8,0,1.18,gold);circle(0,2.8,0,.81,white)
   for(let i=0;i<4;i++)b(0,2.8,.07,2.83,.066,.08,gold,i*.785)
   crest(2.8,ice)
  }else for(let j=0;j<24;j++){
   const t=1+j*.184;b(Math.cos(t),2.85+Math.sin(t),0,.19,.64*Math.sin((j+.3)*.131),.19,white,t+1.57)
  }
  break
 case 'windoath_tower':
  tower(5.24,white,true);crest(4.46,deep)
  for(let j=-3;j<=3;j++)b(j*.32,3.35,.36,.245,.71,.09,j%2?rust:slate)
  break
 case 'golden_dice':
  for(const s of sides){
   b(s*1.19,1.56,0,.24,3.12,.3,gold)
   b(s*.56,2.95,.23,.86,.86,.52,gold)
   for(let i=-1;i<=1;i++)b(s*.56+i*.24,2.95+i*.24*s,.53,.11,.11,.05,deep)
  }
  b(0,3.49,.09,3,.18,.51,brass);break
 case 'nude_atelier':
  for(const s of sides)rod(s*.83,0,0,2.49,0,.11,oak)
  b(0,1.57,.12,1.61,1.18,.12,gold);b(0,1.57,.2,1.47,1.04,.1,ice)
  b(0,1.32,.27,1.47,.54,.1,leaf);b(.34,1.8,.3,.26,.26,.08,white,.785);break
 case 'redmane_council':case 'tent_ring_bazaar':case 'free_market':
  tent(2.59,4.58,id==='free_market'?leaf:rust)
  for(const s of sides){
   if(id==='redmane_council'){
    rod(s*.46,3.84,s*.94,4.29,.27,.15,white);rod(s*.94,4.29,s*.97,4.68,.27,.1,white)
   }else b(s*1.81,1.12,0,.67,1.71,.2,brass)
  }
  crest(3.12,id==='redmane_council'?rust:leaf);break
 }
}
