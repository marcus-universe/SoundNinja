//! BS-RoFormer vocal stem separation via ONNX Runtime + host-side STFT/iSTFT.
//!
//! Architecture: lucidrains/BS-RoFormer (MIT).
//! Weights: viperx ep_317_sdr_12.9755 (uint8 ONNX export by xycld).

#![cfg(feature = "stems")]

mod download;
mod infer;
mod shorten;
mod stft;

pub use download::{cancel_download, download_model, model_dir, model_file_path, model_ready};
pub use infer::{cancel_separation, separate_vocals};

use crate::modelfile::ModelFile;

/// The uint8 quantized ONNX graph (~158 MB), as the model repository publishes
/// it for the revision in the address.
pub const MODEL: ModelFile = ModelFile {
    url: "https://huggingface.co/xycld/BS-RoFormer-ONNX/resolve/f020228f4d25616c8ff4146c339c33687c0be43f/bs_roformer_ep317_sdr12.9755_quantized_uint8.onnx",
    bytes: super::stems::STEMS_MODEL_BYTES,
    sha256: "b86b6224ff34d6d34c2530e0d41495b6a2c12db46acc1a7a5c7f64d2352807e9",
};

/// How much audio the model is given in one run, and what that costs.
///
/// The published file takes [`MODEL_FRAMES`] frames, 8 seconds. Memory grows
/// with the length, so [`shorten`] makes it take less where there is not that
/// much. Longer audio goes through in blocks of one length that overlap, see
/// [`NUM_OVERLAP`].
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Block {
    /// STFT frames, one every [`HOP_LENGTH`] samples.
    pub frames: usize,
    /// Memory the app takes at the peak of a run, in bytes, rounded up.
    pub memory: u64,
}

/// The lengths to choose from, longest first. Longer blocks sound a little
/// better, and no length is faster than the others.
/// `every_block_length_keeps_to_its_memory` in `infer.rs` measures them.
pub const BLOCKS: [Block; 3] = [
    Block {
        frames: MODEL_FRAMES,
        memory: 8_800_000_000,
    },
    Block {
        frames: 401,
        memory: 4_500_000_000,
    },
    Block {
        frames: 201,
        memory: 2_500_000_000,
    },
];

/// The block to use with `free` bytes of memory free, for audio that itself
/// takes `audio` bytes: the longest one that leaves half of the memory to
/// everything else, or else the shortest one. `Err` with the bytes needed
/// when there is not enough even for that one. A system that does not tell
/// what is free (0) gets the shortest.
pub fn pick_block(free: u64, audio: u64) -> Result<Block, u64> {
    let shortest = BLOCKS[BLOCKS.len() - 1];
    let roomy = BLOCKS
        .into_iter()
        .find(|block| block.memory + audio <= free / 2);
    let needed = shortest.memory + audio;
    match roomy {
        Some(block) => Ok(block),
        None if free == 0 || needed <= free => Ok(shortest),
        None => Err(needed),
    }
}

/// Folder of the model inside the one for all models.
pub const FOLDER: &str = "bs_roformer";
/// Name of the model file inside [`model_dir`]. The build without the stem
/// engine looks for the same name to report an installed model (`stems.rs`,
/// `model_ready_status`).
pub const MODEL_FILENAME: &str = "bs_roformer_ep317_sdr12.9755_quantized_uint8.onnx";

/// Sample rate the model works at, in Hz. Audio at another rate is resampled
/// to it before the model runs and back afterwards.
pub const SAMPLE_RATE: u32 = 44_100;
/// FFT size of the STFT, in samples.
pub const N_FFT: usize = 2048;
/// Samples from the start of one STFT frame to the start of the next.
pub const HOP_LENGTH: usize = 441;
/// Length of the Hann window, in samples. The STFT reads the window at every
/// position of the FFT input, so this must not be smaller than [`N_FFT`].
pub const WIN_LENGTH: usize = 2048;
/// Matches ZFTurbo config `inference.num_overlap`.
pub const NUM_OVERLAP: usize = 2;
/// Frequency bins in one STFT frame of one channel.
pub const FREQ_BINS: usize = N_FFT / 2 + 1; // 1025
/// STFT frames in one block of the published model: 8 s at [`SAMPLE_RATE`].
pub const MODEL_FRAMES: usize = 801;

#[cfg(test)]
mod tests {
    use super::{pick_block, BLOCKS};

    const GB: u64 = 1_000_000_000;

    #[test]
    fn the_block_gets_shorter_with_the_memory_that_is_free() {
        for (free, frames) in [
            (64, 801),
            (18, 801),
            (16, 401),
            (9, 401),
            (8, 201),
            (3, 201),
        ] {
            assert_eq!(
                pick_block(free * GB, 0).unwrap().frames,
                frames,
                "{free} GB"
            );
        }
        assert_eq!(pick_block(2 * GB, 0), Err(BLOCKS[2].memory));
    }

    #[test]
    fn long_audio_counts_as_well() {
        assert_eq!(pick_block(18 * GB, 2 * GB).unwrap().frames, 401);
        assert_eq!(pick_block(3 * GB, GB), Err(BLOCKS[2].memory + GB));
    }

    #[test]
    fn a_system_that_does_not_tell_gets_the_shortest_block() {
        assert_eq!(pick_block(0, GB), Ok(BLOCKS[2]));
    }
}
