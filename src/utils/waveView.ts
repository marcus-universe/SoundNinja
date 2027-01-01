/**
 * The part of a recording the waveform editor shows, and how time is written
 * there. Times are seconds, places are fractions of the visible width.
 */

/** What is visible: from `start`, `span` seconds of it. */
export interface WaveView {
  start: number
  span: number
}

/** A range of the recording. */
export interface TimeRange {
  start: number
  end: number
}

/** Shortest part that fills the view. At 48 kHz that is one sample every other pixel. */
const MIN_SPAN = 0.01

/** The view inside the recording: not before its start, not past its end. */
export function clampView(view: WaveView, duration: number): WaveView {
  const span = Math.min(Math.max(view.span, MIN_SPAN), Math.max(duration, MIN_SPAN))
  const start = Math.min(Math.max(0, view.start), Math.max(0, duration - span))
  return { start, span }
}

/** Zooms in (`factor` above 1) or out, with `anchor` staying where it is on screen. */
export function zoomView(view: WaveView, factor: number, anchor: number, duration: number): WaveView {
  const { span } = clampView({ start: 0, span: view.span / factor }, duration)
  const at = (anchor - view.start) / view.span
  return clampView({ start: anchor - at * span, span }, duration)
}

/** The view that shows a range with a little room on both sides. */
export function viewOf(range: TimeRange, duration: number): WaveView {
  const room = (range.end - range.start) * 0.05
  return clampView({ start: range.start - room, span: range.end - range.start + 2 * room }, duration)
}

/** The range with its ends in order. */
export function ordered(a: number, b: number): TimeRange {
  return a <= b ? { start: a, end: b } : { start: b, end: a }
}

/** `1:02.5`, `12:00`, with `decimals` digits after the seconds. Hours are written when there are any. */
export function formatTime(seconds: number, decimals = 1): string {
  const scale = 10 ** decimals
  const units = Math.round(Math.max(0, seconds) * scale)
  const whole = Math.floor(units / scale)
  const pad = (n: number) => String(n).padStart(2, '0')
  const hours = Math.floor(whole / 3600)
  const minutes = Math.floor(whole / 60) % 60
  const rest = decimals ? `.${String(units % scale).padStart(decimals, '0')}` : ''
  return `${hours ? `${hours}:${pad(minutes)}` : minutes}:${pad(whole % 60)}${rest}`
}

const STEPS = [
  0.001, 0.002, 0.005, 0.01, 0.02, 0.05, 0.1, 0.2, 0.5,
  1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600,
]

/** Marks of the ruler: round times, about `count` of them, each with its place and as many decimals as it needs. */
export function rulerTicks(view: WaveView, count: number): { time: number; at: number; label: string }[] {
  const wanted = view.span / Math.max(1, count)
  const step = STEPS.find((s) => s >= wanted) ?? Math.ceil(wanted / 3600) * 3600
  const decimals = step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : 3
  const first = Math.ceil(view.start / step - 1e-6)
  const last = Math.floor((view.start + view.span) / step + 1e-6)
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => {
    const time = (first + i) * step
    return { time, at: (time - view.start) / view.span, label: formatTime(time, decimals) }
  })
}

/** Lowest and highest samples of equal parts of a range, as `[min, max]` pairs. */
export interface WavePeaks extends TimeRange {
  data: readonly number[]
}

/**
 * The peaks for `columns` columns of the view, as `[min, max]` pairs. Columns
 * outside the peaks are silent. Columns narrower than a part show the part
 * they are in.
 */
export function peakColumns(peaks: WavePeaks, view: WaveView, columns: number): Float32Array {
  const out = new Float32Array(columns * 2)
  const parts = peaks.data.length >> 1
  const length = peaks.end - peaks.start
  if (!parts || length <= 0) return out
  const perColumn = (view.span / columns / length) * parts
  const offset = ((view.start - peaks.start) / length) * parts
  for (let x = 0; x < columns; x++) {
    const from = Math.floor(offset + x * perColumn)
    const to = Math.max(from + 1, Math.floor(offset + (x + 1) * perColumn))
    let min = Infinity
    let max = -Infinity
    for (let i = Math.max(0, from); i < Math.min(parts, to); i++) {
      min = Math.min(min, peaks.data[i * 2]!)
      max = Math.max(max, peaks.data[i * 2 + 1]!)
    }
    if (min <= max) {
      out[x * 2] = min
      out[x * 2 + 1] = max
    }
  }
  return out
}

/** Whether these peaks show the whole view with at least one part for each column. */
export function isSharp(peaks: WavePeaks, view: WaveView, columns: number, duration: number): boolean {
  const end = Math.min(duration, view.start + view.span)
  if (peaks.start > view.start + 1e-6 || peaks.end < end - 1e-6) return false
  const parts = peaks.data.length / 2
  return (parts * view.span) / (peaks.end - peaks.start) >= columns * 0.99
}
