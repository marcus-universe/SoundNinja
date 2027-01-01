import { describe, expect, it } from 'vitest'
import { clampView, formatTime, isSharp, ordered, peakColumns, rulerTicks, viewOf, zoomView } from '~/utils/waveView'

describe('the visible part of a recording', () => {
  it('stays inside the recording', () => {
    expect(clampView({ start: -3, span: 4 }, 10)).toEqual({ start: 0, span: 4 })
    expect(clampView({ start: 9, span: 4 }, 10)).toEqual({ start: 6, span: 4 })
    expect(clampView({ start: 2, span: 40 }, 10)).toEqual({ start: 0, span: 10 })
  })

  it('zooms around the place that is pointed at', () => {
    const view = zoomView({ start: 0, span: 10 }, 2, 8, 10)
    expect(view.span).toBe(5)
    // 8 s was at four fifths of the width and still is.
    expect((8 - view.start) / view.span).toBeCloseTo(0.8)
  })

  it('zooms in no further than single samples, and out to the whole', () => {
    expect(zoomView({ start: 5, span: 0.02 }, 100, 5, 10).span).toBe(0.01)
    expect(zoomView({ start: 5, span: 2 }, 0.001, 5, 10)).toEqual({ start: 0, span: 10 })
  })

  it('shows a selection with room on both sides', () => {
    const view = viewOf({ start: 4, end: 6 }, 10)
    expect(view.start).toBeCloseTo(3.9)
    expect(view.span).toBeCloseTo(2.2)
    expect(viewOf({ start: 0, end: 10 }, 10)).toEqual({ start: 0, span: 10 })
  })

  it('puts the ends of a range in order', () => {
    expect(ordered(3, 1)).toEqual({ start: 1, end: 3 })
  })
})

describe('time', () => {
  it('is written as minutes and seconds, with hours when needed', () => {
    expect(formatTime(0)).toBe('0:00.0')
    expect(formatTime(62.54)).toBe('1:02.5')
    expect(formatTime(59.97)).toBe('1:00.0')
    expect(formatTime(725, 0)).toBe('12:05')
    expect(formatTime(3725.5, 2)).toBe('1:02:05.50')
  })

  it('is marked at round places with the digits the step needs', () => {
    expect(rulerTicks({ start: 0, span: 40 }, 8).map((t) => t.label)).toEqual([
      '0:00', '0:05', '0:10', '0:15', '0:20', '0:25', '0:30', '0:35', '0:40',
    ])
    const close = rulerTicks({ start: 1.03, span: 0.5 }, 5)
    expect(close.map((t) => t.label)).toEqual(['1:01.1', '1:01.2', '1:01.3', '1:01.4', '1:01.5'].map((s) => s.replace('1:01', '0:01')))
    expect(close[0]!.at).toBeCloseTo(0.14)
  })
})

describe('the columns of the waveform', () => {
  const data = [-0.1, 0.1, -0.2, 0.2, -0.3, 0.3, -0.4, 0.4]

  it('take the extremes of the parts they cover', () => {
    const columns = peakColumns({ start: 0, end: 4, data }, { start: 0, span: 4 }, 2)
    expect([...columns].map((v) => +v.toFixed(1))).toEqual([-0.2, 0.2, -0.4, 0.4])
  })

  it('repeat a part when zoomed in further than the data goes', () => {
    const columns = peakColumns({ start: 0, end: 4, data }, { start: 1, span: 1 }, 3)
    expect([...columns].map((v) => +v.toFixed(1))).toEqual([-0.2, 0.2, -0.2, 0.2, -0.2, 0.2])
  })

  it('are silent where there are no peaks', () => {
    const columns = peakColumns({ start: 2, end: 3, data: [-1, 1] }, { start: 0, span: 4 }, 4)
    expect([...columns]).toEqual([0, 0, 0, 0, -1, 1, 0, 0])
    expect([...peakColumns({ start: 0, end: 0, data: [] }, { start: 0, span: 1 }, 1)]).toEqual([0, 0])
  })

  it('know when sharper peaks are needed', () => {
    const peaks = { start: 0, end: 10, data: new Array(200).fill(0) }
    expect(isSharp(peaks, { start: 0, span: 10 }, 100, 10)).toBe(true)
    expect(isSharp(peaks, { start: 0, span: 5 }, 100, 10)).toBe(false)
    expect(isSharp({ ...peaks, start: 2, end: 4 }, { start: 1, span: 1 }, 50, 10)).toBe(false)
  })
})
