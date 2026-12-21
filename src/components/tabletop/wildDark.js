// Southern frontier and northern passes. All dimensions in trail tiles.
export function wildDark(t,{B,beam,ring,cyl,ball,lamp}){
 const S=[-1,1],iron=0x343240,steel=0x687580,coal=0x241e2c,gold=0xdc9c46,oak=0x814529,bark=0x4a2920,red=0xae2437,bone=0xe4c698,ice=0xe8f7fc,fire=0xffad31
 function drum(x,z,y,r,h,c,n=10){cyl(x,y,z,r,r,h,c,n)}
 function wheel(x,y,z,r,c,n){
  ring(x,y,z,r,.064,c)
  ring(x,y,z,r*.83,.029,gold)
  ball(x,y,z,.17,.17,.14,iron)
  for(let j=0;j<n;j++){
   const a=j*Math.PI*2/n,u=Math.cos(a)*r,v=Math.sin(a)*r
   beam(x,y,z,x+u,y+v,z,.064,c)
   ball(x+u,y+v,z+.034,.058,.058,.06,gold)
  }
 }
 function torch(x,y,z){
  cyl(x,y,z,.22,.12,.25,iron)
  drum(x,z,y+.12,.23,.053,gold)
  for(let j=-1;j<=1;j++)cyl(x+j*.09,y+.24,z,.012,.1,j?.32:.53,j?0xff6121:fire,5)
  lamp(x,y+.29,z)
 }
 function pennant(x,y,z,w,h,c){
  B(x,y,z,w+.26,.068,.073,gold)
  for(let j=-4;j<=4;j++){
   const d=h*(1-.071*Math.abs(j))
   B(x+j*w/9,y-d/2,z+.044*Math.sin(j),w/9+.008,d,.049,Math.abs(j)===4?gold:c)
  }
  B(x,y-.35*h,z+.094,w*.32,w*.32,.047,gold,.785)
  B(x,y-.35*h,z+.128,w*.16,w*.16,.027,c,.785)
 }
 if(t==='bloodplume'){
  // Twin crimson wings framing the fallen crown.
  for(let j=0;j<4;j++)drum(0,0,j*.18+.07,1.26-.21*j,.19,j===2?gold:iron,8)
  cyl(0,1.31,0,.27,.53,1.29,coal,6)
  for(const s of S){
   for(let j=0;j<8;j++){
    const x=s*(.55+j*.201),y=1.25+j*.298,z=-j*.068
    beam(.2*s,1.66+j*.088,0,x,y+.6,z,.23,j%2?0x732038:red)
    beam(.2*s,1.71+j*.088,.12,x,y+.6,z+.109,.041,0xff6753)
    beam(x,y+.6,z,x+s*.13,y+.89,z,.081,gold)
   }
   beam(.16*s,1.55,.18,s*1.44,3.21,-.19,.17,iron)
   torch(s*1.51,.42,.83)
  }
  ring(0,2.45,0,.63,.08,gold)
  ball(0,2.45,.1,.26,.49,.27,0xf12438)
  pennant(0,1.97,.51,.59,1.16,red)
 }else if(t==='moltenhold'){
  // Sulphur blast furnace with two exhaust stacks.
  for(const s of S){
   const x=s*1.04,h=s>0?4.12:3.29
   cyl(x,h/2,-.48,.34,.52,h,iron)
   for(let j=0;j<6;j++)drum(x,-.48,h-.14-j*.56,.41+j*.018,.11,j%2?steel:gold)
   drum(x,-.48,h,.29,.035,0xff4507)
   beam(x,2.53,-.44,.4*s,2.44,0,.35,steel)
  }
  for(let i=0;i<13;i++)drum(0,0,.1+i*.2,1.08-Math.max(0,i-5)*.072,.205,i%3===0?steel:0x553c3c)
  ring(0,1.01,1.08,.66,.13,iron)
  ball(0,1,1.09,.57,.57,.09,0xff6121)
  for(let j=-2;j<=2;j++)B(j*.194,1,1.19,.077,1.23,.09,coal)
  for(let j=0;j<7;j++)B(0,1.9+j*.08,.93-j*.044,.84-j*.08,.036,.12,fire)
  lamp(0,1,1.28)
 }else if(t==='shadow_vale'){
  const violet=0xbb87ff
  for(let i=0;i<3;i++)drum(0,0,.12+i*.23,1.84-i*.32,.24,i===1?violet:coal)
  for(const s of S){
   beam(s*1.65,.2,0,s*1.27,2.74,0,.38,iron)
   beam(s*1.27,2.74,0,s*.74,3.92,0,.28,coal)
   beam(s*1.65,.28,.21,s*1.27,2.74,.21,.045,violet)
   for(let i=0;i<5;i++)B(s*(1.58-i*.072),.77+i*.46,.243,.144,.144,.058,gold,.785)
  }
  ring(0,2.27,0,1.04,.067,steel)
  ring(0,2.27,0,.91,.031,violet)
  for(const s of S)cyl(0,2.27+s*.41,0,s>0?.01:.43,s>0?.43:.01,.82,s>0?0xd8b7ff:0x6d41b2,5)
  for(let j=0;j<12;j++)B(Math.cos(j*.524)*1.04,2.27+Math.sin(j*.524)*1.04,.078,.14,.14,.09,gold,.785)
 }else if(t==='bone_hills'){
  // Remains of a colossal horned beast.
  for(let j=-4;j<=4;j++){
   const a=j*.44,h=1.75-.056*j*j
   ball(a,h,-.43,.32,.22,.26,bone)
   for(const s of S){
    beam(a,h,-.43,a+.1,h*.73,-.43+s*.76,.164,bone)
    beam(a+.1,h*.73,-.43+s*.76,a+.26,.06,-.43+s*.54,.106,0xc6a879)
   }
  }
  ball(0,1.18,.64,.88,.82,.52,bone)
  B(0,.6,.94,.81,.97,.58,bone)
  for(const s of S){
   ball(.42*s,1.22,1.06,.22,.26,.105,coal)
   beam(.49*s,1.72,.61,s*1.39,2.21,.53,.29,bone)
   beam(s*1.39,2.21,.53,s*1.59,2.92,.43,.157,bone)
   beam(s*1.59,2.92,.43,s*1.28,3.48,.34,.084,bone)
   B(.13*s,.72,1.24,.118,.23,.04,coal,-s*.23)
   beam(.4*s,.74,1,.61*s,.07,1.17,.144,bone)
  }
 }else if(t==='silent_tomb'){
  for(let i=0;i<4;i++)B(0,.11+i*.21,0,3.92-i*.42,.21,2.2-i*.27,i%2?steel:iron)
  B(0,1.86,0,1.63,2.06,.62,steel)
  ball(0,2.89,0,.815,.81,.31,steel)
  ring(0,2.8,.32,.56,.061,gold)
  for(const s of S){
   for(let j=0;j<4;j++){
    const x=s*(1.12+j*.27),h=2.78-j*.55
    cyl(x,h*.5,0,.102,.14,h,iron)
    cyl(x,h+.2,0,.01,.13,.42,steel)
    drum(x,0,h,.15,.08,gold)
   }
   torch(1.12*s,.86,.84)
  }
  B(0,2.62,.39,.125,2.25,.1,coal)
  B(0,2.83,.4,.84,.12,.13,coal)
  for(let i=0;i<4;i++)B(0,1.11+i*.11,.33,i%2?.46:.75,.032,.04,bone)
 }else if(t==='rotmarsh'){
  // Herbalist's swamp still.
  for(const s of S){
   beam(s*1.67,0,0,s*1.39,2.86,0,.16,bark)
   for(let j=0;j<5;j++)B(s*1.4,2.62+j*.065,0,.24,.044,.235,bone)
   for(let j=0;j<4;j++){
    const x=s*(.76+.17*j),h=1.68+.45*Math.sin(j*3+s)
    beam(x,2.69,0,x,h,0,.028,oak)
    ball(x,h,0,.13,.21,.129,j%2?0xaa5338:0x8fac43)
   }
  }
  B(0,2.75,0,3.89,.19,.18,oak)
  ball(0,.74,0,.89,.74,.88,iron)
  drum(0,0,1.2,.84,.12,steel)
  drum(0,0,1.28,.76,.04,0x8adb49)
  for(let j=0;j<8;j++)ball(.35*Math.sin(j*7),1.4+j*.12,.23*Math.sin(j),.08,.08,.08,0xb3e65b)
  for(let j=0;j<5;j++){
   const r=1.28-j*.18
   cyl(0,2.92+.24*j,0,r-.29,r,.34,j%2?0x97803e:0x604620)
  }
 }else if(t==='ashport'){
  // Black-sail wreck.
  for(let j=0;j<7;j++)B(0,j*.13+.14,0,2.9+.19*j,.124,.94+.156*j,j%2?bark:oak)
  for(const s of S){
   beam(s*1.33,.1,.59,s*2.16,1.43,.99,.16,coal)
   for(let i=-3;i<=3;i++)B(i*.46,.71,.91*s,.1,.84,.12,iron)
  }
  beam(0,.92,0,-.62,4.22,0,.12,oak)
  B(0,3.65,0,3.57,.13,.14,oak,.14)
  for(let i=-7;i<=7;i++){
   const h=1.86-.24*Math.sin(i*2)-.05*Math.abs(i)
   B(i*.2,3.63+i*.028-h*.5,.23+.23*Math.cos(i*.2),.209,h,.074,i%2?0x302b39:iron)
  }
  ring(0,2.87,.55,.34,.047,bone)
  for(const s of S)beam(s*.54,2.09,.55,-s*.45,2.72,.55,.082,bone)
  wheel(1.23,1.25,1,.43,oak,8)
 }
 else if(t==='ironforge'){
  // Lift gantry and ore car.
  for(const s of S){
   for(const z of [-.61,.61]){
    beam(s*1.51,0,z,s*.95,3.25,z,.22,iron)
    beam(s*1.51,0,z,s*.95,3.25,z+.12,.053,gold)
    for(let i=0;i<5;i++)B(s*(1.46-i*.106),.32+i*.61,z,.34,.084,.35,steel)
   }
   beam(s*1.51,0,-.61,s*.95,3.25,.61,.097,steel)
   B(.48*s,.08,0,.089,.162,2.7,steel)
  }
  B(0,3.18,0,2.7,.21,1.63,steel)
  B(0,3.09,.86,2.64,.076,.09,gold)
  wheel(0,3.47,.91,.83,iron,10)
  for(const s of S){
   B(s*.73,2.09,.42,.04,2.51,.042,coal)
   wheel(s*.49,.34,1,.23,iron,5)
  }
  B(0,.7,.34,1.63,.68,1.17,iron)
  for(let i=-3;i<=3;i++)B(.229*i,.7,.94,.206,.49,.05,oak)
  for(let i=0;i<12;i++)ball(.61*Math.sin(i*4),1+.14*Math.sin(i),.35+.28*Math.cos(i),.17,.21,.19,i%3?steel:gold)
 }else if(t==='greyrock'){
  // Cliff viaduct and fortress signal.
  for(const s of S){
   for(let i=0;i<7;i++){
    const x=s*1.43
    B(x,.18+i*.35,0,1.03,.34,1.6,i%2?steel:0x838a91)
    B(x+s*(i%2?.19:-.19),.18+i*.35,.81,.037,.34,.02,iron)
   }
   B(s*1.43,2.62,0,1.21,.23,1.78,iron)
   pennant(s*1.44,2.49,.92,.66,1.07,0x326797)
   for(let j=-1;j<=1;j++)B(s*1.43+j*.43,2.86,0,.29,.33,1.67,ice)
  }
  for(let i=0;i<15;i++){
   const a=(i+.5)*Math.PI/15
   B(1.04*Math.cos(a),1.19+1.04*Math.sin(a),0,.36,.213,1.49,i===7?gold:0xa5aebb,a)
  }
  B(0,2.44,0,2.04,.25,1.41,steel)
  B(0,2.61,0,2.04,.11,1.48,ice)
  torch(0,2.94,0)
 }else if(t==='windhammer'){
  // Antler crest, pelt rack and stacked logs.
  for(const s of S){
   beam(s*1.74,0,.66,s*.91,3,-.55,.16,oak)
   beam(s*1.74,0,-.97,s*.91,3,.17,.16,bark)
   for(let j=0;j<6;j++){
    const x=s*(.7+j*.22)
    B(x,2.72-j*.2,0,.32,.14,2.12,j%2?oak:bark,-s*.71)
    B(x,2.82-j*.2,0,.31,.07,2.16,ice,-s*.71)
   }
   beam(0,2.61,1,s*.84,3.28,1,.125,bone)
   for(let j=0;j<3;j++)beam(s*(.32+.25*j),2.87+j*.2,1,s*(.25+.29*j),3.37+j*.31,1,.078,bone)
  }
  B(0,2.76,0,1.54,.34,2.11,oak)
  B(0,2.97,0,1.68,.15,2.18,ice)
  ball(0,2.66,1.12,.25,.39,.18,bone)
  pennant(0,2.31,.46,1.23,1.68,0x954522)
  for(let i=0;i<6;i++){
   const x=1.35+(i%3)*.29,y=.16+Math.floor(i/3)*.3
   B(x,y,.38,.28,.29,1.31,bark)
   ball(x,y,1.05,.13,.13,.025,bone)
  }
 }else if(t==='snowridge'){
  // Glacier beacon amid splintered ice.
  for(let i=-5;i<=5;i++){
   const h=1.93+.84*Math.cos(i*2)+.45*Math.sin(i*7)
   cyl(i*.39,h*.48,-.73,.027,.46,h,i%2?0x81c6e5:0xaddce5,5)
  }
  for(let i=0;i<9;i++)drum(0,.25,.15+i*.29,1.04-.053*i,.28,i%2?steel:iron,8)
  for(const y of [.45,2.43,2.71])drum(0,.25,y,y<1?1.13:.9,.095,ice)
  drum(0,.25,3.16,.53,.84,fire)
  for(let i=0;i<8;i++)B(.56*Math.cos(i*.785),3.17,.25+.56*Math.sin(i*.785),.067,.93,.067,iron)
  cyl(0,3.95,.25,.09,.94,.73,0x27466b,8)
  cyl(0,4.08,.25,.015,.73,.54,ice,8)
  lamp(0,3.14,.84)
  pennant(0,2.35,1.08,.68,1.21,0x246796)
 }
}
