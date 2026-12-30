<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue'
import { layoutChart, type ChartData } from '@/lib/tempo/chart'
import { formatTime } from '@/lib/tempo/format'

interface Props extends ChartData {
  /** Playback cursor in seconds. */
  cursor: number
  /** False while recording, when there is nothing to play yet. */
  seekable: boolean
}

const props = defineProps<Props>()
const emit = defineEmits<{ seek: [time: number] }>()

const MARGIN = { top: 14, right: 14, bottom: 26, left: 42 }

const container = ref<HTMLElement | null>(null)
const width = ref(600)
const height = ref(300)
let resizeObserver: ResizeObserver | null = null

onMounted(() => {
  if (!container.value || typeof ResizeObserver === 'undefined') return
  resizeObserver = new ResizeObserver(([entry]) => {
    width.value = Math.max(200, entry.contentRect.width)
    height.value = Math.max(120, entry.contentRect.height)
  })
  resizeObserver.observe(container.value)
})
onUnmounted(() => resizeObserver?.disconnect())

const plotWidth = computed(() => width.value - MARGIN.left - MARGIN.right)
const layout = computed(() =>
  layoutChart(props, {
    left: MARGIN.left,
    top: MARGIN.top,
    width: plotWidth.value,
    height: height.value - MARGIN.top - MARGIN.bottom,
  }),
)

const hoverTime = ref<number | null>(null)
const dragging = ref(false)
/** The tooltip follows the pointer, and otherwise describes the cursor. */
const tooltip = computed(() => {
  const time = hoverTime.value ?? props.cursor
  const bpm = layout.value.bpmAt(time)
  return {
    time,
    bpm,
    left: Math.min(width.value - 60, Math.max(60, layout.value.xAt(time))),
    text: bpm === null ? 'No clear beat' : `${bpm.toFixed(1)} BPM`,
  }
})

const timeFromPointer = (event: PointerEvent) => {
  const bounds = container.value!.getBoundingClientRect()
  const share = (event.clientX - bounds.left - MARGIN.left) / plotWidth.value
  return Math.max(0, Math.min(1, share)) * props.duration
}

const handlePointerDown = (event: PointerEvent) => {
  if (!props.seekable || event.button !== 0) return
  dragging.value = true
  container.value!.setPointerCapture?.(event.pointerId)
  hoverTime.value = timeFromPointer(event)
  emit('seek', hoverTime.value)
}

const handlePointerMove = (event: PointerEvent) => {
  if (!props.seekable) return
  hoverTime.value = timeFromPointer(event)
  if (dragging.value) emit('seek', hoverTime.value)
}

const handlePointerEnd = (event: PointerEvent) => {
  dragging.value = false
  if (event.pointerType !== 'mouse') hoverTime.value = null
}

const handleKeydown = (event: KeyboardEvent) => {
  if (!props.seekable) return
  const targets: Record<string, number> = {
    ArrowLeft: props.cursor - 1,
    ArrowDown: props.cursor - 1,
    ArrowRight: props.cursor + 1,
    ArrowUp: props.cursor + 1,
    PageDown: props.cursor - 10,
    PageUp: props.cursor + 10,
    Home: 0,
    End: props.duration,
  }
  if (!(event.key in targets)) return
  event.preventDefault()
  hoverTime.value = null
  emit('seek', Math.max(0, Math.min(props.duration, targets[event.key])))
}
</script>

<template>
  <div
    ref="container"
    class="chart"
    :class="{ seekable }"
    role="slider"
    aria-label="Playback position on the tempo graph"
    :tabindex="seekable ? 0 : -1"
    :aria-disabled="!seekable"
    aria-valuemin="0"
    :aria-valuemax="Math.round(duration)"
    :aria-valuenow="Math.round(cursor)"
    :aria-valuetext="`${formatTime(cursor)}, ${layout.bpmAt(cursor)?.toFixed(1) ?? 'no clear'} BPM`"
    @pointerdown="handlePointerDown"
    @pointermove="handlePointerMove"
    @pointerup="handlePointerEnd"
    @pointercancel="handlePointerEnd"
    @pointerleave="hoverTime = null"
    @keydown="handleKeydown"
  >
    <svg :width="width" :height="height" aria-hidden="true">
      <path class="waveform" :d="layout.waveformPath" />

      <g v-for="bpm in layout.bpmTicks" :key="`bpm-${bpm}`">
        <line
          class="grid"
          :x1="MARGIN.left"
          :x2="width - MARGIN.right"
          :y1="layout.yAt(bpm)"
          :y2="layout.yAt(bpm)"
        />
        <text class="label" :x="MARGIN.left - 8" :y="layout.yAt(bpm) + 4" text-anchor="end">
          {{ bpm }}
        </text>
      </g>
      <text
        v-for="time in layout.timeTicks"
        :key="`time-${time}`"
        class="label"
        :x="layout.xAt(time)"
        :y="height - 7"
        text-anchor="middle"
      >
        {{ formatTime(time) }}
      </text>

      <path class="tempo" :d="layout.tempoPath" />

      <template v-if="seekable">
        <line
          v-if="hoverTime !== null"
          class="hover-line"
          :x1="layout.xAt(hoverTime)"
          :x2="layout.xAt(hoverTime)"
          :y1="MARGIN.top"
          :y2="layout.bottom"
        />
        <line
          class="cursor-line"
          :x1="layout.xAt(cursor)"
          :x2="layout.xAt(cursor)"
          :y1="MARGIN.top"
          :y2="layout.bottom"
        />
        <circle class="cursor-handle" :cx="layout.xAt(cursor)" :cy="layout.bottom" r="6" />
        <circle
          v-if="tooltip.bpm !== null"
          class="marker"
          :cx="layout.xAt(tooltip.time)"
          :cy="layout.yAt(tooltip.bpm)"
          r="5"
        />
      </template>
    </svg>
    <div v-if="seekable" class="tooltip" :style="{ left: `${tooltip.left}px` }">
      <strong>{{ tooltip.text }}</strong>
      <span>{{ formatTime(tooltip.time) }}</span>
    </div>
  </div>
</template>

<style scoped>
.chart {
  position: relative;
  width: 100%;
  height: clamp(170px, 42dvh, 340px);
  border-radius: 8px;
  user-select: none;
  -webkit-user-select: none;
}

.chart.seekable {
  cursor: crosshair;
  /* Horizontal drags move the cursor; vertical drags still scroll the page. */
  touch-action: pan-y;
}

.chart:focus-visible {
  outline: 2px solid var(--color-link);
}

svg {
  position: absolute;
  inset: 0;
}

.waveform {
  fill: var(--color-track);
}

.grid {
  stroke: var(--color-line);
}

.label {
  fill: var(--color-text);
  font-size: 12px;
  font-variant-numeric: tabular-nums;
}

.tempo {
  fill: none;
  stroke: var(--color-link);
  stroke-width: 2;
  stroke-linejoin: round;
  stroke-linecap: round;
}

.hover-line {
  stroke: var(--color-field-line);
}

.cursor-line {
  stroke: var(--color-heading);
  stroke-width: 2;
}

.cursor-handle {
  fill: var(--color-heading);
}

.marker {
  fill: var(--color-link);
  stroke: var(--color-card);
  stroke-width: 2;
}

.tooltip {
  position: absolute;
  top: 0;
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 4px 10px;
  border-radius: 6px;
  border: 1px solid var(--color-line);
  background: var(--color-body);
  font-size: 0.8rem;
  line-height: 1.3;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  pointer-events: none;
}

.tooltip strong {
  color: var(--color-heading);
}
</style>
