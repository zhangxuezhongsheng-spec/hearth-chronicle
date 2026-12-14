// Dawnlight: all dimensions in navigation tiles. Geometry is batched per occluder.
export function dawnArchitecture({B,arc,drum,tri,quad,opening,roof,finish,illuminate,boxes,roofs,label,floor,axis,lamps}){
 const tau=Math.PI*2,ivory=0xffebc7,sand=0xd4a780,umber=0x80503a,slate=0x303955,red=0xad432d,gold=0xf4ac29,lemon=0xffe388
 function sun(x,y,z,r,flat=false){
  const point=(a,d)=>flat?[x+r*d*Math.cos(a),y,z+r*d*Math.sin(a)]:[x+r*d*Math.cos(a),y+r*d*Math.sin(a),z]
  for(let i=0;i<72;i++){
   const a=i*tau/72,b=(i+1)*tau/72
   tri(point(a,0),point(a,.29),point(b,.29),gold)
   for(const [s,t,c] of [[.28,.3,lemon],[.3,.33,umber],[.33,.36,gold],[1,1.016,umber],[1.03,1.07,gold],[1.07,1.12,ivory]])
    quad(point(a,s),point(a,t),point(b,t),point(b,s),c)
  }
  for(let i=0;i<12;i++){
   const p=(j,k)=>point(i*tau/12+.048*Math.sin(j*.86)+k*.126*(1-j/8),.36+j*.077)
   for(let j=0;j<8;j++)for(const k of [-1,1])quad(p(j,0),p(j,k),p(j+1,k),p(j+1,0),k<0?gold:0xffcf50)
  }
 }
 function needle(x,y,z,r,h,c){
  drum(x,y,z,r*1.1,r*1.1,.08,umber,8)
  for(let i=0;i<12;i++)drum(x,y+.08+h*i/12,z,r*(12-i)/12*1.06,r*(11-i)/12,h/12,i%3?c:c===red?0xd05e37:0x4c536c,8)
  drum(x,y+h,z,.058,.034,.25,gold,8)
  sun(x,y+h+.35,z,.19)
 }
 function belfry(x,y,z,r,h,spire,c=slate){
  B(x,y+h/2,z,2*r,h,2*r,ivory)
  for(const t of [.22,h-1.48,h-.21,h])B(x,y+t,z,2*r+.13,.12,2*r+.13,sand)
  for(const a of [-1,1]){
   B(x+a*(r-.044),y+h/2,z+r,.104,h,.125,sand)
   opening(x+a*r*.375,y+h-1.33,z+r+.04,r*.22,.96)
  }
  needle(x,y+h,z,1.39*r,spire,c)
 }
 function building({key,name,door},x,y,f,W,D){
  const start=boxes.length,z=f-D/2
  let title=name,H
  if(key==='b_temple'){
   title='晨曦圣殿';H=9.5
   B(x,y+2.15,z,3.89,4.3,D,ivory)
   belfry(x,y+3.58,z-.42,.72,2.41,2.92)
   for(const a of [-1,1]){
    const u=x+a*1.57
    belfry(u,y,f-.49,.47,5.62,2.12)
    for(let i=0;i<3;i++){
     const v=x+a*(2.04+i*.19),h=4.48-i*.73
     B(v,y+h/2,f-.8,.26,h,1.21,sand)
     B(v,y+h/2,f-.17,.16,h,.12,ivory)
     drum(v,y+h,f-.21,.2,0,.85,ivory,5)
    }
    for(let i=0;i<2;i++)opening(u+(i-.5)*.36,y+.35,f+.043,.105,3.48,false,sand)
    const p=(t,k)=>[x+a*1.21*t,y+5.46-1.38*t+k,f+.04]
    tri(p(0,0),p(1,0),[x,y+4.08,f+.04],ivory)
    quad(p(0,0),p(1,0),p(1,.14),p(0,.14),slate)
    for(let i=0;i<3;i++){
     const v=x+a*(.82+i*.097)
     B(v,y+1.24,f+.13,.081,2.47,.21,i===1?gold:sand)
     arc(x,y+1.64,f+.17,.81+i*.094,.904+i*.094,i===1?gold:sand)
    }
   }
   opening(x,y,f+.14,.694,2.34,true)
   arc(x,y+3.51,f+.1,0,.87,slate,tau,48)
   for(let i=0;i<12;i++){
    const p=(d,t)=>[x+d*Math.cos(i*tau/12+t),y+3.51+d*Math.sin(i*tau/12+t),f+.12]
    quad(p(.3,0),p(.6,.165),p(.79,0),p(.6,-.165),[0x3374c6,0x8f336d,0x2acabf][i%3])
   }
   sun(x,y+3.51,f+.14,.817)
   for(const a of [-1,1])lamps.push([x+a*.9,f+.29,y+1.75])
  }else if(key==='b_healers_academy'){
   H=4.6;title='治愈者学院'
   B(x,y+.11,z,W,.22,D,sand)
   B(x,y+1.32,f-2.15,W,2.64,.97,ivory)
   roof(x,y+2.64,f-2.15,W,1,.64,red,true)
   belfry(x+.53,y+2.48,f-2.16,.31,1.53,.86,red)
   for(let i=-2;i<=2;i++)opening(x+i*.55,y+.5,f-1.63,.172,1.83)
   for(const a of [-1,1]){
    B(x+a*1.18,y+.81,f-.91,.58,1.62,1.82,ivory)
    roof(x+a*1.18,y+1.62,f-.91,.57,1.8,.46,red,true)
    opening(x+a*1.18,y+.2,f+.05,.145,1.1)
    for(const k of [.47,1.37])B(x+a*.59,y+.35,f-k,.47,.28,.53,0x508347)
    B(x+a*.79,y+.5,f,.12,1,.13,sand)
   }
   drum(x,y+.21,f-.98,.385,.42,.22,ivory)
   drum(x,y+.435,f-.98,.35,.35,.036,0x4ebacf)
   drum(x,y+.47,f-.98,.077,.023,.48,0xaeeeff)
  }else if(key==='b_bank'){
   title='晨光铸币所';H=5.6
   B(x,y+1.25,z,W,2.5,D,ivory);roof(x,y+2.5,z,W,D,.72,slate,true)
   for(const a of [-1,1])for(let j=0;j<2;j++)opening(x+a*(.76+j*.47),y+.18,f+.04,.157,1.77)
   belfry(x,y,f-.21,.51,4.44,1.34)
   opening(x,y,f+.37,.325,1.74,true)
   arc(x,y+2.61,f+.41,0,.45,lemon,tau,32)
   arc(x,y+2.61,f+.42,.4,.46,umber,tau,32)
   for(let j=0;j<12;j++)B(x+.336*Math.cos(j*tau/12),y+2.61+.336*Math.sin(j*tau/12),f+.44,.064,.024,.028,umber,j*tau/12)
   for(const t of [-.85,.62])B(x-.112*Math.sin(t),y+2.61+.112*Math.cos(t),f+.46,.041,.29,.031,slate,t)
  }else if(key==='b_odd_tower'){
   H=6.8
   drum(x,y,z,1.21,.86,3.87,0x998194,12)
   for(const h of [.2,2.37,3.87])drum(x,y+h,z,1.26-h*.066,1.32-h*.066,.195,umber,12)
   opening(x,y,f+.04,.42,1.86,true)
   drum(x,y+4,z,1.18,1.21,.76,slate,12)
   for(let j=0;j<12;j++)drum(x+1.23*Math.cos(j*tau/12),y+4,z+1.23*Math.sin(j*tau/12),.064,.064,.79,gold,6)
   needle(x,y+4.76,z,1.4,1.78,0x573b75)
  }else return false
  const board=label(key==='b_temple'?x:door??x,y+(key==='b_healers_academy'?1.46:2.06),f+.49,title)
  board.scale.set(.88,.89,1)
  roofs.push({start,end:boxes.length,x,z,w:key==='b_temple'?4.96:W,f:f+.33,h:H,name,board,arcade:true,cap:illuminate(finish())})
  return true
 }
 function city(){
  // Extend the meadows past the camera bounds and the four corners of the moat.
  B(axis,-1.24,4,112,.34,94,0x758649)
  for(const a of [-1,1]){
   for(let j=0;j<19;j++){
    const x=axis+a*(19+j%3*2),z=23+j*.39
    B(x,-.28,z,6,.45,.43,0x91a653)
    if(j%3===0)B(x,-.035,z,4,.09,.34,0xd6a34c)
   }
  }
  sun(axis,floor(4.68)+.033,4.68,1.89,true)
  B(axis,floor(-9)+1.76,-11.4,7,3.52,2.2,ivory)
  roof(axis,floor(-9)+3.52,-11.4,7,2.2,1.21,red,true)
  opening(axis,floor(-9),-10.24,.84,2.96,true)
  for(const a of [-1,1]){
   belfry(axis+2.72*a,floor(-9),-10.65,.65,4.81,1.44,red)
   for(const i of [2,7,12]) {
    const u=axis+a*i*1.15
    drum(u,floor(-9),-9.3,.58,.58,3.48,sand)
    needle(u,floor(-9)+3.48,-9.3,.72,.84,red)
   }
   for(const [x,z] of [[axis+a*2.62,20],[axis+a*14.5,3],[axis+a*14.5,6]]){
    const y=floor(z)
    drum(x,y,z,.73,.68,2.61,ivory)
    drum(x,y+2.54,z,.76,.76,.16,sand)
    needle(x,y+2.7,z,.88,1.08,red)
    B(x,y+1.61,z+.727,.43,1.24,.067,red)
    sun(x,y+1.84,z+.769,.166)
   }
   B(axis+a*17,floor(4.5)-.13,4.5,4.5,.26,2,ivory)
  }
  const x=18.41,z=14
  B(x,.92,z,2.44,2.24,2.1,ivory);roof(x,2.04,z,2.47,2.14,.97,red,false)
  arc(x-.88,.74,z+1.16,.842,.958,umber,tau,32)
  for(let j=0;j<12;j++)B(x-.88+.451*Math.cos(j*tau/12),.74+.451*Math.sin(j*tau/12),z+1.14,.95,.082,.17,umber,j*tau/12)
  for(let j=0;j<11;j++)B(20.2,.01,9+j*.4,4,.27,.32,j%2?gold:0xcc883b)
 }
 return {city,building}
}
