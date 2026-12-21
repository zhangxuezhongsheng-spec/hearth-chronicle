// Four landmarks on the old river trade route.
export function wildCentral(t,{B,beam,cyl,ring,ball,lamp}){
 const gold=0xe9aa39,light=0xffe8a3,wood=0x613625,oak=0xb47038,iron=0x383440,
 chalk=0xe2c798,ash=0x9c8066,slate=0x40556d,sides=[-1,1]
 if(t==='dawnlight'){
  // Broken solar observatory, amber lens and rotating-dial teeth.
  for(let n=0;n<4;n++)cyl(.0,.09+.17*n,0,2-.22*n,2.1-.22*n,.18,n%2?ash:chalk,16)
  for(const s of sides){
   const x=s*1.35
   for(let n=0;n<7;n++)cyl(x,.82+n*.28,0,.27,.31,.274,n%2?chalk:0xc8a987,8)
   for(const y of [.8,2.58,2.79])cyl(x,y,0,.42,.42,.135,y===2.58?slate:gold,8)
   cyl(x,2.99,0,.05,.34,.42,slate,8)
   ball(x,3.25,0,.09,.12,.09,gold)
   for(let i=0;i<7;i++)B(x+.18*s,1.7-i*.17,.35,.16,.2,.13,i%2?0x47644b:0x84963b)
  }
  for(const r of [1.18,1.05,.53,.36])ring(0,2.24,.44,r,r===1.18?.087:.042,r===1.05?wood:gold)
  for(let n=0;n<24;n++){
   const a=n*Math.PI/12,u=Math.cos(a),v=Math.sin(a)
   B(.81*u,2.24+.81*v,.44,n%2?.22:.61,.052,.088,n%2?light:gold,a)
   if(!(n%3))B(.81*u,2.24+.81*v,.48,.16,.16,.09,light,a+.785)
  }
  ball(0,2.24,.44,.34,.34,.19,0xffb429);lamp(0,2.24,.8)
  for(let i=-2;i<=2;i++)B(i*.24,.76,.91,.22,.11,.34,slate)
 }else if(t==='soriel'){
  // Aqueduct with twin flumes and a gilded shrine over the spring.
  for(let i=-2;i<=2;i++){
   const x=i*1.02
   B(x,.96,0,.34,1.92,.86,chalk)
   for(const y of [.14,1.21,1.38,1.96])B(x,y,0,.46,.13,1,y===1.21?ash:chalk)
   if(i===2)continue
   for(let n=0;n<11;n++){
    const a=Math.PI*(n+.5)/11
    B(x+.51+Math.cos(a)*.427,1.37+Math.sin(a)*.427,0,.197,.121,.94,n===5?gold:ash,a)
   }
  }
  for(const s of sides)B(0,2.18,s*.42,4.56,.33,.18,chalk)
  B(0,2.19,0,4.52,.09,.72,0x4bc4ce)
  for(const s of sides){
   B(s*.57,2.77,0,.16,1.24,.69,chalk)
   B(s*.57,3.24,0,.29,.12,.85,gold)
  }
  B(0,3.39,0,1.65,.17,1.18,slate)
  ball(0,3.47,0,.69,.65,.55,gold);ring(0,4.23,0,.18,.048,gold)
  for(let n=0;n<3;n++)cyl(0,.14+n*.14,.89,.76,.76,.13,n===1?ash:chalk)
  cyl(0,.37,.89,.68,.68,.14,0x56bac3)
  for(let i=-2;i<=2;i++)B(i*.07,1.31,.72,.067,1.81,.084,i%2?0x78c8cc:0xbef1ec)
  ring(0,2.32,.59,.27,.08,gold);lamp(0,2.5,.81)
 }else if(t==='rhineburg'){
  // Raised tramway and ore wagon with riveted hoisting derrick.
  for(const s of sides){
   for(const z of [-.52,.52]){
    B(1.54*s,.76,z,.19,1.53,.19,wood)
    beam(s*1.61,.12,z,s*.48,1.5,z,.15,oak)
    B(0,1.63,z,4.69,.16,.18,iron)
   }
   B(s*1.54,.13,0,.61,.26,1.48,ash)
  }
  for(let n=-8;n<=8;n++)B(n*.27,1.48,0,.21,.16,1.6,n%2?oak:wood)
  for(const x of [-.85,.13])for(const z of [-.54,.54]){
   ring(x,1.95,z,.22,.064,iron);ball(x,1.95,z,.086,.086,.092,gold)
   for(let i=0;i<4;i++)B(x,1.95,z,.44,.034,.056,iron,i*.785)
  }
  for(let i=0;i<4;i++)B(-.36,2.19+.17*i,0,1.44+.13*i,.16,.99,i===3?iron:0xa44b29)
  for(const x of [-1,-.36,.28])B(x,2.44,.53,.089,.67,.09,iron)
  for(let n=0;n<12;n++)ball(-1+n*.12,2.8+.19*Math.sin(n*.33),0,.22,.21,.29,n%2?0x443542:0x584949)
  B(1.68,2.98,0,.26,2.76,.34,wood)
  beam(1.69,2.64,0,.65,4.14,0,.17,oak)
  B(.96,4.15,0,2.29,.2,.37,wood)
  ring(.17,4.08,.24,.23,.056,iron)
  B(-.05,3.7,.24,.032,.86,.032,iron);B(-.05,3.31,.24,.16,.24,.2,gold)
  lamp(-.05,3.32,.43)
 }else if(t==='albena'){
  for(const x of [-1.8,1.8])for(const z of [-.74,.78])B(x,1.37,z,.18,2.74,.19,wood)
  for(const s of sides){
   for(let n=0;n<8;n++)for(let m=-4;m<=4;m++)
    B(s*(.15+.29*n),3.84-.163*n,m*.31,.355,.13,.32,[0xb04326,0xcd5a32,0x903128][(n+m+6)%3],-s*.505)
   beam(0,3.86,1.43,s*2.32,2.55,1.43,.15,wood)
  }
  B(0,2.66,1.15,4.36,.17,.2,wood)
  for(let i=-8;i<=8;i++){
   const x=i*.122
   B(-.35+x,1.4,0,.119,2*Math.sqrt(1.12-x*x),1.64,i%2?oak:0x91502a)
  }
  for(const z of [-.79,0,.79])ring(-.35,1.4,z,1.055,.08,iron)
  for(const x of [-1.12,.42])B(x,.21,.06,.28,.42,1.87,wood)
  ring(-.35,1.4,.87,.68,.035,gold)
  for(let j=0;j<3;j++)for(let i=0;i<=j;i++)ball(-.35+(i-j*.5)*.21,1.26+j*.184,.92,.112,.118,.098,0x552049)
  B(-.26,1.84,.92,.32,.11,.08,0x668638,.5)
  for(const y of [.14,.65,1.16]){
   cyl(1.26,y+.12,.4,.36,.33,.5,oak)
   for(const d of [-.04,.28])cyl(1.26,y+d,.4,.37,.37,.064,iron)
  }
  B(1.5,2.21,1.14,.27,.42,.3,light);lamp(1.5,2.21,1.3)
 }
}
