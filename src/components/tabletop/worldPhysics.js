import * as T from 'three'

// One WASM instance, one disposable spatial index per live street.
let boot
export function loadPhysicsEngine(){
 return boot ??= import('@dimforge/rapier3d-compat').then(async mod=>{
   const R=mod.default ?? mod
   await R.init()
   return R
 })
}
const biomes=[
 ['silvermoon mosswhisper qingqiu',0x8dfbd5,0xf9f4b9,.08,.39,'leaf'],
 ['ironforge moltenhold ashport bloodplume',0xff6321,0xffdc87,-.075,.29,'ember'],
 ['snowridge greyrock windhammer',0xc8deff,0xffffff,.17,.24,'snow'],
 ['longan pingjiang quanzhou yinghe dawnlight soriel',0xff94ac,0xffefdd,.13,.54,'petal'],
 ['tidehaven coast_ferry coral_bay canglue albena',0x93ceeb,0xffffff,.07,.93,'spray'],
 ['rotmarsh shadow_vale silent_tomb bone_hills',0x9cf8c9,0x9aadff,-.035,.21,'mist'],
 ['sunscorch stilltide_oasis sandcastle jinzhang windspeak',0xcb803b,0xffe7a8,.044,1.49,'sand'],
 ['',0xd68a3a,0xffdf76,.14,.62,'leaf']
]
function fleck(kind){
 const rows={
   leaf:['00000001','00001111','00111211','01112111','01121110','01211100','12000000','10000000'],
   snow:['00011000','01011010','00111100','11122111','11122111','00111100','01011010','00011000'],
   petal:['01100110','11111111','11111111','11111110','01121110','01121100','00221000','00010000'],
   ember:['00000000','00001000','00011000','00121000','00122100','00121000','00010000','00000000']
 }[kind]||['00000000','00000000','00011000','00122100','00122100','00011000','00000000','00000000']
 const bytes=new Uint8Array(256)
 Array.from(rows.join(''),(v,i)=>bytes.set([255, v==='2'?222:255,v==='2'?165:255,+v?255:0],4*i))
 const tex=new T.DataTexture(bytes,8,8)
 tex.needsUpdate=true
 return tex
}

// Seasonal debris participates in gravity and bounces off the actual terraces.
export function streetDebris(city,climate){
 const local=biomes.find(([keys])=>!keys||keys.split(' ').includes(city))
 if(!climate)return local
 const {season,snow,family}=climate
 if(season==='winter'&&snow>.2)return biomes[2]
 if(['ember','mist','spray','sand'].includes(local[5]))return local
 if(season==='spring')return biomes[3]
 if(season==='autumn')return biomes[biomes.length-1]
 if(season==='winter')return ['',0x98683b,0xd9b77c,.17,.72,'leaf']
 return ['',0x659f47,family==='forest'?0xbded93:0xc7cd71,.08,.39,'leaf']
}

export function worldPhysics(scene,area,terrace,walkable,climate,walls=[]){
 const [city,zone]=area.key.split('/')
 const [,a,b,g,wind,kind]=streetDebris(city,climate)
 const glow=kind==='ember'||kind==='mist'
 // Background weather is drawn by atmosphere(). Only simulate a small
 // near-field layer here, retaining real contact with paths and railings.
 const count=climate ? (glow?18:kind==='snow'?9:12) : kind==='snow'?72:42
 const pos=new T.BufferAttribute(new Float32Array(count*3),3).setUsage(T.DynamicDrawUsage)
 const color=new T.BufferAttribute(new Float32Array(count*3),3)
 const geo=new T.BufferGeometry().setAttribute('position',pos).setAttribute('color',color)
 const tex=fleck(kind)
 const mat=new T.PointsMaterial({map:tex,transparent:true,opacity:.85,vertexColors:true,size:kind==='leaf'||kind==='petal' ? .115 : .089,depthWrite:false,blending:glow?T.AdditiveBlending:T.NormalBlending})
 const particles=new T.Points(geo,mat)
 particles.frustumCulled=false
 particles.visible=false
 scene.add(particles)
 let disposed=false,R,world,feet,acc=0,t=0
 const rot={x:0,y:0,z:0,w:1},bodies=[],life=[]
 const direction=(zone?.length||0)%2?1:-1
 const base=new T.Color(a),tip=new T.Color(b)
 const {width:w,height:h,cells}=area
 // Compact coplanar tiles into horizontal strips. Solid upper portions block
 // pedestrians; pavement strips only receive falling debris.
 const ready=loadPhysicsEngine().then(api=>{
   if(disposed)return
   R=api
   world=new R.World({x:0,y:-9.81,z:0})
   world.timestep=1/30
   feet=new R.Ball(.151)
   for(let y=0;y<h;y++){
     let begin=0,prev
     for(let x=0;x<=w;x++){
       const level=x===w?null:!walkable(cells[y*w+x])?Infinity:Math.round(terrace(y-10,x-16)*10)/10
       if(x&&level!==prev){
         const wall=prev===Infinity
         const block=R.ColliderDesc.cuboid((x-begin)*.5,wall?20:.09,.5)
            .setTranslation((x+begin-1)*.5-16,wall?0:prev-.09,y-10)
            .setCollisionGroups(wall?0x10007:0x20005)
         world.createCollider(block)
         begin=x
       }
       prev=level
     }
   }
   // Legacy village solids already include .21 of clearance in their half extents.
   for(const [x,z,w,d] of walls){
     world.createCollider(R.ColliderDesc.cuboid(w-.21,20,d-.21)
       .setTranslation(x,0,z).setCollisionGroups(0x10007))
   }
   world.updateSceneQueries()
   for(let i=0;i<count;i++){
     const body=world.createRigidBody(R.RigidBodyDesc.dynamic().setGravityScale(g).setLinearDamping(1.65))
     world.createCollider(R.ColliderDesc.ball(.026).setCollisionGroups(0x40003).setRestitution(.21),body)
     bodies.push(body)
     life.push(0)
     base.clone().lerp(tip,Math.random()).toArray(color.array,i*3)
   }
 }).catch(err=>{console.warn('Street physics unavailable',err);world?.free();world=null})
 function tick(dt,hero,overview,night){
   if(!world)return
   particles.visible=!overview && t>0
   if(overview||dt<=0)return
   mat.opacity=glow ? .78+.14*Math.sin(t*2) : .72-.25*night
   acc+=Math.min(.067,dt)
   if(acc<1/30)return
   while(acc>=1/30){
     acc-=1/30;t+=1/30
     for(let i=0;i<count;i++){
       const body=bodies[i],p=body.translation()
       life[i]-=1/30
       if(life[i]<=0||Math.abs(p.x-hero.x)>10||Math.abs(p.z-hero.z)>9||Math.abs(p.y-hero.y)>8){
         let x,z
         for(let j=0;j<8;j++){
           x=hero.x+Math.random()*18-9;z=hero.z+Math.random()*12-8
           const u=Math.round(x)+16,v=Math.round(z)+10
           if(u>=0&&u<w&&v>=0&&v<h&&walkable(cells[v*w+u]))break
           x=hero.x;z=hero.z
         }
         body.setTranslation({x,y:terrace(z,x)+.12+Math.random()*(g>0?5:.8),z},true)
         body.setLinvel({x:direction*wind,y:g>0?-.26:.28,z:0},true)
         life[i]=2+Math.random()*5
       }else if(!body.isSleeping()){
         const v=body.linvel()
         body.setLinvel({x:v.x+direction*wind*(1+.44*Math.sin(i+t*1.4))*.055,y:v.y,z:v.z+.026*Math.cos(i*4+t)},true)
       }
     }
     world.step()
   }
   bodies.forEach((body,i)=>{const p=body.translation();pos.setXYZ(i,p.x,p.y,p.z)})
   pos.needsUpdate=true
 }
 return {ready,tick,
   blocked(x,z){
     return !!world&&!!world.intersectionWithShape({x,y:0,z},rot,feet,0,0x10001)
   },
   sweep(x,z,toX,toZ){
     if(!world||(x===toX&&z===toZ))return false
     // Query walls only. Pavement and airborne particles never block stairs.
     return !!world.castShape({x,y:0,z},rot,{x:toX-x,y:0,z:toZ-z},feet,1,false,0,0x10001)
   },
   dispose(){
     disposed=true;scene.remove(particles);geo.dispose();mat.dispose();tex.dispose()
     world?.free();world=null
   }
 }
}


