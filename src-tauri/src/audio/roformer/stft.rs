//! Host-side STFT / iSTFT matching torch.stft / torch.istft
//! (periodic Hann, center=True, normalized=False) used by BS_roformer_processor.

use realfft::{ComplexToReal, RealFftPlanner, RealToComplex};
use rustfft::num_complex::Complex;
use std::f32::consts::PI;
use std::sync::Arc;

use super::{FREQ_BINS, HOP_LENGTH, N_FFT, WIN_LENGTH};

/// FFT plans and the Hann window for the model's STFT and its inverse, made
/// once and used for every chunk of a separation. Works on one channel at a
/// time; all sizes come from the constants in the parent module.
pub struct StftEngine {
    forward: Arc<dyn RealToComplex<f32>>,
    inverse: Arc<dyn ComplexToReal<f32>>,
    window: Vec<f32>,
    /// Window² used for envelope normalisation on inverse.
    window_sq: Vec<f32>,
}

impl StftEngine {
    pub fn new() -> Self {
        let mut planner = RealFftPlanner::<f32>::new();
        let forward = planner.plan_fft_forward(N_FFT);
        let inverse = planner.plan_fft_inverse(N_FFT);
        let window = hann_periodic(WIN_LENGTH);
        let window_sq: Vec<f32> = window.iter().map(|w| w * w).collect();
        Self {
            forward,
            inverse,
            window,
            window_sq,
        }
    }

    /// STFT of one mono channel. Returns complex frames: `frames * FREQ_BINS`.
    pub fn stft_mono(&self, samples: &[f32]) -> Result<Vec<Complex<f32>>, String> {
        let pad = N_FFT / 2;
        let mut padded = Vec::with_capacity(samples.len() + 2 * pad);
        // Reflect pad (torch center=True).
        reflect_pad(samples, pad, &mut padded);

        let n_frames = if padded.len() >= N_FFT {
            1 + (padded.len() - N_FFT) / HOP_LENGTH
        } else {
            0
        };

        let mut out = Vec::with_capacity(n_frames * FREQ_BINS);
        let mut input = self.forward.make_input_vec();
        let mut spectrum = self.forward.make_output_vec();

        for frame in 0..n_frames {
            let start = frame * HOP_LENGTH;
            for i in 0..N_FFT {
                input[i] = padded[start + i] * self.window[i];
            }
            self.forward
                .process(&mut input, &mut spectrum)
                .map_err(|e| e.to_string())?;
            out.extend_from_slice(&spectrum);
        }
        Ok(out)
    }

    /// Inverse STFT with overlap-add + window envelope normalisation.
    pub fn istft_mono(
        &self,
        spectrum: &[Complex<f32>],
        out_len: usize,
    ) -> Result<Vec<f32>, String> {
        let n_frames = spectrum.len() / FREQ_BINS;
        let pad = N_FFT / 2;
        let full_len = (n_frames.saturating_sub(1)) * HOP_LENGTH + N_FFT;
        let mut acc = vec![0.0f32; full_len];
        let mut weight = vec![0.0f32; full_len];

        let mut time_buf = self.inverse.make_output_vec();
        let mut spec_buf = self.inverse.make_input_vec();

        for frame in 0..n_frames {
            let src = &spectrum[frame * FREQ_BINS..(frame + 1) * FREQ_BINS];
            spec_buf.copy_from_slice(src);
            // The lowest and the highest frequency of a real signal have no
            // imaginary part, but the mask turns their phase like any other.
            // torch.istft ignores what is left there, realfft refuses it.
            spec_buf[0].im = 0.0;
            spec_buf[FREQ_BINS - 1].im = 0.0;
            self.inverse
                .process(&mut spec_buf, &mut time_buf)
                .map_err(|e| e.to_string())?;
            // realfft inverse is unnormalized (sum of forward*inverse = N).
            let scale = 1.0 / N_FFT as f32;
            let start = frame * HOP_LENGTH;
            for i in 0..N_FFT {
                let s = time_buf[i] * scale * self.window[i];
                acc[start + i] += s;
                weight[start + i] += self.window_sq[i];
            }
        }

        for i in 0..full_len {
            if weight[i] > 1e-8 {
                acc[i] /= weight[i];
            }
        }

        // Remove center padding and truncate/pad to out_len.
        let end = (pad + out_len).min(acc.len());
        let mut out = vec![0.0f32; out_len];
        if end > pad {
            out[..end - pad].copy_from_slice(&acc[pad..end]);
        }
        Ok(out)
    }
}

/// Pack stereo STFT into BS-RoFormer input layout:
/// `stft_repr: b s f t c -> b (f s) t c`, then `-> b t (f c)`.
///
/// Returns flat `(T, F*S*2)` row-major for ONNX input shape `[1, T, 4100]`,
/// plus the complex spectrogram kept for mask multiply: shape `(F*S, T)` complex
/// stored as interleaved real/imag per `(freq_ch, time)`.
pub fn pack_stereo_input(
    left: &[Complex<f32>],
    right: &[Complex<f32>],
    n_frames: usize,
) -> (Vec<f32>, Vec<f32>) {
    let f_merged = FREQ_BINS * 2; // (f s)
    let feat = f_merged * 2; // (f c) with c=real/imag
    let mut input = vec![0.0f32; n_frames * feat];
    // Keep stft_repr as [f_merged][t][2] for mask apply.
    let mut stft_repr = vec![0.0f32; f_merged * n_frames * 2];

    for t in 0..n_frames {
        for f in 0..FREQ_BINS {
            let l = left[t * FREQ_BINS + f];
            let r = right[t * FREQ_BINS + f];
            // merged freq index: even = left, odd = right  (f*s with s leading after f)
            // rearrange 'b s f t c -> b (f s) t c' means for each f, channels are adjacent:
            // index = f * 2 + s
            let i_l = f * 2;
            let i_r = f * 2 + 1;

            // stft_repr[freq_ch, t, c]
            let base_l = (i_l * n_frames + t) * 2;
            let base_r = (i_r * n_frames + t) * 2;
            stft_repr[base_l] = l.re;
            stft_repr[base_l + 1] = l.im;
            stft_repr[base_r] = r.re;
            stft_repr[base_r + 1] = r.im;

            // input[t, (f c)] where f here is merged (f*s)
            let row = t * feat;
            input[row + i_l * 2] = l.re;
            input[row + i_l * 2 + 1] = l.im;
            input[row + i_r * 2] = r.re;
            input[row + i_r * 2 + 1] = r.im;
        }
    }
    (input, stft_repr)
}

/// Applies the complex mask to the stored STFT, both as flat
/// `[f_merged, T, 2]`. Returns the spectrograms of the left and the right
/// channel, each `T * FREQ_BINS`.
pub fn apply_mask(
    stft_repr: &[f32],
    mask: &[f32],
    n_frames: usize,
) -> (Vec<Complex<f32>>, Vec<Complex<f32>>) {
    let mut planes = [(); 2].map(|()| vec![Complex::new(0.0, 0.0); n_frames * FREQ_BINS]);
    let rows = stft_repr
        .chunks_exact(n_frames * 2)
        .zip(mask.chunks_exact(n_frames * 2));
    // Row `f * 2 + s` holds frequency `f` of channel `s` over time.
    for (row, (spectrum, mask)) in rows.enumerate() {
        let plane = &mut planes[row % 2];
        let pairs = spectrum
            .as_chunks::<2>()
            .0
            .iter()
            .zip(mask.as_chunks::<2>().0);
        for (t, (s, m)) in pairs.enumerate() {
            plane[t * FREQ_BINS + row / 2] = Complex::new(s[0], s[1]) * Complex::new(m[0], m[1]);
        }
    }
    let [left, right] = planes;
    (left, right)
}

fn hann_periodic(len: usize) -> Vec<f32> {
    // torch.hann_window(periodic=True): period = len
    (0..len)
        .map(|i| 0.5 - 0.5 * (2.0 * PI * i as f32 / len as f32).cos())
        .collect()
}

/// Numpy/torch `reflect` index. Edge sample is not repeated.
/// `2 * (n - 1) - k` on a `usize` underflows once `pad >= n`, which is every
/// clip shorter than `N_FFT / 2` (1024 samples).
pub fn reflect_index(idx: isize, n: usize) -> usize {
    if n <= 1 {
        return 0;
    }
    let period = (2 * (n - 1)) as isize;
    let mut i = idx % period;
    if i < 0 {
        i += period;
    }
    if i >= n as isize {
        i = period - i;
    }
    i as usize
}

/// Torch/numpy `reflect` pad (edge not repeated). Safe when `pad >= n`.
fn reflect_pad(samples: &[f32], pad: usize, out: &mut Vec<f32>) {
    out.clear();
    let n = samples.len();
    if pad == 0 {
        out.extend_from_slice(samples);
        return;
    }
    if n == 0 {
        out.resize(2 * pad, 0.0);
        return;
    }
    out.reserve(n + 2 * pad);
    for p in 0..pad {
        out.push(samples[reflect_index(p as isize - pad as isize, n)]);
    }
    out.extend_from_slice(samples);
    for p in 0..pad {
        out.push(samples[reflect_index(n as isize + p as isize, n)]);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reflect_pad_matches_numpy_when_pad_exceeds_length() {
        let mut out = Vec::new();
        reflect_pad(&[0.0, 1.0, 2.0, 3.0, 4.0], 3, &mut out);
        assert_eq!(
            out,
            vec![3.0, 2.0, 1.0, 0.0, 1.0, 2.0, 3.0, 4.0, 3.0, 2.0, 1.0]
        );
        reflect_pad(&[0.0, 1.0, 2.0], 5, &mut out);
        assert_eq!(
            out,
            vec![1.0, 0.0, 1.0, 2.0, 1.0, 0.0, 1.0, 2.0, 1.0, 0.0, 1.0, 2.0, 1.0]
        );
        // STFT always pads by N_FFT/2. A click shorter than that must stay in range.
        reflect_pad(&[0.25; 10], N_FFT / 2, &mut out);
        assert_eq!(out.len(), 10 + N_FFT);
        assert!(out.iter().all(|s| *s == 0.25));
    }

    #[test]
    fn hann_peak_is_one() {
        let w = hann_periodic(2048);
        assert!((w[1024] - 1.0).abs() < 1e-5);
    }

    #[test]
    fn stft_istft_roundtrip_sine() {
        let eng = StftEngine::new();
        let sr = 44100usize;
        let n = 352_800usize;
        let mut mono = vec![0.0f32; n];
        for (i, s) in mono.iter_mut().enumerate() {
            *s = (2.0 * PI * 440.0 * i as f32 / sr as f32).sin() * 0.5;
        }
        let spec = eng.stft_mono(&mono).unwrap();
        assert_eq!(spec.len() / FREQ_BINS, 801);
        let out = eng.istft_mono(&spec, n).unwrap();
        // Center region should reconstruct; edges of long clips are softer.
        let mid = n / 2;
        let err: f32 = (0..1000)
            .map(|k| (out[mid + k] - mono[mid + k]).abs())
            .sum::<f32>()
            / 1000.0;
        assert!(err < 0.05, "mean abs err {err}");
    }

    #[test]
    fn a_mask_that_turns_the_phase_of_every_frequency_can_be_undone() {
        let eng = StftEngine::new();
        let samples: Vec<f32> = (0..HOP_LENGTH * 20)
            .map(|i| 0.3 + (i as f32 * 0.05).sin() * 0.5)
            .collect();
        let mut spec = eng.stft_mono(&samples).unwrap();
        for bin in &mut spec {
            *bin *= Complex::new(0.6, 0.8);
        }
        let out = eng.istft_mono(&spec, samples.len()).unwrap();
        assert!(out.iter().all(|s| s.is_finite()));
        assert!(out.iter().any(|s| s.abs() > 0.1));
    }

    #[test]
    fn a_mask_of_ones_gives_back_both_channels() {
        let frames = 3;
        let channel = |offset: f32| -> Vec<Complex<f32>> {
            (0..frames * FREQ_BINS)
                .map(|i| Complex::new(i as f32 + offset, -(i as f32)))
                .collect()
        };
        let (left, right) = (channel(0.0), channel(0.5));
        let (_, stft_repr) = pack_stereo_input(&left, &right, frames);
        let mask = [1.0, 0.0].repeat(FREQ_BINS * 2 * frames);
        assert_eq!(apply_mask(&stft_repr, &mask, frames), (left, right));
    }
}
