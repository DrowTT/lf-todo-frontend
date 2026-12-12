<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, watch } from 'vue'
import type { TaskDueState } from '../../../shared/types/models'
import { CalendarDays, ChevronDown, ChevronLeft, ChevronRight, Clock3 } from 'lucide-vue-next'
import { useMinuteNow } from '../composables/useMinuteNow'
import {
  cloneTaskDueState,
  createTaskDueStateFromInputs,
  EMPTY_TASK_DUE_STATE,
  formatTaskDueDateInputValue,
  formatTaskDueLabel,
  formatTaskDueTimeInputValue,
  formatTaskDueTitle,
  getTaskDueTone,
  hasTaskDue
} from '../utils/taskDue'

const PANEL_WIDTH = 282
const PANEL_GAP = 8
const VIEWPORT_PADDING = 12
const WEEKDAY_LABELS = ['一', '二', '三', '四', '五', '六', '日']
const MONTH_LABELS = [
  '1月',
  '2月',
  '3月',
  '4月',
  '5月',
  '6月',
  '7月',
  '8月',
  '9月',
  '10月',
  '11月',
  '12月'
]
const TIME_PRESETS = ['09:00', '12:00', '14:00', '18:00', '21:00']

type CalendarMode = 'day' | 'month' | 'year'

interface CalendarCell {
  key: string
  dateStr: string
  day: number
  isCurrentMonth: boolean
  isToday: boolean
  isSelected: boolean
}

const props = withDefaults(
  defineProps<{
    dueState: TaskDueState
    completed?: boolean
    disabled?: boolean
    emptyLabel?: string
    align?: 'left' | 'right'
    variant?: 'input' | 'meta' | 'icon'
  }>(),
  {
    completed: false,
    disabled: false,
    emptyLabel: '截止日期',
    align: 'left',
    variant: 'meta'
  }
)

const emit = defineEmits<{
  apply: [value: TaskDueState]
  openChange: [value: boolean]
}>()

const now = useMinuteNow()

const open = ref(false)
const triggerRef = ref<HTMLElement | null>(null)
const panelRef = ref<HTMLElement | null>(null)
const dateValue = ref('')
const timeValue = ref('18:00')
const hourInput = ref('18')
const minuteInput = ref('00')
const withTime = ref(false)
const viewYear = ref(new Date().getFullYear())
const viewMonth = ref(new Date().getMonth()) // 0-11
const calendarMode = ref<CalendarMode>('day')
let viewportChangeRaf = 0

const panelPosition = ref<{
  top: number
  left: number
  width: number
  maxHeight: number
  placement: 'top' | 'bottom'
} | null>(null)

function pad(value: number): string {
  return value.toString().padStart(2, '0')
}

function formatYmd(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

function parseYmd(value: string): { year: number; month: number; day: number } | null {
  if (!value) return null
  const [y, m, d] = value.split('-').map(Number)
  if (!Number.isInteger(y) || !Number.isInteger(m) || !Number.isInteger(d)) return null
  return { year: y, month: m - 1, day: d }
}

const todayStr = computed(() => formatYmd(new Date(now.value)))
const hasDueDate = computed(() => hasTaskDue(props.dueState))
const previewDueState = computed(
  () => createTaskDueStateFromInputs(dateValue.value, withTime.value, timeValue.value) ?? null
)
const canSave = computed(() => previewDueState.value !== null)
const triggerTone = computed(() => getTaskDueTone(props.dueState, props.completed, now.value))
const triggerLabel = computed(() =>
  hasDueDate.value ? formatTaskDueLabel(props.dueState, now.value) : props.emptyLabel
)
const triggerTitle = computed(() =>
  hasDueDate.value ? formatTaskDueTitle(props.dueState) : '设置截止日期'
)

const todayDate = computed(() => new Date(now.value))
const yearRangeStart = computed(() => Math.floor(viewYear.value / 12) * 12)
const yearRangeOptions = computed(() =>
  Array.from({ length: 12 }, (_, idx) => yearRangeStart.value + idx)
)
const navHeading = computed(() => {
  if (calendarMode.value === 'year') {
    return `${yearRangeStart.value} - ${yearRangeStart.value + 11}`
  }
  if (calendarMode.value === 'month') {
    return `${viewYear.value}年`
  }
  return `${viewYear.value}年${viewMonth.value + 1}月`
})
const isViewingCurrentMonth = computed(() => {
  const today = todayDate.value
  return viewYear.value === today.getFullYear() && viewMonth.value === today.getMonth()
})
const selectedParsed = computed(() => parseYmd(dateValue.value))

const quickOptions = computed(() => {
  const base = new Date(now.value)
  base.setHours(0, 0, 0, 0)

  const today = new Date(base)
  const tomorrow = new Date(base)
  tomorrow.setDate(base.getDate() + 1)

  // 本周日（若今天已是周日，则取下周日）
  const dayOfWeek = base.getDay() // 0 = 周日
  const daysToSunday = dayOfWeek === 0 ? 7 : 7 - dayOfWeek
  const weekend = new Date(base)
  weekend.setDate(base.getDate() + daysToSunday)

  // 下周一
  const daysToNextMonday = dayOfWeek === 0 ? 1 : 8 - dayOfWeek
  const nextMonday = new Date(base)
  nextMonday.setDate(base.getDate() + daysToNextMonday)

  return [
    { label: '今天', dateStr: formatYmd(today) },
    { label: '明天', dateStr: formatYmd(tomorrow) },
    { label: '本周末', dateStr: formatYmd(weekend) },
    { label: '下周一', dateStr: formatYmd(nextMonday) }
  ]
})

const calendarCells = computed<CalendarCell[]>(() => {
  const year = viewYear.value
  const month = viewMonth.value
  const firstDay = new Date(year, month, 1)
  // 转为周一起始（0 = 周一, 6 = 周日），固定 6 行 42 格，切月时面板高度稳定不跳动
  const startOffset = (firstDay.getDay() + 6) % 7
  const gridStart = new Date(year, month, 1 - startOffset)
  const cells: CalendarCell[] = []

  for (let i = 0; i < 42; i++) {
    const cellDate = new Date(
      gridStart.getFullYear(),
      gridStart.getMonth(),
      gridStart.getDate() + i
    )
    const dateStr = formatYmd(cellDate)
    cells.push({
      key: dateStr,
      dateStr,
      day: cellDate.getDate(),
      isCurrentMonth: cellDate.getMonth() === month && cellDate.getFullYear() === year,
      isToday: dateStr === todayStr.value,
      isSelected: dateStr === dateValue.value
    })
  }

  return cells
})

const footerSummary = computed(() => {
  if (!previewDueState.value) {
    return '请选择日期'
  }

  const parsed = parseYmd(dateValue.value)
  if (!parsed) return '请选择日期'
  const base = `${parsed.month + 1}月${parsed.day}日`
  return withTime.value ? `${base} ${timeValue.value}` : base
})

watch(
  () => props.dueState,
  () => {
    if (!open.value) {
      syncDraftFromProps()
    }
  },
  { deep: true }
)

function syncTimeInputs(value: string) {
  const [h, m] = value.split(':')
  hourInput.value = pad(Math.min(23, Math.max(0, Number(h) || 0)))
  minuteInput.value = pad(Math.min(59, Math.max(0, Number(m) || 0)))
  timeValue.value = `${hourInput.value}:${minuteInput.value}`
}

function syncDraftFromProps() {
  const nextDueState = cloneTaskDueState(props.dueState)
  dateValue.value = formatTaskDueDateInputValue(nextDueState)
  syncTimeInputs(formatTaskDueTimeInputValue(nextDueState))
  withTime.value = nextDueState.due_precision === 'datetime'

  const parsed = parseYmd(dateValue.value)
  if (parsed) {
    viewYear.value = parsed.year
    viewMonth.value = parsed.month
  } else {
    const today = new Date(now.value)
    viewYear.value = today.getFullYear()
    viewMonth.value = today.getMonth()
  }
}

function stepCalendar(delta: number) {
  if (calendarMode.value === 'year') {
    viewYear.value += delta * 12
    return
  }

  if (calendarMode.value === 'month') {
    viewYear.value += delta
    return
  }

  const target = new Date(viewYear.value, viewMonth.value + delta, 1)
  viewYear.value = target.getFullYear()
  viewMonth.value = target.getMonth()
}

function toggleCalendarMode() {
  if (calendarMode.value === 'day') {
    calendarMode.value = 'month'
    return
  }

  if (calendarMode.value === 'month') {
    calendarMode.value = 'year'
    return
  }

  calendarMode.value = 'day'
}

function selectMonth(monthIndex: number) {
  viewMonth.value = monthIndex
  calendarMode.value = 'day'
}

function selectYear(year: number) {
  viewYear.value = year
  calendarMode.value = 'month'
}

function jumpToCurrentMonth() {
  const today = new Date(now.value)
  viewYear.value = today.getFullYear()
  viewMonth.value = today.getMonth()
  calendarMode.value = 'day'
}

function selectDateStr(dateStr: string) {
  dateValue.value = dateStr
  const parsed = parseYmd(dateStr)
  if (parsed) {
    viewYear.value = parsed.year
    viewMonth.value = parsed.month
  }
  calendarMode.value = 'day'
}

function handleCellDblClick(dateStr: string) {
  selectDateStr(dateStr)
  handleSave()
}

function applyTimePreset(preset: string) {
  syncTimeInputs(preset)
}

function handleHourInput(event: Event) {
  const raw = (event.target as HTMLInputElement).value.replace(/\D/g, '').slice(0, 2)
  hourInput.value = raw
  if (raw.length > 0) {
    const clamped = Math.min(23, Math.max(0, Number(raw)))
    timeValue.value = `${pad(clamped)}:${pad(Math.min(59, Math.max(0, Number(minuteInput.value) || 0)))}`
  }
}

function handleMinuteInput(event: Event) {
  const raw = (event.target as HTMLInputElement).value.replace(/\D/g, '').slice(0, 2)
  minuteInput.value = raw
  if (raw.length > 0) {
    const clamped = Math.min(59, Math.max(0, Number(raw)))
    timeValue.value = `${pad(Math.min(23, Math.max(0, Number(hourInput.value) || 0)))}:${pad(clamped)}`
  }
}

function normalizeTimeInputs() {
  syncTimeInputs(`${hourInput.value}:${minuteInput.value}`)
}

function stepTimePart(part: 'hour' | 'minute', delta: number) {
  const currentHour = Math.min(23, Math.max(0, Number(hourInput.value) || 0))
  const currentMinute = Math.min(59, Math.max(0, Number(minuteInput.value) || 0))

  if (part === 'hour') {
    const nextHour = (currentHour + delta + 24) % 24
    syncTimeInputs(`${pad(nextHour)}:${pad(currentMinute)}`)
    return
  }

  const nextMinute = (currentMinute + delta + 60) % 60
  syncTimeInputs(`${pad(currentHour)}:${pad(nextMinute)}`)
}

function updatePanelPosition() {
  const trigger = triggerRef.value
  if (!trigger) {
    panelPosition.value = null
    return
  }

  const rect = trigger.getBoundingClientRect()
  const panelHeight = panelRef.value?.scrollHeight ?? 320
  const viewportMaxHeight = Math.max(180, window.innerHeight - VIEWPORT_PADDING * 2)
  const availableBelow = Math.max(
    0,
    window.innerHeight - rect.bottom - PANEL_GAP - VIEWPORT_PADDING
  )
  const availableAbove = Math.max(0, rect.top - PANEL_GAP - VIEWPORT_PADDING)
  const placement =
    panelHeight > availableBelow && availableAbove > availableBelow ? 'top' : 'bottom'

  // 用整个窗口可用高度兜底，优先完整展示不截断、不出现内部滚动条
  const maxHeight = viewportMaxHeight
  const effectiveHeight = Math.min(panelHeight, maxHeight)
  const maxLeft = Math.max(VIEWPORT_PADDING, window.innerWidth - PANEL_WIDTH - VIEWPORT_PADDING)
  const preferredLeft = props.align === 'right' ? rect.right - PANEL_WIDTH : rect.left
  const preferredTop =
    placement === 'top' ? rect.top - PANEL_GAP - effectiveHeight : rect.bottom + PANEL_GAP
  const constrainedTop = Math.min(
    Math.max(VIEWPORT_PADDING, preferredTop),
    window.innerHeight - VIEWPORT_PADDING - effectiveHeight
  )

  panelPosition.value = {
    top: constrainedTop,
    left: Math.min(Math.max(VIEWPORT_PADDING, preferredLeft), maxLeft),
    width: PANEL_WIDTH,
    maxHeight,
    placement
  }
}

async function openPopover() {
  if (props.disabled) {
    return
  }

  calendarMode.value = 'day'
  syncDraftFromProps()
  open.value = true
  updatePanelPosition()
  await nextTick()
  updatePanelPosition()
}

function closePopover() {
  open.value = false
}

function togglePopover() {
  if (open.value) {
    closePopover()
    return
  }

  void openPopover()
}

function handleClear() {
  closePopover()
  emit('apply', cloneTaskDueState(EMPTY_TASK_DUE_STATE))
}

function handleSave() {
  normalizeTimeInputs()
  if (!previewDueState.value) {
    return
  }

  const nextState = cloneTaskDueState(previewDueState.value)
  closePopover()
  emit('apply', nextState)
}

function handleDocumentPointerDown(event: MouseEvent) {
  if (!open.value) {
    return
  }

  const target = event.target as Node

  if (triggerRef.value?.contains(target) || panelRef.value?.contains(target)) {
    return
  }

  closePopover()
}

function handleDocumentKeydown(event: KeyboardEvent) {
  if (!open.value) return
  if (event.key === 'Escape') {
    event.preventDefault()
    event.stopPropagation()
    closePopover()
  }
}

function handleViewportChange(event?: Event) {
  if (!open.value) {
    return
  }

  const target = event?.target

  if (
    target instanceof Node &&
    (panelRef.value?.contains(target) || triggerRef.value?.contains(target))
  ) {
    return
  }

  const rect = triggerRef.value?.getBoundingClientRect()
  if (
    rect &&
    (rect.bottom < VIEWPORT_PADDING ||
      rect.top > window.innerHeight - VIEWPORT_PADDING ||
      rect.right < VIEWPORT_PADDING ||
      rect.left > window.innerWidth - VIEWPORT_PADDING)
  ) {
    closePopover()
    return
  }

  if (viewportChangeRaf) {
    window.cancelAnimationFrame(viewportChangeRaf)
  }

  viewportChangeRaf = window.requestAnimationFrame(() => {
    viewportChangeRaf = 0
    updatePanelPosition()
  })
}

onMounted(() => {
  syncDraftFromProps()
})

onUnmounted(() => {
  unbindGlobalListeners()
  if (open.value) {
    open.value = false
    emit('openChange', false)
  }
})

watch(
  open,
  (value) => {
    emit('openChange', value)

    if (value) {
      bindGlobalListeners()
      return
    }

    unbindGlobalListeners()
  },
  { flush: 'sync' }
)

watch([withTime, viewYear, viewMonth, calendarMode], async () => {
  if (!open.value) {
    return
  }

  // 开启具体时间但尚未选日期时，默认选中今天减少一步点击
  if (withTime.value && !dateValue.value) {
    selectDateStr(todayStr.value)
  }

  await nextTick()
  updatePanelPosition()
})

function bindGlobalListeners() {
  document.addEventListener('mousedown', handleDocumentPointerDown)
  document.addEventListener('keydown', handleDocumentKeydown)
  window.addEventListener('resize', handleViewportChange)
  window.addEventListener('scroll', handleViewportChange, true)
}

function unbindGlobalListeners() {
  document.removeEventListener('mousedown', handleDocumentPointerDown)
  document.removeEventListener('keydown', handleDocumentKeydown)
  window.removeEventListener('resize', handleViewportChange)
  window.removeEventListener('scroll', handleViewportChange, true)

  if (viewportChangeRaf) {
    window.cancelAnimationFrame(viewportChangeRaf)
    viewportChangeRaf = 0
  }
}
</script>

<template>
  <button
    ref="triggerRef"
    v-tooltip="open ? '' : triggerTitle"
    type="button"
    class="due-trigger"
    :class="[
      `due-trigger--${variant}`,
      `due-trigger--tone-${triggerTone}`,
      { 'due-trigger--empty': !hasDueDate }
    ]"
    :disabled="disabled"
    :aria-label="triggerTitle"
    @click.stop="togglePopover"
    @dblclick.stop
  >
    <CalendarDays
      class="due-trigger__icon"
      :size="variant === 'input' ? 14 : variant === 'icon' ? 14 : 12"
    />
    <span v-if="variant !== 'icon'" class="due-trigger__label">{{ triggerLabel }}</span>
    <Clock3
      v-if="variant !== 'icon' && hasDueDate && dueState.due_precision === 'datetime'"
      class="due-trigger__clock"
      :size="11"
    />
  </button>

  <Transition name="due-pop">
    <Teleport to="body">
      <div
        v-if="open && panelPosition"
        ref="panelRef"
        class="due-panel"
        :class="`due-panel--${panelPosition.placement}`"
        :style="{
          top: `${panelPosition.top}px`,
          left: `${panelPosition.left}px`,
          width: `${panelPosition.width}px`,
          maxHeight: `${panelPosition.maxHeight}px`
        }"
        @click.stop
      >
        <!-- 快捷日期选择 -->
        <div class="due-panel__quick-row">
          <button
            v-for="item in quickOptions"
            :key="item.label"
            type="button"
            class="due-panel__quick-chip"
            :class="{ 'due-panel__quick-chip--active': dateValue === item.dateStr }"
            @click="selectDateStr(item.dateStr)"
          >
            {{ item.label }}
          </button>
        </div>

        <!-- 自研极简月历（支持 日 / 月 / 年 三级快切） -->
        <div class="calendar">
          <div class="calendar__nav">
            <button
              type="button"
              class="calendar__month-btn"
              :title="
                calendarMode === 'day'
                  ? '切换月份/年份'
                  : calendarMode === 'month'
                    ? '选择年份'
                    : '返回日历'
              "
              @click="toggleCalendarMode"
            >
              <span>{{ navHeading }}</span>
              <ChevronDown
                :size="13"
                class="calendar__mode-chevron"
                :class="{ 'calendar__mode-chevron--open': calendarMode !== 'day' }"
              />
            </button>
            <div class="calendar__nav-actions">
              <button
                v-if="!isViewingCurrentMonth || calendarMode !== 'day'"
                type="button"
                class="calendar__today-btn"
                title="回到本月"
                @click="jumpToCurrentMonth"
              >
                今
              </button>
              <button
                type="button"
                class="calendar__step-btn"
                :aria-label="
                  calendarMode === 'year'
                    ? '前 12 年'
                    : calendarMode === 'month'
                      ? '上一年'
                      : '上个月'
                "
                @click="stepCalendar(-1)"
              >
                <ChevronLeft :size="14" />
              </button>
              <button
                type="button"
                class="calendar__step-btn"
                :aria-label="
                  calendarMode === 'year'
                    ? '后 12 年'
                    : calendarMode === 'month'
                      ? '下一年'
                      : '下个月'
                "
                @click="stepCalendar(1)"
              >
                <ChevronRight :size="14" />
              </button>
            </div>
          </div>

          <template v-if="calendarMode === 'day'">
            <div class="calendar__weekdays">
              <span v-for="label in WEEKDAY_LABELS" :key="label" class="calendar__weekday">
                {{ label }}
              </span>
            </div>

            <div class="calendar__grid">
              <button
                v-for="cell in calendarCells"
                :key="cell.key"
                type="button"
                class="calendar__cell"
                :class="{
                  'calendar__cell--muted': !cell.isCurrentMonth,
                  'calendar__cell--today': cell.isToday,
                  'calendar__cell--selected': cell.isSelected
                }"
                @click="selectDateStr(cell.dateStr)"
                @dblclick="handleCellDblClick(cell.dateStr)"
              >
                <span>{{ cell.day }}</span>
                <span v-if="cell.isToday" class="calendar__today-dot" aria-hidden="true"></span>
              </button>
            </div>
          </template>

          <div v-else-if="calendarMode === 'month'" class="calendar__picker-grid">
            <button
              v-for="(label, idx) in MONTH_LABELS"
              :key="label"
              type="button"
              class="calendar__picker-cell"
              :class="{
                'calendar__picker-cell--current':
                  viewYear === todayDate.getFullYear() && idx === todayDate.getMonth(),
                'calendar__picker-cell--selected':
                  selectedParsed?.year === viewYear && selectedParsed?.month === idx
              }"
              @click="selectMonth(idx)"
            >
              <span>{{ label }}</span>
              <span
                v-if="viewYear === todayDate.getFullYear() && idx === todayDate.getMonth()"
                class="calendar__today-dot"
                aria-hidden="true"
              ></span>
            </button>
          </div>

          <div v-else class="calendar__picker-grid">
            <button
              v-for="year in yearRangeOptions"
              :key="year"
              type="button"
              class="calendar__picker-cell"
              :class="{
                'calendar__picker-cell--current': year === todayDate.getFullYear(),
                'calendar__picker-cell--selected':
                  selectedParsed?.year === year || viewYear === year
              }"
              @click="selectYear(year)"
            >
              <span>{{ year }}</span>
              <span
                v-if="year === todayDate.getFullYear()"
                class="calendar__today-dot"
                aria-hidden="true"
              ></span>
            </button>
          </div>
        </div>

        <!-- 具体时间切换与无原生时间输入 -->
        <div class="due-panel__time-section">
          <label class="due-panel__time-toggle">
            <span class="due-panel__time-label">
              <Clock3 :size="13" />
              <span>具体时间</span>
            </span>
            <span class="due-switch">
              <input v-model="withTime" type="checkbox" class="due-switch__input" />
              <span class="due-switch__track"></span>
            </span>
          </label>

          <div v-if="withTime" class="due-panel__time-controls">
            <div class="due-panel__time-presets">
              <button
                v-for="preset in TIME_PRESETS"
                :key="preset"
                type="button"
                class="due-panel__time-preset"
                :class="{ 'due-panel__time-preset--active': timeValue === preset }"
                @click="applyTimePreset(preset)"
              >
                {{ preset }}
              </button>
            </div>

            <div class="due-panel__time-editor">
              <span class="due-panel__time-editor-label">自定义</span>
              <div class="due-panel__time-fields">
                <input
                  :value="hourInput"
                  type="text"
                  inputmode="numeric"
                  maxlength="2"
                  class="due-panel__time-num"
                  aria-label="小时"
                  @input="handleHourInput"
                  @blur="normalizeTimeInputs"
                  @keydown.up.prevent="stepTimePart('hour', 1)"
                  @keydown.down.prevent="stepTimePart('hour', -1)"
                />
                <span class="due-panel__time-colon">:</span>
                <input
                  :value="minuteInput"
                  type="text"
                  inputmode="numeric"
                  maxlength="2"
                  class="due-panel__time-num"
                  aria-label="分钟"
                  @input="handleMinuteInput"
                  @blur="normalizeTimeInputs"
                  @keydown.up.prevent="stepTimePart('minute', 1)"
                  @keydown.down.prevent="stepTimePart('minute', -1)"
                />
              </div>
            </div>
          </div>
        </div>

        <!-- 底栏：已选摘要 / 清除 / 取消 / 确定 -->
        <div class="due-panel__footer">
          <div class="due-panel__footer-left">
            <button
              v-if="hasDueDate"
              type="button"
              class="due-panel__clear-btn"
              @click="handleClear"
            >
              清除
            </button>
            <span v-else class="due-panel__summary">{{ footerSummary }}</span>
          </div>

          <div class="due-panel__actions">
            <button
              type="button"
              class="due-panel__action due-panel__action--ghost"
              @click="closePopover"
            >
              取消
            </button>
            <button
              type="button"
              class="due-panel__action due-panel__action--primary"
              :disabled="!canSave"
              @click="handleSave"
            >
              确定
            </button>
          </div>
        </div>
      </div>
    </Teleport>
  </Transition>
</template>

<style scoped lang="scss">
@use '../styles/variables' as *;

.due-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border: none;
  box-sizing: border-box;
  cursor: pointer;
  vertical-align: middle;
  font-family: inherit;
  transition:
    background-color $transition-fast,
    color $transition-fast,
    border-color $transition-fast,
    opacity $transition-fast;

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  &--input {
    flex-shrink: 0;
    height: 28px;
    padding: 0 9px;
    border-radius: 7px;
    background: transparent;
    color: $text-muted;
    font-size: $font-xs;
    font-weight: 500;
    line-height: 1;

    &:hover:not(:disabled) {
      background: $bg-subtle;
      color: $text-primary;
    }
  }

  &--icon {
    flex-shrink: 0;
    width: 26px;
    height: 26px;
    padding: 0;
    border-radius: 6px;
    background: transparent;
    color: $text-secondary;

    &:hover:not(:disabled) {
      background: $bg-subtle;
      color: $text-primary;
    }
  }

  &--meta {
    height: 20px;
    padding: 0 7px;
    border-radius: 6px;
    font-size: $font-xs;
    font-weight: 500;
    line-height: 1;
    background: $bg-subtle;
    color: $text-secondary;

    &:hover:not(:disabled) {
      background: rgba(24, 24, 27, 0.08);
      color: $text-primary;
    }
  }

  &--empty.due-trigger--meta {
    color: $text-muted;
    background: transparent;
    border: 1px dashed rgba(24, 24, 27, 0.18);

    &:hover:not(:disabled) {
      color: $text-primary;
      border-color: rgba(24, 24, 27, 0.32);
      background: $bg-subtle;
    }
  }

  &--empty.due-trigger--input {
    &:hover:not(:disabled) {
      background: $bg-subtle;
      color: $text-primary;
    }
  }

  &--tone-scheduled {
    color: $signal-color;

    &.due-trigger--meta {
      background: $signal-soft;

      &:hover:not(:disabled) {
        background: rgba($signal-color, 0.14);
        color: $signal-hover;
      }
    }

    &.due-trigger--input:hover:not(:disabled) {
      background: rgba($signal-color, 0.06);
      color: $signal-hover;
    }
  }

  &--tone-today {
    color: $warning-color;

    &.due-trigger--meta {
      background: rgba($warning-color, 0.1);

      &:hover:not(:disabled) {
        background: rgba($warning-color, 0.16);
        color: #92540d;
      }
    }

    &.due-trigger--input:hover:not(:disabled) {
      background: rgba($warning-color, 0.06);
      color: #92540d;
    }
  }

  &--tone-overdue {
    color: $danger-color;

    &.due-trigger--meta {
      background: rgba($danger-color, 0.08);

      &:hover:not(:disabled) {
        background: rgba($danger-color, 0.14);
        color: #a62f2c;
      }
    }

    &.due-trigger--input:hover:not(:disabled) {
      background: rgba($danger-color, 0.05);
      color: #a62f2c;
    }
  }

  &--tone-done {
    color: $text-muted;

    &.due-trigger--meta {
      background: $bg-subtle;

      &:hover:not(:disabled) {
        background: rgba(24, 24, 27, 0.08);
        color: $text-secondary;
      }
    }

    &.due-trigger--input:hover:not(:disabled) {
      background: $bg-subtle;
      color: $text-secondary;
    }
  }
}

.due-trigger__label {
  display: inline-flex;
  align-items: center;
  font-size: inherit;
  white-space: nowrap;
  line-height: 1;
}

.due-trigger__icon,
.due-trigger__clock {
  display: block;
  flex-shrink: 0;
  align-self: center;
}

.due-trigger--meta .due-trigger__label {
  min-height: 12px;
  transform: translateY(-0.25px);
}

.due-trigger--meta .due-trigger__icon,
.due-trigger--meta .due-trigger__clock {
  transform: translateY(-0.5px);
}

.due-trigger--meta .due-trigger__icon {
  width: 12px;
  height: 12px;
}

.due-trigger--meta .due-trigger__clock {
  width: 11px;
  height: 11px;
}

/* ---- 自研极简日历弹层 ---- */
.due-panel {
  position: fixed;
  z-index: $z-dropdown;
  -webkit-app-region: no-drag;
  padding: 10px 11px;
  border-radius: 14px;
  border: 1px solid $border-color;
  background: rgba(255, 255, 255, 0.98);
  backdrop-filter: blur(20px);
  -webkit-backdrop-filter: blur(20px);
  box-shadow: $shadow-popover;
  display: flex;
  flex-direction: column;
  gap: 8px;
  overflow-y: auto;
  overscroll-behavior: contain;
  user-select: none;
}

.due-panel__quick-row {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 4px;
}

.due-panel__quick-chip {
  height: 26px;
  padding: 0 4px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: $bg-subtle;
  color: $text-secondary;
  font-size: 11px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
  transition:
    background-color $transition-fast,
    color $transition-fast,
    border-color $transition-fast;

  &:hover {
    background: rgba(24, 24, 27, 0.08);
    color: $text-primary;
  }

  &--active {
    background: $accent-color;
    color: #ffffff;
    font-weight: 600;

    &:hover {
      background: $accent-hover;
      color: #ffffff;
    }
  }
}

.calendar {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.calendar__nav {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 2px;
}

.calendar__month-btn {
  display: inline-flex;
  align-items: center;
  gap: 3px;
  padding: 3px 6px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: $text-primary;
  font-size: $font-md;
  font-weight: 600;
  letter-spacing: -0.01em;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition: background-color $transition-fast;

  &:hover {
    background: $bg-subtle;
  }
}

.calendar__mode-chevron {
  color: $text-muted;
  transition:
    transform $transition-fast,
    color $transition-fast;

  &--open {
    transform: rotate(180deg);
    color: $text-primary;
  }
}

.calendar__nav-actions {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.calendar__today-btn {
  height: 24px;
  padding: 0 6px;
  border: none;
  border-radius: 6px;
  background: $bg-subtle;
  color: $text-secondary;
  font-size: 11px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color $transition-fast,
    color $transition-fast;

  &:hover {
    background: rgba(24, 24, 27, 0.1);
    color: $text-primary;
  }
}

.calendar__step-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: $text-secondary;
  cursor: pointer;
  transition:
    background-color $transition-fast,
    color $transition-fast;

  &:hover {
    background: $bg-subtle;
    color: $text-primary;
  }
}

.calendar__weekdays {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  text-align: center;
}

.calendar__weekday {
  height: 22px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 11px;
  font-weight: 500;
  color: $text-muted;
}

.calendar__grid {
  display: grid;
  grid-template-columns: repeat(7, 1fr);
  gap: 2px;
}

.calendar__cell {
  position: relative;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 28px;
  padding: 0;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: $text-primary;
  font-size: 12px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition:
    background-color $transition-fast,
    color $transition-fast;

  &:hover {
    background: $bg-subtle;
  }

  &--muted {
    color: rgba(24, 24, 27, 0.28);

    &:hover {
      color: $text-secondary;
    }
  }

  &--today {
    font-weight: 700;
  }

  &--selected {
    background: $accent-color;
    color: #ffffff;
    font-weight: 600;

    &:hover {
      background: $accent-hover;
      color: #ffffff;
    }
  }
}

.calendar__today-dot {
  position: absolute;
  bottom: 3px;
  width: 3px;
  height: 3px;
  border-radius: 50%;
  background: $accent-color;

  .calendar__cell--selected &,
  .calendar__picker-cell--selected & {
    background: #ffffff;
  }
}

.calendar__picker-grid {
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 8px;
  padding: 11px 0;
}

.calendar__picker-cell {
  position: relative;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 56px;
  padding: 0;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: $text-primary;
  font-size: $font-sm;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition:
    background-color $transition-fast,
    color $transition-fast;

  &:hover {
    background: $bg-subtle;
  }

  &--current {
    font-weight: 700;
  }

  &--selected {
    background: $accent-color;
    color: #ffffff;
    font-weight: 600;

    &:hover {
      background: $accent-hover;
      color: #ffffff;
    }
  }
}

/* ---- 具体时间区域 ---- */
.due-panel__time-section {
  padding-top: 8px;
  border-top: 1px solid $border-subtle;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.due-panel__time-toggle {
  display: flex;
  align-items: center;
  justify-content: space-between;
  cursor: pointer;
}

.due-panel__time-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: $text-secondary;
  font-size: $font-sm;
  font-weight: 500;
}

.due-switch {
  position: relative;
  display: inline-flex;
  width: 30px;
  height: 17px;
  flex-shrink: 0;
}

.due-switch__input {
  position: absolute;
  opacity: 0;
  width: 0;
  height: 0;
}

.due-switch__track {
  position: absolute;
  inset: 0;
  border-radius: 999px;
  background: rgba(24, 24, 27, 0.16);
  transition: background-color $transition-fast;

  &::after {
    content: '';
    position: absolute;
    left: 2px;
    top: 2px;
    width: 13px;
    height: 13px;
    border-radius: 50%;
    background: #ffffff;
    box-shadow: 0 1px 2px rgba(24, 24, 27, 0.2);
    transition: transform $transition-fast;
  }
}

.due-switch__input:checked + .due-switch__track {
  background: $accent-color;

  &::after {
    transform: translateX(13px);
  }
}

.due-panel__time-controls {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.due-panel__time-presets {
  display: grid;
  grid-template-columns: repeat(5, 1fr);
  gap: 4px;
}

.due-panel__time-preset {
  height: 24px;
  padding: 0;
  border: 1px solid transparent;
  border-radius: 6px;
  background: $bg-subtle;
  color: $text-secondary;
  font-size: 11px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
  cursor: pointer;
  transition:
    background-color $transition-fast,
    color $transition-fast;

  &:hover {
    background: rgba(24, 24, 27, 0.08);
    color: $text-primary;
  }

  &--active {
    background: $accent-color;
    color: #ffffff;
    font-weight: 600;

    &:hover {
      background: $accent-hover;
      color: #ffffff;
    }
  }
}

.due-panel__time-editor {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 5px 8px;
  border-radius: 8px;
  background: $bg-deep;
  border: 1px solid $border-subtle;
}

.due-panel__time-editor-label {
  font-size: 11px;
  color: $text-muted;
}

.due-panel__time-fields {
  display: inline-flex;
  align-items: center;
  gap: 3px;
}

.due-panel__time-num {
  width: 30px;
  height: 24px;
  padding: 0;
  border: 1px solid $border-color;
  border-radius: 6px;
  background: $bg-elevated;
  color: $text-primary;
  font-size: $font-sm;
  font-weight: 600;
  font-variant-numeric: tabular-nums;
  text-align: center;
  outline: none;
  transition: border-color $transition-fast;

  &:focus {
    border-color: rgba(24, 24, 27, 0.36);
  }
}

.due-panel__time-colon {
  color: $text-muted;
  font-size: $font-sm;
  font-weight: 600;
}

/* ---- 底部操作栏 ---- */
.due-panel__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-top: 8px;
  border-top: 1px solid $border-subtle;
}

.due-panel__footer-left {
  display: inline-flex;
  align-items: center;
  min-width: 0;
}

.due-panel__summary {
  font-size: 11px;
  color: $text-muted;
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
}

.due-panel__clear-btn {
  padding: 4px 6px;
  margin-left: -6px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: $text-muted;
  font-size: $font-xs;
  font-weight: 500;
  cursor: pointer;
  transition:
    color $transition-fast,
    background-color $transition-fast;

  &:hover {
    color: $danger-color;
    background: rgba($danger-color, 0.08);
  }
}

.due-panel__actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.due-panel__action {
  height: 28px;
  padding: 0 11px;
  border: none;
  border-radius: 7px;
  font-size: $font-xs;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color $transition-fast,
    color $transition-fast,
    opacity $transition-fast;

  &:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  &--ghost {
    background: transparent;
    color: $text-secondary;

    &:hover:not(:disabled) {
      background: $bg-subtle;
      color: $text-primary;
    }
  }

  &--primary {
    background: $accent-color;
    color: #ffffff;

    &:hover:not(:disabled) {
      background: $accent-hover;
    }
  }
}

.due-pop-enter-active,
.due-pop-leave-active {
  transition:
    opacity 0.14s ease,
    transform 0.14s ease;
}

.due-pop-enter-from,
.due-pop-leave-to {
  opacity: 0;
  transform: translateY(-4px) scale(0.98);
}
</style>
