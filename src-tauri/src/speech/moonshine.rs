//! Moonshine, a speech model made for a few spoken words: it computes only as
//! much as was said, where Whisper always computes half a minute.
//!
//! Five small networks run one after the other through ONNX Runtime. The
//! frontend turns sound into features, the encoder and the adapter turn those
//! into a memory of what was heard, and the decoder writes the text from it,
//! one piece of a word at a time. The way they fit together follows the
//! reference implementation of Moonshine AI (MIT).
//!
//! Every model speaks one language.

use ort::session::{Session, SessionInputValue};
use ort::value::{DynValue, TensorRef};
use serde::Deserialize;
use std::borrow::Cow;
use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};

/// Samples the frontend remembers from before.
const FRONTEND_TAIL: usize = 79;
/// Pieces of words per second of sound. More means that the decoder has got
/// stuck repeating itself.
const PIECES_PER_SECOND: f32 = 6.5;
/// The same for Japanese and Chinese, which need more pieces for as much.
const PIECES_PER_SECOND_CJK: f32 = 13.0;
/// How strongly the names of the board are preferred. The authors suggest 2 to
/// 4. More finds more names but also hears them where something else was said.
const HINT_BOOST: f32 = 3.0;
/// More hints cost accuracy with every word that is none of them.
const HINT_COUNT: usize = 200;

fn text<E: std::fmt::Display>(e: E) -> String {
    e.to_string()
}

#[derive(Deserialize)]
struct Config {
    decoder_dim: usize,
    depth: usize,
    nheads: usize,
    head_dim: usize,
    vocab_size: usize,
    bos_id: i64,
    eos_id: i64,
    d_model_frontend: usize,
    c1: usize,
    #[serde(default = "most_pieces")]
    max_seq_len: usize,
}

fn most_pieces() -> usize {
    448
}

pub(super) struct Moonshine {
    frontend: Session,
    /// Parts of the frontend that come in a file of their own and are handed
    /// to it as inputs.
    weights: Vec<(String, DynValue)>,
    encoder: Session,
    adapter: Session,
    cross_kv: Session,
    decoder: Session,
    config: Config,
    pieces: Pieces,
    pieces_per_second: f32,
}

type Inputs<'v> = Vec<(Cow<'static, str>, SessionInputValue<'v>)>;

impl Moonshine {
    /// Builds the model from the contents of its files, in the order of
    /// `moonshine_files::FILES`.
    pub(super) fn load(files: &[Vec<u8>], language: &str, threads: usize) -> Result<Self, String> {
        let [frontend, weights, encoder, adapter, cross_kv, decoder, config, pieces] = files else {
            return Err("The speech model is incomplete".into());
        };
        let session = |bytes: &[u8]| -> Result<Session, String> {
            Session::builder()
                .and_then(|builder| builder.with_intra_threads(threads))
                // Idle threads would otherwise keep their cores busy.
                .and_then(|builder| builder.with_intra_op_spinning(false))
                .and_then(|builder| builder.commit_from_memory(bytes))
                .map_err(|e| format!("The speech model could not be loaded: {e}"))
        };
        let mut weights = session(weights)?;
        let weights = weights
            .run(Inputs::new())
            .map_err(text)?
            .into_iter()
            .map(|(name, value)| (name.to_string(), value))
            .collect();
        Ok(Self {
            frontend: session(frontend)?,
            weights,
            encoder: session(encoder)?,
            adapter: session(adapter)?,
            cross_kv: session(cross_kv)?,
            decoder: session(decoder)?,
            config: serde_json::from_slice(config).map_err(text)?,
            pieces: Pieces::parse(pieces)?,
            pieces_per_second: match language {
                "ja" | "zh" => PIECES_PER_SECOND_CJK,
                _ => PIECES_PER_SECOND,
            },
        })
    }

    /// The text of `pcm` (mono, 16 kHz). `hints` are words likely to be said.
    /// Ends early, with half a text, once `stop` is set.
    pub(super) fn transcribe(
        &mut self,
        pcm: &[f32],
        hints: &[String],
        stop: &AtomicBool,
    ) -> Result<String, String> {
        let memory = self.listen(pcm)?;
        if memory.is_empty() {
            return Ok(String::new());
        }
        let mut hints = Hints::new(
            hints
                .iter()
                .filter(|hint| !hint.trim().is_empty())
                .take(HINT_COUNT)
                .flat_map(|hint| self.pieces.spellings(hint.trim())),
        );
        let most = (pcm.len() as f32 / super::engine::RATE as f32 * self.pieces_per_second).ceil()
            as usize;
        let ids = self.write(&memory, most.min(self.config.max_seq_len), &mut hints, stop)?;
        Ok(self.pieces.text(&ids))
    }

    /// What was heard, `decoder_dim` numbers for every 20 ms.
    fn listen(&mut self, pcm: &[f32]) -> Result<Vec<f32>, String> {
        let config = &self.config;
        let tail = [0f32; FRONTEND_TAIL];
        let conv1 = vec![0f32; config.d_model_frontend * 4];
        let conv2 = vec![0f32; config.c1 * 4];
        let zero = [0i64];
        let mut inputs: Inputs = vec![
            ("audio_chunk".into(), floats([1, pcm.len()], pcm)?),
            ("sample_buffer".into(), floats([1, FRONTEND_TAIL], &tail)?),
            ("sample_len".into(), ints([1], &zero)?),
            (
                "conv1_buffer".into(),
                floats([1, config.d_model_frontend, 4], &conv1)?,
            ),
            ("conv2_buffer".into(), floats([1, config.c1, 4], &conv2)?),
            ("frame_count".into(), ints([1], &zero)?),
        ];
        for (name, value) in &self.weights {
            inputs.push((name.clone().into(), value.into()));
        }
        let features = take(self.frontend.run(inputs).map_err(text)?, "features")?;
        let frames = features.shape()[1] as usize;
        if frames == 0 {
            return Ok(Vec::new());
        }
        // Newer encoders go on from what they were given before. Nothing was.
        let before: Vec<_> = self
            .encoder
            .inputs()
            .iter()
            .filter(|input| input.name() != "features")
            .filter_map(|input| {
                let shape = input.dtype().tensor_shape()?.to_vec();
                let len = shape.iter().product::<i64>().max(0) as usize;
                Some((input.name().to_string(), shape, vec![0f32; len]))
            })
            .collect();
        let mut inputs: Inputs = vec![("features".into(), features.into())];
        for (name, shape, zeros) in &before {
            let zeros = TensorRef::from_array_view((shape.clone(), &zeros[..])).map_err(text)?;
            inputs.push((name.clone().into(), zeros.into()));
        }
        let encoded = take(self.encoder.run(inputs).map_err(text)?, "encoded")?;
        let inputs: Inputs = vec![
            ("encoded".into(), encoded.into()),
            ("pos_offset".into(), ints([1], &zero)?),
        ];
        let memory = take(self.adapter.run(inputs).map_err(text)?, "memory")?;
        let (_, memory) = memory.try_extract_tensor::<f32>().map_err(text)?;
        Ok(memory.to_vec())
    }

    /// The ids of the pieces of the text, most likely one after the other.
    fn write(
        &mut self,
        memory: &[f32],
        most: usize,
        hints: &mut Hints,
        stop: &AtomicBool,
    ) -> Result<Vec<i64>, String> {
        let config = &self.config;
        let shape = [1, memory.len() / config.decoder_dim, config.decoder_dim];
        let inputs: Inputs = vec![("memory".into(), floats(shape, memory)?)];
        let mut cross = self.cross_kv.run(inputs).map_err(text)?;
        let missing = || "The speech model gave no answer".to_string();
        let k_cross = cross.remove("k_cross").ok_or_else(missing)?;
        let v_cross = cross.remove("v_cross").ok_or_else(missing)?;
        drop(cross);

        // What was written so far, as the decoder remembers it: nothing yet.
        let empty = || {
            let shape = [config.depth, 1, config.nheads, 0, config.head_dim];
            // Not from an array: that one refuses to be empty.
            ort::value::Tensor::<f32>::new(&ort::memory::Allocator::default(), shape)
                .map(|tensor| tensor.into_dyn())
                .map_err(text)
        };
        let (mut k_self, mut v_self) = (empty()?, empty()?);
        let mut ids = Vec::new();
        let mut last = [config.bos_id];
        while ids.len() < most && !stop.load(Ordering::Relaxed) {
            let inputs: Inputs = vec![
                ("token".into(), ints([1, 1], &last)?),
                ("k_self".into(), k_self.into()),
                ("v_self".into(), v_self.into()),
                ("out_k_cross".into(), (&k_cross).into()),
                ("out_v_cross".into(), (&v_cross).into()),
            ];
            let mut out = self.decoder.run(inputs).map_err(text)?;
            k_self = out.remove("out_k_self").ok_or_else(missing)?;
            v_self = out.remove("out_v_self").ok_or_else(missing)?;
            let logits = out.remove("logits").ok_or_else(missing)?;
            let (_, logits) = logits.try_extract_tensor::<f32>().map_err(text)?;
            let id = hints.best(logits.get(..config.vocab_size).ok_or_else(missing)?);
            if id == config.eos_id {
                break;
            }
            hints.advance(id);
            ids.push(id);
            last = [id];
        }
        Ok(ids)
    }
}

fn floats<const N: usize>(
    shape: [usize; N],
    data: &[f32],
) -> Result<SessionInputValue<'_>, String> {
    TensorRef::from_array_view((shape, data))
        .map(Into::into)
        .map_err(text)
}

fn ints<const N: usize>(shape: [usize; N], data: &[i64]) -> Result<SessionInputValue<'_>, String> {
    TensorRef::from_array_view((shape, data))
        .map(Into::into)
        .map_err(text)
}

fn take(mut outputs: ort::session::SessionOutputs, name: &str) -> Result<DynValue, String> {
    outputs
        .remove(name)
        .ok_or_else(|| format!("The speech model gave no {name}"))
}

/// The pieces a model writes words with. The place in the list is the id.
struct Pieces {
    bytes: Vec<Vec<u8>>,
    /// Pieces that are joined from others, by their spelling.
    ids: HashMap<Vec<u8>, i64>,
    /// Id of the piece that stands for the byte 0; the other 255 follow.
    first_byte: usize,
}

/// Stands for a space, at the start of a piece that starts a word.
const SPACE: &str = "\u{2581}";

impl Pieces {
    /// One after the other, each with its length in front: one byte below
    /// 128, two from there on.
    fn parse(data: &[u8]) -> Result<Self, String> {
        let broken = || "The speech model's list of words is damaged".to_string();
        let mut bytes = Vec::new();
        let mut rest = data;
        while let Some((&first, after)) = rest.split_first() {
            let mut len = first as usize;
            rest = after;
            if len >= 128 {
                let (&second, after) = rest.split_first().ok_or_else(broken)?;
                len += second as usize * 128 - 128;
                rest = after;
            }
            bytes.push(rest.get(..len).ok_or_else(broken)?.to_vec());
            rest = &rest[len..];
        }
        let first_byte = bytes
            .iter()
            .position(|piece| piece == b"<0x00>" || piece == b"\0")
            .ok_or_else(broken)?;
        let ids = bytes
            .iter()
            .enumerate()
            .skip(first_byte + 256)
            .rev()
            .map(|(id, piece)| (piece.clone(), id as i64))
            .collect();
        Ok(Self {
            bytes,
            ids,
            first_byte,
        })
    }

    fn text(&self, ids: &[i64]) -> String {
        let mut out = Vec::new();
        for &id in ids {
            let id = id as usize;
            if let Some(byte) = id
                .checked_sub(self.first_byte)
                .and_then(|b| u8::try_from(b).ok())
            {
                out.push(byte);
            } else if id > self.first_byte {
                out.extend_from_slice(self.bytes.get(id).map_or(&[], Vec::as_slice));
            }
        }
        String::from_utf8_lossy(&out)
            .replace(SPACE, " ")
            .trim()
            .to_string()
    }

    /// The ways a text can be written: as it is, in small letters and with a
    /// capital first letter, which the model likes to start with; each of
    /// them as the first word and, with the space in front, as a later one.
    fn spellings(&self, text: &str) -> Vec<Vec<i64>> {
        let small = text.to_lowercase();
        let mut rest = small.chars();
        let capital: String = rest
            .next()
            .into_iter()
            .flat_map(char::to_uppercase)
            .chain(rest)
            .collect();
        let mut ways = vec![text.to_string(), small, capital];
        ways.sort();
        ways.dedup();
        ways.iter()
            .map(|way| way.replace(' ', SPACE))
            .flat_map(|way| [self.ids(&way), self.ids(&format!("{SPACE}{way}"))])
            .collect()
    }

    /// Byte-pair encoding: starts from single characters and joins the two
    /// neighbours whose piece was learned first until nothing can be joined.
    fn ids(&self, text: &str) -> Vec<i64> {
        let mut parts: Vec<Vec<u8>> = text.chars().map(|c| c.to_string().into_bytes()).collect();
        while let Some((_, at)) = parts
            .windows(2)
            .enumerate()
            .filter_map(|(at, two)| self.ids.get(&two.concat()).map(|id| (*id, at)))
            .min()
        {
            let next = parts.remove(at + 1);
            parts[at].extend(next);
        }
        let mut ids = Vec::new();
        for part in parts {
            match self.ids.get(&part) {
                Some(id) => ids.push(*id),
                None => ids.extend(part.iter().map(|&b| (self.first_byte + b as usize) as i64)),
            }
        }
        ids
    }
}

/// Prefers the names on the board while the text is written. A tree of the
/// pieces they are made of; whoever has got some way into a name is helped
/// more to finish it.
struct Hints {
    nodes: Vec<Node>,
    /// The places in the tree the text written so far leads to.
    active: Vec<usize>,
}

#[derive(Default)]
struct Node {
    depth: usize,
    next: HashMap<i64, usize>,
}

impl Hints {
    fn new(names: impl Iterator<Item = Vec<i64>>) -> Self {
        let mut nodes = vec![Node::default()];
        for name in names {
            let mut at = 0;
            for id in name {
                at = match nodes[at].next.get(&id) {
                    Some(&next) => next,
                    None => {
                        let next = nodes.len();
                        nodes.push(Node {
                            depth: nodes[at].depth + 1,
                            next: HashMap::new(),
                        });
                        nodes[at].next.insert(id, next);
                        next
                    }
                };
            }
        }
        Self {
            nodes,
            active: vec![0],
        }
    }

    /// The id of the likeliest piece, names preferred.
    fn best(&self, logits: &[f32]) -> i64 {
        let mut best = (0, f32::NEG_INFINITY);
        for (id, &score) in logits.iter().enumerate() {
            if score > best.1 {
                best = (id as i64, score);
            }
        }
        for &at in &self.active {
            let node = &self.nodes[at];
            let bonus = HINT_BOOST * (1.0 + ((node.depth + 1) as f32).ln());
            for &id in node.next.keys() {
                if let Some(score) = logits.get(id as usize) {
                    // The lower id on a tie: the order of a map is random.
                    let score = score + bonus;
                    if score > best.1 || (score == best.1 && id < best.0) {
                        best = (id, score);
                    }
                }
            }
        }
        best.0
    }

    fn advance(&mut self, id: i64) {
        let mut active = vec![0];
        active.extend(
            self.active
                .iter()
                .filter_map(|&at| self.nodes[at].next.get(&id)),
        );
        self.active = active;
    }
}

#[cfg(test)]
mod tests {
    use super::{Hints, Pieces, SPACE};

    /// The control pieces, the 256 bytes and a few words, as they are stored.
    fn pieces() -> Pieces {
        let mut all: Vec<Vec<u8>> = ["<unk>", "<s>", "</s>"].map(Vec::from).into();
        all.extend((0..=255).map(|b| format!("<0x{b:02X}>").into_bytes()));
        for word in [
            "a",
            "b",
            "o",
            "m",
            "ab",
            "oo",
            "oom",
            SPACE,
            "\u{2581}b",
            "\u{2581}boom",
            "B",
        ] {
            all.push(word.into());
        }
        // One long enough to need two bytes for its length.
        all.push(vec![b'x'; 300]);
        let mut data = Vec::new();
        for piece in all {
            if piece.len() < 128 {
                data.push(piece.len() as u8);
            } else {
                data.push((piece.len() % 128 + 128) as u8);
                data.push((piece.len() / 128) as u8);
            }
            data.extend(piece);
        }
        Pieces::parse(&data).unwrap()
    }

    #[test]
    fn text_becomes_pieces_and_text_again() {
        let pieces = pieces();
        for text in ["boom", "ab boom", "Straße", "犬"] {
            assert_eq!(pieces.text(&pieces.ids(&text.replace(' ', SPACE))), text);
        }
        assert_eq!(pieces.ids("\u{2581}boom").len(), 1);
        // A character without a piece is written byte by byte.
        assert_eq!(pieces.ids("犬").len(), 3);
        assert_eq!(pieces.text(&[1, 2]), "");
    }

    #[test]
    fn a_damaged_list_of_pieces_is_an_error() {
        assert!(Pieces::parse(b"\x05ab").is_err());
        assert!(Pieces::parse(b"\x01a").is_err());
        assert!(Pieces::parse(b"\xff").is_err());
    }

    #[test]
    fn a_name_is_tried_in_small_and_with_a_capital() {
        let pieces = pieces();
        let ways = pieces.spellings("BOOM");
        let texts: Vec<String> = ways.iter().map(|ids| pieces.text(ids)).collect();
        for way in ["BOOM", "Boom", "boom"] {
            assert_eq!(texts.iter().filter(|text| *text == way).count(), 2, "{way}");
        }
    }

    #[test]
    fn names_win_when_it_is_close_and_only_then() {
        let mut hints = Hints::new([vec![3, 4], vec![3, 5]].into_iter());
        let logits = |id: usize, lead: f32| {
            let mut all = vec![0.0; 8];
            all[id] = lead;
            all
        };
        assert_eq!(hints.best(&logits(7, 1.0)), 3);
        assert_eq!(hints.best(&logits(7, 20.0)), 7);
        hints.advance(3);
        // Both ways on are open; what was heard decides between them.
        assert_eq!(hints.best(&logits(5, 1.0)), 5);
        // Further into a name the help grows.
        assert_eq!(hints.best(&logits(7, 5.0)), 4);
        hints.advance(7);
        assert_eq!(hints.best(&logits(7, 5.0)), 7);
        assert_eq!(Hints::new(std::iter::empty()).best(&logits(6, 0.1)), 6);
    }
}
