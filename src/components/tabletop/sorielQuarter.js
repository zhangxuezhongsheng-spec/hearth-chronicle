import {rhineFloor,imperialWorks} from './rhineQuarter.js'
import {dawnArchitecture} from './dawnlightQuarter.js'
import * as T from 'three'

// Each flight ends before the recessed door cell. Use one continuous surface
// for path picking, actors and contact shadows, sampled at stair nosings.
export function sorielFloor(id,z){
 const row=z+10
 if(id==='gate')return [[12.5,1.5,1.46],[8.5,2,1.2],[19.5,2,.85]].reduce((y,[end,length,rise])=>y+T.MathUtils.clamp((end-row)/length,0,1)*rise,0)
 const flights=id==='harbor'?[4,8,20]:id==='market'?[4,9,14,20]:[4,8,13,19]
 return flights.reduce((y,end)=>y+T.MathUtils.clamp((end-.5-row)/2,0,1)*(id==='harbor'?.75:1.19),0)
}

export function buildSoriel({area,scene,boxes,B,roofs,label,pick,rand,flowers,tub}){
 const rhine=area.key.startsWith('rhineburg/'),id=area.key.split('/')[1],floor=z=>rhine?rhineFloor(id,z):sorielFloor(id,z)
 const {width:w,height:h,cells}=area,axis=(w-1)/2-16,north=-9,south=h-12
 const trees=[],lamps=[],lots=new Map()
 const dusk={value:0}
 function illuminate(mesh){
  mesh.material.onBeforeCompile=shader=>{
   shader.uniforms.evening=dusk
   shader.fragmentShader='uniform float evening;\n'+shader.fragmentShader.replace('#include <opaque_fragment>',`
    vec3 ink=diffuseColor.rgb;
    float gilded=step(.64,ink.r)*step(.22,ink.g)*(1.-step(.16,ink.b));
    float pane=step(.35,max(ink.b,ink.r))*(1.-step(.155,ink.g))*step(.18,ink.b);
    float turquoise=step(.44,ink.g)*step(.43,ink.b)*(1.-step(.15,ink.r));
    outgoingLight+=ink*((.14+.93*evening)*max(pane,turquoise)+gilded*(.09+.44*evening));
    #include <opaque_fragment>`)
  }
  return mesh
 }
 const chalk=0xf5e4c6,limestone=0xc7ac90,shadow=0x86736d,blue=0x385587,navy=0x21375a,gold=0xd99b3d,bronze=0x91542c,wood=0x593533,light=0xffca61
 const stone=[chalk,0xe8cdb2,0xf0d8b6,0xe0c4a4],slates=rhine&&id==='lower'?[0x813b2d,0xad5434,0x7b4739,0xa86442]:rhine&&['palace','noble'].includes(id)?[0x33415b,0x495971,0x303f56]:rhine?[0x434f66,0x495971,0x303f56,0x72413b,0x924b38]:!rhine&&id==='gate'?[0xa64530,0xc7673c,0x9b3a30,0xbf5232,0xa45238,0xc9744d]:[blue,0x496ca6,0x496595,0x315574,0x586696,0x426980]
 const tau=2*Math.PI
 // Triangulated profiles share one buffer per facade, including its roof and fenestration.
 let xyz=[],rgb=[]
 function tri(a,b,c,col){
  xyz.push(...a,...b,...c)
  const v=new T.Color(col)
  for(let i=0;i<3;i++)rgb.push(v.r,v.g,v.b)
 }
 function quad(a,b,c,d,col){tri(a,b,c,col);tri(a,c,d,col)}
 function finish(){
  if(!xyz.length)return
  const g=new T.BufferGeometry()
  g.setAttribute('position',new T.Float32BufferAttribute(xyz,3))
  g.setAttribute('color',new T.Float32BufferAttribute(rgb,3))
  g.computeVertexNormals()
  const m=new T.Mesh(g,new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide}))
  m.receiveShadow=m.castShadow=true;scene.add(m);xyz=[];rgb=[]
  return m
 }
 function drum(x,y,z,r,R,H,c,n=16){
  const p=(i,a,b)=>[x+Math.cos(i*tau/n)*a,y+b,z+Math.sin(i*tau/n)*a]
  for(let i=0;i<n;i++){
   const u=p(i,R,H),v=p(i+1,R,H)
   quad(p(i,r,0),u,v,p(i+1,r,0),c)
   if(R)tri([x,y+H,z],v,u,c)
  }
 }
 function cupola(x,y,z,r,c){
  drum(x,y,z,r*1.055,r*1.055,.13,bronze,24)
  for(let i=0;i<10;i++){
   const a=i*tau/40,b=a+tau/40
   drum(x,y+.13+r*Math.sin(a),z,r*Math.cos(a),r*Math.cos(b),r*(Math.sin(b)-Math.sin(a)),c,32)
   for(let j=0;j<12;j++){
    const p=(q,t)=>[x+(r+.012)*Math.cos(q)*Math.cos(t),y+.13+(r+.012)*Math.sin(q),z+(r+.012)*Math.cos(q)*Math.sin(t)]
    const t=j*tau/12
    quad(p(a,t),p(b,t),p(b,t+.035),p(a,t+.035),c===gold?0xffdf83:0x95b1ce)
   }
  }
  drum(x,y+r+.12,z,r*.12,.018,r*.31,gold)
 }
 function arc(x,y,z,r,b,c,angle=Math.PI,n=16){
  const p=(i,R)=>[x+R*Math.cos(angle*i/n),y+R*Math.sin(angle*i/n),z]
  for(let i=0;i<n;i++)quad(p(i,r),p(i+1,r),p(i+1,b),p(i,b),Array.isArray(c)?c[i%c.length]:c)
 }
 function opening(x,y,z,r,H,door=false,trim=chalk){
  const top=y+H-r
  arc(x,top,z,0,r,door?wood:navy)
  arc(x,top,z+.018,r,r+.085,[trim,limestone,trim])
  B(x,(top+y)/2,z-.028,2*r,top-y,.08,door?wood:navy)
  for(const a of [-1,1]){
   B(x+a*(r+.04),(top+y)/2,z,.085,top-y,.12,trim)
   B(x+a*(r+.04),top,z,.125,.075,.15,limestone)
   B(x+a*r*.46,(top+y)/2,z+.026,r*.78,top-y-.07,.048,door?0x99522d:light)
   if(!door){
    B(x,y+(H-r)*.54,z+.066,2*r,.039,.04,navy)
   }
   if(door){
    for(const k of [.32,.72])B(x+a*r*.52,y+k*(top-y),z+.059,r*.78,.048,.045,wood)
    B(x+a*.077,y+.62,z+.086,.074,.104,.06,gold)
   }
  }
  arc(x,top,z+.026,0,r*.78,light)
  for(let i=1;i<=3;i++)B(x+Math.cos(i*tau/8)*r*.44,top+Math.sin(i*tau/8)*r*.44,z+.04,.028,r*.89,.04,wood,i*tau/8-Math.PI/2)
  B(x,top,z+.04,r*2,.053,.06,wood)
  B(x,y,z+.02,2*r+.24,.084,.21,limestone)
 }
 function roof(x,y,z,W,D,H,c,hip){
  const W2=W*.5+.09,D2=D*.5+.14,cut=hip?Math.min(W2*.86,D2*.8):0
  const ridge=hip?W2-cut:W2
  for(const a of [-1,1]){
   const p=(u,v)=>[x+u*(W2-cut*v),y+H*v,z+a*D2*(1-v)]
   for(let i=0;i<9;i++){
    const v=i/9,V=(i+1)/9,N=Math.ceil((W2-cut*v)*8)
    for(let j=0;j<N;j++){
     const u=2*j/N-1,U=u+1.986/N
     quad(p(u,v),p(U,v),p(U,V),p(u,V),new T.Color(c).multiplyScalar(.81+rand()*.36).getHex())
    }
    B(x,y+v*H,z+a*D2*(1-v),(W2-cut*v)*2,.036,.045,i?(!rhine&&id==='gate'&&c!==0x303955?0x843624:navy):bronze)
   }
   tri([x+a*W2,y,z+D2],[x+a*W2,y,z-D2],[x+a*ridge,y+H,z],hip?c:limestone)
   if(!hip)B(x+a*(W2-.1),y+.1,z,.13,.22,D,limestone)
  }
  B(x,y+H,z,ridge*2+.12,.105,.14,!rhine&&id==='gate'?0xb56843:0x7695b5)
 }
 function tower(x,y,z,r,H,spire){
  B(x,y+H*.5,z,r*2,H,r*2,chalk)
  for(const k of [.12,.67,.94])B(x,y+k*H,z,r*2+.13,.13,r*2+.13,limestone)
  opening(x,y+H*.70,z+r+.05,r*.43,H*.21)
  if(spire){
   drum(x,y+H,z,r*1.38,.04,2.18,blue,8)
   B(x,y+H+2.34,z,.073,.72,.08,gold);B(x,y+H+2.43,z,.46,.081,.08,gold)
  }else cupola(x,y+H,z,r*1.08,blue)
 }
 // West and east chapter houses retain their street doors. The upper galleries
 // span the gaps, keeping the ground-level passage beside the nave open.
 function basilica(x,y,f,distant=false){
  const ivory=0xffefd0,azure=0x163665,lapis=0x162240,sun=0xffce58
  const glass=[0x227bd2,0x41d8dc,0x7856c5,0xef627c,0xffad36]
  const start=boxes.length
  const block=(u,v,d,W,H,D,c,a=0)=>B(x+u,y+v,f+d,W,H,D,c,a)
  const ring=(u,v,d,r,R,c)=>arc(x+u,y+v,f+d,r,R,c,tau,48)
  function star(u,v,d,r){
   for(let i=0;i<12;i++){
    const p=(a,R)=>[x+u+R*Math.cos(a),y+v+R*Math.sin(a),f+d]
    const a=tau*i/12
    tri(p(a-.21,r*.36),p(a,r*(i%3?.76:1)),p(a+.21,r*.36),sun)
   }
   ring(u,v,d+.008,0,r*.4,gold);ring(u,v,d+.014,0,r*.29,light)
  }
  function pillar(u,H,d,r){
   const U=x+u,Z=f+d
   drum(U,y+.2,Z,r,r*.84,H-.2,ivory,12)
   for(const [v,k,h,c] of [[0,1.46,.23,limestone],[.23,1.3,.08,gold],[.32,1.12,.1,chalk],[H-.27,1.1,.07,gold],[H-.2,1.37,.12,ivory],[H-.08,1.52,.08,gold]]){
    drum(U,y+v,Z,r*k,r*k,h,c,12)
   }
  }
  function lancet(u,v,d,r,H){
   const U=x+u,Z=f+d,Y=y+v+H-r
   block(u,v+(H-r)/2,d,2*r,H-r,.08,lapis)
   arc(U,Y,Z+.04,0,r,azure)
   arc(U,Y,Z+.05,r,r+.082,stone)
   arc(U,Y,Z+.06,r*.86,r*.96,gold)
   for(const a of [-1,1]){
    block(u+a*(r+.043),v+(H-r)/2,d,.085,H-r,.15,ivory)
    for(let j=0;j<6;j++){
     const V=v+(H-r)*(j+.5)/6
     const U=x+u+a*r*.435,R=r*.36,L=(H-r)/12-.0175
     quad([U-R,y+V-L,Z+.074],[U+R,y+V-L,Z+.074],[U+R,y+V+L,Z+.074],[U-R,y+V+L,Z+.074],glass[(j+2+(a===1?1:0))%5])
     block(u+a*r*.435,V,d+.084,r*.26,r*.26,.022,sun,.785)
    }
   }
   ring(u,H+v-r,d+.08,0,r*.48,glass[1])
   block(u,v,d,r*2+.22,.1,.2,limestone)
  }
  function spire(u,v,d,r,H){
   const U=x+u,Z=f+d
   drum(U,y+v,Z,r,r*.77,.28,azure,8)
   drum(U,y+v+.28,Z,r*.77,.046,H-.28,blue,8)
   for(let j=0;j<8;j++){
    const a=tau*j/8
    const p=(R,V,t)=>[U+Math.cos(a+t)*R,y+v+V,Z+Math.sin(a+t)*R]
    quad(p(r*.79,.28,-.035),p(r*.79,.28,.035),p(.05,H,.1),p(.05,H,-.1),sun)
   }
   drum(U,y+v+H,Z,.088,.014,.48,gold,8)
   ring(u,v+H+.35,d,.12,.163,sun)
  }
  // Deep lantern drum and fluted gold dome.
  block(0,3.34,-2.27,6.88,6.68,4.51,chalk)
  const Z=f-2.84
  drum(x,y+6.4,Z,2.69,2.5,.53,limestone,32)
  drum(x,y+6.93,Z,2.45,2.45,1.39,azure,32)
  for(let j=0;j<32;j++){
   const a=j*tau/32
   drum(x+2.46*Math.cos(a),y+6.92,Z+2.46*Math.sin(a),.082,.076,1.46,ivory,8)
   const p=(t,v)=>[x+2.458*Math.cos(a+t),y+v,Z+2.458*Math.sin(a+t)]
   quad(p(.055,7.13),p(.14,7.13),p(.14,8.11),p(.055,8.11),j%2?light:glass[1])
  }
  for(const v of [6.86,8.28])drum(x,y+v,Z,2.59,2.59,.16,sun,32)
  cupola(x,y+8.4,Z,2.57,gold)
  for(let j=1;j<5;j++){
   const a=j*Math.PI/11,R=2.58*Math.cos(a)
   drum(x,y+8.53+2.57*Math.sin(a),Z,R,R,.038,sun,48)
  }
  drum(x,y+11.04,Z,.37,.28,.52,ivory)
  drum(x,y+11.56,Z,.43,.17,.23,gold)
  ring(0,12.28,-2.84,.44,.54,sun)
  star(0,12.28,-2.81,.45)
  for(const a of [-1,1]){
   const u=a*4.78
   block(u,3.68,-1.19,2.02,7.36,1.98,ivory)
   block(a*3.58,4.6,-1.25,1,3.37,1.73,limestone)
   for(const v of [.22,2.94,3.19,6.05,7.25,7.46]){
    block(u,v,-1.18,2.23,.155,2.21,v===3.19||v===7.46?gold:chalk)
   }
   // Match the asymmetric chapter-house thresholds at grid columns 12 and 23.
   const entrance=distant?u:a<0?-5:6
   if(!distant){
    block(a*6.01,1.53,-1.23,.98,3.06,1.99,chalk)
    block(a*6.01,3.06,-1.23,1.06,.14,2.1,limestone)
    spire(a*6.01,3.12,-1.17,.52,1.26)
    lancet(a===1?u-.17:-6.06,.48,-.115,.293,1.72)
   }
   opening(x+entrance,y+.04,f-.106,.456,2.11,true)
   ring(u,2.52,-.09,.163,.24,gold)
   for(const b of [-1,1]){
    pillar(u+b*.804,7.26,-.074,.113)
    lancet(u+b*.337,3.48,-.115,.235,2.12)
    spire(u+b*.858,7.55,-.3,.247,1.39)
   }
   ring(u,6.65,-.094,0,.49,azure)
   ring(u,6.65,-.071,.45,.5,sun)
   star(u,6.65,-.04,.41)
   spire(u,7.53,-1.16,1.21,3.02)
   for(const b of [1.54,3.31]){
    pillar(a*b,6.69,.101,.15)
    spire(a*b,6.7,.098,.343,1.38)
   }
   for(const b of [2.06,2.79])lancet(a*b,2.76,.061,.266,3.08)
   opening(x+a*2.43,y+.075,f+.084,.427,1.94,true)
   arc(x+a*2.43,y+1.59,f+.18,.53,.68,stone)
   for(const b of [1.92,2.94])pillar(a*b,1.61,.184,.094)
   for(const v of [2.48,6.11,6.62])block(a*2.48,v,.07,1.91,.136,.3,ivory)
   for(let j=0;j<5;j++)block(a*(1.84+j*.306),6.35,.128,.114,.41,.125,gold)
   block(a*3.64,3.74,.2,.404,2.52,.052,azure)
   block(a*3.64,2.51,.244,.414,.084,.036,sun)
   star(a*3.64,4.18,.25,.191)
   lamps.push([x+a*1.22,f+.46,y+2.04])
   block(a*1.22,2.04,.364,.18,.346,.162,light)
   for(const v of [1.84,2.25])block(a*1.22,v,.364,.25,.072,.24,bronze)
  }
  // Carved archivolts and paired bronze doors.
  block(0,3.36,.053,2.98,6.72,.23,ivory)
  opening(x,y+.025,f+.23,.68,2.46,true)
  for(let i=0;i<5;i++){
   const r=.708+i*.093
   arc(x,y+1.805,f+.277+i*.029,r,r+.096,[gold,bronze,ivory,stone,sun][i])
  }
  for(const a of [-1,1]){
   for(let i=0;i<3;i++)pillar(a*(.774+i*.164),1.82,.292+i*.034,.074)
   star(a*.31,1.08,.339,.23)
   const p=(u,v)=>[x+a*u,y+v,f+.228]
   tri(p(0,6.51),p(1.86,6.51),p(0,8.18),ivory)
   for(const [v,c] of [[7.298,gold],[7.44,blue]])block(a*.93,v,.262,2.631,.132,.27,c,-a*.727)
  }
  block(0,6.546,.229,3.58,.145,.34,limestone)
  ring(0,7.13,.248,0,.449,azure)
  star(0,7.13,.26,.432)
  for(let j=0;j<9;j++)block((j-4)*.334,6.338,.21,.21,.16,.16,limestone)
  for(const a of [-1,1]){
   for(let j=0;j<3;j++)block(a*(.68+j*.21),6.93,.243,.092,.45-j*.107,.083,gold)
  }
  ring(0,4.87,.22,0,1.426,lapis)
  ring(0,4.87,.24,1.31,1.462,stone)
  ring(0,4.87,.263,1.224,1.307,sun)
  for(let j=0;j<16;j++){
   const t=j*tau/16
   const p=(r,a)=>[x+Math.cos(t+a)*r,y+4.87+Math.sin(t+a)*r,f+.282]
   quad(p(.39,0),p(.728,.161),p(1.115,0),p(.728,-.161),glass[j%4])
   const U=Math.cos(t+.196)*1.039,V=4.87+Math.sin(t+.196)*1.039
   ring(U,V,.298,0,.126,glass[(j+2)%4])
   ring(U,V,.301,.125,.15,ivory)
   block(Math.cos(t)*1.38,4.87+Math.sin(t)*1.38,.32,.109,.109,.063,gold,t+.785)
  }
  ring(0,4.87,.303,.34,.4,sun)
  star(0,4.87,.326,.54)
  const board=distant?null:label(x,y+3.143,f+.38,'聖環大聖堂')
  if(board)board.scale.set(.947,.839,1)
  const cap=illuminate(finish())
  if(!distant)roofs.push({start,end:boxes.length,x,z:f-1.14,w:11.83,f,h:12.82,name:'聖環大聖堂',board,arcade:true,cap})
 }
 function rose(x,y,z,r){
  arc(x,y,z,0,r,navy,tau,24);arc(x,y,z+.02,r,r+.084,gold,tau,24)
  for(let i=0;i<12;i++){
   const a=i*tau/12
   tri([x,y,z+.03],[x+Math.cos(a)*r*.93,y+Math.sin(a)*r*.93,z+.03],[x+Math.cos(a+.41)*r*.93,y+Math.sin(a+.41)*r*.93,z+.03],[0x78c9da,0x655fb0,0xef966a][i%3])
  }
  arc(x,y,z+.045,0,r*.31,light,tau)
 }
 function raised(y,draw){
  const from=boxes.length
  draw()
  for(let i=from;i<boxes.length;i++)boxes[i][0].elements[13]+=y
 }
 const imperial=rhine?imperialWorks({id,axis,south,w,B,quad,tri,arc,roof,drum,opening,rose,floor,finish,boxes,roofs,label,lamps,tub}):null
 const dawn=!rhine&&id==='gate'?dawnArchitecture({B,arc,drum,tri,quad,opening,roof,finish,illuminate,boxes,roofs,label,floor,axis,lamps}):null
 function house(lot,index){
  const {x0,x1,z0,z1,door,name,kind,key}=lot
  const x=(x0+x1)/2,y=floor(z1),W=x1-x0+.93,f=dawn&&z1===z0?z1+.29:z1-.39-rand()*.11,D=Math.max(.76,f-z0+.43),z=f-D*.5
  if(imperial?.building(lot,x,y,f,W,D))return
  if(dawn?.building(lot,x,y,f,W,D))return
  const major=rhine&&/salon|krause|massage|wing_|chancery|guard_|barracks/.test(key)||kind==='stable'||key==='b_pilgrim_bath'||key==='b_maid_cafe'||kind==='link'||kind==='lot'||kind==='manor'||key.endsWith('cloister')
  if(key==='b_sanctum_c')return basilica(x,y,f)
  if(key==='b_sanctum_res_10'||key==='b_sanctum_res_11')return
  const arcade=key.endsWith('cloister')||id==='pilgrim'&&z1===-6&&x<axis-6
  const bell=key==='b_pilgrim_e'||id==='pilgrim'&&z1===-6&&x>axis+8&&x<axis+13
  const low=z1>=12&&Math.abs(x-axis)<6
  const H=bell?3.85:major?3.3+rand()*.65:low?2.05+rand()*.18:2.18+rand()*1.52
  const c=pick(slates),wall=pick(stone),start=boxes.length
  const dx=door??x,edge=H>3?2.03:1.94
  if(kind==='stable'){
   B(x,y+1,z-D*.45,W,2,.13,wood)
   for(const a of [-1,1]){
    B(x+a*(W/2-.12),y+1,f,.14,2,.14,bronze)
    for(let j=0;j<3;j++)B(x+a*W*.34,y+.18+j*.212,f,W*.31,.153,.085,wood)
    B(x+a*W*.34,y+.39,f-.28,W*.28,.57,.51,0xc3903a)
   }
   roof(x,y+2,z,W,D,.76,0x9a4431,true)
   const board=label(dx,y+1.91,f+.18,name)
   roofs.push({start,end:boxes.length,x,z,w:W,f,h:2.76,name,board,arcade:true,cap:finish()})
   return
  }
  if(dawn&&['b_bakery','b_tavern','b_smithy','b_butcher'].includes(key)){
   const u=x-W*.31
   B(u,y+H+.69,z,.34,2,.4,0x884d3e)
   for(let j=0;j<4;j++)B(u,y+H+1.23+j*.145,z,.392,.07,.45,limestone)
  }
  B(x,y+H*.5,z,W,H,D,wall)
  for(const k of [.14,H-.13,H+.012])B(x,y+k,z,W+.054,.138,D+.095,k<.3?shadow:limestone)
  for(const a of [-1,1]){
   const u=x+a*(W/2-.105)
   B(u,y+H/2,f+.024,.154,H,.153,chalk)
   for(let i=0;i<4;i++)B(u,y+.16+i*.22,f+.05,.21,.194,.18,limestone)
  }
  if(rhine&&id==='lower'){
   const u=x+W*.26
   B(u,y+H+.42,z,.32,1.89,.35,0x9c6650)
   B(u,y+H+1.32,z,.41,.17,.44,0x67392c)
   for(let n=0;n<Math.floor(W);n++)B(x-W/2+.51+n,y+H-.49,f+.09,.088,.99,.11,wood,n%2?.73:-.73)
  }
  if(rhine){
   B(x,y+1.83,f+.066,W,.087,.087,wood)
   for(const a of [-1,1]){
    const u=x+a*(W/2-.185)
    B(u,y+H*.5,f+.115,.122,H,.11,wood)
    B(u-a*.236,y+H-.36,f+.135,.089,.824,.088,wood,-a*.607)
   }
   if(major&&W>3&&id!=='lower'&&id!=='noble')imperial.standard(x+(dx>x?-1:1)*(W/2-.61),y+H-.85,f+.29,.68)
  }
  const hip=index%3!==0
  const variant=(index+(id==='market'?2:id==='harbor'?1:0))%6
  const pitch=low?.5:.58+rand()*.61
  if((variant===1||variant===4)&&!arcade&&!bell){
   const rise=pitch+.38,base=y+H,span=W/2+.064
   for(const a of [-1,1]){
    const pt=(u,v)=>[x+a*u*span,base+rise*(1-u),z+v*(D*.5+.146)]
    tri(pt(0,1),pt(1,1),[x,base,f+.146],chalk)
    tri(pt(0,-1),pt(1,-1),[x,base,z-D*.5-.146],wall)
    for(let j=0;j<10;j++){
     const u=j/10,v=(j+1)/10
     quad(pt(u,1),pt(u,-1),pt(v,-1),pt(v,1),new T.Color(c).multiplyScalar(.82+rand()*.31).getHex())
    }
    B(x+a*span*.5,base+rise*.5,f+.18,Math.hypot(span,rise)+.095,.116,.145,navy,-a*Math.atan2(rise,span))
   }
   rose(x,base+rise*.323,f+.183,.164)
  }else roof(x,y+H,z,W,D,pitch,c,hip)
  for(const a of [-1,1]){
   const u=x+a*W*.5
   for(let j=0;j<(H>3.1?2:1);j++){
    B(u,y+1.08+j*1.47,z,.087,.98,.62,limestone)
    B(u+a*.049,y+1.08+j*1.47,z,.06,.8,.49,navy)
    for(let b of [-1,1])B(u+a*.086,y+1.08+j*1.47,z+b*.113,.035,.69,.172,variant%2?light:0x819aab)
    B(u+a*.082,y+.61+j*1.47,z,.19,.1,.76,chalk)
   }
  }
  if(variant===2||variant===5){
   for(let a of [-1,1]){
    const u=x+a*(W/2-.19)
    B(u,y+H*.5,f+.09,.105,H,.12,variant===5?bronze:limestone)
    B(u-a*.173,y+H-.34,f+.103,.079,.71,.1,variant===5?bronze:limestone,-a*.62)
   }
   B(x,y+H-.052,f+.11,W,.117,.11,variant===5?bronze:chalk)
  }
  if(major){
   for(const a of [-1,1]){
    const u=dx+a*.57
    B(u,y+1.36,f+.255,.124,.23,.12,light)
    B(u,y+1.514,f+.255,.2,.07,.18,navy)
    lamps.push([u,f+.35,y+1.4])
   }
  }
  if(!major&&index%3!==1){
   const u=x+(index%2?1:-1)*W*.28
   B(u,y+H+.69,z-.27,.28,1.28,.32,limestone)
   B(u,y+H+1.34,z-.27,.37,.14,.4,bronze)
  }
  if(variant===3||variant===4||/旅舍|酒館/.test(name)){
   const side=dx>x?-1:1
   const u=x+side*(W/2-.31)
   B(u,y+1.79,f+.185,.073,.6,.1,bronze)
   B(u,y+1.95,f+.24,.52,.055,.09,bronze)
   B(u,y+1.54,f+.238,.39,.66,.062,variant===3?0x974236:blue)
   B(u,y+1.24,f+.274,.392,.044,.036,gold)
   arc(u,y+1.558,f+.277,.086,.123,gold,tau,12)
  }
  if(arcade){
   const count=Math.floor(W/.82)
   for(let i=0;i<count;i++)opening(x+((i+.5)/count-.5)*W,y+.06,f+.082,.301,1.78,true)
  }else opening(dx,y+.04,f+.082,.374,1.63,true)
  for(const side of [-1,1]){
   const gap=W/2+side*(x-dx)-.53,N=Math.floor(gap/.76)
   for(let i=0;i<N&&!arcade;i++){
    const u=dx+side*(.53+gap*(i+.5)/N)
    opening(u,y+.59,f+.08,.223,.94,false,index%3?chalk:bronze)
    if((index+i)%2)raised(y,()=>flowers(u,f+.19,.64))
    else for(const a of [-1,1])B(u+a*.32,y+1,f+.115,.093,.77,.08,c)
   }
  }
  if(H>2.9){
   B(x,y+edge,f+.035,W,.113,.19,chalk)
   const count=Math.floor(W/(index%2?.93:1.12))
   for(let i=0;i<count;i++)opening(x+W*((i+.5)/count-.5),y+edge+.17,f+.086,.225,Math.min(1.13,H-edge-.31))
   if((index%3===1||/旅舍|酒館/.test(name))){
    B(x,y+edge,f+.24,W*.84,.12,.49,limestone)
    B(x,y+edge+.51,f+.47,W*.84,.063,.066,bronze)
    for(let i=-Math.floor(W*2);i<=W*2;i++)B(x+i*.2,y+edge+.27,f+.47,.049,.45,.05,navy)
   }
  }else if(!low&&variant!==1&&variant!==4){
   const u=x+W*(rand()-.5)*.41
   B(u,y+H+.21,f-.18,.64,.5,.52,wall)
   rose(u,y+H+.24,f+.095,.15)
   roof(u,y+H+.48,f-.18,.66,.54,.31,blue,false)
  }
  if(bell)tower(x,y+H-.25,z,.54,2.71,true)
  else if(/浴館|澡堂|禮拜堂|書齋/.test(name))cupola(x,y+H+.41,z,Math.min(1.1,W*.33),c)
  else if(arcade||/分會/.test(name))for(const a of [-1,1])tower(x+a*(W/2-.45),y,z,.43,H+.69,false)
  else if(major||id==='market'&&index%3===0){
   const cloth=pick([0xb95052,0x317f85,0xdb873b,0x825586])
   for(let i=0;i<13;i++){
    const u=x+(i-6)*W*.065
    for(let j=0;j<5;j++)B(u,y+1.99-j*.042,f+.135+j*.123,W*.066,.092,.15,i%2?chalk:cloth)
    B(u,y+1.714,f+.63,W*.066,.155,.042,i%2?chalk:cloth)
   }
  }
  const board=major?label(dx,y+2.055,f+.32,rhine?name.split('・').pop().slice(0,7):kind==='lot'?'待售 · '+name:key==='b_maid_cafe'&&!cells.some(c=>c.kind==='lm_maid_cafe')?'米米红茶店':name):null
  if(board)board.scale.set(.91,.91,1)
  roofs.push({start,end:boxes.length,x,z,w:W,f,h:H,name,board,arcade:true,cap:finish()})
 }
 function lamp(x,y,z){
  B(x,y+.84,z,.074,1.68,.074,navy)
  B(x,y+.17,z,.23,.34,.23,limestone)
  B(x,y+1.77,z,.22,.35,.22,light)
  for(const a of [-1,1])B(x+a*.116,y+1.77,z+.11,.031,.37,.039,bronze)
  drum(x,y+1.94,z,.247,.024,.24,navy,6)
  lamps.push([x,z,y+1.76])
 }
 function market(x,y,z,i){
  const c=[0xc15554,0xea9d41,0x427a84,0xac5476][i%4],start=boxes.length
  for(const a of [-1,1])B(x+a*.72,y+.84,z-.39,.056,1.68,.06,wood)
  for(let j=-5;j<=5;j++){
   const u=x+j*.149
   for(let k=-4;k<=4;k++)B(u,y+2.05-Math.abs(k)*.095,z-.57+k*.132,.151,.122,.15,j%2?c:chalk)
   B(u,y+1.58,z-.027,.149,.17,.055,j%2?c:chalk)
   B(u,y+.34,z-.49,.146,.68,.46,bronze)
   for(let k=0;k<2;k++)B(u,y+.735+rand()*.075,z-.46+k*.107,.117,.13,.127,j<0?0xa33e34:0xe4a836,rand())
  }
  roofs.push({x,z:z-.51,w:1.7,h:2,f:z,start,end:boxes.length,name:'市集',arcade:true})
 }
 function garden(x,y,z,i){
  const tall=i%3!==0
  trees.push([x,z,tall?3.35+rand()*.85:2.35+rand()*.5,tall?4:3,y])
  drum(x,y,z,.41,.43,.23,limestone,10)
  drum(x,y+.23,z,.38,.35,.11,0x598140,10)
 }
 const pave=[0xc5ad95,0xdcc5a6,0xe2cbae,0xd6b999]
 const water=0x23788d
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const cell=cells[j*w+i],k=cell.kind,x=i-16,z=j-10,y=floor(z)
  if(cell.bldg){
   const {id:key,name,part}=cell.bldg
   if(!lots.has(key))lots.set(key,{x0:x,x1:x,z0:z,z1:z,name,key})
   const l=lots.get(key)
   l.x0=Math.min(x,l.x0);l.x1=Math.max(x,l.x1);l.z1=z
   if(part==='door'){l.door=x;l.kind=k}
  }
  if(k==='water'){
   B(x,y-.285,z,1.005,.09+Math.abs(floor(z-.5)-floor(z+.5)),1.005,water)
   continue
  }
  const stairs=floor(z-.5)!==floor(z+.5)
  const lawn=['tree','grass','plant','bush'].includes(k)
  const N=stairs?6:2
  for(let t=0;t<N;t++){
   const v=z-.5+(t+.5)/N,Y=floor(v)
   const col=lawn?pick([0x778847,0x899e56,0x72894a]):stairs?pick(stone):pick(pave)
   B(x,(Y-.66)/2,v,.999,Y+.66,1/N,col)
   if(rhine&&stairs&&k==='carpet'){
    B(x,Y+.017,v,1,.026,1/N,0x8d2430)
    if(i===15||i===18)B(x+(i===15?-.41:.41),Y+.038,v,.053,.02,1/N,gold)
   }
   if(stairs)B(x,Y-.018,v+.5/N,.993,.043,.043,limestone)
   else if(!lawn&&!cell.bldg){
    const off=t?.22:-.17
    for(let a of [-1,1])B(x+off/2+a*.25,Y+.006,v,.496-a*off,.015,.492,k==='bridge'?chalk:pick(pave))
   }
  }
  if(cell.bldg)continue
  if(rhine&&k==='wall'&&stairs){
   const high=Math.max(floor(z-1),floor(z+1),y)
   B(x,high*.5,z,1,high+.27,1.005,limestone)
   B(x,high+.17,z,1,.105,1.08,chalk)
   if(i%3===0)B(x,high+.35,z,.29,.39,.31,stone[1])
   continue
  }
  if(rhine&&k==='wall'){
   B(x,y+.47,z,.98,.94,.98,limestone);B(x,y+.97,z,1,.12,1,shadow)
  }
  if(rhine&&id==='noble'&&k==='plant'){
   B(x,y+.21,z,1,.42,.98,0x395338)
   B(x,y+.44,z,.99,.069,.97,0x718331)
  }
  if(rhine&&!stairs&&k==='carpet')B(x,y+.026,z,.97,.02,.98,0x902335)
  if(k==='well'){
   drum(x,y,z,.43,.46,.65,limestone);drum(x,y+.65,z,.352,.352,.02,water)
   for(const a of [-1,1])B(x+a*.4,y+.99,z,.07,1.03,.082,wood)
   roof(x,y+1.48,z,.88,.64,.37,0xb6442e,false)
  }else if(k==='fence'){
   for(const a of [-1,1]){
    B(x,y+.37,z+a*.4,.1,.74,.11,wood)
    B(x,y+.41+a*.15,z,.062,.116,.99,bronze)
   }
  }else if(k==='manor'){
   B(x,y+.83,z,.24,1.66,.23,chalk);drum(x,y+1.66,z,.255,.05,.33,gold)
   label(x,y+1.43,z+.184,'宅邸').scale.set(.6,.7,1)
  }
  if(k==='bridge'&&id==='harbor'&&j>=13&&j<=15){
   const a=cells[j*w+i-1].kind==='bridge'?1:-1
   const u=x+a*.47
   B(u,y+.12,z,.13,.24,1,limestone)
   for(let n=-1;n<=1;n++)B(u,y+.346,z+n*.333,.093,.335,.092,chalk)
   B(u,y+.543,z,.167,.085,1.01,chalk)
   if(j!==14)lamp(u,y,z)
  }
  if(k==='bridge'&&j===0){
   B(x,y-.12,z-1.53,1,.24,2.08,limestone)
  }
  if(rhine&&id==='avenue'&&j===1&&Math.abs(x-axis)<7.5&&k==='rampart'){
   const height=Math.abs(x-axis)<3?.48:1.02
   B(x,y+height/2,z,1,height,1,limestone)
   B(x,y+height,z,1,.09,1.15,chalk)
   continue
  }
  if(rhine&&j===1&&Math.abs(x-axis)<2.1&&k==='rampart'&&['gate','noble'].includes(id)){
   B(x,y+.24,z,1,.48,1,limestone)
   continue
  }
  if(k==='rampart'||k==='battlement'){
   const H=rhine&&j<3?3.9:j===1?2.65:j===h-2?.47:1.06
   if(j===h-2&&i%2===0&&Math.abs(x-axis)>1.55){
    arc(x,-.19,z+.518,0,.443,shadow)
    arc(x,-.19,z+.525,.442,.544,stone)
   }
   B(x,y+H/2,z,.998,H,.94,pick(stone));B(x,y+H,z,1,.13,1.02,chalk)
   if(rhine&&j<3)B(x,y+H+.25,z,.52,.44,.8,limestone)
   if((i+j)%4===0){
    B(x,y+H*.5,z,.55,H+.45,1.07,limestone);B(x,y+H+.26,z,.65,.132,1.12,chalk)
    if(j!==h-2&&j!==1)lamp(x,y+H+.29,z)
   }
  }else if(k==='tree')garden(x,y,z,i+j)
  else if(k==='bush'||k==='plant')raised(y,()=>flowers(x,z,.85))
  else if(k==='stall')market(x,y,z,dawn?i+(j>>1):i)
  else if(k==='board'){
   B(x,y+.56,z,.13,1.12,.13,wood);label(x,y+1.21,z+.09,'委托公告').scale.set(.65,.83,1)
  }else if(k==='fountain'&&cells[j*w+i-1].kind!=='fountain'){
   drum(x+.5,y,z,.81,.89,.36,limestone);drum(x+.5,y+.364,z,.77,.77,.027,water)
   drum(x+.5,y+.4,z,.23,.09,.68,chalk);drum(x+.5,y+1.08,z,.19,.48,.14,gold)
   drum(x+.5,y+1.22,z,.43,.43,.017,water)
   for(let n=0;n<12;n++)B(x+.5+.453*Math.sin(n*tau/12),y+.816,z+.453*Math.cos(n*tau/12),.029,.851,.034,0x80c7db)
  }else if(k==='chest'||k==='crate'||k==='cart'){
   B(x,y+.24,z,.72,.48,.49,bronze)
   for(let a of [-1,1])B(x+a*.226,y+.247,z,.058,.51,.51,k==='chest'&&!cell.done?gold:wood)
   if(k==='cart')for(let a of [-1,1])arc(x+a*.34,y+.18,z+.26,.102,.173,wood,tau)
  }else if(k==='barrel')raised(y,()=>tub(x,z))
 }
 finish()
 for(const [i,l] of Array.from(lots.values()).entries())house(l,i)
 // The Holy Ring skyline is seen across the northern canal from the pilgrims' gate.
 if(id==='pilgrim'){
  const y=floor(north),z=north-5
  basilica(axis,y,z+1.55,true)
  B(axis,y*.5,z,27,y,4.35,limestone)
  // Paired walled gardens behind the arcades.
  for(const a of [-1,1]){
   const u=axis+a*9.32
   B(u,y-.3,z-4,9,.61,5,0x77944d)
   B(u,y+.05,z-4,4.26,.16,2.38,chalk)
   B(u,y+.15,z-4,3.98,.06,2.1,water)
   for(const side of [-1,1]){
    B(u+side*2.65,y+.21,z-4,.51,.47,3.14,0x497245)
    garden(u+side*3.4,y,z-4,1)
   }
  }
  for(const a of [-1,1]){
   for(let k=0;k<5;k++)opening(axis+a*(6.67+k*1.18),y+.09,z+1.42,.438,2.63,true)
   B(axis+a*9.15,y+1.56,z,6.46,3.17,2.63,chalk)
   roof(axis+a*9.15,y+3.16,z,6.53,2.68,.92,blue,true)
   tower(axis+a*12.52,y,z,.8,4.51,a===1)
  }
 }
 for(let j=0;j<36;j++)trees.push([axis-26+j*1.5,north-10-rand()*4,7+rand()*7,j%3])
 for(const a of [-1,1]){
  const x=axis+a*(w/2+1)
  for(let j=-1;j<h;j++){
   const z=j-10
   B(x,floor(z)-.29,z,3.11,.1+Math.abs(floor(z-.5)-floor(z+.5)),1.01,water)
   B(x+a*3.9,(floor(z)-.85)*.5,z,4.82,floor(z)+.85,1.01,0x708549)
  }
  for(let j=0;j<21;j++)trees.push([x+a*(3+rand()*2),north-2+j*1.55,5+rand()*5,j%3,floor(north-2+j*1.55)])
  for(let j=0;j<8;j++){
   const z=north+j*.23,Y=floor(north)-.08-j*.036
   B(x,Y-.3,z,1.68,.61,.29,water)
   for(let n=0;n<13;n++){

    B(x+rand()*1.54-.77,Y-.33,z+.157,.051,.29,.04,0xbde2db)

   }
  }
 }
 for(const [i,c] of cells.entries()){
  const x=i%w-16,z=Math.floor(i/w)-10,y=floor(z)
  if(c.kind==='link'&&!c.bldg||c.kind==='gate'){
   const across=x< -13||x>w-19
   for(let a of [-1,1]){
    const u=across?x:x+.5+a*1.21,v=across?z+.5+a*1.23:z
    lamp(u,y,v)
   }
   if(c.link){
    const target=c.link.area.split('/')[1]
    const title=rhine?{sm_rhineburg_sewer:'下水道',sm_rhineburg_ramparts:'城墙',gate:'城门兵营区',lower:'下城区',avenue:'帝国大道',noble:'贵族区',palace:'皇宫'}[target]:{palace:'王城',sm_soriel_belltower:'钟楼',pilgrim:'朝圣者区',market:'商街',harbor:'圣河渡口',sanctum:'圣殿区'}[target]
    if(target==='palace'&&dawn){
     label(axis,y+2.8,z-1.12,title).scale.set(.76,.88,1)
    }else if(title){
     const u=across?x:x+1.72,v=across?z-.83:z+.15
     B(u,y+.87,v,.092,1.74,.11,wood)
     label(u,y+1.68,v+.071,title).scale.set(.83,.9,1)
    }
   }
   if((across||c.kind==='gate')&&!c.link?.area.startsWith('sm/')){
    const dir=across?Math.sign(x-axis):1
    for(let n=1;n<=5;n++){
     const u=across?x+dir*n:x+.5,v=across?z+.5:z+n
     B(u,y-.17,v,across?1:2,.31,across?2:1,chalk)
     for(let a of [-1,1])B(u+(across?0:a),y+.13,v+(across?a:0),across?1:.16,.35,across?.16:1,limestone)
    }
   }
  }
 }
 B(axis,-.293,south+3.52,w+9,.104,4,water)
 B(axis,floor(north)*.5-.05,north-7,w+26,floor(north),11,0x789353)
 B(axis,-.34,south+10,w+26,.6,9,0x789353)
 if(rhine)imperial.quay()
 else if(dawn)dawn.city()
 else for(let j=0;j<2;j++){
  const z=id==='market'?5:id==='sanctum'?3:4
  if(id!=='harbor'){
   for(let n=0;n<48;n++){
    const a=n*tau/48,r=1.25+j*.22
    const u=axis+r*Math.cos(a),v=z+r*Math.sin(a)
    B(u,floor(v)+.019,v,.117,.014,.117,n%3?bronze:chalk)
   }
  }
 }
 finish()
 return {floor,trees,lamps,dusk}
}



