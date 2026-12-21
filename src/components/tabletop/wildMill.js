import * as T from 'three'

// The east mill occupies the wooded headland, outside the farm track.
export function wildMill({area,B,scene,climate},floor,trees){
 if(area.location!=='rivervale')return
 const X=7.6,Z=-8.1,Y=floor(Z,X)
 for(let i=22;i<=25;i++)for(let j=0;j<=3;j++)
  if(area.cells[j*area.width+i]?.kind!=='wall')return
 for(let n=trees.length-1;n>=0;n--){
  const [x,z]=trees[n]
  if(Math.hypot(x-X,z-Z)<2.6)trees.splice(n,1)
 }
 const wood=0x552e21,edge=0x9c582f,cream=0xefd299
 const p=(x,y,z,w,h,d,c,a)=>B(X+x,Y+y,Z+z,w,h,d,c,a)
 for(let i=0;i<24;i++){
  const w=2.24-i*.033
  p(0,i*.16-.24,0,w,.166,w,i<6?[0x897665,0x998470][i%2]:i%7===0?wood:i%2?0xe1c49b:0xe9ceaa)
 }
 for(let i=0;i<14;i++){
  const w=2.23-i*.145
  p(0,3.53+i*.104,0,w,.113,w,climate.snow>.35?0xeef6ff:[0x882e22,0x9f4931,0xb94f33][i%3])
 }
 for(const a of [-1,1]){
  p(.81*a,1.91,.85,.104,3.18,.21,wood,.093*a)
  for(let n=0;n<4;n++)p(.45*a,1.36+.056*n,1,.22,.047,.12,edge)
  p(.48*a,2.14,.86,.38,.57,.12,wood)
  for(const b of [-1,1])for(const d of [-1,1])p(.48*a+b*.071,2.14+d*.11,.93,.11,.17,.04,0xffbe52)
  p(0,4.99,0,.19,.28,.18,wood)
 }
 p(0,.6,1.12,.66,1.27,.18,wood)
 for(let i=-2;i<=2;i++)p(i*.107,.59,1.22,.098,1.1,.09,edge)
 for(const y of [.29,.87])p(0,y,1.28,.59,.064,.045,wood)
 const parts=[]
 function part(x,y,w,h,c,a){
  const m=new T.Matrix4().makeRotationZ(a)
  m.setPosition(x*Math.cos(a)-y*Math.sin(a),x*Math.sin(a)+y*Math.cos(a),0)
  parts.push([m.scale(new T.Vector3(w,h,.07)),c])
 }
 for(let i=0;i<4;i++){
  const a=i*Math.PI/2
  part(0,1.07,.088,2.14,wood,a)
  for(let j=0;j<10;j++){
   part(.22,.71+j*.139,.39,.132,j===8?0xb54028:cream,a)
   part(.42,.71+j*.139,.032,.145,edge,a)
  }
 }
 const sails=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshLambertMaterial(),parts.length)
 parts.forEach(([m,c],i)=>{sails.setMatrixAt(i,m);sails.setColorAt(i,new T.Color(c))})
 sails.position.set(X,Y+3.22,Z+1.45)
 scene.add(sails)
 p(0,3.22,1.2,.25,.25,1.02,wood)
 p(0,3.22,1.74,.16,.16,.09,0xf6bd4a,.785)
 return t=>{sails.rotation.z=t*.27}
}
