import * as T from 'three'

const TAU = Math.PI * 2

/**
 * Walkable elevation function for `manor/dawnlight/grounds` (48 x 38 grid;
 * world x in [-16, 31], z in [-10, 27], center axis x = 8).
 *
 * 1. Grand Marble Villa Porch & Stairs: x in [4.5, 11.5], z in [0.2, 3.6]
 *    smoothly rises from 0 at z = 3.5 to 0.55 at z <= 1.2.
 * 2. East Koi Pond Arched Wooden Footbridge: x in [20.4, 23.6], z in [9.5, 15.5]
 *    smooth sinusoidal arch peaking at 0.64 at z = 12.5.
 */
export function manorFloorHeight(x, z) {
  if (x >= 4.5 && x <= 11.5 && z >= 0.2 && z <= 3.6) {
    const t = Math.max(0, Math.min(1, (3.5 - z) / 2.3))
    return 0.55 * t
  }
  if (x >= 20.4 && x <= 23.6 && z >= 9.5 && z <= 15.5) {
    return 0.64 * Math.sin((Math.PI * (z - 9.5)) / 6)
  }
  return 0
}

/**
 * Builds the Dawnlight Viscount Manor Exterior (`manor/dawnlight/grounds`).
 *
 * Return contract:
 * - floor(x, z): elevation query (manorFloorHeight)
 * - lamps: Array<[x, y, z, size]> for light.lamp(x, y, z, size)
 * - trees: Array<[x, z, h, kind, y]> for villageArt.js billboard trees
 * - canopies: Array (empty; side pavilions register in `roofs` with arcade: true)
 * - dynamicGates: { leftPivot, rightPivot, gatePivotL, gatePivotR, gateState, centerX, centerZ, getOpenRatio }
 * - fxAnchors: { fountain, pond, forge, villaFront, gate }
 * - tick(t, ovVisual, hero, dt): drives wrought-iron gates, fountain jets, swimming koi, banners, forge fire
 * - dispose(): cleanly removes & disposes all custom meshes/geometries/materials added directly to `scene`
 */
export function buildManorExterior({
  area,
  season = 'spring',
  scene,
  boxes,
  B,
  roofs,
  label,
  pick,
  rand,
  flowers,
  tub,
}) {
  const s = season || 'spring'
  const isSpring = s === 'spring'
  const isSummer = s === 'summer'
  const isAutumn = s === 'autumn'
  const isWinter = s === 'winter'

  // Authentic Dawnlight nobility palette
  const PAL = {
    ivory: 0xffebc7,
    limestone: 0xe6d4b3,
    sand: 0xd4a780,
    warmStone: 0xc8b292,
    slateStone: 0x9b9284,
    umber: 0x80503a,
    timber: 0x5c3828,
    mahogany: 0x6b2620,
    oak: 0xa26d42,
    slate: 0x303955,
    slateHi: 0x4b5676,
    terracotta: 0xad432d,
    terraHi: 0xd05e37,
    gold: 0xf4ac29,
    lemon: 0xffe388,
    crimson: 0x9e2b2b,
    iron: 0x282b34,
    ironHi: 0x3f4452,
    brass: 0xe4ac50,
    soil: 0x5c422c,
    water: isWinter ? 0x6caac2 : isAutumn ? 0x207986 : isSpring ? 0x269298 : 0x208890,
    waterDeep: isWinter ? 0x497e96 : 0x165e6b,
  }

  // Seasonal palettes
  const grassCols = isWinter
    ? [0xe5eff8, 0xd8e5f2, 0xcadbed, 0xf0f6fc]
    : isAutumn
    ? [0xa39547, 0xb19e4e, 0x95873e, 0xba9b52]
    : isSpring
    ? [0x7da442, 0x8cb34d, 0x99bf59, 0x74993c]
    : [0x6b8f36, 0x789c3f, 0x86a947, 0x608330]

  const cobbleCols = isWinter
    ? [0xd5dee8, 0xc9d4e0, 0xe2e9f0, 0xbfc9d6]
    : isAutumn
    ? [0xd2b793, 0xc7a882, 0xdec6a4, 0xbfa07d]
    : [0xdcc5a1, 0xcfb48e, 0xe7d3b2, 0xc4aa88]

  const plazaCols = isWinter
    ? [0xe4ebf2, 0xd8e1ea, 0xedf2f7, 0xced7e2]
    : [0xf7e4c2, 0xebd4ae, 0xf2dcb8, 0xe2c79d]

  const hedgeCols = isWinter
    ? [0x355843, 0x2c4b39, 0x436951, 0xdbe8f5]
    : isAutumn
    ? [0x5d7236, 0x787f35, 0x9d7a32, 0x4b612c]
    : isSpring
    ? [0x3d7232, 0x4d873b, 0x5d9a45, 0x33632a]
    : [0x2e642b, 0x3d7833, 0x4b893d, 0x275724]

  const blossomCols = isWinter
    ? [0xeef6fc, 0xd9e8f5, 0xc93a32]
    : isAutumn
    ? [0xe69532, 0xd45b2c, 0xf2c54b, 0xc44332]
    : isSpring
    ? [0xffb8cf, 0xffd5e3, 0xe84a68, 0xfff0d2]
    : [0xd93b48, 0xf2b942, 0xffd8e4, 0xfff2cf]

  const willowCols = isWinter
    ? [0xdde9f4, 0xc4d8ea, 0xf0f6fc, 0x95adc2]
    : isAutumn
    ? [0xc99834, 0xdcad46, 0xb67b2c, 0x9c6828]
    : isSpring
    ? [0x82ac44, 0x9cc254, 0xb8d768, 0x6b9136]
    : [0x6e8d38, 0x82a040, 0xa3b84a, 0x56742b]

  const pickTreeKind = (n) => {
    const m = Math.abs(Math.floor(n)) % 6
    if (isWinter) return m % 2 === 0 ? 5 : 6
    if (isSpring) return m === 0 || m === 3 ? 3 : m === 5 ? 4 : 0
    if (isAutumn) return m < 4 ? 1 : m === 4 ? 4 : 2
    return m === 4 ? 4 : m % 3 === 1 ? 0 : m % 3
  }

  const lamps = []
  const trees = []
  const canopies = []
  const customRoots = []
  const disposables = []
  const trackGeo = (g) => { disposables.push(g); return g }
  const trackMat = (m) => { disposables.push(m); return m }
  const addCustom = (obj) => { scene.add(obj); customRoots.push(obj); return obj }

  // ---------------------------------------------------------------------------
  // Batched Vertex-Color Triangulated Mesh Builder (Dawnlight HD-2D Craft)
  // ---------------------------------------------------------------------------
  const duskUniform = { value: 0 }
  let xyz = []
  let rgb = []

  function tri(a, b, c, col) {
    xyz.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2])
    const v = new T.Color(col)
    for (let i = 0; i < 3; i++) rgb.push(v.r, v.g, v.b)
  }

  function quad(a, b, c, d, col) {
    tri(a, b, c, col)
    tri(a, c, d, col)
  }

  function finishMesh(illuminated = false) {
    if (!xyz.length) return null
    const g = trackGeo(new T.BufferGeometry())
    g.setAttribute('position', new T.Float32BufferAttribute(xyz, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(rgb, 3))
    g.computeVertexNormals()
    const mat = trackMat(new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide }))
    if (illuminated) {
      mat.onBeforeCompile = (shader) => {
        shader.uniforms.evening = duskUniform
        shader.fragmentShader =
          'uniform float evening;\n' +
          shader.fragmentShader.replace(
            '#include <opaque_fragment>',
            `vec3 ink = diffuseColor.rgb;
             float gilded = step(.64, ink.r) * step(.28, ink.g) * (1. - step(.22, ink.b));
             float jewel = step(.35, max(ink.b, ink.r)) * (1. - step(.18, ink.g)) * step(.18, ink.b);
             float aqua = step(.44, ink.g) * step(.44, ink.b) * (1. - step(.18, ink.r));
             outgoingLight += ink * ((.16 + .75 * evening) * max(jewel, aqua) + gilded * (.10 + .36 * evening));
             #include <opaque_fragment>`
          )
      }
    }
    const m = new T.Mesh(g, mat)
    m.castShadow = true
    m.receiveShadow = true
    addCustom(m)
    xyz = []
    rgb = []
    return m
  }

  function drum(x, y, z, rBot, rTop, h, col, segs = 14) {
    const pt = (i, r, dy) => [x + Math.cos((i * TAU) / segs) * r, y + dy, z + Math.sin((i * TAU) / segs) * r]
    for (let i = 0; i < segs; i++) {
      const u = pt(i, rTop, h)
      const v = pt(i + 1, rTop, h)
      quad(pt(i, rBot, 0), u, v, pt(i + 1, rBot, 0), col)
      if (rTop > 0.001) tri([x, y + h, z], v, u, col)
    }
  }

  function arc(x, y, z, rIn, rOut, col, angle = Math.PI, segs = 16, startAngle = 0) {
    const pt = (i, r) => [
      x + r * Math.cos(startAngle + (angle * i) / segs),
      y + r * Math.sin(startAngle + (angle * i) / segs),
      z,
    ]
    for (let i = 0; i < segs; i++) {
      quad(pt(i, rIn), pt(i + 1, rIn), pt(i + 1, rOut), pt(i, rOut), Array.isArray(col) ? col[i % col.length] : col)
    }
  }

  function sunCrest(x, y, z, r, flat = false) {
    const pt = (a, d) =>
      flat
        ? [x + r * d * Math.cos(a), y, z + r * d * Math.sin(a)]
        : [x + r * d * Math.cos(a), y + r * d * Math.sin(a), z]
    for (let i = 0; i < 48; i++) {
      const a = (i * TAU) / 48
      const b = ((i + 1) * TAU) / 48
      tri(pt(a, 0), pt(a, 0.29), pt(b, 0.29), PAL.gold)
      for (const [s0, s1, c] of [
        [0.28, 0.31, PAL.lemon],
        [0.31, 0.34, PAL.umber],
        [0.34, 0.38, PAL.gold],
        [0.98, 1.02, PAL.umber],
        [1.02, 1.08, PAL.gold],
      ]) {
        quad(pt(a, s0), pt(a, s1), pt(b, s1), pt(b, s0), c)
      }
    }
    for (let i = 0; i < 12; i++) {
      const p = (j, k) =>
        pt((i * TAU) / 12 + 0.045 * Math.sin(j * 0.85) + k * 0.125 * (1 - j / 7), 0.37 + j * 0.088)
      for (let j = 0; j < 7; j++) {
        for (const k of [-1, 1]) {
          quad(p(j, 0), p(j, k), p(j + 1, k), p(j + 1, 0), k < 0 ? PAL.gold : 0xffd258)
        }
      }
    }
  }

  function spireNeedle(x, y, z, r, h, col = PAL.slate) {
    drum(x, y, z, r * 1.12, r * 1.12, 0.1, PAL.umber, 8)
    for (let i = 0; i < 10; i++) {
      const t0 = i / 10
      const t1 = (i + 1) / 10
      const shade = i % 3 === 0 ? (col === PAL.terracotta ? PAL.terraHi : PAL.slateHi) : col
      drum(x, y + 0.1 + h * t0, z, r * (1 - t0) * 1.05, r * (1 - t1), h / 10, shade, 8)
    }
    drum(x, y + h + 0.1, z, 0.06, 0.03, 0.28, PAL.gold, 8)
    sunCrest(x, y + h + 0.56, z, 0.22, false)
  }

  function archedWindow(x, y, z, r, h, isDoor = false) {
    const top = y + h - r
    const frameCol = isDoor ? PAL.timber : PAL.slate
    const paneCol = isDoor ? PAL.mahogany : 0xffcf6a
    arc(x, top, z, 0, r, frameCol, Math.PI, 12)
    arc(x, top, z + 0.02, r, r + 0.085, [PAL.ivory, PAL.sand, PAL.ivory], Math.PI, 12)
    B(x, (top + y) / 2, z - 0.02, 2 * r, top - y, 0.08, frameCol)
    for (const a of [-1, 1]) {
      B(x + a * (r + 0.045), (top + y) / 2, z, 0.085, top - y, 0.13, PAL.ivory)
      B(x + a * (r + 0.045), top, z, 0.13, 0.08, 0.16, PAL.sand)
      B(x + a * r * 0.46, (top + y) / 2, z + 0.03, r * 0.78, top - y - 0.08, 0.05, paneCol)
      if (isDoor) {
        for (const k of [0.28, 0.68]) B(x + a * r * 0.48, y + k * (top - y), z + 0.06, r * 0.72, 0.055, 0.04, PAL.timber)
        B(x + a * 0.11, y + 0.74, z + 0.095, 0.085, 0.11, 0.06, PAL.gold)
      }
    }
    arc(x, top, z + 0.03, 0, r * 0.78, paneCol, Math.PI, 12)
    if (!isDoor) {
      B(x, (top + y) / 2, z + 0.055, 0.05, top - y, 0.05, PAL.timber)
      B(x, y + (top - y) * 0.52, z + 0.055, 2 * r, 0.05, 0.05, PAL.timber)
      B(x, top, z + 0.055, 2 * r, 0.055, 0.05, PAL.timber)
    }
    B(x, y - 0.02, z + 0.06, 2 * r + 0.28, 0.09, 0.24, PAL.sand)
  }

  function streetLamp(x, z, y = 0, scale = 1, glowSize = 3.2) {
    const h = 1.92 * scale
    B(x, y + 0.18 * scale, z, 0.34 * scale, 0.36 * scale, 0.34 * scale, PAL.limestone)
    B(x, y + 0.39 * scale, z, 0.26 * scale, 0.09 * scale, 0.26 * scale, PAL.sand)
    B(x, y + h * 0.52, z, 0.1 * scale, h, 0.1 * scale, PAL.iron)
    B(x, y + h - 0.14 * scale, z, 0.34 * scale, 0.06 * scale, 0.34 * scale, PAL.brass)
    B(x, y + h + 0.12 * scale, z, 0.28 * scale, 0.4 * scale, 0.28 * scale, 0xffcc58)
    for (const a of [-1, 1]) {
      for (const b of [-1, 1]) {
        B(x + a * 0.145 * scale, y + h + 0.12 * scale, z + b * 0.145 * scale, 0.03 * scale, 0.42 * scale, 0.03 * scale, PAL.iron)
      }
    }
    B(x, y + h + 0.36 * scale, z, 0.42 * scale, 0.08 * scale, 0.42 * scale, PAL.iron)
    B(x, y + h + 0.46 * scale, z, 0.26 * scale, 0.1 * scale, 0.26 * scale, PAL.iron)
    B(x, y + h + 0.56 * scale, z, 0.1 * scale, 0.12 * scale, 0.1 * scale, PAL.gold)
    lamps.push([x, y + h + 0.14 * scale, z, glowSize])
  }

  function sculptedBush(x, z, r = 0.52, withBlossoms = true) {
    B(x, 0.28, z, r * 1.65, 0.56, r * 1.65, pick(hedgeCols))
    B(x, 0.56, z, r * 1.25, 0.34, r * 1.25, pick(hedgeCols))
    B(x + r * 0.28, 0.34, z + r * 0.22, r * 0.8, 0.42, r * 0.8, pick(hedgeCols))
    if (isWinter) {
      B(x, 0.74, z, r * 1.15, 0.09, r * 1.15, 0xedf5fc)
    } else if (withBlossoms) {
      for (let i = 0; i < 4; i++) {
        const a = i * 1.57 + rand() * 0.4
        B(x + Math.cos(a) * r * 0.55, 0.48 + rand() * 0.24, z + Math.sin(a) * r * 0.55, 0.11, 0.1, 0.11, pick(blossomCols))
      }
    }
  }

  // Helper to check if a point lies inside the crystal koi pond oval
  function inPond(x, z) {
    const dx = (x - 22.5) / 5.35
    const dz = (z - 12.5) / 2.55
    return dx * dx + dz * dz <= 1.0
  }

  function roadCenterZ(x) {
    // Straightens neatly across the manor approach drive (x in [4, 12])
    const blend = Math.max(0, Math.min(1, (Math.abs(x - 8) - 3.5) / 5.5))
    return 22.0 + 0.58 * blend * Math.sin((x - 8) * 0.18)
  }

  // ===========================================================================
  // 0. CONTINUOUS BASE TERRAIN & PLAYABLE GROUND TILE DRESSING
  // ===========================================================================
  // Broad base meadow extending well beyond camera bounds
  B(8, -0.58, 5, 110, 1.02, 86, grassCols[0])
  // Outer gentle sunlit hills on west, east, and far south verge
  for (const [hx, hz, hw, hh, hd, c] of [
    [-25, 4, 13, 1.4, 46, grassCols[1]],
    [-31, 2, 12, 2.8, 52, grassCols[2]],
    [41, 4, 13, 1.35, 46, grassCols[1]],
    [47, 2, 12, 2.65, 52, grassCols[2]],
    [8, 36, 86, 1.1, 10, grassCols[1]],
    [8, -16, 76, 0.9, 10, grassCols[1]],
    [8, -22, 88, 2.1, 10, grassCols[2]],
  ]) {
    B(hx, hh * 0.5 - 0.15, hz, hw, hh, hd, c)
  }

  // Detailed 48x38 ground paving & turf tiles (`x: -16..31`, `z: -10..27`)
  for (let gy = 0; gy < 38; gy++) {
    for (let gx = 0; gx < 48; gx++) {
      const x = gx - 16
      const z = gy - 10
      // Skip recessed koi pond interior
      if (inPond(x, z)) continue

      // Determine surface classification
      const inPlaza = x >= 1 && x <= 15 && z >= 4 && z <= 16
      const inApproach = x >= 5.5 && x <= 10.5 && z >= 16 && z <= 26.5
      const inVillaPorch = x >= 4.5 && x <= 11.5 && z >= 1 && z <= 3.5
      const rc = roadCenterZ(x)
      const inCountryRoad = Math.abs(z - rc) <= 1.55
      const inWestPath =
        (z === 10 && x >= -10 && x <= 1) ||
        (x === -10 && z >= 4 && z <= 10) ||
        (z === 6 && x >= -10 && x <= 1) ||
        (x === -2 && z >= 2 && z <= 15)
      const inEastPath =
        (z === 10 && x >= 15 && x <= 20) ||
        (x === 18 && z >= 1 && z <= 10) ||
        (z === 2 && x >= 15 && x <= 25) ||
        (z === 6 && x >= 18 && x <= 24) ||
        (x === 22 && (z === 9 || z === 16))
      const inStablesPad = x >= 22 && x <= 28 && z >= -4 && z <= 1
      const inForgePad = x >= 24 && x <= 28 && z >= 4 && z <= 7

      if (inVillaPorch) continue // Covered by grand sculpted marble stairs

      if (inPlaza) {
        // Grand geometric inlaid ivory & sandstone plaza paving (2x2 pixel-art micro-slabs)
        const isBorder = x === 1 || x === 15 || z === 4 || z === 16
        const isCrossAxis = x === 8 || z === 10
        const checker = (gx + gy) % 2 === 0
        for (const a of [-0.25, 0.25]) {
          for (const b of [-0.25, 0.25]) {
            const col = isBorder
              ? PAL.sand
              : isCrossAxis
              ? (a * b > 0 ? PAL.ivory : PAL.limestone)
              : checker
              ? pick([plazaCols[0], plazaCols[2]])
              : pick([plazaCols[1], plazaCols[3]])
            B(x + a, -0.035, z + b, 0.485, 0.08, 0.485, col)
          }
        }
        if ((gx + gy) % 3 === 0 && !isBorder) {
          B(x, 0.01, z, 0.22, 0.02, 0.22, PAL.sand, Math.PI * 0.25)
        }
      } else if (inApproach) {
        // Grand north-south approach drive with sandstone border runners (2x2 slabs)
        const edge = x <= 6 || x >= 10
        for (const a of [-0.25, 0.25]) {
          for (const b of [-0.25, 0.25]) {
            B(x + a, -0.04, z + b, 0.485, 0.09, 0.485, edge ? PAL.sand : pick(plazaCols))
          }
        }
      } else if (inCountryRoad) {
        // Sunlit cobblestone country avenue with subtle color variation
        for (const a of [-0.25, 0.25]) {
          for (const b of [-0.25, 0.25]) {
            B(x + a, -0.04, z + b, 0.47, 0.09, 0.47, pick(cobbleCols))
          }
        }
        // Stone curbing along road shoulders
        if (Math.abs(z - rc) > 1.15 && !(x >= 5 && x <= 11)) {
          const side = z > rc ? 1 : -1
          B(x, 0.035, z + side * 0.42, 0.92, 0.12, 0.16, PAL.warmStone)
        }
      } else if (inStablesPad || inForgePad) {
        for (const a of [-0.25, 0.25]) {
          for (const b of [-0.25, 0.25]) {
            B(x + a, -0.04, z + b, 0.48, 0.09, 0.48, pick(cobbleCols))
          }
        }
      } else if (inWestPath || inEastPath) {
        // Garden gravel & stepping-stone walkway
        for (const a of [-0.25, 0.25]) {
          for (const b of [-0.25, 0.25]) {
            B(x + a, -0.042, z + b, 0.48, 0.08, 0.48, isWinter ? 0xd9e3ee : pick([0xdec9a8, 0xd4bd9a]))
          }
        }
        B(x + (rand() - 0.5) * 0.2, 0.008, z + (rand() - 0.5) * 0.2, 0.46, 0.025, 0.42, PAL.limestone)
      } else {
        // Sunlit meadow grass tile with 2x2 Octopath pixel-art turf dither
        for (const a of [-0.25, 0.25]) {
          for (const b of [-0.25, 0.25]) {
            B(x + a, -0.048, z + b, 0.495, 0.08, 0.495, pick(grassCols))
          }
        }
        if (z > 17 && z < 24 && rand() < 0.26 && !(x >= 11 && x <= 18 && z >= 19 && z <= 23)) {
          // Wildflower tuft in outer meadow
          const u = x + (rand() - 0.5) * 0.6
          const v = z + (rand() - 0.5) * 0.6
          if (isWinter) {
            B(u, 0.04, v, 0.14, 0.08, 0.14, 0xedf5fc)
          } else {
            B(u, 0.07, v, 0.05, 0.16, 0.05, 0x4f782d)
            B(u, 0.17, v, 0.09, 0.07, 0.09, pick(blossomCols))
          }
        }
      }
    }
  }

  // Extend cobblestone country avenue beyond playable borders left & right (`x: -24..-17` and `32..40`)
  for (let x = -24; x <= 40; x++) {
    if (x >= -16 && x <= 31) continue
    const rc = roadCenterZ(x)
    for (let dz = -1; dz <= 1; dz++) {
      B(x, -0.04, rc + dz, 0.98, 0.09, 0.98, pick(cobbleCols))
    }
    B(x, 0.03, rc - 1.55, 0.96, 0.11, 0.16, PAL.warmStone)
    B(x, 0.03, rc + 1.55, 0.96, 0.11, 0.16, PAL.warmStone)
  }

  // ===========================================================================
  // 1. OUTSIDE THE MANOR (`z: 18..31`, wheat fields, milepost, noble carriage)
  // ===========================================================================
  // Golden Central-Plains Wheat Fields (`z: 24..31` left `x: -18..4`, right `x: 12..34`)
  for (const [x0, x1] of [[-17, 4], [12, 33]]) {
    const cx = (x0 + x1) * 0.5
    const fw = x1 - x0 + 1
    // Rich dark tilled earth bed
    B(cx, -0.02, 27.6, fw, 0.07, 7.6, isWinter ? 0xcad9e8 : PAL.soil)
    // Weathered oak paddock fence along the north edge of each wheat field (z = 23.75)
    for (let x = x0; x <= x1; x += 2) {
      B(x, 0.42, 23.75, 0.12, 0.84, 0.12, PAL.timber)
      if (x + 2 <= x1) {
        B(x + 1, 0.25, 23.75, 2.02, 0.08, 0.07, PAL.oak)
        B(x + 1, 0.58, 23.75, 2.02, 0.08, 0.07, PAL.oak)
      }
    }
    // Layered golden/amber wheat-stalk clusters + wildflowers (dense rolling central-plains ocean)
    for (let z = 24.25; z <= 30.85; z += 0.66) {
      for (let x = x0 + 0.25; x <= x1 - 0.25; x += 0.66) {
        const u = x + (rand() - 0.5) * 0.26
        const v = z + (rand() - 0.5) * 0.26
        if (isWinter) {
          B(u, 0.11, v, 0.14, 0.2, 0.14, pick([0x9c8b6e, 0xdce7f3, 0xeef5fc]))
          if (rand() < 0.35) B(u + 0.16, 0.07, v + 0.14, 0.32, 0.1, 0.28, 0xedf4fb)
        } else if (isSpring) {
          const h = 0.28 + rand() * 0.18
          B(u, h * 0.5, v, 0.055, h, 0.055, 0x6d993a)
          B(u + 0.025, h, v, 0.105, 0.16, 0.095, pick([0xa5c852, 0xc7cf54, 0x89b546]), -0.18)
          B(u + 0.22, h * 0.45, v + 0.2, 0.055, h * 0.9, 0.055, 0x76a140)
          B(u + 0.24, h * 0.9, v + 0.2, 0.105, 0.15, 0.095, pick([0xb8cc52, 0x97be4c]), 0.14)
        } else {
          // Lush golden/amber ripe wheat stalks
          const h = 0.38 + rand() * 0.28
          B(u, h * 0.5, v, 0.055, h, 0.055, 0xc58e34)
          B(u + 0.028, h + 0.04, v, 0.115, 0.23, 0.105, pick([0xffdd70, 0xf2be4c, 0xe4a53a]), -0.22)
          B(u + 0.24, h * 0.46, v + 0.22, 0.052, h * 0.92, 0.052, 0xb8812d)
          B(u + 0.26, h * 0.94, v + 0.22, 0.115, 0.21, 0.1, pick([0xf7cf5c, 0xe6ad3e, 0xffdf7a]), 0.18)
          if (rand() < 0.12) {
            B(u - 0.18, 0.22, v + 0.15, 0.09, 0.09, 0.09, pick([0xd93a32, 0x4575c9, 0xfff3d4]))
          }
        }
      }
    }
  }

  // Rolled pastoral hay bales near field corners
  for (const [bx, bz] of [[-12.5, 25.5], [27.5, 25.8], [30.2, 26.8]]) {
    for (let k = 0; k < 6; k++) {
      const a = (k * Math.PI) / 3
      B(bx + Math.cos(a) * 0.26, 0.42 + Math.sin(a) * 0.22, bz, 0.36, 0.34, 0.88, isWinter ? 0xd8e4f0 : pick([0xeab84e, 0xd89e3c, 0xf4cc68]))
    }
  }

  // Wooden Country Milepost Sign at (3, 20)
  {
    const mx = 3
    const mz = 20
    B(mx, 0.16, mz, 0.38, 0.32, 0.38, PAL.limestone)
    B(mx, 0.95, mz, 0.14, 1.85, 0.14, PAL.timber)
    B(mx + 0.22, 1.56, mz, 1.15, 0.36, 0.09, PAL.oak)
    B(mx + 0.82, 1.56, mz, 0.18, 0.22, 0.09, PAL.oak, Math.PI * 0.25)
    B(mx, 1.92, mz, 0.22, 0.1, 0.22, PAL.brass)
    const mileBoard = label(mx + 0.18, 1.56, mz + 0.09, '晨光莊園')
    mileBoard.scale.set(0.56, 0.56, 1)
    // Little wildflower cluster at base of milepost
    B(mx - 0.26, 0.12, mz + 0.22, 0.22, 0.22, 0.22, pick(hedgeCols))
    if (!isWinter) B(mx - 0.26, 0.24, mz + 0.22, 0.1, 0.08, 0.1, PAL.gold)
  }

  // Outer Approach Drive Entry Lamps at (4.8, 19.6) and (11.2, 19.6)
  streetLamp(4.8, 19.6, 0, 1.0, 3.3)
  streetLamp(11.2, 19.6, 0, 1.0, 3.3)

  // Ornate Noble Carriage & Harnessed Horse at (14.5, 21.5)
  {
    const cx = 15.15
    const cz = 21.5
    // Undercarriage frame & axles
    B(cx, 0.56, cz, 2.5, 0.12, 1.24, PAL.timber)
    B(cx - 0.95, 0.44, cz, 0.12, 0.12, 1.56, PAL.iron)
    B(cx + 0.95, 0.54, cz, 0.14, 0.14, 1.62, PAL.iron)

    // Four spoked wooden wheels (smaller front wheels at cx - 0.95, larger rear wheels at cx + 0.95)
    for (const [wx, wy, rad] of [
      [cx - 0.95, 0.44, 0.42],
      [cx + 0.95, 0.54, 0.52],
    ]) {
      for (const side of [-1, 1]) {
        const wz = cz + side * 0.78
        B(wx, wy, wz, 0.15, 0.15, 0.14, PAL.brass) // hub
        for (let k = 0; k < 8; k++) {
          const ang = (k * TAU) / 8
          B(wx + Math.cos(ang) * rad, wy + Math.sin(ang) * rad, wz, 0.16, 0.09, 0.1, PAL.timber, ang + Math.PI * 0.5)
          B(wx + Math.cos(ang) * rad * 0.52, wy + Math.sin(ang) * rad * 0.52, wz, rad * 0.96, 0.045, 0.06, PAL.oak, ang)
        }
      }
    }

    // Carved Dark-Mahogany Cabin with Gold Trim
    B(cx + 0.25, 1.24, cz, 1.88, 1.18, 1.38, PAL.mahogany)
    B(cx + 0.25, 0.74, cz, 1.94, 0.14, 1.44, PAL.gold) // gilded lower belt
    B(cx + 0.25, 1.84, cz, 1.98, 0.12, 1.46, PAL.gold) // gilded eaves molding
    // Arched cabin roof & gilded crown crest
    B(cx + 0.25, 1.98, cz, 1.82, 0.18, 1.32, PAL.timber)
    B(cx + 0.25, 2.1, cz, 1.44, 0.12, 1.06, PAL.mahogany)
    B(cx + 0.25, 2.2, cz, 0.42, 0.1, 0.34, PAL.gold)
    // Illuminated carriage windows on front/back sides (south + north)
    for (const side of [-1, 1]) {
      B(cx + 0.25, 1.38, cz + side * 0.7, 0.96, 0.58, 0.06, PAL.gold)
      B(cx + 0.25, 1.38, cz + side * 0.72, 0.82, 0.46, 0.05, 0xffd274)
      B(cx + 0.25, 1.38, cz + side * 0.74, 0.05, 0.48, 0.04, PAL.timber)
      // Crimson velvet window curtains
      for (const s2 of [-1, 1]) {
        B(cx + 0.25 + s2 * 0.33, 1.4, cz + side * 0.735, 0.14, 0.44, 0.045, PAL.crimson)
      }
      // Door handle & golden Viscount crest badge
      B(cx + 0.25, 0.98, cz + side * 0.71, 0.24, 0.24, 0.05, PAL.gold, Math.PI * 0.25)
    }
    // Iron boarding footstep
    B(cx + 0.25, 0.38, cz + 0.82, 0.44, 0.06, 0.26, PAL.iron)

    // Elevated Leather Driver Seat & Footboard (at west front of carriage)
    B(cx - 0.92, 1.18, cz, 0.62, 0.24, 1.16, 0x3b2419)
    B(cx - 0.74, 1.44, cz, 0.14, 0.42, 1.16, 0x4b2f21)
    B(cx - 1.24, 0.92, cz, 0.14, 0.56, 1.12, PAL.timber)
    // Glowing Brass Carriage Lantern on front-south corner
    B(cx - 0.88, 1.56, cz + 0.64, 0.16, 0.24, 0.16, 0xffcf5c)
    B(cx - 0.88, 1.71, cz + 0.64, 0.22, 0.07, 0.22, PAL.brass)
    B(cx - 0.88, 1.41, cz + 0.64, 0.12, 0.1, 0.12, PAL.brass)
    lamps.push([cx - 0.88, 1.58, cz + 0.64, 2.5])

    // Twin Wooden Shafts connecting carriage to horse
    for (const side of [-1, 1]) {
      B(cx - 1.85, 0.82, cz + side * 0.38, 1.65, 0.07, 0.07, PAL.timber)
    }

    // Harnessed Voxel Chestnut Steed standing proudly at (12.45, 21.5) facing west (-x)
    const hx = 12.55
    const hz = cz
    const hide = 0x8f4627
    const hideLite = 0xa95b35
    const mane = 0x2d1912
    // Four sturdy legs & hooves
    for (const lx of [-0.46, 0.44]) {
      for (const lz of [-0.21, 0.21]) {
        B(hx + lx, 0.36, hz + lz, 0.14, 0.72, 0.14, hide)
        B(hx + lx, 0.06, hz + lz, 0.15, 0.12, 0.15, mane)
      }
    }
    // Muscular torso & chest
    B(hx, 0.96, hz, 1.28, 0.62, 0.62, hide)
    B(hx - 0.45, 0.98, hz, 0.42, 0.56, 0.58, hideLite)
    // Leather harness collar & brass buckle
    B(hx - 0.48, 1.0, hz, 0.14, 0.66, 0.68, 0x3b2418)
    B(hx - 0.48, 1.18, hz + 0.34, 0.1, 0.1, 0.06, PAL.brass)
    B(hx + 0.02, 0.96, hz, 0.12, 0.66, 0.66, 0x3b2418)
    // Flowing dark tail
    B(hx + 0.72, 0.95, hz, 0.2, 0.56, 0.16, mane, -0.25)
    // Arched neck & dark mane
    B(hx - 0.66, 1.38, hz, 0.36, 0.62, 0.36, hide, 0.28)
    B(hx - 0.52, 1.48, hz, 0.16, 0.56, 0.16, mane, 0.25)
    // Sculpted head, muzzle, ears, blaze & bridle
    B(hx - 0.94, 1.62, hz, 0.46, 0.34, 0.34, hide)
    B(hx - 1.18, 1.52, hz, 0.28, 0.22, 0.26, 0xc79268)
    B(hx - 1.06, 1.64, hz, 0.16, 0.18, 0.09, PAL.ivory) // white blaze
    for (const side of [-1, 1]) {
      B(hx - 0.8, 1.86, hz + side * 0.12, 0.1, 0.18, 0.09, hide)
      B(hx - 0.98, 1.66, hz + side * 0.175, 0.06, 0.07, 0.04, PAL.iron) // eye
      B(hx - 0.98, 1.56, hz + side * 0.17, 0.44, 0.04, 0.04, 0x3b2418) // bridle strap
    }
  }

  // ===========================================================================
  // 2. GRAND SUN-CRESTED MANOR GATEHOUSE & PERIMETER WALL
  // ===========================================================================
  const animatedBanners = []

  function addHangingBanner(x, y, z, w = 0.58, h = 1.28, facingZ = 1) {
    // Static iron crossbar & gold finials
    B(x, y + h * 0.52, z, w + 0.22, 0.06, 0.06, PAL.iron)
    for (const s2 of [-1, 1]) B(x + s2 * (w * 0.5 + 0.12), y + h * 0.52, z, 0.09, 0.09, 0.09, PAL.gold)
    // Animated billowing banner mesh pivoted at top bar
    const pivot = new T.Group()
    pivot.position.set(x, y + h * 0.5, z)
    const clothGeo = trackGeo(new T.BoxGeometry(w, h, 0.04))
    const clothMat = trackMat(new T.MeshLambertMaterial({ color: PAL.crimson }))
    const cloth = new T.Mesh(clothGeo, clothMat)
    cloth.position.set(0, -h * 0.5, 0)
    cloth.castShadow = true
    pivot.add(cloth)

    // Gold vertical side trim & pointed tail fringe
    const trimMat = trackMat(new T.MeshLambertMaterial({ color: PAL.gold }))
    for (const s2 of [-1, 1]) {
      const strip = new T.Mesh(trackGeo(new T.BoxGeometry(0.055, h * 0.94, 0.052)), trimMat)
      strip.position.set(s2 * (w * 0.44), -h * 0.48, 0)
      pivot.add(strip)
    }
    const bottomTrim = new T.Mesh(trackGeo(new T.BoxGeometry(w * 0.94, 0.07, 0.052)), trimMat)
    bottomTrim.position.set(0, -h * 0.95, 0)
    pivot.add(bottomTrim)
    // Viscount Sun Diamond Emblem on front face
    const emblem = new T.Mesh(trackGeo(new T.BoxGeometry(w * 0.44, w * 0.44, 0.058)), trimMat)
    emblem.position.set(0, -h * 0.42, facingZ * 0.01)
    emblem.rotation.z = Math.PI * 0.25
    pivot.add(emblem)

    addCustom(pivot)
    animatedBanners.push({ pivot, phase: x * 0.47 + z * 0.31 })
  }

  function buildWallSegment(x, z, lenX, lenZ, withIvy = true) {
    const h = 1.95
    // Stone base plinth
    B(x, 0.18, z, lenX + 0.12, 0.36, lenZ + 0.12, PAL.warmStone)
    // Main ivory-limestone masonry wall
    B(x, 0.36 + (h - 0.36) * 0.5, z, lenX, h - 0.36, lenZ, PAL.limestone)
    // Mid-wall sandstone string course
    B(x, 1.15, z, lenX + 0.06, 0.12, lenZ + 0.06, PAL.sand)
    // Beveled overhanging sandstone capstone
    B(x, h + 0.08, z, lenX + 0.2, 0.16, lenZ + 0.2, PAL.ivory)
    B(x, h + 0.19, z, lenX + 0.08, 0.08, lenZ + 0.08, PAL.sand)
    if (isWinter) B(x, h + 0.26, z, lenX + 0.06, 0.07, lenZ + 0.06, 0xedf5fc)

    // Subtle masonry relief stones & climbing ivy
    const isHoriz = lenX >= lenZ
    const span = isHoriz ? lenX : lenZ
    const steps = Math.max(1, Math.floor(span / 1.4))
    for (let i = 0; i < steps; i++) {
      const off = -span * 0.5 + (i + 0.5) * (span / steps)
      const sx = isHoriz ? x + off : x
      const sz = isHoriz ? z : z + off
      B(sx, 0.72 + (i % 2) * 0.62, sz + (isHoriz ? 0.26 : 0), isHoriz ? 0.68 : 0.54, 0.28, isHoriz ? 0.06 : 0.68, PAL.ivory)
      if (withIvy && rand() < 0.42) {
        const ivH = 0.75 + rand() * 1.1
        const ox = isHoriz ? sx : sx + (x < 0 ? 0.34 : -0.34)
        const oz = isHoriz ? sz + 0.32 : sz
        B(ox, ivH * 0.5 + 0.12, oz, isHoriz ? 0.55 : 0.12, ivH, isHoriz ? 0.12 : 0.55, pick(hedgeCols))
        if (!isWinter && rand() < 0.5) {
          B(ox, ivH * 0.75, oz + (isHoriz ? 0.07 : 0), 0.1, 0.1, 0.1, pick(blossomCols))
        }
      }
    }
  }

  function wallButtressPier(x, z) {
    B(x, 0.22, z, 0.84, 0.44, 0.84, PAL.warmStone)
    B(x, 1.18, z, 0.68, 1.98, 0.68, PAL.ivory)
    B(x, 2.22, z, 0.84, 0.16, 0.84, PAL.sand)
    B(x, 2.38, z, 0.58, 0.18, 0.58, PAL.ivory)
    B(x, 2.52, z, 0.32, 0.12, 0.32, PAL.gold)
    if (isWinter) B(x, 2.32, z, 0.76, 0.07, 0.76, 0xedf5fc)
  }

  // South Perimeter Wall (z = 17, left x: -15..4.8 and right x: 11.2..30)
  buildWallSegment(-5.1, 17, 19.8, 0.52, true)
  buildWallSegment(20.6, 17, 18.8, 0.52, true)
  for (const px of [-15, -11, -7, -3, 1, 15, 19, 23, 27, 30]) wallButtressPier(px, 17)

  // Hanging Crimson-and-Gold Viscount Banners along South Wall
  for (const bx of [-9, -5, 2.6, 13.4, 21, 25]) {
    addHangingBanner(bx, 1.22, 17.34, 0.56, 1.24, 1)
  }

  // West Perimeter Wall (x = -15, z: -9..17)
  buildWallSegment(-15, 4, 0.52, 26, true)
  for (let pz = -9; pz <= 13; pz += 4) wallButtressPier(-15, pz)

  // East Perimeter Wall (x = 30, z: -9..17)
  buildWallSegment(30, 4, 0.52, 26, true)
  for (let pz = -9; pz <= 13; pz += 4) wallButtressPier(30, pz)

  // North Perimeter Wall (z = -9, flanking the villa on west x: -15..-2.2 and east x: 18.2..30)
  buildWallSegment(-8.6, -9, 12.8, 0.52, true)
  buildWallSegment(24.1, -9, 11.8, 0.52, true)
  for (const px of [-11, -7, -3, 19, 23, 27]) wallButtressPier(px, -9)

  // Twin Monumental Gate Pillars at (5.4, 17) and (10.6, 17), h = 3.2
  for (const gx of [5.4, 10.6]) {
    // Terraced stone plinth
    B(gx, 0.24, 17, 1.28, 0.48, 1.28, PAL.warmStone)
    B(gx, 0.56, 17, 1.12, 0.18, 1.12, PAL.sand)
    // Carved ivory-limestone monumental column shaft
    B(gx, 1.88, 17, 0.94, 2.52, 0.94, PAL.ivory)
    // Recessed sandstone relief panels on all four faces
    B(gx, 1.88, 17.48, 0.56, 1.86, 0.06, PAL.sand)
    B(gx, 1.88, 16.52, 0.56, 1.86, 0.06, PAL.sand)
    // Carved capital cornice & stepped crown pedestal
    B(gx, 3.16, 17, 1.22, 0.2, 1.22, PAL.sand)
    B(gx, 3.34, 17, 1.06, 0.16, 1.06, PAL.ivory)
    B(gx, 3.48, 17, 0.62, 0.14, 0.62, PAL.umber)
    // Radiant 12-Ray Dawnlight Golden Sun Crest crowning each pillar!
    sunCrest(gx, 4.02, 17.0, 0.48, false)
    // Wrought-iron lantern bracket projecting south with glowing warm lantern
    B(gx, 2.48, 17.64, 0.08, 0.08, 0.48, PAL.iron)
    B(gx, 2.34, 17.56, 0.06, 0.34, 0.06, PAL.iron, 0.4)
    B(gx, 2.26, 17.86, 0.28, 0.38, 0.28, 0xffcd5a)
    B(gx, 2.48, 17.86, 0.38, 0.09, 0.38, PAL.iron)
    B(gx, 2.04, 17.86, 0.24, 0.07, 0.24, PAL.brass)
    lamps.push([gx, 2.28, 17.88, 3.6])
  }

  // ANIMATED WROUGHT-IRON DOUBLE GATES (two separate Three.js Groups)
  const ironMat = trackMat(new T.MeshLambertMaterial({ color: PAL.iron }))
  const goldMat = trackMat(new T.MeshLambertMaterial({ color: PAL.gold }))

  function buildGateLeaf(dir) {
    // dir = +1 for left leaf (extends +x from x=5.85 to 7.98), dir = -1 for right leaf (extends -x from 10.15 to 8.02)
    const leafW = 2.12
    const pivot = new T.Group()
    pivot.position.set(dir > 0 ? 5.85 : 10.15, 0, 17.0)

    const addPart = (geo, mat, lx, ly, lz, rz = 0) => {
      const m = new T.Mesh(geo, mat)
      m.position.set(dir * lx, ly, lz)
      m.rotation.z = rz
      m.castShadow = true
      m.receiveShadow = true
      pivot.add(m)
      return m
    }

    // Outer hinge stile & center meeting stile
    addPart(trackGeo(new T.BoxGeometry(0.09, 2.45, 0.09)), ironMat, 0.05, 1.24, 0)
    addPart(trackGeo(new T.BoxGeometry(0.09, 2.86, 0.09)), ironMat, leafW - 0.04, 1.44, 0)

    // Horizontal rails (bottom kick rail, mid lock rail, upper frieze rail)
    addPart(trackGeo(new T.BoxGeometry(leafW, 0.12, 0.08)), ironMat, leafW * 0.5, 0.18, 0)
    addPart(trackGeo(new T.BoxGeometry(leafW, 0.09, 0.08)), ironMat, leafW * 0.5, 1.12, 0)
    addPart(trackGeo(new T.BoxGeometry(leafW, 0.09, 0.08)), ironMat, leafW * 0.5, 2.26, 0)

    // 7 vertical iron pickets arching higher toward center + golden spear tips
    const nBars = 7
    const barGeoCache = trackGeo(new T.BoxGeometry(0.05, 1, 0.05))
    const spearGeo = trackGeo(new T.ConeGeometry(0.052, 0.22, 4))
    for (let i = 1; i <= nBars; i++) {
      const frac = i / (nBars + 1)
      const lx = frac * leafW
      const barH = 2.28 + frac * frac * 0.56
      const bar = addPart(barGeoCache, ironMat, lx, 0.14 + barH * 0.5, 0)
      bar.scale.y = barH
      // Golden spearhead finial
      addPart(spearGeo, goldMat, lx, 0.14 + barH + 0.11, 0)
      // Decorative wrought-iron ring scrollwork between upper & mid rails
      if (i % 2 === 1) {
        const ring = addPart(trackGeo(new T.TorusGeometry(0.11, 0.022, 6, 12)), ironMat, lx, 2.02, 0)
        ring.rotation.x = 0
      }
    }

    // Curved arched top iron bar segments
    for (let i = 0; i < 6; i++) {
      const f0 = i / 6
      const f1 = (i + 1) / 6
      const h0 = 2.42 + f0 * f0 * 0.52
      const h1 = 2.42 + f1 * f1 * 0.52
      const dx = (f1 - f0) * leafW
      const dy = h1 - h0
      const segLen = Math.hypot(dx, dy)
      const ang = Math.atan2(dy, dir * dx)
      addPart(trackGeo(new T.BoxGeometry(segLen + 0.04, 0.065, 0.075)), ironMat, (f0 + f1) * 0.5 * leafW, (h0 + h1) * 0.5, 0, ang)
    }

    // Gilded half-sun medallion on center meeting rail (unites into a complete Dawnlight Sun when closed!)
    const med = addPart(trackGeo(new T.CylinderGeometry(0.28, 0.28, 0.06, 12, 1, false, dir > 0 ? Math.PI : 0, Math.PI)), goldMat, leafW - 0.03, 1.56, 0)
    med.rotation.x = Math.PI * 0.5
    // Brass latch handle
    addPart(trackGeo(new T.BoxGeometry(0.12, 0.18, 0.14)), goldMat, leafW - 0.16, 1.12, 0)

    addCustom(pivot)
    return pivot
  }

  const leftPivot = buildGateLeaf(1)
  const rightPivot = buildGateLeaf(-1)
  const gateState = { openRatio: 0, isOpen: false }

  // ===========================================================================
  // 3. CENTRAL MARBLE SUN-FOUNTAIN PLAZA (`x: 1..15`, `z: 4..16`)
  // ===========================================================================
  // Golden Sun-Mosaic Inlay Ring flush in plaza floor around fountain at (8, 10)
  sunCrest(8, 0.018, 10, 3.25, true)

  // Three-Tiered Sculpted Marble Fountain centered at (8, 10)
  const fx = 8
  const fz = 10
  // Stepped circular marble apron base
  drum(fx, 0.0, fz, 2.02, 1.96, 0.14, PAL.sand, 16)
  // Octagonal carved stone basin wall (`r = 1.65`)
  for (let i = 0; i < 8; i++) {
    const a0 = (i * TAU) / 8
    const a1 = ((i + 1) * TAU) / 8
    const rOut = 1.72
    const rIn = 1.42
    const y0 = 0.12
    const y1 = 0.64
    const o0 = [fx + Math.cos(a0) * rOut, y0, fz + Math.sin(a0) * rOut]
    const o1 = [fx + Math.cos(a1) * rOut, y0, fz + Math.sin(a1) * rOut]
    const o2 = [fx + Math.cos(a1) * rOut, y1, fz + Math.sin(a1) * rOut]
    const o3 = [fx + Math.cos(a0) * rOut, y1, fz + Math.sin(a0) * rOut]
    const i0 = [fx + Math.cos(a0) * rIn, y1, fz + Math.sin(a0) * rIn]
    const i1 = [fx + Math.cos(a1) * rIn, y1, fz + Math.sin(a1) * rIn]
    const b0 = [fx + Math.cos(a0) * rIn, y0, fz + Math.sin(a0) * rIn]
    const b1 = [fx + Math.cos(a1) * rIn, y0, fz + Math.sin(a1) * rIn]
    quad(o0, o1, o2, o3, i % 2 ? PAL.ivory : PAL.limestone) // outer sculpted marble wall
    quad(i1, i0, b0, b1, PAL.limestone) // inner basin wall
    quad(o3, o2, i1, i0, PAL.sand) // beveled coping rim
    // Corner carved stone boss
    B(fx + Math.cos(a0) * 1.64, 0.42, fz + Math.sin(a0) * 1.64, 0.24, 0.56, 0.24, PAL.sand)
  }
  // Shimmering cerulean fountain basin water disk
  const fountainWaterMat = trackMat(
    new T.MeshLambertMaterial({ color: 0x3ec2cc, transparent: true, opacity: 0.86 })
  )
  const fountainWater = new T.Mesh(trackGeo(new T.CylinderGeometry(1.48, 1.48, 0.08, 16)), fountainWaterMat)
  fountainWater.position.set(fx, 0.46, fz)
  fountainWater.receiveShadow = true
  addCustom(fountainWater)

  // Three Concentric Scalloped Marble Tiers + Golden Sun Finial
  drum(fx, 0.44, fz, 0.46, 0.34, 0.62, PAL.ivory, 12)
  drum(fx, 1.02, fz, 0.42, 0.96, 0.22, PAL.limestone, 14) // Tier 1 scalloped bowl
  drum(fx, 1.2, fz, 0.84, 0.84, 0.05, 0x55d5de, 14) // Tier 1 water
  drum(fx, 1.22, fz, 0.28, 0.22, 0.52, PAL.ivory, 12)
  drum(fx, 1.7, fz, 0.26, 0.6, 0.18, PAL.limestone, 12) // Tier 2 bowl
  drum(fx, 1.85, fz, 0.5, 0.5, 0.04, 0x6ae2ea, 12) // Tier 2 water
  drum(fx, 1.86, fz, 0.16, 0.12, 0.4, PAL.ivory, 10)
  drum(fx, 2.22, fz, 0.14, 0.32, 0.14, PAL.sand, 10) // Tier 3 crown bowl
  drum(fx, 2.34, fz, 0.07, 0.05, 0.22, PAL.gold, 8)
  sunCrest(fx, 2.74, fz, 0.26, false)

  // Animated Fountain Water Jets, Droplet Arcs & Basin Ripples
  const jetDropMat = trackMat(
    new T.MeshBasicMaterial({ color: 0xc2f6ff, transparent: true, opacity: 0.85 })
  )
  const jetDropGeo = trackGeo(new T.BoxGeometry(0.075, 0.11, 0.075))
  const fountainDrops = []
  for (let arm = 0; arm < 8; arm++) {
    const angle = (arm * TAU) / 8
    // Upper tier arcs -> lower tier -> basin
    for (let k = 0; k < 5; k++) {
      const m = new T.Mesh(jetDropGeo, jetDropMat)
      addCustom(m)
      fountainDrops.push({ mesh: m, angle, phase: k / 5, tier: arm % 2 })
    }
  }
  const rippleGeo = trackGeo(new T.RingGeometry(0.55, 0.63, 24))
  const rippleMat = trackMat(
    new T.MeshBasicMaterial({ color: 0xdafaff, transparent: true, opacity: 0.55, side: T.DoubleSide })
  )
  const fountainRipples = []
  for (let i = 0; i < 2; i++) {
    const rm = new T.Mesh(rippleGeo, rippleMat)
    rm.rotation.x = -Math.PI * 0.5
    rm.position.set(fx, 0.515, fz)
    addCustom(rm)
    fountainRipples.push({ mesh: rm, phase: i * 0.5 })
  }

  // Four Carved Stone Garden Benches facing the fountain
  for (const [bx, bz, horiz] of [
    [4.1, 7.1, true],
    [11.9, 7.1, true],
    [4.1, 12.9, true],
    [11.9, 12.9, true],
  ]) {
    const bw = horiz ? 1.56 : 0.52
    const bd = horiz ? 0.52 : 1.56
    B(bx, 0.42, bz, bw, 0.12, bd, PAL.ivory)
    B(bx - 0.56, 0.21, bz, 0.18, 0.42, 0.44, PAL.sand)
    B(bx + 0.56, 0.21, bz, 0.18, 0.42, 0.44, PAL.sand)
    // Carved bench backrest on side away from fountain
    const backZ = bz < fz ? bz - 0.22 : bz + 0.22
    B(bx, 0.68, backZ, bw - 0.08, 0.42, 0.09, PAL.limestone)
    B(bx, 0.91, backZ, bw + 0.04, 0.08, 0.14, PAL.sand)
  }

  // Ornate Plaza Streetlamps & Potted Topiaries
  for (const [lx, lz] of [
    [4.6, 15.2],
    [11.4, 15.2],
    [2.6, 5.2],
    [13.4, 5.2],
  ]) {
    streetLamp(lx, lz, 0, 1.05, 3.4)
  }
  for (const [px, pz] of [
    [2.0, 14.8],
    [14.0, 14.8],
    [2.0, 7.2],
    [14.0, 7.2],
    [2.0, 12.6],
    [14.0, 12.6],
  ]) {
    // Stone urn with sculpted spiral boxwood topiary
    B(px, 0.24, pz, 0.52, 0.48, 0.52, PAL.limestone)
    B(px, 0.5, pz, 0.62, 0.1, 0.62, PAL.sand)
    B(px, 0.88, pz, 0.56, 0.54, 0.56, pick(hedgeCols))
    B(px, 1.28, pz, 0.36, 0.36, 0.36, pick(hedgeCols))
    if (isWinter) B(px, 1.48, pz, 0.32, 0.08, 0.32, 0xedf5fc)
    else B(px, 1.49, pz, 0.12, 0.1, 0.12, pick(blossomCols))
  }
  // Plaza entrance rose beds flanking the south gate path
  for (const fxBed of [3.2, 12.8]) flowers(fxBed, 15.8, 1.8)

  // ===========================================================================
  // 4. WEST WING: ROSE ARCHWAY, HEDGE MAZE, PERGOLA, HERB BEDS & ORCHARD
  // ===========================================================================
  // Rose-Covered Stone Archway at (0, 10) bridging plaza into West Garden
  {
    const ax = 0
    const az = 10
    for (const s2 of [-1, 1]) {
      const pz = az + s2 * 1.26
      B(ax, 0.2, pz, 0.64, 0.4, 0.64, PAL.warmStone)
      B(ax, 1.28, pz, 0.48, 1.88, 0.48, PAL.ivory)
      B(ax, 2.26, pz, 0.62, 0.16, 0.62, PAL.sand)
      // Climbing rose vines along piers
      for (let k = 0; k < 4; k++) {
        const vy = 0.55 + k * 0.48
        B(ax + 0.24, vy, pz - s2 * 0.18, 0.18, 0.32, 0.22, pick(hedgeCols))
        if (!isWinter) B(ax + 0.31, vy + 0.06, pz - s2 * 0.18, 0.11, 0.11, 0.11, pick([0xd9334b, 0xff9db8, 0xffd2e0]))
      }
    }
    // Semicircular stone arch spanning along Z (from az - 1.26 to az + 1.26)
    const nSeg = 12
    for (let i = 0; i < nSeg; i++) {
      const a0 = (i * Math.PI) / nSeg
      const a1 = ((i + 1) * Math.PI) / nSeg
      const am = (a0 + a1) * 0.5
      const rM = 1.26
      const py = 2.26 + Math.sin(am) * rM
      const pz = az - Math.cos(am) * rM
      B(ax, py, pz, 0.52, 0.28, 0.36, i % 2 ? PAL.ivory : PAL.sand)
      // Lush rose garland draping over the top of the arch
      B(ax, py + 0.18, pz, 0.6, 0.22, 0.38, pick(hedgeCols))
      if (!isWinter && i % 2 === 0) {
        B(ax + 0.28, py + 0.16, pz, 0.13, 0.13, 0.13, pick([0xd92e46, 0xff90b3, 0xffc8d8]))
        B(ax - 0.28, py + 0.16, pz, 0.13, 0.13, 0.13, pick([0xd92e46, 0xff90b3, 0xffc8d8]))
      } else if (isWinter && i % 2 === 0) {
        B(ax, py + 0.3, pz, 0.52, 0.09, 0.34, 0xedf5fc)
      }
    }
  }

  // Geometric Trimmed Hedge Maze (`x: -9..-1`, `z: 8..15`)
  // Carefully designed parterre segments with wide walkable walkways around (-5, 11.5)
  function hedgeRun(x, z, w, d) {
    const h = 0.92
    B(x, 0.08, z, w + 0.1, 0.16, d + 0.1, PAL.warmStone) // stone curb edging
    B(x, h * 0.5, z, w, h, d, hedgeCols[0])
    B(x, h * 0.86, z, w - 0.08, 0.24, d - 0.08, hedgeCols[1])
    if (isWinter) {
      B(x, h + 0.06, z, w - 0.06, 0.1, d - 0.06, 0xedf5fc)
    } else {
      const span = Math.max(w, d)
      const count = Math.max(2, Math.floor(span * 1.4))
      for (let i = 0; i < count; i++) {
        const t = -0.45 + (i / Math.max(1, count - 1)) * 0.9
        const bx = w >= d ? x + t * w : x + (rand() - 0.5) * 0.25
        const bz = w >= d ? z + (rand() - 0.5) * 0.25 : z + t * d
        B(bx, h + 0.04, bz, 0.22, 0.12, 0.22, pick(hedgeCols))
        if (i % 2 === 0) B(bx, h + 0.1, bz + 0.08, 0.11, 0.09, 0.11, pick(blossomCols))
      }
    }
  }

  // Outer frame of hedge parterre with clean entrances on east (z=10), north (x=-5), west (z=11.5)
  hedgeRun(-7.4, 8.2, 3.2, 0.62)
  hedgeRun(-2.6, 8.2, 2.8, 0.62)
  hedgeRun(-5.0, 14.8, 7.6, 0.62)
  hedgeRun(-8.8, 13.0, 0.62, 3.4)
  hedgeRun(-8.8, 9.4, 0.62, 2.2)
  hedgeRun(-1.2, 13.0, 0.62, 3.4)
  // Inner L-shaped geometric hedge wings framing central sundial court at (-5, 11.5)
  hedgeRun(-6.6, 10.1, 1.8, 0.55)
  hedgeRun(-3.4, 10.1, 1.8, 0.55)
  hedgeRun(-6.6, 12.9, 1.8, 0.55)
  hedgeRun(-3.4, 12.9, 1.8, 0.55)
  // Central Sculpted Stone Sundial & Rose Bed inside the Hedge Garden at (-5, 11.5)
  B(-5, 0.12, 11.5, 1.32, 0.24, 1.32, PAL.limestone)
  B(-5, 0.58, 11.5, 0.34, 0.84, 0.34, PAL.ivory)
  B(-5, 1.04, 11.5, 0.56, 0.1, 0.56, PAL.sand)
  B(-5, 1.15, 11.5, 0.36, 0.05, 0.36, PAL.gold)
  B(-5, 1.28, 11.5, 0.04, 0.24, 0.22, PAL.gold, 0.35)
  for (const [rx, rz] of [[-5.55, 11.5], [-4.45, 11.5], [-5, 10.95], [-5, 12.05]]) {
    B(rx, 0.28, rz, 0.24, 0.2, 0.24, pick(hedgeCols))
    if (!isWinter) B(rx, 0.4, rz, 0.12, 0.1, 0.12, pick(blossomCols))
  }

  // Four-Column Ivory Marble Pergola / Pavilion at x: -12..-8, z: 1..5 (center (-10, 3))
  // Registered in `roofs` so hero walking behind/under it stays crisply visible!
  {
    const start = boxes.length
    const px = -10
    const pz = 3
    // Stepped ivory marble dais
    B(px, 0.08, pz, 4.4, 0.16, 4.4, PAL.sand)
    B(px, 0.18, pz, 3.9, 0.1, 3.9, PAL.ivory)
    // Four fluted ivory columns with bases & capitals
    for (const dx of [-1.65, 1.65]) {
      for (const dz of [-1.65, 1.65]) {
        B(px + dx, 0.34, pz + dz, 0.52, 0.26, 0.52, PAL.sand)
        B(px + dx, 1.54, pz + dz, 0.34, 2.24, 0.34, PAL.ivory)
        B(px + dx, 2.7, pz + dz, 0.54, 0.16, 0.54, PAL.sand)
        // Climbing vines spiraling up two back columns
        if (dz < 0) {
          for (let k = 0; k < 4; k++) {
            B(px + dx + (k % 2 ? 0.18 : -0.18), 0.72 + k * 0.46, pz + dz + 0.16, 0.18, 0.28, 0.18, pick(hedgeCols))
            if (!isWinter) B(px + dx + (k % 2 ? 0.22 : -0.22), 0.78 + k * 0.46, pz + dz + 0.22, 0.1, 0.1, 0.1, pick(blossomCols))
          }
        }
      }
    }
    // Perimeter stone architrave beams & open cedar trellis rafters overhead
    for (const dz of [-1.65, 1.65]) B(px, 2.86, pz + dz, 4.1, 0.22, 0.34, PAL.ivory)
    for (const dx of [-1.65, 1.65]) B(px + dx, 2.86, pz, 0.34, 0.22, 4.1, PAL.ivory)
    for (let i = -3; i <= 3; i++) {
      B(px + i * 0.56, 3.04, pz, 0.12, 0.14, 4.28, PAL.oak)
      B(px, 3.16, pz + i * 0.56, 4.28, 0.1, 0.1, PAL.timber)
    }
    // Lush draped wisteria / vine blossoms hanging from the trellis roof
    for (let i = 0; i < 14; i++) {
      const vx = px + (rand() - 0.5) * 3.6
      const vz = pz + (rand() - 0.5) * 3.6
      B(vx, 3.24, vz, 0.48, 0.18, 0.48, pick(hedgeCols))
      if (!isWinter && i % 2 === 0) {
        const drop = 0.28 + rand() * 0.32
        B(vx, 2.95 - drop * 0.5, vz, 0.13, drop, 0.13, pick(isSpring ? [0xc898f2, 0xffbad2, 0xe8c4ff] : blossomCols))
      }
    }
    if (isWinter) B(px, 3.26, pz, 4.0, 0.08, 4.0, 0xedf5fc)

    // Central Round Marble Garden Table with Porcelain Tea Service & Stools
    B(px, 0.52, pz, 0.36, 0.62, 0.36, PAL.sand)
    B(px, 0.86, pz, 1.18, 0.1, 1.18, PAL.ivory)
    // Porcelain teapot & teacups on table
    B(px - 0.14, 0.99, pz - 0.06, 0.2, 0.18, 0.2, 0xfaf5eb)
    B(px - 0.14, 1.1, pz - 0.06, 0.1, 0.06, 0.1, PAL.gold)
    B(px + 0.22, 0.96, pz + 0.16, 0.1, 0.09, 0.1, 0xfaf5eb)
    B(px + 0.16, 0.96, pz - 0.2, 0.1, 0.09, 0.1, 0xfaf5eb)
    for (const [sx, sz] of [[-0.95, 0], [0.95, 0], [0, 0.95]]) {
      B(px + sx, 0.38, pz + sz, 0.42, 0.36, 0.42, PAL.limestone)
      B(px + sx, 0.58, pz + sz, 0.48, 0.08, 0.48, PAL.ivory)
    }
    // Warm hanging pergola lantern
    B(px, 2.66, pz, 0.05, 0.46, 0.05, PAL.iron)
    B(px, 2.34, pz, 0.26, 0.32, 0.26, 0xffd268)
    B(px, 2.52, pz, 0.34, 0.07, 0.34, PAL.brass)
    lamps.push([px, 2.34, pz, 3.2])

    roofs.push({
      start,
      end: boxes.length,
      x: px,
      z: pz,
      w: 4.4,
      f: pz + 2.2,
      h: 3.3,
      name: '玫瑰涼亭',
      board: null,
      arcade: true,
    })
  }

  // Terraced Raised Herb & Vegetable Beds (`x: -7..-3, z: 0..5` and `x: -13..-10, z: 8..14`)
  function raisedPlanterBed(x, z, w, d, cropType) {
    B(x, 0.22, z, w, 0.44, d, PAL.oak)
    B(x, 0.45, z, w + 0.08, 0.08, d + 0.08, PAL.timber)
    B(x, 0.42, z, w - 0.18, 0.08, d - 0.18, isWinter ? 0xd9e6f2 : PAL.soil)
    // Brass corner brackets
    for (const a of [-1, 1]) {
      for (const b of [-1, 1]) {
        B(x + a * (w * 0.5), 0.22, z + b * (d * 0.5), 0.09, 0.44, 0.09, PAL.brass)
      }
    }
    if (isWinter) {
      B(x, 0.51, z, w - 0.24, 0.1, d - 0.24, 0xeef6fc)
      return
    }
    const cols = Math.max(2, Math.floor((w - 0.3) / 0.46))
    const rows = Math.max(2, Math.floor((d - 0.3) / 0.46))
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const cx = x - (w - 0.5) * 0.5 + (cols > 1 ? (c / (cols - 1)) * (w - 0.5) : 0)
        const cz = z - (d - 0.5) * 0.5 + (rows > 1 ? (r / (rows - 1)) * (d - 0.5) : 0)
        if (cropType === 'lavender') {
          B(cx, 0.56, cz, 0.16, 0.24, 0.16, 0x4f7c3c)
          B(cx, 0.75, cz, 0.12, 0.22, 0.12, pick([0x8b5cc4, 0xa173db, 0x7648ad]))
        } else if (cropType === 'tomato') {
          B(cx, 0.72, cz, 0.05, 0.56, 0.05, PAL.oak) // stake
          B(cx, 0.64, cz, 0.24, 0.34, 0.24, 0x3f7b32)
          B(cx + 0.09, 0.68, cz + 0.09, 0.1, 0.1, 0.1, 0xdc3226)
          B(cx - 0.08, 0.58, cz + 0.1, 0.09, 0.09, 0.09, 0xe6442e)
        } else if (cropType === 'pumpkin') {
          B(cx, 0.52, cz, 0.28, 0.14, 0.28, 0x497d31)
          B(cx + 0.04, 0.61, cz, 0.26, 0.22, 0.26, pick([0xe68422, 0xf29c2c]))
          B(cx + 0.04, 0.74, cz, 0.06, 0.08, 0.06, 0x3b6325)
        } else {
          // Lush cabbages & culinary herbs
          B(cx, 0.56, cz, 0.28, 0.22, 0.28, pick([0x5ea342, 0x72b64e, 0x4b8e38]))
          B(cx, 0.64, cz, 0.16, 0.12, 0.16, 0xa8d97c)
        }
      }
    }
  }

  raisedPlanterBed(-5.0, 0.9, 3.6, 1.35, 'lavender')
  raisedPlanterBed(-5.0, 2.8, 3.6, 1.35, 'tomato')
  raisedPlanterBed(-5.0, 4.7, 3.6, 1.35, 'cabbage')
  raisedPlanterBed(-11.6, 9.2, 2.4, 1.9, 'pumpkin')
  raisedPlanterBed(-11.6, 12.2, 2.4, 2.1, 'lavender')
  // Rustic garden watering tub & tool barrel beside herb beds
  tub(-7.4, 2.8, 0.55)
  B(-7.4, 0.57, 2.8, 0.42, 0.04, 0.42, 0x44a5b5)

  // Fruit Orchard (`x: -13..-4`, `z: -6..-1`): sculpted voxel apple & citrus trees + harvest baskets
  function voxelFruitTree(x, z, fruitCol) {
    // Gnarled trunk & root flare
    B(x, 0.14, z, 0.46, 0.28, 0.46, PAL.timber)
    B(x, 0.92, z, 0.28, 1.48, 0.28, PAL.timber)
    for (const [dx, dz] of [[-0.24, 0.1], [0.24, -0.12]]) {
      B(x + dx, 1.54, z + dz, 0.14, 0.56, 0.14, PAL.timber, dx > 0 ? -0.45 : 0.45)
    }
    // Layered dappled crown canopy
    const crownCol = isWinter
      ? [0xdbe8f5, 0xc7daec, 0x526d5c]
      : isAutumn
      ? [0xcf8c2e, 0xdf9f3c, 0xb86d28]
      : isSpring
      ? [0x58943c, 0x6ba846, 0xffbdd2]
      : [0x3d7c30, 0x4f913b, 0x62a344]
    B(x, 2.24, z, 1.85, 1.12, 1.85, crownCol[0])
    B(x, 2.86, z, 1.38, 0.68, 1.38, crownCol[1])
    B(x - 0.58, 2.08, z + 0.36, 0.96, 0.82, 0.96, crownCol[1])
    B(x + 0.56, 2.12, z - 0.28, 0.94, 0.8, 0.94, crownCol[0])
    if (isWinter) {
      B(x, 3.24, z, 1.24, 0.14, 1.24, 0xf2f7fc)
    } else {
      // Bright apples / citrus fruits (or spring orchard blossoms)
      const dotCol = isSpring ? 0xffd5e4 : fruitCol
      for (let i = 0; i < 9; i++) {
        const a = (i * TAU) / 9 + rand() * 0.3
        const rad = 0.62 + rand() * 0.34
        B(x + Math.cos(a) * rad, 1.86 + rand() * 0.95, z + Math.sin(a) * rad, 0.14, 0.14, 0.14, dotCol)
      }
    }
  }

  for (const [ox, oz, fcol] of [
    [-12.2, -5.2, 0xdc3228],
    [-8.6, -5.0, 0xf49824],
    [-5.0, -5.2, 0xdc3228],
    [-12.0, -1.8, 0xf49824],
    [-8.4, -1.6, 0xdc3228],
    [-4.8, -1.8, 0xf49824],
  ]) {
    voxelFruitTree(ox, oz, fcol)
  }
  // Wooden harvest baskets brimming with apples/oranges
  for (const [bx, bz, fcol] of [[-10.4, -2.5, 0xdc3228], [-6.8, -2.4, 0xf49824]]) {
    B(bx, 0.22, bz, 0.52, 0.44, 0.52, 0xb8854b)
    B(bx, 0.44, bz, 0.44, 0.12, 0.44, fcol)
    B(bx + 0.08, 0.52, bz - 0.06, 0.14, 0.12, 0.14, fcol)
  }

  // ===========================================================================
  // 5. EAST WING: NOBLE STABLES, OPEN FORGE WORKSHOP & CRYSTAL KOI POND
  // ===========================================================================
  // Twin-Stall Stone & Timber Stables (`x: 22..28`, `z: -4..0`, center `(25, -2)`)
  {
    const start = boxes.length
    const sx = 25
    const sz = -2
    const sw = 6.2
    const sd = 4.1
    const wallH = 2.65

    // Dressed stone foundation & back/side walls
    B(sx, 0.24, sz, sw + 0.16, 0.48, sd + 0.16, PAL.warmStone)
    B(sx, wallH * 0.5, sz - sd * 0.5 + 0.14, sw, wallH, 0.28, PAL.limestone) // back wall
    for (const side of [-1, 1]) {
      B(sx + side * (sw * 0.5 - 0.14), wallH * 0.5, sz, 0.28, wallH, sd, PAL.limestone)
      // Corner timber posts & diagonal braces
      B(sx + side * (sw * 0.5 - 0.12), wallH * 0.5, sz + sd * 0.5 - 0.12, 0.22, wallH, 0.22, PAL.timber)
      B(sx + side * (sw * 0.5 - 0.12), wallH * 0.5, sz - sd * 0.5 + 0.12, 0.22, wallH, 0.22, PAL.timber)
    }
    // Central stall divider post & timber fascia header beam
    B(sx, wallH * 0.5, sz + sd * 0.5 - 0.12, 0.22, wallH, 0.22, PAL.timber)
    B(sx, 0.68, sz, 0.16, 1.36, sd - 0.4, PAL.timber)
    B(sx, wallH - 0.1, sz + sd * 0.5 - 0.08, sw + 0.2, 0.24, 0.26, PAL.timber)

    // Twin Dutch Stall Doors & Two Sculpted Voxel Horses peeking south!
    for (const side of [-1, 1]) {
      const ux = sx + side * 1.48
      // Dutch lower half-door with plank detail
      for (let p = -4; p <= 4; p++) {
        B(ux + p * 0.24, 0.58, sz + sd * 0.5 - 0.12, 0.22, 1.06, 0.1, PAL.oak)
      }
      B(ux, 1.12, sz + sd * 0.5 - 0.08, 2.32, 0.1, 0.14, PAL.timber)
      B(ux, 0.24, sz + sd * 0.5 - 0.08, 2.32, 0.1, 0.14, PAL.timber)

      // Sculpted Voxel Horse inside each stall (dappled ivory charger & rich bay)
      const hide = side < 0 ? 0xf2ece0 : 0x8c4a28
      const maneCol = side < 0 ? 0xc2b8a8 : 0x2e1a12
      B(ux, 0.92, sz - 0.25, 0.78, 0.78, 1.48, hide)
      B(ux, 1.32, sz + 0.56, 0.44, 0.86, 0.52, hide)
      B(ux, 1.62, sz + 0.96, 0.48, 0.54, 0.66, hide)
      B(ux, 1.38, sz + 1.32, 0.42, 0.34, 0.36, hide)
      B(ux, 1.28, sz + 1.48, 0.42, 0.22, 0.2, side < 0 ? 0xd9cfc2 : 0xd2a076)
      B(ux, 1.78, sz + 0.62, 0.26, 0.38, 0.58, maneCol)
      B(ux, 1.56, sz + 1.34, 0.09, 0.36, 0.04, PAL.ivory)
      for (const e of [-1, 1]) {
        B(ux + e * 0.15, 1.94, sz + 0.82, 0.09, 0.24, 0.12, hide, -e * 0.16)
        B(ux + e * 0.16, 1.62, sz + 1.34, 0.06, 0.08, 0.04, PAL.iron)
      }
      // Golden hay bales in back of stall
      for (let j = 0; j < 3; j++) B(ux, 0.24 + j * 0.3, sz - 1.32, 1.35, 0.28, 0.72, PAL.brass)
    }

    // Pitched Terracotta Tiled Roof + Gable End Triangles
    const roofSteps = 8
    for (let i = 0; i < roofSteps; i++) {
      const f = i / (roofSteps - 1)
      const ry = wallH + 0.12 + f * 1.45
      const rSpan = (sd + 0.75) * (1 - f * 0.88)
      B(sx, ry, sz, sw + 0.62, 0.22, rSpan, i % 2 ? PAL.terracotta : PAL.terraHi)
      if (isWinter && i >= 3) B(sx, ry + 0.12, sz, sw + 0.5, 0.07, rSpan - 0.08, 0xedf5fc)
    }
    B(sx, wallH + 1.64, sz, sw + 0.7, 0.18, 0.28, PAL.timber) // ridge beam
    // Stone water trough & extra hay bale outside right of stables
    B(sx - 3.65, 0.32, sz + 1.35, 1.15, 0.64, 0.64, PAL.warmStone)
    B(sx - 3.65, 0.58, sz + 1.35, 0.96, 0.1, 0.46, 0x3da8b8)
    // Hanging stable lantern & nameplate
    B(sx, wallH - 0.14, sz + sd * 0.5 + 0.32, 0.22, 0.3, 0.22, 0xffcc58)
    lamps.push([sx, wallH - 0.14, sz + sd * 0.5 + 0.34, 3.2])
    const stableBoard = label(sx, wallH + 0.58, sz + sd * 0.5 + 0.42, '莊園馬廄')
    stableBoard.scale.set(0.84, 0.84, 1)

    roofs.push({
      start,
      end: boxes.length,
      x: sx,
      z: sz,
      w: sw + 0.6,
      f: sz + sd * 0.5 + 0.3,
      h: wallH + 1.7,
      name: '莊園馬廄',
      board: stableBoard,
      arcade: true,
    })
  }

  // Open Artisan Forge / Workshop Pavilion (`x: 24..28`, `z: 4..7`, center `(26, 5.5)`)
  const forgeFlames = []
  {
    const start = boxes.length
    const fx0 = 26
    const fz0 = 5.5
    const fw = 4.6
    const fd = 3.5
    const postH = 2.55

    // Open timber canopy posts & corner knee braces
    for (const dx of [-2.05, 2.05]) {
      for (const dz of [-1.45, 1.45]) {
        B(fx0 + dx, 0.2, fz0 + dz, 0.38, 0.4, 0.38, PAL.warmStone)
        B(fx0 + dx, postH * 0.5, fz0 + dz, 0.2, postH, 0.2, PAL.timber)
      }
    }
    for (const dz of [-1.45, 1.45]) B(fx0, postH, fz0 + dz, fw, 0.2, 0.22, PAL.timber)
    for (const dx of [-2.05, 2.05]) B(fx0 + dx, postH, fz0, 0.22, 0.2, fd, PAL.timber)

    // Slate-Blue Pitched Tiled Roof
    for (let i = 0; i < 7; i++) {
      const f = i / 6
      const ry = postH + 0.12 + f * 1.18
      const rSpan = (fd + 0.7) * (1 - f * 0.86)
      B(fx0, ry, fz0, fw + 0.55, 0.2, rSpan, i % 2 ? PAL.slate : PAL.slateHi)
      if (isWinter && i >= 2) B(fx0, ry + 0.11, fz0, fw + 0.42, 0.06, rSpan - 0.08, 0xedf5fc)
    }
    B(fx0, postH + 1.38, fz0, fw + 0.62, 0.16, 0.24, PAL.timber)

    // Stepped Stone Forge Furnace & Chimney Stack on northwest corner `(24.9, 4.7)`
    const hx = fx0 - 1.1
    const hz = fz0 - 0.72
    B(hx, 0.48, hz, 1.48, 0.96, 1.18, PAL.slateStone)
    B(hx, 1.34, hz - 0.14, 1.36, 0.84, 0.88, PAL.warmStone)
    B(hx, 2.48, hz - 0.24, 0.88, 1.68, 0.78, PAL.slateStone)
    B(hx, 3.85, hz - 0.24, 0.68, 1.15, 0.68, PAL.slateStone) // chimney poking above roof
    B(hx, 4.46, hz - 0.24, 0.82, 0.14, 0.82, PAL.iron)
    // Glowing hearth bed recess
    B(hx, 1.04, hz + 0.26, 0.96, 0.26, 0.56, 0x32140d)
    B(hx, 1.14, hz + 0.26, 0.84, 0.14, 0.46, 0xe84214)
    lamps.push([hx, 1.42, hz + 0.42, 3.4])

    // Animated Flickering Forge Coals & Flame Tongues
    const flameColors = [0xff5516, 0xff8c1a, 0xffdc4e]
    for (let k = 0; k < 6; k++) {
      const fMat = trackMat(new T.MeshBasicMaterial({ color: flameColors[k % 3] }))
      const fMesh = new T.Mesh(trackGeo(new T.BoxGeometry(0.14, 0.34, 0.12)), fMat)
      fMesh.position.set(hx + (k - 2.5) * 0.14, 1.32, hz + 0.26 + (k % 2) * 0.08)
      addCustom(fMesh)
      forgeFlames.push({ mesh: fMesh, baseY: 1.28, phase: k * 1.15 })
    }

    // Iron Anvil on Oak Stump, Quenching Water Barrel, Weapon/Tool Rack
    const ax = fx0 + 1.05
    const az = fz0 + 0.52
    tub(ax, az, 0.52)
    B(ax, 0.6, az, 0.64, 0.12, 0.36, PAL.iron)
    B(ax, 0.74, az, 0.34, 0.2, 0.28, PAL.iron)
    B(ax, 0.88, az, 0.74, 0.14, 0.38, PAL.ironHi)
    B(ax - 0.44, 0.89, az, 0.24, 0.1, 0.2, PAL.ironHi) // anvil horn
    // Quenching barrel beside hearth
    tub(fx0 - 1.52, fz0 + 0.82, 0.58)
    B(fx0 - 1.52, 0.59, fz0 + 0.82, 0.44, 0.04, 0.44, 0x3b96a6)
    // Weapon & Tool Rack along north-east side
    const rx = fx0 + 1.0
    const rz = fz0 - 0.95
    B(rx, 0.72, rz, 1.52, 0.1, 0.32, PAL.oak)
    for (const s2 of [-1, 1]) B(rx + s2 * 0.68, 0.88, rz, 0.12, 1.76, 0.14, PAL.timber)
    B(rx, 1.58, rz, 1.52, 0.1, 0.14, PAL.timber)
    for (let j = -2; j <= 2; j++) {
      B(rx + j * 0.26, 1.12, rz + 0.08, 0.07, 0.72, 0.05, 0xcfd6de) // steel blades
      B(rx + j * 0.26, 0.78, rz + 0.08, 0.2, 0.06, 0.07, PAL.brass) // crossguards
      B(rx + j * 0.26, 0.64, rz + 0.08, 0.06, 0.2, 0.06, PAL.timber) // hilts
    }
    // Forge hanging lantern & nameplate
    B(fx0 + 1.6, postH - 0.18, fz0 + 1.52, 0.2, 0.28, 0.2, 0xffcc58)
    lamps.push([fx0 + 1.6, postH - 0.18, fz0 + 1.55, 2.9])
    const forgeBoard = label(fx0, postH + 0.46, fz0 + fd * 0.5 + 0.38, '露天工坊')
    forgeBoard.scale.set(0.82, 0.82, 1)

    roofs.push({
      start,
      end: boxes.length,
      x: fx0,
      z: fz0,
      w: fw + 0.55,
      f: fz0 + fd * 0.5 + 0.25,
      h: postH + 1.45,
      name: '露天工坊',
      board: forgeBoard,
      arcade: true,
    })
  }

  // Crystal Koi Pond (`x: 17..28`, `z: 10..15`, center `(22.5, 12.5)`)
  const pondCx = 22.5
  const pondCz = 12.5
  const pondRx = 5.35
  const pondRz = 2.55

  // Deep recessed pond bed
  const pondBed = new T.Mesh(
    trackGeo(new T.CylinderGeometry(1, 1, 0.12, 28)),
    trackMat(new T.MeshLambertMaterial({ color: PAL.waterDeep }))
  )
  pondBed.scale.set(pondRx + 0.25, 1, pondRz + 0.25)
  pondBed.position.set(pondCx, -0.52, pondCz)
  pondBed.receiveShadow = true
  addCustom(pondBed)

  // Translucent shimmering turquoise-teal water plane at y = -0.26
  const pondWaterMat = trackMat(
    new T.MeshLambertMaterial({ color: PAL.water, transparent: true, opacity: isWinter ? 0.78 : 0.74 })
  )
  const pondWater = new T.Mesh(trackGeo(new T.CylinderGeometry(1, 1, 0.06, 32)), pondWaterMat)
  pondWater.scale.set(pondRx + 0.18, 1, pondRz + 0.18)
  pondWater.position.set(pondCx, -0.26, pondCz)
  pondWater.receiveShadow = true
  addCustom(pondWater)

  // Natural rounded river boulders, reeds, lily pads & pink lotus blossoms framing the pond
  for (let i = 0; i < 42; i++) {
    const ang = (i * TAU) / 42
    const bx = pondCx + Math.cos(ang) * (pondRx + 0.12)
    const bz = pondCz + Math.sin(ang) * (pondRz + 0.12)
    // Keep bridge landing aprons clear of boulders
    if (bx >= 20.3 && bx <= 23.7 && (bz <= 10.4 || bz >= 14.6)) continue
    const sz = 0.34 + rand() * 0.34
    const sh = 0.26 + rand() * 0.26
    B(bx, sh * 0.3 - 0.12, bz, sz, sh, sz * 0.92, pick([PAL.warmStone, PAL.slateStone, PAL.limestone]), (rand() - 0.5) * 0.3)
    if (i % 3 === 0) {
      // Pond reeds & cattails
      for (let r = 0; r < 3; r++) {
        const rh = 0.58 + rand() * 0.45
        const rx = bx + (rand() - 0.5) * 0.35
        const rz = bz + (rand() - 0.5) * 0.35
        B(rx, rh * 0.5 - 0.12, rz, 0.06, rh, 0.06, isWinter ? 0xaabac7 : isAutumn ? 0xb59642 : 0x528836, (rand() - 0.5) * 0.2)
        if (r === 0 && !isWinter) B(rx, rh - 0.12, rz, 0.09, 0.18, 0.09, PAL.umber)
      }
    }
  }

  // Lily pads & blooming pink/ivory lotus flowers floating on pond surface
  for (const [lx, lz, hasLotus] of [
    [18.8, 11.8, true],
    [19.4, 13.4, false],
    [20.0, 12.6, true],
    [24.6, 11.6, true],
    [25.6, 13.2, false],
    [26.2, 12.2, true],
    [24.2, 13.6, false],
  ]) {
    if (isWinter) {
      // Frosted ice floes near pond banks in winter
      B(lx, -0.22, lz, 0.78, 0.06, 0.66, 0xdef0fa)
    } else {
      B(lx, -0.22, lz, 0.48, 0.035, 0.46, pick([0x3b8439, 0x4b9944]))
      if (hasLotus) {
        B(lx, -0.17, lz, 0.18, 0.1, 0.18, pick([0xff9eb9, 0xffd2e2, 0xfff5e4]))
        B(lx, -0.11, lz, 0.08, 0.07, 0.08, PAL.gold)
      }
    }
  }

  // Graceful Weeping Willow on East Bank of Koi Pond `(27.9, 12.2)`
  {
    const wx = 27.9
    const wz = 12.2
    B(wx, 0.3, wz, 0.54, 0.6, 0.54, PAL.timber)
    B(wx - 0.12, 1.25, wz, 0.36, 1.65, 0.36, PAL.timber, 0.18)
    B(wx - 0.38, 2.24, wz, 0.28, 1.05, 0.28, PAL.timber, 0.42)
    // Lush weeping crown & hanging curtains dipping over the east water
    B(wx - 0.55, 2.86, wz, 2.3, 0.96, 2.2, willowCols[0])
    B(wx - 0.45, 3.42, wz, 1.65, 0.65, 1.6, willowCols[1])
    for (let i = 0; i < 16; i++) {
      const ang = (i * TAU) / 16
      const rad = 0.85 + rand() * 0.45
      const fx = wx - 0.55 + Math.cos(ang) * rad
      const fz = wz + Math.sin(ang) * rad
      const frondH = 1.25 + rand() * 0.95
      B(fx, 2.65 - frondH * 0.5, fz, 0.14, frondH, 0.14, pick(willowCols))
    }
  }

  // Arched Wooden Footbridge spanning `x: 20.8..23.2, z: 9.8..15.2` following `manorFloorHeight`
  {
    const bx = 22.0
    const bw = 2.45
    // Stone abutment landings at z = 9.55 and z = 15.45
    for (const az of [9.55, 15.45]) {
      B(bx, 0.06, az, bw + 0.42, 0.28, 0.52, PAL.warmStone)
      B(bx, 0.22, az, bw + 0.28, 0.08, 0.44, PAL.sand)
    }
    // Curved oak deck planks + curved dark-timber arched stringer beams underneath
    const plankCount = 24
    for (let i = 0; i <= plankCount; i++) {
      const z = 9.65 + (i / plankCount) * 5.7
      const y = manorFloorHeight(bx, z)
      B(bx, y - 0.06, z, bw, 0.11, 0.22, i % 2 ? PAL.oak : 0xb37c4d)
      for (const side of [-1, 1]) {
        B(bx + side * (bw * 0.45), y - 0.16, z, 0.16, 0.18, 0.26, PAL.timber)
      }
    }
    // Wooden bridge support pilings down into the pond
    for (const pz of [10.6, 12.5, 14.4]) {
      const py = manorFloorHeight(bx, pz)
      for (const side of [-1, 1]) {
        B(bx + side * (bw * 0.44), (py - 0.55) * 0.5, pz, 0.18, py + 0.48, 0.18, PAL.timber)
      }
    }
    // Balustrade posts, arched handrails & miniature bridge lanterns
    const postZs = [9.75, 11.1, 12.5, 13.9, 15.25]
    for (const side of [-1, 1]) {
      const rx = bx + side * (bw * 0.48)
      for (let i = 0; i < postZs.length; i++) {
        const pz = postZs[i]
        const py = manorFloorHeight(bx, pz)
        B(rx, py + 0.46, pz, 0.14, 0.94, 0.14, PAL.timber)
        B(rx, py + 0.96, pz, 0.18, 0.08, 0.18, PAL.brass)
        // Miniature warm bridge lanterns on entry & crest posts (z = 9.75, 12.5, 15.25)
        if (i === 0 || i === 2 || i === 4) {
          B(rx, py + 1.12, pz, 0.18, 0.24, 0.18, 0xffd264)
          B(rx, py + 1.27, pz, 0.24, 0.07, 0.24, PAL.iron)
          if (i === 2) lamps.push([rx, py + 1.14, pz, 2.6])
        }
        // Curved rail spans between consecutive posts
        if (i < postZs.length - 1) {
          const z0 = postZs[i]
          const z1 = postZs[i + 1]
          for (let s2 = 0; s2 < 4; s2++) {
            const zm = z0 + ((s2 + 0.5) / 4) * (z1 - z0)
            const ym = manorFloorHeight(bx, zm)
            B(rx, ym + 0.78, zm, 0.1, 0.08, (z1 - z0) / 4 + 0.04, PAL.oak)
            B(rx, ym + 0.42, zm, 0.07, 0.07, (z1 - z0) / 4 + 0.04, PAL.timber)
          }
        }
      }
    }
  }

  // Animated Swimming Koi Fish (7 multi-part voxel koi swimming smooth paths in `tick()`)
  const koiList = []
  const koiPalettes = [
    [0xf45d28, 0xfff4e6], // Kohaku orange-white
    [0xffc633, 0xffe480], // Yamabuki gold
    [0xfff5e8, 0xe83b28], // Tancho white-crimson
    [0xff7a2e, 0x2a2424], // Sanke calico
    [0xffb52b, 0xfff2d2], // Gold-ivory
    [0xea4826, 0xfff5ea], // Scarlet Kohaku
    [0xf78c32, 0xffd97a], // Sunset gold
  ]
  const koiBodyGeo = trackGeo(new T.BoxGeometry(0.14, 0.08, 0.34))
  const koiSpotGeo = trackGeo(new T.BoxGeometry(0.15, 0.06, 0.14))
  const koiTailGeo = trackGeo(new T.BoxGeometry(0.05, 0.08, 0.16))

  for (let i = 0; i < koiPalettes.length; i++) {
    const [mainCol, spotCol] = koiPalettes[i]
    const group = new T.Group()
    const body = new T.Mesh(koiBodyGeo, trackMat(new T.MeshBasicMaterial({ color: mainCol })))
    const spot = new T.Mesh(koiSpotGeo, trackMat(new T.MeshBasicMaterial({ color: spotCol })))
    spot.position.set(0, 0.02, 0.04)
    const tailPivot = new T.Group()
    tailPivot.position.set(0, 0, -0.17)
    const tail = new T.Mesh(koiTailGeo, trackMat(new T.MeshBasicMaterial({ color: spotCol })))
    tail.position.set(0, 0, -0.07)
    tailPivot.add(tail)
    group.add(body, spot, tailPivot)
    addCustom(group)
    koiList.push({
      group,
      tailPivot,
      cx: pondCx + (i % 2 === 0 ? -1.4 : 1.5),
      cz: pondCz + ((i % 3) - 1) * 0.32,
      rx: 1.55 + (i % 3) * 0.55,
      rz: 0.92 + (i % 2) * 0.42,
      speed: 0.34 + i * 0.05,
      phase: i * 1.07,
      figure8: i % 2 === 0,
      y: -0.34 - (i % 2) * 0.03,
    })
  }

  // ===========================================================================
  // 6. NORTH HERO STRUCTURE: GRAND TWO-STORY DAWNLIGHT MANOR VILLA FACADE
  //    (`x: -2..18`, `z: -8..1`, center axis `x = 8`)
  // ===========================================================================
  {
    const vx = 8
    const frontZ = 0.65
    const backZ = -7.8
    const depth = frontZ - backZ // 8.45
    const vz = (frontZ + backZ) * 0.5
    const vw = 20.0

    // --- Grand Marble Entrance Steps & Porch (`x: 4.5..11.5`, `z: 0.2..3.5`) ---
    const stepCount = 7
    for (let i = 0; i < stepCount; i++) {
      const z0 = 3.5 - (i / stepCount) * 2.3
      const h = ((i + 1) / stepCount) * 0.55
      const stepW = 6.9 - i * 0.14
      B(vx, h * 0.5, z0 - 0.16, stepW, h, 0.36, i % 2 ? PAL.ivory : PAL.limestone)
      B(vx, h + 0.015, z0 + 0.01, stepW + 0.06, 0.04, 0.07, PAL.sand) // step nosing
    }
    // Upper marble porch landing (`z: 0.2..1.35`, `y = 0.55`)
    B(vx, 0.275, 0.85, 6.4, 0.55, 1.3, PAL.ivory)
    B(vx, 0.565, 1.0, 2.2, 0.03, 0.95, PAL.crimson) // welcoming crimson runner mat!
    B(vx, 0.57, 1.0, 2.34, 0.02, 0.06, PAL.gold)

    // Stepped stone stair balustrades with marble urns & twin entrance lanterns
    for (const side of [-1, 1]) {
      const bx = vx + side * 3.38
      B(bx, 0.42, 3.45, 0.54, 0.84, 0.54, PAL.sand)
      B(bx, 0.88, 3.45, 0.62, 0.12, 0.62, PAL.ivory)
      B(bx, 1.06, 3.45, 0.36, 0.28, 0.36, PAL.limestone) // urn
      B(bx, 1.24, 3.45, 0.32, 0.18, 0.32, pick(hedgeCols))
      if (!isWinter) B(bx, 1.35, 3.45, 0.12, 0.1, 0.12, pick(blossomCols))
      // Sloped balustrade cheek wall rising up to porch
      for (let k = 0; k < 5; k++) {
        const kz = 3.15 - k * 0.42
        const ky = manorFloorHeight(vx, kz)
        B(bx, ky + 0.34, kz, 0.34, 0.68, 0.44, PAL.limestone)
        B(bx, ky + 0.72, kz, 0.42, 0.1, 0.46, PAL.ivory)
      }
      // Twin Porch Column Lamps flanking the grand front door
      streetLamp(vx + side * 2.55, 1.25, 0.55, 0.88, 3.5)
    }

    // --- Villa Foundation Plinth (`h = 0.65`) ---
    B(vx, 0.325, vz, vw + 0.36, 0.65, depth + 0.24, PAL.warmStone)
    B(vx, 0.68, vz, vw + 0.48, 0.12, depth + 0.34, PAL.sand)

    // --- Ground Floor: Ivory Limestone (`y = 0.72..3.52`) ---
    B(vx, 2.12, vz, vw, 2.8, depth, PAL.ivory)
    // Dressed limestone ashlar masonry courses across 1F front facade
    for (let row = 0; row < 7; row++) {
      for (let col = 0; col < 18; col++) {
        const ax = -1.4 + col * 1.1 + (row % 2) * 0.45
        if (Math.abs(ax - vx) < 1.35 || ax < -1.8 || ax > 17.8) continue
        B(ax, 0.92 + row * 0.39, frontZ + 0.015, 1.02, 0.34, 0.04, pick([PAL.ivory, PAL.limestone, 0xf6e2be]))
      }
    }
    // Sandstone corner quoins & bay pilasters along front facade
    for (const qx of [-1.95, 17.95]) {
      for (let k = 0; k < 6; k++) {
        B(qx, 0.96 + k * 0.44, frontZ + 0.04, 0.56, 0.36, 0.22, k % 2 ? PAL.sand : PAL.limestone)
      }
    }
    for (const px of [1.2, 4.9, 11.1, 14.8]) {
      B(px, 2.12, frontZ + 0.08, 0.42, 2.82, 0.22, PAL.sand)
      B(px, 3.48, frontZ + 0.12, 0.56, 0.16, 0.28, PAL.ivory)
    }

    // Double Crimson-Mahogany Arched Front Door at `(8, 0.55, 0.72)`
    archedWindow(vx, 0.58, frontZ + 0.08, 0.96, 2.52, true)
    // Gilded surround moldings & Manor Signboard `晨光莊園主宅`
    for (const side of [-1, 1]) {
      B(vx + side * 1.28, 1.85, frontZ + 0.16, 0.32, 2.6, 0.32, PAL.ivory)
      B(vx + side * 1.28, 3.18, frontZ + 0.18, 0.44, 0.16, 0.38, PAL.gold)
    }
    B(vx, 3.38, frontZ + 0.22, 3.3, 0.2, 0.42, PAL.sand)
    const villaBoard = label(vx, 3.46, frontZ + 0.52, '晨光莊園主宅')
    villaBoard.scale.set(1.12, 1.12, 1)

    // Symmetrical Ground-Floor Arched Glowing Windows + Slate-Blue Shutters + Flower Boxes
    for (const wx of [-0.3, 3.0, 13.0, 16.3]) {
      archedWindow(wx, 1.24, frontZ + 0.05, 0.56, 1.72, false)
      for (const s2 of [-1, 1]) {
        B(wx + s2 * 0.76, 1.88, frontZ + 0.08, 0.26, 1.24, 0.07, PAL.slate)
        B(wx + s2 * 0.76, 1.88, frontZ + 0.11, 0.16, 1.04, 0.03, PAL.slateHi)
      }
      flowers(wx, frontZ + 0.32, 1.28)
    }

    // --- Second Floor: Half-Timbered Dark-Umber & Ivory Plaster (`y = 3.55..6.22`) ---
    B(vx, 3.6, vz, vw + 0.44, 0.18, depth + 0.32, PAL.sand) // projecting stone belt-course
    B(vx, 4.9, vz, vw + 0.16, 2.65, depth + 0.12, PAL.ivory)
    // Crisp dark-umber half-timbered beams & diagonal knee braces across 2F front facade
    B(vx, 3.74, frontZ + 0.12, vw + 0.28, 0.16, 0.16, PAL.timber)
    B(vx, 6.16, frontZ + 0.12, vw + 0.34, 0.18, 0.2, PAL.timber)
    B(vx, 4.94, frontZ + 0.11, vw + 0.24, 0.12, 0.12, PAL.umber)
    for (const tx of [-2.0, 1.2, 4.9, 11.1, 14.8, 18.0]) {
      B(tx, 4.94, frontZ + 0.12, 0.22, 2.62, 0.18, PAL.timber)
    }
    for (const [bx, dir] of [[-1.3, 1], [4.2, -1], [11.8, 1], [17.3, -1]]) {
      B(bx, 5.56, frontZ + 0.11, 0.12, 1.05, 0.12, PAL.umber, dir * 0.68)
    }

    // Second-Floor Symmetrical Glowing Windows, Shutters & Carved Stone Balconies
    for (const wx of [-0.3, 3.0, 13.0, 16.3]) {
      archedWindow(wx, 4.18, frontZ + 0.12, 0.52, 1.54, false)
      for (const s2 of [-1, 1]) {
        B(wx + s2 * 0.72, 4.74, frontZ + 0.14, 0.24, 1.08, 0.06, PAL.slate)
      }
    }
    for (const bx of [1.35, 14.65]) {
      // Carved projecting stone balcony
      B(bx, 3.76, frontZ + 0.52, 4.1, 0.18, 0.92, PAL.sand)
      B(bx, 4.38, frontZ + 0.92, 4.1, 0.12, 0.16, PAL.ivory)
      for (let i = -4; i <= 4; i++) {
        B(bx + i * 0.44, 4.08, frontZ + 0.92, 0.12, 0.54, 0.12, PAL.ivory)
      }
      // Animated heraldic crimson-gold tapestry draped over balcony rail
      addHangingBanner(bx, 3.92, frontZ + 1.04, 0.72, 1.15, 1)
    }

    // --- Grand Central Gabled Portico & Radiant Stained-Glass Sun Rose Window ---
    const porticoW = 6.2
    B(vx, 4.95, frontZ + 0.28, porticoW, 2.75, 0.52, PAL.ivory)
    for (const side of [-1, 1]) {
      B(vx + side * (porticoW * 0.5), 4.95, frontZ + 0.42, 0.44, 2.8, 0.42, PAL.sand)
    }
    // Triangular gable pediment rising from y = 6.25 to y = 9.05
    const gableBaseY = 6.25
    const gablePeakY = 9.05
    const gz = frontZ + 0.52
    tri([vx - 3.35, gableBaseY, gz], [vx + 3.35, gableBaseY, gz], [vx, gablePeakY, gz], PAL.ivory)
    // Crisp terracotta & slate raking cornice along gable edges
    for (const side of [-1, 1]) {
      quad(
        [vx, gablePeakY, gz + 0.04],
        [vx + side * 3.55, gableBaseY - 0.15, gz + 0.04],
        [vx + side * 3.55, gableBaseY + 0.16, gz + 0.04],
        [vx, gablePeakY + 0.3, gz + 0.04],
        PAL.terracotta
      )
      quad(
        [vx, gablePeakY + 0.3, gz + 0.04],
        [vx + side * 3.55, gableBaseY + 0.16, gz + 0.04],
        [vx + side * 3.55, gableBaseY + 0.16, gz - 3.8],
        [vx, gablePeakY + 0.3, gz - 3.8],
        PAL.slate
      )
    }
    // Radiant Stained-Glass Sun Rose Window centered at `(8, 5.45, frontZ + 0.62)`!
    const roseY = 5.45
    const roseZ = frontZ + 0.6
    arc(vx, roseY, roseZ, 0, 1.12, PAL.slate, TAU, 36)
    arc(vx, roseY, roseZ + 0.02, 1.06, 1.18, PAL.sand, TAU, 36)
    const jewelCols = [0x2d74d6, 0xb82e5c, 0x26c6b8, 0xf2a529]
    for (let i = 0; i < 12; i++) {
      const a = (i * TAU) / 12
      const pt = (r, da) => [vx + r * Math.cos(a + da), roseY + r * Math.sin(a + da), roseZ + 0.03]
      quad(pt(0.36, 0), pt(0.72, 0.17), pt(0.98, 0), pt(0.72, -0.17), jewelCols[i % jewelCols.length])
    }
    sunCrest(vx, roseY, roseZ + 0.055, 0.94, false)
    // Soft warm glow behind rose window at dusk/night
    lamps.push([vx, roseY, roseZ + 0.35, 4.0])

    // --- Grand Pitched Crimson-Terracotta & Slate-Blue Main Roof ---
    const roofBaseY = 6.22
    const ridgeH = 2.95
    const roofSteps = 11
    for (let i = 0; i < roofSteps; i++) {
      const f = i / (roofSteps - 1)
      const ry = roofBaseY + 0.14 + f * ridgeH
      const rSpanZ = (depth + 1.1) * (1 - f * 0.88)
      const rSpanX = vw + 1.1 - f * 2.4
      const tileCol = i % 3 === 0 ? PAL.terraHi : PAL.terracotta
      B(vx, ry, vz, rSpanX, 0.28, rSpanZ, tileCol)
      // Individual scalloped terracotta shingle tiles along front eave slope
      const frontEdgeZ = vz + rSpanZ * 0.5
      const nShingles = Math.floor(rSpanX / 0.62)
      for (let k = 0; k < nShingles; k++) {
        const sx = vx - rSpanX * 0.5 + (k + 0.5) * (rSpanX / nShingles)
        if (Math.abs(sx - vx) < 3.4 * (1 - f * 0.7)) continue
        const sCol = (k + i) % 3 === 0 ? PAL.terraHi : (k + i) % 3 === 1 ? PAL.terracotta : 0x983725
        B(sx, ry + 0.05, frontEdgeZ + 0.02, 0.56, 0.18, 0.22, isWinter && i >= 3 ? 0xeaf4fc : sCol)
      }
      if (isWinter && i >= 3) B(vx, ry + 0.16, vz, rSpanX - 0.3, 0.08, rSpanZ - 0.2, 0xedf5fc)
    }
    // Ornate golden-crested roof ridge beam
    B(vx, roofBaseY + ridgeH + 0.3, vz, vw - 1.4, 0.22, 0.34, PAL.slate)
    B(vx, roofBaseY + ridgeH + 0.45, vz, vw - 1.6, 0.1, 0.14, PAL.gold)

    // Four Glowing Dormer Windows along the front roof slope
    for (const dx of [0.2, 3.2, 12.8, 15.8]) {
      const dz = frontZ - 1.25
      const dy = 7.32
      B(dx, dy, dz, 1.24, 1.12, 1.32, PAL.ivory)
      B(dx, dy + 0.04, dz + 0.68, 0.68, 0.72, 0.08, 0xffd268)
      B(dx, dy + 0.04, dz + 0.72, 0.06, 0.74, 0.05, PAL.timber)
      B(dx, dy + 0.04, dz + 0.72, 0.7, 0.06, 0.05, PAL.timber)
      // Miniature pitched slate dormer cap
      for (let k = 0; k < 4; k++) {
        B(dx, dy + 0.6 + k * 0.16, dz + 0.06, 1.48 - k * 0.32, 0.17, 1.56, PAL.slate)
      }
    }

    // Two Tall Carved Stone Chimneys
    for (const cx of [-0.2, 16.2]) {
      B(cx, 8.2, -4.6, 1.05, 3.6, 1.05, PAL.warmStone)
      B(cx, 10.05, -4.6, 1.28, 0.22, 1.28, PAL.sand)
      B(cx, 10.28, -4.6, 0.42, 0.28, 0.42, PAL.terracotta)
    }

    // --- Twin Slender Bell-Turret Spires flanking the central roof ridge ---
    for (const side of [-1, 1]) {
      const tx = vx + side * 3.45
      const tz = -1.25
      const baseY = 6.3
      const towerH = 2.65
      // Ivory limestone belfry tower body
      B(tx, baseY + towerH * 0.5, tz, 1.52, towerH, 1.52, PAL.ivory)
      for (const bandY of [baseY + 0.12, baseY + towerH - 0.14]) {
        B(tx, bandY, tz, 1.72, 0.18, 1.72, PAL.sand)
      }
      // Arched belfry louver openings & warm lantern glow inside
      archedWindow(tx, baseY + 0.82, tz + 0.78, 0.34, 1.25, false)
      // Steep Slate-Blue Needle Spire + Gleaming 12-Ray Dawnlight Golden Sun Finial!
      spireNeedle(tx, baseY + towerH, tz, 1.05, 2.55, PAL.slate)
    }
  }

  // ===========================================================================
  // 7. DISTANT DAWNLIGHT CITY HORIZON SILHOUETTE (`z = -24..-30`)
  // ===========================================================================
  {
    const hz = -26.5
    const mistIvory = isWinter ? 0xd9e6f4 : 0xefd9ba
    const mistSand = isWinter ? 0xc0d2e6 : 0xd9b892
    const mistSlate = isWinter ? 0x6f84a3 : 0x5c6685
    const mistTerra = isWinter ? 0x9aaec4 : 0xc06d54

    // Distant sunlit city curtain wall & foothills
    B(8, 2.1, hz, 64, 3.8, 1.6, mistSand)
    // Grand distant Sun Cathedral silhouette rising proudly on the northern horizon
    B(8, 5.4, hz - 1.2, 8.2, 8.2, 3.6, mistIvory)
    drum(8, 9.4, hz - 1.2, 2.4, 2.4, 2.2, mistIvory, 12)
    spireNeedle(8, 11.6, hz - 1.2, 2.8, 4.8, mistSlate)
    for (const [tx, th, r, roofC] of [
      [-12, 7.6, 1.6, mistTerra],
      [-5, 6.2, 1.2, mistSlate],
      [2.2, 9.2, 1.4, mistSlate],
      [13.8, 9.2, 1.4, mistSlate],
      [21, 6.5, 1.3, mistTerra],
      [28, 7.8, 1.6, mistSlate],
    ]) {
      B(tx, th * 0.5 + 1.0, hz - 0.8, r * 1.9, th, r * 1.9, mistIvory)
      spireNeedle(tx, th + 1.0, hz - 0.8, r * 1.25, 2.6 + (th % 2), roofC)
    }
  }

  // Finalize all batched triangulated architectural meshes (sun crests, rose window, arches, spires, fountain tiers)
  finishMesh(true)

  // ===========================================================================
  // 8. PERIMETER TREES & SCENIC FRAMING (`trees`: [x, z, h, kind, y])
  // ===========================================================================
  // Lush outer cypress & oak tree lines framing west, east, north, and far south corners
  for (let z = -15; z <= 31; z += 3.4) {
    trees.push([-17.8 - rand() * 2.5, z + (rand() - 0.5), 4.6 + rand() * 2.4, pickTreeKind(z + 1), 0])
    trees.push([-22.5 - rand() * 3.0, z + (rand() - 0.5), 5.4 + rand() * 2.8, pickTreeKind(z + 4), 0.3])
    trees.push([32.6 + rand() * 2.5, z + (rand() - 0.5), 4.6 + rand() * 2.4, pickTreeKind(z + 2), 0])
    trees.push([37.2 + rand() * 3.0, z + (rand() - 0.5), 5.4 + rand() * 2.8, pickTreeKind(z + 5), 0.3])
  }
  // North estate backdrop trees behind perimeter wall (`z = -12..-18`)
  for (let x = -18; x <= 34; x += 3.6) {
    if (x > 1 && x < 15) continue // keep distant Dawnlight cathedral horizon cleanly visible above villa!
    trees.push([x + (rand() - 0.5), -11.8 - rand() * 2.5, 5.0 + rand() * 2.6, pickTreeKind(x), 0])
    trees.push([x + 1.4, -15.8 - rand() * 2.2, 5.6 + rand() * 2.8, pickTreeKind(x + 3), 0.3])
  }
  // Far southern horizon edge framing (leaving approach & wheat fields completely clear)
  for (let x = -22; x <= 38; x += 4.2) {
    if (x > -2 && x < 18) continue
    trees.push([x + (rand() - 0.5), 32.5 + rand() * 2.0, 4.4 + rand() * 2.0, pickTreeKind(x + 7), 0])
  }
  // Sculpted ornamental garden shrubs inside manor corners
  for (const [bx, bz] of [
    [-13.5, 15.6],
    [-13.5, 4.5],
    [-13.5, -7.4],
    [18.8, -7.2],
    [28.6, 2.2],
    [28.5, 8.6],
    [16.2, 15.6],
    [28.6, 15.6],
  ]) {
    sculptedBush(bx, bz, 0.56, true)
  }

  // ===========================================================================
  // 9. REAL-TIME ANIMATION LOOP (`tick`) & CLEANUP (`dispose`)
  // ===========================================================================
  function tick(t = 0, ovVisual, hero, dt) {
    const stepDt = typeof dt === 'number' && Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : 0.016

    // Update dusk glow uniform if caller supplies night/dusk intensity
    if (ovVisual && typeof ovVisual.night === 'number') {
      duskUniform.value = ovVisual.night
    }

    // 1. Animated Wrought-Iron Double Gates (swing smoothly inward when hero is within 4.5 units of (8, 17))
    const hx = hero?.position?.x ?? hero?.x
    const hz = hero?.position?.z ?? hero?.z
    let targetOpen = 0
    if (typeof hx === 'number' && typeof hz === 'number') {
      const dist = Math.hypot(hx - 8, hz - 17)
      if (dist <= 4.5) targetOpen = 1
    }
    const ease = 1 - Math.exp(-stepDt * 4.5)
    gateState.openRatio += (targetOpen - gateState.openRatio) * ease
    if (Math.abs(targetOpen - gateState.openRatio) < 0.002) gateState.openRatio = targetOpen
    gateState.isOpen = gateState.openRatio > 0.5
    const swingAngle = gateState.openRatio * 1.42 // ~81 deg smooth inward swing
    leftPivot.rotation.y = swingAngle
    rightPivot.rotation.y = -swingAngle

    // 2. Animated Shimmering Fountain Water Jets & Expanding Basin Ripples
    for (let i = 0; i < fountainDrops.length; i++) {
      const d = fountainDrops[i]
      const u = (t * 0.95 + d.phase) % 1
      if (d.tier === 0) {
        // Upper spout arc from crown tier (y=2.36) -> mid bowl -> main basin
        const rad = 0.14 + u * 0.98
        const y = 2.38 + 0.52 * u - 2.38 * u * u
        d.mesh.position.set(fx + Math.cos(d.angle) * rad, Math.max(0.48, y), fz + Math.sin(d.angle) * rad)
      } else {
        // Lower tier waterfall cascade from tier 1 bowl (r=0.86, y=1.2) into basin
        const rad = 0.72 + u * 0.56
        const y = 1.24 + 0.24 * u - 1.02 * u * u
        d.mesh.position.set(fx + Math.cos(d.angle) * rad, Math.max(0.48, y), fz + Math.sin(d.angle) * rad)
      }
      const sc = 0.75 + 0.45 * Math.sin(u * Math.PI)
      d.mesh.scale.set(sc, sc * 1.25, sc)
    }
    for (const r of fountainRipples) {
      const u = (t * 0.52 + r.phase) % 1
      const scale = 0.65 + u * 1.45
      r.mesh.scale.set(scale, scale, 1)
    }
    fountainWater.position.y = 0.46 + Math.sin(t * 2.6) * 0.012

    // 3. Animated Swimming Koi Fish (smooth elliptical / figure-8 paths beneath pond surface)
    for (let i = 0; i < koiList.length; i++) {
      const k = koiList[i]
      const a = t * k.speed + k.phase
      let x, z, vx, vz
      if (k.figure8) {
        x = k.cx + Math.sin(a) * k.rx
        z = k.cz + Math.sin(a * 2) * k.rz * 0.55
        vx = Math.cos(a) * k.rx * k.speed
        vz = Math.cos(a * 2) * k.rz * 1.1 * k.speed
      } else {
        x = k.cx + Math.cos(a) * k.rx
        z = k.cz + Math.sin(a) * k.rz
        vx = -Math.sin(a) * k.rx * k.speed
        vz = Math.cos(a) * k.rz * k.speed
      }
      k.group.position.set(x, k.y + Math.sin(t * 2.2 + k.phase) * 0.015, z)
      k.group.rotation.y = Math.atan2(vx, vz)
      k.tailPivot.rotation.y = Math.sin(t * 9.5 + k.phase) * 0.44
    }
    pondWater.position.y = -0.26 + Math.sin(t * 1.8) * 0.008

    // 4. Gently Waving Viscount Banners
    for (let i = 0; i < animatedBanners.length; i++) {
      const b = animatedBanners[i]
      b.pivot.rotation.x = -0.05 + Math.sin(t * 2.1 + b.phase) * 0.09 + Math.sin(t * 3.7 + b.phase) * 0.03
    }

    // 5. Flickering Forge Coals & Flame Tongues
    for (let i = 0; i < forgeFlames.length; i++) {
      const f = forgeFlames[i]
      const flick = 0.65 + 0.55 * Math.abs(Math.sin(t * 8.4 + f.phase)) + 0.25 * Math.sin(t * 15.2 + f.phase * 2)
      f.mesh.scale.set(0.85 + 0.2 * Math.sin(t * 11 + f.phase), flick, 0.85)
      f.mesh.position.y = f.baseY + flick * 0.14
    }
  }

  function dispose() {
    for (const obj of customRoots) {
      if (obj && obj.parent) obj.parent.remove(obj)
    }
    customRoots.length = 0
    for (const res of disposables) {
      if (res && typeof res.dispose === 'function') res.dispose()
    }
    disposables.length = 0
  }

  return {
    floor: manorFloorHeight,
    /** Normalized lamp halos: Array<[x, y, z, size]> for light.lamp(x, y, z, size) */
    lamps,
    /** Billboard trees: Array<[x, z, h, kind, y]> for villageArt.js */
    trees,
    canopies,
    dynamicGates: {
      leftPivot,
      rightPivot,
      gatePivotL: leftPivot,
      gatePivotR: rightPivot,
      gateState,
      centerX: 8,
      centerZ: 17,
      getOpenRatio: () => gateState.openRatio,
    },
    fxAnchors: {
      fountain: { x: 8, y: 0, z: 10 },
      pond: { x: 22, y: -0.25, z: 12.5, rx: 5.5, rz: 2.6 },
      forge: { x: 26, y: 1.0, z: 5.2 },
      villaFront: { x: 8, y: 4.5, z: -2 },
      gate: { x: 8, y: 2.8, z: 17 },
    },
    tick,
    dispose,
  }
}
