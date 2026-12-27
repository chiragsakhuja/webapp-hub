/** Target onset-envelope resolution. The exact rate depends on the sample rate. */
const TARGET_FRAMES_PER_SECOND = 100
const LOWEST_BAND_HZ = 40
const HIGHEST_BAND_HZ = 8000
const BANDS_PER_OCTAVE = 6
const LOG_COMPRESSION = 100

/** Everything the tempo estimator and waveform need, at one value per hop. */
export interface OnsetData {
  framesPerSecond: number
  /** Time of the first onset frame, in seconds. */
  startTime: number
  onsets: number[]
  /** Peak absolute amplitude of each hop, starting at time zero. */
  peaks: number[]
}

/** The part of the data between two times, re-based so `start` becomes time zero. */
export function trimOnsetData(data: OnsetData, start: number, end: number): OnsetData {
  const { framesPerSecond, startTime, onsets, peaks } = data
  const from = Math.max(0, Math.ceil((start - startTime) * framesPerSecond))
  const to = Math.max(from, Math.floor((end - startTime) * framesPerSecond) + 1)
  return {
    framesPerSecond,
    startTime: startTime + from / framesPerSecond - start,
    onsets: onsets.slice(from, to),
    peaks: peaks.slice(Math.round(start * framesPerSecond), Math.round(end * framesPerSecond)),
  }
}

/**
 * Streaming onset detector: feed it mono PCM in chunks of any size and it appends
 * to `data`. Onset strength is spectral flux over log-spaced bands, so pitched
 * note changes register as well as percussive hits.
 */
export class OnsetExtractor {
  readonly data: OnsetData
  private readonly size: number
  private readonly hop: number
  private readonly window: Float32Array
  private readonly cosines: Float32Array
  private readonly sines: Float32Array
  private readonly re: Float32Array
  private readonly im: Float32Array
  /** Bin boundaries; band b covers bins [edges[b], edges[b + 1]). */
  private readonly edges: number[]
  private previousBands: Float32Array | null = null
  /** Ring buffer containing the most recent `size` samples. */
  private readonly ring: Float32Array
  private samplesSeen = 0
  private hopPeak = 0

  constructor(sampleRate: number) {
    this.hop = Math.max(1, Math.round(sampleRate / TARGET_FRAMES_PER_SECOND))
    this.size = 2 ** Math.ceil(Math.log2(sampleRate * 0.04))
    this.ring = new Float32Array(this.size)
    this.re = new Float32Array(this.size)
    this.im = new Float32Array(this.size)
    this.window = Float32Array.from(
      { length: this.size },
      (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / this.size),
    )
    this.cosines = Float32Array.from({ length: this.size / 2 }, (_, i) =>
      Math.cos((2 * Math.PI * i) / this.size),
    )
    this.sines = Float32Array.from({ length: this.size / 2 }, (_, i) =>
      Math.sin((2 * Math.PI * i) / this.size),
    )

    const highest = Math.min(HIGHEST_BAND_HZ, sampleRate / 2)
    this.edges = []
    for (let hz = LOWEST_BAND_HZ; hz <= highest; hz *= 2 ** (1 / BANDS_PER_OCTAVE)) {
      const bin = Math.max(1, Math.round((hz * this.size) / sampleRate))
      if (bin !== this.edges[this.edges.length - 1]) this.edges.push(bin)
    }

    this.data = {
      framesPerSecond: sampleRate / this.hop,
      startTime: this.size / 2 / sampleRate,
      onsets: [],
      peaks: [],
    }
  }

  push(samples: Float32Array) {
    for (let i = 0; i < samples.length; i++) {
      const sample = samples[i]
      this.ring[this.samplesSeen % this.size] = sample
      this.samplesSeen++
      this.hopPeak = Math.max(this.hopPeak, Math.abs(sample))

      if (this.samplesSeen % this.hop === 0) {
        this.data.peaks.push(this.hopPeak)
        this.hopPeak = 0
      }
      if (this.samplesSeen >= this.size && (this.samplesSeen - this.size) % this.hop === 0) {
        this.data.onsets.push(this.measureFlux())
      }
    }
  }

  private measureFlux(): number {
    const { size, re, im, edges } = this
    const oldest = this.samplesSeen % size
    for (let i = 0; i < size; i++) {
      re[i] = this.ring[(oldest + i) % size] * this.window[i]
      im[i] = 0
    }
    this.transform()

    const bands = new Float32Array(edges.length - 1)
    let flux = 0
    for (let band = 0; band < bands.length; band++) {
      let power = 0
      for (let bin = edges[band]; bin < edges[band + 1]; bin++) {
        power += re[bin] * re[bin] + im[bin] * im[bin]
      }
      // Scale so a full-scale sine has a magnitude of about 1 at any FFT size.
      bands[band] = Math.log1p((LOG_COMPRESSION * 4 * Math.sqrt(power)) / size)
      if (this.previousBands) flux += Math.max(0, bands[band] - this.previousBands[band])
    }
    this.previousBands = bands
    return flux / bands.length
  }

  /** In-place radix-2 FFT of `re` and `im`. */
  private transform() {
    const { size, re, im } = this
    for (let i = 1, j = 0; i < size; i++) {
      let bit = size >> 1
      for (; j & bit; bit >>= 1) j ^= bit
      j ^= bit
      if (i < j) {
        // The input is real, so only the real part needs reordering.
        const swap = re[i]
        re[i] = re[j]
        re[j] = swap
      }
    }
    for (let length = 2; length <= size; length *= 2) {
      const half = length / 2
      const stride = size / length
      for (let start = 0; start < size; start += length) {
        for (let k = 0; k < half; k++) {
          const cos = this.cosines[k * stride]
          const sin = -this.sines[k * stride]
          const a = start + k
          const b = a + half
          const real = re[b] * cos - im[b] * sin
          const imaginary = re[b] * sin + im[b] * cos
          re[b] = re[a] - real
          im[b] = im[a] - imaginary
          re[a] += real
          im[a] += imaginary
        }
      }
    }
  }
}
