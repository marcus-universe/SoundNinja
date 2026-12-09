//! Audio: from a file on disk to samples on a device, and back for recording.
//!
//! - `decode`, `resample`, `pcm`, `cache`: decode once, keep the samples in the output's format
//! - `stream`, `peaks`: start playing before a long file is decoded, draw its waveform as it comes
//! - `playback`, `devices`, `channel_map`, `health`: the audio thread, device lookup, ASIO routing, lost devices
//! - `record`, `dsp`: recording and the edit sessions of the Record Editor
//! - `stems`, `roformer`: stem separation (the model code only with the `stems` feature)

pub mod cache;
pub mod channel_map;
pub mod decode;
pub mod devices;
pub mod dsp;
mod health;
pub mod pcm;
pub mod peaks;
pub mod playback;
pub mod resample;
pub mod stream;
pub mod record;
#[cfg(feature = "stems")]
pub mod roformer;
pub mod stems;

pub use cache::{clear_sound_cache, get_cache_stats, set_cache_config, warm_sound_cache};
pub use devices::get_out_devices;
pub use playback::{
    get_sound_duration, init_audio_thread, play_sound, set_output_volume, set_sound_volume,
};
