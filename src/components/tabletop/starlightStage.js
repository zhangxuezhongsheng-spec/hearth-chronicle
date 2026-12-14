const wine=0x861b3d,claret=0x541731,rose=0xbf3854,navy=0x182343,indigo=0x293566,oak=0x9d5533,walnut=0x472634,gold=0xd7953f,light=0xffc660,ivory=0xffe4b1
const pi=Math.PI
function star(B,x,y,z,r,c){
 for(let i=0;i<8;i++){
  const a=i*pi/4,s=r*(i%2?.56:1)
  B(x+Math.sin(a)*s*.45,y+Math.cos(a)*s*.45,z,r*.17,s,.045,c,-a)
 }
 B(x,y,z+.023,r*.69,r*.69,.05,ivory,pi/4)
}
function ring(B,x,y,z,r,c){
 for(let n=0;n<32;n++){
  const a=n*pi/16
  B(x+Math.cos(a)*r,y+Math.sin(a)*r,z,.05,.206*r,.055,c,a)
 }
}
export function concertStage({x,z,boxes,B,roofs,label,lamps,signs}){
 const start=boxes.length
 const X=x-.61
 // One tread definition serves both avatar grounding and the two visible flights.
 const steps=[]
 function flight(u,width,taper){
  for(let j=0;j<3;j++){
   const dx=u+X,dz=z+1.87-j*.176,w=width-j*taper,y=.084+j*.155
   B(dx,y,dz,w,.16,.18,oak)
   steps.push({x:dx,z:dz,half:w*.5,top:y+.08})
  }
 }
 function b(u,y,v,w,h,d,c,r){B(X+u,y,z+v,w,h,d,c,r)}
 // Three-sided timber shell and raised apron
 b(.61,.24,0,6.94,.48,2.98,walnut)
 for(let i=0;i<34;i++){
  b(-2.76+i*.204,.5,0,.202,.085,2.98,[oak,0xb97949,0xad6538][i%3])
  b(-2.76+i*.204,.26,1.484,.197,.32,.07,oak)
 }
 for(const y of [.09,.46])b(.61,y,1.53,6.95,.048,.07,gold)
 flight(0,2.2,.17)
 for(let side of [-1,1]){
  b(side*2.72,2.14,-.26,.21,3.26,2.46,walnut)
  b(side*2.68,2.11,1.21,.215,3.4,.26,walnut)
  for(const y of [.68,.91,3.27,3.51])b(side*2.68,y,1.21,.31,.093,.34,gold)
  for(let j=0;j<3;j++)b(side*(1.38+j*.4),.62,1.38,.144,.12,.14,light)
 }
 b(0,2.25,-1.32,5.5,3.49,.25,navy)
 for(let j=0;j<48;j++){
  const u=Math.sin(j*51.91)*2.51,y=1+(j*.367)%2.46
  if(Math.hypot(u,y-2.35)>.86)b(u,y,-1.165,.034,.049,.046,j%3?ivory:gold)
 }
 ring(b,0,2.33,-1.15,.82,gold)
 star(b,0,2.33,-1.083,.69,light)
 for(const a of [-1,1])star(b,a*1.29,2.27,-1.09,.29,light)
 // Drawn velvet curtains, bound cords, brocade swags and a star pediment
 for(const a of [-1,1]){
  for(let j=0;j<29;j++){
   const y=.586+j*.108,t=Math.abs(y-1.58)/2.12
   for(let i=0;i<7;i++)b(a*(2.55-i*(.082+t*t*.105)),y,.78+i*.026,.157+t*t*.092,.12,.16,[claret,wine,rose,wine][i%4])
  }
  b(a*2.31,1.57,1.03,.67,.11,.09,gold,a*.1)
  b(a*2.1,1.28,1.04,.047,.57,.063,light,a*.19)
  b(a*2.05,1.01,1.04,.13,.17,.12,gold)
  b(a*2.16,2.76,1.38,.042,.76,.044,gold)
  b(a*2.16,2.4,1.38,.25,.35,.22,light)
  for(let y of [2.2,2.61])b(a*2.16,y,1.38,.32,.072,.27,walnut)
  lamps.push([X+a*2.16,z+1.47,2.4])
 }
 for(let j=-24;j<=24;j++){
  const u=j*.109,d=.17+.32*Math.abs(Math.sin(u*pi/1.31))
  b(u,3.63-d*.5,1.17,.112,d,.16,[wine,rose,wine,claret][(j+24)%4])
  b(u,3.63-d,1.269,.115,.054,.055,gold)
 }
 for(let j=-16;j<=16;j++){
  const u=j*.18,y=4.74-Math.abs(u)*.38
  b(u,(3.58+y)/2,0,.184,y-3.58,3.1,indigo)
  b(u,y,0,.204,.127,3.41,j%3?navy:0x324a77)
  b(u,y,1.74,.215,.093,.124,gold)
 }
 b(0,3.64,1.61,5.82,.115,.21,walnut)
 star(b,0,4.67,1.8,.43,light)
 for(const a of [-1,1])star(b,a*1.68,3.88,1.67,.169,light)
 const board=label(X,4.023,z+1.77,'星屑三重奏')
 board.scale.setScalar(1.23)
 // Three brass vocal stands; a harp and skin drum flank the centre mark.
 for(const u of [-1.15,0,1.15]){
  const v=u?.33:.91
  b(u,.59,v,.36,.07,.22,walnut);b(u,1.093,v,.039,.99,.04,gold)
  b(u,1.61,v,.18,.22,.14,walnut)
  for(let j=-1;j<=1;j++)b(u,1.61+j*.06,v+.082,.161,.022,.022,light)
 }
 b(-1.78,1.19,-.35,.127,1.45,.16,gold,-.14)
 b(-1.43,1.78,-.35,.87,.14,.16,oak,-.32)
 b(-1.35,1.1,-.35,.124,1.32,.18,oak,-.57)
 for(let i=0;i<6;i++)b(-1.69+i*.103,1.18+i*.067,-.32,.017,1.21-i*.196,.019,light)
 b(1.66,.96,-.47,.83,.79,.53,wine)
 ring(b,1.66,.97,-.18,.395,gold);star(b,1.66,.97,-.12,.23,ivory)
 // Side entrance behind the right wing, accessible from the square.
 b(3.45,1.59,-.15,1.26,2.94,2.68,oak)
 b(3.45,3.08,-.13,1.44,.19,2.96,navy)
 b(3.45,1.36,1.24,1.06,1.87,.14,walnut)
 for(let i=-3;i<=3;i++)b(3.45+i*.125,1.32,1.34,.118,1.64,.08,i%2?indigo:navy)
 b(3.74,1.25,1.44,.099,.099,.1,light)
 star(b,3.45,1.78,1.42,.17,gold)
 flight(3.44,1.16,0)
 const sideSign=label(X+3.45,2.544,z+1.38,'后 台')
 sideSign.scale.set(.56,.85,1)
 const tag=label(X,6.6,z,'星屑三重奏')
 tag.rotation.x=-1.29;tag.scale.setScalar(2.24);signs.push(tag)
 roofs.push({start,end:boxes.length,x,z,w:7,h:4.8,f:z+1.5,name:'星屑三重奏',board,extraSigns:[sideSign],arcade:true,stageCenter:[X,z]})
 return (px,pz)=>{
  if(pz<z+1.42||pz>z+1.97)return 0
  for(const s of steps)if(Math.abs(pz-s.z)<=.09&&Math.abs(px-s.x)<=s.half)return s.top
  return 0
 }
}

export function dressingRoom(B,cx){
 // Keep the original cast markers and centre passage clear.
 for(const a of [-1,1]){
  const u=cx+a*2.03
  B(u,1.54,-9.42,2.74,3.05,.13,claret)
  for(let j=-6;j<=6;j++)B(u+j*.21,2.87,-9.28,.212,.36+.17*Math.cos(j*.81),.12,j%2?wine:rose)
 }
 for(const x of [cx-2.68,cx-1.36]){
  B(x,1.71,-9.277,1.24,1.66,.155,oak)
  B(x,1.73,-9.18,1.025,1.45,.078,0x95bbcc)
  B(x-.16,1.84,-9.12,.084,1.14,.028,0xc8e5ea,-.37)
  for(let n=0;n<6;n++)for(let a of [-1,1])B(x+a*.57,1.16+n*.241,-9.08,.093,.092,.093,light)
  for(let j=0;j<3;j++){
   B(x+.28-j*.21,1.21+j*.13,-9.05,.246,.178,.037,ivory,j*.26)
   B(x+.28-j*.21,1.21+j*.13,-9.018,.056,.053,.023,wine)
  }
  B(x,.81,-9.25,1.35,.146,.49,walnut)
 }
 B(cx+2,2.48,-9.09,2.74,.068,.082,gold)
 for(let i=0;i<3;i++){
  const x=cx+1.13+i*.85,col=[indigo,wine,0x27635d][i]
  B(x,2.41,-9.09,.05,.28,.067,gold)
  for(const a of [-1,1])B(x+a*.246,2.03,-9.03,.214,.53,.167,col,.49*a)
  for(let j=0;j<9;j++)B(x,2.19-j*.15,-9.01,.419+Math.abs(j-3)*.066,.16,.21,j===3||j===8?gold:col)
  star(B,x,1.98,-8.85,.12,light)
 }
 for(let j=0;j<2;j++){
  B(cx+2.19,.217+j*.36,-9.07,1.65,.328,.49,walnut)
  for(const a of [-1,1])B(cx+2.19+a*.58,.217+j*.36,-9.07,.067,.353,.524,gold)
 }
}

