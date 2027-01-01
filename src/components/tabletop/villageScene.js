import {worldBossByMap} from '@/engine/worldBoss'
import {landscape,fieldLens} from './wildLandscape.js'
import {buildGates,gateDisplay} from './cityGates.js'
import {streetBounce} from './streetBounce.js'
import {cityClimate,dressVerge} from './cityClimate.js'
import {roomArchitecture} from './roomArchitecture.js'
import {heritageMarks} from './heritageMarks.js'
import {moonHall} from './moonHall.js'
import {buildMoon} from './silverQuarter.js'
import {royalCourt} from './royalCourt.js'
import {furnishRoom} from './roomFurnishings.js'
import {buildCampScene} from './campScene.js'
import {buildManorExterior,manorFloorHeight} from './manorExterior.js'
import {buildManorInterior} from './manorInterior.js'
import {createManorFxAndPhysics} from './manorFxPhysics.js'
import {buildSoriel} from './sorielQuarter.js'
import {buildRiver,bridgeHeight} from './riverQuarter.js'
import {riverWorkshops} from './riverWorkshops.js'
import {dressingRoom} from './starlightStage.js'
import {cottages,heightAt,district,paved} from './lanePlan.js'
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js'
import quarterUrl from './quarter.glb?url'
import {worldCity} from './worldCities.js'
import {buildWorld} from './worldQuarter.js'
import {indoorPhysics} from './indoorPhysics.js'
import {worldPhysics} from './worldPhysics.js'
let quarter
import {atmosphere} from './villageArt.js'
import {syncNpcAgents,syncMonsterAgents,tickWorldEcosystem,tickDebateSpectators,findSmoothPath,isPointWalkable,nearestWalkablePoint,hasClearLine,slideMove,dirFromVector,clearLiveNpcPurposes} from '@/engine/freeMove'
import {seedFollowerTrail,recordLeaderTrail,sampleTrailAtDistance,dirFromDelta,LOCAL_FOLLOWER_SPACING,MAX_LOCAL_FOLLOWERS} from '../partyFollowTrain'
import {pixelMonsterMapUrl,preloadPixelMonsterSprites} from '../ui/monsterSprites'
import {walkable} from '@/engine/grid'
import * as T from 'three'
import {charSpriteUrl, hasCharExtraPose} from '../ui/charSprites'
export function street(root,{night,getWeather,season,area,start,leader,followers=[],sites:initSites,step,act,enabled,canDismissDialogue,onDismissDialogue,focus,getNpcMovement,getClockKey,getLockedNpcId,isPaused,onTogglePause,onManualMove,onEngageMonster,onOverlayFrame,onOverlayPositions,resolveHuntQuestGroup,onClockTick,onOverviewChange,onDebateSpectators}){
let sites=initSites||[]
let leaderSprite=leader||'hero'
const scene=new T.Scene(),cam=new T.PerspectiveCamera(38,1,.1,260),r=new T.WebGLRenderer({antialias:area.key.startsWith('manor/')})
root.append(r.domElement);r.setPixelRatio(Math.min(devicePixelRatio,(area.indoor||area.key.startsWith('manor/'))?2:1.5));scene.background=new T.Color(0xf9dcaf)
scene.fog=new T.Fog(0xf5d1ae,19,52);let lift=0;const boxes=[],walls=[],spots=[],obj=new T.Object3D(),wood=0x663e30,oak=0xa66b40,cream=0xf0d5a2,stone=0xa69a83,ink=0x332e30,brass=0xe4ac50,teal=0x337676,red=0xb54b32,blue=0x445977
let seed=39;function rand(){seed=seed*16807%2147483647;return seed/2147483647}
const pick=a=>a[Math.floor(rand()*a.length)]
function B(x,y,z,w,h,d,c,rz=0){obj.position.set(x,y+lift,z);obj.scale.set(w,h,d);obj.rotation.set(0,0,rz);obj.updateMatrix();boxes.push([obj.matrix.clone(),c])}
function solid(x,z,w,d){walls.push([x,z,w/2+.21,d/2+.21])}
function site(x,z,name,info){spots.push({x,z,name,info})}
const drawBox=B
function tub(x,z,h=.57,B=drawBox){
 B(x,h/2,z,.51,h,.51,oak);for(let y of [.13,.82])B(x,h*y,z,.54,.055,.54,ink)
}
function flowers(x,z,w=1,B=drawBox){
 B(x,.17,z,w,.34,.35,oak);B(x,.36,z,w+.06,.09,.39,wood)
 for(let i=0;i<w*9;i++){let u=x+(rand()-.5)*w;B(u,.49,z,.18,.23,.24,pick(climate?.foliage.slice(1,4)??[0x547038,0x789740]));B(u,.59+rand()*.16,z+rand()*.12,.104,.126,.115,pick(climate?.flowers??[0xffdc5a,0xffedc4,0xd25855]))}
 if(climate?.snow>.35)B(x,.755,z,w+.02,.095,.32,0xe4eff7)
}
function fence(x,z,w){
 for(let y of [.24,.53])B(x,y,z,w,.11,.092,oak)
 for(let j=0;j<=Math.round(w/.64);j++){let a=x-w/2+j*w/Math.round(w/.64);B(a,.36,z,.13,.72,.13,wood);B(a,.74,z,.16,.07,.16,brass)}
 solid(x,z,w,.11)
}
function label(x,y,z,text){
 const a=document.createElement('canvas');a.width=384;a.height=84;const c=a.getContext('2d');c.fillStyle='#45291e';c.fillRect(0,0,384,84);c.strokeStyle='#e4af62';c.lineWidth=4;c.strokeRect(5,5,374,74);c.font='bold 46px KaiTi,serif';c.textAlign='center';c.fillStyle='#ffe9ab';c.fillText(text,192,58,360)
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
const camp=area.key.startsWith('camp/'),campOutdoor=camp&&!area.indoor
const manor=area.key.startsWith('manor/'),manorOut=manor&&!area.indoor,manorIn=manor&&!!area.indoor
const backstage=area.key==="sm/sm_idol_backstage",inside=backstage||!!area.indoor||area.key==='dawnlight/palace',cxRoom=(area.width-1)/2-16
const elvenHall=area.key==='silvermoon/moon_hall'
const palace=elvenHall||area.key==='dawnlight/palace'
const dawn=area.key==='dawnlight/gate'
const boss=area.kind==='special'?worldBossByMap(area.special):null
const wild=!!boss||area.kind==='wild',lens=wild?fieldLens():null
const rhine=!wild&&!inside&&area.key.startsWith("rhineburg/")
const soriel=rhine||dawn||!wild&&!inside&&area.key.startsWith('soriel/')
const rivervale=!wild&&!inside&&area.key.startsWith('rivervale/')
const climate=inside||camp||manor?null:cityClimate(boss?.townId||area.key,season)|| (boss?cityClimate('dawnlight',season):null)
const riverSeason=(rivervale||manorOut)?(season||'spring'):null
const moon=!inside&&area.key.startsWith("silvermoon/")&&["gate","market","noble","palace"].includes(area.key.split("/")[1])
const world=wild||!inside&&worldCity(area.key)
const city=world||soriel||rivervale,bank=area.key==='rivervale/bank'
let interiorStyle
let quarterData
const nvLamps=[]
function terrace(z,x=0){return manorOut?manorFloorHeight(x,z):(inside||camp)?0:world?quarterData.floor(z,x):soriel?quarterData.floor(z):city?(bank?(quarterData?.stageFloor?.(x,z)||bridgeHeight(x,z)):0):heightAt(z,x)}
if(camp){
 quarterData=buildCampScene({area,scene,B,label,pick,rand,tub})
}else if(manorOut){
 quarterData=buildManorExterior({area,season:season||'spring',scene,boxes,B,roofs,label,pick,rand,flowers,tub})
}else if(manorIn){
 scene.background=new T.Color(0x211716)
 quarterData=buildManorInterior({area,floorLevel:area.key.endsWith('hall_2f')?2:1,scene,boxes,B,roofs,label,pick,rand,flowers,tub})
}else if(palace){
 scene.background=new T.Color(elvenHall?0x11293c:0x33202a)
 quarterData=(elvenHall?moonHall:royalCourt)({area,B,label,flowers,tub,boxes,roofs,pick})
}else if(inside){
 const w=area.width,h=area.height,cx=(w-1)/2-16
 scene.background=new T.Color(0x261b1b)
 const accent=({palace:0x762437,temple_in:0xb66b25,tavern_in:0x8d2d34,tavern_2f:0x7b3441,guild_in:teal,magic_in:0x524575,bathhouse_in:teal,apothecary_in:0x376745,sanctum_c_in:blue,harbor_c_in:blue,market_g_in:teal,market_d_in:0xa04e71,market_m_in:0x574584,market_j_in:0x22736b,market_b_in:0x348b9e,pilgrim_x_in:0x384875,bank_f_in:0x933c26,bank_g_in:teal,upper_c_in:blue,bank_d_in:0x813951,nanyuan_m_in:0x493663,bank_in:0x285344,bank_i_in:0x42628b,upper_b_in:0x7d2849,nanyuan_j_in:0x884623,upper_n_in:0x264852,bank_s_in:0x567437,bank_t_in:0x92392a})[area.key.split('/')[1]]||red
 interiorStyle=roomArchitecture(area,B,pick)
 const furnish=interiorStyle?furnishRoom(area,B,label,accent,interiorStyle):null
 const chapel=area.key.includes('_c_in')||area.key==='dawnlight/temple_in'||area.key==='dawnlight/palace'
 for(let j=0;j<h;j++)for(let i=0;i<w;i++){
 const x=i-16,z=j-10,k=area.cells[j*w+i].kind
 const customShelf=furnish?.(area.cells[j*w+i],i,j)
 if(interiorStyle)interiorStyle.floor(x,z,i,j)
 else for(let t=-2;t<=2;t++)B(x,-.07,z+t*.2,.99,.13,.19,pick(chapel?[0xa69279,0xb09d89]:[0x875337,0x946040,0x9c6948,0x88573c]))
 if(k==='water')B(x,.012,z,.998,.048,.998,0x388897)
 if(interiorStyle&&(k==='carpet'||k==='link'))interiorStyle.rug(x,z,i,j)
 else if(k==='carpet'||k==='link'){B(x,.01,z,1,.025,1,accent);for(let a of [-1,1])B(x+a*.46,.03,z,.035,.02,1,brass)}
 if(k==='wall'&&j<h-1){
 const height=j===0?4.8:i===0||i===w-1?3.3:furnish?.63:1
 B(x,height/2,z,1,height,1,wood)
 for(let t=0;t<height*3-1;t++)B(x,.19+t*.33,z,.98,.315,1.02,pick(interiorStyle?.stone??[0xcaa06e,0xcfa975,0xb98c65]))
 B(x,height,z,1,.22,1.1,oak)
 if(!j){B(x,5.6,z,1,1.46,1,wood);B(x,4.98,z,1,.16,1.29,ink)}
 if(!j){
 B(x,1,z,1,.15,1.15,wood)
 if(interiorStyle)interiorStyle.bay(x,i)
 else if(i%2===0)B(x,2.4,z,.18,4.8,1.25,wood)
 else{
 B(x,2.82,z+.55,.86,1.69,.14,wood)
 for(let a of [-1,1])for(let b of [-1,0,1])B(x+a*.18,2.84+b*.47,z+.64,.31,.42,.062,chapel?pick([blue,brass,teal]):0xeaaa52)
 B(x,1.97,z+.68,1,.12,.32,oak)
 }
 }
 }
 if(!customShelf&&(k==='shelf'||k==='crate'||k==='nightstand')){
 const n=k==='shelf'&&(!furnish||j<3)?4:1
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
 if(chapel&&(area.key.startsWith('rhineburg/')||area.key.startsWith('soriel/')||area.key.startsWith('dawnlight/'))){
  for(const a of [-1,1]){
   for(let j=0;j<3;j++){
    const u=cx+a*(w/2-.83),v=-8.7+j*2.16
    B(u,2.36,v,.38,4.72,.38,0xe6d2b1)
    for(const Y of [.2,.44,3.85,4.14])B(u,Y,v,.54,.137,.54,Y===.44||Y===3.85?brass:cream)
    B(u,4.67,v,1.03,.26,.66,stone)
   }
  }
  for(let i=0;i<32;i++){
   const a=i*Math.PI/16
   B(cx+.66*Math.cos(a),2.68+.66*Math.sin(a),-9.18,.15,.082,.09,brass,a+Math.PI/2)
   B(cx+.38*Math.cos(a),2.68+.38*Math.sin(a),-9.22,.45,.071,.054,[blue,teal,brass,cream][i%4],a)
  }
 }
 if(backstage)dressingRoom(B,cx)
 else if(!furnish){
 // Display stock on the rear shelves and counters, leaving the central aisle clear.
 const room=area.key.split('/')[1]
 for(const side of [-1,1]){
 const x=cx+side*2.42,z=-8.51
 B(x,1.71,z,1.05,.085,.54,wood)
 if(room==='market_j_in'||room==='market_m_in'||room==='bank_in'||room==='nanyuan_j_in'){
 for(let j=-2;j<=2;j++)for(let k=0;k<4-Math.abs(j);k++)B(x+j*.17,1.79+k*.093,z,.16,.083,.2,room==='bank_in'?brass:pick([teal,blue,red,cream]),room==='bank_in'?0:.78)
 }else if(room==='market_g_in'||room==='bank_g_in'||room==='upper_n_in'){
 B(x,2.28,z,.97,1,.11,wood)
 for(let j=0;j<4;j++){const u=x+(j%2-.5)*.42,y=2.05+Math.floor(j/2)*.46;B(u,y,z+.1,.34,.4,.04,cream,.09*j);B(u,y+.13,z+.13,.06,.07,.04,red)}
 }else if(room==='market_f_in'||room==='bank_f_in'){
 B(x,1.87,z,.42,.23,.41,ink);B(x,2.05,z,.94,.17,.47,0x535560)
 }else if(chapel){
 for(let j=-1;j<=1;j++){B(x+j*.25,2.06,z,.11,.63,.11,cream);B(x+j*.25,2.45,z,.1,.15,.1,brass,.5)}
 }else if(room==='market_d_in'||room==='harbor_d_in'||room==='bank_d_in'||room==='bank_i_in'||room==='upper_b_in'){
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
}else if(soriel){
 quarterData=buildSoriel({climate,area,scene,boxes,B,roofs,label,pick,rand,flowers,tub})
}else if(wild){
 quarterData=landscape({boss,climate,area,scene,boxes,B,roofs,label,pick,rand,tub,flowers})
}else if(world){
 quarterData=(moon?buildMoon:buildWorld)({climate,area,scene,boxes,B,roofs,label,pick,rand,flowers,tub})
}else if(city){
 quarterData=buildRiver({area,bank,season:riverSeason,scene,boxes,B,house,roofs,label,pick,rand,tub,flowers,wood,oak,ink,brass,cream,stone,teal,blue,red})
}else{
B(8,-.33,8,66,.55,48,0x526538)
for(let i=-43;i<72;i++)for(let j=-32;j<65;j++){
 let x=i*.49+(j%2)*.22,z=j*.465
 if(Math.abs(z)<1.36)continue
 let lane=paved(x,z)||(Math.abs(x)<6.75&&z>7&&z<14)||Math.abs(z+3)<1.47||(Math.abs(z-3)<1.46&&x>-14)||(Math.abs(z-8.6)<1.18&&x>-13&&x<14)||Math.abs(z-6)<.8&&Math.abs(x)>10&&Math.abs(x)<17||Math.abs(Math.abs(x)-5)<.85&&z>8||Math.abs(z-15)<.86||[-10,0,10,18,28].some(t=>Math.abs(x-t)<1.38)||Math.abs(x)<4&&z>0&&z<10
 B(x,-.065,z,.483,.12,.455,lane?pick([0xbfa98c,0xd0b99b,0xc9b49a,0xc3b099,0xd6bea0]):pick(climate?.turf??[0x809543,0x839945,0x8da452,0x899f4b]))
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
const nvWorkshops=riverWorkshops({B,boxes,roofs,label,lamps:nvLamps,wood,oak,cream,ink,stone,brass,teal,red,tub})
for(const [i,x,z,w,h,c] of [[0,-12,-5,4.3,3.05,red],[1,-6,-9,4.6,4.06,blue],[2,0,-9,5.1,4.55,teal],[3,6,-9,4.1,3.36,0x913354],[4,12,-5,4.3,3.38,teal]]){
 lift=terrace(z)
 if(i===0){
  solid(x,z-.55,4.6,1.8)
  nvWorkshops.shed(x,z,'桥头铁匠铺','smithy')
  continue
 }
 house(x,z,w,h,c,...north[i])
}
lift=0
for(let a of [-1,1]){
 if(a>0){
  // 新手村「河岸商队杂货」：與河谷鎮統一風格的雙層開放式騎樓商鋪（底層完全敞開陳列貨櫃與貨架）
  const sx=6,sz=6,sw=4.6,sh=3.85,sf=sz+1.45,start=boxes.length
  solid(sx,sz-.55,sw,1.75)
  B(sx,1.12,sz-1.36,sw,2.24,.16,wood)
  for(const ly of [.56,1.18,1.78])B(sx,ly,sz-.95,sw-.42,.1,.58,oak)
  for(let j=-6;j<=6;j++)for(let lv=0;lv<2;lv++)B(sx+j*.31,.79+lv*.62,sz-.82,.22,.3,.3,[oak,cream,teal,red][(j+6+lv)%4])
  nvWorkshops.goods(sx,sz+.06,'store')
  B(sx,sh*.5+1.12,sz+.12,sw,sh-2.24,3.12,cream)
  for(const side of [-1,1]){
   B(sx+side*(sw*.5-.12),1.12,sf+.02,.18,2.24,.18,wood)
   B(sx+side*(sw*.5-.12),.26,sf+.02,.28,.52,.28,stone)
   B(sx+side*(sw*.5-.12),(sh+2.24)*.5,sf+.24,.16,sh-2.24,.14,wood)
   const u=sx+side*1.2
   B(u,3.04,sf+.27,.82,1.02,.1,wood)
   for(const s of [-1,1])B(u+s*.17,3.04,sf+.33,.28,.78,.05,0xffbf62)
   flowers(u,sf+.41,.92)
  }
  B(sx,2.24,sf+.24,sw+.12,.16,.2,wood)
  B(sx,sh-.04,sf+.24,sw+.12,.16,.2,wood)
  for(let j=-9;j<=9;j++){
   const col=j%2?0xd8842e:0xffe7b3
   for(let n=0;n<5;n++)B(sx+j*.22,2.26-n*.045,sf+.32+n*.11,.21,.07,.14,col)
   B(sx+j*.22,1.96,sf+.85,.21,.15,.06,col)
  }
  for(const s of [-1,1]){
   for(let n=0;n<9;n++)for(let m=0;m<12;m++){
    const u=(n+.5)*.28
    B(sx+s*u,sh+1.18-u*.48,sz-1.56+m*.29,.31,.11,.29,[0xc05b36,0xba5029,0x9d422f][(n+m)%3],-s*.44)
   }
  }
  B(sx,sh+1.22,sz+.1,.2,.16,3.6,0xc96839)
  const sb=label(sx,2.56,sf+.68,'河岸商队杂货')
  sb.scale.setScalar(.9)
  nvLamps.push([sx-1.6,sf+.25,1.88],[sx+1.6,sf+.25,1.88])
  roofs.push({start,end:boxes.length,x:sx,z:sz,w:sw,h:sh+1.3,f:sz+.55,name:'河岸商队杂货',board:sb,arcade:true})
 }else{
  house(a*6,6,5.05,3.82,0x953c39,'渡桥旅人酒馆')
 }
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
 B(x,.44,z-.51,1.18,.87,.49,wood);B(x,.91,z-.51,1.3,.11,.58,oak)
 if(n==='草药摊'||n==='驿站'){
  const roofCol=n==='草药摊'?0x366f5e:0x9c5534
  for(const s of [-1,1])B(x+s*.66,1.02,z-.52,.09,2.04,.09,wood)
  for(let k=-4;k<=4;k++){
   const u=x+k*.17
   B(u,2.08,z-.52,.17,.09,.96,k%2?roofCol:cream)
   B(u,1.92,z-.06,.17,.16,.07,k%2?roofCol:cream)
  }
  if(n==='草药摊'){
   for(let j=-2;j<=2;j++)B(x+j*.22,1.09,z-.5,.13,.24,.13,[0x346563,0x996032,0x734566,0x828945][(j+2)%4])
  }else{
   B(x-.32,1.08,z-.52,.42,.26,.34,0xd8a144);B(x+.34,1.07,z-.52,.32,.24,.28,oak)
  }
  label(x,2.35,z-.04,n).scale.setScalar(.72)
 }else label(x,1.35,z-.5,n)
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
if(!inside&&city&&!world)area.cells.forEach((c,i)=>{
 if(!c.kind.startsWith('lm_'))return
 const x=i%area.width-16,z=Math.floor(i/area.width)-10,y=terrace(z,x)
 heritageMarks({area,x,z,k:c.kind,B:(a,h,...rest)=>B(a,h+y,...rest)})
})
if(climate&&!rivervale&&!wild) dressVerge(area,climate,B,terrace)
if(climate)climate.bounce=streetBounce(boxes,area,terrace)
const light=atmosphere(scene,r,inside,camp?true:night(),quarterData?.trees,manorOut?riverSeason:climate?.season,!!interiorStyle||manorIn,climate)
if(climate?.snow)for(const m of scene.children){
 if(m.isMesh&&!m.isInstancedMesh&&m.material?.isMeshLambertMaterial&&m.geometry.attributes.color)light.cap(m)
}
if(interiorStyle){
 const {lamps,glass}=interiorStyle
 for(const lamp of lamps)light.lamp(...lamp)
 // Bound the local light count even in large halls.
 for(const x of [cxRoom-area.width*.24,cxRoom+area.width*.24]){
  const bounce=new T.PointLight(glass,5.5,6,1.6)
  bounce.position.set(x,3.1,-7.6)
  scene.add(bounce)
 }
}
if(camp||manor)for(const [x,y,z,sz=3.0] of quarterData.lamps||[])light.lamp(x,y,z,sz)
if(palace)for(const [x,y,z] of quarterData.lamps)light.lamp(x,y,z,3)
if(city)for(const [x,z,y] of quarterData.lamps)light.lamp(x,y,z,3.4)
if(!inside&&!city&&!camp&&!manor)for(const [x,z,y] of nvLamps)light.lamp(x,y,z,3.4)
if(!inside&&!city&&!camp&&!manor)for(const [x,z] of [[1,18],[8,22],[15,11],[23,8],[26,17],[6,14],[17,3],[28,3],[-5,26]])light.lamp(x,2.16,z+.2,3)
if(!inside&&!city&&!camp&&!manor)for(const a of [-1,1])for(const x of [2.7,7.3]){
 light.lamp(a*x,3.28,-5.68,2.4)
 light.lamp(a*x,1.78,-1.71,2.25)
}
const g=new T.BoxGeometry(),p=g.attributes.position,colors=[]
for(let i=0;i<p.count;i++){
 let n=g.attributes.normal,v=n.getY(i)>.5?1:n.getZ(i)>.5?.82:.56;colors.push(v,v,v)
}
g.setAttribute('color',new T.Float32BufferAttribute(colors,3))
function batch(items,stageCenter){
 const m=new T.InstancedMesh(g,new T.MeshLambertMaterial({vertexColors:true}),items.length)
 items.forEach(([matrix,color],i)=>{m.setMatrixAt(i,matrix);m.setColorAt(i,new T.Color(color))})
 light.skin(m,stageCenter);scene.add(m);return m
}
const firstGate=boxes.length
const cityGates=climate?buildGates(area,terrace,B,boxes):[]
const gateView=gateDisplay(cityGates,scene,light,batch,boxes)
const paving=cityGates.flatMap(g=>boxes.slice(g.end,g.pavingEnd))
boxes.length=firstGate
boxes.push(...paving)
for(const g of cityGates)if(g.town==='novice_village'){
 for(const sign of [-1,1])solid(g.cx+sign*g.radius,g.cz,.55,.77)
}
function collectRoofFadeMats(o){
 const list=[o.model.material]
 if(o.board?.material)list.push(o.board.material)
 if(o.extraSigns){for(let i=0;i<o.extraSigns.length;i++)if(o.extraSigns[i]?.material)list.push(o.extraSigns[i].material)}
 if(o.cap?.material)list.push(o.cap.material)
 if(o.vines){for(let i=0;i<o.vines.length;i++)if(o.vines[i]?.material)list.push(o.vines[i].material)}
 o.fadeMats=list
 o.lastFade=-1
}
const fixed=[]
let cursor=0
for(const o of roofs){
 fixed.push(...boxes.slice(cursor,o.start))
 if(!soriel&&!palace&&!manor)for(const sign of [-1,1])light.lamp(o.x+sign*o.w*.333,1.17+terrace(o.z,o.x),o.f+.3,2.38)
 if(!manor&&!o.arcade&&!/驛站|马厩|铁匠|公会|礼拜/.test(o.name))light.dress(o,terrace(o.z,o.x))
 else o.vines=[]
 o.model=batch(boxes.slice(o.start,o.end),o.stageCenter)
 o.fade=0
 collectRoofFadeMats(o)
 cursor=o.end
}
fixed.push(...boxes.slice(cursor))
const mesh=batch(fixed)
// Keep the camera, physics world and roaming actors alive when a pickup changes.
const pickups=(quarterData?.harvest||[]).map(({x,z,full,empty,done})=>{
 const active=batch(full),spent=empty.length?batch(empty):null
 active.visible=!done
 if(spent)spent.visible=!!done
 return {x,z,active,spent}
})
for(const o of quarterData?.canopies||[])o.mesh=batch(o.parts)
let closed=false
if(!inside&&!soriel&&!camp&&!world&&!manor){
 const names=['forge','guild','chapel','tailor','jewel','tavern','courier','rose','grocer','arcane','inn']
 quarter??=new GLTFLoader().loadAsync(quarterUrl)
 quarter.then(({scene:library})=>{
 if(closed)return
 roofs.forEach((o,i)=>{
 if(o.arcade)return
 const src=library.getObjectByName(o.capKey||names[i])
 const mat=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide})
 const top=new T.Mesh(src.geometry.clone(),mat)
 if(o.capKey)top.scale.set(o.w/({arcane:4,forge:4.3,chapel:5.1,guild:4.6,courier:3.87,inn:5.3,tailor:4.1,jewel:4.3,tavern:5.05,grocer:4.9,rose:5.1}[o.capKey]),city?1:.79,1)
 top.position.set(o.x,terrace(o.z,o.x)+o.h,o.z)
 top.castShadow=top.receiveShadow=true
 light.cap(top);o.cap=top;collectRoofFadeMats(o);scene.add(top)
 })
 r.shadowMap.needsUpdate=true
 })
}

const loader=new T.TextureLoader(),maps={}
const BASE_POSES=['idle_down','idle_up','idle_left','idle_right','walk_down','walk_up','walk_left','walk_right']
const preloadedSprites=new Set()

function tex(k,pose='idle_down'){
 const key=k+'/'+pose
 if(!maps[key]){
  const t=loader.load(charSpriteUrl(k,pose));t.colorSpace=T.SRGBColorSpace;t.magFilter=T.NearestFilter;t.minFilter=T.NearestFilter;maps[key]=t
 }
 return maps[key]
}
function preloadSpritePoses(k){
 if(!k||preloadedSprites.has(k))return
 preloadedSprites.add(k)
 for(let i=0;i<BASE_POSES.length;i++)tex(k,BASE_POSES[i])
}
let ambientPhase=night()?1:0
const footGeo=new T.CircleGeometry(1,24)
const footInk=new T.MeshBasicMaterial({color:0x251628,transparent:true,opacity:.43,depthWrite:false})
const NV_LAMP_PTS=[[1,18],[8,22],[15,11],[23,8],[26,17],[6,14],[17,3],[28,3],[-5,26]]
function ground(s){
 const pos=s.position
 const px0=pos.x,pz0=pos.z
 const moon=ambientPhase
 let streetLamp=0
 if(camp||manor){
  const lamps=quarterData?.lamps
  if(lamps){
   for(let i=0;i<lamps.length;i++){
    const lp=lamps[i]
    const dx=px0-lp[0],dz=pz0-lp[2]
    const v=Math.exp(-.26*(dx*dx+dz*dz))
    if(v>streetLamp)streetLamp=v
   }
  }
 }else if(city){
  const lamps=quarterData.lamps
  for(let i=0;i<lamps.length;i++){
   const lp=lamps[i]
   const dx=px0-lp[0],dz=pz0-lp[1]
   const v=Math.exp(-.4*(dx*dx+dz*dz))
   if(v>streetLamp)streetLamp=v
  }
 }else{
  for(let i=0;i<NV_LAMP_PTS.length;i++){
   const lp=NV_LAMP_PTS[i]
   const dx=px0-lp[0],dz=pz0-lp[1]
   const v=Math.exp(-.4*(dx*dx+dz*dz))
   if(v>streetLamp)streetLamp=v
  }
  const dz1=pz0-4.86,dz2=pz0-8.13,dz3=pz0-11.6
  const minDzSq=Math.min(dz1*dz1,dz2*dz2,dz3*dz3)
  const adx=Math.abs(px0)-3.61
  const vLane=Math.exp(-.39*(adx*adx+minDzSq))
  if(vLane>streetLamp)streetLamp=vLane
 }
 let windowLight=(inside||camp)?.46:0
 if(!inside&&!camp){
  for(let i=0;i<roofs.length;i++){
   const o=roofs[i]
   const dx=px0-o.x,dz=pz0-o.f
   if(dx>3||dx<-3||dz>3||dz<-3)continue
   const v=1-Math.hypot(dx,dz)/3
   if(v>windowLight)windowLight=v
  }
 }
 const warm=streetLamp+windowLight>1?1:streetLamp+windowLight
 s.material.color.setRGB(1-.48*moon+warm*(.27+.47*moon),.87-.25*moon+warm*.24,.79+.17*moon-warm*.23)
 s.edgeStrength.value=.08+.38*warm
 s.edgeColor.value.setRGB(1-.5*moon+.66*warm,.62+.18*warm,.24+.72*moon-.24*warm)
 s.foot.scale.set(.39+warm*.09,.21+warm*.1,1)
 s.foot.position.set(px0,terrace(pz0,px0)+((inside||camp)?.055:!city&&Math.abs(pz0)<1.56?.136:.013),pz0)
 s._gx=px0;s._gz=pz0;s._gm=moon
}
// 駐守 NPC 頭頂懸浮翠綠菱形寶石貼圖（3D 場景共用單張 CanvasTexture，與任務黃寶石清晰區分）
function makeEmeraldGemTex(){
 const cv=document.createElement('canvas')
 cv.width=64;cv.height=96
 const ctx=cv.getContext('2d')
 if(ctx){
  ctx.save()
  ctx.shadowColor='rgba(46, 232, 126, 0.95)'
  ctx.shadowBlur=12
  // 菱形外框
  ctx.beginPath()
  ctx.moveTo(32,6);ctx.lineTo(56,48);ctx.lineTo(32,90);ctx.lineTo(8,48);ctx.closePath()
  ctx.fillStyle='#22d36b';ctx.fill()
  ctx.restore()
  // 四個切面高光與陰影
  ctx.beginPath();ctx.moveTo(32,6);ctx.lineTo(56,48);ctx.lineTo(32,48);ctx.closePath();ctx.fillStyle='#a7f3c8';ctx.fill()
  ctx.beginPath();ctx.moveTo(32,6);ctx.lineTo(32,48);ctx.lineTo(8,48);ctx.closePath();ctx.fillStyle='#4ade80';ctx.fill()
  ctx.beginPath();ctx.moveTo(32,48);ctx.lineTo(56,48);ctx.lineTo(32,90);ctx.closePath();ctx.fillStyle='#0f9f52';ctx.fill()
  ctx.beginPath();ctx.moveTo(32,48);ctx.lineTo(8,48);ctx.lineTo(32,90);ctx.closePath();ctx.fillStyle='#16b863';ctx.fill()
  // 中央晶體反光
  ctx.beginPath();ctx.moveTo(32,18);ctx.lineTo(42,48);ctx.lineTo(32,76);ctx.lineTo(22,48);ctx.closePath()
  ctx.fillStyle='rgba(235,255,244,0.45)';ctx.fill()
  // 深墨綠描邊
  ctx.beginPath();ctx.moveTo(32,6);ctx.lineTo(56,48);ctx.lineTo(32,90);ctx.lineTo(8,48);ctx.closePath()
  ctx.lineWidth=3.5;ctx.strokeStyle='#0b4f2a';ctx.lineJoin='round';ctx.stroke()
 }
 const t=new T.CanvasTexture(cv)
 t.colorSpace=T.SRGBColorSpace
 return t
}
const emeraldGemTex=makeEmeraldGemTex()
const emeraldGemMat=new T.SpriteMaterial({map:emeraldGemTex,transparent:true,depthTest:true,depthWrite:false})

// 玩家頭頂懸浮炫彩菱形寶石貼圖（與綠寶石同款菱形四切面建模，於拉高視角／全景俯視時浮現以便快速定位主角）
function makeRainbowGemTex(){
 const cv=document.createElement('canvas')
 cv.width=64;cv.height=96
 const ctx=cv.getContext('2d')
 if(ctx){
  ctx.save()
  ctx.shadowColor='rgba(255, 196, 255, 0.98)'
  ctx.shadowBlur=14
  ctx.beginPath()
  ctx.moveTo(32,6);ctx.lineTo(56,48);ctx.lineTo(32,90);ctx.lineTo(8,48);ctx.closePath()
  const baseGrad=ctx.createLinearGradient(8,6,56,90)
  baseGrad.addColorStop(0,'#ff5ea8')
  baseGrad.addColorStop(0.28,'#ffd84d')
  baseGrad.addColorStop(0.56,'#3df5d4')
  baseGrad.addColorStop(0.8,'#4fa3ff')
  baseGrad.addColorStop(1,'#c05cff')
  ctx.fillStyle=baseGrad;ctx.fill()
  ctx.restore()
  // 四個稜鏡彩色切面（同款菱形結構，高辨識度七彩折射）
  const tl=ctx.createLinearGradient(8,6,32,48)
  tl.addColorStop(0,'#ff87c6');tl.addColorStop(1,'#ffe46b')
  ctx.beginPath();ctx.moveTo(32,6);ctx.lineTo(32,48);ctx.lineTo(8,48);ctx.closePath();ctx.fillStyle=tl;ctx.fill()
  const tr=ctx.createLinearGradient(32,6,56,48)
  tr.addColorStop(0,'#fff3a1');tr.addColorStop(0.55,'#7cfce8');tr.addColorStop(1,'#53c4ff')
  ctx.beginPath();ctx.moveTo(32,6);ctx.lineTo(56,48);ctx.lineTo(32,48);ctx.closePath();ctx.fillStyle=tr;ctx.fill()
  const bl=ctx.createLinearGradient(8,48,32,90)
  bl.addColorStop(0,'#ff6b9d');bl.addColorStop(1,'#a855f7')
  ctx.beginPath();ctx.moveTo(32,48);ctx.lineTo(8,48);ctx.lineTo(32,90);ctx.closePath();ctx.fillStyle=bl;ctx.fill()
  const br=ctx.createLinearGradient(32,48,56,90)
  br.addColorStop(0,'#38e8c6');br.addColorStop(1,'#4f7cff')
  ctx.beginPath();ctx.moveTo(32,48);ctx.lineTo(56,48);ctx.lineTo(32,90);ctx.closePath();ctx.fillStyle=br;ctx.fill()
  // 中央晶體稜鏡反光
  ctx.beginPath();ctx.moveTo(32,18);ctx.lineTo(42,48);ctx.lineTo(32,76);ctx.lineTo(22,48);ctx.closePath()
  ctx.fillStyle='rgba(255,255,255,0.52)';ctx.fill()
  // 頂端白金高光星點
  ctx.beginPath();ctx.moveTo(32,13);ctx.lineTo(38,29);ctx.lineTo(32,37);ctx.lineTo(26,29);ctx.closePath()
  ctx.fillStyle='rgba(255,255,255,0.85)';ctx.fill()
  // 深紫金輪廓描邊（俯視亮色／暗色屋頂皆清晰醒目）
  ctx.beginPath();ctx.moveTo(32,6);ctx.lineTo(56,48);ctx.lineTo(32,90);ctx.lineTo(8,48);ctx.closePath()
  ctx.lineWidth=3.5;ctx.strokeStyle='#3b1654';ctx.lineJoin='round';ctx.stroke()
 }
 const t=new T.CanvasTexture(cv)
 t.colorSpace=T.SRGBColorSpace
 return t
}
const rainbowGemTex=makeRainbowGemTex()
const heroGemMat=new T.SpriteMaterial({map:rainbowGemTex,transparent:true,opacity:0,depthTest:false,depthWrite:false})
const heroGem=new T.Sprite(heroGemMat)
heroGem.scale.set(.44,.65,1)
heroGem.renderOrder=12
heroGem.visible=false
scene.add(heroGem)

function attachStationedGem(a,stationed){
 if(stationed&&!a.gem){
  const g=new T.Sprite(emeraldGemMat)
  g.scale.set(.34,.5,1)
  g.renderOrder=6
  scene.add(g)
  a.gem=g
 }else if(!stationed&&a.gem){
  scene.remove(a.gem)
  a.gem=null
 }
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
if(wild)s.center.y=.36
s.scale.setScalar(figure);s.position.set(x,ankle+terrace(z,x),z);s.foot=new T.Mesh(footGeo,footInk);s.foot.rotation.x=-Math.PI/2;s.foot.scale.set(.51,.31,1);ground(s);scene.add(s,s.foot);return s}
let dir='down',heroLastPose='idle_down',heroLastSprite=leaderSprite
const figure=1.48,ankle=figure*.456
preloadSpritePoses(leaderSprite)
const hero=person(start.x-16,start.y-10,leaderSprite)
hero.material.depthTest=true
// ── 3D 隊友列隊跟隨（最多 3 名跟班，與 AreaMap.vue 共用 partyFollowTrain 軌跡算法）
let partyTrail=[]
let followerEntries=[]
function clearFollowers(){
 for(const f of followerEntries){scene.remove(f.mesh,f.mesh.foot);f.mesh.material.dispose()}
 followerEntries=[]
}
function rebuildFollowers(list){
 clearFollowers()
 const sprites=(list||[]).slice(0,MAX_LOCAL_FOLLOWERS)
 const hx=hero.position.x,hz=hero.position.z
 const fallbackSample={x:hx+16.5,y:hz+10.5,dir}
 partyTrail=seedFollowerTrail(hx+16.5,hz+10.5,dir,sprites.length,(px0,py0)=>free(px0-16.5,py0-10.5))
 sprites.forEach((sp,idx)=>{
  preloadSpritePoses(sp)
  const sample=sampleTrailAtDistance(partyTrail,(idx+1)*LOCAL_FOLLOWER_SPACING,fallbackSample)
  const fx=sample.x-16.5
  const fz=sample.y-10.5
  const m=person(fx,fz,sp)
  m.material.depthTest=true
  followerEntries.push({sprite:sp,mesh:m,x:fx,z:fz,dir:sample.dir||dir,stride:idx*1.7,walking:false,lastPose:'idle_down'})
 })
}
function setPartySprites(nextLeader,nextFollowers){
 if(nextLeader&&nextLeader!==leaderSprite){leaderSprite=nextLeader;preloadSpritePoses(leaderSprite)}
 const fList=(nextFollowers||[]).slice(0,MAX_LOCAL_FOLLOWERS)
 const same=fList.length===followerEntries.length&&fList.every((sp,i)=>followerEntries[i]?.sprite===sp)
 if(!same)rebuildFollowers(fList)
}

// ── NPC 權威日程同步（平滑等速跟隨＋航點重用＋每幀 A* 預算上限，徹底消除 1Hz 停頓感與高倍速瞬移）
const actors=new Map()
let agents=new Map()
const npcWalkPhases=new Map()
const lastAuthPos=new Map()
const authGoals=new Map()
const lastAuthRoutePoints=new Map()
const movingClockIds=new Set()
let lastAuthSyncClockKey=''
let lastAuthSyncMs=0
let authSyncIntervalSec=1.0
let pendingAuthRepath=false

function polylineDistance(fx,fy,pts){
 let sum=0,px0=fx,py0=fy
 for(let i=0;i<pts.length;i++){
  const wp=pts[i]
  sum+=Math.hypot(wp.x-px0,wp.y-py0)
  px0=wp.x;py0=wp.y
 }
 return sum
}

function pointSegDist(px0,py0,ax,ay,bx,by){
 const dx=bx-ax,dy=by-ay
 const lenSq=dx*dx+dy*dy
 if(lenSq<1e-8)return Math.hypot(px0-ax,py0-ay)
 const t=Math.max(0,Math.min(1,((px0-ax)*dx+(py0-ay)*dy)/lenSq))
 return Math.hypot(px0-(ax+dx*t),py0-(ay+dy*t))
}

function tryReuseAuthoritativeRoute(agentPos,target,prevPts){
 if(!prevPts||!prevPts.length)return null
 let ax=agentPos.x,ay=agentPos.y
 const chain=[]
 for(let i=0;i<prevPts.length&&i<10;i++){
  const wp=prevPts[i]
  if(pointSegDist(target.x,target.y,ax,ay,wp.x,wp.y)<=0.22){
   if(chain.length===0){
    if(hasClearLine(area,agentPos,target,0.22))return [target]
    return null
   }
   const lastCorner=chain[chain.length-1]
   if(hasClearLine(area,lastCorner,target,0.22)){
    chain.push(target)
    return chain
   }
   return null
  }
  const prevRef=chain.length?chain[chain.length-1]:agentPos
  if(!hasClearLine(area,prevRef,wp,0.22))return null
  if(Math.hypot(wp.x-prevRef.x,wp.y-prevRef.y)>0.04)chain.push({x:wp.x,y:wp.y})
  ax=wp.x;ay=wp.y
 }
 return null
}

function syncAuthoritativeNpcPositions(force=false,nowMs=0,isDeferredRetry=false){
 const movements=getNpcMovement?.()
 if(!movements)return
 if(force){
  lastAuthSyncMs=0
  authSyncIntervalSec=1.0
  pendingAuthRepath=false
 }else if(!isDeferredRetry&&nowMs>0){
  if(lastAuthSyncMs>0){
   const measured=(nowMs-lastAuthSyncMs)/1000
   if(measured>=0.25&&measured<=2.5){
    const clamped=Math.max(0.35,Math.min(1.5,measured))
    authSyncIntervalSec=authSyncIntervalSec*0.65+clamped*0.35
   }
  }
  lastAuthSyncMs=nowMs
 }
 const curKey=area.key
 const lockedId=getLockedNpcId?.()
 let fallbackPathBudget=2
 let deferredAny=false
 for(const [id,agent] of agents){
  const m=actors.get(id)
  const meta=m?.userData
  const movement=movements[id]
  if(!movement||movement.position.area!==curKey){
   authGoals.delete(id)
   lastAuthRoutePoints.delete(id)
   continue
  }
  const posKey=`${movement.position.x.toFixed(2)},${movement.position.y.toFixed(2)},${movement.status}`
  const prevKey=lastAuthPos.get(id)
  if(!force&&prevKey===posKey)continue
  agent.homeX=movement.position.x
  agent.homeY=movement.position.y
  if(agent.state==='fight'||agent.state==='chase'||agent.state==='flee'||id===lockedId){
   authGoals.delete(id)
   continue
  }
  const dx=movement.position.x-agent.fx
  const dy=movement.position.y-agent.fy
  const dist=Math.hypot(dx,dy)
  if(force||dist>28){
   lastAuthPos.set(id,posKey)
   if(Math.abs(dx)>1e-4||Math.abs(dy)>1e-4)agent.dir=dirFromVector(dx,dy,agent.dir)
   agent.fx=movement.position.x
   agent.fy=movement.position.y
   agent.walking=false
   agent.path=[]
   authGoals.delete(id)
  }else if(!prevKey&&movement.status!=='moving'&&dist<=6){
   lastAuthPos.set(id,posKey)
   authGoals.delete(id)
  }else if(dist>0.03&&(movement.status==='moving'||dist>5.5)){
   const target={x:movement.position.x,y:movement.position.y}
   const agentPos={x:agent.fx,y:agent.fy}
   const existing=authGoals.get(id)
   let path=null
   if(hasClearLine(area,agentPos,target,0.22)){
    path=[target]
   }else if(existing&&existing.path.length&&hasClearLine(area,existing.path[existing.path.length-1],target,0.22)){
    const tail=existing.path[existing.path.length-1]
    if(Math.hypot(tail.x-target.x,tail.y-target.y)>0.02)existing.path.push(target)
    else existing.path[existing.path.length-1]=target
    path=existing.path
   }else{
    path=tryReuseAuthoritativeRoute(agentPos,target,lastAuthRoutePoints.get(id))
    if(!path){
     if(fallbackPathBudget<=0){
      deferredAny=true
      continue
     }
     fallbackPathBudget--
     path=findSmoothPath(area,agentPos,target,{radius:0.22,maxNodes:360})
    }
   }
   lastAuthPos.set(id,posKey)
   if(path&&path.length){
    const pDist=polylineDistance(agent.fx,agent.fy,path)
    const paceSpeed=pDist/(Math.max(0.45,authSyncIntervalSec)*1.03)
    if(existing){
     existing.x=target.x;existing.y=target.y;existing.path=path;existing.arrivedAt=undefined;existing.paceSpeed=paceSpeed
    }else{
     authGoals.set(id,{x:target.x,y:target.y,path,paceSpeed,curSpeed:paceSpeed})
    }
    agent.path=[]
    agent.state='walk'
    agent.walking=true
   }else{
    authGoals.delete(id)
    continue
   }
  }else if(movement.status!=='moving'){
   lastAuthPos.set(id,posKey)
   authGoals.delete(id)
  }else{
   lastAuthPos.set(id,posKey)
  }
  if(movement.pathCache?.points?.length&&movement.position.area===curKey){
   lastAuthRoutePoints.set(id,movement.pathCache.points)
  }else if(movement.status!=='moving'){
   lastAuthRoutePoints.delete(id)
  }
  if(meta){meta.x=agent.fx-16.5;meta.z=agent.fy-10.5}
 }
 pendingAuthRepath=deferredAny
}

function stepAuthGoalWalks(dt,nowMs){
 if(!authGoals.size)return
 const movements=getNpcMovement?.()
 const lockedId=getLockedNpcId?.()
 let rerouteBudget=2
 const expectedInterval=Math.max(0.45,authSyncIntervalSec)
 const coastMs=Math.max(400,expectedInterval*450)
 for(const [id,goal] of authGoals){
  const agent=agents.get(id)
  if(!agent||agent.state==='fight'||agent.state==='chase'||agent.state==='flee'||id===lockedId){
   authGoals.delete(id)
   continue
  }
  const isScheduleMoving=movements?.[id]?.status==='moving'
  const totalDist=Math.hypot(goal.x-agent.fx,goal.y-agent.fy)
  if(totalDist<=0.025){
   agent.fx=goal.x;agent.fy=goal.y
   if(isScheduleMoving){
    if(goal.arrivedAt===undefined)goal.arrivedAt=nowMs
    if(nowMs-goal.arrivedAt<coastMs){agent.walking=true;agent.state='walk';continue}
   }
   agent.walking=false;agent.state='idle';agent.timer=Math.min(agent.timer,0.8)
   authGoals.delete(id)
   continue
  }
  goal.arrivedAt=undefined
  if(!goal.path.length)goal.path.push({x:goal.x,y:goal.y})
  const pathDist=polylineDistance(agent.fx,agent.fy,goal.path)
  const maxCatchup=Math.max(5.5,pathDist*2.2)
  let desiredSpeed
  if(isScheduleMoving){
   const basePace=goal.paceSpeed??(pathDist/expectedInterval)
   const catchupPace=pathDist/expectedInterval
   desiredSpeed=Math.max(0.18,Math.min(maxCatchup,Math.max(basePace,catchupPace)))
  }else{
   desiredSpeed=Math.max(0.18,Math.min(maxCatchup,Math.max(agent.speed,Math.min(agent.speed*1.25,pathDist/0.55))))
  }
  if(goal.curSpeed===undefined){
   goal.curSpeed=desiredSpeed
  }else{
   goal.curSpeed=T.MathUtils.damp(goal.curSpeed,desiredSpeed,8.5,dt)
  }
  const speed=Math.max(0.18,Math.min(maxCatchup,goal.curSpeed))
  let remaining=speed*dt
  while(remaining>1e-4&&goal.path.length){
   const wp=goal.path[0]
   const dx=wp.x-agent.fx,dy=wp.y-agent.fy,d=Math.hypot(dx,dy)
   if(d<=remaining+0.01){
    agent.fx=wp.x;agent.fy=wp.y;remaining=Math.max(0,remaining-d);goal.path.shift()
    if(Math.abs(dx)>1e-4||Math.abs(dy)>1e-4)agent.dir=dirFromVector(dx,dy,agent.dir)
    if(!goal.path.length){
     if(isScheduleMoving){goal.arrivedAt=nowMs;agent.walking=true;agent.state='walk'}
     else{agent.walking=false;agent.state='idle';agent.timer=Math.min(agent.timer,0.8);authGoals.delete(id)}
     break
    }
   }else{
    const vx=(dx/d)*remaining,vy=(dy/d)*remaining
    const res=slideMove(area,{x:agent.fx,y:agent.fy},vx,vy,0.22)
    agent.fx=res.pos.x;agent.fy=res.pos.y
    agent.dir=dirFromVector(vx,vy,agent.dir)
    agent.walking=!res.blocked;agent.state='walk'
    if(res.blocked){
     if(rerouteBudget>0){
      rerouteBudget--
      const reroute=findSmoothPath(area,{x:agent.fx,y:agent.fy},{x:goal.x,y:goal.y},{radius:0.22,maxNodes:240})
      if(reroute&&reroute.length)goal.path=reroute
      else{agent.walking=false;agent.state='idle';authGoals.delete(id)}
     }
    }
    break
   }
  }
 }
}

// ── 城內委託怪／活體怪物 3D Sprite 系統
let monsters=new Map()
const monsterActors=new Map()
const monsterTexCache=new Map()
function monsterTex(mon,fallbackUrl,moving=false){
 const url=pixelMonsterMapUrl(mon.leadEnemyId,{dir:mon.dir,moving,fighting:mon.state==="fight",facingLeft:mon.facingLeft})||fallbackUrl
 if(!url)return null
 if(!monsterTexCache.has(url)){
  const t=loader.load(url);t.colorSpace=T.SRGBColorSpace;t.magFilter=T.NearestFilter;t.minFilter=T.NearestFilter
  monsterTexCache.set(url,t)
 }
 return monsterTexCache.get(url)
}
let monsterMetaById=new Map()
function syncMonsters(metaList){
 monsterMetaById=new Map((metaList||[]).map(m=>[m.id,m]))
 monsters=syncMonsterAgents(area,monsters,resolveHuntQuestGroup)
 for(const [id,sp] of monsterActors){
  if(!monsters.has(id)){scene.remove(sp,sp.foot);sp.material.dispose();monsterActors.delete(id)}
 }
 for(const [id,m] of monsters){
  const meta=monsterMetaById.get(id)
  if(m.leadEnemyId)preloadPixelMonsterSprites(m.leadEnemyId,{mapOnly:true})
  let sp=monsterActors.get(id)
  if(!sp){
   const mt=monsterTex(m,meta?.fallbackUrl)
   const mat=new T.SpriteMaterial({map:mt||tex('hero'),alphaTest:.3,transparent:false,color:mt?0xffffff:0xd84c3c})
   sp=new T.Sprite(mat)
   const sz=m.tier==='elite'?1.78:1.42
   sp.scale.set(sz,sz,1)
   const wx=m.fx-16.5,wz=m.fy-10.5
   sp.position.set(wx,sz*.46+terrace(wz,wx),wz)
   sp.foot=new T.Mesh(footGeo,footInk)
   sp.foot.rotation.x=-Math.PI/2
   sp.foot.scale.set(m.tier==='elite'?.62:.48,m.tier==='elite'?.38:.29,1)
   sp.foot.position.set(wx,terrace(wz,wx)+.02,wz)
   scene.add(sp,sp.foot)
   monsterActors.set(id,sp)
  }
  const prevUd=sp.userData
  sp.userData={
   monsterId:id,
   cellX:m.cellX,
   cellY:m.cellY,
   name:meta?.name||'魔物',
   tier:m.tier,
   questTarget:!!meta?.questTarget,
   count:meta?.count||1,
   fallbackUrl:meta?.fallbackUrl||'',
   lastMonsterPoseKey:prevUd?.lastMonsterPoseKey||'',
   x:m.fx-16.5,
   z:m.fy-10.5,
  }
 }
}

let isFirstPopulate=true
function populate(people){
 const seeds=people.map(p=>({
  id:p.id,
  x:p.x+16,
  y:p.z+10,
  role:p.role||'commoner',
  subRole:p.subRole,
  classId:p.classId,
  hostile:!!p.hostile,
  isAdventurer:p.isAdventurer??(p.kind==='adventurer'),
  squadKey:p.squadKey,
  followMasterId:p.followMasterId,
  followLeaderId:p.followLeaderId,
  isBard:!!p.isBard,
  anchored:!!p.anchored,
  working:!!p.working,
 }))
 agents=syncNpcAgents(agents,seeds)
 for(const id of Array.from(lastAuthPos.keys()))if(!agents.has(id)){lastAuthPos.delete(id);authGoals.delete(id);lastAuthRoutePoints.delete(id);npcWalkPhases.delete(id)}
 for(const [id,a] of actors)if(!agents.has(id)){if(a.gem)scene.remove(a.gem);scene.remove(a,a.foot);a.material.dispose();actors.delete(id)}
 for(const p of people){
  const ag=agents.get(p.id)
  if(!ag)continue
  preloadSpritePoses(p.sprite)
  let a=actors.get(p.id)
  if(!a){
   a=person(ag.fx-16.5,ag.fy-10.5,p.sprite)
   actors.set(p.id,a)
  }
  attachStationedGem(a,!!p.stationed)
  if(!npcWalkPhases.has(p.id)){
   let h0=0;for(let i=0;i<p.id.length;i++)h0=(h0*31+p.id.charCodeAt(i))>>>0
   npcWalkPhases.set(p.id,(h0%100)/100*6.28)
  }
  const prevUd=a.userData
  a.userData={
   id:p.id,
   name:p.name,
   sprite:p.sprite,
   hasQuest:!!p.hasQuest,
   commissionBadge:p.commissionBadge||null,
   hostile:!!p.hostile,
   inSquad:!!p.squadKey,
   staff:!!p.staff,
   stationed:!!p.stationed,
   working:!!p.working,
   x:ag.fx-16.5,
   z:ag.fy-10.5,
   lastPose:prevUd?.lastPose||'',
   lastSprite:prevUd?.lastSprite||'',
   velSpeed:prevUd?.velSpeed||0,
  }
 }
 syncAuthoritativeNpcPositions(isFirstPopulate)
 isFirstPopulate=false
}
const ZOOM_MIN=camp?6.8:inside?6.2:7.0
const moonCourt=moon&&area.key.endsWith('/palace')
const ZOOM_DEFAULT=wild?9.6:moonCourt?15.7:camp?(campOutdoor?13.2:11.6):palace?13:inside?8.4:soriel?14:12.4
const ZOOM_STREET_MAX=camp?16.8:inside?11.5:16.0
const OV_BG_COLOR=new T.Color(0x241e26)
let keys={},extMove={x:0,z:0},zoom=ZOOM_DEFAULT,targetZoom=ZOOM_DEFAULT,overviewT=0,targetOverviewT=0,overview=false,near
function setOverviewFlag(next){
 const v=!!next
 if(v!==overview){overview=v;onOverviewChange?.(v)}
}
function setOverviewMode(next){
 const v=!!next
 if(v){
  targetZoom=ZOOM_STREET_MAX
  targetOverviewT=1
  clearFocus()
 }else{
  targetOverviewT=0
 }
 setOverviewFlag(v)
 return v
}
function applyZoomStep(step){
 if(!Number.isFinite(step)||Math.abs(step)<1e-4)return
 if(step>0){
  // 滾輪往外拉遠：先平滑拉到街景最遠端，接著無縫沿弧線拉升至整城全景
  if(targetOverviewT<=0.001&&targetZoom<ZOOM_STREET_MAX){
   const nextZ=targetZoom+step*1.15
   if(nextZ<=ZOOM_STREET_MAX){
    targetZoom=nextZ
   }else{
    const overflow=(nextZ-ZOOM_STREET_MAX)/1.15
    targetZoom=ZOOM_STREET_MAX
    targetOverviewT=T.MathUtils.clamp(overflow*0.14,0,1)
   }
  }else{
   targetZoom=ZOOM_STREET_MAX
   targetOverviewT=T.MathUtils.clamp(targetOverviewT+step*0.14,0,1)
  }
 }else{
  // 滾輪往裡拉近：若正處於弧線／全景段，先沿弧線順滑俯衝回街道，再繼續拉近至近景特寫
  if(targetOverviewT>0.001){
   const nextT=targetOverviewT+step*0.145
   if(nextT>=0){
    targetOverviewT=nextT
   }else{
    const overflow=nextT/0.145
    targetOverviewT=0
    targetZoom=T.MathUtils.clamp(targetZoom+overflow*1.15,ZOOM_MIN,ZOOM_STREET_MAX)
   }
  }else{
   targetZoom=T.MathUtils.clamp(targetZoom+step*1.15,ZOOM_MIN,ZOOM_STREET_MAX)
  }
 }
 if(targetOverviewT>0.2)clearFocus()
 setOverviewFlag(targetOverviewT>=0.82)
}
let focusTarget=null,focusX=hero.position.x,focusZ=hero.position.z
let debateStage=null,savedZoomBeforeDebate=null,debateBubbleSeqRef={seq:0},lastSpectatorSig='',lastSpectatorEmitMs=0
let debatePlayerBubbleTimer=0,debateLastPlayerBubbleSeq=0

function resolveDebateStageLayout(hx,hz,oppX,oppZ){
 const midX=(hx+oppX)*0.5,midZ=(hz+oppZ)*0.5
 const spans=[2.15,1.85,1.55,1.25,0.95]
 const zOffsets=[0,0.45,-0.45,0.9,-0.9,1.35,-1.35]
 for(const half of spans){
  for(const dz of zOffsets){
   const cz=midZ+dz
   const lx=midX-half,rx=midX+half
   if(free(lx,cz)&&free(rx,cz)){
    return {leftPos:{x:lx,z:cz},rightPos:{x:rx,z:cz},centerX:midX,centerZ:cz}
   }
  }
 }
 // 狹窄地形降級：各自就近取安全落腳點，仍嚴格確保玩家在左、對手在右
 const rawL=nearestWalkablePoint(area,{x:midX-1.45+16.5,y:midZ+10.5},0.25)
 const rawR=nearestWalkablePoint(area,{x:midX+1.45+16.5,y:midZ+10.5},0.25)
 const lx=rawL?rawL.x-16.5:midX-1.2,lz=rawL?rawL.y-10.5:midZ
 const rx=rawR?rawR.x-16.5:midX+1.2,rz=rawR?rawR.y-10.5:midZ
 if(lx<=rx){
  return {leftPos:{x:lx,z:lz},rightPos:{x:rx,z:rz},centerX:(lx+rx)*0.5,centerZ:(lz+rz)*0.5}
 }
 return {leftPos:{x:rx,z:rz},rightPos:{x:lx,z:lz},centerX:(lx+rx)*0.5,centerZ:(lz+rz)*0.5}
}
function clearFocus(){focusTarget=null}
function key(e){
 if(suspended)return
 if(e.target.closest?.('input,textarea,select,[contenteditable=true]'))return
 if(e.code==='Space'){
  if(!enabled()&&!isPaused?.())return
  e.preventDefault()
  if(!e.repeat)onTogglePause?.()
  return
 }
 if(!enabled()){
  if(canDismissDialogue?.()&&/^(Key[WASD]|Arrow(Up|Left|Right|Down))$/.test(e.code)){
   onDismissDialogue?.()
  }else{
   return
  }
 }
 if(!enabled())return
 if(!/^(Key[WASDEM]|Arrow(Up|Left|Right|Down))$/.test(e.code))return
 e.preventDefault();keys[e.code]=true
 if(/^(Key[WASD]|Arrow(Up|Left|Right|Down))$/.test(e.code)){
  clearFocus()
  onManualMove?.()
 }
 if(e.repeat)return
 if(e.code==='KeyM'){setOverviewMode(targetOverviewT<0.5)}
 if(e.code==='KeyE'&&near)act(near)
}
const up=e=>delete keys[e.code],blur=()=>{keys={};extMove.x=0;extMove.z=0}
window.addEventListener('keydown',key);window.addEventListener('keyup',up);window.addEventListener('blur',blur)
r.domElement.onwheel=e=>{
 if(suspended)return
 e.preventDefault()
 if(!enabled())return
 const raw=e.deltaMode===1?e.deltaY*32:e.deltaMode===2?e.deltaY*320:e.deltaY
 const step=T.MathUtils.clamp(raw/100,-1.5,1.5)
 applyZoomStep(step)
}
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
   applyZoomStep(-(d-pinchDist)*0.032)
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
let suspended=false,needsResize=false
const ro=new ResizeObserver(()=>{
 if(suspended){needsResize=true;return}
 if(!closed)r.setSize(root.clientWidth,root.clientHeight)
})
ro.observe(root)
const physics=manor?createManorFxAndPhysics({scene,renderer:r,area,inside:manorIn,terrace,walkable,season:season||'spring',fxAnchors:quarterData?.fxAnchors,dynamicGates:quarterData?.dynamicGates}):inside&&!camp?indoorPhysics(area,walkable):(city||area.key.startsWith('novice_village/'))&&!inside&&!camp?worldPhysics(scene,area,terrace,walkable,climate,city?[]:walls):null
function free(x,z){
 if(physics?.blocked(x,z))return false
 const ix=Math.round(x)+16,iy=Math.round(z)+10
 if(ix<0||ix>=area.width||iy<0||iy>=area.height||!walkable(area.cells[iy*area.width+ix]))return false
 if(!isPointWalkable(area,x+16.5,z+10.5,.16))return false
 if(city||camp||manor)return true
 return inside||Math.hypot(x+1.79,z-6.8)>1.14&&x> -15.42&&x<31.42&&z>-9.4&&z<27.42&&(Math.abs(z)>1.46||[-10,0,10,18,28].some(t=>Math.abs(x-t)<.86))&&!walls.some(([a,b,w,d])=>Math.abs(a-x)<w&&Math.abs(b-z)<d)}

mesh.frustumCulled=false
let last=0,frame,px=start.x,py=start.y
let clickPath=[],pendingAct=null,pendingMonsterId=null,pendingNpcId=null,onArriveCallback=null,stuckTime=0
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
 markerGroup.position.set(wx,terrace(wz,wx)+.07+(!inside&&!city&&!camp&&Math.abs(wz)<1.55?.11:0),wz)
 markerGroup.visible=true
 markerAge=0
}
function clearClickMove(notifyCancelled=false){
 clickPath=[]
 pendingAct=null
 pendingMonsterId=null
 pendingNpcId=null
 stuckTime=0
 const cb=onArriveCallback
 onArriveCallback=null
 if(notifyCancelled&&cb)cb(false)
}

function furnishScale(){return Math.max(1,area.width/13,area.height/10)}
const raycaster=new T.Raycaster(),ndc=new T.Vector2()
function pickGround(ray){
 if(Math.abs(ray.direction.y)<1e-4)return null
 if(inside||camp){
  const t=-ray.origin.y/ray.direction.y
  if(t<=0)return null
  return ray.origin.clone().addScaledVector(ray.direction,t)
 }
 // Intersect ray with terrace(z,x) heightfield (0 on south, rising up to 1.71 on north terrace)
 const tLow=-ray.origin.y/ray.direction.y
 const tHigh=((soriel||world?8:2.42)-ray.origin.y)/ray.direction.y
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
function detour(startPt,endPt){
 const w=area.width*4,size=w*area.height*4
 const from=new Int32Array(size).fill(-1),queue=new Int32Array(size)
 const point=i=>({x:i%w/4-16.5,z:Math.floor(i/w)/4-10.5})
 const seed=Math.round((startPt.z+10.5)*4)*w+Math.round((startPt.x+16.5)*4)
 let count=0
 for(const off of [0,-1,1,w,-w,w-1,w+1,-w-1,-w+1]){
  const i=seed+off
  if(i<0||i>=size)continue
  const p=point(i)
  if(free(p.x,p.z)&&clearSegment(startPt,p)){queue[count++]=i;from[i]=i}
 }
 for(let k=0;k<count;k++){
  const i=queue[k],p=point(i)
  if(Math.hypot(p.x-endPt.x,p.z-endPt.z)<.45&&clearSegment(p,endPt)){
   const path=[endPt]
   for(let j=i;;j=from[j]){
    path.push(point(j))
    if(j===from[j])break
   }
   const turns=[]
   let a=startPt
   while(path.length){
    let j=0
    while(j<path.length-1&&!clearSegment(a,path[j]))j++
    a=path[j];turns.push(a);path.length=j
   }
   return turns
  }
  for(const j of [i+1,i-1,i+w,i-w]){
   if(j<0||j>=size||from[j]!==-1)continue
   const q=point(j)
   if(!free(q.x,q.z))continue
   from[j]=i;queue[count++]=j
  }
 }
 return []
}
function buildClickRoute(destWx,destWz,targetAct=null,opts={}){
 const safe=findNearestFreeWorld(destWx,destWz)
 if(!safe)return false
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
  if(!clickPath.length){clearClickMove();return false}
 }
 pendingAct=targetAct
 pendingMonsterId=opts.monsterId||null
 pendingNpcId=opts.npcId||null
 onArriveCallback=opts.onArrive||null
 stuckTime=0
 showClickMarker(safe.x,safe.z)
 return true
}

let ptrDown=null
function onPointerDown(e){
 if((e.pointerType!=='touch'&&e.button!==0)||(!enabled()&&!canDismissDialogue?.())||performance.now()<pinchBlockUntil)return
 ptrDown={x:e.clientX,y:e.clientY,t:performance.now(),id:e.pointerId}
}
function onPointerUp(e){
 if((e.pointerType!=='touch'&&e.button!==0)||!ptrDown||e.pointerId!==ptrDown.id||performance.now()<pinchBlockUntil){ptrDown=null;return}
 const moved=Math.hypot(e.clientX-ptrDown.x,e.clientY-ptrDown.y)
 ptrDown=null
 if(moved>14)return
 if(!enabled()){
  if(canDismissDialogue?.())onDismissDialogue?.()
  if(!enabled())return
 }
 const rect=r.domElement.getBoundingClientRect()
 if(!rect.width||!rect.height)return
 ndc.x=((e.clientX-rect.left)/rect.width)*2-1
 ndc.y=-((e.clientY-rect.top)/rect.height)*2+1
 raycaster.setFromCamera(ndc,cam)

 // 1. 優先檢測點擊 3D 活體委託怪物
 const monSprites=Array.from(monsterActors.values())
 if(monSprites.length){
  const mHits=raycaster.intersectObjects(monSprites,false)
  if(mHits.length){
   const mData=mHits[0].object.userData
   if(mData&&mData.monsterId){
    clearFocus()
    onManualMove?.()
    const dist=Math.hypot(hero.position.x-mData.x,hero.position.z-mData.z)
    if(dist<=1.45){clearClickMove();onEngageMonster?.(mData.cellX,mData.cellY);return}
    buildClickRoute(mData.x,mData.z,null,{monsterId:mData.monsterId})
    return
   }
  }
 }

 // 2. 檢測直接點擊 NPC
 const npcSprites=Array.from(actors.values())
 if(npcSprites.length){
  const hits=raycaster.intersectObjects(npcSprites,false)
  if(hits.length){
   const data=hits[0].object.userData
   if(data&&data.id){
    clearFocus()
    onManualMove?.()
    const dist=Math.hypot(hero.position.x-data.x,hero.position.z-data.z)
    if(dist<=1.55){clearClickMove();act(data);return}
    buildClickRoute(data.x,data.z,data,{npcId:data.id})
    return
   }
  }
 }

 // 2.5. 長休營地：檢測直接點擊四大實體互動設施（骰子棋盤桌／烹飪灶台／營地編隊案／床鋪與帳篷）
 if(camp&&quarterData?.clickTargets?.length){
  const stHits=raycaster.intersectObjects(quarterData.clickTargets,false)
  if(stHits.length){
   const ud=stHits[0].object.userData
   if(ud&&ud.campStation){
    clearFocus()
    onManualMove?.()
    const matchedSite=sites.find(s=>s.campStation===ud.campStation&&Math.hypot(s.x-(ud.gx-16),s.z-(ud.gy-10))<2.5)||sites.find(s=>s.campStation===ud.campStation)||{x:ud.gx-16,z:ud.gy-10,campStation:ud.campStation,interactable:true,name:ud.campStation}
    const dist=Math.hypot(hero.position.x-ud.x,hero.position.z-ud.z)
    if(dist<=2.25){clearClickMove();act(matchedSite);return}
    buildClickRoute(ud.x,ud.z,matchedSite)
    return
   }
  }
 }

 // 3. 點擊 3D 地面尋路
 const pt=pickGround(raycaster.ray)
 if(!pt)return
 clearFocus()
 onManualMove?.()
 buildClickRoute(pt.x,pt.z,null)
}
r.domElement.addEventListener('pointerdown',onPointerDown)
r.domElement.addEventListener('pointerup',onPointerUp)
r.domElement.style.cursor='pointer'
// A previous save or doorway exit may land on a solid edge (including after async Rapier init).
function unstickHeroPos(){
 if(!root.isConnected||free(hero.position.x,hero.position.z))return
 escape:for(let ring=1;ring<=48;ring++)for(let j=0;j<16;j++){
  const x=px-16+Math.cos(j*Math.PI/8)*ring*.14,z=py-10+Math.sin(j*Math.PI/8)*ring*.14
  if(!free(x,z))continue
  const nx=Math.round(x)+16,ny=Math.round(z)+10
  if((px!==nx||py!==ny)&&!step(nx,ny))continue
  px=nx;py=ny;hero.position.set(x,ankle+terrace(z,x),z);break escape
 }
}
unstickHeroPos()
physics?.ready?.then?.(()=>unstickHeroPos())
// 初始化 3D 跟隨隊友（須在 free 函數就緒後呼叫）
rebuildFollowers(followers)

let cameraFloor=terrace(hero.position.z,hero.position.x),stride=0
let lastAr=-1,lastFov=-1
let lastOverlayStructSig=''
const overlayPosPool=[]
const overlayPosOut=[]
const projVec=new T.Vector3()
const boardProjPool=roofs.map(o=>({board:o.board||null,sx:0,sy:0,x:0,y:0,size:0,visible:false}))
const visibleBoardsPool=[]
const keptBoardsPool=[]
const compareBoardSizeDesc=(a,b)=>b.size-a.size
function emitOverlays(viewW=0,viewH=0){
 if(!onOverlayFrame&&!onOverlayPositions)return
 const w=viewW||root.clientWidth,hPx=viewH||root.clientHeight
 if(!w||!hPx)return
 const hx=hero.position.x,hz=hero.position.z
 const lockedId=getLockedNpcId?.()
 const focusNpcId=focusTarget?.npcId||null
 const ovOverlay=overviewT>0.45
 let structSig=''
 let posCount=0
 const needStructItems=[]
 const pushPos=(id,x,y,zIndex,dist,hasComm,commX,commY)=>{
  let rec=overlayPosPool[posCount]
  if(!rec){rec={id:'',x:0,y:0,zIndex:10,dist:0,hasComm:false,commX:0,commY:0};overlayPosPool[posCount]=rec}
  rec.id=id;rec.x=x;rec.y=y;rec.zIndex=zIndex;rec.dist=dist;rec.hasComm=hasComm;rec.commX=commX;rec.commY=commY
  overlayPosOut[posCount]=rec
  posCount++
 }
 // 投影可見且在鏡頭附近的 NPC（名牌、生活台詞氣泡、任務星標、敵對標記）
 for(const a of agents.values()){
  const m=actors.get(a.id)
  if(!m)continue
  const p=m.userData
  const dist=Math.hypot(p.x-hx,p.z-hz)
  const hasCommBubble=p.commissionBadge==='offer'||p.commissionBadge==='ready'
  const focused=a.id===lockedId||a.id===focusNpcId
  const important=p.hasQuest||hasCommBubble||p.hostile||focused||!!a.bubble
  if(!ovOverlay&&dist>(camp?15.5:7.2)&&!important)continue
  if(ovOverlay&&!important)continue
  // 簡易建築前向遮擋過濾：若 NPC 躲在鏡頭前方的實心建築後方（且該建築未淡出、NPC 亦非聚焦對象），不顯示穿牆名牌
  if(!ovOverlay&&!inside&&!focused){
   let occluded=false
   for(let ri=0;ri<roofs.length;ri++){
    const o=roofs[ri]
    if(o.fade>0.25)continue
    const halfW=(o.w||3)*0.48
    if(Math.abs(p.x-o.x)<halfW&&o.z>p.z+0.35&&o.z<cam.position.z-0.5){
     occluded=true;break
    }
   }
   if(occluded)continue
  }
  projVec.set(m.position.x,m.position.y+figure*.56,m.position.z)
  projVec.project(cam)
  if(projVec.z<-1||projVec.z>1)continue
  const sx=(projVec.x*.5+.5)*w
  let sy=(-projVec.y*.5+.5)*hPx
  if(sx<-90||sx>w+90||sy<-40||sy>hPx+40)continue
  if(world&&!moon&&!inside&&!hasCommBubble){
   for(let bi=0;bi<keptBoardsPool.length;bi++){
    const kb=keptBoardsPool[bi]
    if(Math.abs(kb.sx-sx)<76&&Math.abs(kb.sy-sy)<23){sy-=34;break}
   }
  }
  let commX=sx+28,commY=sy+16
  if(hasCommBubble){
   projVec.set(m.position.x+0.44,m.position.y+figure*.26,m.position.z)
   projVec.project(cam)
   if(projVec.z>=-1&&projVec.z<=1){
    commX=(projVec.x*.5+.5)*w
    commY=(-projVec.y*.5+.5)*hPx
   }
  }
  const zIndex=Math.max(1,Math.round(500-dist*10)+(a.bubble?60:0)+(hasCommBubble?45:0)+(a.id===focusNpcId?100:0))
  const bubbleStr=a.bubble||''
  structSig+=`n:${a.id}:${p.name||''}:${bubbleStr}:${p.hasQuest?1:0}:${p.commissionBadge||''}:${p.stationed?1:0}:${p.hostile?1:0}:${focused?1:0}|`
  pushPos(a.id,sx,sy,zIndex,dist,hasCommBubble,commX,commY)
  if(onOverlayFrame){
   needStructItems.push({
    kind:'npc',
    id:a.id,
    name:p.name||'',
    bubble:bubbleStr,
    hasQuest:!!p.hasQuest,
    commissionBadge:p.commissionBadge||null,
    commX,
    commY,
    stationed:!!p.stationed,
    hostile:!!p.hostile,
    focused,
    x:sx,
    y:sy,
    zIndex,
    dist,
   })
  }
 }
 // 舌戰舞台左側主角的即時發言氣泡投影
 if(debateStage&&debateStage.playerBubble&&debatePlayerBubbleTimer>0){
  projVec.set(hero.position.x,hero.position.y+figure*.62,hero.position.z)
  projVec.project(cam)
  if(projVec.z>=-1&&projVec.z<=1){
   const sx=(projVec.x*.5+.5)*w
   const sy=(-projVec.y*.5+.5)*hPx
   structSig+=`d:${debateStage.playerBubble}|`
   pushPos('__debate_hero__',sx,sy,920,0,false,sx,sy)
   if(onOverlayFrame){
    needStructItems.push({
     kind:'npc',
     id:'__debate_hero__',
     name:'',
     bubble:debateStage.playerBubble,
     hasQuest:false,
     commissionBadge:null,
     commX:sx,
     commY:sy,
     stationed:false,
     hostile:false,
     focused:true,
     x:sx,
     y:sy,
     zIndex:920,
     dist:0,
    })
   }
  }
 }
 // 投影 3D 活體委託怪物名牌
 for(const [id,sp] of monsterActors){
  const md=sp.userData
  const mon=monsters.get(id)
  if(!md||!mon)continue
  projVec.set(sp.position.x,sp.position.y+(mon.tier==='elite'?.98:.78),sp.position.z)
  projVec.project(cam)
  if(projVec.z<-1||projVec.z>1)continue
  const sx=(projVec.x*.5+.5)*w
  const sy=(-projVec.y*.5+.5)*hPx
  if(sx<-90||sx>w+90||sy<-40||sy>hPx+40)continue
  const mdDist=Math.hypot(sp.position.x-hx,sp.position.z-hz)
  const zIndex=Math.max(1,Math.round(520-mdDist*10))
  structSig+=`m:${id}:${md.name||'魔物'}:${md.count||1}:${md.tier||'normal'}:${md.questTarget?1:0}:${md.cellX},${md.cellY}|`
  pushPos(id,sx,sy,zIndex,mdDist,false,0,0)
  if(onOverlayFrame){
   needStructItems.push({
    kind:'monster',
    id,
    name:md.name||'魔物',
    count:md.count||1,
    tier:md.tier||'normal',
    questTarget:!!md.questTarget,
    cellX:md.cellX,
    cellY:md.cellY,
    x:sx,
    y:sy,
    zIndex,
    dist:mdDist,
   })
  }
 }
 overlayPosOut.length=posCount
 // 結構／文案／可見清單變化時才通知 Vue 更新 VNode；位置每幀 60fps 直接寫入 DOM transform
 if(onOverlayFrame&&(!onOverlayPositions||structSig!==lastOverlayStructSig)){
  lastOverlayStructSig=structSig
  onOverlayFrame(needStructItems)
 }
 if(onOverlayPositions){
  onOverlayPositions(overlayPosOut)
 }
}

function updateFollowers(dt,heroMoved){
 if(!followerEntries.length)return
 const hx=hero.position.x,hz=hero.position.z
 if(heroMoved){
  recordLeaderTrail(partyTrail,hx+16.5,hz+10.5,dir)
 }
 const fallbackSample={x:hx+16.5,y:hz+10.5,dir}
 for(let i=0;i<followerEntries.length;i++){
  const f=followerEntries[i]
  const target=sampleTrailAtDistance(partyTrail,(i+1)*LOCAL_FOLLOWER_SPACING,fallbackSample)
  const tx=target.x-16.5,tz=target.y-10.5
  const dx=tx-f.x,dz=tz-f.z,d=Math.hypot(dx,dz)
  if(d>0.015){
   const stepLen=Math.min(d,Math.max(6.2,d*8.2)*dt)
   f.x+=(dx/d)*stepLen
   f.z+=(dz/d)*stepLen
   f.dir=dirFromDelta(dx,dz,f.dir)
   f.walking=true
   f.stride+=dt*3.15
  }else{
   f.x=tx;f.z=tz
   f.dir=target.dir||f.dir
   f.walking=false
  }
  const fPose=f.walking?Math.floor(f.stride*12)%12:0
  const fRise=f.walking?[0,.024,.056,.072,.056,.02,-.006,.016,.052,.068,.044,.012][fPose]:0
  f.mesh.material.rotation=T.MathUtils.damp(f.mesh.material.rotation,f.walking?(f.dir==='right'?-.048:f.dir==='left'?.048:0)+.022*Math.sin(f.stride*6.28):0,16,dt)
  f.mesh.scale.set(figure*.96-fRise*.26,figure*.96+fRise*.28,1)
  f.mesh.position.set(f.x,ankle+terrace(f.z,f.x)+fRise+(!inside&&!city&&!camp&&Math.abs(f.z)<1.55?.11:0),f.z)
  if(f.mesh._gx!==f.x||f.mesh._gz!==f.z||f.mesh._gm!==ambientPhase)ground(f.mesh)
  const nextPose=(f.walking&&fPose>=2&&fPose<=8?'walk_':'idle_')+f.dir
  if(f.lastPose!==nextPose){f.lastPose=nextPose;f.mesh.material.map=tex(f.sprite,nextPose)}
 }
}

function tick(t){
 if(suspended||closed){frame=0;return}
 const rawDt=Math.min(1,Math.max(0,(t-last)/1000))
 let dt=Math.min(.05,rawDt);last=t
 const viewW=root.clientWidth,viewH=root.clientHeight
 if(!viewW||!viewH){frame=requestAnimationFrame(tick);return}
 const paused=Boolean(isPaused?.())
 const canControl=enabled()&&!paused
 if(!canControl){
  if(!paused){blur();clearClickMove()}
  else{keys={};extMove.x=0;extMove.z=0}
 }
 let kx=+(keys.KeyD||keys.ArrowRight||0)-(keys.KeyA||keys.ArrowLeft||0),kz=+(keys.KeyS||keys.ArrowDown||0)-(keys.KeyW||keys.ArrowUp||0)
 let x=kx||kz?kx:extMove.x,z=kx||kz?kz:extMove.z,l=Math.hypot(x,z),h=hero.position
 let moving=false,didCrossCell=false
 if(canControl&&!free(h.x,h.z)){
  const snap=nearestWalkablePoint(area,{x:h.x+16.5,y:h.z+10.5},.22)
  if(snap&&free(snap.x-16.5,snap.y-10.5)){h.x=snap.x-16.5;h.z=snap.y-10.5}
  else if(free(px-16,py-10)){h.x=px-16;h.z=py-10}
 }
 function slide(u,w){
  const wasStuck=!free(h.x,h.z)
  if(!wasStuck){
   if(!free(u,w)||physics?.sweep?.(h.x,h.z,u,w))return false
  }else{
   const tx=Math.round(u)+16,ty=Math.round(w)+10
   if(tx<0||tx>=area.width||ty<0||ty>=area.height||!walkable(area.cells[ty*area.width+tx]))return false
  }
  const nx=Math.round(u)+16,ny=Math.round(w)+10
  if(nx!==px||ny!==py){
   if(!step(nx,ny))return false
   didCrossCell=true
  }
  h.x=u;h.z=w;px=nx;py=ny
  return true
 }
 if(debateStage&&debateStage.leftPos&&!paused){
  // 2.5D 實景舌戰：主角平滑走向舞台整體左側，到達後穩穩面向右方對手
  const dx=debateStage.leftPos.x-h.x,dz=debateStage.leftPos.z-h.z,dist=Math.hypot(dx,dz)
  if(dist>0.06){
   const stepDist=Math.min(dist,4.5*dt)
   h.x+=(dx/dist)*stepDist
   h.z+=(dz/dist)*stepDist
   dir=Math.abs(dx)>=Math.abs(dz)?(dx>0?'right':'left'):(dz>0?'down':'up')
   moving=true
  }else{
   h.x=debateStage.leftPos.x
   h.z=debateStage.leftPos.z
   dir='right'
   moving=false
  }
  if(debatePlayerBubbleTimer>0)debatePlayerBubbleTimer=Math.max(0,debatePlayerBubbleTimer-dt)
 }else if(l>0.04&&canControl){
  clearClickMove(true)
  clearFocus()
  onManualMove?.()
  const spd=kx||kz?1:Math.min(1,l)
  const v=dt*5.85*spd/l
  dir=Math.abs(x)>=Math.abs(z)?(x>0?'right':'left'):(z>0?'down':'up')
  const ox=h.x,oz=h.z
  if(Math.abs(x)>1e-4)slide(h.x+x*v,h.z)
  if(Math.abs(z)>1e-4)slide(h.x,h.z+z*v)
  moving=Math.hypot(h.x-ox,h.z-oz)>1e-4||spd>0.12
 }else if(clickPath.length&&canControl){
  // 若正在追蹤會移動的 NPC，即時更新目標位置
  if(pendingNpcId){
   const ag=agents.get(pendingNpcId)
   if(ag&&pendingAct){pendingAct.x=ag.fx-16.5;pendingAct.z=ag.fy-10.5}
  }
  // 若正在追蹤活體委託怪，靠近即開戰
  if(pendingMonsterId){
   const mon=monsters.get(pendingMonsterId)
   if(!mon){
    clearClickMove()
   }else{
    const mdx=mon.fx-16.5-h.x,mdz=mon.fy-10.5-h.z
    if(Math.hypot(mdx,mdz)<=1.25){
     const cx=mon.cellX,cy=mon.cellY
     clearClickMove()
     onEngageMonster?.(cx,cy)
    }
   }
  }
  if(clickPath.length){
   const wp=clickPath[0]
   const dx=wp.x-h.x,dz=wp.z-h.z,dist=Math.hypot(dx,dz)
   const arriveRadius=pendingAct?.campStation?1.95:1.38
   if(pendingAct&&Math.hypot(pendingAct.x-h.x,pendingAct.z-h.z)<=arriveRadius){
    const toRun=pendingAct,cb=onArriveCallback
    clearClickMove()
    act(toRun)
    cb?.(true)
   }else if(dist<=.04){
    clickPath.shift()
    stuckTime=0
    if(!clickPath.length){
     const toRun=pendingAct,cb=onArriveCallback,mId=pendingMonsterId
     clearClickMove()
     if(mId){
      const mon=monsters.get(mId)
      if(mon&&Math.hypot(mon.fx-16.5-h.x,mon.fy-10.5-h.z)<=1.85)onEngageMonster?.(mon.cellX,mon.cellY)
     }else if(toRun){
      if(Math.hypot(toRun.x-h.x,toRun.z-h.z)<=(toRun.campStation?2.45:1.85))act(toRun)
     }
     cb?.(true)
    }
   }else{
    const stepDist=Math.min(dist,dt*5.85)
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
     if(stuckTime>.32){
      clearClickMove(true)
     }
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
 const rise=moving?[0,.025,.061,.078,.061,.022,-.008,.018,.058,.075,.048,.013][pose]:0
 hero.material.rotation=T.MathUtils.damp(hero.material.rotation,moving?(dir==='right'?-.054:dir==='left'?.054:0)+.025*Math.sin(stride*6.28):0,17,dt)
 hero.scale.set(figure-rise*.29,figure+rise*.3,1)
 h.y=ankle+terrace(h.z,h.x)+rise+(!inside&&!city&&!camp&&Math.abs(h.z)<1.55?.11:0)

 const targetAmbient=(camp||night())?1:0
 ambientPhase=T.MathUtils.damp(ambientPhase,targetAmbient,4,dt)
 if(Math.abs(ambientPhase-targetAmbient)<0.0005)ambientPhase=targetAmbient
 if(hero._gx!==h.x||hero._gz!==h.z||hero._gm!==ambientPhase)ground(hero)
 const nextHeroPose=(moving&&pose>=2&&pose<=8?'walk_':'idle_')+dir
 if(heroLastPose!==nextHeroPose||heroLastSprite!==leaderSprite){
  heroLastPose=nextHeroPose;heroLastSprite=leaderSprite
  hero.material.map=tex(leaderSprite,nextHeroPose)
 }

 const lockedIdNow=getLockedNpcId?.()||null
 if(!paused){
  updateFollowers(dt,moving)
  // 2.5D 舌戰時禁止玩家手動走動，但世界時鐘與周邊 NPC 生態必須照常流動，路人才會陸續經過並聚過來圍觀！
  const worldLive=enabled()||!!debateStage
  if(canControl||debateStage)onClockTick?.(rawDt,moving,didCrossCell)
  if(worldLive){
   const clockKey=getClockKey?.()||''
   if(clockKey&&clockKey!==lastAuthSyncClockKey){
    lastAuthSyncClockKey=clockKey
    syncAuthoritativeNpcPositions(false,t,false)
   }else if(pendingAuthRepath){
    syncAuthoritativeNpcPositions(false,t,true)
   }
   stepAuthGoalWalks(dt,t)
   movingClockIds.clear()
   for(const id of authGoals.keys())movingClockIds.add(id)
   const lockedId=lockedIdNow
   if(lockedId&&(!debateStage||debateStage.npcId!==lockedId)){
    const locked=agents.get(lockedId)
    if(locked){
     movingClockIds.add(lockedId)
     locked.walking=false
     locked.path=[]
     locked.dir=dirFromVector(h.x+16.5-locked.fx,h.z+10.5-locked.fy,locked.dir)
    }
   }
   if(debateStage&&debateStage.npcId){
    const centerX=(debateStage.centerX??h.x)+16.5
    const centerY=(debateStage.centerZ??h.z)+10.5
    const specIds=tickDebateSpectators(area,agents,dt,{x:h.x+16.5,y:h.z+10.5},{
     opponentId:debateStage.npcId,
     centerX,
     centerY,
     opponentTargetX:debateStage.rightPos?debateStage.rightPos.x+16.5:undefined,
     opponentTargetY:debateStage.rightPos?debateStage.rightPos.z+10.5:undefined,
     enemyBubble:debateStage.enemyBubble,
     enemyBubbleSeq:debateStage.enemyBubbleSeq,
    },movingClockIds,debateBubbleSeqRef)
    if(onDebateSpectators&&(t-lastSpectatorEmitMs>450)){
     const names=specIds.map(id=>actors.get(id)?.userData?.name).filter(Boolean)
     const sig=names.join('|')
     if(sig!==lastSpectatorSig){
      lastSpectatorSig=sig
      lastSpectatorEmitMs=t
      onDebateSpectators(names)
     }
    }
   }
   tickWorldEcosystem(area,agents,monsters,dt,{x:h.x+16.5,y:h.z+10.5},moving,movingClockIds,lockedId)
  }
 }
 for(const a of agents.values()){
  const m=actors.get(a.id)
  if(!m)continue
  const p=m.userData
  const prevWx=p.x,prevWz=p.z
  // 與主角過近時採用平滑側向禮讓（不與步行 NPC 反向推搡造成高頻抖動）
  if(!paused&&!debateStage&&!a.anchored&&a.id!==lockedIdNow){
   const odx=a.fx-16.5-h.x,odz=a.fy-10.5-h.z,od=Math.hypot(odx,odz)
   if(od<0.48){
    const ang=od>0.03?Math.atan2(odz,odx):(a.id.charCodeAt(0)%8)*Math.PI/4
    const rx=Math.cos(ang),rz=Math.sin(ang)
    if(a.walking){
     const side=(a.id.charCodeAt(0)&1)?1:-1
     const tx=-rz*side,tz=rx*side
     const step=Math.min(0.52-od,dt*0.95)
     const cx1=a.fx+(tx*0.78+rx*0.22)*step,cy1=a.fy+(tz*0.78+rz*0.22)*step
     if(isPointWalkable(area,cx1,cy1,.18)){a.fx=cx1;a.fy=cy1}
     else{
      const cx2=a.fx+(-tx*0.78+rx*0.22)*step,cy2=a.fy+(-tz*0.78+rz*0.22)*step
      if(isPointWalkable(area,cx2,cy2,.18)){a.fx=cx2;a.fy=cy2}
     }
    }else{
     const push=Math.min(0.5-od,dt*1.05)
     const nx=a.fx+rx*push,ny=a.fy+rz*push
     if(isPointWalkable(area,nx,ny,.18)){a.fx=nx;a.fy=ny}
    }
   }
  }
  p.x=a.fx-16.5;p.z=a.fy-10.5
  const frameMove=Math.hypot(p.x-prevWx,p.z-prevWz)
  const instVel=dt>1e-4?frameMove/dt:0
  p.velSpeed=T.MathUtils.damp(p.velSpeed||0,a.walking?instVel:0,10,dt)
  let ph=npcWalkPhases.get(a.id)||0
  if(!paused&&a.walking){
   const gaitSpeed=Math.max(0.32,Math.min(4.8,p.velSpeed>0.08?p.velSpeed:(authGoals.get(a.id)?.curSpeed??a.speed??0.8)))
   ph+=dt*Math.min(16,4.2+gaitSpeed*3.8)
   npcWalkPhases.set(a.id,ph)
  }
  const nRise=a.walking&&!paused?Math.abs(Math.sin(ph))*.042:0
  const breath=!paused&&!a.walking?Math.sin(t*.0032+ph)*.018:0
  const dirLean=a.dir==='right'?-.024:a.dir==='left'?.024:0
  const targetRot=a.walking&&!paused?dirLean+Math.sin(ph)*.048:0
  m.material.rotation=T.MathUtils.damp(m.material.rotation,targetRot,14,dt)
  if(!a.walking&&Math.abs(m.material.rotation)<0.0005)m.material.rotation=0
  m.scale.set(figure*(1-breath*.45)-nRise*.24,figure*(1+breath)+nRise*.24,1)
  m.position.set(p.x,ankle+terrace(p.z,p.x)+nRise+breath*ankle+(!inside&&!city&&!camp&&Math.abs(p.z)<1.55?.11:0),p.z)
  if(m._gx!==p.x||m._gz!==p.z||m._gm!==ambientPhase)ground(m)
  if(m.gem){
   const gemBob=paused?0:Math.sin(t*.0045+ph)*.055
   m.gem.position.set(p.x,m.position.y+1.24+gemBob,p.z)
  }
  let pose=(a.walking&&Math.abs(Math.sin(ph))>0.35?'walk_':'idle_')+a.dir
  // 僅在偶發觸發工作待機演出（a.state === 'work' 且 workAnimTimer > 0）時短暫播放 work_1/work_2，其餘時間正常平靜站立
  if(!a.walking&&a.state==='work'&&a.workAnimTimer>0&&hasCharExtraPose(p.sprite,'work_1')){
   pose=a.workAnimFrame===1&&hasCharExtraPose(p.sprite,'work_2')?'work_2':'work_1'
  }
  if(p.lastPose!==pose||p.lastSprite!==p.sprite){
   p.lastPose=pose;p.lastSprite=p.sprite
   m.material.map=tex(p.sprite,pose)
  }
 }
 // 同步 3D 活體怪物與玩家主動碰撞開戰
 let engagedMonster=false
 for(const [id,mon] of monsters){
  const sp=monsterActors.get(id)
  if(!sp)continue
  const wx=mon.fx-16.5,wz=mon.fy-10.5
  const sz=mon.tier==='elite'?1.78:1.42
  const phase=mon.cellX*1.7+mon.cellY*.83
  const bob=paused?0:Math.sin(t*.005+phase)*.045
  const u=sp.userData
  const monMoving=!paused&&(mon.state==='walk'||mon.state==='chase')&&Math.sin(t*.016+phase)>0
  const fbUrl=u.fallbackUrl||''
  const monPoseKey=`${mon.leadEnemyId||''}:${mon.state==='fight'?(mon.facingLeft?'fl':'fr'):`${monMoving?'w':'i'}_${mon.dir||'down'}`}:${fbUrl}`
  if(u.lastMonsterPoseKey!==monPoseKey){
   u.lastMonsterPoseKey=monPoseKey
   const pose=monsterTex(mon,fbUrl||undefined,monMoving)
   if(pose)sp.material.map=pose
  }
  if(wild)sp.center.y=.36
  sp.position.set(wx,sz*.46+terrace(wz,wx)+bob,wz)
  sp.foot.position.set(wx,terrace(wz,wx)+.02,wz)
  u.x=wx;u.z=wz
  if(!paused&&canControl&&moving&&!engagedMonster&&Math.hypot(h.x-wx,h.z-wz)<=0.68){
   engagedMonster=true
   clearClickMove()
   onEngageMonster?.(mon.cellX,mon.cellY)
  }
 }

 let closest=1.45,hit
 let gateBest=2.65,gateHit
 // 讓 NPC（尤其是駐守掌櫃／攤主）優先於同格建築觸發；城門與出口以門口範圍（<=2.65 格）即可按 E 進出城與旅行（零陣列分配）
 const testTarget=s=>{
  const rawDs=Math.hypot(h.x-s.x,h.z-s.z)
  const ds=rawDs-(moon&&!s.id&&['smithy','shop'].includes(s.kind)&&rawDs<1.16?1.42:s.id&&s.stationed?.24:s.id&&(s.id.includes('_stall_')||s.id.includes('_arcade_'))?.18:s.campStation?.46:s.kind==='link'?.16:0)
  const ix=Math.round(s.x)+16,iy=Math.round(s.z)+10
  const inBounds=ix>=0&&ix<area.width&&iy>=0&&iy<area.height
  const canUse=s.id||s.interactable||s.campStation||s.kind==='board'||(inBounds&&walkable(area.cells[iy*area.width+ix]))
  if(!canUse)return
  if(ds<closest){closest=ds;hit=s}
  if((s.kind==='gate'||s.kind==='exit')&&rawDs<gateBest){gateBest=rawDs;gateHit=s}
 }
 for(const a of actors.values())testTarget(a.userData)
 for(let i=0;i<sites.length;i++)testTarget(sites[i])
 // 若未貼身鎖定 NPC／近距設施，只要處於城門或出口門口範圍內就自動亮起 E 出城／旅行提示
 if(!hit&&gateHit)hit=gateHit
 if(hit!==near){near=hit;focus(hit)}
 // 順滑指數阻尼更新縮放距離與全景弧線進度
 zoom=T.MathUtils.damp(zoom,targetZoom,8.5,dt)
 if(Math.abs(zoom-targetZoom)<0.002)zoom=targetZoom
 overviewT=T.MathUtils.damp(overviewT,targetOverviewT,6.0,dt)
 if(Math.abs(overviewT-targetOverviewT)<0.0005)overviewT=targetOverviewT

 // 玩家頭頂炫彩寶石：預設街景低視角隱藏，隨鏡頭往上拉高／進入俯瞰全景平滑顯現並適度放大，確保半高俯視與全景都能一眼鎖定玩家位置
 const heroGemLift=Math.max(
  T.MathUtils.smoothstep(overviewT,0.01,0.16),
  T.MathUtils.smoothstep(zoom,ZOOM_DEFAULT+1.2,ZOOM_STREET_MAX)*0.95,
 )
 if(heroGemLift>0.01){
  const gemBob=paused?0:Math.sin(t*.0048)*.09
  const gemPulse=paused?1:1+Math.sin(t*.0062)*.055
  const gemScale=T.MathUtils.lerp(0.62,1.32,T.MathUtils.smoothstep(overviewT,0,1))*gemPulse
  const gemHeight=T.MathUtils.lerp(1.55,2.25,overviewT)
  heroGem.visible=true
  heroGemMat.opacity=Math.min(1,heroGemLift)
  heroGem.scale.set(gemScale,gemScale*1.47,1)
  heroGem.position.set(h.x,h.y+gemHeight+gemBob,h.z)
 }else{
  heroGem.visible=false
  heroGemMat.opacity=0
 }

 let ar=viewW/Math.max(viewH,1)||1
 const portraitFov=ar<0.9?Math.min(54,38+(0.9-ar)*30):38
 const riverStreet=world||bank||area.key==='rivervale/upper'||manorOut
 const alley=area.key==='rhineburg/lower'
 const basilicaView=moon&&area.key.endsWith("/palace")?1:rhine?(alley?.43:.72):dawn?.73*(1-T.MathUtils.smoothstep(Math.abs(h.x+.5),3,9)):area.key==='soriel/sanctum'?(1-T.MathUtils.smoothstep(Math.abs(h.x-1),4,10))*(1-.24*T.MathUtils.smoothstep(h.z,-2,6)):area.key==='soriel/pilgrim'?.57:0

 // 1) 街景鏡頭起點 (streetPos -> streetLook)
 let tx=h.x,tz=h.z
 let debateOppPos=null
 if(debateStage&&debateStage.npcId){
  const ag=agents.get(debateStage.npcId)
  if(ag)debateOppPos={x:ag.fx-16.5,z:ag.fy-10.5}
  tx=debateStage.centerX??(debateOppPos?(h.x+debateOppPos.x)*0.5:h.x)
  tz=(debateStage.centerZ??(debateOppPos?(h.z+debateOppPos.z)*0.5:h.z))+0.65
 }else if(focusTarget){
  if(focusTarget.npcId){
   const ag=agents.get(focusTarget.npcId)
   if(ag){tx=ag.fx-16.5;tz=ag.fy-10.5}
   else focusTarget=null
  }else if(Number.isFinite(focusTarget.x)&&Number.isFinite(focusTarget.z)){
   tx=focusTarget.x;tz=focusTarget.z
  }
 }
 const smoothFocus=!!(debateStage||focusTarget)
 focusX=smoothFocus?T.MathUtils.damp(focusX,tx,debateStage?5.8:8,dt):h.x
 focusZ=smoothFocus?T.MathUtils.damp(focusZ,tz,debateStage?5.8:8,dt):h.z
 cameraFloor=T.MathUtils.damp(cameraFloor,terrace(focusZ,focusX),16,dt)
 // As the landmark comes into view, leave headroom without changing pitch or player controls.
 const vista=wild&&quarterData.site
 const sight=(!smoothFocus&&vista)?(1-T.MathUtils.smoothstep(Math.abs(focusX-vista.x),2.6,6))*(1-T.MathUtils.smoothstep(focusZ-vista.z,4.8,8.4)):0
 const liftView=sight*Math.min(1.52,zoom*.16)
 const streetPosY=wild?cameraFloor+zoom+.53+liftView:cameraFloor+zoom*(moonCourt?.288:camp?(campOutdoor?.45:.43):inside?.4:alley?.49:soriel?.395:.352)
 const streetPosX=focusX,streetPosZ=focusZ+zoom-liftView
 const streetLookX=focusX
 const streetLookY=wild?cameraFloor+.53+liftView:streetPosY-zoom*(moonCourt?.058:camp?.235:riverStreet?.224:rhine?(alley?.239:.129):palace?.129:inside?.202:soriel?.13-.102*basilicaView:.146)
 const streetLookZ=focusZ-liftView

 // 2) 完整全景鏡頭終點 (ovPos -> ovLook)
 let ovPosX,ovPosY,ovPosZ,ovLookX,ovLookY,ovLookZ
 if(camp||elvenHall||manorIn){
  const x0=area.width/2-16.5,z0=area.height/2-10.5
  const altitude=Math.max(area.height*(manorIn?1.38:1.46),area.width*(manorIn?1.12:1.16)/ar)
  ovPosX=x0;ovPosY=altitude;ovPosZ=z0+area.height*.52
  ovLookX=x0;ovLookY=.15;ovLookZ=z0
 }else if(inside){
  const size=Math.max(furnishScale(),area.width/(9*ar))*(palace?Math.max(1.55,1.7/ar):1)
  ovPosX=cxRoom;ovPosY=10*size;ovPosZ=8*size-10+area.height/2
  ovLookX=cxRoom;ovLookY=0;ovLookZ=area.height/2-10
 }else if(city||manorOut){
  const x0=area.width/2-16.5,z0=area.height/2-10.5-(soriel?1.6:0)
  const altitude=Math.max(area.height*(wild?1.89:soriel?2.14:manorOut?1.45:1.59),area.width*(soriel?1.91:manorOut?1.35:1.62)/ar)
  ovPosX=x0;ovPosY=altitude;ovPosZ=z0+area.height*(wild?.85:soriel?1.14:.44)
  ovLookX=x0;ovLookY=soriel?2:0;ovLookZ=z0
 }else{
  ovPosX=8;ovPosY=Math.max(66,87/ar);ovPosZ=27
  ovLookX=8;ovLookY=0;ovLookZ=8
 }

 // 3) 球面弧線軌道運鏡（對數均勻拉遠半徑 + 正弦仰角圓弧拉升，起止 100% 精準對齊街景與整城全景）
 const arcU=overviewT*overviewT*(3-2*overviewT)
 const streetFov=portraitFov+16*basilicaView
 const ovFov=Math.max(39,portraitFov-2)
 const nextFov=T.MathUtils.lerp(streetFov,ovFov,arcU)
 if(ar!==lastAr||Math.abs(nextFov-lastFov)>1e-5){
  lastAr=ar;lastFov=nextFov
  cam.aspect=ar
  cam.fov=nextFov
  cam.updateProjectionMatrix()
 }

 if(overviewT<=0.0005){
  cam.position.set(streetPosX,streetPosY,streetPosZ)
  cam.lookAt(streetLookX,streetLookY,streetLookZ)
 }else if(overviewT>=0.9995){
  cam.position.set(ovPosX,ovPosY,ovPosZ)
  cam.lookAt(ovLookX,ovLookY,ovLookZ)
 }else{
  const uLook=T.MathUtils.smoothstep(overviewT,0.1,0.96)
  const lx=T.MathUtils.lerp(streetLookX,ovLookX,uLook)
  const ly=T.MathUtils.lerp(streetLookY,ovLookY,uLook)
  const lz=T.MathUtils.lerp(streetLookZ,ovLookZ,uLook)
  const dy0=streetPosY-streetLookY,dz0=streetPosZ-streetLookZ
  const dy1=ovPosY-ovLookY,dz1=ovPosZ-ovLookZ
  const r0=Math.max(0.1,Math.hypot(dy0,dz0))
  const r1=Math.max(0.1,Math.hypot(dy1,dz1))
  const pitch0=Math.atan2(dy0,dz0)
  const pitch1=Math.atan2(dy1,dz1)
  // 幾何對數均速縮放半徑 + 正弦圓弧抬升仰角（先優雅沿圓弧昂首拉起，再平穩落定俯瞰全景）
  const rArc=r0*Math.pow(r1/r0,arcU)
  const pitchArc=T.MathUtils.lerp(pitch0,pitch1,Math.sin(arcU*Math.PI*0.5))
  const cx=T.MathUtils.lerp(streetPosX,ovPosX,uLook)
  const cy=ly+rArc*Math.sin(pitchArc)
  const cz=lz+rArc*Math.cos(pitchArc)
  cam.position.set(cx,cy,cz)
  cam.lookAt(lx,ly,lz)
 }
 cam.clearViewOffset()
 const fadeAnchorX=debateStage||focusTarget?focusX:h.x,fadeAnchorZ=debateStage||focusTarget?focusZ:h.z
 const roofFadeScale=1-T.MathUtils.smoothstep(overviewT,0.06,0.42)
 for(const o of roofs){
  let dz=(dawn||rhine?o.f:o.z)-fadeAnchorZ
  let minAbsDx=Math.abs(fadeAnchorX-o.x)
  if(debateStage){
   // 舌戰實景特寫：同時檢測主角、對手與焦點，任何遮擋雙方的屋簷／牌坊都加強虛化透明
   const oppX=debateOppPos?debateOppPos.x:h.x
   const oppZ=debateOppPos?debateOppPos.z:h.z
   minAbsDx=Math.min(minAbsDx,Math.abs(h.x-o.x),Math.abs(oppX-o.x))
   dz=Math.max(dz,(dawn||rhine?o.f:o.z)-h.z,(dawn||rhine?o.f:o.z)-oppZ)
  }
  const basePad=riverStreet?2.85:alley?1.82:dawn?1.56:soriel?1.24:city?2.14:1.02
  const overlap=o.w/2+basePad+(debateStage?1.85:0)-minAbsDx
  const dzNear=debateStage?-0.25:((palace||soriel)?.27:1.1)
  const dzFull=debateStage?0.45:((palace||soriel)?.81:1.65)
  const target=roofFadeScale*T.MathUtils.smoothstep(overlap,0,.75)*T.MathUtils.smoothstep(dz,dzNear,dzFull)*(1-T.MathUtils.smoothstep(dz,zoom+(debateStage?1.8:.3),zoom+(debateStage?3.6:2)))
  o.fade=soriel&&o.firstFrame!==false?target:T.MathUtils.damp(o.fade,target,12,dt)
  o.firstFrame=false
  if(o.fade<.001&&target===0)o.fade=0
  if(o.fade===0&&o.lastFade===0)continue
  o.lastFade=o.fade
  const mats=o.fadeMats
  const fading=o.fade>0
  const op=1-o.fade*(debateStage?.94:((soriel||palace||riverStreet)?.994:.8))
  for(let mi=0;mi<mats.length;mi++){
   const m=mats[mi]
   if(m.transparent!==fading){m.transparent=fading;m.needsUpdate=true}
   if(m.opacity!==op)m.opacity=op
  }
 }
 const ovVisual=overviewT>0.55
 if(soriel)quarterData.dusk.value=ambientPhase
 quarterData?.tick?.(t*.001,manorOut?{overview:ovVisual,night:ambientPhase}:ovVisual,h,paused?0:dt)
 physics?.tick?.(paused?0:dt,h,ovVisual,ambientPhase)
 light.update(t*.001,paused?0:dt,camp?true:night(),ovVisual?null:h,T.MathUtils.lerp(zoom,Math.max(zoom,22),arcU),getWeather?.()||'clear',wild?arcU:null)
 if(manorOut){
  scene.fog.near=T.MathUtils.lerp(24,78,arcU)
  scene.fog.far=T.MathUtils.lerp(68,148,arcU)
 }else if(manorIn){
  scene.fog.near=T.MathUtils.lerp(22,68,arcU)
  scene.fog.far=T.MathUtils.lerp(56,125,arcU)
 }
 if(camp){
  scene.fog.near=T.MathUtils.lerp(campOutdoor?26:22,74,arcU)
  scene.fog.far=T.MathUtils.lerp(campOutdoor?62:52,135,arcU)
  if(campOutdoor&&scene.background&&scene.background.isColor)scene.background.setHex(0x11172c)
 }
 if(palace){
  scene.fog.near=T.MathUtils.lerp(26,95,arcU)
  scene.fog.far=T.MathUtils.lerp(57,135,arcU)
 }
 if(soriel&&overviewT<=0.002){scene.fog.near=rhine?25:19;scene.fog.far=64}
 if(overviewT>0.002&&!inside){
  scene.fog.near=T.MathUtils.lerp(scene.fog.near,cam.position.y+48,arcU)
  scene.fog.far=T.MathUtils.lerp(scene.fog.far,cam.position.y+95,arcU)
  if(scene.background&&scene.background.isColor)scene.background.lerp(OV_BG_COLOR,arcU)
 }
 if(world&&!moon&&!inside){
  cam.updateMatrixWorld()
  visibleBoardsPool.length=0
  keptBoardsPool.length=0
  const projScaleX=cam.projectionMatrix.elements[0]
  const camPos=cam.position
  for(let ri=0;ri<roofs.length;ri++){
   const rObj=roofs[ri]
   const board=rObj.board
   if(!board)continue
   let entry=boardProjPool[ri]
   if(!entry){entry={board,sx:0,sy:0,x:0,y:0,size:0,visible:false};boardProjPool[ri]=entry}
   entry.board=board
   entry.visible=false
   const pt=projVec.copy(board.position).project(cam)
   const size=board.scale.x*projScaleX/Math.max(.01,camPos.distanceTo(board.position))
   board.visible=false
   if(rObj.fade>.55||pt.z>1||pt.z<-1||Math.abs(pt.x)>1+size||Math.abs(pt.y)>1)continue
   entry.x=pt.x
   entry.y=pt.y
   entry.size=size
   entry.sx=(pt.x*.5+.5)*viewW
   entry.sy=(.5-pt.y*.5)*viewH
   visibleBoardsPool.push(entry)
  }
  visibleBoardsPool.sort(compareBoardSizeDesc)
  const aspectQuarter=.25*cam.aspect
  for(let vi=0;vi<visibleBoardsPool.length;vi++){
   const q=visibleBoardsPool[vi]
   let overlaps=false
   for(let ki=0;ki<keptBoardsPool.length;ki++){
    const a=keptBoardsPool[ki]
    const sumSize=a.size+q.size
    if(Math.abs(a.x-q.x)<sumSize&&Math.abs(a.y-q.y)<aspectQuarter*sumSize){overlaps=true;break}
   }
   if(overlaps)continue
   q.board.visible=true
   q.visible=true
   keptBoardsPool.push(q)
  }
 }
 gateView.update(h,arcU,zoom)
 if(wild){quarterData.update(t*.001);lens.draw(r,scene,cam,zoom*Math.SQRT2,arcU)}else r.render(scene,cam)
 emitOverlays(viewW,viewH)
 frame=requestAnimationFrame(tick)
}
tick(0)

return {
 populate,
 syncMonsters,
 setPartySprites,
 setSuspended(next){
  const v=!!next
  if(v===suspended)return
  suspended=v
  if(suspended){
   blur()
   if(frame){cancelAnimationFrame(frame);frame=0}
  }else if(!closed){
   if(needsResize){
    needsResize=false
    if(root.clientWidth&&root.clientHeight)r.setSize(root.clientWidth,root.clientHeight)
   }
   last=performance.now()
   if(!frame)frame=requestAnimationFrame(tick)
  }
 },
 setSites(nextSites){
  sites=nextSites||[]
  for(const {x,z,active,spent} of pickups){
   active.visible=sites.some(s=>s.x===x&&s.z===z&&(s.kind==='resource'||s.kind==='chest'))
   if(spent)spent.visible=!active.visible
  }
 },
 walkToGrid(gx,gy,onArrive){
  setOverviewMode(false);clearFocus()
  const wx=gx-16,wz=gy-10
  if(Math.hypot(hero.position.x-wx,hero.position.z-wz)<=0.45){
   clearClickMove()
   onArrive?.(true)
   return true
  }
  return buildClickRoute(wx,wz,null,{onArrive})
 },
 walkToNpc(npcId,onArrive){
  setOverviewMode(false);clearFocus()
  const m=actors.get(npcId)
  const ag=agents.get(npcId)
  if(!m||!ag)return false
  const wx=ag.fx-16.5,wz=ag.fy-10.5
  m.userData.x=wx;m.userData.z=wz
  if(Math.hypot(hero.position.x-wx,hero.position.z-wz)<=1.55){
   clearClickMove()
   act(m.userData)
   onArrive?.(true)
   return true
  }
  return buildClickRoute(wx,wz,m.userData,{npcId,onArrive})
 },
 focusCamera(target){
  if(!target){focusTarget=null;return}
  setOverviewMode(false)
  focusX=hero.position.x;focusZ=hero.position.z
  focusTarget=target
  if(target.npcId){
   const ag=agents.get(target.npcId)
   if(ag)showClickMarker(ag.fx-16.5,ag.fy-10.5)
  }else if(Number.isFinite(target.x)&&Number.isFinite(target.z)){
   showClickMarker(target.x,target.z)
  }
 },
 setDebateStage(cfg){
  if(!cfg||!cfg.npcId){
   if(debateStage){
    debateStage=null
    lastSpectatorSig=''
    debateBubbleSeqRef.seq=0
    debatePlayerBubbleTimer=0
    debateLastPlayerBubbleSeq=0
    if(savedZoomBeforeDebate!=null){
     targetZoom=savedZoomBeforeDebate
     savedZoomBeforeDebate=null
    }
   }
   return
  }
  const entering=!debateStage||debateStage.npcId!==cfg.npcId
  if(entering){
   if(savedZoomBeforeDebate==null)savedZoomBeforeDebate=targetZoom
   setOverviewMode(false)
   clearClickMove(false)
   focusTarget=null
   focusX=hero.position.x
   focusZ=hero.position.z
   targetZoom=cfg.zoom??(inside?6.2:7.4)
   lastSpectatorSig=''
   const oppAg=agents.get(cfg.npcId)
   const oppX=oppAg?oppAg.fx-16.5:hero.position.x+2.2
   const oppZ=oppAg?oppAg.fy-10.5:hero.position.z
   const layout=resolveDebateStageLayout(hero.position.x,hero.position.z,oppX,oppZ)
   debateStage={
    npcId:cfg.npcId,
    leftPos:layout.leftPos,
    rightPos:layout.rightPos,
    centerX:layout.centerX,
    centerZ:layout.centerZ,
    enemyBubble:cfg.enemyBubble??null,
    enemyBubbleSeq:cfg.enemyBubbleSeq??0,
    playerBubble:cfg.playerBubble??null,
   }
  }else{
   debateStage.enemyBubble=cfg.enemyBubble??null
   debateStage.enemyBubbleSeq=cfg.enemyBubbleSeq??debateStage.enemyBubbleSeq
   debateStage.playerBubble=cfg.playerBubble??null
  }
  if(cfg.playerBubble&&cfg.playerBubbleSeq&&cfg.playerBubbleSeq!==debateLastPlayerBubbleSeq){
   debateLastPlayerBubbleSeq=cfg.playerBubbleSeq
   debatePlayerBubbleTimer=4.8
  }
 },
 cancelWalk(){clearClickMove(false)},
 syncHeroGrid(gx,gy){
  if(gx===px&&gy===py)return
  clearClickMove()
  px=gx;py=gy
  hero.position.set(gx-16,ankle+terrace(gy-10,gx-16),gy-10)
  rebuildFollowers(followerEntries.map(f=>f.sprite))
 },
 getNpcWorldPos(npcId){
  const ag=agents.get(npcId)
  return ag?{fx:ag.fx,fy:ag.fy}:null
 },
 getAllNpcWorldPositions(){
  const out=new Map()
  for(const [id,ag] of agents)out.set(id,{fx:ag.fx,fy:ag.fy})
  return out
 },
 setMoveVector(vx,vz){
  extMove.x=Number.isFinite(vx)?T.MathUtils.clamp(vx,-1,1):0
  extMove.z=Number.isFinite(vz)?T.MathUtils.clamp(vz,-1,1):0
 },
 toggleOverview(){
  return setOverviewMode(targetOverviewT<0.5)
 },
 isOverview(){return overview},
 getCameraState(){return {zoom,targetZoom,overviewT,targetOverviewT,overview,y:cam.position.y,z:cam.position.z,fov:cam.fov,heroGemVisible:heroGem.visible,heroGemOpacity:heroGemMat.opacity}},
 reset(x,y){
  blur();clearClickMove();clearFocus();markerGroup.visible=false;px=x;py=y
  hero.position.set(x-16,ankle+terrace(y-10,x-16),y-10)
  rebuildFollowers(followerEntries.map(f=>f.sprite))
  targetZoom=ZOOM_DEFAULT;zoom=ZOOM_DEFAULT;targetOverviewT=0;overviewT=0;setOverviewFlag(false)
  near=sites.find(s=>s.x===x-16&&s.z===y-10);focus(near)
 },
 dispose(){
  clearLiveNpcPurposes(area.key)
  closed=true;cancelAnimationFrame(frame);ro.disconnect()
  window.removeEventListener('keydown',key);window.removeEventListener('keyup',up);window.removeEventListener('blur',blur)
  r.domElement.removeEventListener('pointerdown',onPointerDown);r.domElement.removeEventListener('pointerup',onPointerUp)
  r.domElement.removeEventListener('touchstart',onTouchStart);r.domElement.removeEventListener('touchmove',onTouchMove);r.domElement.removeEventListener('touchend',onTouchEnd);r.domElement.removeEventListener('touchcancel',onTouchEnd)
  clearFollowers()
  for(const sp of monsterActors.values()){scene.remove(sp,sp.foot);sp.material.dispose()}
  monsterActors.clear()
  for(const t of monsterTexCache.values())t.dispose()
  monsterTexCache.clear()
  lens?.dispose()
  for(const {active,spent} of pickups){active.dispose();spent?.dispose()}
  gateView.dispose()
  physics?.dispose()
  quarterData?.dispose?.()
  scene.traverse(o=>{
   o.geometry?.dispose()
   const mat=o.material
   if(Array.isArray(mat)){
    for(let i=0;i<mat.length;i++){mat[i]?.map?.dispose();mat[i]?.dispose()}
   }else if(mat){
    mat.map?.dispose();mat.dispose()
   }
  })
  Object.values(maps).forEach(t=>t.dispose());emeraldGemTex.dispose();emeraldGemMat.dispose();rainbowGemTex.dispose();heroGemMat.dispose();for(const o of roofs)o.model.dispose();for(const o of quarterData?.canopies||[])o.mesh.dispose();light.dispose();mesh.dispose();r.dispose();r.forceContextLoss();r.domElement.remove()
 }
}
}








