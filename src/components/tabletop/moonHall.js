// Local origin at the foot of the moon throne. North is -Z.
export function moonHall({area,B,boxes,roofs,pick}){
 const lamps=[],ivory=0xeae2c1,gold=0xeabc61,sea=0x17606b,night=0x142e46,jade=0x43947e,ice=0x9efcf1,wood=0x573738
 const p=(x,y,z,...a)=>B(x+3,y,z-10,...a)
 function line(x,y,X,Y,z,w,c,d=w){p((x+X)/2,(y+Y)/2,z,Math.hypot(x-X,y-Y)+.02,w,d,c,Math.atan2(Y-y,X-x))}
 function arc(x,y,z,r,c,span=Math.PI,h=r){
  const at=i=>[x+r*Math.cos(i*span/24),y+h*Math.sin(i*span/24)]
  for(let i=0;i<24;i++)line(...at(i),...at(i+1),z,.095,c)
 }
 function glow(x,y,z){lamps.push([x+3,y,z-10]);p(x,y,z,.28,.5,.28,ice,.785)}
 function hide(start,x,z,w,h){roofs.push({start,end:boxes.length,x:x+3,z:z-10,f:z-9.6,w,h,arcade:true,name:''})}
 for(let x=-19;x<=19;x++)for(let j=0;j<=30;j++){
  const k=areaKind(x,j),aisle=Math.abs(x)<=2||Math.abs(j-15)<=1
  const edge=(Math.abs(x)===2&&Math.abs(j-15)>1)||(Math.abs(j-15)===1&&Math.abs(x)>2)
  p(x,-.13,j,.993,.25,.993,k==='water'?0x2fb2bd:aisle?sea:pick([0xb6c9bd,0xcad9c8,0xc3d3ca]))
  if(edge)p(x,.003,j,Math.abs(x)===2?.13:1,.015,Math.abs(x)===2?1:.13,gold)
  if(k==='water'){
   for(let a=0;a<4;a++)p(x,.01,j+a*.21-.32,.13+a*.1,.018,.025,ice)
  }
  if(k==='shelf'){
   const start=boxes.length
   p(x,1.36,j,1,2.72,.58,wood)
   for(let l=0;l<5;l++){
    p(x,l*.51+.17,j,1,.065,.8,gold)
    for(let t=0;t<7;t++){
     const h=pick([.31,.38,.42])
     p(x-.42+t*.14,l*.51+.2+h/2,j+.32,.117,h,.1,pick([sea,0x9d4641,0x668957,0x936448,night]))
    }
   }
   hide(start,x,j,1,3)
  }
  if(k==='table'){p(x,.4,j,.88,.8,.68,wood);p(x,.83,j,1,.08,.9,gold);p(x,.91,j,.58,.07,.41,ivory)}
  if(k==='plant'){
   const start=boxes.length
   for(let a=0;a<7;a++)p(x,.13+a*.21,j,1-a*.09,.22,1-a*.09,a%3?ivory:gold)
   if(Math.abs(x)===5||Math.abs(x)===8){
    p(x,3.65,j,.46,5.5,.46,ivory)
    for(const s of [-1,1]){
     line(x,3.9,x+s*1.44,6.21,j,.16,gold)
     line(x+s*.28,1.38,x+s*.28,5.55,j,.065,jade)
    }
    for(let n=0;n<4;n++)p(x,5.7+n*.19,j,.64+n*.29,.19,.64+n*.29,n%2?gold:ivory)
   }
   glow(x,1.73,j+.34);hide(start,x,j,1.4,6.6)
  }
 }
 function areaKind(x,j){return area.cells[j*area.width+x+19].kind}
 // Window wall, a living silver trunk and radial moon glass.
 p(0,5,-.27,39,10,.55,night)
 for(let i=-6;i<=6;i++){
  const x=i*3
  for(let a=-4;a<=4;a++){
   p(x+a*.27,3.71,.08,.24,5.9-Math.abs(a)*.37,.13,[0x347d95,0x60b4aa,0x497999][(a+6)%3])
   p(x+a*.27,3.81,.17,.034,6.2-Math.abs(a)*.32,.06,gold)
  }
  arc(x,5.4,.21,1.32,ivory,Math.PI,2.2)
  p(x-1.44,4,.23,.25,8,.53,ivory)
  p(x,1,.23,2.86,.16,.42,gold)
 }
 for(const s of [-1,1]){
  p(s*19,2.9,15,.65,5.8,30,night)
  for(let j=1;j<=29;j+=3){
   p(s*18.58,3,j,.35,6,.39,ivory)
   glow(s*18.24,2.3,j)
  }
  for(const j of [9,21]){
   const x=s*14
   if(s<0)continue
   for(let a=0;a<36;a++){
    const t=a*Math.PI/18
    p(x+2.65*Math.sin(t),.21,j+2.65*Math.cos(t),.49,.42,.49,a%3?ivory:gold)
   }
   for(let a=0;a<13;a++)p(x,.16+a*.28,j,a%5?.31:1.48,.28,a%5?.31:1.48,a%5?ice:gold)
   glow(x,3.94,j)
  }
  for(let j=0;j<9;j++){
   const X=s*(2.6+j*.42)
   line(s*1.35,1,X,6+j*.38,.69,.52,wood,.65)
   line(X,6+j*.38,s*(5+j*.91),7.8+j*.19,.8,.23,gold)
   for(let a=0;a<12;a++)p(s*(5+j*.91)+Math.sin(a)*1.3,8+j*.19+Math.cos(a*3)*.7,.86,.69,.62,1.2,pick([jade,0x28706a,0x7cbc89]))
  }
 }
 for(let i=0;i<4;i++)p(0,.12+i*.23,1.5,5-i*.5,.23,3-i*.44,i%2?ivory:gold)
 p(0,2.62,1.32,1.95,3.5,.36,gold)
 p(0,2.55,1.57,1.58,3.13,.16,sea)
 p(0,1.22,2,1.94,.56,1.24,sea)
 for(const s of [-1,1]){
  p(s*.96,1.52,2,.22,1.23,1.3,gold)
  glow(s*.96,2.28,2.52)
  line(s*.99,4.27,0,5.28,1.38,.16,gold)
 }
 for(const r of [1.8,2.05,2.64])arc(0,6.34,1.01,r,gold,Math.PI*2)
 for(let i=0;i<24;i++){
  const t=i*Math.PI/12
  p(2.33*Math.sin(t),6.34+2.33*Math.cos(t),1.16,.27,.43,.22,i%2?ice:gold,-t)
 }
 for(let i=-12;i<=12;i++)p(-Math.cos(i*.126),6.34+Math.sin(i*.126),1.27,.53*(1-Math.abs(i)/14),.18,.27,ice,-i*.126)
 glow(.36,6.34,1.31)
 for(let i=0;i<96;i++){
  const t=i*Math.PI/48
  for(const r of [3.4,3.76,4])p(r*Math.sin(t),.023,15+r*Math.cos(t),.21,.029,.21,r===3.76?jade:gold)
 }
 for(let i=0;i<12;i++)for(let j=0;j<13;j++){
  const t=i*Math.PI/6,r=.32+j*.22
  p(r*Math.sin(t),.031,15+r*Math.cos(t),.21,.026,.21,j%4?gold:ice)
 }
 for(const s of [-1,1])for(const j of [4,10,20,26]){
  const start=boxes.length,x=s*6.5
  arc(x,5.55,j,1.49,gold,Math.PI,1.48)
  arc(x,5.55,j,1.37,ivory,Math.PI,1.34)
  p(x,5.96,j,.055,1.97,.055,gold)
  glow(x,4.97,j)
  for(const d of [-1,1])line(x,4.45,x+d*.34,4.96,j,.073,gold)
  hide(start,x,j,3,7.2)
 }
 for(const j of [5,25])for(const x of [13,17,-13,-17]){
  const start=boxes.length
  for(let i=0;i<24;i++)p(x+Math.sin(i*2)*.43,1.14+.48*Math.sin(i),j+.4*Math.cos(i),.24,.39,.19,pick([jade,0xa1ca92,0x92acd4,0xc995d4]),Math.sin(i))
  hide(start,x,j,1.2,2)
 }
 for(const s of [-1,1]){
  const start=boxes.length
  for(let i=1;i<19;i++)p(s*i,1.01,30,1,2,.58,night)
  p(s*1.23,1.6,30,.41,3.2,.61,ivory)
  glow(s*1.23,3.36,30)
  hide(start,s*9.5,30,19,4)
  for(let j=0;j<6;j++)p(s*(.86-.14*j),.044,29-j*.14,.21,.055,.21,gold)
 }
 return {lamps}
}

