//! Makes the published model take shorter blocks of audio.
//!
//! The ONNX file is exported for blocks of one length, and a run of it takes
//! about 1 GB of memory for every second in the block. The network itself does
//! not care about the length: it only shows up as the number of frames in the
//! shapes of the graph and as the rows of the table with the positions. Both
//! are changed here, in the bytes of the file, before they go into the
//! runtime. A protobuf file is a list of numbered fields, so this needs no
//! schema and no second copy of the model to download.

use std::ops::Range;

use super::MODEL_FRAMES;

// Field numbers from onnx.proto.
const MODEL_GRAPH: u64 = 7;
const GRAPH_INITIALIZER: u64 = 5;
const GRAPH_INPUT: u64 = 11;
const GRAPH_OUTPUT: u64 = 12;
/// Shapes the exporter worked out for the steps in between. They name the old
/// length and the runtime works them out itself, so they are left out.
const GRAPH_VALUE_INFO: u64 = 13;
const TENSOR_DIMS: u64 = 1;
const TENSOR_TYPE: u64 = 2;
const TENSOR_RAW: u64 = 9;
/// ValueInfo.type → Type.tensor_type → Tensor.shape → Shape.dim
const PATH_TO_DIM: [u64; 4] = [2, 1, 2, 1];
const DIM_VALUE: u64 = 1;

const TYPE_FLOAT: u64 = 1;
const TYPE_INT64: u64 = 7;

const WIRE_VARINT: u64 = 0;
const WIRE_BYTES: u64 = 2;

/// The model for blocks of `frames` frames instead of [`MODEL_FRAMES`].
pub fn shorten(model: &[u8], frames: usize) -> Result<Vec<u8>, String> {
    if frames == 0 || frames > MODEL_FRAMES {
        return Err(format!("The model cannot take {frames} frames"));
    }
    rewrite(model, |field, out| match field.number {
        MODEL_GRAPH => put_bytes(out, field.number, &shorten_graph(field.bytes, frames)?),
        _ => keep(out, field),
    })
}

fn shorten_graph(graph: &[u8], frames: usize) -> Result<Vec<u8>, String> {
    rewrite(graph, |field, out| match field.number {
        GRAPH_VALUE_INFO => Ok(()),
        GRAPH_INITIALIZER => put_bytes(out, field.number, &shorten_tensor(field.bytes, frames)?),
        GRAPH_INPUT | GRAPH_OUTPUT => {
            let value = shorten_dims(field.bytes, &PATH_TO_DIM, frames)?;
            put_bytes(out, field.number, &value)
        }
        _ => keep(out, field),
    })
}

/// A constant of the graph: a shape that names the number of frames, or a
/// table with one row per frame, of which the first ones stay.
fn shorten_tensor(tensor: &[u8], frames: usize) -> Result<Vec<u8>, String> {
    let (mut kind, mut first_dim) = (0, None);
    for field in Fields::new(tensor) {
        let field = field?;
        match field.number {
            TENSOR_TYPE => kind = field.varint,
            TENSOR_DIMS if first_dim.is_none() => first_dim = Some(first_varint(&field)?),
            _ => {}
        }
    }
    let per_frame = kind == TYPE_FLOAT && first_dim == Some(MODEL_FRAMES as u64);
    if kind != TYPE_INT64 && !per_frame {
        return Ok(tensor.to_vec());
    }

    let mut dims_seen = 0;
    rewrite(tensor, |field, out| match field.number {
        TENSOR_RAW if per_frame => {
            let row = field.bytes.len() / MODEL_FRAMES;
            put_bytes(out, field.number, &field.bytes[..row * frames])
        }
        TENSOR_RAW => {
            let mut raw = field.bytes.to_vec();
            for number in raw.as_chunks_mut::<8>().0 {
                if i64::from_le_bytes(*number) == MODEL_FRAMES as i64 {
                    *number = (frames as i64).to_le_bytes();
                }
            }
            put_bytes(out, field.number, &raw)
        }
        TENSOR_DIMS if per_frame && dims_seen == 0 => {
            dims_seen += 1;
            if field.wire == WIRE_VARINT {
                put_varint_field(out, field.number, frames as u64);
                return Ok(());
            }
            // The other way to write a list of numbers: all in one field.
            let (_, rest) = varint(field.bytes, 0)?;
            let mut dims = Vec::with_capacity(field.bytes.len());
            put_varint(&mut dims, frames as u64);
            dims.extend_from_slice(&field.bytes[rest..]);
            put_bytes(out, field.number, &dims)
        }
        _ => keep(out, field),
    })
}

/// Follows `path` down to the dimensions of an input or output.
fn shorten_dims(message: &[u8], path: &[u64], frames: usize) -> Result<Vec<u8>, String> {
    rewrite(message, |field, out| match path.split_first() {
        Some((number, rest)) if field.number == *number && field.wire == WIRE_BYTES => {
            put_bytes(out, field.number, &shorten_dims(field.bytes, rest, frames)?)
        }
        None if field.number == DIM_VALUE && field.varint == MODEL_FRAMES as u64 => {
            put_varint_field(out, field.number, frames as u64);
            Ok(())
        }
        _ => keep(out, field),
    })
}

// ── Protobuf ──────────────────────────────────────────────────────────────────

/// One field of a message. `varint` is its value for a number, `bytes` the
/// content for text, data and nested messages, `whole` everything including
/// the field number.
struct Field<'a> {
    number: u64,
    wire: u64,
    varint: u64,
    bytes: &'a [u8],
    whole: &'a [u8],
}

struct Fields<'a> {
    message: &'a [u8],
    at: usize,
}

impl<'a> Fields<'a> {
    fn new(message: &'a [u8]) -> Self {
        Self { message, at: 0 }
    }

    fn read(&mut self) -> Result<Field<'a>, String> {
        let start = self.at;
        let (key, mut at) = varint(self.message, start)?;
        let (number, wire) = (key >> 3, key & 7);
        let mut value = 0;
        let mut content: Range<usize> = at..at;
        match wire {
            WIRE_VARINT => (value, at) = varint(self.message, at)?,
            1 => at += 8,
            WIRE_BYTES => {
                let (len, from) = varint(self.message, at)?;
                let len = usize::try_from(len).map_err(|_| broken())?;
                at = from.checked_add(len).ok_or_else(broken)?;
                content = from..at;
            }
            5 => at += 4,
            _ => return Err(broken()),
        }
        let whole = self.message.get(start..at).ok_or_else(broken)?;
        self.at = at;
        Ok(Field {
            number,
            wire,
            varint: value,
            bytes: &self.message[content],
            whole,
        })
    }
}

impl<'a> Iterator for Fields<'a> {
    type Item = Result<Field<'a>, String>;

    fn next(&mut self) -> Option<Self::Item> {
        if self.at >= self.message.len() {
            return None;
        }
        let field = self.read();
        if field.is_err() {
            self.at = self.message.len();
        }
        Some(field)
    }
}

fn broken() -> String {
    "The model file is damaged".into()
}

/// The message with every field as `change` writes it.
fn rewrite<'a>(
    message: &'a [u8],
    mut change: impl FnMut(&Field<'a>, &mut Vec<u8>) -> Result<(), String>,
) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity(message.len());
    for field in Fields::new(message) {
        change(&field?, &mut out)?;
    }
    Ok(out)
}

fn keep(out: &mut Vec<u8>, field: &Field) -> Result<(), String> {
    out.extend_from_slice(field.whole);
    Ok(())
}

fn first_varint(field: &Field) -> Result<u64, String> {
    if field.wire == WIRE_VARINT {
        return Ok(field.varint);
    }
    Ok(varint(field.bytes, 0)?.0)
}

/// The number at `at` and where the next byte after it is.
fn varint(bytes: &[u8], at: usize) -> Result<(u64, usize), String> {
    let mut value = 0;
    for (i, byte) in bytes.iter().skip(at).take(10).enumerate() {
        value |= u64::from(byte & 0x7f) << (7 * i);
        if byte & 0x80 == 0 {
            return Ok((value, at + i + 1));
        }
    }
    Err(broken())
}

fn put_varint(out: &mut Vec<u8>, mut value: u64) {
    while value >= 0x80 {
        out.push(value as u8 | 0x80);
        value >>= 7;
    }
    out.push(value as u8);
}

fn put_varint_field(out: &mut Vec<u8>, number: u64, value: u64) {
    put_varint(out, number << 3 | WIRE_VARINT);
    put_varint(out, value);
}

fn put_bytes(out: &mut Vec<u8>, number: u64, bytes: &[u8]) -> Result<(), String> {
    put_varint(out, number << 3 | WIRE_BYTES);
    put_varint(out, bytes.len() as u64);
    out.extend_from_slice(bytes);
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn bytes_field(number: u64, content: &[u8]) -> Vec<u8> {
        let mut out = Vec::new();
        put_bytes(&mut out, number, content).unwrap();
        out
    }

    fn varint_field(number: u64, value: u64) -> Vec<u8> {
        let mut out = Vec::new();
        put_varint_field(&mut out, number, value);
        out
    }

    fn only(message: &[u8], number: u64) -> Vec<Vec<u8>> {
        Fields::new(message)
            .map(Result::unwrap)
            .filter(|field| field.number == number)
            .map(|field| field.bytes.to_vec())
            .collect()
    }

    /// A shape constant, as the exporter writes them.
    fn shape(values: &[i64]) -> Vec<u8> {
        let raw: Vec<u8> = values.iter().flat_map(|v| v.to_le_bytes()).collect();
        [
            varint_field(TENSOR_DIMS, values.len() as u64),
            varint_field(TENSOR_TYPE, TYPE_INT64),
            bytes_field(TENSOR_RAW, &raw),
        ]
        .concat()
    }

    fn model_of(graph_fields: &[Vec<u8>]) -> Vec<u8> {
        bytes_field(MODEL_GRAPH, &graph_fields.concat())
    }

    #[test]
    fn shapes_get_the_new_number_of_frames_and_nothing_else_changes() {
        let node = bytes_field(1, b"Reshape");
        let model = model_of(&[
            node.clone(),
            bytes_field(GRAPH_INITIALIZER, &shape(&[62, 801, 8, 64])),
        ]);
        let out = shorten(&model, 201).unwrap();
        let expected = model_of(&[
            node,
            bytes_field(GRAPH_INITIALIZER, &shape(&[62, 201, 8, 64])),
        ]);
        assert_eq!(out, expected);
    }

    #[test]
    fn a_table_with_one_row_per_frame_keeps_its_first_rows() {
        let raw: Vec<u8> = (0..MODEL_FRAMES * 2)
            .flat_map(|i| (i as f32).to_le_bytes())
            .collect();
        for dims in [
            [varint_field(TENSOR_DIMS, 801), varint_field(TENSOR_DIMS, 2)].concat(),
            // 801 and 2, packed.
            bytes_field(TENSOR_DIMS, &[0xa1, 0x06, 0x02]),
        ] {
            let table = [
                dims,
                varint_field(TENSOR_TYPE, TYPE_FLOAT),
                bytes_field(TENSOR_RAW, &raw),
            ]
            .concat();
            let out = shorten_tensor(&table, 301).unwrap();
            let fields = Fields::new(&out).map(Result::unwrap).collect::<Vec<_>>();
            assert_eq!(first_varint(&fields[0]).unwrap(), 301);
            assert_eq!(only(&out, TENSOR_RAW), [raw[..301 * 2 * 4].to_vec()]);
        }
    }

    #[test]
    fn weights_are_left_alone_even_when_their_bytes_look_like_the_length() {
        let raw = 801i64.to_le_bytes();
        let weights = [
            varint_field(TENSOR_DIMS, 2),
            varint_field(TENSOR_TYPE, TYPE_FLOAT),
            bytes_field(TENSOR_RAW, &raw),
        ]
        .concat();
        assert_eq!(shorten_tensor(&weights, 201).unwrap(), weights);
    }

    #[test]
    fn inputs_and_outputs_name_the_new_length_and_shapes_in_between_are_gone() {
        let value = |frames: u64| {
            let dims = [1, frames, 4100]
                .map(|dim| bytes_field(1, &varint_field(DIM_VALUE, dim)))
                .concat();
            let tensor = [varint_field(1, TYPE_FLOAT), bytes_field(2, &dims)].concat();
            [
                bytes_field(1, b"input"),
                bytes_field(2, &bytes_field(1, &tensor)),
            ]
            .concat()
        };
        let model = model_of(&[
            bytes_field(GRAPH_INPUT, &value(801)),
            bytes_field(GRAPH_VALUE_INFO, &value(801)),
            bytes_field(GRAPH_OUTPUT, &value(801)),
        ]);
        let expected = model_of(&[
            bytes_field(GRAPH_INPUT, &value(401)),
            bytes_field(GRAPH_OUTPUT, &value(401)),
        ]);
        assert_eq!(shorten(&model, 401).unwrap(), expected);
    }

    #[test]
    fn a_file_that_is_cut_off_is_an_error() {
        let model = model_of(&[bytes_field(GRAPH_INITIALIZER, &shape(&[1, 801, 8]))]);
        for end in 1..model.len() {
            assert!(shorten(&model[..end], 201).is_err(), "cut at {end}");
        }
        assert!(shorten(&model, 0).is_err());
        assert!(shorten(&model, MODEL_FRAMES + 1).is_err());
    }
}
