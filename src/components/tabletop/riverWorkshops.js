// Street workshops use the same footprint as the navigable bays in maps.json.
// The front row is open for customers. Solid furnishings sit behind or beside it.
export function riverWorkshops({B,boxes,roofs,label,lamps,wood,oak,cream,ink,stone,brass,teal,red,tub}){
 const iron=0x42424a, dark=0x38262a, pine=0x735138
 function goods(x,z,kind){
  const meat=kind==='butcher',cloth=kind==='cloth',grain=kind==='grain'
  const shade=meat?0x973c36:cloth?teal:oak
  B(x,.38,z,2.7,.76,.65,wood)
  for(let j=-6;j<=6;j++)B(x+j*.198,.38,z+.34,.18,.67,.07,j%2?oak:pine)
  for(const y of [.11,.73])B(x,y,z+.39,2.73,.077,.054,shade)
  B(x,.81,z,2.86,.11,.79,oak)
  for(let i=-1;i<=1;i++){
   const u=x+i*.89
   if(meat){
    B(u,.886,z,.77,.056,.51,cream)
    for(let j=-1;j<=1;j++){
     B(u+j*.2,.967,z,.19,.13,.36,0xaf453b,.08*j)
     B(u+j*.2,.995,z+.18,.156,.036,.03,0xffcca8)
    }
    B(u,1.96,z,.025,.53,.026,iron)
    for(let j=0;j<5;j++)B(u+j*.024,1.77-.088*j,z,.13+Math.sin(j*.68)*.2,.105,.23,j===0?cream:0x91362b)
   }else if(cloth){
    for(let j=0;j<4;j++){
     B(u,.94+j*.14,z,.72-j*.03,.132,.48,[teal,cream,red,0x4b577b][(i+j+1)%4])
     B(u-.22,.94+j*.14,z+.249,.038,.13,.025,brass)
    }
   }else if(grain){
    for(let j=0;j<6;j++)B(u,.91+j*.1,z,.53+.16*Math.sin(j*.69),.11,.49,j===4?wood:0xd0a16c)
    for(let j=-2;j<=2;j++)B(u+j*.1,1.49-.012*j*j,z,.1,.09,.34,brass)
   }else{
    for(const a of [-1,1])B(u+a*.398,.95,z,.052,.23,.68,wood)
    B(u,.945,z+.31,.79,.17,.048,wood)
    for(let j=-1;j<=1;j++)for(let n=-1;n<=1;n++)
     B(u+j*.208,1.056+.038*((j+n+2)%2),z+n*.173,.183,.174,.168,[red,0x8fa743,brass][i+1],j*.26)
   }
  }
 }
 function forge(x,z){
  const fx=x-1.48
  // Stepped brick hood, firebrick arch, ember bed and iron grate.
  for(let j=0;j<13;j++){
   const span=j<6?1.66:Math.max(.85,1.66-(j-6)*.17)
   for(let i=0;i<3;i++)B(fx+(i-1)*span/3,.14+j*.269,z-.73,span/3-.012,.257,1.37,[0x765551,0x945d45,0x784534,0x955e47][(i+j)%4])
  }
  B(fx,3.61,z-.73,1.08,.18,1.52,stone)
  B(fx,3.74,z-.73,.96,.09,1.39,ink)
  B(fx,.86,z-.016,1.14,1.03,.087,0x301813)
  for(let i=0;i<=12;i++){
   const a=i*Math.PI/12
   B(fx+.61*Math.cos(a),1.16+.55*Math.sin(a),z+.04,.245,.136,.22,i%2?stone:0x87534b,a)
  }
  for(const side of [-1,1])for(let i=0;i<3;i++)B(fx+side*.61,.53+i*.23,z+.04,.26,.21,.22,stone)
  B(fx,.36,z+.08,1.53,.14,.65,iron)
  for(let j=-5;j<=5;j++){
   const u=fx+j*.088,h=.43+.16*Math.sin(4*j)-.009*j*j
   B(u,.64,z+.05,.096,.41,.065,0xef4c17)
   B(u,.68+h/2,z+.088,.09,h,.055,0xff8718)
   B(u,.57+h*.31,z+.14,.085,h*.67,.036,0xffdc54)
   B(u,.45,z+.21,.07,.12,.2,j%2?ink:0xff6420)
  }
  lamps.push([fx,z+.41,.84])
  B(x+.74,.74,z-.82,1.98,.15,.82,oak)
  for(const a of [-1,1])B(x+.74+a*.82,.36,z-.53,.14,.72,.14,wood)
  for(let i=0;i<6;i++)B(x+.13+i*.231,.88+.065*(i%2),z-.65,.212,.12,.35,i%3?iron:stone)
  for(let j=0;j<4;j++){
   const u=x+.04+j*.35
   B(u,1.52,z-1.29,.052,.68,.08,oak,j%2?.12:-.12)
   B(u,1.78,z-1.27,.268,.127,.16,iron)
  }
  const u=x+1.91,v=z+1
  tub(u,v,.54)
  B(u,.59,v,.72,.11,.43,ink)
  B(u,.716,v,.36,.24,.32,iron)
  B(u,.87,v,.73,.135,.39,iron)
  B(u,.94,v,.74,.045,.4,0xa2a5a5)
  for(let i=0;i<5;i++)B(u-.4-i*.07,.878+i*.012,v,.077,.131-i*.024,.28-i*.051,iron)
  tub(x-1.99,z+1,.53);B(x-1.99,.54,z+1,.42,.017,.42,teal)
 }
 function stable(x,z){
  for(const a of [-1,1]){
   const u=x+1.56*a
   for(const s of [-1,1])B(u+s*.72,.57,z+.52,.114,1.15,1.82,wood)
   for(let i=-3;i<=3;i++)B(u+i*.19,.42,z+1.29,.175,.83,.09,oak)
   for(const y of [.12,.79])B(u,y,z+1.37,1.49,.103,.1,wood)
   const hide=a===1?0x994e32:0xb97e53
   B(u,.87,z-.06,.75,.81,1.42,hide)
   B(u,1.24,z+.72,.43,.87,.52,hide)
   B(u,1.52,z+1.06,.49,.57,.67,hide)
   B(u,1.29,z+1.41,.44,.37,.34,hide)
   B(u,1.17,z+1.53,.45,.22,.22,0xd5a579)
   B(u,1.69,z+.74,.29,.38,.59,dark)
   B(u,1.49,z+1.413,.096,.4,.041,cream)
   for(const side of [-1,1]){
    B(u+side*.16,1.87,z+.92,.093,.26,.124,hide,-side*.19)
    B(u+side*.165,1.56,z+1.41,.066,.083,.04,ink)
    B(u+side*.13,1.17,z+1.65,.057,.039,.025,wood)
   }
   for(let j=0;j<4;j++)B(u,.18+j*.31,z-1.03,1.2,.29,.71,brass)
  }
 }
 function herbs(x,z){
  for(let j=0;j<3;j++){
   B(x,.57+j*.46,z-1,4.25,.086,.56,oak)
   for(let i=-6;i<=6;i++){
    const u=x+i*.303,v=.75+j*.46,c=[0x346563,0x996032,0x734566,0x828945][(i+6+j)%4]
    B(u,v,z-.96,.187,.26,.175,c)
    B(u,v+.16,z-.96,.091,.099,.083,brass)
    B(u,v,z-.864,.138,.094,.023,cream)
   }
  }
  for(const a of [-1,1]){
   B(x+2*a,.27,z+.78,.64,.54,1.23,wood)
   for(let j=0;j<6;j++)for(let i=-1;i<=1;i++){
    const u=x+2*a+i*.151,v=z+.32+j*.18
    B(u,.64,v,.14,.36,.13,j%2?0x62853d:0x93a748,i*.25)
    B(u,.87+.072*(j%3),v,.105,.28,.094,j%2?0xc591ce:cream)
   }
  }
  for(let i=-3;i<=3;i++){
   B(x+i*.51,2.05,z+.64,.038,.39,.04,oak)
   for(let j=-1;j<=1;j++)B(x+i*.51+j*.056,1.79,z+.64,.08,.34,.09,i%2?0x648234:0xa378aa,j*.29)
  }
 }
 function shed(x,z,name,k){
  const start=boxes.length,smith=k==='smithy',hay=k==='stable'
  const tiles=smith?[0x414655,0x58616b,0x50596b]:hay?[0x975735,0xb9633f,0x92452b]:[0x34605d,0x408177,0x365e58]
  for(let j=-11;j<=11;j++)B(x+j*.205,1.12,z-1.43,.198,2.24,.109,j%3?pine:wood)
  for(const a of [-1,1]){
   for(const b of [-1,1]){
    const u=x+2.24*a,v=z+1.29*b
    B(u,1.19,v,.183,2.38,.19,wood)
    B(u,.17,v,.29,.34,.29,stone)
    B(u-a*.29,1.98,v,.125,.83,.15,oak,-a*.79)
    for(const y of [.39,2.1])B(u,y,v,.21,.078,.22,ink)
   }
   B(x,2.34,z+a*1.32,4.87,.195,.21,wood)
  }
  if(smith)forge(x,z)
  else if(hay)stable(x,z)
  else herbs(x,z)
  for(const a of [-1,1]){
   for(let i=0;i<12;i++){
    const t=(i+.5)*.221
    for(let j=0;j<12;j++){
     if(smith&&a<0&&i>=5&&i<=8&&j>=1&&j<=5)continue
     B(x+a*t,3.47-t*.415,z-1.64+j*.304,.258,.104,.31,tiles[(i+j*7+(i*j)%5)%3],-a*.394)
    }
   }
   B(x+a*1.28,2.89,z+1.78,2.84,.146,.167,wood,-a*.394)
   for(let i=0;i<4;i++)B(x+a*i*.5,2.82-i*.104,z+1.72,.09,1.02-i*.208,.11,oak)
  }
  B(x,3.52,z,.21,.16,3.71,tiles[0])
  B(x,2.36,z+1.78,5.17,.139,.17,wood)
  for(const a of [-1,1]){
   B(x+a*1.97,2.04,z+1.49,.18,.282,.18,0xffbb51)
   for(const t of [1.88,2.2])B(x+a*1.97,t,z+1.49,.24,.06,.23,ink)
  }
  const board=label(x,2.65,z+1.93,name)
  board.scale.setScalar(.94)
  roofs.push({start,end:boxes.length,x,z,w:5,h:3.6,f:z+.52,name,board,arcade:true})
 }
 return {shed,goods}
}
