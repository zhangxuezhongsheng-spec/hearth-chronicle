import {seasonCrown} from './seasonFlora.js'
import * as T from 'three'

// Native pixel canvases. All marks are integer-sized, sampled without interpolation.
function canvas(w,h,draw){
 const c=document.createElement('canvas');c.width=w;c.height=h
 const ctx=c.getContext('2d')
 draw((x,y,col,a=1,b=1)=>{ctx.fillStyle=col;ctx.fillRect(Math.floor(x),Math.floor(y),a,b)})
 const m=new T.CanvasTexture(c);m.magFilter=m.minFilter=T.NearestFilter;m.generateMipmaps=false;m.colorSpace=T.SRGBColorSpace
 return m
}
export function atmosphere(scene,r,inside,night,riverTrees,riverSeason=null,customLamps=false,climate=null){
 if(inside)climate=null
 let seed=1789
 const rand=()=>((seed=seed*16807%2147483647)/2147483647)
 const time={value:0},phase={value:night?1:0}
 const isRiverSeason=!inside&&!!riverSeason
 const isWinter=isRiverSeason&&riverSeason==='winter'
 const isSpring=isRiverSeason&&riverSeason==='spring'
 const isSummer=isRiverSeason&&riverSeason==='summer'
 const isAutumn=isRiverSeason&&riverSeason==='autumn'
 const snow=climate?.snow??(isWinter?1:0)
 const dry=climate?.dry??0
 const family=climate?.family
 // Atmospheric scatter, bounce from local terrain, relief amplitude, haze distance.
 const regions={
  alpine:[0xbddfff,0xccc7dc,1.63,5],
  forest:[0x9acdbd,0x739779,.86,-4],
  coast:[0x90ddf4,0x7cafa9,.43,4],
  marsh:[0x84bdb3,0x7d9272,.45,-7],
  arid:[0xffcf89,0xe19553,.72,1],
  steppe:[0xebe0aa,0xc19768,.51,6],
  east:[0xd7c6e5,0xc78072,1.08,-1],
  temperate:[0xf1d6cc,0xc69d74,1,0]
 }
 const region=regions[family]
 const sun=new T.DirectionalLight(),sky=new T.HemisphereLight()
 scene.add(sky,sun,sun.target)
 sun.target.position.set(8,0,8);sun.position.set(-20.5,28.5,27.5);sun.castShadow=true
 if(region) sun.position.y=isSummer?40:isWinter?21:isAutumn?24:31
 Object.assign(sun.shadow.camera,{left:-36,right:36,bottom:-36,top:36,near:.2,far:91})
 sun.shadow.mapSize.set(2048,2048);sun.shadow.bias=-.00018;sun.shadow.normalBias=.024
 r.shadowMap.enabled=true;r.shadowMap.type=T.PCFShadowMap;r.shadowMap.autoUpdate=false;r.shadowMap.needsUpdate=true
 const rgba=(a,b)=>[new T.Color(a),new T.Color(b)]
 const seasonTone=isWinter
  ? {sky:[0xdbeeff,0x6b8fd9],gnd:[0x9cb4cc,0x45587a],sun:[0xf0f7ff,0x8bb6ff],fog:[0xc7ddf2,0x1a2646],bg:[0xcfe3f7,0x0d152c],mtn:[[0xdbeaf8,0xbcd2e8,0x8fa9c7],[0x3c527a,0x2c4066,0x203152]]}
  : isSpring
  ? {sky:[0xf2e4ff,0x7d98fa],gnd:[0xce967e,0x635982],sun:[0xffd6ad,0x7c9fea],fog:[0xf4c7bc,0x222b58],bg:[0xffdec8,0x111632],mtn:[[0xecb9bb,0xc996a9,0x94799a],[0x364473,0x29365e,0x202e51]]}
  : isSummer
  ? {sky:[0xd9f0ff,0x7597fb],gnd:[0xc4956b,0x5e5a82],sun:[0xffe198,0x779fea],fog:[0xcde2d9,0x1f2b56],bg:[0xbee2f5,0x101733],mtn:[[0xa5cebc,0x7daea5,0x5f8890],[0x324670,0x26375d,0x1d2e50]]}
  : isAutumn
  ? {sky:[0xffe2c0,0x7a92f0],gnd:[0xc97e58,0x625478],sun:[0xffa956,0x7a99e4],fog:[0xe9986b,0x242952],bg:[0xffb976,0x131530],mtn:[[0xe9996b,0xc87257,0x90565f],[0x37416c,0x2a345a,0x202b4d]]}
  : null
 const tones=seasonTone
  ? [[sky.color,...rgba(...seasonTone.sky)],[sky.groundColor,...rgba(...seasonTone.gnd)],[sun.color,...rgba(...seasonTone.sun)],[scene.fog.color,...rgba(...seasonTone.fog)],[scene.background,...rgba(...seasonTone.bg)]]
  : [[sky.color,...rgba(0xe6d9ff,0x7998fb)],[sky.groundColor,...rgba(0xcb8768,0x635982)],[sun.color,...rgba(0xffbd77,0x779fea)],[scene.fog.color,...rgba(0xed9983,0x222b58)],[scene.background,...rgba(inside?0x241822:0xffc892,inside?0x160f20:0x111632)]]
 if(region&&seasonTone){
  const haze=new T.Color(region[0])
  const bounce=new T.Color(region[1])
  tones[0][1].lerp(haze,.18)
  tones[1][1].lerp(bounce,.43*(1-snow))
  tones[2][1].lerp(haze,.13)
  tones[3][1].lerp(haze,.36)
  tones[4][1].lerp(haze,.38)
  tones[3][2].lerp(haze.clone().multiplyScalar(.065),.34)
 }
 const glows=[],leaves=[],layers=[]
 const halo=canvas(64,64,put=>{for(let j=0;j<64;j++)for(let i=0;i<64;i++){
 const d=Math.hypot(i-31.5,j-31.5)/32
 if(d<1)put(i,j,'rgba(255,178,70,'+((1-d)**3)+')')
 }})
 function lamp(x,y,z,size){
 const s=new T.Sprite(new T.SpriteMaterial({map:halo,blending:T.AdditiveBlending,depthWrite:false,fog:false}))
 s.position.set(x,y,z);s.scale.setScalar(size);s.renderOrder=5;scene.add(s);glows.push(s)
 }
 // Clustered boughs, individual leaf silhouettes and highlights.
 function crown(k){
 if(climate)return seasonCrown(canvas,k,climate)
 return canvas(112,136,put=>{
 const pal=k===6?['#1a2d3d','#274354','#3d6070','#9bb8ce','#d5e6f4','#f5faff']
  :k===5?['#3f5164','#5c7187','#8ea7be','#c7dced','#e4f0fa','#f8fcff']
  :k===3?['#462d50','#793860','#aa4973','#dc7796','#f6a8ba','#ffdbce']
  :k===4?['#132534','#203743','#225048','#336b52','#638343','#94a755']
  :k?['#251d37','#542837','#8e3e32','#bf5c28','#e78732','#ffd05c']
  :['#152032','#203138','#35452f','#637135','#99a239','#d5cd62']
 function limb(x,y,a,len,w){
 for(let i=0;i<len;i++){
 x+=Math.cos(a);y-=Math.sin(a);a+=(rand()-.5)*.083
 put(x-w/2,y,'#322231',w,2);put(x-w/2,y,'#855036',Math.max(1,w/3|0),1)
 }}
 limb(55,136,1.55,93,9)
 for(let a of [-1,1])for(let j=0;j<6;j++)limb(55,110-j*9,1.57+a*(.53+rand()*.6),34+rand()*12,4)
 for(let n=0;n<98;n++){
 let angle=rand()*6.28,rad=Math.sqrt(rand()),x=56+Math.cos(angle)*rad*41,y=51+Math.sin(angle)*rad*36
 if(k===4||k===6){y=12+89*rand();x=56+(rand()-.5)*(y*.28)}
 for(let i=0;i<175;i++){
 const u=rand()*26-13,v=rand()*24-12
 if(u*u+v*v>121+rand()*54)continue
 const p=Math.min(5,Math.max(0,Math.floor((k===5||k===6?2.45:2.05)-v*.19-u*.083+rand()*1.55)))
 put(x+u,y+v,pal[p],2+(rand()*3|0),2)
 if(rand()<.35)put(x+u-1,y+v-1,pal[Math.min(p+1,5)],2)
 }}
 })
 }
 if(!inside){
 const trees=[crown(0),crown(1),crown(2)]
 if(riverTrees?.some(t=>t[3]>2))trees.push(crown(3),crown(4))
 if(riverTrees?.some(t=>t[3]>4))trees.push(crown(5),crown(6))
 function tree(x,y,z,h,k){
 const o=new T.Mesh(new T.PlaneGeometry(h*.824,h),new T.MeshBasicMaterial({map:trees[k]||trees[0],alphaTest:.5}))
 o.castShadow=h<=9&&y>=-.4;o.userData.sorielTree=k>2;o.position.set(x,y+h/2,z);scene.add(o);leaves.push(o)
 }
 if(riverTrees){for(const [x,z,h,k,y=0] of riverTrees)tree(x,y,z,h,k)}else{
 for(let i=-7;i<16;i++)tree(i*2,0,46+rand()*2,5+rand()*3,Math.abs(i)%3)
 for(let j=-10;j<=15;j++)tree(j*2.7,1,-10-rand()*2,5+rand()*5,Math.abs(j)%3)
 for(let a of [-1,1]){
 for(let j=-4;j<=16;j++)tree(a*((a<0?21:38)+rand()*2),0,j*2,4+rand()*4,Math.abs(j)%3)
 for(let z of [7.7,13.7,18.5])tree(a*(a<0?19.8:36.8),0,z,4.3+rand(),2)
 for(let z of [4.86,8.13,11.6])lamp(a*(z===8.13?3.41:3.78),2.03,z+.23,3.55)
 }
 }
 for(let k=0;k<3;k++){
 const map=canvas(768,192,put=>{
 for(let i=0;i<768;i++){
 const relief=region?.[2]??1
 const y=76+k*17+relief*(18*Math.sin(i*.043+k*3)+13*Math.sin(i*.091)+6*Math.cos(i*.186+k))+rand()*3
 put(i,y,'#ffffff',1,192)
 if(family==='alpine'&&k<2&&y<71){
  const depth=(71-y)*.6+rand()*4
  put(i,y+depth,'#a5b9db',1,192)
  put(i,y+depth*.4,'#e2eeff',1,Math.max(1,Math.floor(depth*.52)))
 }
 if(family!=='arid'&&family!=='steppe'&&i%3===0){let h=rand()*13;for(let j=0;j<h;j++)put(i-j*.22,y-h+j,'#ffffff',1+Math.floor(j*.44),3)}
 }})
 const o=new T.Mesh(new T.PlaneGeometry(148,37),new T.MeshBasicMaterial({map,alphaTest:.4,fog:false}))
 const mtnDay=seasonTone?seasonTone.mtn[0][k]:[0xf2a683,0xcb7f73,0x986875][k]
 const mtnNight=seasonTone?seasonTone.mtn[1][k]:[0x364473,0x29365e,0x202e51][k]
 const [day,moon]=rgba(mtnDay,mtnNight)
 if(region)day.lerp(new T.Color(region[0]),.33-k*.05)
 o.position.set(0,12-k*2,-48+k*10);scene.add(o);layers.push([o.material.color,day,moon])
 }
 }else if(!customLamps)for(let x of [-1.53,1.53])lamp(x-11,2.3,-8.7,3)
 const dotCount=isWinter?380:isSpring?150:isAutumn?160:65
 const dots=new Float32Array(3*dotCount)
 const dotVel=new Float32Array(dotCount)
 for(let j=0;j<dotCount;j++){
  dots[3*j]=isRiverSeason?(rand()*66-22):(rand()*32-16)
  dots[3*j+1]=isRiverSeason?(rand()*15+.4):(rand()*6)
  dots[3*j+2]=isRiverSeason?(rand()*50-14):(rand()*24-8)
  dotVel[j]=isWinter?(1.15+rand()*.95):isSpring?(.55+rand()*.5):isAutumn?(.7+rand()*.6):0
 }
 const particleCol=isWinter?0xf4f9ff:isSpring?(family==='arid'?0xffdf93:family==='coast'?0xfff4d1:0xffbed4):isAutumn?0xf28d3e:0xffe299
 const particleSize=isWinter?.145:isSpring?.105:isAutumn?.115:.034
 const particleOpacity=isWinter?.9:isSpring?.82:isAutumn?.84:.58
 const particles=new T.Points(new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(dots,3)),new T.PointsMaterial({size:particleSize,color:particleCol,transparent:true,opacity:particleOpacity,depthWrite:false}))
 if(!inside)scene.add(particles)
 // Snow uses the illuminated Lambert surface, keeping cast shadows and skylight.
 const snowCode=`
 if(uWinterSnow>.09 && vUp>.35){
  vec2 pSnow=floor(vVillage.xz*22.);
  float drift=grain(floor(pSnow/23.))*.37+grain(floor(pSnow/7.))*.39+grain(pSnow)*.24;
  float ledge=smoothstep(.20,1.4,vVillage.y);
  float loadSnow=clamp(uWinterSnow*(.62+.5*ledge)+(drift-.54)*min(1.,uWinterSnow*2.),0.,1.);
  float weight=smoothstep(.35,.76,vUp)*smoothstep(.02,.66,loadSnow)*(.84+.14*ledge);
  vec3 irradiance=(reflectedLight.directDiffuse+reflectedLight.indirectDiffuse)/max(diffuseColor.rgb,vec3(.001));
  vec3 crust=mix(vec3(.67,.79,.94),vec3(.95,.98,1.),drift);
  outgoingLight=mix(outgoingLight,crust*irradiance*(.82+.21*drift),weight);
 }
 `
 const grainFn='float grain(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}'
 function cap(top){
  if(!snow)return
  const old=top.material.onBeforeCompile
  const cacheKey=top.material.customProgramCacheKey()
  top.material.customProgramCacheKey=()=>cacheKey+'-snow'
  top.material.onBeforeCompile=(s,renderer)=>{
   old.call(top.material,s,renderer)
   s.uniforms.uWinterSnow={value:snow}
   const v='varying vec3 vVillage; varying float vUp;\n'
   s.vertexShader=v+s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
   vVillage=(modelMatrix*vec4(position,1.)).xyz;
   vUp=abs(normalize(mat3(modelMatrix)*normal).y);`)
   s.fragmentShader=v+'uniform float uWinterSnow;\n'+grainFn+'\n'+s.fragmentShader.replace('#include <opaque_fragment>',snowCode+'\n#include <opaque_fragment>')
  }
 }
 function skin(m,stageCenter){
 m.castShadow=m.receiveShadow=true
 m.material.onBeforeCompile=s=>{
 s.uniforms.stageOrigin={value:new T.Vector2(...(stageCenter||[0,0]))}
 s.uniforms.isStage={value:stageCenter?1:0}
 s.uniforms.isRoom={value:inside?1:0};s.uniforms.dusk=phase;s.uniforms.clockTime=time;s.uniforms.uWinterSnow={value:snow};s.uniforms.uDry={value:dry}
 if(climate?.bounce){
  const map=climate.bounce
  s.uniforms.uBounce={value:map}
  s.uniforms.uTownSize={value:new T.Vector2(map.image.width*.5,map.image.height*.5)}
  s.fragmentShader='uniform sampler2D uBounce; uniform vec2 uTownSize;\n'+s.fragmentShader.replace('#include <opaque_fragment>', `
   vec2 coord=(vVillage.xz+vec2(16.5,10.5))/uTownSize;
   vec4 bounce=texture2D(uBounce,coord);
   float reach=1.-smoothstep(1.,6.,vVillage.y);
   outgoingLight*=mix(1.,.57+.43*bounce.a,reach);
   outgoingLight+=diffuseColor.rgb*bounce.rgb*reach*(.26-.18*dusk);
   #include <opaque_fragment>`)
 }
 const v='varying vec3 vVillage, vPigment, vLocal; varying float vUp;\n'
 s.vertexShader=v+s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
 vVillage=(instanceMatrix*vec4(position,1.)).xyz;vUp=normalize(mat3(instanceMatrix)*normal).y;vPigment=instanceColor;vLocal=position;`)
 s.fragmentShader=v+`uniform float isRoom,dusk,clockTime,isStage,uWinterSnow,uDry;uniform vec2 stageOrigin;
 ${grainFn}
 `+s.fragmentShader.replace('#include <opaque_fragment>',`
 vec3 P=vVillage,C=vPigment;
 vec2 uv=abs(vLocal.y)>.4999?P.xz:abs(vLocal.x)>.4999?P.zy:P.xy;
 vec2 pix=floor(uv*36.);
 float n=grain(pix),block=grain(floor(pix/3.));
 vec3 edge=abs(vLocal); float rim=max(min(edge.x,edge.y),min(max(edge.x,edge.y),edge.z));
 bool wood=C.r>C.g*1.75&&C.r<.49;
 float detail=.81+floor(n*4.)*.065+step(.65,block)*.117;
 if(wood)detail=.72+grain(floor(vec2(pix.x*.1,pix.y+sin(pix.x*.13))))*.48;
 detail*=1.-.37*step(.469+n*.018,rim);
 if(P.y<.01&&P.y>-.03){
 detail*=.85+.2*block;
 if(n>.971)detail*=.68;
 }
 outgoingLight*=detail;
 float wave=sin(clockTime*2.+P.x*2.+P.z)*.035;
 bool warmLamp=C.r>.84&&C.g>.37&&C.b<.17;
 if(warmLamp){
 outgoingLight+=vec3(1.,.47,.104)*(.74+wave+dusk*.79+uWinterSnow*.18)*(.9+.1*n);
 }
 bool isWater=(isRoom>.5 ? (P.y<.04 && abs(C.b-.242)<.012 && abs(C.g-.246)<.015) : C.b>C.r*1.45 && C.g>C.r*1.35 && (P.y<-.04 || C.r<.019&&C.g>.17&&C.b<.28));
 if(isWater){
 float ripple=grain(floor(vec2(pix.x*.13+sin(clockTime+pix.y*.18),pix.y*.74+clockTime*.85)));
 if(uWinterSnow>.5){
  float crack=grain(floor(pix*.22));
  vec3 iceDay=mix(vec3(.42,.68,.82),vec3(.78,.91,.98),step(.52,crack)*.58+block*.25);
  vec3 iceNight=mix(vec3(.13,.24,.40),vec3(.30,.46,.66),step(.52,crack)*.5+block*.2);
  outgoingLight=mix(iceDay,iceNight,dusk)*(.88+n*.16);
  outgoingLight+=vec3(.92,.97,1.)*step(.86,crack)*(.28-.14*dusk);
 }else{
  outgoingLight=mix(vec3(.032,.195,.214),vec3(.012,.042,.124),dusk)*(.6+ripple*.65);
  outgoingLight+=vec3(1.,.55,.18)*step(.84,ripple)*(.12+.8*pow(abs(cos(P.x*.88)),10.));
 }
 }
 if(!warmLamp && !isWater && P.y>-.45){
  if(uDry>.01 && vUp>.7 && C.g>C.r && C.g>C.b){
   outgoingLight=mix(outgoingLight,vec3(1.23,.85,.4)*outgoingLight.g,uDry*(.54+block*.4));
  }
  ${snowCode}
 }
 vec3 a=abs(P);float dz=min(abs(P.z-4.86),min(abs(P.z-8.13),abs(P.z-11.6)));
 vec3 delta=vec3(a.x-3.59,P.y-1.52,dz);
 float pool=exp(-.38*dot(delta,delta));
 if(isRoom>.5){vec2 q=P.xz-vec2(-11.,-6.);pool=.54*exp(-.089*dot(q,q));}else pool+=smoothstep(1.4,4.6,-P.z)*exp(-.32*pow(abs(P.y-3.),2.))*exp(-.27*dot(vec2(mod(P.x+2.82,5.64)-2.82,P.z+5.),vec2(mod(P.x+2.82,5.64)-2.82,P.z+5.)));
 outgoingLight+=pool*(.42+dusk*.96+wave)*vec3(1.,.43,.11)*(C+.074);
 if(isStage>.5){
  vec2 q=P.xz-stageOrigin;
  float footlights=exp(-.56*pow(abs(P.y-.58),2.)-.82*pow(abs(q.y-1.32),2.));
  float wall=exp(-.43*pow(abs(P.y-2.28),2.)-.64*pow(abs(q.y+1.1),2.));
  outgoingLight+=detail*C*(.28+.84*dusk)*(vec3(1.18,.68,.38)*footlights+vec3(.58,.79,1.38)*wall);
 }
 float shaft=pow(max(0.,sin(P.x*1.33+P.y*.9+P.z*.28+clockTime*.075)),6.);
 outgoingLight+=vec3(.048,.024,.008)*shaft*(1.-dusk);
 #include <opaque_fragment>`)
 }
 }
 const ivy=Array.from({length:4},(_,k)=>canvas(56,58,put=>{
 const colors=snow>.35?['#263848','#4a6375','#8fa8be','#d6e6f4','#f2f8fd']
  :isAutumn?['#2f1c1e','#6a2d24','#a84a28','#d98434','#f5c65c']
  :['#15242a','#264334','#416332','#8da63c','#bbce53']
 for(let j=0;j<14;j++){
 let x=rand()*52,y=rand()*8,h=8+rand()**2*47
 for(let a=0;a<h;a+=2){
 x+=rand()*3-1.5
 const i=rand()>.42?1:0
 put(x,y+a,colors[0],2,4)
 for(let side of [-1,1]){
 let u=x+side*rand()*5
 put(u,y+a,colors[i+1],4,4);put(u-1,y+a,colors[i+2],4,3);put(u,y+a,colors[i+3],2)
 if(rand()<.12){
 const flower=snow>.35?['#d84238','#eef6fc','#dcebf7','#f7fbff'][k]:['#f98262','#ffd07a','#ef7da1','#bdaafa'][k]
 put(u,y+a,flower,2,4);put(u-1,y+a+1,flower,4,2);put(u,y+a+1,'#fff7b6')
 }
 }
 }
 }
 }))
 function dress(o,y){
 o.vines=[]
 for(let a of [-1,1]){
 const m=new T.Mesh(new T.PlaneGeometry(1.24,1.31),new T.MeshBasicMaterial({map:ivy[Math.floor(rand()*4)],alphaTest:.42}))
 m.position.set(o.x+a*o.w*.35,y+o.h*.8-1.09,o.f+.37)
 scene.add(m);o.vines.push(m)
 }}
 const all=[...tones,...layers]
 let rainDim=0,snowVis=0
 const stormFogCol=new T.Color(0x526580),stormBgCol=new T.Color(0x3a4a63),stormNightFog=new T.Color(0x121b33),stormNightBg=new T.Color(0x090f20)
 const _scratchFogCol=new T.Color(),_scratchBgCol=new T.Color()
 function update(t,dt,dark,hero,zoom,weather='clear',wildOverview=null){
 time.value=t;phase.value=T.MathUtils.damp(phase.value,dark?1:0,4,dt)
 let k=phase.value
 for(const [c,a,b] of all)c.copy(a).lerp(b,k)
 const targetDim=inside?0:weather==='thunderstorm'?.72:weather==='heavy_rain'?.5:weather==='light_rain'||weather==='rain'?.24:weather==='mist'?.28:weather==='cloudy'?.16:weather==='snow'?.18:0
 rainDim=T.MathUtils.damp(rainDim,targetDim,3.2,dt||.016)
 if(!inside&&rainDim>.005){
  const fogTarget=_scratchFogCol.copy(stormFogCol).lerp(stormNightFog,k)
  const bgTarget=_scratchBgCol.copy(stormBgCol).lerp(stormNightBg,k)
  scene.fog.color.lerp(fogTarget,rainDim*.72)
  if(scene.background&&scene.background.isColor)scene.background.lerp(bgTarget,rainDim*.78)
 }
 sky.intensity=inside?1.86-k*.53:(1.65-k*.8)*(1-rainDim*.28)
 sun.intensity=(3.1-k*2.14)*(1-rainDim*.55)
 scene.fog.near=inside?15:16-rainDim*4.5;scene.fog.far=inside?35:46+(region?.[3]??0)-rainDim*12
 for(const o of leaves){
  if(wildOverview!==null){
   // Keep billboard roots fixed as the lens tilts into the map overview.
   const half=o.geometry.parameters.height*.5
   const base=o.userData.root??={y:o.position.y-half,z:o.position.z}
   const pitch=.16+.64*wildOverview
   o.rotation.x=-pitch
   o.position.y=base.y+Math.cos(pitch)*half
   o.position.z=base.z-Math.sin(pitch)*half
  }
  if(o.userData.sorielTree)o.material.color.setRGB(1-.57*k,1-.48*k,1-.22*k)
  o.rotation.z=Math.sin(t*.88+o.position.x)*(.009+rainDim*.018)
  if(riverTrees){
   // A crown close to the camera can fill the entire frame even at maximum zoom.
   const dz=hero?o.position.z-hero.z:0
   const overlap=hero?o.geometry.parameters.width*.5+.94-Math.abs(o.position.x-hero.x):0
   const cover=dz>0&&dz<zoom+.45 && (wildOverview===null||dz<o.geometry.parameters.height+1.2) ? T.MathUtils.smoothstep(overlap,0,.66) : 0
   const near=T.MathUtils.smoothstep(dz/zoom,.38,.8)
   if(!o.material.transparent){o.material.transparent=true;o.material.depthWrite=false;o.material.alphaTest=.015}
   const opacity=1-cover*.8
   o.material.opacity=hero?T.MathUtils.damp(o.material.opacity,opacity,18,dt):1
  }
 }
 glows.forEach((o,i)=>o.material.opacity=.44+k*.54+(isWinter?.14:0)+rainDim*.18+.043*Math.sin(t*4+i))
 if(isWinter){
  // 冬天不是隨時都下雪：3D 飄雪粒子僅在 weather === 'snow' 時淡入飄落，雪晴或多雲時自動停雪
  const wantSnow=weather==='snow'&&snow>0?1:0
  snowVis=T.MathUtils.damp(snowVis,wantSnow,3.5,dt||.016)
  particles.visible=snowVis>.015
  particles.material.opacity=particleOpacity*snowVis
  if(particles.visible){
   const pos=particles.geometry.attributes.position
   const stepDt=Math.min(dt||.016,.05)
   for(let j=0;j<dotCount;j++){
    let px=pos.getX(j)+Math.sin(t*1.1+j*.7)*.38*stepDt
    let py=pos.getY(j)-dotVel[j]*stepDt
    let pz=pos.getZ(j)+Math.cos(t*.85+j*.5)*.23*stepDt
    if(py<.05){py=14.5+(j%5)*.35;px=((j*37)%66)-22;pz=((j*23)%50)-14}
    pos.setXYZ(j,px,py,pz)
   }
   pos.needsUpdate=true
  }
 }else if(isSpring||isAutumn){
  const rainHide=weather==='heavy_rain'||weather==='thunderstorm'?0:1
  particles.visible=rainHide>0
  if(particles.visible){
   const pos=particles.geometry.attributes.position
   const driftX=isSpring?.55:.48
   const stepDt=Math.min(dt||.016,.05)
   for(let j=0;j<dotCount;j++){
    let px=pos.getX(j)+Math.sin(t*1.1+j*.7)*driftX*stepDt
    let py=pos.getY(j)-dotVel[j]*stepDt
    let pz=pos.getZ(j)+Math.cos(t*.85+j*.5)*(driftX*.6)*stepDt
    if(py<.05){py=14.5+(j%5)*.35;px=((j*37)%66)-22;pz=((j*23)%50)-14}
    pos.setXYZ(j,px,py,pz)
   }
   pos.needsUpdate=true
  }
 }else{
  particles.visible=weather==='clear'||weather==='cloudy'
  particles.position.set(Math.sin(t*.23)*1.5,Math.sin(t*.57)*.41,Math.cos(t*.2))
 }
 }
 return {skin,cap,lamp,update,dress,dispose(){climate?.bounce?.dispose();sun.shadow.dispose();particles.geometry.dispose();particles.material.dispose()}}
}

