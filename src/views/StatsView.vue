<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { api, ApiError } from '@/api'
import type { DailyPoint, HeatmapPoint, ReviewSummary, StatsOverview } from '@shared/types'
import AnimatedNumber from '@/components/AnimatedNumber.vue'
import { readCache, writeCache } from '@/utils/cache'

const overview = ref<StatsOverview | null>(null)
const summary = ref<ReviewSummary | null>(null)
const heatmap = ref<HeatmapPoint[]>([])
const daily = ref<DailyPoint[]>([])
const loading = ref(true)
const error = ref('')

const langDist = computed(() => [
  { name: '英语', count: overview.value?.words_by_lang.en ?? 0, cls: 'fill-en' },
  { name: '日语', count: overview.value?.words_by_lang.ja ?? 0, cls: 'fill-ja' },
  { name: '韩语', count: overview.value?.words_by_lang.ko ?? 0, cls: 'fill-ko' }
])
const maxWords = computed(() => Math.max(1, ...langDist.value.map((item) => item.count)))
const maxDaily = computed(() => Math.max(1, ...daily.value.map((item) => item.reviews)))
const goalProgress = computed(() => {
  if (!summary.value || !summary.value.goal) return 0
  return Math.min(100, Math.round((summary.value.done_today / summary.value.goal) * 100))
})
const goodRatioLabel = computed(() => {
  if (!summary.value || summary.value.done_today <= 0) return '—'
  return `${summary.value.good_ratio}%`
})
const masteryRate = computed(() => {
  const total = Number(overview.value?.cards_total ?? 0)
  return total ? Math.round((Number(overview.value?.cards_mature ?? 0) / total) * 100) : 0
})
const practiceRate = computed(() => {
  const attempts = Number(overview.value?.practice_attempts ?? 0)
  return attempts ? Math.round((Number(overview.value?.practice_correct ?? 0) / attempts) * 100) : 0
})

const statCards = computed(() => [
  {
    label: '稳定卡片',
    value: overview.value?.cards_mature ?? 0,
    suffix: '',
    sub: `共 ${overview.value?.cards_total ?? 0} 张 · 掌握度 ${masteryRate.value}%`
  },
  {
    label: '练习正确率',
    value: practiceRate.value,
    suffix: '%',
    sub: `累计 ${overview.value?.practice_attempts ?? 0} 次作答`
  },
  {
    label: '累计生词',
    value: overview.value?.words_total ?? 0,
    suffix: '',
    sub: '英语 · 日语 · 韩语'
  },
  {
    label: '今日复习',
    value: overview.value?.today_reviews ?? 0,
    suffix: '',
    sub: `张 · 今日新增 ${overview.value?.today_new_words ?? 0} 词`
  }
])

function level(count: number): number {
  if (!count) return 0
  if (count < 4) return 1
  if (count < 10) return 2
  if (count < 20) return 3
  return 4
}

function barWidth(count: number): string {
  return Math.round((count / maxWords.value) * 100) + '%'
}

function barHeight(value: number): string {
  return Math.max(4, Math.round((value / maxDaily.value) * 100)) + '%'
}

interface StatsCache {
  overview: StatsOverview
  summary: ReviewSummary
  heatmap: HeatmapPoint[]
  daily: DailyPoint[]
}

function applyStats(data: StatsCache) {
  overview.value = data.overview
  summary.value = data.summary
  heatmap.value = data.heatmap
  daily.value = data.daily
}

async function load() {
  loading.value = true
  error.value = ''
  const cached = readCache<StatsCache>('stats.v2')
  if (cached) {
    applyStats(cached)
    loading.value = false
  }
  try {
    const [overviewData, summaryData, heatmapData, dailyData] = await Promise.all([
      api.statsOverview(),
      api.reviewSummary(),
      api.statsHeatmap(182),
      api.statsDaily(7)
    ])
    const fresh = {
      overview: overviewData,
      summary: summaryData,
      heatmap: heatmapData,
      daily: dailyData
    }
    applyStats(fresh)
    writeCache('stats.v2', fresh)
  } catch (err) {
    if (!cached) error.value = err instanceof ApiError ? err.message : '统计加载失败'
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <section class="stats-page">
    <div class="page-head">
      <p class="eyebrow">统计</p>
      <h1 class="serif">看见积累的形状。</h1>
      <p class="sub">稳定卡片、练习正确率与复习节奏，全部来自真实记录；打卡只作为辅助。</p>
    </div>

    <div v-if="loading" class="stats-skeleton" role="status" aria-busy="true">
      <span class="sr-only">正在统计</span>
      <div class="stat-grid">
        <div v-for="card in 4" :key="card" class="stat-card panel">
          <span class="skeleton" style="width: 76px; height: 12px" />
          <span class="skeleton" style="width: 64px; height: 32px; margin-top: 10px" />
          <span class="skeleton" style="width: 120px; height: 12px; margin-top: 10px" />
        </div>
      </div>
      <div class="panel skeleton-heatmap">
        <span class="skeleton" style="width: 180px; height: 16px" />
        <span class="skeleton" style="width: 100%; height: 96px; margin-top: 18px" />
      </div>
    </div>
    <div v-else-if="error" class="panel state-panel error">
      {{ error }}
      <button class="btn btn-ghost retry" @click="load">重试</button>
    </div>

    <template v-else>
      <div class="stat-grid">
        <div
          v-for="(card, index) in statCards"
          :key="card.label"
          v-reveal="{ delay: index * 50 }"
          class="stat-card panel"
        >
          <span class="label">{{ card.label }}</span>
          <strong class="value"><AnimatedNumber :value="card.value" :suffix="card.suffix" /></strong>
          <span class="sub">{{ card.sub }}</span>
        </div>
      </div>

      <div v-reveal="{ delay: 80 }" class="goal-strip panel">
        <div class="goal-text">
          <span>今日目标</span>
          <b>{{ summary?.done_today ?? 0 }} / {{ summary?.goal ?? 30 }}</b>
          <span class="muted">正确率 {{ goodRatioLabel }} · 连续 {{ summary?.streak ?? 0 }} 天</span>
        </div>
        <div class="progress-bar"><span :style="{ width: goalProgress + '%' }" /></div>
      </div>

      <RouterLink v-reveal="{ delay: 120 }" class="insight-banner panel" to="/insights">
        <div>
          <span class="eyebrow">学习诊断</span>
          <strong>完成率不等于掌握度</strong>
          <span class="insight-sub">看薄弱点、稳定卡片和今天最该做的三件事。</span>
        </div>
        <span class="insight-arrow" aria-hidden="true">→</span>
      </RouterLink>

      <div class="stats-charts">
        <div v-reveal="{ delay: 40 }" class="panel chart-panel heatmap-panel">
          <div class="section-head">
            <h2>近 26 周学习热力图</h2>
            <span class="muted">颜色越深，复习越多</span>
          </div>
          <div class="heatmap">
            <i
              v-for="point in heatmap"
              :key="point.date"
              :class="['cell', `l${level(point.count)}`]"
              :title="`${point.date} · ${point.count} 次复习`"
            />
          </div>
          <div class="heat-legend">
            <span>少</span>
            <i class="cell l0" /><i class="cell l1" /><i class="cell l2" /><i class="cell l3" /><i class="cell l4" />
            <span>多</span>
          </div>
        </div>

        <div v-reveal="{ delay: 100 }" class="panel chart-panel">
          <div class="section-head">
            <h2>生词分布</h2>
            <span class="muted">共 {{ overview?.words_total ?? 0 }} 词</span>
          </div>
          <div class="dist">
            <div v-for="item in langDist" :key="item.name" class="dist-row">
              <div class="dist-head"><span>{{ item.name }}</span><b>{{ item.count }} 词</b></div>
              <div class="dist-track"><div class="dist-fill" :class="item.cls" :style="{ width: barWidth(item.count) }" /></div>
            </div>
          </div>
        </div>

        <div v-reveal="{ delay: 160 }" class="panel chart-panel">
          <div class="section-head">
            <h2>最近 7 天复习量</h2>
            <span class="muted">张 / 天</span>
          </div>
          <div class="daily-bars">
            <div v-for="point in daily" :key="point.date" class="bar-col">
              <div class="bar-track"><div class="bar" :style="{ height: barHeight(point.reviews) }" /></div>
              <span class="bar-label">{{ point.date.slice(5) }}</span>
            </div>
          </div>
        </div>
      </div>
    </template>
  </section>
</template>

<style scoped>
.stats-page {
  max-width: 1000px;
  margin: 0 auto;
}

.retry {
  margin-top: 12px;
  padding: 6px 14px;
  font-size: 13px;
}

.stat-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 14px;
}

.stat-card {
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.stat-card .label {
  font-size: 11.5px;
  letter-spacing: 0.1em;
  color: var(--ink-faint);
  font-weight: 600;
}

.stat-card .value {
  font-family: var(--serif);
  font-size: 31px;
  line-height: 1.2;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
}

.stat-card .sub {
  font-size: 12px;
  color: var(--ink-soft);
}

.goal-strip {
  margin-top: 14px;
  padding: 16px 20px;
}

.goal-text {
  display: flex;
  align-items: baseline;
  gap: 10px;
  flex-wrap: wrap;
  font-size: 13.5px;
  color: var(--ink-soft);
}

.goal-text b {
  font-family: var(--serif);
  font-size: 20px;
  color: var(--jade-deep);
  font-variant-numeric: tabular-nums;
}

.progress-bar {
  height: 8px;
  background: var(--surface-2);
  border-radius: 999px;
  overflow: hidden;
  margin-top: 10px;
}

.progress-bar span {
  display: block;
  height: 100%;
  background: linear-gradient(90deg, var(--jade), var(--jade-mid));
  border-radius: 999px;
  transition: width 0.35s ease;
}

.insight-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 18px;
  margin-top: 14px;
  padding: 16px 20px;
  text-decoration: none;
  color: var(--ink);
  border-left: 3px solid var(--amber);
  transition: border-color 0.18s ease, transform 0.18s ease;
}

.insight-banner:hover {
  border-left-color: var(--jade);
  transform: translateY(-1px);
}

.insight-banner > div {
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.insight-banner strong {
  font-family: var(--serif);
  font-size: 18px;
  font-weight: 600;
}

.insight-sub {
  font-size: 12.5px;
  color: var(--ink-soft);
}

.insight-arrow {
  font-size: 20px;
  color: var(--jade);
}

.stats-charts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 16px;
  margin-top: 16px;
}

.chart-panel {
  padding: 20px 22px;
}

.heatmap-panel {
  grid-column: 1 / -1;
}

.heatmap {
  display: grid;
  grid-template-rows: repeat(7, 11px);
  grid-auto-flow: column;
  grid-auto-columns: 11px;
  gap: 3px;
  overflow-x: auto;
  padding: 6px 0 2px;
}

.cell {
  width: 11px;
  height: 11px;
  border-radius: 2.5px;
  display: block;
}

.l0 {
  background: var(--heat-0);
}

.l1 {
  background: var(--heat-1);
}

.l2 {
  background: var(--heat-2);
}

.l3 {
  background: var(--heat-3);
}

.l4 {
  background: var(--heat-4);
}

.heat-legend {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 4px;
  font-size: 11px;
  color: var(--ink-faint);
  margin-top: 6px;
}

.heat-legend .cell {
  width: 10px;
  height: 10px;
  border-radius: 2px;
}

.dist {
  display: flex;
  flex-direction: column;
  gap: 15px;
  margin-top: 6px;
}

.dist-head {
  display: flex;
  justify-content: space-between;
  font-size: 13px;
  margin-bottom: 6px;
}

.dist-head b {
  font-weight: 600;
}

.dist-track {
  height: 10px;
  border-radius: 999px;
  background: var(--surface-2);
  overflow: hidden;
}

.dist-fill {
  height: 100%;
  border-radius: 999px;
  transition: width 0.35s ease;
}

.fill-en {
  background: var(--jade);
}

.fill-ja {
  background: var(--amber);
}

.fill-ko {
  background: var(--blue);
}

.daily-bars {
  display: flex;
  gap: 8px;
  align-items: flex-end;
  margin-top: 14px;
}

.bar-col {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.bar-track {
  height: 120px;
  width: 100%;
  display: flex;
  align-items: flex-end;
}

.bar {
  width: 100%;
  border-radius: 6px 6px 2px 2px;
  background: linear-gradient(180deg, var(--jade-mid), var(--jade-deep));
  min-height: 4px;
  transition: height 0.35s ease;
}

.bar-label {
  font-size: 10.5px;
  color: var(--ink-faint);
  white-space: nowrap;
}

.stats-skeleton {
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.skeleton-heatmap {
  padding: 22px;
}

@media (max-width: 980px) {
  .stat-grid {
    grid-template-columns: 1fr 1fr;
  }

  .stats-charts {
    grid-template-columns: 1fr;
  }

  .heatmap-panel {
    grid-column: auto;
  }
}

@media (max-width: 680px) {
  .stat-card .value {
    font-size: 26px;
  }
}
</style>
