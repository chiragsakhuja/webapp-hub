<script setup lang="ts">
import { computed, onBeforeUnmount, ref, shallowRef } from 'vue'
import ToolLayout from './ToolLayout.vue'
import TempoChart from './TempoChart.vue'
import { useMicrophone } from '@/composables/useMicrophone'
import { useWakeLock } from '@/composables/useWakeLock'
import { formatTime } from '@/lib/tempo/format'
import { OnsetExtractor, trimOnsetData } from '@/lib/tempo/onsets'
import { estimateTempo, type TempoPoint } from '@/lib/tempo/tempo'
import { encodeWav, toInt16 } from '@/lib/tempo/wav'

type Status = 'idle' | 'starting' | 'recording' | 'analyzing' | 'ready'

/** Uploads are analyzed at this rate; it keeps every band that matters for onsets. */
const ANALYSIS_SAMPLE_RATE = 22050
const LIVE_UPDATE_MS = 500
/** Trimming never leaves less than this, since tempo needs several beats. */
const MIN_CLIP_SECONDS = 3

const status = ref<Status>('idle')
const message = ref('')
const sourceName = ref('')
const progress = ref(0)
const windowSeconds = ref(8)
const tempoScale = ref(1)
const rawPoints = shallowRef<TempoPoint[]>([])
const peaks = shallowRef<number[]>([])
const peaksPerSecond = ref(100)
/** Length of the whole recording, before trimming. */
const sourceDuration = ref(0)
/** The kept part of the recording, in seconds from its original start. */
const trimStart = ref(0)
const trimEnd = ref(0)
const duration = computed(() => trimEnd.value - trimStart.value)
const audioUrl = ref('')
const audio = ref<HTMLAudioElement | null>(null)
/** Playback position in seconds from the start of the kept part. */
const cursor = ref(0)
const isPlaying = ref(false)
/** Share of the video encoded so far, or null when not exporting. */
const exportProgress = ref<number | null>(null)

const { startMicrophone, stopMicrophone } = useMicrophone()
const { requestWakeLock, releaseWakeLock } = useWakeLock()

let extractor: OnsetExtractor | null = null
/** The recording itself: the uploaded file, or a WAV of the microphone input. */
let recording: Blob | null = null
let videoExport: AbortController | null = null
let recordedChunks: Int16Array[] = []
let recordedSampleRate = 0
let recordedSamples = 0
let nextLiveUpdate = 0
let windowTimeout: ReturnType<typeof setTimeout> | null = null
let playbackFrame = 0
/** Identifies the current recording or upload so stale async work can be dropped. */
let job = 0

const points = computed(() =>
  rawPoints.value.map(({ time, bpm }) => ({
    time,
    bpm: bpm === null ? null : bpm * tempoScale.value,
  })),
)
const summary = computed(() => {
  const values = points.value.flatMap(({ bpm }) => (bpm === null ? [] : [bpm]))
  if (values.length === 0) return null
  return {
    average: values.reduce((total, bpm) => total + bpm, 0) / values.length,
    slowest: values.reduce((a, b) => Math.min(a, b)),
    fastest: values.reduce((a, b) => Math.max(a, b)),
  }
})
const currentBpm = computed(() => points.value[points.value.length - 1]?.bpm ?? null)
const hasChart = computed(
  () => duration.value > 0 && (status.value === 'recording' || status.value === 'ready'),
)
const isBusy = computed(() => status.value === 'starting' || status.value === 'analyzing')

const isTrimmed = computed(() => duration.value < sourceDuration.value)
const canTrimStart = computed(
  () => cursor.value > 0 && duration.value - cursor.value >= MIN_CLIP_SECONDS,
)
const canTrimEnd = computed(
  () => cursor.value < duration.value && cursor.value >= MIN_CLIP_SECONDS,
)

/** Analyze only the kept part, so trimmed audio cannot influence the tempo near a cut. */
const updateTempo = () => {
  if (!extractor) return
  const clip = trimOnsetData(extractor.data, trimStart.value, trimEnd.value)
  rawPoints.value = estimateTempo(clip, windowSeconds.value)
  peaks.value = clip.peaks
}

const setSourceDuration = (seconds: number) => {
  sourceDuration.value = seconds
  trimStart.value = 0
  trimEnd.value = seconds
}

/** Keep the part between two original times, leaving the cursor on the same sound. */
const setTrim = (start: number, end: number) => {
  const position = trimStart.value + cursor.value
  trimStart.value = start
  trimEnd.value = end
  cursor.value = Math.max(0, Math.min(duration.value, position - start))
  updateTempo()
}

const trimBeforeCursor = () => setTrim(trimStart.value + cursor.value, trimEnd.value)
const trimAfterCursor = () => {
  stopPlayback()
  setTrim(trimStart.value, trimStart.value + cursor.value)
}
const resetTrim = () => setTrim(0, sourceDuration.value)

const handleWindowInput = () => {
  if (windowTimeout) clearTimeout(windowTimeout)
  windowTimeout = setTimeout(updateTempo, 80)
}

const clearRecording = () => {
  job++
  cancelExport()
  stopPlayback()
  if (audioUrl.value) URL.revokeObjectURL(audioUrl.value)
  audioUrl.value = ''
  extractor = null
  recording = null
  recordedChunks = []
  recordedSamples = 0
  rawPoints.value = []
  peaks.value = []
  setSourceDuration(0)
  cursor.value = 0
  tempoScale.value = 1
  message.value = ''
  sourceName.value = ''
}

const showResult = (blob: Blob) => {
  if (!extractor) return
  updateTempo()
  peaksPerSecond.value = extractor.data.framesPerSecond
  recording = blob
  audioUrl.value = URL.createObjectURL(blob)
  status.value = 'ready'
}

const startRecording = async () => {
  clearRecording()
  const current = job
  status.value = 'starting'
  try {
    const sampleRate = await startMicrophone({
      onSamples: handleSamples,
      onEnded: () => {
        stopRecording()
        message.value = 'The microphone was disconnected, so recording stopped.'
      },
    })
    if (sampleRate === null || current !== job) return
    recordedSampleRate = sampleRate
    extractor = new OnsetExtractor(sampleRate)
    peaksPerSecond.value = extractor.data.framesPerSecond
    nextLiveUpdate = 0
    sourceName.value = 'Microphone recording'
    status.value = 'recording'
    void requestWakeLock()
  } catch (error) {
    if (current !== job) return
    status.value = 'idle'
    const name = error instanceof Error ? error.name : ''
    if (name === 'NotAllowedError') {
      message.value = 'Microphone access was denied. Allow it in your browser, or upload a file.'
    } else if (name === 'NotFoundError') {
      message.value = 'No microphone was found. You can upload a recording instead.'
    } else {
      message.value = 'The microphone could not be started. You can upload a recording instead.'
    }
    console.warn('Microphone failed to start:', error)
  }
}

const handleSamples = (samples: Float32Array) => {
  if (status.value !== 'recording' || !extractor) return
  extractor.push(samples)
  recordedChunks.push(toInt16(samples))
  recordedSamples += samples.length

  const now = performance.now()
  if (now < nextLiveUpdate) return
  setSourceDuration(recordedSamples / recordedSampleRate)
  updateTempo()
  // Re-analysis slows down as a recording grows; keep it to a small share of the time.
  const finished = performance.now()
  nextLiveUpdate = finished + Math.max(LIVE_UPDATE_MS, (finished - now) * 10)
}

const stopRecording = () => {
  stopMicrophone()
  void releaseWakeLock()
  if (recordedSamples === 0) {
    status.value = 'idle'
    message.value = 'Nothing was recorded.'
    return
  }
  setSourceDuration(recordedSamples / recordedSampleRate)
  showResult(encodeWav(recordedChunks, recordedSampleRate))
  recordedChunks = []
}

const handleFile = async (event: Event) => {
  const input = event.target as HTMLInputElement
  const file = input.files?.[0]
  // Clearing the value lets the same file be chosen again.
  input.value = ''
  if (!file) return

  clearRecording()
  const current = job
  status.value = 'analyzing'
  progress.value = 0
  sourceName.value = file.name
  try {
    const bytes = await file.arrayBuffer()
    // An offline context decodes straight to its own sample rate.
    const decoder = new OfflineAudioContext(1, 1, ANALYSIS_SAMPLE_RATE)
    const decoded = await decoder.decodeAudioData(bytes)
    if (current !== job) return

    extractor = new OnsetExtractor(decoded.sampleRate)
    setSourceDuration(decoded.duration)
    const channels = Array.from({ length: decoded.numberOfChannels }, (_, channel) =>
      decoded.getChannelData(channel),
    )
    const chunkSize = decoded.sampleRate * 10
    for (let start = 0; start < decoded.length; start += chunkSize) {
      const mono = new Float32Array(Math.min(chunkSize, decoded.length - start))
      for (const channel of channels) {
        for (let i = 0; i < mono.length; i++) mono[i] += channel[start + i] / channels.length
      }
      extractor.push(mono)
      progress.value = (start + mono.length) / decoded.length
      // Let the page repaint between chunks.
      await new Promise((resolve) => setTimeout(resolve))
      if (current !== job) return
    }
    showResult(file)
  } catch (error) {
    if (current !== job) return
    clearRecording()
    status.value = 'idle'
    message.value = `“${file.name}” could not be read as audio. Try an MP3, M4A, or WAV file.`
    console.warn('Audio decoding failed:', error)
  }
}

const cancelExport = () => {
  videoExport?.abort()
  videoExport = null
  exportProgress.value = null
}

const downloadVideo = async () => {
  if (!recording || videoExport) return
  const controller = new AbortController()
  const name = `${sourceName.value.replace(/\.[^.]+$/, '')} tempo`
  videoExport = controller
  exportProgress.value = 0
  message.value = ''
  try {
    // The encoder is large, so load it only when a video is wanted.
    const { renderVideo } = await import('@/lib/tempo/video')
    const video = await renderVideo({
      chart: {
        points: points.value,
        peaks: peaks.value,
        peaksPerSecond: peaksPerSecond.value,
        duration: duration.value,
      },
      recording,
      start: trimStart.value,
      signal: controller.signal,
      onProgress: (share) => {
        if (videoExport === controller) exportProgress.value = share
      },
    })
    const link = document.createElement('a')
    link.href = URL.createObjectURL(video)
    link.download = `${name}.${video.type.includes('mp4') ? 'mp4' : 'webm'}`
    link.click()
    // Some browsers read the URL after the click returns.
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  } catch (error) {
    if (controller.signal.aborted) return
    message.value =
      error instanceof Error && error.name === 'VideoUnsupportedError'
        ? 'This browser cannot create videos. Try a current version of Chrome or Edge.'
        : 'The video could not be created. A shorter clip may work.'
    console.warn('Video export failed:', error)
  } finally {
    if (videoExport === controller) cancelExport()
  }
}

const syncCursor = () => {
  if (!audio.value || !isPlaying.value) return
  const time = audio.value.currentTime - trimStart.value
  cursor.value = Math.max(0, Math.min(duration.value, time))
  // The audio element knows nothing about the trim, so stop it at the cut.
  if (time >= duration.value) stopPlayback()
}

const followPlayback = () => {
  syncCursor()
  if (!isPlaying.value) return
  playbackFrame = requestAnimationFrame(followPlayback)
}

const handlePlay = () => {
  isPlaying.value = true
  cancelAnimationFrame(playbackFrame)
  followPlayback()
}

const handlePause = () => {
  isPlaying.value = false
  cancelAnimationFrame(playbackFrame)
}

const stopPlayback = () => {
  audio.value?.pause()
  handlePause()
}

const togglePlayback = async () => {
  if (!audio.value) return
  if (isPlaying.value) {
    audio.value.pause()
    return
  }
  if (cursor.value >= duration.value - 0.05) seek(0)
  try {
    await audio.value.play()
  } catch (error) {
    // Pausing or replacing the audio while it loads also rejects, harmlessly.
    if (error instanceof Error && error.name === 'AbortError') return
    message.value = 'This recording could not be played in your browser.'
    console.warn('Playback failed:', error)
  }
}

const seek = (time: number) => {
  cursor.value = time
  if (audio.value) audio.value.currentTime = trimStart.value + time
}

// Not onUnmounted: the audio element ref is already gone by then, and a detached
// element would keep playing.
onBeforeUnmount(() => {
  if (windowTimeout) clearTimeout(windowTimeout)
  stopMicrophone()
  void releaseWakeLock()
  clearRecording()
})
</script>

<template>
  <ToolLayout title="Tempo Analyzer" scrollable>
    <div class="analyzer">
      <div class="sources">
        <button v-if="status === 'recording'" class="btn btn-secondary" @click="stopRecording">
          Stop recording
        </button>
        <button v-else class="btn btn-primary" :disabled="isBusy" @click="startRecording">
          {{ status === 'starting' ? 'Waiting for microphone…' : 'Record' }}
        </button>
        <label
          class="btn btn-outline upload"
          :class="{ disabled: isBusy || status === 'recording' }"
        >
          Upload recording
          <input
            type="file"
            accept="audio/*"
            :disabled="isBusy || status === 'recording'"
            @change="handleFile"
          />
        </label>
      </div>

      <p v-if="message" class="message" role="status">{{ message }}</p>
      <p v-else-if="status === 'idle'" class="message">
        Play into your microphone or choose a recording to see how your tempo changes. Audio stays
        on your device.
      </p>
      <p v-else-if="status === 'ready' && !summary" class="message" role="status">
        No steady beat found. Try a longer window, or a longer recording with clearer note attacks.
      </p>
      <p v-if="status === 'analyzing'" class="message" role="status">
        Analyzing {{ sourceName }}… {{ Math.round(progress * 100) }}%
      </p>

      <div v-if="hasChart" class="card result">
        <div class="readout">
          <template v-if="status === 'recording'">
            <div>
              <strong>{{ currentBpm === null ? '–' : Math.round(currentBpm) }}</strong> BPM now
            </div>
            <div>{{ formatTime(duration) }} recorded</div>
          </template>
          <template v-else>
            <div v-if="summary">
              <strong>{{ summary.average.toFixed(1) }}</strong> BPM average
            </div>
            <div v-if="summary">
              {{ summary.slowest.toFixed(1) }}–{{ summary.fastest.toFixed(1) }} BPM range
            </div>
            <div class="source-name">{{ sourceName }}</div>
          </template>
        </div>

        <TempoChart
          :points="points"
          :peaks="peaks"
          :peaks-per-second="peaksPerSecond"
          :duration="duration"
          :cursor="cursor"
          :seekable="status === 'ready'"
          @seek="seek"
        />

        <div v-if="status === 'ready'" class="playback">
          <button class="btn btn-primary" @click="togglePlayback">
            {{ isPlaying ? 'Pause' : 'Play' }}
          </button>
          <span class="time">{{ formatTime(cursor) }} / {{ formatTime(duration) }}</span>
          <span class="hint">Click or drag on the graph to move the cursor</span>
        </div>

        <div v-if="status === 'ready'" class="trim" role="group" aria-label="Trim">
          <button class="small-btn" :disabled="!canTrimStart" @click="trimBeforeCursor">
            Trim before cursor
          </button>
          <button class="small-btn" :disabled="!canTrimEnd" @click="trimAfterCursor">
            Trim after cursor
          </button>
          <template v-if="isTrimmed">
            <button class="small-btn" @click="resetTrim">Reset trim</button>
            <span class="hint">
              Keeping {{ formatTime(trimStart) }}–{{ formatTime(trimEnd) }} of
              {{ formatTime(sourceDuration) }}
            </span>
          </template>
        </div>

        <div v-if="status === 'ready'" class="export">
          <template v-if="exportProgress === null">
            <button class="small-btn" @click="downloadVideo">Download video</button>
            <span class="hint">The graph with a moving cursor, plus your audio</span>
          </template>
          <template v-else>
            <button class="small-btn" @click="cancelExport">Cancel video</button>
            <progress :value="exportProgress" max="1" aria-label="Video progress"></progress>
            <span class="hint">{{ Math.round(exportProgress * 100) }}%</span>
          </template>
        </div>

        <div class="settings">
          <label class="window-setting">
            <span>Window: {{ windowSeconds }} seconds</span>
            <input
              v-model.number="windowSeconds"
              type="range"
              min="4"
              max="30"
              step="1"
              @input="handleWindowInput"
            />
          </label>
          <div class="scale-setting" role="group" aria-label="Tempo multiplier">
            <span>Count beats at</span>
            <button
              v-for="option in [
                { scale: 0.5, label: 'Half' },
                { scale: 1, label: 'Detected' },
                { scale: 2, label: 'Double' },
              ]"
              :key="option.scale"
              class="small-btn"
              :aria-pressed="tempoScale === option.scale"
              @click="tempoScale = option.scale"
            >
              {{ option.label }}
            </button>
          </div>
        </div>
      </div>

      <audio
        ref="audio"
        :src="audioUrl || undefined"
        preload="auto"
        @play="handlePlay"
        @pause="handlePause"
        @timeupdate="syncCursor"
        @ended="handlePause"
      ></audio>
    </div>
  </ToolLayout>
</template>

<style scoped>
.analyzer {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 2px 4px 24px;
}

.sources {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: 12px;
}

.sources .btn {
  padding: 12px 24px;
}

.btn:disabled,
.btn.disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.upload {
  position: relative;
  /* Safari lets the hidden file input widen the page, which then scrolls sideways. */
  overflow: hidden;
}

.upload input {
  position: absolute;
  width: 1px;
  height: 1px;
  opacity: 0;
  pointer-events: none;
}

.upload:focus-within,
.btn:focus-visible,
.small-btn:focus-visible {
  outline: 2px solid var(--color-link);
  outline-offset: 2px;
}

.message {
  text-align: center;
  line-height: 1.45;
}

.result {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 16px;
}

.readout {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 20px;
}

.readout strong {
  font-size: 1.8rem;
  color: var(--color-heading);
}

.source-name {
  min-width: 0;
  margin-left: auto;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.playback,
.trim,
.export {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 14px;
}

progress {
  flex: 1 1 100px;
  max-width: 260px;
  accent-color: var(--color-link);
}

.trim,
.export {
  gap: 8px;
  font-size: 0.92rem;
}

.playback .btn {
  min-width: 96px;
  padding: 10px 20px;
}

.time {
  font-variant-numeric: tabular-nums;
}

.hint {
  font-size: 0.86rem;
}

.settings {
  display: flex;
  flex-wrap: wrap;
  gap: 14px 28px;
  padding-top: 14px;
  border-top: 1px solid var(--color-line);
  font-size: 0.92rem;
}

.window-setting {
  flex: 1 1 220px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.window-setting input {
  width: 100%;
  accent-color: var(--color-link);
}

.scale-setting {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.scale-setting span {
  margin-right: 4px;
}

.small-btn {
  padding: 8px 12px;
  border: 1px solid var(--color-field-line);
  border-radius: 8px;
  background: transparent;
  color: var(--color-heading);
  font: inherit;
  cursor: pointer;
}

.small-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.small-btn[aria-pressed='true'] {
  background: var(--color-fill);
  border-color: var(--color-fill);
  color: white;
}
</style>
