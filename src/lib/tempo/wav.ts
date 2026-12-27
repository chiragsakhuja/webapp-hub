/** Wrap mono 16-bit PCM chunks in a WAV container, which browsers can seek precisely. */
export function encodeWav(chunks: Int16Array[], sampleRate: number): Blob {
  const dataBytes = chunks.reduce((total, chunk) => total + chunk.byteLength, 0)
  const header = new DataView(new ArrayBuffer(44))
  const writeText = (offset: number, text: string) => {
    for (let i = 0; i < text.length; i++) header.setUint8(offset + i, text.charCodeAt(i))
  }
  writeText(0, 'RIFF')
  header.setUint32(4, 36 + dataBytes, true)
  writeText(8, 'WAVEfmt ')
  header.setUint32(16, 16, true)
  header.setUint16(20, 1, true) // PCM
  header.setUint16(22, 1, true) // mono
  header.setUint32(24, sampleRate, true)
  header.setUint32(28, sampleRate * 2, true)
  header.setUint16(32, 2, true)
  header.setUint16(34, 16, true)
  writeText(36, 'data')
  header.setUint32(40, dataBytes, true)
  return new Blob([header, ...chunks], { type: 'audio/wav' })
}

export function toInt16(samples: Float32Array): Int16Array {
  return Int16Array.from(samples, (sample) => Math.round(Math.max(-1, Math.min(1, sample)) * 32767))
}
