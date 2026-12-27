import type { TempoPoint } from './tempo'

export interface ChartData {
  points: TempoPoint[]
  /** Waveform peak amplitudes at evenly spaced times. */
  peaks: number[]
  peaksPerSecond: number
  duration: number
}

/** The plot area within the drawing, in pixels. */
export interface PlotArea {
  left: number
  top: number
  width: number
  height: number
}

/** Narrowest BPM range shown, so tiny fluctuations do not look dramatic. */
const MIN_BPM_SPAN = 20

const niceStep = (span: number, targetTicks: number, steps: number[]) =>
  steps.find((step) => span / step <= targetTicks) ?? steps[steps.length - 1]

/** Ticks covering every tempo; the first and last are the limits of the axis. */
function findBpmTicks(points: TempoPoint[], targetTicks: number): number[] {
  let low = Infinity
  let high = -Infinity
  for (const { bpm } of points) {
    if (bpm === null) continue
    low = Math.min(low, bpm)
    high = Math.max(high, bpm)
  }
  if (low > high) return []
  const padding = Math.max(2, (MIN_BPM_SPAN - (high - low)) / 2)
  low = Math.max(0, low - padding)
  high += padding
  const step = niceStep(high - low, targetTicks, [5, 10, 20, 50, 100])
  const ticks: number[] = []
  for (let bpm = Math.floor(low / step) * step; bpm < high + step; bpm += step) ticks.push(bpm)
  return ticks
}

/** Geometry shared by the on-screen SVG and the exported video. Paths are SVG path data. */
export function layoutChart(data: ChartData, plot: PlotArea, textScale = 1) {
  const { points, peaks, peaksPerSecond, duration } = data
  const bottom = plot.top + plot.height
  const bpmTicks = findBpmTicks(points, Math.max(2, plot.height / (40 * textScale)))

  const timeTicks: number[] = []
  const timeStep = niceStep(
    duration,
    Math.max(2, plot.width / (70 * textScale)),
    [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600],
  )
  for (let time = 0; time <= duration; time += timeStep) timeTicks.push(time)

  const xAt = (time: number) =>
    plot.left + (duration > 0 ? Math.min(1, time / duration) : 0) * plot.width

  const yAt = (bpm: number) => {
    const low = bpmTicks[0]
    const high = bpmTicks[bpmTicks.length - 1]
    return bottom - ((bpm - low) / (high - low)) * plot.height
  }

  const bpmAt = (time: number): number | null => {
    if (points.length === 0) return null
    const step = points.length > 1 ? points[1].time - points[0].time : 1
    return points[Math.min(points.length - 1, Math.max(0, Math.round(time / step)))].bpm
  }

  let tempoPath = ''
  let drawing = false
  for (const { time, bpm } of points) {
    if (bpm !== null) {
      tempoPath += `${drawing ? 'L' : 'M'}${xAt(time).toFixed(1)},${yAt(bpm).toFixed(1)}`
    }
    drawing = bpm !== null
  }

  // The loudest peak in each pixel column, mirrored about the middle of the plot.
  const columns = Math.floor(plot.width)
  const framesPerColumn = (duration * peaksPerSecond) / columns
  const heights: number[] = []
  let loudest = 0.01
  for (let column = 0; column < columns; column++) {
    const from = Math.floor(column * framesPerColumn)
    const to = Math.max(from + 1, Math.floor((column + 1) * framesPerColumn))
    let peak = 0
    for (let i = from; i < to && i < peaks.length; i++) peak = Math.max(peak, peaks[i])
    heights.push(peak)
    loudest = Math.max(loudest, peak)
  }
  const middle = plot.top + plot.height / 2
  const scale = (plot.height * 0.45) / loudest
  const edge = (sign: number) =>
    heights.map((peak, x) => `${plot.left + x},${(middle + sign * peak * scale).toFixed(1)}`)
  const waveformPath = `M${edge(-1).join('L')}L${edge(1).reverse().join('L')}Z`

  return { bottom, bpmTicks, timeTicks, xAt, yAt, bpmAt, tempoPath, waveformPath }
}
