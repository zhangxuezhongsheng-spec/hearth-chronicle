// 桌遊大廳海圖右下角的三顆典藏展示骰子：
// 預設呈現經典三套（緋紅鎏金 D20 + 月白聖玉 D6 + 黑曜鎏金 D6），
// 並會隨玩家在「骰子工坊」為武器／技能／附傷三槽位自訂的皮膚即時切換展示！

import * as THREE from 'three'
import { DEFAULT_DICE_LOADOUT, type DiceSkinId, type DiceSlotLoadout } from '@/engine/diceSkins'
import {
  buildLuxuryDieVisualTemplate,
  extractStandardPolyFaces,
  instantiateLuxuryDie,
} from './diceVisuals3D'

function makeContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas')
  c.width = 128
  c.height = 128
  const ctx = c.getContext('2d')!
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 60)
  g.addColorStop(0, 'rgba(10, 6, 3, 0.56)')
  g.addColorStop(0.55, 'rgba(12, 7, 3, 0.24)')
  g.addColorStop(1, 'rgba(12, 7, 3, 0)')
  ctx.fillStyle = g
  ctx.fillRect(0, 0, 128, 128)
  const tex = new THREE.CanvasTexture(c)
  tex.needsUpdate = true
  return tex
}

function addContactShadow(parent: THREE.Group, tex: THREE.Texture, x: number, z: number, radius: number) {
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(radius * 2.35, radius * 2.35),
    new THREE.MeshBasicMaterial({
      map: tex,
      transparent: true,
      depthWrite: false,
      opacity: 0.9,
    }),
  )
  mesh.rotation.x = -Math.PI / 2
  mesh.position.set(x, 0.005, z)
  parent.add(mesh)
}

/** 構造一顆指定面數與皮膚的靜態陳列骰，並將指定點數面精準朝上、底面穩穩貼合桌面 y = 0 */
function buildDisplayDie(
  sides: 6 | 20,
  radius: number,
  skinId: DiceSkinId,
  topFaceValue: number,
  yawRad: number,
): THREE.Group {
  const holder = new THREE.Group()
  const extracted = extractStandardPolyFaces(sides, radius)
  const tpl = buildLuxuryDieVisualTemplate(
    extracted.faces,
    sides,
    extracted.actualRadius,
    skinId,
    extracted.baseGeometry,
    extracted.edgeGeometry,
  )
  const inst = instantiateLuxuryDie(tpl)
  const root = inst.root

  const targetFace = extracted.faces.find((f) => f.value === topFaceValue) ?? extracted.faces[0]!
  const alignQuat = new THREE.Quaternion().setFromUnitVectors(
    targetFace.normal.clone().normalize(),
    new THREE.Vector3(0, 1, 0),
  )
  const yawQuat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yawRad)
  root.quaternion.copy(yawQuat).multiply(alignQuat)

  let minY = Infinity
  const tmp = new THREE.Vector3()
  for (const v of extracted.localVertices) {
    tmp.copy(v).applyQuaternion(root.quaternion)
    if (tmp.y < minY) minY = tmp.y
  }
  root.position.y = -minY

  holder.add(root)
  return holder
}

function applyEnvMapToGroup(group: THREE.Object3D, envMap?: THREE.Texture | null) {
  if (!envMap) return
  group.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material]
      for (const m of mats) {
        if (m instanceof THREE.MeshStandardMaterial) {
          m.envMap = envMap
          m.needsUpdate = true
        }
      }
    }
  })
}

/** 建立酒館桌面右下角的三顆展示骰子群組（對應玩家當前武器／附傷／技能三槽位皮膚） */
export function buildDetailedDiceCluster(
  envMap?: THREE.Texture | null,
  loadout: DiceSlotLoadout = DEFAULT_DICE_LOADOUT,
): THREE.Group {
  const g = new THREE.Group()
  const shadowTex = makeContactShadowTexture()

  // 1. 武器槽 D20（20 號面朝上閃耀）
  const d20Weapon = buildDisplayDie(20, 0.44, loadout.crimson, 20, 0.32)
  d20Weapon.position.set(0, 0, 0)
  g.add(d20Weapon)
  addContactShadow(g, shadowTex, 0, 0, 0.44)

  // 2. 附傷槽 D6（右側：頂面 6）
  const d6Bonus = buildDisplayDie(6, 0.34, loadout.ivory, 6, 0.42)
  d6Bonus.position.set(0.76, 0, 0.18)
  g.add(d6Bonus)
  addContactShadow(g, shadowTex, 0.76, 0.18, 0.39)

  // 3. 技能槽 D6（左側：頂面 5）
  const d6Ability = buildDisplayDie(6, 0.34, loadout.obsidian, 5, -0.58)
  d6Ability.position.set(-0.62, 0, 0.35)
  g.add(d6Ability)
  addContactShadow(g, shadowTex, -0.62, 0.35, 0.39)

  applyEnvMapToGroup(g, envMap)
  return g
}
