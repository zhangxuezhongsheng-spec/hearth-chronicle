import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const scratchSorielColor = new THREE.Color()
let cachedCompactSorielGeo: THREE.BufferGeometry | null = null

/** 取得並快取遠中景（L1/L2）聖都索瑞爾大聖堂精簡合併幾何體（供 WorldAtlas3D 跨次開啟瞬時復用） */
export function getCachedCompactSoriel(): THREE.BufferGeometry {
  if (!cachedCompactSorielGeo) {
    cachedCompactSorielGeo = sorielSanctuary(true)
  }
  return cachedCompactSorielGeo
}

// Four distinct silhouettes share one draw call and fade with the city.
export function sorielSanctuary(compact=false, gates:readonly number[]=[]) {
  const parts: THREE.BufferGeometry[]=[]
  const ivory=0xe9e1cb, stone=0xb9ac94, gold=0xe1ad42, blue=0x2c546a, glass=0x173249
  function place(g:THREE.BufferGeometry,c:number,x:number,y:number,z:number,a=0){
    const p=g.index?g.toNonIndexed():g
    p.rotateY(a).translate(x,y,z)
    p.deleteAttribute('uv')
    const count=p.getAttribute('position').count
    scratchSorielColor.setHex(c)
    const cr=scratchSorielColor.r, cg=scratchSorielColor.g, cb=scratchSorielColor.b
    const rgb=new Float32Array(count*3)
    for(let i=0;i<rgb.length;i+=3){rgb[i]=cr;rgb[i+1]=cg;rgb[i+2]=cb}
    p.setAttribute('color',new THREE.BufferAttribute(rgb,3))
    parts.push(p)
  }
  const box=(x:number,y:number,z:number,w:number,h:number,d:number,c:number,a=0)=>
    place(new THREE.BoxGeometry(w,h,d),c,x,y,z,a)
  const drum=(x:number,y:number,z:number,r:number,h:number,c:number,n=24)=>
    place(new THREE.CylinderGeometry(r,r,h,n),c,x,y,z)
  const halo=(x:number,y:number,z:number,r:number)=>
    place(new THREE.TorusGeometry(r,.024,6,28),gold,x,y,z)
  const dome=(x:number,y:number,z:number,r:number,c:number)=>{
    place(new THREE.SphereGeometry(r,24,10,0,Math.PI*2,0,Math.PI/2).scale(1,1.18,1),c,x,y,z)
    drum(x,y,z,r*1.04,.054,gold)
    drum(x,y+r*1.18,z,.029,.15,gold,8)
  }
  const tower=(x:number,z:number,h:number,r:number)=>{
    drum(x,h/2,z,r,h,ivory,8)
    for(const level of [.08,.49,.78,.99])drum(x,h*level,z,r*1.17,.061,level===.99?gold:stone,8)
    for(let j=0;j<8;j++){
      const a=(j+.5)*Math.PI/4
      box(x+.93*r*Math.sin(a),h*.887,z+.93*r*Math.cos(a),r*.38,.14*h,.014,glass,a)
    }
    place(new THREE.ConeGeometry(r*1.25,r*2.7,8),blue,x,h+1.35*r,z)
    halo(x,h+2.7*r+.075,z,.081)
  }
  // Raised rotunda with twelve bays, gilded dome and a stepped south portico.
  drum(0,.047,0,1.02,.094,stone,32)
  drum(0,.11,0,.91,.08,ivory,32)
  drum(0,.49,0,.66,.72,ivory)
  drum(0,.85,0,.73,.085,stone)
  drum(0,1,0,.52,.27,blue)
  for(let i=0;i<12;i++){
    const a=i*Math.PI/6
    const x=Math.sin(a), z=Math.cos(a)
    box(x*.661,.51,z*.661,.125,.45,.025,glass,a)
    drum(.71*Math.sin(a+.26),.49,.71*Math.cos(a+.26),.043,.69,ivory,8)
    drum(x*.52,1,z*.52,.034,.28,gold,8)
  }
  dome(0,1.15,0,.568,gold)
  halo(0,1.997,0,.158)
  tower(-.88,-.66,1.85,.21)
  tower(.88,-.66,1.85,.21)
  if(!compact){
    // Each gilded rib follows the ellipsoid rather than a straight cone.
    for(let j=0;j<12;j++){
      const a=j*Math.PI/6, x=Math.sin(a), z=Math.cos(a)
      const path=Array.from({length:13},(_,k)=>{
        const b=k*Math.PI/24
        return new THREE.Vector3(x*.57*Math.cos(b),1.15+.672*Math.sin(b),z*.57*Math.cos(b))
      })
      place(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(path),16,.012,5,false),0xffda7a,0,0,0)
      box(x*.68,.51,z*.68,.013,.46,.012,gold,a)
      box(x*.68,.56,z*.68,.127,.017,.012,gold,a)
      place(new THREE.TorusGeometry(.064,.013,5,12,Math.PI),gold,x*.668,.733,z*.668,a)
      for(const side of [-1,1]){
        const dx=side*.88
        box(dx+.198*x,1.15,-.66+.198*z,.048,.39,.018,glass,a)
        if(j===0) drum(dx,1.39,-.66,.24,.039,gold,12)
      }
    }
    // Match the 18 stone wall segments and keep all gateway openings clear.
    const r=5.4*1.44*.46
    for(let i=0;i<18;i++){
      const a=i*Math.PI/9, b=a+Math.PI/9
      for(let j=1;j<7;j++){
        const x=r*(Math.cos(a)+(Math.cos(b)-Math.cos(a))*j/7)
        const z=r*(Math.sin(a)+(Math.sin(b)-Math.sin(a))*j/7)
        if(gates.some(g=>Math.cos(g)*x+Math.sin(g)*z>0 && Math.abs(Math.sin(g)*x-Math.cos(g)*z)<.46)) continue
        box(x,.47,z,.091,.084,.145,ivory,Math.PI/2-(a+b)/2)
      }
    }
    for(let i=0;i<5;i++) box(0,.017+i*.031,1.19-i*.077,.77-i*.045,.036,.09,ivory)
    for(const x of [-.24,-.105,.105,.24]) drum(x,.394,.866,.029,.51,ivory,8)
    box(0,.671,.844,.64,.068,.34,stone)
    place(new THREE.ConeGeometry(.46,.19,4).scale(1,1,.61),blue,0,.8,.84,Math.PI/4)
    halo(0,.746,1.125,.067)
    // Court of Judgment: paired semicircular arcades opening onto the processional way.
    for(const side of [-1,1]){
      for(let i=0;i<13;i++){
        const a=side*(.49+i*.162)
        const x=1.48*Math.sin(a),z=1.48*Math.cos(a)
        drum(x,.212,z,.045,.424,ivory,8)
        box(x,.03,z,.26,.06,.27,stone,a)
        box(x,.45,z,.265,.076,.29,blue,a)
        box(x,.398,z,.26,.025,.28,gold,a)
        if(i<12){
          const m=a+side*.081
          place(new THREE.TorusGeometry(.119,.029,5,10,Math.PI),ivory,1.48*Math.sin(m),.253,1.48*Math.cos(m),m)
        }
      }
      drum(side*1.01,.27,.53,.19,.54,ivory,12)
      dome(side*1.01,.55,.53,.213,blue)
    }
    box(0,.34,-1.32,.86,.68,.39,ivory)
    box(0,.71,-1.32,.94,.09,.48,blue)
    halo(0,.56,-1.105,.14)
  }
  return mergeGeometries(parts)
}
