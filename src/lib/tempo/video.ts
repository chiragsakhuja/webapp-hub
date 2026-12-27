import {
  AudioBufferSource,
  BufferTarget,
  CanvasSource,
  Mp4OutputFormat,
  Output,
  Quality,
  WebMOutputFormat,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
} from 'mediabunny'
import { layoutChart, type ChartData } from './chart'
import { formatTime } from './format'

export interface VideoOptions {
  chart: ChartData
  /** The whole recording, and where the charted part starts within it. */
  recording: Blob
  start: number
  signal: AbortSignal
  onProgress: (share: number) => void
}

export class VideoUnsupportedError extends Error {
  override name = 'VideoUnsupportedError'
}

const WIDTH = 1280
const HEIGHT = 720
const FRAMES_PER_SECOND = 30
const AUDIO_SAMPLE_RATE = 48000
const PLOT = { left: 100, top: 170, width: 1120, height: 450 }
const FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif"

/**
 * Render the graph with a moving cursor, plus the recording's audio, to a video file.
 * Frames are encoded as fast as the device allows rather than in real time.
 */
export async function renderVideo(options: VideoOptions): Promise<Blob> {
  const { chart, recording, start, signal, onProgress } = options
  if (typeof VideoEncoder === 'undefined' || typeof AudioEncoder === 'undefined') {
    throw new VideoUnsupportedError()
  }

  const bytes = await recording.arrayBuffer()
  const audio = await new OfflineAudioContext(1, 1, AUDIO_SAMPLE_RATE).decodeAudioData(bytes)
  signal.throwIfAborted()

  const { format, videoCodec, audioCodec } = await chooseFormat(Math.min(2, audio.numberOfChannels))
  const target = new BufferTarget()
  const output = new Output({ format, target })
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const drawFrame = createFrameRenderer(canvas, chart)

  const videoSource = new CanvasSource(canvas, {
    codec: videoCodec,
    quality: new Quality('high'),
  })
  const audioSource = new AudioBufferSource({
    codec: audioCodec,
    quality: new Quality('high'),
  })
  output.addVideoTrack(videoSource, { frameRate: FRAMES_PER_SECOND })
  output.addAudioTrack(audioSource)

  try {
    await output.start()
    const frameCount = Math.max(1, Math.round(chart.duration * FRAMES_PER_SECOND))
    // Alternate a second of audio with a second of frames so the file stays interleaved.
    for (let first = 0; first < frameCount; first += FRAMES_PER_SECOND) {
      const second = first / FRAMES_PER_SECOND
      const end = Math.min(chart.duration, second + 1)
      const slice = sliceAudio(audio, start + second, start + end)
      if (slice) await audioSource.add(slice)

      const last = Math.min(frameCount, first + FRAMES_PER_SECOND)
      for (let frame = first; frame < last; frame++) {
        drawFrame(frame / FRAMES_PER_SECOND)
        await videoSource.add(frame / FRAMES_PER_SECOND, 1 / FRAMES_PER_SECOND)
      }
      onProgress(last / frameCount)
      // Let the page repaint and respond to Cancel.
      await new Promise((resolve) => setTimeout(resolve))
      signal.throwIfAborted()
    }
    await output.finalize()
    signal.throwIfAborted()
  } catch (error) {
    if (output.state !== 'finalized' && output.state !== 'canceled') {
      await output.cancel().catch(() => {})
    }
    throw error
  }
  return new Blob([target.buffer!], { type: format.mimeType })
}

/** MP4 plays almost everywhere, but some browsers can only encode the WebM codecs. */
async function chooseFormat(numberOfChannels: number) {
  const video = { width: WIDTH, height: HEIGHT, frameRate: FRAMES_PER_SECOND }
  const audio = { numberOfChannels, sampleRate: AUDIO_SAMPLE_RATE }
  const [avc, aac] = await Promise.all([
    getFirstEncodableVideoCodec(['avc'], video),
    getFirstEncodableAudioCodec(['aac'], audio),
  ])
  if (avc && aac) {
    return {
      format: new Mp4OutputFormat({ fastStart: 'in-memory' }),
      videoCodec: avc,
      audioCodec: aac,
    }
  }
  const [vpx, opus] = await Promise.all([
    getFirstEncodableVideoCodec(['vp9', 'vp8'], video),
    getFirstEncodableAudioCodec(['opus'], audio),
  ])
  if (vpx && opus) return { format: new WebMOutputFormat(), videoCodec: vpx, audioCodec: opus }
  throw new VideoUnsupportedError()
}

/** Copy part of a buffer, keeping at most two channels. */
function sliceAudio(audio: AudioBuffer, start: number, end: number): AudioBuffer | null {
  const from = Math.round(start * audio.sampleRate)
  const to = Math.min(audio.length, Math.round(end * audio.sampleRate))
  if (to <= from) return null
  const slice = new AudioBuffer({
    length: to - from,
    numberOfChannels: Math.min(2, audio.numberOfChannels),
    sampleRate: audio.sampleRate,
  })
  for (let channel = 0; channel < slice.numberOfChannels; channel++) {
    slice.copyToChannel(audio.getChannelData(channel).subarray(from, to), channel)
  }
  return slice
}

function getContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d')
  if (!context) throw new VideoUnsupportedError()
  return context
}

/** Draw everything that never changes once, then only the cursor and readout per frame. */
function createFrameRenderer(canvas: HTMLCanvasElement, chart: ChartData) {
  const layout = layoutChart(chart, PLOT, 1.8)
  const right = PLOT.left + PLOT.width

  const background = document.createElement('canvas')
  background.width = WIDTH
  background.height = HEIGHT
  const still = getContext(background)
  const gradient = still.createLinearGradient(0, 0, WIDTH, HEIGHT)
  gradient.addColorStop(0, '#667eea')
  gradient.addColorStop(1, '#764ba2')
  still.fillStyle = gradient
  still.fillRect(0, 0, WIDTH, HEIGHT)
  still.fillStyle = 'rgba(24, 20, 60, 0.6)'
  still.beginPath()
  still.roundRect(20, 20, WIDTH - 40, HEIGHT - 40, 16)
  still.fill()

  still.fillStyle = 'rgba(255, 255, 255, 0.22)'
  still.fill(new Path2D(layout.waveformPath))

  still.font = `22px ${FONT}`
  still.lineWidth = 1
  for (const bpm of layout.bpmTicks) {
    const y = layout.yAt(bpm)
    still.strokeStyle = 'rgba(255, 255, 255, 0.14)'
    still.beginPath()
    still.moveTo(PLOT.left, y)
    still.lineTo(right, y)
    still.stroke()
    still.fillStyle = 'rgba(255, 255, 255, 0.8)'
    still.textAlign = 'right'
    still.fillText(String(bpm), PLOT.left - 14, y + 8)
  }
  still.textAlign = 'center'
  for (const time of layout.timeTicks) {
    still.fillText(formatTime(time), layout.xAt(time), layout.bottom + 38)
  }

  still.strokeStyle = '#ffd43b'
  still.lineWidth = 4
  still.lineJoin = 'round'
  still.lineCap = 'round'
  still.stroke(new Path2D(layout.tempoPath))

  const context = getContext(canvas)
  return (time: number) => {
    const x = layout.xAt(time)
    const bpm = layout.bpmAt(time)
    context.drawImage(background, 0, 0)

    context.fillStyle = 'white'
    context.fillRect(x - 1.5, PLOT.top, 3, PLOT.height)
    context.beginPath()
    context.arc(x, layout.bottom, 9, 0, Math.PI * 2)
    context.fill()
    if (bpm !== null) {
      context.beginPath()
      context.arc(x, layout.yAt(bpm), 9, 0, Math.PI * 2)
      context.fillStyle = '#ffd43b'
      context.fill()
      context.lineWidth = 3
      context.strokeStyle = '#24204a'
      context.stroke()
    }

    context.fillStyle = 'white'
    context.textAlign = 'left'
    context.font = `bold 68px ${FONT}`
    const value = bpm === null ? '–' : bpm.toFixed(1)
    context.fillText(value, 52, 118)
    const valueWidth = context.measureText(value).width
    context.font = `30px ${FONT}`
    context.fillStyle = 'rgba(255, 255, 255, 0.85)'
    context.fillText('BPM', 52 + valueWidth + 14, 118)
    context.textAlign = 'right'
    context.fillText(`${formatTime(time)} / ${formatTime(chart.duration)}`, right, 118)
  }
}
