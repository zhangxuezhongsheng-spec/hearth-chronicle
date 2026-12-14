// Rhineburg's five terraces use the same heights for picking, feet and masonry.
// [first row, run, rise]. Blank masonry between stair lanes is impassable.
const terraces={
 gate:[[12,2,2.25],[17,2,1.88]],
 avenue:[[9,2,2.1],[21,2,1.25]],
 lower:[[7,1,.85],[16,1,.79]],
 noble:[[10,2,1.64],[18,2,-1.04]],
 palace:[[10,2,1.52],[13,2,1.52],[19,2,1.38]]
}
export function rhineFloor(id,z){
 return terraces[id].reduce((y,[row,run,rise])=>y+Math.min(1,Math.max(0,(row+run-.5-z-10)/run))*rise,id==='noble'?1.04:0)
}
export function imperialWorks({id,axis,south,w,B,quad,tri,arc,roof,drum,opening,rose,floor,finish,boxes,roofs,label,lamps,tub}){
 const stone=0xc0aea0,ivory=0xedd7b4,shadow=0x786967,red=0x8d2430,gold=0xf3bb49,iron=0x303a50,slate=0x445672,timber=0x58322a
 function standard(x,y,z,s=1){
  B(x,y,z,.67*s,1.54*s,.049,red)
  tri([x-.335*s,y-.77*s,z],[x+.335*s,y-.77*s,z],[x,y-1.07*s,z],red)
  B(x,y+.79*s,z,.94*s,.067,.082,gold)
  for(const a of [-1,1]){
   B(x+a*.306*s,y,z+.034,.02,1.52*s,.021,gold)
   for(let j=0;j<4;j++)B(x+a*(.104+j*.043)*s,y+(.039+j*.06)*s,z+.049,.052*s,.38*s,.026,gold,-a*.54)
   B(x+a*.066*s,y-.201*s,z+.047,.066*s,.24*s,.026,gold,a*.49)
  }
  B(x,y+.052*s,z+.06,.108*s,.451*s,.05,gold)
  B(x+.04*s,y+.281*s,z+.06,.174*s,.093*s,.05,gold)
 }
 function bastion(x,y,z,r,h,cap=true){
  B(x,y+h/2,z,2*r,h,2*r,stone)
  for(const t of [.19,h-.34,h-.15])B(x,y+t,z,2*r+.132,.126,2*r+.132,t===h-.34?shadow:ivory)
  for(const a of [-1,1]){
   for(let j=-1;j<=1;j++){
    B(x+j*r*.83,y+h+.083,z+a*r,.36*r,.31,.21,ivory)
    B(x+a*r,y+h+.083,z+j*r*.83,.21,.31,.36*r,ivory)
   }
   B(x+a*.81*r,y+h/2,z+r,.086,h-.41,.065,ivory)
   B(x+a*.3*r,y+h-.75,z+r,.087,.45,.05,iron)
  }
  if(cap){
   for(const a of [-1,1]){
    tri([x+a*r,y+h,z+a*r],[x-a*r,y+h,z+a*r],[x,y+h+r*1.79,z],slate)
    tri([x+a*r,y+h,z+a*r],[x+a*r,y+h,z-a*r],[x,y+h+r*1.79,z],iron)
   }
  }
  else{
   B(x,y+h+.59,z,.045,1.51,.045,timber)
   B(x+.32,y+h+1.12,z,.65,.38,.061,red)
  }
  standard(x,y+h-1.96,z+r+.066,Math.min(r,1))
 }
 function parliament(x,y,f,backdrop){
  const base=backdrop?4.4:0
  B(x,y+2.45,f-1.94,5.9,4.9,3.88,stone)
  roof(x,y+4.86,f-1.94,5.93,3.91,1.55,slate,true)
  for(const a of [-1,1]){
   bastion(x+a*2.48,y,f-.59,.59,5.43)
   for(const i of [0,1,2]){
    const u=x+a*(.55+i*.594)
    if(i)opening(u,y+.29,f+.037,.195,3.48)
    B(u,y+2,f+.35,.24,3.96,.28,ivory)
    for(const t of [.16,.37,3.63,3.84])B(u,y+t,f+.35,.395,.15,.42,t===3.63?gold:stone)
   }
   if(backdrop){
    B(x+a*5,y+1.76,f-1.85,4,3.52,2.69,stone)
    roof(x+a*5,y+3.52,f-1.85,4,2.69,1.05,slate,true)
    for(let n=0;n<4;n++)for(let j=0;j<2;j++)opening(x+a*(3.55+n*.92),y+.24+j*1.62,f-.46,.258,1.2)
   }
   B(x+a*1.057,y+4.88,f+.54,2.52,.165,.32,ivory,-a*.552)
   lamps.push([x+a*.68,f+.61,y+1.8])
  }
  opening(x,y,f+.12,.46,2.82,true)
  B(x,y+4,f+.23,4.26,.32,.86,ivory)
  B(x,y+4.21,f+.23,4.39,.088,.89,shadow)
  tri([x-2.12,y+4.21,f+.43],[x+2.12,y+4.21,f+.43],[x,y+5.54,f+.43],ivory)
  rose(x,y+4.74,f+.47,.29)
  if(base){
   B(x,y-base/2,f-2,14,base,4,shadow)
   for(let n=0;n<17;n++){
    const h=base*(17-n)/17
    B(x,y-base+h/2,f+.115+n*.151,3.64,h,.163,n%2?stone:ivory)
    for(const a of [-1,1])B(x+a*1.88,y-base+h/2+.15,f+.115+n*.151,.232,h+.37,.166,stone)
   }
   for(const a of [-1,1])for(let n=0;n<4;n++){
    const u=x+a*(2.6+n*1.26)
    opening(u,y-base+.16,f+.091,.43,3.54,true)
    B(u,y-.22,f+.05,1.26,.21,.27,ivory)
   }
  }
 }
 function building(l,x,y,f,W,D){
  const start=boxes.length,k=l.key,z=f-D/2
  let name,H=6
  if(k==='b_palace_main'){
   for(const a of [-1,1]){
    for(let j=0;j<6;j++){
     const u=x+a*(3.52+j*1.47)
     B(u,y+1.84,f-1,1.48,3.68,2,stone)
     opening(u,y+.16,f+.06,.49,2.85)
     B(u+a*.65,y+1.74,f+.19,.19,3.48,.41,ivory)
     B(u,y+3.36,f+.17,1.5,.16,.54,gold)
     if(j%2)standard(u+a*.65,y+2.46,f+.45,.79)
    }
    roof(x+a*7.25,y+3.68,f-1,8.86,2,1.95,slate,true)
    bastion(x+a*11.89,y,f-.9,1.1,6.24)
   }
   W=26
  }
  if(/^b_palace_(wing_[01]|chancery)/.test(k))return true
  if(/^b_palace_(wing_[23]|guard)/.test(k)){
   bastion(x,y,z,1.21,k.includes('guard')?3.52:5.3)
   roofs.push({start,end:boxes.length,x,z,w:W,f,h:7,name:l.name,arcade:true,cap:finish()})
   return true
  }
  if(k==='b_noble_salon'||k==='b_noble_krause'){
   const salon=k.endsWith('salon')
   name=salon?'伯爵夫人的沙龙':'克劳泽伯爵府'
   B(x,y+2,z,W,4,D,ivory);roof(x,y+4,z,W,D,1.64,slate,true)
   for(const a of [-1,1]){
    const u=x+a*2.62
    if(salon){
     drum(u,y,f-.63,.94,.94,3.85,stone,10)
     drum(u,y+3.85,f-.63,1.04,.12,1.66,slate,10)
     for(let i=0;i<2;i++)opening(u,y+.32+i*1.73,f+.33,.32,1.36)
    }else bastion(u,y,f-.64,.82,4.91)
    for(const t of [.8,1.55])for(let j=0;j<2;j++)opening(x+a*t,y+.31+j*1.81,f+.08,.24,1.38)
    B(x+a*.67,y+1.04,f+.44,.15,2.08,.18,ivory)
   }
   opening(x,y,f+.08,.42,1.94,true)
   B(x,y+2.1,f+.32,1.82,.17,.91,stone)
   for(let j=-5;j<=5;j++)B(x+j*.16,y+2.4,f+.72,.045,.52,.06,iron)
   B(x,y+2.67,f+.72,1.73,.064,.083,gold)
   rose(x,y+3.27,f+.085,.48)
  }else if(k==='b_palace_main'){
   parliament(x,y,f,false);name='帝国议会厅';H=6.6
  }else if(k==='b_avenue_armory'||k==='b_gate_academy'){
   const forge=k==='b_avenue_armory'
   name=forge?'帝国军械院':'骑士学院'
   B(x,y+1.98,z-.69,W,3.96,D-1.38,stone)
   roof(x,y+3.95,z-.69,W,D-1.38,1.14,slate,true)
   for(let n=-2;n<=2;n++)opening(x+n*.712,y+.08,f-1.29,.246,1.98,true)
   for(const a of [-1,1]){
    const u=x+a*(W/2-.63)
    bastion(u,y,f-.7,.65,forge?5.36:4.55,!forge)
    B(u,y+1.46,z,.98,2.92,D,stone)
    if(forge){
     B(x+a*.85,y+4.83,z-.82,.48,2.1,.46,shadow)
     B(x+a*.85,y+5.86,z-.82,.62,.18,.55,iron)
    }
   }
   for(const a of [-1,1]){
    for(let i=0;i<2;i++){
     const u=x+a*(2.03+i*.68)
     opening(u,y+.25,f-1.31,.215,1.55)
     opening(u,y+2.35,f-1.31,.2,1.17)
    }
    B(x+a*1.79,y+1.98,f-1.27,.13,3.96,.23,ivory)
    standard(x+a*1.79,y+3.15,f-1.12,.56)
   }
   B(x,y+2.12,f-1.29,W-1,.14,.19,ivory)
   if(forge)bastion(x,y+3.48,z,.84,2.53,false)
   else for(let j=-1;j<=1;j++)opening(x+j*.84,y+2.43,f-1.28,.176,1.23)
   standard(x,y+3.21,f-1.15,.82)
  }else if(k==='b_avenue_mage_academy'||k==='b_noble_c'||k==='b_avenue_c'){
   const magic=k.includes('mage')
   name=magic?'帝国法师学院':'圣辉大教堂'
   B(x,y+2.22,z,W,4.44,D,ivory)
   roof(x,y+4.41,z,W,D,1.27,magic?0x594775:slate,true)
   for(const a of [-1,1]){
    const u=x+a*(W/2-.6)
    bastion(u,y,f-.48,.585,magic?4.99:5.95)
    opening(x+a*.91,y+.48,f+.071,.182,3.29)
   }
   opening(x,y,f+.073,.46,2.14,true)
   rose(x,y+3.29,f+.09,.636)
   if(magic)for(let j=0;j<3;j++)arc(x,y+6.07,z+j*.048,.53-j*.124,.571-j*.124,gold,Math.PI*2,28)
   H=7
  }else return false
  const board=label(l.door??x,y+2.42,f+.62,name)
  roofs.push({start,end:boxes.length,x,z,w:W,f:f+.36,h:H,name,board,arcade:true,cap:finish()})
  return true
 }
 function quay(){
  const y=floor(-9)
  B(axis,-1.16,3,120,.51,100,0x75844d)
  // Distinct silhouettes and focal points, in local street coordinates.
  if(id==='gate'||id==='noble'){
   const z=-9.48
   for(const a of [-1,1]){
    bastion(axis+a*2.82,y,z,1.12,id==='gate'?6.34:4.43)
    for(let j=0;j<3;j++)opening(axis+a*(4.62+j*1.27),y+.1,z+.62,.47,2.97,true)
   }
   B(axis,y+4.06,z,3.72,1.45,1.94,stone)
   arc(axis,y+2.07,z+1.01,1.52,1.85,[ivory,stone])
   for(let j=-4;j<=4;j++)B(axis+j*.38,y+3.23,z+.8,.065,.86,.1,iron)
   standard(axis,y+4.42,z+1.07,.84)
  }
  if(id==='gate'){
   // Ring of packed sand inset in the drill yard.
   for(let j=0;j<64;j++){
    const t=Math.PI*j/32
    B(11.5+4.12*Math.cos(t),y+.045,-.61+1.93*Math.sin(t),.34,.032,.18,0xb48957)
   }
   for(const x of [8,11,14]){
    B(x,y+.85,0,.14,1.6,.14,timber)
    B(x,y+1.14,0,.85,.14,.12,timber)
    drum(x,y+1.4,0,.21,.19,.34,0xb68147,8)
   }
  }
  if(id==='avenue'){
   parliament(axis,y+4.29,-13.15,true)
   // Connect the grand stair landing across the far end of the north bridge.
   B(axis,y-.25,-11.28,4.05,.5,2.65,ivory)
   // A gold eagle in the paving, readable from the terrace above.
   const level=floor(5)
   for(const a of [-1,1]){
    for(let i=0;i<6;i++){
     const u=axis+a*(.42+i*.35)
     const reach=1.32-.093*i
     const v=4.73-.17*i
     quad([u-.17,level+.031,v],[u+.17,level+.031,v],[u+.155,level+.031,v+reach],[u+a*.13,level+.031,v+reach+.32],0xb28037)
    }
    for(let i=0;i<3;i++)B(axis+a*(.23+i*.21),level+.03,6.39+i*.14,.17,.019,1.1-i*.13,0xaf7330)
   }
   B(axis,level+.03,5,.53,.02,2.02,0xad7834)
   B(axis+.17,level+.03,3.95,.85,.02,.36,0xad7834)
   for(let j=0;j<96;j++){
    const t=j*Math.PI/48
    for(const r of [3.36,3.7])B(axis+r*Math.cos(t),level+.025,5+r*Math.sin(t),.21,.023,.21,j%4?0xa88250:ivory)
   }
  }
  if(id==='palace'||id==='avenue'){
   const royal=id==='palace'
   for(const a of [-1,1])for(const row of royal?[9,12,15,18,21]:[11,15,19]){
    const x=axis+a*(royal?4.56:4.96),z=row-10,h=floor(z)
    B(x,h+.23,z,.49,.46,.49,stone)
    B(x,h+1.84,z,.078,3.68,.078,iron)
    drum(x,h+3.68,z,.128,.01,.39,gold,8)
    standard(x,h+2.56,z+.09,.96)
   }
  }
  if(id==='lower'){
   // Laundry is suspended between the overhanging upper storeys.
   for(const [x,X,z] of [[-10,-6,.21],[6,9,-.92],[-9,-7,8],[-3,1,7.62],[8,10,8.1],[-4,-2,-5.24],[3,6,-5.24]]){
    const Y=floor(z)+2.41
    for(const u of [x,X]){
     B(u,Y-.41,z,.088,1.09,.079,timber)
     B(u,Y,z,.21,.098,.18,0xb7895a)
    }
    for(let j=0;j<24;j++){
     const t=j/24,u=x+(X-x)*t,v=Y-.32*Math.sin(Math.PI*t)
     B(u,v,z,(X-x)/23,.038,.035,timber)
     if(j%4===2)B(u,v-.23,z,(X-x)/7,.46+(j%3)*.07,.042,[ivory,0xb45c4b,0x73969d][j%3])
    }
   }
   const h=floor(1)+2.16
   B(0,h,.22,3.1,.19,1.21,timber)
   for(const a of [-1,1]){
    B(a*1.33,h-.29,.67,.11,.92,.11,timber,-a*.67)
    B(a*1.33,h-.31,.7,.16,.16,.16,gold)
   }
   roof(0,h+1.46,.22,3.14,1.25,.59,0x8b4230,true)
   for(let j=-4;j<=4;j++)B(j*.364,h+.71,.76,.085,1.42,.081,timber)
   B(0,h+.62,.76,3.08,.09,.09,timber)
  }
  for(const a of [-1,1]){
   const u=axis+a*(w/2-1.58)
   for(const v of (id==="lower"?[]:id==="palace"?[-9]:[-9,south]))bastion(u,floor(v),v,.74,v===south?2.86:4.43)
   if(id!=='gate')continue
   bastion(axis+a*3.43,0,south,.735,3.44)
   for(const n of [6,13]){
    const x=axis+a*n
    for(let j=0;j<12;j++)B(x,.04,south+.57+j*.242,1.15,.155,.22,j%2?0x9e633c:0xb67b4e)
    for(const d of [-1,1])for(const v of [1,3.34])drum(x+d*.53,-.42,south+v,.094,.098,.86,timber,8)
   }
   const x=axis+a*9,z=south+2.63
   for(let j=-7;j<=7;j++){
    const width=1.35-.021*j*j
    B(x+j*.292,.041+.005*j*j,z,.299,.48,width,timber)
    B(x+j*.292,.297+.005*j*j,z,.299,.081,width+.08,0xbc8144)
   }
   B(x,1.47,z,.087,2.64,.087,timber)
   for(let j=0;j<9;j++)B(x+.15+j*.118,1.58-j*.073,z+.21*Math.sin(j*.34),.12,1.69-j*.14,.072,j%2?ivory:0xd6b58e)
   for(const d of [-1,1])tub(x+d*.69,z,.69)
  }
 }
 return {building,quay,standard}
}
