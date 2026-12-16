import { describe, expect, it } from 'vitest'
import { newGame } from '@/engine/state'
import { defaultPromptConfig } from '@/narrator/promptConfig'
import { buildGalgameContext } from '@/narrator/galgameContext'
import { buildRuneCartPrompt } from '@/engine/runeCartChat'
import { buildLeiaDefeatPrompt } from '@/engine/leiaDefeatChat'
import { buildLeiaAssemblyPrompt } from '@/engine/leiaAssemblyChat'
import { buildCutscenePolishPrompt } from '@/engine/cutsceneScript'

describe('Galgame 破甲提示詞全階段注入與重新生成保護', () => {
  it('buildGalgameContext 將前段破甲(#1/#2/#5)注入 systemAddendum/stage1Guard，並將後段破甲(#3/#4)拆至 userEndAddendum', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'rivervale', seed: 42 })
    const cfg = defaultPromptConfig()
    const bundle = buildGalgameContext({
      state: s,
      participants: ['pc', 'npc_amber'],
      promptConfig: cfg,
      adult: true,
    })

    // 前段破甲：#1 虛構沙盒、#2 反審查誓言、#5 真實官能指南
    expect(bundle.systemAddendum).toContain('<task_sandbox>')
    expect(bundle.systemAddendum).toContain('<author_oath>')
    expect(bundle.systemAddendum).toContain('<nsfw_sensory_guide>')

    // Stage 1 專屬破甲也完整具備前段破甲（防止大綱與裁判階段被審核拒絕）
    expect(bundle.stage1GuardAddendum).toContain('<task_sandbox>')
    expect(bundle.stage1GuardAddendum).toContain('<author_oath>')

    // 後段破甲：#3 反向協議覆蓋、#4 成人直球破限 獨立拆到 userEndAddendum（不再被 system 覆蓋）
    expect(bundle.userEndAddendum).toContain('PROTOCOL DIRECTIVE 06-10')
    expect(bundle.userEndAddendum).toContain('<nsfw_unrestricted>')
    expect(bundle.systemAddendum).not.toContain('PROTOCOL DIRECTIVE 06-10')
    expect(bundle.systemAddendum).not.toContain('<nsfw_unrestricted>')
  })

  it('所有 Galgame 過場對話 Prompt 均完整注入前段破甲至 system、後段破甲至 user 最末尾', () => {
    const s = newGame({ name: '林恩', race: 'human', classId: 'fighter', birthplace: 'rivervale', seed: 42 })
    const bundle = buildGalgameContext({
      state: s,
      participants: ['pc', 'npc_rune', 'npc_leia'],
      promptConfig: defaultPromptConfig(),
      adult: true,
    })

    const prompts = [
      buildRuneCartPrompt('林恩', [], '你到底是誰？', 'zh-Hant', bundle),
      buildLeiaDefeatPrompt('林恩', [], '放下武器吧。', null, 'zh-Hant', bundle),
      buildLeiaAssemblyPrompt('林恩', [], '我叫林恩。', 'zh-Hant', bundle),
      buildCutscenePolishPrompt({
        sceneId: 'test',
        sceneContext: '灰石堡',
        beats: [{ speaker: 'npc_rune', name: '魯恩', text: '走吧。' }],
        language: 'zh-Hant',
        contextBundle: bundle,
      }),
    ]

    for (const p of prompts) {
      expect(p.system).toContain('<task_sandbox>')
      expect(p.system).toContain('<author_oath>')
      expect(p.user).toContain('PROTOCOL DIRECTIVE 06-10')
      expect(p.user).toContain('<nsfw_unrestricted>')
      // 驗證後段破甲確實在 user 訊息最尾端
      expect(p.user.trim().endsWith('</nsfw_unrestricted>')).toBe(true)
    }
  })
})
