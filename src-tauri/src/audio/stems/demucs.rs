//! Demucs v4 (Hybrid Transformer Demucs): hears a block twice, as a wave and
//! as a spectrum, and answers with both for each of four sources. The voice
//! is the sum of its two.
//!
//! What goes in and comes out follows `HTDemucs.forward` and `apply_model` of
//! the original: https://github.com/adefossez/demucs (MIT).

use ort::session::{RunOptions, Session};
use ort::value::Tensor;
use rustfft::num_complex::Complex;

use super::layout::Plan;
use super::stft::{reflect_pad, Stft};
use crate::onnx::text;

/// Samples the network takes, 7.8 s. It was trained with nothing else.
const SEGMENT: usize = 343_980;
/// Samples two blocks have in common, a quarter like in the original.
const OVERLAP: usize = SEGMENT / 4;
/// Samples in one frame of the spectrum.
const FRAME: usize = 4096;
/// Samples from the start of one frame to the start of the next.
const HOP: usize = 1024;
/// Frequencies the network sees: all but the highest one.
const BINS: usize = FRAME / 2;
/// Frames of a block.
const FRAMES: usize = SEGMENT.div_ceil(HOP);
/// Frames at each end that the original computes and throws away.
const EXTRA_FRAMES: usize = 2;
/// Samples the audio is mirrored by at each end for that.
const EXTRA: usize = HOP / 2 * 3;
/// Drums, bass, other, vocals.
const SOURCES: usize = 4;
const VOCALS: usize = 3;

pub fn stft() -> Stft {
    Stft::new(FRAME, HOP)
}

/// Blocks for `length` samples. What does not fill one is surrounded by
/// silence, which the network knows from its training.
pub fn plan(length: usize) -> Plan {
    Plan::new(length, SEGMENT, OVERLAP, 0, false)
}

/// How loud the audio was. The network was trained with all of it made equally
/// loud, as a whole, not block by block.
pub struct Loudness {
    mean: f32,
    level: f32,
}

impl Loudness {
    /// Brings `channels` to the loudness the network knows.
    pub fn even_out(channels: &mut [Vec<f32>; 2]) -> Self {
        let length = channels[0].len().max(1) as f64;
        let pairs = || channels[0].iter().zip(&channels[1]);
        let mono = || pairs().map(|(l, r)| f64::from(l + r) / 2.0);
        let mean = mono().sum::<f64>() / length;
        let power = mono().map(|s| (s - mean).powi(2)).sum::<f64>() / length;
        let (mean, level) = (mean as f32, power.sqrt() as f32 + 1e-8);
        for sample in channels.iter_mut().flatten() {
            *sample = (*sample - mean) / level;
        }
        Self { mean, level }
    }

    pub fn restore(&self, channels: &mut [Vec<f32>; 2]) {
        for sample in channels.iter_mut().flatten() {
            *sample = *sample * self.level + self.mean;
        }
    }
}

/// The spectrum of one channel as the network takes it, frame after frame.
fn spectrum(stft: &Stft, samples: &[f32]) -> Result<Vec<Complex<f32>>, String> {
    let after = EXTRA + FRAMES * HOP - samples.len();
    let all = stft.forward(&reflect_pad(samples, EXTRA, after))?;
    let scale = 1.0 / (FRAME as f32).sqrt();
    let frames = all.chunks_exact(stft.bins());
    Ok(frames
        .skip(EXTRA_FRAMES)
        .take(FRAMES)
        .flat_map(|frame| frame[..BINS].iter().map(|bin| bin * scale))
        .collect())
}

/// The way back from [`spectrum`].
fn samples(stft: &Stft, spectrum: &[Complex<f32>]) -> Result<Vec<f32>, String> {
    let bins = stft.bins();
    let mut all = vec![Complex::default(); (FRAMES + 2 * EXTRA_FRAMES) * bins];
    let scale = (FRAME as f32).sqrt();
    let inside = all.chunks_exact_mut(bins).skip(EXTRA_FRAMES);
    for (frame, seen) in inside.zip(spectrum.as_chunks::<BINS>().0) {
        for (bin, seen) in frame.iter_mut().zip(seen) {
            *bin = seen * scale;
        }
    }
    let mut out = stft.inverse(&all, EXTRA + SEGMENT)?;
    out.drain(..EXTRA);
    Ok(out)
}

/// Vocals of one block, left and right.
pub fn vocals(
    session: &mut Session,
    stft: &Stft,
    channels: [&[f32]; 2],
    run: &RunOptions,
) -> Result<[Vec<f32>; 2], String> {
    // Real and imaginary part of the left channel, then of the right one,
    // each frequency by frequency.
    let mut parts = vec![0.0f32; 4 * BINS * FRAMES];
    for (channel, planes) in channels
        .iter()
        .zip(parts.as_chunks_mut::<{ 2 * BINS * FRAMES }>().0)
    {
        let (real, imaginary) = planes.split_at_mut(BINS * FRAMES);
        for (at, value) in spectrum(stft, channel)?.iter().enumerate() {
            let place = at % BINS * FRAMES + at / BINS;
            real[place] = value.re;
            imaginary[place] = value.im;
        }
    }
    let mix = Tensor::from_array(([1, 2, SEGMENT], channels.concat())).map_err(text)?;
    let mag = Tensor::from_array(([1, 4, BINS, FRAMES], parts)).map_err(text)?;
    let outputs = session
        .run_with_options(ort::inputs!["mix" => mix, "mag" => mag], run)
        .map_err(text)?;
    let extract = |name: &str, each: usize| -> Result<&[f32], String> {
        let output = outputs.get(name).ok_or("The model gave no answer")?;
        let (shape, all) = output.try_extract_tensor::<f32>().map_err(text)?;
        // [1, sources, …]
        if all.len() != SOURCES * each {
            return Err(format!("Unexpected answer of the shape {shape:?}"));
        }
        Ok(&all[VOCALS * each..][..each])
    };
    let parts = extract("spec", 4 * BINS * FRAMES)?;
    let wave = extract("wav", 2 * SEGMENT)?;

    let channel = |index: usize| -> Result<Vec<f32>, String> {
        let planes = &parts[index * 2 * BINS * FRAMES..][..2 * BINS * FRAMES];
        let (real, imaginary) = planes.split_at(BINS * FRAMES);
        let spectrum: Vec<_> = (0..BINS * FRAMES)
            .map(|at| {
                let place = at % BINS * FRAMES + at / BINS;
                Complex::new(real[place], imaginary[place])
            })
            .collect();
        let from_spectrum = samples(stft, &spectrum)?;
        let from_wave = &wave[index * SEGMENT..][..SEGMENT];
        let both = from_spectrum.iter().zip(from_wave);
        Ok(both.map(|(a, b)| a + b).collect())
    };
    Ok([channel(0)?, channel(1)?])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_spectrum_has_the_size_the_network_takes_and_leads_back() {
        let stft = stft();
        let wave: Vec<f32> = (0..SEGMENT)
            .map(|i| (i as f32 * 0.07).sin() * 0.4)
            .collect();
        let there = spectrum(&stft, &wave).unwrap();
        assert_eq!(there.len(), BINS * FRAMES);
        assert_eq!(FRAMES, 336);
        let back = samples(&stft, &there).unwrap();
        assert_eq!(back.len(), SEGMENT);
        // At the very ends the frames that were thrown away are missing.
        let inside = FRAME..SEGMENT - FRAME;
        let worst = wave[inside.clone()].iter().zip(&back[inside]);
        let worst = worst.map(|(a, b)| (a - b).abs()).fold(0.0, f32::max);
        assert!(worst < 1e-3, "{worst}");
    }

    #[test]
    fn loudness_is_evened_out_and_restored() {
        let original = [vec![0.1, 0.2, 0.3, 0.4], vec![0.3, 0.2, 0.1, 0.0]];
        let mut channels = original.clone();
        let loudness = Loudness::even_out(&mut channels);
        loudness.restore(&mut channels);
        let pairs = original.iter().flatten().zip(channels.iter().flatten());
        assert!(pairs.map(|(a, b)| (a - b).abs()).fold(0.0, f32::max) < 1e-6);
        // Silence stays silence.
        let mut silence = [vec![0.0; 8], vec![0.0; 8]];
        let loudness = Loudness::even_out(&mut silence);
        loudness.restore(&mut silence);
        assert!(silence.iter().flatten().all(|s| *s == 0.0));
    }

    #[test]
    fn a_clip_is_one_block_and_longer_audio_overlaps_by_a_quarter() {
        assert_eq!(plan(SEGMENT).starts, [0]);
        assert_eq!(plan(SEGMENT + 1).starts.len(), 2);
        assert_eq!(plan(SEGMENT * 10).starts.len(), 13);
    }
}
