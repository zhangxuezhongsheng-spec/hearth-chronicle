// Furniture follows the same tile as its collision or service point.
export function furnishRoom(area,B,label,accent){
 const [town,id]=area.key.split('/')
 const oak=0x91563b,wood=0x492935,brass=0xe1a64d,paper=0xffe2b4,iron=0x3b3941
 const cloth=town==='rivervale'?0x277074:town==='soriel'?0x43548a:0x943332
 const shop=area.cells.find(c=>/^(tavern|smithy|guild|inn|temple|magic|tailor|bank|jeweler|bakery|apothecary|tattoo|carver|informant|butcher|cobbler|shop)$/.test(c.kind))?.kind
 const tap=shop==='tavern',sleep=id.endsWith('_2f')
 const w=area.width,h=area.height,cx=(w-1)/2-16
 const title=area.name.split('・').pop().split('（')[0]
 label(cx,3.88,-9.09,title)
 function bottle(x,y,z,c){
  B(x,y+.12,z,.14,.24,.14,c)
  B(x,y+.278,z,.073,.112,.073,c)
  B(x,y+.34,z,.084,.04,.084,brass)
  B(x,y+.115,z+.072,.098,.09,.02,paper)
 }
 function banner(x,y,z){
  B(x,y,z,.78,1.92,.08,cloth)
  for(const a of [-1,1])B(x+a*.34,y,z+.052,.042,1.88,.025,brass)
  B(x,y+.96,z,.99,.068,.12,brass)
  B(x,y,z+.06,.39,.39,.044,brass,.785)
  B(x,y,z+.09,.25,.25,.035,cloth,.785)
 }
 if(area.key==='rhineburg/palace_council'){
  for(const a of [-1,1]){
   for(const off of [2.8,6.3]){
    const x=cx+a*off
    B(x,2.59,-9.12,.37,5.18,.4,paper)
    for(const h of [.42,1.23,4.46,4.86])B(x,h,-9.1,.59,.14,.59,brass)
   }
   B(cx+a*.85,2.36,-9.09,.35,1.83,.19,cloth)
   for(let j=0;j<6;j++)B(cx+a*(.18+j*.173),2.36+j*.145,-8.87,.163,.95,.13,brass,-a*.51)
  }
  B(cx,2.64,-8.85,.27,1.3,.21,brass)
  B(cx+.096,3.32,-8.85,.439,.194,.21,brass)
 }
 for(let i=1;i<w-1;i+=4)banner(i-16,3.11,-9.29)
 for(let j=1;j<h-1;j++){
  const z=j-10
  for(const a of [-1,1]){
   const x=cx+a*(w/2-.94)
   if(j%3===1&&!(sleep&&a===1)){
    B(x,1.59,z,.23,3.18,.27,wood)
    for(let t=0;t<3;t++)B(x-a*t*.11,3.02+t*.131,z,.33+t*.206,.14,.36,oak)
    B(x-a*.2,2.29,z,.21,.39,.21,0xffbe51)
    for(const y of [2.08,2.49])B(x-a*.2,y,z,.28,.073,.28,iron)
   }
  }
 }
 function tile(c,i,j){
  const x=i-16,z=j-10,k=c.kind
  if(c.dir==='up'||c.dir==='down'){
   const up=c.dir==='up'
   for(let n=0;n<8;n++){
    const y=up?(n+1)*.124:(8-n)*.012
    B(x,y/2,z+.39-n*.117,.93,y,.123,wood)
    B(x,y,z+.39-n*.117,.96,.048,.144,oak)
    B(x,y+.029,z+.39-n*.117,.61,.018,.14,cloth)
    for(const a of [-1,1]){
     if(up&&n%2===0)B(x+a*.44,y+.27,z+.39-n*.117,.061,.57,.062,wood)
     if(up)B(x+a*.44,y+.57,z+.39-n*.117,.079,.138,.14,brass)
    }
   }
   label(x-.37,2.05,z-.32,up?'上楼 · 客房':'下楼 · 大厅').scale.set(.76,.8,1)
  }
  if(j<3&&k==='shelf'&&(tap||shop==='inn'||shop==='apothecary'||shop==='tailor')){
   B(x,1.13,z,.97,2.26,.54,wood)
   for(let n=0;n<4;n++){
    const y=.21+n*.53
    B(x,y,z+.19,1,.08,.62,oak)
    if(shop==='tailor'){
     for(let r=0;r<3;r++)B(x,y+.1+r*.127,z+.32,.8-r*.06,.12,.32,[paper,cloth,brass][r])
    }else for(let a=-1;a<=1;a++){
     if(shop==='inn'){
      B(x+a*.265,y+.34,z+.3,.071,.09,.11,brass)
      B(x+a*.265,y+.238,z+.35,.034,.188,.04,brass)
      B(x+a*.265+.036,y+.16,z+.35,.092,.044,.04,brass)
     }else bottle(x+a*.277,y+.046,z+.34,[0x693827,0x306951,0x853438][(n+a+1)%3])
    }
   }
   return true
  }
  if(k==='board'||k==='chest'){
   if(j<3&&k==='shelf'&&(tap||shop==='inn'||shop==='apothecary'||shop==='tailor')){
   B(x,1.13,z,.97,2.26,.54,wood)
   for(let n=0;n<4;n++){
    const y=.21+n*.53
    B(x,y,z+.19,1,.08,.62,oak)
    if(shop==='tailor'){
     for(let r=0;r<3;r++)B(x,y+.1+r*.127,z+.32,.8-r*.06,.12,.32,[paper,cloth,brass][r])
    }else for(let a=-1;a<=1;a++){
     if(shop==='inn'){
      B(x+a*.265,y+.34,z+.3,.071,.09,.11,brass)
      B(x+a*.265,y+.238,z+.35,.034,.188,.04,brass)
      B(x+a*.265+.036,y+.16,z+.35,.092,.044,.04,brass)
     }else bottle(x+a*.277,y+.046,z+.34,[0x693827,0x306951,0x853438][(n+a+1)%3])
    }
   }
   return true
  }
  if(k==='board'){
    B(x,1.01,z,1.04,1.95,.18,wood)
    B(x,1.23,z+.1,.96,1.18,.04,oak)
    for(let n=0;n<4;n++)B(x+(n%2-.5)*.41,1.21+(n<2?-.25:.25),z+.15,.33,.44,.021,paper,.11*n)
   }else{
    B(x,.33,z,.85,.61,.59,oak)
    for(const a of [-1,1])B(x+a*.29,.34,z,.084,.64,.61,iron)
    B(x,.42,z+.31,.14,.19,.063,brass)
   }
  }
  if(k==='bed'){
   B(x,.47,z-.46,.96,.92,.11,wood)
   B(x,.54,z+.14,.87,.073,.57,cloth)
   B(x,.586,z+.26,.88,.025,.059,brass)
  }
  if(k==='nightstand'){
   B(x,.72,z,.3,.14,.3,brass)
   B(x,.941,z,.19,.36,.19,paper)
   B(x,1.18,z,.078,.15,.081,0xffae28,.18)
  }
  if(k==='wall'&&i&&i<w-1&&j&&j<h-1&&sleep){
   B(x,.68,z,.98,.063,.98,cloth)
   if(j<4&&area.cells[i+(j-1)*w].kind==='wall')B(x,1.34,z,.14,2.7,.13,wood)
  }
  if(k==='water')for(const [dx,dz] of [[1,0],[-1,0],[0,1],[0,-1]]){
   if(area.cells[(j+dz)*w+i+dx]?.kind!=='water')B(x+dx*.455,.102,z+dz*.455,dx?.09:1,.2,dz?.09:1,paper)
  }
  if(k!=='counter'&&k!=='table')return
  if(tap){
   if(k==='table'){
    B(x,.842,z,.39,.043,.34,paper)
    B(x,.889,z,.24,.069,.18,0xd78b37)
    for(const a of [-1,1]){
     B(x,.31,z+a*.378,.46,.12,.24,oak)
     B(x,.142,z+a*.378,.18,.28,.17,wood)
    }
   }else{
    B(x,2.51,z-.23,1,.15,.27,wood)
    B(x,2.32,z-.22,.053,.37,.05,brass)
    B(x,2.094,z-.22,.216,.32,.19,0xffc456)
   }
   bottle(x+.31,.83,z-.09,i%2?0x265340:0x78422f)
   B(x-.31,.948,z+.06,.154,.23,.164,brass)
   B(x-.31,1.07,z+.06,.17,.047,.17,paper)
  }else if(shop==='smithy'){
   B(x,.94,z,.41,.25,.31,iron);B(x,1.13,z,.79,.15,.34,0x73727c)
  }else if(shop==='tailor'||shop==='tattoo'){
   for(let n=0;n<4;n++)B(x, .906+n*.12,z,.75-.067*n,.115,.44,[cloth,paper,accent,0x398b88][n])
  }else if(shop==='jeweler'||shop==='bank'||shop==='magic'||shop==='carver'){
   B(x,.86,z,.84,.074,.51,cloth)
   for(let n=-1;n<=1;n++)B(x+n*.253,.986,z,.153,.172,.165,shop==='bank'?brass:[0x32d2bd,0xf45867,0x9991ea][n+1],.78)
   B(x,.921,z+.26,.868,.071,.04,brass)
  }else if(shop==='temple'){
   B(x,.49,z,.98,.54,.64,oak);B(x,.78,z,.98,.14,.62,cloth)
  }else if(shop==='bakery'||shop==='butcher'||shop==='cobbler'){
   for(const a of [-1,1])for(const n of [0,1])B(x+a*.21,.905,z-.15+n*.3,.34,.138,.21,shop==='bakery'?0xdb8e36:shop==='butcher'?0xb04034:wood,.05*a)
  }else if(shop==='apothecary'||shop==='shop'){
   for(const a of [-1,0,1])bottle(x+a*.27,.83,z,[0x34776d,0x842347,0x5562ab][a+1])
  }else{
   B(x,.872,z,.57,.036,.4,paper,.09)
   B(x+.14,.903,z+.083,.085,.04,.08,cloth)
   if(shop==='inn')B(x-.29,1.04,z-.17,.094,.4,.095,brass)
  }
 }
 return tile
}

