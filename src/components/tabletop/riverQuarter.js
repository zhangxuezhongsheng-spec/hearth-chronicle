import {riverWorkshops} from './riverWorkshops.js'
import {concertStage} from './starlightStage.js'
import * as T from 'three'

// Local ground coordinates follow the same half-cell origin as VillageStreet.
export function bridgeHeight(x,z){
 if(z<9.5||z>12.5||x<6.5||x>21.5)return 0
 return 1.18*Math.sin(Math.PI*(x-6.5)/15)
}
export function buildRiver({area,bank,season=null,scene,boxes,B,house,roofs,label,pick,rand,tub,flowers,wood,oak,ink,brass,cream,stone,teal,blue,red}){
 let stageFloor
 const isWinter=season==='winter',isSpring=season==='spring',isAutumn=season==='autumn'
 const canopies=[],trees=[],lamps=[],signs=[],blocks=new Map(),w=area.width,h=area.height
 const {shed,goods}=riverWorkshops({B,boxes,roofs,label,lamps,wood,oak,cream,ink,stone,brass,teal,red,tub})
 const grass=isWinter?[0xe7f0f8,0xdbe7f3,0xcfdfee,0xf2f7fc]:isAutumn?[0xa39747,0xb09d4c,0x988b43,0xba9b52]:isSpring?[0x84a546,0x91b051,0x9db95c,0x8aa84c]:[0x869740,0x899c49,0x99a44e,0x97a553]
 const paver=isWinter?[0xcfd8e2,0xdde5ee,0xc3cdd8,0xe6edf4]:isAutumn?[0xc8a47c,0xd8bc95,0xc1a180,0xd4b18d]:[0xccac87,0xdec49e,0xc6aa8c,0xdab996]
 const brick=isWinter?[0x8e99a6,0xa4afb9,0x98a2ae,0xb5c0ca]:[0x968677,0xb19b85,0xa79980,0xbda487]
 const alleyCol=isWinter?[0xc5d0dc,0xd3dce6]:[0xc19b6a,0xcdae7b]
 const waterCol=isWinter?0x74b5cc:isSpring?0x2d8789:0x257779
 const willowCols=isWinter?[0xdce8f4,0xc5d8ea,0xf0f6fc,0x9bb2c6]:isAutumn?[0xc89a38,0xd9ad4a,0xb67e30,0x9b6d2c]:isSpring?[0x85a843,0x9dc053,0xb7d466,0x6d8f36]:[0x79883b,0x89963b,0xb3b646,0x5d752e]
 const pickTreeKind=(n)=>{
  const m=Math.abs(n)%6
  if(isWinter)return m%2===0?5:6
  if(isSpring)return m===0||m===3?3:m%3
  if(isAutumn)return m<4?1:0
  return m%3
 }
 function snowman(x,z){
  // 冬日河谷小雪人：兩層像素雪球 + 紅圍巾 + 胡蘿蔔鼻 + 黑石眼
  B(x,.26,z,.54,.52,.54,0xf0f6fc)
  B(x,.66,z,.38,.36,.38,0xf6faff)
  B(x,.5,z,.42,.08,.42,0xc63a2e)
  B(x+.18,.44,z+.19,.1,.18,.08,0xc63a2e,.16)
  B(x,.67,z+.21,.08,.07,.16,0xe87b28)
  for(const a of [-1,1])B(x+a*.09,.73,z+.19,.055,.055,.04,ink)
  B(x,.87,z,.4,.06,.4,ink);B(x,.97,z,.26,.18,.26,ink)
 }
 function winterShrub(x,z,w=1){
  B(x,.17,z,w,.34,.35,oak);B(x,.36,z,w+.06,.09,.39,wood)
  for(let i=0;i<w*8;i++){
   const u=x+(rand()-.5)*w
   B(u,.48,z,.19,.21,.22,pick([0x365b45,0x496d55,0xdce9f4]))
   if(i%2===0)B(u,.59+rand()*.09,z+rand()*.1,.11,.09,.11,i%4===0?0xd43d33:0xf1f7fc)
  }
 }
 const at=(i,j)=>area.cells[j*w+i]
 const wheat=(i,j)=>bank&&((i>42&&j<3)||(i>43&&j>38)||(i<8&&j>38))
 function lantern(x,z,y=0){
  B(x,y+.89,z,.108,1.78,.108,wood)
  B(x,y+.21,z,.28,.42,.28,stone)
  B(x,y+1.87,z,.29,.44,.29,0xffbe53)
  for(const a of [-1,1])for(const b of [-1,1])B(x+a*.145,y+1.87,z+b*.145,.028,.46,.028,ink)
  for(let n=0;n<4;n++)B(x,y+2.1+n*.07,z,.48-n*.115,.078,.48-n*.115,ink)
  B(x,y+1.63,z,.39,.07,.39,brass)
  lamps.push([x,z,1.86+y])
 }
 let stallSeq=0
 function stall(x,z,kind='produce'){
  const start=boxes.length
  const postCol=kind==='fish_dried'?0x5a4636:wood
  for(const a of [-1,1])B(x+a*.92,.99,z-.55,.09,2.04,.09,postCol)
  if(kind==='produce'){
   // 蔬果鮮菜攤：翠綠米白條紋棚頂 + 傾斜果蔬木箱（番茄／胡蘿蔔／青菜）+ 兩側編織菜籃
   for(let j=-5;j<=5;j++){
    const u=x+j*.187,col=j%2?cream:0x3d8a4b
    for(let n=0;n<5;n++)B(u,2.16-.064*n,z-1.15+n*.241,.188,.09,.25,col)
    B(u,1.78,z-.065,.188,.25,.08,col)
    B(u,.38,z-.67,.18,.76,.59,oak)
    for(let n=0;n<3;n++){
     const vegCol=j<-2?0xd94330:j<1?0xe8862b:0x5fa23b
     B(u,.81+rand()*.06,z-.88+.17*n,.14,.16,.148,vegCol,rand()*.45)
    }
   }
   for(const y of [.16,.68])B(x,y,z-.35,2.14,.09,.06,wood)
   // 兩側草編蔬果籃
   for(const s of [-1,1]){
    B(x+s*1.12,.22,z-.46,.34,.42,.34,0xc29356)
    B(x+s*1.12,.45,z-.46,.28,.12,.28,s<0?0x5da038:0xd94330)
   }
  }else if(kind==='fish_dried'){
   // 河鮮乾貨攤：湖藍米白條紋棚頂 + 碎冰銀魚木槽 + 簷下吊掛臘魚乾貨架 + 岸邊活水木桶
   for(let j=-5;j<=5;j++){
    const u=x+j*.187,col=j%2?cream:0x2e6f9e
    for(let n=0;n<5;n++)B(u,2.14-.06*n,z-1.15+n*.241,.188,.09,.25,col)
    B(u,1.79,z-.065,.188,.21,.08,col)
   }
   // 低矮冰鮮木槽 + 碎冰層 + 銀魚／河蝦陳列
   B(x,.34,z-.67,2.04,.68,.64,0x7c5a3c)
   B(x,.69,z-.67,1.92,.09,.52,0xcde6f2)
   for(let j=-4;j<=4;j++){
    const u=x+j*.21
    B(u,.78,z-.75+(j%2)*.14,.16,.08,.26,j%3===0?0xdc6f52:j%2?0xa9c5d9:0x7c9eb5,(j%3-.5)*.28)
   }
   // 簷下橫桿與吊掛風乾河魚／燻肉
   B(x,1.62,z-.38,1.94,.06,.06,wood)
   for(let k=-3;k<=3;k+=2){
    B(x+k*.24,1.38,z-.38,.09,.36,.07,k%4===1?0xa47144:0x8da6b8)
   }
   // 側邊活水木桶
   B(x+1.12,.27,z-.52,.38,.54,.38,0x6e4f35)
   B(x+1.12,.53,z-.52,.32,.05,.32,0x4ea3b8)
   for(const y of [.16,.66])B(x,y,z-.34,2.08,.08,.06,postCol)
  }else{
   // 香草調料攤：赭紅暖金條紋棚頂 + 雙層香料瓶木架 + 垂掛乾香草束 + 粗麻海鹽袋
   for(let j=-5;j<=5;j++){
    const u=x+j*.187,col=j%2?0xdfa444:0xb33223
    for(let n=0;n<5;n++)B(u,2.18-.066*n,z-1.15+n*.241,.188,.09,.25,col)
    B(u,1.77,z-.065,.188,.24,.08,col)
   }
   // 櫃台與階梯式香料罐層架
   B(x,.38,z-.67,2.06,.76,.58,0x855331)
   B(x,.86,z-.84,1.94,.16,.24,0x6e4124)
   const jarCols=[0xf0b83a,0xc83728,0x599d57,0xd48b2d,0xe8d9b5,0xa84b7a]
   for(let j=-4;j<=4;j++){
    const u=x+j*.21
    B(u,.84,z-.55,.11,.17,.11,jarCols[Math.abs(j)%jarCols.length])
    B(u,1.03,z-.84,.12,.19,.12,jarCols[Math.abs(j+2)%jarCols.length])
   }
   // 簷下垂掛乾香草束
   for(const s of [-.68,-.22,.24,.7]){
    B(x+s,1.52,z-.42,.12,.32,.11,0x4d7e39,s*.2)
   }
   // 攤前粗麻香料袋
   for(const s of [-1,1]){
    B(x+s*1.08,.24,z-.46,.32,.46,.28,0xd4ba8b)
    B(x+s*1.08,.48,z-.46,.16,.07,.16,0xb33223)
   }
   for(const y of [.16,.70])B(x,y,z-.36,2.12,.08,.06,wood)
  }
  canopies.push({x,z:z-.68,parts:boxes.splice(start)})
 }
 function jetty(x,z){
  for(let n=-2;n<=2;n++)B(x+n*.2,-.08,z,.19,.16,.995,pick([oak,0xb08255,0x936539]))
  if(x%2)for(const a of [-1,1]){
   B(x,-.54,z+a*.43,.16,1.62,.16,wood)
   B(x,.18,z+a*.43,.19,.065,.19,cream)
  }
 }
 // Leave a continuous open water surface under the masonry and piers.
 if(bank){
  B(14,-1.38,11,66,.16,67,waterCol)
  if(isWinter){
   // 冬季結冰河面上的岸邊浮冰與霜雪冰排
   for(const [ix,iz,iw,id] of [[10.2,3.5,2.4,2.8],[17.8,5.6,2.1,2.2],[12.6,15.4,2.8,2.4],[18.2,13.8,1.9,2.1],[11.5,24.2,2.6,2.8],[16.4,27.5,2.4,2.2],[13.8,-2.4,2.5,2.3],[16.2,-7.2,2.2,2.4]]){
    B(ix,-1.28,iz,iw,.09,id,pick([0xd9eef8,0xc7e3f2,0xedf6fc]))
    B(ix+(rand()-.5)*.4,-1.22,iz+(rand()-.5)*.4,iw*.55,.06,id*.55,0xf2f8fc)
   }
  }
  // Bend the upstream reach behind two overlapping tree lines.
  for(let j=0;j<18;j++){
   const a=11.5+Math.round(4*Math.sin(j*.19)),b=a+8-j*.17
   B((a-21)/2,-.76,-11-j,a+21,1.48,1,grass[0])
   B((b+49)/2,-.76,-11-j,49-b,1.48,1,grass[1])
   if(j%2===0)for(let side of [-1,1])for(let k=0;k<5;k++)
    trees.push([(side<0?a:b)+side*(1.5+k*3.8+rand()),-11-j,3+rand()*5,pickTreeKind(k+j)])
  }
  for(const [x,len] of [[-9,15],[34,19]])B(x,-.76,36,len,1.48,7,grass[0])
  for(let i=0;i<55;i++)if(i<17||i>29)trees.push([i-16,39+rand()*2,4+rand()*3,pickTreeKind(i)])
  // Rolled hay, stubble and the sheep grazing above the mill.
  for(const [x,z] of [[29,-8],[33,-9],[38,-8],[31,30],[36,31],[40,30],[-12,30]]){
   for(let a=0;a<10;a++)for(let b=0;b<9;b++){
    const t=a*Math.PI/5,r=.53-.005*b*b
    const hayCol=isWinter&&b>=6?pick([0xeef5fc,0xdce9f5,0xf4f9fd]):pick([0xf5cb6a,0xd59942,0xe7b34c])
    B(x+r*Math.sin(t),.08+b*.128,z+r*Math.cos(t),.22,.17,.23,hayCol,.07)
   }
   B(x,1.29,z,.065,.46,.065,oak)
  }
  if(isWinter){
   snowman(4.4,9.2)
   snowman(-2.2,6.4)
   snowman(24.8,14.2)
  }
  for(const [x,z] of [[37,-6],[39,-5.6],[41,-6],[34,-5],[36,-4]]){
   for(const a of [-1,1])for(const b of [-1,1])B(x+.21*a,.19,z+.116*b,.073,.38,.073,ink)
   for(let n=-1;n<=1;n++)B(x+n*.21,.47,z,.274,n?.36:.44,n?.36:.41,0xf9ebce)
   B(x-.37,.47,z+.11,.23,.29,.265,wood)
   B(x-.36,.52,z+.25,.048,.048,.025,ink)
   B(x-.31,.64,z+.09,.26,.09,.33,cream)
  }
  B(-20,-.56,11,9,1.1,51,grass[1]);B(48,-.56,11,9,1.1,51,grass[2])
 }else B(-1,-.42,0,46,.8,32,grass[0])
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const c=at(i,j),k=c.kind,x=i-16,z=j-10
  if(c.bldg){
   const group=blocks.get(c.bldg.id)||[]
   group.push({x,z,c});blocks.set(c.bldg.id,group)
  }
  if(k==='water'&&bank&&!(j>=18&&j<=32)){
   for(const a of [-1,1])if(at(i+a,j)?.kind!=='water'){
    for(let n=0;n<12;n++){
     const u=x+a*(.51-rand()*.38),v=z+rand()-.5,s=.14+rand()*.36
     B(u,-1.2+rand()*.22,v,s,s*.93,s,pick(brick),rand()-.5)
     if(n%2===0)B(u,-.89,v,.056,.58,.056,isWinter?0xb8c7d4:isAutumn?0xb09248:0x82a242,rand()*.4-.2)
    }
   }
  }
  if(k==='water'||bank&&(j===0&&i>=28&&i<=35||j===42&&i>=15&&i<=25))continue
  if(k==='bridge'){if(j>22)jetty(x,z);continue}
  const meadow=['grass','tree','fence','wall','bldg'].includes(k)
  B(x,-.77,z,1,1.42,1,meadow?(isWinter?0x8ea0b2:0x75663f):stone)
  for(let t=-1;t<=1;t++){
   for(let a of [-1,1])B(x+a*.25,-.055,z+t/3,.495,.105,.33,pick(meadow?grass:k==='alley'?alleyCol:paver))
  }
  if(bank&&[at(i-1,j),at(i+1,j),at(i,j-1),at(i,j+1)].some(n=>n?.kind==='water')){
   for(let n=0;n<4;n++)for(let a of [-1,1])B(x+.25*a,-1.21+n*.33,z,.498,.315,1.025,pick(brick))
   if(meadow)for(let n=0;n<8;n++)B(x+rand()-.5,.07,z+rand()-.5,.066,.12+rand()*.35,.067,pick(grass),rand()-.5)
  }
  if(wheat(i,j))for(let a=-2;a<=2;a++)for(let b=-1;b<=1;b++){
   const u=x+a*.19,v=z+b*.27,l=isWinter?.14+rand()*.12:isSpring?.24+rand()*.18:.34+rand()*.31
   if(isWinter){
    B(u,l*.5,v,.14,l,.16,pick([0xe8f1f8,0xd8e5f2,0x9d9078]))
   }else if(isSpring){
    B(u,l*.5,v,.052,l,.055,0x6e983e);B(u+.02,l,v,.08,.14,.08,pick([0x96c052,0x82b047]),-.15)
   }else{
    B(u,l*.5,v,.049,l,.055,0xc99439);B(u+.025,l,v,.093,.205,.085,pick([0xffdd74,0xeab34c,0xf2c35a]),-.22)
   }
  }
  if(k==='tree')trees.push([x,z,3+rand()*1.7,pickTreeKind(i+j)])
  if(k==='fence'){
   B(x,.45,z,.13,.9,.13,wood)
   for(const y of [.24,.62])B(x,y,z,1,.1,.089,oak)
  }
  if(k==='grass'&&rand()<.35)for(let n=0;n<5;n++){
   const u=x+rand()-.5,v=z+rand()-.5
   if(isWinter){
    B(u,.05,v,.11,.08,.11,pick([0xeaf3fa,0xd6e4f2]))
   }else{
    B(u,.07,v,.044,.15,.045,isAutumn?0x8a7535:0x58682b,rand()-.5)
    if(n%2)B(u,.161,v,.08,.063,.08,pick(isSpring?[0xffc8dc,0xfff3d4,brass]:[cream,brass,red]))
   }
  }
  if(k==='stall'&&!c.bldg)stall(x,z-.32,['produce','fish_dried','spice_herb'][stallSeq++%3])
  if(k==='cart'||k==='crate'||k==='chest'){
   B(x,.34,z,.82,.58,.62,oak)
   for(const a of [-1,1])B(x+a*.27,.34,z,.064,.62,.66,k==='chest'?brass:wood)
   B(x,.55,z+.33,.14,.13,.04,brass)
   if(k==='cart')for(const a of [-1,1])tub(x+a*.24,z,.92)
  }
  if(k==='board'){
   for(const a of [-1,1])B(x+a*.49,.75,z,.099,1.5,.14,wood)
   B(x,1,z,1.23,.87,.15,oak);B(x,1.51,z,1.39,.17,.42,wood)
   for(let a=-1;a<=1;a++)B(x+a*.32,1,z+.1,.27,.46,.024,cream,a*.16)
  }
  if(k==='fountain'){
   for(let n=0;n<12;n++)B(x+.49*Math.sin(n*Math.PI/6),.22,z+.49*Math.cos(n*Math.PI/6),.28,.44,.28,stone)
   B(x,.34,z,.8,.04,.8,teal);B(x,.66,z,.16,1.3,.16,brass)
  }
  if(k==='link'&&!c.doorKind){
   const post=x-.67
   B(post,1,z,.115,2,.115,wood)
   label(post,1.77,z+.1,bank?'议事区 ↑':'河岸区 ↓')
  }
  if(k==='gate'){
   // 在西門（最左）與東門（最右）各築一座石基木樑鎮門牌坊與暖燈路牌
   const isEast=i>w/2
   const gx=isEast?x+.55:x-.55
   for(const dz of [-1.25,1.25]){
    B(gx,.32,z+dz,.52,.64,.52,stone)
    B(gx,1.65,z+dz,.24,2.2,.24,wood)
    B(gx,2.78,z+dz,.34,.18,.34,oak)
    lamps.push([gx+(isEast?-.22:.22),2.15,z+dz])
    B(gx+(isEast?-.22:.22),2.15,z+dz,.2,.26,.2,0xffd67a)
   }
   B(gx,2.62,z,.28,.24,2.85,wood)
   B(gx,2.92,z,.46,.22,3.15,0x9b452c)
   const signX=isEast?x+.15:x+1.35
   const signZ=isEast?z+1.25:z-1.2
   B(signX,1,signZ,.115,2,.115,wood)
   label(signX,1.77,signZ+.1,isEast?'东门 · 驿道':'西门 · 驿道')
  }
 }
 for(let i=-1;i<=w;i+=2){
  if(!bank||i<27||i>36)trees.push([i-16,-10-rand()*2,4+rand()*3,pickTreeKind(i)])
 }
 for(let j=0;j<h;j+=2)for(const x of [-17,w-15]){
  // 西門與東門通道處留出豁口，讓驛道向鎮外敞開
  if(bank&&((x===-17&&j>=19&&j<=23)||(x===w-15&&j>=20&&j<=24)))continue
  trees.push([x,j-10,4+rand()*2,pickTreeKind(j)])
 }
 // Market plots share a party wall. The upper floors project over a continuous shop arcade.
 function arcade(x,z,name,kind){
  const start=boxes.length,f=z+1.49,idx=(x+16)%5,h=[4.05,4.46,4.26,3.9,4.58][idx]
  const plaster=[0xf3dbaf,0xeac597,0xffe3b4,0xe6b481,0xf6d69e][idx]
  const trim=0x543224,cloth=[0xa32f25,0xcf7329,0xb8452a,0xb84a26,0x9c3024][idx]
  const tiles=[0x93402a,0xc05b36,0xba5029,0x9d422f,0xb34c2b]
  const open=['shop','butcher','cloth','grain','fruit','store'].includes(kind)
  if(open){
   B(x,1.1,z-1.39,3,2.2,.16,wood)
   for(const y of [.54,1.17,1.77])B(x,y,z-.98,2.82,.1,.64,oak)
   for(let j=-4;j<=4;j++)for(let i=0;i<2;i++)
    B(x+j*.286,.78+i*.64,z-.84,.23,.31,.34,[oak,cream,teal,red][(j+4+i)%4])
   goods(x,z+.07,kind)
  }else B(x,h/2,z,3,h,2.98,plaster)
  B(x,h*.5+1.1,z+.14,3,h-2.2,3.27,plaster)
  for(const side of [-1,1]){
   for(const y of [.32,2.22,h-.1])B(x+side*1.47,y,z,.11,.15,3.41,trim)
   for(let i=-1;i<2;i++)B(x+side*1.477,h*.5,z+i*1.27,.084,h,.124,wood)
   B(x+side*1.42,1.11,f+.03,.155,2.22,.18,trim)
   B(x+side*1.42,.26,f+.03,.25,.52,.26,stone)
   B(x+side*1.415,(h+2.2)/2,f+.32,.158,h-2.2,.14,trim)
   B(x+side*1.19,2.61,f+.32,.092,.98,.13,0x693922,-side*.52)
   const u=x+side*.73,v=(h+2.17)*.5
   B(u,v,f+.34,.81,1.14,.105,trim)
   for(const a of [-1,1]){
    for(const b of [-1,0,1])B(u+a*.152,v+b*.287,f+.405,.256,.24,.048,0xffbf62)
    B(u+a*.491,v,f+.37,.157,.97,.069,idx===1?teal:oak)
   }
   B(u,v-.61,f+.42,1.02,.111,.23,wood)
   for(let j=-3;j<=3;j++){
    B(u+j*.108,v-.51,f+.49,.127,.155,.19,pick(isWinter?[0x385e46,0xdde9f5]:isAutumn?[0x9d5c2b,0xc27b30]:[0x4a702d,0x759431]))
    B(u+j*.108,v-.44+rand()*.1,f+.59,.087,.082,.081,pick(isWinter?[0xf2f7fc,0xd43d33,0xe3eef8]:isSpring?[0xffc8dc,cream,brass]:[cream,red,brass]))
   }
   if(!open)B(x+side*1.05,1.02,f+.046,.55,.84,.09,trim)
   if(!open)for(let a of [-1,1])B(x+side*1.05+a*.111,1.02,f+.109,.172,.681,.067,0xffb648)
  }
  for(const y of [2.22,h-.086])B(x,y,f+.326,3,.166,.21,trim)
  B(x,(h+2.2)*.5,f+.316,.124,h-2.2,.13,trim)
  if(!open){
   B(x,.77,f+.04,.99,1.54,.16,trim)
   for(let j=-2;j<=2;j++)B(x+j*.153,.69,f+.14,.144,1.38,.08,oak)
   B(x+.251,.71,f+.209,.083,.079,.071,brass)
   for(let n=0;n<10;n++){
    const t=n*Math.PI/9
    B(x+.51*Math.cos(t),1.36+.44*Math.sin(t),f+.14,.167,.16,.18,stone,t)
   }
  }
  if(kind==='tavern'||kind==='tailor'){
   B(x,2.49,f+.58,2.77,.115,.64,wood)
   for(let i=-7;i<=7;i++)B(x+i*.18,2.72,f+.876,.061,.49,.064,oak)
   B(x,2.99,f+.876,2.74,.078,.089,trim)
   for(const a of [-1,1])B(x+a*1.32,2.74,f+.876,.119,.61,.126,wood)
  }else if(kind==='shop'||kind==='butcher'){
   B(x,3.06,f+.51,.58,1.23,.067,teal)
   for(const a of [-1,1])B(x+a*.263,3.06,f+.55,.041,1.2,.045,brass)
   B(x,3.11,f+.58,.29,.29,.057,brass,.785)
   B(x,3.11,f+.625,.123,.123,.035,cream,.785)
  }
  // Individual courses of pantiles over a filled gable, carved bargeboards and a loft hatch.
  for(let n=0;n<15;n++)B(x,h+n*.082,z+.08,3-n*.19,.086,3.36,plaster)
  for(let a of [-1,1]){
   B(x+a*.73,h+.58,f+.36,.142,2.05,.172,trim,a*.88)
   B(x+a*.32,h+.31,f+.36,.091,.71,.1,wood)
   for(let n=0;n<9;n++)for(let m=0;m<14;m++){
    const u=(n+.5)/6
    B(x+a*u,h+1.33-.8*u,z-1.59+m*.272,.242,.108,.266,pick(tiles),-a*.675)
   }
  }
  B(x,h+1.35,z+.14,.18,.174,3.85,0xd77745)
  B(x,h+.38,f+.38,.42,.59,.078,trim)
  B(x,h+.37,f+.427,.25,.43,.038,oak)
  if(idx%2===0){
   B(x+.81,h+.86,z-.76,.44,1.82,.47,stone)
   B(x+.81,h+1.78,z-.76,.59,.17,.61,cream)
  }
  for(let j=-7;j<=7;j++){
   const col=j%2?(kind==="shop"||kind==="butcher"?0xda862e:cloth):0xffe7b3
   for(let n=0;n<6;n++)B(x+j*.2,2.31-n*(open?.027:.066),f+.38+n*(open?.089:.198),.2,.062,open?.1:.21,col)
   B(x+j*.2,open?2.11:1.89,f+(open?.86:1.42),.198,open?.13:.193,.072,col)
  }
  for(const a of [-1,1]){
   B(x+a*1.4,1.61,f+.18,.14,.26,.145,0xffcf59)
   B(x+a*1.4,1.78,f+.18,.23,.07,.24,trim)
  }
  const board=label(x,open?2.65:1.61,open?f+.679:f+1.474,name)
  board.scale.setScalar(.84)
  if(kind==='stall'){
   board.visible=false
   for(let j=-5;j<=5;j++){
    B(x+j*.205,.31,f+.14,.19,.62,.4,oak)
    B(x+j*.205,.71,f+.16,.163,.193,.22,pick([red,brass,0x769540]),rand()*.5)
   }
  }
  roofs.push({start,end:boxes.length,x,z,w:3,h,f:open?z+.55:f,name,board,arcade:true})
 }

 // Every doorway and facade derives from the same building cells as NPC navigation.
 for(const cells of blocks.values()){
  const door=cells.find(p=>p.c.bldg.part==='door')
  const x=(Math.min(...cells.map(p=>p.x))+Math.max(...cells.map(p=>p.x)))/2
  const z=Math.min(...cells.map(p=>p.z))+1
  const width=cells.filter(p=>p.z===z).length-.32
  const id=cells[0].c.bldg.id
  if(id==='b_bank_idol_stage'){
   stageFloor=concertStage({x,z,boxes,B,roofs,label,lamps,signs})
   continue
  }
  const k=door?.c.doorKind||door?.c.kind
  const cap={guild:'guild',smithy:'forge',tavern:'tavern',shop:'grocer',tailor:'tailor',inn:'inn',temple:'chapel',informant:'courier',brothel:'rose',bakery:'inn',bank:'jewel',apothecary:'arcane',stable:'courier',butcher:'grocer'}[k]||pick(['courier','inn','tailor','grocer'])
  const name=cells[0].c.bldg.name
  if(k==='smithy'||k==='stable'||k==='apothecary'){
   shed(x,z,name,k)
   continue
  }
  if(bank&&x>=23&&z>=2&&z<=9&&width<3&&door){
   const trade={b_bank_2:'store',b_bank_4:'grain',b_bank_6:'cloth',b_bank_8:'fruit',b_bank_10:'store'}
   arcade(x,z,name,trade[id]||k)
   continue
  }
  house(x,z,width,k==='guild'?4.49:k==='temple'?4.15:door?3.28:2.66+rand()*.53,pick([teal,red,blue]),name)
  const o=roofs.at(-1);o.capKey=cap;o.board.visible=!!door
  if(id.includes('_house_')){
   o.capKey=['courier','inn','grocer','tailor'][Number(id.slice(-1))]
   if(id.endsWith('_2'))for(const a of [-1,1])(isWinter?winterShrub:flowers)(x+a*.89,z+1.45,.71)
  }
  if(k==='guild'){
   for(let q=-1;q<=1;q++){
    const u=x+q*.69
    B(u,3.18,z+1.49,.58,1.15,.16,wood)
    for(let a of [-1,1])B(u+.108*a,3.18,z+1.589,.162,.94,.05,0xfbb958)
    for(let a of [-1,0,1])B(u,3.19+a*.28,z+1.64,.46,.047,.046,wood)
    for(let n=0;n<11;n++){
     let t=n*Math.PI/10
     B(u+.334*Math.cos(t),3.73+.35*Math.sin(t),z+1.62,.138,.101,.14,cream,t)
    }
   }
   for(let a of [-1,1]){
    B(x+1.26*a,2.48,z+1.54,.23,4.9,.24,cream)
    for(let n=0;n<5;n++)B(x+1.26*a,.18+n*1.11,z+1.56,.33,.15,.32,stone)
   }
   for(const a of [-1,1]){
    const u=x+a*2.66
    B(u,1.76,z+1.69,.68,2.37,.083,0x224c84)
    for(const d of [-1,1])B(u+d*.32,1.76,z+1.75,.04,2.36,.033,brass)
    B(u,2,z+1.77,.36,.36,.04,brass,.785)
    B(u,3,z+1.71,.95,.086,.095,brass)
   }
   for(let n=0;n<3;n++)B(x,.04+n*.055,z+2.08-n*.21,3.5-.25*n,.079,.45,cream)
   o.end=boxes.length
  }
 }

 let wheel
 if(bank){
  // Three semicircular openings, with individually laid stone voussoirs.
  for(const cx of [9,14,19]){
   for(let j=0;j<40;j++){
    const dx=(j-19.5)*.125,x=cx+dx,y=bridgeHeight(x,11)
    const bottom=-1.36+Math.sqrt(Math.max(0,4.04-dx*dx))*(cx===14?1:.77)
    const top=Math.max(bottom+.06,y-.12)
    B(x,(top+bottom)/2,11,.128,top-bottom,2.82,pick(brick))
    B(x,y-.09,11,.132,.169,2.88,pick(paver))
    if(j%4===0)for(const a of [-1,1]){
     const u=x+.187,v=bridgeHeight(u,11)
     B(u,v+.073,11+1.41*a,.505,.39,.24,stone)
     B(u,v+.31,11+1.41*a,.502,.098,.31,cream)
    }
   }
   for(let n=0;n<23;n++){
    const t=(n+.5)*Math.PI/23
    for(const a of [-1,1])B(cx+2.07*Math.cos(t),-1.36+(cx===14?2.04:1.58)*Math.sin(t),11+a*1.432,.31,.27,.12,pick(paver),t)
   }
  }
  for(const x of [6.58,11.5,16.5,21.42])for(const z of [9.58,12.42]){
   const y=bridgeHeight(x,z)
   B(x,(y-1)/2,z,.65,y+1.88,.56,stone);B(x,y+.45,z,.75,.14,.69,cream)
   if(z<11)lantern(x,z,y+.47)
  }
  // The willow fringe breaks up the straight quay without blocking the landing.
  for(const [x,z] of [[9.9,-4],[9,3],[22.5,2],[5.35,17],[5.18,23.1],[-4.6,30.3]]){
   trees.push([x,z,4.82,isWinter?5:isSpring?3:isAutumn?1:0])
   for(let n=0;n<35;n++){
    const a=n*.85,u=x+Math.cos(a)*1.24,v=z+Math.sin(a)*.79,len=.56+rand()*1.93
    for(let j=0;j<6;j++)B(u+j*.037,3.49-len*j/6,v,.085,len/5,.103,pick(willowCols),.11)
   }
  }
  // Pier crane, rigging, low clinker hulls, filled sacks.
  B(18,1.25,17,.18,2.59,.18,wood);B(17.25,2.09,17,2.26,.15,.15,oak,-.47)
  B(16.26,1.68,17,.033,1.86,.033,ink);B(16.26,.7,17,.26,.21,.21,brass)
  for(const [x,z] of [[18,19.62],[15,21],[20.1,7.7]]){
   for(let j=-9;j<=9;j++){
    const d=1.12-.01*j*j
    B(x+j*.21,-1.16,z,.216,.29,d,wood)
    for(const a of [-1,1])B(x+j*.21,-.95+.002*j*j,z+a*d*.5,.215,.33,.096,oak)
   }
   for(let j=-2;j<=2;j++)B(x+j*.47,-.81,z,.43,.49,.56,pick([cream,0xcd9e60]),rand()*.25)
   B(x-.33,.02,z,.066,2.2,.066,wood)
   B(x-.33,.91,z,.77,.1,.1,oak)
  }
  wheel=new T.Group()
  const timber=new T.BoxGeometry(),rim=new T.MeshLambertMaterial({color:0x683725}),paddle=new T.MeshLambertMaterial({color:0xbf8045})
  function spar(a,r,l,b,d,m,z=0){
   const o=new T.Mesh(timber,m);o.position.set(Math.cos(a)*r,Math.sin(a)*r,z)
   o.scale.set(l,b,d);o.rotation.z=a;o.castShadow=true;wheel.add(o)
  }
  for(let j=0;j<32;j++){
   const a=j*Math.PI/16
   for(const z of [-.32,.32])spar(a,1.25,.126,.259,.097,rim,z)
   if(j%2===0){spar(a,1.34,.27,.091,.86,paddle);spar(a,.622,1.23,.081,.12,rim)}
  }
  spar(0,0,.28,.28,1.24,paddle)
  wheel.position.set(19.37,.31,-4.16);scene.add(wheel)
  B(20.22,.29,-4.16,1.54,.16,.17,wood)
  for(const [x,z] of [[-5,8],[5,8],[23,9],[22,17],[16,22],[3,4],[34,5],[-4,18],[31,19]])lantern(x+.42,z+.4)
  for(const [x,z] of [[-2,5],[3,5],[23,18],[32,24]])(isWinter?winterShrub:flowers)(x,z,1.24)
  for(const [x,z] of [[26,17],[24,16],[22,19],[17,22],[4,7],[39,11]])tub(x,z,.76)
  for(const [x,z,title] of [[0,3,'中立会馆'],[14,11,'河谷石桥'],[31,11,'谷仓市集'],[21,-6,'水磨坊'],[19,18,'河运码头']]){
   const tag=label(x,7,z,title)
   tag.rotation.x=-1.29;tag.scale.setScalar(2.63);signs.push(tag)
  }
 }else for(const x of [-5,3])lantern(x,1)
 return {trees,lamps,canopies,stageFloor,tick(t,overview,hero,dt){
  for(const o of canopies){
   const dz=o.z-hero.z
   const fade=!overview&&dz>.28&&dz<7.5&&Math.abs(hero.x-o.x)<1.83
   const m=o.mesh.material
   m.opacity=T.MathUtils.damp(m.opacity,fade?.025:1,15,dt)
   const transparent=m.opacity<.991
   if(m.transparent!==transparent){m.transparent=transparent;m.depthWrite=!transparent;m.needsUpdate=true}
  }
  if(wheel)wheel.rotation.z=-t*(isWinter?.14:.38)
  for(const s of signs)s.visible=overview
 }}
}

