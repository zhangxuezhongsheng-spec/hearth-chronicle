import * as T from 'three'
import {bossSculpt} from './bossSculpt.js'

// West and east route markers lead to the northern dais. All relief follows the walking surface.
export function bossArena({scene,boxes,B,area,boss},floor,life){
 const x=boss.at.x-16,z=boss.at.y-10,y=floor(z,x)
 const tone=({forest:0x90de90,lava:0xff6728,castle:0xffca66,graveyard:0xb497ff,swamp:0xade762,water:0x69eeff,snow:0xa5dfff,dungeon:0xff9749,desert:0xffd45e})[boss.biome]||0xffbd57
 const obj=new T.Object3D(),axis=new T.Vector3(0,1,0)
 function beam(a,b,c,d,e,f,w,color){
  const v=new T.Vector3(d-a,e-b,f-c)
  if(v.length()<.001)return
  obj.position.set(x+(a+d)/2,y+(b+e)/2,z+(c+f)/2)
  obj.scale.set(w,v.length()+.015,w)
  obj.quaternion.setFromUnitVectors(axis,v.normalize())
  obj.updateMatrix()
  boxes.push([obj.matrix.clone(),color])
 }
 bossSculpt({area,boss,scene,beam,B:(a,b,c,...rest)=>B(x+a,y+b,z+c,...rest)})
 const point=(r,a)=>{const u=r*Math.cos(a),v=r*Math.sin(a);return [u,floor(z+v,x+u)-y+.047,v]}
 for(let i=0;i<64;i++){
  const a=i*Math.PI/32,b=a+Math.PI/32
  for(const r of [1.55,1.72])beam(...point(r,a),...point(r,b),.048,i%4?0xb39463:tone)
  if(i%8===0)for(const s of [-1,1])beam(...point(1.75,a+s*.095),...point(2.04,a),.07,tone)
 }
 const glow=new T.PointLight(tone,4,5)
 glow.position.set(x,y+1.65,z-.65)
 scene.add(glow)
 const cell=area.cells[boss.at.y*area.width+boss.at.x]
 const mat=new T.SpriteMaterial({transparent:true,alphaTest:.12,depthWrite:false})
 const sprite=new T.Sprite(mat)
 const loader=new T.TextureLoader()
 const base=import.meta.env.BASE_URL
 const medal=new T.Group()
 medal.position.set(x,y+1.35,z)
 medal.rotation.x=-Math.PI/4
 const disc=new T.Mesh(new T.CircleGeometry(.92,48),new T.MeshBasicMaterial())
 const rim=new T.Mesh(new T.TorusGeometry(.95,.062,8,48),new T.MeshStandardMaterial({color:tone,metalness:.32}))
 medal.add(disc,rim)
 scene.add(sprite,medal)
 sprite.position.set(x,y+.08,z)
 sprite.center.set(.5,.1)
 sprite.scale.set(2.85,2.85,1)
 let portrait=false,ready=false,disposed=false
 function load(url,m){
  const map=loader.load(base+url,()=>{if(!disposed)ready=true})
  map.colorSpace=T.SRGBColorSpace
  map.magFilter=T.NearestFilter
  m.map=map
 }
 const frames=new Set(["wb_albena_crimson_lord","wb_ashport_kraken","wb_bone_hills_behemoth","wb_coast_ferry_captain","wb_coral_bay_crabking","wb_dawnlight_forest_king","wb_greyrock_gargoyle","wb_mosswhisper_mycelia","wb_pingjiang_waterfey","wb_qingqiu_ninetail","wb_quanzhou_red_wyrm","wb_rivervale_warlord","wb_rotmarsh_hydra","wb_sandcastle_pharaoh","wb_snowridge_lich","wb_stilltide_scorpion","wb_sunscorch_sunlion","wb_windhammer_fenrir","wb_windspeak_griffin","wb_yinghe_roceagle"])
 portrait=!frames.has(boss.id)
 if(portrait)load('icons/monsters/'+boss.id+'.webp',disc.material)
 else load('sprites/monsters/'+boss.id+'/idle_down.webp',mat)
 sprite.visible=medal.visible=false
 return {update(t){
  const alive=!cell.done
  glow.intensity=alive?3.8+.6*Math.sin(2*t):0
  sprite.visible=alive&&ready&&!portrait
  medal.visible=alive&&ready&&portrait
  medal.position.y=y+1.35+.06*Math.sin(t*2)
 },dispose(){disposed=true;mat.map?.dispose();disc.material.map?.dispose()}}
}

