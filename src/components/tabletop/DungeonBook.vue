<script setup lang="ts">
import { TabletopAttackDice3D } from './tabletopAttackDice3D'
import { OrthographicCamera } from 'three'
import type { StoryRoll } from '@/engine/dungeonStory'
import { nextTick, computed, onBeforeUnmount, ref, watch } from 'vue'
import { useGame } from '@/stores/game'
import { useSettings } from '@/stores/settings'
import { battlePrompt, writeBattle, chapterName, commitTurn, decide, enterStory, foeNames, planTurn, storyPrompt } from '@/engine/dungeonStory'
import { beginStoryFight, exitStory } from '@/engine/storyBattle'
import { activeEvents, openEvents } from '@/components/events/eventQueue'
import { locationById } from '@/engine/data'

defineProps<{surface?:HTMLElement}>()
const emit=defineEmits<{leave:[];settings:[]}>()
const game=useGame(), config=useSettings()
const state=computed(()=>game.state!)
const book=computed(()=>state.value.dungeonStory!)
const events=computed(()=>activeEvents(game.state))
const blocked=computed(()=>events.value.some(e=>e.blocking))
const ready=computed(()=>!blocked.value&&config.ready('judge')&&config.ready('narration'))
const input=ref(''), busy=ref(''), error=ref(''), index=ref(-1)
const showMobileToc=ref(false)
const current=computed(()=>book.value.pages[index.value])
const last=computed(()=>index.value===book.value.pages.length-1)
const tray=ref<HTMLElement>()
const pending=ref<StoryRoll>()
const rolling=ref(false)
const check=computed(()=>pending.value??current.value?.roll)
const sum=computed(()=>check.value?.faces.reduce((a,b)=>a+b,0)??0)
const note=computed(()=>{
  const page=current.value
  return page?.roll?page.result.split('　').slice(1).join('　'):page?.result
})
let dice:TabletopAttackDice3D|undefined
let previous:{key:string;faces:number[]}|undefined
onBeforeUnmount(()=>dice?.dispose())
async function toss(signal:AbortSignal){
  await nextTick()
  if(!tray.value||signal.aborted)return
  let frame=0
  const stop=()=>dice?.cancel()
  try{
    const w=window.innerWidth,h=window.innerHeight
    const halfHeight=Math.max(3,2.15*h/w),halfWidth=halfHeight*w/h
    const view=new OrthographicCamera(-halfWidth,halfWidth,halfHeight,-halfHeight,.1,40)
    view.position.set(0,14,2.6)
    view.lookAt(0,0,0)
    view.updateMatrixWorld()
    dice??=new TabletopAttackDice3D(w,h)
    dice.resize(w,h)
    tray.value.appendChild(dice.domElement)
    Object.assign(dice.domElement.style,{width:'100%',height:'100%'})
    const spec={sides:20,element:'',category:'ability',style:'obsidian',crit:false,label:'檢定'} as const
    const outcome=dice.roll([spec],{storyThrow:{halfWidth,halfHeight},actorName:game.pc?.name??'',actionName:'檢定',formulaText:'1d20',crit:false,speed:1},0)
    signal.addEventListener('abort',stop)
    let lastTime=performance.now()
    function draw(now:number){
      dice?.updateAndRender(view,(now-lastTime)/1000)
      lastTime=now
      frame=requestAnimationFrame(draw)
    }
    frame=requestAnimationFrame(draw)
    return (await outcome).values
  }catch(e){console.warn('3D dice unavailable',e)}
  finally{cancelAnimationFrame(frame);signal.removeEventListener('abort',stop);dice?.domElement.remove()}
}
let controller:AbortController|undefined
onBeforeUnmount(()=>controller?.abort())
function leave(){
  controller?.abort()
  game.runAction(exitStory,{narrate:false})
  emit('leave')
}
function next(){
  game.runAction(s=>enterStory(s),{narrate:false})
}
function fight(){
  game.runAction(beginStoryFight,{narrate:false})
  if(game.error)error.value=game.error
}
const visitor=computed(()=>book.value?.scene?.npcId?state.value.npcs?.[book.value.scene.npcId]:undefined)
const canWrite=computed(()=>config.ready('narration'))
async function describeBattle(useLog=false){
  const s=state.value,q=book.value,id=q.aftermath?.id
  if(!id||busy.value)return
  const c=new AbortController()
  controller=c
  error.value=''
  busy.value='正在將戰鬥寫入紀行…'
  const timer=setTimeout(()=>c.abort(),150000)
  try{
    const raw=useLog?undefined:await game.storyRequest('narration',battlePrompt(s,q),c.signal)
    if(c.signal.aborted||game.state!==s||s.dungeonStory!==q)return
    if(!game.runAction(st=>{writeBattle(st,q,id,raw);return true},{narrate:false}))throw Error()
  }catch{
    error.value='戰果已保存，正文未完成。可重試或直接閱讀戰鬥日誌。'
  }finally{
    clearTimeout(timer)
    busy.value=''
  }
}
async function play(attack=false){
  attack=attack===true
  const q=book.value,s=state.value
  const action=attack&&visitor.value?'攻擊'+visitor.value.name:q.phase==='opening'?(q.pages.length?'戰後，繼續探索':'踏入這一層'):input.value.trim()
  if(!ready.value||!action||busy.value||!['opening','play'].includes(q.phase))return
  const c=new AbortController()
  controller=c
  const timer=setTimeout(()=>c.abort(),150000)
  const count=q.pages.length
  const valid=()=>!blocked.value&&!c.signal.aborted&&s===game.state&&s.dungeonStory===q&&count===q.pages.length&&!s.road&&!s.combat
  error.value=''
  try{
    busy.value='主持人正在裁定行動…'
    const raw=await game.storyRequest('judge',storyPrompt(s,q,action),c.signal)
    if(!valid())return
    const decision=decide(raw)
    if(attack)decision.intent='attack'
    let plan=planTurn(s,q,decision)
    if(plan.roll){
      const key=JSON.stringify([q.id,q.seed,count,action])
      if(previous?.key!==key){
        busy.value='正在擲骰…'
        pending.value=plan.roll
        rolling.value=true
        const faces=await toss(c.signal)
        if(!valid())return
        previous={key,faces:faces??plan.roll.faces}
      }
      plan=planTurn(s,q,decision,previous.faces)
      pending.value=plan.roll
      rolling.value=false
    }
    busy.value='正在書寫下一頁…'
    const prose=await game.storyRequest('narration',storyPrompt(s,q,action,plan),c.signal)
    if(!valid())return
    const saved=game.runAction(st=>{commitTurn(st,q,action,plan,prose);return true},{narrate:false})
    if(!saved)throw Error(game.error||'未能記錄這次行動')
    input.value=''
    index.value=q.pages.length-1
  }catch{
    error.value='本回合未寫入。請檢查模型連線與 JSON 回覆後重試。'
  }finally{
    if(c.signal.aborted)error.value='已中止，未扣除資源。'
    pending.value=undefined
    rolling.value=false
    clearTimeout(timer)
    busy.value=''
  }
}
watch(book,q=>{
  if(!q)return
  index.value=q.pages.length-1
  error.value=''
  input.value=''
},{immediate:true})
watch([book,ready,canWrite,()=>book.value?.aftermath],([q,ok,write,log])=>{
  if(log){if(write)void describeBattle()}
  else if(ok&&q?.phase==='opening'&&!q.readBattle)void play()
},{immediate:true})
</script>

<template>
  <Teleport :to="surface || 'body'">
    <section v-if="book" class="storyfolio" :class="{flat:!surface}" @keydown.stop @wheel.stop @pointerdown.stop>
      <div class="binding" aria-hidden="true"><i v-for="i in 4" :key="i"></i><em>紀 行</em><em>卷 {{book.chapter+1}}</em></div>
      <div class="leaf left">
        <header>✥　地下城紀行　·　第 {{ book.chapter+1 }} 章</header>
        <div class="m-bar">
          <div class="m-title">
            <strong>{{ locationById(book.id).name }}</strong>
            <span>第{{ book.chapter+1 }}章 · {{ chapterName(book) }}</span>
          </div>
          <div class="m-meta">
            <span>❤ {{game.pc?.hp}}/{{game.pc?.maxHp}}</span>
            <span>層主 {{state.storyClears?.[book.id]??0}}/4</span>
            <span v-if="book.clue" class="m-buff">+2線索</span>
            <span v-if="book.curse" class="m-debuff">−2詛咒</span>
          </div>
          <div class="m-acts">
            <button v-if="book.events.length" type="button" :class="{ marked: showMobileToc }" @click="showMobileToc = !showMobileToc">目錄({{book.events.length}})</button>
            <button v-if="events.length" type="button" class="m-warn" @click="openEvents()">待決 {{events.length}}</button>
            <button type="button" @click="game.quickSave()">快存</button>
            <button type="button" @click="emit('settings')">設定</button>
            <button type="button" :disabled="blocked" @click="leave">離開</button>
          </div>
        </div>
        <h1>{{ locationById(book.id).name }}</h1>
        <h2>──　{{chapterName(book)}}　──</h2>
        <div class="chronicle" :class="{ 'm-open': showMobileToc }">
          <button v-for="(event,i) in book.events" :key="i" :class="{marked:current?.event===i+1}"
            @click="index=book.pages.findIndex(p=>p.event===i+1); showMobileToc=false">
            <b>{{String(i+1).padStart(2,'0')}}</b> {{event}}
          </button>
          <p v-if="!book.events.length">墨跡未乾，旅人已來到門前。</p>
        </div>
        <section v-if="check" class="testmark" aria-live="polite">
          <div><strong>{{check.stat}}檢定</strong>　DC {{check.dc}}</div>
          <div class="formula">
            <span v-if="rolling">1D20　擲骰中…</span>
            <span v-else>{{check.faces.length===1?'1D20':'舊紀錄'}}　{{check.faces.join(' + ')}} {{check.bonus>=0?'+':'−'}} {{Math.abs(check.bonus)}} = {{sum+check.bonus}}</span>
            <b v-if="!rolling" :class="{pass:sum+check.bonus>=check.dc}">{{sum+check.bonus>=check.dc?'成功':'失敗'}}</b>
          </div>
          <small>{{check.parts}}　·　{{check.needed<=check.faces.length?'必定通過':check.needed>(check.faces.length===1?20:12)?'無法達標':'須擲 '+check.needed+' 點以上'}}</small>
        </section>
        <Teleport to="body"><div v-if="rolling" ref="tray" class="tray"></div></Teleport>
        <small v-if="book.curse">詛咒纏身 · 下次檢定 −2</small>
        <small v-if="book.clue">線索在手 · 下次檢定 +2</small>
        <small>已擊敗層主　{{state.storyClears?.[book.id]??0}} / 4　 ·　{{game.pc?.hp}} / {{game.pc?.maxHp}} 生命</small>
        <footer>
          <button v-if="events.length" @click="openEvents()">待處理 {{events.length}}</button>
          <button @click="game.quickSave()">快存</button>
          <button @click="emit('settings')">設定</button>
          <button :disabled="blocked" @click="leave">離開地牢</button>
        </footer>
      </div>
      <div class="leaf right">
        <header>✦　{{current ? book.events[current.event-1] : '序章'}}　✦</header>
        <article :key="index" aria-live="polite">
          <template v-if="current">
            <strong>「{{current.action}}」</strong>
            <p v-if="note" class="result">{{note}}</p>
            <div v-if="last&&book.aftermath" class="folio-prose">{{busy?'墨跡漸顯，戰鬥的經過正在落筆。':current.text}}</div>
            <div v-else class="folio-prose">{{current.text}}</div>
          </template>
          <p v-if="last&&book.phase==='won'">本層已通關。現在離開，下次抵達時將從下一章開始。</p>
          <p v-if="last&&book.phase==='complete'">四位層主皆已擊敗。這段旅程至此完結，往後將以自由探索模式進入。</p>
          <p v-if="last&&book.phase==='failed'">這次探索已結束。已通關的章節仍會保留。</p>
        </article>
        <nav v-if="book.pages.length">
          <button :disabled="index<=0" @click="index--">‹ 前頁</button>
          {{index+1}} / {{book.pages.length}}
          <button :disabled="last" @click="index++">後頁 ›</button>
        </nav>
        <nav v-if="last&&visitor&&book.phase==='play'&&!busy&&ready">
          <span>{{visitor.name}} · {{visitor.level}} 級</span>
          <button @click="play(true)">主動攻擊</button>
        </nav>
        <div aria-live="polite" class="status">{{busy||error||game.error}}</div>
        <footer>
          <button v-if="busy" @click="controller?.abort()">中止</button>
          <button v-else-if="blocked" class="seal" @click="openEvents()">處理待決事件</button>
          <button v-else-if="!last" @click="index=book.pages.length-1">回到最新一頁</button>
          <template v-else-if="book.aftermath">
            <button @click="describeBattle(true)">閱讀原始日誌</button>
            <button v-if="canWrite" class="seal" @click="describeBattle()">重寫戰鬥正文</button>
            <button v-else @click="emit('settings')">設定敘事模型</button>
          </template>
          <button v-else-if="book.phase==='ready'"  class="seal" @click="fight">開始戰鬥 · {{book.opponent?visitor?.name:foeNames(book.foes)}}</button>
          <template v-else-if="book.phase==='won'">
            <button @click="leave">離開地牢</button>
            <button class="seal" @click="next">繼續探索 ›</button>
          </template>
          <button v-else-if="book.phase==='failed'" class="seal" @click="next">重試本章</button>
          <button v-else-if="book.phase==='complete'" class="seal" @click="leave">合卷 · 離開地牢</button>
          <button v-else-if="!ready" class="seal" @click="emit('settings')">請設定判定與敘事模型</button>
          <button v-else-if="book.phase==='opening'" class="seal" @click="play()">{{book.readBattle?'繼續探索 ›':'重新請求主持'}}</button>
          <template v-else>
            <textarea aria-label="自由行動" v-model="input" maxlength="1600" placeholder="你想怎麼做？" @keydown.enter.exact.prevent="!$event.isComposing&&play()" />
            <button class="seal" :disabled="!input.trim()" @click="play()">{{error?'重試':'落筆'}}</button>
          </template>
        </footer>
      </div>
    </section>
  </Teleport>
</template>

<style scoped>
.storyfolio{display:grid;grid-template-columns:1fr 1fr;width:100%;height:100%;color:#3c2818;--folio-kai:'KaiTi','楷体','STKaiti','Kaiti SC','LXGW WenKai','Noto Serif SC','SimSun',serif; font:30px/1.55 'Noto Serif SC','SimSun','Songti SC',serif;pointer-events:auto;--gold:#916333;--ink:#762f20}
.leaf{display:flex;flex-direction:column;min-height:0;min-width:0;padding:38px 61px 42px;gap:16px;box-sizing:border-box}
header,small,nav,h1,h2{text-align:center}
.storyfolio :is(h1,h2,header,article,textarea,.chronicle,.seal){font-family:var(--folio-kai)}
.storyfolio header{font-weight:600}
.storyfolio article{line-break:strict;word-break:normal;color:#352417}
.folio-prose{font-size:1.09em;line-height:1.78;letter-spacing:.025em;margin-top:.35em}
.storyfolio article strong{letter-spacing:.045em}
.storyfolio .chronicle button{font-weight:500}

header{font-size:.92em;color:#694320;letter-spacing:.08em;padding-bottom:13px;border-bottom:4px double #91633399}
h1,h2{margin:0;color:var(--ink);letter-spacing:.09em}
h1{font-size:1.55em;margin-top:16px}
h2{font-size:1em;color:#71532d}
.chronicle,article{overflow:auto;flex:1;min-height:0;scrollbar-width:thin;scrollbar-color:#8e623c transparent;overscroll-behavior:contain}
@media(prefers-reduced-motion:no-preference){article{animation:ink .38s ease-out}@keyframes ink{from{opacity:0;transform:translateY(9px)}}}
article{white-space:pre-wrap;overflow-wrap:anywhere;padding:4px 14px;line-height:1.82}
article strong,.status,.result{color:var(--ink);font-size:.91em}
.result{padding:8px;background:#af874225;border-block:1px solid #97683066}
.storyfolio button{cursor:pointer;font:inherit;font-weight:700;color:#65401e;background:none;box-shadow:none;border:0;padding:6px 13px}
.chronicle button{display:block;text-align:left;width:100%;font-size:.92em;border-bottom:1px dashed #9c774591}
.chronicle b{color:#926236;margin-right:16px}
.storyfolio button:hover,.storyfolio .marked{background:#8b4a1621;color:#842413}
.storyfolio button:disabled{opacity:.48;cursor:default}
footer,nav{display:flex;align-items:center;justify-content:space-between;gap:12px;border-top:3px double #86613b88;padding-top:14px;font-size:.91em}
nav{font-size:.82em;padding:0}
.storyfolio .seal{background:linear-gradient(#903f28,#5c2117);color:#fff0cb;border:5px double #d3ab62;border-radius:8px;padding:11px 24px;margin:auto}
.storyfolio .seal:hover{background:#83341b;color:#fff1c8}
textarea{font:inherit;color:inherit;flex:1;min-width:0;background:#fff8dd61;resize:none;border:1px solid #a4753c;padding:10px}
.status:empty{display:none}
.flat{position:fixed;inset:4%;width:92%;height:92%;z-index:45;font-size:clamp(15px,1.4vw,25px);background:linear-gradient(90deg,#f3e2bc 47%,#b99865 50%,#f3e2bc 53%);box-shadow:0 0 0 100vmax #100803ac,0 0 0 8px #53341b}
.flat .leaf{padding:4%;gap:8px}
.m-bar{display:none}
 
.storyfolio{isolation:isolate}
.storyfolio:not(.flat){position:relative;filter:drop-shadow(6px 18px 16px #18080088)}
.binding{position:absolute;inset:-1.5% -1.8%;pointer-events:none;z-index:2;border-radius:19px;border:18px solid #4b281f;box-shadow:0 0 0 3px #261611,0 6px 0 4px #2c140d,inset 0 0 22px #30180699,inset 0 0 0 3px #ad8054}
.binding:after{content:'';position:absolute;inset:2px 0;pointer-events:none;background:repeating-linear-gradient(90deg,#57371888 0,#fae2aa99 2px,#b9966b88 4px,transparent 6px);mask:linear-gradient(90deg,black,black 1.5%,transparent 2.1%,transparent 97.9%,black 98.5%);border-radius:12px}
.binding:before{content:'';position:absolute;inset:-13px;border:2px dashed #bd905779;border-radius:10px;box-shadow:0 0 6px #cf955b80}
.binding i{position:absolute;top:-21px;left:-21px;width:75px;height:75px;clip-path:polygon(0 0,100% 0,90% 19%,61% 26%,26% 61%,19% 90%,0 100%);background:radial-gradient(circle at 19% 19%,#fff6b6,#bd904c 6%,#412009 10%,transparent 12%),linear-gradient(135deg,#694119,#edcb84 18%,#89602d 32%,#efd598 39%,#412409 50%)}
.binding i:nth-child(even){left:auto;right:-21px;scale:-1 1}
.binding i:nth-child(n+3){top:auto;bottom:-21px;transform:scaleY(-1)}
.binding em{position:absolute;left:calc(50% - 39px);top:-23px;writing-mode:vertical-rl;background:linear-gradient(110deg,#511011,#932d26 32%,#40080a 53%,#8e281b 86%,#450a0a);color:#ffebbb;font:700 21px serif;letter-spacing:5px;padding:70px 4px 27px;clip-path:polygon(0 0,100% 0,100% 100%,50% 92%,0 100%);border-inline:3px solid #d29b57}
.binding em+em{left:calc(50% + 2px);background:linear-gradient(115deg,#342c13,#938348,#342e1b);padding-top:42px}
.leaf{border-radius:3% 2%;padding:55px 68px;box-shadow:inset 0 0 32px #6a350e30}
.left{background:linear-gradient(90deg,#60290922,transparent 9%,#fff8ed24 84%,#48251655 100%)}
.right{background:linear-gradient(90deg,#48251655,#fff8ed24 14%,transparent 91%,#60290922)}
.chronicle{min-height:75px}
.testmark{border-block:3px double #96663888;padding:15px 5px;color:#573816;font-size:.95em}
.formula{display:flex;justify-content:space-between;align-items:center;font-variant-numeric:tabular-nums}
.formula b{color:#952f1e;border:3px double currentColor;transform:rotate(-5deg);padding:0 .45em}
.formula .pass{color:#285d46}
.testmark small{color:#735333;font-size:.8em}
.tray{position:fixed;inset:0;pointer-events:none;z-index:2147483600}

/* ===== 手機豎屏掌上古書模式（全屏無穿幫黑邊、可切換目錄抽屜、檢定不吞標題） ===== */
@media (max-width: 768px) {
  .flat {
    inset: 0;
    width: 100%;
    height: 100dvh;
    display: flex;
    flex-direction: column;
    font-size: 15px;
    background: linear-gradient(180deg, #efe0bc 0%, #f5e7c6 18%, #f1dfb6 100%);
    box-shadow: none;
    padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
    box-sizing: border-box;
  }
  .flat .binding { display: none; }
  .flat .leaf { border-radius: 0; box-shadow: none; }
  .flat .left {
    flex: none;
    padding: 8px 12px 6px;
    gap: 6px;
    background: linear-gradient(180deg, rgba(112, 68, 28, 0.14), rgba(112, 68, 28, 0.04));
    border-bottom: 2px double #91633388;
  }
  .flat .left header,
  .flat .left h1,
  .flat .left h2,
  .flat .left > small,
  .flat .left > footer { display: none; }
  .flat .m-bar {
    display: flex;
    flex-direction: column;
    gap: 5px;
  }
  .flat .m-title {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 8px;
  }
  .flat .m-title strong {
    font-family: var(--folio-kai);
    font-size: 1.16em;
    color: var(--ink);
    letter-spacing: 0.05em;
  }
  .flat .m-title span {
    font-size: 0.8em;
    color: #71532d;
    white-space: nowrap;
  }
  .flat .m-meta {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 8px;
    font-size: 0.78em;
    color: #6b4a26;
  }
  .flat .m-buff {
    padding: 1px 6px;
    border-radius: 999px;
    background: rgba(40, 93, 70, 0.14);
    color: #285d46;
    font-weight: 700;
  }
  .flat .m-debuff {
    padding: 1px 6px;
    border-radius: 999px;
    background: rgba(149, 47, 30, 0.14);
    color: #952f1e;
    font-weight: 700;
  }
  .flat .m-acts {
    display: flex;
    align-items: center;
    flex-wrap: wrap;
    gap: 5px;
  }
  .flat .m-acts button {
    padding: 4px 10px;
    min-height: 30px;
    font-size: 0.82em;
    border-radius: 6px;
    border: 1px solid #9c744278;
    background: rgba(255, 248, 224, 0.56);
    color: #5b3718;
  }
  .flat .m-acts button.m-warn {
    border-color: #b8422c;
    background: rgba(184, 66, 44, 0.14);
    color: #8f2314;
  }
  .flat .chronicle {
    display: none;
    max-height: 26dvh;
    min-height: 0;
    padding: 4px 2px;
    border-top: 1px dashed #9c774580;
  }
  .flat .chronicle.m-open { display: block; }
  .flat .chronicle button { padding: 6px 8px; font-size: 0.88em; }
  .flat .testmark {
    border-block: 1px solid #96663877;
    padding: 5px 8px;
    background: rgba(175, 135, 66, 0.12);
    border-radius: 6px;
    font-size: 0.84em;
  }
  .flat .testmark small { display: block; font-size: 0.82em; }
  .flat .right {
    flex: 1 1 auto;
    min-height: 0;
    padding: 8px 12px 10px;
    gap: 8px;
    background: none;
  }
  .flat .right header {
    font-size: 0.92em;
    padding-bottom: 6px;
    border-bottom: 2px double #91633388;
  }
  .flat .right article {
    padding: 4px 4px;
    line-height: 1.75;
  }
  .flat .folio-prose { font-size: 1.04em; line-height: 1.74; }
  .flat .right nav {
    padding: 4px 0 0;
    border-top: 1px solid #86613b55;
    font-size: 0.86em;
  }
  .flat .right nav button { min-height: 34px; padding: 4px 12px; }
  .flat .right footer {
    padding-top: 8px;
    gap: 8px;
    flex-wrap: wrap;
    border-top: 2px double #86613b77;
  }
  .flat textarea {
    font-size: 16px;
    min-height: 44px;
    max-height: 92px;
    padding: 8px 10px;
    border-radius: 8px;
    line-height: 1.4;
  }
  .flat .seal {
    min-height: 42px;
    padding: 8px 18px;
    border-width: 3px;
    font-size: 0.95em;
  }
}

/* ===== 手機橫屏掌上對開書模式（隱藏遮字絲帶與巨框、左右 40/60 雙頁清晰不溢底） ===== */
@media (max-height: 500px) and (pointer: coarse) {
  .flat {
    inset: 0;
    width: 100%;
    height: 100dvh;
    display: grid;
    grid-template-columns: 40% 60%;
    font-size: 13.5px;
    background: linear-gradient(90deg, #f2e1bb 39%, #c5a470 40%, #f4e4c0 41%);
    box-shadow: none;
    padding: env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px);
    box-sizing: border-box;
  }
  .flat .binding { display: none; }
  .flat .m-bar { display: none; }
  .flat .leaf {
    padding: 10px 14px;
    gap: 6px;
    border-radius: 0;
    box-shadow: none;
  }
  .flat .left {
    display: flex;
    border-bottom: none;
    background: linear-gradient(90deg, transparent 88%, rgba(72, 37, 22, 0.14) 100%);
  }
  .flat .left header { display: block; font-size: 0.84em; padding-bottom: 4px; border-bottom-width: 2px; }
  .flat .left h1 { display: block; font-size: 1.15em; margin-top: 2px; }
  .flat .left h2 { display: block; font-size: 0.86em; }
  .flat .left > small { display: block; font-size: 0.78em; }
  .flat .left > footer { display: flex; padding-top: 6px; gap: 4px; border-top-width: 2px; flex-wrap: wrap; }
  .flat .left > footer button { padding: 4px 8px; min-height: 30px; font-size: 0.85em; }
  .flat .chronicle { display: block; min-height: 40px; max-height: none; flex: 1 1 auto; }
  .flat .chronicle button { padding: 4px 6px; font-size: 0.86em; }
  .flat .testmark { padding: 4px 6px; border-block-width: 2px; font-size: 0.84em; }
  .flat .right {
    display: flex;
    padding: 10px 16px;
    gap: 6px;
  }
  .flat .right header { font-size: 0.9em; padding-bottom: 4px; border-bottom-width: 2px; }
  .flat .right article { padding: 2px 6px; line-height: 1.66; }
  .flat .folio-prose { font-size: 1.02em; line-height: 1.66; }
  .flat .right nav { padding-top: 4px; border-top-width: 1px; }
  .flat .right footer { padding-top: 6px; gap: 8px; border-top-width: 2px; }
  .flat textarea { font-size: 14px; min-height: 38px; max-height: 60px; padding: 6px 8px; border-radius: 6px; }
  .flat .seal { min-height: 36px; padding: 6px 16px; border-width: 3px; font-size: 0.92em; }
}
</style>
