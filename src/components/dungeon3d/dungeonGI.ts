// 2.5D 多重反彈全局光照（GI 漫反射色溢 + 解析式接觸 AO）與 15 套程序化法線／粗糙度 PBR 材質合成器
import * as THREE from 'three'
import type { Area } from '@/engine/grid'
import type { DungeonThemeSpec } from '@/engine/dungeonThemes'

export interface DungeonGiUniforms {
  uGiFloorTex: { value: THREE.DataTexture }
  uGiDirTex: { value: THREE.DataTexture }
  uGiBounds: { value: THREE.Vector4 }
  uGiFlicker: { value: number }
  uGiStrength: { value: number }
}

export interface DungeonGiField {
  uniforms: DungeonGiUniforms
  updateFlicker: (elapsedSec: number) => void
  dispose: () => void
}

export interface GiLightEmitter {
  wx: number
  wz: number
  colorHex: string
  intensity: number
  radiusM: number
}

function hexRgb(hex: string): [number, number, number] {
  const c = new THREE.Color(hex)
  return [c.r, c.g, c.b]
}

export function bakeDungeonGiField(
  area: Area,
  theme: DungeonThemeSpec,
  tileM: number,
  emitters: GiLightEmitter[],
): DungeonGiField {
  const gw = area.width * 2
  const gh = area.height * 2
  const subM = tileM * 0.5
  const minX = -0.5 * tileM
  const minZ = -0.5 * tileM
  const n = gw * gh
  const solid = new Uint8Array(n)
  const r = new Float32Array(n), g = new Float32Array(n), b = new Float32Array(n)
  const nr = new Float32Array(n), ng = new Float32Array(n), nb = new Float32Array(n)
  const dx = new Float32Array(n), dz = new Float32Array(n), ao = new Float32Array(n)

  const [baseR, baseG, baseB] = hexRgb(theme.giBounceColor)
  const [wallR, wallG, wallB] = hexRgb(theme.wallPrimary)
  const [flrR, flrG, flrB] = hexRgb(theme.floorPrimary)
  for (let sz = 0; sz < gh; sz++) {
    const gy = sz >> 1
    for (let sx = 0; sx < gw; sx++) {
      const gx = sx >> 1
      const i = sz * gw + sx
      const isWall = area.cells[gy * area.width + gx]?.kind === 'wall'
      solid[i] = isWall ? 1 : 0
      if (!isWall) {
        r[i] = baseR * 0.42; g[i] = baseG * 0.42; b[i] = baseB * 0.42
      }
    }
  }

  for (const em of emitters) {
    const cx = (em.wx - minX) / subM - 0.5
    const cz = (em.wz - minZ) / subM - 0.5
    const rad = Math.max(2, Math.ceil(em.radiusM / subM))
    const [er, eg, eb] = hexRgb(em.colorHex)
    for (let oz = -rad; oz <= rad; oz++) {
      const tz = Math.round(cz + oz)
      if (tz < 0 || tz >= gh) continue
      for (let ox = -rad; ox <= rad; ox++) {
        const tx = Math.round(cx + ox)
        if (tx < 0 || tx >= gw) continue
        const ti = tz * gw + tx
        if (solid[ti]) continue
        const d = Math.hypot(ox, oz)
        if (d > rad) continue
        const att = (Math.max(0, 1 - d / rad) / (1 + d * d * 0.24)) * em.intensity
        r[ti] += er * att; g[ti] += eg * att; b[ti] += eb * att
        dx[ti] += -ox * att; dz[ti] += -oz * att
      }
    }
  }

  const dirs = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, 0.7], [-1, 1, 0.7], [1, -1, 0.7], [-1, -1, 0.7]] as const
  for (let pass = 0; pass < 6; pass++) {
    for (let sz = 0; sz < gh; sz++) {
      for (let sx = 0; sx < gw; sx++) {
        const i = sz * gw + sx
        if (solid[i]) continue
        let br = 0, bg = 0, bb = 0, ws = 0
        for (const [ox, oz, w] of dirs) {
          const nx = sx + ox, nz = sz + oz
          if (nx < 0 || nz < 0 || nx >= gw || nz >= gh) continue
          const ni = nz * gw + nx
          if (solid[ni]) {
            br += r[i]! * wallR * 0.54 * w; bg += g[i]! * wallG * 0.54 * w; bb += b[i]! * wallB * 0.54 * w
          } else {
            br += r[ni]! * (0.68 + 0.32 * flrR) * w; bg += g[ni]! * (0.68 + 0.32 * flrG) * w; bb += b[ni]! * (0.68 + 0.32 * flrB) * w
          }
          ws += w
        }
        const inv = ws > 0 ? 0.88 / ws : 0
        nr[i] = r[i]! * 0.46 + br * inv * 0.54
        ng[i] = g[i]! * 0.46 + bg * inv * 0.54
        nb[i] = b[i]! * 0.46 + bb * inv * 0.54
      }
    }
    r.set(nr); g.set(ng); b.set(nb)
  }
  const floorBytes = new Uint8Array(n * 4)
  const dirBytes = new Uint8Array(n * 4)
  const toByte = (v: number) => Math.max(0, Math.min(255, Math.round(v * 255)))

  for (let sz = 0; sz < gh; sz++) {
    for (let sx = 0; sx < gw; sx++) {
      const i = sz * gw + sx
      let occ = 0
      if (!solid[i]) {
        for (const [ox, oz, w] of dirs) {
          const nx = sx + ox, nz = sz + oz
          if (nx < 0 || nz < 0 || nx >= gw || nz >= gh || solid[nz * gw + nx]) occ += w
        }
      }
      ao[i] = solid[i] ? 0.28 : Math.max(0.32, 1 - Math.min(1, occ / 5.5) * 0.64)
      const o = i * 4
      floorBytes[o] = toByte(r[i]! / 2.5)
      floorBytes[o + 1] = toByte(g[i]! / 2.5)
      floorBytes[o + 2] = toByte(b[i]! / 2.5)
      floorBytes[o + 3] = toByte(ao[i]!)
      const len = Math.hypot(dx[i]!, dz[i]!) || 1
      dirBytes[o] = toByte(dx[i]! / len * 0.5 + 0.5)
      dirBytes[o + 1] = toByte(dz[i]! / len * 0.5 + 0.5)
      dirBytes[o + 2] = 255
      dirBytes[o + 3] = 255
    }
  }

  const mkTex = (bytes: Uint8Array) => {
    const tex = new THREE.DataTexture(bytes, gw, gh, THREE.RGBAFormat, THREE.UnsignedByteType)
    tex.colorSpace = THREE.NoColorSpace
    tex.minFilter = THREE.LinearFilter
    tex.magFilter = THREE.LinearFilter
    tex.wrapS = THREE.ClampToEdgeWrapping
    tex.wrapT = THREE.ClampToEdgeWrapping
    tex.needsUpdate = true
    return tex
  }
  const uGiFloorTex = { value: mkTex(floorBytes) }
  const uGiDirTex = { value: mkTex(dirBytes) }
  const uniforms: DungeonGiUniforms = {
    uGiFloorTex,
    uGiDirTex,
    uGiBounds: { value: new THREE.Vector4(minX, minZ, 1 / (area.width * tileM), 1 / (area.height * tileM)) },
    uGiFlicker: { value: 1.0 },
    uGiStrength: { value: 1.25 },
  }
  return {
    uniforms,
    updateFlicker(t: number) {
      uniforms.uGiFlicker.value = 1.0 + Math.sin(t * 4.2) * 0.045 + Math.sin(t * 10.6) * 0.022
    },
    dispose() {
      uGiFloorTex.value.dispose()
      uGiDirTex.value.dispose()
    },
  }
}

export function attachDungeonGiR187(mat: THREE.MeshStandardMaterial, sharedUniforms: DungeonGiUniforms): void {
  mat.customProgramCacheKey = () => 'hearthfire-gi-r187-v2'
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, sharedUniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGiWorldPos;\nvarying vec3 vGiWorldNormal;')
      .replace(
        '#include <worldpos_vertex>',
        `#include <worldpos_vertex>
        vec4 giLP = vec4( transformed, 1.0 );
        vec3 giLN = objectNormal;
        #ifdef USE_INSTANCING
          giLP = instanceMatrix * giLP;
          giLN = mat3( instanceMatrix ) * giLN;
        #endif
        vGiWorldPos = ( modelMatrix * giLP ).xyz;
        vGiWorldNormal = normalize( mat3( modelMatrix ) * giLN );`,
      )
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform sampler2D uGiFloorTex;
        uniform sampler2D uGiDirTex;
        uniform vec4 uGiBounds;
        uniform float uGiFlicker;
        uniform float uGiStrength;
        varying vec3 vGiWorldPos;
        varying vec3 vGiWorldNormal;`,
      )
      .replace(
        '#include <lights_fragment_end>',
        `#include <lights_fragment_end>
        vec2 giUv = clamp( ( vGiWorldPos.xz - uGiBounds.xy ) * uGiBounds.zw, 0.002, 0.998 );
        vec4 giS = texture2D( uGiFloorTex, giUv );
        vec2 giFlux = texture2D( uGiDirTex, giUv ).rg * 2.0 - 1.0;
        float hFac = clamp( 1.0 - ( vGiWorldPos.y / 5.4 ) * 0.32, 0.68, 1.0 );
        float dDot = dot( normalize( vGiWorldNormal.xz + vec2( 1e-4 ) ), giFlux );
        float dBoost = 0.76 + 0.44 * clamp( dDot * 0.5 + 0.5, 0.0, 1.0 );
        float flrAO = mix( 0.64, 1.0, smoothstep( 0.0, 0.40, vGiWorldPos.y ) );
        float ceilAO = mix( 0.80, 1.0, smoothstep( 5.4, 4.7, vGiWorldPos.y ) );
        float cAO = clamp( min( giS.a, flrAO ) * ceilAO, 0.28, 1.0 );
        vec3 giIrr = ( giS.rgb * 2.5 ) * uGiStrength * hFac * dBoost * uGiFlicker;
        reflectedLight.indirectDiffuse += giIrr * BRDF_Lambert( diffuseColor.rgb );
        reflectedLight.indirectDiffuse *= cAO;
        reflectedLight.directDiffuse *= mix( 1.0, cAO, 0.42 );`,
      )
  }
}

export function heightToNormalTexture(heights: Float32Array, size: number, strength = 2.6): THREE.DataTexture {
  const data = new Uint8Array(size * size * 4)
  const at = (x: number, y: number) => heights[((y + size) % size) * size + ((x + size) % size)]!
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const tl = at(x - 1, y - 1), t = at(x, y - 1), tr = at(x + 1, y - 1)
      const l = at(x - 1, y), r = at(x + 1, y)
      const bl = at(x - 1, y + 1), b = at(x, y + 1), br = at(x + 1, y + 1)
      const dx = (tr + 2 * r + br - (tl + 2 * l + bl)) * strength
      const dy = (bl + 2 * b + br - (tl + 2 * t + tr)) * strength
      const inv = 1 / Math.hypot(dx, dy, 1)
      const o = (y * size + x) * 4
      data[o] = Math.round((-dx * inv * 0.5 + 0.5) * 255)
      data[o + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255)
      data[o + 2] = Math.round((inv * 0.5 + 0.5) * 255)
      data[o + 3] = 255
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat)
  tex.colorSpace = THREE.NoColorSpace
  tex.wrapS = THREE.RepeatWrapping
  tex.wrapT = THREE.RepeatWrapping
  tex.magFilter = THREE.LinearFilter
  tex.minFilter = THREE.LinearMipmapLinearFilter
  tex.generateMipmaps = true
  tex.needsUpdate = true
  return tex
}

export function buildKitReliefNormalMaps(theme: DungeonThemeSpec): { wallNormal: THREE.DataTexture; floorNormal: THREE.DataTexture } {
  const S = 64
  const wh = new Float32Array(S * S)
  const fh = new Float32Array(S * S)
  const kit = theme.archKit
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = y * S + x
      const noise = (((x * 37 + y * 91) ^ (x * 13)) & 31) / 31
      if (kit === 'yanhua_imperial') {
        wh[i] = (x % 32 < 3 || y % 16 < 2) ? 0.18 : 0.84 + noise * 0.08
        fh[i] = (x % 16 < 2 || y % 16 < 2) ? 0.22 : 0.86 + noise * 0.05
      } else if (kit === 'volcanic_basalt' || kit === 'glacial_fissure') {
        const hx = ((x + (y >> 1) * 8) % 16) - 8, hy = (y % 16) - 8
        wh[i] = Math.hypot(hx, hy) > 6.8 ? 0.12 : 0.85 + noise * 0.1
        fh[i] = Math.hypot(hx, hy) > 7.1 ? 0.16 : 0.82 + noise * 0.1
      } else if (kit === 'sylvan_living' || kit === 'limestone_karst') {
        wh[i] = 0.5 + 0.35 * Math.sin((x + y * 0.6) * 0.39) + noise * 0.14
        fh[i] = 0.55 + 0.25 * Math.cos(x * 0.3) * Math.sin(y * 0.3) + noise * 0.15
      } else if (kit === 'iron_conservatory' || kit === 'velvet_pavilion') {
        wh[i] = (x % 16 < 3 || y % 20 < 3) ? 0.96 : 0.35 + 0.2 * Math.sin(x * 0.78)
        fh[i] = (x % 16 < 1 || y % 16 < 1) ? 0.25 : 0.88
      } else if (kit === 'desert_monolith') {
        wh[i] = (y % 16 < 2) ? 0.2 : ((x % 8 < 2 && y % 8 < 5) ? 0.35 : 0.86 + noise * 0.08)
        fh[i] = 0.6 + 0.28 * Math.sin((y + Math.sin(x * 0.2) * 3) * 0.48)
      } else {
        const off = ((y >> 4) & 1) * 16
        wh[i] = ((x + off) % 32 < 2 || y % 16 < 2) ? 0.15 : 0.82 + noise * 0.12
        fh[i] = (x % 16 < 2 || y % 16 < 2) ? 0.18 : 0.84 + noise * 0.1
      }
    }
  }
  return { wallNormal: heightToNormalTexture(wh, S, 2.5), floorNormal: heightToNormalTexture(fh, S, 2.2) }
}

