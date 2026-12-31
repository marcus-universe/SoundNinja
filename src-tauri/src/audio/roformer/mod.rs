//! BS-RoFormer vocal stem separation via ONNX Runtime + host-side STFT/iSTFT.
//!
//! Architecture: lucidrains/BS-RoFormer (MIT).
//! Weights: viperx ep_317_sdr_12.9755 (uint8 ONNX export by xycld).

#![cfg(feature = "stems")]

mod download;
mod infer;
mod stft;

pub use download::{cancel_download, download_model, model_dir, model_file_path, model_ready};
pub use infer::separate_vocals;

use crate::modelfile::ModelFile;

/// The uint8 quantized ONNX graph (~158 MB), as the model repository publishes
/// it for the revision in the address.
pub const MODEL: ModelFile = ModelFile {
    url: "https://huggingface.co/xycld/BS-RoFormer-ONNX/resolve/f020228f4d25616c8ff4146c339c33687c0be43f/bs_roformer_ep317_sdr12.9755_quantized_uint8.onnx",
    bytes: super::stems::STEMS_MODEL_BYTES,
    sha256: "b86b6224ff34d6d34c2530e0d41495b6a2c12db46acc1a7a5c7f64d2352807e9",
};
/// Memory a separation takes at its peak, in bytes. Always the same, because
/// longer audio goes through in chunks of one length. Measured in December
/// 2026: 8.1 GB for one run of the model, the rest is room for the audio.
pub const MEMORY_NEEDED: u64 = 8_500_000_000;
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
/// Samples per channel the model is given in one run: 8 s at
/// [`SAMPLE_RATE`]. Longer audio goes through in chunks of this length that
/// overlap, see [`NUM_OVERLAP`]; a shorter last chunk is padded to it.
pub const CHUNK_SIZE: usize = 352_800;
/// Matches ZFTurbo config `inference.num_overlap`.
pub const NUM_OVERLAP: usize = 2;
/// Frequency bins in one STFT frame of one channel.
pub const FREQ_BINS: usize = N_FFT / 2 + 1; // 1025
/// Frames per chunk: floor(chunk/hop)+1 with center STFT ≈ 801.
pub const DIM_T: usize = CHUNK_SIZE / HOP_LENGTH + 1;
