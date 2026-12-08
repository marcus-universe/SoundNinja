//! BS-RoFormer vocal stem separation via ONNX Runtime + host-side STFT/iSTFT.
//!
//! Architecture: lucidrains/BS-RoFormer (MIT).
//! Weights: viperx ep_317_sdr_12.9755 (uint8 ONNX export by xycld).

#![cfg(feature = "stems")]

mod download;
mod infer;
mod stft;

pub use download::{
    cancel_download, download_model, model_dir, model_file_path, model_ready, read_verified_model,
};
pub use infer::separate_vocals;

/// Where the uint8 quantized ONNX graph (~158 MB) is downloaded from.
///
/// The address names one revision of the model repository, not its `main`
/// branch: what `main` points to can be replaced at any time, and the file is
/// loaded into ONNX Runtime as it arrives. [`MODEL_SHA256`] is checked on top
/// of that, after the download and again before the model is loaded.
pub const MODEL_URL: &str =
    "https://huggingface.co/xycld/BS-RoFormer-ONNX/resolve/f020228f4d25616c8ff4146c339c33687c0be43f/bs_roformer_ep317_sdr12.9755_quantized_uint8.onnx";
pub const MODEL_FILENAME: &str = "bs_roformer_ep317_sdr12.9755_quantized_uint8.onnx";
pub const MODEL_NAME: &str = "bs_roformer_ep317_sdr12.9755";
pub const MODEL_PAGE: &str = "https://huggingface.co/xycld/BS-RoFormer-ONNX";
pub const MODEL_LABEL: &str = "BS-RoFormer (ep317, SDR 12.98)";
pub const MODEL_SIZE_HINT: &str = "~158 MB";
/// Exact size of the model file. Enough to tell whether it is installed
/// without reading 158 MB; that it is the right file is what the hash says.
pub const MODEL_BYTES: u64 = super::stems::STEMS_MODEL_BYTES;
/// SHA-256 of the model file (lowercase hex), as the model repository
/// publishes it for the revision in [`MODEL_URL`].
pub const MODEL_SHA256: &str = "b86b6224ff34d6d34c2530e0d41495b6a2c12db46acc1a7a5c7f64d2352807e9";

pub const SAMPLE_RATE: u32 = 44_100;
pub const N_FFT: usize = 2048;
pub const HOP_LENGTH: usize = 441;
pub const WIN_LENGTH: usize = 2048;
pub const CHUNK_SIZE: usize = 352_800;
/// Matches ZFTurbo config `inference.num_overlap`.
pub const NUM_OVERLAP: usize = 2;
pub const FREQ_BINS: usize = N_FFT / 2 + 1; // 1025
pub const AUDIO_CHANNELS: usize = 2; // stereo
/// Frames per chunk: floor(chunk/hop)+1 with center STFT ≈ 801.
pub const DIM_T: usize = CHUNK_SIZE / HOP_LENGTH + 1;
