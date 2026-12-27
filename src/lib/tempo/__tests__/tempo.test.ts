import { describe, expect, it } from 'vitest'
import { OnsetExtractor, trimOnsetData } from '../onsets'
import { estimateTempo, type TempoPoint } from '../tempo'
import { encodeWav, toInt16 } from '../wav'

const SAMPLE_RATE = 22050

/** Deterministic noise in [-1, 1). */
function createNoise(seed = 1) {
  let state = seed
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 31 - 1
  }
}

/** Decaying notes at the given times, over a quiet noise floor. */
function renderNotes(times: number[], duration: number, sampleRate = SAMPLE_RATE): Float32Array {
  const noise = createNoise()
  const samples = Float32Array.from({ length: duration * sampleRate }, () => noise() * 0.003)
  const pitches = [220, 277, 330, 440]
  times.forEach((time, note) => {
    const start = Math.round(time * sampleRate)
    for (let i = 0; i < sampleRate * 0.4 && start + i < samples.length; i++) {
      const t = i / sampleRate
      samples[start + i] +=
        0.4 *
        Math.min(1, t / 0.005) *
        Math.exp(-t * 7) *
        Math.sin(2 * Math.PI * pitches[note % pitches.length] * t)
    }
  })
  return samples
}

/** Beat times for a tempo that can vary with time. */
function beats(duration: number, bpmAt: (time: number) => number): number[] {
  const times: number[] = []
  for (let time = 0.2; time < duration; time += 60 / bpmAt(time)) times.push(time)
  return times
}

function analyze(samples: Float32Array, windowSeconds = 8, sampleRate = SAMPLE_RATE) {
  const extractor = new OnsetExtractor(sampleRate)
  extractor.push(samples)
  return estimateTempo(extractor.data, windowSeconds)
}

function bpmNear(points: TempoPoint[], time: number): number {
  const point = points.find((candidate) => candidate.time === time)
  expect(point?.bpm).toBeTypeOf('number')
  return point!.bpm!
}

describe('estimateTempo', () => {
  it.each([66, 92.5, 120, 143])('measures a steady %d BPM within half a BPM', (bpm) => {
    const points = analyze(renderNotes(beats(30, () => bpm), 30))
    expect(points.length).toBeGreaterThan(110)
    for (const point of points) expect(Math.abs((point.bpm ?? 0) - bpm)).toBeLessThan(0.5)
  })

  it('works at a typical microphone sample rate', () => {
    const points = analyze(renderNotes(beats(15, () => 104), 15, 48000), 6, 48000)
    expect(bpmNear(points, 7)).toBeCloseTo(104, 0)
  })

  it('tolerates human timing jitter', () => {
    const noise = createNoise(7)
    const times = beats(30, () => 100).map((time) => time + noise() * 0.02)
    for (const { bpm } of analyze(renderNotes(times, 30))) {
      expect(Math.abs((bpm ?? 0) - 100)).toBeLessThan(3)
    }
  })

  it('follows a gradual accelerando', () => {
    const bpmAt = (time: number) => 90 + time
    const points = analyze(renderNotes(beats(40, bpmAt), 40), 6)
    for (const time of [5, 15, 25, 35]) {
      expect(Math.abs(bpmNear(points, time) - bpmAt(time))).toBeLessThan(2)
    }
  })

  it('follows a sudden tempo change', () => {
    const points = analyze(renderNotes(beats(40, (time) => (time < 20 ? 90 : 126)), 40), 6)
    expect(bpmNear(points, 12)).toBeCloseTo(90, 0)
    expect(bpmNear(points, 30)).toBeCloseTo(126, 0)
  })

  it('smooths more with a longer window', () => {
    const wobble = (time: number) => 100 + 8 * Math.sin((2 * Math.PI * time) / 12)
    const samples = renderNotes(beats(48, wobble), 48)
    const range = (windowSeconds: number) => {
      const values = analyze(samples, windowSeconds)
        .filter(({ time }) => time > 12 && time < 36)
        .map(({ bpm }) => bpm ?? 0)
      return Math.max(...values) - Math.min(...values)
    }
    expect(range(4)).toBeGreaterThan(range(12) + 3)
  })

  it('reports gaps rather than a tempo for silence and noise', () => {
    const noise = createNoise(3)
    const hiss = Float32Array.from({ length: 20 * SAMPLE_RATE }, () => noise() * 0.1)
    expect(analyze(new Float32Array(10 * SAMPLE_RATE)).every(({ bpm }) => bpm === null)).toBe(true)
    const detected = analyze(hiss).filter(({ bpm }) => bpm !== null)
    expect(detected.length).toBeLessThan(8)
  })

  it('returns nothing for a recording too short to analyze', () => {
    expect(analyze(new Float32Array(SAMPLE_RATE))).toEqual([])
  })
})

describe('OnsetExtractor', () => {
  it('gives the same result however the audio is chunked', () => {
    const samples = renderNotes([0.2, 0.7, 1.2], 2)
    const whole = new OnsetExtractor(SAMPLE_RATE)
    whole.push(samples)
    const chunked = new OnsetExtractor(SAMPLE_RATE)
    for (let i = 0; i < samples.length; i += 777) chunked.push(samples.subarray(i, i + 777))
    expect(chunked.data).toEqual(whole.data)
  })
})

describe('trimOnsetData', () => {
  it('re-bases time and removes the influence of trimmed audio', () => {
    const extractor = new OnsetExtractor(SAMPLE_RATE)
    extractor.push(renderNotes(beats(40, (time) => (time < 20 ? 90 : 126)), 40))
    const clip = trimOnsetData(extractor.data, 21, 36)
    expect(clip.startTime).toBeGreaterThanOrEqual(0)
    expect(clip.startTime).toBeLessThan(1 / clip.framesPerSecond)
    expect(clip.peaks.length / clip.framesPerSecond).toBeCloseTo(15, 1)

    const points = estimateTempo(clip, 8)
    expect(points[points.length - 1].time).toBeCloseTo(15, 0)
    for (const { bpm } of points) expect(Math.abs((bpm ?? 0) - 126)).toBeLessThan(0.5)
  })

  it('keeps everything when nothing is trimmed', () => {
    const extractor = new OnsetExtractor(SAMPLE_RATE)
    extractor.push(renderNotes([0.2, 0.7], 2))
    expect(trimOnsetData(extractor.data, 0, 2)).toEqual(extractor.data)
  })
})

describe('encodeWav', () => {
  it('writes the header and every sample', () => {
    const chunk = toInt16(new Float32Array([0, 1, -2]))
    expect([...chunk]).toEqual([0, 32767, -32767])
    expect(encodeWav([chunk, chunk], 48000).size).toBe(44 + 12)
  })
})
