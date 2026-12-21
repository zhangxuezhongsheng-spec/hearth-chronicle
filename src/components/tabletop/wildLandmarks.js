import * as T from 'three'
import {wildCentral} from './wildCentral.js'
import {wildEast} from './wildEast.js'
import {wildSea} from './wildSea.js'
import {wildDark} from './wildDark.js'

export function wildLandmark({area,scene,boxes,climate},floor,life,site){
 if(!site)return
 const {x,z}=site,t=area.location
 const scale=.89
 const y=Math.max(...[-1,0,1].flatMap(a=>[-2,0,2].map(b=>floor(z+a,x+b))))+.03
 life.trees=life.trees.filter(([u,v,h])=>Math.abs(u-x)>2.45+h*.24||v<z-1.6||v>z+6)
 const base=new T.Matrix4().makeScale(scale,scale,scale).setPosition(x,y,z)
 const verts=[],norm=[],rgb=[]
 function model(g,u,h,v,c){
  const raw=g.toNonIndexed()
  raw.translate(u,h,v)
  const p=raw.attributes.position,n=raw.attributes.normal,col=new T.Color(c)
  for(let i=0;i<p.count;i++){
   verts.push(p.getX(i),p.getY(i),p.getZ(i));norm.push(n.getX(i),n.getY(i),n.getZ(i));rgb.push(col.r,col.g,col.b)
  }
  raw.dispose();g.dispose()
 }
 function B(u,h,v,w,b,d,c,rz=0,ry=0,rx=0){
  const m=new T.Matrix4().makeRotationFromEuler(new T.Euler(rx,ry,rz,'YXZ'))
  boxes.push([m.scale(new T.Vector3(w,b,d)).setPosition(u,h,v).premultiply(base),c])
 }
 function beam(u,h,v,U,H,V,w,c){
  const axis=new T.Vector3(U-u,H-h,V-v),len=axis.length()
  if(!len)return
  const rot=new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),axis.normalize())
  const m=new T.Matrix4().makeRotationFromQuaternion(rot).scale(new T.Vector3(w,len,w))
  boxes.push([m.setPosition((u+U)/2,(h+H)/2,(v+V)/2).premultiply(base),c])
 }
 const kit={B,beam,
  ring:(u,h,v,r,d,c)=>model(new T.TorusGeometry(r,d,6,32),u,h,v,c),
  cyl:(u,h,v,a,b,l,c,n=12)=>model(new T.CylinderGeometry(a,b,l,n),u,h,v,c),
  ball:(u,h,v,a,b,d,c)=>model(new T.SphereGeometry(1,12,8).scale(a,b,d),u,h,v,c),
  lamp:(u,h,v)=>life.lamps.push([x+scale*u,z+scale*v,y+scale*h])}
 // Natural outcrops follow the contours around each structure.
 const shore=/tidehaven|coast_ferry|coral_bay|canglue|quanzhou/.test(t)
 const scorched=/moltenhold|ashport|bloodplume|rhineburg/.test(t)
 const sand=/sunscorch|sandcastle|stilltide_oasis|jinzhang/.test(t)
 const ice=climate.snow>.35||/snowridge|ironforge|windhammer|greyrock|yinghe|qingqiu/.test(t)
 const rock=scorched?[0x392834,0x513645,0x695058]:sand?[0x975736,0xbd7442,0xe0a866]:shore?[0x48596b,0x677a81,0x95a398]:[0x625850,0x7a6d5e,0x928477]
 const cap=ice?0xc9d8e0:sand?0xd59e62:scorched?0x60484b:shore?0xc4af86:climate.turf?.[0]??0x73814b
 let seed=Array.from(t).reduce((n,c)=>n*31+c.charCodeAt(0)|0,0)
 const random=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296)
 for(let i=-4;i<=4;i++)for(let j=-2;j<=2;j++){
  const u=i*.51,v=j*.54
  const depth=Math.max(.16,(y-floor(z+v*scale,x+u*scale))/scale+.36)
  const rim=Math.abs(i)===4||Math.abs(j)===2
  const drop=rim?random()*.18:0
  B(u,-depth/2-drop,v,.53,depth,.56,rock[1])
  B(u,-.067-drop,v,.54,.13,.565,cap)
  if(!rim)continue
  for(let n=0;n<3;n++){
   const h=depth*(n+.45)/3
   const r=.31+random()*.13
   kit.ball(u,-h-drop,v+.025,r,depth*.29,r*.85,rock[Math.floor(random()*3)])
  }
  if(random()<.68){
   const green=climate.foliage?.[2]??0x56834f
   for(let a=-1;a<=1;a++)kit.ball(u+a*.15,-drop+.02,v,.17,.07+random()*.17,.17,ice?0xe2eff7:sand||shore||scorched?rock[a+1]:green)
   if(!sand&&!scorched&&!shore&&!ice)for(let a=0;a<4;a++)
    B(u+random()*.4-.2,.18-drop+random()*.08,v+.1,.06,.07,.064,a%2?0xffe9b3:0xffbd53,.6)
  }
 }
 for(const draw of [wildCentral,wildDark,wildEast,wildSea])draw(t,kit)
 if(!verts.length)return
 const geo=new T.BufferGeometry()
 for(const [name,list] of [['position',verts],['normal',norm],['color',rgb]])geo.setAttribute(name,new T.Float32BufferAttribute(list,3))
 geo.applyMatrix4(base)
 const mesh=new T.Mesh(geo,new T.MeshLambertMaterial({vertexColors:true}))
 mesh.castShadow=mesh.receiveShadow=true;scene.add(mesh)
}

