// Moonshadow Court, south elevation. Origin = the walkable threshold.
export function silverPalace({B,x,z}){
 const stone=0xe6e5db, white=0xfff5dc, blue=0x839ea8, gilt=0xdfae55, light=0xffdc87
 const sea=0x2e777b, teal=0x315767, glass=0x90f8ec, deep=0x173348
 const p=(u,y,v,w,h,d,c,a=0)=>B(x+u,y,z+v,w,h,d,c,a)
 const both=[-1,1],pi=Math.PI
 function rib(a,b,c,d,v,t,h,col){
  p((a+c)/2,(b+d)/2,v,Math.hypot(c-a,d-b)+.028,t,h,col,Math.atan2(d-b,c-a))
 }
 function arc(u,y,v,r,l,t,col,depth=.11){
  for(const s of both)for(let i=0;i<8;i++){
   const X=j=>u+s*r*(1-j*j/64),Y=j=>y+l*j/8
   rib(X(i),Y(i),X(i+1),Y(i+1),v,t,depth,col)
  }
 }
 function wheel(u,y,v,r,col,t){
  for(let i=0;i<32;i++){
   const a=i*pi/16
   p(u+r*Math.sin(a),y+r*Math.cos(a),v,r*.206,t,.105,col,-a)
  }
 }
 function lancet(u,y,v,r,h){
  p(u,y+h*.38,v,r*2,h*.76,.09,deep)
  for(let j=0;j<7;j++)p(u,y+h*(.76+.032*j),v,r*2*(1-j*j/49),h*.04,.09,deep)
  for(const s of both){
   p(u+s*r*.86,y+h*.38,v+.06,.043,h*.76,.075,gilt)
   p(u+s*r*.42,y+h*.41,v+.07,r*.54,h*.68,.062,glass)
  }
  arc(u,y+h*.76,v+.07,r,h*.23,.05,gilt)
  p(u,y+h*.71,v+.1,r*.42,r*.42,.09,light,.785)
  p(u,y,v+.02,r*2+.15,.09,.2,white)
 }
 // The trunk forks around the nave and emerges above the galleries.
 p(0,5,-6.1,4,10,4,0x68504b)
 let seed=287
 const rnd=()=>((seed=seed*16807%2147483647)/2147483647)
 for(const s of both){
  for(let i=0;i<4;i++){
   const a=s*(6.8+i*1.45),y=11.5-i*.92
   rib(0,4,a*.56,y-1.9,-5.8,1.55,2,0x755953)
   rib(a*.56,y-1.9,a,y,-5.8,.85,1.4,0x896750)
   for(let j=0;j<98;j++){
    const h=rnd()*1.95-1,b=rnd()*pi*2,R=Math.sqrt(1-h*h)*Math.sqrt(rnd())
    p(a+Math.cos(b)*R*3,y+h,-6.1+Math.sin(b)*R*2.1,.64+rnd()*.85,.54+rnd()*.48,1.35,
     [0x194955,0x236064,0x40847c,0x66aa90,0x9ec6a5,0xc8e5b5][Math.floor((h+1)*2.25+rnd())])
   }
  }
 }
 function tower(u,v,r,h,H){
  // Fluted chamfered shaft, raised crown and concave silver lancet roof.
  for(let j=-2;j<=2;j++)p(u,h/2,v+j*.39*r,(2-.126*j*j)*r,h,.404*r,j===2?white:stone)
  for(const a of [.06,.46,.92,1]){
   p(u,h*a,v,r*2.15,.16,2.13*r,blue)
   p(u,h*a+.1,v,r*2.18,.066,2.15*r,gilt)
  }
  for(const s of both){
   p(u+s*r*.69,h*.5,v+r,r*.19,h,.21,white)
   p(u+s*r*.69,h*.5,v+r+.12,.052,h,.06,gilt)
   rib(u+s*r*.96,h,u+s*r*.46,h+.61,v+r,.118,.19,light)
  }
  for(const a of [.11,.53])lancet(u,h*a,v+r+.02,r*.38,h*.33)
  for(let j=0;j<24;j++){
   const w=r*(.1+2.35*(1-j/24)**1.75),y=h+H*(j+.5)/24
   p(u,y,v,w,H/24+.01,w,j%5===0?gilt:j%2?sea:teal)
   p(u,y,v+w*.5,.068,H/24+.01,.07,light)
  }
  p(u,h+H+.12,v,.043,.55,.045,gilt)
  p(u,h+H+.43,v,.245,.245,.17,light,.785)
 }
 for(const s of both){
  tower(6.6*s,-4.8,1.21,7.1,4.6)
  tower(10.13*s,-2.9,1.03,5.9,2.53)
  tower(3.34*s,-2,1.04,9.25,4.19)
  for(let i=0;i<3;i++){
   const a=s*(5.21+i*1.85)
   arc(a,2.18,-1.7,.93,1.44,.31,white,1.46)
   arc(a,2.18,-.92,.93,1.44,.091,gilt)
   p(a,3.96,-1.7,1.86,.44,1.43,stone)
   p(a,4.22,-1.7,1.86,.11,1.54,gilt)
   for(let j=-2;j<=2;j++)p(a+j*.37,4.57,-1.04,.09,.69,.11,white)
   p(a,4.94,-1.04,1.86,.1,.17,gilt)
   p(a,3.05,-1.42,.15,.57,.15,glass)
   for(const b of both){
    p(a+b*.91,1.1,-1.7,.25,2.2,.68,white)
    for(const y of [.21,2.09])p(a+b*.91,y,-1.7,.39,.24,.81,gilt)
   }
  }
  for(let i=0;i<4;i++){
   const a=s*(3.85+i*1.5)
   rib(a,4.24,a+s*1.52,5.3-i*.38,-1.1,.115,.17,gilt)
  }
 }
 tower(0,-3.1,2.08,10.3,4.21)
 p(0,3.99,-2.13,5.18,7.98,4.06,stone)
 for(let i=0;i<28;i++){
  const w=5.52*(1-i/28)**1.6+.17
  p(0,8+i*.153,-2.13,w,.156,4.46-i*.105,i%6===0?light:sea)
 }
 for(const s of both){
  p(s*2.28,3.96,-.04,.38,7.92,.46,white)
  for(let j=0;j<2;j++)lancet(s*1.78,.72+j*2.08,0,.23,1.83)
  if(s===1)for(let j=0;j<4;j++)arc(0,2.02,.039*j,1.05+.19*j,1.75+.28*j,.14,j%2?white:gilt)
  p(s*.51,1.01,.025,1,2.02,.1,teal)
  for(let i=1;i<=6;i++)p(s*i*.151,1,.093,.039,2,.045,gilt)
  p(s*.142,1.04,.173,.16,.16,.1,light,.785)
  p(s*1.17,1,.12,.22,2,.35,white)
 }
 for(let j=0;j<19;j++)p(0,2.041+j*.091,.006,2.09*(1-j*j/361),.093,.12,teal)
 // Radial tracery and a crescent cut into the central stained glass.
 for(let j=-20;j<=20;j++){
  const u=j*.07,w=Math.sqrt(1.96-u*u+.0001)
  p(0,6.22+u,.02,w*2,.075,.16,deep)
 }
 for(let j=0;j<16;j++){
  const t=j*pi/8
  p(1.08*Math.cos(t),6.22+1.08*Math.sin(t),.135,.24,.24,.1,j%2?glass:sea,t+.785)
 }
 for(const r of [.8,1.33,1.51])wheel(0,6.22,.19,r,r===1.33?white:gilt,.089)
 for(let i=-12;i<12;i++){
  const t=i*pi/17
  p(-.51*Math.cos(t),6.22+.51*Math.sin(t),.185,.34*(1-Math.abs(i)/13),.136,.105,light,-t)
 }
 p(.24,6.22,.21,.23,.23,.12,glass,.785)
}

