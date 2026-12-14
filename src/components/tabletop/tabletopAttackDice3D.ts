import * as THREE from 'three'
import type { AttackDiceDamageSummary, AttackDieSpec, AttackDieStyle } from '@/engine/combat'
import {
  playAttackDiceClack,
  playAttackDiceRollTick,
  playAttackDiceSettle,
  playAttackDiceTableHit,
  playAttackDiceThrow,
  type DiceSoundMaterial,
} from '@/fx/combatSfx'
import { getDiceSkinDef, type DiceSkinId } from '@/engine/diceSkins'
import { getActiveDiceSkinForSlot } from '@/stores/achievements'
import {
  buildLuxuryDieVisualTemplate,
  createLuxuryDiceEnvTexture,
  disposeLuxuryDieTemplate,
  extractStandardPolyFaces,
  instantiateLuxuryDie,
  type LuxuryDieVisualTemplate,
} from './diceVisuals3D'

export interface AttackDiceRollMeta {
  storyThrow?: {halfWidth:number;halfHeight:number}
  actorName: string
  actionName: string
  formulaText: string
  crit: boolean
  speed: 1 | 2
  /** 手機窄屏緊湊滾落區，確保骰子全部落在豎屏視口中央 */
  mobileCompact?: boolean
  /** 停穩讀出真實骰點後即時推演最終傷害與百分比修正（不改動真實 GameState） */
  resolveDamage?: (values: number[]) => AttackDiceDamageSummary | null
}

export interface AttackDiceTelemetry {
  active: boolean
  phase: 'idle' | 'rolling' | 'settled' | 'fading'
  /** 骰子群投影到容器像素座標系的緊密包圍盒 */
  box: { left: number; top: number; right: number; bottom: number; width: number; height: number }
  /** 每顆已讀出點數的骰子（滾動中為空陣列，停穩後立即可讀） */
  values: number[]
  sides: number[]
  styles: AttackDieStyle[]
  skins: DiceSkinId[]
  total: number
  /** 停穩後算出的真實傷害與百分比修正摘要（所見即所得） */
  damageSummary: AttackDiceDamageSummary | null
  meta: AttackDiceRollMeta | null
  opacity: number
}

export interface AttackDiceRollOutcome {
  values: number[]
  total: number
}

interface FaceDef {
  normal: THREE.Vector3
  value: number
}

interface DieTemplate {
  baseGeometry: THREE.BufferGeometry
  visual: LuxuryDieVisualTemplate
  faces: FaceDef[]
  localVertices: THREE.Vector3[]
  radius: number
  /** D4 讀底面法線對應的頂點值，其餘讀朝上 (+Y) 法線值 */
  readBottomFace: boolean
}

interface ActiveDie {
  spec: AttackDieSpec
  skinId: DiceSkinId
  soundMaterial: DiceSoundMaterial
  mesh: THREE.Group
  fadeEntries: { mat: THREE.Material; baseOpacity: number }[]
  disposeVisual: () => void
  shadow: THREE.Mesh
  faces: FaceDef[]
  localVertices: THREE.Vector3[]
  radius: number
  readBottomFace: boolean
  pos: THREE.Vector3
  vel: THREE.Vector3
  quat: THREE.Quaternion
  angVel: THREE.Vector3
  spawnDelay: number
  spawned: boolean
  stillTime: number
  settled: boolean
  rolledValue: number
  lastHitSfxAt: number
  lastRollTickAt: number
}

const SUPPORTED_SIDES = new Set([4, 6, 8, 10, 12, 20])
const GRAVITY = 35.0
const RESTITUTION = 0.38
const FRICTION = 0.58
const WALL_RESTITUTION = 0.44
const DIE_DIE_RESTITUTION = 0.45

function normalizeSides(s: number): 4 | 6 | 8 | 10 | 12 | 20 {
  if (SUPPORTED_SIDES.has(s)) return s as 4 | 6 | 8 | 10 | 12 | 20
  if (s <= 4) return 4
  if (s <= 6) return 6
  if (s <= 8) return 8
  if (s <= 10) return 10
  if (s <= 12) return 12
  return 20
}

/** 建立接觸軟陰影貼圖 */
function createSoftShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 60)
  g.addColorStop(0, 'rgba(6, 4, 2, 0.68)')
  g.addColorStop(0.55, 'rgba(10, 6, 3, 0.34)')
  g.addColorStop(1, 'rgba(10, 6, 3, 0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  const tex = new THREE.CanvasTexture(c)
  tex.needsUpdate = true
  return tex
}

/**
 * 掛載於 3D 酒館桌面的實體攻擊骰物理引擎。
 * 獨立透明 WebGL 覆層與主場景共享完全一致的 3D 相機矩陣，
 * 讓多顆實體多面骰（D4/D6/D8/D10/D12/D20）真實從天而降、在戰棋桌面上彈跳碰撞滾停，
 * 停穩後直接讀取每顆骰子朝上法線對應的真實點數，再交給戰鬥引擎現場算傷！
 */
export class TabletopAttackDice3D {
  readonly domElement: HTMLCanvasElement
  readonly ownsRenderer: boolean
  private readonly renderer: THREE.WebGLRenderer
  private readonly scene: THREE.Scene
  private readonly diceGroup: THREE.Group
  private readonly envTex: THREE.Texture
  private readonly shadowTex: THREE.CanvasTexture
  private readonly templateCache = new Map<string, DieTemplate>()

  private activeDice: ActiveDie[] = []
  private phase: 'idle' | 'rolling' | 'settled' | 'fading' = 'idle'
  private meta: AttackDiceRollMeta | null = null
  private surfaceY = 0.72
  private bounds = { minX: -2.8, maxX: 1.8, minZ: -1.4, maxZ: 1.9 }
  private elapsed = 0
  private settledAt = 0
  private fadeStart = 0
  private opacity = 1
  private resolvePending: ((outcome: AttackDiceRollOutcome) => void) | null = null
  private resolvedOutcome = false
  private currentValues: number[] = []
  private currentSides: number[] = []
  private currentStyles: AttackDieStyle[] = []
  private currentSkins: DiceSkinId[] = []
  private damageSummary: AttackDiceDamageSummary | null = null
  private lastGlobalHitSfxAt = -1
  private lastGlobalClackSfxAt = -1

  // 複用臨時向量以零 GC 運行 240Hz 物理子步
  private readonly tmpV1 = new THREE.Vector3()
  private readonly tmpV2 = new THREE.Vector3()
  private readonly tmpV3 = new THREE.Vector3()
  private readonly tmpV4 = new THREE.Vector3()
  private readonly tmpQ = new THREE.Quaternion()
  private readonly upAxis = new THREE.Vector3(0, 1, 0)

  constructor(width: number, height: number, opts?: { sharedRenderer?: THREE.WebGLRenderer }) {
    if (opts?.sharedRenderer) {
      this.ownsRenderer = false
      this.renderer = opts.sharedRenderer
      this.domElement = this.renderer.domElement
    } else {
      this.ownsRenderer = true
      this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' })
      this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2))
      this.renderer.setSize(Math.max(1, width), Math.max(1, height))
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping
      this.renderer.toneMappingExposure = 1.18
      this.renderer.setClearColor(0x000000, 0)

      this.domElement = this.renderer.domElement
      Object.assign(this.domElement.style, {
        position: 'absolute',
        inset: '0',
        pointerEvents: 'none',
        zIndex: '4',
      })
    }

    this.scene = new THREE.Scene()
    this.envTex = createLuxuryDiceEnvTexture(this.renderer)
    this.scene.environment = this.envTex
    this.shadowTex = createSoftShadowTexture()

    // 珠寶級多角度三點光：柔白主高光（呈現水晶折射與玫瑰金鏡面）+ 暖琥珀補光 + 冷霓虹輪廓光
    const hemi = new THREE.HemisphereLight(0xfff5e4, 0x3f291c, 1.15)
    this.scene.add(hemi)
    const key = new THREE.DirectionalLight(0xfff4de, 2.45)
    key.position.set(-4.2, 13.8, 5.8)
    this.scene.add(key)
    const rim = new THREE.DirectionalLight(0xa4d0ff, 1.15)
    rim.position.set(10, 8.5, -8)
    this.scene.add(rim)
    const fill = new THREE.PointLight(0xffbc68, 1.55, 26)
    fill.position.set(2.5, 4.4, 3.8)
    this.scene.add(fill)
    const prismAccent = new THREE.PointLight(0xffa4e8, 0.72, 20)
    prismAccent.position.set(-4.6, 3.6, -4.2)
    this.scene.add(prismAccent)

    this.diceGroup = new THREE.Group()
    this.scene.add(this.diceGroup)
  }

  get isActive(): boolean {
    return this.phase !== 'idle'
  }

  resize(width: number, height: number) {
    if (!this.ownsRenderer) return
    this.renderer.setSize(Math.max(1, width), Math.max(1, height))
  }

  private getTemplate(sidesRaw: number, skinId: DiceSkinId, scaleRadius: number): DieTemplate {
    const sides = normalizeSides(sidesRaw)
    const key = `${sides}:${skinId}:${scaleRadius.toFixed(2)}`
    const cached = this.templateCache.get(key)
    if (cached) return cached
    const extracted = extractStandardPolyFaces(sides, scaleRadius)
    const visual = buildLuxuryDieVisualTemplate(
      extracted.faces,
      sides,
      extracted.actualRadius,
      skinId,
      extracted.baseGeometry,
      extracted.edgeGeometry,
    )
    const tpl: DieTemplate = {
      baseGeometry: extracted.baseGeometry,
      visual,
      faces: extracted.faces.map((f) => ({ normal: f.normal.clone(), value: f.value })),
      localVertices: extracted.localVertices,
      radius: extracted.actualRadius,
      readBottomFace: sides === 4,
    }
    this.templateCache.set(key, tpl)
    return tpl
  }

  private clearActiveMeshes() {
    for (const d of this.activeDice) {
      this.diceGroup.remove(d.mesh)
      this.diceGroup.remove(d.shadow)
      d.disposeVisual()
      d.shadow.geometry.dispose()
      ;(d.shadow.material as THREE.Material).dispose()
    }
    this.activeDice = []
  }

  /** 若前一次仍在跑，先立即結算並清理 */
  private rollWatchdog: ReturnType<typeof setTimeout> | null = null

  private clearRollWatchdog() {
    if (this.rollWatchdog) {
      clearTimeout(this.rollWatchdog)
      this.rollWatchdog = null
    }
  }

  cancel() {
    this.clearRollWatchdog()
    if (this.resolvePending) {
      const cb = this.resolvePending
      this.resolvePending = null
      const vals = this.activeDice.map((d) => this.readDieFace(d))
      cb({ values: vals, total: vals.reduce((a, b) => a + b, 0) })
    }
    this.clearActiveMeshes()
    this.phase = 'idle'
    this.meta = null
    this.currentValues = []
    this.currentSides = []
    this.currentStyles = []
    this.currentSkins = []
    this.damageSummary = null
    if (this.ownsRenderer) this.renderer.clear()
  }

  /**
   * 拋落整組攻擊骰至 3D 桌面上，真實物理滾停後讀出每顆朝上的點數並 resolve。
   */
  roll(
    specs: readonly AttackDieSpec[],
    meta: AttackDiceRollMeta,
    surfaceY: number,
  ): Promise<AttackDiceRollOutcome> {
    if (this.resolvePending) {
      const prev = this.resolvePending
      this.resolvePending = null
      const fallback = this.activeDice.map((d) => this.readDieFace(d))
      prev({ values: fallback, total: fallback.reduce((a, b) => a + b, 0) })
    }
    this.clearActiveMeshes()

    if (!specs.length) {
      this.phase = 'idle'
      return Promise.resolve({ values: [], total: 0 })
    }

    this.surfaceY = surfaceY
    this.meta = meta
    this.elapsed = 0
    this.settledAt = 0
    this.fadeStart = 0
    this.opacity = 1
    this.resolvedOutcome = false
    this.currentValues = []
    this.currentSides = specs.map((s) => normalizeSides(s.sides))
    this.currentStyles = specs.map((s) => s.style)
    this.currentSkins = specs.map((s) => getActiveDiceSkinForSlot(s.style))
    this.damageSummary = null
    this.lastGlobalHitSfxAt = -1
    this.lastGlobalClackSfxAt = -1
    this.phase = 'rolling'
    playAttackDiceThrow(specs.length)

    const count = specs.length
    // 依據骰子數量與是否為手機窄屏微調尺寸與桌面滾動範圍，確保每顆骰子都在畫面內清晰滾停不滾出邊界
    const dieRadius = meta.mobileCompact
      ? (count <= 2 ? 0.44 : count <= 4 ? 0.39 : count <= 8 ? 0.34 : 0.30)
      : (count <= 2 ? 0.50 : count <= 4 ? 0.45 : count <= 8 ? 0.39 : 0.34)
    if (meta.mobileCompact) {
      this.bounds = count <= 4
        ? { minX: -1.55, maxX: 1.55, minZ: -1.05, maxZ: 1.25 }
        : { minX: -1.95, maxX: 1.95, minZ: -1.25, maxZ: 1.45 }
    } else if (count <= 2) {
      this.bounds = { minX: -2.2, maxX: 1.0, minZ: -0.9, maxZ: 1.75 }
    } else if (count <= 6) {
      this.bounds = { minX: -3.0, maxX: 1.7, minZ: -1.4, maxZ: 1.95 }
    } else {
      this.bounds = { minX: -3.9, maxX: 2.5, minZ: -1.85, maxZ: 2.15 }
    }

    // 在空中排開一個不重疊的初始投擲陣列，再給隨機斜拋與旋轉角速度
    const cols = Math.ceil(Math.sqrt(count * 1.35))
    const rows = Math.ceil(count / cols)
    const spacing = dieRadius * 2.55
    const centerX = meta.mobileCompact ? 0 : (this.bounds.minX + this.bounds.maxX) * 0.5 - 0.55
    const centerZ = meta.mobileCompact ? -0.15 : (this.bounds.minZ + this.bounds.maxZ) * 0.5 - 0.45

    specs.forEach((spec, idx) => {
      const skinId = this.currentSkins[idx] ?? getActiveDiceSkinForSlot(spec.style)
      const soundMaterial = getDiceSkinDef(skinId).soundMaterial
      const tpl = this.getTemplate(spec.sides, skinId, dieRadius)
      // 獨立克隆多層材質以支援最終淡出透明度控制而不污染快取
      const inst = instantiateLuxuryDie(tpl.visual)
      const mesh = inst.root
      // 所有基礎傷害骰子第一幀全部同時出現在空中齊投落桌！
      mesh.visible = true
      this.diceGroup.add(mesh)

      const shadowGeo = new THREE.PlaneGeometry(tpl.radius * 2.5, tpl.radius * 2.5)
      const shadowMat = new THREE.MeshBasicMaterial({
        map: this.shadowTex,
        transparent: true,
        opacity: 0.25,
        depthWrite: false,
      })
      const shadow = new THREE.Mesh(shadowGeo, shadowMat)
      shadow.rotation.x = -Math.PI / 2
      shadow.position.y = surfaceY + 0.006
      shadow.visible = true
      this.diceGroup.add(shadow)

      const col = idx % cols
      const row = Math.floor(idx / cols)
      const ox = (col - (cols - 1) * 0.5) * spacing + (Math.random() - 0.5) * dieRadius * 0.55
      const oz = (row - (rows - 1) * 0.5) * spacing + (Math.random() - 0.5) * dieRadius * 0.55
      const startY = surfaceY + 2.35 + (idx % 3) * 0.18 + Math.random() * 0.22

      // 隨機初始四元數（確保真正不可預測的物理起手）
      const quat = new THREE.Quaternion().setFromEuler(
        new THREE.Euler(Math.random() * Math.PI * 2, Math.random() * Math.PI * 2, Math.random() * Math.PI * 2),
      )

      const pos = new THREE.Vector3(
        THREE.MathUtils.clamp(centerX + ox, this.bounds.minX + tpl.radius, this.bounds.maxX - tpl.radius),
        startY,
        THREE.MathUtils.clamp(centerZ + oz, this.bounds.minZ + tpl.radius, this.bounds.maxZ - tpl.radius),
      )
      if(meta.storyThrow){
        const {halfWidth:w,halfHeight:h}=meta.storyThrow
        this.bounds={minX:-w+.15,maxX:w-.15,minZ:-h+.2,maxZ:h+2.5}
        pos.set(w*(.36+.28*Math.random()),surfaceY+1.55,h+1.65)
      }
      mesh.position.copy(pos)
      mesh.quaternion.copy(quat)
      shadow.position.set(pos.x, surfaceY + 0.006, pos.z)

      // 整把同時從左上往右下齊擲，帶自然散射與高速翻滾角速度
      const vel = new THREE.Vector3(
        1.45 + (Math.random() - 0.5) * 2.3,
        -2.7 - Math.random() * 1.4,
        1.15 + (Math.random() - 0.5) * 2.0,
      )
      if(meta.storyThrow){
        const h=meta.storyThrow.halfHeight
        vel.set(-pos.x*1.95,2.7+Math.random(),-(h+1.65)*1.96)
      }
      const angVel = new THREE.Vector3(
        (Math.random() - 0.5) * 19,
        (Math.random() - 0.5) * 14,
        (Math.random() - 0.5) * 19,
      )
      if (angVel.length() < 8) angVel.normalize().multiplyScalar(11)

      this.activeDice.push({
        spec,
        skinId,
        soundMaterial,
        mesh,
        fadeEntries: inst.fadeEntries,
        disposeVisual: inst.dispose,
        shadow,
        faces: tpl.faces,
        localVertices: tpl.localVertices,
        radius: tpl.radius,
        readBottomFace: tpl.readBottomFace,
        pos,
        vel,
        quat,
        angVel,
        spawnDelay: 0,
        spawned: true,
        stillTime: 0,
        settled: false,
        rolledValue: 1,
        lastHitSfxAt: -1,
        lastRollTickAt: -1,
      })
    })

    this.clearRollWatchdog()
    return new Promise<AttackDiceRollOutcome>((resolve) => {
      const settle = (outcome: AttackDiceRollOutcome) => {
        this.clearRollWatchdog()
        resolve(outcome)
      }
      this.resolvePending = settle
      const maxWaitMs = (meta.speed ?? 1) >= 2 ? 3600 : 5600
      this.rollWatchdog = setTimeout(() => {
        if (this.resolvePending !== settle) return
        const vals = this.activeDice.map((d) => this.readDieFace(d))
        this.resolvePending = null
        this.clearRollWatchdog()
        this.resolvedOutcome = true
        this.phase = 'idle'
        this.clearActiveMeshes()
        this.renderer.clear()
        settle({ values: vals, total: vals.reduce((a, b) => a + b, 0) })
      }, maxWaitMs)
    })
  }

  /** 依據目前真實 3D 朝向，讀取該顆骰子真正朝上的點數面（完全無作弊） */
  private readDieFace(d: ActiveDie): number {
    let bestScore = d.readBottomFace ? Infinity : -Infinity
    let bestVal = 1
    for (const f of d.faces) {
      this.tmpV1.copy(f.normal).applyQuaternion(d.quat)
      const dot = this.tmpV1.y
      if (d.readBottomFace ? dot < bestScore : dot > bestScore) {
        bestScore = dot
        bestVal = f.value
      }
    }
    return bestVal
  }

  /** 尋找最貼近桌面法線 (-Y) 的底面，計算平滑貼平力矩（只防止卡在稜角奇點，不扭轉結果） */
  private applyGentleRestTorque(d: ActiveDie, dt: number) {
    let minDot = Infinity
    let bestBottomNormal: THREE.Vector3 | null = null
    for (const f of d.faces) {
      this.tmpV1.copy(f.normal).applyQuaternion(d.quat)
      if (this.tmpV1.y < minDot) {
        minDot = this.tmpV1.y
        bestBottomNormal = f.normal
      }
    }
    if (!bestBottomNormal) return
    const worldBottom = this.tmpV1.copy(bestBottomNormal).applyQuaternion(d.quat)
    // 目標是讓 worldBottom 對齊 (0, -1, 0)
    this.tmpV2.set(0, -1, 0)
    const axis = this.tmpV3.crossVectors(worldBottom, this.tmpV2)
    const sinAngle = axis.length()
    if (sinAngle > 1e-4) {
      axis.divideScalar(sinAngle)
      // 柔和重力傾倒扭矩：越接近平放越溫順收尾
      const torqueStrength = 26 * Math.min(1, sinAngle * 2.2)
      d.angVel.addScaledVector(axis, torqueStrength * dt)
    }
  }

  private stepPhysics(dt: number) {
    const substeps = 4
    const h = dt / substeps
    const invMass = 1.0

    for (let s = 0; s < substeps; s++) {
      // 1. 單顆重力、積分與桌面／圍牆多面體碰撞
      for (const d of this.activeDice) {
        if (!d.spawned) continue
        if (d.settled) continue

        const invInertia = 1 / (0.36 * d.radius * d.radius)

        d.vel.y -= GRAVITY * h
        d.pos.addScaledVector(d.vel, h)

        // 四元數角速度積分
        const omegaLen = d.angVel.length()
        if (omegaLen > 1e-5) {
          this.tmpV1.copy(d.angVel).divideScalar(omegaLen)
          this.tmpQ.setFromAxisAngle(this.tmpV1, omegaLen * h)
          d.quat.premultiply(this.tmpQ).normalize()
        }

        // 多面體頂點 vs 桌面平面碰撞檢測
        let minY = Infinity
        let contactCount = 0
        const avgContact = this.tmpV2.set(0, 0, 0)
        for (const lv of d.localVertices) {
          this.tmpV1.copy(lv).applyQuaternion(d.quat).add(d.pos)
          if (this.tmpV1.y < minY) minY = this.tmpV1.y
          if (this.tmpV1.y <= this.surfaceY + 0.008) {
            avgContact.add(this.tmpV1)
            contactCount++
          }
        }

        if (minY < this.surfaceY && contactCount > 0) {
          avgContact.divideScalar(contactCount)
          const penetration = this.surfaceY - minY
          d.pos.y += penetration

          // r = 接觸點相對質心
          const r = this.tmpV1.copy(avgContact).sub(d.pos)
          // 接觸點速度 = v + ω × r
          const vContact = this.tmpV3.crossVectors(d.angVel, r).add(d.vel)
          const vn = vContact.y

          const pan = THREE.MathUtils.clamp(d.pos.x / 4.2, -0.55, 0.55)
          let playedHardHit = false
          if (vn < 0) {
            const impact = -vn
            // 真實物理驅動砸桌／彈跳音效（每顆冷卻 + 全局節流避免多顆疊加爆音）
            if (impact >= 0.72) {
              const dtDie = this.elapsed - d.lastHitSfxAt
              const dtGlobal = this.elapsed - this.lastGlobalHitSfxAt
              if (dtDie >= 0.042 && dtGlobal >= 0.014) {
                const intensity = THREE.MathUtils.clamp((impact - 0.45) / 8.2, 0.14, 1.0)
                playAttackDiceTableHit(intensity, d.soundMaterial, pan)
                d.lastHitSfxAt = this.elapsed
                d.lastRollTickAt = this.elapsed
                this.lastGlobalHitSfxAt = this.elapsed
                playedHardHit = true
              }
            }

            const e = Math.abs(vn) < 0.85 ? 0 : RESTITUTION
            const rCrossN = this.tmpV4.crossVectors(r, this.upAxis)
            const denom = invMass + rCrossN.lengthSq() * invInertia
            const jn = (-(1 + e) * vn) / denom

            // 法向反彈脈衝
            d.vel.y += jn * invMass
            d.angVel.addScaledVector(rCrossN, jn * invInertia)

            // 切向庫侖摩擦脈衝（帶動逼真的桌面翻滾）
            const vtX = vContact.x
            const vtZ = vContact.z
            const vtLen = Math.hypot(vtX, vtZ)
            if (vtLen > 1e-4) {
              const tDir = this.tmpV4.set(vtX / vtLen, 0, vtZ / vtLen)
              const rCrossT = new THREE.Vector3().crossVectors(r, tDir)
              const denomT = invMass + rCrossT.lengthSq() * invInertia
              let jt = -vtLen / denomT
              const maxJt = jn * FRICTION
              jt = THREE.MathUtils.clamp(jt, -maxJt, maxJt)
              d.vel.addScaledVector(tDir, jt * invMass)
              d.angVel.addScaledVector(rCrossT, jt * invInertia)
            }
          }

          // 貼桌滾動翻面時的輕巧稜邊磕碰聲（隨角速度自然放緩收尾）
          if (!playedHardHit) {
            const vtSpeed = Math.hypot(vContact.x, vContact.z)
            if (omegaLen > 1.75 || vtSpeed > 0.45) {
              const tickGap = THREE.MathUtils.clamp(0.28 / Math.max(1.75, omegaLen), 0.052, 0.145)
              if (this.elapsed - d.lastRollTickAt >= tickGap && this.elapsed - d.lastHitSfxAt >= 0.048) {
                const rollIntensity = THREE.MathUtils.clamp((omegaLen / 11 + vtSpeed / 4.8) * 0.52, 0.1, 0.78)
                playAttackDiceRollTick(rollIntensity, d.soundMaterial, pan)
                d.lastRollTickAt = this.elapsed
              }
            }
          }

          // 貼桌時的滾動與空氣阻尼
          d.vel.x *= Math.exp(-3.4 * h)
          d.vel.z *= Math.exp(-3.4 * h)
          d.angVel.multiplyScalar(Math.exp(-3.2 * h))

          // 當速度已降低時施加溫和底面傾倒扭矩，避免卡在稜角上
          if (d.vel.lengthSq() < 2.5 && d.angVel.lengthSq() < 28) {
            this.applyGentleRestTorque(d, h)
          }
        } else {
          // 空中微阻尼
          d.vel.multiplyScalar(Math.exp(-0.22 * h))
          d.angVel.multiplyScalar(Math.exp(-0.25 * h))
        }

        // 桌面隱形圍牆碰撞（確保骰子永不飛出視野外或撞進右側行動欄）
        const pad = d.radius * 0.92
        let wallImpact = 0
        if (d.pos.x < this.bounds.minX + pad) {
          d.pos.x = this.bounds.minX + pad
          if (d.vel.x < 0) {
            wallImpact = Math.max(wallImpact, -d.vel.x)
            d.vel.x = -d.vel.x * WALL_RESTITUTION
          }
          d.angVel.z += d.vel.x * 0.6
        } else if (d.pos.x > this.bounds.maxX - pad) {
          d.pos.x = this.bounds.maxX - pad
          if (d.vel.x > 0) {
            wallImpact = Math.max(wallImpact, d.vel.x)
            d.vel.x = -d.vel.x * WALL_RESTITUTION
          }
          d.angVel.z -= d.vel.x * 0.6
        }
        if(this.meta?.storyThrow && d.pos.z < this.meta.storyThrow.halfHeight-pad-.2)
          this.bounds.maxZ=this.meta.storyThrow.halfHeight-.15
        if (d.pos.z < this.bounds.minZ + pad) {
          d.pos.z = this.bounds.minZ + pad
          if (d.vel.z < 0) {
            wallImpact = Math.max(wallImpact, -d.vel.z)
            d.vel.z = -d.vel.z * WALL_RESTITUTION
          }
          d.angVel.x -= d.vel.z * 0.6
        } else if (d.pos.z > this.bounds.maxZ - pad) {
          d.pos.z = this.bounds.maxZ - pad
          if (d.vel.z > 0) {
            wallImpact = Math.max(wallImpact, d.vel.z)
            d.vel.z = -d.vel.z * WALL_RESTITUTION
          }
          d.angVel.x += d.vel.z * 0.6
        }
        if (wallImpact > 1.2 && this.elapsed - d.lastHitSfxAt >= 0.05 && this.elapsed - this.lastGlobalHitSfxAt >= 0.018) {
          const pan = THREE.MathUtils.clamp(d.pos.x / 4.2, -0.55, 0.55)
          playAttackDiceTableHit(THREE.MathUtils.clamp(wallImpact / 10, 0.14, 0.52), d.soundMaterial, pan)
          d.lastHitSfxAt = this.elapsed
          this.lastGlobalHitSfxAt = this.elapsed
        }
      }

      // 2. 骰子與骰子間的真實彈性互撞與分離（多顆全掉下來時噼里啪啦散開）
      for (let i = 0; i < this.activeDice.length; i++) {
        const a = this.activeDice[i]!
        if (!a.spawned) continue
        for (let j = i + 1; j < this.activeDice.length; j++) {
          const b = this.activeDice[j]!
          if (!b.spawned) continue
          const diff = this.tmpV1.subVectors(b.pos, a.pos)
          const distSq = diff.lengthSq()
          const minDist = (a.radius + b.radius) * 0.94
          if (distSq < minDist * minDist) {
            const dist = Math.sqrt(Math.max(1e-6, distSq))
            const normal = dist > 1e-4 ? diff.divideScalar(dist) : this.tmpV1.set(1, 0, 0)
            const overlap = minDist - dist
            // 分離（若一方已停穩，若碰撞夠大也可稍微撞動它）
            const push = overlap * 0.52
            a.pos.addScaledVector(normal, -push)
            b.pos.addScaledVector(normal, push)

            const relVel = this.tmpV2.subVectors(b.vel, a.vel)
            const vn = relVel.dot(normal)
            if (vn < 0) {
              const jImp = (-(1 + DIE_DIE_RESTITUTION) * vn) * 0.5
              a.vel.addScaledVector(normal, -jImp)
              b.vel.addScaledVector(normal, jImp)
              // 輕微角動量攪動
              a.angVel.x += normal.z * jImp * 2.2
              a.angVel.z -= normal.x * jImp * 2.2
              b.angVel.x -= normal.z * jImp * 2.2
              b.angVel.z += normal.x * jImp * 2.2
              if (jImp > 0.35) {
                a.settled = false; a.stillTime = 0
                b.settled = false; b.stillTime = 0
              }
              if (jImp > 0.42 && this.elapsed - this.lastGlobalClackSfxAt >= 0.022) {
                const pan = THREE.MathUtils.clamp((a.pos.x + b.pos.x) * 0.5 / 4.2, -0.55, 0.55)
                playAttackDiceClack(THREE.MathUtils.clamp((jImp - 0.3) / 4.6, 0.16, 1.0), pan)
                this.lastGlobalClackSfxAt = this.elapsed
              }
            }
          }
        }
      }
    }
  }

  /** 將一顆幾乎靜止的骰子乾淨貼合到它當前朝向最接近的底面，並記錄最終點數 */
  private snapDieFlat(d: ActiveDie) {
    let minDot = Infinity
    let bestBottom: THREE.Vector3 | null = null
    for (const f of d.faces) {
      this.tmpV1.copy(f.normal).applyQuaternion(d.quat)
      if (this.tmpV1.y < minDot) {
        minDot = this.tmpV1.y
        bestBottom = f.normal
      }
    }
    if (bestBottom) {
      const worldBottom = this.tmpV1.copy(bestBottom).applyQuaternion(d.quat).normalize()
      this.tmpQ.setFromUnitVectors(worldBottom, this.tmpV2.set(0, -1, 0))
      d.quat.premultiply(this.tmpQ).normalize()
    }
    let minY = Infinity
    for (const lv of d.localVertices) {
      this.tmpV1.copy(lv).applyQuaternion(d.quat).add(d.pos)
      if (this.tmpV1.y < minY) minY = this.tmpV1.y
    }
    d.pos.y += this.surfaceY - minY
    d.vel.set(0, 0, 0)
    d.angVel.set(0, 0, 0)
    d.settled = true
    d.rolledValue = this.readDieFace(d)
  }

  /** 每幀更新物理並同步主 3D 相機繪製 */
  updateAndRender(camera: THREE.Camera, rawDt: number) {
    if (this.phase === 'idle') return

    const speedMult = this.meta?.speed === 2 ? 1.48 : 1.0
    const dt = Math.min(rawDt, 0.065) * speedMult
    this.elapsed += dt

    if (this.phase === 'rolling') {
      for (const d of this.activeDice) {
        if (!d.spawned && this.elapsed >= d.spawnDelay) {
          d.spawned = true
          d.mesh.visible = true
          d.shadow.visible = true
        }
      }

      this.stepPhysics(dt)

      // 檢查是否全部滾停
      let allSettled = true
      const forceTimeout = this.elapsed > 2.05
      for (const d of this.activeDice) {
        if (!d.spawned) {
          allSettled = false
          continue
        }
        if (d.settled) continue

        let minY = Infinity
        for (const lv of d.localVertices) {
          this.tmpV1.copy(lv).applyQuaternion(d.quat).add(d.pos)
          if (this.tmpV1.y < minY) minY = this.tmpV1.y
        }
        const nearFloor = Math.abs(minY - this.surfaceY) < 0.07
        if ((nearFloor && d.vel.lengthSq() < 0.045 && d.angVel.lengthSq() < 0.22) || forceTimeout) {
          d.stillTime += dt
          if (d.stillTime >= 0.11 || forceTimeout) {
            this.snapDieFlat(d)
          } else {
            allSettled = false
          }
        } else {
          d.stillTime = 0
          allSettled = false
        }
      }

      if (allSettled) {
        this.phase = 'settled'
        this.settledAt = this.elapsed
        this.currentValues = this.activeDice.map((d) => d.rolledValue)
        this.damageSummary = this.meta?.resolveDamage
          ? this.meta.resolveDamage(this.currentValues.slice())
          : null
        playAttackDiceSettle(!!this.meta?.crit, this.activeDice.length)
      }
    } else if (this.phase === 'settled') {
      // 停穩後讓玩家看清楚桌上的骰子點數與羊皮紙算式，再把真實數值交回戰鬥引擎結算傷害
      const holdDur = this.meta?.speed === 2 ? 0.72 : 1.15
      if (!this.resolvedOutcome && this.elapsed - this.settledAt >= holdDur) {
        this.resolvedOutcome = true
        const outcome: AttackDiceRollOutcome = {
          values: this.currentValues.slice(),
          total: this.currentValues.reduce((a, b) => a + b, 0),
        }
        const cb = this.resolvePending
        this.resolvePending = null
        cb?.(outcome)
        // 骰子再安靜躺在桌上陪伴攻擊特效 0.55 秒後淡出收走
        this.fadeStart = this.elapsed + (this.meta?.speed === 2 ? 0.35 : 0.55)
        this.phase = 'fading'
      }
    } else if (this.phase === 'fading') {
      if (this.elapsed >= this.fadeStart) {
        const fadeDur = 0.36
        const p = THREE.MathUtils.clamp((this.elapsed - this.fadeStart) / fadeDur, 0, 1)
        this.opacity = 1 - p
        if (p >= 1) {
          this.clearActiveMeshes()
          this.phase = 'idle'
          this.meta = null
          this.currentValues = []
          this.currentSides = []
          this.currentStyles = []
          this.currentSkins = []
          this.damageSummary = null
          if (this.ownsRenderer) this.renderer.clear()
          return
        }
      }
    }

    // 同步 Three.js 網格與桌面接觸陰影
    for (const d of this.activeDice) {
      if (!d.spawned) continue
      d.mesh.position.copy(d.pos)
      d.mesh.quaternion.copy(d.quat)

      for (const fe of d.fadeEntries) {
        fe.mat.opacity = fe.baseOpacity * this.opacity
      }

      const h = Math.max(0, d.pos.y - this.surfaceY - d.radius * 0.5)
      d.shadow.position.set(d.pos.x + h * 0.14, this.surfaceY + 0.006, d.pos.z - h * 0.08)
      const sScale = 1 + Math.min(1.4, h * 0.24)
      d.shadow.scale.setScalar(sScale)
      ;(d.shadow.material as THREE.MeshBasicMaterial).opacity =
        Math.max(0.08, 0.78 - h * 0.16) * this.opacity
    }

    if (this.ownsRenderer) {
      this.renderer.render(this.scene, camera)
    } else {
      // 共享主場景 WebGLRenderer 模式（手機 3D 戰鬥）：零新增 WebGL Context，僅清深度緩衝直接疊畫 3D 攻擊骰
      const prevAutoClear = this.renderer.autoClear
      this.renderer.autoClear = false
      this.renderer.clearDepth()
      this.renderer.render(this.scene, camera)
      this.renderer.autoClear = prevAutoClear
    }
  }

  /** 將當前桌上骰子群的世界座標投影至視口螢幕像素，驅動黃銅四角框與拴繩羊皮紙標籤 */
  getTelemetry(camera: THREE.Camera, width: number, height: number, offsetX = 0, offsetY = 0): AttackDiceTelemetry {
    if (this.phase === 'idle' || !this.activeDice.length) {
      return {
        active: false,
        phase: 'idle',
        box: { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 },
        values: [],
        sides: [],
        styles: [],
        skins: [],
        total: 0,
        damageSummary: null,
        meta: null,
        opacity: 0,
      }
    }

    let minX = Infinity
    let minY = Infinity
    let maxX = -Infinity
    let maxY = -Infinity
    let anyVisible = false

    const proj = this.tmpV1
    for (const d of this.activeDice) {
      if (!d.spawned) continue
      anyVisible = true
      const r = d.radius * 1.05
      const offsets: [number, number, number][] = [
        [-r, -r, -r], [r, -r, -r], [-r, r, -r], [r, r, -r],
        [-r, -r, r], [r, -r, r], [-r, r, r], [r, r, r],
      ]
      for (const [ox, oy, oz] of offsets) {
        proj.set(d.pos.x + ox, d.pos.y + oy, d.pos.z + oz).project(camera)
        const sx = (proj.x + 1) * width * 0.5
        const sy = (1 - proj.y) * height * 0.5
        if (sx < minX) minX = sx
        if (sx > maxX) maxX = sx
        if (sy < minY) minY = sy
        if (sy > maxY) maxY = sy
      }
    }

    if (!anyVisible || !Number.isFinite(minX)) {
      const cx = width * 0.44
      const cy = height * 0.52
      minX = cx - 56; maxX = cx + 56; minY = cy - 56; maxY = cy + 56
    }

    // 留出精緻呼吸邊距並夾限在畫面安全區內
    const pad = this.phase === 'rolling' ? 16 : 8
    const left = THREE.MathUtils.clamp(minX - pad, 18, width - 110)
    const top = THREE.MathUtils.clamp(minY - pad, 64, height - 110)
    const right = THREE.MathUtils.clamp(maxX + pad, left + 74, width - 18)
    const bottom = THREE.MathUtils.clamp(maxY + pad, top + 74, height - 18)

    return {
      active: true,
      phase: this.phase,
      box: {
        left: left + offsetX,
        top: top + offsetY,
        right: right + offsetX,
        bottom: bottom + offsetY,
        width: right - left,
        height: bottom - top,
      },
      values: this.currentValues,
      sides: this.currentSides,
      styles: this.currentStyles,
      skins: this.currentSkins,
      total: this.currentValues.reduce((a, b) => a + b, 0),
      damageSummary: this.damageSummary,
      meta: this.meta,
      opacity: this.opacity,
    }
  }

  dispose() {
    this.cancel()
    for (const tpl of this.templateCache.values()) {
      disposeLuxuryDieTemplate(tpl.visual, tpl.baseGeometry)
      tpl.baseGeometry.dispose()
      tpl.visual.edgeGeometry.dispose()
    }
    this.templateCache.clear()
    this.shadowTex.dispose()
    this.envTex.dispose()
    if (this.ownsRenderer) {
      this.renderer.dispose()
      this.domElement.remove()
    }
  }
}
