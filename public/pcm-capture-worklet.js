/* global AudioWorkletProcessor, registerProcessor */

// Forwards microphone audio to the page as mono Float32Array chunks.
const CHUNK_SIZE = 2048

class PcmCaptureProcessor extends AudioWorkletProcessor {
  constructor() {
    super()
    this.chunk = new Float32Array(CHUNK_SIZE)
    this.filled = 0
  }

  process(inputs) {
    const channel = inputs[0][0]
    if (!channel) return true
    for (let i = 0; i < channel.length; i++) {
      this.chunk[this.filled++] = channel[i]
      if (this.filled === CHUNK_SIZE) {
        this.port.postMessage(this.chunk, [this.chunk.buffer])
        this.chunk = new Float32Array(CHUNK_SIZE)
        this.filled = 0
      }
    }
    return true
  }
}

registerProcessor('pcm-capture', PcmCaptureProcessor)
