import {collections,seal,shadeMineral,type Collection} from './diceAtelier'
import { numerals } from './engravedNumerals'
/** 收藏、战斗、故事与桌面共用的多面骰。 */
import * as THREE from 'three'
import type { DiceSkinId } from '@/engine/diceSkins'

export interface PolyFaceGeom {
  normal: THREE.Vector3
  center: THREE.Vector3
  polygon: THREE.Vector3[]
  uAxis: THREE.Vector3
  vAxis: THREE.Vector3
  inradius: number
  planeOffset: number
  value: number
  /** D4 专用：三个顶角对应的点数（顺序对齐 polygon[0..2]） */
  cornerValues?: [number, number, number]
}

export interface LuxuryDieLayer {
  geometry: THREE.BufferGeometry
  materials: THREE.Material | THREE.Material[]
  baseOpacities: number[]
  renderOrder: number
  castShadow?: boolean
  receiveShadow?: boolean
}

export interface LuxuryDieVisualTemplate {
  layers: LuxuryDieLayer[]
  edgeGeometry: THREE.EdgesGeometry
  edgeColor: number
  edgeBaseOpacity: number
}

export interface ClonedDieVisual {
  root: THREE.Group
  fadeEntries: { mat: THREE.Material; baseOpacity: number }[]
  dispose: () => void
}

/** 确定性伪随机，避免每帧或重载闪烁 */
function mulberry32(seed: number) {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

/** 生成珠宝摄影棚级 PMREM 环境贴图：柔光主箱 + 暖玫瑰金／冷天青补光 + 霓虹棱镜色带 + 暖木底反射 */
export function createLuxuryDiceEnvTexture(renderer: THREE.WebGLRenderer): THREE.Texture {
  const pmrem = new THREE.PMREMGenerator(renderer)
  const envScene = new THREE.Scene()
  envScene.background = new THREE.Color(0x1b161a)

  const addPanel = (color: number, w: number, h: number, pos: [number, number, number]) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }),
    )
    mesh.position.set(...pos)
    mesh.lookAt(0, 0, 0)
    envScene.add(mesh)
  }

  // 主柔光顶箱（干净亮白微暖，给水晶和玫瑰金拉出高级镜面反射条）
  addPanel(0xfffaf0, 10, 7, [0, 10, 1.5])
  addPanel(0xffffff, 6.5, 4.5, [-5.5, 8.2, 5.2])
  // 暖玫瑰金与冷天青侧箱（塑造金属冷暖渐变）
  addPanel(0xffcfa6, 7.5, 5.2, [7.2, 5.2, 4.8])
  addPanel(0x98ceff, 7.5, 5.5, [-7.2, 5.8, -5.5])
  // 环绕霓虹棱镜色带灯条（赋予水晶与箔片逼真的虹彩折射反射）
  addPanel(0xff74d4, 5.5, 1.8, [6.8, 3.2, -5.8])
  addPanel(0x52f2ff, 5.5, 1.8, [-6.8, 2.8, 5.8])
  addPanel(0xffe678, 5.0, 1.8, [1.5, 4.0, 7.8])
  addPanel(0xb982ff, 5.2, 1.8, [-1.8, 3.6, -7.8])
  // 底部暖琥珀桌面反弹光
  addPanel(0x6e4324, 14, 14, [0, -7, 0])

  const rt = pmrem.fromScene(envScene, 0.03)
  pmrem.dispose()
  return rt.texture
}

// ============================================================================
// 1. 凸多面体半空间裁剪工具（确保内部箔片／熔焰／金砂绝不穿模，含 D4）
// ============================================================================

interface HalfPlane {
  normal: THREE.Vector3
  offset: number
}

function extractHalfPlanes(faces: readonly PolyFaceGeom[]): HalfPlane[] {
  return faces.map((f) => ({ normal: f.normal, offset: f.planeOffset }))
}

function clampInsidePolyhedron(pt: THREE.Vector3, planes: readonly HalfPlane[], margin: number): THREE.Vector3 {
  const out = pt.clone()
  for (let pass = 0; pass < 3; pass++) {
    let pushed = false
    for (const pl of planes) {
      const limit = Math.max(0.02, pl.offset - margin)
      const d = out.dot(pl.normal)
      if (d > limit) {
        out.addScaledVector(pl.normal, limit - d)
        pushed = true
      }
    }
    if (!pushed) break
  }
  return out
}

function randomPointInside(
  planes: readonly HalfPlane[],
  maxR: number,
  margin: number,
  rand: () => number,
): THREE.Vector3 {
  const p = new THREE.Vector3()
  for (let attempt = 0; attempt < 28; attempt++) {
    const u = rand() * 2 - 1
    const theta = rand() * Math.PI * 2
    const rad = Math.cbrt(rand()) * maxR
    const s = Math.sqrt(Math.max(0, 1 - u * u))
    p.set(rad * s * Math.cos(theta), rad * u, rad * s * Math.sin(theta))
    let inside = true
    for (const pl of planes) {
      if (p.dot(pl.normal) > pl.offset - margin) {
        inside = false
        break
      }
    }
    if (inside) return p.clone()
  }
  return clampInsidePolyhedron(p.multiplyScalar(0.35), planes, margin)
}

/** 根据面列表生成外偏/缩放后的通用多面体表面网格，每个面独立一个 material group，UV 严格对齐 */
function buildPolySurfaceGeometry(
  faces: readonly PolyFaceGeom[],
  normalOffset: number,
  scale = 1.0,
  d4StyleUv = false,
): THREE.BufferGeometry {
  const positions: number[] = []
  const uvs: number[] = []
  const geo = new THREE.BufferGeometry()

  // 与原有 D4 / D10 / 通用面 UV 规则完全一致
  const d4Uv: [number, number][] = [
    [0.5, 0.88],
    [0.14, 0.18],
    [0.86, 0.18],
  ]
  // 逆时针朝外风筝 UV：p0 上(0.5, 0.92) -> p1 左(0.14, 0.48) -> p2 下(0.5, 0.08) -> p3 右(0.86, 0.48)
  const kiteUv: [number, number][] = [
    [0.5, 0.92],
    [0.14, 0.48],
    [0.5, 0.08],
    [0.86, 0.48],
  ]

  faces.forEach((f, fi) => {
    const poly = f.polygon
    const n = poly.length
    const startVert = positions.length / 3

    // 计算面内每个顶点的 UV
    const polyUv: [number, number][] = []
    if (d4StyleUv && n === 3) {
      polyUv.push(d4Uv[0]!, d4Uv[1]!, d4Uv[2]!)
    } else if (n === 4 && faces.length === 10) {
      polyUv.push(kiteUv[0]!, kiteUv[1]!, kiteUv[2]!, kiteUv[3]!)
    } else if (n === 4 && faces.length === 6) {
      // 标准正方形四顶点映射到完整 [0,1]×[0,1]
      const half = Math.max(1e-4, f.inradius)
      for (const p of poly) {
        const rel = p.clone().sub(f.center)
        const u = 0.5 + (rel.dot(f.uAxis) / half) * 0.5
        const v = 0.5 + (rel.dot(f.vAxis) / half) * 0.5
        polyUv.push([u, v])
      }
    } else {
      const localPts = poly.map((p) => {
        const rel = p.clone().sub(f.center)
        return [rel.dot(f.uAxis), rel.dot(f.vAxis)] as const
      })
      const maxR = Math.max(1e-4, ...localPts.map(([ux, vy]) => Math.hypot(ux, vy)))
      const vCenter = n === 3 ? 0.48 : 0.5
      for (const [ux, vy] of localPts) {
        polyUv.push([0.5 + (ux / maxR) * 0.44, vCenter + (vy / maxR) * 0.44])
      }
    }

    // 三角扇剖分多边形（保证绕序朝向 f.normal）
    const p0 = poly[0]!.clone().multiplyScalar(scale).addScaledVector(f.normal, normalOffset)
    const p1Test = poly[1]!.clone().multiplyScalar(scale).addScaledVector(f.normal, normalOffset)
    const p2Test = poly[2]!.clone().multiplyScalar(scale).addScaledVector(f.normal, normalOffset)
    const testN = new THREE.Vector3().crossVectors(
      p1Test.clone().sub(p0),
      p2Test.clone().sub(p0),
    )
    const flip = testN.dot(f.normal) < 0

    for (let k = 1; k < n - 1; k++) {
      const iA = 0
      const iB = flip ? k + 1 : k
      const iC = flip ? k : k + 1
      for (const idx of [iA, iB, iC]) {
        const pt = poly[idx]!.clone().multiplyScalar(scale).addScaledVector(f.normal, normalOffset)
        positions.push(pt.x, pt.y, pt.z)
        uvs.push(polyUv[idx]![0], polyUv[idx]![1])
      }
    }

    geo.addGroup(startVert, (n - 2) * 3, fi)
  })

  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2))
  geo.computeVertexNormals()
  return geo
}

// ============================================================================

function buildAmberGlitterGeometry(
  faces: readonly PolyFaceGeom[],
  radius: number,
  seed: number,
): THREE.BufferGeometry {
  const planes = extractHalfPlanes(faces)
  const rand = mulberry32(seed + 7919)
  const isD4 = faces.length === 4
  const count = isD4 ? 72 : 118
  const margin = radius * (isD4 ? 0.11 : 0.085)

  const positions: number[] = []
  const colors: number[] = []
  const cSparkGold = new THREE.Color('#fff1a6')
  const cSparkAmber = new THREE.Color('#ffb542')
  const cSparkCopper = new THREE.Color('#ff6e26')

  const n = new THREE.Vector3()
  const ax1 = new THREE.Vector3()
  const ax2 = new THREE.Vector3()

  for (let i = 0; i < count; i++) {
    const center = randomPointInside(planes, radius * 0.84, margin, rand)
    n.set(rand() * 2 - 1, rand() * 2 - 1, rand() * 2 - 1).normalize()
    const ref = Math.abs(n.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0)
    ax1.crossVectors(ref, n).normalize()
    ax2.crossVectors(n, ax1).normalize()

    const s = radius * (0.014 + rand() * 0.018)
    const pA = clampInsidePolyhedron(center.clone().addScaledVector(ax1, s), planes, margin * 0.7)
    const pB = clampInsidePolyhedron(center.clone().addScaledVector(ax1, -s * 0.5).addScaledVector(ax2, s * 0.86), planes, margin * 0.7)
    const pC = clampInsidePolyhedron(center.clone().addScaledVector(ax1, -s * 0.5).addScaledVector(ax2, -s * 0.86), planes, margin * 0.7)

    const col = i % 5 === 0 ? cSparkGold : i % 3 === 0 ? cSparkAmber : cSparkCopper
    positions.push(pA.x, pA.y, pA.z, pB.x, pB.y, pB.z, pC.x, pC.y, pC.z)
    colors.push(col.r, col.g, col.b, col.r, col.g, col.b, col.r, col.g, col.b)
  }

  const geo = new THREE.BufferGeometry()
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3))
  geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3))
  geo.computeVertexNormals()
  return geo
}

// ============================================================================
// 3. 超高清 512px 面贴图生成器（复古鎏金透明刻字 / 玫瑰金宝蓝流云珐琅 / 香槟金透明刻字）
// ============================================================================


type V = THREE.Vector3
function studioDie(faces:readonly PolyFaceGeom[], id:DiceSkinId, edgeGeometry:THREE.EdgesGeometry):LuxuryDieVisualTemplate {
  const wood=id==='classic_wood', rose=id==='ach_rosegold_enamel', fire=id==='ach_molten_amber'
  const ice=id==='ach_prism_crystal', ivory=id==='classic_ivory', red=id==='classic_crimson'
  const style=id in collections?id as Collection:null
  const art=style?collections[style]:null
  const glass=fire||ice, classic=!art&&!glass&&!rose&&!wood
  const layers:LuxuryDieLayer[]=[]
  const add=(geometry:THREE.BufferGeometry,materials:THREE.Material)=>{
    layers.push({geometry,materials,baseOpacities:[materials.opacity],renderOrder:layers.length,castShadow:!layers.length})
  }
  const alphabet=art?art.font:ice?numerals.quartz:rose?numerals.astral:wood?numerals.anvil:fire?numerals.ember:
    ivory?numerals.moon:red?numerals.crown:numerals.spire
  // Minkowski rounding: offset all faces of a scaled solid by the same ball radius.
  const ratio=ice?(faces.length===4?.31:faces.length===6?.21:.185):faces.length===4?.31:faces.length===6?.195:faces.length===8?.21:.165
  const ball=faces[0]!.planeOffset*ratio
  const key=(p:V)=>p.toArray().map(x=>Math.round(x*100000)).join(',')
  // Match each decorated face to one neighbour. Both sides cut the same
  // roundover, independently of polygon winding and face numbering.
  const edgeKey=(p:V,b:V)=>[key(p),key(b)].sort().join('|')
  const routes=new Set<string>()
  if(style){
    const edges=faces.map(f=>f.polygon.map((p,j)=>edgeKey(p,f.polygon[(j+1)%f.polygon.length]!))
      .sort((a,b)=>Number(b.includes(key(f.polygon[0]!)))-Number(a.includes(key(f.polygon[0]!)))))
    const matched=new Set<number>()
    function pair():boolean{
      const i=edges.findIndex((_,j)=>!matched.has(j))
      if(i<0)return true
      matched.add(i)
      for(const edge of edges[i]!){
        const j=edges.findIndex((list,k)=>!matched.has(k)&&list.includes(edge))
        if(j<0)continue
        matched.add(j);routes.add(edge)
        if(pair())return true
        matched.delete(j);routes.delete(edge)
      }
      matched.delete(i)
      return false
    }
    if(!pair())throw Error('Unpaired die faces '+faces.length)
  }
  const channel:number[]=[], recessWalls:number[]=[]
  const cutDepth=faces[0]!.inradius*(1-ratio)*.033
  const seams=new Map<string,V>()
  const pos:number[]=[], uv:number[]=[], rim:number[]=[], normals:number[]=[]
  const point=(p:V,n:V)=>p.clone().multiplyScalar(1-ratio).addScaledVector(n,ball)
  function patch(a:V,b:V,c:V,x:V,y:V,z:V){
    if(b.clone().sub(a).cross(c.clone().sub(a)).dot(x)<0){[b,c]=[c,b];[y,z]=[z,y]}
    rim.push(...a.toArray(),...b.toArray(),...c.toArray())
    normals.push(...x.toArray(),...y.toArray(),...z.toArray())
  }
  const S=384, cols=Math.ceil(Math.sqrt(faces.length)),rows=Math.ceil(faces.length/cols)
  function canvas(w=cols,h=rows){
    const el=document.createElement('canvas')
    el.width=w*S;el.height=h*S
    return el.getContext('2d')!
  }
  const paint=canvas(),depth=canvas(),base=canvas(1,1)
  const rand=mulberry32(7381+faces.length)
  const img=base.createImageData(S,S)
  const {sin,cos,pow,PI}=Math
  for(let i=0;i<S*S;i++){
    const x=i%S/S,y=Math.floor(i/S)/S
    const u=x+sin(y*7+x*3)*.14, v=y+.09*cos(u*15)+.04*sin(y*17+x*8)
    const n=sin(11*u+5*v)+cos(17*v-7*u)*.55+sin(43*u+24*v)*.19+sin(92*v+37*x)*.08
    const vein=pow(.5+.5*sin(8*n+5*x),10)
    const grain=rand()-.5
    const t=sin(46*x+2*sin(9*y)+.6*sin(13*x+21*y)+.3*sin(110*x+y*4)+grain*.3)
    const a=wood?16*t-32*pow(t*t,8)+grain*59+9*n+12*sin(x*400+5*sin(y*9)):
      n*12+vein*26+grain*9
    const stone=133+(id==='art_plum'?grain*6:n*15+grain*31+vein*12)
    const rgb=art?[stone,stone,stone]:wood?[167+a,96+a*.8,49+a*.52]:ivory?[218+a*.7,227+a*.6,222+a*.4]:
      red?[116+a*1.9,13+a*.42,38+a*.7]:rose?[12+a*.35,39+a*.85,132+a*2]:
      fire?[178+41*n,26+32*n+vein*21,4]:ice?[218+22*sin(6*v+2*u)+grain*4,218+19*cos(7*v+2*u)+grain*4,229+16*sin(7*v+2*u+1)+grain*4]:[19+a*.52,21+a*.65,38+a]
    img.data.set([...rgb,255],4*i)
  }
  base.putImageData(img,0,0)
  const grooves:number[]=[],gold:number[]=[],lip:number[]=[]
  const jewels:number[]=[]
  faces.forEach((f,index)=>{
    const {polygon:P,normal:N,center:C}=f
    const U=f.uAxis,V=f.vAxis
    const scale=176/Math.max(...P.map(p=>p.distanceTo(C)))
    const r=f.inradius*scale
    const xy=P.map(p=>{const q=p.clone().sub(C);return new THREE.Vector2(q.dot(U)*scale,-q.dot(V)*scale)})
    const left=index%cols*S,top=Math.floor(index/cols)*S
    for(const ctx of [paint,depth]){
      ctx.save();ctx.translate(left+192,top+192);ctx.beginPath();ctx.rect(-192,-192,S,S);ctx.clip()
      ctx.fillStyle='#bbbbbb';ctx.fillRect(-192,-192,S,S)
    }
    paint.save();paint.rotate(index*PI/2);paint.drawImage(base.canvas,-192,-192);paint.restore()
    if(wood){depth.drawImage(base.canvas,-192,-192);depth.fillStyle='#bbbbbb88';depth.fillRect(-192,-192,S,S)}
    if(fire){
      paint.globalCompositeOperation='destination-in';paint.fillStyle='#ffffffa0'
      paint.fillRect(-192,-192,S,S);paint.globalCompositeOperation='source-over'
      for(let j=0;j<620;j++){
        paint.fillStyle=rand()<.5?'#fffccaba':'#fffaff55'
        paint.fillRect(rand()*S-192,rand()*S-192,rand()*2,rand()*2)
      }
    }
    if(style){
      if(style!=='art_plum'){
        for(let j=0;j<920;j++){
          const x=rand()*S-192,y=rand()*S-192
          const w=.9+rand()**6*4.4
          paint.fillStyle=style==='art_lapis'?'#ffdc80':'#f6faff'
          paint.globalAlpha=.58+rand()*.42
          paint.fillRect(x,y,w,w*.83)
          if(j<32){
            paint.globalAlpha=.93
            paint.beginPath()
            paint.arc(x,y,2.6+rand()*1.8,0,PI*2)
            paint.fill()
            if(j<6&&style!=='art_lapis'){
              paint.fillRect(x-9,y-1,18,2)
              paint.fillRect(x-1,y-9,2,18)
            }
          }
        }
        paint.globalAlpha=1
      }
    }
    const textOffset=new THREE.Vector2()
    const outlineFace:THREE.Vector2[]=[]
    const quad=(out:number[],a:V,b:V,c:V,d:V)=>out.push(...a.toArray(),...b.toArray(),...c.toArray(),...a.toArray(),...c.toArray(),...d.toArray())
    const metal=rose?'#ffc4a0':ivory?'#355b79':'#efbf70'
    const world=(p:THREE.Vector2,h:number)=>point(C,N).addScaledVector(U,p.x/scale*(1-ratio)).addScaledVector(V,-p.y/scale*(1-ratio)).addScaledVector(N,h*ball)
    function gem(a:THREE.Vector2,b:THREE.Vector2,c:THREE.Vector2,h:number){
      jewels.push(...world(a,.012).toArray(),...world(b,.012).toArray(),...world(c,h).toArray())
    }
    P.forEach((p,j)=>{
      const k=(j+1)%P.length,b=P[k]!,A=xy[j]!,B=xy[k]!
      const eid=edgeKey(p,b),m=seams.get(eid)
      outlineFace.push(A)
      const span=A.distanceTo(B)
      const half=r*(style==='art_plum'?.061:.046)
      if(style&&routes.has(eid)){
        const middle=A.clone().lerp(B,.5)
        const t=B.clone().sub(A).normalize()
        const inward=new THREE.Vector2(-t.y,t.x)
        if(inward.dot(middle)>0)inward.negate()
        const apex=faces.length===10?(A.length()>B.length()?A:B):index%3?A:B
        const axis=apex.clone().normalize()
        const direction=apex.clone().sub(middle).normalize()
        if(!f.cornerValues)textOffset.copy(axis).multiplyScalar(-r*(P.length===3?.17:.167))
          .addScaledVector(inward,r*.045)
        const triangle=P.length===3
        const center=f.cornerValues?new THREE.Vector2():axis.clone().multiplyScalar(r*(triangle?1.09:faces.length===10?.95:P.length===5?.79:.82))
        const size=r*(f.cornerValues?.95:triangle?1.04:faces.length===10?.71:P.length===5?.62:.70)
        const angle=f.cornerValues?0:Math.atan2(axis.x,-axis.y)+(style==='art_plum'?(index%2?.34:-.38):0)
        // The cut enters perpendicular to the seam, then bends along the margin.
        const curve=new THREE.CubicBezierCurve(middle,middle.clone().addScaledVector(inward,r*(f.cornerValues?.38:.165)),
          f.cornerValues?center.clone().addScaledVector(t,r*.16):middle.clone().lerp(apex,index%2?.59:.38).addScaledVector(inward,r*(index%2?.06:.15)),
          center.clone().lerp(middle,style==='art_plum'?.09:.26))
        const leftBank:THREE.Vector2[]=[],rightBank:THREE.Vector2[]=[]
        for(let step=0;step<=24;step++){
          const u=step/24
          const v=curve.getPoint(u)
          const dir=curve.getTangent(u)
          const side=step?new THREE.Vector2(-dir.y,dir.x):t.clone()
          if(step&&new THREE.Vector2(-inward.y,inward.x).dot(t)<0)side.negate()
          const w=half*(1-.59*u+.13*Math.sin(u*15))
          leftBank.push(v.clone().addScaledVector(side,-w))
          rightBank.push(v.clone().addScaledVector(side,w))
          if(!step)continue
          const L=leftBank[step-1]!,R=rightBank[step-1]!,l=leftBank[step]!,rr=rightBank[step]!
          const h=-cutDepth/ball
          quad(channel,world(L,h),world(R,h),world(rr,h),world(l,h))
          for(const [a,b] of [[L,l],[R,rr]] as const)quad(recessWalls,world(a,0),world(b,0),world(b,h),world(a,h))
          if(step===24)quad(recessWalls,world(l,0),world(rr,0),world(rr,h),world(l,h))
        }
        outlineFace.push(...leftBank,...rightBank.reverse())
        for(const ctx of [paint,depth]){
          ctx.save()
          const shade=ctx===depth
          const ink=shade?'#333':style==='art_plum'?'#1a0915':style==='art_luna'?'#e9dcff':'#ffd586'
          ctx.fillStyle=ctx.strokeStyle=ink
          ctx.lineCap='round'
          if(!f.cornerValues){
            const start=curve.getPoint(.28)
            ctx.save();ctx.translate(start.x,start.y)
            const away=direction.clone().negate()
            ctx.transform(away.x,away.y,inward.x,inward.y,0,0)
            ctx.scale(r/100,r/100)
            ctx.lineWidth=style==='art_plum'?5:3
            ctx.stroke(new Path2D('M0 0 Q18 -8 36 2 L58 0'))
            if(style==='art_plum'){
              ctx.fill(new Path2D('M23 -1 Q38 -19 55 -9 Q43 2 23 -1 M34 2 Q47 4 52 20 Q36 17 34 2'))
              ctx.beginPath();ctx.ellipse(60,1,8,5,-.6,0,Math.PI*2);ctx.fillStyle=shade?'#666':'#fff1d4';ctx.fill()
            }else if(style==='art_luna'||style==='art_aegis'){
              ctx.fill(new Path2D('M34 -12 L38 -2 L49 1 L38 5 L34 18 L30 5 L19 1 L30 -2 Z M58 -6 L65 1 L58 8 L51 1 Z'))
            }else{
              ctx.fill(new Path2D('M12 -1 Q16 -16 34 -14 Q29 -3 12 -1 M23 0 Q44 1 43 16 Q29 16 23 0 M33 2 Q47 -16 57 -10 Q53 2 33 2'))
            }
            ctx.restore()
          }
          ctx.translate(center.x,center.y);ctx.rotate(!triangle&&faces.length!==10&&style!=='art_plum'?0:angle)
          ctx.scale(size/100*(triangle&&!f.cornerValues?.83:1),size/100)
          seal(ctx,style,shade)
          ctx.restore()
        }
      }
      if(!m)seams.set(eid,N)
      else for(let l=0;l<6;l++){
        const x=N.clone().lerp(m,l/6).normalize(),y=N.clone().lerp(m,(l+1)/6).normalize()
        const strip=(a:V,b:V)=>{
          patch(point(a,x),point(b,x),point(b,y),x,x,y)
          patch(point(a,x),point(a,y),point(b,y),x,y,y)
        }
        if(routes.has(eid)){
          const a=p.clone().lerp(b,.5-half/span),c=p.clone().lerp(b,.5+half/span)
          strip(p,a);strip(c,b)
          const low=(v:V,n:V)=>point(v,n).addScaledVector(n,-cutDepth)
          quad(channel,low(a,x),low(c,x),low(c,y),low(a,y))
          for(const v of [a,c])quad(recessWalls,point(v,x),point(v,y),low(v,y),low(v,x))
        }else strip(p,b)
        for(const v of [p,b]){
          const z=v.clone().normalize()
          {
            // Spherical corner, tangent to both adjacent roundovers.
            let a=x,b=y
            for(let j=1;j<=6;j++){
              const c=x.clone().lerp(z,j/6).normalize(),d=y.clone().lerp(z,j/6).normalize()
              patch(point(v,a),point(v,b),point(v,c),a,b,c)
              if(j<6)patch(point(v,c),point(v,b),point(v,d),c,b,d)
              a=c;b=d
            }
          }
        }
      }
      if((rose||classic)&&!f.cornerValues){
        const d=A.clone().normalize(),s=new THREE.Vector2(-d.y,d.x)
        const at=(len:number,w=0)=>d.clone().multiplyScalar(len).addScaledVector(s,w)
        const tip=A.length()*.95,end=rose?r*.83:Math.max(tip*.74,r*.84)
        const width=rose?Math.min(r*.32,(tip-end)*.52):Math.min(8,(tip-end)*.42)
        const outline=[at(tip),at((end+tip)/2,width),at(end),at((end+tip)/2,-width)]
        outline.forEach((q,i)=>gem(q,outline[(i+1)%4]!,at((end+tip)/2),rose?.17:.065))
        for(const sign of [-1,1]){
          paint.strokeStyle=metal;paint.lineWidth=rose?5:1.7;paint.beginPath()
          const q=at(tip*.94),w=at(end,width*sign*.65),ctrl=at(end,width*sign*2.3)
          paint.moveTo(q.x,q.y);paint.quadraticCurveTo(ctrl.x,ctrl.y,w.x,w.y);paint.stroke()
        }
      }
    })
    if(classic||rose){
      for(const inset of [3,rose?13:9]){
        paint.beginPath()
        xy.forEach(q=>paint.lineTo(q.x*(1-inset/r),q.y*(1-inset/r)))
        paint.closePath();paint.strokeStyle=inset===3?metal:'#d9a661';paint.lineWidth=inset===3?4:1.3;paint.stroke()
      }
    }
    if(rose&&!f.cornerValues){
      const ring=(i:number,l:number)=>new THREE.Vector2(cos(i*PI/48),sin(i*PI/48)).multiplyScalar(l*r)
      for(let i=0;i<96;i++){
        const a=ring(i,.79),b=ring(i+1,.79)
        for(const t of [.71,.88]){
          const c=ring(i,t),d=ring(i+1,t)
          jewels.push(...world(c,.01).toArray(),...world(d,.01).toArray(),...world(a,.117).toArray(),
            ...world(d,.01).toArray(),...world(b,.117).toArray(),...world(a,.117).toArray())
        }
      }
    }
    // Cut the face around each glyph, restore counters, then build a sloped
    // polished lip, dark recess wall and a separately shaded inlay floor.
    type Q=THREE.Vector2
    const holes:Q[][]=[]
    function fill(loop:Q[],voids:Q[][],out:number[],h:number){
      const tris=THREE.ShapeUtils.triangulateShape(loop,voids)
      const verts=loop.concat(...voids)
      for(const tri of tris)for(const i of tri){
        const q=verts[i]!
        out.push(...world(q,h).toArray())
        if(out===pos)uv.push((left+192+q.x)/(S*cols),1-(top+192+q.y)/(S*rows))
      }
    }
    const band=(a:Q[],b:Q[],h:number,k:number,out:number[])=>a.forEach((q,i)=>{
      const j=(i+1)%a.length
      const A=world(q,h),B=world(a[j]!,h),D=world(b[i]!,k),E=world(b[j]!,k)
      out.push(...A.toArray(),...B.toArray(),...E.toArray(),...A.toArray(),...E.toArray(),...D.toArray())
    })
    function carve(value:number,height:number,anchor=new THREE.Vector2(),angle=0){
      // Center the actual engraved outlines, including the orientation mark.
      const digits=Array.from(String(value),c=>alphabet[+c]!)
      const widths=digits.map(g=>{
        const xs=g[0]!.map(p=>p[0]!)
        return {min:Math.min(...xs),width:Math.max(...xs)-Math.min(...xs)}
      })
      const gap=76
      let cursor=-(widths.reduce((total,g)=>total+g.width,0)+gap*(digits.length-1))/2
      const diamond=wood||fire||rose||style==='art_plum'||style==='art_drake'||style==='art_luna'||alphabet===numerals.spire
      const centerY=(value===6||value===9)?(diamond?463-340:448-340)/2:0
      const unit=height/680
      const drop=height*(ice?.085:ivory?.055:.068)*(1-ratio)/(scale*ball)
      const place=(x:number,y:number)=>new THREE.Vector2(x*unit,(y-centerY)*unit).rotateAround(new THREE.Vector2(),angle).add(anchor)
      function recess(paths:Q[][]){
        holes.push(paths[0]!)
        const bed=paths.map((path,j)=>{
          if(path[0]!.equals(path[path.length-1]!))path.pop()
          if(j)fill(path,[],pos,0)
          const side=(THREE.ShapeUtils.isClockWise(path)?-1:1)*(j?-1:1)
          const perp=(i:number)=>{const v=path[(i+1)%path.length]!.clone().sub(path[i]!).normalize();return new THREE.Vector2(-v.y,v.x)}
          const inset=path.map((q,i)=>q.clone().addScaledVector(perp(i).add(perp((i+path.length-1)%path.length)).normalize(),side*unit*(ice?10:6)))
          band(path,inset,0,-drop*(ice?.22:.36),lip)
          band(inset,inset,-drop*(ice?.22:.36),-drop,grooves)
          return inset
        })
        fill(bed[0]!,bed.slice(1),gold,-drop)
      }
      digits.forEach((glyph,i)=>{
        const {min,width}=widths[i]!
        recess(glyph.map(loop=>loop.map(([x,y])=>place(x! - min + cursor,y!))))
        cursor+=width+gap
      })
      if(value===6||value===9){
        const mark=diamond
          ? [place(-105,419),place(0,375),place(105,419),place(0,463)]
          : [place(-119,389),place(119,389),place(119,448),place(-119,448)]
        recess([mark])
      }
    }
    if(f.cornerValues)xy.forEach((q,i)=>carve(f.cornerValues![i]!,style?48:ice?44:54,q.clone().multiplyScalar(style?.532:ice?.54:.486),Math.atan2(q.x,-q.y)))
    else carve(f.value,r*(style?(P.length===3?1.11:1.03):ice?1.23:rose?1.01:1.2)*(f.value>=10?.76:.97),textOffset)
    fill(outlineFace,holes,pos,0)
    // Raised milgrain border and paired lanceolate leaves
    if(!wood&&!art){
      const contour=(v:number)=>xy.map(p=>p.clone().multiplyScalar(v))
      const w=ice?.009:glass?.011:.024
      band(contour(.974+w),contour(.974),0,ice?.012:glass?.02:.065,jewels)
      band(contour(.974),contour(.974-w),ice?.012:glass?.02:.065,0,jewels)
      if(!f.cornerValues)for(const q of xy){
        const dir=q.clone().normalize(),perp=new THREE.Vector2(-dir.y,dir.x)
        for(const sign of [-1,1]){
          const pt=(x:number,y:number)=>dir.clone().multiplyScalar(x*q.length()).addScaledVector(perp,sign*y*r)
          const leaf=[pt(.85,.035),pt(.68,.14),pt(.53,.28),pt(.67,.25)]
          if(glass||rose||q.length()<1.43*r)continue
          leaf.forEach((v,i)=>gem(v,leaf[(i+1)%4]!,pt(.68,.19),.09))
        }
      }
    }
    paint.restore();depth.restore()
  })
  function geo(p:number[],n?:number[]){
    const g=new THREE.BufferGeometry()
    g.setAttribute('position',new THREE.Float32BufferAttribute(p,3))
    if(n)g.setAttribute('normal',new THREE.Float32BufferAttribute(n,3))
    else g.computeVertexNormals()
    return g
  }
  
  for(let i=0;i<pos.length;i+=9){
    const a=new THREE.Vector3().fromArray(pos,i),b=new THREE.Vector3().fromArray(pos,i+3),c=new THREE.Vector3().fromArray(pos,i+6)
    if(b.sub(a).cross(c.sub(a)).dot(a)<0){
      for(let k=0;k<3;k++) [pos[i+3+k],pos[i+6+k]]=[pos[i+6+k]!,pos[i+3+k]!]
      const j=i/3*2
      for(let k=0;k<2;k++) [uv[j+2+k],uv[j+4+k]]=[uv[j+4+k]!,uv[j+2+k]!]
    }
  }
  const hull=geo(pos)
  hull.computeVertexNormals()
  hull.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2))
  const map=new THREE.CanvasTexture(paint.canvas),bumpMap=new THREE.CanvasTexture(depth.canvas)
  map.colorSpace=THREE.SRGBColorSpace;map.anisotropy=4
  const physical=(opts:THREE.MeshPhysicalMaterialParameters)=>new THREE.MeshPhysicalMaterial({transparent:true,...opts})
  if(fire){
    const support:number[]=[], tex:number[]=[]
    for(const f of faces)f.polygon.forEach((v,i)=>{
      for(const q of [f.center,v,f.polygon[(i+1)%f.polygon.length]!]){
        support.push(...q.clone().multiplyScalar(faces.length===4?.73:.83).toArray())
        tex.push(.5+.36*q.dot(f.uAxis),.5+.36*q.dot(f.vAxis))
      }
    })
    const inner=geo(support)
    inner.setAttribute('uv',new THREE.Float32BufferAttribute(tex,2))
    const innerMap=new THREE.CanvasTexture(base.canvas);innerMap.colorSpace=THREE.SRGBColorSpace
    add(inner,physical({opacity:1,side:THREE.DoubleSide,forceSinglePass:true,map:innerMap,emissiveMap:innerMap,emissive:0xffffff,emissiveIntensity:.31,roughness:.19}))
    const radius=Math.max(...faces.flatMap(f=>f.polygon.map(p=>p.length())))
    if(fire)add(buildAmberGlitterGeometry(faces,radius,919),physical({vertexColors:true,side:THREE.DoubleSide,depthWrite:false}))
  }
  const surface=physical({side:THREE.FrontSide,forceSinglePass:true,...(ice?{
    map,opacity:1,iridescence:.62,iridescenceIOR:1.64,iridescenceThicknessMinimum:180,iridescenceThicknessMaximum:720,
    iridescenceThicknessMap:map,specularIntensity:1,ior:1.55
  }:{map}),bumpMap,bumpScale:faces[0]!.inradius*.08,roughness:ice?.24:wood?.94:glass?.13:.29,
    metalness:wood||glass?0:rose?.36:.16,clearcoat:wood?0:.62,clearcoatRoughness:.16,
    envMapIntensity:wood?.35:.74,emissiveMap:map,emissive:0xffffff,emissiveIntensity:ice?.18:wood?.09:.19})
  add(hull,surface)
  const trim=physical({color:wood?0x965128:rose?0xffb599:ivory?0xb9d3e0:ice?0xd8e4ed:fire?0xf94409:0xf5bb62,
    roughness:wood?.93:glass?.105:.2,metalness:wood||glass?0:.81,envMapIntensity:ice?.78:1.7,
    opacity:fire?.76:1,side:THREE.DoubleSide,clearcoat:wood?0:.65})
  if(ice){
    trim.iridescence=.62
    trim.iridescenceIOR=1.64
    trim.roughness=.23
    trim.emissive.setHex(0xd8e4ed)
    trim.emissiveIntensity=.18
  }
  if(style&&art){
    surface.emissive.set(0)
    surface.roughness=style==='art_lapis'?.3:.17
    surface.clearcoat=.82
    surface.bumpScale=faces[0]!.inradius*.11
    trim.color.setHex(art.edge)
    trim.metalness=.09
    trim.envMapIntensity=.85
    const size=Math.max(...faces[0]!.polygon.map(v=>v.length()))
    shadeMineral(surface,style,size,true)
    shadeMineral(trim,style,size,false)
  }
  add(geo(rim,normals),trim)
  const finish=(color:number,metalness:number,roughness:number,strength:number)=>physical({
    color,metalness,roughness,side:THREE.DoubleSide,forceSinglePass:true,envMapIntensity:1.6,
    emissive:color,emissiveIntensity:strength})
  if(style){
    add(geo(recessWalls),finish(0x200e19,.24,.42,.04))
    add(geo(channel),finish(style==='art_plum'?0x180915:style==='art_luna'?0xe7d6ff:0xe7b252,.46,.23,.24))
  }
  if(jewels.length)add(geo(jewels),finish(rose?0xffb595:ivory?0x94bacf:0xf6c571,.72,.21,.14))
  add(geo(lip),finish(art?art.lip:wood?0xd18b50:ivory?0xb3cbdf:0xffde92,wood?0:.55,.24,.21))
  add(geo(grooves),finish(wood?0x371a0a:ice?0x72380e:0x32190e,.12,.46,.03))
  add(geo(gold),finish(art?art.ink:wood?0x261005:ivory?0x081932:ice?0xd58a30:rose?0xffc099:0xffcd68,wood?0:.42,wood?.91:.27,ice?.15:.41))
  return {layers,edgeGeometry,edgeColor:0,edgeBaseOpacity:0}
}

export function buildLuxuryDieVisualTemplate(
  faces: readonly PolyFaceGeom[],
  sides: number,
  radius: number,
  skinId: DiceSkinId,
  baseGeometry: THREE.BufferGeometry,
  edgeGeometry: THREE.EdgesGeometry,
): LuxuryDieVisualTemplate {
  return studioDie(faces,skinId,edgeGeometry)
}

export function instantiateLuxuryDie(tpl: LuxuryDieVisualTemplate): ClonedDieVisual {
  const root = new THREE.Group()
  const fadeEntries: { mat: THREE.Material; baseOpacity: number }[] = []
  const ownedMaterials: THREE.Material[] = []

  for (const layer of tpl.layers) {
    let matRef: THREE.Material | THREE.Material[]
    if (Array.isArray(layer.materials)) {
      const clonedArr = layer.materials.map((m, idx) => {
        const cm = m.clone()
        ownedMaterials.push(cm)
        fadeEntries.push({ mat: cm, baseOpacity: layer.baseOpacities[idx] ?? 1.0 })
        return cm
      })
      matRef = clonedArr
    } else {
      const cm = layer.materials.clone()
      cm.onBeforeCompile=layer.materials.onBeforeCompile
      cm.customProgramCacheKey=layer.materials.customProgramCacheKey
      ownedMaterials.push(cm)
      fadeEntries.push({ mat: cm, baseOpacity: layer.baseOpacities[0] ?? 1.0 })
      matRef = cm
    }

    const mesh = new THREE.Mesh(layer.geometry, matRef)
    mesh.renderOrder = layer.renderOrder
    if (layer.castShadow) mesh.castShadow = true
    if (layer.receiveShadow) mesh.receiveShadow = true
    root.add(mesh)
  }

  const edgeMat = new THREE.LineBasicMaterial({
    color: tpl.edgeColor,
    transparent: true,
    opacity: tpl.edgeBaseOpacity,
    depthWrite: false,
  })
  ownedMaterials.push(edgeMat)
  fadeEntries.push({ mat: edgeMat, baseOpacity: tpl.edgeBaseOpacity })

  const edges = new THREE.LineSegments(tpl.edgeGeometry, edgeMat)
  edges.renderOrder = 6
  root.add(edges)

  return {
    root,
    fadeEntries,
    dispose: () => {
      for (const m of ownedMaterials) m.dispose()
    },
  }
}

/** 释放视觉模板缓存中的所有几何与贴图资源 */
export function disposeLuxuryDieTemplate(tpl: LuxuryDieVisualTemplate, baseGeometry: THREE.BufferGeometry) {
  for (const layer of tpl.layers) {
    if (layer.geometry !== baseGeometry) {
      layer.geometry.dispose()
    }
    const mats = Array.isArray(layer.materials) ? layer.materials : [layer.materials]
    for (const m of mats) {
      const pm = m as THREE.MeshPhysicalMaterial
      pm.map?.dispose()
      pm.bumpMap?.dispose()
      pm.roughnessMap?.dispose()
      pm.metalnessMap?.dispose()
      pm.dispose()
    }
  }
}

/** 辅助：直接按标准面数（4/6/8/10/12/20）构造 PolyFaceGeom 列表（供装饰骰或预览使用） */
export function extractStandardPolyFaces(sides: 4 | 6 | 8 | 10 | 12 | 20, radius: number): {
  baseGeometry: THREE.BufferGeometry
  edgeGeometry: THREE.EdgesGeometry
  faces: PolyFaceGeom[]
  localVertices: THREE.Vector3[]
  actualRadius: number
} {
  if (sides === 6) {
    const side = radius * 1.48
    const h = side / 2
    const geo = new THREE.BoxGeometry(side, side, side)
    const faceSpecs: { normal: THREE.Vector3; u: THREE.Vector3; v: THREE.Vector3; value: number }[] = [
      { normal: new THREE.Vector3(1, 0, 0), u: new THREE.Vector3(0, 0, -1), v: new THREE.Vector3(0, 1, 0), value: 3 },
      { normal: new THREE.Vector3(-1, 0, 0), u: new THREE.Vector3(0, 0, 1), v: new THREE.Vector3(0, 1, 0), value: 4 },
      { normal: new THREE.Vector3(0, 1, 0), u: new THREE.Vector3(1, 0, 0), v: new THREE.Vector3(0, 0, -1), value: 6 },
      { normal: new THREE.Vector3(0, -1, 0), u: new THREE.Vector3(1, 0, 0), v: new THREE.Vector3(0, 0, 1), value: 1 },
      { normal: new THREE.Vector3(0, 0, 1), u: new THREE.Vector3(1, 0, 0), v: new THREE.Vector3(0, 1, 0), value: 5 },
      { normal: new THREE.Vector3(0, 0, -1), u: new THREE.Vector3(-1, 0, 0), v: new THREE.Vector3(0, 1, 0), value: 2 },
    ]
    const faces: PolyFaceGeom[] = faceSpecs.map((fs) => {
      const center = fs.normal.clone().multiplyScalar(h)
      const polygon = [
        center.clone().addScaledVector(fs.u, -h).addScaledVector(fs.v, -h),
        center.clone().addScaledVector(fs.u, h).addScaledVector(fs.v, -h),
        center.clone().addScaledVector(fs.u, h).addScaledVector(fs.v, h),
        center.clone().addScaledVector(fs.u, -h).addScaledVector(fs.v, h),
      ]
      return {
        normal: fs.normal,
        center,
        polygon,
        uAxis: fs.u,
        vAxis: fs.v,
        inradius: h,
        planeOffset: h,
        value: fs.value,
      }
    })
    const localVertices: THREE.Vector3[] = []
    for (const sx of [-h, h]) {
      for (const sy of [-h, h]) {
        for (const sz of [-h, h]) localVertices.push(new THREE.Vector3(sx, sy, sz))
      }
    }
    return {
      baseGeometry: geo,
      edgeGeometry: new THREE.EdgesGeometry(geo, 12),
      faces,
      localVertices,
      actualRadius: Math.sqrt(3) * h,
    }
  }

  const dedupe = (posAttr: THREE.BufferAttribute | THREE.InterleavedBufferAttribute): THREE.Vector3[] => {
    const verts: THREE.Vector3[] = []
    const v = new THREE.Vector3()
    for (let i = 0; i < posAttr.count; i++) {
      v.fromBufferAttribute(posAttr, i)
      if (!verts.some((e) => e.distanceToSquared(v) < 1e-4)) verts.push(v.clone())
    }
    return verts
  }

  const computeInradius = (center: THREE.Vector3, poly: THREE.Vector3[]): number => {
    let minD = Infinity
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!
      const b = poly[(i + 1) % poly.length]!
      const ab = b.clone().sub(a)
      const len = ab.length()
      if (len < 1e-5) continue
      const t = THREE.MathUtils.clamp(center.clone().sub(a).dot(ab) / (len * len), 0, 1)
      const proj = a.clone().addScaledVector(ab, t)
      const d = center.distanceTo(proj)
      if (d < minD) minD = d
    }
    return Number.isFinite(minD) ? minD : radius * 0.4
  }

  if (sides === 4) {
    const raw = new THREE.TetrahedronGeometry(radius * 1.18, 0)
    const geo = raw.index ? raw.toNonIndexed() : raw
    const pos = geo.getAttribute('position')
    const verts = dedupe(pos)
    const vertIndexOf = (p: THREE.Vector3) => verts.findIndex((v) => v.distanceToSquared(p) < 1e-4)
    const faces: PolyFaceGeom[] = []

    for (let i = 0; i < 4; i++) {
      const i0 = i * 3
      const v0 = new THREE.Vector3().fromBufferAttribute(pos, i0)
      let v1 = new THREE.Vector3().fromBufferAttribute(pos, i0 + 1)
      let v2 = new THREE.Vector3().fromBufferAttribute(pos, i0 + 2)
      const n = new THREE.Vector3().crossVectors(v1.clone().sub(v0), v2.clone().sub(v0)).normalize()
      const center = v0.clone().add(v1).add(v2).multiplyScalar(1 / 3)
      if (n.dot(center) < 0) {
        n.negate()
        const tmp = v1; v1 = v2; v2 = tmp
      }

      const idxs = [vertIndexOf(v0), vertIndexOf(v1), vertIndexOf(v2)]
      const oppIdx = [0, 1, 2, 3].find((vi) => !idxs.includes(vi)) ?? 0
      const vAxis = v0.clone().sub(center).normalize()
      const uAxis = new THREE.Vector3().crossVectors(vAxis, n).normalize()
      const poly = [v0, v1, v2]
      faces.push({
        normal: n,
        center,
        polygon: poly,
        uAxis,
        vAxis,
        inradius: computeInradius(center, poly),
        planeOffset: n.dot(center),
        value: oppIdx + 1,
        cornerValues: [idxs[0]! + 1, idxs[1]! + 1, idxs[2]! + 1],
      })
    }
    geo.computeVertexNormals()
    return {
      baseGeometry: geo,
      edgeGeometry: new THREE.EdgesGeometry(geo, 12),
      faces,
      localVertices: verts,
      actualRadius: Math.max(...verts.map((p) => p.length())),
    }
  }

  if (sides === 8 || sides === 20) {
    const raw =
      sides === 8
        ? new THREE.OctahedronGeometry(radius * 1.06, 0)
        : new THREE.IcosahedronGeometry(radius, 0)
    const geo = raw.index ? raw.toNonIndexed() : raw
    const pos = geo.getAttribute('position')
    const faceCount = pos.count / 3
    const faces: PolyFaceGeom[] = []

    for (let i = 0; i < faceCount; i++) {
      const i0 = i * 3
      const v0 = new THREE.Vector3().fromBufferAttribute(pos, i0)
      const v1 = new THREE.Vector3().fromBufferAttribute(pos, i0 + 1)
      const v2 = new THREE.Vector3().fromBufferAttribute(pos, i0 + 2)
      const n = new THREE.Vector3().crossVectors(v1.clone().sub(v0), v2.clone().sub(v0)).normalize()
      const center = v0.clone().add(v1).add(v2).multiplyScalar(1 / 3)
      if (n.dot(center) < 0) n.negate()
      const vAxis = v0.clone().sub(center).normalize()
      const uAxis = new THREE.Vector3().crossVectors(vAxis, n).normalize()
      const poly = [v0, v1, v2]
      faces.push({
        normal: n,
        center,
        polygon: poly,
        uAxis,
        vAxis,
        inradius: computeInradius(center, poly),
        planeOffset: n.dot(center),
        value: i + 1,
      })
    }
    geo.computeVertexNormals()
    const localVertices = dedupe(pos)
    return {
      baseGeometry: geo,
      edgeGeometry: new THREE.EdgesGeometry(geo, 12),
      faces,
      localVertices,
      actualRadius: Math.max(...localVertices.map((p) => p.length())),
    }
  }

  if (sides === 12) {
    const raw = new THREE.DodecahedronGeometry(radius * 1.02, 0)
    const geo = raw.index ? raw.toNonIndexed() : raw
    const pos = geo.getAttribute('position')
    const triCount = pos.count / 3

    const groups: { normal: THREE.Vector3; tris: number[] }[] = []
    for (let t = 0; t < triCount; t++) {
      const a = new THREE.Vector3().fromBufferAttribute(pos, t * 3)
      const b = new THREE.Vector3().fromBufferAttribute(pos, t * 3 + 1)
      const c = new THREE.Vector3().fromBufferAttribute(pos, t * 3 + 2)
      const n = new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize()
      const cent = a.clone().add(b).add(c).multiplyScalar(1 / 3)
      if (n.dot(cent) < 0) n.negate()
      const match = groups.find((g) => g.normal.dot(n) > 0.995)
      if (match) match.tris.push(t)
      else groups.push({ normal: n, tris: [t] })
    }

    const faces: PolyFaceGeom[] = []
    groups.forEach((g, gi) => {
      const uniqPts: THREE.Vector3[] = []
      for (const t of g.tris) {
        for (let k = 0; k < 3; k++) {
          const p = new THREE.Vector3().fromBufferAttribute(pos, t * 3 + k)
          if (!uniqPts.some((e) => e.distanceToSquared(p) < 1e-4)) uniqPts.push(p)
        }
      }
      const center = new THREE.Vector3()
      for (const p of uniqPts) center.add(p)
      center.multiplyScalar(1 / Math.max(1, uniqPts.length))

      // Each pentagon has one vertex at twelve o'clock in its own lettering frame.
      const refUp = Math.abs(g.normal.y) < .9 ? new THREE.Vector3(0,1,0) : new THREE.Vector3(1,0,0)
      const apex = uniqPts.reduce((a,b)=>a.dot(refUp)>=b.dot(refUp)?a:b)
      const vAxis = apex.clone().sub(center).projectOnPlane(g.normal).normalize()
      const uAxis = new THREE.Vector3().crossVectors(vAxis,g.normal).normalize()

      // 按逆时针角度排序形成正五边形轮廓
      uniqPts.sort((pa, pb) => {
        const ra = pa.clone().sub(center)
        const rb = pb.clone().sub(center)
        return Math.atan2(ra.dot(vAxis), ra.dot(uAxis)) - Math.atan2(rb.dot(vAxis), rb.dot(uAxis))
      })

      faces.push({
        normal: g.normal.clone(),
        center,
        polygon: uniqPts,
        uAxis,
        vAxis,
        inradius: computeInradius(center, uniqPts),
        planeOffset: g.normal.dot(center),
        value: gi + 1,
      })
    })

    const rebuiltGeo = buildPolySurfaceGeometry(faces, 0, 1.0, false)
    const localVertices = dedupe(pos)
    geo.dispose()
    return {
      baseGeometry: rebuiltGeo,
      edgeGeometry: new THREE.EdgesGeometry(rebuiltGeo, 14),
      faces,
      localVertices,
      actualRadius: Math.max(...localVertices.map((p) => p.length())),
    }
  }

  // D10（十面偏方面体）
  const r = radius * 1.06
  const poleY = r * 1.04
  const ringY = poleY * (1-Math.cos(Math.PI/5))/(1+Math.cos(Math.PI/5))
  const ringR = r * 0.96
  const topPole = new THREE.Vector3(0, poleY, 0)
  const botPole = new THREE.Vector3(0, -poleY, 0)
  const upper: THREE.Vector3[] = []
  const lower: THREE.Vector3[] = []
  for (let i = 0; i < 5; i++) {
    const aTop = (i * Math.PI * 2) / 5
    const aBot = aTop + Math.PI / 5
    upper.push(new THREE.Vector3(Math.cos(aTop) * ringR, ringY, Math.sin(aTop) * ringR))
    lower.push(new THREE.Vector3(Math.cos(aBot) * ringR, -ringY, Math.sin(aBot) * ringR))
  }

  const kites: { pts: [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3]; value: number }[] = []
  for (let i = 0; i < 5; i++) {
    const next = (i + 1) % 5
    kites.push({ pts: [topPole, upper[next]!, lower[i]!, upper[i]!], value: i * 2 + 1 })
    kites.push({ pts: [botPole, lower[i]!, upper[next]!, lower[next]!], value: i * 2 + 2 })
  }

  const faces: PolyFaceGeom[] = kites.map((k) => {
    const p0 = k.pts[0]
    let p1 = k.pts[1]
    const p2 = k.pts[2]
    let p3 = k.pts[3]
    // Angle bisector at p1 meets the kite axis at its incenter.
    const long = p1.distanceTo(p0), short = p1.distanceTo(p2)
    const center = p0.clone().lerp(p2,long/(long+short))
    const n = new THREE.Vector3().crossVectors(p1.clone().sub(p0), p2.clone().sub(p0)).normalize()
    if (n.dot(center) < 0) {
      n.negate()
      const tmp = p1; p1 = p3; p3 = tmp
    }
    const vAxis = p0.clone().sub(center).normalize()
    const uAxis = new THREE.Vector3().crossVectors(vAxis, n).normalize()
    const poly = [p0.clone(), p1.clone(), p2.clone(), p3.clone()]
    return {
      normal: n,
      center,
      polygon: poly,
      uAxis,
      vAxis,
      inradius: computeInradius(center, poly),
      planeOffset: n.dot(center),
      value: k.value,
    }
  })

  const rebuiltGeo = buildPolySurfaceGeometry(faces, 0, 1.0, false)
  const localVertices = [topPole, botPole, ...upper, ...lower]
  return {
    baseGeometry: rebuiltGeo,
    edgeGeometry: new THREE.EdgesGeometry(rebuiltGeo, 12),
    faces,
    localVertices,
    actualRadius: Math.max(...localVertices.map((p) => p.length())),
  }
}
