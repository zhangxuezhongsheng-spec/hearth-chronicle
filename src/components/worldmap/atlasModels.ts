import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

// A single vertex-coloured mesh per species keeps the forest instanced.
function tint(g: THREE.BufferGeometry, hex: string, gradient = 0) {
  const p=g.getAttribute('position')
  const colors=new Float32Array(p.count*3)
  const base=new THREE.Color(hex)
  for(let i=0;i<p.count;i++){
    base.clone().multiplyScalar(Math.max(.4,1+p.getY(i)*gradient)).toArray(colors,3*i)
  }
  g.setAttribute('color',new THREE.BufferAttribute(colors,3))
  return g
}

function assemble(parts: THREE.BufferGeometry[]){
  const flat=parts.map(g=>{
    const part=g.index ? g.toNonIndexed() : g
    part.deleteAttribute('uv')
    return part
  })
  return mergeGeometries(flat)
}

// Alternating long and short boughs, with a drooping edge and an enclosed underside.
export function firTier(radius:number,height:number,phase:number){
  const v:number[]=[]
  const point=(i:number)=>{
    const a=i*Math.PI/8+phase
    const r=radius*(i%2 ? .61 : .95+.14*Math.sin(i*7+phase))
    return [Math.cos(a)*r,height*(i%2 ? -.19 : -.39+.08*Math.cos(3*a)),Math.sin(a)*r]
  }
  for(let i=0;i<16;i++){
    const a=point(i), b=point(i+1)
    v.push(0,height*.54,0,...b,...a,0,-height*.36,0,...a,...b)
  }
  const g=new THREE.BufferGeometry()
  g.setAttribute('position',new THREE.Float32BufferAttribute(v,3))
  g.computeVertexNormals()
  return g
}

export function woodland(kind:'pine'|'oak'|'cedar'|'shrub'){
  const parts:THREE.BufferGeometry[]=[]
  const conifer=kind==='pine'||kind==='cedar'
  parts.push(tint(new THREE.CylinderGeometry(.048,.098,.84,6).translate(0,-.13,0),'#65442b'))
  if(conifer){
    const colors=kind==='pine'?['#24402b','#305339','#416741','#527846','#739052']:['#18392e','#224636','#2d5741','#406549','#587c53']
    colors.forEach((color,i)=>{
      const tier=firTier((.71-i*.105)*(kind==='cedar'?1.16:1),.59-i*.042,i*1.67)
      parts.push(tint(tier,color,.72).translate(0,.005+i*.164,0))
    })
  } else {
    const bush=kind==='shrub'
    for(let i=0;i<8;i++){
      const a=i*2.4, r=i===7?0:.41-.018*i
      const g=new THREE.IcosahedronGeometry(.38+.052*Math.cos(4*i),0)
      g.rotateY(a).rotateX(i*.74).scale(1,bush ? .75 : 1,1)
      // Retain the smooth radial normals while breaking up each crown silhouette.
      const p=g.getAttribute('position')
      for(let k=0;k<p.count;k++){
        const x=p.getX(k), y=p.getY(k), z=p.getZ(k)
        const v=1+.135*Math.sin(16*x+7*z+i)*Math.cos(17*y-4*z)
        p.setXYZ(k,x*v,y*v,z*v)
      }
      parts.push(tint(g,['#405427','#4d6832','#567336','#698442','#759040','#587837','#69883a','#85a64e'][i]!,1)
        .translate(r*Math.cos(a),(bush?-.24:.005)+i*.065,r*Math.sin(a)))
    }
  }
  return assemble(parts)
}

export function crag(snow:boolean,red=false){
  const parts:THREE.BufferGeometry[]=[]
  for(let j=0;j<3;j++){
    const g=new THREE.CylinderGeometry(.094,j===0?1.19:.71,j===0?1.69:1.16,10,5,false)
    const p=g.getAttribute('position')
    const colors=new Float32Array(p.count*3)
    for(let i=0;i<p.count;i++){
      const x=p.getX(i),z=p.getZ(i),y=p.getY(i)
      const a=Math.atan2(x,z)
      const ridge=1+.22*Math.sin(4*a+j)+.08*Math.cos(3*a+y*9)
      const h=y-.16-j*.081+Math.min(.11,Math.hypot(x,z)*.15)*Math.cos(3*a+j)
      p.setXYZ(i,x*ridge+.19*y+.43*j*Math.cos(j*3),h,z*ridge+.25*j*Math.sin(j*2))
      const c=new THREE.Color(red?'#724534':'#766e60')
      c.multiplyScalar(.88+h*.38+.16*Math.cos(4*a))
      if(snow) c.lerp(new THREE.Color('#e0e6e6'),THREE.MathUtils.smoothstep(h+.18*Math.sin(a*3+j),-.092,.34))
      c.toArray(colors,3*i)
    }
    g.setAttribute('color',new THREE.BufferAttribute(colors,3))
    const rock=g.toNonIndexed()
    rock.computeVertexNormals()
    parts.push(rock)
  }
  return assemble(parts)
}

export function viaduct(){
  const parts:THREE.BufferGeometry[]=[]
  const block=(x:number,y:number,z:number,w:number,h:number,d:number,color:string)=>
    parts.push(tint(new THREE.BoxGeometry(w,h,d).translate(x,y,z),color))
  block(0,-.035,0,1,.09,.59,'#967d60')
  for(let i=0;i<10;i++)block((i-4.5)*.1,.019,0,.098,.025,.49,i%3?'#b49770':'#a58867')
  for(const side of [-1,1]){
    block(0,.06,side*.27,1,.102,.055,'#89765e')
    block(0,.12,side*.27,1,.024,.071,'#c0ab86')
    block(side*.45,-.24,0,.105,.41,.57,'#695744')
  }
  return assemble(parts)
}

export function cottage(){
  const parts=[tint(new THREE.BoxGeometry(1,1,1),'#d7c49f')]
  for(const sign of [-1,1]){
    parts.push(tint(new THREE.BoxGeometry(.23,.56,.04).translate(.14,-.22,sign*.5),'#593b23'))
    parts.push(tint(new THREE.BoxGeometry(.04,.25,.21).translate(sign*.5,.045,0),'#43382a'))
    parts.push(tint(new THREE.BoxGeometry(1.08,.06,1.08).translate(0,sign*.46,0),'#745236'))
  }
  parts.push(tint(new THREE.BoxGeometry(.14,.53,.15).translate(.27,.62,.22),'#86634b'))
  return assemble(parts)
}
