// Structural bays, glazing and floor inlays. All dimensions are in grid units.
const styles={
 grove:['silvermoon','mosswhisper','qingqiu','rotmarsh'],
 foundry:['ironforge','moltenhold','windhammer','greyrock'],
 port:['tidehaven','rivervale','coral_bay','coast_ferry','ashport','canglue','albena'],
 court:['longan','pingjiang','quanzhou','bloodplume','novice_village'],
 vault:['shadow_vale','silent_tomb','rhineburg','dawnlight','soriel'],
 caravan:['sandcastle','sunscorch','stilltide_oasis'],
 lodge:['snowridge','bone_hills','windspeak','yinghe','jinzhang']
}
// masonry, frame, trim, textile, glazing, flooring
const palette={
 grove:[0x8aa594,0x30494a,0xf3dfa0,0x19605c,0x8ae9cd,[0x756054,0x856a55,0x856953]],
 foundry:[0x68717a,0x2a2933,0xd78a49,0x953d21,0xff983e,[0x54525a,0x665f60,0x605f61]],
 port:[0xada68e,0x493339,0xd9ab67,0x23616e,0x83c8d1,[0x895942,0x795340,0x95654c]],
 court:[0xe1c9a3,0x662b29,0xd6a756,0x983735,0xffdea0,[0x655054,0x715857,0x795c59]],
 vault:[0xb8b1a3,0x483e48,0xe4b45c,0x713042,0x78a2cf,[0x8c8182,0x978e85,0xa59a8c]],
 caravan:[0xd59868,0x66352e,0xf1c16e,0x197879,0x8adad5,[0xad7453,0xb4805e,0xc68f65]],
 lodge:[0x986549,0x452f31,0xe7b779,0x803838,0xe9bd82,[0x714532,0x84533b,0x845841]]
}
export function roomArchitecture(area,B,pick){
 const [city,id]=area.key.split('/')
 const family=Object.keys(styles).find(k=>styles[k].includes(city))
 if(!family)return
 const [stone,frame,gold,dye,glass,boards]=palette[family]
 const index=styles[family].indexOf(city)
 const thread=([0x5b538d,0x397251,0xb94657,0x32716c,0x43568a,0x395987,0x74445e])[index]
 const cloth=({silvermoon:0x316a83,rivervale:0x277074,dawnlight:0xaf422b,soriel:0x43548a,rhineburg:0x902f40,longan:0xa52b29})[city]||dye
 const district=id.split('_')[0]
 const variant=[...district].reduce((n,v)=>n+v.charCodeAt(0),index)%3
 const lamps=[]
 const service=area.cells.findIndex(c=>['magic','inn','guild','tavern','jeweler','tailor','temple','shop','smithy','informant'].includes(c.kind))
 const focus=service<0?-1:service%area.width
 function centerpiece(x,role){
  const y=2.75
  function piece(u,v,w,h,color,a=0,depth=0){
   B(x+u,y+v,-9.12+depth,w,h,.085,color,a)
  }
  function rim(radius,color,n=24){
   for(let j=0;j<n;j++){
    const a=j*Math.PI*2/n
    piece(radius*Math.cos(a),radius*Math.sin(a),.06,2*radius*Math.tan(Math.PI/n)+.01,color,a,.06)
   }
  }
  piece(0,0,1.7,1.8,frame)
  piece(0,0,1.54,1.64,cloth,0,.025)
  for(const a of [-1,1])piece(a*.77,0,.038,1.65,gold,0,.06)
  if(role==='guild'||role==='informant'){
   piece(0,0,1.54,1.33,0x925036,0,.071)
   for(let n=0;n<6;n++){
    const u=n%3*.45-.45,v=n<3?.285:-.285
    piece(u,v,.36,.47,n%2?0xf4d29a:0xd7ae75,.07*(n-3),.12)
    for(let j=0;j<3;j++)piece(u,v+j*.07,.19-.02*j,.02,frame,0,.17)
    piece(u+.07,v-.13,.08,.08,0x9a3023,.78,.17)
   }
  }else if(role==='tavern'){
   rim(.7,gold)
   for(let j=-3;j<=3;j++)piece(j*.106,-.08,.099,.75,j%2?0xac5524:0xce7935,0,.09)
   for(const a of [-1,1])piece(0,-.08+a*.244,.83,.061,gold,0,.16)
   for(let j=-2;j<=2;j++)piece(j*.15,.34,.19,.2+(j%2)*.09,0xffe2ac,.785,.17)
   piece(.5,0,.073,.45,gold,0,.14)
   for(const a of [-1,1])piece(.44,a*.2,.18,.07,gold,0,.14)
  }else if(role==='inn'){
   for(let j=-2;j<=2;j++){
    piece(j*.28,.12,.034,.51,gold,0,.09)
    piece(j*.28,.41,.14,.14,gold,.785,.09)
    piece(j*.28+.04,-.13,.11,.06,gold,0,.09)
    piece(j*.28,-.43,.19,.17,0xedd7b4,0,.09)
   }
  }else{
   rim(.68,gold)
   rim(.48,thread,12)
   const rays=role==='magic'?5:role==='temple'?12:8
   for(let j=0;j<rays;j++){
    const a=j*2*Math.PI/rays+Math.PI/2
    piece(.49*Math.cos(a),.49*Math.sin(a),.24,.081,gold,a,.13)
    piece(.68*Math.cos(a),.68*Math.sin(a),.095,.095,glass,a+.785,.14)
   }
   piece(0,0,.43,.43,gold,.785,.12)
   piece(0,0,.34,.34,glass,.785,.19)
   piece(-.04,.09,.1,.08,0xfffada,.78,.24)
  }
 }
 const stoneFloor=['vault','foundry','caravan'].includes(family)
 function floor(x,z,i,j){
  if(stoneFloor){
   for(const s of [-1,1])B(x+s*.25,-.073,z,.493,.14,.99,pick(boards))
   if(i%2===j%2)B(x,.002,z,.125,.012,.125,frame)
   for(const s of [-1,1])B(x+s*.48,.001,z,.027,.009,.98,stone)
  }else{
   for(let n=-2;n<=2;n++){
    const y=z+n*.2
    B(x,-.07,y,.997,.13,.194,pick(boards))
    if((i+n+j)%3===0)for(const a of [-1,1])B(x+a*.43,-.002,y,.024,.008,.024,frame)
   }
  }
 }
 function bay(x,i){
  if(i===focus){centerpiece(x,area.cells[service].kind);return}
  const z=-9.37
  const bar=(u,y,w,h,color=frame,a=0,d=.12)=>B(x+u,y,z+d*.5,w,h,d,color,a)
  function ring(y,r,n,color,w=.045,start=0,end=Math.PI*2){
   const step=(end-start)/n
   for(let j=0;j<n;j++){
    const a=start+step*(j+.5)
    bar(r*Math.cos(a),y+r*Math.sin(a),2*r*Math.tan(step/2)+.009,w,color,a+Math.PI/2,.205)
   }
  }
  bar(0,4.55,1,.23);bar(0,4.39,1,.045,gold)
  if(!i||i===area.width-1||i%2===0){
   bar(0,2.35,.22,4.7)
   for(const y of [.4,1.1,3.81,4.2])bar(0,y,.32,.095,gold,0,.19)
   for(const s of [-1,1]){
    if(family==='court'){
     for(let n=0;n<3;n++)bar(s*(.12+.09*n),3.84+n*.18,.21+n*.13,.13,n===1?gold:frame,0,.22)
    }else{
     bar(.35*s,4,.92,.13,frame,s*.88)
     if(family==='grove')for(let n=0;n<5;n++)bar(s*(.13+n*.11),3.38+n*.14,.24,.096,n%2?0x548768:0x94bb79,s*(n%2?.19:1.3),.26)
    }
   }
   return
  }
  const round=family==='port'||family==='court'&&(city==='pingjiang'||variant===2&&i%4===1)
  if(round){
   for(let j=-12;j<=12;j++)bar(0,2.94+j*.05,Math.sqrt(169-j*j)*.1,.053,glass,0,.06)
   ring(2.94,.66,28,frame,.127);ring(2.94,.58,24,gold)
   if(family==='port'){
    for(let j=0;j<8;j++)bar(.66*Math.cos(j*.7854),2.94+.66*Math.sin(j*.7854),.065,.065,gold,.785,.24)
    for(const a of [0,Math.PI/2])bar(0,2.94,1.15,.038,frame,a)
    for(let j=0;j<3;j++)bar(0,2.6+j*.1,.86+j*.09,.047,cloth)
   }else for(const s of [-1,1])for(const a of [-1,1])bar(s*.245,2.94+a*.245,.69,.04,frame,a*s*.785)
  }else{
   bar(0,2.82,1.09,1.56);bar(0,2.84,.94,1.41,glass,0,.146)
   const line=(u,y,w,h,a=0,color=frame)=>bar(u,y,w,h,color,a,.18)
   if(family==='grove'||family==='vault'||family==='caravan'){
    for(let j=0;j<10;j++)bar(0,3.56+j*.045,.95-j*.094,.047,glass,0,.14)
    for(const s of [-1,1]){
     line(.25*s,3.78,.74,.069,-s*.75)
     line(.185*s,2.83,.045,1.4)
     if(family==='grove'){
      for(let j=0;j<3;j++)line(s*.21,2.42+.315*j,.55,.054,s*.73,gold)
     }else for(let j=0;j<3;j++)line(.32*s,2.34+.43*j,.29,.31,.785,j%2?cloth:thread)
    }
    ring(3.42,.25,16,gold)
    for(let j=0;j<4+index;j++)line(0,3.42,.48,.025,j*Math.PI/(4+index))
   }else if(family==='court'){
    for(let n=-2;n<=2;n++)line(n*.19,2.83,.032,1.44)
    for(const y of [2.23,2.38,3.27,3.42])line(0,y,.96,.038)
    line(0,2.83,.38,.38,.785,cloth);bar(0,2.83,.17,.17,gold,.785,.22)
   }else if(family==='foundry'){
    for(let n=0;n<7;n++)line(0,2.19+n*.21,.97,.078)
    for(const s of [-1,1])line(s*.33,2.84,.083,1.55,0,gold)
   }else{
    for(const a of [-1,1])line(0,2.83,1.63,.075,a*1.02)
    line(0,2.83,.06,1.45)
   }
  }
  bar(0,2.01,1.24,.13,frame,0,.29)
  if((i+2*variant)%4===1)lamps.push([x,2.8,-9,1.8])
 }
 function rug(x,z,i,j){
  B(x,.01,z,1,.025,1,cloth)
  const carpet=(u,v)=>['carpet','link'].includes(area.cells[v*area.width+u]?.kind)
  for(const a of [-1,1]){
   if(!carpet(i+a,j))for(const offset of [.39,.46])B(x+a*offset,.027,z,.025,.009,1,gold)
   if(!carpet(i,j+a))for(const offset of [.39,.46])B(x,.027,z+a*offset,1,.009,.025,gold)
  }
  if((i+j+variant)%2)return
  const n=family==='court'?4:family==='grove'?3:6
  for(let a=0;a<n;a++){
   const angle=a*Math.PI*2/n
   B(x+.16*Math.cos(angle),.028,z+.16*Math.sin(angle),.053,.01,.053,gold)
  }
  B(x,.028,z,.15,.009,.15,thread)
  B(x,.034,z,.072,.006,.072,gold)
 }
 return {floor,bay,rug,cloth,glass,lamps,stone:[stone,stone-0x090807,stone+0x070708]}
}
