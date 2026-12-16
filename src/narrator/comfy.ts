// ComfyUI：設定組合（Checkpoint、UNet、自訂工作流程）、組出工作流程、從玩家的工作流程匯入設定、
// 讀取伺服器上的模型與 LoRA 清單、把錯誤翻成看得懂的訊息、從結果裡挑出成品圖。
// 送出與等待結果在 imageProviders.ts；說明見 docs/PORTRAITS.md。
//
// 內建的兩種模式只用 ComfyUI 原生的節點，不需要安裝外掛。

import { DEFAULT_COMFY_WORKFLOW, NEGATIVE, type ImageServiceConfig } from './imageInfo'
import { proxyAwareFetch } from './localProxy'
import { mossLayoutJson, parseLayout } from './mossLayout'

export type ComfyMode = 'checkpoint' | 'unet' | 'moss' | 'custom'

export const COMFY_MODES: { id: ComfyMode; name: string; note: string }[] = [
  { id: 'checkpoint', name: 'Checkpoint', note: '一個檔案就包含模型、文字編碼器與 VAE（SD1.5、SDXL、Illustrious、Pony……）' },
  { id: 'unet', name: 'UNet（分開載入）', note: '模型、文字編碼器、VAE 分開載入（Anima、Flux、Qwen-Image……）；文字編碼器的類型依模型選' },
  { id: 'moss', name: 'MOSS-Image', note: 'MOSS-Image（UNet＋qwen 文字編碼器＋flux2 VAE）：提示詞是版面 JSON，AI 寫每個框佔畫面的百分比，程式依畫布換算座標；LoRA 只接模型' },
  { id: 'custom', name: '自訂工作流程', note: '貼上自己的工作流程（API 格式），可以用任何節點與外掛' },
]

export interface ComfyLora {
  name: string
  strength: number
  /** CLIP 權重；沒有時和 strength 相同（MOSS 模式只接模型，不看這個） */
  clip?: number
  on: boolean
  /** 觸發詞：開著的 LoRA 的觸發詞接在固定前綴後面 */
  trigger?: string
}

/** MOSS 的 Skip Layer Guidance（SkipLayerGuidanceDiTSimple） */
export interface ComfySlg {
  on: boolean
  /** single_layers（逗號分隔的層號） */
  layers: string
  start: number
  end: number
}

/** 高解析修復：latent 放大後再採樣一次 */
export interface ComfyHires {
  on: boolean
  scale: number
  method: string
  steps: number
  cfg: number
  denoise: number
}

/** 一組 ComfyUI 設定（一個主模和它的文字編碼器、VAE、LoRA、取樣參數） */
export interface ComfyPreset {
  id: string
  name: string
  mode: ComfyMode
  checkpoint: string
  unet: string
  weightDtype: string
  /** 文字編碼器（1～3 個：CLIPLoader、DualCLIPLoader、TripleCLIPLoader） */
  clips: string[]
  /** 文字編碼器的類型（TripleCLIPLoader 沒有） */
  clipType: string
  /** VAE；Checkpoint 模式空白時用 Checkpoint 內建的 */
  vae: string
  loras: ComfyLora[]
  width: number
  height: number
  steps: number
  cfg: number
  sampler: string
  scheduler: string
  /** 固定的前綴標籤（品質、畫風、LoRA 觸發詞），接在產生的提示詞前面 */
  prefix: string
  negative: string
  hires: ComfyHires
  /** 自訂工作流程（API 格式 JSON） */
  workflow: string
  /** 自訂工作流程：從哪個節點拿成品圖（空白時自動挑） */
  outputNode: string
  /** MOSS：ModelSamplingAuraFlow 的 shift（0 是不加這個節點；用 8 步蒸餾 LoRA 時通常不加） */
  shift: number
  /** MOSS：Skip Layer Guidance */
  slg: ComfySlg
}

/** MOSS 的兩套參數：一般（30 步、CFG 4、shift 5）與 8 步蒸餾 LoRA（DMD2 之類，CFG 1～1.5） */
export const MOSS_PROFILES = {
  standard: { name: '一般（30 步）', steps: 30, cfg: 4, sampler: 'euler', scheduler: 'simple', shift: 5 },
  turbo: { name: '8 步蒸餾 LoRA', steps: 12, cfg: 1.5, sampler: 'euler', scheduler: 'beta', shift: 0 },
} as const
export type MossProfile = keyof typeof MOSS_PROFILES

/** MOSS 的預設負面提示詞 */
export const MOSS_NEGATIVE = 'worst quality, low quality, bad anatomy, bad hands, extra fingers, watermark, signature, jpeg artifacts, blurry'

export function newPreset(id: string, name: string, mode: ComfyMode = 'checkpoint'): ComfyPreset {
  return {
    id, name, mode,
    checkpoint: '', unet: '', weightDtype: 'default', clips: [''], clipType: '', vae: '', loras: [],
    width: 832, height: 1216, steps: 28, cfg: 6, sampler: 'euler_ancestral', scheduler: 'normal',
    prefix: '', negative: NEGATIVE,
    hires: { on: false, scale: 1.5, method: 'bicubic', steps: 15, cfg: 6, denoise: 0.5 },
    workflow: DEFAULT_COMFY_WORKFLOW, outputNode: '',
    shift: 0, slg: { on: false, layers: '22', start: 0, end: 0.5 },
    ...(mode === 'moss' ? mossDefaults() : {}),
  }
}

/** 新的 MOSS 設定組合：照 ComfyUI 的 MOSS 範本（一般的參數），尺寸 2:3 */
function mossDefaults(): Partial<ComfyPreset> {
  const s = MOSS_PROFILES.standard
  return {
    clips: [''], clipType: 'moss_image', width: 1024, height: 1536,
    steps: s.steps, cfg: s.cfg, sampler: s.sampler, scheduler: s.scheduler, shift: s.shift,
    slg: { on: true, layers: '22', start: 0, end: 0.5 },
    prefix: 'masterpiece, best quality, very aesthetic, absurdres', negative: MOSS_NEGATIVE,
    hires: { on: false, scale: 2, method: 'bilinear', steps: 30, cfg: s.cfg, denoise: 0.65 },
  }
}

/** 套用 MOSS 的一套參數（步數、CFG、取樣器、排程器、shift） */
export function applyMossProfile(p: ComfyPreset, id: MossProfile) {
  const s = MOSS_PROFILES[id]
  Object.assign(p, { steps: s.steps, cfg: s.cfg, sampler: s.sampler, scheduler: s.scheduler, shift: s.shift })
  p.hires.steps = s.steps
  p.hires.cfg = s.cfg
}

const num = (v: unknown, min: number, max: number, fallback: number) => {
  const n = typeof v === 'string' && v.trim() ? Number(v) : typeof v === 'number' ? v : NaN
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}
const str = (v: unknown, fallback = '') => (typeof v === 'string' ? v : fallback)
/** 小數取到三位（工作流程裡常有 0.7000000000000002 這種值） */
const dec = (v: unknown, min: number, max: number, fallback: number) => Math.round(num(v, min, max, fallback) * 1000) / 1000

/** 讀取保存的設定組合：補上缺的欄位、數字限制在合理範圍 */
export function sanitizePreset(raw: Partial<ComfyPreset> & { id?: string }, fallbackId = 'p-1'): ComfyPreset {
  const d = newPreset(str(raw.id, fallbackId) || fallbackId, str(raw.name).trim() || '未命名')
  const mode = COMFY_MODES.some((m) => m.id === raw.mode) ? raw.mode! : d.mode
  const h: Partial<ComfyHires> = raw.hires ?? {}
  const clips = (Array.isArray(raw.clips) ? raw.clips : []).map((c) => str(c)).slice(0, 3)
  return {
    ...d, mode,
    checkpoint: str(raw.checkpoint), unet: str(raw.unet), weightDtype: str(raw.weightDtype, 'default') || 'default',
    clips: clips.length ? clips : [''], clipType: str(raw.clipType), vae: str(raw.vae),
    loras: (Array.isArray(raw.loras) ? raw.loras : []).filter((l) => l && typeof l.name === 'string').map((l) => ({
      name: l.name, strength: dec(l.strength, -10, 10, 1), ...(l.clip !== undefined && l.clip !== null ? { clip: dec(l.clip, -10, 10, 1) } : {}), on: l.on !== false,
      ...(str(l.trigger).trim() ? { trigger: str(l.trigger).trim().slice(0, 300) } : {}),
    })),
    width: Math.round(num(raw.width, 64, 4096, d.width)), height: Math.round(num(raw.height, 64, 4096, d.height)),
    steps: Math.round(num(raw.steps, 1, 200, d.steps)), cfg: dec(raw.cfg, 0, 30, d.cfg),
    sampler: str(raw.sampler, d.sampler) || d.sampler, scheduler: str(raw.scheduler, d.scheduler) || d.scheduler,
    prefix: str(raw.prefix), negative: str(raw.negative, d.negative),
    hires: {
      on: !!h.on, scale: dec(h.scale, 1, 4, d.hires.scale), method: str(h.method, d.hires.method) || d.hires.method,
      steps: Math.round(num(h.steps, 1, 200, d.hires.steps)), cfg: dec(h.cfg, 0, 30, d.hires.cfg), denoise: dec(h.denoise, 0, 1, d.hires.denoise),
    },
    workflow: str(raw.workflow, d.workflow), outputNode: str(raw.outputNode).trim(),
    shift: dec(raw.shift, 0, 20, 0),
    slg: {
      on: !!raw.slg?.on, layers: str(raw.slg?.layers, '22').replace(/[^\d,\s]/g, '').trim() || '22',
      start: dec(raw.slg?.start, 0, 1, 0), end: dec(raw.slg?.end, 0, 1, 0.5),
    },
  }
}

/** 舊版的 ComfyUI 設定（只有一份工作流程）：沒改過工作流程的變成 Checkpoint 模式，改過的變成自訂工作流程 */
export function presetFromLegacy(cfg: ImageServiceConfig): ComfyPreset {
  const custom = !!cfg.workflow.trim() && cfg.workflow.trim() !== DEFAULT_COMFY_WORKFLOW.trim()
  return sanitizePreset({
    id: 'p-1', name: custom ? '我的工作流程' : '預設', mode: custom ? 'custom' : 'checkpoint',
    checkpoint: cfg.model, width: cfg.width, height: cfg.height, steps: cfg.steps, cfg: cfg.scale,
    sampler: cfg.sampler, negative: cfg.negative, workflow: cfg.workflow || DEFAULT_COMFY_WORKFLOW,
  })
}

/** 這組設定缺什麼（空陣列表示可以生成） */
export function presetIssues(p: ComfyPreset): string[] {
  const out: string[] = []
  if (p.mode === 'custom') {
    if (!p.workflow.trim()) out.push('還沒有工作流程')
    return out
  }
  if (p.mode === 'checkpoint' && !p.checkpoint.trim()) out.push('還沒選 Checkpoint')
  if (p.mode === 'unet' || p.mode === 'moss') {
    if (!p.unet.trim()) out.push('還沒選 UNet 模型')
    if (!p.clips.some((c) => c.trim())) out.push('還沒選文字編碼器')
    if (p.mode === 'unet' && p.clips.filter((c) => c.trim()).length < 3 && !p.clipType.trim()) out.push('還沒選文字編碼器的類型')
    if (!p.vae.trim()) out.push('還沒選 VAE')
  }
  return out
}

// ---- 組出工作流程 ----

export interface ComfyNode {
  class_type: string
  inputs: Record<string, unknown>
  _meta?: { title: string }
}
export type ComfyWorkflow = Record<string, ComfyNode>
type Link = [string, number]

export interface ComfyVars {
  prompt: string
  seed: number
  /** 負面提示詞（沒有時用設定組合的） */
  negative?: string
  /** 尺寸（沒有時用設定組合的；場景插圖用橫的） */
  width?: number
  height?: number
  /** 以圖生圖：上傳到 ComfyUI 的底圖檔名（/upload/image 回傳的） */
  image?: string
  /** 局部重繪：上傳的遮罩檔名（白色是要重畫的地方） */
  mask?: string
  /** 以圖生圖的重繪強度（0～1） */
  denoise?: number
}

/** 固定前綴加上開著的 LoRA 的觸發詞 */
export function promptPrefix(p: ComfyPreset): string {
  const tidy = (s: string) => s.trim().replace(/^[,，\s]+|[,，\s]+$/g, '')
  return [tidy(p.prefix), ...p.loras.filter((l) => l.on && l.name.trim() && l.trigger?.trim()).map((l) => tidy(l.trigger!))].filter(Boolean).join(', ')
}

/** 送出的正面提示詞：固定前綴（含 LoRA 觸發詞）＋產生的提示詞 */
export function fullPrompt(p: ComfyPreset, prompt: string): string {
  const prefix = promptPrefix(p)
  return prefix ? `${prefix}, ${prompt}` : prompt
}

/** 依設定組合組出要送出的工作流程（自訂工作流程：把代號換成值） */
export function buildWorkflow(p: ComfyPreset, v: ComfyVars): ComfyWorkflow {
  const prompt = fullPrompt(p, v.prompt)
  const negative = v.negative ?? p.negative
  const width = v.width ?? p.width
  const height = v.height ?? p.height
  if (p.mode === 'moss') return buildMoss(p, v, negative, width, height)
  if (p.mode === 'custom') {
    if (v.image && !p.workflow.includes('%image%')) throw new Error('這組自訂工作流程沒有 %image% 代號，不能以圖生圖（在 LoadImage 節點的圖片欄位填 %image%，KSampler 的 denoise 填 %denoise%）')
    if (v.mask && !p.workflow.includes('%mask%')) throw new Error('這組自訂工作流程沒有 %mask% 代號，不能局部重繪（遮罩用 LoadImageMask 節點，圖片欄位填 %mask%）')
    const wf = fillWorkflow(p.workflow, {
      prompt, negative, width, height, seed: v.seed, steps: p.steps, scale: p.cfg,
      sampler: p.sampler, scheduler: p.scheduler, model: p.checkpoint || p.unet,
      image: v.image ?? '', mask: v.mask ?? '', denoise: v.image ? v.denoise ?? 0.6 : 1,
    }) as ComfyWorkflow
    autoBindCustomWorkflow(wf, {
      prompt, negative, seed: v.seed,
      ...(v.width !== undefined ? { width } : {}),
      ...(v.height !== undefined ? { height } : {}),
    }, p.workflow)
    return wf
  }
  const wf: ComfyWorkflow = {}
  let n = 0
  const add = (class_type: string, inputs: Record<string, unknown>, title?: string): string => {
    const id = String(++n)
    wf[id] = { class_type, inputs, ...(title ? { _meta: { title } } : {}) }
    return id
  }
  let model: Link
  let clip: Link
  let vae: Link
  if (p.mode === 'checkpoint') {
    const ck = add('CheckpointLoaderSimple', { ckpt_name: p.checkpoint })
    model = [ck, 0]
    clip = [ck, 1]
    vae = [ck, 2]
  } else {
    model = [add('UNETLoader', { unet_name: p.unet, weight_dtype: p.weightDtype || 'default' }), 0]
    const clips = p.clips.map((c) => c.trim()).filter(Boolean)
    const loader = clips.length >= 3
      ? add('TripleCLIPLoader', { clip_name1: clips[0], clip_name2: clips[1], clip_name3: clips[2] })
      : clips.length === 2
        ? add('DualCLIPLoader', { clip_name1: clips[0], clip_name2: clips[1], type: p.clipType })
        : add('CLIPLoader', { clip_name: clips[0] ?? '', type: p.clipType })
    clip = [loader, 0]
    vae = [add('VAELoader', { vae_name: p.vae }), 0]
  }
  if (p.mode === 'checkpoint' && p.vae.trim()) vae = [add('VAELoader', { vae_name: p.vae }), 0]
  for (const l of p.loras) {
    if (!l.on || !l.name.trim()) continue
    const id = add('LoraLoader', { lora_name: l.name, strength_model: l.strength, strength_clip: l.clip ?? l.strength, model, clip })
    model = [id, 0]
    clip = [id, 1]
  }
  const positive: Link = [add('CLIPTextEncode', { text: prompt, clip }, '正向'), 0]
  const neg: Link = [add('CLIPTextEncode', { text: negative, clip }, '反向'), 0]
  // 以圖生圖：底圖編碼成 latent（局部重繪再加遮罩），不然是空白的 latent
  let latent: Link
  if (v.image) {
    const img = add('LoadImage', { image: v.image }, '底圖')
    latent = [add('VAEEncode', { pixels: [img, 0], vae }), 0]
    if (v.mask) {
      const mask = add('LoadImageMask', { image: v.mask, channel: 'red' }, '遮罩')
      latent = [add('SetLatentNoiseMask', { samples: latent, mask: [mask, 0] }), 0]
    }
  } else latent = [add('EmptyLatentImage', { width, height, batch_size: 1 }), 0]
  const sampler = { seed: v.seed, sampler_name: p.sampler, scheduler: p.scheduler, model, positive, negative: neg }
  let samples = add('KSampler', { ...sampler, steps: p.steps, cfg: p.cfg, denoise: v.image ? v.denoise ?? 0.6 : 1, latent_image: latent })
  // 以圖生圖不再做高解析修復（底圖已經是成品的尺寸）
  if (p.hires.on && !v.image) {
    const up = add('LatentUpscaleBy', { upscale_method: p.hires.method, scale_by: p.hires.scale, samples: [samples, 0] })
    samples = add('KSampler', { ...sampler, steps: p.hires.steps, cfg: p.hires.cfg, denoise: p.hires.denoise, latent_image: [up, 0] }, '高解析修復')
  }
  const image = add('VAEDecode', { samples: [samples, 0], vae })
  add('SaveImage', { filename_prefix: 'elondia', images: [image, 0] })
  return wf
}

/**
 * MOSS-Image：UNETLoader → LoraLoaderModelOnly ×N →（ModelSamplingAuraFlow）→（SkipLayerGuidanceDiTSimple）→ KSampler；
 * CLIPLoader（moss_image）、EmptyFlux2LatentImage、VAELoader。正面提示詞是版面 JSON：
 * 把相對版面（v.prompt）依這一遍的畫布換算，高解析修復的第二遍用放大後的畫布再編碼一次。
 * 負面提示詞：設定組合的（或這次指定的）接上版面裡這張圖專屬的
 */
function buildMoss(p: ComfyPreset, v: ComfyVars, negative: string, width: number, height: number): ComfyWorkflow {
  const wf: ComfyWorkflow = {}
  let n = 0
  const add = (class_type: string, inputs: Record<string, unknown>, title?: string): string => {
    const id = String(++n)
    wf[id] = { class_type, inputs, ...(title ? { _meta: { title } } : {}) }
    return id
  }
  const layout = parseLayout(v.prompt)
  const prefix = promptPrefix(p)
  let model: Link = [add('UNETLoader', { unet_name: p.unet, weight_dtype: p.weightDtype || 'default' }), 0]
  const clip: Link = [add('CLIPLoader', { clip_name: p.clips.find((c) => c.trim()) ?? '', type: p.clipType.trim() || 'moss_image' }), 0]
  const vae: Link = [add('VAELoader', { vae_name: p.vae }), 0]
  for (const l of p.loras) {
    if (!l.on || !l.name.trim()) continue
    model = [add('LoraLoaderModelOnly', { lora_name: l.name, strength_model: l.strength, model }), 0]
  }
  if (p.shift > 0) model = [add('ModelSamplingAuraFlow', { shift: p.shift, model }), 0]
  if (p.slg.on) model = [add('SkipLayerGuidanceDiTSimple', { double_layers: '', single_layers: p.slg.layers, start_percent: p.slg.start, end_percent: p.slg.end, model }, 'SLG'), 0]
  const encode = (w: number, h: number, title: string): Link => [add('CLIPTextEncode', { text: mossLayoutJson(layout, w, h, prefix), clip }, title), 0]
  const positive = encode(width, height, '正向（版面 JSON）')
  const neg: Link = [add('CLIPTextEncode', { text: [negative, layout.negative].map((x) => x?.trim().replace(/[,，\s]+$/, '')).filter(Boolean).join(', '), clip }, '反向'), 0]
  let latent: Link
  if (v.image) {
    const img = add('LoadImage', { image: v.image }, '底圖')
    latent = [add('VAEEncode', { pixels: [img, 0], vae }), 0]
    if (v.mask) {
      const mask = add('LoadImageMask', { image: v.mask, channel: 'red' }, '遮罩')
      latent = [add('SetLatentNoiseMask', { samples: latent, mask: [mask, 0] }), 0]
    }
  } else latent = [add('EmptyFlux2LatentImage', { width, height, batch_size: 1 }), 0]
  const sampler = { seed: v.seed, sampler_name: p.sampler, scheduler: p.scheduler, model, negative: neg }
  let samples = add('KSampler', { ...sampler, positive, steps: p.steps, cfg: p.cfg, denoise: v.image ? v.denoise ?? 0.6 : 1, latent_image: latent })
  if (p.hires.on && !v.image) {
    // 第二遍的畫布放大了：版面的座標照新的畫布重算（latent 是 16 的倍數）
    const w2 = Math.round((width * p.hires.scale) / 16) * 16
    const h2 = Math.round((height * p.hires.scale) / 16) * 16
    const up = add('LatentUpscaleBy', { upscale_method: p.hires.method, scale_by: p.hires.scale, samples: [samples, 0] })
    samples = add('KSampler', { ...sampler, positive: encode(w2, h2, '正向（第二遍的版面）'), steps: p.hires.steps, cfg: p.hires.cfg, denoise: p.hires.denoise, latent_image: [up, 0] }, '高解析修復')
  }
  const image = add('VAEDecode', { samples: [samples, 0], vae })
  add('SaveImage', { filename_prefix: 'elondia', images: [image, 0] })
  return wf
}

/**
 * 把工作流程裡的代號換成值：整個字串就是代號時換成原本的型別（數字就是數字），
 * 字串裡夾著代號時做文字取代。代號：%prompt% %negative% %width% %height% %seed% %steps% %scale% %sampler% %scheduler% %model%
 */
export function fillWorkflow(workflow: string, vars: Record<string, string | number>): Record<string, unknown> {
  let parsed: unknown
  try {
    parsed = JSON.parse(workflow)
  } catch {
    throw new Error('ComfyUI 的工作流程不是正確的 JSON')
  }
  const lowerVars = Object.fromEntries(Object.entries(vars).map(([k, val]) => [k.toLowerCase(), val]))
  const walk = (v: unknown): unknown => {
    if (typeof v === 'string') {
      const whole = /^%\s*(\w+)\s*%$/.exec(v)
      if (whole) {
        const lk = whole[1]!.toLowerCase()
        if (lk in lowerVars) return lowerVars[lk]
      }
      return v.replace(/%\s*(\w+)\s*%/g, (m, k: string) => {
        const lk = k.toLowerCase()
        return lk in lowerVars ? String(lowerVars[lk]) : m
      })
    }
    if (Array.isArray(v)) return v.map(walk)
    if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
    return v
  }
  const out = walk(parsed)
  if (!out || typeof out !== 'object' || Array.isArray(out)) throw new Error('ComfyUI 的工作流程要是 API 格式的 JSON 物件')
  if (Array.isArray((out as { nodes?: unknown }).nodes)) throw new Error('這是 ComfyUI 一般格式的工作流程：請用選單的「Export (API)」匯出 API 格式')
  return out as Record<string, unknown>
}

interface AutoBindVars {
  prompt: string
  negative: string
  seed: number
  width?: number
  height?: number
}

interface PromptTargetCandidate {
  nodeId: string
  keys: string[]
  score: number
}

const isNodeLink = (v: unknown): v is [string, number] =>
  Array.isArray(v) && v.length === 2 && typeof v[0] === 'string' && typeof v[1] === 'number'

const POS_TITLE_RE = /正面|正向|positive|pos\b|主提示|prompt/i
const NEG_TITLE_RE = /负面|負面|反向|negative|neg\b/i
const AUX_PREFIX_TITLE_RE = /触发词|觸發詞|trigger|质量|品質|quality|前缀|前綴|prefix/i
const OC_REPLACE_TITLE_RE = /替换\s*oc|替換\s*oc|oc\s*替换|oc\s*替換|replace\s*oc/i
const SAMPLER_CLASS_RE = /^(KSampler|KSamplerAdvanced|SamplerCustom|SamplerCustomAdvanced|KSampler \(Efficient\)|KSampler Adv\. \(Efficient\)|KSampler \/\/Inspire|KSamplerProgress)$/

/**
 * 自訂工作流程自動綁定：
 * 當玩家直接貼上或匯入 ComfyUI「Export (API)」JSON 而未手動改寫 %prompt% / %negative% / %seed% 代號時，
 * 自動順著取樣器與條件編碼鏈路找到對應的提示詞輸入節點、負面提示詞、隨機種子與畫布尺寸填入，
 * 並自動繞過整合包常見的「強制替換範例 OC」開關與網頁互動選圖暫停節點（AaaliceImagePicker）。
 * 若玩家已在工作流程中手寫了對應的 %prompt% / %negative% / %seed% 代號，則完全保留手寫設定不覆蓋。
 */
export function autoBindCustomWorkflow(wf: ComfyWorkflow, vars: AutoBindVars, rawTemplate = ''): void {
  const nodes = Object.entries(wf).filter(([, n]) => n && typeof n === 'object' && typeof n.class_type === 'string' && n.inputs && typeof n.inputs === 'object')
  if (!nodes.length) return

  const PROMPT_PLACEHOLDER_RE = /%\s*prompt\s*%/i
  const NEGATIVE_PLACEHOLDER_RE = /%\s*negative\s*%/i
  const SEED_PLACEHOLDER_RE = /%\s*seed\s*%/i
  const WIDTH_PLACEHOLDER_RE = /%\s*width\s*%/i
  const HEIGHT_PLACEHOLDER_RE = /%\s*height\s*%/i

  // 解析原始範本，記錄玩家已手寫 %prompt% / %negative% 的節點，絕對禁止後續自動綁定把正面節點覆寫成負面提示詞（或空字串）！
  const explicitPromptNodes = new Set<string>()
  const explicitNegativeNodes = new Set<string>()
  if (rawTemplate) {
    try {
      const rawObj = JSON.parse(rawTemplate) as Record<string, { inputs?: Record<string, unknown> }>
      if (rawObj && typeof rawObj === 'object' && !Array.isArray(rawObj)) {
        for (const [id, n] of Object.entries(rawObj)) {
          const inp = n?.inputs
          if (!inp || typeof inp !== 'object') continue
          for (const val of Object.values(inp)) {
            if (typeof val !== 'string') continue
            if (PROMPT_PLACEHOLDER_RE.test(val)) explicitPromptNodes.add(id)
            if (NEGATIVE_PLACEHOLDER_RE.test(val)) explicitNegativeNodes.add(id)
          }
        }
      }
    } catch {
      // ignore invalid rawTemplate
    }
  }

  // ImpactWildcardProcessor / Encode：若玩家只手寫了 wildcard_text: "%prompt%" 而 populated_text 仍空白，同步填入避免 fixed 模式讀空
  for (const [id, n] of nodes) {
    if (explicitPromptNodes.has(id) && /Wildcard/i.test(n.class_type)) {
      if (typeof n.inputs.wildcard_text === 'string' && n.inputs.wildcard_text && typeof n.inputs.populated_text === 'string' && !n.inputs.populated_text.trim()) {
        n.inputs.populated_text = n.inputs.wildcard_text
      }
    }
  }

  // 1. 無頭 API 呼叫保護：避免網頁互動選圖節點（如 AaaliceImagePicker）在背景卡死佇列 300 秒或超時取消
  for (const [, n] of nodes) {
    if (n.class_type === 'AaaliceImagePicker') {
      if (typeof n.inputs.timeout === 'number' && n.inputs.timeout > 1) n.inputs.timeout = 1
      if (n.inputs.timeout_action === 'cancel') n.inputs.timeout_action = 'submit_all'
    }
  }

  const findPromptCandidates = (start: unknown, role: 'positive' | 'negative'): PromptTargetCandidate[] => {
    const visited = new Set<string>()
    const found: PromptTargetCandidate[] = []

    const scoreTitle = (title: string, classType: string, keyBias = 0): number => {
      let s = keyBias
      if (AUX_PREFIX_TITLE_RE.test(title) || /TriggerWord/i.test(classType)) s -= 80
      if (OC_REPLACE_TITLE_RE.test(title) || /^oc$/i.test(title.trim())) s -= 100
      if (role === 'positive') {
        if (NEG_TITLE_RE.test(title) || /negative/i.test(classType)) s -= 120
        else if (POS_TITLE_RE.test(title) || /positive/i.test(classType)) s += 90
      } else {
        if (NEG_TITLE_RE.test(title) || /negative/i.test(classType)) s += 100
        else if (/正面|正向|positive/i.test(title) || /positive/i.test(classType)) s -= 120
      }
      if (/PrimitiveString|String|Text|Prompt/i.test(classType) && !/CLIPTextEncode/i.test(classType)) s += 15
      return s
    }

    const trace = (ref: unknown, branchBias = 0, depth = 0) => {
      if (depth > 40 || !isNodeLink(ref)) return
      const id = ref[0]
      const visitKey = `${id}:${role}`
      if (visited.has(visitKey)) return
      visited.add(visitKey)
      const node = wf[id]
      if (!node || !node.inputs) return
      const c = node.class_type
      const title = node._meta?.title ?? ''
      const inp = node.inputs

      // ConditioningZeroOut 是把上游（往往正是正面 CLIPTextEncode）條件清零作為空負面：絕對不可繼續往上游追成負面提示詞！
      if (c === 'ConditioningZeroOut') return

      // 開關節點：若正向鏈路遇到整合包的「是否替換OC」開關，自動切到 false 保留遊戲角色描述
      if (c === 'ComfySwitchNode') {
        if (role === 'positive' && OC_REPLACE_TITLE_RE.test(title) && inp.switch === true && inp.on_false !== undefined) {
          inp.switch = false
        }
        const active = inp.switch ? inp.on_true : inp.on_false
        trace(active ?? inp.on_true ?? inp.on_false, branchBias, depth + 1)
        return
      }
      if (c === 'Any Switch (rgthree)') {
        for (const k of Object.keys(inp).sort()) {
          if (/^any_\d+$/.test(k) && isNodeLink(inp[k])) {
            trace(inp[k], branchBias, depth + 1)
            return
          }
        }
      }

      // 字串拼接節點（例如 string_a 接 LoRA 觸發詞、string_b 接主體提示詞）：兩邊都探測，靠評分挑出主體提示詞槽位
      if (/Concatenate|JoinStrings|StringFunction|Text Concatenate/i.test(c)) {
        const linkKeys = Object.keys(inp).filter((k) => isNodeLink(inp[k]))
        linkKeys.forEach((k, idx) => {
          // 常見整合包習慣 string_a 放前置觸發詞、string_b 放主提示詞，給後者微幅平手優先權
          trace(inp[k], branchBias + (idx > 0 ? 5 : 0), depth + 1)
        })
        return
      }

      // 一體化載入器（如 Efficient Loader / pipeLoader）：本身同時帶 positive 與 negative 字串欄位
      if (typeof inp.positive === 'string' && typeof inp.negative === 'string') {
        found.push({ nodeId: id, keys: [role], score: scoreTitle(title, c, branchBias + 40) })
        return
      }

      // CLIPTextEncodeSDXL / CLIPTextEncodeFlux 等多欄位編碼器
      if (c === 'CLIPTextEncodeSDXL' || c === 'CLIPTextEncodeSDXLRefiner') {
        const strKeys = ['text_g', 'text_l', 'text'].filter((k) => typeof inp[k] === 'string')
        const linkKeys = ['text_g', 'text_l', 'text'].filter((k) => isNodeLink(inp[k]))
        for (const k of linkKeys) trace(inp[k], branchBias, depth + 1)
        if (strKeys.length && !linkKeys.length) found.push({ nodeId: id, keys: strKeys, score: scoreTitle(title, c, branchBias + 30) })
        return
      }
      if (c === 'CLIPTextEncodeFlux') {
        const strKeys = ['t5xxl', 'clip_l', 'text'].filter((k) => typeof inp[k] === 'string')
        const linkKeys = ['t5xxl', 'clip_l', 'text'].filter((k) => isNodeLink(inp[k]))
        for (const k of linkKeys) trace(inp[k], branchBias, depth + 1)
        if (strKeys.length && !linkKeys.length) found.push({ nodeId: id, keys: strKeys, score: scoreTitle(title, c, branchBias + 30) })
        return
      }

      // Impact Pack 通配符節點：同時帶 wildcard_text 與 populated_text（fixed 模式下只讀 populated_text），兩個字串欄位一併更新
      if (/Wildcard/i.test(c) && (typeof inp.wildcard_text === 'string' || typeof inp.populated_text === 'string')) {
        const wKeys = ['wildcard_text', 'populated_text'].filter((k) => typeof inp[k] === 'string')
        found.push({ nodeId: id, keys: wKeys, score: scoreTitle(title, c, branchBias + 35) })
        return
      }

      // 一般編碼節點或外部提示詞／多行文字節點：若文字或條件輸入端接了上游節點就繼續往上追，否則寫入自身的字串欄位
      const KNOWN_UPSTREAM_KEYS = [
        'text', 'prompt', 'string', 'value', 'wildcard_text', 'populated_text',
        'conditioning', 'conditioning_to', 'conditioning_from', 'conditioning_1', 'conditioning_2',
        'source', 'any', 'input_text', 'text_in', role, `text_${role}`,
      ]
      const textLinkKeys = KNOWN_UPSTREAM_KEYS.filter((k) => isNodeLink(inp[k]))
      if (textLinkKeys.length) {
        for (const k of textLinkKeys) trace(inp[k], branchBias, depth + 1)
        return
      }

      if (/TriggerWord/i.test(c)) return
      const candidateEditKeys = [role, `text_${role}`, 'text', 'value', 'prompt', 'string'] as const
      const editableKeys = candidateEditKeys.filter((k, i, arr) => arr.indexOf(k) === i && typeof inp[k] === 'string')
      if (editableKeys.length) {
        found.push({ nodeId: id, keys: [editableKeys[0]!], score: scoreTitle(title, c, branchBias + 20) })
        return
      }

      // 未知的第三方中間轉發／修飾節點（本身沒有提示詞字串欄位）：追蹤除模型／CLIP／VAE／Latent／圖片以外的所有上游連線
      const NON_TEXT_LINK_KEY = /^(model|clip|vae|latent|latent_image|image|images|pixels|samples|mask|sigmas|sampler|noise)$/i
      for (const [k, v] of Object.entries(inp)) {
        if (!NON_TEXT_LINK_KEY.test(k) && isNodeLink(v)) trace(v, branchBias, depth + 1)
      }
    }

    trace(start, 0, 0)
    return found.sort((a, b) => b.score - a.score)
  }

  // 收集所有取樣器的 positive / negative 入口（支援 KSampler 與 SamplerCustomAdvanced + CFGGuider/BasicGuider）
  const positiveStarts: unknown[] = []
  const negativeStarts: unknown[] = []
  for (const [, n] of nodes) {
    if (!SAMPLER_CLASS_RE.test(n.class_type) && !/Sampler|FaceDetailer/i.test(n.class_type)) continue
    if (isNodeLink(n.inputs.positive)) positiveStarts.push(n.inputs.positive)
    if (isNodeLink(n.inputs.negative)) negativeStarts.push(n.inputs.negative)
    if (isNodeLink(n.inputs.guider)) {
      const guider = wf[n.inputs.guider[0]]
      if (guider?.inputs) {
        if (isNodeLink(guider.inputs.positive)) positiveStarts.push(guider.inputs.positive)
        else if (isNodeLink(guider.inputs.conditioning)) positiveStarts.push(guider.inputs.conditioning)
        if (isNodeLink(guider.inputs.negative)) negativeStarts.push(guider.inputs.negative)
      }
    }
  }

  const positiveBoundNodes = new Set<string>(explicitPromptNodes)
  const negativeBoundNodes = new Set<string>(explicitNegativeNodes)

  const applyRoleText = (role: 'positive' | 'negative', starts: unknown[], value: string, forbiddenNodes: ReadonlySet<string>) => {
    const candidates: PromptTargetCandidate[] = []
    for (const st of starts) candidates.push(...findPromptCandidates(st, role))
    const allowed = candidates.filter((c) => !forbiddenNodes.has(c.nodeId))
    if (allowed.length) {
      allowed.sort((a, b) => b.score - a.score)
      const best = allowed[0]!
      // 明確被判定為對立角色（負分）時不強行覆寫
      if (best.score < 0) return
      // 若工作流程有多個平行的正向編碼節點（例如主取樣＋獨立編碼的高清修復，分數相同且非負分），一併更新同分最佳節點
      const topScore = best.score
      const applied = new Set<string>()
      for (const c of allowed) {
        if (c.nodeId !== best.nodeId && (c.score < topScore || c.score < 20)) continue
        if (applied.has(c.nodeId)) continue
        applied.add(c.nodeId)
        const target = wf[c.nodeId]
        if (!target) continue
        for (const k of c.keys) target.inputs[k] = value
        if (role === 'positive') positiveBoundNodes.add(c.nodeId)
        else negativeBoundNodes.add(c.nodeId)
      }
      return
    }
    // 兜底：沒有標準取樣器連線時，依節點標題與 CLIPTextEncode 匹配
    // 注意：負面提示詞兜底必須明確命中負面標題／negative 欄位，絕不可把單一正面 CLIPTextEncode 或 API 單提示詞節點誤覆寫成負面提示詞（或空字串）！
    if (role === 'negative' && !value.trim()) return
    const fallback = nodes
      .map(([id, n]) => {
        if (forbiddenNodes.has(id)) return null
        const title = n._meta?.title ?? ''
        const key = ([role, `text_${role}`, 'text', 'value', 'prompt', 'string'] as const).find((k) => typeof n.inputs[k] === 'string')
        if (!key) return null
        const isClip = /^CLIPTextEncode/.test(n.class_type)
        const explicitRoleKey = key === role || key === `text_${role}`
        if (role === 'negative') {
          const titleMatch = NEG_TITLE_RE.test(title)
          if (!titleMatch && !explicitRoleKey) return null
          if (!titleMatch && POS_TITLE_RE.test(title)) return null
          const score = (titleMatch ? 100 : 0) + (explicitRoleKey ? 60 : 0) + (isClip ? 20 : 0)
          return score > 0 ? { id, key, score } : null
        }
        const titleMatch = POS_TITLE_RE.test(title) && !NEG_TITLE_RE.test(title) && !AUX_PREFIX_TITLE_RE.test(title) && !OC_REPLACE_TITLE_RE.test(title)
        if (!isClip && !titleMatch && !explicitRoleKey) return null
        const score = (titleMatch ? 100 : 0) + (explicitRoleKey ? 60 : 0) + (isClip ? 30 : 0) - (NEG_TITLE_RE.test(title) ? 200 : 0)
        return score > 0 ? { id, key, score } : null
      })
      .filter((x): x is { id: string; key: 'positive' | 'negative' | 'text_positive' | 'text_negative' | 'text' | 'value' | 'prompt' | 'string'; score: number } => !!x)
      .sort((a, b) => b.score - a.score)
    if (fallback[0]) {
      wf[fallback[0].id]!.inputs[fallback[0].key] = value
      if (role === 'positive') positiveBoundNodes.add(fallback[0].id)
      else negativeBoundNodes.add(fallback[0].id)
    }
  }

  if (!PROMPT_PLACEHOLDER_RE.test(rawTemplate)) {
    applyRoleText('positive', positiveStarts, vars.prompt, negativeBoundNodes)
  } else {
    // 玩家已手寫 %prompt%：仍然標記正面鏈路上的編碼節點，避免後續負面自動綁定誤覆寫正面節點
    for (const st of positiveStarts) {
      for (const c of findPromptCandidates(st, 'positive')) {
        if (c.score >= 0) positiveBoundNodes.add(c.nodeId)
      }
    }
  }
  if (!NEGATIVE_PLACEHOLDER_RE.test(rawTemplate) && vars.negative !== undefined) {
    applyRoleText('negative', negativeStarts, vars.negative, positiveBoundNodes)
  }

  // 隨機種子：未寫 %seed% 時自動替換取樣器與 RandomNoise 的固定 seed
  if (!SEED_PLACEHOLDER_RE.test(rawTemplate)) {
    for (const [, n] of nodes) {
      if (typeof n.inputs.seed === 'number') n.inputs.seed = vars.seed
      if (typeof n.inputs.noise_seed === 'number') n.inputs.noise_seed = vars.seed
    }
  }

  // 尺寸：明確傳入 width / height（例如場景橫圖）且未手寫 %width% / %height% 時，同步更新空白 Latent 或 ResolutionPreset
  if (!WIDTH_PLACEHOLDER_RE.test(rawTemplate) && !HEIGHT_PLACEHOLDER_RE.test(rawTemplate) && vars.width && vars.height) {
    for (const [, n] of nodes) {
      if (!/^Empty.*Latent/i.test(n.class_type)) continue
      if (typeof n.inputs.width === 'number') n.inputs.width = vars.width
      else if (isNodeLink(n.inputs.width)) {
        const up = wf[n.inputs.width[0]]
        if (up && typeof up.inputs.resolution_json === 'string') {
          up.inputs.resolution_json = JSON.stringify({ width: vars.width, height: vars.height })
        }
      }
      if (typeof n.inputs.height === 'number') n.inputs.height = vars.height
    }
  }
}

// ---- 從玩家的工作流程匯入 ----

/** 內建模式看得懂的節點 */
const KNOWN = new Set([
  'CheckpointLoaderSimple', 'UNETLoader', 'CLIPLoader', 'DualCLIPLoader', 'TripleCLIPLoader', 'VAELoader',
  'LoraLoader', 'LoraLoaderModelOnly', 'CLIPTextEncode', 'EmptyLatentImage', 'EmptySD3LatentImage',
  'KSampler', 'LatentUpscaleBy', 'LatentUpscale', 'VAEDecode', 'VAEDecodeTiled',
  // MOSS 模式
  'EmptyFlux2LatentImage', 'ModelSamplingAuraFlow', 'SkipLayerGuidanceDiTSimple',
])
/** 省略了也不影響畫面的節點：存圖、預覽、提示詞與文字工具、註解、開關與透傳輔助 */
const HARMLESS = /prompt|string|text|primitive|note|preview|save|show|display|notify|vram|groupmanager|triggerword|resolutionpreset|passthrough|reroute/i
const isUnetLoader = (c: string) => c === 'UNETLoader' || /unet\s*loader/i.test(c)
const isCheckpointLoader = (c: string) => c === 'CheckpointLoaderSimple' || /checkpoint\s*loader/i.test(c)
const isVaeDecode = (c: string) => c === 'VAEDecode' || c === 'VAEDecodeTiled'

export interface ImportedPreset {
  preset: Omit<ComfyPreset, 'id' | 'name'>
  /** 建議的名稱（主模的檔名） */
  name: string
  /** 內建模式沒辦法重現的節點（例如臉部修復、模型專用的節點） */
  skipped: string[]
  /** 其他提醒（例如清單裡找不到的 LoRA） */
  notes: string[]
}

const fileBase = (name: string) => name.split(/[\\/]/).pop()!.replace(/\.(safetensors|ckpt|pt|pth|bin|gguf|sft)$/i, '')

/** LoRA 名稱對到伺服器的檔名（LoraManager 等外掛只寫名稱，沒有副檔名與子資料夾） */
export function resolveLora(name: string, available: string[]): string | undefined {
  if (available.includes(name)) return name
  const base = fileBase(name)
  const hits = available.filter((a) => fileBase(a) === base)
  return hits[0]
}

/**
 * 讀出玩家工作流程（API 格式）裡的主模、文字編碼器、VAE、LoRA、取樣與高解析修復的設定。
 * loraNames：伺服器的 LoRA 清單（有讀過時用來補齊檔名）
 */
export function presetFromWorkflow(text: string, loraNames: string[] = []): ImportedPreset {
  const raw = fillWorkflow(text, {}) as Record<string, ComfyNode>
  const nodes = Object.fromEntries(Object.entries(raw).filter(([, n]) => n && typeof n === 'object' && typeof n.class_type === 'string'))
  const node = (v: unknown): [string, ComfyNode] | undefined => {
    if (!Array.isArray(v) || v.length !== 2) return undefined
    const id = String(v[0])
    return nodes[id] ? [id, nodes[id]!] : undefined
  }
  const used = new Set<string>()
  const skipped = new Set<string>()
  const notes: string[] = []

  const readBool = (v: unknown): boolean | undefined => {
    if (typeof v === 'boolean') return v
    const up = node(v)
    if (!up) return undefined
    used.add(up[0])
    return typeof up[1].inputs.value === 'boolean' ? up[1].inputs.value : undefined
  }

  /** 穿透開關（ComfySwitchNode / Any Switch）與透傳節點（ModelPassThrough / Reroute / ImpactIfNone）找到實際上游節點 */
  const unwrap = (v: unknown, preferredKeys: string[] = []): [string, ComfyNode] | undefined => {
    let cur = node(v)
    for (let guard = 0; cur && guard < 25; guard++) {
      const [id, n] = cur
      const c = n.class_type
      if (c === 'ComfySwitchNode') {
        used.add(id)
        const sw = readBool(n.inputs.switch)
        const nextLink = sw === true
          ? (n.inputs.on_true ?? n.inputs.on_false)
          : (n.inputs.on_false ?? n.inputs.on_true)
        cur = node(nextLink)
        continue
      }
      if (c === 'Any Switch (rgthree)') {
        used.add(id)
        const nextLink = ['any_01', 'any_02', 'any_03', 'any_04', 'any_05'].map((k) => n.inputs[k]).find((x) => !!node(x))
          ?? Object.values(n.inputs).find((x) => !!node(x))
        cur = node(nextLink)
        continue
      }
      if (c === 'ImpactIfNone' || /passthrough|reroute/i.test(c)) {
        used.add(id)
        const nextLink = preferredKeys.map((k) => n.inputs[k]).find((x) => !!node(x))
          ?? Object.values(n.inputs).find((x) => !!node(x))
        cur = node(nextLink)
        continue
      }
      return cur
    }
    return cur
  }

  const readNum = (v: unknown, min: number, max: number, fallback: number, dim?: 'width' | 'height'): number => {
    if (typeof v === 'number' || (typeof v === 'string' && v.trim())) return num(v, min, max, fallback)
    const up = unwrap(v)
    if (!up) return fallback
    used.add(up[0])
    const inp = up[1].inputs
    if (dim && typeof inp.resolution_json === 'string') {
      try {
        const parsed = JSON.parse(inp.resolution_json) as Record<string, unknown>
        if (parsed && parsed[dim] !== undefined) return num(parsed[dim], min, max, fallback)
      } catch {
        // ignore invalid resolution_json
      }
    }
    if (dim && inp[dim] !== undefined) return num(inp[dim], min, max, fallback)
    if (inp.value !== undefined) return num(inp.value, min, max, fallback)
    return fallback
  }

  type RawLoraEntry = { name?: string; lora?: string; strength?: unknown; model_strength?: unknown; clipStrength?: unknown; clip_strength?: unknown; active?: boolean; on?: boolean }
  const extractLoraList = (inputs: Record<string, unknown>): RawLoraEntry[] | null => {
    if (Array.isArray(inputs.loras)) return inputs.loras as RawLoraEntry[]
    const wrapped = (inputs.loras as { __value__?: unknown } | undefined)?.__value__
    if (Array.isArray(wrapped)) return wrapped as RawLoraEntry[]
    return null
  }

  // 取樣：第一次（從空白 latent 開始）與高解析修復（從放大的 latent 開始），同時支援 KSampler / KSamplerAdvanced / SamplerCustom / SamplerCustomAdvanced
  const isSupportedSampler = (c: string) => /^(KSampler|KSamplerAdvanced|SamplerCustom|SamplerCustomAdvanced)$/.test(c)
  const samplers = Object.entries(nodes).filter(([, n]) => isSupportedSampler(n.class_type))
  if (!samplers.length) throw new Error('工作流程裡沒有 KSampler，看不出取樣設定（目前只看得懂一般的 KSampler）')
  const fromEmpty = ([, n]: [string, ComfyNode]) => /^Empty.*Latent/.test(unwrap(n.inputs.latent_image, ['latent', 'samples'])?.[1].class_type ?? '')
  const [firstId, first] = samplers.find(fromEmpty) ?? samplers[0]!
  used.add(firstId)
  const guiderNode = first.class_type === 'SamplerCustomAdvanced' ? unwrap(first.inputs.guider) : undefined
  const sigmasNode = (first.class_type === 'SamplerCustomAdvanced' || first.class_type === 'SamplerCustom') ? unwrap(first.inputs.sigmas) : undefined
  const samplerSelectNode = (first.class_type === 'SamplerCustomAdvanced' || first.class_type === 'SamplerCustom') ? unwrap(first.inputs.sampler) : undefined
  if (guiderNode) used.add(guiderNode[0])
  if (sigmasNode) used.add(sigmasNode[0])
  if (samplerSelectNode) used.add(samplerSelectNode[0])
  if (first.class_type !== 'KSampler') skipped.add(first.class_type)

  let hires: ComfyHires | undefined
  let finalId = firstId
  const latentNode = unwrap(first.inputs.latent_image, ['latent', 'samples'])
  const p = newPreset('', '')
  if (latentNode) {
    used.add(latentNode[0])
    p.width = readNum(latentNode[1].inputs.width, 64, 4096, p.width, 'width')
    p.height = readNum(latentNode[1].inputs.height, 64, 4096, p.height, 'height')
  }
  for (const [id, n] of samplers) {
    const up = unwrap(n.inputs.latent_image, ['latent', 'samples'])
    if (!up || !/^LatentUpscale/.test(up[1].class_type) || unwrap(up[1].inputs.samples, ['samples', 'latent'])?.[0] !== firstId) continue
    const scale = up[1].class_type === 'LatentUpscaleBy' ? num(up[1].inputs.scale_by, 1, 4, 1.5) : num(Number(up[1].inputs.width) / p.width, 1, 4, 1.5)
    hires = {
      on: true, scale, method: str(up[1].inputs.upscale_method, 'bicubic'),
      steps: Math.round(num(n.inputs.steps, 1, 200, 15)), cfg: num(n.inputs.cfg, 0, 30, 6), denoise: num(n.inputs.denoise, 0, 1, 0.5),
    }
    used.add(id)
    used.add(up[0])
    finalId = id
    break
  }
  for (const [id] of samplers) if (!used.has(id)) skipped.add('KSampler（多的取樣步驟）')

  // 模型：從取樣器（或 Guider / BasicScheduler）往回找，經過開關／透傳與 LoRA 直到主模
  const loras: ComfyLora[] = []
  let mode: ComfyMode | undefined
  /** 只有 MOSS 模式重現得了的節點（不是 MOSS 時列進略過的節點） */
  const moss = new Set<string>()
  let cur = unwrap(first.inputs.model ?? guiderNode?.[1].inputs.model ?? sigmasNode?.[1].inputs.model, ['model'])
  for (let guard = 0; cur && guard < 50; guard++) {
    const [id, n] = cur
    used.add(id)
    const c = n.class_type
    if (isCheckpointLoader(c)) {
      mode = 'checkpoint'
      p.checkpoint = str(n.inputs.ckpt_name)
      if (c !== 'CheckpointLoaderSimple') skipped.add(c)
      break
    }
    if (isUnetLoader(c)) {
      mode = 'unet'
      p.unet = str(n.inputs.unet_name)
      p.weightDtype = str(n.inputs.weight_dtype, 'default') || 'default'
      break
    }
    const multiLoras = extractLoraList(n.inputs)
    if (c === 'LoraLoader' || c === 'LoraLoaderModelOnly') {
      const s = num(n.inputs.strength_model, -10, 10, 1)
      const cs = c === 'LoraLoader' ? num(n.inputs.strength_clip, -10, 10, s) : 0
      loras.unshift({ name: str(n.inputs.lora_name), strength: s, ...(cs !== s ? { clip: cs } : {}), on: true })
    } else if (multiLoras) {
      // LoraManager 等外掛：一個節點放好幾個 LoRA（支援新版直接陣列與舊版 __value__ 包裝）
      loras.unshift(...multiLoras.filter((l) => l && (l.name || l.lora) && l.active !== false && l.on !== false).map((l) => {
        const s = num(l.strength ?? l.model_strength, -10, 10, 1)
        const cs = num(l.clipStrength ?? l.clip_strength, -10, 10, s)
        return { name: (l.name ?? l.lora)!, strength: s, ...(cs !== s ? { clip: cs } : {}), on: true }
      }))
    } else if (c === 'ModelSamplingAuraFlow') {
      p.shift = num(n.inputs.shift, 0, 20, 5)
      moss.add(id)
    } else if (c === 'SkipLayerGuidanceDiTSimple') {
      p.slg = { on: true, layers: str(n.inputs.single_layers, '22') || '22', start: num(n.inputs.start_percent, 0, 1, 0), end: num(n.inputs.end_percent, 0, 1, 0.5) }
      moss.add(id)
    } else {
      // 不認得、但會把模型往下傳的節點：內建模式重現不了
      skipped.add(c)
    }
    cur = unwrap(n.inputs.model, ['model'])
  }
  if (!mode) throw new Error('找不到工作流程的主模（Checkpoint 或 UNet 的載入節點）')

  // 文字編碼器：從正面提示詞的編碼節點往回找（穿過 FluxGuidance、ConditioningConcat 等條件修飾節點）
  const posInput = first.inputs.positive ?? guiderNode?.[1].inputs.positive ?? guiderNode?.[1].inputs.conditioning
  let pos = unwrap(posInput, ['conditioning', 'positive'])
  for (let guard = 0; pos && !pos[1].inputs.clip && guard < 20; guard++) {
    used.add(pos[0])
    if (pos[1].class_type !== 'CLIPTextEncode') skipped.add(pos[1].class_type)
    const nextCond = pos[1].inputs.conditioning ?? pos[1].inputs.conditioning_to ?? pos[1].inputs.conditioning_1 ?? pos[1].inputs.positive
    pos = unwrap(nextCond, ['conditioning', 'positive'])
  }
  if (pos) {
    used.add(pos[0])
    if (pos[1].class_type !== 'CLIPTextEncode') skipped.add(pos[1].class_type)
    let c = unwrap(pos[1].inputs.clip, ['clip'])
    for (let guard = 0; c && guard < 50; guard++) {
      const [id, n] = c
      used.add(id)
      if (n.class_type === 'CLIPLoader') {
        p.clips = [str(n.inputs.clip_name)]
        p.clipType = str(n.inputs.type)
        break
      }
      if (n.class_type === 'DualCLIPLoader') {
        p.clips = [str(n.inputs.clip_name1), str(n.inputs.clip_name2)]
        p.clipType = str(n.inputs.type)
        break
      }
      if (n.class_type === 'TripleCLIPLoader') {
        p.clips = [str(n.inputs.clip_name1), str(n.inputs.clip_name2), str(n.inputs.clip_name3)]
        break
      }
      if (isCheckpointLoader(n.class_type)) break
      const isLora = n.class_type === 'LoraLoader' || extractLoraList(n.inputs) !== null
      if (!isLora && !HARMLESS.test(n.class_type)) skipped.add(n.class_type)
      c = unwrap(n.inputs.clip, ['clip'])
    }
    if (mode === 'unet' && !p.clips.some(Boolean)) notes.push('找不到文字編碼器的載入節點，請自己選')
  }

  // 負面提示詞：編碼節點的文字（可能經過開關或接在提示詞外掛的節點上）
  const negInput = first.inputs.negative ?? guiderNode?.[1].inputs.negative
  const neg = unwrap(negInput, ['conditioning', 'negative'])
  if (neg) {
    used.add(neg[0])
    const t = neg[1].inputs.text
    if (typeof t === 'string') p.negative = t
    else {
      const src = unwrap(t)?.[1]
      const value = src && ['text', 'negative', 'positive', 'prompt', 'string', 'value', 'string_a'].map((k) => src.inputs[k]).find((x) => typeof x === 'string' && x.trim())
      if (typeof value === 'string') p.negative = value
    }
  }

  // VAE：解碼最後一次取樣的那個節點（支援 VAEDecode 與 VAEDecodeTiled）
  const decodes = Object.entries(nodes).filter(([, n]) => isVaeDecode(n.class_type))
  const decode = decodes.find(([, n]) => unwrap(n.inputs.samples, ['samples', 'latent'])?.[0] === finalId) ?? decodes[0]
  if (decode) {
    used.add(decode[0])
    const v = unwrap(decode[1].inputs.vae, ['vae'])
    if (v && v[1].class_type === 'VAELoader') {
      used.add(v[0])
      p.vae = str(v[1].inputs.vae_name)
    }
  }
  if (mode === 'unet' && !p.vae) notes.push('找不到 VAE 的載入節點，請自己選')

  // MOSS-Image：文字編碼器的類型是 moss_image，或用 Flux 2 的空白 latent
  if (mode === 'unet' && (p.clipType === 'moss_image' || latentNode?.[1].class_type === 'EmptyFlux2LatentImage')) {
    mode = 'moss'
    if (!p.clipType) p.clipType = 'moss_image'
    // MOSS 的 LoRA 只接模型：沒有 CLIP 權重
    for (const l of loras) delete l.clip
    notes.push('MOSS 的正面提示詞由遊戲依版面組出來：工作流程裡原本的提示詞不會用到')
  } else if (moss.size) {
    for (const id of moss) skipped.add(nodes[id]!.class_type)
    p.shift = 0
    p.slg = { ...p.slg, on: false }
  }
  if (latentNode?.[1].class_type === 'EmptyFlux2LatentImage' && mode !== 'moss') skipped.add('EmptyFlux2LatentImage')
  p.steps = Math.round(readNum(first.inputs.steps ?? sigmasNode?.[1].inputs.steps, 1, 200, p.steps))
  p.cfg = readNum(first.inputs.cfg ?? guiderNode?.[1].inputs.cfg, 0, 30, p.cfg)
  p.sampler = str(first.inputs.sampler_name ?? samplerSelectNode?.[1].inputs.sampler_name, p.sampler) || p.sampler
  p.scheduler = str(first.inputs.scheduler ?? sigmasNode?.[1].inputs.scheduler, p.scheduler) || p.scheduler
  if (hires) p.hires = hires

  // LoRA 對到伺服器的檔名
  p.loras = loras.map((l) => {
    if (!loraNames.length) return /\.\w+$/.test(l.name) ? l : { ...l, name: `${l.name}.safetensors` }
    const hit = resolveLora(l.name, loraNames)
    if (!hit) notes.push(`伺服器的 LoRA 清單裡找不到「${l.name}」`)
    return { ...l, name: hit ?? l.name }
  })
  if (!loraNames.length && loras.some((l) => !/\.\w+$/.test(l.name))) notes.push('有些 LoRA 只有名稱，先補上 .safetensors；讀取 ComfyUI 清單後再匯入可以對到正確的檔名')

  // 其他節點：會影響畫面、但內建模式重現不了的（忽略純開關／條件分支輔助節點）
  const SWITCH_HELPER = /^(ComfySwitchNode|Any Switch \(rgthree\)|ImpactIfNone|ConditioningZeroOut)$/
  for (const [id, n] of Object.entries(nodes)) {
    if (used.has(id) || KNOWN.has(n.class_type) || HARMLESS.test(n.class_type) || SWITCH_HELPER.test(n.class_type)) continue
    skipped.add(n.class_type)
  }
  p.mode = mode
  p.workflow = text
  const { id: _id, name: _name, ...preset } = p
  return { preset, name: fileBase(mode === 'checkpoint' ? p.checkpoint : p.unet) || '匯入的設定', skipped: [...skipped], notes }
}

// ---- 伺服器的清單 ----

/** 從 ComfyUI 讀到的選項（/object_info） */
export interface ComfyOptions {
  checkpoints: string[]
  unets: string[]
  weightDtypes: string[]
  clips: string[]
  clipTypes: string[]
  dualClipTypes: string[]
  vaes: string[]
  loras: string[]
  samplers: string[]
  schedulers: string[]
  upscaleMethods: string[]
}

type NodeInfo = { input?: { required?: Record<string, unknown[]>; optional?: Record<string, unknown[]> } }

/** 下拉選項：舊格式 [[...選項]]，新格式 ["COMBO", { options: [...] }] */
export function comboOptions(info: NodeInfo | undefined, key: string): string[] {
  const spec = info?.input?.required?.[key] ?? info?.input?.optional?.[key]
  if (!spec) return []
  if (Array.isArray(spec[0])) return (spec[0] as unknown[]).map(String)
  const opts = (spec[1] as { options?: unknown[] } | undefined)?.options
  return Array.isArray(opts) ? opts.map(String) : []
}

export interface ComfyServer {
  base: string
  headers: Record<string, string>
  /** 不含 Content-Type 的認證標頭（供 GET 與 multipart/form-data 使用，避免觸發多餘的 CORS OPTIONS 預檢） */
  authHeaders?: Record<string, string>
}

export function comfyServer(cfg: Pick<ImageServiceConfig, 'baseURL' | 'apiKey'>): ComfyServer {
  const authHeaders: Record<string, string> = cfg.apiKey ? { Authorization: `Bearer ${cfg.apiKey.trim()}` } : {}
  return {
    base: (cfg.baseURL.trim() || 'http://127.0.0.1:8188').replace(/\/+$/, ''),
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    authHeaders,
  }
}

/**
 * 當設定組合仍是未選模型的空白狀態或預設佔位檔名（model.safetensors）時，依 ComfyUI 伺服器實際安裝的模型自動補齊：
 * - 伺服器有 Checkpoint 時自動選第一個 Checkpoint；
 * - 伺服器沒有 Checkpoint 但裝了 UNet（如 Anima、Flux、Qwen-Image、MOSS）時，自動切換為 UNet／MOSS 並配對文字編碼器、VAE 與取樣參數。
 * 玩家已自行選過有效設定時絕不覆寫。
 */
export function autoFillEmptyPreset(p: ComfyPreset, opts: ComfyOptions): boolean {
  const isPlaceholderCkpt = p.mode === 'checkpoint'
    && (!p.checkpoint.trim() || (p.checkpoint === 'model.safetensors' && !opts.checkpoints.includes('model.safetensors')))
  const isEmptyUnet = (p.mode === 'unet' || p.mode === 'moss') && !p.unet.trim()
  if (!isPlaceholderCkpt && !isEmptyUnet) return false

  if (isPlaceholderCkpt && opts.checkpoints.length > 0) {
    p.checkpoint = opts.checkpoints[0]!
    return true
  }

  if (opts.unets.length > 0 && ((isPlaceholderCkpt && opts.checkpoints.length === 0) || isEmptyUnet)) {
    const unet = opts.unets[0]!
    const isMoss = /moss/i.test(unet) && opts.clipTypes.includes('moss_image')
    p.mode = isMoss ? 'moss' : 'unet'
    p.unet = unet
    if (!p.clips.some((c) => c.trim()) && opts.clips.length > 0) {
      p.clips = [opts.clips[0]!]
    }
    if (!p.clipType.trim()) {
      if (isMoss) p.clipType = 'moss_image'
      else if (/anima/i.test(unet) && opts.clipTypes.includes('stable_diffusion')) p.clipType = 'stable_diffusion'
      else if (/flux2/i.test(unet) && opts.clipTypes.includes('flux2')) p.clipType = 'flux2'
      else if (/flux/i.test(unet) && opts.clipTypes.includes('flux')) p.clipType = 'flux'
      else if (/qwen/i.test(unet) && opts.clipTypes.includes('qwen_image')) p.clipType = 'qwen_image'
      else p.clipType = opts.clipTypes.includes('stable_diffusion') ? 'stable_diffusion' : (opts.clipTypes[0] ?? 'stable_diffusion')
    }
    if (!p.vae.trim() && opts.vaes.length > 0) {
      p.vae = opts.vaes.find((v) => v !== 'pixel_space') ?? opts.vaes[0]!
    }
    if (/anima/i.test(unet)) {
      if (opts.samplers.includes('er_sde')) p.sampler = 'er_sde'
      if (opts.schedulers.includes('simple')) p.scheduler = 'simple'
      if (p.steps === 28 && p.cfg === 6) {
        if (/turbo/i.test(unet)) {
          p.steps = 12
          p.cfg = 1.5
        } else {
          p.cfg = 5
        }
      }
    }
    return true
  }
  return false
}

/** 把圖片上傳到 ComfyUI 的 input 資料夾（以圖生圖的底圖、遮罩）；回傳 LoadImage 用的檔名 */
export async function uploadComfyImage(server: ComfyServer, blob: Blob, name: string, signal?: AbortSignal): Promise<string> {
  const form = new FormData()
  form.append('image', blob, name)
  form.append('overwrite', 'true')
  form.append('type', 'input')
  // 上傳是 multipart：不要帶 JSON 的 Content-Type
  const headers = server.authHeaders ?? Object.fromEntries(Object.entries(server.headers).filter(([k]) => k.toLowerCase() !== 'content-type'))
  let res: Response
  try {
    res = await proxyAwareFetch(`${server.base}/upload/image`, { method: 'POST', headers, body: form, signal })
  } catch (e) {
    if (signal?.aborted) throw e
    throw unreachable(server.base)
  }
  if (!res.ok) throw new Error(`ComfyUI 上傳圖片失敗（${res.status}）`)
  const out = (await res.json()) as { name?: string; subfolder?: string }
  if (!out.name) throw new Error('ComfyUI 上傳圖片後沒有回傳檔名')
  return out.subfolder ? `${out.subfolder}/${out.name}` : out.name
}

const unreachable = (base: string) => new Error(`連不到 ComfyUI（${base}）：確認 ComfyUI 有開、網址正確（網頁版直連時啟動需加 --enable-cors-header）`)

/** 讀一個節點的定義；伺服器沒有這個節點時是 undefined */
export async function nodeInfo(server: ComfyServer, cls: string, signal?: AbortSignal): Promise<NodeInfo | undefined> {
  let res: Response
  const headers = server.authHeaders ?? Object.fromEntries(Object.entries(server.headers).filter(([k]) => k.toLowerCase() !== 'content-type'))
  try {
    res = await proxyAwareFetch(`${server.base}/object_info/${encodeURIComponent(cls)}`, { headers, signal })
  } catch (e) {
    if (signal?.aborted) throw e
    throw unreachable(server.base)
  }
  if (!res.ok) return undefined
  return ((await res.json()) as Record<string, NodeInfo>)[cls]
}

export async function fetchComfyOptions(server: ComfyServer, signal?: AbortSignal): Promise<ComfyOptions> {
  const names = ['CheckpointLoaderSimple', 'UNETLoader', 'CLIPLoader', 'DualCLIPLoader', 'VAELoader', 'LoraLoader', 'KSampler', 'LatentUpscaleBy'] as const
  const infos = await Promise.all(names.map((n) => nodeInfo(server, n, signal)))
  const i = Object.fromEntries(names.map((n, k) => [n, infos[k]])) as Record<(typeof names)[number], NodeInfo | undefined>
  return {
    checkpoints: comboOptions(i.CheckpointLoaderSimple, 'ckpt_name'),
    unets: comboOptions(i.UNETLoader, 'unet_name'),
    weightDtypes: comboOptions(i.UNETLoader, 'weight_dtype'),
    clips: comboOptions(i.CLIPLoader, 'clip_name'),
    clipTypes: comboOptions(i.CLIPLoader, 'type'),
    dualClipTypes: comboOptions(i.DualCLIPLoader, 'type'),
    vaes: comboOptions(i.VAELoader, 'vae_name'),
    loras: comboOptions(i.LoraLoader, 'lora_name'),
    samplers: comboOptions(i.KSampler, 'sampler_name'),
    schedulers: comboOptions(i.KSampler, 'scheduler'),
    upscaleMethods: comboOptions(i.LatentUpscaleBy, 'upscale_method'),
  }
}

/**
 * 送出前檢查：工作流程用到的節點伺服器都有嗎；strict 時也檢查下拉選項的值（內建模式用；
 * 自訂工作流程的外掛節點有些接受清單外的值，只檢查節點，值交給 ComfyUI 回報）
 */
export async function checkWorkflow(server: ComfyServer, wf: Record<string, unknown>, strict: boolean, signal?: AbortSignal): Promise<string[]> {
  const nodes = Object.entries(wf as ComfyWorkflow).filter(([, n]) => n && typeof n.class_type === 'string')
  const classes = [...new Set(nodes.map(([, n]) => n.class_type))]
  const infos = new Map(await Promise.all(classes.map(async (c) => [c, await nodeInfo(server, c, signal)] as const)))
  const missing = classes.filter((c) => !infos.get(c))
  const out: string[] = []
  if (missing.length) out.push(`ComfyUI 沒有這些節點：${missing.join('、')}（可能是外掛沒裝，可以用 ComfyUI-Manager 安裝）`)
  if (!strict) return out
  for (const [, n] of nodes) {
    const info = infos.get(n.class_type)
    if (!info) continue
    for (const [key, value] of Object.entries(n.inputs)) {
      if (typeof value !== 'string') continue
      // 剛上傳的底圖與遮罩：伺服器的清單可能還沒更新
      if (key === 'image' && (n.class_type === 'LoadImage' || n.class_type === 'LoadImageMask')) continue
      const options = comboOptions(info, key)
      if (options.length && !options.includes(value)) out.push(`${INPUT_NAMES[key] ?? key}：伺服器上沒有「${value || '（空白）'}」`)
    }
  }
  return [...new Set(out)]
}

const INPUT_NAMES: Record<string, string> = {
  ckpt_name: 'Checkpoint', unet_name: 'UNet 模型', weight_dtype: '權重精度', clip_name: '文字編碼器', clip_name1: '文字編碼器 1',
  clip_name2: '文字編碼器 2', clip_name3: '文字編碼器 3', type: '文字編碼器的類型', vae_name: 'VAE', lora_name: 'LoRA',
  sampler_name: '取樣器', scheduler: '排程器', upscale_method: '放大方式',
}

// ---- 錯誤訊息與結果 ----

interface PromptError {
  error?: { type?: string; message?: string; details?: string }
  node_errors?: Record<string, { class_type?: string; errors?: { type?: string; message?: string; details?: string; extra_info?: { input_name?: string; received_value?: unknown } }[] }>
}

/** /prompt 回應 400 時的內容翻成看得懂的訊息 */
export function promptErrorText(body: unknown): string {
  const b = (body ?? {}) as PromptError
  const lines: string[] = []
  const missing = /node (.+?) does not exist/i.exec(b.error?.message ?? '')
  if (missing) lines.push(`ComfyUI 沒有「${missing[1]}」節點（可能是外掛沒裝，可以用 ComfyUI-Manager 安裝）`)
  for (const [id, ne] of Object.entries(b.node_errors ?? {})) {
    for (const e of ne.errors ?? []) {
      const input = e.extra_info?.input_name
      const label = `${ne.class_type ?? '節點'}（#${id}）`
      if (e.type === 'value_not_in_list') {
        lines.push(`${label}的${INPUT_NAMES[input ?? ''] ?? input ?? '設定'}：伺服器上沒有「${String(e.extra_info?.received_value ?? '')}」`)
      } else {
        lines.push(`${label}${input ? `的 ${input}` : ''}：${e.message ?? '設定有誤'}${e.details ? `（${e.details}）` : ''}`)
      }
    }
  }
  if (!lines.length) lines.push(b.error?.message ? `ComfyUI 拒絕這個工作流程：${b.error.message}${b.error.details ? `（${b.error.details}）` : ''}` : 'ComfyUI 拒絕這個工作流程')
  return lines.join('；')
}

export interface ComfyImageRef {
  filename: string
  subfolder?: string
  type?: string
}

export interface ComfyHistoryEntry {
  outputs?: Record<string, { images?: ComfyImageRef[] }>
  status?: { status_str?: string; completed?: boolean; messages?: [string, Record<string, unknown>][] }
}

/** 執行時出錯的訊息 */
export function executionErrorText(entry: ComfyHistoryEntry): string {
  const m = entry.status?.messages?.find(([k]) => k === 'execution_error')?.[1]
  if (m) {
    return `ComfyUI 執行到「${String(m.node_type ?? '?')}」（#${String(m.node_id ?? '?')}）時出錯：${String(m.exception_message ?? '').trim().slice(0, 300)}`
  }
  const intr = entry.status?.messages?.find(([k]) => k === 'execution_interrupted')?.[1]
  if (intr) {
    const nodeLabel = intr.node_type ? `在「${String(intr.node_type)}」（#${String(intr.node_id ?? '?')}）` : ''
    return `ComfyUI 工作流程${nodeLabel}被中斷（若自訂工作流程含有需手動點擊確認／選圖的互動節點，請將它關閉或改用內建模式）`
  }
  return 'ComfyUI 執行工作流程時出錯（看 ComfyUI 的主控台）'
}

/**
 * 從結果挑出成品圖：指定的節點 → 存檔的輸出（SaveImage 一類）中最後一個節點 → 最後一個有圖的節點。
 * 只拿第一個會拿到「第一次採樣」或「修復前」的預覽圖
 */
export function pickOutputImage(outputs: ComfyHistoryEntry['outputs'], outputNode = ''): ComfyImageRef | undefined {
  const entries = Object.entries(outputs ?? {}).filter(([, o]) => o.images?.length)
  if (outputNode && outputs?.[outputNode]?.images?.length) return outputs[outputNode]!.images![0]
  const saved = entries.filter(([, o]) => o.images!.some((i) => (i.type ?? 'output') === 'output'))
  const pick = (saved.length ? saved : entries).at(-1)
  return pick ? (pick[1].images!.find((i) => (i.type ?? 'output') === 'output') ?? pick[1].images![0]) : undefined
}
