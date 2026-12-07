# Security

## Reporting a vulnerability

Please report security problems privately, not in a public issue.

Use **Security → Report a vulnerability** on the
[GitHub repository](https://github.com/marcus-universe/SoundNinja/security/advisories/new).
Include the Sound Ninja version, your operating system, and the steps that
reproduce the problem. You should get a first answer within a week.

Fixes ship in the next release. Only the latest release is supported; there are
no backports to older versions.

## What counts

Sound Ninja is a desktop app. The parts that take input from outside the
machine it runs on are the interesting ones:

- **Project and soundboard files** (`.sninja`, soundboard `.zip`): opening a
  file from someone else must never write outside the chosen folders or run
  code.
- **Web remote and Companion server**: both are off by default and listen on
  the local network once enabled. The web remote always requires a random
  token. The Companion server takes an optional token; without one, any device
  on the same network can trigger sounds.
- **Updates**: the app checks GitHub for a newer release. It installs one by
  itself only when the release ships updater packages, which are verified
  against the public key in `src-tauri/tauri.conf.json`. Current releases do
  not ship them, so updating means downloading the installer from the release
  page. Linux release files are GPG-signed and carry a GitHub build-provenance
  attestation.
- **Model download** for stem separation (optional feature): fetched over
  HTTPS from one fixed address.

## Dependencies

Both dependency trees are checked on every lockfile change and once a week
(`.github/workflows/audit.yml`):

| Tree | Check | Policy |
|---|---|---|
| npm (`package-lock.json`) | `npm audit --audit-level=high` | no known high or critical advisory |
| Rust (`src-tauri/Cargo.lock`) | `cargo deny check` | no RustSec advisory, no yanked release, only GPL-3.0 compatible licences, only crates.io sources plus the one pinned git dependency below (`src-tauri/deny.toml`) |

Dependabot opens weekly update pull requests for npm, cargo and GitHub Actions.
Actions are pinned to commit hashes.

Run the same checks locally:

```bash
npm audit
cd src-tauri && cargo deny --all-features check
```

### Accepted notices

These are "unmaintained" notices, not vulnerabilities. None has a fixed release
to move to; each goes away when the crate that pulls it in moves on.

| Advisory | Crate | Why it is accepted |
|---|---|---|
| RUSTSEC-2026-0370 | `zvariant` | Pulled in by `zbus`, which `tauri-plugin-opener` uses on Linux to talk to the desktop portal. Not built on Windows or macOS. |
| RUSTSEC-2026-0371 | `zbus_names` | Same path as `zvariant`. |
| RUSTSEC-2026-0372 | `zvariant_derive` | Same path as `zvariant`. |
| RUSTSEC-2026-0543 | `chrono` | Listed in `Cargo.lock` only as an optional dependency of `serde_with`. That option is off, so the crate is never compiled into Sound Ninja. `cargo audit` reports it; `cargo deny` does not. |

### Versions held back on purpose

| Crate | Held at | Reason |
|---|---|---|
| `rodio` | git commit `c5f1e94` | Audio playback. The crates.io release 0.23.0 is 0.22.2 with a newer `cpal` and nothing else; the pinned commit is the development line with the reworked mixer and the long-playback fixes the app was built on. Moves to crates.io with the next full release. |
| `ort` | `2.0.0-rc.11` (exact) | ONNX Runtime bindings for stem separation. There is no stable 2.0 yet, and later release candidates changed how the runtime library is found. Moves forward together with a real stem-separation run on every platform. |
| `rubato` | `0.16` | Resampler. Version 1.0 and later replaced the buffer API and the delay accounting; the port touches all playback at a non-native sample rate and needs a listening test of its own. |

None of the held versions has a known advisory.
