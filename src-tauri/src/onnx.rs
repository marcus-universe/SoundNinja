//! ONNX Runtime, the library stem separation and Moonshine run on, and its
//! add-on for the graphics card.
//!
//! Both are files of their own beside the app (`scripts/onnxruntime.mjs`),
//! loaded when they are first needed. Left to itself the `ort` crate looks for
//! a library on the system and ends the whole app when there is none, so
//! everything that uses `ort` starts with [`ready`].

use ort::device::Device;
use ort::environment::Environment;
use ort::session::builder::SessionBuilder;
use ort::session::Session;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Manager};

#[cfg(target_os = "windows")]
const FILE: &str = "onnxruntime.dll";
#[cfg(target_os = "macos")]
const FILE: &str = "libonnxruntime.dylib";
#[cfg(not(any(target_os = "windows", target_os = "macos")))]
const FILE: &str = "libonnxruntime.so";

const PROCESSOR: &str = "CPUExecutionProvider";

/// The loaded library. There is one for the whole process, and it stays.
#[derive(Clone)]
pub struct Runtime {
    env: Environment,
    /// Whether the add-on for the graphics card is there and has found one.
    #[cfg(feature = "stems")]
    has_gpu: bool,
}

static LOADED: Mutex<Option<Runtime>> = Mutex::new(None);

/// Loads the library unless it is loaded. `ORT_DYLIB_PATH` names another one,
/// for builds that do not bring one along.
pub fn ready(app: &AppHandle) -> Result<Runtime, String> {
    let path = match std::env::var_os("ORT_DYLIB_PATH").filter(|path| !path.is_empty()) {
        Some(path) => PathBuf::from(path),
        None => app
            .path()
            .resource_dir()
            .map_err(|e| e.to_string())?
            .join("onnxruntime")
            .join(FILE),
    };
    load(&path)
}

/// Loads the library from `path`. Hands out the one that is loaded already,
/// if there is one.
pub fn load(path: &Path) -> Result<Runtime, String> {
    let mut loaded = LOADED.lock().map_err(|e| e.to_string())?;
    if let Some(runtime) = loaded.as_ref() {
        return Ok(runtime.clone());
    }
    if !path.is_file() {
        return Err(format!("ONNX Runtime is missing: {}", path.display()));
    }
    let failed = |e: &dyn std::fmt::Display| format!("ONNX Runtime could not be loaded: {e}");
    let env = ort::init_from(path)
        .map_err(|e| failed(&e))?
        .with_telemetry(false)
        .build()
        .map_err(|e| failed(&e))?;
    let runtime = Runtime {
        #[cfg(feature = "stems")]
        has_gpu: gpu::register(&env, path),
        env,
    };
    *loaded = Some(runtime.clone());
    Ok(runtime)
}

/// Collects the steps of building a session into one error.
pub fn text(e: impl std::fmt::Display) -> String {
    e.to_string()
}

impl Runtime {
    /// A session that computes on the processor with `threads` threads. They
    /// sleep when there is nothing to do instead of spinning, so that the rest
    /// of the computer stays usable.
    ///
    /// The processor is named on purpose: without a device the runtime picks
    /// one itself, and may take an unproven one.
    pub fn on_processor(&self, threads: usize) -> Result<SessionBuilder, String> {
        let devices = self.env.devices();
        self.session(
            devices.filter(|d| d.ep().is_ok_and(|ep| ep == PROCESSOR)),
            threads,
        )
    }

    fn session<'a>(
        &'a self,
        devices: impl IntoIterator<Item = Device<'a>>,
        threads: usize,
    ) -> Result<SessionBuilder, String> {
        Session::builder(&self.env)
            .map_err(text)?
            .with_devices(devices, None)
            .map_err(text)?
            .with_intra_threads(threads)
            .map_err(text)?
            .with_intra_op_spinning(false)
            .map_err(text)
    }
}

/// The add-on computes with WebGPU: through Direct3D 12 on Windows, Vulkan on
/// Linux and Metal on macOS, so one file serves the cards of every maker.
#[cfg(feature = "stems")]
mod gpu {
    use super::{Device, Environment, Path, Runtime, SessionBuilder};
    use ort::memory::DeviceType;

    #[cfg(target_os = "windows")]
    const FILE: &str = "onnxruntime_providers_webgpu.dll";
    #[cfg(target_os = "macos")]
    const FILE: &str = "libonnxruntime_providers_webgpu.dylib";
    #[cfg(not(any(target_os = "windows", target_os = "macos")))]
    const FILE: &str = "libonnxruntime_providers_webgpu.so";

    const WEBGPU: &str = "WebGpuExecutionProvider";

    fn cards(env: &Environment) -> impl Iterator<Item = Device<'_>> {
        env.devices().filter(|device| {
            device.ep().is_ok_and(|ep| ep == WEBGPU)
                && device.hardware_device().ty() == DeviceType::GPU
        })
    }

    /// Loads the add-on beside `runtime`. True when it has found a card. Not
    /// every system has one, or the add-on; that is no error.
    pub(super) fn register(env: &Environment, runtime: &Path) -> bool {
        let path = runtime.with_file_name(FILE);
        if !path.is_file() {
            return false;
        }
        if let Err(e) = env.register_ep_library("webgpu", &path) {
            eprintln!("No computing on the graphics card: {e}");
            return false;
        }
        cards(env).next().is_some()
    }

    impl Runtime {
        /// Whether the system names a graphics card. That it can compute the
        /// models is another matter, see `audio::stems::engine`.
        pub fn has_gpu(&self) -> bool {
            self.has_gpu
        }

        /// The cards, to tell whether they are still the same ones.
        pub fn gpu_name(&self) -> String {
            let names: Vec<_> = cards(&self.env)
                .map(|card| {
                    let card = card.hardware_device();
                    format!("{} {:x}", card.vendor().unwrap_or(""), card.id())
                })
                .collect();
            names.join(", ")
        }

        /// A session that computes on the graphics card. With more than one
        /// in the computer the add-on takes the faster one. What it leaves
        /// to the processor gets `threads` threads.
        pub fn on_graphics_card(&self, threads: usize) -> Result<SessionBuilder, String> {
            let card = cards(&self.env)
                .next()
                .ok_or("There is no graphics card to compute on")?;
            self.session([card], threads)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::load;

    #[test]
    fn a_library_that_is_missing_or_none_is_an_error_not_a_crash() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join(super::FILE);
        assert!(load(&path).err().unwrap().contains("missing"));
        std::fs::write(&path, b"not a library").unwrap();
        assert!(load(&path).err().unwrap().contains("could not be loaded"));
    }
}
