// Root-court shops, suspended dwellings and silver crown sanctuaries.
// The street renderer owns instancing, floor offset and fade.
export function silverTree({B,x,z,climate,seed=1,zone='gate',kind='house',w=4,d=3}){
 const n=Array.from(String(seed)).reduce((h,c)=>(Math.imul(h,31)+c.charCodeAt(0))>>>0,113)
 let state=n
 const rng=()=>((state=Math.imul(state,1664525)+1013904223>>>0)/4294967296)
 const ancient=kind==='ancient',court=/noble|palace/.test(zone),holy=/temple|guild|magic|palace/.test(kind)
 const shop=/shop|smithy|stable|herb|butcher|apothecary|tailor|jeweler/.test(kind)
 const oak=0x573934,bark=0x795039,light=0xad7b50,ivory=0xede8c9,gold=0xefca77,moon=0x9bffeb,silver=0xc2e2df
 const season=climate?.season
 const shades=season==='spring'?[0x5b355e,0x925979,0xe799b0,0xffcfc3]
  :season==='autumn'?(court?[0x704254,0x92454e,0xe66748,0xf79553]:[0x694135,0xb05a30,0xeaa740,0xfce578])
  :season==='winter'?[0x263d52,0x456582,0x779db3,0xb1cddc]
  :court?[0x274c68,0x32707c,0x439590,0x83c7a6]:[0x194a43,0x206750,0x448457,0x87af68]
 const b=(u,y,v,a,h,c,col,t=0)=>B(x+u,y,z+v,a,h,c,col,t)
 const line=(u,y,U,Y,v,r,col,depth=r)=>b((u+U)/2,(y+Y)/2,v,Math.hypot(U-u,Y-y)+.05,r,depth,col,Math.atan2(Y-y,U-u))
 function foliage(u,y,v,r){
  for(let j=0;j<9;j++){
   const a=j*2.4,q=Math.sqrt(j/9),X=u+Math.sin(a)*r*q*.83,Z=v+Math.cos(a)*r*q*.67,Y=y+(1-q)*r*.55
   if(season==='winter'){
    const s=X<u?-1:1
    line(u,y-.24*r,X,Y,Z,.092*r,bark)
    line(X,Y,X+s*.25*r,Y+r*.41,Z,.058*r,oak)
    line(X,Y+.05*r,X-s*.22*r,Y+r*.22,Z,.04*r,light)
    if(j%3===0)continue
    if((climate?.snow??0)>.15)b(X,Y+r*.39,Z,r*.68,r*.091,r*.56,0xe7f5ff)
   }
   if(season==='spring'&&j%2===0)for(let l=0;l<4;l++)b(X+r*(l-1.5)*.14,Y+r*(.07+.099*(l%2)),Z+r*.38,.096*r,.082*r,.075*r,l%2?0xffd4c5:0xffbdae,.66)
   b(X,Y,Z,r*.89,r*.48,r*.74,shades[j%2],Math.sin(a)*.17)
   b(X,Y+r*.25,Z,r*.76,r*.24,r*.69,shades[2+j%2])
   if(j%3===1)for(let k=0;k<4;k++)b(X+.065*Math.sin(k),Y-r*(.23+k*.14),Z+r*.3,.082,.16*r,.08,k===3?moon:shades[2])
  }
 }
 const R=w/2,T=ancient?Math.max(6,w*1.45):holy?5.85:shop?3.32:3.7+n%4*.33
 const trunk=ancient?w*.31:w*.235,V=-d*.65
 for(let i=0;i<12;i++){
  const t=i/12,A=trunk*(.65+1.4*(t-.53)**2),U=R*.103*Math.sin(t*5)
  b(U,(i+.5)*T/12,V,A,T*.1,d*.48,bark)
  if(ancient)for(let j=-3;j<=3;j++)b(U+j*A*.147,(i+.5)*T/12,V+d*.245+.07*Math.sin(j*3+t*4),A*.144,T*.099,.25,[oak,light,bark,bark][(j+4)%4],Math.cos(t*5)*.11)
 }
 for(const s of [-1,1]){
  line(0,T*.36,s*R*.61,T*.62,V,trunk*.46,bark)
  line(s*R*.61,T*.62,s*R*.8,T*.92,V,trunk*.28,oak)
  line(0,T*.23,s*R*.83,.09,V,trunk*.48,oak)
  if(ancient){
   line(s*R*.5,T*.58,s*R,T*.66,V+.2,trunk*.21,light)
   for(let j=0;j<14;j++){
    const t=j/14
    b(s*R*(.14+.67*t),T*.19*(1-t)**2+.04,V*(1-t*.91),trunk*.4,T*.12*(1-t)+.12,d*.17,j%3?bark:light)
    const u=s*R*(.2+.12*Math.sin(t*9))
    b(u,T*t,V+d*.32,.127,T*.09,.125,silver,Math.cos(t*9)*-.42*s)
    if(j%3===0)b(u+.13*s,T*t+.13,V+d*.33,.19,.36,.14,moon,-s*.55)
   }
   foliage(s*R*.8,T*.79,V,R*.63)
  }
 }
 foliage(0,T,V,R*(ancient?1:.74))
 if(ancient)return
 const tile=[0x306577,0x265c52,0x42547c,0x23757a][court?0:n%4]
 function pod(u,y,v,r,h,front){
  for(let j=0;j<8;j++){
   const t=(j+.5)/8,A=r*(.81+.18*Math.sin(t*3.6))
   b(u,y+h*t,v-d*.19,2*A,h*.127,d*.34,j===0?oak:front&&!court?0xd1ae7e:ivory)
   if(!shop||!front)b(u,y+h*t,v-d*.03,1.5*A,h*.127,d*.08,j===0?light:ivory)
  }
  for(let j=0;j<9;j++){
   const t=j/9,A=r*(1.14*(1-t)**1.47+.085)
   b(u,y+h*(1+t*.59),v-d*.17,A*2,h*.075,d*(.55-.48*t),j===0?gold:j%3?tile:0x448688)
  }
  for(const s of [-1,1]){
   line(u+s*r*.85,y,u+s*r*.67,y+h,v+.04,.104,bark)
   line(u+s*r,y+h*.96,u+s*r*.25,y+h*1.32,v+.062,.076,gold)
   if(!front||r>1.12&&!shop){
    const U=u+s*r*.51
    b(U,y+h*.54,v+.06,r*.25,h*.43,.1,oak)
    b(U,y+h*.54,v+.12,r*.18,h*.34,.05,moon)
    b(U,y+h*.55,v+.16,.035,h*.36,.03,gold)
    b(U,y+h*.33,v+.12,r*.31,.065,.2,gold)
   }
  }
  b(u,y-.02,v-d*.18,r*2.17,.14,d*.5,bark)
  b(u,y+.04,v-d*.18,r*2.2,.053,d*.52,gold)
 }
 const H=shop?1.95:2.18
 pod(0,.05,-.14,R*.84,H,true)
 if(shop){
  b(0,.42,-.12,w*.63,.81,.34,oak)
  b(0,.84,-.12,w*.7,.08,.43,light)
  if(kind==='smithy'){
   b(-.36,1.31,-.06,1.16,.94,.28,0x49404a)
   b(-.36,1.24,.1,.85,.63,.08,0x992921)
   for(let j=-3;j<=3;j++){
    const a=.21+rng()*.36
    b(-.36+j*.1,.94+a/2,.155,.105,a,.06,j%2?0xff7e18:0xffdd62)
   }
   b(.56,1,.06,.26,.29,.22,0x263344)
   b(.56,1.17,.07,.63,.13,.28,0x738494)
   line(.27,1.24,.32,1.61,.1,.055,oak)
   b(.33,1.61,.1,.32,.13,.14,0x394657)
  }else for(let j=-3;j<=3;j++)b(w*.076*j,.99,-.13,.12,.19+rng()*.23,.15,kind==='smithy'?j%2?0xff8338:0xffd761:j%2?moon:gold)
 }else{
  b(0,.77,-.035,.86,1.54,.14,oak)
  for(const s of [-1,1]){
   b(s*.19,.71,.044,.35,1.39,.09,bark)
   line(s*.43,1.39,0,1.74,.085,.08,gold)
   b(s*.085,.8,.108,.073,.073,.048,gold,.785)
  }
 }
 if(!shop){
  const side=n%2?1:-1
  pod(holy?0:side*R*.21,H+.25,-.43,R*(holy?.72:.59),holy?2:1.48,false)
  if(w>=3.4&&(holy||n%3===0))pod(-side*R*.68,H-.14,-.58,R*.31,1.42,false)
 }else foliage(R*.58,T*.79,V,R*.5)
 for(const s of [-1,1]){
  line(s*R*.96,.05,s*R*.67,H,-.12,.167,bark)
  for(let j=0;j<9;j++){
   const U=s*R*(.86-.14*j/9+.055*Math.sin(j))
   b(U,H*j/9+.18,.012,.12,.32,.12,court?silver:light,s*.13)
   b(U+.1*s,H*j/9+.24,.085,.14,.27,.084,j%3?shades[2]:shades[3],s*.64)
  }
 }
 if(holy||court){
  for(let i=0;i<13;i++){
   const a=i*.389+.72
   b(Math.cos(a)*.29,H+2.01+Math.sin(a)*.29,-.19,.137,.055,.076,gold,a+1.57)
  }
  b(0,H+2.01,-.19,.17,.17,.16,moon,.785)
 }
}
