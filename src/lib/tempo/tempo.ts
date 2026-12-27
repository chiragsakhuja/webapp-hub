import type { OnsetData } from './onsets'

export interface TempoPoint {
  /** Seconds from the start of the recording; the centre of the window. */
  time: number
  /** Null when no steady beat is detectable in the window. */
  bpm: number | null
}

const MIN_BPM = 40
const MAX_BPM = 240
/** How often a tempo is reported, in seconds. */
const STEP_SECONDS = 0.25
/** Ratio between neighbouring candidate tempos. */
const CANDIDATE_RATIO = 1.01
/** A beat should repeat after 1, 2, 3 and 4 periods. */
const BEAT_MULTIPLES = 4
/** Lags longer than this share of the window leave too few pairs to compare. */
const MAX_LAG_SHARE = 0.6
/** Average beat correlation below which there is no usable tempo. */
const MIN_CONFIDENCE = 0.15

/** Mild preference for mid-range tempos, which settles half/double-time ties. */
const PREFERRED_BPM = 110
const PREFERENCE_WEIGHT = 0.15

/** Cost of moving between candidates; capped so real tempo changes can jump. */
const CHANGE_COST = 0.01
const MAX_CHANGE_COST = 1

/**
 * Estimate tempo across a sliding window. For each window, the onset envelope is
 * autocorrelated and candidates are scored on how well the beat repeats. A Viterbi
 * pass then picks the best continuous tempo path, which prevents isolated jumps to
 * half or double time.
 */
export function estimateTempo(data: OnsetData, windowSeconds: number): TempoPoint[] {
  const { framesPerSecond, startTime } = data
  const envelope = prepareEnvelope(data.onsets, framesPerSecond)
  const frameCount = envelope.length
  if (frameCount < framesPerSecond * 2) return []

  const halfWindow = Math.round((windowSeconds * framesPerSecond) / 2)
  const stepCount = Math.floor(frameCount / framesPerSecond / STEP_SECONDS) + 1
  const starts = new Int32Array(stepCount)
  const ends = new Int32Array(stepCount)
  for (let step = 0; step < stepCount; step++) {
    // Windows are cut short at the ends of the recording.
    const center = Math.round((step * STEP_SECONDS - startTime) * framesPerSecond)
    starts[step] = Math.max(0, center - halfWindow)
    ends[step] = Math.min(frameCount, center + halfWindow)
  }

  const longestWindow = Math.min(frameCount, halfWindow * 2)
  const lagCount =
    Math.floor(
      Math.min(
        longestWindow * MAX_LAG_SHARE,
        (BEAT_MULTIPLES * 60 * framesPerSecond) / MIN_BPM + 2,
      ),
    ) + 1
  const correlations = correlateWindows(envelope, starts, ends, lagCount)

  const candidates: number[] = []
  for (let bpm = MIN_BPM; bpm <= MAX_BPM; bpm *= CANDIDATE_RATIO) candidates.push(bpm)

  const scoreAt = (step: number, bpm: number) =>
    scoreBeat(
      correlations.subarray(step * lagCount, (step + 1) * lagCount),
      (ends[step] - starts[step]) * MAX_LAG_SHARE,
      (60 * framesPerSecond) / bpm,
    )

  const path = findTempoPath(stepCount, candidates, scoreAt)

  return path.map((candidate, step) => {
    // Search between the coarse candidates for the exact peak.
    let bestBpm = candidates[candidate]
    let bestScore = -Infinity
    for (let offset = -15; offset <= 15; offset++) {
      const bpm = candidates[candidate] * (1 + offset / 1000)
      const score = scoreAt(step, bpm)
      if (score > bestScore) {
        bestScore = score
        bestBpm = bpm
      }
    }
    return {
      time: step * STEP_SECONDS,
      bpm: bestScore >= MIN_CONFIDENCE ? bestBpm : null,
    }
  })
}

/** Smooth over ~20 ms of timing jitter and remove the slowly varying average. */
function prepareEnvelope(onsets: number[], framesPerSecond: number): Float32Array {
  const kernel = [0.06, 0.24, 0.4, 0.24, 0.06]
  const count = onsets.length
  const sums = new Float64Array(count + 1)
  for (let i = 0; i < count; i++) sums[i + 1] = sums[i] + onsets[i]

  const reach = Math.round(framesPerSecond / 2)
  const envelope = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    let smoothed = 0
    for (let k = 0; k < kernel.length; k++) smoothed += kernel[k] * (onsets[i + k - 2] ?? 0)
    const from = Math.max(0, i - reach)
    const to = Math.min(count, i + reach + 1)
    envelope[i] = smoothed - (sums[to] - sums[from]) / (to - from)
  }
  return envelope
}

/**
 * Normalised autocorrelation of every window, laid out as [step][lag]. Running
 * sums keep the cost independent of the window length.
 */
function correlateWindows(
  envelope: Float32Array,
  starts: Int32Array,
  ends: Int32Array,
  lagCount: number,
): Float32Array {
  const steps = starts.length
  const result = new Float32Array(steps * lagCount)
  const sums = new Float64Array(envelope.length + 1)
  const energies = new Float64Array(steps)

  for (let lag = 0; lag < lagCount; lag++) {
    sums.fill(0, 0, lag + 1)
    for (let i = lag; i < envelope.length; i++) {
      sums[i + 1] = sums[i] + envelope[i] * envelope[i - lag]
    }
    for (let step = 0; step < steps; step++) {
      const pairs = ends[step] - starts[step] - lag
      if (pairs <= 0) continue
      const average = (sums[ends[step]] - sums[starts[step] + lag]) / pairs
      if (lag === 0) energies[step] = average
      if (energies[step] > 1e-9) result[step * lagCount + lag] = average / energies[step]
    }
  }
  return result
}

/** Average correlation at whole multiples of a beat period, given in frames. */
function scoreBeat(correlation: Float32Array, maxLag: number, period: number): number {
  let total = 0
  let terms = 0
  for (let multiple = 1; multiple <= BEAT_MULTIPLES; multiple++) {
    const lag = period * multiple
    const index = Math.floor(lag)
    if (lag > maxLag || index + 2 >= correlation.length) break
    // Catmull-Rom interpolation: linear would bias peaks towards whole frames.
    const f = lag - index
    const a = correlation[index - 1]
    const b = correlation[index]
    const c = correlation[index + 1]
    const d = correlation[index + 2]
    total += b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
    terms++
  }
  return terms === 0 ? 0 : total / terms
}

/** Viterbi search for the best-scoring tempo path; returns a candidate index per step. */
function findTempoPath(
  stepCount: number,
  candidates: number[],
  scoreAt: (step: number, bpm: number) => number,
): number[] {
  const size = candidates.length
  const preferences = candidates.map(
    (bpm) => -PREFERENCE_WEIGHT * Math.log2(bpm / PREFERRED_BPM) ** 2,
  )
  const origins = new Int16Array(stepCount * size)
  let totals = new Float64Array(size)

  for (let step = 0; step < stepCount; step++) {
    const next = new Float64Array(size)
    for (let to = 0; to < size; to++) {
      let best = -Infinity
      let origin = to
      for (let from = 0; from < size; from++) {
        const cost = Math.min(MAX_CHANGE_COST, CHANGE_COST * Math.abs(to - from))
        if (totals[from] - cost > best) {
          best = totals[from] - cost
          origin = from
        }
      }
      next[to] = best + scoreAt(step, candidates[to]) + preferences[to]
      origins[step * size + to] = origin
    }
    totals = next
  }

  const path = new Array<number>(stepCount)
  let current = totals.indexOf(Math.max(...totals))
  for (let step = stepCount - 1; step >= 0; step--) {
    path[step] = current
    current = origins[step * size + current]
  }
  return path
}
