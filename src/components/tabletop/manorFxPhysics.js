import * as T from 'three'
import { loadPhysicsEngine } from './worldPhysics.js'

const WALL_GROUPS = 0x10007
const GROUND_GROUPS = 0x20005
const PARTICLE_GROUPS = 0x40003
const HERO_QUERY_GROUPS = 0x10001
const FIXED_STEP = 1 / 30

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v
}

function lerp(a, b, t) {
  return a + (b - a) * t
}

function makeSeededRandom(seedInit = 4271) {
  let s = seedInit >>> 0
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return s / 4294967296
  }
}

function makeCanvas(w, h, draw, { nearest = false, srgb = true } = {}) {
  if (typeof document === 'undefined') {
    const data = new Uint8Array(w * h * 4).fill(255)
    const tex = new T.DataTexture(data, w, h)
    tex.needsUpdate = true
    return tex
  }
  const c = document.createElement('canvas')
  c.width = w
  c.height = h
  const ctx = c.getContext('2d')
  draw(ctx, w, h)
  const tex = new T.CanvasTexture(c)
  tex.minFilter = nearest ? T.NearestFilter : T.LinearFilter
  tex.magFilter = nearest ? T.NearestFilter : T.LinearFilter
  tex.generateMipmaps = false
  if (srgb) tex.colorSpace = T.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

function createSoftGlowTexture() {
  return makeCanvas(64, 64, (ctx, w, h) => {
    const cx = w * 0.5
    const cy = h * 0.5
    const grad = ctx.createRadialGradient(cx, cy, 0, cx, cy, cx)
    grad.addColorStop(0.0, 'rgba(255,255,255,1.0)')
    grad.addColorStop(0.22, 'rgba(255,250,235,0.78)')
    grad.addColorStop(0.55, 'rgba(255,235,195,0.26)')
    grad.addColorStop(0.82, 'rgba(255,220,165,0.06)')
    grad.addColorStop(1.0, 'rgba(255,210,140,0.0)')
    ctx.fillStyle = grad
    ctx.fillRect(0, 0, w, h)
  })
}

function createSparkleTexture() {
  return makeCanvas(32, 32, (ctx, w, h) => {
    const cx = w * 0.5
    const cy = h * 0.5
    const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, cx * 0.65)
    core.addColorStop(0.0, 'rgba(255,255,255,1.0)')
    core.addColorStop(0.35, 'rgba(240,252,255,0.65)')
    core.addColorStop(1.0, 'rgba(180,240,255,0.0)')
    ctx.fillStyle = core
    ctx.fillRect(0, 0, w, h)

    // 4-point HD-2D specular glint cross
    const hGrad = ctx.createLinearGradient(0, cy, w, cy)
    hGrad.addColorStop(0.0, 'rgba(255,255,255,0.0)')
    hGrad.addColorStop(0.5, 'rgba(255,255,255,0.95)')
    hGrad.addColorStop(1.0, 'rgba(255,255,255,0.0)')
    ctx.fillStyle = hGrad
    ctx.fillRect(1, cy - 1.2, w - 2, 2.4)

    const vGrad = ctx.createLinearGradient(cx, 0, cx, h)
    vGrad.addColorStop(0.0, 'rgba(255,255,255,0.0)')
    vGrad.addColorStop(0.5, 'rgba(255,255,255,0.95)')
    vGrad.addColorStop(1.0, 'rgba(255,255,255,0.0)')
    ctx.fillStyle = vGrad
    ctx.fillRect(cx - 1.2, 1, 2.4, h - 2)
  })
}

function createGodRayTexture() {
  return makeCanvas(128, 256, (ctx, w, h) => {
    const img = ctx.createImageData(w, h)
    const data = img.data
    for (let y = 0; y < h; y++) {
      const v = y / (h - 1) // 0 = top (sun source), 1 = bottom (floor)
      const topFade = Math.min(1, v / 0.14)
      const bottomFade = Math.pow(Math.max(0, 1 - v), 1.35)
      const vertical = topFade * bottomFade
      for (let x = 0; x < w; x++) {
        const u = x / (w - 1)
        const centered = Math.abs(u - 0.5) * 2
        const edge = Math.pow(Math.max(0, 1 - centered), 1.75)
        // Multi-ribbon volumetric shafts with subtle diagonal drift
        const streak1 = 0.58 + 0.42 * Math.sin(u * Math.PI * 5.0 + 0.4)
        const streak2 = 0.72 + 0.28 * Math.cos(u * Math.PI * 11.0 - 0.9)
        const streak3 = 0.84 + 0.16 * Math.sin((u * 8.0 + v * 0.6) * Math.PI)
        const alpha = clamp(vertical * edge * streak1 * streak2 * streak3, 0, 1)
        const idx = (y * w + x) * 4
        data[idx] = 255
        data[idx + 1] = 248
        data[idx + 2] = 228
        data[idx + 3] = Math.round(alpha * 255)
      }
    }
    ctx.putImageData(img, 0, 0)
  })
}

function createPetalTexture(seasonKey) {
  const rows =
    seasonKey === 'winter'
      ? [
          '00011000',
          '01011010',
          '00122100',
          '11222211',
          '11222211',
          '00122100',
          '01011010',
          '00011000',
        ]
      : seasonKey === 'autumn' || seasonKey === 'summer'
        ? [
            '00000011',
            '00001111',
            '00111211',
            '01112210',
            '01121110',
            '01211100',
            '12100000',
            '10000000',
          ]
        : [
            '01100110',
            '11122111',
            '11222211',
            '11122110',
            '01122110',
            '01121100',
            '00121000',
            '00010000',
          ]
  const bytes = new Uint8Array(8 * 8 * 4)
  for (let y = 0; y < 8; y++) {
    const row = rows[y]
    for (let x = 0; x < 8; x++) {
      const ch = row[x]
      const i = (y * 8 + x) * 4
      bytes[i] = 255
      bytes[i + 1] = ch === '2' ? 242 : 255
      bytes[i + 2] = ch === '2' ? 225 : 255
      bytes[i + 3] = ch === '0' ? 0 : 255
    }
  }
  const tex = new T.DataTexture(bytes, 8, 8)
  tex.minFilter = T.NearestFilter
  tex.magFilter = T.NearestFilter
  tex.colorSpace = T.SRGBColorSpace
  tex.needsUpdate = true
  return tex
}

function resolveAnchor(raw, fallback, groundY) {
  if (raw === null || raw === false) return null
  if (Array.isArray(raw)) {
    const x = Number(raw[0]) || 0
    const z = Number(raw.length >= 3 ? raw[2] : raw[1]) || 0
    const y = raw.length >= 3 ? Number(raw[1]) : groundY(z, x)
    return { x, y: Number.isFinite(y) ? y : groundY(z, x), z }
  }
  if (raw && typeof raw === 'object' && Number.isFinite(raw.x) && Number.isFinite(raw.z)) {
    const y = Number.isFinite(raw.y) ? raw.y : groundY(raw.z, raw.x)
    return { ...raw, x: raw.x, y, z: raw.z }
  }
  return fallback ? { ...fallback } : null
}

function computeWalkableBounds(area, walkable) {
  if (!area || !area.width || !area.height || !area.cells) {
    return { minX: -6, maxX: 6, minZ: -5, maxZ: 5 }
  }
  const { width: w, height: h, cells } = area
  let minX = Infinity
  let maxX = -Infinity
  let minZ = Infinity
  let maxZ = -Infinity
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (walkable(cells[y * w + x])) {
        const wx = x - 16
        const wz = y - 10
        if (wx < minX) minX = wx
        if (wx > maxX) maxX = wx
        if (wz < minZ) minZ = wz
        if (wz > maxZ) maxZ = wz
      }
    }
  }
  if (!Number.isFinite(minX)) {
    return {
      minX: -16,
      maxX: w - 17,
      minZ: -10,
      maxZ: h - 11,
    }
  }
  return { minX, maxX, minZ, maxZ }
}

export function createManorFxAndPhysics({
  scene,
  renderer,
  area,
  inside = false,
  terrace = () => 0,
  walkable = () => true,
  season = 'spring',
  fxAnchors = {},
  dynamicGates = null,
} = {}) {
  const seasonKey =
    typeof season === 'string'
      ? season.toLowerCase()
      : season?.season?.toLowerCase?.() || 'spring'

  const groundY = (z, x) => {
    if (typeof terrace !== 'function') return 0
    const v = terrace(z, x)
    return Number.isFinite(v) ? v : 0
  }

  const rand = makeSeededRandom(inside ? 9187 : 5413)
  const anchors = fxAnchors && typeof fxAnchors === 'object' ? fxAnchors : {}
  const hasExplicitAnchors = Object.keys(anchors).length > 0
  const bounds = computeWalkableBounds(area, walkable)
  const centerX = (bounds.minX + bounds.maxX) * 0.5
  const centerZ = (bounds.minZ + bounds.maxZ) * 0.5

  // Track owned Three.js resources for leak-free disposal
  const sceneObjects = []
  const geometries = []
  const materials = []
  const textures = []

  const trackObj = (obj) => {
    if (scene && obj) scene.add(obj)
    sceneObjects.push(obj)
    return obj
  }
  const trackGeo = (geo) => {
    geometries.push(geo)
    return geo
  }
  const trackMat = (mat) => {
    materials.push(mat)
    return mat
  }
  const trackTex = (tex) => {
    textures.push(tex)
    return tex
  }

  const softGlowTex = trackTex(createSoftGlowTexture())
  const sparkleTex = trackTex(createSparkleTexture())
  const godRayTex = trackTex(createGodRayTexture())
  const petalTex = inside ? null : trackTex(createPetalTexture(seasonKey))

  // =========================================================================
  // PART 2A: Renderer Tone Mapping & Upgraded Shadow Coverage
  // =========================================================================
  let savedToneMapping = null
  let savedToneMappingExposure = null
  const modifiedDirLights = []

  if (renderer) {
    savedToneMapping = renderer.toneMapping
    savedToneMappingExposure = renderer.toneMappingExposure
    renderer.toneMapping = T.ACESFilmicToneMapping
    renderer.toneMappingExposure = inside ? 1.08 : 1.12
  }

  if (!inside && scene) {
    scene.traverse((obj) => {
      if (obj.isDirectionalLight && obj.shadow && obj.shadow.camera) {
        const cam = obj.shadow.camera
        modifiedDirLights.push({
          light: obj,
          left: cam.left,
          right: cam.right,
          top: cam.top,
          bottom: cam.bottom,
          far: cam.far,
          mapW: obj.shadow.mapSize.x,
          mapH: obj.shadow.mapSize.y,
          bias: obj.shadow.bias,
          normalBias: obj.shadow.normalBias,
        })
        cam.left = -34
        cam.right = 34
        cam.top = 34
        cam.bottom = -34
        cam.far = 110
        cam.updateProjectionMatrix()
        if (obj.shadow.map && (obj.shadow.map.width !== 2048 || obj.shadow.map.height !== 2048)) {
          obj.shadow.map.dispose()
          obj.shadow.map = null
        }
        obj.shadow.mapSize.set(2048, 2048)
        obj.shadow.bias = -0.00016
        obj.shadow.normalBias = 0.022
      }
    })
    if (renderer && renderer.shadowMap) {
      renderer.shadowMap.needsUpdate = true
    }
  }

  // =========================================================================
  // PART 2B: Multi-Bounce Simulated Global Illumination (Non-Shadow PointLights)
  // =========================================================================
  const giEntries = []
  function addBounceLight({
    x,
    y,
    z,
    dayColor,
    nightColor = dayColor,
    dayIntensity,
    nightIntensity = dayIntensity,
    distance = 14,
    decay = 1.65,
    mode = 'steady',
    phase = 0,
  }) {
    const light = new T.PointLight(dayColor, dayIntensity, distance, decay)
    light.castShadow = false
    light.position.set(x, y, z)
    trackObj(light)
    giEntries.push({
      light,
      dayColor: new T.Color(dayColor),
      nightColor: new T.Color(nightColor),
      dayIntensity,
      nightIntensity,
      mode,
      phase,
    })
    return light
  }

  // Resolve key scene anchors
  const fountainAnchor = !inside
    ? resolveAnchor(anchors.fountain, { x: 8, y: groundY(10, 8), z: 10 }, groundY)
    : null
  const pondAnchor = !inside
    ? resolveAnchor(anchors.pond, { x: 22, y: groundY(12.5, 22), z: 12.5 }, groundY)
    : null
  const forgeAnchor = !inside
    ? resolveAnchor(anchors.forge, { x: 26, y: groundY(5.5, 26), z: 5.5 }, groundY)
    : null

  const isUpperFloor =
    inside &&
    typeof area?.key === 'string' &&
    /(?:2f|second|upper|upstairs|attic|bedroom)/i.test(area.key)

  const fireplaceAnchor = inside
    ? resolveAnchor(
        anchors.fireplace,
        !hasExplicitAnchors && !isUpperFloor
          ? { x: centerX, y: groundY(bounds.minZ + 0.5, centerX) + 0.75, z: bounds.minZ + 0.5 }
          : null,
        groundY,
      )
    : null

  const windowAnchors = []
  if (inside) {
    if (Array.isArray(anchors.windows)) {
      for (const rawWin of anchors.windows) {
        const w = resolveAnchor(rawWin, null, groundY)
        if (w) windowAnchors.push(w)
      }
    } else if (!hasExplicitAnchors) {
      const northZ = bounds.minZ - 0.35
      const span = Math.max(4, bounds.maxX - bounds.minX)
      const count = span >= 10 ? 3 : 2
      for (let i = 0; i < count; i++) {
        const frac = count === 1 ? 0.5 : (i + 0.5) / count
        const wx = lerp(bounds.minX + 1.2, bounds.maxX - 1.2, frac)
        windowAnchors.push({ x: wx, y: groundY(northZ, wx) + 2.65, z: northZ })
      }
    }
  }

  const chandelierAnchors = []
  if (inside) {
    if (Array.isArray(anchors.chandelier)) {
      for (const rawCh of anchors.chandelier) {
        const c = resolveAnchor(rawCh, null, groundY)
        if (c) chandelierAnchors.push(c)
      }
    } else if (anchors.chandelier !== null && anchors.chandelier !== false) {
      const c = resolveAnchor(
        anchors.chandelier,
        { x: centerX, y: groundY(centerZ, centerX) + 4.1, z: centerZ },
        groundY,
      )
      if (c) chandelierAnchors.push(c)
    }
  }

  if (!inside) {
    const portico = resolveAnchor(anchors.portico, { x: 8, y: 4.2, z: 2 }, groundY)
    const gate = resolveAnchor(anchors.gate, { x: 8, y: 2.6, z: 17.5 }, groundY)
    const garden = resolveAnchor(anchors.garden, { x: -8, y: 2.2, z: 8 }, groundY)

    // Warm ivory-gold courtyard bounce near villa portico
    if (portico) {
      addBounceLight({
        x: portico.x,
        y: Math.max(portico.y, groundY(portico.z, portico.x) + 3.2),
        z: portico.z,
        dayColor: 0xffe4b5,
        nightColor: 0xffc67a,
        dayIntensity: 1.75,
        nightIntensity: 0.95,
        distance: 18,
        mode: 'breath',
        phase: 0.3,
      })
    }
    // Crisp turquoise water-caustic bounce above fountain
    if (fountainAnchor) {
      addBounceLight({
        x: fountainAnchor.x,
        y: fountainAnchor.y + 1.8,
        z: fountainAnchor.z,
        dayColor: 0x6eeae8,
        nightColor: 0x5ca9e6,
        dayIntensity: 1.35,
        nightIntensity: 0.6,
        distance: 12,
        mode: 'caustic',
        phase: 1.1,
      })
    }
    // Crisp turquoise water-caustic bounce over koi pond
    if (pondAnchor) {
      addBounceLight({
        x: pondAnchor.x,
        y: pondAnchor.y + 1.6,
        z: pondAnchor.z,
        dayColor: 0x64e2dc,
        nightColor: 0x599fe0,
        dayIntensity: 1.25,
        nightIntensity: 0.55,
        distance: 13,
        mode: 'caustic',
        phase: 2.4,
      })
    }
    // Warm forge ember glow
    if (forgeAnchor) {
      addBounceLight({
        x: forgeAnchor.x,
        y: forgeAnchor.y + 1.5,
        z: forgeAnchor.z,
        dayColor: 0xff7b29,
        nightColor: 0xff6e1c,
        dayIntensity: 1.75,
        nightIntensity: 2.75,
        distance: 12,
        mode: 'fire',
        phase: 0.7,
      })
    }
    // Warm gatehouse lantern glow
    if (gate) {
      addBounceLight({
        x: gate.x,
        y: Math.max(gate.y, groundY(gate.z, gate.x) + 2.5),
        z: gate.z,
        dayColor: 0xffc778,
        nightColor: 0xffb154,
        dayIntensity: 0.95,
        nightIntensity: 2.55,
        distance: 14,
        mode: 'lantern',
        phase: 1.8,
      })
    }
    // Soft emerald garden bounce
    if (garden) {
      addBounceLight({
        x: garden.x,
        y: Math.max(garden.y, groundY(garden.z, garden.x) + 2.1),
        z: garden.z,
        dayColor: seasonKey === 'autumn' ? 0xe5a45c : seasonKey === 'winter' ? 0xaad4f5 : 0x86df7e,
        nightColor: 0x5a85b8,
        dayIntensity: 1.2,
        nightIntensity: 0.38,
        distance: 16,
        mode: 'breath',
        phase: 3.1,
      })
    }
  } else {
    // Interior 1F fireplace warm flickering PointLight
    if (fireplaceAnchor) {
      addBounceLight({
        x: fireplaceAnchor.x,
        y: fireplaceAnchor.y + 0.65,
        z: fireplaceAnchor.z + 0.65,
        dayColor: 0xff8430,
        nightColor: 0xff7724,
        dayIntensity: 2.7,
        nightIntensity: 3.35,
        distance: 15,
        mode: 'fire',
        phase: 0.4,
      })
    }
    // Warm golden morning bounce pools inside each stained-glass north window
    windowAnchors.forEach((win, i) => {
      const tint = win.color != null ? win.color : 0xffd996
      addBounceLight({
        x: win.x,
        y: groundY(win.z + 1.4, win.x) + 1.45,
        z: win.z + 1.4,
        dayColor: tint,
        nightColor: 0x7ca6f5,
        dayIntensity: 1.35,
        nightIntensity: 0.55,
        distance: 10.5,
        mode: 'breath',
        phase: i * 1.15,
      })
    })
    // Overhead chandelier warm PointLight(s)
    chandelierAnchors.forEach((ch, i) => {
      addBounceLight({
        x: ch.x,
        y: ch.y,
        z: ch.z,
        dayColor: 0xffe0a8,
        nightColor: 0xffcc78,
        dayIntensity: 2.05,
        nightIntensity: 2.95,
        distance: 19,
        mode: 'lantern',
        phase: 0.9 + i * 1.3,
      })
    })
  }

  // =========================================================================
  // PART 2C: Volumetric God Rays (丁达尔光束)
  // =========================================================================
  const godRays = []
  const unitRayGeo = trackGeo(new T.PlaneGeometry(1, 1))

  function addGodRay({
    x,
    y,
    z,
    width,
    height,
    dayColor = 0xffe29e,
    nightColor = 0x9ec6ff,
    dayOpacity = 0.19,
    nightOpacity = 0.085,
    rotZ = -0.56,
    rotX = -0.18,
    rotY = 0.14,
    phase = 0,
    speed = 0.55,
  }) {
    const mat = trackMat(
      new T.MeshBasicMaterial({
        map: godRayTex,
        color: dayColor,
        transparent: true,
        opacity: dayOpacity,
        blending: T.AdditiveBlending,
        depthWrite: false,
        side: T.DoubleSide,
        fog: false,
      }),
    )
    const mesh = new T.Mesh(unitRayGeo, mat)
    mesh.position.set(x, y, z)
    mesh.scale.set(width, height, 1)
    mesh.rotation.set(rotX, rotY, rotZ)
    mesh.renderOrder = 6
    mesh.frustumCulled = false
    trackObj(mesh)
    godRays.push({
      mesh,
      mat,
      baseX: x,
      dayColor: new T.Color(dayColor),
      nightColor: new T.Color(nightColor),
      dayOpacity,
      nightOpacity,
      phase,
      speed,
    })
    return mesh
  }

  if (!inside) {
    const dayRayTint =
      seasonKey === 'winter'
        ? 0xdceeff
        : seasonKey === 'autumn'
          ? 0xffcf82
          : seasonKey === 'summer'
            ? 0xfff0b5
            : 0xffe3a4
    // 5 broad sunlit golden god-ray sheets across estate landmarks
    const exteriorShafts = [
      // Gatehouse
      { x: 8.2, y: groundY(16.8, 8.2) + 6.4, z: 16.8, w: 8.8, h: 15.0, op: 0.175, phase: 0.2 },
      // Fountain plaza
      {
        x: (fountainAnchor?.x ?? 8) + 0.5,
        y: (fountainAnchor?.y ?? 0) + 6.8,
        z: (fountainAnchor?.z ?? 10) - 0.2,
        w: 11.2,
        h: 16.2,
        op: 0.205,
        phase: 1.4,
      },
      // West pergola & garden
      { x: -7.5, y: groundY(7.5, -7.5) + 6.4, z: 7.5, w: 9.8, h: 15.5, op: 0.18, phase: 2.5 },
      // Villa terrace & portico
      { x: 8.0, y: groundY(2.2, 8.0) + 7.2, z: 2.2, w: 12.0, h: 16.5, op: 0.21, phase: 3.7 },
      // East koi pond
      {
        x: (pondAnchor?.x ?? 22) - 0.5,
        y: (pondAnchor?.y ?? 0) + 6.4,
        z: (pondAnchor?.z ?? 12.5) - 0.3,
        w: 10.5,
        h: 15.6,
        op: 0.185,
        phase: 4.9,
      },
    ]
    for (const s of exteriorShafts) {
      addGodRay({
        x: s.x,
        y: s.y,
        z: s.z,
        width: s.w,
        height: s.h,
        dayColor: dayRayTint,
        nightColor: 0x99c0ff,
        dayOpacity: s.op,
        nightOpacity: s.op * 0.46,
        rotZ: -0.56, // ~32 deg morning sun diagonal
        rotX: -0.18,
        rotY: 0.12,
        phase: s.phase,
        speed: 0.45 + (s.phase % 0.35),
      })
    }
  } else {
    // Interior diagonal sunbeams pouring inward from each north stained-glass window
    windowAnchors.forEach((win, i) => {
      const floorY = groundY(win.z + 2.2, win.x)
      const topY = Math.max(win.y, floorY + 2.6)
      const midY = lerp(floorY + 0.15, topY + 0.35, 0.52)
      const tint = win.color != null ? win.color : 0xffdf99
      addGodRay({
        x: win.x + 0.65,
        y: midY,
        z: win.z + 1.55,
        width: win.width ?? 2.35,
        height: win.height ?? 5.4,
        dayColor: tint,
        nightColor: 0x8fb5ff,
        dayOpacity: 0.23,
        nightOpacity: 0.11,
        rotZ: -0.44,
        rotX: -0.54, // Slants inward from north wall onto crimson carpet / floor
        rotY: 0.08,
        phase: i * 1.35,
        speed: 0.52,
      })
    })
  }

  // =========================================================================
  // PART 2D: Screen Glow / Sun Bloom Halo & Lantern / Hearth Halos
  // =========================================================================
  const halos = []
  function addHalo({
    x,
    y,
    z,
    scale,
    dayColor,
    nightColor = dayColor,
    dayOpacity,
    nightOpacity = dayOpacity,
    mode = 'steady',
    phase = 0,
    renderOrder = 7,
  }) {
    const mat = trackMat(
      new T.SpriteMaterial({
        map: softGlowTex,
        color: dayColor,
        transparent: true,
        opacity: dayOpacity,
        blending: T.AdditiveBlending,
        depthWrite: false,
        fog: false,
      }),
    )
    const sprite = new T.Sprite(mat)
    sprite.position.set(x, y, z)
    sprite.scale.set(scale, scale, 1)
    sprite.renderOrder = renderOrder
    trackObj(sprite)
    halos.push({
      sprite,
      mat,
      baseScale: scale,
      dayColor: new T.Color(dayColor),
      nightColor: new T.Color(nightColor),
      dayOpacity,
      nightOpacity,
      mode,
      phase,
    })
    return sprite
  }

  if (!inside) {
    // High upper-left sky dreamy Sun Bloom Halo (Octopath Traveler backlit sky veil)
    addHalo({
      x: -16.5,
      y: 20.5,
      z: -14.0,
      scale: 28,
      dayColor: seasonKey === 'autumn' ? 0xffcb82 : seasonKey === 'winter' ? 0xe0f0ff : 0xffe6a8,
      nightColor: 0x9ac0ff,
      dayOpacity: 0.34,
      nightOpacity: 0.16,
      mode: 'sun',
      phase: 0,
      renderOrder: 4,
    })
    // Secondary crisp solar core bloom
    addHalo({
      x: -16.5,
      y: 20.5,
      z: -13.5,
      scale: 11.5,
      dayColor: 0xfff6db,
      nightColor: 0xd4e6ff,
      dayOpacity: 0.42,
      nightOpacity: 0.2,
      mode: 'sun',
      phase: 0.8,
      renderOrder: 4,
    })

    // Gate pillar & portico lantern halos + custom lantern anchors
    const lanternPositions = []
    if (Array.isArray(anchors.lanterns) && anchors.lanterns.length > 0) {
      for (const l of anchors.lanterns) {
        const p = resolveAnchor(l, null, groundY)
        if (p) lanternPositions.push(p)
      }
    } else {
      lanternPositions.push(
        { x: 5.6, y: groundY(17.5, 5.6) + 2.45, z: 17.5 },
        { x: 10.4, y: groundY(17.5, 10.4) + 2.45, z: 17.5 },
        { x: 5.2, y: groundY(2.6, 5.2) + 3.1, z: 2.6 },
        { x: 10.8, y: groundY(2.6, 10.8) + 3.1, z: 2.6 },
      )
    }
    lanternPositions.forEach((p, idx) => {
      addHalo({
        x: p.x,
        y: p.y,
        z: p.z,
        scale: p.size ?? 2.8,
        dayColor: 0xffd088,
        nightColor: 0xffae4a,
        dayOpacity: 0.2,
        nightOpacity: 0.62,
        mode: 'lantern',
        phase: idx * 1.1,
      })
    })

    if (forgeAnchor) {
      addHalo({
        x: forgeAnchor.x,
        y: forgeAnchor.y + 1.15,
        z: forgeAnchor.z,
        scale: 3.4,
        dayColor: 0xff8c38,
        nightColor: 0xff7320,
        dayOpacity: 0.34,
        nightOpacity: 0.68,
        mode: 'fire',
        phase: 0.5,
      })
    }
  } else {
    if (fireplaceAnchor) {
      addHalo({
        x: fireplaceAnchor.x,
        y: fireplaceAnchor.y + 0.55,
        z: fireplaceAnchor.z + 0.35,
        scale: 3.8,
        dayColor: 0xff913a,
        nightColor: 0xff7d28,
        dayOpacity: 0.45,
        nightOpacity: 0.65,
        mode: 'fire',
        phase: 0.3,
      })
    }
    windowAnchors.forEach((win, i) => {
      addHalo({
        x: win.x,
        y: Math.max(win.y, groundY(win.z, win.x) + 2.4),
        z: win.z + 0.25,
        scale: 4.2,
        dayColor: win.color != null ? win.color : 0xffe4a8,
        nightColor: 0x94bbff,
        dayOpacity: 0.34,
        nightOpacity: 0.18,
        mode: 'sun',
        phase: i * 0.9,
      })
    })
    chandelierAnchors.forEach((ch, i) => {
      addHalo({
        x: ch.x,
        y: ch.y - 0.15,
        z: ch.z,
        scale: 4.4,
        dayColor: 0xffe2a6,
        nightColor: 0xffc66e,
        dayOpacity: 0.28,
        nightOpacity: 0.52,
        mode: 'lantern',
        phase: 1.5 + i,
      })
    })
  }

  // =========================================================================
  // PART 3: Multi-Layer HD-2D Particle Systems (All Pre-Allocated, Zero GC)
  // =========================================================================

  // --- Layer 1: Golden Floating Sun Motes / Night Fireflies (120 particles) ---
  const MOTE_COUNT = 120
  const motePos = new Float32Array(MOTE_COUNT * 3)
  const moteCol = new Float32Array(MOTE_COUNT * 3)
  const moteBaseX = new Float32Array(MOTE_COUNT)
  const moteBaseY = new Float32Array(MOTE_COUNT)
  const moteBaseZ = new Float32Array(MOTE_COUNT)
  const motePhase = new Float32Array(MOTE_COUNT)
  const moteSpeed = new Float32Array(MOTE_COUNT)
  const moteAmp = new Float32Array(MOTE_COUNT)
  const moteZone = new Uint8Array(MOTE_COUNT) // 0=courtyard/room, 1=garden/pond firefly bias

  for (let i = 0; i < MOTE_COUNT; i++) {
    let bx
    let bz
    let by
    if (!inside) {
      // Bias ~45% near garden & pond so night fireflies gather organically around foliage & water
      if (i < 28) {
        bx = -8 + (rand() - 0.5) * 11
        bz = 8 + (rand() - 0.5) * 14
        moteZone[i] = 1
      } else if (i < 54) {
        bx = (pondAnchor?.x ?? 22) + (rand() - 0.5) * 10
        bz = (pondAnchor?.z ?? 12.5) + (rand() - 0.5) * 11
        moteZone[i] = 1
      } else {
        bx = lerp(bounds.minX + 1, bounds.maxX - 1, rand())
        bz = lerp(bounds.minZ + 1, bounds.maxZ - 1, rand())
        moteZone[i] = 0
      }
      by = groundY(bz, bx) + 0.45 + rand() * 4.4
    } else {
      bx = lerp(bounds.minX + 0.5, bounds.maxX - 0.5, rand())
      bz = lerp(bounds.minZ + 0.5, bounds.maxZ - 0.5, rand())
      by = groundY(bz, bx) + 0.45 + rand() * 3.2
      moteZone[i] = 0
    }
    moteBaseX[i] = bx
    moteBaseY[i] = by
    moteBaseZ[i] = bz
    motePhase[i] = rand() * Math.PI * 2
    moteSpeed[i] = 0.55 + rand() * 0.95
    moteAmp[i] = 0.25 + rand() * 0.55
    motePos[i * 3] = bx
    motePos[i * 3 + 1] = by
    motePos[i * 3 + 2] = bz
    moteCol[i * 3] = 1.0
    moteCol[i * 3 + 1] = 0.9
    moteCol[i * 3 + 2] = 0.55
  }

  const motePosAttr = new T.BufferAttribute(motePos, 3).setUsage(T.DynamicDrawUsage)
  const moteColAttr = new T.BufferAttribute(moteCol, 3).setUsage(T.DynamicDrawUsage)
  const moteGeo = trackGeo(new T.BufferGeometry())
    .setAttribute('position', motePosAttr)
    .setAttribute('color', moteColAttr)
  const moteMat = trackMat(
    new T.PointsMaterial({
      map: softGlowTex,
      size: inside ? 0.16 : 0.22,
      transparent: true,
      opacity: 0.85,
      vertexColors: true,
      depthWrite: false,
      blending: T.AdditiveBlending,
      fog: false,
    }),
  )
  const motePoints = new T.Points(moteGeo, moteMat)
  motePoints.frustumCulled = false
  motePoints.renderOrder = 7
  trackObj(motePoints)

  // --- Layer 2: Fountain Water Spray & Mist (90 particles, Exterior) ---
  let fountainSystem = null
  if (!inside && fountainAnchor) {
    const COUNT = 90
    const MIST_START = 70
    const pos = new Float32Array(COUNT * 3)
    const col = new Float32Array(COUNT * 3)
    const vx = new Float32Array(COUNT)
    const vy = new Float32Array(COUNT)
    const vz = new Float32Array(COUNT)
    const age = new Float32Array(COUNT)
    const maxAge = new Float32Array(COUNT)
    const fx = fountainAnchor.x
    const fz = fountainAnchor.z
    const basinY = fountainAnchor.y + 0.42
    const nozzleY = fountainAnchor.y + 1.62

    const spawnDroplet = (i, prewarmFrac = 0) => {
      const isMist = i >= MIST_START
      const angle = rand() * Math.PI * 2
      if (isMist) {
        const r = 0.3 + rand() * 0.95
        pos[i * 3] = fx + Math.cos(angle) * r
        pos[i * 3 + 1] = basinY + rand() * 0.35
        pos[i * 3 + 2] = fz + Math.sin(angle) * r
        vx[i] = Math.cos(angle) * (0.12 + rand() * 0.22)
        vy[i] = 0.35 + rand() * 0.45
        vz[i] = Math.sin(angle) * (0.12 + rand() * 0.22)
        maxAge[i] = 0.65 + rand() * 0.65
      } else {
        const speed = 0.45 + rand() * 0.92
        pos[i * 3] = fx + Math.cos(angle) * (0.04 + rand() * 0.08)
        pos[i * 3 + 1] = nozzleY + rand() * 0.08
        pos[i * 3 + 2] = fz + Math.sin(angle) * (0.04 + rand() * 0.08)
        vx[i] = Math.cos(angle) * speed
        vy[i] = 2.0 + rand() * 1.15
        vz[i] = Math.sin(angle) * speed
        maxAge[i] = 0.85 + rand() * 0.45
      }
      age[i] = 0
      if (prewarmFrac > 0) {
        const dtSim = maxAge[i] * prewarmFrac
        age[i] = dtSim
        pos[i * 3] += vx[i] * dtSim
        pos[i * 3 + 2] += vz[i] * dtSim
        if (isMist) {
          pos[i * 3 + 1] += vy[i] * dtSim
        } else {
          pos[i * 3 + 1] += vy[i] * dtSim - 0.5 * 7.2 * dtSim * dtSim
          vy[i] -= 7.2 * dtSim
          if (pos[i * 3 + 1] < basinY) {
            pos[i * 3 + 1] = basinY + 0.05
          }
        }
      }
    }

    for (let i = 0; i < COUNT; i++) {
      spawnDroplet(i, rand())
    }

    const posAttr = new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage)
    const colAttr = new T.BufferAttribute(col, 3).setUsage(T.DynamicDrawUsage)
    const geo = trackGeo(new T.BufferGeometry())
      .setAttribute('position', posAttr)
      .setAttribute('color', colAttr)
    const mat = trackMat(
      new T.PointsMaterial({
        map: sparkleTex,
        size: 0.165,
        transparent: true,
        opacity: 0.88,
        vertexColors: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    )
    const points = new T.Points(geo, mat)
    points.frustumCulled = false
    points.renderOrder = 7
    trackObj(points)
    fountainSystem = {
      count: COUNT,
      mistStart: MIST_START,
      pos,
      col,
      vx,
      vy,
      vz,
      age,
      maxAge,
      basinY,
      posAttr,
      colAttr,
      mat,
      points,
      spawnDroplet,
    }
  }

  // --- Layer 3: Pond Water Sparkles (35 particles, Exterior) ---
  let pondSystem = null
  if (!inside && pondAnchor) {
    const COUNT = 35
    const pos = new Float32Array(COUNT * 3)
    const col = new Float32Array(COUNT * 3)
    const baseX = new Float32Array(COUNT)
    const baseZ = new Float32Array(COUNT)
    const phase = new Float32Array(COUNT)
    const speed = new Float32Array(COUNT)
    const rx = Number.isFinite(pondAnchor.rx)
      ? pondAnchor.rx
      : Number.isFinite(pondAnchor.width)
        ? pondAnchor.width * 0.42
        : 3.1
    const rz = Number.isFinite(pondAnchor.rz)
      ? pondAnchor.rz
      : Number.isFinite(pondAnchor.depth)
        ? pondAnchor.depth * 0.42
        : 2.35
    const waterY = pondAnchor.y + 0.08

    for (let i = 0; i < COUNT; i++) {
      const a = rand() * Math.PI * 2
      const r = Math.sqrt(rand())
      const px = pondAnchor.x + Math.cos(a) * r * rx
      const pz = pondAnchor.z + Math.sin(a) * r * rz
      baseX[i] = px
      baseZ[i] = pz
      phase[i] = rand() * Math.PI * 2
      speed[i] = 1.6 + rand() * 2.2
      pos[i * 3] = px
      pos[i * 3 + 1] = waterY
      pos[i * 3 + 2] = pz
      col[i * 3] = 0.85
      col[i * 3 + 1] = 0.98
      col[i * 3 + 2] = 1.0
    }

    const posAttr = new T.BufferAttribute(pos, 3).setUsage(T.DynamicDrawUsage)
    const colAttr = new T.BufferAttribute(col, 3).setUsage(T.DynamicDrawUsage)
    const geo = trackGeo(new T.BufferGeometry())
      .setAttribute('position', posAttr)
      .setAttribute('color', colAttr)
    const mat = trackMat(
      new T.PointsMaterial({
        map: sparkleTex,
        size: 0.24,
        transparent: true,
        opacity: 0.92,
        vertexColors: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    )
    const points = new T.Points(geo, mat)
    points.frustumCulled = false
    points.renderOrder = 7
    trackObj(points)
    pondSystem = {
      count: COUNT,
      pos,
      col,
      baseX,
      baseZ,
      waterY,
      phase,
      speed,
      posAttr,
      colAttr,
      mat,
      points,
    }
  }

  // --- Layer 4: Forge / Fireplace Rising Embers & Warm Smoke (45 particles) ---
  let emberSystem = null
  const fireSource = !inside ? forgeAnchor : fireplaceAnchor
  if (fireSource) {
    const SPARK_COUNT = 35
    const SMOKE_COUNT = 10
    const ox = fireSource.x
    const oy = fireSource.y + (inside ? 0.35 : 0.85)
    const oz = fireSource.z + (inside ? 0.15 : 0)

    const sparkPos = new Float32Array(SPARK_COUNT * 3)
    const sparkCol = new Float32Array(SPARK_COUNT * 3)
    const sparkAge = new Float32Array(SPARK_COUNT)
    const sparkMax = new Float32Array(SPARK_COUNT)
    const sparkVy = new Float32Array(SPARK_COUNT)
    const sparkRad = new Float32Array(SPARK_COUNT)
    const sparkPhase = new Float32Array(SPARK_COUNT)
    const sparkSwirl = new Float32Array(SPARK_COUNT)

    const spawnSpark = (i, prewarm = 0) => {
      sparkMax[i] = 1.1 + rand() * 1.35
      sparkAge[i] = sparkMax[i] * prewarm
      sparkVy[i] = (inside ? 0.85 : 1.15) + rand() * 0.75
      sparkRad[i] = 0.08 + rand() * 0.28
      sparkPhase[i] = rand() * Math.PI * 2
      sparkSwirl[i] = (rand() < 0.5 ? -1 : 1) * (2.2 + rand() * 2.6)
      const a = sparkAge[i]
      const r = sparkRad[i] * (0.45 + 0.9 * (a / sparkMax[i]))
      sparkPos[i * 3] = ox + Math.cos(a * sparkSwirl[i] + sparkPhase[i]) * r
      sparkPos[i * 3 + 1] = oy + sparkVy[i] * a
      sparkPos[i * 3 + 2] = oz + Math.sin(a * sparkSwirl[i] + sparkPhase[i]) * r
    }
    for (let i = 0; i < SPARK_COUNT; i++) spawnSpark(i, rand())

    const sparkPosAttr = new T.BufferAttribute(sparkPos, 3).setUsage(T.DynamicDrawUsage)
    const sparkColAttr = new T.BufferAttribute(sparkCol, 3).setUsage(T.DynamicDrawUsage)
    const sparkGeo = trackGeo(new T.BufferGeometry())
      .setAttribute('position', sparkPosAttr)
      .setAttribute('color', sparkColAttr)
    const sparkMat = trackMat(
      new T.PointsMaterial({
        map: softGlowTex,
        size: inside ? 0.145 : 0.17,
        transparent: true,
        opacity: 0.95,
        vertexColors: true,
        depthWrite: false,
        blending: T.AdditiveBlending,
      }),
    )
    const sparkPoints = new T.Points(sparkGeo, sparkMat)
    sparkPoints.frustumCulled = false
    sparkPoints.renderOrder = 8
    trackObj(sparkPoints)

    // 10 soft rising warm smoke wisps (total 35 + 10 = 45 particles)
    const smokePos = new Float32Array(SMOKE_COUNT * 3)
    const smokeCol = new Float32Array(SMOKE_COUNT * 3)
    const smokeAge = new Float32Array(SMOKE_COUNT)
    const smokeMax = new Float32Array(SMOKE_COUNT)
    const smokeVy = new Float32Array(SMOKE_COUNT)
    const smokePhase = new Float32Array(SMOKE_COUNT)

    const spawnSmoke = (i, prewarm = 0) => {
      smokeMax[i] = 2.0 + rand() * 1.4
      smokeAge[i] = smokeMax[i] * prewarm
      smokeVy[i] = 0.55 + rand() * 0.35
      smokePhase[i] = rand() * Math.PI * 2
      const a = smokeAge[i]
      smokePos[i * 3] = ox + Math.sin(a * 1.2 + smokePhase[i]) * 0.24
      smokePos[i * 3 + 1] = oy + 0.35 + smokeVy[i] * a
      smokePos[i * 3 + 2] = oz + Math.cos(a * 1.1 + smokePhase[i]) * 0.22
    }
    for (let i = 0; i < SMOKE_COUNT; i++) spawnSmoke(i, rand())

    const smokePosAttr = new T.BufferAttribute(smokePos, 3).setUsage(T.DynamicDrawUsage)
    const smokeColAttr = new T.BufferAttribute(smokeCol, 3).setUsage(T.DynamicDrawUsage)
    const smokeGeo = trackGeo(new T.BufferGeometry())
      .setAttribute('position', smokePosAttr)
      .setAttribute('color', smokeColAttr)
    const smokeMat = trackMat(
      new T.PointsMaterial({
        map: softGlowTex,
        size: inside ? 0.42 : 0.58,
        transparent: true,
        opacity: inside ? 0.16 : 0.22,
        vertexColors: true,
        depthWrite: false,
        blending: T.NormalBlending,
      }),
    )
    const smokePoints = new T.Points(smokeGeo, smokeMat)
    smokePoints.frustumCulled = false
    smokePoints.renderOrder = 6
    trackObj(smokePoints)

    emberSystem = {
      ox,
      oy,
      oz,
      sparkCount: SPARK_COUNT,
      sparkPos,
      sparkCol,
      sparkAge,
      sparkMax,
      sparkVy,
      sparkRad,
      sparkPhase,
      sparkSwirl,
      sparkPosAttr,
      sparkColAttr,
      sparkPoints,
      spawnSpark,
      smokeCount: SMOKE_COUNT,
      smokePos,
      smokeCol,
      smokeAge,
      smokeMax,
      smokeVy,
      smokePhase,
      smokePosAttr,
      smokeColAttr,
      smokePoints,
      spawnSmoke,
    }
  }

  // =========================================================================
  // PART 1: Real Rapier3D Physics Engine (Exterior + Interior)
  // =========================================================================
  const PETAL_COUNT = inside ? 0 : 36
  let petalPoints = null
  let petalPos = null
  let petalPosAttr = null
  let petalMat = null
  const petalBodies = []
  const petalLife = new Float32Array(PETAL_COUNT)

  if (PETAL_COUNT > 0) {
    petalPos = new Float32Array(PETAL_COUNT * 3)
    const petalCol = new Float32Array(PETAL_COUNT * 3)
    const palette =
      seasonKey === 'winter'
        ? [0xd6ecff, 0xffffff]
        : seasonKey === 'autumn'
          ? [0xe87630, 0xffd166]
          : seasonKey === 'summer'
            ? [0x7ed464, 0xf2eca8]
            : [0xff9eb8, 0xfff0e4] // spring manor blossoms
    const cA = new T.Color(palette[0])
    const cB = new T.Color(palette[1])
    const cTmp = new T.Color()
    for (let i = 0; i < PETAL_COUNT; i++) {
      cTmp.copy(cA).lerp(cB, rand())
      petalCol[i * 3] = cTmp.r
      petalCol[i * 3 + 1] = cTmp.g
      petalCol[i * 3 + 2] = cTmp.b
    }
    petalPosAttr = new T.BufferAttribute(petalPos, 3).setUsage(T.DynamicDrawUsage)
    const petalColAttr = new T.BufferAttribute(petalCol, 3)
    const petalGeo = trackGeo(new T.BufferGeometry())
      .setAttribute('position', petalPosAttr)
      .setAttribute('color', petalColAttr)
    petalMat = trackMat(
      new T.PointsMaterial({
        map: petalTex,
        size: seasonKey === 'winter' ? 0.13 : 0.145,
        transparent: true,
        opacity: 0.9,
        vertexColors: true,
        depthWrite: false,
      }),
    )
    petalPoints = new T.Points(petalGeo, petalMat)
    petalPoints.frustumCulled = false
    petalPoints.visible = false
    petalPoints.renderOrder = 7
    trackObj(petalPoints)
  }

  let disposed = false
  let world = null
  let heroCapsule = null
  let gateState = null
  let physAcc = 0
  let simTime = 0
  let fxTime = 0

  // Pre-allocated scratch objects for zero-GC Rapier queries & kinematic updates
  const _qPos = { x: 0, y: 0, z: 0 }
  const _qVel = { x: 0, y: 0, z: 0 }
  const _qRot = { x: 0, y: 0, z: 0, w: 1 }
  const _tmpPos = { x: 0, y: 0, z: 0 }
  const _tmpRot = { x: 0, y: 0, z: 0, w: 1 }
  const _tmpVel = { x: 0, y: 0, z: 0 }

  // Spawn centers for exterior petals (orchard/garden, pergola, courtyard, pond trees)
  const petalSpawnZones = [
    { x: -8, z: 8, rx: 6, rz: 7 },
    { x: -3, z: 4, rx: 5, rz: 5 },
    { x: 8, z: 9, rx: 7, rz: 6 },
    { x: 21, z: 12, rx: 5, rz: 6 },
  ]

  function respawnPetal(i, hero) {
    const body = petalBodies[i]
    if (!body) return
    let x
    let z
    if (hero && Number.isFinite(hero.x) && Number.isFinite(hero.z) && rand() < 0.45) {
      x = hero.x + (rand() - 0.5) * 16
      z = hero.z + (rand() - 0.5) * 12
    } else {
      const zone = petalSpawnZones[i % petalSpawnZones.length]
      x = zone.x + (rand() - 0.5) * zone.rx * 2
      z = zone.z + (rand() - 0.5) * zone.rz * 2
    }
    x = clamp(x, bounds.minX + 0.5, bounds.maxX - 0.5)
    z = clamp(z, bounds.minZ + 0.5, bounds.maxZ - 0.5)
    const y = groundY(z, x) + 2.4 + rand() * 4.4
    _tmpPos.x = x
    _tmpPos.y = y
    _tmpPos.z = z
    body.setTranslation(_tmpPos, true)
    _tmpVel.x = 0.42 + rand() * 0.45
    _tmpVel.y = -0.18 - rand() * 0.22
    _tmpVel.z = (rand() - 0.5) * 0.35
    body.setLinvel(_tmpVel, true)
    petalLife[i] = 4.5 + rand() * 5.5
  }

  function syncDynamicGates(hero, force = false) {
    if (!gateState || !world || !dynamicGates) return
    const rawRatio =
      typeof dynamicGates.getOpenRatio === 'function' ? dynamicGates.getOpenRatio() : 0
    const openRatio = clamp(Number.isFinite(rawRatio) ? rawRatio : 0, 0, 1)
    const heroInThreshold =
      !!hero &&
      Number.isFinite(hero.x) &&
      Number.isFinite(hero.z) &&
      Math.abs(hero.z - gateState.gateZ) < 0.88 &&
      hero.x >= gateState.leftHingeX - 0.35 &&
      hero.x <= gateState.rightHingeX + 0.35

    const shouldBlock = openRatio <= 0.35 && !heroInThreshold
    if (
      !force &&
      Math.abs(openRatio - gateState.lastRatio) < 0.002 &&
      shouldBlock === gateState.lastBlocking
    ) {
      return
    }

    const angle = openRatio * (Math.PI * 0.48)
    const cosA = Math.cos(angle)
    const sinA = Math.sin(angle)
    const halfLeaf = gateState.halfLeaf
    const cy = gateState.centerY

    // Left leaf pivots inward around (leftHingeX, gateZ)
    _tmpPos.x = gateState.leftHingeX + halfLeaf * cosA
    _tmpPos.y = cy
    _tmpPos.z = gateState.gateZ - halfLeaf * sinA
    gateState.leftBody.setTranslation(_tmpPos, true)
    _tmpRot.x = 0
    _tmpRot.y = Math.sin(angle * 0.5)
    _tmpRot.z = 0
    _tmpRot.w = Math.cos(angle * 0.5)
    gateState.leftBody.setRotation(_tmpRot, true)

    // Right leaf pivots inward around (rightHingeX, gateZ)
    _tmpPos.x = gateState.rightHingeX - halfLeaf * cosA
    _tmpPos.y = cy
    _tmpPos.z = gateState.gateZ - halfLeaf * sinA
    gateState.rightBody.setTranslation(_tmpPos, true)
    _tmpRot.x = 0
    _tmpRot.y = -Math.sin(angle * 0.5)
    _tmpRot.z = 0
    _tmpRot.w = Math.cos(angle * 0.5)
    gateState.rightBody.setRotation(_tmpRot, true)

    gateState.leftCollider.setEnabled(shouldBlock)
    gateState.rightCollider.setEnabled(shouldBlock)
    gateState.lastRatio = openRatio
    gateState.lastBlocking = shouldBlock
    world.updateSceneQueries()
  }

  const ready = loadPhysicsEngine()
    .then((R) => {
      if (disposed) return false
      world = new R.World({ x: 0, y: -9.81, z: 0 })
      world.timestep = FIXED_STEP
      heroCapsule = new R.Capsule(0.32, 0.16)

      if (area && area.width > 0 && area.height > 0 && area.cells) {
        const { width: w, height: h, cells } = area

        // 1. Greedy 2D rectangle merging for contiguous non-walkable walls/furniture
        const visited = new Uint8Array(w * h)
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const idx = y * w + x
            if (visited[idx] || walkable(cells[idx])) continue
            let xEnd = x + 1
            while (xEnd < w && !visited[y * w + xEnd] && !walkable(cells[y * w + xEnd])) {
              xEnd++
            }
            let yEnd = y + 1
            outer: while (yEnd < h) {
              for (let xi = x; xi < xEnd; xi++) {
                const nIdx = yEnd * w + xi
                if (visited[nIdx] || walkable(cells[nIdx])) break outer
              }
              yEnd++
            }
            for (let yi = y; yi < yEnd; yi++) {
              for (let xi = x; xi < xEnd; xi++) {
                visited[yi * w + xi] = 1
              }
            }
            const halfX = (xEnd - x) * 0.5
            const halfZ = (yEnd - y) * 0.5
            const cx = (x + xEnd - 1) * 0.5 - 16
            const cz = (y + yEnd - 1) * 0.5 - 10
            world.createCollider(
              R.ColliderDesc.cuboid(halfX, 20, halfZ)
                .setTranslation(cx, 0, cz)
                .setCollisionGroups(WALL_GROUPS),
            )
          }
        }

        // 2. Terraced ground-plane colliders following terrace(z, x) (including stairs & bridge)
        for (let y = 0; y < h; y++) {
          const wz = y - 10
          let runStart = -1
          let runLevel = 0
          for (let x = 0; x <= w; x++) {
            const isWalk = x < w && walkable(cells[y * w + x])
            const level = isWalk ? Math.round(groundY(wz, x - 16) * 20) / 20 : NaN
            if (isWalk && runStart < 0) {
              runStart = x
              runLevel = level
            } else if (runStart >= 0 && (!isWalk || level !== runLevel)) {
              const halfX = (x - runStart) * 0.5
              const cx = (x + runStart - 1) * 0.5 - 16
              world.createCollider(
                R.ColliderDesc.cuboid(halfX, 0.12, 0.5)
                  .setTranslation(cx, runLevel - 0.12, wz)
                  .setFriction(0.65)
                  .setRestitution(0.25)
                  .setCollisionGroups(GROUND_GROUPS),
              )
              if (isWalk) {
                runStart = x
                runLevel = level
              } else {
                runStart = -1
              }
            }
          }
        }
      }

      // 3. Dynamic swinging gate-leaf colliders (Exterior only)
      if (!inside && dynamicGates) {
        const gateZ = Number.isFinite(dynamicGates.z) ? dynamicGates.z : 17
        const leftHingeX = Number.isFinite(dynamicGates.leftHingeX) ? dynamicGates.leftHingeX : 6
        const rightHingeX = Number.isFinite(dynamicGates.rightHingeX)
          ? dynamicGates.rightHingeX
          : 10
        const midX = (leftHingeX + rightHingeX) * 0.5
        const halfLeaf = Math.max(0.25, Math.abs(midX - leftHingeX) * 0.5)
        const centerY = groundY(gateZ, midX) + 2.2

        const leftBody = world.createRigidBody(
          R.RigidBodyDesc.kinematicPositionBased().setTranslation(
            leftHingeX + halfLeaf,
            centerY,
            gateZ,
          ),
        )
        const leftCollider = world.createCollider(
          R.ColliderDesc.cuboid(halfLeaf, 2.2, 0.14).setCollisionGroups(WALL_GROUPS),
          leftBody,
        )

        const rightBody = world.createRigidBody(
          R.RigidBodyDesc.kinematicPositionBased().setTranslation(
            rightHingeX - halfLeaf,
            centerY,
            gateZ,
          ),
        )
        const rightCollider = world.createCollider(
          R.ColliderDesc.cuboid(halfLeaf, 2.2, 0.14).setCollisionGroups(WALL_GROUPS),
          rightBody,
        )

        gateState = {
          gateZ,
          leftHingeX,
          rightHingeX,
          halfLeaf,
          centerY,
          leftBody,
          leftCollider,
          rightBody,
          rightCollider,
          lastRatio: -1,
          lastBlocking: null,
        }
        syncDynamicGates(null, true)
      }

      // 4. 36 Dynamic Rapier3D courtyard petals/leaves (Exterior)
      if (PETAL_COUNT > 0) {
        const gravScale =
          seasonKey === 'winter'
            ? 0.14
            : seasonKey === 'autumn'
              ? 0.115
              : seasonKey === 'summer'
                ? 0.085
                : 0.095
        for (let i = 0; i < PETAL_COUNT; i++) {
          const body = world.createRigidBody(
            R.RigidBodyDesc.dynamic().setGravityScale(gravScale).setLinearDamping(1.55),
          )
          world.createCollider(
            R.ColliderDesc.ball(0.032)
              .setRestitution(0.25)
              .setFriction(0.6)
              .setCollisionGroups(PARTICLE_GROUPS),
            body,
          )
          petalBodies.push(body)
          respawnPetal(i, null)
          // Stagger initial drop heights for immediate visual presence
          const p = body.translation()
          petalPos[i * 3] = p.x
          petalPos[i * 3 + 1] = p.y
          petalPos[i * 3 + 2] = p.z
        }
        petalPosAttr.needsUpdate = true
      }

      world.updateSceneQueries()
      return true
    })
    .catch((err) => {
      console.warn('Manor Rapier3D physics unavailable', err)
      world?.free()
      world = null
      return false
    })

  // =========================================================================
  // Frame Update Loop (60 FPS, Zero Per-Frame Heap Allocations)
  // =========================================================================
  function tick(dt, hero, overview = false, nightPhase = 0) {
    if (disposed) return
    const night =
      typeof nightPhase === 'number' && Number.isFinite(nightPhase)
        ? clamp(nightPhase, 0, 1)
        : nightPhase
          ? 1
          : 0
    const stepDt = dt > 0 ? Math.min(dt, 0.05) : 0
    fxTime += stepDt

    // 1. Sync dynamic gate colliders every frame (even when paused, stays consistent)
    if (gateState) {
      syncDynamicGates(hero, false)
    }

    // 2. Step Rapier3D physics for exterior dynamic petals
    if (world && PETAL_COUNT > 0 && petalPoints) {
      petalPoints.visible = !overview && simTime > 0
      if (!overview && stepDt > 0) {
        petalMat.opacity = lerp(0.92, 0.62, night)
        physAcc += stepDt
        if (physAcc >= FIXED_STEP) {
          while (physAcc >= FIXED_STEP) {
            physAcc -= FIXED_STEP
            simTime += FIXED_STEP
            for (let i = 0; i < PETAL_COUNT; i++) {
              const body = petalBodies[i]
              const p = body.translation()
              petalLife[i] -= FIXED_STEP
              if (
                petalLife[i] <= 0 ||
                p.y < -8 ||
                p.x < bounds.minX - 4 ||
                p.x > bounds.maxX + 4 ||
                p.z < bounds.minZ - 4 ||
                p.z > bounds.maxZ + 4
              ) {
                respawnPetal(i, hero)
              } else if (!body.isSleeping()) {
                const v = body.linvel()
                const swirlX = 0.038 * (1 + 0.55 * Math.sin(i * 1.7 + simTime * 1.35))
                const swirlZ = 0.032 * Math.cos(i * 2.9 + simTime * 1.15)
                const liftY = 0.012 * Math.sin(i * 3.3 + simTime * 2.1)
                _tmpVel.x = v.x + swirlX
                _tmpVel.y = v.y + liftY
                _tmpVel.z = v.z + swirlZ
                body.setLinvel(_tmpVel, true)
              }
            }
            world.step()
          }
          for (let i = 0; i < PETAL_COUNT; i++) {
            const p = petalBodies[i].translation()
            petalPos[i * 3] = p.x
            petalPos[i * 3 + 1] = p.y
            petalPos[i * 3 + 2] = p.z
          }
          petalPosAttr.needsUpdate = true
        }
      }
    }

    // 3. Multi-Bounce GI light updates (fire flicker, water caustics, lantern breath)
    for (let i = 0; i < giEntries.length; i++) {
      const g = giEntries[i]
      g.light.color.copy(g.dayColor).lerp(g.nightColor, night)
      let intensity = lerp(g.dayIntensity, g.nightIntensity, night)
      if (g.mode === 'fire') {
        const flick =
          1 +
          0.11 * Math.sin(fxTime * 9.3 + g.phase) +
          0.07 * Math.sin(fxTime * 16.7 + g.phase * 2.1) +
          0.04 * Math.cos(fxTime * 23.1)
        intensity *= flick
      } else if (g.mode === 'caustic') {
        intensity *= 0.9 + 0.14 * Math.sin(fxTime * 3.1 + g.phase) * Math.cos(fxTime * 1.9)
      } else if (g.mode === 'lantern') {
        intensity *= 0.95 + 0.07 * Math.sin(fxTime * 4.2 + g.phase)
      } else if (g.mode === 'breath') {
        intensity *= 0.96 + 0.04 * Math.sin(fxTime * 1.3 + g.phase)
      }
      g.light.intensity = intensity
    }

    // 4. Volumetric God Rays (shimmer + day-to-moonlight transition)
    const overviewRayScale = overview ? 0.55 : 1.0
    for (let i = 0; i < godRays.length; i++) {
      const r = godRays[i]
      r.mat.color.copy(r.dayColor).lerp(r.nightColor, night)
      const shimmer =
        0.84 +
        0.12 * Math.sin(fxTime * r.speed + r.phase) +
        0.06 * Math.cos(fxTime * (r.speed * 1.7) + r.phase * 1.9)
      r.mat.opacity = lerp(r.dayOpacity, r.nightOpacity, night) * shimmer * overviewRayScale
      r.mesh.position.x = r.baseX + Math.sin(fxTime * 0.25 + r.phase) * 0.18
    }

    // 5. Sun Bloom Halo & Lantern / Hearth Halos
    for (let i = 0; i < halos.length; i++) {
      const h = halos[i]
      h.mat.color.copy(h.dayColor).lerp(h.nightColor, night)
      let op = lerp(h.dayOpacity, h.nightOpacity, night)
      let sc = h.baseScale
      if (h.mode === 'fire') {
        const f = 1 + 0.12 * Math.sin(fxTime * 10.5 + h.phase) + 0.06 * Math.sin(fxTime * 18.2)
        op *= f
        sc *= 0.96 + 0.08 * f
      } else if (h.mode === 'lantern') {
        const b = 1 + 0.08 * Math.sin(fxTime * 3.7 + h.phase)
        op *= b
        sc *= 0.97 + 0.04 * b
      } else if (h.mode === 'sun') {
        op *= (0.94 + 0.06 * Math.sin(fxTime * 0.8 + h.phase)) * (overview ? 0.65 : 1.0)
      }
      h.mat.opacity = op
      h.sprite.scale.set(sc, sc, 1)
    }

    if (stepDt <= 0) return

    // 6. Layer 1: Golden Floating Sun Motes / Night Fireflies
    motePoints.visible = !overview
    if (!overview) {
      const fireflyFactor = inside ? 0 : night
      moteMat.opacity = inside ? 0.78 : lerp(0.84, 0.95, fireflyFactor)
      for (let i = 0; i < MOTE_COUNT; i++) {
        const ph = motePhase[i]
        const sp = moteSpeed[i]
        const amp = moteAmp[i]
        const t = fxTime * sp + ph
        const i3 = i * 3
        motePos[i3] = moteBaseX[i] + Math.sin(t) * amp + Math.cos(t * 0.43) * 0.22
        motePos[i3 + 1] =
          moteBaseY[i] + Math.sin(t * 0.75 + 1.1) * (amp * 0.65) - fireflyFactor * 0.45 * moteZone[i]
        motePos[i3 + 2] = moteBaseZ[i] + Math.cos(t * 0.88) * amp

        // Asynchronous bokeh / firefly pulse
        const pulse =
          fireflyFactor > 0.15
            ? Math.pow(0.5 + 0.5 * Math.sin(fxTime * (1.8 + sp) + ph * 2.3), 2.2)
            : 0.62 + 0.38 * Math.sin(t * 1.4)
        const boost = moteZone[i] ? lerp(1.0, 1.35, fireflyFactor) : lerp(1.0, 0.55, fireflyFactor)
        const lum = clamp(pulse * boost, 0.08, 1.25)

        // Day: warm golden bokeh (1.0, 0.90, 0.58) -> Night firefly: glowing gold-lime (0.95, 1.0, 0.42)
        moteCol[i3] = lerp(1.0, 0.96, fireflyFactor) * lum
        moteCol[i3 + 1] = lerp(0.89, 1.0, fireflyFactor) * lum
        moteCol[i3 + 2] = lerp(0.56, 0.36, fireflyFactor) * lum
      }
      motePosAttr.needsUpdate = true
      moteColAttr.needsUpdate = true
    }

    // 7. Layer 2: Fountain Ballistic Water Spray & Mist
    if (fountainSystem) {
      fountainSystem.points.visible = !overview
      if (!overview) {
        const fs = fountainSystem
        const nFade = lerp(1.0, 0.72, night)
        for (let i = 0; i < fs.count; i++) {
          fs.age[i] += stepDt
          const isMist = i >= fs.mistStart
          const i3 = i * 3
          if (isMist) {
            fs.pos[i3] += fs.vx[i] * stepDt
            fs.pos[i3 + 1] += fs.vy[i] * stepDt
            fs.pos[i3 + 2] += fs.vz[i] * stepDt
            fs.vy[i] *= 0.96
          } else {
            fs.pos[i3] += fs.vx[i] * stepDt
            fs.pos[i3 + 1] += fs.vy[i] * stepDt
            fs.pos[i3 + 2] += fs.vz[i] * stepDt
            fs.vy[i] -= 7.2 * stepDt
          }
          if (fs.age[i] >= fs.maxAge[i] || (!isMist && fs.pos[i3 + 1] <= fs.basinY)) {
            fs.spawnDroplet(i, 0)
          }
          const u = clamp(fs.age[i] / fs.maxAge[i], 0, 1)
          const alpha = isMist ? Math.sin(u * Math.PI) * 0.72 : (1 - u * 0.45) * 0.95
          const glint = 0.85 + 0.15 * Math.sin(fxTime * 7.5 + i)
          const br = alpha * glint * nFade
          // Shimmering cyan-white spray highlights
          fs.col[i3] = lerp(0.82, 0.65, night) * br
          fs.col[i3 + 1] = lerp(0.97, 0.88, night) * br
          fs.col[i3 + 2] = 1.0 * br
        }
        fs.posAttr.needsUpdate = true
        fs.colAttr.needsUpdate = true
      }
    }

    // 8. Layer 3: Koi Pond Twinkling Water Sparkles
    if (pondSystem) {
      pondSystem.points.visible = !overview
      if (!overview) {
        const ps = pondSystem
        for (let i = 0; i < ps.count; i++) {
          const i3 = i * 3
          const ph = ps.phase[i]
          const sp = ps.speed[i]
          ps.pos[i3] = ps.baseX[i] + Math.sin(fxTime * 0.55 + ph) * 0.14
          ps.pos[i3 + 1] = ps.waterY + Math.sin(fxTime * 1.4 + ph) * 0.015
          ps.pos[i3 + 2] = ps.baseZ[i] + Math.cos(fxTime * 0.48 + ph) * 0.12
          const s = Math.max(0, Math.sin(fxTime * sp + ph))
          const twinkle = s * s * s * s * lerp(1.0, 0.68, night)
          ps.col[i3] = lerp(1.0, 0.72, night) * twinkle
          ps.col[i3 + 1] = lerp(0.98, 0.88, night) * twinkle
          ps.col[i3 + 2] = lerp(0.86, 1.0, night) * twinkle
        }
        ps.posAttr.needsUpdate = true
        ps.colAttr.needsUpdate = true
      }
    }

    // 9. Layer 4: Forge / Fireplace Rising Spiraling Embers & Warm Smoke
    if (emberSystem) {
      const es = emberSystem
      es.sparkPoints.visible = !overview
      es.smokePoints.visible = !overview
      if (!overview) {
        for (let i = 0; i < es.sparkCount; i++) {
          es.sparkAge[i] += stepDt
          if (es.sparkAge[i] >= es.sparkMax[i]) {
            es.spawnSpark(i, 0)
          }
          const a = es.sparkAge[i]
          const u = clamp(a / es.sparkMax[i], 0, 1)
          const r = es.sparkRad[i] * (0.4 + 1.05 * u)
          const ang = a * es.sparkSwirl[i] + es.sparkPhase[i]
          const i3 = i * 3
          es.sparkPos[i3] = es.ox + Math.cos(ang) * r
          es.sparkPos[i3 + 1] = es.oy + es.sparkVy[i] * a
          es.sparkPos[i3 + 2] = es.oz + Math.sin(ang) * r

          // White-gold -> vivid ember orange -> dying crimson fade-out
          const fade = Math.sin(Math.min(1, u * 4) * (Math.PI * 0.5)) * Math.pow(1 - u, 1.4)
          es.sparkCol[i3] = 1.0 * fade
          es.sparkCol[i3 + 1] = lerp(0.92, 0.18, u) * fade
          es.sparkCol[i3 + 2] = lerp(0.55, 0.02, Math.min(1, u * 1.8)) * fade
        }
        es.sparkPosAttr.needsUpdate = true
        es.sparkColAttr.needsUpdate = true

        for (let i = 0; i < es.smokeCount; i++) {
          es.smokeAge[i] += stepDt
          if (es.smokeAge[i] >= es.smokeMax[i]) {
            es.spawnSmoke(i, 0)
          }
          const a = es.smokeAge[i]
          const u = clamp(a / es.smokeMax[i], 0, 1)
          const i3 = i * 3
          es.smokePos[i3] = es.ox + Math.sin(a * 1.15 + es.smokePhase[i]) * (0.18 + u * 0.35)
          es.smokePos[i3 + 1] = es.oy + 0.35 + es.smokeVy[i] * a
          es.smokePos[i3 + 2] = es.oz + Math.cos(a * 1.05 + es.smokePhase[i]) * (0.16 + u * 0.3)
          const fade = Math.sin(u * Math.PI)
          es.smokeCol[i3] = lerp(0.58, 0.35, u) * fade
          es.smokeCol[i3 + 1] = lerp(0.42, 0.3, u) * fade
          es.smokeCol[i3 + 2] = lerp(0.32, 0.28, u) * fade
        }
        es.smokePosAttr.needsUpdate = true
        es.smokeColAttr.needsUpdate = true
      }
    }
  }

  function blocked(x, z) {
    if (!world || !heroCapsule) return false
    _qPos.x = x
    _qPos.y = groundY(z, x) + 0.55
    _qPos.z = z
    return !!world.intersectionWithShape(_qPos, _qRot, heroCapsule, 0, HERO_QUERY_GROUPS)
  }

  function sweep(x, z, toX, toZ) {
    if (!world || !heroCapsule || (x === toX && z === toZ)) return false
    const y0 = groundY(z, x) + 0.55
    const y1 = groundY(toZ, toX) + 0.55
    _qPos.x = x
    _qPos.y = y0
    _qPos.z = z
    _qVel.x = toX - x
    _qVel.y = y1 - y0
    _qVel.z = toZ - z
    return !!world.castShape(_qPos, _qRot, _qVel, heroCapsule, 1, false, 0, HERO_QUERY_GROUPS)
  }

  function dispose() {
    if (disposed) return
    disposed = true

    if (renderer && savedToneMapping !== null) {
      renderer.toneMapping = savedToneMapping
      renderer.toneMappingExposure = savedToneMappingExposure
    }

    for (const saved of modifiedDirLights) {
      const cam = saved.light.shadow?.camera
      if (cam) {
        cam.left = saved.left
        cam.right = saved.right
        cam.top = saved.top
        cam.bottom = saved.bottom
        cam.far = saved.far
        cam.updateProjectionMatrix()
      }
      if (saved.light.shadow) {
        saved.light.shadow.mapSize.set(saved.mapW, saved.mapH)
        saved.light.shadow.bias = saved.bias
        saved.light.shadow.normalBias = saved.normalBias
      }
    }
    modifiedDirLights.length = 0

    for (const obj of sceneObjects) {
      if (scene) scene.remove(obj)
    }
    sceneObjects.length = 0

    for (const geo of geometries) geo.dispose()
    geometries.length = 0

    for (const mat of materials) mat.dispose()
    materials.length = 0

    for (const tex of textures) tex.dispose()
    textures.length = 0

    petalBodies.length = 0
    gateState = null
    heroCapsule = null
    if (world) {
      world.free()
      world = null
    }
  }

  return {
    ready,
    blocked,
    sweep,
    tick,
    dispose,
  }
}
