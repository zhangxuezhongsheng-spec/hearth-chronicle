<script setup lang="ts">
// 《博德之門 3》風格滑鼠跟隨戰術預判浮窗：
// - 攻擊／技能懸停：顯示預計傷害區間、雙段視覺化血條預覽（保底剩餘＋預計扣血區間）、剩餘 HP、擊殺提示、命中率、優劣勢與半掩體標籤。
// - AOE 地格懸停：彙總顯示範圍內所有目標的傷害與血條預覽。
// - 移動懸停：顯示消耗格數、困難地形、落點半掩體；若會觸發借機攻擊則彈出極醒目紅底閃爍警報！
// - 超距／擋視線懸停：直接告知差距格數或障礙阻擋原因。
import { computed } from 'vue'
import { FACING_NAME, moveRangeFor, weaponRangeOf, type Combatant } from '@/engine/combat'
import { abilityDef, damageTypeName, describeStatus, monsterTraits, statusDef } from '@/engine/data'
import { unitAffinityTags, type BlockedPreview, type MovePreview, type TargetPreview } from '@/engine/combatPreview'

export type HoverTipData =
  | { mode: 'target'; title: string; subtitle?: string; preview: TargetPreview }
  | { mode: 'aoe'; title: string; subtitle?: string; previews: TargetPreview[] }
  | { mode: 'move'; preview: MovePreview }
  | { mode: 'blocked'; title: string; targetName: string; blocked: BlockedPreview }
  | { mode: 'unit'; unit: Combatant; shownHp: number; threatened: boolean }

const props = defineProps<{
  tip: HoverTipData | null
  x: number
  y: number
}>()

const unitAffinities = computed(() => (props.tip?.mode === 'unit' ? unitAffinityTags(props.tip.unit) : []))

const posStyle = computed(() => {
  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280
  const vh = typeof window !== 'undefined' ? window.innerHeight : 720
  const estW = 300
  const estH = props.tip?.mode === 'aoe' ? 300 : props.tip?.mode === 'unit' ? 275 : 220
  const left = props.x + 18 + estW > vw - 10 ? Math.max(8, props.x - estW - 14) : props.x + 18
  const top = props.y + 14 + estH > vh - 10 ? Math.max(8, props.y - estH - 10) : props.y + 14
  return { left: `${left}px`, top: `${top}px` }
})

const pct = (v: number, max: number) => `${max > 0 ? Math.max(0, Math.min(100, (v / max) * 100)) : 0}%`
</script>

<template>
  <Teleport to="body">
    <div v-if="tip" class="bg3-tip" :class="[`m-${tip.mode}`, { danger: tip.mode === 'move' && tip.preview.provokers.length > 0 }]" :style="posStyle" aria-hidden="true">
      <!-- 1. 單體攻擊／技能／推擠／治療預判 -->
      <template v-if="tip.mode === 'target'">
        <div class="t-head">
          <div>
            <div class="t-title">{{ tip.title }}</div>
            <div v-if="tip.subtitle" class="t-sub">{{ tip.subtitle }}</div>
          </div>
          <div v-if="tip.preview.hitChance !== undefined" class="chance-box" :class="{ high: tip.preview.hitChance >= 75, low: tip.preview.hitChance < 45 }">
            <span class="c-num">{{ tip.preview.hitChance }}%</span>
            <span class="c-lbl">命中</span>
          </div>
          <div v-else-if="tip.preview.saveInfo" class="chance-box">
            <span class="c-num">{{ tip.preview.saveInfo.failChance }}%</span>
            <span class="c-lbl">破豁免</span>
          </div>
          <div v-else-if="tip.preview.shoveInfo" class="chance-box">
            <span class="c-num">{{ tip.preview.shoveInfo.successChance }}%</span>
            <span class="c-lbl">推擠</span>
          </div>
        </div>

        <!-- 目標可視化雙段血條圖 -->
        <div class="hp-preview">
          <div class="hp-row">
            <span class="hp-name">{{ tip.preview.targetName }}</span>
            <span class="hp-cur">HP {{ tip.preview.hp }} / {{ tip.preview.maxHp }}<template v-if="tip.preview.tempHp"> (+{{ tip.preview.tempHp }})</template></span>
          </div>

          <div class="hp-bar-visual" :class="tip.preview.kind">
            <template v-if="tip.preview.kind === 'heal'">
              <span class="seg heal-proj" :style="{ width: pct(tip.preview.remainMax, tip.preview.maxHp) }" />
              <span class="seg cur-hp" :style="{ width: pct(tip.preview.hp, tip.preview.maxHp) }" />
            </template>
            <template v-else>
              <!-- 目前血量（預計扣血段：閃爍紅橙斜紋） -->
              <span class="seg dmg-loss" :style="{ width: pct(tip.preview.hp, tip.preview.maxHp) }" />
              <!-- 最小傷害後預計剩餘上限 -->
              <span class="seg mid-hp" :style="{ width: pct(tip.preview.remainMax, tip.preview.maxHp) }" />
              <!-- 最大傷害後保底剩餘血量 -->
              <span class="seg safe-hp" :style="{ width: pct(tip.preview.remainMin, tip.preview.maxHp) }" />
            </template>
          </div>

          <div class="hp-after">
            <template v-if="tip.preview.kind === 'heal'">
              <span class="heal-txt">預計治療 +{{ tip.preview.healMin }} ~ {{ tip.preview.healMax }}</span>
              <span>回復後 {{ tip.preview.remainMin }} ~ {{ tip.preview.remainMax }} HP</span>
            </template>
            <template v-else-if="tip.preview.damageMax > 0">
              <span class="dmg-txt">預計傷害 <b>{{ tip.preview.damageMin }} ~ {{ tip.preview.damageMax }}</b><template v-if="tip.preview.damageType">（{{ tip.preview.damageType }}）</template></span>
              <span class="rem-txt">剩餘 <b>{{ tip.preview.remainMin }} ~ {{ tip.preview.remainMax }}</b> HP</span>
            </template>
            <template v-else>
              <span class="muted">無直接傷害（控制／增益效果）</span>
            </template>
          </div>
        </div>

        <div v-if="tip.preview.critChance" class="meta-line">
          <span>幸運一擊機率 <b>{{ tip.preview.critChance }}%</b>（傷害骰 ×2）</span>
        </div>

        <div v-if="tip.preview.statuses.length" class="status-line">
          附加狀態：<span>{{ tip.preview.statuses.join('、') }}</span>
        </div>

        <div v-if="tip.preview.tags.length" class="tag-list">
          <span v-for="(tg, i) in tip.preview.tags" :key="i" class="ptag" :class="`k-${tg.kind}`">{{ tg.text }}</span>
        </div>
      </template>

      <!-- 2. AOE 多目標範圍預覽 -->
      <!-- 2. AOE 範圍總覽 -->
      <template v-else-if="tip.mode === 'aoe'">
        <div class="t-head">
          <div>
            <div class="t-title">{{ tip.title }}</div>
            <div class="t-sub">{{ tip.subtitle || `範圍內共 ${tip.previews.length} 個目標` }}</div>
          </div>
          <span class="aoe-badge">{{ tip.previews.length }} 目標</span>
        </div>
        <div v-if="tip.previews.some((p) => p.friendlyFire)" class="ff-alert">
          ⚠ 警告：範圍內包含 {{ tip.previews.filter((p) => p.friendlyFire).length }} 名友軍，將觸發友方傷害檢定！
        </div>
        <div v-if="tip.previews.length === 0" class="muted small-msg">此範圍內目前沒有目標</div>
        <div v-else class="aoe-list">
          <div v-for="p in tip.previews.slice(0, 6)" :key="p.targetId" class="aoe-item" :class="{ ff: p.friendlyFire }">
            <div class="hp-row">
              <span class="hp-name">
                <span v-if="p.friendlyFire" class="ff-mini">友傷</span>{{ p.targetName }}
                <span v-if="p.affinity" class="aff-mini" :class="`aff-${p.affinity.kind}`">{{ p.affinity.label }}</span>
              </span>
              <span v-if="p.damageMax > 0" class="dmg-txt">{{ p.damageMin }}~{{ p.damageMax }} 傷</span>
              <span v-else-if="p.healMax > 0" class="heal-txt">+{{ p.healMin }}~{{ p.healMax }}</span>
              <span v-if="p.canKill" class="kill-mini">💀 擊殺</span>
            </div>
            <div class="hp-bar-visual mini" :class="p.kind">
              <template v-if="p.kind === 'heal'">
                <span class="seg heal-proj" :style="{ width: pct(p.remainMax, p.maxHp) }" />
                <span class="seg cur-hp" :style="{ width: pct(p.hp, p.maxHp) }" />
              </template>
              <template v-else>
                <span class="seg dmg-loss" :style="{ width: pct(p.hp, p.maxHp) }" />
                <span class="seg safe-hp" :style="{ width: pct(p.remainMin, p.maxHp) }" />
              </template>
            </div>
            <div class="aoe-rem">
              HP {{ p.hp }}/{{ p.maxHp }} → 預計剩餘 {{ p.remainMin }}~{{ p.remainMax }}
              <template v-if="p.friendlyFire && p.saveInfo">（{{ p.saveInfo.attrName }}豁免未過 {{ p.saveInfo.failChance }}%）</template>
            </div>
          </div>
        </div>
      </template>

      <!-- 3. 移動預判（借機攻擊醒目警報！） -->
      <template v-else-if="tip.mode === 'move'">
        <div v-if="tip.preview.provokers.length > 0" class="oa-alert">
          <div class="oa-head">⚠ 警告：將觸發借機攻擊！</div>
          <div v-for="foe in tip.preview.provokers" :key="foe.id" class="oa-row">
            <strong>{{ foe.name }}</strong>：免費近戰反擊（命中 {{ foe.hitChance }}%，預計 <b>{{ foe.dmgMin }}~{{ foe.dmgMax }}</b> 傷害）
          </div>
          <div class="oa-tip">💡 先使用「脫離（1 AP）」即可安全離開，不吃借機！</div>
        </div>

        <div class="move-meta">
          <span>移動消耗：<b>{{ tip.preview.cost }}</b> 格</span>
          <span class="muted">移動後剩餘 {{ tip.preview.moveLeft }} 格</span>
        </div>

        <div class="tag-list">
          <span v-if="tip.preview.hasDifficult" class="ptag k-warn">〰️ 經過困難地形（2 倍移動消耗）</span>
          <span v-if="tip.preview.gainsCover" class="ptag k-adv">🛡 落點可獲半掩體（遠程迴避 +2）</span>
          <span v-if="tip.preview.entersThreat" class="ptag k-dis">⚔ 進入敵方近戰威脅區（遠程將受劣勢）</span>
        </div>
      </template>

      <!-- 4. 超出射程／被遮蔽提示 -->
      <template v-else-if="tip.mode === 'blocked'">
        <div class="t-head">
          <div class="t-title blocked-t">✕ 無法施放：{{ tip.title }}</div>
        </div>
        <div class="small-msg">目標：<strong>{{ tip.targetName }}</strong></div>
        <div class="blocked-reason">{{ tip.blocked.reason }}</div>
      </template>

      <!-- 5. 滑鼠懸停棋子查看單位狀態卡（僅在滑鼠移到棋子上時顯示） -->
      <template v-else-if="tip.mode === 'unit'">
        <div class="t-head">
          <div>
            <div class="t-title">
              {{ tip.unit.name }}
              <span class="u-side" :class="tip.unit.side === 'enemy' ? 'enemy' : tip.unit.autoAlly ? 'ally' : 'party'">
                {{ tip.unit.side === 'enemy' ? '敵方' : tip.unit.autoAlly ? '友軍・自動' : '我方' }}
              </span>
            </div>
            <div class="t-sub">
              Lv.{{ tip.unit.level }}・面朝 {{ FACING_NAME[tip.unit.facing ?? (tip.unit.side === 'party' ? 'E' : 'W')] }}・移動 {{ tip.unit.moveLeft ?? 0 }}/{{ tip.unit.moveMax ?? moveRangeFor(tip.unit.attrs.dex) }}・射程 {{ weaponRangeOf(tip.unit) }}
            </div>
          </div>
          <span class="u-init">先攻 {{ tip.unit.initiative }}</span>
        </div>

        <div class="hp-preview">
          <div class="hp-row">
            <span class="hp-name">生命</span>
            <span class="hp-cur">
              {{ tip.shownHp }} / {{ tip.unit.maxHp }}
              <template v-if="tip.unit.tempHp"> <b style="color:#8fd9ff">+{{ tip.unit.tempHp }} 護盾</b></template>
              <template v-if="tip.unit.side === 'party'">・{{ tip.unit.ap }}/{{ tip.unit.apMax }} AP</template>
            </span>
          </div>
          <div class="hp-bar-visual mini">
            <span class="seg" :class="tip.unit.side === 'enemy' ? 'dmg-loss' : 'cur-hp'" :style="{ width: pct(tip.shownHp, tip.unit.maxHp) }" />
          </div>
        </div>

        <div class="tag-list">
          <span v-if="tip.threatened" class="ptag k-warn">⚠ 近戰威脅中</span>
          <span v-if="tip.unit.disengaged" class="ptag k-adv">已脫離（免疫借機）</span>
          <span v-if="tip.unit.concentration" class="ptag k-info">專注：{{ abilityDef(tip.unit.concentration).name }}</span>
          <span v-if="tip.unit.side === 'enemy'" class="ptag k-info">{{ damageTypeName(tip.unit.weapon.type) }}攻擊</span>
          <span
            v-for="tr in tip.unit.traits ?? []"
            :key="tr"
            class="ptag k-info"
          >{{ monsterTraits.traits[tr]?.name ?? tr }}</span>
        </div>

        <div v-if="tip.unit.side === 'enemy' || unitAffinities.length" class="u-affinities">
          <div class="u-st-head">弱點與抗性</div>
          <div v-if="unitAffinities.length" class="tag-list">
            <span
              v-for="af in unitAffinities"
              :key="af.type"
              class="ptag"
              :class="af.kind === 'weak' ? 'k-weak' : af.kind === 'immune' ? 'k-immune' : 'k-resist'"
            >
              {{ af.kind === 'weak' ? '🔥 ' : af.kind === 'immune' ? '⛔ ' : '🛡 ' }}{{ af.label }}
            </span>
          </div>
          <div v-else class="small-msg muted">無特殊弱點或抗性</div>
        </div>

        <div class="u-statuses">
          <div class="u-st-head">目前狀態</div>
          <div v-if="!tip.unit.statuses.length" class="small-msg muted">無異常或增益狀態</div>
          <div v-else class="u-st-list">
            <div v-for="st in tip.unit.statuses" :key="st.id" class="u-st-row" :class="statusDef(st.id).kind">
              <b>{{ statusDef(st.id).name }}</b>
              <span class="u-st-turns">{{ st.turns < 99 ? `剩 ${st.turns} 回合` : '常駐' }}</span>
              <span class="u-st-desc">{{ describeStatus(statusDef(st.id)) }}</span>
            </div>
          </div>
        </div>
      </template>
    </div>
  </Teleport>
</template>

<style scoped>
.bg3-tip {
  position: fixed;
  z-index: 95;
  width: 288px;
  pointer-events: none;
  padding: 10px 12px;
  border-radius: 7px;
  background: linear-gradient(180deg, rgba(28, 22, 18, 0.97), rgba(16, 12, 10, 0.97));
  border: 1.5px solid #d4a656aa;
  box-shadow: 0 12px 30px rgba(0, 0, 0, 0.85), inset 0 0 16px rgba(212, 166, 86, 0.12);
  color: #efe5d4;
  font-size: 12.5px;
  line-height: 1.45;
  display: grid;
  gap: 8px;
}

.bg3-tip.danger {
  border: 2px solid #ff4d42;
  box-shadow: 0 0 22px rgba(255, 68, 56, 0.65), 0 12px 30px rgba(0, 0, 0, 0.9);
}

.t-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  border-bottom: 1px solid #ffffff1a;
  padding-bottom: 6px;
}
.t-title { font-size: 14px; font-weight: 800; color: #ffe094; }
.t-title.blocked-t { color: #ff8e85; }
.t-sub { font-size: 11.5px; color: #b8aa94; }

.chance-box {
  flex: none;
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 3px 8px;
  border-radius: 4px;
  background: #2b2218;
  border: 1px solid #e0b35c77;
  line-height: 1.1;
}
.chance-box.high { border-color: #63e084aa; background: #16301d; }
.chance-box.low { border-color: #e66155aa; background: #361715; }
.c-num { font-size: 15px; font-weight: 800; color: #fff4d6; }
.chance-box.high .c-num { color: #8ff5a8; }
.chance-box.low .c-num { color: #ff9a90; }
.c-lbl { font-size: 10px; color: #c9bca6; }

.hp-preview { display: grid; gap: 5px; }
.hp-row { display: flex; justify-content: space-between; align-items: center; gap: 6px; }
.hp-name { font-weight: 700; color: #fff2dc; }
.hp-cur { font-size: 11.5px; color: #cfc2ac; }

/* 雙段視覺化血條預覽圖 */
.hp-bar-visual {
  position: relative;
  height: 12px;
  border-radius: 3px;
  background: #1a1210;
  border: 1px solid #ffffff2b;
  overflow: hidden;
  box-shadow: inset 0 1px 3px #000c;
}
.hp-bar-visual.mini { height: 8px; }

.hp-bar-visual .seg {
  position: absolute;
  left: 0;
  top: 0;
  bottom: 0;
  transition: width 0.12s ease;
}
/* 閃爍斜紋預計扣血段 */
.seg.dmg-loss {
  background: repeating-linear-gradient(
    -45deg,
    #ff6b4a,
    #ff6b4a 5px,
    #b5271d 5px,
    #b5271d 10px
  );
  animation: hp-pulse 0.9s ease-in-out infinite;
}
/* 最小傷害後的可能剩餘段（半透明暗紅） */
.seg.mid-hp {
  background: rgba(235, 130, 82, 0.55);
}
/* 最大傷害後的保底剩餘血量（實心鮮紅） */
.seg.safe-hp {
  background: linear-gradient(180deg, #5fd475, #33994a);
}
/* 治療預覽段 */
.seg.heal-proj {
  background: repeating-linear-gradient(-45deg, #6bf58e, #6bf58e 5px, #2e9e4c 5px, #2e9e4c 10px);
  animation: hp-pulse 0.9s ease-in-out infinite;
}
.seg.cur-hp {
  background: linear-gradient(180deg, #56c26b, #2f8541);
}

@keyframes hp-pulse {
  0%, 100% { opacity: 0.95; }
  50% { opacity: 0.52; }
}

.hp-after {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 6px;
  font-size: 12px;
}
.dmg-txt { color: #ff9c8a; }
.dmg-txt b { color: #ffd085; font-size: 13.5px; }
.rem-txt { color: #e2d6c1; }
.rem-txt b { color: #fff6e6; }
.heal-txt { color: #8af5a3; font-weight: 700; }

.meta-line, .status-line {
  font-size: 11.5px;
  color: #cbbda6;
}
.status-line span { color: #d8a3ff; font-weight: 700; }

.tag-list {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.ptag {
  font-size: 11px;
  padding: 2px 6px;
  border-radius: 3px;
  border: 1px solid #ffffff22;
  background: #241d18;
}
.ptag.k-adv { border-color: #57d67888; background: #14301d; color: #9af7b0; }
.ptag.k-dis { border-color: #ef5b5099; background: #3b1514; color: #ffa39b; }
.ptag.k-warn { border-color: #f0ad4e99; background: #3b290f; color: #ffd48a; }
.ptag.k-info { border-color: #6cb4f577; background: #142638; color: #b5dcff; }
.ptag.k-kill { border-color: #ffcf4d; background: #472014; color: #ffe57a; font-weight: 800; }
.ptag.k-weak { border-color: #6ce88b99; background: #13341d; color: #9cf8b3; font-weight: 700; }
.ptag.k-resist { border-color: #84a8d988; background: #172336; color: #b8d3f6; }
.ptag.k-immune { border-color: #ff665c99; background: #411515; color: #ffb3ad; font-weight: 700; }
.u-affinities { display: grid; gap: 4px; padding-top: 4px; border-top: 1px solid #ffffff16; }
.aff-mini {
  display: inline-block;
  margin-left: 4px;
  padding: 0 5px;
  border-radius: 3px;
  font-size: 10px;
  font-weight: 800;
  vertical-align: 1px;
}
.aff-mini.aff-weak { background: #164023; border: 1px solid #67e888; color: #a8ffbe; }
.aff-mini.aff-resist { background: #192942; border: 1px solid #7ea6de; color: #c4dcff; }
.aff-mini.aff-immune { background: #4b1717; border: 1px solid #ff6b61; color: #ffc2bd; }

/* AOE 列表 */
.aoe-badge {
  padding: 2px 7px;
  border-radius: 3px;
  background: #471c18;
  border: 1px solid #f0655b;
  color: #ffb8b0;
  font-weight: 700;
  font-size: 11.5px;
}
.aoe-list { display: grid; gap: 7px; }
.aoe-item { display: grid; gap: 3px; }
.aoe-item.ff {
  padding: 4px 6px;
  border-radius: 4px;
  background: #3d1610;
  border: 1px solid #ff6d4799;
}
.ff-alert {
  padding: 5px 8px;
  border-radius: 4px;
  background: linear-gradient(90deg, #5e170e, #3f100a);
  border: 1px solid #ff6b45;
  color: #ffe285;
  font-size: 11.5px;
  font-weight: 800;
  animation: oa-glow 1.1s ease-in-out infinite;
}
.ff-mini {
  display: inline-block;
  margin-right: 4px;
  padding: 0 4px;
  border-radius: 2px;
  background: #c9381f;
  color: #fff3d6;
  font-size: 10px;
  font-weight: 800;
}
.aoe-rem { font-size: 11px; color: #bfb19b; }
.kill-mini { color: #ffe066; font-weight: 800; font-size: 11px; }

/* 極醒目借機攻擊警報！ */
.oa-alert {
  padding: 8px 9px;
  border-radius: 5px;
  background: linear-gradient(180deg, #5e1410, #3b0b09);
  border: 1.5px solid #ff5a4f;
  box-shadow: inset 0 0 12px rgba(255, 80, 70, 0.35);
  display: grid;
  gap: 4px;
  animation: oa-glow 1s ease-in-out infinite;
}
.oa-head {
  font-size: 13.5px;
  font-weight: 800;
  color: #ffdf78;
  letter-spacing: 0.03em;
}
.oa-row { font-size: 12px; color: #ffd4ce; }
.oa-row strong { color: #fff; }
.oa-row b { color: #ffcf70; }
.oa-tip {
  margin-top: 2px;
  font-size: 11.5px;
  color: #9ef2b4;
  font-weight: 700;
}
@keyframes oa-glow {
  0%, 100% { box-shadow: inset 0 0 10px rgba(255, 80, 70, 0.3), 0 0 8px rgba(255, 72, 60, 0.45); }
  50% { box-shadow: inset 0 0 18px rgba(255, 90, 70, 0.55), 0 0 16px rgba(255, 72, 60, 0.85); }
}

.move-meta {
  display: flex;
  justify-content: space-between;
  align-items: center;
  font-size: 12.5px;
}
.move-meta b { color: #96f2b1; font-size: 14px; }

.small-msg { font-size: 12px; color: #d4c6b0; }
.blocked-reason {
  padding: 6px 8px;
  border-radius: 4px;
  background: #331816;
  border: 1px solid #d95a5088;
  color: #ffaba3;
  font-weight: 700;
}

/* 棋子懸停狀態卡 */
.u-side {
  display: inline-block;
  margin-left: 5px;
  padding: 0 5px;
  border-radius: 3px;
  font-size: 10px;
  font-weight: 800;
  vertical-align: 1px;
}
.u-side.party { background: #183654; border: 1px solid #6ab5ff; color: #d6ecff; }
.u-side.ally { background: #143b24; border: 1px solid #56db82; color: #ccffdc; }
.u-side.enemy { background: #4a1916; border: 1px solid #f0675b; color: #ffd4cf; }
.u-init {
  flex: none;
  padding: 2px 6px;
  border-radius: 4px;
  background: #271f17;
  border: 1px solid #d4a65666;
  color: #ffe39e;
  font-size: 11px;
  font-weight: 700;
}
.u-statuses { display: grid; gap: 4px; padding-top: 3px; border-top: 1px solid #ffffff16; }
.u-st-head { font-size: 11px; color: #c9bca5; font-weight: 700; }
.u-st-list { display: grid; gap: 3px; }
.u-st-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 5px;
  padding: 3px 6px;
  border-radius: 3px;
  font-size: 11.5px;
  background: #201a15;
  border-left: 2px solid #888;
}
.u-st-row.buff { border-left-color: #65e38c; background: #142a1c; }
.u-st-row.buff b { color: #9cf5b8; }
.u-st-row.debuff { border-left-color: #f06458; background: #331614; }
.u-st-row.debuff b { color: #ffaba3; }
.u-st-turns { font-size: 10.5px; color: #d8ccb4; }
.u-st-desc { font-size: 11px; color: #bfb29b; width: 100%; }
</style>
