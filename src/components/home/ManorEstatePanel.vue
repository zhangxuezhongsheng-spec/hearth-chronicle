<script setup lang="ts">
import { computed, onBeforeUnmount, watch } from 'vue'

const props = defineProps<{
  open: boolean
  cityId: string
  cityName: string
  manorName: string
  manorTitle: string
  subtitle: string
  owned: boolean
  acquiredVia?: 'purchase' | 'quest'
  acquiredDay?: number
  canBuy: boolean
  meetsRank: boolean
  currentRankLabel: string
  priceCc: number
  playerMoneyCc: number
  hasEnoughMoney: boolean
  blockReason?: string
  questHint: string
  hasCustom3D: boolean
  inManorNow?: boolean
}>()

const emit = defineEmits<{
  close: []
  visit: [cityId: string]
  buy: [cityId: string]
  enterHall: []
  enterCity: [cityId: string]
  leaveManor: []
}>()

function formatCc(cc: number): string {
  const n = Math.round(cc)
  const sign = n < 0 ? '-' : ''
  return `${sign}${String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`
}

const formattedPrice = computed(() => `${formatCc(props.priceCc)} 白鸛幣`)
const formattedBalance = computed(() => `${formatCc(props.playerMoneyCc)} 白鸛幣`)
const shortfallCc = computed(() => Math.max(0, Math.round(props.priceCc - props.playerMoneyCc)))

const acquiredSummary = computed(() => {
  if (!props.owned) return ''
  const via = props.acquiredVia === 'quest' ? '特殊封地任務賜予' : '子爵直購地契'
  return props.acquiredDay ? `第 ${props.acquiredDay} 天・${via}` : via
})

const buyTooltip = computed(() => {
  if (props.owned) return '你已持有此莊園地契'
  if (props.canBuy) return `支付 ${formattedPrice.value} 簽署地契並正式購入莊園`
  if (props.blockReason) return props.blockReason
  if (!props.meetsRank) return `需本國爵位達「子爵」及以上（目前：${props.currentRankLabel}）`
  if (!props.hasEnoughMoney) return `白鸛幣不足，尚差 ${formatCc(shortfallCc.value)} 白鸛幣`
  return '目前尚不符合購置條件'
})

const featurePills = computed(() =>
  props.hasCustom3D
    ? ['48×38 超大室外莊園', '1F/2F 主宅實景', '八方旅人光影粒子', 'Rapier3D 物理引擎']
    : ['城外獨立領地', '專屬貴族地契', '莊園實景建構中'],
)

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.open) {
    e.stopPropagation()
    emit('close')
  }
}

watch(
  () => props.open,
  (isOpen) => {
    if (typeof window === 'undefined') return
    if (isOpen) {
      window.addEventListener('keydown', onKeydown)
    } else {
      window.removeEventListener('keydown', onKeydown)
    }
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', onKeydown)
  }
})
</script>

<template>
  <Teleport to="body">
    <Transition name="manor-modal">
      <div
        v-if="open"
        class="manor-backdrop"
        role="dialog"
        aria-modal="true"
        :aria-label="`${manorTitle} 莊園領地總覽`"
        @click.self="emit('close')"
      >
        <section class="manor-card">
          <!-- 四角鎏金裝飾 -->
          <span class="corner tl" aria-hidden="true" />
          <span class="corner tr" aria-hidden="true" />
          <span class="corner bl" aria-hidden="true" />
          <span class="corner br" aria-hidden="true" />

          <!-- 頂部貴族紋章標頭 -->
          <header class="manor-header">
            <div class="header-left">
              <div class="viscount-crest" :class="{ owned }" aria-hidden="true">
                <span class="crest-glyph">⚜️</span>
              </div>
              <div class="title-stack">
                <div class="city-affiliation">
                  <span class="affiliation-dot" />
                  <span>附屬於 {{ cityName }} · 城外獨立領地</span>
                </div>
                <div class="title-row">
                  <h2 class="manor-title">{{ manorTitle }}</h2>
                  <span v-if="manorName && manorName !== manorTitle" class="manor-alias">{{ manorName }}</span>
                </div>
                <p class="manor-subtitle">{{ subtitle }}</p>
              </div>
            </div>

            <div class="header-right">
              <div class="ownership-pill" :class="owned ? 'is-owned' : 'is-available'">
                <span class="pill-dot" />
                <span>{{ owned ? '已持有莊園' : '待購置／可先行參觀' }}</span>
              </div>
              <button
                type="button"
                class="close-btn"
                title="關閉視窗（Esc）"
                aria-label="關閉莊園視窗"
                @click="emit('close')"
              >
                ×
              </button>
            </div>
          </header>

          <!-- 已持有地契榮譽條 -->
          <div v-if="owned" class="deed-banner">
            <span class="deed-seal">📜</span>
            <div class="deed-copy">
              <strong>貴族領地地契已生效</strong>
              <span v-if="acquiredSummary">{{ acquiredSummary }}</span>
            </div>
            <span v-if="inManorNow" class="here-tag">目前正身處莊園內</span>
          </div>

          <!-- 實景特色標籤列 -->
          <div class="feature-strip">
            <span v-for="pill in featurePills" :key="pill" class="feature-pill">
              <span class="pill-star">✦</span>{{ pill }}
            </span>
          </div>

          <!-- 雙欄取得途徑卡片 -->
          <div class="routes-grid">
            <!-- 途徑一：子爵直購 -->
            <article class="route-card route-purchase" :class="{ completed: owned }">
              <div class="route-head">
                <div>
                  <div class="route-kicker">途徑一</div>
                  <h3 class="route-title">子爵直購（高價置產）</h3>
                </div>
                <span class="viscount-badge">⚜️ 子爵以上</span>
              </div>

              <div class="req-list">
                <div class="req-row" :class="meetsRank ? 'is-ok' : 'is-lock'">
                  <span class="req-icon">{{ meetsRank ? '✓' : '🔒' }}</span>
                  <div class="req-text">
                    <span class="req-label">本國爵位達「子爵」及以上</span>
                    <span class="req-meta">目前爵位：<b>{{ currentRankLabel }}</b></span>
                  </div>
                </div>

                <div class="ledger-box">
                  <div class="ledger-line">
                    <span class="ledger-key">莊園地契定價</span>
                    <strong class="ledger-price">{{ formattedPrice }}</strong>
                  </div>
                  <div class="ledger-line">
                    <span class="ledger-key">當前持有資金</span>
                    <span class="ledger-balance" :class="hasEnoughMoney ? 'is-ok' : 'is-short'">
                      {{ formattedBalance }}
                    </span>
                  </div>
                  <div v-if="!owned && !hasEnoughMoney" class="ledger-shortfall">
                    尚差 {{ formatCc(shortfallCc) }} 白鸛幣
                  </div>
                </div>
              </div>

              <div class="route-action">
                <div v-if="owned" class="owned-stamp">
                  <span>✦</span> 已完成地契登記・此莊園歸屬名下
                </div>
                <template v-else>
                  <button
                    type="button"
                    class="buy-btn"
                    :disabled="!canBuy"
                    :title="buyTooltip"
                    @click="emit('buy', cityId)"
                  >
                    <span>⚜️ 簽署地契・購置莊園</span>
                  </button>
                  <p v-if="!canBuy" class="lock-hint">{{ buyTooltip }}</p>
                </template>
              </div>
            </article>

            <!-- 途徑二：特殊封地任務 -->
            <article class="route-card route-quest">
              <div class="route-head">
                <div>
                  <div class="route-kicker">途徑二</div>
                  <h3 class="route-title">特殊封地任務</h3>
                </div>
                <span class="quest-badge">規劃中</span>
              </div>

              <div class="quest-body">
                <div class="quest-emblem" aria-hidden="true">🏰</div>
                <p class="quest-lead">特殊任務賜予 — 規劃中，敬請期待</p>
                <p class="quest-hint">{{ questHint }}</p>
              </div>

              <div class="quest-foot">
                <span class="quest-slot-pill">預留貴族封賞任務槽位</span>
              </div>
            </article>
          </div>

          <!-- 底部主要行動列 -->
          <footer class="manor-footer">
            <template v-if="inManorNow">
              <button type="button" class="primary-cta is-owned" @click="emit('enterCity', cityId)">
                <span>🏘️ 返回{{ cityName }}</span>
              </button>
              <div class="footer-split">
                <button type="button" class="secondary-cta" @click="emit('enterHall')">
                  <span>🚪 進入主宅室內</span>
                </button>
                <button type="button" class="secondary-cta" @click="emit('leaveManor')">
                  <span>🗺️ 離開莊園・返回世界地圖</span>
                </button>
              </div>
            </template>

            <template v-else-if="owned">
              <button type="button" class="primary-cta is-owned" @click="emit('visit', cityId)">
                <span>🏛️ 前往我的莊園</span>
              </button>
            </template>

            <template v-else>
              <button type="button" class="primary-cta is-preview" @click="emit('visit', cityId)">
                <span>👁️ 實景參觀莊園（免費導覽）</span>
              </button>
              <p class="preview-note">
                尚未購置前亦可免費步入莊園庭院與主宅 1F／2F 實景搶先導覽
              </p>
            </template>
          </footer>
        </section>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.manor-backdrop {
  position: fixed;
  inset: 0;
  z-index: 90;
  display: grid;
  place-items: center;
  padding: 20px;
  background: radial-gradient(circle at 50% 35%, rgba(28, 19, 13, 0.72), rgba(8, 5, 4, 0.86));
  backdrop-filter: blur(6px);
}

.manor-card {
  position: relative;
  width: min(760px, calc(100vw - 28px));
  max-height: calc(100vh - 36px);
  overflow-y: auto;
  display: grid;
  gap: 16px;
  padding: 22px 24px 20px;
  border-radius: 10px;
  background:
    radial-gradient(circle at 12% 0%, rgba(192, 132, 252, 0.12), transparent 42%),
    radial-gradient(circle at 90% 10%, rgba(212, 168, 83, 0.14), transparent 46%),
    linear-gradient(168deg, #211710 0%, #18110c 58%, #130d09 100%);
  border: 1.5px solid #d4a853;
  box-shadow:
    0 0 0 1px rgba(0, 0, 0, 0.88),
    inset 0 0 0 1px rgba(244, 212, 140, 0.24),
    0 24px 64px rgba(0, 0, 0, 0.78);
  color: #f4e6c8;
  font-family: 'Noto Sans TC', 'Microsoft JhengHei', system-ui, sans-serif;
}

.corner {
  position: absolute;
  width: 14px;
  height: 14px;
  pointer-events: none;
  border-color: rgba(245, 210, 128, 0.75);
  border-style: solid;
}
.corner.tl { top: 7px; left: 7px; border-width: 2px 0 0 2px; border-radius: 3px 0 0 0; }
.corner.tr { top: 7px; right: 7px; border-width: 2px 2px 0 0; border-radius: 0 3px 0 0; }
.corner.bl { bottom: 7px; left: 7px; border-width: 0 0 2px 2px; border-radius: 0 0 0 3px; }
.corner.br { bottom: 7px; right: 7px; border-width: 0 2px 2px 0; border-radius: 0 0 3px 0; }

/* 頂部標頭 */
.manor-header {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 14px;
  padding-bottom: 14px;
  border-bottom: 1px solid rgba(212, 168, 83, 0.28);
}

.header-left {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
}

.viscount-crest {
  flex: none;
  width: 56px;
  height: 56px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  background: radial-gradient(circle at 35% 28%, rgba(192, 132, 252, 0.34), rgba(40, 24, 52, 0.92));
  border: 2px solid #c084fc;
  box-shadow:
    0 0 20px rgba(192, 132, 252, 0.42),
    inset 0 0 12px rgba(255, 230, 160, 0.22);
}

.viscount-crest.owned {
  background: radial-gradient(circle at 35% 28%, rgba(245, 206, 108, 0.36), rgba(34, 46, 30, 0.92));
  border-color: #eab95a;
  box-shadow:
    0 0 22px rgba(234, 185, 90, 0.44),
    inset 0 0 12px rgba(134, 239, 172, 0.24);
}

.crest-glyph {
  font-size: 26px;
  filter: drop-shadow(0 2px 6px rgba(0, 0, 0, 0.65));
}

.title-stack {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.city-affiliation {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 11.5px;
  font-weight: 700;
  letter-spacing: 0.08em;
  color: #dfc084;
}

.affiliation-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #d4a853;
  box-shadow: 0 0 8px rgba(212, 168, 83, 0.85);
}

.title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
}

.manor-title {
  margin: 0;
  font-family: 'Noto Serif TC', 'Songti TC', 'PMingLiU', Georgia, serif;
  font-size: 24px;
  font-weight: 800;
  letter-spacing: 0.05em;
  color: #fce5ae;
  text-shadow: 0 2px 10px rgba(0, 0, 0, 0.72);
}

.manor-alias {
  font-size: 12px;
  color: #bfa882;
  padding: 1px 8px;
  border-radius: 999px;
  background: rgba(212, 168, 83, 0.12);
  border: 1px solid rgba(212, 168, 83, 0.28);
}

.manor-subtitle {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.48;
  color: #cab797;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.ownership-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 11px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 800;
  letter-spacing: 0.03em;
  white-space: nowrap;
}

.ownership-pill.is-owned {
  background: linear-gradient(135deg, rgba(24, 92, 60, 0.88), rgba(62, 52, 20, 0.88));
  border: 1px solid rgba(134, 239, 172, 0.65);
  color: #dcfce7;
  box-shadow: 0 0 14px rgba(52, 211, 153, 0.26);
}

.ownership-pill.is-available {
  background: linear-gradient(135deg, rgba(84, 52, 18, 0.88), rgba(48, 30, 14, 0.9));
  border: 1px solid rgba(245, 192, 86, 0.62);
  color: #fde6a8;
}

.pill-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: currentColor;
}

.close-btn {
  width: 32px;
  height: 32px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  border: 1px solid rgba(212, 168, 83, 0.45);
  background: rgba(36, 25, 17, 0.85);
  color: #ebd6ab;
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
  transition: background 0.16s, border-color 0.16s, color 0.16s;
}

.close-btn:hover {
  background: rgba(88, 56, 26, 0.92);
  border-color: #f6cf79;
  color: #fff5dc;
}

/* 已持有橫幅 */
.deed-banner {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 9px 13px;
  border-radius: 8px;
  background: linear-gradient(90deg, rgba(28, 82, 56, 0.44), rgba(108, 82, 30, 0.3));
  border: 1px solid rgba(134, 239, 172, 0.36);
}

.deed-seal {
  font-size: 18px;
}

.deed-copy {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 8px;
  font-size: 12.5px;
  color: #d8f6e1;
}

.deed-copy strong {
  color: #fef0bc;
}

.here-tag {
  margin-left: auto;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(250, 204, 21, 0.2);
  border: 1px solid rgba(250, 204, 21, 0.52);
  color: #fde047;
  font-size: 11px;
  font-weight: 700;
}

/* 特色展示膠囊 */
.feature-strip {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.feature-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 999px;
  background: rgba(212, 168, 83, 0.1);
  border: 1px solid rgba(212, 168, 83, 0.32);
  color: #f1d9a4;
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: 0.02em;
}

.pill-star {
  color: #e5b754;
  font-size: 10px;
}

/* 雙欄取得途徑 */
.routes-grid {
  display: grid;
  grid-template-columns: 1.2fr 0.95fr;
  gap: 14px;
}

.route-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 15px 16px;
  border-radius: 8px;
  background: linear-gradient(180deg, rgba(38, 27, 19, 0.92), rgba(24, 17, 12, 0.95));
  border: 1px solid rgba(212, 168, 83, 0.34);
  box-shadow: inset 0 1px 0 rgba(255, 232, 180, 0.08);
}

.route-purchase {
  border-color: rgba(192, 132, 252, 0.45);
  background:
    radial-gradient(circle at 95% 0%, rgba(192, 132, 252, 0.14), transparent 55%),
    linear-gradient(180deg, rgba(40, 27, 22, 0.94), rgba(24, 17, 12, 0.96));
}

.route-purchase.completed {
  border-color: rgba(134, 239, 172, 0.44);
}

.route-quest {
  border-style: dashed;
  border-color: rgba(212, 168, 83, 0.34);
}

.route-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
}

.route-kicker {
  font-size: 10.5px;
  font-weight: 800;
  letter-spacing: 0.12em;
  color: #c5a874;
}

.route-title {
  margin: 2px 0 0;
  font-family: 'Noto Serif TC', 'Songti TC', Georgia, serif;
  font-size: 15.5px;
  font-weight: 800;
  color: #f9e2ab;
}

.viscount-badge {
  flex: none;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 800;
  color: #f3e8ff;
  background: rgba(192, 132, 252, 0.2);
  border: 1px solid #c084fc;
  box-shadow: 0 0 12px rgba(192, 132, 252, 0.35);
  white-space: nowrap;
}

.quest-badge {
  flex: none;
  padding: 3px 9px;
  border-radius: 999px;
  font-size: 11px;
  font-weight: 700;
  color: #d7c094;
  background: rgba(212, 168, 83, 0.12);
  border: 1px solid rgba(212, 168, 83, 0.35);
  white-space: nowrap;
}

.req-list {
  display: grid;
  gap: 10px;
}

.req-row {
  display: flex;
  align-items: center;
  gap: 9px;
  padding: 8px 10px;
  border-radius: 6px;
  border: 1px solid transparent;
}

.req-row.is-ok {
  background: rgba(22, 101, 52, 0.24);
  border-color: rgba(110, 231, 183, 0.38);
}

.req-row.is-lock {
  background: rgba(120, 53, 15, 0.24);
  border-color: rgba(251, 191, 36, 0.35);
}

.req-icon {
  flex: none;
  width: 22px;
  height: 22px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 12px;
  font-weight: 900;
  background: rgba(0, 0, 0, 0.28);
}

.req-row.is-ok .req-icon {
  color: #6ee7b7;
}

.req-row.is-lock .req-icon {
  color: #fbbf24;
}

.req-text {
  display: grid;
  gap: 1px;
}

.req-label {
  font-size: 12.5px;
  font-weight: 700;
  color: #f6e7c5;
}

.req-meta {
  font-size: 11.5px;
  color: #cbb693;
}

.req-meta b {
  color: #e9d5ff;
}

.ledger-box {
  display: grid;
  gap: 6px;
  padding: 10px 12px;
  border-radius: 6px;
  background: rgba(12, 8, 6, 0.56);
  border: 1px solid rgba(212, 168, 83, 0.22);
}

.ledger-line {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  font-size: 12.5px;
}

.ledger-key {
  color: #bca680;
}

.ledger-price {
  font-size: 15px;
  font-weight: 800;
  color: #ffd978;
  letter-spacing: 0.02em;
}

.ledger-balance {
  font-weight: 700;
}

.ledger-balance.is-ok {
  color: #86efac;
}

.ledger-balance.is-short {
  color: #fca5a5;
}

.ledger-shortfall {
  text-align: right;
  font-size: 11px;
  color: #fda4af;
}

.route-action {
  margin-top: auto;
  display: grid;
  gap: 6px;
}

.owned-stamp {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 9px 12px;
  border-radius: 6px;
  background: rgba(24, 92, 60, 0.28);
  border: 1px solid rgba(134, 239, 172, 0.4);
  color: #bbf7d0;
  font-size: 12.5px;
  font-weight: 700;
}

.buy-btn {
  width: 100%;
  padding: 10px 14px;
  border-radius: 6px;
  border: 1px solid #d8b4fe;
  background: linear-gradient(135deg, #6d28d9 0%, #8643c8 48%, #b37a22 100%);
  color: #fff9ec;
  font-size: 13.5px;
  font-weight: 800;
  letter-spacing: 0.04em;
  cursor: pointer;
  box-shadow:
    0 4px 16px rgba(139, 92, 246, 0.38),
    inset 0 1px 0 rgba(255, 255, 255, 0.24);
  transition: filter 0.16s, transform 0.12s;
}

.buy-btn:hover:not(:disabled) {
  filter: brightness(1.1);
  transform: translateY(-1px);
}

.buy-btn:disabled {
  cursor: not-allowed;
  opacity: 0.5;
  filter: grayscale(0.35);
  border-color: rgba(212, 168, 83, 0.34);
  background: linear-gradient(180deg, rgba(58, 44, 32, 0.8), rgba(34, 25, 18, 0.9));
  box-shadow: none;
}

.lock-hint {
  margin: 0;
  font-size: 11.5px;
  line-height: 1.42;
  color: #e2b87a;
}

/* 途徑二：任務預留卡 */
.quest-body {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 8px;
  padding: 10px 6px;
}

.quest-emblem {
  width: 44px;
  height: 44px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 22px;
  background: radial-gradient(circle, rgba(212, 168, 83, 0.2), rgba(20, 14, 10, 0.85));
  border: 1px solid rgba(212, 168, 83, 0.4);
}

.quest-lead {
  margin: 0;
  font-size: 13px;
  font-weight: 700;
  color: #f0d7a2;
}

.quest-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.55;
  color: #bfa986;
}

.quest-foot {
  display: flex;
  justify-content: center;
}

.quest-slot-pill {
  padding: 5px 12px;
  border-radius: 999px;
  font-size: 11px;
  color: #c7b08a;
  background: rgba(212, 168, 83, 0.08);
  border: 1px dashed rgba(212, 168, 83, 0.32);
}

/* 底部主要行動列 */
.manor-footer {
  display: grid;
  gap: 8px;
  padding-top: 6px;
  border-top: 1px solid rgba(212, 168, 83, 0.24);
}

.footer-split {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
}

.primary-cta {
  width: 100%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 12px 18px;
  border-radius: 7px;
  font-size: 15px;
  font-weight: 800;
  letter-spacing: 0.05em;
  cursor: pointer;
  transition: filter 0.16s, transform 0.12s, box-shadow 0.16s;
}

.primary-cta.is-owned {
  border: 1px solid #86efac;
  background: linear-gradient(135deg, #1f6d46 0%, #2b8557 52%, #9a7424 100%);
  color: #f6fff8;
  box-shadow:
    0 6px 20px rgba(31, 109, 70, 0.45),
    inset 0 1px 0 rgba(255, 255, 255, 0.26);
}

.primary-cta.is-preview {
  border: 1px solid #f4cf7a;
  background: linear-gradient(135deg, #8b5a1e 0%, #c68c2e 52%, #9f6720 100%);
  color: #fffaf0;
  box-shadow:
    0 6px 20px rgba(180, 122, 34, 0.42),
    inset 0 1px 0 rgba(255, 245, 210, 0.32);
}

.primary-cta:hover {
  filter: brightness(1.1);
  transform: translateY(-1px);
}

.secondary-cta {
  width: 100%;
  padding: 9px 14px;
  border-radius: 7px;
  border: 1px solid rgba(212, 168, 83, 0.45);
  background: rgba(34, 24, 16, 0.88);
  color: #ecd7ad;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  transition: background 0.15s, border-color 0.15s;
}

.secondary-cta:hover {
  background: rgba(58, 40, 24, 0.94);
  border-color: #f2cb75;
}

.preview-note {
  margin: 0;
  text-align: center;
  font-size: 11.5px;
  color: #bfa985;
}

/* 進出場過渡 */
.manor-modal-enter-active,
.manor-modal-leave-active {
  transition: opacity 0.22s ease;
}

.manor-modal-enter-active .manor-card,
.manor-modal-leave-active .manor-card {
  transition: transform 0.22s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.22s ease;
}

.manor-modal-enter-from,
.manor-modal-leave-to {
  opacity: 0;
}

.manor-modal-enter-from .manor-card,
.manor-modal-leave-to .manor-card {
  opacity: 0;
  transform: translateY(10px) scale(0.97);
}

@media (max-width: 680px) {
  .manor-card {
    padding: 16px;
  }
  .manor-header {
    flex-direction: column;
  }
  .header-right {
    width: 100%;
    justify-content: space-between;
  }
  .routes-grid,
  .footer-split {
    grid-template-columns: 1fr;
  }
}
</style>
