// Forest shrines and sea marks. Geometry in local metres, fronts face +Z.
export function wildSea(t,k){
 const {B,beam,ring,cyl,ball,lamp}=k
 const oak=0x67402d,honey=0xba7846,gold=0xf3bc57,ivory=0xffebbf,sea=0x267e86,deep=0x173956
 const sides=[-1,1],tau=Math.PI*2
 function rays(n,fn){
  for(let i=0;i<n;i++)fn(Math.cos(i*tau/n),Math.sin(i*tau/n),i)
 }
 function boulders(){
  for(let i=0;i<15;i++){
   const r=.21+.18*Math.cos(i*1.3)
   ball((i-7)*.27,.05,.42*Math.sin(i*3),.42,r+.14,.52,[0x6e7680,0x918e86,0x546473][i%3])
  }
 }
 function pennant(x,y,z,c){
  beam(x,y-.34,z,x,y+.18,z,.055,oak)
  ball(x,y+.18,z,.065,.08,.065,gold)
  for(let j=0;j<9;j++)B(x+.05+j*.082,y+.07*Math.sin(j*.7),z,.085,.32-j*.03,.048,j===1?gold:c)
 }
 if(t==='silvermoon'){
  // Open moon dial, suspended star and matching silver yew branches.
  for(let i=0;i<4;i++)cyl(0,.09+i*.18,0,1.33-i*.14,1.37-i*.14,.18,[deep,0x95a7bb,gold,0xe3f5eb][i],16)
  cyl(0,1,0,.27,.59,.56,sea)
  ring(0,2.57,0,1.29,.047,gold)
  for(let i=0;i<30;i++){
   const a=.57+i*(tau-1.14)/29,r=.028+.216*Math.sin(i*Math.PI/29)
   ball(Math.cos(a)*1.09,2.57+Math.sin(a)*1.09,.07,r,r+.08,.16,0xcde7ff)
  }
  for(const s of sides){
   for(let i=0;i<8;i++){
    const u=.45+i*.17,v=.56+.027*i*i
    beam(s*u,v,0,s*(u+.17),.56+.027*(i+1)**2,0,.113,0x7eac9d)
    B(s*(u+.18),v+.08,0,.17,.49,.16,i%2?0x2b987b:0x7aca96,-s*.96)
   }
   beam(0,2.57,.32,s*.44,2.57,.32,.052,gold)
  }
  beam(0,3.86,.17,0,2.03,.17,.035,gold)
  B(0,2.57,.32,.43,.43,.22,0x89fffa,.785)
  B(0,2.57,.45,.25,.25,.08,ivory,.785)
  lamp(0,2.56,.6)
 }else if(t==='mosswhisper'){
  boulders()
  function cap(x,z,h,r,c){
   cyl(x,h*.45,z,.14*r,.28*r,h*.9,0xd5b884)
   cyl(x,h*.81,z,r,.21*r,r*.26,0xffce86)
   rays(16,(u,v)=>beam(x+.13*u*r,h*.68,z+.13*v*r,x+u*r,h*.81+.117*r,z+v*r,.033,ivory))
   for(let j=0;j<5;j++)cyl(x,h*.81+r*(.17+j*.131),z,r*(.995-j*j*.044),r*(1.04-j*j*.03),r*.136,j===0?0xabeabd:c,16)
   rays(11,(u,v,i)=>ball(x+u*r*.85,h*.81+r*(.515+.029*Math.cos(i*4)),z+v*r*.85,.096*r,.057*r,.09*r,ivory))
  }
  cap(-.46,-.22,3.57,1.28,0x267d86)
  cap(1.06,.11,2.31,.89,0x755ca8)
  cap(-1.45,.62,1.37,.57,0xc86345)
  for(let i=0;i<8;i++)cap(i*.36-1,.75+.24*Math.cos(i),.52+.32*Math.sin(i)**2,.22,0x449a8c)
  lamp(-.46,2.59,.12)
 }else if(t==='windspeak'){
  for(const a of sides)for(const b of sides){
   beam(a*.88,0,b*.75,a*.51,2.6,b*.46,.19,oak)
   beam(a*.8,.35,b*.69,-a*.51,2.36,b*.46,.112,honey)
  }
  for(let i=0;i<11;i++)B(0,2.45,(i-5)*.171,2.3,.18,.167,i%2?honey:oak)
  for(const a of sides)for(const b of sides){
   B(a*.91,3.04,b*.77,.115,1.21,.115,oak)
   B(a*.91,3.05,0,.07,.077,1.56,honey)
   B(0,3.05,b*.77,1.85,.077,.085,honey)
   beam(a*1.44,3.56,b*1.04,0,4.28,0,.09,gold)
  }
  for(let j=0;j<9;j++)B(0,3.54+j*.088,0,2.73-j*.304,.107,1.97-j*.21,j%2?0x266758:0x347e65)
  for(const a of sides)beam(.38+a*.23,0,1.26,.38+a*.23,2.52,.9,.065,oak)
  for(let j=0;j<10;j++)B(.38,.16+j*.24,1.24-j*.034,.55,.069,.083,honey)
  pennant(0,4.36,0,sea)
  for(let i=0;i<5;i++)B(-1.14,3.23-i*.032,.12+i*.16,.053,.59-i*.072,.062,gold)
 }else if(t==='tidehaven'){
  boulders()
  for(let i=0;i<14;i++){
   const r=.91-.028*i
   cyl(0,.12+.2*i,0,r-.03,r,.205,i<2?deep:i%8<4?ivory:0xb44132,16)
   if(i%4===2)B(0,.13+.2*i,r-.01,.17,.29,.076,deep)
  }
  cyl(0,2.84,0,.92,.59,.19,deep)
  cyl(0,2.97,0,.92,.92,.076,gold)
  cyl(0,3.36,0,.46,.46,.72,0xffd075)
  rays(12,(u,v,i)=>{
   B(u*.84,3.19,v*.84,.043,.44,.043,deep)
   B(u*.84,3.42,v*.84,.46,.055,.065,deep,0,-i*tau/12+Math.PI/2)
   if(i%2===0)B(u*.49,3.39,v*.49,.079,.83,.079,deep)
  })
  cyl(0,3.76,0,.7,.71,.1,gold)
  cyl(0,4.02,0,.09,.75,.48,sea)
  ball(0,4.31,0,.1,.15,.1,gold)
  lamp(0,3.42,.57)
  for(const s of sides){
   B(s*1.45,.72,.2,.14,1.44,.14,oak)
   pennant(s*1.45,1.33,.2,0xc04d35)
  }
 }else if(t==='coral_bay'){
  boulders()
  // Staghorn reef growing around a weathered bronze wreck anchor.
  function fan(x,y,z,a,h,n,c){
   const X=x+h*Math.sin(a),Y=y+h*Math.cos(a)
   beam(x,y,z,X,Y,z,.055+n*.049,c)
   ball(X,Y,z,.091,.1,.093,n?c:0xffca85)
   if(n)for(const s of sides)fan(X,Y,z+s*.058,a*.55+s*.61,h*(s===1?.77:.69),n-1,c)
  }
  fan(-.76,.25,-.26,.04,1.43,3,0xdf5647)
  fan(1.06,.27,.14,-.06,1.08,3,0xcf5996)
  fan(-1.4,.17,.62,.09,.59,2,0xf39446)
  ring(.25,2.69,.78,.32,.09,sea)
  beam(.25,2.45,.78,-.23,.37,.78,.18,deep)
  B(.12,2,.78,1.41,.16,.17,sea,-.23)
  for(const s of sides){
   beam(-.22,.37,.78,s*.79-.14,.78,.78,.18,sea)
   B(s*.79-.14,.91,.78,.27,.4,.19,deep,s*.68)
  }
 }else if(t==='canglue'){
  boulders()
  cyl(0,.45,0,1.35,.88,.53,deep)
  cyl(0,.76,0,1.38,1.39,.093,gold)
  for(let i=-8;i<=8;i++){
   const a=i*.13,u=Math.sin(a),v=Math.cos(a),x=u*2.15,y=.9+2.6*v
   beam(0,.74,-.57,x,y,-.74,.31,i%2?0x77b4ca:0xb9e3df)
   beam(0,.74,-.34,x,y,-.51,.061,i%4?ivory:gold)
   ball(x,y,-.62,.21,.27,.18,0xffdebf)
   beam(0,.74,0,x*.71,1.11,v*1.16,.23,0x5a90ac)
   ball(x*.71,1.11,v*1.16,.16,.14,.14,gold)
  }
  ball(0,1.84,.31,.85,.85,.85,0xf4dcff)
  ball(-.31,2.31,.92,.19,.17,.12,0xffffff)
  ring(0,1.84,0,1.02,.049,gold)
  lamp(0,2.1,1.15)
 }else if(t==='coast_ferry'){
  // Beached cutter with patched canvas and mooring dolphins.
  for(let i=-8;i<=8;i++){
   const a=i/8,d=1-a*a
   for(let j=0;j<4;j++)B(i*.234,.13+j*.16+a*a*.33,0,.24,.16,.17+d*(.73+j*.28),j===3?ivory:j%2?sea:oak)
   B(i*.234,.718+a*a*.33,0,.229,.05,.15+d*1.27,honey)
  }
  B(-.24,2.3,0,.108,3.6,.112,oak)
  beam(-1.72,1.34,0,1.74,1.2,0,.09,honey)
  for(let i=0;i<24;i++){
   const q=i/24,w=1.88*(1-q),z=.24*Math.sin(q*3.14)
   B(-.19+w/2,1.41+q*2.35,z,w,.106,.075,i<3||i===19?0xb74e35:ivory)
   B(-.34-w*.33,1.5+q*2.15,z,.65*w,.099,.064,i<3?sea:0xe5bd83)
  }
  for(const s of sides){
   beam(-.24,3.95,0,s*1.9,1,0,.033,oak)
   cyl(s*1.47,.52,.93,.144,.157,1.05,oak)
   for(let i=0;i<3;i++)cyl(s*1.47,.75+.068*i,.93,.16,.16,.056,honey)
  }
  pennant(-.24,4,0,0xc64539)
 }
}
