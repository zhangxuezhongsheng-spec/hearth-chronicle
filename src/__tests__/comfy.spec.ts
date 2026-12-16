import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import {
  autoFillEmptyPreset, buildWorkflow, comboOptions, executionErrorText, newPreset, pickOutputImage, presetFromLegacy, presetFromWorkflow, promptErrorText, resolveLora,
  type ComfyPreset, type ComfyWorkflow,
} from '@/narrator/comfy'
import { cleanPreprocessed, DEFAULT_COMFY_WORKFLOW, IMAGE_SERVICES, type ImageServiceConfig } from '@/narrator/imageInfo'
import { generateImage } from '@/narrator/imageProviders'
import { extractSceneJson, parseScenePlan } from '@/narrator/sceneInfo'
import { useImageSettings } from '@/stores/image'
import anima from './fixtures/comfy-anima.json'
import illu from './fixtures/comfy-illu.json'

const ANIMA = JSON.stringify(anima)
const ILLU = JSON.stringify(illu)

/** 伺服器上的 LoRA（有子資料夾，名稱和 LoraManager 寫的不完全一樣） */
const LORAS = [
  'anima/anima-highres-aesthetic-boost.safetensors', 'anima/anima-base-1-masterpiece-v51.safetensors', 'anima/anima-turbo-lora-v0.2.safetensors',
  'anima/anima-base-1-light-concepts-v31.safetensors', 'style/Artistic_anime_update_64d32a.safetensors', 'anima/anima-base-1-photo-background-v4.safetensors',
  'style/Cyaniji v1.safetensors', 'gpt-image-2_anima-base1_v1-1.safetensors',
  'add-detail-xl.safetensors', 'detailed hand focus style illustriousXL v1.safetensors', 'eye_focus_illus.safetensors',
]

const cfg = (patch: Partial<ImageServiceConfig> = {}): ImageServiceConfig =>
  ({ apiKey: '', ...IMAGE_SERVICES.find((s) => s.id === 'comfyui')!.defaults, ...patch })

describe('importing a workflow into a preset', () => {
  it('reads an Anima UNet workflow with LoraManager nodes and hires fix', () => {
    const r = presetFromWorkflow(ANIMA, LORAS)
    expect(r.name).toBe('anima_aestheticV11')
    expect(r.preset).toMatchObject({
      mode: 'unet', unet: 'anima_aestheticV11.safetensors', weightDtype: 'default',
      clips: ['qwen_3_06b_base.safetensors'], clipType: 'stable_diffusion', vae: 'qwen_image_vae.safetensors',
      width: 464, height: 768, steps: 30, cfg: 5, sampler: 'er_sde', scheduler: 'simple',
    })
    expect(r.preset.hires).toMatchObject({ on: true, scale: 2, method: 'bicubic', steps: 12, cfg: 7 })
    expect(r.preset.hires.denoise).toBeCloseTo(0.7)
    // 依套用順序：靠近模型的節點（169）先
    expect(r.preset.loras.map((l) => [l.name, l.strength])).toEqual([
      ['anima/anima-highres-aesthetic-boost.safetensors', 0.5], ['anima/anima-base-1-masterpiece-v51.safetensors', 0.5],
      ['anima/anima-turbo-lora-v0.2.safetensors', 0.5], ['anima/anima-base-1-light-concepts-v31.safetensors', 0.5],
      ['style/Artistic_anime_update_64d32a.safetensors', 0.3], ['anima/anima-base-1-photo-background-v4.safetensors', 0.3],
      ['style/Cyaniji v1.safetensors', 0.3], ['gpt-image-2_anima-base1_v1-1.safetensors', 1],
    ])
    expect(r.preset.negative).toContain('bad anatomy')
    // 提示詞外掛、預覽節點不影響畫面
    expect(r.skipped).toEqual([])
    expect(r.notes).toEqual([])
  })

  it('reads an Illustrious checkpoint workflow and lists what the built-in mode leaves out', () => {
    const r = presetFromWorkflow(ILLU, LORAS)
    expect(r.preset).toMatchObject({
      mode: 'checkpoint', checkpoint: 'Illu_ani_waiNSFW_v140.safetensors', vae: '', width: 1024, height: 1024,
      steps: 30, cfg: 7, sampler: 'euler_ancestral', scheduler: 'normal',
    })
    expect(r.preset.loras.map((l) => l.name)).toEqual(['add-detail-xl.safetensors', 'detailed hand focus style illustriousXL v1.safetensors', 'eye_focus_illus.safetensors'])
    expect(r.preset.loras.every((l) => l.strength === 1 && l.clip === undefined)).toBe(true)
    expect(r.preset.hires).toMatchObject({ on: true, scale: 2, steps: 30 })
    expect(r.skipped.sort()).toEqual(['FaceDetailer', 'UltralyticsDetectorProvider'])
    // 原本的工作流程留著，改成自訂模式時可以直接用
    expect(r.preset.workflow).toBe(ILLU)
  })

  it('guesses LoRA file names without the server list, and refuses the non-API format', () => {
    const r = presetFromWorkflow(ANIMA)
    expect(r.preset.loras[0]!.name).toBe('anima-highres-aesthetic-boost.safetensors')
    expect(r.notes.join()).toContain('讀取 ComfyUI 清單後再匯入')
    expect(resolveLora('Cyaniji v1', LORAS)).toBe('style/Cyaniji v1.safetensors')
    expect(() => presetFromWorkflow(JSON.stringify({ nodes: [], links: [] }))).toThrow('Export (API)')
    expect(() => presetFromWorkflow('{"1":{"class_type":"VAELoader","inputs":{}}}')).toThrow('KSampler')
  })

  it('unwraps ComfySwitchNode, ModelPassThrough, VAEDecodeTiled, ResolutionPreset and direct-array LoraManager nodes', () => {
    const modernWf = JSON.stringify({
      '76': { class_type: 'ResolutionPreset', inputs: { resolution_json: '{"width":896,"height":1152}' } },
      '84': { class_type: 'CLIPLoader', inputs: { clip_name: 'qwen_3_06b_base.safetensors', type: 'stable_diffusion' } },
      '85': { class_type: 'VAELoader', inputs: { vae_name: 'qwen_image_vae.safetensors' } },
      '100': { class_type: 'Unet Loader (LoraManager)', inputs: { unet_name: 'silvermoonmixAnima_v2329BTurbo.safetensors', weight_dtype: 'default' } },
      '101': {
        class_type: 'Lora Loader (LoraManager)',
        inputs: {
          model: ['100', 0],
          clip: ['84', 0],
          loras: [
            { name: 'Cyaniji v1', strength: 0.4, clipStrength: 0.4, active: true },
            { name: 'disabled_lora', strength: 1, clipStrength: 1, active: false },
          ],
        },
      },
      '200': { class_type: 'PrimitiveBoolean', inputs: { value: true } },
      '201': { class_type: 'ComfySwitchNode', inputs: { switch: ['200', 0], on_false: ['100', 0], on_true: ['101', 0] } },
      '202': { class_type: 'ModelPassThrough', inputs: { model: ['201', 0] } },
      '210': { class_type: 'EmptyLatentImage', inputs: { width: ['76', 0], height: ['76', 1], batch_size: 1 } },
      '211': { class_type: 'CLIPTextEncode', inputs: { text: '1girl, solo', clip: ['101', 1] } },
      '212': { class_type: 'CLIPTextEncode', inputs: { text: 'lowres, blurry', clip: ['101', 1] } },
      '220': {
        class_type: 'KSampler',
        inputs: {
          seed: 42, steps: 12, cfg: 1.5, sampler_name: 'er_sde', scheduler: 'simple', denoise: 1,
          model: ['202', 0], positive: ['211', 0], negative: ['212', 0], latent_image: ['210', 0],
        },
      },
      '230': { class_type: 'VAEDecodeTiled', inputs: { samples: ['220', 0], vae: ['85', 0], tile_size: 512 } },
      '231': { class_type: 'SaveImage', inputs: { filename_prefix: 'elondia', images: ['230', 0] } },
    })
    const r = presetFromWorkflow(modernWf, LORAS)
    expect(r.preset).toMatchObject({
      mode: 'unet',
      unet: 'silvermoonmixAnima_v2329BTurbo.safetensors',
      clips: ['qwen_3_06b_base.safetensors'],
      clipType: 'stable_diffusion',
      vae: 'qwen_image_vae.safetensors',
      width: 896,
      height: 1152,
      steps: 12,
      cfg: 1.5,
      sampler: 'er_sde',
      scheduler: 'simple',
      negative: 'lowres, blurry',
    })
    expect(r.preset.loras).toEqual([{ name: 'style/Cyaniji v1.safetensors', strength: 0.4, on: true }])
  })
})

describe('building a workflow from a preset', () => {
  const classes = (wf: ComfyWorkflow) => Object.values(wf).map((n) => n.class_type)

  it('chains UNet, text encoder, VAE, LoRAs and hires fix with built-in nodes only', () => {
    const preset = { ...newPreset('a', 'Anima'), ...presetFromWorkflow(ANIMA, LORAS).preset, prefix: 'masterpiece, best quality,' }
    preset.loras[2]!.on = false
    const wf = buildWorkflow(preset, { prompt: '1girl, elf', seed: 7 })
    expect(classes(wf).filter((c) => c === 'LoraLoader')).toHaveLength(7)
    expect(classes(wf)).toEqual(expect.arrayContaining(['UNETLoader', 'CLIPLoader', 'VAELoader', 'LatentUpscaleBy', 'SaveImage']))
    expect(classes(wf).filter((c) => c === 'KSampler')).toHaveLength(2)
    const clip = Object.values(wf).find((n) => n.class_type === 'CLIPLoader')!
    expect(clip.inputs).toEqual({ clip_name: 'qwen_3_06b_base.safetensors', type: 'stable_diffusion' })
    const pos = Object.values(wf).find((n) => n._meta?.title === '正向')!
    expect(pos.inputs.text).toBe('masterpiece, best quality, 1girl, elf')
    // 每個 LoRA 都接在上一個後面
    const loras = Object.entries(wf).filter(([, n]) => n.class_type === 'LoraLoader')
    for (let i = 1; i < loras.length; i++) expect(loras[i]![1].inputs.model).toEqual([loras[i - 1]![0], 0])
  })

  it('uses the checkpoint’s own VAE unless one is chosen, and Dual/Triple loaders for more encoders', () => {
    const ck = { ...newPreset('c', 'SDXL'), checkpoint: 'x.safetensors' }
    expect(classes(buildWorkflow(ck, { prompt: 'a', seed: 1 }))).not.toContain('VAELoader')
    expect(classes(buildWorkflow({ ...ck, vae: 'sdxl_vae.safetensors' }, { prompt: 'a', seed: 1 }))).toContain('VAELoader')
    const flux: ComfyPreset = { ...newPreset('f', 'Flux'), mode: 'unet', unet: 'flux.safetensors', clips: ['t5.safetensors', 'clip_l.safetensors'], clipType: 'flux', vae: 'ae.safetensors' }
    const dual = Object.values(buildWorkflow(flux, { prompt: 'a', seed: 1 })).find((n) => n.class_type === 'DualCLIPLoader')!
    expect(dual.inputs).toEqual({ clip_name1: 't5.safetensors', clip_name2: 'clip_l.safetensors', type: 'flux' })
    expect(classes(buildWorkflow({ ...flux, clips: ['a', 'b', 'c'] }, { prompt: 'a', seed: 1 }))).toContain('TripleCLIPLoader')
  })

  it('fills the placeholders of a custom workflow', () => {
    const p: ComfyPreset = { ...newPreset('x', '自訂'), mode: 'custom', prefix: 'best quality', scheduler: 'karras', workflow: '{"1":{"class_type":"X","inputs":{"t":"%prompt%","s":"%seed%","k":"%scheduler%"}}}' }
    expect(buildWorkflow(p, { prompt: '1girl', seed: 5 })['1']!.inputs).toEqual({ t: 'best quality, 1girl', s: 5, k: 'karras' })
  })
})

describe('talking to ComfyUI', () => {
  const DEFS: Record<string, Record<string, unknown[]>> = {
    CheckpointLoaderSimple: { ckpt_name: [['Illu_ani_waiNSFW_v140.safetensors']] },
    UNETLoader: { unet_name: [['anima_aestheticV11.safetensors']], weight_dtype: [['default', 'fp8_e4m3fn']] },
    CLIPLoader: { clip_name: [['qwen_3_06b_base.safetensors']], type: ['COMBO', { options: ['stable_diffusion', 'qwen_image', 'flux'] }] },
    DualCLIPLoader: { type: [['flux', 'sd3']] },
    VAELoader: { vae_name: [['qwen_image_vae.safetensors']] },
    LoraLoader: { lora_name: [LORAS] },
    KSampler: { sampler_name: [['euler', 'euler_ancestral', 'er_sde']], scheduler: [['normal', 'simple']] },
    LatentUpscaleBy: { upscale_method: [['bicubic', 'nearest-exact']] },
    CLIPTextEncode: {}, EmptyLatentImage: {}, VAEDecode: {}, SaveImage: {}, PreviewImage: {},
  }
  let posted: Record<string, unknown> | null
  let history: unknown
  let promptReply: Response | null

  beforeEach(() => {
    posted = null
    promptReply = null
    history = { outputs: { 72: { images: [{ filename: 'first.png', type: 'temp' }] }, 154: { images: [{ filename: 'final.png', type: 'temp' }] } }, status: { completed: true } }
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input)
      const info = /\/object_info\/(.+)$/.exec(url)
      if (info) {
        const cls = decodeURIComponent(info[1]!)
        return new Response(JSON.stringify(DEFS[cls] ? { [cls]: { input: { required: DEFS[cls] } } } : {}))
      }
      if (url.endsWith('/prompt')) {
        posted = JSON.parse(String(init!.body)).prompt
        return promptReply ?? new Response(JSON.stringify({ prompt_id: 'p1' }))
      }
      if (url.includes('/history/')) return new Response(JSON.stringify({ p1: history }))
      return new Response(new Blob([new URLSearchParams(url.split('?')[1]).get('filename')!]))
    })
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.useRealTimers()
  })

  async function run(preset: ComfyPreset) {
    const p = generateImage('comfyui', cfg(), { prompt: '1girl', seed: 3, comfy: preset })
    p.catch(() => {})
    await vi.advanceTimersByTimeAsync(2000)
    return p
  }

  it('reads option lists in both the old and the COMBO format', () => {
    expect(comboOptions({ input: { required: DEFS.CLIPLoader } }, 'type')).toEqual(['stable_diffusion', 'qwen_image', 'flux'])
    expect(comboOptions({ input: { required: DEFS.VAELoader } }, 'vae_name')).toEqual(['qwen_image_vae.safetensors'])
  })

  it('generates with the imported Anima preset and takes the final image, not the first-pass preview', async () => {
    const preset = { ...newPreset('a', 'Anima'), ...presetFromWorkflow(ANIMA, LORAS).preset }
    history = { outputs: { 20: { images: [{ filename: 'final.png', type: 'output' }] } }, status: { completed: true } }
    expect(await (await run(preset)).text()).toBe('final.png')
    expect(Object.values(posted!).some((n) => (n as { class_type: string }).class_type === 'UNETLoader')).toBe(true)
  })

  it('picks the last preview of a custom workflow that only previews', async () => {
    const preset: ComfyPreset = { ...newPreset('a', 'Anima'), mode: 'custom', workflow: ANIMA.replace('"string_b":""', '"string_b":"%prompt%"') }
    DEFS['Unet Loader (LoraManager)'] = {}
    DEFS['Lora Loader (LoraManager)'] = {}
    DEFS.WeiLinPromptUIWithoutLora = {}
    DEFS.StringConcatenate = {}
    DEFS.PreviewAny = {}
    expect(await (await run(preset)).text()).toBe('final.png')
    expect((posted!['201'] as { inputs: { string_b: string } }).inputs.string_b).toBe('1girl')
  })

  it('says which plugin nodes are missing before sending', async () => {
    const preset: ComfyPreset = { ...newPreset('i', 'Illu'), mode: 'custom', workflow: ILLU }
    await expect(run(preset)).rejects.toThrow(/沒有這些節點：.*FaceDetailer/)
    expect(posted).toBeNull()
  })

  it('says which file the server does not have', async () => {
    const preset: ComfyPreset = { ...newPreset('i', 'Illu'), checkpoint: 'Illu_ani_waiNSFW_v140.safetensors', loras: [{ name: 'gone.safetensors', strength: 1, on: true }] }
    await expect(run(preset)).rejects.toThrow('LoRA：伺服器上沒有「gone.safetensors」')
    expect(posted).toBeNull()
  })

  it('translates the errors ComfyUI sends back', async () => {
    promptReply = new Response(JSON.stringify({
      error: { type: 'prompt_outputs_failed_validation', message: 'Prompt outputs failed validation' },
      node_errors: { 4: { class_type: 'CheckpointLoaderSimple', errors: [{ type: 'value_not_in_list', message: 'Value not in list', extra_info: { input_name: 'ckpt_name', received_value: 'x.safetensors' } }] } },
    }), { status: 400 })
    const preset = { ...newPreset('i', 'Illu'), checkpoint: 'Illu_ani_waiNSFW_v140.safetensors' }
    const p = generateImage('comfyui', cfg(), { prompt: '1girl', comfy: preset, check: false })
    await expect(p).rejects.toThrow('CheckpointLoaderSimple（#4）的Checkpoint：伺服器上沒有「x.safetensors」')
    expect(promptErrorText({ error: { type: 'invalid_prompt', message: 'Cannot execute because node FaceDetailer does not exist.' } })).toContain('沒有「FaceDetailer」節點')
  })
})

describe('choosing the output image', () => {
  it('prefers a chosen node, then saved images, then the last preview', () => {
    const outputs = {
      57: { images: [{ filename: 'before-face.png', type: 'temp' }] },
      153: { images: [{ filename: 'saved.png', type: 'output' }] },
      154: { images: [{ filename: 'done-preview.png', type: 'temp' }] },
    }
    expect(pickOutputImage(outputs)!.filename).toBe('saved.png')
    expect(pickOutputImage(outputs, '57')!.filename).toBe('before-face.png')
    expect(pickOutputImage({ 72: outputs[57], 154: outputs[154] })!.filename).toBe('done-preview.png')
  })
})

describe('preset storage', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('turns an old single ComfyUI setting into a preset', () => {
    expect(presetFromLegacy(cfg({ model: 'a.safetensors' }))).toMatchObject({ mode: 'checkpoint', checkpoint: 'a.safetensors' })
    expect(presetFromLegacy(cfg({ workflow: '{"1":{}}' }))).toMatchObject({ mode: 'custom', workflow: '{"1":{}}' })
    localStorage.setItem('elondia.image', JSON.stringify({ service: 'comfyui', configs: { comfyui: { baseURL: 'http://x', workflow: '{"9":{}}' } } }))
    const image = useImageSettings()
    expect(image.comfyPresets).toHaveLength(1)
    expect(image.preset()).toMatchObject({ mode: 'custom', workflow: '{"9":{}}', name: '我的工作流程' })
    expect(image.ready()).toBe(true)
  })

  it('imports, duplicates and removes presets, and needs the model chosen to be ready', () => {
    const image = useImageSettings()
    image.service = 'comfyui'
    expect(image.preset().workflow).toBe(DEFAULT_COMFY_WORKFLOW)
    const r = image.importPreset(ANIMA)
    expect(image.preset().id).toBe(r.added.id)
    expect(image.preset().name).toBe('anima_aestheticV11')
    expect(image.ready()).toBe(true)
    expect(image.preset().hires.denoise).toBe(0.7)
    image.duplicatePreset()
    expect(image.preset().name).toBe('anima_aestheticV11 複製')
    image.preset().vae = ''
    expect(image.ready()).toBe(false)
    image.removePreset()
    image.removePreset()
    expect(image.comfyPresets).toHaveLength(1)
    expect(() => image.removePreset()).toThrow('至少要留一組')
  })

  it('auto-fills placeholder model.safetensors preset when server only has UNet models installed', async () => {
    const p: ComfyPreset = { ...newPreset('default', '預設'), checkpoint: 'model.safetensors' }
    const changed = autoFillEmptyPreset(p, {
      checkpoints: [],
      unets: ['silvermoonmixAnima_v2329BTurbo.safetensors'],
      weightDtypes: ['default', 'fp8_e4m3fn'],
      clips: ['qwen_3_06b_base.safetensors'],
      clipTypes: ['stable_diffusion', 'flux', 'qwen_image'],
      dualClipTypes: ['flux'],
      vaes: ['pixel_space', 'qwen_image_vae.safetensors'],
      loras: [],
      samplers: ['euler', 'er_sde'],
      schedulers: ['normal', 'simple'],
      upscaleMethods: ['bicubic'],
    })
    expect(changed).toBe(true)
    expect(p).toMatchObject({
      mode: 'unet',
      unet: 'silvermoonmixAnima_v2329BTurbo.safetensors',
      clips: ['qwen_3_06b_base.safetensors'],
      clipType: 'stable_diffusion',
      vae: 'qwen_image_vae.safetensors',
      sampler: 'er_sde',
      scheduler: 'simple',
      steps: 12,
      cfg: 1.5,
    })
  })

  it('strips <think> blocks from preprocessed prompts and scene plans, and explains execution_interrupted', () => {
    const rawTags = '<think>\nLet me pick Danbooru tags: 1boy, wrong_tag, json { "bad": 1 }\n</think>\n```text\n1girl, silver hair, red eyes, cape\n```'
    expect(cleanPreprocessed(rawTags, 'tags', 'fallback')).toBe('1girl, silver hair, red eyes, cape')
    expect(cleanPreprocessed('<think>thinking...</think>A silver-haired swordswoman at dusk.', 'text', 'fallback'))
      .toBe('A silver-haired swordswoman at dusk.')

    const plan = parseScenePlan(
      extractSceneJson('<think>{"rating":"explicit","scene":"draft"}</think>{"rating":"general","scene":"1girl, campfire, night","characters":[{"id":"p1","position":"center","prompt":"1girl, silver hair"}]}'),
      [{ id: 'p1', name: '艾琳', player: true, description: '女 人類 戰士' }],
      true,
    )
    expect(plan).toMatchObject({
      rating: 'general',
      scene: '1girl, campfire, night',
      characters: [{ id: 'p1', name: '艾琳', position: 'center', prompt: '1girl, silver hair' }],
    })

    expect(executionErrorText({
      status: {
        status_str: 'error',
        messages: [['execution_interrupted', { node_id: '277', node_type: 'AaaliceImagePicker' }]],
      },
    })).toContain('AaaliceImagePicker')
  })

  it('auto-binds AI prompt, negative, seed and size into custom Export (API) workflows without %prompt%', () => {
    // 1. 直接匯出的原生 ComfyUI API JSON（未改寫任何 %prompt% 代號）
    const rawExport = JSON.stringify({
      1: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: 'illustrious.safetensors' } },
      2: { class_type: 'EmptyLatentImage', inputs: { width: 832, height: 1216, batch_size: 1 } },
      3: { class_type: 'CLIPTextEncode', inputs: { text: 'hardcoded old witch prompt', clip: ['1', 1] }, _meta: { title: 'Positive' } },
      4: { class_type: 'CLIPTextEncode', inputs: { text: 'old bad hands', clip: ['1', 1] }, _meta: { title: 'Negative' } },
      5: {
        class_type: 'KSampler',
        inputs: {
          seed: 12345, steps: 24, cfg: 6, sampler_name: 'euler', scheduler: 'normal', denoise: 1,
          model: ['1', 0], positive: ['3', 0], negative: ['4', 0], latent_image: ['2', 0],
        },
      },
      6: { class_type: 'VAEDecode', inputs: { samples: ['5', 0], vae: ['1', 2] } },
      7: { class_type: 'SaveImage', inputs: { filename_prefix: 'ComfyUI', images: ['6', 0] } },
    })

    const preset: ComfyPreset = {
      ...newPreset('c1', '自訂匯出', 'custom'),
      prefix: 'masterpiece, best quality',
      negative: 'lowres, worst quality',
      workflow: rawExport,
    }
    const wf = buildWorkflow(preset, { prompt: '1girl, elf ranger, green cloak', seed: 987654, width: 1216, height: 832 })
    expect(wf['3']!.inputs.text).toBe('masterpiece, best quality, 1girl, elf ranger, green cloak')
    expect(wf['4']!.inputs.text).toBe('lowres, worst quality')
    expect(wf['5']!.inputs.seed).toBe(987654)
    expect(wf['2']!.inputs.width).toBe(1216)
    expect(wf['2']!.inputs.height).toBe(832)
  })

  it('auto-binds complex subgraph custom workflows (PrimitiveStringMultiline + StringConcatenate + OC switch + AaaliceImagePicker)', () => {
    const complexExport = JSON.stringify({
      168: { class_type: 'PrimitiveStringMultiline', inputs: { value: 'old_default_prompt' }, _meta: { title: '正面提示词' } },
      250: { class_type: 'PrimitiveStringMultiline', inputs: { value: 'old_negative' }, _meta: { title: '负面提示词' } },
      '276:1195': { class_type: 'PromptExpand', inputs: { text: ['168', 0] }, _meta: { title: 'OC替换' } },
      '276:1198': { class_type: 'ComfySwitchNode', inputs: { switch: true, on_false: ['168', 0], on_true: ['276:1195', 0] }, _meta: { title: '是否替换OC' } },
      '299:1075': { class_type: 'TriggerWord Toggle (LoraManager)', inputs: { toggle: true }, _meta: { title: '触发词切换器' } },
      '299:1078': { class_type: 'StringConcatenate', inputs: { string_a: ['299:1075', 0], string_b: ['276:1198', 0], delimiter: ', ' } },
      '299:52': { class_type: 'CLIPTextEncode', inputs: { text: ['299:1078', 0], clip: ['1', 0] } },
      '299:53': { class_type: 'CLIPTextEncode', inputs: { text: ['250', 0], clip: ['1', 0] } },
      '299:93': { class_type: 'ResolutionPreset', inputs: { aspect: '2:3', landscape: false, resolution_json: '{"width": 896, "height": 1152}' } },
      '299:55': { class_type: 'EmptySD3LatentImage', inputs: { width: ['299:93', 0], height: ['299:93', 1], batch_size: 1 } },
      '299:59': {
        class_type: 'KSampler',
        inputs: {
          seed: 111, steps: 12, cfg: 1.5, sampler_name: 'er_sde', scheduler: 'simple', denoise: 1,
          model: ['1', 0], positive: ['299:52', 0], negative: ['299:53', 0], latent_image: ['299:55', 0],
        },
      },
      '691:1460': {
        class_type: 'AaaliceImagePicker',
        inputs: { selection_mode: 'multiple', timeout: 300, timeout_action: 'cancel', images: ['299:59', 0] },
      },
    })

    const preset: ComfyPreset = { ...newPreset('c2', '整合包自訂', 'custom'), negative: 'bad anatomy', workflow: complexExport }
    const wf = buildWorkflow(preset, { prompt: '1girl, silver hair, paladin armor', seed: 777, width: 1216, height: 832 })

    // 正面與負面提示詞精準寫入外接文本框，保留觸發詞拼接結構，自動關閉「是否替换OC」，並將互動選圖節點改為 1 秒自動放行
    expect(wf['168']!.inputs.value).toBe('1girl, silver hair, paladin armor')
    expect(wf['250']!.inputs.value).toBe('bad anatomy')
    expect(wf['276:1198']!.inputs.switch).toBe(false)
    expect(wf['299:1078']!.inputs.string_a).toEqual(['299:1075', 0])
    expect(wf['299:59']!.inputs.seed).toBe(777)
    expect(JSON.parse(wf['299:93']!.inputs.resolution_json as string)).toEqual({ width: 1216, height: 832 })
    expect(wf['691:1460']!.inputs.timeout).toBe(1)
    expect(wf['691:1460']!.inputs.timeout_action).toBe('submit_all')
  })

  it('imports and auto-binds SamplerCustomAdvanced + CFGGuider + ImpactWildcardProcessor workflows', () => {
    const fluxApi = JSON.stringify({
      1: { class_type: 'UNETLoader', inputs: { unet_name: 'flux1-dev.safetensors', weight_dtype: 'fp8_e4m3fn' } },
      2: { class_type: 'DualCLIPLoader', inputs: { clip_name1: 'clip_l.safetensors', clip_name2: 't5xxl.safetensors', type: 'flux' } },
      3: { class_type: 'VAELoader', inputs: { vae_name: 'ae.safetensors' } },
      4: { class_type: 'ImpactWildcardProcessor', inputs: { wildcard_text: 'old_wild', populated_text: 'old_pop', mode: 'fixed' } },
      5: { class_type: 'CLIPTextEncode', inputs: { text: ['4', 0], clip: ['2', 0] } },
      6: { class_type: 'FluxGuidance', inputs: { conditioning: ['5', 0], guidance: 3.5 } },
      7: { class_type: 'CLIPTextEncode', inputs: { text: 'old_neg', clip: ['2', 0] } },
      8: { class_type: 'CFGGuider', inputs: { model: ['1', 0], positive: ['6', 0], negative: ['7', 0], cfg: 1 } },
      9: { class_type: 'KSamplerSelect', inputs: { sampler_name: 'euler' } },
      10: { class_type: 'BasicScheduler', inputs: { model: ['1', 0], scheduler: 'simple', steps: 20, denoise: 1 } },
      11: { class_type: 'RandomNoise', inputs: { noise_seed: 42 } },
      12: { class_type: 'EmptySD3LatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
      13: {
        class_type: 'SamplerCustomAdvanced',
        inputs: { noise: ['11', 0], guider: ['8', 0], sampler: ['9', 0], sigmas: ['10', 0], latent_image: ['12', 0] },
      },
      14: { class_type: 'VAEDecode', inputs: { samples: ['13', 0], vae: ['3', 0] } },
      15: { class_type: 'SaveImage', inputs: { filename_prefix: 'flux', images: ['14', 0] } },
    })

    const imported = presetFromWorkflow(fluxApi)
    expect(imported.preset).toMatchObject({
      mode: 'unet',
      unet: 'flux1-dev.safetensors',
      clips: ['clip_l.safetensors', 't5xxl.safetensors'],
      clipType: 'flux',
      vae: 'ae.safetensors',
      steps: 20,
      cfg: 1,
      sampler: 'euler',
      scheduler: 'simple',
    })

    const customPreset: ComfyPreset = { ...newPreset('c3', 'Flux Custom', 'custom'), negative: 'blurry', workflow: fluxApi }
    const wf = buildWorkflow(customPreset, { prompt: 'A lone knight standing before an ancient ruin', seed: 2026 })
    expect(wf['4']!.inputs.wildcard_text).toBe('A lone knight standing before an ancient ruin')
    expect(wf['4']!.inputs.populated_text).toBe('A lone knight standing before an ancient ruin')
    expect(wf['7']!.inputs.text).toBe('blurry')
    expect(wf['11']!.inputs.noise_seed).toBe(2026)
  })

  it('guards ComfyUI preprocessor from sending MOSS <layout> tags to non-MOSS presets', () => {
    setActivePinia(createPinia())
    const image = useImageSettings()
    image.service = 'comfyui'
    // 模擬曾經切過 MOSS 導致 preprocess.comfyui 留在 'moss'，但目前啟用的設定組合是一般 Checkpoint / UNet / Custom
    image.preprocess.comfyui = 'moss'
    expect(image.preset().mode).toBe('checkpoint')
    expect(image.preprocessorFor('comfyui')?.id).toBe('danbooru')

    // 切到 MOSS 設定組合時則自動對應回 'moss' 版面預處理
    const mossPreset = image.addPreset('moss')
    expect(mossPreset.mode).toBe('moss')
    image.preprocess.comfyui = 'danbooru'
    expect(image.preprocessorFor('comfyui')?.id).toBe('moss')
  })

  it('never overwrites %prompt% with empty string or negative prompt in single-prompt / ConditioningZeroOut / API-node workflows (e.g. MiniMax H3 / Flux)', () => {
    // 1. 現代單正面工作流程（CLIPTextEncode -> ConditioningZeroOut -> KSampler.negative）：只手寫 %prompt%，沒有 %negative%
    const zeroOutWf = JSON.stringify({
      1: { class_type: 'UNETLoader', inputs: { unet_name: 'minimax_h3.safetensors', weight_dtype: 'default' } },
      2: { class_type: 'CLIPLoader', inputs: { clip_name: 'qwen.safetensors', type: 'flux' } },
      3: { class_type: 'CLIPTextEncode', inputs: { text: '%prompt%', clip: ['2', 0] }, _meta: { title: 'CLIP Text Encode (Prompt)' } },
      4: { class_type: 'ConditioningZeroOut', inputs: { conditioning: ['3', 0] } },
      5: { class_type: 'EmptyLatentImage', inputs: { width: 1024, height: 1024, batch_size: 1 } },
      6: {
        class_type: 'KSampler',
        inputs: {
          seed: 1, steps: 20, cfg: 4, sampler_name: 'euler', scheduler: 'simple', denoise: 1,
          model: ['1', 0], positive: ['3', 0], negative: ['4', 0], latent_image: ['5', 0],
        },
      },
    })

    // 1a. 玩家清空負面提示詞時，%prompt% 不得被負面自動綁定覆寫成空字串 ""！
    const presetEmptyNeg: ComfyPreset = { ...newPreset('m1', 'MiniMax 無負面', 'custom'), negative: '', workflow: zeroOutWf }
    const wfEmptyNeg = buildWorkflow(presetEmptyNeg, { prompt: '1girl, elf archer, silver hair', seed: 101 })
    expect(wfEmptyNeg['3']!.inputs.text).toBe('1girl, elf archer, silver hair')

    // 1b. 玩家填了負面提示詞時，%prompt% 不得被覆寫成 negative prompt（不再畫出一堆手指頭）！
    const presetWithNeg: ComfyPreset = { ...newPreset('m2', 'MiniMax 有負面', 'custom'), negative: 'bad hands, extra fingers', workflow: zeroOutWf }
    const wfWithNeg = buildWorkflow(presetWithNeg, { prompt: '1girl, elf archer, silver hair', seed: 102 })
    expect(wfWithNeg['3']!.inputs.text).toBe('1girl, elf archer, silver hair')

    // 2. 無 KSampler 的純 API / 單節點工作流程（只有一個 CLIPTextEncode 或自訂生圖節點）
    const singleNodeWf = JSON.stringify({
      1: { class_type: 'CLIPTextEncode', inputs: { text: '%PROMPT%', clip: ['9', 0] }, _meta: { title: 'CLIP Text Encode' } },
      2: { class_type: 'SaveImage', inputs: { filename_prefix: 'out', images: ['1', 0] } },
    })
    const presetSingle: ComfyPreset = { ...newPreset('m3', '單節點', 'custom'), negative: 'bad hands, extra fingers', workflow: singleNodeWf }
    const wfSingle = buildWorkflow(presetSingle, { prompt: 'golden dragon over mountain', seed: 103 })
    expect(wfSingle['1']!.inputs.text).toBe('golden dragon over mountain')

    // 3. ImpactWildcardProcessor 只寫了 wildcard_text: "%prompt%" 時同步 populated_text，避免 fixed 模式讀空
    const wildcardWf = JSON.stringify({
      1: { class_type: 'ImpactWildcardProcessor', inputs: { wildcard_text: '% prompt %', populated_text: '', mode: 'fixed' } },
      2: { class_type: 'CLIPTextEncode', inputs: { text: ['1', 0], clip: ['9', 0] } },
    })
    const presetWild: ComfyPreset = { ...newPreset('m4', 'Wildcard', 'custom'), negative: 'bad hands', workflow: wildcardWf }
    const wfWild = buildWorkflow(presetWild, { prompt: '1girl, mage robe', seed: 104 })
    expect(wfWild['1']!.inputs.wildcard_text).toBe('1girl, mage robe')
    expect(wfWild['1']!.inputs.populated_text).toBe('1girl, mage robe')
  })
})
