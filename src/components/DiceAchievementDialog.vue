<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import * as THREE from 'three'
import type { AttackDieStyle } from '@/engine/combat'
import {
  DICE_SKINS,
  DICE_SKIN_MAP,
  DICE_SLOT_META,
  type DiceSkinDef,
  type DiceSkinId,
} from '@/engine/diceSkins'
import { ACHIEVEMENTS, ACHIEVEMENT_MAP } from '@/engine/achievements'
import { useAchievements } from '@/stores/achievements'
import { useGame } from '@/stores/game'
import AppDialog from '@/components/AppDialog.vue'
import { disposeObject3D, disposeRenderer } from '@/components/worldmap/threeDispose'
import {
  buildLuxuryDieVisualTemplate,
  createLuxuryDiceEnvTexture,
  disposeLuxuryDieTemplate,
  extractStandardPolyFaces,
  instantiateLuxuryDie,
  type LuxuryDieVisualTemplate,
} from '@/components/tabletop/diceVisuals3D'

const ach = useAchievements()
const game = useGame()

const activeSlot = ref<AttackDieStyle>('crimson')
const previewSkinId = ref<DiceSkinId>(ach.loadout.crimson)
const previewSides = ref<4 | 6 | 8 | 10 | 12 | 20>(20)
const previewCanvasHost = ref<HTMLElement | null>(null)

const POLY_SIDES: (4 | 6 | 8 | 10 | 12 | 20)[] = [20, 12, 10, 8, 6, 4]

const classicSkins = computed(() => DICE_SKINS.filter((s) => s.tier === 'classic'))
const achievementSkins = computed(() => DICE_SKINS.filter((s) => s.tier === 'achievement'))

const previewSkin = computed<DiceSkinDef>(() => DICE_SKIN_MAP[previewSkinId.value] ?? DICE_SKIN_MAP.classic_wood)
const previewUnlocked = computed(() => ach.isSkinUnlocked(previewSkinId.value))
const previewAchDef = computed(() =>
  previewSkin.value.achievementId ? ACHIEVEMENT_MAP[previewSkin.value.achievementId] ?? null : null,
)
const previewAchProgress = computed(() =>
  previewAchDef.value ? previewAchDef.value.evaluate(ach.stats, game.state) : null,
)

const achievementRows = computed(() =>
  ACHIEVEMENTS.map((def) => {
    const unlockedAt = ach.unlocked[def.id] ?? null
    const prog = def.evaluate(ach.stats, game.state)
    const pct = unlockedAt ? 100 : Math.min(100, Math.round((prog.current / Math.max(1, prog.target)) * 100))
    const rewardSkin = def.rewardDiceSkin ? DICE_SKIN_MAP[def.rewardDiceSkin] : null
    return { def, unlockedAt, prog, pct, rewardSkin }
  }),
)

function slotsUsingSkin(skinId: DiceSkinId): string[] {
  const out: string[] = []
  for (const m of DICE_SLOT_META) {
    if (ach.loadout[m.slot] === skinId) out.push(m.shortLabel)
  }
  return out
}

function selectSlot(slot: AttackDieStyle) {
  activeSlot.value = slot
  previewSkinId.value = ach.loadout[slot]
}

function onClickSkinCard(skin: DiceSkinDef) {
  previewSkinId.value = skin.id
  if (ach.isSkinUnlocked(skin.id)) {
    ach.setSlotSkin(activeSlot.value, skin.id)
  }
}

function equipPreviewToCurrent() {
  if (!previewUnlocked.value) return
  ach.setSlotSkin(activeSlot.value, previewSkinId.value)
}

function applyPreviewToAll() {
  if (!previewUnlocked.value) return
  ach.applySkinToAllSlots(previewSkinId.value)
}

function jumpToSkinWorkshop(skinId: DiceSkinId) {
  ach.dialogTab = 'dice'
  previewSkinId.value = skinId
}

function formatDate(ts: number): string {
  const d = new Date(ts)
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${mm}/${dd} ${hh}:${mi}`
}

// ==================== 迷你真 3D 骰子旋轉展示台 ====================
let renderer: THREE.WebGLRenderer | null = null
let scene: THREE.Scene | null = null
let stageResize: ResizeObserver | null = null
let camera: THREE.OrthographicCamera | null = null
let envTex: THREE.Texture | null = null
let holder: THREE.Group | null = null
let currentBaseGeo: THREE.BufferGeometry | null = null
let currentTpl: LuxuryDieVisualTemplate | null = null
let currentDisposeVisual: (() => void) | null = null
let rafId = 0
let dragging = false
let lastX = 0
let lastY = 0
let rotX = 0.42
let rotY = 0.55

function disposeCurrentMesh() {
  if (holder) {
    while (holder.children.length > 0) holder.remove(holder.children[0]!)
  }
  currentDisposeVisual?.()
  currentDisposeVisual = null
  if (currentTpl && currentBaseGeo) {
    disposeLuxuryDieTemplate(currentTpl, currentBaseGeo)
    currentBaseGeo.dispose()
    currentTpl.edgeGeometry.dispose()
  }
  currentTpl = null
  currentBaseGeo = null
}

function rebuildPreviewDie() {
  if (!holder) return
  disposeCurrentMesh()
  const extracted = extractStandardPolyFaces(previewSides.value, 1.08)
  const tpl = buildLuxuryDieVisualTemplate(
    extracted.faces,
    previewSides.value,
    extracted.actualRadius,
    previewSkinId.value,
    extracted.baseGeometry,
    extracted.edgeGeometry,
  )
  const inst = instantiateLuxuryDie(tpl)
  holder.add(inst.root)
  currentBaseGeo = extracted.baseGeometry
  currentTpl = tpl
  currentDisposeVisual = inst.dispose
}

function destroyPreviewStage() {
  stageResize?.disconnect()
  stageResize=null
  cancelAnimationFrame(rafId)
  rafId = 0
  disposeCurrentMesh()
  disposeObject3D(scene)
  envTex?.dispose()
  envTex = null
  if (renderer) {
    disposeRenderer(renderer)
    renderer = null
  }
  scene = null
  camera = null
  holder = null
}

function initPreviewStage() {
  destroyPreviewStage()
  const host = previewCanvasHost.value
  if (!host) return
  const w = Math.max(220, host.clientWidth || 280)
  const h = Math.max(200, host.clientHeight || 240)
  try {
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
  } catch {
    return
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
  renderer.setSize(w, h)
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.24
  renderer.setClearColor(0x000000, 0)
  renderer.domElement.style.display = 'block'
  renderer.domElement.style.width = '100%'
  renderer.domElement.style.height = '100%'
  host.appendChild(renderer.domElement)

  scene = new THREE.Scene()
  envTex = createLuxuryDiceEnvTexture(renderer)
  scene.environment = envTex

  camera = new THREE.OrthographicCamera(-1,1,1,-1,.1,30)
  const fitStage=()=>{
    if(!camera||!renderer||!host.clientWidth||!host.clientHeight)return
    const aspect=host.clientWidth/host.clientHeight
    const half=1.41/Math.min(1,aspect)
    camera.left=-half*aspect
    camera.right=half*aspect
    camera.top=half
    camera.bottom=-half
    camera.updateProjectionMatrix()
    renderer.setSize(host.clientWidth,host.clientHeight,false)
  }
  fitStage()
  stageResize=new ResizeObserver(fitStage)
  stageResize.observe(host)
  camera.position.set(0, 0.25, 3.85)
  camera.lookAt(0, 0, 0)

  scene.add(new THREE.HemisphereLight(0xfff5e4, 0x3b2618, 1.2))
  const key = new THREE.DirectionalLight(0xfff4de, 2.5)
  key.position.set(-3, 6, 5)
  scene.add(key)
  const rim = new THREE.DirectionalLight(0x98ceff, 1.25)
  rim.position.set(6, 4, -5)
  scene.add(rim)
  const warm = new THREE.PointLight(0xffb866, 1.5, 18)
  warm.position.set(2.5, -1.2, 3.2)
  scene.add(warm)

  holder = new THREE.Group()
  scene.add(holder)
  rebuildPreviewDie()

  const tick = () => {
    rafId = requestAnimationFrame(tick)
    if (!renderer || !scene || !camera || !holder) return
    if (!dragging) {
      rotY += 0.011
      rotX = 0.36 + Math.sin(rotY * 0.55) * 0.18
    }
    holder.rotation.set(rotX, rotY, 0)
    renderer.render(scene, camera)
  }
  tick()
}

function onPointerDown(e: PointerEvent) {
  dragging = true
  lastX = e.clientX
  lastY = e.clientY
  ;(e.currentTarget as HTMLElement | null)?.setPointerCapture?.(e.pointerId)
}
function onPointerMove(e: PointerEvent) {
  if (!dragging) return
  const dx = e.clientX - lastX
  const dy = e.clientY - lastY
  lastX = e.clientX
  lastY = e.clientY
  rotY += dx * 0.012
  rotX = Math.max(-1.4, Math.min(1.4, rotX + dy * 0.012))
}
function onPointerUp() {
  dragging = false
}

watch(
  () => [ach.dialogOpen, ach.dialogTab] as const,
  async ([open, tab]) => {
    if (open) {
      ach.evaluateAll(game.state)
      if (ach.focusSkinId) {
        previewSkinId.value = ach.focusSkinId
        ach.focusSkinId = null
      } else {
        previewSkinId.value = ach.loadout[activeSlot.value]
      }
      if (tab === 'dice') {
        await nextTick()
        initPreviewStage()
      } else {
        destroyPreviewStage()
      }
    } else {
      destroyPreviewStage()
    }
  },
)

watch([previewSkinId, previewSides], () => {
  if (ach.dialogOpen && ach.dialogTab === 'dice') {
    rebuildPreviewDie()
  }
})

onBeforeUnmount(() => {
  destroyPreviewStage()
})
</script>

<template>
  <AppDialog
    :open="ach.dialogOpen"
    :title="ach.dialogTab === 'dice' ? '骰子工坊・自由搭配 3D 骰子' : '成就殿堂・冒險里程碑'"
    width="980px"
    @close="ach.closeDialog()"
  >
    <div class="da-shell">
      <!-- 頂部雙標籤切換 -->
      <div class="da-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          class="da-tab"
          :class="{ active: ach.dialogTab === 'dice' }"
          @click="ach.dialogTab = 'dice'"
        >
          <span>🎲 骰子工坊</span>
          <small class="tab-pill">{{ ach.unlockedAchievementDiceCount + classicSkins.length }}/{{ DICE_SKINS.length }}</small>
        </button>
        <button
          type="button"
          role="tab"
          class="da-tab"
          :class="{ active: ach.dialogTab === 'achievements' }"
          @click="ach.dialogTab = 'achievements'"
        >
          <span>🏆 成就殿堂</span>
          <small class="tab-pill">{{ ach.unlockedCount }}/{{ ach.totalCount }}</small>
        </button>
        <div class="da-tab-spacer" />
        <button
          v-if="ach.dialogTab === 'dice'"
          type="button"
          class="da-reset-btn"
          title="將武器、技能、附傷三槽位還原回初始「老橡木」骰子"
          @click="ach.resetDefaultLoadout(); previewSkinId = ach.loadout[activeSlot]"
        >
          ↺ 恢復初始橡木
        </button>
      </div>

      <!-- ==================== 標籤一：骰子工坊 ==================== -->
      <div v-if="ach.dialogTab === 'dice'" class="workshop-body">
        <!-- 三槽位配置卡片：玩家可自由指定武器 / 技能 / 附傷各用哪款骰子 -->
        <div class="slot-strip">
          <button
            v-for="m in DICE_SLOT_META"
            :key="m.slot"
            type="button"
            class="slot-card"
            :class="{ active: activeSlot === m.slot }"
            @click="selectSlot(m.slot)"
          >
            <div class="slot-head">
              <span class="slot-icon">{{ m.icon }}</span>
              <span class="slot-label">{{ m.label }}</span>
              <span v-if="activeSlot === m.slot" class="slot-editing">配置中</span>
            </div>
            <div class="slot-equipped">
              <i
                class="gem-dot"
                :style="{
                  background: DICE_SKIN_MAP[ach.loadout[m.slot]].swatchBg,
                  borderColor: DICE_SKIN_MAP[ach.loadout[m.slot]].swatchBorder,
                }"
              />
              <span class="slot-skin-name">{{ DICE_SKIN_MAP[ach.loadout[m.slot]].name }}</span>
            </div>
            <p class="slot-desc">{{ m.desc }}</p>
          </button>
        </div>

        <!-- 主展示區：左側 3D 旋轉檢視台 + 右側 6 款皮膚陳列櫃 -->
        <div class="workshop-main">
          <aside class="preview-stage-card">
            <div class="stage-top-meta">
              <span class="stage-tier" :class="previewSkin.tier">
                {{ previewSkin.tier === 'achievement' ? '✦ 成就解鎖 3D' : '❖ 初始隨身骰' }}
              </span>
              <span class="stage-drag-hint">拖曳 360° 賞玩</span>
            </div>

            <div
              ref="previewCanvasHost"
              class="stage-canvas-box"
              @pointerdown="onPointerDown"
              @pointermove="onPointerMove"
              @pointerup="onPointerUp"
              @pointercancel="onPointerUp"
            />

            <div class="poly-switcher">
              <button
                v-for="s in POLY_SIDES"
                :key="s"
                type="button"
                class="poly-chip"
                :class="{ active: previewSides === s }"
                @click="previewSides = s"
              >
                D{{ s }}
              </button>
            </div>

            <div class="preview-info">
              <div class="preview-title-row">
                <i
                  class="gem-dot lg"
                  :style="{ background: previewSkin.swatchBg, borderColor: previewSkin.swatchBorder }"
                />
                <div>
                  <h4>{{ previewSkin.name }}</h4>
                  <small>{{ previewSkin.subtitle }}</small>
                </div>
              </div>
              <p class="preview-desc">{{ previewSkin.description }}</p>

              <div v-if="previewUnlocked" class="preview-actions">
                <button
                  type="button"
                  class="btn-gold"
                  :disabled="ach.loadout[activeSlot] === previewSkin.id"
                  @click="equipPreviewToCurrent"
                >
                  {{
                    ach.loadout[activeSlot] === previewSkin.id
                      ? `已裝備於「${DICE_SLOT_META.find((x) => x.slot === activeSlot)?.shortLabel}」`
                      : `裝備至「${DICE_SLOT_META.find((x) => x.slot === activeSlot)?.shortLabel}」`
                  }}
                </button>
                <button type="button" class="btn-subtle" @click="applyPreviewToAll">
                  三槽全部換上
                </button>
              </div>
              <div v-else class="preview-locked-box">
                <div class="locked-title">🔒 達成成就「{{ previewAchDef?.title }}」解鎖</div>
                <div class="locked-cond">{{ previewAchDef?.desc }}</div>
                <div v-if="previewAchProgress" class="locked-prog">
                  進度：{{ previewAchProgress.hint }}
                </div>
                <button type="button" class="btn-subtle full" @click="ach.dialogTab = 'achievements'">
                  查看成就詳情 →
                </button>
              </div>
            </div>
          </aside>

          <section class="skin-gallery">
            <div class="gallery-group">
              <h5 class="group-heading">初始隨身骰子（新玩家開局擁有）</h5>
              <div class="skin-grid starter-grid">
                <button
                  v-for="skin in classicSkins"
                  :key="skin.id"
                  type="button"
                  class="skin-card"
                  :class="{
                    previewing: previewSkinId === skin.id,
                    equipped: ach.loadout[activeSlot] === skin.id,
                  }"
                  @click="onClickSkinCard(skin)"
                >
                  <div class="skin-card-head">
                    <i class="gem-dot md" :style="{ background: skin.swatchBg, borderColor: skin.swatchBorder }" />
                    <div class="skin-titles">
                      <span class="skin-name">{{ skin.name }}</span>
                      <span class="skin-sub">{{ skin.subtitle }}</span>
                    </div>
                  </div>
                  <div class="skin-tags">
                    <span v-for="lbl in slotsUsingSkin(skin.id)" :key="lbl" class="used-tag">{{ lbl }}</span>
                    <span v-if="!slotsUsingSkin(skin.id).length" class="idle-tag">點擊裝備</span>
                  </div>
                </button>
              </div>
            </div>

            <div class="gallery-group">
              <h5 class="group-heading gold">✦ 成就解鎖 3D 典藏骰（一成就解鎖一顆 · 共 {{ achievementSkins.length }} 顆）</h5>
              <div class="skin-grid">
                <button
                  v-for="skin in achievementSkins"
                  :key="skin.id"
                  type="button"
                  class="skin-card luxury"
                  :class="{
                    previewing: previewSkinId === skin.id,
                    equipped: ach.loadout[activeSlot] === skin.id,
                    locked: !ach.isSkinUnlocked(skin.id),
                  }"
                  @click="onClickSkinCard(skin)"
                >
                  <div class="skin-card-head">
                    <i class="gem-dot md" :style="{ background: skin.swatchBg, borderColor: skin.swatchBorder }" />
                    <div class="skin-titles">
                      <span class="skin-name">
                        <span v-if="!ach.isSkinUnlocked(skin.id)" class="lock-ic">🔒</span>
                        {{ skin.name }}
                      </span>
                      <span class="skin-sub">{{ skin.subtitle }}</span>
                    </div>
                  </div>
                  <div class="skin-tags">
                    <template v-if="ach.isSkinUnlocked(skin.id)">
                      <span v-for="lbl in slotsUsingSkin(skin.id)" :key="lbl" class="used-tag gold">{{ lbl }}</span>
                      <span v-if="!slotsUsingSkin(skin.id).length" class="idle-tag">已解鎖・點擊裝備</span>
                    </template>
                    <span v-else class="lock-hint">
                      成就「{{ skin.achievementId ? ACHIEVEMENT_MAP[skin.achievementId]?.title : '' }}」解鎖・點擊可預覽
                    </span>
                  </div>
                </button>
              </div>
            </div>
          </section>
        </div>
      </div>

      <!-- ==================== 標籤二：成就殿堂 ==================== -->
      <div v-else class="ach-body">
        <div class="ach-summary-bar">
          <div class="ach-stat">
            <span class="ach-stat-label">總成就進度</span>
            <strong>{{ ach.unlockedCount }} / {{ ach.totalCount }}</strong>
          </div>
          <div class="ach-progress-track">
            <div
              class="ach-progress-fill"
              :style="{ width: `${Math.round((ach.unlockedCount / Math.max(1, ach.totalCount)) * 100)}%` }"
            />
          </div>
          <div class="ach-stat gold">
            <span class="ach-stat-label">限定 3D 骰子</span>
            <strong>{{ ach.unlockedAchievementDiceCount }} / {{ ach.totalAchievementDiceCount }}</strong>
          </div>
        </div>

        <div class="ach-list">
          <div
            v-for="row in achievementRows"
            :key="row.def.id"
            class="ach-card"
            :class="{ done: !!row.unlockedAt, 'has-dice': !!row.rewardSkin }"
          >
            <div class="ach-icon-box" :class="{ done: !!row.unlockedAt }">
              <span>{{ row.def.icon }}</span>
            </div>
            <div class="ach-content">
              <div class="ach-title-line">
                <h4>{{ row.def.title }}</h4>
                <span v-if="row.unlockedAt" class="ach-done-badge">✓ 已達成 · {{ formatDate(row.unlockedAt) }}</span>
                <span v-else class="ach-pending-badge">進行中</span>
              </div>
              <p class="ach-desc">{{ row.def.desc }}</p>
              <div class="ach-bar-row">
                <div class="ach-mini-track">
                  <div class="ach-mini-fill" :style="{ width: `${row.pct}%` }" />
                </div>
                <span class="ach-hint">{{ row.prog.hint }}</span>
              </div>
            </div>

            <div v-if="row.rewardSkin" class="ach-reward-box">
              <div class="reward-caption">解鎖 3D 骰子</div>
              <div class="reward-skin-pill">
                <i
                  class="gem-dot"
                  :style="{ background: row.rewardSkin.swatchBg, borderColor: row.rewardSkin.swatchBorder }"
                />
                <span>{{ row.rewardSkin.name }}</span>
              </div>
              <button
                type="button"
                class="reward-btn"
                :class="{ ready: !!row.unlockedAt }"
                @click="jumpToSkinWorkshop(row.rewardSkin.id)"
              >
                {{ row.unlockedAt ? '立即裝備 →' : '3D 預覽' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  </AppDialog>
</template>

<style scoped>
.da-shell {
  display: flex;
  flex-direction: column;
  gap: 14px;
  color: #f3e6cc;
}

.da-tabs {
  display: flex;
  align-items: center;
  gap: 8px;
  border-bottom: 1px solid rgba(214, 174, 96, 0.28);
  padding-bottom: 10px;
  flex-wrap: wrap;
}
.da-tab {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 7px 14px;
  border-radius: 6px;
  border: 1px solid rgba(118, 78, 32, 0.45);
  background: rgba(38, 25, 14, 0.88);
  color: #e2cfa8;
  font-weight: 700;
  font-size: 13.5px;
  cursor: pointer;
  transition: all 0.16s ease;
}
.da-tab:hover {
  border-color: #c89238;
  color: #fff3d2;
}
.da-tab.active {
  background: linear-gradient(180deg, #9c661c, #69400e);
  border-color: #f0c264;
  color: #fff8e2;
  box-shadow: 0 3px 10px rgba(82, 46, 8, 0.35);
}
.tab-pill {
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.35);
  font-size: 11px;
  color: #f2cf7e;
}
.da-tab-spacer {
  flex: 1;
}
.da-reset-btn {
  padding: 6px 11px;
  font-size: 12px;
  border-radius: 5px;
  border: 1px solid rgba(214, 174, 96, 0.32);
  background: rgba(34, 24, 15, 0.8);
  color: #d7be8f;
  cursor: pointer;
}
.da-reset-btn:hover {
  border-color: #e6ba62;
  color: #fff2cc;
}

/* 三槽位卡片 */
.slot-strip {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
}
.slot-card {
  text-align: left;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid rgba(214, 174, 96, 0.26);
  background: linear-gradient(180deg, rgba(32, 22, 14, 0.86), rgba(20, 14, 9, 0.92));
  cursor: pointer;
  transition: all 0.16s ease;
}
.slot-card:hover {
  border-color: rgba(238, 196, 108, 0.58);
}
.slot-card.active {
  border-color: #f0c264;
  background: linear-gradient(180deg, rgba(96, 62, 22, 0.48), rgba(34, 22, 11, 0.94));
  box-shadow: 0 0 0 1px rgba(240, 194, 100, 0.35), 0 6px 16px rgba(0, 0, 0, 0.35);
}
.slot-head {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 700;
  color: #f6e2b6;
}
.slot-editing {
  margin-left: auto;
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(240, 194, 100, 0.22);
  border: 1px solid rgba(240, 194, 100, 0.55);
  color: #ffe299;
}
.slot-equipped {
  display: flex;
  align-items: center;
  gap: 7px;
  margin-top: 7px;
  font-size: 14px;
  font-weight: 800;
  color: #fff6de;
}
.slot-desc {
  margin: 4px 0 0;
  font-size: 11px;
  color: #b79f78;
  line-height: 1.35;
}

.gem-dot {
  display: inline-block;
  flex: none;
  width: 12px;
  height: 12px;
  border-radius: 50%;
  border: 1.5px solid #d4a448;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.45);
}
.gem-dot.md {
  width: 20px;
  height: 20px;
  border-width: 2px;
}
.gem-dot.lg {
  width: 24px;
  height: 24px;
  border-width: 2px;
}

/* 工坊主體 */
.workshop-main {
  display: grid;
  grid-template-columns: 310px minmax(0, 1fr);
  gap: 14px;
  align-items: start;
}

.preview-stage-card {
  position: sticky;
  top: 0;
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px;
  border-radius: 10px;
  border: 1px solid rgba(214, 174, 96, 0.34);
  background:
    radial-gradient(circle at 50% 30%, rgba(120, 82, 36, 0.22), rgba(14, 10, 7, 0.94) 72%);
}
.stage-top-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 11px;
}
.stage-tier {
  padding: 2px 8px;
  border-radius: 999px;
  font-weight: 700;
  background: rgba(255, 255, 255, 0.08);
  color: #e4cfa4;
}
.stage-tier.achievement {
  background: linear-gradient(90deg, rgba(226, 168, 62, 0.28), rgba(186, 112, 38, 0.28));
  border: 1px solid rgba(244, 200, 102, 0.55);
  color: #ffe399;
}
.stage-drag-hint {
  color: #a8926e;
}
.stage-canvas-box {
  width: 100%;
  height: 220px;
  border-radius: 8px;
  background: radial-gradient(circle at 50% 45%, rgba(64, 48, 36, 0.5), rgba(12, 9, 7, 0.85));
  border: 1px solid rgba(214, 174, 96, 0.2);
  cursor: grab;
  touch-action: none;
  overflow: hidden;
}
.stage-canvas-box:active {
  cursor: grabbing;
}

.poly-switcher {
  display: flex;
  justify-content: center;
  gap: 5px;
}
.poly-chip {
  padding: 3px 8px;
  font-size: 11px;
  font-weight: 700;
  border-radius: 4px;
  border: 1px solid rgba(214, 174, 96, 0.25);
  background: rgba(22, 16, 11, 0.85);
  color: #c2ab83;
  cursor: pointer;
}
.poly-chip.active {
  border-color: #f0c264;
  background: rgba(186, 132, 46, 0.34);
  color: #fff3cf;
}

.preview-info {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.preview-title-row {
  display: flex;
  align-items: center;
  gap: 9px;
}
.preview-title-row h4 {
  margin: 0;
  font-size: 15px;
  color: #fff1cc;
}
.preview-title-row small {
  color: #bba47d;
  font-size: 11.5px;
}
.preview-desc {
  margin: 0;
  font-size: 12px;
  line-height: 1.5;
  color: #d7c4a0;
}
.preview-actions {
  display: flex;
  gap: 8px;
  margin-top: 2px;
}
.btn-gold {
  flex: 1;
  padding: 7px 10px;
  border-radius: 6px;
  border: 1px solid #f0c264;
  background: linear-gradient(180deg, #b87e28, #825416);
  color: #fff8e2;
  font-weight: 700;
  font-size: 12.5px;
  cursor: pointer;
}
.btn-gold:disabled {
  opacity: 0.65;
  cursor: default;
}
.btn-subtle {
  padding: 7px 10px;
  border-radius: 6px;
  border: 1px solid rgba(214, 174, 96, 0.34);
  background: rgba(34, 24, 15, 0.85);
  color: #e6d1a8;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}
.btn-subtle:hover {
  border-color: #f0c264;
  color: #fff3d2;
}
.btn-subtle.full {
  width: 100%;
  margin-top: 4px;
}

.preview-locked-box {
  padding: 9px 10px;
  border-radius: 7px;
  border: 1px dashed rgba(226, 178, 86, 0.42);
  background: rgba(20, 14, 9, 0.72);
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.locked-title {
  font-size: 12.5px;
  font-weight: 700;
  color: #ffd984;
}
.locked-cond {
  font-size: 11.5px;
  color: #cbb58e;
  line-height: 1.4;
}
.locked-prog {
  font-size: 11px;
  color: #9dc7ff;
}

/* 陳列櫃 */
.skin-gallery {
  display: flex;
  flex-direction: column;
  gap: 14px;
}
.group-heading {
  margin: 0 0 8px;
  font-size: 12.5px;
  font-weight: 800;
  letter-spacing: 0.05em;
  color: #4a2e14;
}
.group-heading.gold {
  color: #7a4206;
}
.skin-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 9px;
}
.skin-card {
  text-align: left;
  padding: 10px;
  border-radius: 8px;
  border: 1px solid rgba(214, 174, 96, 0.24);
  background: rgba(26, 18, 12, 0.86);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 8px;
  min-height: 92px;
  cursor: pointer;
  transition: all 0.16s ease;
}
.skin-card:hover {
  border-color: rgba(240, 194, 100, 0.58);
  transform: translateY(-1px);
}
.skin-card.previewing {
  border-color: #f0c264;
  box-shadow: 0 0 0 1px rgba(240, 194, 100, 0.32);
}
.skin-card.equipped {
  background: linear-gradient(180deg, rgba(112, 74, 24, 0.42), rgba(28, 19, 11, 0.94));
  border-color: #f4ca72;
}
.skin-card.luxury {
  border-color: rgba(235, 186, 86, 0.4);
}
.skin-card.locked {
  opacity: 0.82;
  background: rgba(18, 13, 9, 0.82);
}
.skin-card-head {
  display: flex;
  align-items: center;
  gap: 8px;
}
.skin-titles {
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.skin-name {
  font-size: 13px;
  font-weight: 800;
  color: #fff0cc;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.skin-sub {
  font-size: 10.5px;
  color: #ad9672;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.lock-ic {
  font-size: 11px;
  margin-right: 2px;
}
.skin-tags {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.used-tag {
  font-size: 10.5px;
  font-weight: 700;
  padding: 1px 6px;
  border-radius: 999px;
  background: rgba(230, 182, 82, 0.2);
  border: 1px solid rgba(230, 182, 82, 0.5);
  color: #ffe39a;
}
.used-tag.gold {
  background: rgba(245, 182, 66, 0.28);
  border-color: #f5c968;
}
.idle-tag {
  font-size: 10.5px;
  color: #9e8a69;
}
.lock-hint {
  font-size: 10.5px;
  color: #c8a25e;
  line-height: 1.3;
}

/* ==================== 成就殿堂 ==================== */
.ach-body {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.ach-summary-bar {
  display: flex;
  align-items: center;
  gap: 14px;
  padding: 10px 14px;
  border-radius: 8px;
  border: 1px solid rgba(214, 174, 96, 0.3);
  background: rgba(24, 17, 11, 0.85);
}
.ach-stat {
  display: flex;
  flex-direction: column;
  gap: 2px;
  white-space: nowrap;
}
.ach-stat-label {
  font-size: 11px;
  color: #b49d78;
}
.ach-stat strong {
  font-size: 16px;
  color: #fff2ce;
}
.ach-stat.gold strong {
  color: #ffd574;
}
.ach-progress-track {
  flex: 1;
  height: 9px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
  border: 1px solid rgba(214, 174, 96, 0.25);
}
.ach-progress-fill {
  height: 100%;
  background: linear-gradient(90deg, #c68628, #ffd978);
  transition: width 0.3s ease;
}

.ach-list {
  display: flex;
  flex-direction: column;
  gap: 9px;
  max-height: 54vh;
  overflow-y: auto;
  padding-right: 4px;
}
.ach-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 11px 13px;
  border-radius: 9px;
  border: 1px solid rgba(214, 174, 96, 0.22);
  background: rgba(24, 17, 11, 0.84);
}
.ach-card.has-dice {
  border-color: rgba(238, 190, 88, 0.4);
  background: linear-gradient(90deg, rgba(44, 29, 15, 0.9), rgba(22, 16, 11, 0.9));
}
.ach-card.done {
  border-color: rgba(130, 212, 146, 0.48);
}
.ach-card.has-dice.done {
  border-color: #f4c764;
  box-shadow: 0 0 12px rgba(244, 199, 100, 0.14);
}
.ach-icon-box {
  flex: none;
  width: 44px;
  height: 44px;
  border-radius: 10px;
  display: grid;
  place-items: center;
  font-size: 22px;
  background: rgba(255, 255, 255, 0.05);
  border: 1px solid rgba(214, 174, 96, 0.26);
  filter: grayscale(0.45);
}
.ach-icon-box.done {
  filter: none;
  background: radial-gradient(circle at 35% 30%, rgba(255, 224, 132, 0.34), rgba(140, 88, 22, 0.32));
  border-color: #f4c764;
}
.ach-content {
  flex: 1;
  min-width: 0;
}
.ach-title-line {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
}
.ach-title-line h4 {
  margin: 0;
  font-size: 14.5px;
  color: #fff2d0;
}
.ach-done-badge {
  font-size: 11px;
  font-weight: 700;
  color: #9be8ab;
  background: rgba(58, 134, 76, 0.22);
  border: 1px solid rgba(110, 206, 130, 0.42);
  padding: 1px 7px;
  border-radius: 999px;
}
.ach-pending-badge {
  font-size: 11px;
  color: #baa27b;
  background: rgba(255, 255, 255, 0.06);
  padding: 1px 7px;
  border-radius: 999px;
}
.ach-desc {
  margin: 4px 0 6px;
  font-size: 12px;
  color: #d0bd9a;
  line-height: 1.4;
}
.ach-bar-row {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ach-mini-track {
  width: 120px;
  height: 6px;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.08);
  overflow: hidden;
  flex: none;
}
.ach-mini-fill {
  height: 100%;
  background: linear-gradient(90deg, #b87e28, #ffd672);
}
.ach-hint {
  font-size: 11px;
  color: #a99573;
}

.ach-reward-box {
  flex: none;
  width: 162px;
  padding: 8px 10px;
  border-radius: 8px;
  border: 1px solid rgba(235, 190, 92, 0.34);
  background: rgba(16, 11, 7, 0.72);
  display: flex;
  flex-direction: column;
  gap: 5px;
  align-items: stretch;
}
.reward-caption {
  font-size: 10px;
  color: #cfa95a;
  letter-spacing: 0.06em;
  text-align: center;
}
.reward-skin-pill {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 700;
  color: #fff2ce;
}
.reward-btn {
  padding: 5px 8px;
  border-radius: 5px;
  border: 1px solid rgba(214, 174, 96, 0.35);
  background: rgba(38, 26, 16, 0.85);
  color: #e4cfa4;
  font-size: 11.5px;
  font-weight: 700;
  cursor: pointer;
}
.reward-btn.ready {
  border-color: #f4c764;
  background: linear-gradient(180deg, #c28426, #845314);
  color: #fff9e6;
}

@media (max-width: 820px) {
  .slot-strip {
    grid-template-columns: 1fr;
  }
  .workshop-main {
    grid-template-columns: 1fr;
  }
  .preview-stage-card {
    position: static;
  }
  .skin-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .ach-card {
    flex-direction: column;
    align-items: stretch;
  }
  .ach-reward-box {
    width: auto;
  }
}
</style>
