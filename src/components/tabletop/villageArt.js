import * as T from 'three'

// Native pixel canvases. All marks are integer-sized, sampled without interpolation.
function canvas(w,h,draw){
 const c=document.createElement('canvas');c.width=w;c.height=h
 const ctx=c.getContext('2d')
 draw((x,y,col,a=1,b=1)=>{ctx.fillStyle=col;ctx.fillRect(Math.floor(x),Math.floor(y),a,b)})
 const m=new T.CanvasTexture(c);m.magFilter=m.minFilter=T.NearestFilter;m.generateMipmaps=false;m.colorSpace=T.SRGBColorSpace
 return m
}
export function atmosphere(scene,r,inside,night,riverTrees){
 let seed=1789
 const rand=()=>((seed=seed*16807%2147483647)/2147483647)
 const time={value:0},phase={value:night?1:0}
 const sun=new T.DirectionalLight(),sky=new T.HemisphereLight()
 scene.add(sky,sun,sun.target)
 sun.target.position.set(8,0,8);sun.position.set(-20.5,28.5,27.5);sun.castShadow=true
 Object.assign(sun.shadow.camera,{left:-36,right:36,bottom:-36,top:36,near:.2,far:91})
 sun.shadow.mapSize.set(2048,2048);sun.shadow.bias=-.00018;sun.shadow.normalBias=.024
 r.shadowMap.enabled=true;r.shadowMap.type=T.PCFShadowMap;r.shadowMap.autoUpdate=false;r.shadowMap.needsUpdate=true
 const rgba=(a,b)=>[new T.Color(a),new T.Color(b)]
 const tones=[ [sky.color,...rgba(0xe6d9ff,0x7998fb)],[sky.groundColor,...rgba(0xcb8768,0x635982)],[sun.color,...rgba(0xffbd77,0x779fea)],[scene.fog.color,...rgba(0xed9983,0x222b58)],[scene.background,...rgba(inside?0x241822:0xffc892,inside?0x160f20:0x111632)] ]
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
 return canvas(112,136,put=>{
 const pal=k===3?['#462d50','#793860','#aa4973','#dc7796','#f6a8ba','#ffdbce']:k===4?['#132534','#203743','#225048','#336b52','#638343','#94a755']:k?['#251d37','#542837','#8e3e32','#bf5c28','#e78732','#ffd05c']:['#152032','#203138','#35452f','#637135','#99a239','#d5cd62']
 function limb(x,y,a,len,w){
 for(let i=0;i<len;i++){
 x+=Math.cos(a);y-=Math.sin(a);a+=(rand()-.5)*.083
 put(x-w/2,y,'#322231',w,2);put(x-w/2,y,'#855036',Math.max(1,w/3|0),1)
 }}
 limb(55,136,1.55,93,9)
 for(let a of [-1,1])for(let j=0;j<6;j++)limb(55,110-j*9,1.57+a*(.53+rand()*.6),34+rand()*12,4)
 for(let n=0;n<98;n++){
 let angle=rand()*6.28,rad=Math.sqrt(rand()),x=56+Math.cos(angle)*rad*41,y=51+Math.sin(angle)*rad*36
 if(k===4){y=12+89*rand();x=56+(rand()-.5)*(y*.25)}
 for(let i=0;i<175;i++){
 const u=rand()*26-13,v=rand()*24-12
 if(u*u+v*v>121+rand()*54)continue
 const p=Math.min(5,Math.max(0,Math.floor(2.05-v*.19-u*.083+rand()*1.55)))
 put(x+u,y+v,pal[p],2+(rand()*3|0),2)
 if(rand()<.35)put(x+u-1,y+v-1,pal[Math.min(p+1,5)],2)
 }}
 })
 }
 if(!inside){
 const trees=[crown(0),crown(1),crown(0)]
 if(riverTrees?.some(t=>t[3]>2))trees.push(crown(3),crown(4))
 function tree(x,y,z,h,k){
 const o=new T.Mesh(new T.PlaneGeometry(h*.824,h),new T.MeshBasicMaterial({map:trees[k],alphaTest:.5}))
 o.userData.sorielTree=k>2;o.position.set(x,y+h/2,z);scene.add(o);leaves.push(o)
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
 const y=76+k*17+18*Math.sin(i*.043+k*3)+13*Math.sin(i*.091)+6*Math.cos(i*.186+k)+rand()*3
 put(i,y,'#ffffff',1,192)
 if(i%3===0){let h=rand()*13;for(let j=0;j<h;j++)put(i-j*.22,y-h+j,'#ffffff',1+Math.floor(j*.44),3)}
 }})
 const o=new T.Mesh(new T.PlaneGeometry(148,37),new T.MeshBasicMaterial({map,alphaTest:.4,fog:false}))
 o.position.set(0,12-k*2,-48+k*10);scene.add(o);layers.push([o.material.color,...rgba([0xf2a683,0xcb7f73,0x986875][k],[0x364473,0x29365e,0x202e51][k])])
 }
 }else for(let x of [-1.53,1.53])lamp(x-11,2.3,-8.7,3)
 const dots=new Float32Array(3*65)
 for(let j=0;j<65;j++){dots[3*j]=rand()*32-16;dots[3*j+1]=rand()*6;dots[3*j+2]=rand()*24-8}
 const particles=new T.Points(new T.BufferGeometry().setAttribute('position',new T.BufferAttribute(dots,3)),new T.PointsMaterial({size:.034,color:0xffe299,transparent:true,opacity:.58,depthWrite:false}))
 if(!inside)scene.add(particles)
 function skin(m,stageCenter){
 m.castShadow=m.receiveShadow=true
 m.material.onBeforeCompile=s=>{
 s.uniforms.stageOrigin={value:new T.Vector2(...(stageCenter||[0,0]))}
 s.uniforms.isStage={value:stageCenter?1:0}
 s.uniforms.isRoom={value:inside?1:0};s.uniforms.dusk=phase;s.uniforms.clockTime=time
 const v='varying vec3 vVillage, vPigment, vLocal;\n'
 s.vertexShader=v+s.vertexShader.replace('#include <begin_vertex>',`#include <begin_vertex>
 vVillage=(instanceMatrix*vec4(position,1.)).xyz;vPigment=instanceColor;vLocal=position;`)
 s.fragmentShader=v+`uniform float isRoom,dusk,clockTime,isStage;uniform vec2 stageOrigin;
 float grain(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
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
 if(C.r>.84&&C.g>.37&&C.b<.17){
 outgoingLight+=vec3(1.,.47,.104)*(.74+wave+dusk*.79)*(.9+.1*n);
 }
 if(C.b>C.r*2.0 && C.g>C.r*2.&&(P.y<0.||C.r<.019&&C.g>.17&&C.b<.28)){
 float ripple=grain(floor(vec2(pix.x*.13+sin(clockTime+pix.y*.18),pix.y*.74+clockTime*.85)));
 outgoingLight=mix(vec3(.032,.195,.214),vec3(.012,.042,.124),dusk)*(.6+ripple*.65);
 outgoingLight+=vec3(1.,.55,.18)*step(.84,ripple)*(.12+.8*pow(abs(cos(P.x*.88)),10.));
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
 const colors=['#15242a','#264334','#416332','#8da63c','#bbce53']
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
 const flower=['#f98262','#ffd07a','#ef7da1','#bdaafa'][k]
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
 function update(t,dt,dark,hero,zoom){
 time.value=t;phase.value=T.MathUtils.damp(phase.value,dark?1:0,4,dt)
 let k=phase.value
 for(const [c,a,b] of all)c.copy(a).lerp(b,k)
 sky.intensity=inside?1.86-k*.53:1.65-k*.8;sun.intensity=3.1-k*2.14
 scene.fog.near=inside?15:16;scene.fog.far=inside?35:46
 for(const o of leaves){
  if(o.userData.sorielTree)o.material.color.setRGB(1-.57*k,1-.48*k,1-.22*k)
  o.rotation.z=Math.sin(t*.88+o.position.x)*.009
  if(riverTrees){
   // A crown close to the camera can fill the entire frame even at maximum zoom.
   const dz=hero?o.position.z-hero.z:0
   const overlap=hero?o.geometry.parameters.width*.5+.94-Math.abs(o.position.x-hero.x):0
   const cover=dz>0&&dz<zoom+.45 ? T.MathUtils.smoothstep(overlap,0,.66) : 0
   const near=T.MathUtils.smoothstep(dz/zoom,.38,.8)
   if(!o.material.transparent){o.material.transparent=true;o.material.depthWrite=false;o.material.alphaTest=.015}
   const opacity=1-cover*.8
   o.material.opacity=hero?T.MathUtils.damp(o.material.opacity,opacity,18,dt):1
  }
 }
 glows.forEach((o,i)=>o.material.opacity=.44+k*.54+.043*Math.sin(t*4+i))
 particles.position.set(Math.sin(t*.23)*1.5,Math.sin(t*.57)*.41,Math.cos(t*.2))
 }
 return {skin,lamp,update,dress,dispose(){sun.shadow.dispose();particles.geometry.dispose();particles.material.dispose()}}
}

