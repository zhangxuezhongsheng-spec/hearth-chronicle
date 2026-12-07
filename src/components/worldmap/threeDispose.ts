import * as THREE from 'three'

const TEXTURE_SLOTS = [
  'map',
  'bumpMap',
  'normalMap',
  'roughnessMap',
  'metalnessMap',
  'emissiveMap',
  'alphaMap',
  'aoMap',
  'lightMap',
  'envMap',
  'displacementMap',
  'specularMap',
] as const

/** 釋放單張 Three.js 貼圖；若是 CanvasTexture 同步將底層 HTMLCanvasElement 歸零以立即釋放位圖記憶體（標記 preserveCanvas 的跨實例共享離屏畫布除外） */
export function disposeTexture(tex: THREE.Texture | null | undefined, seen?: Set<unknown>) {
  if (!tex) return
  if (seen) {
    if (seen.has(tex)) return
    seen.add(tex)
  }
  const img = tex.image as { width?: number; height?: number } | undefined
  const preserveCanvas = Boolean((tex.userData as { preserveCanvas?: boolean } | undefined)?.preserveCanvas)
  tex.dispose()
  if (!preserveCanvas && typeof HTMLCanvasElement !== 'undefined' && img instanceof HTMLCanvasElement) {
    img.width = 0
    img.height = 0
  }
}

/** 釋放材質及其掛載的所有貼圖（Three.js 的 material.dispose() 預設不會釋放貼圖） */
export function disposeMaterial(mat: THREE.Material | null | undefined, seen?: Set<unknown>) {
  if (!mat) return
  if (seen) {
    if (seen.has(mat)) return
    seen.add(mat)
  }
  const rec = mat as unknown as Record<string, unknown>
  for (const slot of TEXTURE_SLOTS) {
    const val = rec[slot]
    if (val instanceof THREE.Texture) disposeTexture(val, seen)
  }
  mat.dispose()
}

/** 遞歸徹底釋放場景／群組下全部幾何體、材質與貼圖（去重，避免共享資源重複釋放） */
export function disposeObject3D(root: THREE.Object3D | null | undefined, seen = new Set<unknown>()) {
  if (!root) return
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh & { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] }
    if (mesh.geometry && !seen.has(mesh.geometry)) {
      seen.add(mesh.geometry)
      mesh.geometry.dispose()
    }
    if (mesh.material) {
      if (Array.isArray(mesh.material)) {
        for (const m of mesh.material) disposeMaterial(m, seen)
      } else {
        disposeMaterial(mesh.material, seen)
      }
    }
  })
}

/** 安全銷毀 WebGLRenderer 並強制歸還 WebGL Context，避免反覆切換或熱重載後累積上下文導致分頁崩潰重啟 */
export function disposeRenderer(renderer: THREE.WebGLRenderer | null | undefined) {
  if (!renderer) return
  try {
    renderer.renderLists?.dispose?.()
  } catch {
    // ignore
  }
  try {
    renderer.dispose()
  } catch {
    // ignore
  }
  try {
    renderer.forceContextLoss()
  } catch {
    // ignore
  }
  renderer.domElement?.remove?.()
}
