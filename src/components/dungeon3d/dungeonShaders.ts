// 《八方旅人》HD-2D 後處理管線（HalfFloat 線性 HDR 移軸景深 Tilt-Shift + 燭火暖光泛光 UnrealBloom + ACES Filmic 色調映射）
// 以及玫瑰花窗體積光束（Volumetric God-Ray）與三層 GPU 像素粒子系統（燭火火星／聖殿浮塵／牆根螢光孢子）。

import * as THREE from 'three'
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js'
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js'
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js'
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js'
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js'
import type { DungeonBiomePalette } from '@/engine/dungeonMeta'

const HD2DTiltShiftVignetteShader = {
  uniforms: {
    tDiffuse: { value: null },
    uResolution: { value: new THREE.Vector2(1280, 720) },
    uFocusY: { value: 0.46 },
    uFocusRange: { value: 0.29 },
    uBlurStrength: { value: 1.25 },
    uVignette: { value: 0.22 },
    uInDarkness: { value: 0.0 },
    uShadowTint: { value: new THREE.Color('#0c1424') },
    uHighlightTint: { value: new THREE.Color('#ffebd0') },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec2 uResolution;
    uniform float uFocusY;
    uniform float uFocusRange;
    uniform float uBlurStrength;
    uniform float uVignette;
    uniform float uInDarkness;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    varying vec2 vUv;

    void main() {
      vec2 texel = 1.0 / max(uResolution, vec2(1.0));
      float heroMask = (1.0 - smoothstep(0.36, 0.54, vUv.x)) * (1.0 - smoothstep(0.55, 0.82, vUv.y));
      float distY = max(0.0, abs(vUv.y - uFocusY) - uFocusRange);
      float blurAmt = clamp(distY * 2.4, 0.0, 1.0) * uBlurStrength * (1.0 - heroMask * 0.92);

      vec4 base = texture2D(tDiffuse, vUv);
      vec3 col = base.rgb;

      if (blurAmt > 0.015) {
        vec2 r1 = texel * blurAmt * 1.4;
        vec2 r2 = texel * blurAmt * 2.8;
        vec3 acc = col * 0.28;
        acc += texture2D(tDiffuse, vUv + vec2(r1.x, 0.0)).rgb * 0.12;
        acc += texture2D(tDiffuse, vUv - vec2(r1.x, 0.0)).rgb * 0.12;
        acc += texture2D(tDiffuse, vUv + vec2(0.0, r1.y)).rgb * 0.12;
        acc += texture2D(tDiffuse, vUv - vec2(0.0, r1.y)).rgb * 0.12;
        acc += texture2D(tDiffuse, vUv + vec2(r2.x, r2.y)).rgb * 0.06;
        acc += texture2D(tDiffuse, vUv + vec2(-r2.x, r2.y)).rgb * 0.06;
        acc += texture2D(tDiffuse, vUv + vec2(r2.x, -r2.y)).rgb * 0.06;
        acc += texture2D(tDiffuse, vUv + vec2(-r2.x, -r2.y)).rgb * 0.06;
        col = acc;
      }

      // 線性 HDR 提亮與高對比度 S 曲線：暗部磚縫沉穩分明、中亮部路面與石柱清晰通透，高光不截斷
      col = max(col, vec3(0.0));
      col = pow(col, vec3(0.88)) * 1.24;
      col = max(vec3(0.0), (col - 0.14) * 1.22 + 0.14);

      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      float shadowW = 1.0 - smoothstep(0.0, 0.26, lum);
      float highW = smoothstep(0.55, 2.2, lum);
      col = mix(col, mix(uShadowTint * 0.45, col, 0.78), shadowW * 0.24);
      col *= mix(vec3(1.0), uHighlightTint, highW * 0.18);

      // 輕盈電影暗角：即使無火把（uInDarkness=1）亦保證畫面中央與腳下路面完全清晰可見（最低邊緣保留 0.56 亮度）
      vec2 centered = vUv - vec2(0.5, 0.48);
      float rad = length(centered * vec2(1.08, 0.94));
      float vig = smoothstep(0.95 - uInDarkness * 0.16, 0.30, rad);
      float vigFactor = mix(1.0 - uVignette - uInDarkness * 0.18, 1.0, vig);
      col *= clamp(vigFactor, 0.56, 1.0);

      gl_FragColor = vec4(col, base.a);
    }
  `,
}

export interface DungeonPostPipeline {
  composer: EffectComposer
  bloomPass: UnrealBloomPass
  tiltPass: ShaderPass
  setSize: (w: number, h: number, dpr: number) => void
  setDarkness: (darkRatio: number) => void
  render: () => void
  dispose: () => void
}

export function createDungeonPostPipeline(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  width: number,
  height: number,
): DungeonPostPipeline {
  const safeW = Math.max(2, Math.floor(width))
  const safeH = Math.max(2, Math.floor(height))
  const rt = new THREE.WebGLRenderTarget(safeW, safeH, {
    type: THREE.HalfFloatType,
    samples: 0,
  })
  const composer = new EffectComposer(renderer, rt)
  const renderPass = new RenderPass(scene, camera)
  composer.addPass(renderPass)

  const bloomPass = new UnrealBloomPass(new THREE.Vector2(safeW, safeH), 0.46, 0.62, 0.74)
  composer.addPass(bloomPass)

  const tiltPass = new ShaderPass(HD2DTiltShiftVignetteShader)
  tiltPass.uniforms.uResolution!.value.set(safeW, safeH)
  composer.addPass(tiltPass)

  const outputPass = new OutputPass()
  composer.addPass(outputPass)

  return {
    composer,
    bloomPass,
    tiltPass,
    setSize(w: number, h: number, dpr: number) {
      if (w <= 0 || h <= 0) return
      const sw = Math.max(2, Math.floor(w))
      const sh = Math.max(2, Math.floor(h))
      composer.setPixelRatio(dpr)
      composer.setSize(sw, sh)
      bloomPass.resolution.set(sw, sh)
      tiltPass.uniforms.uResolution!.value.set(sw * dpr, sh * dpr)
    },
    setDarkness(darkRatio: number) {
      tiltPass.uniforms.uInDarkness!.value = THREE.MathUtils.clamp(darkRatio, 0, 1)
    },
    render() {
      composer.render()
    },
    dispose() {
      bloomPass.dispose()
      outputPass.dispose()
      composer.renderTarget1?.dispose()
      composer.renderTarget2?.dispose()
      rt.dispose()
      composer.dispose()
    },
  }
}

/** 玫瑰花窗與入口天光體積光束材質（Fresnel 邊緣柔化 + 距離衰減 + 微塵流光） */
export function createGodRayMaterial(colorHex: string, opacity = 0.24): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uOpacity: { value: opacity },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uOpacity;
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;

      void main() {
        vec3 viewDir = normalize(vViewPos);
        float fresnel = pow(abs(dot(vNormalView, viewDir)), 1.65);
        float along = smoothstep(0.0, 0.16, vUv.y) * pow(1.0 - vUv.y, 1.35);
        float shimmer = 0.88 + 0.12 * sin(vUv.x * 18.0 + uTime * 1.3 + vUv.y * 9.0);
        float alpha = fresnel * along * shimmer * uOpacity;
        gl_FragColor = vec4(uColor, alpha);
      }
    `,
  })
}

/** 三層 GPU HD-2D 像素粒子系統（火星 + 光束浮塵 + 地面青色螢光孢子） */
export class DungeonParticleSystem {
  readonly group = new THREE.Group()
  private materials: THREE.ShaderMaterial[] = []
  private geometries: THREE.BufferGeometry[] = []

  constructor(
    palette: DungeonBiomePalette,
    bounds: { minX: number; maxX: number; minZ: number; maxZ: number },
    sconces: readonly { wx: number; wy: number; wz: number }[],
  ) {
    this.buildLayer({
      count: Math.min(420, Math.max(120, sconces.length * 10)),
      colorHex: palette.emberColor,
      size: 6.5,
      mode: 0,
      opacity: 0.92,
      spawn: (i) => {
        if (sconces.length > 0) {
          const s = sconces[i % sconces.length]!
          return [
            s.wx + (Math.random() - 0.5) * 0.45,
            s.wy + Math.random() * 1.35,
            s.wz + (Math.random() - 0.5) * 0.45,
          ]
        }
        return [
          THREE.MathUtils.lerp(bounds.minX, bounds.maxX, Math.random()),
          1.2 + Math.random() * 2.2,
          THREE.MathUtils.lerp(bounds.minZ, bounds.maxZ, Math.random()),
        ]
      },
    })

    this.buildLayer({
      count: 520,
      colorHex: palette.dustColor,
      size: 5.2,
      mode: 1,
      opacity: 0.56,
      spawn: () => [
        THREE.MathUtils.lerp(bounds.minX, bounds.maxX, Math.random()),
        0.5 + Math.random() * 3.8,
        THREE.MathUtils.lerp(bounds.minZ, bounds.maxZ, Math.random()),
      ],
    })

    this.buildLayer({
      count: 380,
      colorHex: palette.sporeColor,
      size: 7.2,
      mode: 2,
      opacity: 0.84,
      spawn: () => [
        THREE.MathUtils.lerp(bounds.minX, bounds.maxX, Math.random()),
        0.06 + Math.random() * 0.72,
        THREE.MathUtils.lerp(bounds.minZ, bounds.maxZ, Math.random()),
      ],
    })
  }

  private buildLayer(opts: {
    count: number
    colorHex: string
    size: number
    mode: number
    opacity: number
    spawn: (index: number) => [number, number, number]
  }) {
    const positions = new Float32Array(opts.count * 3)
    const seeds = new Float32Array(opts.count * 3)
    for (let i = 0; i < opts.count; i++) {
      const [x, y, z] = opts.spawn(i)
      positions[i * 3] = x
      positions[i * 3 + 1] = y
      positions[i * 3 + 2] = z
      seeds[i * 3] = Math.random() * Math.PI * 2
      seeds[i * 3 + 1] = 0.55 + Math.random() * 0.9
      seeds[i * 3 + 2] = Math.random()
    }

    const geo = new THREE.BufferGeometry()
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3))
    geo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 3))

    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uColor: { value: new THREE.Color(opts.colorHex) },
        uSize: { value: opts.size },
        uMode: { value: opts.mode },
        uOpacity: { value: opts.opacity },
        uDpr: { value: Math.min(window.devicePixelRatio || 1, 1.75) },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aSeed;
        uniform float uTime;
        uniform float uSize;
        uniform float uMode;
        uniform float uDpr;
        varying float vAlpha;

        void main() {
          vec3 p = position;
          float phase = aSeed.x;
          float speed = aSeed.y;

          if (uMode < 0.5) {
            float life = fract(uTime * 0.34 * speed + aSeed.z);
            p.y += life * 1.45;
            p.x += sin(uTime * 2.8 * speed + phase) * 0.14 * life;
            p.z += cos(uTime * 2.3 * speed + phase) * 0.14 * life;
            vAlpha = sin(life * 3.14159265) * (0.7 + 0.3 * sin(uTime * 14.0 + phase));
          } else if (uMode < 1.5) {
            p.x += sin(uTime * 0.42 * speed + phase) * 0.42;
            p.y += cos(uTime * 0.31 * speed + phase * 1.3) * 0.28;
            p.z += sin(uTime * 0.37 * speed + phase * 0.7) * 0.42;
            vAlpha = 0.45 + 0.55 * (0.5 + 0.5 * sin(uTime * 1.6 * speed + phase));
          } else {
            p.x += sin(uTime * 0.55 * speed + phase) * 0.26;
            p.y += abs(sin(uTime * 0.48 * speed + phase)) * 0.22;
            p.z += cos(uTime * 0.52 * speed + phase) * 0.26;
            vAlpha = pow(0.5 + 0.5 * sin(uTime * 2.1 * speed + phase), 1.6);
          }

          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float dist = max(1.2, -mv.z);
          gl_PointSize = clamp((uSize * uDpr * 6.5) / dist, 1.5, 11.0);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying float vAlpha;

        void main() {
          vec2 q = floor(gl_PointCoord * 5.0) / 5.0 - vec2(0.4);
          float manhattan = abs(q.x) + abs(q.y);
          if (manhattan > 0.55) discard;
          float core = manhattan < 0.22 ? 1.35 : 0.85;
          gl_FragColor = vec4(uColor * core, vAlpha * uOpacity);
        }
      `,
    })

    const pts = new THREE.Points(geo, mat)
    pts.frustumCulled = false
    this.group.add(pts)
    this.geometries.push(geo)
    this.materials.push(mat)
  }

  update(elapsedSec: number, dpr: number) {
    for (const m of this.materials) {
      m.uniforms.uTime!.value = elapsedSec
      m.uniforms.uDpr!.value = dpr
    }
  }

  dispose() {
    for (const g of this.geometries) g.dispose()
    for (const m of this.materials) m.dispose()
    this.geometries.length = 0
    this.materials.length = 0
    this.group.clear()
  }
}
