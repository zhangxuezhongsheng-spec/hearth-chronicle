import * as T from 'three'
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js'

const scratchPrecinctColor = new T.Color()
const farPrecinctCache = new Map<string, T.BufferGeometry>()

/** 取得並快取遠中景（L1/L2）聚落微縮地標合併幾何體（供 WorldAtlas3D 跨次開啟瞬時復用） */
export function getCachedFarPrecinct(id: string): T.BufferGeometry {
  let cached = farPrecinctCache.get(id)
  if (!cached) {
    cached = precinct(id, true)
    farPrecinctCache.set(id, cached)
  }
  return cached
}

// Local coordinates: one precinct, about 2.6 units across. Batch all masonry and trim.
export function precinct(id:string,far=false){
 const parts:T.BufferGeometry[]=[]
 const gold=0xd8a143,ivory=0xeee1c2,slate=0x364658,wood=0x784333,ink=0x182637,red=0x9e3427,jade=0x287477,fire=0xff6325
 const dark=['bloodplume','moltenhold','silent_tomb','shadow_vale','ashport','bone_hills'].includes(id)
 const rock=dark?0x534454:['ironforge','greyrock','snowridge'].includes(id)?0x908574:ivory
 const put=(g:T.BufferGeometry,c:number,x:number,y:number,z:number,a=0)=>{
   const m=g.index?g.toNonIndexed():g
   m.rotateY(a).translate(x,y,z);m.deleteAttribute('uv')
   scratchPrecinctColor.setHex(c)
   const cr=scratchPrecinctColor.r,cg=scratchPrecinctColor.g,cb=scratchPrecinctColor.b
   const rgb=new Float32Array(m.getAttribute('position').count*3)
   for(let i=0;i<rgb.length;i+=3){rgb[i]=cr;rgb[i+1]=cg;rgb[i+2]=cb}
   m.setAttribute('color',new T.BufferAttribute(rgb,3));parts.push(m)
 }
 const box=(x:number,y:number,z:number,w:number,h:number,d:number,c:number,a=0)=>put(new T.BoxGeometry(w,h,d),c,x,y,z,a)
 const cyl=(x:number,y:number,z:number,r:number,h:number,c:number,n=12,top=r)=>put(new T.CylinderGeometry(top,r,h,far?Math.min(n,8):n),c,x,y,z)
 const orb=(x:number,y:number,z:number,r:number,c:number,h=1)=>put(new T.SphereGeometry(r,far?8:20,far?5:10).scale(1,h,1),c,x,y,z)
 const ring=(x:number,y:number,z:number,r:number,c=gold)=>put(new T.TorusGeometry(r,.027,5,far?12:32),c,x,y,z)
 function radial(n:number,r:number,f:(x:number,z:number,a:number)=>void){
   for(let i=0;i<n;i++){const a=i*2*Math.PI/n;f(r*Math.sin(a),r*Math.cos(a),a)}
 }
 function tower(x:number,z:number,h:number,r:number,roof:number,wall=rock){
   cyl(x,h/2,z,r,h,wall,10,r*.84)
   cyl(x,h,z,r*1.13,.07,gold,10)
   cyl(x,h+r*1.25,z,r*1.2,r*2.55,roof,10,0)
   if(far)return
   for(const k of [.06,.54,.74])cyl(x,h*k,z,r*1.04,.048,slate,10)
   radial(10,r*.84,(u,v,a)=>box(x+u,h*.866,z+v,r*.29,h*.17,.021,dark?fire:ink,a))
   orb(x,h+r*2.55,z,.038,gold)
 }
 function hall(x:number,z:number,w:number,h:number,c:number,wall=rock){
   box(x,h/2,z,w,h,w*.65,wall)
   box(x,h,z,w*1.1,.065,w*.77,gold)
   put(new T.ConeGeometry(1,.36*w,4).rotateY(Math.PI/4).scale(w*.81,1,w*.56),c,x,h+.2*w,z)
   if(far)return
   for(const side of [-1,1])for(let i=-3;i<=3;i++){
     const u=x+i*w*.135
     box(u,h*.49,z+side*w*.327,w*.09,h*(i?.44:.92),.022,dark&&i?fire:ink)
     box(u+w*.061,h*.5,z+side*w*.347,.035,h,.05,wall)
   }
   for(let i=0;i<4;i++)box(x,.018+i*.035,z+w*.325+.19-i*.048,w*.44,.04,.055,ivory)
 }
 function tent(x:number,z:number,r:number,c:number){
   cyl(x,r*.38,z,r,r*.76,ivory,24)
   cyl(x,r,z,r*1.07,r*.54,c,24,r*.27)
   cyl(x,r*1.29,z,r*.3,.08,gold)
   box(x,r*.34,z+r,r*.46,r*.68,.05,red)
   if(!far)radial(16,r,(u,v)=>cyl(u+x,r*.4,v+z,.017,r*.8,wood,6))
 }
 function pagoda(x:number,z:number,n:number,r:number,c:number){
   for(let i=0;i<n;i++){
     const y=.42*i,k=r*(1-i*.105)
     box(x,y+.2,z,k*1.38,.4,k,red)
     box(x,y+.21,z,k*1.41,.22,k*1.04,ink)
     for(const side of [-1,1])for(let j=-2;j<=2;j++)box(x+j*k*.32,y+.2,z+side*k*.54,.045,.4,.046,gold)
     const geo=new T.CylinderGeometry(.55,1.55,.23,4,1).rotateY(Math.PI/4).scale(k,1,k*.76)
     const v=geo.attributes.position!
     for(let j=0;j<v.count;j++)if(v.getY(j)<0)v.setY(j,v.getY(j)+.035)
     put(geo,c,x,y+.435,z)
     if(!far)for(const a of [-1,1])for(const b of [-1,1]){
       box(x+a*k,y+.394,z+b*k*.8,.26*k,.038,.057,gold,0)
       orb(x+a*k*1.09,y+.445,z+b*k*.826,.046,gold)
     }
   }
   cyl(x,n*.42+.19,z,.075,.36,gold,8,0)
 }
 function flame(x:number,y:number,z:number,r:number){
   cyl(x,y,z,r*.74,.17,slate,12,r)
   for(let j=-1;j<=1;j++)put(new T.OctahedronGeometry(r*.48).scale(.76,j?1.6:2.5,.8),j?fire:0xffcb31,x+j*r*.45,y+r*.7,z)
 }
 const pair=(f:(side:number)=>void)=>{f(-1);f(1)}
 if(!far){
   cyl(0,.022,0,1.29,.044,dark?0x44363c:0xba9b75,40)
   cyl(0,.056,0,1.21,.035,dark?0x716065:0xdbc7a1,40)
   radial(32,1.24,(x,z,a)=>box(x,.051,z,.212,.026,.065,ivory,a))
 }
 switch(id){
 case 'dawnlight':
   cyl(0,.51,-.1,.67,1.02,ivory,24)
   cyl(0,1.05,-.1,.74,.11,gold,24)
   orb(0,1.07,-.1,.63,gold,1.1);ring(0,1.94,-.1,.19)
   radial(16,.675,(x,z,a)=>{
     box(x,.58,z-.1,.146,.68,.028,ink,a)
     if(!far){cyl(x,.52,z-.1,.033,1.04,ivory,8);box(x*1.52,.08,z*1.52,.062,.019,.29,gold,a)}
   })
   pair(i=>{tower(i*.78,-.43,1.06,.19,gold);hall(i*.83,.39,.46,.36,jade)})
   break
 case 'rhineburg':case 'silverkeep':case 'greyrock':case 'sandcastle':
   {const c=id==='rhineburg'?0x84342d:id==='sandcastle'?0xcb873f:slate
   hall(0,-.21,1.43,.86,c)
   pair(i=>{tower(i*.73,-.45,1.29,.233,c);tower(i*.57,.52,.69,.19,c)})
   if(id==='silverkeep')tower(0,-.39,1.94,.29,0x879eb1)
   if(id==='rhineburg'){hall(0,.66,.72,.44,c);ring(0,1.47,-.21,.13)}
   if(id==='greyrock')box(0,.64,.52,1.1,.21,.31,rock)
   if(!far)for(let j=-4;j<=4;j++)box(j*.135,.87,.263,.075,.12,.1,rock)
   break}
 case 'ironforge':case 'moltenhold':case 'snowridge':
   {const forge=id==='ironforge'
   cyl(0,.31,0,.69,.62,rock,8,.51)
   cyl(0,.57,0,.6,.074,gold,8)
   flame(0,.74,0,id==='snowridge'?.41:.57)
   pair(i=>{
     if(id==='snowridge'){hall(i*.8,0,.52,.36,slate);return}
     hall(i*.75,.18,.58,.44,slate)
     for(let j=0;j<(forge?2:3);j++){
       const x=i*(.42+.275*j),h=1.65-j*.31
       cyl(x,h/2,-.58,.158,h,rock,8,.112)
       cyl(x,h,-.58,.162,.1,slate,8);cyl(x,h+.054,-.58,.105,.02,fire)
       if(!far)for(let k=1;k<4;k++)cyl(x,h*k/4,-.58,.16,.04,gold,8)
     }
   })
   break}
 case 'silvermoon':case 'windspeak':case 'mosswhisper':
   cyl(0,.84,0,.32,1.68,wood,12,.14)
   radial(9,.53,(x,z,a)=>{
     put(new T.CylinderGeometry(.064,.112,1,7).rotateX(.81),wood,x*.68,1.21+.12*Math.sin(3*a),z*.68,a)
     put(new T.IcosahedronGeometry(.46,far?0:2).scale(1,.72,1),a<2?0x41845d:a<4?0x356f55:0x629552,x,1.61+.17*Math.sin(3*a),z)
   })
   orb(0,1.89,0,.59,0x609565,.74)
   cyl(0,.94,0,.61,.088,ivory,16)
   if(id==='silvermoon'){pair(i=>tower(i*.94,.23,1.47,.17,0x9ac9c9));ring(0,2.51,0,.196);cyl(0,.1,.85,.27,.07,jade,20)}
   else hall(.22,.55,.64,.53,jade,wood)
   break
 case 'canglue':
   pagoda(0,0,3,.55,jade)
   radial(8,1.03,(x,z)=>{cyl(x,.41,z,.082,.82,ivory,8);orb(x,.88,z,.102,0x48cfd6)})
   break
 case 'longan':case 'pingjiang':case 'quanzhou':case 'qingqiu':
   pagoda(0,-.25,id==='longan'?4:id==='quanzhou'?5:2,.72,id==='longan'?gold:jade)
   pair(i=>pagoda(i*.78,.48,id==='qingqiu'?1:2,.33,slate))
   break
 case 'bloodplume':case 'shadow_vale':case 'silent_tomb':case 'bone_hills':
   {const c=id==='shadow_vale'?0x693c99:id==='silent_tomb'?0x6d9187:red
   hall(0,0,1.21,.72,c)
   tower(0,-.32,id==='shadow_vale'?2:1.41,.34,c)
   pair(i=>{tower(i*.72,.23,id==='silent_tomb'?1.48:.91,.205,c)
     if(id==='bone_hills')put(new T.ConeGeometry(.138,1.16,10).rotateZ(-i*.31),ivory,i*.65,.59,.72)
     if(id==='bloodplume')flame(i*.44,.39,.81,.19)
     if(id==='silent_tomb')for(let k=0;k<5;k++)cyl(i*.49,.23,.4+k*.16,.043,.46,ivory,8)
   })
   ring(0,.72,.42,.128)
   break}
 case 'coast_ferry':case 'tidehaven':case 'ashport':case 'coral_bay':
   {const x=id==='coast_ferry'?0:.58
   cyl(x,.68,0,.3,1.36,rock,16,.189)
   for(const h of [.47,.92,1.33])cyl(x,h,0,.33-h*.051,.087,id==='ashport'?ink:red,16)
   cyl(x,1.53,0,.19,.32,gold);cyl(x,1.82,0,.31,.26,jade,12,0)
   radial(8,.19,(u,v)=>cyl(x+u,1.53,v,.021,.33,ink,6))
   if(x)hall(-.37,0,1.05,id==='tidehaven'?.83:.47,id==='ashport'?ink:jade)
   if(id==='tidehaven')pair(i=>tower(-.36+i*.46,-.41,1,.15,jade))
   break}
 case 'jinzhang':case 'yinghe':case 'sunscorch':
   tent(0,-.21,.77,id==='jinzhang'?gold:red)
   pair(i=>{tent(i*.79,.42,.34,jade);cyl(i*.46,.57,.76,.024,1.14,wood,6);box(i*.46+.13,1,.76,.26,.23,.024,red)})
   break
 case 'vale_market':
   hall(0,-.38,1.28,.62,red,wood)
   pair(i=>{cyl(i*.77,.37,-.25,.262,.74,ivory,16);cyl(i*.77,.91,-.25,.295,.34,red,16,0)})
   for(const x of [-.64,0,.64]){
     box(x,.19,.52,.55,.24,.32,wood)
     for(const i of [-1,1])box(x+i*.246,.32,.49,.038,.64,.038,wood)
     for(let j=-2;j<=2;j++)box(x+j*.115,.63,.52,.116,.07,.48,j%2?ivory:jade)
   }
   break
 case 'albena':
   hall(0,-.35,1.32,.56,red);tower(.35,0,1.68,.24,jade)
   for(let j=0;j<7;j++){const a=(j-3)*.39;tent(Math.sin(a),Math.cos(a),.175,j%2?red:jade)}
   break
 case 'stilltide_oasis':
   cyl(0,.1,0,.81,.072,jade,24);radial(6,.83,(x,z)=>tower(x,z,.54,.124,gold));break
 default:
   hall(0,0,1.4,.55,id==='rotmarsh'?0x967039:slate,wood)
   tower(-.45,-.26,1,.17,red,wood)
 }
 if(!far){
   if(id==='bloodplume'||id==='bone_hills'){
     pair(i=>{for(let j=0;j<5;j++){
       const a=.69+.35*j,r=1.11
       const x=i*Math.sin(a)*r,z=Math.cos(a)*r,h=.32+.048*j
       box(x,h/2,z,.135,h,.118,id==='bloodplume'?ink:ivory,a*i)
       cyl(x,h+.072,z,.091,.154,id==='bloodplume'?fire:ivory,5,0)
     }})
   }
   if(id==='dawnlight'){
     for(let j=0;j<16;j++){
       const a=j*Math.PI/8
       const rib=new T.TorusGeometry(.632,.013,5,18,Math.PI/2).scale(1,1.1,1)
       put(rib,ivory,0,1.07,-.1,a)
     }
     for(const x of [-.24,-.09,.09,.24])cyl(x,.39,.76,.04,.72,ivory)
     box(0,.76,.735,.66,.07,.3,gold)
     for(let i=0;i<5;i++)box(0,.09+i*.035,1.14-i*.07,.67-i*.041,.039,.08,ivory)
   }
   if(id==='silvermoon'||id==='windspeak'||id==='mosswhisper'){
     for(let j=0;j<43;j++){
       const a=j*2.4,r=.87*Math.sqrt((j+.5)/43)
       put(new T.IcosahedronGeometry(.19+.04*Math.cos(j),1),[0x659c67,0x468363,0x85ad65][j%3]!,r*Math.cos(a),2.19-r*r*.59+.07*Math.sin(j),r*Math.sin(a))
     }
     for(let i=0;i<28;i++)box(.409*Math.sin(i*.31),.1+i*.03,.409*Math.cos(i*.31),.14,.037,.23,ivory,i*.31)
   }
   if(id==='ironforge'||id==='moltenhold'){
     pair(i=>{ring(i*.77,.45,.408,.204);for(let k=0;k<8;k++)put(new T.BoxGeometry(.039,.41,.043).rotateZ(k*Math.PI/8),gold,i*.77,.45,.41)})
     for(let i=0;i<5;i++)box(0,.085+i*.08,1.03-i*.096,.68,.082,.11,slate)
   }
   if(id==='tidehaven'||id==='ashport'||id==='coral_bay'||id==='coast_ferry'){
     for(let j=-5;j<=5;j++)box(j*.135,.115,.756,.132,.063,.347,wood)
     for(let j=-3;j<=3;j++)cyl(j*.225,.154,.919,.033,.194,slate,7)
     for(let i=0;i<5;i++)box(-.59+.12*i,.214,.77,.11,.132,.13,i%2?gold:wood)
   }
   if(id==='longan'||id==='pingjiang'||id==='quanzhou'||id==='qingqiu'){
     pair(i=>{box(i*.29,.33,.81,.065,.61,.067,red);orb(i*.29,.64,.81,.055,gold)})
     for(const y of [.51,.68])box(0,y,.81,.91,.056,.117,red)
     box(0,.609,.871,.17,.144,.028,gold)
   }
   if(id==='silent_tomb'||id==='bloodplume'||id==='shadow_vale'){
     pair(i=>{for(let j=0;j<4;j++)put(new T.TorusGeometry(.104,.022,5,12,Math.PI).rotateY(Math.PI/2),ivory,i*.495,.45,.427+j*.176)})
   }
   if(id==='rivervale'){pair(i=>cyl(i*.73,.26,.35,.16,.51,wood,14));ring(0,.63,.48,.112)}
   if(id==='windhammer')for(let j=-4;j<=4;j++)box(.175*j,.174,.76,.042,.32,.045,wood)
   if(id==='rotmarsh')for(let j=0;j<6;j++)box(0,.128,.52+.119*j,.54,.053,.11,wood)
 }
 return mergeGeometries(parts)
}
