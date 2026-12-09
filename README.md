# Hearthfire Legends — 埃隆迪亚大陆（炉火传说）

> 当前版本：**Hearthfire Legends v0.5.9** ｜ 🌐 **[在线直接游玩](https://zhangxuezhongsheng-spec.github.io/hearth-chronicle/)** ｜ 📦 **[下载 Windows 桌面本体](https://github.com/zhangxuezhongsheng-spec/hearth-chronicle/releases)**

以 UI 操作数值、探索世界与战术战棋为核心的奇幻 RPG 游戏。所有规则、数值、骰子与战斗结算均由游戏引擎严格处理；每次行动、事件或战斗结束后，引擎会生成结构化战报，可选交给 AI 改写成细腻的剧情经过（**AI 完全可选，关闭后也能完整游玩**）。游戏支持桌面端独立运行、浏览器端游玩与手机端局域网自适应畅玩，整个世界的怪物、物品、装备、NPC、技能、任务与世界书都可以在游戏内自由定制，或打包为「世界包」分享。

![埃隆迪亚大陆地图](assets/map/elondia-map.webp)

---

## 如何开始游玩

### 1. 桌面版（Windows 推荐）

- 在程序根目录双击 `埃隆迪亚大陆.exe` 或 `启动游戏.bat` 即可直接游玩，无需安装 Node.js 或配置环境。
- 存档与设置保存在独立的 `player-data/` 目录中，更新程序不会丢失存档。

### 3. 安卓 APK（提供离线完整版 & 轻量在线版，两版可共存）

前往 **[Releases](https://github.com/zhangxuezhongsheng-spec/hearth-chronicle/releases)**（或仓库 **[Actions → Build Android APKs](https://github.com/zhangxuezhongsheng-spec/hearth-chronicle/actions/workflows/android-apk.yml)** 产物区）任选一版安装：
- **离线完整版（Hearthfire-Legends-v0.5.1-Android.apk，约 151 MB，推荐）**：全部立绘、手绘图标、字体与 3D 素材离线打包，**免梯子、断网也能流畅玩**，仅开 AI 时联网。
- **轻量在线版（Hearthfire-Legends-v0.5.1-Android-Lite.apk，约 4 MB）**：直连 GitHub Pages 在线端，体积极小且网页更新自动同步（独立包名 com.hearthfire.legends.lite，可与离线版同机共存）。

### 4. 手机端局域网游玩

- 在程序根目录运行 `启动手机网页端.bat`（启动内置的 `mobile-web-server.mjs`，默认端口 `8473`）。
- 手机连接同一 Wi-Fi，打开终端显示的局域网地址（如 `http://192.168.x.x:8473/`）即可在移动端竖屏畅玩，内置移动端适配布局、离线静态资源与高清 3D 战斗视角优化。

### 5. 从源码本地运行 / 构建

需要 **Node.js 22.18+（或 24.12+）**、**Git** 与 **pnpm 11**（亦可使用 npm）：

```bash
git clone https://github.com/zhangxuezhongsheng-spec/hearth-chronicle.git
cd hearth-chronicle
pnpm install
pnpm dev               # 启动开发服务器（默认 http://localhost:5173）
pnpm build             # 类型检查（vue-tsc）+ 生产构建到 dist/
pnpm preview           # 本地预览构建产物
```

- 也可以把 `dist/` 目录部署到任意静态网页服务器（相对路径开箱即用）。
- 如遇到未开启 CORS 的第三方 OpenAI 兼容中转站，可在「设置 → 模型」中开启本机转发功能（桌面版 / `pnpm dev` / `pnpm preview` / 本地服务器均支持）。

### 上手提示

- 首页点击「开新游戏」可自定义种族、职业、属性、特质、开局出身（含「一贫如洗」灰石堡越狱序章等）与建角装备预算；不确定的选项保持默认即可立刻启程。
- **AI 叙事完全可选**：不填写 API Key 也能正常游玩，系统会自动展示清晰的结构化战报与事件简述。如需 AI 描写，在「⚙️ 设置」中填入自己的 API Key（仅保存在本地，直连你指定的服务商）。
- 支持**简体中文 / 繁体中文**界面切换，AI 输出语言也可独立配置（见 [`docs/I18N.md`](docs/I18N.md)）。
- 除你主动配置的 AI 服务外，游戏本身不连接任何外部服务器，字型与全部素材均随程序本地打包。

---

## 核心特色与界面体验

### 3D 世界大地图与动态世界
- **3D 互动大陆（WorldAtlas3D）**：3.2× 缩放比例的 3D 地形、3 级 LOD 细节切换、东海群岛与完整路网；支持道路步进移动、快速旅行、动态跨城 NPC 旅人可视化，以及旅途浮窗日志与抵达后的统一叙事汇总。
- **活态城镇与固定人口**：33 座聚落各自拥有固定居民名单与作息轨迹，NPC 会随时间在街道、酒馆、商店与室内地图间真实移动；开局自动从本地居民中分配店主与公会职员。
- **迷雾探索与野外营地**：城镇为精心绘制的固定格子地图，近郊、地下城与特殊地图带有战争迷雾与光照机制；支持点击自动寻路（遇敌、事件或障碍自动停步）、野外扎营与长休。

### 7×12 战术战棋与高清 3D 桌面战斗
- **战术格子战棋 + 3D 沙盘视图**：支持 2D 战术视图与高清抗锯齿 3D 桌面沙盘战斗视图（动态高 DPR + 2048 软阴影 + 各向异性过滤），搭配 3D 物理骰子投掷反馈。
- **《博德之门 3》风格悬停预判**：选中攻击或技能悬停目标时，实时精准预判**命中率、暴击率、伤害上下限、高低差优劣势、半掩体 +2、贴脸远程劣势、侧背夹击增伤（侧翼 +30% / 背击 +50%）、借机攻击威胁、元素抗性/弱点与重甲防御提示**。
- **联手作战与便捷体验**：最多 4 名可控队员同场作战，野外遭遇战支持附近友好冒险者作为绿名盟友自动联手；面对远低于自身等级的弱敌支持过级快速跳过结算。

### 传统 D&D 四档护甲与防御体系
- **职业护甲与武器熟练度**：护甲与盾牌划分为 **重甲 / 中甲 / 轻甲 / 布甲与无甲 / 轻盾 / 盾牌**（战士、圣骑士、牧师精通全甲与全盾；游侠、野蛮人、德鲁伊精通中甲与轻甲；游荡者、吟游诗人精通轻甲与轻盾；法师、武僧、仙术师仅限布甲与无甲；比基尼铠甲归类轻甲；日常时装不限职业）。
- **D&D 正统护甲防御（AC 逻辑 + 灵巧上限）**：
  - **重甲（板甲、板条甲、步人甲）**：自带高额基础护甲防、**不吃灵巧修正（`dex_cap: 0`）**，低敏力量/信仰前排照样硬顶防线，挡下攻击时触发 **「铁甲弹开攻击！」** 战报反馈，附带物理抗性、适度物理减伤与高仇恨（弱点为雷电与法术豁免）。
  - **中甲（链甲、胸甲、鳞甲、半身板甲）**：中高基础护甲防 + **灵巧上限 `+1`（`dex_cap: 1`）**，兼顾机动与防御。
  - **轻甲（皮甲、镶钉皮甲、游侠风衣、比基尼铠甲）与无甲武僧**：不设灵巧上限，吃满灵巧回避加值与回避骰下限，主打灵活闪避与暴击输出。
  - **布甲（法师袍、大法师法袍、仙道法衣、神官圣袍等）**：物理防御与减伤垫底、带负仇恨，换取高额**命中、伤害、暴击、豁免加成**与元素/心灵/死灵抗性。

### AI 叙事与辅助能力（全部可独立开关）
- **AI 细节描写**：事件、行动或战斗结束后流式生成详细剧情；不满意时可在日志中点击「↶ 回退」（最多 5 步）重掷重来。
- **AI 自由判定**：自由输入想做的事，先由引擎掷骰，再由 AI 结合结果裁定成败并书写经过（数值影响由引擎限制在合理范围内）。
- **AI 世界设计**：可选让 AI 生成特色居民、特别商品与谈判选项。
- **多模型来源分派**：支持 Anthropic、OpenAI、Google Gemini、Google Vertex AI 及各类 OpenAI 兼容服务（DeepSeek、阿里云百炼、智谱、Moonshot、OpenRouter、Ollama 等），可配置多个模型源按功能分派，并记录每条日志的 token 消耗。
- **角色立绘与插图**：支持接入绘图服务（OpenAI、NovelAI、ComfyUI）生成角色形象，也支持本地自由上传替换。

---

## 游戏内容总览

**角色与成长（Lv.1–Lv.30）**
- **9 大种族**：人类、精灵、矮人、魔族、猫魅族、玉璘族、化龙族、灵狐族、人马族（各具专属种族特质与外形适配）。
- **12 个战斗职业 + 普通人**：战士、野蛮人、圣骑士、游侠、游荡者、武僧、吟游诗人、牧师、德鲁伊、法师、**武夫**、**仙术师**（以及无法战斗的普通人开局）。
- **深度构筑体系**：
  - **12 套职业专属被动机制**（`data/rules/class_passives.json`）与**副职业解锁体系**。
  - **376 项技能、法术与戏法**（含 Lv.21–30 各职业专属神话终极技）、**8 条技能专精与进化路线**（`data/rules/skill_tracks.json`）。
  - **59 种特质与缺陷**、**10 种秘药**（`data/rules/elixirs.json`）、**刺青与誓约印记**（11 个部位、32 种图样）。

**装备、工艺与经济**
- **2,334 种物品**：由 **323 种装备底材 × 45 种材料（T1–T7）**、稀有度与附魔构成，涵盖 23 种武器类型与 21 种护甲类型，配备手绘暗黑奇幻风格 WebP 图标。
- **24 格装备栏**：16 个常规栏位（主手、副手、头、上身、下身、手腕、鞋、腰带、首饰、双戒、双穿孔、腿饰、内衣、内裤）+ 8 个额外饰品栏。
- **12 种装备战斗触发词条 & 6 套 2 件套套装**（`data/rules/gear_triggers.json`），支持铁匠打造注魔、委托打造、炼金、烹饪与自创配方。
- **15 类城镇设施与商店**：杂货店、铁匠铺、裁缝店、珠宝店、魔法物品店、神殿、酒馆、情报商、流浪商人等，支持杀价、长期折扣谈判与白鹳币统一经济体系。

**世界、怪物与任务**
- **8 大地区**：中央平原与丘陵地带、北境群山、南境枯萎荒原、古树森林、东海群岛、西部荒野、炎华南域、炎华北原。
- **33 座聚落**（含白银堡）、**30 座地下城**（浅层/中层/深层/底层/深渊）、**122 个城镇地标**、**88 张特殊地图**、**257 位固定 NPC**。
- **754 种怪物**：涵盖普通怪、精英怪、地下城层主、**32 座聚落专属世界 Boss** 与 **5 位神话级世界 Boss**；首领拥有 **7 套 Boss 原型机制、多阶段切换与相位护盾破防震荡**（`data/rules/boss_mechanics.json`）。
- **674 条剧情与任务链**：包含一贫如洗序章、龙灾与阵营史诗主线、同伴剧情、公会 F–S 级委托与旅途/城镇动态事件。

**城镇生活与人际**
- 买房、室内家具摆放、同居、家园休息与园艺；各类城镇设施打工；声望、目击警戒与通缉机制。
- 酒馆雇佣、组队同行、聊天、送礼、关系演化与冒险记忆检索；支持在「设置 → 内容筛选」中自由开关偏好内容（注：旧版欲望战斗系统已移除）。

**存档与自定义规则**
- 多档位存档、快速存读档（F8 / Ctrl+S / F9）、长休与抵达自动存档、读档前自动备份与 JSON 导入导出。
- 每个存档可独立配置难度（故事/简单/普通/困难/史诗/自定义）、战败掉落、经验与报酬倍率、袭击/事件频率、委托期限与时间流逝速度。

---

## 世界自定义与扩展

- **🌍 世界管理**：支持创建多套独立世界，自由增删改怪物、物品、装备底材/材料、技能、状态、特质、刺青、地标、特殊地图、商店、固定 NPC、任务链与事件，支持自定义上传图标并一键恢复默认（见 [`docs/CONTENT_EDITOR.md`](docs/CONTENT_EDITOR.md)）。
- **🧩 提示词与世界书**：可编辑文风、叙事与判定提示词，原生支持 SillyTavern 格式世界书导入导出，并打包成「世界包」分享。
- **世界生成指南**：见 [`worldgen/README.md`](worldgen/README.md)，提供给玩家或 AI Agent 的完整造世界规范与校验工具。

---

## 开发与测试命令

```bash
pnpm dev                     # 启动 Vite 开发服务器（http://localhost:5173）
pnpm type-check              # 运行 vue-tsc 完整类型检查
pnpm build                   # 类型检查 + 构建到 dist/
pnpm test:unit --run         # 运行单元测试
pnpm test:unit --run src/__tests__/classArmorProficiency.spec.ts  # 运行指定测试文件
```

- 桌面版同步构建：在项目外层目录运行 `build-desktop.ps1`，自动构建 `source`、备份旧版 `dist` 并同步到桌面端 `resources/app/dist/`（绝不修改 `player-data/`）。
- 测试按 `vitest.config.ts` 自动分为 `shared`（纯引擎共享加载）与 `isolated`（含 Pinia / 组件挂载 / `vi.mock`）两个工程并行执行。

---

## 文档与数据目录

| 路径 | 说明 |
|---|---|
| [`docs/README.md`](docs/README.md) | **文档地图**：所有设计文档的层级、依赖与索引 |
| [`docs/GAME_DESIGN.md`](docs/GAME_DESIGN.md) | 设计总纲：核心原则、游戏循环、报告格式与 AI 管线 |
| [`docs/COMBAT_SYSTEM.md`](docs/COMBAT_SYSTEM.md) | 战斗系统：战棋规则、命中/防御、减伤与状态 |
| [`docs/I18N.md`](docs/I18N.md) | 界面与 AI 输出的简繁体切换机制 |
| [`docs/PROMPTS.md`](docs/PROMPTS.md) | AI 模型来源配置、提示词结构与本机转发 |
| [`docs/CONTENT_EDITOR.md`](docs/CONTENT_EDITOR.md) | 世界编辑器与世界包说明 |
| [`docs/SAVES.md`](docs/SAVES.md) | 存档格式、回退机制与自定义规则 |
| [`worldgen/`](worldgen/README.md) | 世界生成指南、模板与校验脚本 |
| [`CHANGELOG.md`](CHANGELOG.md) | 版本更新记录 |
| [`schemas/report.schema.json`](schemas/report.schema.json) | 事件报告 JSON Schema（示例见 [`examples/reports/`](examples/reports/)） |
| [`data/world/`](data/world/) | 地理路线、城镇地图、近郊、地标、88 张特殊地图与 257 位固定 NPC |
| [`data/rules/`](data/rules/) | 职业/被动、376 项技能与专精、754 种怪物与首领机制、2,334 种物品与 D&D 护甲、674 条剧情与经济/城镇系统 |
| [`data/worldbook/elondia.worldbook.json`](data/worldbook/elondia.worldbook.json) | 原始世界书（SillyTavern 格式） |

---

## 背景音乐署名与致谢

本项目 `public/audio/bgm/` 中的 12 首多地区与多情境背景音乐采用真实原声乐器实录曲目，依据 **Creative Commons: By Attribution 4.0 (CC BY 4.0)** 协议使用：

- *"Folk Round"*, *"Lord of the Land"*, *"Clenched Teeth"*, *"Volatile Reaction"*, *"Midnight Tale"*, *"Achaidh Cheide"*, *"Willow and the Light"*, *"Galway"*, *"Mystery Bazaar"*, *"Fireflies and Stardust"*, *"Guzheng City"*, *"Shenyang"*
- Music by **Kevin MacLeod** ([incompetech.com](https://incompetech.com))
- Licensed under [Creative Commons: By Attribution 4.0 License](https://creativecommons.org/licenses/by/4.0/)
