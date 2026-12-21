/** District miniatures in the local frame of a reserved wilderness outcrop. */
export function wildEast(t,k){
 const {B,beam,ring,cyl,ball,lamp}=k
 const gold=0xe7ac47,red=0xae3025,dark=0x402521,oak=0x93512b,cream=0xffe3a5,jade=0x26716d,roof=0x244551,rock=0x89786c,snow=0xe4eafa
 const sides=[-1,1],tau=2*Math.PI
 function post(x,z,h,c=red){
  cyl(x,h/2,z,.085,.112,h,c)
  for(const y of [.09,.29,h-.14])cyl(x,y,z,.136,.14,.1,y<.1?rock:gold)
 }
 function lantern(x,y,z){
  ball(x,y,z,.147,.21,.147,0xf34e26)
  for(const d of sides)cyl(x,y+d*.18,z,.106,.106,.055,gold)
  B(x,y-.31,z,.045,.2,.045,red);lamp(x,y,z)
 }
 function eaves(x,y,w,c){
  B(x,y-.1,0,2*w,.2,.82,red)
  B(x,y,0,2*w+.14,.05,.94,gold)
  for(let j=0;j<6;j++){
   const end=w+.19-j*.069
   for(let i=-10;i<=10;i++){
    const v=i/10
    B(x+v*end,y+.06+j*.105+Math.pow(v,6)*.245,0,end*.109,.122,1.48-j*.23,i%2?c:roof,v**5*.33)
   }
  }
  for(const s of sides)ball(x+s*(w-.15),y+.93,0,.087,.12,.087,gold)
 }
 function disc(x,y,z,r,c,n=12){
  ring(x,y,z,r,.045,c)
  for(let i=0;i<n;i++){
   const a=tau*i/n
   beam(x,y,z,x+r*Math.cos(a),y+r*Math.sin(a),z,.035,c)
  }
  ball(x,y,z,.112,.112,.11,c)
 }
 if(t==='longan'){
  // River lock, raised gate and imperial tally board
  for(const s of sides){
   B(s*1.41,.5,0,.77,1,1.66,rock)
   for(let j=0;j<5;j++)B(s*1.41,.14+j*.22,.852,.76,.2,.09,j%2?0xb49c7c:0xcab48b)
   post(s*1.33,0,3.21)
   B(s*1.33,2.55,0,.32,.21,1.13,oak)
   beam(s*1.34,2.2,.1,s*.69,2.98,.1,.13,gold)
   lantern(s*1.77,2.64,.59)
   for(let i=0;i<10;i++)ball(s*.81,1.29+i*.178,0,.037,.11,.06,dark)
  }
  for(let j=0;j<7;j++)B(0,.15+.187*j,0,2.16,.18,.25,j%2?oak:0x874024)
  for(const a of [-.82,0,.82])B(a,.74,.16,.093,1.32,.085,dark)
  eaves(0,3.16,1.96,0x267673)
  B(0,2.98,.53,1.15,.51,.09,dark);disc(0,2.98,.61,.204,gold,8)
  for(const s of sides)B(s*.39,2.98,.6,.21,.14,.06,gold,.785)
 }else if(t==='pingjiang'){
  // Silk drying racks and a spoked reeling wheel
  for(const x of [-1.96,-.6,.67,1.96])post(x,-.48,2.9,oak)
  for(let i=0;i<3;i++){
   const x=(i-1)*1.27,c=[0x347e78,0xc35061,0xe7a344][i]
   for(let j=0;j<10;j++){
    const a=x+(j-4.5)*.107,h=1.96+.14*Math.cos(j*.49+i)
    B(a,2.67-h/2,-.24+.041*Math.cos(j*2),.119,h,.075,j%3?c:[0x46968d,0xe27683,0xfacb79][i])
    B(a,2.81-h,-.159,.105,.095,.04,cream)
    B(a,2.58-h,-.181,.03,.21,.038,gold)
   }
   for(const s of sides)beam(x,2.44,-.131,x+s*.38,2.06,-.131,.032,cream)
  }
  eaves(0,2.88,1.98,0x357074)
  for(const s of sides)beam(-1,.83,.77,-1+s*.45,.02,.77,.1,oak)
  for(const z of [.49,.91])disc(-1,.87,z,.756,oak,16)
  for(let i=0;i<16;i++)B(-1+.75*Math.cos(tau*i/16),.87+.75*Math.sin(tau*i/16),.7,.08,.09,.54,gold)
  for(let j=0;j<5;j++)cyl(.2+j*.39,.24,.74,.19,.19,.47,[cream,jade,red,gold,cream][j])
 }else if(t==='quanzhou'){
  // Beached junk, planked hull and russet battened sails
  for(let j=0;j<6;j++){
   B(0,.17+j*.129,0,3+j*.164,.135,.95+j*.13,j%2?oak:0x783825)
   for(const s of sides)B(s*(1.58+j*.075),.43+j*.12,0,.58,.136,1.05+j*.103,oak,s*.66)
  }
  for(let j=-7;j<=7;j++)B(j*.245,.63,.875,.073,.65,.072,dark)
  for(const [x,h,s] of [[-.73,4.16,1],[.94,3.26,.7]]){
   post(x,0,h,dark)
   for(let j=0;j<7;j++){
    const y=1.18+j*.364*s,w=(1.79-.119*j)*s,z=.11+.16*Math.sin(j*.48)
    B(x,y,z,w,.378*s,.069,j%2?0xcf4822:0xe76431,.13)
    B(x,y+.17*s,z+.049,w+.09,.048,.08,dark,.13)
   }
   beam(x,h,0,-1.9,.96,0,.023,cream);beam(x,h,0,1.95,1,0,.023,cream)
   B(x+.22,h-.09,0,.54,.19,.054,gold,.11)
  }
  lantern(1.73,1.28,.75)
 }else if(t==='qingqiu'){
  // Snow-cloaked fox effigy, painted eyes, curled tails
  for(let j=0;j<3;j++)cyl(0,.12+j*.206,0,1.3-j*.2,1.35-j*.2,.22,j===2?snow:rock,8)
  for(const s of sides){
   post(s*1.79,0,1.79);lantern(s*1.79,1.95,.12)
   for(let i=0;i<8;i++)ball(s*(.55+1.06*Math.sin(i*.36)),1.05+i*.27,-.45,.19+.19*Math.sin(i*.45),.36,.27,i<5?0xc66932:snow)
   for(let j=0;j<6;j++)B(s*(.56+.034*j),3.01+j*.16,.16,.6-j*.089,.17,.39,snow)
   B(s*.64,3.4,.38,.182,.54,.06,red,-s*.16)
  }
  ball(0,1.48,0,.77,1.04,.67,snow);ball(0,2.69,0,1.04,.82,.75,snow)
  cyl(0,2.04,0,.79,.68,.22,red)
  ball(0,1.97,.81,.16,.18,.14,gold)
  for(const s of sides){
   B(s*.477,2.78,.699,.4,.089,.116,dark,s*.37)
   B(s*.55,2.59,.675,.24,.052,.086,red,s*.37)
   ball(s*.35,.78,.5,.24,.23,.3,snow)
  }
  ball(0,2.46,.68,.41,.31,.36,cream);ball(0,2.54,1,.13,.08,.081,dark)
 }else if(t==='jinzhang'){
  // Royal field pavilion
  cyl(0,1,0,1.34,1.36,2,cream,16)
  for(let j=0;j<16;j++){
   const a=j*tau/16,x=Math.cos(a),z=Math.sin(a)
   for(const s of sides)beam(x*1.35,.34,z*1.35,1.35*Math.cos(a+s*.39),1.66,1.35*Math.sin(a+s*.39),.057,red)
   beam(x*1.55,2,z*1.55,x*.35,3.05,z*.35,.064,gold)
  }
  for(const y of [.22,1.77,1.97])cyl(0,y,0,1.39,1.39,.145,jade,16)
  cyl(0,2.51,0,.36,1.56,1.04,0xc7842b,16);cyl(0,3.16,0,.28,.46,.34,gold)
  ball(0,3.53,0,.17,.26,.17,gold)
  B(0,.89,1.34,.87,1.78,.12,red);disc(0,1.41,1.43,.264,gold)
  for(const s of sides){
   post(1.87*s,.39,3.62,dark)
   B(1.87*s,2.93,.39,.49,1.16,.056,red)
   B(1.87*s,3.06,.47,.27,.27,.08,gold,.785)
  }
 }else if(t==='yinghe'){
  // Eagle keeper's perch with a spread-winged sea eagle
  for(const s of sides){
   post(s*.86,0,2.23,dark)
   beam(s*.86,.38,0,-s*.86,1.94,0,.096,oak)
   for(let i=0;i<7;i++){
    const u=.42+i*.21,y=3.28+.47*Math.sin(i*.47)
    B(s*u,y,0,.37,1.21-i*.08,.19,i%2?0x543630:0x74503a,-s*(.35+i*.11))
    B(s*(u+.22),y-.48,.04,.182,.87,.12,0x302936,s*.45)
    B(s*u,y+.084,.129,.23,.058,.045,cream,s*.26)
   }
   for(let i=0;i<3;i++)B(s*1.47,.19+i*.34,.24,.93,.31,.82,i%2?oak:0x875131)
   for(const j of sides)B(s*1.47+j*.28,.53,.24,.061,1,.854,cream)
  }
  B(0,2.22,0,2.67,.17,.33,oak)
  ball(0,2.88,.02,.41,.65,.36,0x583724)
  ball(0,3.53,.18,.29,.31,.26,snow)
  ball(.21,3.47,.38,.17,.108,.148,gold)
  for(const s of sides)ball(.14*s,3.59,.407,.049,.046,.051,dark)
 }else if(t==='sandcastle'){
  // Wind-eaten sandstone arch and the expedition camp
  for(const s of sides){
   for(let j=0;j<13;j++){
    const u=1.55-.041*Math.max(0,j-6)**2
    B(s*u,.16+.261*j,-.35,1.18+.18*Math.cos(j*1.6),.29,1.31+.22*Math.sin(j),[0xc8814d,0xb15a36,0xe09b53,0xce7243][j%4],s*.049)
   }
   for(let j=0;j<5;j++)B(s*(1.18+j*.17),.19,.59,.3,.47,.57,0xc47639,j*.54)
   beam(0,1.46,.7,s*.99,.06,.7,.083,oak)
   B(s*.52,.75,.51,.079,1.76,1.31,0xac4933,.63*s)
  }
  B(0,3.36,-.35,1.64,.28,1.31,0xe7a864)
  post(0,-.36,4.36,dark);B(.35,4.2,-.36,.72,.34,.053,jade)
  lantern(0,1.02,1.11)
 }else if(t==='sunscorch'){
  // Redmane tribal sun standard and spiral ram horns
  for(let j=0;j<4;j++)cyl(0,.14+j*.23,0,1.17-j*.19,1.29-j*.19,.25,rock,8)
  post(0,0,3.42,dark)
  disc(0,2.76,0,1,gold,16)
  ring(0,2.76,0,.69,.087,red)
  for(let n=0;n<16;n++){
   const a=n*tau/16
   B(1.23*Math.cos(a),2.76+1.23*Math.sin(a),0,.58,.16,.12,n%2?gold:red,a)
  }
  for(const s of sides){
   post(s*1.73,.21,2.12,oak)
   B(s*1.73,1.41,.26,.41,1.27,.065,red)
   for(let j=0;j<16;j++){
    const a=j*.308,r=.68-j*.033
    ball(s*(.91-r*Math.cos(a)),1.43+r*Math.sin(a),.58,.17-j*.006,.17-j*.006,.13,cream)
   }
  }
  ball(0,1.39,.59,.37,.48,.22,cream)
  for(const s of sides)ball(s*.183,1.49,.785,.091,.128,.04,dark)
 }else if(t==='stilltide_oasis'){
  // Moonwell beneath leaning date palms
  for(const s of sides){
   for(let i=0;i<10;i++)cyl(s*(1.87-i*.049),.17+.31*i,-.42,.123,.16,.34,i%2?oak:dark,8)
   for(let i=0;i<8;i++){
    const a=tau*i/8
    for(let j=1;j<=5;j++){
     const u=j*.21
     B(1.41*s+u*Math.cos(a),3.07+.39*Math.sin(u*3.27),-.42+u*Math.sin(a),.29,.121,.29-j*.029,j%2?0x436d38:0x659147,0,-a)
    }
   }
   for(let j=0;j<3;j++)ball(s*(1.25+j*.14),2.93,-.24,.13,.16,.13,0xb44a23)
  }
  for(let i=0;i<4;i++)cyl(0,.12+i*.19,.27,1.17-i*.065,1.22-i*.065,.205,[rock,cream,jade,gold][i],16)
  cyl(0,.78,.27,.87,.88,.049,0x4cb2c0,16)
  cyl(0,1.02,.18,.19,.36,.63,cream)
  for(let i=-13;i<=13;i++){
   const a=i*.163,r=.81
   ball(r*Math.sin(a),2.15-r*Math.cos(a),.14,.18-.011*Math.abs(i),.164-.009*Math.abs(i),.122,gold)
  }
  ball(0,2.18,.15,.25,.25,.25,0x79e8d1);lamp(0,2.18,.38)
 }
}

