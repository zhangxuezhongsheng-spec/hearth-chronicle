<script setup lang="ts">
// 👑 爵位與世界名聲總覽面板（燙金羊皮紙皇室紋章風）
// 整合：跨國世界名聲編年史、本國／各勢力五階爵位階梯、聲望封頂進度、貴族引薦信檢核、授勳儀式與每 30 天領地俸祿。
import { computed, ref, watch } from 'vue'
import { HUMAN_ALLIANCE_ID, listReputationFactions } from '@/engine/data'
import { reputationOf } from '@/engine/security'
import { formatMoney } from '@/engine/money'
import {
  checkNobilityPromotion,
  COMMONER_REP_CAP,
  currentLocationFaction,
  endorsementsForFaction,
  factionLabelOf,
  highestPlayerNobility,
  listPotentialSponsors,
  NOBLE_TIER_MAP,
  NOBLE_TIERS,
  nobleTierNumber,
  playerNobleRank,
  stipendStatusForFaction,
  supportsNobilityFaction,
  worldFameRankOf,
  worldFameScore,
  nextWorldFameRankOf,
  type InvestitureResult,
} from '@/engine/nobility'
import { playInvestitureFanfare, playStipendChime } from '@/fx/nobilitySfx'
import { useGame } from '@/stores/game'
import AppDialog from '@/components/AppDialog.vue'

const game = useGame()
const s = computed(() => game.state)

// 可選王國／政權勢力列表（當前所在勢力置頂，其次已受封／有聲望的勢力）
const factionOptions = computed(() => {
  void game.stepTick
  const cur = s.value
  if (!cur) return []
  const localFid = currentLocationFaction(cur)
  return listReputationFactions()
    .filter((f) => supportsNobilityFaction(f.id))
    .map((f) => {
      const rep = reputationOf(cur, f.id)
      const rank = playerNobleRank(cur, f.id)
      const promo = checkNobilityPromotion(cur, f.id)
      return {
        id: f.id,
        name: f.name,
        rep,
        rank,
        rankLabel: rank ? NOBLE_TIER_MAP[rank].label : '平民',
        isLocal: f.id === localFid,
        canPromote: !!promo?.canPromote,
      }
    })
    .sort(
      (a, b) =>
        Number(b.isLocal) - Number(a.isLocal) ||
        Number(b.canPromote) - Number(a.canPromote) ||
        nobleTierNumber(b.rank) - nobleTierNumber(a.rank) ||
        b.rep - a.rep,
    )
})

const selectedFactionId = ref<string>(HUMAN_ALLIANCE_ID)
watch(
  () => [game.nobilityPanelOpen, s.value?.location] as const,
  ([open]) => {
    if (!open || !s.value) return
    const localFid = currentLocationFaction(s.value)
    if (localFid && supportsNobilityFaction(localFid)) {
      selectedFactionId.value = localFid
    } else if (factionOptions.value.length) {
      selectedFactionId.value = factionOptions.value[0]!.id
    }
  },
  { immediate: true },
)

const activeFactionId = computed(() => selectedFactionId.value || factionOptions.value[0]?.id || HUMAN_ALLIANCE_ID)
const promoCheck = computed(() => {
  void game.stepTick
  if (!s.value) return null
  return checkNobilityPromotion(s.value, activeFactionId.value)
})

const endorsements = computed(() => {
  void game.stepTick
  if (!s.value) return []
  return endorsementsForFaction(s.value, activeFactionId.value)
})

const potentialSponsors = computed(() => {
  void game.stepTick
  if (!s.value) return []
  const minTier = promoCheck.value?.nextMeta?.minSponsorTier ?? 2
  return listPotentialSponsors(s.value, activeFactionId.value, minTier)
})

const stipendStatus = computed(() => {
  void game.stepTick
  if (!s.value) return null
  return stipendStatusForFaction(s.value, activeFactionId.value)
})

// 世界名聲
const fameScore = computed(() => {
  void game.stepTick
  return s.value ? worldFameScore(s.value) : 0
})
const fameRank = computed(() => {
  void game.stepTick
  return s.value ? worldFameRankOf(s.value) : null
})
const nextFameRank = computed(() => {
  void game.stepTick
  return s.value ? nextWorldFameRankOf(s.value) : null
})
const famePct = computed(() => {
  if (!fameRank.value) return 0
  if (!nextFameRank.value) return 100
  const span = Math.max(1, nextFameRank.value.minScore - fameRank.value.minScore)
  return Math.max(0, Math.min(100, Math.round(((fameScore.value - fameRank.value.minScore) / span) * 100)))
})
const fameDeeds = computed(() => {
  void game.stepTick
  return (s.value?.worldFame?.deeds ?? []).slice(0, 12)
})
const highestNoble = computed(() => {
  void game.stepTick
  return s.value ? highestPlayerNobility(s.value) : null
})

// 所有已受封勢力清單（供跨國領俸祿）
const heldTitles = computed(() => {
  void game.stepTick
  const cur = s.value
  if (!cur?.nobility?.byFaction) return []
  return Object.entries(cur.nobility.byFaction).map(([fid, rec]) => ({
    factionId: fid,
    factionName: factionLabelOf(fid),
    meta: NOBLE_TIER_MAP[rec.rank],
    rec,
    stipend: stipendStatusForFaction(cur, fid),
  }))
})

const repPct = computed(() => {
  const chk = promoCheck.value
  if (!chk) return 0
  const target = chk.nextMeta?.repRequired ?? chk.repCap ?? COMMONER_REP_CAP
  return Math.max(0, Math.min(100, Math.round((Math.max(0, chk.currentRep) / Math.max(1, target)) * 100)))
})

// 授勳詔書慶賀彈層
const decreeModal = ref<InvestitureResult | null>(null)

function onPromote() {
  if (!promoCheck.value?.canPromote) return
  const res = game.promoteNobility(activeFactionId.value)
  if (res.ok) {
    playInvestitureFanfare()
    decreeModal.value = res
  }
}

function onClaimStipend(fid: string) {
  const res = game.claimNobilityStipend(fid)
  if (res.ok) playStipendChime()
}

const DEED_ICON: Record<string, string> = {
  boss: '🐉',
  nobility: '👑',
  quest: '📜',
  debate: '🗣️',
  story: '📖',
  guild: '⚔️',
  other: '✦',
}
</script>

<template>
  <AppDialog
    :open="game.nobilityPanelOpen && !!s"
    title="爵位與世界名聲"
    icon="crown"
    width="1020px"
    @close="game.closeNobilityPanel()"
  >
    <div v-if="s" class="nob-shell">
      <!-- 頂部雙璧榮譽橫幅：左側「世界名聲」× 右側「最高爵位紋章」 -->
      <section class="hero-banner">
        <div class="fame-card">
          <div class="card-kicker">🌍 全大陸跨國威望・世界名聲</div>
          <div class="fame-main">
            <span class="fame-icon">{{ fameRank?.icon }}</span>
            <div class="fame-info">
              <div class="fame-title-row">
                <strong class="fame-title" :style="{ color: fameRank?.color }">{{ fameRank?.title }}</strong>
                <span class="fame-score">{{ fameScore }} 點</span>
              </div>
              <p class="fame-desc">{{ fameRank?.desc }}</p>
            </div>
          </div>
          <div class="bar-wrap">
            <div class="bar-track">
              <div class="bar-fill fame" :style="{ width: `${famePct}%` }" />
            </div>
            <span class="bar-note">
              <template v-if="nextFameRank">距離「{{ nextFameRank.title }}」還差 {{ Math.max(0, nextFameRank.minScore - fameScore) }} 點</template>
              <template v-else>已登大陸威名巔峰！</template>
            </span>
          </div>
          <div class="fame-buffs">
            <span class="buff-pill">💰 授勳禮金榮譽減免 {{ Math.round((fameRank?.feeDiscount ?? 0) * 100) }}%</span>
            <span class="buff-pill">📜 貴族引薦門檻 -{{ fameRank?.sponsorAffinityBonus ?? 0 }}</span>
          </div>
        </div>

        <div class="crest-card" :style="highestNoble ? { '--crest-c': highestNoble.meta.color } : undefined">
          <div class="card-kicker">👑 最高受封爵位</div>
          <template v-if="highestNoble">
            <div class="crest-main">
              <span class="crest-emblem">{{ highestNoble.meta.icon }}</span>
              <div>
                <div class="crest-title">{{ highestNoble.factionName }}・{{ highestNoble.meta.label }}</div>
                <div class="crest-sub">{{ highestNoble.meta.crestName }}・尊稱「{{ highestNoble.meta.honorific }}」</div>
                <div class="crest-meta">第 {{ highestNoble.record.grantedDay }} 天受封於 {{ highestNoble.record.grantedAt }}<template v-if="highestNoble.record.sponsorName">（{{ highestNoble.record.sponsorName }}引薦）</template></div>
              </div>
            </div>
          </template>
          <template v-else>
            <div class="crest-main empty">
              <span class="crest-emblem">🌿</span>
              <div>
                <div class="crest-title">自由平民</div>
                <div class="crest-sub">尚未於任何王國受封爵位</div>
                <div class="crest-meta">累積本國聲望至 20 並取得男爵以上引薦，即可受封「騎士」解鎖王宮大門！</div>
              </div>
            </div>
          </template>
        </div>
      </section>

      <!-- 勢力頁籤列 -->
      <div class="faction-tabs" role="tablist">
        <button
          v-for="f in factionOptions"
          :key="f.id"
          type="button"
          class="ftab"
          :class="{ active: activeFactionId === f.id, ready: f.canPromote }"
          @click="selectedFactionId = f.id"
        >
          <span v-if="f.isLocal" class="local-dot" title="目前所在勢力">📍</span>
          <span>{{ f.name }}</span>
          <span class="ftab-rank">{{ f.rankLabel }}</span>
          <span v-if="f.canPromote" class="ftab-spark" title="已達晉爵條件！">✦</span>
        </button>
      </div>

      <!-- 主內容左右雙欄：左＝五階爵位階梯與晉爵檢核台；右＝貴族引薦名錄與傳奇編年史 -->
      <div v-if="promoCheck" class="main-grid">
        <div class="left-col">
          <!-- 聲望封頂與當前進度條 -->
          <section class="panel-box rep-box">
            <div class="box-head">
              <strong>🏛️ {{ promoCheck.factionName }}・聲望與爵位上限</strong>
              <span class="rep-readout">
                當前聲望 <b>{{ promoCheck.currentRep }}</b>
                <template v-if="promoCheck.repCap !== null"> / 上限 <b>{{ promoCheck.repCap }}</b></template>
              </span>
            </div>
            <div class="bar-track lg">
              <div class="bar-fill rep" :style="{ width: `${repPct}%` }" />
            </div>
            <p class="box-note">
              <template v-if="promoCheck.nextMeta">
                地區聲望受當前爵位封頂（目前上限 <b>{{ promoCheck.repCap }}</b>）。
                <span v-if="promoCheck.repOk" class="ok-txt">已達【{{ promoCheck.nextMeta.label }}】聲望門檻！受封後上限將解鎖至 {{ promoCheck.nextMeta.repCapAfter }}。</span>
                <span v-else>還差 <b>{{ Math.max(0, promoCheck.nextMeta.repRequired - promoCheck.currentRep) }}</b> 點聲望可申請晉升【{{ promoCheck.nextMeta.label }}】（可承接公會藍色聲望懸賞、討伐魔物或完成本國委託）。</span>
              </template>
              <template v-else>
                你已受封本國頂階【公爵】，聲望上限全開至 {{ promoCheck.repCap }}！
              </template>
            </p>
          </section>

          <!-- 五階爵位階梯卡 -->
          <section class="panel-box">
            <div class="box-head">
              <strong>⚜️ 五階貴族晉升階梯</strong>
              <span class="muted">騎士開王宮・子爵買莊園</span>
            </div>
            <div class="tier-list">
              <div
                v-for="t in NOBLE_TIERS"
                :key="t.id"
                class="tier-row"
                :class="{
                  owned: nobleTierNumber(promoCheck.currentRank) >= t.tier,
                  current: promoCheck.currentRank === t.id,
                  next: promoCheck.nextMeta?.id === t.id,
                }"
                :style="{ '--t-c': t.color }"
              >
                <div class="tier-badge">
                  <span class="ti">{{ t.icon }}</span>
                  <div>
                    <div class="tn">{{ t.label }} <span class="t-req">聲望 {{ t.repRequired }}</span></div>
                    <div class="t-cap">聲望上限 → {{ t.repCapAfter }}・月俸 {{ t.stipendCc }} 白鶴</div>
                  </div>
                </div>
                <ul class="tier-perks">
                  <li v-for="(pk, idx) in t.perks" :key="idx">{{ pk }}</li>
                </ul>
                <div class="tier-state">
                  <span v-if="promoCheck.currentRank === t.id" class="tag cur">目前爵位</span>
                  <span v-else-if="nobleTierNumber(promoCheck.currentRank) > t.tier" class="tag done">✓ 已超越</span>
                  <span v-else-if="promoCheck.nextMeta?.id === t.id" class="tag next">下一目標</span>
                  <span v-else class="tag lock">未解鎖</span>
                </div>
              </div>
            </div>
          </section>

          <!-- 晉爵三條件檢核與授勳儀式按鈕 -->
          <section v-if="promoCheck.nextMeta" class="panel-box investiture-box">
            <div class="box-head">
              <strong>👑 晉升【{{ promoCheck.factionName }}・{{ promoCheck.nextMeta.label }}】條件檢核</strong>
              <span class="crest-pill">{{ promoCheck.nextMeta.icon }} {{ promoCheck.nextMeta.crestName }}</span>
            </div>

            <ul class="check-list">
              <li :class="{ pass: promoCheck.repOk }">
                <span class="ck">{{ promoCheck.repOk ? '✅' : '⬜' }}</span>
                <span>本國聲望達 <b>{{ promoCheck.nextMeta.repRequired }}</b>（目前 {{ promoCheck.currentRep }}）</span>
              </li>
              <li :class="{ pass: promoCheck.sponsorOk }">
                <span class="ck">{{ promoCheck.sponsorOk ? '✅' : '⬜' }}</span>
                <span>
                  高階貴族書面引薦（需 <b>{{ promoCheck.nextMeta.minSponsorLabel }}</b>）
                  <template v-if="promoCheck.qualifyingSponsor">
                    —— 已獲 <b>{{ promoCheck.qualifyingSponsor.npcName }}</b>（{{ promoCheck.qualifyingSponsor.sponsorTitle }}）具名作保！
                  </template>
                </span>
              </li>
              <li :class="{ pass: promoCheck.moneyOk }">
                <span class="ck">{{ promoCheck.moneyOk ? '✅' : '⬜' }}</span>
                <span>
                  授勳禮金 <b>{{ formatMoney(promoCheck.finalFeeCc) }}</b>
                  <span v-if="promoCheck.feeDiscountPct > 0" class="disc">（原價 {{ formatMoney(promoCheck.baseFeeCc) }}，世界名聲減免 {{ promoCheck.feeDiscountPct }}%）</span>
                  ・目前持有 {{ formatMoney(s.money_cc) }}
                </span>
              </li>
            </ul>

            <button
              type="button"
              class="investiture-btn"
              :disabled="!promoCheck.canPromote"
              @click="onPromote"
            >
              <template v-if="promoCheck.canPromote">
                👑 舉行授勳敕封儀式・晉升【{{ promoCheck.nextMeta.label }}】
              </template>
              <template v-else>
                尚差條件，無法舉行授勳儀式
              </template>
            </button>
          </section>
        </div>

        <div class="right-col">
          <!-- 已持有引薦信 + 可尋訪高階貴族名錄 -->
          <section class="panel-box">
            <div class="box-head">
              <strong>📜 貴族引薦信與本國權貴名錄</strong>
              <span class="muted">對話懇請 或 3D 舌戰折服</span>
            </div>

            <div v-if="endorsements.length" class="letter-list">
              <div v-for="e in endorsements" :key="`${e.factionId}-${e.npcId}`" class="letter-card">
                <span class="wax-seal">🔴</span>
                <div>
                  <div class="lt-name">{{ e.npcName }} <span class="lt-title">{{ e.sponsorTitle }}</span></div>
                  <div class="lt-meta">第 {{ e.day }} 天簽署（{{ e.source === 'debate' ? '舌戰折服' : e.source === 'story' ? '劇情褒獎' : '交情作保' }}）</div>
                </div>
              </div>
            </div>
            <p v-else class="empty-hint">
              尚未取得【{{ promoCheck.factionName }}】的高階貴族引薦信。前往與下方的貴族培養交情後點「📜 懇請貴族引薦」，或透過「3D 舌戰・權貴背書」憑口才折服對方！
            </p>

            <div v-if="potentialSponsors.length" class="sponsor-sub">
              <div class="sub-label">可尋訪的高階貴族引薦人（{{ promoCheck.nextMeta ? `需 ${promoCheck.nextMeta.minSponsorLabel}` : '本國權貴' }}）</div>
              <div class="sponsor-grid">
                <div v-for="sp in potentialSponsors" :key="sp.npcId" class="sp-chip" :class="{ got: sp.endorsed }">
                  <span class="sp-n">{{ sp.name }}</span>
                  <span class="sp-t">{{ sp.sponsorTitle }}</span>
                  <span class="sp-l">📍 {{ sp.locationName }}</span>
                  <span v-if="sp.endorsed" class="sp-ok">✓ 已作保</span>
                </div>
              </div>
            </div>
          </section>

          <!-- 領地俸祿與跨國已獲爵位 -->
          <section class="panel-box">
            <div class="box-head">
              <strong>💰 領地俸祿與已獲爵位</strong>
              <span class="muted">每 30 天可領取一次歲貢</span>
            </div>
            <div v-if="heldTitles.length" class="held-list">
              <div v-for="h in heldTitles" :key="h.factionId" class="held-row">
                <div>
                  <div class="h-title">{{ h.meta.icon }} {{ h.factionName }}・<b>{{ h.meta.label }}</b></div>
                  <div class="h-sub">每 30 天歲貢 {{ formatMoney(h.meta.stipendCc) }}</div>
                </div>
                <button
                  type="button"
                  class="small stipend-btn"
                  :disabled="!h.stipend.eligible"
                  @click="onClaimStipend(h.factionId)"
                >
                  <template v-if="h.stipend.eligible">💰 領取 {{ formatMoney(h.stipend.amountCc) }}</template>
                  <template v-else>尚差 {{ h.stipend.daysLeft }} 天</template>
                </button>
              </div>
            </div>
            <p v-else class="empty-hint">尚未受封任何王國爵位。受封「騎士」起即可每 30 天領取專屬領地俸祿。</p>
            <div v-if="stipendStatus && promoCheck.currentRank && stipendStatus.eligible" class="stipend-tip">
              ✦ 本國領地歲貢已備妥，點擊上方按鈕即可入庫！
            </div>
          </section>

          <!-- 世界名聲・傳奇事蹟編年史 -->
          <section class="panel-box">
            <div class="box-head">
              <strong>📖 世界名聲・傳奇事蹟編年史</strong>
              <span class="muted">最近 {{ fameDeeds.length }} 筆</span>
            </div>
            <ul v-if="fameDeeds.length" class="deed-list">
              <li v-for="d in fameDeeds" :key="d.id">
                <span class="d-ic">{{ DEED_ICON[d.category] ?? '✦' }}</span>
                <div class="d-body">
                  <div class="d-txt">{{ d.title }}</div>
                  <div class="d-meta">第 {{ d.day }} 天・{{ d.location }}</div>
                </div>
                <span class="d-val">+{{ d.delta }}</span>
              </li>
            </ul>
            <p v-else class="empty-hint">
              討伐層主與世界首領、公會晉階、完成重要篇章、舌戰折服權貴或受封爵位，都會讓你的名聲傳遍埃隆迪亞大陸！
            </p>
          </section>
        </div>
      </div>

      <!-- 授勳敕封皇室詔書慶賀浮層 -->
      <div v-if="decreeModal && decreeModal.rank" class="decree-overlay" @click="decreeModal = null">
        <div class="decree-scroll" @click.stop>
          <div class="decree-crown">{{ decreeModal.rank.icon }}</div>
          <div class="decree-kicker">ROYAL INVESTITURE DECREE · 王廷授勳詔書</div>
          <h3 class="decree-title">敕封【{{ decreeModal.factionName }}・{{ decreeModal.rank.label }}】</h3>
          <p class="decree-body">「{{ decreeModal.rank.decreeLine }}」</p>
          <div class="decree-details">
            <div>紋章頒賜：<b>{{ decreeModal.rank.crestName }}</b></div>
            <div v-if="decreeModal.sponsor">具名引薦人：<b>{{ decreeModal.sponsor.npcName }}</b>（{{ decreeModal.sponsor.sponsorTitle }}）</div>
            <div>聲望上限解封：<b>{{ decreeModal.rank.repCapAfter }}</b>・世界名聲 <b>+{{ decreeModal.fameGained }}</b></div>
          </div>
          <button type="button" class="decree-ok" @click="decreeModal = null">收下紋章與詔書</button>
        </div>
      </div>
    </div>
  </AppDialog>
</template>

<style scoped>
.nob-shell {
  display: grid;
  gap: 12px;
  position: relative;
  color: #3a2614;
}
.hero-banner {
  display: grid;
  grid-template-columns: 1.25fr 1fr;
  gap: 12px;
}
.fame-card,
.crest-card {
  padding: 13px 15px;
  border-radius: 8px;
  background: linear-gradient(145deg, #271b13 0%, #1b120d 100%);
  border: 1.5px solid rgba(212, 175, 55, 0.45);
  color: #f3e4c3;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.28);
  display: grid;
  gap: 8px;
}
.crest-card {
  border-color: color-mix(in srgb, var(--crest-c, #d4af37) 65%, #7c5b24);
}
.card-kicker {
  font-size: 11px;
  letter-spacing: 0.08em;
  color: #d6b676;
  font-weight: 700;
}
.fame-main,
.crest-main {
  display: flex;
  align-items: center;
  gap: 12px;
}
.fame-icon,
.crest-emblem {
  width: 48px;
  height: 48px;
  border-radius: 50%;
  display: grid;
  place-items: center;
  font-size: 24px;
  background: radial-gradient(circle, rgba(245, 200, 96, 0.25), rgba(45, 30, 18, 0.9));
  border: 1.5px solid rgba(226, 188, 102, 0.55);
  flex-shrink: 0;
}
.fame-title-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.fame-title {
  font-size: 18px;
}
.fame-score {
  font-size: 12px;
  color: #f5d896;
  background: rgba(245, 210, 118, 0.14);
  padding: 1px 7px;
  border-radius: 999px;
}
.fame-desc,
.crest-sub,
.crest-meta {
  margin: 2px 0 0;
  font-size: 12px;
  color: #cbb894;
  line-height: 1.4;
}
.crest-title {
  font-size: 17px;
  font-weight: 800;
  color: #ffe39c;
}
.bar-wrap {
  display: grid;
  gap: 4px;
}
.bar-track {
  height: 7px;
  border-radius: 999px;
  background: rgba(255, 240, 205, 0.12);
  overflow: hidden;
}
.bar-track.lg {
  height: 10px;
  background: rgba(94, 62, 28, 0.16);
}
.bar-fill.fame {
  height: 100%;
  background: linear-gradient(90deg, #d97706, #fbbf24, #fde68a);
  transition: width 0.3s ease;
}
.bar-fill.rep {
  height: 100%;
  background: linear-gradient(90deg, #2563eb, #60a5fa, #93c5fd);
  transition: width 0.3s ease;
}
.bar-note {
  font-size: 11px;
  color: #cbb894;
}
.fame-buffs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.buff-pill {
  font-size: 11px;
  padding: 2px 8px;
  border-radius: 999px;
  background: rgba(212, 175, 55, 0.14);
  border: 1px solid rgba(212, 175, 55, 0.35);
  color: #f6e1ae;
}
.faction-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.ftab {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 5px 10px;
  border-radius: 999px;
  border: 1px solid rgba(140, 98, 46, 0.38);
  background: #f6ebd5;
  color: #4f351a;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
}
.ftab.active {
  background: linear-gradient(180deg, #3b2615, #23160c);
  color: #ffe39c;
  border-color: #d4af37;
}
.ftab.ready {
  box-shadow: 0 0 0 2px rgba(245, 180, 40, 0.45);
}
.ftab-rank {
  font-size: 11px;
  opacity: 0.82;
}
.ftab-spark {
  color: #f59e0b;
}
.main-grid {
  display: grid;
  grid-template-columns: 1.25fr 1fr;
  gap: 12px;
  align-items: start;
}
.left-col,
.right-col {
  display: grid;
  gap: 12px;
}
.panel-box {
  padding: 12px 14px;
  border-radius: 8px;
  background: linear-gradient(180deg, #fbf4e4, #f3e6cb);
  border: 1px solid rgba(154, 112, 54, 0.38);
  display: grid;
  gap: 8px;
}
.box-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.rep-readout {
  font-size: 12px;
  color: #5b3d1e;
}
.box-note {
  margin: 0;
  font-size: 12px;
  color: #5e4124;
  line-height: 1.5;
}
.ok-txt {
  color: #166534;
  font-weight: 700;
}
.tier-list {
  display: grid;
  gap: 7px;
}
.tier-row {
  display: grid;
  grid-template-columns: 175px 1fr auto;
  gap: 8px;
  align-items: center;
  padding: 8px 10px;
  border-radius: 6px;
  background: rgba(255, 250, 238, 0.72);
  border: 1px solid rgba(155, 116, 62, 0.28);
}
.tier-row.owned {
  background: rgba(254, 243, 199, 0.55);
  border-color: color-mix(in srgb, var(--t-c) 55%, #b08230);
}
.tier-row.next {
  border: 1.5px solid #c98a1e;
  box-shadow: 0 2px 8px rgba(180, 120, 20, 0.14);
}
.tier-badge {
  display: flex;
  align-items: center;
  gap: 8px;
}
.ti {
  font-size: 20px;
}
.tn {
  font-size: 13px;
  font-weight: 800;
}
.t-req {
  font-size: 11px;
  font-weight: 600;
  color: #7c5628;
  margin-left: 3px;
}
.t-cap {
  font-size: 11px;
  color: #6d5133;
}
.tier-perks {
  margin: 0;
  padding-left: 16px;
  font-size: 11.5px;
  color: #4f371e;
  line-height: 1.45;
}
.tag {
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 999px;
  font-weight: 700;
  white-space: nowrap;
}
.tag.cur {
  background: #3b2615;
  color: #ffe39c;
}
.tag.done {
  background: rgba(34, 139, 78, 0.16);
  color: #166534;
}
.tag.next {
  background: rgba(217, 119, 6, 0.16);
  color: #9a3412;
}
.tag.lock {
  background: rgba(120, 100, 80, 0.14);
  color: #786450;
}
.investiture-box {
  background: linear-gradient(160deg, #fff8e6, #f3e0b5);
  border: 1.5px solid #c99a3a;
}
.crest-pill {
  font-size: 11.5px;
  font-weight: 700;
  color: #6e4512;
  background: rgba(212, 165, 55, 0.22);
  padding: 2px 8px;
  border-radius: 999px;
}
.check-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 6px;
  font-size: 12.5px;
}
.check-list li {
  display: flex;
  gap: 6px;
  align-items: baseline;
  color: #694927;
}
.check-list li.pass {
  color: #165e32;
}
.disc {
  font-size: 11px;
  color: #9a5b13;
}
.investiture-btn {
  padding: 9px 14px;
  border-radius: 7px;
  border: 1.5px solid #b47d1e;
  background: linear-gradient(180deg, #d99b26, #9d6812);
  color: #fffaf0;
  font-weight: 800;
  font-size: 13.5px;
  cursor: pointer;
  box-shadow: 0 4px 12px rgba(157, 104, 18, 0.35);
}
.investiture-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  box-shadow: none;
  background: #8a755b;
  border-color: #75614a;
}
.letter-list {
  display: grid;
  gap: 6px;
}
.letter-card {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 7px 10px;
  border-radius: 6px;
  background: #fff9ec;
  border: 1px solid rgba(185, 72, 60, 0.36);
}
.wax-seal {
  font-size: 16px;
}
.lt-name {
  font-size: 12.5px;
  font-weight: 800;
}
.lt-title {
  font-size: 11px;
  font-weight: 600;
  color: #8c5319;
  margin-left: 4px;
}
.lt-meta {
  font-size: 11px;
  color: #735739;
}
.empty-hint {
  margin: 0;
  font-size: 12px;
  color: #735a3e;
  line-height: 1.5;
}
.sponsor-sub {
  display: grid;
  gap: 6px;
  padding-top: 6px;
  border-top: 1px dashed rgba(154, 112, 54, 0.35);
}
.sub-label {
  font-size: 11.5px;
  font-weight: 700;
  color: #6b4b25;
}
.sponsor-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 6px;
}
.sp-chip {
  padding: 6px 8px;
  border-radius: 6px;
  background: rgba(255, 252, 244, 0.78);
  border: 1px solid rgba(154, 112, 54, 0.28);
  display: grid;
  gap: 2px;
  font-size: 11.5px;
}
.sp-chip.got {
  border-color: #2f855a;
  background: rgba(220, 252, 231, 0.5);
}
.sp-n {
  font-weight: 800;
}
.sp-t {
  font-size: 11px;
  color: #8a561e;
}
.sp-l {
  font-size: 10.5px;
  color: #6c5338;
}
.sp-ok {
  font-size: 10.5px;
  color: #166534;
  font-weight: 700;
}
.held-list {
  display: grid;
  gap: 6px;
}
.held-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 8px;
  padding: 7px 9px;
  border-radius: 6px;
  background: rgba(255, 250, 238, 0.8);
  border: 1px solid rgba(154, 112, 54, 0.28);
}
.h-title {
  font-size: 12.5px;
}
.h-sub {
  font-size: 11px;
  color: #705434;
}
.stipend-btn:not(:disabled) {
  background: linear-gradient(180deg, #c68d21, #926110);
  color: #fffaf0;
  border-color: #8f5f10;
  font-weight: 700;
}
.stipend-tip {
  font-size: 11.5px;
  color: #166534;
  font-weight: 700;
}
.deed-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: grid;
  gap: 6px;
  max-height: 220px;
  overflow-y: auto;
}
.deed-list li {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 5px 8px;
  border-radius: 5px;
  background: rgba(255, 250, 238, 0.72);
  border: 1px solid rgba(154, 112, 54, 0.22);
}
.d-ic {
  font-size: 15px;
}
.d-body {
  flex: 1;
  min-width: 0;
}
.d-txt {
  font-size: 12px;
  font-weight: 600;
}
.d-meta {
  font-size: 10.5px;
  color: #735739;
}
.d-val {
  font-size: 12px;
  font-weight: 800;
  color: #b45309;
}
.decree-overlay {
  position: fixed;
  inset: 0;
  z-index: 9999;
  background: rgba(12, 8, 5, 0.74);
  display: grid;
  place-items: center;
  padding: 18px;
}
.decree-scroll {
  max-width: 460px;
  width: 100%;
  padding: 26px 24px;
  border-radius: 12px;
  background: linear-gradient(160deg, #fff7df, #eed49b);
  border: 2.5px solid #c99224;
  box-shadow: 0 20px 54px rgba(0, 0, 0, 0.55);
  text-align: center;
  display: grid;
  gap: 10px;
  color: #36210d;
}
.decree-crown {
  font-size: 46px;
  line-height: 1;
}
.decree-kicker {
  font-size: 10.5px;
  letter-spacing: 0.16em;
  color: #8c5e18;
  font-weight: 800;
}
.decree-title {
  margin: 0;
  font-size: 21px;
  color: #5c3108;
}
.decree-body {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.65;
  color: #4f2f12;
  font-style: italic;
}
.decree-details {
  padding: 10px 12px;
  border-radius: 7px;
  background: rgba(255, 250, 238, 0.75);
  border: 1px solid rgba(180, 128, 40, 0.4);
  font-size: 12px;
  display: grid;
  gap: 4px;
}
.decree-ok {
  margin-top: 4px;
  padding: 9px 18px;
  border-radius: 8px;
  border: 1.5px solid #966412;
  background: linear-gradient(180deg, #d89a25, #9a6510);
  color: #fff;
  font-weight: 800;
  cursor: pointer;
}
@media (max-width: 820px) {
  .hero-banner,
  .main-grid {
    grid-template-columns: 1fr;
  }
  .tier-row {
    grid-template-columns: 1fr;
  }
}
</style>
