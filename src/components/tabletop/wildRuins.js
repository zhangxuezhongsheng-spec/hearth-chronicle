import * as T from 'three'

// A roofless watchtower overlooking the west approach. All masonry is confined to
// the non-playable headland. Skip old saves with differently carved approaches.
export function wildRuins({area,B,boxes,trees,climate},floor){
 if(area.location!=='rivervale'||area.kind!=='wild')return
 const X=3.8-16,Z=1.65-10,Y=floor(Z,X)
 const stoneAt=(x,z)=>area.cells[Math.round(z+10)*area.width+Math.round(x+16)]?.kind==='wall'
 for(let j=0;j<=4;j++)for(let i=1;i<=6;i++){
  if(Math.hypot(i-3.8,j-1.65)<2.2&&!stoneAt(i-16,j-10))return
 }
 if(trees)for(let i=trees.length-1;i>=0;i--){
  const [x,z]=trees[i]
  if(Math.hypot(x-X,z-Z)<2.28)trees.splice(i,1)
 }
 const snow=climate?.snow>.3,fall=climate?.season==='autumn'
 const ivy=fall?[0x8a3a20,0xb94d21,0xd49637]:[0x38442b,0x596c32,0x889947]
 const stones=[0x83776a,0x9e8e79,0xaa957a,0x948778,0xb9a789,0xa48e74]
 const cap=snow?0xe3ecf1:0xc6b192
 let seed=481
 const rand=()=>((seed=seed*16807%2147483647)/2147483647)
 const rock=()=>stones[Math.floor(rand()*stones.length)]
 const M=new T.Matrix4()
 function block(a,r,y,w,h,d,c,tilt=0){
  B(0,0,0,w,h,d,c,tilt)
  M.makeRotationY(a).setPosition(X+r*Math.sin(a),Y+y,Z+r*Math.cos(a))
  boxes.at(-1)[0].premultiply(M)
 }
 const da=Math.PI/12
 // Alternating ashlar joints, slit windows, collapsed eastern quadrant.
 for(let row=-2;row<17;row++)for(let i=0;i<24;i++){
  const a=(i+(row&1)*.5)*da,y=row*.24+.12
  const broken=8+Math.floor(3*(1-Math.sin(a+.4)))+((i*7)%3)
  if(row>broken)continue
  const slit=row>=5&&row<=8&&Math.abs(Math.sin(3*a))<.43
  const base=row<=1,belt=row===4||row===10
  const radius=base?1.39:1.32
  block(a,radius,y,.38,.234,slit?.12:base?.46:.34+rand()*.04,slit?0x29252b:rock())
  if(belt||row===1||row===broken){
   block(a,radius,y+.09,.402,.088,.51,row===broken?cap:0xbba689)
  }
  if(row===broken&&i%3===0){
   block(a,radius,y+.24,.34,.21,.36,rock(),rand()*.25)
   block(a,radius,y+.37,.38,.07,.41,cap)
  }
 }
 // Vaulted, boarded-up entrance turned towards the trail.
 const angle=.31
 M.makeRotationY(angle).setPosition(X,Y,Z)
 function front(x,y,z,w,h,d,c,rot=0){
  B(x,y,z,w,h,d,c,rot)
  boxes.at(-1)[0].premultiply(M)
 }
 for(let i=-5;i<=5;i++){
  const h=1.07+Math.sqrt(.25-(i*.09)**2)
  front(i*.09,h/2,1.609,.09,h,.067,0x312129)
  front(i*.09,h/2,1.65,.08,h-.06,.03,i%2?0x67412a:0x523222)
 }
 for(let i=0;i<11;i++){
  const a=i*Math.PI/10
  front(.573*Math.cos(a),1.07+.573*Math.sin(a),1.57,.216,i===5?.33:.195,.3,i===5?cap:rock(),a)
 }
 for(const sign of [-1,1])for(let i=0;i<5;i++)front(sign*.576,i*.21+.08,1.57,.206,.202,.28,rock())
 for(const y of [.33,.98]){
  front(0,y,1.69,1,.083,.05,0x291f21)
  for(const x of [-.38,-.07,.07,.38])front(x,y,1.725,.033,.033,.023,0xce9144)
 }
 front(0,.69,1.75,1.26,.125,.076,0x946441,-.39)
 // Broken swallowtail pennant, cross-stitched ochre valley chevron.
 B(X-.9,Y+3.93,Z-.78,.07,2.65,.07,0x553422)
 B(X-.9,Y+5.33,Z-.78,.145,.145,.145,0xe7bc66,.785)
 for(let i=0;i<16;i++){
  const n=i<10?8:Math.max(1,8-Math.floor((i-9)*1.22))
  for(let j=0;j<8;j++){
   if(j>=n/2&&j<8-n/2)continue
   B(X-.85+i*.082,Y+5.15-j*.079-i*.008,Z-.78+.085*Math.sin(i*.56),.087,.083,.06,
    j===0||j===7||i===6-Math.abs(j-4)?0xe4ad54:i%6<3?0x28766a:0x195552)
  }
 }
 for(const a of [-1.9,-1.48,-.88,-.46,1.01,1.38,2.15]){
  for(let j=0;j<17;j++){
   const t=a+Math.sin(j*.54)*.074,h=2.32-j*.111
   block(t,1.57,h,.042,.16,.05,0x443821)
   if(!snow||j%3===0)block(t+(j%2?.05:-.05),1.62,h,.15,.11,.066,snow?cap:ivy[j%3],j%2?.63:-.63)
  }
 }
 // Rubble apron on the non-walkable western spur.
 for(let n=0;n<72;n++){
  const x=X-3+rand()*5,z=Z+1.4+rand()*2.2
  if(!stoneAt(x,z)||!stoneAt(x+.34,z+.3)||Math.hypot(x-X,z-Z)<1.85)continue
  const y=floor(z,x),h=.17+rand()*.58
  B(x,y+h*.34,z,.38,h,.36,rock(),rand()-.5)
  B(x,y+h*.84,z,.33,.09,.33,snow?cap:ivy[n%3])
 }
}

