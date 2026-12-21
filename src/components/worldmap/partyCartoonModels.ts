import * as THREE from 'three'
import type { CharOutfitContext } from '@/engine/charOutfits'
import { namedNpcById } from '@/engine/data'
import { charSpriteUrl, resolveCharSpriteId } from '@/components/ui/charSprites'
import type { HeroDirection, HeroPose } from '@/components/ui/heroSprites'
import { orderPartyForMap } from '@/stores/partyControl'

export const MAX_VISUAL_PARTY = 4

export interface PartyVisualMember {
  id: string
  name: string
  race: string
  classId: string
  isPlayer?: boolean
  gender?: string
  appearance?: string
  /** 遊戲內建高清像素卡通立繪精靈 ID（主角為 hero、琥珀為 npc_amber、隊友依職業／身分對應） */
  spriteId: string
}

/**
 * 將遊戲隊伍（state.party）轉換為大世界／小地圖行軍小隊視覺描述：
 * - 支援依指定主控領隊排序（未指定時主角排首位）
 * - followEnabled 為 false 時僅保留主控領隊本人
 * - 隊伍裡有多少在隊隊友跟多少個（最多 4 人），各自直接採用遊戲內建的像素卡通形象
 */
export function extractPartyVisualMembers(
  party:
    | readonly {
        id: string
        name: string
        race: string
        class: string
        isPlayer?: boolean
        gender?: string
        appearance?: string
        tags?: readonly string[]
        status?: readonly string[]
      }[]
    | undefined
    | null,
  opts?: { leaderId?: string | null; followEnabled?: boolean; outfitContext?: CharOutfitContext },
): PartyVisualMember[] {
  if (!party || party.length === 0) return []
  const ordered = orderPartyForMap(
    party,
    opts?.leaderId,
    opts?.followEnabled ?? true,
    MAX_VISUAL_PARTY,
  )
  return ordered.map((m) => {
    const npc = namedNpcById(m.id)
    const gender = m.gender || npc?.gender
    const tags = m.tags?.length ? m.tags : npc?.tags
    const spriteId = resolveCharSpriteId({
      id: m.isPlayer ? undefined : m.id,
      role: m.isPlayer ? 'pc' : 'party',
      classId: m.class || npc?.class,
      gender,
      kind: npc?.kind,
      tags,
      keeper: npc?.keeper,
      occupation: npc?.occupation,
      outfitContext: opts?.outfitContext,
    })
    return {
      id: m.id,
      name: m.name,
      race: m.race,
      classId: m.class,
      isPlayer: !!m.isPlayer,
      gender,
      appearance: m.appearance || npc?.appearance,
      spriteId,
    }
  })
}

export interface CartoonAdventurerRig {
  group: THREE.Group
  memberKey: string
  spriteId: string
  sprite: THREE.Sprite
  animate: (
    tSec: number,
    speedFactor: number,
    phaseOffset: number,
    alert: boolean,
    heading?: number,
    camYaw?: number,
  ) => void
  dispose: () => void
}

export function partyMemberSignature(member: PartyVisualMember): string {
  return [
    member.id,
    member.spriteId,
    member.race,
    member.classId,
    member.isPlayer ? '1' : '0',
    member.gender ?? '',
  ].join('|')
}

const spriteTextureCache = new Map<string, THREE.Texture>()
const loadedSpriteTextures = new WeakSet<THREE.Texture>()
const pendingSpriteCallbacks = new Map<string, Set<() => void>>()
let sharedLoader: THREE.TextureLoader | null = null
let sharedFallbackTex: THREE.DataTexture | null = null
let sharedShadowGeo: THREE.CircleGeometry | null = null
let sharedShadowMat: THREE.MeshBasicMaterial | null = null

function getSharedShadowResources(): { geo: THREE.CircleGeometry; mat: THREE.MeshBasicMaterial } {
  if (!sharedShadowGeo) {
    sharedShadowGeo = new THREE.CircleGeometry(0.4, 20)
  }
  if (!sharedShadowMat) {
    sharedShadowMat = new THREE.MeshBasicMaterial({
      color: '#140e08',
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    })
  }
  return { geo: sharedShadowGeo, mat: sharedShadowMat }
}

function getFallbackTexture(): THREE.DataTexture {
  if (!sharedFallbackTex) {
    const px = new Uint8Array([255, 255, 255, 255])
    const tex = new THREE.DataTexture(px, 1, 1, THREE.RGBAFormat)
    tex.colorSpace = THREE.SRGBColorSpace
    tex.magFilter = THREE.NearestFilter
    tex.minFilter = THREE.NearestFilter
    tex.needsUpdate = true
    loadedSpriteTextures.add(tex)
    sharedFallbackTex = tex
  }
  return sharedFallbackTex
}

function canLoadBrowserTextures(): boolean {
  return typeof window !== 'undefined' && typeof Image !== 'undefined' && !('happyDOM' in window)
}

function requestSpriteTexture(
  spriteId: string,
  pose: HeroPose,
  onReady?: () => void,
): { tex: THREE.Texture; ready: boolean } {
  const url = charSpriteUrl(spriteId, pose)
  const cached = spriteTextureCache.get(url)
  if (cached) {
    if (loadedSpriteTextures.has(cached)) {
      return { tex: cached, ready: true }
    }
    if (onReady) {
      let cbs = pendingSpriteCallbacks.get(url)
      if (!cbs) {
        cbs = new Set()
        pendingSpriteCallbacks.set(url, cbs)
      }
      cbs.add(onReady)
    }
    return { tex: cached, ready: false }
  }

  if (!canLoadBrowserTextures()) {
    const fallback = getFallbackTexture()
    spriteTextureCache.set(url, fallback)
    return { tex: fallback, ready: true }
  }

  if (!sharedLoader) sharedLoader = new THREE.TextureLoader()
  if (onReady) {
    let cbs = pendingSpriteCallbacks.get(url)
    if (!cbs) {
      cbs = new Set()
      pendingSpriteCallbacks.set(url, cbs)
    }
    cbs.add(onReady)
  }
  const tex = sharedLoader.load(
    url,
    (loaded) => {
      loaded.needsUpdate = true
      loadedSpriteTextures.add(loaded)
      const cbs = pendingSpriteCallbacks.get(url)
      pendingSpriteCallbacks.delete(url)
      if (cbs) {
        for (const cb of cbs) cb()
      }
    },
    undefined,
    () => {
      pendingSpriteCallbacks.delete(url)
    },
  )
  tex.colorSpace = THREE.SRGBColorSpace
  tex.magFilter = THREE.NearestFilter
  tex.minFilter = THREE.LinearFilter
  tex.generateMipmaps = false
  tex.wrapS = THREE.ClampToEdgeWrapping
  tex.wrapT = THREE.ClampToEdgeWrapping
  spriteTextureCache.set(url, tex)
  return { tex, ready: false }
}

/** 依世界前進朝向 heading 與鏡頭水平偏角 camYaw，換算成螢幕四方向（上／下／左／右） */
export function resolveScreenDirection(heading: number, camYaw = 0): HeroDirection {
  const rel = heading - camYaw
  const sx = Math.sin(rel)
  const sy = Math.cos(rel)
  if (Math.abs(sx) >= Math.abs(sy) * 0.72) {
    return sx >= 0 ? 'right' : 'left'
  }
  return sy >= 0 ? 'down' : 'up'
}

/**
 * 建立 3D 大世界地圖專用的「高清像素卡通立繪」行軍角色：
 * 直接採用遊戲內建的透明像素卡通精靈（主角 hero、琥珀 npc_amber、各職業隊友立繪），
 * 不做生硬 3D 幾何建模，搭配腳下柔光接觸陰影、四方向鏡頭相對轉向與生動邁步彈性動畫！
 */
export function createCartoonAdventurer(
  member: Pick<PartyVisualMember, 'id' | 'name' | 'race' | 'classId' | 'isPlayer' | 'gender' | 'appearance'> & {
    spriteId?: string
  },
): CartoonAdventurerRig {
  const npc = namedNpcById(member.id)
  const spriteId =
    member.spriteId ||
    resolveCharSpriteId({
      id: member.isPlayer ? undefined : member.id,
      role: member.isPlayer ? 'pc' : 'party',
      classId: member.classId || npc?.class,
      gender: member.gender || npc?.gender,
      kind: npc?.kind,
      tags: npc?.tags,
      keeper: npc?.keeper,
      occupation: npc?.occupation,
    })

  // 按需懶載入姿態貼圖：建立時僅載入初始姿態，切方向時首次請求才載入，載入期間維持舊貼圖零閃黑
  const readyPoseTextures: Partial<Record<HeroPose, THREE.Texture>> = {}
  const initialPose: HeroPose = 'idle_right'
  let disposed = false
  let desiredPose: HeroPose = initialPose

  const group = new THREE.Group()
  group.name = `party_sprite_${member.id || member.name}`

  const baseSize = member.isPlayer ? 1.72 : 1.62
  const shadowScaleBase = member.isPlayer ? 1.1 : 1.0
  const { geo: shadowGeo, mat: shadowMat } = getSharedShadowResources()
  const shadowDisc = new THREE.Mesh(shadowGeo, shadowMat)
  shadowDisc.rotation.x = -Math.PI / 2
  shadowDisc.position.y = 0.025
  shadowDisc.scale.set(1.15 * shadowScaleBase, 0.76 * shadowScaleBase, 1)
  group.add(shadowDisc)

  const spriteMat = new THREE.SpriteMaterial({
    map: getFallbackTexture(),
    transparent: true,
    alphaTest: 0.25,
    depthTest: true,
    depthWrite: true,
  })
  const initReq = requestSpriteTexture(spriteId, initialPose, () => {
    if (disposed) return
    readyPoseTextures[initialPose] = initReq.tex
    if (desiredPose === initialPose && spriteMat.map !== initReq.tex) {
      spriteMat.map = initReq.tex
      spriteMat.needsUpdate = true
    }
  })
  if (initReq.ready) {
    readyPoseTextures[initialPose] = initReq.tex
  }
  spriteMat.map = initReq.tex

  const sprite = new THREE.Sprite(spriteMat)
  // center.y 稍微抬到像素鞋底位置，讓角色腳步穩穩踩在官道與陰影正中央
  sprite.center.set(0.5, 0.09)
  sprite.scale.set(baseSize, baseSize, 1)
  sprite.position.set(0, 0.02, 0)
  sprite.userData.spriteId = spriteId
  group.add(sprite)

  let lastSide: 'left' | 'right' = 'right'

  function setPose(pose: HeroPose) {
    if (pose === desiredPose) return
    desiredPose = pose
    const cachedReady = readyPoseTextures[pose]
    if (cachedReady) {
      if (spriteMat.map !== cachedReady) {
        spriteMat.map = cachedReady
        spriteMat.needsUpdate = true
      }
      return
    }
    const req = requestSpriteTexture(spriteId, pose, () => {
      if (disposed) return
      readyPoseTextures[pose] = req.tex
      if (desiredPose === pose && spriteMat.map !== req.tex) {
        spriteMat.map = req.tex
        spriteMat.needsUpdate = true
      }
    })
    if (req.ready) {
      readyPoseTextures[pose] = req.tex
      if (spriteMat.map !== req.tex) {
        spriteMat.map = req.tex
        spriteMat.needsUpdate = true
      }
    }
  }

  function animate(
    tSec: number,
    speedFactor: number,
    phaseOffset: number,
    alert: boolean,
    heading = Math.PI / 2,
    camYaw = 0,
  ) {
    const dir = resolveScreenDirection(heading, camYaw)
    if (dir === 'left' || dir === 'right') lastSide = dir

    const moving = speedFactor > 0.01
    if (alert && !moving) {
      setPose(lastSide === 'left' ? 'battle_left' : 'battle_right')
      const pulse = Math.sin(tSec * 5.2 + phaseOffset)
      sprite.position.y = 0.02 + Math.max(0, pulse) * 0.035
      spriteMat.rotation = 0
      const breath = 1 + pulse * 0.018
      sprite.scale.set(baseSize * breath, baseSize * breath, 1)
      shadowDisc.scale.set(1.16 * shadowScaleBase, 0.76 * shadowScaleBase, 1)
      return
    }

    if (moving) {
      // 清脆的像素小步跑節奏：交替 walk_* 與 idle_*，帶輕快彈性跳步與微微搖擺
      const stride = tSec * (6.8 + speedFactor * 3.8) + phaseOffset
      const stepWave = Math.sin(stride)
      const pose: HeroPose = stepWave >= 0 ? (`walk_${dir}` as HeroPose) : (`idle_${dir}` as HeroPose)
      setPose(pose)

      const hop = Math.abs(stepWave) * 0.1 * Math.min(1, speedFactor + 0.25)
      sprite.position.y = 0.02 + hop
      spriteMat.rotation = stepWave * 0.048 * Math.min(1, speedFactor + 0.2)

      const squash = 1 + Math.abs(stepWave) * 0.032
      sprite.scale.set(baseSize / Math.sqrt(squash), baseSize * squash, 1)
      const shadowShrink = (1 - hop * 1.1) * shadowScaleBase
      shadowDisc.scale.set(1.15 * shadowShrink, 0.76 * shadowShrink, 1)
    } else {
      setPose(`idle_${dir}` as HeroPose)
      const breath = Math.sin(tSec * 2.5 + phaseOffset)
      sprite.position.y = 0.02
      spriteMat.rotation = 0
      sprite.scale.set(baseSize, baseSize * (1 + breath * 0.018), 1)
      shadowDisc.scale.set(1.15 * shadowScaleBase, 0.76 * shadowScaleBase, 1)
    }
  }

  function dispose() {
    disposed = true
    spriteMat.dispose()
  }

  return {
    group,
    memberKey: partyMemberSignature({
      id: member.id,
      name: member.name,
      race: member.race,
      classId: member.classId,
      isPlayer: member.isPlayer,
      gender: member.gender,
      appearance: member.appearance,
      spriteId,
    }),
    spriteId,
    sprite,
    animate,
    dispose,
  }
}
