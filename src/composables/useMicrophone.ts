interface MicrophoneHandlers {
  onSamples: (samples: Float32Array) => void
  /** The input went away on its own, e.g. it was unplugged or permission was revoked. */
  onEnded: () => void
}

/** Streams raw mono microphone samples. */
export function useMicrophone() {
  let context: AudioContext | null = null
  let stream: MediaStream | null = null
  /** Invalidates a start that is still waiting for permission. */
  let session = 0

  const release = (oldContext: AudioContext | null, oldStream: MediaStream | null) => {
    oldStream?.getTracks().forEach((track) => track.stop())
    if (oldContext && oldContext.state !== 'closed') void oldContext.close()
  }

  const stopMicrophone = () => {
    session++
    release(context, stream)
    context = null
    stream = null
  }

  /** Resolves to the sample rate, or null if stopped before capture began. */
  const startMicrophone = async (handlers: MicrophoneHandlers): Promise<number | null> => {
    stopMicrophone()
    const current = session
    if (!navigator.mediaDevices?.getUserMedia || !window.AudioContext) {
      throw new Error('Microphone recording is not supported in this browser.')
    }

    let newContext: AudioContext | null = null
    let newStream: MediaStream | null = null
    try {
      // Created before any await so it still counts as part of the user's gesture.
      newContext = new AudioContext()
      // Voice processing would suppress instruments and distort their attacks.
      newStream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
      })
      await newContext.audioWorklet.addModule(`${import.meta.env.BASE_URL}pcm-capture-worklet.js`)
      await newContext.resume()
      if (current !== session) {
        release(newContext, newStream)
        return null
      }

      const capture = new AudioWorkletNode(newContext, 'pcm-capture', {
        numberOfOutputs: 0,
        channelCount: 1,
        channelCountMode: 'explicit',
      })
      capture.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
        if (current === session) handlers.onSamples(data)
      }
      newStream.getAudioTracks()[0].addEventListener('ended', () => {
        if (current === session) handlers.onEnded()
      })
      newContext.createMediaStreamSource(newStream).connect(capture)
    } catch (error) {
      release(newContext, newStream)
      if (current !== session) return null
      throw error
    }

    context = newContext
    stream = newStream
    return newContext.sampleRate
  }

  return { startMicrophone, stopMicrophone }
}
