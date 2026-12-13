<script setup lang="ts">
import {ref,shallowRef,onMounted,onBeforeUnmount,watch,computed} from 'vue'
import {useGame} from '@/stores/game'
import {resolveCharSpriteId} from '../ui/charSprites'
import {extractPartyVisualMembers} from '../worldmap/partyCartoonModels'
import {street} from './villageScene.js'
import {landmarkDef} from '@/engine/data'
import {walkable,cellName} from '@/engine/grid'
const props=defineProps<{blocked:boolean}>()
const game=useGame(), root=ref<HTMLElement>(), near=shallowRef<any>()
const emit=defineEmits(['atlas','flat','place','bag','rest'])
const night=ref(localStorage.getItem("villageLight")==="night")
watch(night,n=>localStorage.setItem("villageLight",n?"night":"dusk"))
const area=game.area, key=area.key
const river=key.startsWith('rivervale/')
const enabled=()=>!props.blocked&&!game.guildDialog&&game.canFreeMove()&&!game.dialogueNpcId&&game.area.key===key&&!!root.value?.offsetWidth
const people=computed(()=>game.hereBase.map((p)=>{const {rec,x,y,kind,staff}=p;return { ...p,role:staff?"staff":kind==="adventurer"?"adventurer":rec.tags?.includes("merchant")?"merchant":"commoner",classId:rec.character?.class,
 x:x-16,z:y-10,id:rec.id,name:rec.name,sprite:resolveCharSpriteId({...rec,role:'npc',classId:rec.character?.class,kind,staff})
}}))
function step(x:number,y:number){
 const a=game.area
 if(!enabled()||!walkable(a.cells[y*a.width+x]))return false
 game.syncFreeCell(x,y)
 return game.state?.position?.x===x&&game.state.position.y===y
}
function act(s:any){
 if(!enabled()||!s)return

 if(s.kind==='board'){game.guildDialog='board';return}
 if(s.id){game.pinNpcPosition(s.id,key,s.x+16.5,s.z+10.5,true);game.openNpcDialogue(s.id);return}
 const x=s.x+16,y=s.z+10,p=game.state!.position!
 if((p.x!==x||p.y!==y)&&!step(x,y))return
 if(s.kind==='link')game.crossLink({x,y})
 else if(s.kind==='gate'&&!river)emit('atlas')
 else emit('place')
}
let view:ReturnType<typeof street>|undefined,timer:number
function reset(){
 if(game.area.key!==key||game.state?.combat||game.dialogueNpcId||props.blocked)return
 const p=game.resetVillagePosition()
 if(p)view?.reset(p.x,p.y)
}
onMounted(()=>{
 const a=game.area
 const sites=a.cells.flatMap((c,i)=>c.kind==='link'||(river&&!a.indoor&&(landmarkDef(c.kind)||['stall','bank','butcher','chest','cart','well'].includes(c.kind)))||(a.indoor&& !['floor','wall','carpet','counter','plant','bed','shelf','crate','table','nightstand','barrel','fireplace','board','fence'].includes(c.kind)&&walkable(c))||['board','gate','bakery','manor','apothecary','stable','fountain'].includes(c.kind)?
 [{x:i%a.width-16,z:Math.floor(i/a.width)-10,kind:c.kind,name:c.kind==='board'?'委托公告栏':c.kind==='link'&&river&&!c.doorKind?(c.link?.area==='rivervale/upper'?'前往议事区':'返回河岸区'):c.kind==='link'&&a.indoor?'返回三桥街':c.kind==='gate'?(river?'城门 · 旅行与近郊':'世界地图'):c.name||cellName(c.kind)}]:[])
 try{
 view=street(root.value!,{night:()=>night.value,area,sites,start:game.state!.position!,leader:extractPartyVisualMembers(game.state!.party)[0]?.spriteId||'hero',step,act,enabled,focus:(s:any)=>near.value=s})
 view.populate(people.value)
 timer=window.setInterval(()=>{if(enabled()&&!document.hidden)game.tickRealtimeClock(1)},500)
 }catch(e){console.error(e);emit('flat')}
})
watch(people,p=>view?.populate(p))
onBeforeUnmount(()=>{clearInterval(timer);view?.dispose()})
defineExpose({ reset })
</script>
<template>
 <div class="street"><div ref="root" class="view"></div>
 <button class="sunset" title="仅切换场景光照" @click="night=!night">{{night?'☾ 黑夜':'☀ 黄昏'}}　⇄</button>
 <button v-if="near" type="button" class="hint interactive" @click="act(near)">
   <kbd>E</kbd><span>{{ near.name }}</span>
 </button>
 <div v-else class="hint passive" aria-hidden="true">
   <kbd>WASD</kbd><span class="or">/</span><kbd>左键</kbd><span>移动</span>
   <i class="sep">·</i>
   <kbd>M</kbd><span>全景</span>
   <i class="sep">·</i>
   <kbd>滚轮</kbd><span>缩放</span>
 </div>
 </div>
</template>
<style scoped>
.street{position:absolute;inset:0;z-index:5;background:#48331c}
.sunset{position:absolute;right:16px;top:calc(80px * var(--hud-scale,1) + 10px);color:#ffdf9a;background:#1c1624eb;border:1px solid #bb9458;border-radius:16px;padding:5px 15px;font:15px KaiTi,serif}
.view::after{content:"";position:absolute;inset:0;pointer-events:none;box-shadow:inset 0 0 12vw #180d2966}
.view{position:absolute;inset:0;overflow:hidden}
.hint{
  position:absolute;
  left:50%;
  bottom:calc(88px * var(--hud-scale, 1));
  transform:translateX(-50%) scale(var(--hud-scale, 1));
  transform-origin:bottom center;
  z-index:6;
  display:inline-flex;
  align-items:center;
  gap:6px;
  white-space:nowrap;
  border-radius:999px;
  font-family:inherit;
}
.hint.passive{
  padding:4px 13px;
  background:rgba(18, 13, 10, 0.36);
  backdrop-filter:blur(6px);
  -webkit-backdrop-filter:blur(6px);
  border:1px solid rgba(214, 174, 102, 0.22);
  color:rgba(244, 232, 206, 0.82);
  font-size:12px;
  letter-spacing:.03em;
  pointer-events:none;
  text-shadow:0 1px 2px rgba(0, 0, 0, 0.72);
}
.hint.passive kbd{
  display:inline-block;
  padding:1px 5px;
  border-radius:4px;
  background:rgba(255, 234, 186, 0.14);
  border:1px solid rgba(235, 198, 126, 0.34);
  color:#f7dfa6;
  font:700 11px/1.3 system-ui,sans-serif;
}
.hint.passive .sep{
  font-style:normal;
  opacity:.48;
  margin:0 1px;
}
.hint.interactive{
  padding:6px 15px 6px 10px;
  background:linear-gradient(180deg, rgba(44, 30, 18, 0.9), rgba(24, 16, 10, 0.92));
  backdrop-filter:blur(8px);
  border:1.5px solid #ddb05c;
  color:#fff0cb;
  font-size:13.5px;
  font-weight:700;
  cursor:pointer;
  box-shadow:0 6px 18px rgba(0, 0, 0, 0.52), 0 0 14px rgba(232, 184, 88, 0.28);
  transition:transform .14s, filter .14s, border-color .14s;
}
.hint.interactive:hover{
  border-color:#ffe08c;
  filter:brightness(1.1);
}
.hint.interactive kbd{
  display:inline-grid;
  place-items:center;
  min-width:22px;
  height:20px;
  padding:0 5px;
  border-radius:5px;
  background:linear-gradient(180deg, #f3d282, #c79234);
  color:#261608;
  font:800 12px/1 system-ui,sans-serif;
  box-shadow:0 1px 2px rgba(0, 0, 0, 0.5);
}
</style>
