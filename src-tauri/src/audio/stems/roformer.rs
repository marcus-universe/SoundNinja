//! BS-RoFormer: looks at the spectrum of a block and answers with a mask, the
//! part of each frequency that is voice.
//!
//! The network compares every moment of a block with every other one, so what
//! a run costs depends on how long the block is, not on how much is in it.

use ort::session::{RunOptions, Session};
use ort::value::Tensor;
use rustfft::num_complex::Complex;

use super::layout::Plan;
use super::stft::Stft;
use crate::onnx::text;

/// Samples in one frame of the spectrum.
const FRAME: usize = 2048;
/// Samples from the start of one frame to the start of the next.
const HOP: usize = 441;
/// Frequencies in one frame of one channel.
const BINS: usize = FRAME / 2 + 1;
/// Frames in one block of the published model: 8 s.
pub const MODEL_FRAMES: usize = 801;
/// Shorter blocks leave the network too little to go by.
pub const FEWEST_FRAMES: usize = 201;

/// Mirrored audio in front of and behind what is separated. Right at the edge
/// of a block the network hears only one side.
const BORDER: usize = super::RATE / 4;
/// How much two blocks have in common, to fade from one into the other.
const OVERLAP: usize = super::RATE;

pub fn stft() -> Stft {
    Stft::new(FRAME, HOP)
}

/// Blocks for `length` samples with `most` frames at the longest. What does
/// not fill a block gets a shorter one, and what does not fit into one is
/// divided evenly: the time goes by the sum of the blocks.
pub fn plan(length: usize, most: usize) -> Plan {
    let span = length + 2 * BORDER;
    let longest = (most - 1) * HOP;
    let blocks = if span <= longest {
        1
    } else {
        (span - OVERLAP).div_ceil(longest - OVERLAP)
    };
    let needed = (span + (blocks - 1) * OVERLAP).div_ceil(blocks);
    let frames = (needed.div_ceil(HOP) + 1).clamp(FEWEST_FRAMES, most);
    Plan::new(length, (frames - 1) * HOP, OVERLAP, BORDER, true)
}

/// Frames in a block of `samples`.
pub fn frames(samples: usize) -> usize {
    samples / HOP + 1
}

/// Vocals of one block, left and right.
pub fn vocals(
    session: &mut Session,
    stft: &Stft,
    [left, right]: [&[f32]; 2],
    run: &RunOptions,
) -> Result<[Vec<f32>; 2], String> {
    let frames = frames(left.len());
    let (input, spectrum) = pack(&stft.forward(left)?, &stft.forward(right)?, frames);
    // Real and imaginary part of every frequency of both channels.
    let features = BINS * 2 * 2;
    let tensor = Tensor::from_array(([1, frames, features], input)).map_err(text)?;
    let outputs = session
        .run_with_options(ort::inputs![tensor], run)
        .map_err(text)?;
    let (shape, mask) = outputs[0].try_extract_tensor::<f32>().map_err(text)?;
    // [1, 1, frequencies, frames, 2]
    if mask.len() != frames * features {
        return Err(format!("Unexpected mask of the shape {shape:?}"));
    }
    let (masked_left, masked_right) = apply_mask(&spectrum, mask, frames);
    Ok([
        stft.inverse(&masked_left, left.len())?,
        stft.inverse(&masked_right, right.len())?,
    ])
}

/// Pack stereo STFT into BS-RoFormer input layout:
/// `stft_repr: b s f t c -> b (f s) t c`, then `-> b t (f c)`.
///
/// Returns flat `(T, F*S*2)` row-major for ONNX input shape `[1, T, 4100]`,
/// plus the complex spectrogram kept for mask multiply: shape `(F*S, T)` complex
/// stored as interleaved real/imag per `(freq_ch, time)`.
fn pack(left: &[Complex<f32>], right: &[Complex<f32>], n_frames: usize) -> (Vec<f32>, Vec<f32>) {
    let f_merged = BINS * 2; // (f s)
    let feat = f_merged * 2; // (f c) with c=real/imag
    let mut input = vec![0.0f32; n_frames * feat];
    // Keep stft_repr as [f_merged][t][2] for mask apply.
    let mut stft_repr = vec![0.0f32; f_merged * n_frames * 2];

    for t in 0..n_frames {
        for f in 0..BINS {
            let l = left[t * BINS + f];
            let r = right[t * BINS + f];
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
/// channel, each `T * BINS`.
fn apply_mask(
    stft_repr: &[f32],
    mask: &[f32],
    n_frames: usize,
) -> (Vec<Complex<f32>>, Vec<Complex<f32>>) {
    let mut planes = [(); 2].map(|()| vec![Complex::new(0.0, 0.0); n_frames * BINS]);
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
            plane[t * BINS + row / 2] = Complex::new(s[0], s[1]) * Complex::new(m[0], m[1]);
        }
    }
    let [left, right] = planes;
    (left, right)
}

#[cfg(test)]
mod tests {
    use super::*;

    const SECOND: usize = crate::audio::stems::RATE;

    #[test]
    fn a_short_clip_is_one_block_not_much_longer_than_the_clip() {
        let plan = plan(2 * SECOND, MODEL_FRAMES);
        assert_eq!(plan.starts.len(), 1);
        assert_eq!(frames(plan.block), 251);
        // Even less than that still gets what the network needs.
        let plan = super::plan(SECOND / 10, MODEL_FRAMES);
        assert_eq!(frames(plan.block), FEWEST_FRAMES);
    }

    #[test]
    fn longer_audio_is_divided_evenly() {
        // Just too long for one block: two of a little more than half.
        let plan = plan(8 * SECOND, MODEL_FRAMES);
        assert_eq!(plan.starts.len(), 2);
        assert!((470..=480).contains(&frames(plan.block)));
        // What is computed is not much more than what there is.
        for (seconds, most) in [(60, 801), (60, 401), (20, 801), (200, 801)] {
            let plan = super::plan(seconds * SECOND, most);
            assert!(frames(plan.block) <= most);
            let computed = plan.starts.len() * plan.block;
            let blocks = plan.starts.len();
            let needed = seconds * SECOND + 2 * BORDER + (blocks - 1) * OVERLAP;
            assert!(computed >= needed && computed < needed + blocks * HOP * 2);
        }
    }

    #[test]
    fn a_mask_of_ones_gives_back_both_channels() {
        let frames = 3;
        let channel = |offset: f32| -> Vec<Complex<f32>> {
            (0..frames * BINS)
                .map(|i| Complex::new(i as f32 + offset, -(i as f32)))
                .collect()
        };
        let (left, right) = (channel(0.0), channel(0.5));
        let (_, stft_repr) = pack(&left, &right, frames);
        let mask = [1.0, 0.0].repeat(BINS * 2 * frames);
        assert_eq!(apply_mask(&stft_repr, &mask, frames), (left, right));
    }
}
