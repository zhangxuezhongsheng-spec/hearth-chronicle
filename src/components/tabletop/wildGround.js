import {wildSurface} from './wildSurface.js'
import * as T from 'three'

// Keep all surfaces in grid space. The height sampler is shared with collision and actors.
export function wildGround(ctx,floor){
 const {B,area,scene,climate}=ctx,{width:w,height:h,cells}=area
 let seed=Array.from(area.key).reduce((n,c)=>Math.imul(n^c.charCodeAt(0),16777619),2166136261)
 const rand=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 const pick=arr=>arr[Math.floor(rand()*arr.length)]
 const at=(i,j)=>i<0||i>=w||j<0||j>=h?'wall':cells[i+j*w].kind
 const wet=k=>['water','lava_pool','bog_mire','bridge'].includes(k)
 // Boss, loot and encounter cells inherit the surrounding terrain.
 const biome=ctx.boss?.biome
 const masonry=biome==='castle'||biome==='dungeon'
 const road=k=>!!biome&&['boss','encounter','elite','chest','trap','safe','resource','link'].includes(k)||['trail','exit','bridge','floor','castle_floor'].includes(k)
 const turf=climate?.turf??[0x879446,0x809442,0x94a24c]
 const sand=[0xc49359,0xd4a864,0xdbb978],ice=[0xd6e2eb,0xeaf1f9,0xcbdde6]
 const ash=[0x564b4b,0x695457,0x4c424a],marsh=[0x606638,0x625c38,0x697440]
 const base=({lava:ash,snow:ice,swamp:marsh,desert:sand,graveyard:[0x68634e,0x726a56,0x625d50],castle:[0x756c64,0x89817a,0x817973],dungeon:[0x484457,0x585160,0x605c68],water:[0x958462,0xa99976,0xac966e]})[biome]
 const ground=k=>base||(k==='snow'||k==='snow_tree'?ice:k==='sand'?sand:k==='ash_ground'||k==='obsidian_rock'?ash:k==='swamp_ground'||k==='rot_stump'?marsh:k==='grave_ground'?[0x68634e,0x726a56]:turf)
 const stone=climate?.family==='arid'?[0xae7147,0xbb8654,0xb07149]:[0x766555,0x85725e,0x99826a,0x857365]
 const path=({snow:[0xa5b0bf,0xc4ccda,0xd4d9e2],lava:[0x44353d,0x715751,0x805b50],castle:[0x827466,0xa79884,0xb6a68f],dungeon:[0x4e4556,0x766c7a,0x867985],graveyard:[0x5c584d,0x797665,0x87816f],swamp:[0x535234,0x878059,0x928860],water:[0xa58557,0xc8aa76,0xdaba88]})[biome]??(climate?.snow>.4?[0xb3a796,0xc8baa8,0xd4cabe]:[0xbf915e,0xd5ac77,0xd6af7a,0xc69d6b])
 wildSurface(scene,w,h,floor,at,road,ground,path,wet,masonry)
 const ripples=[],waterTiles=[]
 const waterTime={value:0}
 // A single draw call: shore tint, travelling caustics and broken reflected sky.
 function flowingWater(){
  if(!waterTiles.length)return
  const pos=[],depth=[],indices=[]
  for(const [i,j,y,bridge] of waterTiles){
   const start=depth.length
   for(const [a,b] of [[-1,-1],[-1,1],[1,1],[1,-1]]){
    pos.push(i-16+a*.5,y+.003,j-10+b*.5)
    depth.push(bridge?-.5:(!wet(at(i+a,j))||!wet(at(i,j+b)))?0:1)
   }
   indices.push(start,start+1,start+2,start,start+2,start+3)
  }
  const geo=new T.BufferGeometry()
  geo.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geo.setAttribute('riverDepth',new T.Float32BufferAttribute(depth,1))
  geo.setIndex(indices);geo.computeVertexNormals()
  const mat=new T.MeshLambertMaterial()
  mat.onBeforeCompile=shader=>{
   shader.uniforms.riverTime=waterTime
   shader.vertexShader='attribute float riverDepth; varying vec3 current;\n'+shader.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\ncurrent=vec3(position.xz,riverDepth);')
   shader.fragmentShader='varying vec3 current; uniform float riverTime;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
    vec2 p=floor(current.xy*48.)/48.;
    float u=p.x+sin(p.y*2.4+riverTime)*.036;
    float v=p.y-riverTime*.23;
    float f=sin(u*7.+v*15.)+sin(u*15.-v*21.)+.6*sin(u*25.+v*34.);
    float eddy=sin(u*4.+sin(v*8.))+sin(v*5.+u*4.);
    float d=clamp(current.z+.048*f+.08*eddy,0.,1.);
    vec3 water=mix(vec3(.103,.385,.30),vec3(.009,.118,.156),floor(d*8.)*.125);
    water+=vec3(.035,.062,.078)*step(1.14,f);
    water+=vec3(.34,.38,.32)*step(2.02,f)*step(.13,eddy);
    diffuseColor.rgb=water*(current.z<0.?.46:1.);
   `)
  }
  const mesh=new T.Mesh(geo,mat)
  mesh.receiveShadow=true
  scene.add(mesh)
 }

 const dirs=[[1,0],[-1,0],[0,-1],[0,1]]
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
  const x=i-16,z=j-10,y=floor(z,x),k=at(i,j)
  const land=ground(k),lane=road(k)
  const line=(a,b)=>floor(z+b,x+a)
  const dx=2*Math.max(Math.abs(line(.5,0)-y),Math.abs(line(-.5,0)-y)),dz=2*Math.max(Math.abs(line(0,.5)-y),Math.abs(line(0,-.5)-y))
  if(wet(k)){
   const lava=k==='lava_pool',bog=k==='bog_mire'
   const surface=y-(area.location==='rivervale'?.41:.16)
   B(x,surface-.65,z,1.003,1.3,1.003,lava?0xd2471f:bog?0x435744:0x287e8b)
   if(!lava&&!bog){
    waterTiles.push([i,j,surface,k==='bridge'])
    for(let s=0;s<4;s++){
     const u=x+(s-1.5)*.25
     for(let n=0;n<2;n++){
      const v=z+rand()*.87-.435
      const p=rand()*6.28
      ripples.push([u,surface+.017,v,p,n?0x58aba4:0x378d94])
      if(j===15&&area.location==='rivervale')B(u,surface+.013,v,.057,.013,.093,n?0xcda367:0x80aaa1)
     }
    }
   }
   for(let n=0;n<7;n++){
    const u=x+rand()*.8-.4,v=z+rand()*.96-.48
    B(u,surface+.004,v,.04+rand()*.24,.008,.02+rand()*.07,pick(lava?[0xff8726,0xf65c21]:bog?[0x5a7146,0x586950]:[0x419d9f,0x61b3ac,0x267080]))
    if(!n||n===1)ripples.push([u,surface+.022,v,rand()*6,lava?0xffb83c:bog?0x9baa66:0xcdf6e7])
   }
   if(k==='bridge'){
    const across=at(i+1,j)==='bridge'||at(i-1,j)==='bridge'||wet(at(i,j+1))&&wet(at(i,j-1))
    const valley=area.location==='rivervale'&&across
    if(valley&&(j===14||j===4)){
     // Both halves are sampled in the same bridge-local frame, with a single crown.
     const side=at(i-1,j)==='bridge'?1:-1
     const sideX=side*.5
     const beam=(u,b,v,l,q,d,c,a=0)=>B(x+u-sideX,y+b,z+v,l,q,d,c,a)
     if(j===14){
      const marble=0xe2c39c,slate=0x6b5a4a,bronze=0x54392c
      for(let m=0;m<7;m++){
       const u=side*(m+.5)/7
       for(let a=-2;a<=2;a++)beam(u,-.035,a*.188,.141,.092,.186,pick([0xc39774,0xd4b388,0xdab998,0xc89b7a]))
       for(const s of [-1,1]){
        const v=s*.485
        beam(u,-.08*u*u,v,.145,.055+.16*u*u,.098,slate)
        beam(u,-.07-.16*u*u,v,.154,.146,.134,m?pick(stone):marble,-.31*u)
        beam(u,-.055-.161*u*u,s*.56,.154,.095,.033,m?0xc89f76:marble,-.31*u)
        beam(u,.038,v,.142,.104,.095,0xbb9570)
        beam(u,.266,v,.145,.051,.08,marble)
        if(m%2)beam(u,.155,v,.049,.195,.048,0xbb916b)
       }
      }
      for(const s of [-1,1]){
       const u=side*.914,v=s*.49
       beam(u,-.219,v,.23,.48,.26,slate)
       for(const [Y,L,H,c] of [[.02,.23,.13,slate],[.17,.164,.27,0xc29a76],[.32,.21,.077,marble],[.38,.158,.047,bronze],[.495,.11,.19,0xffd575],[.60,.18,.038,bronze],[.64,.11,.046,bronze],[.68,.049,.057,0xc78e42]])beam(u,Y,v,L,H,L,c)
       for(const a of [-1,1])for(const b of [-1,1])beam(u+a*.057,.492,v+b*.057,.015,.192,.015,bronze)
      }
     }else{
      for(let m=0;m<8;m++){
       const u=side*(m+.5)/8
       beam(u,-.033,0,.113,.078,.85+rand()*.07,pick([0x875439,0xa6774a,0xb2865a,0x715038]))
       for(const s of [-1,1]){
        const v=s*.397,b=.26+.28*u*u
        beam(u,b,v,.14,.032,.035,0x9d713d,.55*u)
        beam(u,-.052,v,.14,.047,.046,0x5b3b23)
        if(m%2){
         beam(u,b*.5,v,.023,b,.026,0xc09c62)
         beam(u,b,v,.051,.058,.056,0xd4ab6e)
         beam(u,.015,v,.044,.041,.06,0x60472e)
        }
        if(m===7){
         beam(u,.106,v,.103,1.11,.111,0x603a29)
         for(let l=0;l<4;l++)beam(u,.46+l*.033,v,.119,.022,.128,0xe1b576)
        }
       }
      }
     }
     continue
    }
    const plank=(u,b,v,l,q,d,c)=>B(x+(across?u:v),y+b,z+(across?v:u),across?l:d,q,across?d:l,c)
    for(let a=-3;a<=3;a++){
     plank(a/7,-.05,0,.137,.114,1.03,pick([0xb77a49,0x94603f,0x9e704d,0xc28c5c]))
     for(const s of [-1,1])plank(a/7,.011,s*.36,.031,.014,.03,0x543c2d)
    }
    for(const s of [-1,1]){
     plank(0,-.132,s*.38,1,.15,.126,0x59392a)
     if(valley){
      const edge=at(i-1,j)==='bridge'?.451:-.451
      plank(edge,.054,s*.47,.092,1.03,.11,0x5f3b26)
      plank(edge,.55,s*.47,.122,.079,.138,0xc29256)
      for(let l=0;l<3;l++)plank(edge,.36+.041*l,s*.47,.115,.028,.13,0xd4a15e)
      for(let l=-3;l<=3;l++)plank(l/7,.012,s*.18,.012,.005,.16+.051*Math.cos(l),0x76482e)
     }
     if(at(i+(across?0:s),j+(across?s:0))!=='bridge'){
      plank(0,.29,s*.5,1,.065,.068,0x925933)
      plank(0,.14,s*.5,1,.034,.042,0x75452d)
      plank(0,-.05,s*.5,.105,.92,.11,0x57382a)
      plank(0,.36,s*.5,.119,.064,.126,0xc89153)
     }
    }
   }
   continue
  }
  const steps=lane&&Math.max(dx,dz)>.27&&Math.min(dx,dz)<.12
  if(steps){
   const along=dx>dz
   for(let r=-2;r<=2;r++){
    const u=along?r*.2:0,v=along?0:r*.2
    B(x+u,line(u,v)-.047,z+v,along?.197:.89,.19,along?.89:.197,pick([0xbda588,0xd0b499,0xb29a7b]))
   }
  }
  for(const [a,b] of dirs)if(wet(at(i+a,j+b))){
   B(x+a*.45,y-.48,z+b*.45,a?.1:1,.94,b?.1:1,pick(stone))
  }
  for(const [a,b] of dirs){
   const adjacent=at(i+a,j+b)
   const shore=wet(adjacent)&&adjacent!=='bridge'
   if(!shore)continue
   for(let n=0;n<5;n++){
    const t=(n-2)*.19,u=a*.46+b*t,v=b*.46+a*t
    const Y=line(u,v)
    const size=.105+rand()*.16
     B(x+u,Y-.16,z+v,size,.26+rand()*.16,size,pick(stone))
     if(adjacent==='water')B(x+u+a*.14,floor(z+b,x+a)-(area.location==='rivervale'?.395:.145),z+v+b*.14,.085+rand()*.086,.017,.049,0xbee3cf)
   }
  }
 }
 // Continue the forest floor as a welded skirt. Keep river mouths open.
 const positions=[],colors=[],faces=[]
 const border=(u,v)=>{
  const x=u-16,z=v-10,i=Math.max(0,Math.min(w-1,Math.round(u))),j=Math.max(0,Math.min(h-1,Math.round(v)))
  const d=Math.max(-u-.5,u-w+.5,-v-.5,v-h+.5,0)
  const k=at(i,j),water=wet(k)
  const wave=Math.sin(x*.74+z*.39)*.53+Math.sin(z*1.25-x*.18)*.29
  const Y=water?(area.location==='rivervale'?-.41:-.16):floor(z,x)-.035+Math.min(1,d/3)*(wave*.7-.24)
  const c=new T.Color(water?0x287e8b:pick(ground(k))).multiplyScalar(Math.max(.26,1-d*.068)+wave*.12)
  positions.push(x,Y,z);colors.push(c.r,c.g,c.b)
  if(!water&&d>=1&&d<12&&rand()<.19){
   const height=(.13+rand()*.63)*(d>4?1.56:1)
   const base=pick(ground(k))
   for(let n=0;n<3;n++){
    const l=height*(1.35-n*.32)
    B(x,Y+height*(n*.27-.07),z,l,height*.51,l*.89,new T.Color(base).multiplyScalar(.36+n*.16).getHex(),wave*.24)
   }
  }
 }
 const margin=26,stride=w+2*margin+1
 for(let j=-margin;j<=h+margin;j++)for(let i=-margin;i<=w+margin;i++){
  const n=positions.length/3
  border(i-.5,j-.5)
  if(i>-margin&&j>-margin&&!(i>0&&j>0&&i<=w&&j<=h))faces.push(n-stride-1,n-1,n,n-stride-1,n,n-stride)
 }
 const apron=new T.BufferGeometry()
 apron.setAttribute('position',new T.Float32BufferAttribute(positions,3))
 apron.setAttribute('color',new T.Float32BufferAttribute(colors,3))
 apron.setIndex(faces);apron.computeVertexNormals()
 const verge=new T.Mesh(apron,new T.MeshLambertMaterial({vertexColors:true}))
 verge.receiveShadow=true
 scene.add(verge)
 flowingWater()
 if(!ripples.length)return {update(){}}
 const foam=new T.InstancedMesh(new T.BoxGeometry(),new T.MeshLambertMaterial(),ripples.length)
 foam.frustumCulled=false
 scene.add(foam)
 const matrix=new T.Matrix4()
 ripples.forEach((r,i)=>foam.setColorAt(i,new T.Color(r[4])))
 const update=t=>{
  waterTime.value=t
  ripples.forEach(([x,y,z,p],i)=>{
   const f=t*1.7+p,travel=((t*.4+p)%1)-.5
   foam.setMatrixAt(i,matrix.makeScale(.122+.1*Math.sin(f),.012,.026).setPosition(x+.072*Math.cos(f),y,z+travel*.17))
  })
  foam.instanceMatrix.needsUpdate=true
 }
 update(0)
 return {update}
}

