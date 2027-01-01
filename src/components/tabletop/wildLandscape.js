import {bossRelief} from './bossRelief.js'
import {bossArena} from './bossArena.js'
import {wildSite} from './wildSites.js'
import {wildLandmark} from './wildLandmarks.js'
import {wildRuins} from './wildRuins.js'
import {wildMill} from './wildMill.js'
import * as T from 'three'
import {wildGround} from './wildGround.js'
import {wildEcology} from './wildEcology.js'

// Distance from water constrains the banks. Every bridge and its landing shares zero elevation.
export function relief(area){
 const {width:w,height:h,cells}=area
 const coast=new Float32Array(w*h).fill(20)
 const q=[]
 cells.forEach((c,i)=>{if(['water','bridge','lava_pool','bog_mire'].includes(c.kind)){coast[i]=0;q.push(i)}})
 for(const i of q)for(const j of [i-1,i+1,i-w,i+w]){
  if(Math.abs(i%w-j%w)>1||!(coast[j]>coast[i]+1))continue
  coast[j]=coast[i]+1;q.push(j)
 }
 const high=/ironforge|greyrock|windhammer|snowridge|moltenhold/.test(area.location)
 const low=/marsh|ferry|coral|tide|pingjiang/.test(area.location)
 const seed=[...area.location].reduce((s,c)=>s*31+c.charCodeAt(0)|0,0)>>>0
 const clamp=T.MathUtils.clamp
 const ramp=(v,a,b)=>T.MathUtils.smoothstep(v,a,b)
 const heights=coast.map((d,i)=>{
  const x=i%w,y=Math.floor(i/w)
  const u=(seed%2?x:w-1-x)+1.45*Math.sin(y*.43+seed%17)
  const v=(seed%3?y:h-1-y)+1.25*Math.sin(x*.54)
  const terrain=area.location==='rivervale'
    ? 2.16*ramp(12-x,0,5)+1.68*ramp(10-y,0,5)+1.32*ramp(x-19,0,4)
    : (high?1.38:low?.65:1)*(1.38*ramp(u,8,14)+1.27*ramp(v,6,12)+.8*ramp(u,17,22))
  return Math.min(terrain,Math.max(0,d-1)*.49)
 })
 return (z,x=0)=>{
  const u=clamp(x+16,0,w-1),v=clamp(z+10,0,h-1)
  const a=Math.min(w-2,Math.floor(u)),b=Math.min(h-2,Math.floor(v)),i=b*w+a
  const row=j=>T.MathUtils.lerp(heights[j],heights[j+1],u-a)
  return T.MathUtils.lerp(row(i),row(i+w),v-b)
 }
}

export function landscape(ctx){
 const floor=ctx.boss?bossRelief(ctx.area):relief(ctx.area)
 const ground=wildGround(ctx,floor)
 if(ctx.boss){
  const site={x:ctx.boss.at.x-16,z:ctx.boss.at.y-10}
  const life=wildEcology({...ctx,site},floor)
  const arena=bossArena(ctx,floor,life)
  return {...life,site,floor,update(t){arena.update(t);ground.update?.(t);life.update?.(t)},dispose(){arena.dispose();ground.dispose?.();life.dispose?.()}}
 }
 const site=wildSite(ctx.area)
 const life=wildEcology({...ctx,site},floor)
 wildLandmark(ctx,floor,life,site)
 wildRuins({...ctx,trees:life.trees},floor)
 if(ctx.area.location==="rivervale")life.trees=life.trees.filter(([x,z])=>!(z< -4.5 && (Math.abs(x-7.6)<2.9||Math.abs(x+12.2)<2.5)))
 const turn=wildMill(ctx,floor,life.trees)
 return {...life,site,floor,update(t){turn?.(t);ground?.update?.(t);life.update?.(t)},dispose(){ground?.dispose?.();life.dispose?.()}}
}

// Narrow focal plane, disabled in overview. Sample the original at full resolution in the focus band.
export function fieldLens(){
 const target=new T.WebGLRenderTarget(1,1)
 target.depthTexture=new T.DepthTexture(1,1)
 const scene=new T.Scene(),camera=new T.OrthographicCamera(-1,1,1,-1,0,1)
 const size=new T.Vector2()
 const mat=new T.ShaderMaterial({
  uniforms:{frame:{value:target.texture},depth:{value:target.depthTexture},size:{value:size},focus:{value:1},strength:{value:1}},
  vertexShader:'varying vec2 st;void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}',
  fragmentShader:`varying vec2 st;
  uniform sampler2D frame,depth;
  uniform float focus,strength;
  uniform vec2 size;
  void main(){
   float z=26./(260.-texture2D(depth,st).x*259.9);
   float k=strength*smoothstep(.17,.49,abs(z/focus-1.))*smoothstep(.12,.42,abs(st.y-.5));
   vec3 col=texture2D(frame,st).rgb;
   if(k>.03){
    vec3 sum=col;
    for(int i=0;i<12;i++){
     float a=float(i)*2.39996;
     sum+=texture2D(frame,st+vec2(cos(a),sin(a))*sqrt(float(i)+.5)*k*.0016*size.y/size).rgb;
    }
    col=mix(col,sum/13.,min(1.,k*3.));
   }
   vec2 p=st-.5;
   gl_FragColor=vec4(col*(1.-strength*.42*dot(p,p)),1.);
   #include <colorspace_fragment>
  }`
 })
 const plane=new T.Mesh(new T.PlaneGeometry(2,2),mat)
 scene.add(plane)
 return {draw(r,src,cam,d,overview){
  r.getDrawingBufferSize(size)
  target.setSize(size.x,size.y)
  mat.uniforms.focus.value=d;mat.uniforms.strength.value=1-overview
  r.setRenderTarget(target);r.render(src,cam);r.setRenderTarget(null);r.render(scene,camera)
 },dispose(){target.dispose();plane.geometry.dispose();mat.dispose()}}
}




