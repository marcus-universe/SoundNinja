# Stem separation models

SoundNinja’s Record Editor can keep the **vocals** or the **music** (the recording minus the vocals) with an AI model. There are two to choose from, in the **Stems** menu of the Record Editor and in **Settings → Performance & storage → Stem separation**.

Neither is **bundled** with the app. Both are third-party ONNX files, downloaded from Hugging Face when the user asks for them: in the settings, from the Record Editor or by the Windows installer.

## The models

| | BS-RoFormer | Demucs v4 |
| --- | --- | --- |
| **Id** | `bs-roformer` | `demucs` |
| **Good for** | Best quality | Speed, weak computers |
| **Size** | 166 MB (uint8) | 169 MB (weights as float16, computes as float32) |
| **Memory at its peak** | 2.5 to 8.8 GB, see below | 2.8 GB |
| **Network** | Band-Split RoPE Transformer, [lucidrains/BS-RoFormer](https://github.com/lucidrains/BS-RoFormer) | Hybrid Transformer Demucs, [adefossez/demucs](https://github.com/adefossez/demucs) |
| **Weights** | viperx `ep_317_sdr_12.9755` | `htdemucs_ft`, the one of its four networks that was tuned for vocals |
| **ONNX export** | [xycld/BS-RoFormer-ONNX](https://huggingface.co/xycld/BS-RoFormer-ONNX) | [HRSadeghi/demucs-onnx](https://huggingface.co/HRSadeghi/demucs-onnx) |
| **License of the weights** | MIT, says its page | **Non-commercial** (CC BY-NC 4.0), says its page; the code is MIT |

Both give vocals only. The music is the recording minus the vocals, sample by sample.

Revision, size and checksum of both files stand in `src-tauri/src/audio/stems/models.rs`. Nothing but a file with that checksum is loaded.

## Speed

Seconds for one separation with everything around it (loading the model, resampling), and how close the vocals come to the original ones. Measured in January 2027 on a Ryzen 7 PRO 6850H with 7 threads, without a graphics card, on a mix of free speech and music:

| Recording | BS-RoFormer before 0.9.0 | BS-RoFormer | Demucs v4 |
| --- | --- | --- | --- |
| 2 s | 52 s, 8.1 dB | 8.7 s, 9.8 dB | 2.8 s, 8.6 dB |
| 5 s | 52 s | 18.5 s, 10.2 dB | 2.8 s, 8.5 dB |
| 12 s | 104 s | 44.9 s, 9.6 dB | 4.6 s, 8.7 dB |

What made the difference for BS-RoFormer:

- A block is as long as the recording needs. The model was exported for blocks of 8 seconds, and a clip of 2 seconds used to be filled up with silence.
- One thread for each core of the processor but one. Two threads on one core take longer than one.
- Blocks overlap by one second and not by half of their length.

## The engine

`src-tauri/src/audio/stems/`, compiled in with the Cargo feature `stems` (all releases but Linux ARMv7):

- `engine.rs` runs a model block by block, on the processor or on the graphics card, reports progress and can be stopped in the middle of a block.
- `roformer.rs` and `demucs.rs` hold what is special about each model, `stft.rs` the spectrum both need, `layout.rs` how blocks are laid over a recording.
- `graph.rs` changes the BS-RoFormer file in memory after its checksum was verified: the length of a block, which the file holds in fixed shapes, and the steps a graphics card cannot compute. The file on the disk stays as it is.
- `notes.rs` keeps `notes.json` beside each model: how fast processor and graphics card are, and what is known about the card.

### Memory

How much BS-RoFormer takes depends on the length of a block, not on the recording:

| Block | Memory at its peak |
| --- | --- |
| 8 s (801 frames, what the model was made for) | 8.5 GB |
| 4 s (401 frames) | 4.2 GB |
| 2 s (201 frames) | 2.3 GB |

`longest_block` takes the longest one that leaves half of the free memory to everything else, or else the shortest one. When there is not even enough for that, `split_session` fails with `STEMS_LOW_MEMORY` before it loads the model and the Record Editor asks what to do, because the system may end an app that takes more than there is. The model leaves memory when a separation is over.

### Graphics card

ONNX Runtime computes on the card through its WebGPU add-on: Direct3D 12 on Windows, Vulkan on Linux, Metal on Macs with Apple Silicon. One file serves the cards of every maker. There is none for Macs with an Intel processor.

No list tells which cards compute a model right, so a card has to prove itself once for each model. During the first separation the processor and the card both compute the first block. The card is used only when both come to the same. A card that is too slow, gives back wrong numbers, fails or ends the app is noted as such and left alone, until there is another card or another version of the app, or the user presses **Try again** in the settings. When a card fails in the middle of a separation, the processor goes on with the block it was at.

| Setting "Compute on" | What it does |
| --- | --- |
| Automatic | The faster one, by what was measured |
| Graphics card | The card whenever it computes right, even if it is slower |
| Processor | Never the card |

**Processor threads** sets how many threads compute on the processor.

## Building

```bash
npm run tauri:serve:stems
# or
npm run tauri:build:stems
```

Both fetch ONNX Runtime and the add-on, see [development.md](./development.md#onnx-runtime). The engine loads them while the app runs, so the app links without them.

## How users get a model

### Windows installer

The page "Add AI models?" lists both models and the ones for voice search, each with its size, license and Hugging Face page. Nothing is ticked.

What is ticked is downloaded right after the app is installed, with a progress bar and a button to skip. The installer runs `soundninja --install-models` for it, so the files are the pinned ones the app itself downloads (see [development.md](./development.md#windows-installer)).

When a stem model was ticked but the download failed or was skipped, the installer writes  
`HKCU\Software\com.soundninja.dev\WantStemsModel = 1`  
and the Record Editor offers the download again when it is opened. Silent installs (`/S`, `/P`) and updates download nothing and leave that value alone.

### First use on Linux and macOS

The Record Editor asks once, when it is opened for the first time, whether to download a model, and which. The marker `stems-asked` in the folder of the models keeps it from asking again. The install scripts for Linux offer both models, too.

### Settings and Record Editor

**Settings → Performance & storage → Stem separation** downloads, removes and chooses models. In the Record Editor, **Stems** has the same choice; picking a model that is not there offers the download.

### Where they are kept

| OS | Path |
| --- | --- |
| Windows | `%APPDATA%\com.soundninja.dev\models\` (or portable app data) |
| macOS | `~/Library/Application Support/com.soundninja.dev/models/` |
| Linux | `~/.local/share/com.soundninja.dev/models/` |

BS-RoFormer lies in `bs_roformer/`, Demucs in `demucs/`. Removing a model in the settings deletes its file.

### When the Stems button shows

| Platform | No model | A model is there |
| --- | --- | --- |
| Windows, Linux | Hidden | Shown |
| macOS | Shown, offers the download | Shown |

## Troubleshooting

| Problem | What to do |
| --- | --- |
| "Stem engine not compiled" | Build with `npm run tauri:serve:stems`. |
| No Stems button on Windows or Linux | Download a model in the settings, or run the installer again and tick one. |
| The download fails | Check network, disk space and firewall, then try again in the settings. |
| "ONNX Runtime is missing" | Run `node scripts/onnxruntime.mjs` and build again with the `:stems` scripts. |
| The separation is slow | Choose Demucs, or look in the settings whether the graphics card is used. |
| The card computes wrong results | Update its driver, then press **Try again** in the settings. |

## License and attribution

- App code: see the SoundNinja repository license.
- BS-RoFormer: architecture by [lucidrains](https://github.com/lucidrains/BS-RoFormer) (MIT), training and tooling by [ZFTurbo](https://github.com/ZFTurbo/Music-Source-Separation-Training) (MIT), weights by viperx.
- Demucs: code by Meta and [Alexandre Défossez](https://github.com/adefossez/demucs) (MIT). The page of the ONNX export says the weights may not be used commercially.
- Check the terms of the weights before any commercial use.
- SoundNinja does **not** host or redistribute the weights.
