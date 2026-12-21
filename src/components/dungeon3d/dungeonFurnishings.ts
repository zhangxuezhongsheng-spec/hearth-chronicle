// 全 30 座地下城高精度多部件 3D 房間裝潢總成庫與文化專屬穹頂構造器（零穿模 + 1:1 物理碰撞 + GI 發光源）
import * as THREE from 'three'
import type { DungeonThemeSpec, PropKind } from '@/engine/dungeonThemes'
import type { Area } from '@/engine/grid'
import type { DungeonRoom, PlannedRoomProp } from '@/engine/dungeonRooms'
import { attachDungeonGiR187, type DungeonGiUniforms } from './dungeonGI'

export interface PropColliderBox {
  ox: number; oy: number; oz: number
  hx: number; hy: number; hz: number
  tall: boolean
}

export interface BuiltRoomFurnishing {
  group: THREE.Group
  colliders: PropColliderBox[]
  emitter?: { wx: number; wz: number; colorHex: string; intensity: number; radiusM: number }
  anim?: (t: number) => void
}

export class FurnishingMaterialBank {
  private readonly cache = new Map<string, THREE.MeshStandardMaterial>()
  constructor(private readonly gi: DungeonGiUniforms, private readonly disposables: { dispose: () => void }[]) {}

  mat(color: string, rough = 0.7, metal = 0.08, emissive?: string, emInt = 0, opacity = 1): THREE.MeshStandardMaterial {
    const key = `${color}|${rough}|${metal}|${emissive ?? ''}|${emInt}|${opacity}`
    let m = this.cache.get(key)
    if (!m) {
      m = new THREE.MeshStandardMaterial({
        color, roughness: rough, metalness: metal,
        emissive: emissive ? new THREE.Color(emissive) : new THREE.Color(0x000000),
        emissiveIntensity: emInt,
        transparent: opacity < 1, opacity,
      })
      if (!emissive && opacity === 1) attachDungeonGiR187(m, this.gi)
      this.cache.set(key, m)
      this.disposables.push(m)
    }
    return m
  }
}

function box(g: THREE.Group, w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, disp: { dispose: () => void }[]) {
  const geo = new THREE.BoxGeometry(w, h, d)
  disp.push(geo)
  const m = new THREE.Mesh(geo, mat)
  m.position.set(x, y, z)
  m.castShadow = true; m.receiveShadow = true
  g.add(m)
  return m
}

function cyl(g: THREE.Group, rt: number, rb: number, h: number, seg: number, x: number, y: number, z: number, mat: THREE.Material, disp: { dispose: () => void }[]) {
  const geo = new THREE.CylinderGeometry(rt, rb, h, seg)
  disp.push(geo)
  const m = new THREE.Mesh(geo, mat)
  m.position.set(x, y, z)
  m.castShadow = true; m.receiveShadow = true
  g.add(m)
  return m
}

export function buildRoomFurnishing(
  slot: PlannedRoomProp,
  theme: DungeonThemeSpec,
  bank: FurnishingMaterialBank,
  disp: { dispose: () => void }[],
): BuiltRoomFurnishing {
  const g = new THREE.Group()
  g.position.set(slot.wx, 0, slot.wz)
  g.rotation.y = slot.yawRad
  const stone = bank.mat(theme.wallPrimary, theme.wallRoughness, 0.06)
  const dark = bank.mat(theme.wallSecondary, 0.82, 0.1)
  const trim = bank.mat(theme.trimColor, 0.35, 0.72)
  const brass = bank.mat('#d4a84f', 0.28, 0.88)
  const iron = bank.mat('#2d3138', 0.4, 0.86)
  const wood = bank.mat('#6e482b', 0.78, 0.04)
  const cloth = bank.mat(theme.carpetMain, 0.9, 0.02)
  const glow = bank.mat(theme.emissiveColor, 0.2, 0.1, theme.emissiveColor, 2.2)
  const flame = bank.mat('#ffd275', 0.1, 0, '#ff9d2e', 2.8)
  const cols: PropColliderBox[] = []
  const pushCol = (hx: number, hy: number, hz: number, tall: boolean, ox = 0, oz = 0) => {
    const c = Math.cos(slot.yawRad), s = Math.sin(slot.yawRad)
    const rx = Math.abs(c) * hx + Math.abs(s) * hz
    const rz = Math.abs(s) * hx + Math.abs(c) * hz
    cols.push({ ox: ox * c + oz * s, oy: hy, oz: -ox * s + oz * c, hx: rx, hy, hz: rz, tall })
  }
  let emitter: BuiltRoomFurnishing['emitter']
  let anim: BuiltRoomFurnishing['anim']
  const k: PropKind = slot.propKind

  if (k === 'stone_altar') {
    box(g, 1.76, 0.16, 0.88, 0, 0.08, 0, dark, disp)
    box(g, 1.52, 0.72, 0.68, 0, 0.52, 0, stone, disp)
    box(g, 1.68, 0.12, 0.82, 0, 0.94, 0, trim, disp)
    box(g, 0.48, 0.02, 0.85, 0, 1.006, 0, cloth, disp)
    box(g, 0.48, 0.54, 0.016, 0, 0.72, 0.422, cloth, disp)
    for (const sx of [-0.56, 0.56]) {
      cyl(g, 0.03, 0.09, 0.44, 8, sx, 1.22, 0, brass, disp)
      box(g, 0.28, 0.03, 0.03, sx, 1.38, 0, brass, disp)
      for (const cx of [-0.12, 0, 0.12]) {
        cyl(g, 0.018, 0.018, 0.12, 6, sx + cx, 1.45, 0, bank.mat('#f5eedc', 0.6, 0), disp)
        cyl(g, 0.004, 0.024, 0.08, 6, sx + cx, 1.55, 0, flame, disp)
      }
    }
    pushCol(0.88, 0.52, 0.44, false)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: '#ffad42', intensity: 1.15, radiusM: 5.5 }
  } else if (k === 'oak_pew') {
    for (const sx of [-0.82, 0.82]) box(g, 0.1, 0.98, 0.62, sx, 0.49, 0, wood, disp)
    box(g, 1.62, 0.07, 0.46, 0, 0.44, 0.04, wood, disp)
    const back = box(g, 1.62, 0.48, 0.06, 0, 0.72, -0.19, wood, disp)
    back.rotation.x = -0.14
    box(g, 1.64, 0.05, 0.08, 0, 0.96, -0.23, trim, disp)
    pushCol(0.86, 0.5, 0.34, false)
  } else if (k === 'gothic_bookshelf') {
    box(g, 1.76, 0.22, 0.68, 0, 0.11, 0, dark, disp)
    for (const sx of [-0.8, 0.8]) box(g, 0.14, 3.1, 0.64, sx, 1.77, 0, wood, disp)
    box(g, 1.62, 3.1, 0.06, 0, 1.77, -0.28, dark, disp)
    for (const sy of [0.88, 1.58, 2.28, 2.98]) {
      box(g, 1.58, 0.06, 0.56, 0, sy, -0.01, wood, disp)
      for (let bi = -5; bi <= 5; bi++) {
        if ((bi + Math.round(sy * 3)) % 4 === 0) continue
        const bc = bi % 2 === 0 ? cloth : bi % 3 === 0 ? trim : bank.mat('#2e4f6e', 0.7, 0.1)
        box(g, 0.09, 0.36 + (Math.abs(bi) % 3) * 0.05, 0.38, bi * 0.12, sy + 0.22, 0.02, bc, disp)
      }
    }
    cyl(g, 0.11, 0.09, 0.36, 10, 0, 1.8, 0.06, glow, disp)
    box(g, 1.84, 0.34, 0.72, 0, 3.48, 0, trim, disp)
    pushCol(0.88, 1.82, 0.36, true)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: theme.emissiveColor, intensity: 0.7, radiusM: 4.2 }
  } else if (k === 'knight_sarcophagus') {
    box(g, 1.78, 0.16, 0.92, 0, 0.08, 0, dark, disp)
    box(g, 1.56, 0.66, 0.74, 0, 0.49, 0, stone, disp)
    box(g, 1.64, 0.16, 0.82, 0, 0.9, 0, trim, disp)
    box(g, 1.24, 0.16, 0.38, 0, 1.06, 0, stone, disp)
    box(g, 0.92, 0.04, 0.08, 0, 1.155, 0, brass, disp)
    box(g, 0.08, 0.04, 0.28, -0.24, 1.155, 0, brass, disp)
    pushCol(0.89, 0.58, 0.46, false)
  } else if (k === 'smuggler_cargo') {
    box(g, 1.72, 0.14, 0.88, 0, 0.07, 0, wood, disp)
    box(g, 0.62, 0.62, 0.62, -0.44, 0.45, -0.05, wood, disp)
    box(g, 0.64, 0.08, 0.64, -0.44, 0.45, -0.05, iron, disp)
    cyl(g, 0.26, 0.29, 0.76, 12, 0.38, 0.52, 0.04, wood, disp)
    cyl(g, 0.28, 0.28, 0.06, 12, 0.38, 0.68, 0.04, iron, disp)
    cyl(g, 0.09, 0.11, 0.26, 8, -0.44, 0.89, 0.08, flame, disp)
    pushCol(0.86, 0.52, 0.44, false)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: '#ffb347', intensity: 0.85, radiusM: 4.5 }
  } else if (k === 'dwarf_minecart') {
    for (const sz of [-0.28, 0.28]) box(g, 1.74, 0.06, 0.07, 0, 0.05, sz, iron, disp)
    box(g, 1.12, 0.58, 0.68, -0.22, 0.52, 0, iron, disp)
    for (const sx of [-0.56, 0.12]) for (const sz of [-0.31, 0.31]) cyl(g, 0.14, 0.14, 0.06, 10, sx, 0.16, sz, brass, disp).rotation.x = Math.PI * 0.5
    cyl(g, 0.34, 0.44, 0.24, 7, -0.22, 0.88, 0, glow, disp)
    cyl(g, 0.22, 0.26, 0.48, 10, 0.58, 0.24, 0.06, wood, disp)
    box(g, 0.46, 0.24, 0.22, 0.58, 0.6, 0.06, iron, disp)
    pushCol(0.86, 0.54, 0.44, false)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: theme.emissiveColor, intensity: 1.0, radiusM: 4.8 }
  }
  else if (k === 'resonance_crystal') {
    cyl(g, 0.56, 0.68, 0.34, 8, 0, 0.17, 0, dark, disp)
    const spire = cyl(g, 0.08, 0.34, 2.95, 6, 0, 1.78, 0, glow, disp)
    cyl(g, 0.04, 0.18, 1.45, 6, -0.32, 0.95, 0.14, glow, disp).rotation.z = 0.24
    cyl(g, 0.04, 0.16, 1.25, 6, 0.3, 0.85, -0.12, glow, disp).rotation.z = -0.22
    const tGeo = new THREE.TorusGeometry(0.56, 0.036, 8, 24); disp.push(tGeo)
    const ring = new THREE.Mesh(tGeo, brass); ring.position.y = 1.95; ring.rotation.x = 1.2; g.add(ring)
    anim = (t) => { ring.rotation.z = t * 0.85; spire.position.y = 1.78 + Math.sin(t * 2.1) * 0.04 }
    pushCol(0.62, 1.65, 0.62, true)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: theme.emissiveColor, intensity: 1.4, radiusM: 6.2 }
  } else if (k === 'titan_monolith') {
    box(g, 1.68, 0.3, 0.86, 0, 0.15, 0, dark, disp)
    box(g, 0.76, 2.75, 0.48, 0, 1.65, 0, stone, disp)
    box(g, 0.22, 1.95, 0.5, 0, 1.65, 0.006, glow, disp)
    for (const sx of [-0.66, 0.66]) {
      const rib = cyl(g, 0.08, 0.16, 2.9, 8, sx, 1.6, 0, bank.mat('#d9d4c7', 0.6, 0.05), disp)
      rib.rotation.z = sx < 0 ? -0.22 : 0.22
    }
    pushCol(0.82, 1.6, 0.44, true)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: theme.emissiveColor, intensity: 1.05, radiusM: 5.2 }
  } else if (k === 'obsidian_magma_basin') {
    cyl(g, 0.86, 0.96, 0.28, 8, 0, 0.14, 0, dark, disp)
    cyl(g, 0.78, 0.84, 0.48, 8, 0, 0.52, 0, bank.mat('#1f1c22', 0.24, 0.22), disp)
    const lava = cyl(g, 0.68, 0.68, 0.08, 12, 0, 0.75, 0, glow, disp)
    anim = (t) => { lava.scale.setScalar(0.97 + Math.sin(t * 3.1) * 0.03) }
    pushCol(0.86, 0.44, 0.86, false)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: theme.emissiveColor, intensity: 1.55, radiusM: 6.4 }
  } else if (k === 'blood_crystal_banner') {
    box(g, 0.96, 0.78, 0.82, 0, 0.39, 0, dark, disp)
    const gem = cyl(g, 0.05, 0.26, 1.15, 6, 0, 1.48, 0, glow, disp)
    for (const sx of [-0.66, 0.66]) {
      cyl(g, 0.035, 0.045, 3.45, 8, sx, 1.72, 0, iron, disp)
      box(g, 0.38, 1.65, 0.024, sx, 2.25, 0.05, cloth, disp)
    }
    anim = (t) => { gem.position.y = 1.48 + Math.sin(t * 2.4) * 0.06; gem.rotation.y = t * 0.7 }
    pushCol(0.76, 1.75, 0.44, true)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: theme.emissiveColor, intensity: 1.25, radiusM: 5.5 }
  } else if (k === 'glass_incubator') {
    cyl(g, 0.68, 0.74, 0.56, 12, 0, 0.28, 0, iron, disp)
    cyl(g, 0.66, 0.66, 0.36, 12, 0, 2.86, 0, brass, disp)
    for (let a = 0; a < 4; a++) {
      const ang = (a * Math.PI) / 2
      cyl(g, 0.03, 0.03, 2.15, 6, Math.cos(ang) * 0.62, 1.62, Math.sin(ang) * 0.62, iron, disp)
    }
    const core = cyl(g, 0.14, 0.24, 1.35, 8, 0, 1.42, 0, glow, disp)
    cyl(g, 0.58, 0.58, 2.12, 14, 0, 1.62, 0, bank.mat('#a8f0ff', 0.08, 0.1, undefined, 0, 0.28), disp)
    anim = (t) => { core.scale.y = 0.95 + Math.sin(t * 2.6) * 0.06 }
    pushCol(0.72, 1.6, 0.72, true)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: theme.emissiveColor, intensity: 1.3, radiusM: 5.6 }
  } else if (k === 'aquarium_wall_tank') {
    box(g, 1.82, 0.58, 0.86, 0, 0.29, 0, dark, disp)
    box(g, 1.82, 0.38, 0.88, 0, 3.88, 0, brass, disp)
    for (const sx of [-0.84, 0.84]) cyl(g, 0.05, 0.05, 3.2, 8, sx, 2.15, 0.36, brass, disp)
    cyl(g, 0.12, 0.24, 1.35, 7, -0.35, 1.25, 0, bank.mat('#ff6b9d', 0.4, 0.05, '#ff5c98', 1.2), disp)
    cyl(g, 0.08, 0.18, 1.65, 7, 0.32, 1.4, -0.08, glow, disp)
    const fish = box(g, 0.28, 0.12, 0.08, 0, 2.2, 0.06, bank.mat('#ffd859', 0.2, 0.2, '#ffc83b', 1.4), disp)
    box(g, 1.68, 3.12, 0.74, 0, 2.14, 0, bank.mat('#36d6ff', 0.06, 0.1, '#1cb8eb', 0.55, 0.34), disp)
    anim = (t) => { fish.position.x = Math.sin(t * 1.4) * 0.52; fish.position.y = 2.2 + Math.cos(t * 2.1) * 0.22 }
    pushCol(0.91, 2.0, 0.44, true)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: '#3ce0ff', intensity: 1.5, radiusM: 6.6 }
  }
  else if (k === 'velvet_stage_divan') {
    box(g, 1.84, 0.14, 0.94, 0, 0.07, 0, dark, disp)
    box(g, 1.56, 0.42, 0.72, 0, 0.35, -0.04, cloth, disp)
    box(g, 1.56, 0.46, 0.14, 0, 0.78, -0.32, cloth, disp)
    for (const sx of [-0.82, 0.82]) for (const sz of [-0.4, 0.4]) cyl(g, 0.03, 0.03, 2.75, 8, sx, 1.45, sz, brass, disp)
    box(g, 1.76, 0.1, 0.88, 0, 2.84, 0, cloth, disp)
    for (const fx of [-0.55, 0, 0.55]) cyl(g, 0.04, 0.05, 0.06, 8, fx, 0.16, 0.42, flame, disp)
    pushCol(0.9, 1.45, 0.46, true)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: theme.emissiveColor, intensity: 1.15, radiusM: 5.2 }
  } else if (k === 'gilded_banquet_table') {
    for (const sx of [-0.68, 0.68]) box(g, 0.16, 0.78, 0.66, sx, 0.39, 0, brass, disp)
    box(g, 1.82, 0.1, 0.86, 0, 0.82, 0, wood, disp)
    box(g, 1.85, 0.03, 0.42, 0, 0.884, 0, cloth, disp)
    for (const gx of [-0.52, 0.52]) {
      cyl(g, 0.07, 0.04, 0.18, 8, gx, 0.98, 0.12, brass, disp)
      cyl(g, 0.02, 0.05, 0.28, 8, gx * 0.4, 1.04, -0.1, flame, disp)
    }
    pushCol(0.91, 0.48, 0.44, false)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: '#ffc86b', intensity: 1.0, radiusM: 4.8 }
  } else if (k === 'forbidden_fruit_tree') {
    cyl(g, 0.76, 0.84, 0.54, 8, 0, 0.27, 0, stone, disp)
    cyl(g, 0.13, 0.22, 1.95, 8, 0, 1.45, 0, bank.mat('#d6be8a', 0.55, 0.2), disp)
    const crownGeo = new THREE.DodecahedronGeometry(0.84, 1); disp.push(crownGeo)
    const crown = new THREE.Mesh(crownGeo, bank.mat('#2d7854', 0.68, 0.04))
    crown.position.y = 2.62; crown.castShadow = true; g.add(crown)
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3
      cyl(g, 0.07, 0.07, 0.12, 8, Math.cos(a) * 0.68, 2.42 + (i % 2) * 0.28, Math.sin(a) * 0.68, flame, disp)
    }
    pushCol(0.82, 1.55, 0.82, true)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: '#ffd866', intensity: 1.35, radiusM: 5.8 }
  } else if (k === 'elven_moonwell') {
    cyl(g, 0.88, 0.96, 0.24, 14, 0, 0.12, 0, stone, disp)
    cyl(g, 0.78, 0.84, 0.42, 14, 0, 0.45, 0, trim, disp)
    const pool = cyl(g, 0.68, 0.68, 0.06, 14, 0, 0.65, 0, glow, disp)
    for (const sx of [-0.72, 0.72]) cyl(g, 0.06, 0.08, 1.12, 8, sx, 0.68, -0.25, stone, disp)
    anim = (t) => { pool.position.y = 0.65 + Math.sin(t * 2.2) * 0.015 }
    pushCol(0.88, 0.46, 0.88, false)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: theme.emissiveColor, intensity: 1.4, radiusM: 6.0 }
  } else if (k === 'giant_glowing_mushroom') {
    cyl(g, 0.72, 0.85, 0.24, 10, 0, 0.12, 0, bank.mat('#264a3e', 0.85, 0.02), disp)
    cyl(g, 0.12, 0.22, 1.95, 9, -0.1, 1.1, 0, bank.mat('#d9ede6', 0.65, 0.04), disp)
    const cap1 = cyl(g, 0.08, 0.76, 0.48, 14, -0.1, 2.22, 0, glow, disp)
    cyl(g, 0.07, 0.12, 1.1, 8, 0.38, 0.68, 0.18, bank.mat('#d9ede6', 0.65, 0.04), disp)
    cyl(g, 0.05, 0.44, 0.32, 12, 0.38, 1.32, 0.18, bank.mat('#ff66d9', 0.3, 0.05, '#ff4dc4', 1.9), disp)
    anim = (t) => { cap1.scale.x = cap1.scale.z = 1 + Math.sin(t * 1.9) * 0.03 }
    pushCol(0.76, 1.3, 0.76, true)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: theme.emissiveColor, intensity: 1.35, radiusM: 5.8 }
  } else if (k === 'shipwreck_cannon_hoard') {
    box(g, 0.86, 0.38, 0.56, 0.24, 0.24, 0, wood, disp)
    const brl = cyl(g, 0.1, 0.15, 1.24, 10, 0.24, 0.56, 0, brass, disp)
    brl.rotation.z = 1.44
    for (const ribX of [-0.68, -0.44]) {
      const r = box(g, 0.12, 1.65, 0.14, ribX, 0.82, -0.18, wood, disp)
      r.rotation.z = -0.22
    }
    cyl(g, 0.28, 0.42, 0.24, 9, -0.42, 0.12, 0.22, bank.mat('#ffd24d', 0.26, 0.9, '#e6b800', 0.45), disp)
    pushCol(0.86, 0.56, 0.46, false)
  }
  else if (k === 'pharaoh_obelisk_coffin') {
    box(g, 1.72, 0.22, 0.88, 0, 0.11, 0, stone, disp)
    box(g, 1.38, 0.56, 0.68, -0.14, 0.5, 0, brass, disp)
    box(g, 1.42, 0.14, 0.72, -0.14, 0.85, 0, bank.mat('#1f5478', 0.35, 0.4), disp)
    cyl(g, 0.12, 0.28, 3.35, 4, 0.62, 1.88, 0, stone, disp)
    cyl(g, 0.01, 0.13, 0.32, 4, 0.62, 3.72, 0, glow, disp)
    pushCol(0.88, 1.65, 0.45, true)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: '#ffd447', intensity: 1.15, radiusM: 5.2 }
  } else if (k === 'bone_totem_brazier') {
    const bone = bank.mat('#e3dccb', 0.68, 0.05)
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3
      const leg = cyl(g, 0.05, 0.07, 1.45, 7, Math.cos(a) * 0.28, 0.7, Math.sin(a) * 0.28, bone, disp)
      leg.rotation.z = Math.cos(a) * 0.22; leg.rotation.x = -Math.sin(a) * 0.22
    }
    cyl(g, 0.38, 0.24, 0.32, 9, 0, 1.42, 0, iron, disp)
    cyl(g, 0.06, 0.28, 0.46, 8, 0, 1.76, 0, flame, disp)
    pushCol(0.46, 1.1, 0.46, false)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: '#ff852e', intensity: 1.35, radiusM: 5.8 }
  } else if (k === 'imperial_coffin_terracotta') {
    const jade = bank.mat('#d8ded6', 0.34, 0.1)
    const verm = bank.mat('#9e201b', 0.26, 0.18)
    box(g, 1.84, 0.22, 0.96, 0, 0.11, 0, jade, disp)
    box(g, 1.36, 0.68, 0.72, -0.18, 0.56, 0, verm, disp)
    box(g, 1.48, 0.18, 0.8, -0.18, 0.99, 0, brass, disp)
    // 陶俑兵立像 + 青銅連枝燈（幽綠燭火）
    box(g, 0.36, 0.14, 0.36, 0.66, 0.29, 0.12, dark, disp)
    cyl(g, 0.13, 0.15, 0.96, 8, 0.66, 0.84, 0.12, bank.mat('#7d756b', 0.82, 0.08), disp)
    cyl(g, 0.11, 0.11, 0.24, 8, 0.66, 1.44, 0.12, bank.mat('#7d756b', 0.82, 0.08), disp)
    cyl(g, 0.03, 0.07, 1.35, 8, 0.66, 0.88, -0.26, brass, disp)
    cyl(g, 0.05, 0.12, 0.2, 8, 0.66, 1.62, -0.26, glow, disp)
    pushCol(0.92, 0.64, 0.48, false)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: theme.emissiveColor, intensity: 1.25, radiusM: 5.6 }
  } else if (k === 'celadon_dome_kiln') {
    const brick = bank.mat('#8c452b', 0.84, 0.06)
    const celadon = bank.mat('#8fd4c6', 0.18, 0.12)
    cyl(g, 0.78, 0.86, 1.15, 12, -0.26, 0.58, 0, brick, disp)
    const domeGeo = new THREE.SphereGeometry(0.78, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.5); disp.push(domeGeo)
    const dome = new THREE.Mesh(domeGeo, brick); dome.position.set(-0.26, 1.15, 0); g.add(dome)
    cyl(g, 0.16, 0.2, 0.75, 10, -0.26, 2.15, 0, brick, disp)
    box(g, 0.42, 0.46, 0.14, -0.26, 0.36, 0.82, flame, disp)
    box(g, 0.56, 1.45, 0.46, 0.66, 0.72, 0, wood, disp)
    for (const vy of [0.55, 1.08, 1.56]) cyl(g, 0.08, 0.11, 0.26, 10, 0.66, vy, 0.04, celadon, disp)
    pushCol(0.92, 1.35, 0.78, true)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: '#ff7b29', intensity: 1.5, radiusM: 6.4 }
  } else if (k === 'gunpowder_bronze_cannon') {
    box(g, 0.94, 0.42, 0.62, -0.25, 0.26, 0, wood, disp)
    const barrel = cyl(g, 0.11, 0.17, 1.32, 10, -0.2, 0.62, 0, brass, disp)
    barrel.rotation.z = 1.4
    cyl(g, 0.32, 0.35, 0.78, 12, 0.58, 0.39, 0, wood, disp)
    cyl(g, 0.29, 0.29, 0.08, 12, 0.58, 0.8, 0, bank.mat('#edf2f7', 0.7, 0.05), disp)
    pushCol(0.88, 0.52, 0.44, false)
  } else if (k === 'steppe_banner_barricade') {
    box(g, 1.66, 0.16, 0.16, 0, 0.56, 0, wood, disp)
    for (const sx of [-0.58, 0, 0.58]) {
      const s1 = cyl(g, 0.04, 0.06, 1.28, 6, sx, 0.56, 0, wood, disp); s1.rotation.x = 0.62
      const s2 = cyl(g, 0.04, 0.06, 1.28, 6, sx, 0.56, 0, wood, disp); s2.rotation.x = -0.62
    }
    cyl(g, 0.04, 0.05, 3.3, 8, 0.68, 1.65, -0.15, wood, disp)
    box(g, 0.46, 1.35, 0.03, 0.44, 2.55, -0.15, cloth, disp)
    pushCol(0.86, 0.62, 0.46, false)
  } else if (k === 'frozen_ice_shrine') {
    box(g, 1.38, 0.38, 0.86, 0, 0.19, 0, stone, disp)
    for (const [ox, h, rz] of [[0, 2.65, 0], [-0.42, 1.75, 0.18], [0.42, 1.85, -0.18]] as const) {
      const sp = cyl(g, 0.04, 0.24, h, 6, ox, 0.38 + h * 0.5, 0, glow, disp)
      sp.rotation.z = rz
    }
    pushCol(0.72, 1.55, 0.45, true)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: theme.emissiveColor, intensity: 1.4, radiusM: 6.0 }
  } else {
    cyl(g, 0.62, 0.72, 0.74, 12, 0, 0.37, 0, stone, disp)
    const r1Geo = new THREE.TorusGeometry(0.62, 0.035, 8, 24); disp.push(r1Geo)
    const r2Geo = new THREE.TorusGeometry(0.46, 0.03, 8, 24); disp.push(r2Geo)
    const ring1 = new THREE.Mesh(r1Geo, brass); ring1.position.y = 1.75; g.add(ring1)
    const ring2 = new THREE.Mesh(r2Geo, trim); ring2.position.y = 1.75; g.add(ring2)
    const core = cyl(g, 0.04, 0.18, 0.52, 8, 0, 1.75, 0, glow, disp)
    anim = (t) => { ring1.rotation.y = t * 0.7; ring1.rotation.x = t * 0.35; ring2.rotation.z = -t * 0.9; core.position.y = 1.75 + Math.sin(t * 2.5) * 0.05 }
    pushCol(0.72, 1.55, 0.72, true)
    emitter = { wx: slot.wx, wz: slot.wz, colorHex: theme.emissiveColor, intensity: 1.35, radiusM: 5.8 }
  }
  return { group: g, colliders: cols, emitter, anim }
}

export function buildRoomArchitecturalOverhangs(
  room: DungeonRoom,
  area: Area,
  theme: DungeonThemeSpec,
  tileM: number,
  bank: FurnishingMaterialBank,
  disp: { dispose: () => void }[],
): { group: THREE.Group; emitter: { wx: number; wz: number; colorHex: string; intensity: number; radiusM: number } } {
  const g = new THREE.Group()
  const cx = (room.x + (room.w - 1) * 0.5) * tileM
  const cz = (room.y + (room.h - 1) * 0.5) * tileM
  const spanX = room.w * tileM - 0.6
  const spanZ = room.h * tileM - 0.6
  g.position.set(cx, 0, cz)

  const ck = theme.ceilingKind
  const primary = bank.mat(theme.wallPrimary, theme.wallRoughness, 0.1)
  const trim = bank.mat(theme.trimColor, 0.3, 0.78)
  const glow = bank.mat(theme.keyLightColor, 0.15, 0.1, theme.keyLightColor, 1.8)

  if (ck === 'timber_dougong') {
    const verm = bank.mat('#9e201b', 0.3, 0.15)
    box(g, spanX, 0.28, 0.34, 0, 4.16, 0, verm, disp)
    box(g, 0.34, 0.28, spanZ, 0, 4.16, 0, verm, disp)
    box(g, 2.4, 0.18, 2.4, 0, 4.34, 0, trim, disp)
    box(g, 1.5, 0.12, 1.5, 0, 4.46, 0, glow, disp)
  } else if (ck === 'kiln_barrel' || ck === 'aquarium_arch' || ck === 'glass_dome' || ck === 'titan_ribcage') {
    const ribMat = ck === 'titan_ribcage' ? bank.mat('#dfd9c8', 0.58, 0.06) : ck === 'kiln_barrel' ? bank.mat('#8c452b', 0.82, 0.08) : trim
    const rad = Math.min(spanX * 0.44, 1.55)
    for (const oz of [-spanZ * 0.26, spanZ * 0.26]) {
      const aGeo = new THREE.TorusGeometry(rad, 0.12, 8, 18, Math.PI); disp.push(aGeo)
      const arch = new THREE.Mesh(aGeo, ribMat)
      arch.position.set(0, 4.44 - rad, oz)
      g.add(arch)
    }
  } else if (ck === 'pyramid_corbel') {
    box(g, spanX * 0.86, 0.22, spanZ * 0.86, 0, 4.14, 0, primary, disp)
    box(g, spanX * 0.62, 0.22, spanZ * 0.62, 0, 4.36, 0, trim, disp)
    cyl(g, 0.55, 0.55, 0.07, 12, 0, 4.02, 0, glow, disp)
  } else if (ck === 'cavern_stalactite' || ck === 'glacial_overhang') {
    for (const [ox, oz, h] of [[-1.3, -1.0, 1.15], [1.4, 0.9, 1.3], [-0.9, 1.3, 0.95], [1.1, -1.3, 1.1]] as const) {
      cyl(g, 0.22, 0.03, h, 6, ox, 4.52 - h * 0.5, oz, ck === 'glacial_overhang' ? glow : primary, disp)
    }
  } else if (!theme.openSky) {
    box(g, spanX, 0.24, 0.28, 0, 4.32, 0, primary, disp)
    box(g, 0.28, 0.24, spanZ, 0, 4.32, 0, primary, disp)
  }

  const rayGeo = new THREE.ConeGeometry(Math.min(2.2, spanX * 0.28), 4.2, 14, 1, true); disp.push(rayGeo)
  const rayMat = new THREE.MeshBasicMaterial({
    color: theme.keyLightColor, transparent: true, opacity: theme.openSky ? 0.11 : 0.072,
    blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
  })
  disp.push(rayMat)
  const ray = new THREE.Mesh(rayGeo, rayMat)
  ray.position.set(0.2, 2.15, 0.12); ray.rotation.z = -0.12
  g.add(ray)

  return {
    group: g,
    emitter: { wx: cx, wz: cz, colorHex: theme.keyLightColor, intensity: theme.openSky ? 1.5 : 1.15, radiusM: Math.max(spanX, spanZ) * 0.85 },
  }
}


