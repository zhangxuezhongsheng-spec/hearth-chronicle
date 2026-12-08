import { describe, expect, it } from 'vitest'
import { buildCutscenePolishPrompt, parseCutsceneScriptLines } from '@/engine/cutsceneScript'

describe('cutscene script (shared cutscene AI layer)', () => {
  it('parses the canonical #n|line format', () => {
    const raw = ['#1|岩道深處傳來低吼。', '#2|「噓——停步！」魯恩抬手。', '#3|「本官在側翼壓陣。」'].join('\n')
    expect(parseCutsceneScriptLines(raw, 3)).toEqual([
      '岩道深處傳來低吼。',
      '「噓——停步！」魯恩抬手。',
      '「本官在側翼壓陣。」',
    ])
  })

  it('accepts bare numbers, fullwidth pipes and leading bullets', () => {
    const raw = ['1｜第一段', '2：第二段', '3 | - 第三段'].join('\n')
    const out = parseCutsceneScriptLines(raw, 3)
    expect(out[0]).toBe('第一段')
    expect(out[1]).toBe('第二段')
    expect(out[2]).toBe('第三段')
  })

  it('keeps missing beats as null so callers can fall back', () => {
    const raw = '1|只有第一段'
    expect(parseCutsceneScriptLines(raw, 4)).toEqual(['只有第一段', null, null, null])
  })

  it('drops out-of-range indices and code fences / think blocks', () => {
    const raw = ['<think>一堆思考</think>', '```text', '1|真正的台詞', '9|越界了', '```'].join('\n')
    expect(parseCutsceneScriptLines(raw, 2)).toEqual(['真正的台詞', null])
  })

  it('builds a prompt that pins speaker order and keeps the beat count', () => {
    const prompt = buildCutscenePolishPrompt({
      sceneContext: '灰石堡外洞窟',
      beats: [
        { speaker: 'narrator', name: '洞窟深處', text: '旁白一' },
        { speaker: 'rune', name: '魯恩', text: '台詞二' },
      ],
      language: 'zh-Hant',
    })
    expect(prompt.system).toContain('剛好 2 條')
    expect(prompt.system).toContain('請全程使用繁體中文輸出')
    expect(prompt.user).toContain('1|洞窟深處：旁白一')
    expect(prompt.user).toContain('2|魯恩：台詞二')
  })
})
