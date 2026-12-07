import http from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  API_TEST_CASES,
  buildApiTestSandbox,
  formatApiSelfTestReport,
  runAllApiTests,
  runSingleApiTest,
  type ApiSelfTestEnv,
} from '@/narrator/apiSelfTest'
import { defaultPromptConfig } from '@/narrator/promptConfig'
import { extractJsonObject } from '@/engine/questChain'
import { extractSceneJson } from '@/narrator/sceneInfo'
import { parseLeiaMoodReply, parseLeiaPersuasionJson } from '@/engine/leiaDefeatChat'
import { generateCampNightDrama } from '@/engine/campNightAi'
import { planCampNight } from '@/engine/campEvents'

// 1x1 合法 PNG（base64）
const TINY_PNG_B64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X2dIAAAAASUVORK5CYII='

/** 根據 system/user prompt 辨識每個業務接口，回傳擬真（且刻意夾帶 <think> 思考塊與程式碼圍欄）的回應 */
function mockReplyFor(system: string, user: string): string {
  if (system.includes('連線測試')) return 'OK'
  if (system.includes('性經歷') || system.includes('記錄員')) {
    return '<think>檢查候選名單 {ignore}</think>\n```json\n{"records":[{"id":"pc","sex":1,"service":0,"solo":0,"with":[{"name":"琥珀","id":"npc_amber","gender":"female","sex":1,"service":0}],"forced":false,"summary":"與琥珀在旅店暖室度過親密夜晚。","first_time":"","favorite":"","notes":""}]}\n```'
  }
  if (system.includes('動態任務鏈設計師')) {
    return `<think>思考任務鏈結構 {foo:1}</think>\n\`\`\`json
{
  "chain_of_thought": "步驟1：從翻覆糧車切入；步驟2：安排雙屬性調查與酒館交涉；步驟3：清剿劫匪據點並收尾。",
  "title": "斷橋糧車之謎",
  "summary": "追查河谷鎮外翻覆糧車與狼頭烙印背後的劫匪商線。",
  "theme": "mystery",
  "nodes": [
    {
      "title": "勘查翻覆糧車",
      "kind": "choice",
      "at": { "where": "outskirts", "location": "rivervale" },
      "text": "你在河谷鎮外的泥濘土路上檢視翻覆的糧車，木軸上刻著醒目的狼頭烙印。",
      "options": [
        { "label": "細查車轍痕跡", "check": { "attrs": ["int", "dex"], "dc": 12 }, "success_text": "你順著車轍鎖定了藏匿點。", "fail_text": "雨水沖淡了痕跡，只能改向商旅打聽。" },
        { "label": "盤問路過車夫", "check": { "attr": "cha", "dc": 11 }, "success_text": "車夫透露了黑市接頭暗號。", "fail_text": "車夫含糊其辭地趕車離開。" }
      ]
    },
    {
      "title": "酒館暗流交涉",
      "kind": "choice",
      "at": { "where": "cell", "location": "rivervale", "cell": "tavern" },
      "text": "酒館角落坐著一名袖口帶灰狼徽記的男子，正低聲打量進出旅客。",
      "options": [
        { "label": "以暗號套話", "check": { "attrs": ["cha", "int"], "dc": 13 }, "success_text": "他誤以為你是同行，說出了山谷倉庫的位置。", "fail_text": "對方察覺不對起身欲走。" },
        { "label": "掏出20白鸛幣買情報", "cost_cc": 20, "success_text": "他收下硬幣後在餐巾上畫出路線圖。" }
      ]
    },
    {
      "title": "截回失竊軍糧",
      "kind": "combat",
      "at": { "where": "outskirts", "location": "rivervale" },
      "text": "林間廢棄磨坊前，兩名持刀劫匪正準備把糧袋搬上馬車。",
      "enemies": [["bandit", 2]],
      "win_text": "擊退劫匪後，你成功奪回糧車並交還河谷鎮商會。",
      "lose_text": "劫匪趁亂撤走，你先退回鎮上休整。"
    }
  ]
}
\`\`\``
  }
  if (system.includes('長休營地三幕式劇本編排')) {
    return `<think>編排三幕式大綱</think>\n\`\`\`json
{
  "title": "旅店暖室・爐火夜話",
  "sceneMood": "溫馨熱鬧",
  "linkedBridge": "從白天的冒險聊起",
  "beats": [
    {"kind":"narration","speakerId":"npc_amber","speakerName":"琥珀","mood":"warm","narrationOutline":"眾人回到旅店暖室，壁爐噼啪作響。"},
    {"kind":"dialogue","speakerId":"npc_amber","speakerName":"琥珀","mood":"happy","dialogueOutline":"今晚的燉牛肉真香，快趁熱吃！"},
    {"kind":"narration","speakerId":"npc_amber","speakerName":"琥珀","mood":"warm","narrationOutline":"大家吃飽喝足後聊起白天路上的見聞。"},
    {"kind":"dialogue","speakerId":"npc_amber","speakerName":"琥珀","mood":"tease","dialogueOutline":"明天可別又讓我一個人去探路喔。"},
    {"kind":"narration","speakerId":"npc_amber","speakerName":"琥珀","mood":"shy","narrationOutline":"夜深人靜，暖黃燈火映在窗沿上。"},
    {"kind":"dialogue","speakerId":"npc_amber","speakerName":"琥珀","mood":"warm","dialogueOutline":"有你在身邊，這趟旅程踏實多了。"}
  ]
}
\`\`\``
  }
  if (system.includes('長休營地裁判 AI')) {
    return '<think>分析玩家心意</think>\n{"intent":"accept","reason":"玩家明確回應喜歡並願意同行"}'
  }
  if (system.includes('長休 Galgame 正文主筆 AI')) {
    return `<think>潤飾 Galgame 交替幀</think>\n\`\`\`json
{
  "title": "旅店暖室・爐火夜話",
  "beats": [
    {"kind":"narration","speakerId":"npc_amber","speakerName":"琥珀","mood":"warm","narration":"壁爐裡的橡木柴火噼啪作響，暖黃色的光暈灑在長木桌上，熱騰騰的燉肉香氣瞬間驅散了白天的疲憊。"},
    {"kind":"dialogue","speakerId":"npc_amber","speakerName":"琥珀","mood":"happy","dialogue":"呼——總算能卸下短劍好好吃頓熱飯啦！快趁熱喝這碗濃湯，涼了可就沒那個味兒了。"},
    {"kind":"narration","speakerId":"npc_amber","speakerName":"琥珀","mood":"shy","narration":"窗外星光低垂，琥珀雙手捧著溫熱的陶杯，耳尖被火光映出一層柔和的紅暈，眼裡閃著笑意看向你。"},
    {"kind":"dialogue","speakerId":"npc_amber","speakerName":"琥珀","mood":"warm","dialogue":"跟你並肩走了這麼遠，其實我早就習慣身邊有你啦。明天也繼續一起往前闖吧？"}
  ]
}
\`\`\``
  }
  if (system.includes('說服蕾婭直接加入隊伍')) {
    return '<think>計算 DC 調整</think>\n```json\n{"dcDelta":-4,"rationale":"直擊灰石堡覆滅與查明真相的痛點","successMood":"smile","successReply":"……你說得沒錯，死守空門毫無意義。好，算我一份！","failMood":"angry","failReply":"少說空話，本官不會輕易向逃奴低頭！",}\n```'
  }
  if (system.includes('女百夫長【蕾婭')) {
    return '<think>維持高傲人設</think>[mood:surprised]「那頭黑龍從雲層俯衝下來時，整個點將台瞬間化為火海——連霍克隊長都沒來得及撤出！」'
  }
  if (system.includes('扮演 NPC【魯恩')) {
    return '<think>不暴露反抗軍領袖身分</think>「叫我魯恩就行。」男人晃了晃戴著鐵鐐的手腕，「以前在邊境跑單當冒險者，壞了大貴族的髒事才被扣上奴籍。你跟我一樣，這車人正被押去灰石堡當苦力呢，下車後先低調找隊長報到吧。」'
  }
  if (system.includes('成套家具')) {
    return '{"name":"海風餘韻","desc":"枕著浪聲與乾爽木香安穩醒來。","check_attrs":["dex"],"save":0,"evade":1,"temp_hp":0}'
  }
  if (system.includes('特殊任務') && (user.includes('大綱') || system.includes('大綱'))) {
    return '{"title":"古舊水車的秘密","summary":"調查河谷鎮穀倉深夜怪響，幫助迷路的矮人工匠修好水車。","start":"在河谷鎮公告欄或穀倉旁聽見異響觸發","acts":[{"title":"循聲探查","summary":"潛入穀倉發現矮人工匠留下的工具與腳印"},{"title":"協助修復","summary":"收集零件並決定是否替工匠保守秘密"}],"endings":["水車重轉並獲得矮人謝禮","工匠轉赴鐵爐堡繼續追夢"]}'
  }
  if (user.includes('黑髮金眸') || system.includes('Danbooru')) {
    return '1girl, elf scout, black hair, golden eyes, purple-brown short cloak, fantasy cobblestone town street, sunset warm lighting, high detail'
  }
  if (system.includes('分鏡') || system.includes('畫面') || system.includes('插圖')) {
    return '<think>整理分鏡</think>\n```json\n{"setting":"cozy medieval tavern fireplace","composition":"medium shot, two adventurers sharing bread at wooden table","rating":"general","characters":[{"name":"林恩","action":"tearing warm bread","expression":"relaxed smile","x":0.35,"y":0.55},{"name":"琥珀","action":"leaning forward talking","expression":"lively grin","x":0.68,"y":0.52}]}\n```'
  }
  if (system.includes('近況') || user.includes('近況')) {
    return '{"news":[{"id":"npc_amber","day":1,"story":"琥珀在河谷鎮酒館順手接了趟護送草藥商人的活，回來時還哼著小調買了兩串烤肉。"}]}'
  }
  if (system.includes('居民') || user.includes('居民')) {
    return '{"npcs":[{"id":"r1","name":"巴頓","appearance":"留著棕色絡腮鬍的壯實鐵匠學徒","personality":"直爽熱心","background":"在河谷鎮土生土長"}]}'
  }
  if (system.includes('商店') || system.includes('特別商品') || user.includes('商店')) {
    return '{"specials":[{"name":"山野蜜釀","desc":"河谷鎮小店自釀的溫熱果酒","price_cc":18}],"wants":[{"name":"鐵礦石","desc":"鎮上鐵匠急缺鍛造原料","price_cc":25}]}'
  }
  if (system.includes('談判') || user.includes('談判')) {
    return '{"options":[{"label":"以長期採購誠意打動店主","attr":"cha","dc":12},{"label":"挑出貨物瑕疵順勢議價","attr":"int","dc":13}]}'
  }
  if (system.includes('JSON') || user.includes('只輸出 JSON') || system.includes('判定')) {
    return '{"degree":"success","summary":"老闆壓低聲音透露北方山路近來有商隊改道。","narrative":"酒館老闆擦著木杯壓低聲音告訴你，最近幾天往北走的商隊都改走溪谷小路了。"}'
  }
  // 預設：敘事正文 / 成人場景正文
  return '壁爐裡的木柴噼啪作響，暖黃火光把木桌與兩人的影子拉得很長。林恩撕開一塊剛烤好的麥包遞給對面的琥珀，空氣裡瀰漫著麥香與燉湯的暖意，兩人低聲商量著明日啟程的路線。'
}

describe('All game AI & Image API interfaces end-to-end integration', () => {
  let server: http.Server
  let baseURL = ''
  const hitPaths: string[] = []

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const url = req.url ?? ''
      res.setHeader('Access-Control-Allow-Origin', '*')
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS')
      res.setHeader('Access-Control-Allow-Headers', '*')
      if (req.method === 'OPTIONS') {
        res.writeHead(204)
        res.end()
        return
      }
      hitPaths.push(`${req.method} ${url}`)

      if (req.method === 'GET' && url.endsWith('/models')) {
        res.writeHead(200, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({
          object: 'list',
          data: [
            { id: 'mock-gpt-story', object: 'model' },
            { id: 'mock-judge-fast', object: 'model' },
          ],
        }))
        return
      }

      const chunks: Buffer[] = []
      req.on('data', (c) => chunks.push(c as Buffer))
      req.on('end', () => {
        const bodyText = Buffer.concat(chunks).toString('utf8')
        const body = bodyText ? JSON.parse(bodyText) as Record<string, unknown> : {}

        if (req.method === 'POST' && url.endsWith('/images/generations')) {
          res.writeHead(200, { 'Content-Type': 'application/json' })
          res.end(JSON.stringify({ data: [{ b64_json: TINY_PNG_B64 }] }))
          return
        }

        if (req.method === 'POST' && url.endsWith('/chat/completions')) {
          const msgs = (body.messages ?? []) as { role: string; content: unknown }[]
          const sysRaw = msgs.find((m) => m.role === 'system')?.content
          const sys = typeof sysRaw === 'string'
            ? sysRaw
            : Array.isArray(sysRaw)
              ? sysRaw.map((p) => (p as { text?: string }).text ?? '').join('\n')
              : ''
          const usr = String(msgs.find((m) => m.role === 'user')?.content ?? '')
          const reply = mockReplyFor(sys, usr)

          if (body.stream === false) {
            res.writeHead(200, { 'Content-Type': 'application/json' })
            res.end(JSON.stringify({
              id: 'chatcmpl-mock',
              object: 'chat.completion',
              choices: [{ index: 0, message: { role: 'assistant', content: reply }, finish_reason: 'stop' }],
              usage: { prompt_tokens: 42, completion_tokens: 28 },
            }))
            return
          }

          res.writeHead(200, {
            'Content-Type': 'text/event-stream',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          })
          // 刻意切成兩段 SSE 串流，驗證完整串流拼接
          const mid = Math.max(1, Math.floor(reply.length / 2))
          const parts = [reply.slice(0, mid), reply.slice(mid)]
          for (const part of parts) {
            res.write(`data: ${JSON.stringify({
              id: 'chatcmpl-mock',
              object: 'chat.completion.chunk',
              choices: [{ index: 0, delta: { content: part }, finish_reason: null }],
            })}\n\n`)
          }
          res.write(`data: ${JSON.stringify({
            id: 'chatcmpl-mock',
            object: 'chat.completion.chunk',
            choices: [{ index: 0, delta: {}, finish_reason: 'stop' }],
            usage: { prompt_tokens: 42, completion_tokens: 28 },
          })}\n\n`)
          res.write('data: [DONE]\n\n')
          res.end()
          return
        }

        res.writeHead(404, { 'Content-Type': 'application/json' })
        res.end(JSON.stringify({ error: { message: `Unhandled mock route: ${req.method} ${url}` } }))
      })
    })

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()))
    const addr = server.address() as AddressInfo
    baseURL = `http://127.0.0.1:${addr.port}/v1`
  })

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()))
  })

  it('passes all 20 AI & Image API interfaces through real HTTP + SSE streaming', async () => {
    const env: ApiSelfTestEnv = {
      language: 'zh-Hant',
      sourceFor: () => ({
        index: 0,
        name: '測試來源 1',
        provider: 'openai_compatible',
        ready: true,
        config: {
          apiKey: 'sk-test-local',
          model: 'mock-gpt-story',
          baseURL,
        },
      }),
      composeOptions: async () => ({
        config: defaultPromptConfig(),
        lore: [],
        budgetChars: 4000,
        language: 'zh-Hant',
        splitNarrative: true,
      }),
      image: {
        service: 'openai',
        ready: true,
        config: {
          apiKey: 'sk-test-local',
          baseURL,
          model: 'gpt-image-1',
          width: 512,
          height: 512,
          steps: 20,
          scale: 5,
          sampler: 'k_euler',
          negative: '',
          extra: '',
          workflow: '',
        },
      },
    }

    const allIds = API_TEST_CASES.map((c) => c.id)
    const results = await runAllApiTests(env, { ids: allIds })

    expect(results).toHaveLength(API_TEST_CASES.length)
    for (const r of results) {
      expect(r.status, `${r.id} (${r.name}) failed: ${r.error ?? r.summary}`).toBe('pass')
    }
    expect(hitPaths.some((p) => p.includes('/models'))).toBe(true)
    expect(hitPaths.some((p) => p.includes('/chat/completions'))).toBe(true)
    expect(hitPaths.some((p) => p.includes('/images/generations'))).toBe(true)

    const report = formatApiSelfTestReport(results)
    expect(report).toContain(`通過 ${API_TEST_CASES.length} / 失敗 0 / 跳過 0`)
  })

  it('supports non-streaming (stream: false) OpenAI-compatible APIs', async () => {
    const env: ApiSelfTestEnv = {
      language: 'zh-Hans',
      sourceFor: () => ({
        index: 0,
        name: '非串流來源',
        provider: 'openai_compatible',
        ready: true,
        config: {
          apiKey: 'sk-test-local',
          model: 'mock-gpt-story',
          baseURL,
          stream: false,
        },
      }),
      composeOptions: async () => ({
        config: defaultPromptConfig(),
        lore: [],
        budgetChars: 4000,
        language: 'zh-Hans',
        splitNarrative: true,
      }),
    }

    const r1 = await runSingleApiTest('narration', env)
    const r2 = await runSingleApiTest('judge', env)
    const r3 = await runSingleApiTest('camp_drama', env)
    expect(r1.status, r1.error).toBe('pass')
    expect(r2.status, r2.error).toBe('pass')
    expect(r3.status, r3.error).toBe('pass')
  })

  it('strips <think> reasoning tags and trailing commas cleanly across all custom parsers', () => {
    const chainObj = extractJsonObject('<think>plan {a:1}</think>\n```json\n{"title":"測試","nodes":[],}\n```') as { title: string }
    expect(chainObj.title).toBe('測試')

    const sceneObj = extractSceneJson('<think>draft {broken}</think>\n{"setting":"tavern","composition":"wide",}') as { setting: string }
    expect(sceneObj.setting).toBe('tavern')

    const leiaMood = parseLeiaMoodReply('<think>internal thought</think>\n[mood:shy]「住口！」')
    expect(leiaMood.mood).toBe('shy')
    expect(leiaMood.text).toBe('「住口！」')

    const leiaEval = parseLeiaPersuasionJson('<think>{x}</think>{"dcDelta":-3,"rationale":"合理","successMood":"smile","successReply":"好","failMood":"angry","failReply":"不",}', '說服')
    expect(leiaEval.source).toBe('ai')
    expect(leiaEval.dcDelta).toBe(-3)
  })

  it('surfaces real AI errors instead of silently swallowing them in campNightAi', async () => {
    const { state } = buildApiTestSandbox()
    const plan = planCampNight(state)
    const drama = await generateCampNightDrama({
      state,
      place: 'inn',
      plan,
      language: 'zh-Hant',
      scriptAi: {
        ready: true,
        provider: 'openai_compatible',
        config: { apiKey: 'sk-bad', model: 'bad', baseURL: 'http://127.0.0.1:1/v1' },
      },
      proseAi: {
        ready: true,
        provider: 'openai_compatible',
        config: { apiKey: 'sk-bad', model: 'bad', baseURL: 'http://127.0.0.1:1/v1' },
      },
    })
    expect(drama.source).toBe('rules')
    expect(drama.aiErrors?.length).toBeGreaterThan(0)
  })
})
