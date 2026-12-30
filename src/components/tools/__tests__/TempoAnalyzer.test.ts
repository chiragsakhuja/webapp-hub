// @vitest-environment jsdom

import { flushPromises, mount } from '@vue/test-utils'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createMemoryHistory, createRouter } from 'vue-router'
import TempoAnalyzer from '../TempoAnalyzer.vue'
import TempoChart from '../TempoChart.vue'

const mountTool = () => {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/', component: { template: '<div />' } }],
  })
  return mount(TempoAnalyzer, { global: { plugins: [router] } })
}

const chooseFile = async (wrapper: ReturnType<typeof mountTool>) => {
  const input = wrapper.find<HTMLInputElement>('input[type="file"]')
  const file = new File(['audio'], 'take.wav')
  file.arrayBuffer = async () => new ArrayBuffer(8)
  Object.defineProperty(input.element, 'files', { value: [file], configurable: true })
  await input.trigger('change')
}

let pause: ReturnType<typeof vi.spyOn>

beforeEach(() => {
  pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {})
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('Tempo Analyzer', () => {
  it('explains when recording is unsupported', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    const wrapper = mountTool()
    await wrapper.find('.sources button').trigger('click')
    await flushPromises()
    expect(wrapper.find('.message').text()).toContain('could not be started')
    expect(wrapper.find('.sources button').text()).toBe('Record')
  })

  it('reports files that cannot be decoded', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        decodeAudioData = () => Promise.reject(new Error('bad data'))
      },
    )
    const wrapper = mountTool()
    await chooseFile(wrapper)
    await flushPromises()
    expect(wrapper.find('.message').text()).toContain('“take.wav” could not be read')
  })

  it('graphs an upload, seeks, rescales, and cleans up', async () => {
    const rate = 22050
    const samples = new Float32Array(rate * 12)
    for (let beat = 0; beat < 24; beat++) {
      for (let i = 0; i < 2000; i++) {
        samples[(beat * rate) / 2 + i] = Math.exp(-i / 400) * Math.sin(i / 8)
      }
    }
    vi.stubGlobal(
      'OfflineAudioContext',
      class {
        decodeAudioData = async () => ({
          sampleRate: rate,
          length: samples.length,
          duration: 12,
          numberOfChannels: 1,
          getChannelData: () => samples,
        })
      },
    )
    const revoke = vi.fn()
    URL.createObjectURL = () => 'blob:take'
    URL.revokeObjectURL = revoke

    const wrapper = mountTool()
    await chooseFile(wrapper)
    await vi.waitFor(() => expect(wrapper.find('.playback').exists()).toBe(true))
    expect(wrapper.find('.readout').text()).toMatch(/(119\.[5-9]|120\.[0-5]) BPM average/)

    wrapper.findComponent(TempoChart).vm.$emit('seek', 5)
    await wrapper.vm.$nextTick()
    expect(wrapper.find('audio').element.currentTime).toBe(5)
    expect(wrapper.find('.time').text()).toBe('0:05 / 0:12')

    const button = (label: string) =>
      wrapper.findAll('button').find((candidate) => candidate.text() === label)!
    await button('Trim before cursor').trigger('click')
    expect(wrapper.find('.time').text()).toBe('0:00 / 0:07')
    expect(button('Trim before cursor').attributes('disabled')).toBeDefined()

    // Seeking is relative to the kept part; the audio still holds the whole recording.
    wrapper.findComponent(TempoChart).vm.$emit('seek', 4)
    await wrapper.vm.$nextTick()
    expect(wrapper.find('audio').element.currentTime).toBe(9)
    await button('Trim after cursor').trigger('click')
    expect(wrapper.find('.time').text()).toBe('0:04 / 0:04')
    expect(wrapper.find('.trim').text()).toContain('Keeping 0:05–0:09 of 0:12')

    await button('Reset trim').trigger('click')
    expect(wrapper.find('.time').text()).toBe('0:09 / 0:12')
    expect(wrapper.find('.trim').text()).not.toContain('Keeping')

    await wrapper.find('.scale-setting button').trigger('click')
    expect(wrapper.find('.readout strong').text()).toMatch(/^(59|60)\./)

    pause.mockClear()
    wrapper.unmount()
    expect(pause).toHaveBeenCalled()
    expect(revoke).toHaveBeenCalledWith('blob:take')
  })
})
