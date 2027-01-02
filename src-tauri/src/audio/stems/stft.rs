//! STFT and its inverse as `torch.stft` and `torch.istft` compute them
//! (periodic Hann window, `center=True`), which both models were trained with.

use realfft::{ComplexToReal, RealFftPlanner, RealToComplex};
use rustfft::num_complex::Complex;
use std::f32::consts::PI;
use std::sync::Arc;

/// FFT plans and the window for one size, made once and used for every block
/// of a separation. Works on one channel at a time.
pub struct Stft {
    /// Samples in one frame.
    size: usize,
    /// Samples from the start of one frame to the start of the next.
    hop: usize,
    forward: Arc<dyn RealToComplex<f32>>,
    inverse: Arc<dyn ComplexToReal<f32>>,
    window: Vec<f32>,
}

impl Stft {
    pub fn new(size: usize, hop: usize) -> Self {
        let mut planner = RealFftPlanner::<f32>::new();
        Self {
            size,
            hop,
            forward: planner.plan_fft_forward(size),
            inverse: planner.plan_fft_inverse(size),
            window: hann_periodic(size),
        }
    }

    /// Frequencies in one frame.
    pub fn bins(&self) -> usize {
        self.size / 2 + 1
    }

    /// The frames of `samples` one after the other, [`Self::bins`] numbers
    /// each.
    pub fn forward(&self, samples: &[f32]) -> Result<Vec<Complex<f32>>, String> {
        let padded = reflect_pad(samples, self.size / 2, self.size / 2);
        let frames = match padded.len().checked_sub(self.size) {
            Some(rest) => 1 + rest / self.hop,
            None => 0,
        };
        let mut out = Vec::with_capacity(frames * self.bins());
        let mut input = self.forward.make_input_vec();
        let mut spectrum = self.forward.make_output_vec();
        for frame in padded.windows(self.size).step_by(self.hop) {
            for ((x, sample), w) in input.iter_mut().zip(frame).zip(&self.window) {
                *x = sample * w;
            }
            self.forward
                .process(&mut input, &mut spectrum)
                .map_err(|e| e.to_string())?;
            out.extend_from_slice(&spectrum);
        }
        Ok(out)
    }

    /// `length` samples back from the frames [`Self::forward`] gives.
    pub fn inverse(&self, spectrum: &[Complex<f32>], length: usize) -> Result<Vec<f32>, String> {
        let bins = self.bins();
        let frames = spectrum.len() / bins;
        let full = frames.saturating_sub(1) * self.hop + self.size;
        let mut sum = vec![0.0f32; full];
        let mut weight = vec![0.0f32; full];
        let mut samples = self.inverse.make_output_vec();
        let mut input = self.inverse.make_input_vec();
        // realfft leaves out the division by the number of samples.
        let scale = 1.0 / self.size as f32;
        for (index, frame) in spectrum.chunks_exact(bins).enumerate() {
            input.copy_from_slice(frame);
            // The lowest and the highest frequency of a real signal have no
            // imaginary part, but the mask turns their phase like any other.
            // torch.istft ignores what is left there, realfft refuses it.
            input[0].im = 0.0;
            input[bins - 1].im = 0.0;
            self.inverse
                .process(&mut input, &mut samples)
                .map_err(|e| e.to_string())?;
            let at = index * self.hop;
            let places = sum[at..].iter_mut().zip(&mut weight[at..]);
            for ((sample, w), (sum, weight)) in samples.iter().zip(&self.window).zip(places) {
                *sum += sample * scale * w;
                *weight += w * w;
            }
        }
        // Without what the frames reach out at both ends.
        let inside = sum.iter().zip(&weight).skip(self.size / 2);
        let mut out: Vec<f32> = inside
            .take(length)
            .map(|(sum, weight)| if *weight > 1e-8 { sum / weight } else { *sum })
            .collect();
        out.resize(length, 0.0);
        Ok(out)
    }
}

fn hann_periodic(len: usize) -> Vec<f32> {
    // torch.hann_window(periodic=True): period = len
    (0..len)
        .map(|i| 0.5 - 0.5 * (2.0 * PI * i as f32 / len as f32).cos())
        .collect()
}

/// Numpy/torch `reflect` index. Edge sample is not repeated.
/// `2 * (n - 1) - k` on a `usize` underflows once `pad >= n`, which is every
/// clip shorter than half a frame.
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

/// `samples` with `before` and `after` more at the ends, mirrored without
/// repeating the last one. Works for more than there are samples.
pub fn reflect_pad(samples: &[f32], before: usize, after: usize) -> Vec<f32> {
    let n = samples.len();
    let outside = |i: isize| samples.get(reflect_index(i, n)).copied().unwrap_or(0.0);
    let mut out = Vec::with_capacity(before + n + after);
    out.extend((0..before).map(|i| outside(i as isize - before as isize)));
    out.extend_from_slice(samples);
    out.extend((0..after).map(|i| outside((n + i) as isize)));
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const SIZE: usize = 2048;
    const HOP: usize = 441;

    #[test]
    fn mirroring_works_like_numpy_also_past_the_length() {
        assert_eq!(
            reflect_pad(&[0.0, 1.0, 2.0, 3.0, 4.0], 3, 3),
            [3.0, 2.0, 1.0, 0.0, 1.0, 2.0, 3.0, 4.0, 3.0, 2.0, 1.0]
        );
        assert_eq!(
            reflect_pad(&[0.0, 1.0, 2.0], 5, 5),
            [1.0, 0.0, 1.0, 2.0, 1.0, 0.0, 1.0, 2.0, 1.0, 0.0, 1.0, 2.0, 1.0]
        );
        assert_eq!(reflect_pad(&[0.25; 10], 1024, 0), [0.25; 1034]);
        assert_eq!(reflect_pad(&[], 2, 1), [0.0; 3]);
    }

    #[test]
    fn hann_peak_is_one() {
        let w = hann_periodic(2048);
        assert!((w[1024] - 1.0).abs() < 1e-5);
    }

    #[test]
    fn there_and_back_is_the_same() {
        let eng = Stft::new(SIZE, HOP);
        let samples: Vec<f32> = (0..HOP * 200)
            .map(|i| (2.0 * PI * 440.0 * i as f32 / 44_100.0).sin() * 0.5)
            .collect();
        let spec = eng.forward(&samples).unwrap();
        assert_eq!(spec.len() / eng.bins(), 201);
        let out = eng.inverse(&spec, samples.len()).unwrap();
        let worst = samples.iter().zip(&out).map(|(a, b)| (a - b).abs());
        assert!(worst.fold(0.0, f32::max) < 1e-4);
    }

    #[test]
    fn a_mask_that_turns_the_phase_of_every_frequency_can_be_undone() {
        let eng = Stft::new(SIZE, HOP);
        let samples: Vec<f32> = (0..HOP * 20)
            .map(|i| 0.3 + (i as f32 * 0.05).sin() * 0.5)
            .collect();
        let mut spec = eng.forward(&samples).unwrap();
        for bin in &mut spec {
            *bin *= Complex::new(0.6, 0.8);
        }
        let out = eng.inverse(&spec, samples.len()).unwrap();
        assert!(out.iter().all(|s| s.is_finite()));
        assert!(out.iter().any(|s| s.abs() > 0.1));
    }
}
