import {buildRiver,bridgeHeight} from './riverQuarter.js'
import {dressingRoom} from './starlightStage.js'
import {cottages,heightAt,district,paved} from './lanePlan.js'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import quarterUrl from './quarter.glb?url'
let quarter
import {atmosphere} from './villageArt.js'
import {syncNpcAgents,tickWorldEcosystem,findSmoothPath,isPointWalkable} from '@/engine/freeMove'
import {walkable} from '@/engine/grid'
import * as T from 'three'
import {charSpriteUrl} from '../ui/charSprites'
export function street(root,{night,area,start,leader,sites,step,act,enabled,focus}){
const scene=new T.Scene(),cam=new T.PerspectiveCamera(38,1,.1,180),r=new T.WebGLRenderer({antialias:false})
root.append(r.domElement);r.setPixelRatio(Math.min(devicePixelRatio,1.5));scene.background=new T.Color(0xf9dcaf)
scene.fog=new T.Fog(0xf5d1ae,19,52);let lift=0;const boxes=[],walls=[],spots=[],obj=new T.Object3D(),wood=0x663e30,oak=0xa66b40,cream=0xf0d5a2,stone=0xa69a83,ink=0x332e30,brass=0xe4ac50,teal=0x337676,red=0xb54b32,blue=0x445977
let seed=39;function rand(){seed=seed*16807%2147483647;return seed/2147483647}
const pick=a=>a[Math.floor(rand()*a.length)]
function B(x,y,z,w,h,d,c,rz=0){obj.position.set(x,y+lift,z);obj.scale.set(w,h,d);obj.rotation.set(0,0,rz);obj.updateMatrix();boxes.push([obj.matrix.clone(),c])}
function solid(x,z,w,d){walls.push([x,z,w/2+.21,d/2+.21])}
function site(x,z,name,info){spots.push({x,z,name,info})}
function tub(x,z,h=.57){
 B(x,h/2,z,.51,h,.51,oak);for(let y of [.13,.82])B(x,h*y,z,.54,.055,.54,ink)
}
function flowers(x,z,w=1){
 B(x,.17,z,w,.34,.35,oak);B(x,.36,z,w+.06,.09,.39,wood)
 for(let i=0;i<w*9;i++){let u=x+(rand()-.5)*w;B(u,.49,z,.18,.23,.24,pick([0x547038,0x789740]));B(u,.59+rand()*.16,z+rand()*.12,.104,.126,.115,pick([0xffdc5a,0xffedc4,0xd25855]))}
}
function fence(x,z,w){
 for(let y of [.24,.53])B(x,y,z,w,.11,.092,oak)
 for(let j=0;j<=Math.round(w/.64);j++){let a=x-w/2+j*w/Math.round(w/.64);B(a,.36,z,.13,.72,.13,wood);B(a,.74,z,.16,.07,.16,brass)}
 solid(x,z,w,.11)
}
function label(x,y,z,text){
 const a=document.createElement('canvas');a.width=384;a.height=84;const c=a.getContext('2d');c.fillStyle='#45291e';c.fillRect(0,0,384,84);c.strokeStyle='#e4af62';c.lineWidth=4;c.strokeRect(5,5,374,74);c.font='bold 46px KaiTi,serif';c.textAlign='center';c.fillStyle='#ffe9ab';c.fillText(text,192,58)
 const map=new T.CanvasTexture(a);map.colorSpace=T.SRGBColorSpace
 const m=new T.Mesh(new T.PlaneGeometry(2.04,.43),new T.MeshBasicMaterial({map}));m.position.set(x,y+lift,z);scene.add(m);return m
}
const roofs=[];function house(x,z,w,h,c,name,info){
 h=Math.max(3.42,h*1.16)
 const d=2.65,f=z+d/2
 const masonry=name.includes('礼拜')||name.includes('珠宝')?[0xeee0ba,0xd2bd98,0xf3e1c1]:name.includes('铁匠')||name.includes('酒馆')?[0xb46c4b,0xb97551,0xc88b62]:name.includes('魔法')||name.includes('情报')?[0x85809a,0x918ba3,0x9c90a2]:name.includes('裁缝')||name.includes('暗香')?[0xe1a08a,0xd99983,0xeaa78e]:[0xdfc091,0xeacfa7,0xe8c89b]
 const start=boxes.length;solid(x,z,w,d);B(x,h/2,z,w,h,d,cream);B(x,.25,z,w+.12,.5,d+.12,stone)
 for(let y of [.53,h-.06,h*.61])B(x,y,z,w+.14,.144,d+.14,wood)
 for(let row=0;row<11;row++)for(let j=0;j<10;j++){
 let w0=(w-.24)/10
 B(x+(j-4.5)*w0,.18+row*h/11,f+.014,w0-.012,h/11-.018,.03,pick(masonry))
 }
 for(let a of [-1,1]){
 for(let k of [.49,.174])B(x+a*w*k,h/2,z,.14,h,d+.18,wood)
 let u=x+a*w*.333
 for(let y of [1.15,h*.798]){
 B(u,y,f+.11,.77,.86,.09,wood);B(u,y,f+.17,.6,.67,.05,0xf4b457)
 B(u,y,f+.21,.06,.7,.05,wood);B(u,y,f+.21,.65,.065,.05,wood)
 for(let t of [-1,1])B(u+t*.436,y,f+.126,.138,.74,.09,c)
 }
 flowers(u,f+.29,.97)
 }
 for(let a of [-1,1]){
 B(x+a*w*.42,h*.53,f+.119,.12,.98,.123,wood,-a*.74)
 for(let j=0;j<4;j++)B(x+a*w*.47,.15+j*.26,f+.11,.32,.235,.14,stone)
 for(let j=0;j<3;j++)B(x+a*.29,.33+j*.41,f+.268,.17,.052,.036,ink)
 }
 B(x,.765,f+.12,.88,1.53,.14,wood)
 for(let j=-2;j<=2;j++)B(x+.139*j,.72,f+.21,.129,1.38,.08,oak)
 B(x+.248,.72,f+.29,.084,.084,.08,brass)
 B(x,.09,f+.34,1.06,.18,.55,stone);const board=label(x,1.825,f+.28,name)
 for(let side of [-1,1]){
 for(let y of [1.14,h*.8]){
 let u=x+side*w*.333
 B(u,y-.474,f+.21,.99,.096,.21,wood)
 for(let j=-1;j<=1;j++)B(u+j*.225,y+.428,f+.19,.199,.093,.12,oak)
 }
}
if(name==='钟楼礼拜堂'){
 for(let a of [-1,1]){
 B(x+a*1.11,2.41,f+.2,.45,1.63,.081,teal);B(x+a*1.11,2.48,f+.25,.27,.31,.05,brass)
 B(x+a*1.11,1.68,f+.26,.45,.09,.06,brass)
 }
}else if(name.includes('酒馆')||name.includes('旅店')){
 B(x,2.28,f+.34,w*.86,.18,.88,wood)
 for(let j=-8;j<=8;j++)B(x+j*.254,2.6,f+.76,.068,.6,.068,oak)
 B(x,2.9,f+.76,w*.85,.081,.092,wood)
}
for(const a of [-1,1]){
 B(x+a*.76,1.48,f+.31,.19,.31,.21,brass)
 B(x+a*.76,1.68,f+.31,.24,.096,.24,ink)
}
roofs.push({start,end:boxes.length,x,z,w,f,h,name,board})

}
const backstage=area.key==="sm/sm_idol_backstage",inside=backstage||!!area.indoor,cxRoom=(area.width-1)/2-16
const river=!inside&&area.key.startsWith('rivervale/'),bank=area.key==='rivervale/bank'
let quarterData
function terrace(z,x=0){return inside?0:river?(bank?bridgeHeight(x,z):0):heightAt(z,x)}
if(inside){
 const w=area.width,h=area.height,cx=(w-1)/2-16
 scene.background=new T.Color(0x261b1b)
 const accent=({bank_f_in:0x933c26,bank_g_in:teal,upper_c_in:blue,bank_d_in:0x813951,nanyuan_m_in:0x493663,bank_in:0x285344,bank_i_in:0x42628b,upper_b_in:0x7d2849,nanyuan_j_in:0x884623,upper_n_in:0x264852,bank_s_in:0x567437,bank_t_in:0x92392a})[area.key.split('/')[1]]||red
 const chapel=area.key.includes('_c_in')
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
 const x=i-16,z=j-10,k=area.cells[j*w+i].kind
 for(let t=-2;t<=2;t++)B(x,-.07,z+t*.2,.99,.13,.19,pick(chapel?[0xa69279,0xb09d89]:[0x875337,0x946040,0x9c6948,0x88573c]))
 if(k==='carpet'||k==='link'){B(x,.01,z,1,.025,1,accent);for(let a of [-1,1])B(x+a*.46,.03,z,.035,.02,1,brass)}
 if(k==='wall'&&j<h-1){
 const height=j===0?4.8:i===0||i===w-1?3.3:1
 B(x,height/2,z,1,height,1,wood)
 for(let t=0;t<height*3-1;t++)B(x,.19+t*.33,z,.98,.315,1.02,pick([0xcaa06e,0xcfa975,0xb98c65]))
 B(x,height,z,1,.22,1.1,oak)
 if(!j){B(x,5.6,z,1,1.46,1,wood);B(x,4.98,z,1,.16,1.29,ink)}
 if(!j){
 B(x,1,z,1,.15,1.15,wood)
 if(i%2===0)B(x,2.4,z,.18,4.8,1.25,wood)
 else{
 B(x,2.82,z+.55,.86,1.69,.14,wood)
 for(let a of [-1,1])for(let b of [-1,0,1])B(x+a*.18,2.84+b*.47,z+.64,.31,.42,.062,chapel?pick([blue,brass,teal]):0xeaaa52)
 B(x,1.97,z+.68,1,.12,.32,oak)
 }
 }
 }
 if(k==='shelf'||k==='crate'||k==='nightstand'){
 const n=k==='shelf'?4:1
 B(x,n*.31,z,.94,n*.62,.64,wood)
 for(let l=0;l<n;l++){
 B(x,l*.62+.08,z+.07,1,.11,.82,oak)
 for(let a=-2;a<=2;a++)B(x+a*.153,l*.62+.32,z+.33,.135,.28+rand()*.18,.21,pick([red,teal,brass,cream,blue]))
 }}
 if(k==='fireplace'){B(x,.86,z,.99,1.7,.76,stone);B(x,.68,z+.4,.81,1,.08,ink);for(let a=-2;a<=2;a++)B(x+a*.135,.45,z+.46,.13,.62-Math.abs(a)*.16,.11,a%2?0xe0501e:brass);B(x,1.43,z+.1,1.1,.16,1,oak)}
 if(k==='table'||k==='counter'){B(x,.37,z,.91,.74,.59,wood);B(x,.77,z,1,.1,.73,oak);B(x,.62,z+.31,.86,.045,.04,brass);B(x,.84,z,.41,.04,.26,cream)}
 if(k==='barrel')tub(x,z,.81)
 if(k==='plant')flowers(x,z,.73)
 if(k==='bed'){B(x,.19,z,.93,.38,1,oak);B(x,.42,z,.85,.15,.96,accent);B(x,.55,z-.29,.73,.13,.32,cream)}
 }
 if(backstage)dressingRoom(B,cx)
 else{
 // Display stock on the rear shelves and counters, leaving the central aisle clear.
 const room=area.key.split('/')[1]
 for(const side of [-1,1]){
 const x=cx+side*2.42,z=-8.51
 B(x,1.71,z,1.05,.085,.54,wood)
 if(room==='bank_in'||room==='nanyuan_j_in'){
 for(let j=-2;j<=2;j++)for(let k=0;k<4-Math.abs(j);k++)B(x+j*.17,1.79+k*.093,z,.16,.083,.2,room==='bank_in'?brass:pick([teal,blue,red,cream]),room==='bank_in'?0:.78)
 }else if(room==='bank_g_in'||room==='upper_n_in'){
 B(x,2.28,z,.97,1,.11,wood)
 for(let j=0;j<4;j++){const u=x+(j%2-.5)*.42,y=2.05+Math.floor(j/2)*.46;B(u,y,z+.1,.34,.4,.04,cream,.09*j);B(u,y+.13,z+.13,.06,.07,.04,red)}
 }else if(room==='bank_f_in'){
 B(x,1.87,z,.42,.23,.41,ink);B(x,2.05,z,.94,.17,.47,0x535560)
 }else if(chapel){
 for(let j=-1;j<=1;j++){B(x+j*.25,2.06,z,.11,.63,.11,cream);B(x+j*.25,2.45,z,.1,.15,.1,brass,.5)}
 }else if(room==='bank_d_in'||room==='bank_i_in'||room==='upper_b_in'){
 for(let j=0;j<4;j++)B(x,1.81+j*.13,z,.8-j*.05,.12,.46,[red,cream,teal,brass][j])
 }else{
 for(let j=-1;j<=1;j++){const u=x+j*.3;B(u,1.96,z,.23,.43,.23,pick([teal,blue,red]));B(u,2.21,z,.11,.19,.11,brass);B(u,1.95,z+.13,.13,.15,.02,cream)}
 }
 }
 label(cx,3.58,-9.12,area.name.split('・').pop())
 for(let a of [-1,1]){
 B(cx+a*1.53,2.91,-9.23,.67,2.24,.08,accent)
 B(cx+a*1.53,2.05,-9.16,.68,.09,.06,brass)
 B(cx+a*1.53,2.81,-9.14,.37,.37,.08,brass,.785)
 }
 }
}else if(river){
 quarterData=buildRiver({area,bank,scene,boxes,B,house,roofs,label,pick,rand,tub,flowers,wood,oak,ink,brass,cream,stone,teal,blue,red})
}else{
B(8,-.33,8,66,.55,48,0x526538)
for(let i=-43;i<72;i++)for(let j=-32;j<65;j++){
 let x=i*.49+(j%2)*.22,z=j*.465
 if(Math.abs(z)<1.36)continue
 let lane=paved(x,z)||(Math.abs(x)<6.75&&z>7&&z<14)||Math.abs(z+3)<1.47||(Math.abs(z-3)<1.46&&x>-14)||(Math.abs(z-8.6)<1.18&&x>-13&&x<14)||Math.abs(z-6)<.8&&Math.abs(x)>10&&Math.abs(x)<17||Math.abs(Math.abs(x)-5)<.85&&z>8||Math.abs(z-15)<.86||[-10,0,10,18,28].some(t=>Math.abs(x-t)<1.38)||Math.abs(x)<4&&z>0&&z<10
 B(x,-.065,z,.483,.12,.455,lane?pick([0xbfa98c,0xd0b99b,0xc9b49a,0xc3b099,0xd6bea0]):pick([0x809543,0x839945,0x8da452,0x899f4b]))
}
B(8,-.085,0,60,.07,2.86,0x398f94)
for(let j=0;j<720;j++)B(rand()*54-19,-.042,rand()*2.64-1.32,rand()*.48+.08,.012,.046,pick([0x97d4be,0x5fb2b2,0x327d88]))
for(let a of [-1,1])for(let j=-38;j<=69;j++)B(j*.48,.025,a*1.39,.47,.21,.28,stone)
for(let x of [-10,0,10,18,28]){
 for(let j=-8;j<=8;j++)B(x,.052,j*.196,2.24,.13,.188,j%2?oak:0xbc8751)
 for(let a of [-1,1]){
 B(x+a*1.08,.64,0,.106,.095,3.42,wood);solid(x+a*1.08,0,.11,3.34)
 for(let k=-2;k<=2;k++)B(x+a*1.08,.36,k*.776,.15,.83,.152,oak)
 }}
const north=[['桥头铁匠铺','炉边挂着新打好的马蹄铁。'],['冒险者公会','委托板上贴着护送运粮船的告示。'],['钟楼礼拜堂','两岸商会在这里商定渡桥税。'],['旅人裁缝铺','窗边陈列着防雨的亚麻斗篷。'],['金穗珠宝铺','磨坊刚送来一车小麦。']]

// Three crossings converge on the lower wharf. A second flight leads to the civic terrace.
for(let i=0;i<55;i++){
 const z=-1.75-i*.2,h=terrace(z)
 const stairs=(z>-3.2||z<-5.3&&z>-7.25)
 for(let j=-15;j<=32;j++){
 const main=Math.abs(j)<=2||Math.abs(Math.abs(j)-9)<=1
 if(!main&&Math.abs(j)<8&&stairs)continue
 const col=stairs?(main?0xe7c89e:0xb49a82):pick([0xb89d84,0xbea78b,0xc6ab92,0xbfa082])
 B(j,h/2,z,.998,h,.201,col)
 if(stairs&&main)B(j,h,z+.088,.992,.035,.043,cream)
 }
}
for(const side of [-1,1]){
 for(const [z,base,high,depth] of [[-2.35,0,.9,1.58],[-6.3,.9,2.42,1.98]]){
 const cx=side*5
 B(cx,high/2,z-.1,5,high,depth+.2,stone)
 for(let i=0;i<8;i++){
 const x=cx+(i-3.5)*.625
 const rows=base?5:3
 for(let j=0;j<rows;j++)B(x,base+(j+.5)*.3,z+depth*.5,.612,.285,.12,pick([0x987965,0xb59980,0xc3ab92]))
 B(x,high,z+depth*.5,.618,.13,.28,cream)
 }
 lift=high
 for(let i=-2;i<=2;i++)flowers(cx+i*.88,z+.34,.89)
 lift=0
 for(let x of [cx-2.3,cx+2.3]){
 B(x,high+.25,z+.43,.39,.68,.39,stone)
 B(x,high+.61,z+.43,.47,.09,.47,cream)
 B(x,high+.87,z+.43,.23,.4,.23,0xffcc56)
 B(x,high+1.11,z+.43,.34,.09,.34,ink)
 B(x,high+1.21,z+.43,.13,.15,.13,brass)
 }
 }
}
for(const a of [-1,1])for(let i=0;i<9;i++){
 const z=-5.45-i*.218
 B(a*2.52,terrace(z)+.22,z,.32,.46,.23,stone)
 B(a*2.52,terrace(z)+.49,z,.38,.08,.24,cream)
}
for(const [i,x,z,w,h,c] of [[0,-12,-5,4.3,3.05,red],[1,-6,-9,4.6,4.06,blue],[2,0,-9,5.1,4.55,teal],[3,6,-9,4.1,3.36,0x913354],[4,12,-5,4.3,3.38,teal]]){
 lift=terrace(z)
 house(x,z,w,h,c,...north[i])
}
lift=0
for(let a of [-1,1]){
 house(a*6,6,a<0?5.05:4.9,a<0?3.82:3.22,a>0?0xc97e33:0x953c39,a>0?'河岸商队杂货':'渡桥旅人酒馆')
 house(a<0?-13:24,a<0?4:6,a<0?3.87:4,a<0?3.14:3.91,a<0?blue:0x43336a,a<0?'风信情报屋':'星尘魔法铺')
 house(a<0?-9:12,a<0?13:19,a<0?5.1:5.3,a<0?3.4:4.25,a<0?0x892141:blue,a<0?'河畔暗香阁':'银鳞旅店')
 for(let z of [1.81])for(let x of [2.8,7.62,12.8]){fence(a*x,z,2.52);flowers(a*x,z+.22,1.35)}
 for(let j=0;j<3;j++)tub(a*(7.63+.46*(j%2)),8.19+.53*Math.floor(j/2))
}
for(let x of [-2.25,2.25]){
 let z=3.92;solid(x,z,1.68,.88)
 B(x,.5,z,1.7,.16,.85,oak)
 for(let a of [-1,1])B(x+a*.76,.8,z,.09,1.6,.09,wood)
 for(let i=-4;i<=4;i++){
 B(x+i*.205,1.67,z,.208,.11,1.2,i%2?cream:x>0?red:teal)
 B(x+i*.205,1.55,z+.56,.208,.25,.09,i%2?cream:x>0?red:teal)
 for(let j=0;j<3;j++)B(x+i*.162,.68,z+j*.2-.23,.148,.17,.17,pick([0xe2a631,0xa44125,0x85a328]))
 }
 label(x,2.12,z+.65,x>0?'面包摊':'三桥钱庄')
}
for(let i=0;i<16;i++){
 let a=i*Math.PI/8;B(-1.79+.82*Math.cos(a),.26,6.8+.82*Math.sin(a),.3,.53,.3,stone)
 B(-1.79+.4*Math.cos(a),.415,6.8+.4*Math.sin(a),.58,.08,.58,0x54adb1)
}
B(-1.79,.88,6.8,.34,1.45,.34,stone);B(-1.79,1.34,6.8,.92,.19,.92,0xbeb59e);B(-1.79,1.72,6.8,.2,.54,.2,brass)
site(-1.79,5.61,'石泉广场','水池边刻着三座老桥的落成年份。')
for(let j=0;j<12;j++){
 let a=j*Math.PI/6
 B(-1.79+.4*Math.sin(a),.89,6.8+.4*Math.cos(a),.042,.94,.042,0x91dfe4)
}
for(let x=-28;x<=39;x++){
 B(x,3.4,-13,1,7,.86,0x978776)
 for(let j=0;j<9;j++)B(x+(j%2)*.5,j*.79+.4,-12.5,.98,.76,.24,pick([0xc3ab91,0xb79d88,0xad947d]))
 B(x,7.4,-13,.63,.89,1.2,0xc6b198)
 if(x%7===0){B(x,4,-13,2,9,2,stone);B(x,8.4,-13,2.35,.39,2,cream)}
}
for(let a of [-1,1]){
 for(let z of [4.86,8.13,11.6]){
  let x=a*(z===8.13?3.41:3.78)
  B(x,1,z,.117,2,.117,ink);B(x,.22,z,.32,.48,.32,wood)
  for(let i=0;i<5;i++){
 B(x,2.27+i*.05,z,.52-i*.085,.055,.52-i*.085,i===1?brass:ink)
 B(x,1.8-i*.041,z,.44-i*.055,.05,.44-i*.055,i===2?brass:ink)
 }
 for(let a of [-1,1])for(let b of [-1,1])B(x+a*.178,2.02,z+b*.178,.04,.48,.04,ink)
 B(x,2.02,z,.39,.024,.39,oak)
 B(x,2.02,z,.34,.43,.34,0xffcc56);B(x,2.28,z,.45,.1,.45,wood);B(x,2.39,z,.23,.16,.23,brass)
  flowers(x,.21+z,.82)
 }
 fence(a*4.83,11.77,2.36);flowers(a*4.76,11.52,2.07)
}
for(let a of [-1,1]){
 for(let j=0;j<3;j++){
 let x=a*(3.33+j*.63)
 tub(x,8.85+.49*j,.68)
 flowers(x,9.22+.49*j,.58)
 }
 solid(a*5.01,12.74,3.8,.6)
 for(let i=0;i<10;i++){
 let x=a*(3.3+i*.38)
 B(x,.31,12.74,.37,.64,.51,stone);B(x,.69,12.74,.38,.13,.6,cream)
 }
}
for(const [x,z,n] of [[-3,10,'草药摊'],[3,10,'驿站'],[3,13,'房产所']]){
 solid(x,z-.51,1.2,.48)
 B(x,.44,z-.51,1.18,.87,.49,wood);B(x,.91,z-.51,1.3,.11,.58,oak);label(x,1.35,z-.5,n)
}
district({B,wood,oak,cream,stone,ink,brass,red,teal,pick,tub,flowers})
for(const [x,z,w,h,cap] of cottages){
 lift=terrace(z,x)
 house(x,z,w-.36,h,pick([teal,blue,red,0x966b43]),pick(['民宅','裁缝人家','铁匠人家','情报员私宅']))
 const home=roofs.at(-1)
 home.capKey=cap;home.board.visible=false
}
lift=0
// Small planted yards on the edges of the lanes.
for(const [x,z] of [[-13,11],[-11,10],[7,4],[12,16],[16,6],[28,15],[29,21],[14,18],[3,26],[18,25],[8,24],[24,19],[30,9]]){
 for(let i=0;i<38;i++){
 const u=x+(rand()-.5)*2.65,v=z+(rand()-.5)*1.18
 if(paved(u,v))continue
 B(u,.068,v,.072,.17,.065,pick([0x4e692e,0x778733,0xa6a344]),rand()-.5)
 if(i%3===0)B(u,.18,v,.085,.078,.089,pick([0xf2bb56,0xfff1b3,0xb77d9e]))
 }
}
for(const {x,z} of sites.filter(s=>s.kind==='board')){
 for(const side of [-1,1])B(x+side*.51,.79,z,.1,1.58,.14,wood)
 B(x,.99,z,1.15,.89,.12,oak)
 B(x,1.52,z,1.34,.14,.44,wood)
 for(let j=-1;j<=1;j++){
 B(x+j*.32,.98,z+.082,.27,.48,.028,cream,j*.09)
 B(x+j*.32,1.15,z+.11,.047,.047,.024,red)
 for(let i=0;i<3;i++)B(x+j*.32,1.05-i*.08,z+.11,.18,.019,.02,wood)
 }
}
}
const light=atmosphere(scene,r,inside,night(),quarterData?.trees)
if(river)for(const [x,z,y] of quarterData.lamps)light.lamp(x,y,z,3.4)
if(!inside&&!river)for(const [x,z] of [[1,18],[8,22],[15,11],[23,8],[26,17],[6,14],[17,3],[28,3],[-5,26]])light.lamp(x,2.16,z+.2,3)
if(!inside&&!river)for(const a of [-1,1])for(const x of [2.7,7.3]){
 light.lamp(a*x,3.28,-5.68,2.4)
 light.lamp(a*x,1.78,-1.71,2.25)
}
const g=new T.BoxGeometry(),p=g.attributes.position,colors=[]
for(let i=0;i<p.count;i++){
 let n=g.attributes.normal,v=n.getY(i)>.5?1:n.getZ(i)>.5?.82:.56;colors.push(v,v,v)
}
g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
function batch(items){
 const m=new T.InstancedMesh(g,new T.MeshLambertMaterial({vertexColors:true}),items.length)
 items.forEach(([matrix,color],i)=>{m.setMatrixAt(i,matrix);m.setColorAt(i,new T.Color(color))})
 light.skin(m);scene.add(m);return m
}
const fixed=[]
let cursor=0
for(const o of roofs){
 fixed.push(...boxes.slice(cursor,o.start))
 for(const sign of [-1,1])light.lamp(o.x+sign*o.w*.333,1.17+terrace(o.z,o.x),o.f+.3,2.38)
 if(!o.arcade&&!/驛站|马厩|铁匠|公会|礼拜/.test(o.name))light.dress(o,terrace(o.z,o.x))
 else o.vines=[]
 o.model=batch(boxes.slice(o.start,o.end))
 o.fade=0
 cursor=o.end
}
fixed.push(...boxes.slice(cursor))
const mesh=batch(fixed)
for(const o of quarterData?.canopies||[])o.mesh=batch(o.parts)
let closed=false
if(!inside){
 const names=['forge','guild','chapel','tailor','jewel','tavern','courier','rose','grocer','arcane','inn']
 quarter??=new GLTFLoader().loadAsync(quarterUrl)
 quarter.then(({scene:library})=>{
 if(closed)return
 roofs.forEach((o,i)=>{
 if(o.arcade)return
 const src=library.getObjectByName(o.capKey||names[i])
 const mat=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide})
 const top=new T.Mesh(src.geometry.clone(),mat)
 if(o.capKey)top.scale.set(o.w/({arcane:4,forge:4.3,chapel:5.1,guild:4.6,courier:3.87,inn:5.3,tailor:4.1,jewel:4.3,tavern:5.05,grocer:4.9,rose:5.1}[o.capKey]),river?1:.79,1)
 top.position.set(o.x,terrace(o.z,o.x)+o.h,o.z)
 top.castShadow=top.receiveShadow=true
 o.cap=top;scene.add(top)
 })
 r.shadowMap.needsUpdate=true
 })
}

const loader=new T.TextureLoader(),maps={}

function tex(k,pose='idle_down'){
 const key=k+'/'+pose
 if(!maps[key]){
 const t=loader.load(charSpriteUrl(k,pose)); t.colorSpace=T.SRGBColorSpace;t.magFilter=T.NearestFilter;t.minFilter=T.NearestFilter;maps[key]=t
 }
 return maps[key]
}
let ambientPhase=night()?1:0
const footGeo=new T.CircleGeometry(1,24)
const footInk=new T.MeshBasicMaterial({color:0x251628,transparent:true,opacity:.43,depthWrite:false})
function ground(s){
 const pos=s.position
 const moon=ambientPhase
 const streetLamp=river?Math.max(0,...quarterData.lamps.map(([x,z])=>Math.exp(-.4*((pos.x-x)**2+(pos.z-z)**2)))):Math.max(...[[1,18],[8,22],[15,11],[23,8],[26,17],[6,14],[17,3],[28,3],[-5,26]].map(([x,z])=>Math.exp(-.4*((pos.x-x)**2+(pos.z-z)**2))),Math.exp(-.39*((Math.abs(pos.x)-3.61)**2+Math.min(...[4.86,8.13,11.6].map(z=>(pos.z-z)**2)))))
 const windowLight=inside?.44:Math.max(0,...roofs.map(o=>1-Math.hypot(pos.x-o.x,pos.z-o.f)/3))
 const warm=Math.min(1,streetLamp+windowLight)
 s.material.color.setRGB(1-.48*moon,.87-.25*moon,.79+.17*moon)
 s.edgeStrength.value=.08+.38*warm
 s.edgeColor.value.setRGB(1-.5*moon+.66*warm,.62+.18*warm,.24+.72*moon-.24*warm)
 s.material.color.r+=warm*(.27+.47*moon)
 s.material.color.g+=warm*.24
 s.material.color.b-=warm*.23
 s.foot.scale.set(.39+warm*.09,.21+warm*.1,1)

 const {x,z}=s.position
 s.foot.position.set(x,terrace(z,x)+(inside?.055:!river&&Math.abs(z)<1.56?.136:.013),z)
}
function person(x,z,k){let s=new T.Sprite(new T.SpriteMaterial({map:tex(k),alphaTest:.35,transparent:false}));s.edgeColor={value:new T.Color()}
s.edgeStrength={value:0}
s.material.onBeforeCompile=shader=>{
 shader.uniforms.edgeStrength=s.edgeStrength
 shader.uniforms.edgeColor=s.edgeColor
 shader.fragmentShader='uniform vec3 edgeColor;uniform float edgeStrength;\n'+shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
 vec2 rimStep=vec2(-.009,.012);
 float edge=1.-texture2D(map,vMapUv+rimStep).a;
 diffuseColor.rgb+=edgeColor*edgeStrength*edge*smoothstep(.12,.89,vMapUv.y);
 `)
}
s.scale.setScalar(figure);s.position.set(x,ankle+terrace(z,x),z);s.foot=new T.Mesh(footGeo,footInk);s.foot.rotation.x=-Math.PI/2;s.foot.scale.set(.51,.31,1);ground(s);scene.add(s,s.foot);return s}
const figure=1.48,ankle=figure*.456
const hero=person(start.x-16,start.y-10,leader)
hero.material.depthTest=true
const actors=new Map()
let agents=new Map()
const monsters=new Map()
function populate(people){
 const seeds=people.map(p=>({...p,x:p.x+16,y:p.z+10,isAdventurer:p.kind==='adventurer'}))
 for(const p of seeds){
 const a=agents.get(p.id)
 if(a&&(a.homeX!==p.x+.5||a.homeY!==p.y+.5)){
 const path=findSmoothPath(area,{x:a.fx,y:a.fy},{x:p.x+.5,y:p.y+.5})
 if(path?.length){a.path=path;a.state='walk'}
 }}
 agents=syncNpcAgents(agents,seeds)

 for(const [id,a] of actors)if(!people.some(p=>p.id===id)){scene.remove(a,a.foot);a.material.dispose();actors.delete(id)}
 for(const p of people){
 let a=actors.get(p.id)
 if(!a){a=person(p.x,p.z,p.sprite);actors.set(p.id,a)}
 a.userData={id:p.id,name:p.name,sprite:p.sprite,x:a.position.x,z:a.position.z}
 }
}
let keys={},extMove={x:0,z:0},zoom=inside?8.4:12.4,overview=false,dir='down',near
function key(e){
 if(e.target.closest?.('input,textarea,select,[contenteditable=true]')||!enabled())return
 if(!/^(Key[WASDEM]|Arrow(Up|Left|Right|Down))$/.test(e.code))return
 e.preventDefault();keys[e.code]=true;if(e.repeat)return
 if(e.code==='KeyM')overview=!overview
 if(e.code==='KeyE'&&near)act(near)
}
const up=e=>delete keys[e.code],blur=()=>{keys={};extMove.x=0;extMove.z=0}
window.addEventListener('keydown',key);window.addEventListener('keyup',up);window.addEventListener('blur',blur)
r.domElement.onwheel=e=>{e.preventDefault();overview=false;zoom=T.MathUtils.clamp(zoom+Math.sign(e.deltaY)*.65,8,16)}
r.domElement.style.touchAction='none'
let pinchDist=0,pinchBlockUntil=0
function touchDist(ts){return Math.hypot(ts[0].clientX-ts[1].clientX,ts[0].clientY-ts[1].clientY)}
function onTouchStart(e){
 if(e.touches.length===2){pinchDist=touchDist(e.touches);ptrDown=null;pinchBlockUntil=performance.now()+320}
}
function onTouchMove(e){
 if(e.touches.length===2&&enabled()){
  e.preventDefault()
  const d=touchDist(e.touches)
  if(pinchDist>0){
   overview=false
   zoom=T.MathUtils.clamp(zoom-(d-pinchDist)*.028,8,16)
  }
  pinchDist=d
  pinchBlockUntil=performance.now()+320
 }
}
function onTouchEnd(e){
 if(e.touches.length<2){
  if(pinchDist>0)pinchBlockUntil=performance.now()+260
  pinchDist=0
 }
}
r.domElement.addEventListener('touchstart',onTouchStart,{passive:true})
r.domElement.addEventListener('touchmove',onTouchMove,{passive:false})
r.domElement.addEventListener('touchend',onTouchEnd,{passive:true})
r.domElement.addEventListener('touchcancel',onTouchEnd,{passive:true})
const ro=new ResizeObserver(()=>r.setSize(root.clientWidth,root.clientHeight))
ro.observe(root)
function free(x,z){
 const ix=Math.round(x)+16,iy=Math.round(z)+10
 if(ix<0||ix>=area.width||iy<0||iy>=area.height||!walkable(area.cells[iy*area.width+ix]))return false
 if(!inside&&!isPointWalkable(area,x+16.5,z+10.5,.16))return false
 if(river)return true
 return inside||Math.hypot(x+1.79,z-6.8)>1.14&&x> -15.42&&x<31.42&&z>-9.4&&z<27.42&&(Math.abs(z)>1.46||[-10,0,10,18,28].some(t=>Math.abs(x-t)<.86))&&!walls.some(([a,b,w,d])=>Math.abs(a-x)<w&&Math.abs(b-z)<d)}

mesh.frustumCulled=false
let last=0,frame,px=start.x,py=start.y
let clickPath=[],pendingAct=null,stuckTime=0
// Ground click marker (warm golden ring + expanding ripple on terrace surface)
const markerGroup=new T.Group()
const ringInnerGeo=new T.RingGeometry(.16,.26,24)
ringInnerGeo.rotateX(-Math.PI/2)
const ringInnerMat=new T.MeshBasicMaterial({color:0xffe08a,transparent:true,opacity:0,depthWrite:false,side:T.DoubleSide})
const ringInner=new T.Mesh(ringInnerGeo,ringInnerMat)
const ringPulseGeo=new T.RingGeometry(.24,.31,24)
ringPulseGeo.rotateX(-Math.PI/2)
const ringPulseMat=new T.MeshBasicMaterial({color:0xf3c258,transparent:true,opacity:0,depthWrite:false,side:T.DoubleSide})
const ringPulse=new T.Mesh(ringPulseGeo,ringPulseMat)
markerGroup.add(ringInner,ringPulse)
markerGroup.visible=false
scene.add(markerGroup)
let markerAge=99

function showClickMarker(wx,wz){
 markerGroup.position.set(wx,terrace(wz,wx)+.07+(!inside&&!river&&Math.abs(wz)<1.55?.11:0),wz)
 markerGroup.visible=true
 markerAge=0
}
function clearClickMove(){clickPath=[];pendingAct=null;stuckTime=0}

const raycaster=new T.Raycaster(),ndc=new T.Vector2()
function pickGround(ray){
 if(Math.abs(ray.direction.y)<1e-4)return null
 if(inside){
  const t=-ray.origin.y/ray.direction.y
  if(t<=0)return null
  return ray.origin.clone().addScaledVector(ray.direction,t)
 }
 // Intersect ray with terrace(z,x) heightfield (0 on south, rising up to 1.71 on north terrace)
 const tLow=-ray.origin.y/ray.direction.y
 const tHigh=(2.42-ray.origin.y)/ray.direction.y
 let a=Math.min(tLow,tHigh),b=Math.max(tLow,tHigh)
 if(b<=0)return null
 a=Math.max(.1,a)
 const f=t=>ray.origin.y+ray.direction.y*t-terrace(ray.origin.z+ray.direction.z*t,ray.origin.x+ray.direction.x*t)
 const fa=f(a),fb=f(b)
 if(fa*fb<=0){
  for(let i=0;i<18;i++){
   const m=(a+b)*.5
   if(fa*f(m)<=0)b=m
   else a=m
  }
  const t=(a+b)*.5
  return ray.origin.clone().addScaledVector(ray.direction,t)
 }
 const t=tLow>0?tLow:tHigh
 return t>0?ray.origin.clone().addScaledVector(ray.direction,t):null
}

function findNearestFreeWorld(wx,wz){
 if(free(wx,wz))return {x:wx,z:wz}
 for(let ring=1;ring<=14;ring++){
  const rad=ring*.26
  for(let j=0;j<16;j++){
   const ang=j*Math.PI/8
   const nx=wx+Math.cos(ang)*rad,nz=wz+Math.sin(ang)*rad
   if(free(nx,nz))return {x:nx,z:nz}
  }
 }
 return null
}

// The tile route knows nothing about rails, flowerbeds or the off-centre fountain.
// Only rasterize the walk surface when a segment intersects an actual prop.
function clearSegment(a,b){
 const n=Math.ceil(Math.hypot(a.x-b.x,a.z-b.z)*14)
 for(let i=1;i<=n;i++)if(!free(a.x+(b.x-a.x)*i/n,a.z+(b.z-a.z)*i/n))return false
 return true
}
function detour(start,end){
 const w=area.width*4,size=w*area.height*4
 const from=new Int32Array(size).fill(-1),queue=new Int32Array(size)
 const point=i=>({x:i%w/4-16.5,z:Math.floor(i/w)/4-10.5})
 const seed=Math.round((start.z+10.5)*4)*w+Math.round((start.x+16.5)*4)
 let count=0
 for(const off of [0,-1,1,w,-w,w-1,w+1,-w-1,-w+1]){
  const i=seed+off,p=point(i)
  if(free(p.x,p.z)&&clearSegment(start,p)){queue[count++]=i;from[i]=i}
 }
 for(let k=0;k<count;k++){
  const i=queue[k],p=point(i)
  if(Math.hypot(p.x-end.x,p.z-end.z)<.45&&clearSegment(p,end)){
   const path=[end]
   for(let j=i;;j=from[j]){
    path.push(point(j))
    if(j===from[j])break
   }
   const turns=[]
   let a=start
   while(path.length){
    let j=0
    while(j<path.length-1&&!clearSegment(a,path[j]))j++
    a=path[j];turns.push(a);path.length=j
   }
   return turns
  }
  for(const j of [i+1,i-1,i+w,i-w]){
   if(from[j]!==-1)continue
   const q=point(j)
   if(!free(q.x,q.z))continue
   from[j]=i;queue[count++]=j
  }
 }
 return []
}
function buildClickRoute(destWx,destWz,targetAct=null){
 const safe=findNearestFreeWorld(destWx,destWz)
 if(!safe)return
 const raw=findSmoothPath(area,{x:hero.position.x+16.5,y:hero.position.z+10.5},{x:safe.x+16.5,y:safe.z+10.5},{allowGoalSnap:true})
 if(raw&&raw.length){
  clickPath=raw.map(pt=>({x:pt.x-16.5,z:pt.y-10.5}))
  const lastPt=clickPath[clickPath.length-1]
  if(Math.hypot(lastPt.x-safe.x,lastPt.z-safe.z)<.85&&free(safe.x,safe.z)){
   clickPath[clickPath.length-1]={x:safe.x,z:safe.z}
  }
 }else if(Math.hypot(safe.x-hero.position.x,safe.z-hero.position.z)>.14){
  clickPath=[{x:safe.x,z:safe.z}]
 }else{
  clickPath=[]
 }
 if(clickPath.some((b,i)=>!clearSegment(i?clickPath[i-1]:hero.position,b))){
  clickPath=detour(hero.position,safe)
  if(!clickPath.length){clearClickMove();return}
 }
 pendingAct=targetAct
 stuckTime=0
 showClickMarker(safe.x,safe.z)
}

let ptrDown=null
function onPointerDown(e){
 if((e.pointerType!=='touch'&&e.button!==0)||!enabled()||performance.now()<pinchBlockUntil)return
 ptrDown={x:e.clientX,y:e.clientY,t:performance.now(),id:e.pointerId}
}
function onPointerUp(e){
 if((e.pointerType!=='touch'&&e.button!==0)||!ptrDown||e.pointerId!==ptrDown.id||!enabled()||performance.now()<pinchBlockUntil){ptrDown=null;return}
 const moved=Math.hypot(e.clientX-ptrDown.x,e.clientY-ptrDown.y)
 ptrDown=null
 if(moved>14)return
 const rect=r.domElement.getBoundingClientRect()
 if(!rect.width||!rect.height)return
 ndc.x=((e.clientX-rect.left)/rect.width)*2-1
 ndc.y=-((e.clientY-rect.top)/rect.height)*2+1
 raycaster.setFromCamera(ndc,cam)

 // 1. Check direct click on an NPC sprite
 const npcSprites=Array.from(actors.values())
 if(npcSprites.length){
  const hits=raycaster.intersectObjects(npcSprites,false)
  if(hits.length){
   const data=hits[0].object.userData
   if(data&&data.id){
    const dist=Math.hypot(hero.position.x-data.x,hero.position.z-data.z)
    if(dist<=1.55){clearClickMove();act(data);return}
    buildClickRoute(data.x,data.z,data)
    return
   }
  }
 }

 // 2. Pick ground coordinate on the 3D street / terrace / indoor floor
 const pt=pickGround(raycaster.ray)
 if(!pt)return
 buildClickRoute(pt.x,pt.z,null)
}
r.domElement.addEventListener('pointerdown',onPointerDown)
r.domElement.addEventListener('pointerup',onPointerUp)
r.domElement.style.cursor='pointer'
// A previous save may round onto a newly solid edge. Allow only a short exit to open ground.
if(!free(hero.position.x,hero.position.z)){
 escape:for(let ring=1;ring<=48;ring++)for(let j=0;j<16;j++){
 const x=px-16+Math.cos(j*Math.PI/8)*ring*.14,z=py-10+Math.sin(j*Math.PI/8)*ring*.14
 if(!free(x,z)||!free(Math.round(x),Math.round(z)))continue
 const nx=Math.round(x)+16,ny=Math.round(z)+10
 if((px!==nx||py!==ny)&&!step(nx,ny))continue
 px=nx;py=ny;hero.position.set(x,ankle+terrace(z,x),z);break escape
 }
}
let cameraFloor=terrace(hero.position.z,hero.position.x),stride=0
function tick(t){
 let dt=Math.min(.05,(t-last)/1000);last=t
 if(!root.clientWidth||!root.clientHeight){frame=requestAnimationFrame(tick);return}
 if(!enabled()){blur();clearClickMove()}
 let kx=+(keys.KeyD||keys.ArrowRight||0)-(keys.KeyA||keys.ArrowLeft||0),kz=+(keys.KeyS||keys.ArrowDown||0)-(keys.KeyW||keys.ArrowUp||0)
 let x=kx||kz?kx:extMove.x,z=kx||kz?kz:extMove.z,l=Math.hypot(x,z),h=hero.position
 let moving=false
 function slide(u,w){
  if(!free(u,w))return false
  const nx=Math.round(u)+16,ny=Math.round(w)+10
  if((nx!==px||ny!==py)&&!step(nx,ny))return false
  h.x=u;h.z=w;px=nx;py=ny
  return true
 }
 if(l>0.04&&enabled()){
  clearClickMove()
  const spd=kx||kz?1:Math.min(1,l)
  const v=dt*4.35*spd/l
  dir=Math.abs(x)>=Math.abs(z)?(x>0?'right':'left'):(z>0?'down':'up')
  const ox=h.x,oz=h.z
  if(Math.abs(x)>1e-4)slide(h.x+x*v,h.z)
  if(Math.abs(z)>1e-4)slide(h.x,h.z+z*v)
  moving=Math.hypot(h.x-ox,h.z-oz)>1e-4||spd>0.12
 }else if(clickPath.length&&enabled()){
  const wp=clickPath[0]
  const dx=wp.x-h.x,dz=wp.z-h.z,dist=Math.hypot(dx,dz)
  if(pendingAct&&Math.hypot(pendingAct.x-h.x,pendingAct.z-h.z)<=1.38){
   const toRun=pendingAct
   clearClickMove()
   act(toRun)
  }else if(dist<=.025){
   clickPath.shift()
   stuckTime=0
   if(!clickPath.length&&pendingAct){
    const toRun=pendingAct
    pendingAct=null
    if(Math.hypot(toRun.x-h.x,toRun.z-h.z)<=1.75)act(toRun)
   }
  }else{
   const stepDist=Math.min(dist,dt*4.35)
   const vx=(dx/dist)*stepDist,vz=(dz/dist)*stepDist
   dir=Math.abs(dx)>Math.abs(dz)?(dx>0?'right':'left'):(dz>0?'down':'up')
   const ox=h.x,oz=h.z
   let movedOk=slide(h.x+vx,h.z+vz)
   if(!movedOk){
    const sx=Math.abs(vx)>1e-4&&slide(h.x+vx,h.z)
    const sz=Math.abs(vz)>1e-4&&slide(h.x,h.z+vz)
    movedOk=sx||sz
   }
   if(Math.hypot(h.x-ox,h.z-oz)>1e-4){moving=true;stuckTime=0}
   else{
    stuckTime+=dt
    if(stuckTime>.25){
     clearClickMove()
    }
   }
  }
 }
 if(markerGroup.visible){
  markerAge+=dt
  const activeWalk=clickPath.length>0
  const pulseT=(markerAge*1.7)%1
  ringPulse.scale.setScalar(.8+pulseT*1.15)
  ringPulseMat.opacity=(1-pulseT)*(activeWalk?.65:Math.max(0,.65-markerAge*.9))
  ringInnerMat.opacity=activeWalk?(.55+.2*Math.sin(t*.01)):Math.max(0,.65-markerAge*1.2)
  if(!activeWalk&&markerAge>.7)markerGroup.visible=false
 }
 if(moving)stride+=dt*3.15
 const pose=moving?Math.floor(stride*12)%12:0
 const rise=[0,.025,.061,.078,.061,.022,-.008,.018,.058,.075,.048,.013][pose]
 hero.material.rotation=T.MathUtils.damp(hero.material.rotation,moving?(dir==='right'?-.054:dir==='left'?.054:0)+.025*Math.sin(stride*6.28):0,17,dt)
 hero.scale.set(figure-rise*.29,figure+rise*.3,1)
 h.y=ankle+terrace(h.z,h.x)+rise+(!inside&&!river&&Math.abs(h.z)<1.55?.11:0)

 ambientPhase=T.MathUtils.damp(ambientPhase,night()?1:0,4,dt)
 ground(hero)
 hero.material.map=tex(leader,(moving&&pose>=2&&pose<=8?'walk_':'idle_')+dir)

 if(enabled())tickWorldEcosystem(area,agents,monsters,dt,{x:h.x+16.5,y:h.z+10.5},moving)
 for(const a of agents.values()){
 const m=actors.get(a.id),p=m.userData
 p.x=a.fx-16.5;p.z=a.fy-10.5
 m.position.set(p.x,ankle+terrace(p.z,p.x)+(!inside&&!river&&Math.abs(p.z)<1.55?.11:0),p.z)
 ground(m)
 m.material.map=tex(p.sprite,(a.walking&&Math.sin(t*.018)>0?'walk_':'idle_')+a.dir)
 }
 let closest=1.45,hit
 for(const s of [...sites,...Array.from(actors.values(),a=>a.userData)]){
 const ds=Math.hypot(h.x-s.x,h.z-s.z)-(s.kind==="link"?.16:0)
 if(ds<closest && (s.id||s.kind==="board"||walkable(area.cells[(s.z+10)*area.width+s.x+16]))){closest=ds;hit=s}
 }
 if(hit!==near){near=hit;focus(hit)}
 let ar=root.clientWidth/Math.max(root.clientHeight,1)||1
 const portraitFov=ar<0.9?Math.min(54,38+(0.9-ar)*30):38
 cam.aspect=ar;cam.fov=overview?Math.max(39,portraitFov-2):portraitFov;cam.updateProjectionMatrix()
 if(overview&&inside){cam.position.set(cxRoom,10,2);cam.lookAt(cxRoom,0,-6)}else if(overview&&!inside){if(river){const x=area.width/2-16.5,z=area.height/2-10.5;cam.position.set(x,Math.max(area.height*1.59,area.width*1.62/ar),z+area.height*.44);cam.lookAt(x,0,z)}else{cam.position.set(8,Math.max(66,87/ar),27);cam.lookAt(8,0,8)}}
 else{
   cameraFloor=T.MathUtils.damp(cameraFloor,terrace(h.z,h.x),16,dt)
   cam.position.set(h.x,cameraFloor+zoom*(inside?.4:.352),h.z+zoom)
   cam.lookAt(h.x,cam.position.y-zoom*(inside?.202:.146),h.z)
 }
 cam.clearViewOffset()
 for(const o of roofs){
 const dz=o.z-h.z
 const overlap=o.w/2+(river?2.14:1.02)-Math.abs(h.x-o.x)
 const target=overview?0:T.MathUtils.smoothstep(overlap,0,.75)*T.MathUtils.smoothstep(dz,1.1,1.65)*(1-T.MathUtils.smoothstep(dz,zoom+.3,zoom+2))
 o.fade=T.MathUtils.damp(o.fade,target,12,dt)
 if(o.fade<.001&&target===0)o.fade=0
 for(const m of [o.model.material,o.board.material,...(o.extraSigns||[]).map(s=>s.material),...(o.cap?[o.cap.material]:[]),...o.vines.map(v=>v.material)]){
 const fading=o.fade>0
 if(m.transparent!==fading){m.transparent=fading;m.needsUpdate=true}
 m.opacity=1-o.fade*(river?.992:.934)
 }
 }
 quarterData?.tick(t*.001,overview,h,dt);light.update(t*.001,dt,night(),overview?null:h);if(overview&&!inside){scene.fog.near=cam.position.y+48;scene.fog.far=cam.position.y+95;scene.background.set(0x241e26)}r.render(scene,cam);frame=requestAnimationFrame(tick)
}
tick(0)

return {populate,setMoveVector(vx,vz){
 extMove.x=Number.isFinite(vx)?T.MathUtils.clamp(vx,-1,1):0
 extMove.z=Number.isFinite(vz)?T.MathUtils.clamp(vz,-1,1):0
},toggleOverview(){
 overview=!overview
 return overview
},isOverview(){return overview},reset(x,y){
 blur();clearClickMove();markerGroup.visible=false;px=x;py=y;hero.position.set(x-16,ankle+terrace(y-10,x-16),y-10);overview=false;near=sites.find(s=>s.x===x-16&&s.z===y-10);focus(near)
},dispose(){
 closed=true;cancelAnimationFrame(frame);ro.disconnect()
 window.removeEventListener('keydown',key);window.removeEventListener('keyup',up);window.removeEventListener('blur',blur)
 r.domElement.removeEventListener('pointerdown',onPointerDown);r.domElement.removeEventListener('pointerup',onPointerUp)
 r.domElement.removeEventListener('touchstart',onTouchStart);r.domElement.removeEventListener('touchmove',onTouchMove);r.domElement.removeEventListener('touchend',onTouchEnd);r.domElement.removeEventListener('touchcancel',onTouchEnd)
 scene.traverse(o=>{o.geometry?.dispose();o.material?.map?.dispose();o.material?.dispose()})
 Object.values(maps).forEach(t=>t.dispose());for(const o of roofs)o.model.dispose();for(const o of quarterData?.canopies||[])o.mesh.dispose();light.dispose();mesh.dispose();r.dispose();r.forceContextLoss();r.domElement.remove()
}}
}




