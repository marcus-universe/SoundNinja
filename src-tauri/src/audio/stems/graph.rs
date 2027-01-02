//! Changes the published models before they go into the runtime, in the bytes
//! of the file. A protobuf file is a list of numbered fields, so this needs no
//! schema, and no second copy of a model to download.
//!
//! [`shorten`] makes BS-RoFormer take shorter blocks of audio. The ONNX file
//! is exported for blocks of one length, and a run of it takes about 1 GB of
//! memory and the same time for every second in the block, however much of
//! that is audio. The network itself does not care about the length: it only
//! shows up as the number of frames in the shapes of the graph and as the rows
//! of the table with the positions.
//!
//! [`for_graphics_card`] writes what the add-on for the graphics card cannot
//! compute, or computes wrong, in another way that comes to the same.

use std::collections::{HashMap, HashSet};
use std::ops::Range;

use super::roformer::MODEL_FRAMES;

// Field numbers from onnx.proto.
const MODEL_GRAPH: u64 = 7;
const GRAPH_NODE: u64 = 1;
const GRAPH_INITIALIZER: u64 = 5;
const GRAPH_INPUT: u64 = 11;
const GRAPH_OUTPUT: u64 = 12;
/// Shapes the exporter worked out for the steps in between. They name the old
/// length and the runtime works them out itself, so they are left out.
const GRAPH_VALUE_INFO: u64 = 13;
const NODE_INPUT: u64 = 1;
const NODE_OUTPUT: u64 = 2;
const NODE_OP: u64 = 4;
const NODE_ATTRIBUTE: u64 = 5;
const ATTRIBUTE_NAME: u64 = 1;
const ATTRIBUTE_INT: u64 = 3;
const ATTRIBUTE_TYPE: u64 = 20;
const TENSOR_DIMS: u64 = 1;
const TENSOR_TYPE: u64 = 2;
const TENSOR_NAME: u64 = 8;
const TENSOR_RAW: u64 = 9;
/// ValueInfo.type → Type.tensor_type → Tensor.shape → Shape.dim
const PATH_TO_DIM: [u64; 4] = [2, 1, 2, 1];
const DIM_VALUE: u64 = 1;

/// The type of an attribute that is a whole number.
const ATTRIBUTE_TYPE_INT: u64 = 2;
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

// ── For the graphics card ─────────────────────────────────────────────────────

/// Most outputs one step may have on a graphics card. WebGPU hands at most 16
/// pieces of memory to a step everywhere, and the input is one of them.
const MOST_OUTPUTS: usize = 8;
/// A Softmax is taken apart by attention heads, of which both models have
/// eight, along this axis.
const HEADS: usize = 8;
const HEADS_AXIS: i64 = 1;

/// One step of the graph. Steps are tied together by the names of what goes
/// in and what comes out.
struct Node<'a> {
    op: &'a str,
    inputs: Vec<&'a str>,
    outputs: Vec<&'a str>,
    axis: Option<i64>,
    /// The step as it is in the file.
    bytes: &'a [u8],
}

fn name(bytes: &[u8]) -> Result<&str, String> {
    std::str::from_utf8(bytes).map_err(|_| broken())
}

impl<'a> Node<'a> {
    fn parse(bytes: &'a [u8]) -> Result<Self, String> {
        let mut node = Self {
            op: "",
            inputs: Vec::new(),
            outputs: Vec::new(),
            axis: None,
            bytes,
        };
        for field in Fields::new(bytes) {
            let field = field?;
            match field.number {
                NODE_INPUT => node.inputs.push(name(field.bytes)?),
                NODE_OUTPUT => node.outputs.push(name(field.bytes)?),
                NODE_OP => node.op = name(field.bytes)?,
                NODE_ATTRIBUTE => {
                    let (mut is_axis, mut value) = (false, 0);
                    for part in Fields::new(field.bytes) {
                        let part = part?;
                        match part.number {
                            ATTRIBUTE_NAME => is_axis = part.bytes == b"axis",
                            ATTRIBUTE_INT => value = part.varint as i64,
                            _ => {}
                        }
                    }
                    if is_axis {
                        node.axis = Some(value);
                    }
                }
                _ => {}
            }
        }
        Ok(node)
    }
}

/// The steps and constants that are written in place of others.
#[derive(Default)]
struct Written {
    graph: Vec<u8>,
}

impl Written {
    fn node(
        &mut self,
        op: &str,
        inputs: &[&str],
        outputs: &[&str],
        axis: Option<i64>,
    ) -> Result<(), String> {
        let mut node = Vec::new();
        for input in inputs {
            put_bytes(&mut node, NODE_INPUT, input.as_bytes())?;
        }
        for output in outputs {
            put_bytes(&mut node, NODE_OUTPUT, output.as_bytes())?;
        }
        put_bytes(&mut node, NODE_OP, op.as_bytes())?;
        if let Some(axis) = axis {
            let mut attribute = Vec::new();
            put_bytes(&mut attribute, ATTRIBUTE_NAME, b"axis")?;
            put_varint_field(&mut attribute, ATTRIBUTE_INT, axis as u64);
            put_varint_field(&mut attribute, ATTRIBUTE_TYPE, ATTRIBUTE_TYPE_INT);
            put_bytes(&mut node, NODE_ATTRIBUTE, &attribute)?;
        }
        put_bytes(&mut self.graph, GRAPH_NODE, &node)
    }

    /// A constant list of whole numbers.
    fn numbers(&mut self, name: &str, values: &[i64]) -> Result<(), String> {
        let raw: Vec<u8> = values.iter().flat_map(|v| v.to_le_bytes()).collect();
        let mut tensor = Vec::new();
        put_varint_field(&mut tensor, TENSOR_DIMS, values.len() as u64);
        put_varint_field(&mut tensor, TENSOR_TYPE, TYPE_INT64);
        put_bytes(&mut tensor, TENSOR_NAME, name.as_bytes())?;
        put_bytes(&mut tensor, TENSOR_RAW, &raw)?;
        put_bytes(&mut self.graph, GRAPH_INITIALIZER, &tensor)
    }
}

/// The model in a form the graphics card computes, and computes right:
///
/// - Multiplications with 8 bit numbers become ones with `f32`. The weights
///   stay as small as they are in the file; the runtime unpacks them when it
///   loads the model.
/// - A step with more outputs than a card takes becomes two rows of steps.
/// - Softmax is done in parts. The add-on gives back wrong numbers, without an
///   error, when the result is larger than 128 MB.
pub fn for_graphics_card(model: &[u8]) -> Result<Vec<u8>, String> {
    rewrite(model, |field, out| match field.number {
        MODEL_GRAPH => put_bytes(out, field.number, &graph_for_card(field.bytes)?),
        _ => keep(out, field),
    })
}

fn graph_for_card(graph: &[u8]) -> Result<Vec<u8>, String> {
    let mut nodes = Vec::new();
    let mut constants = HashMap::new();
    for field in Fields::new(graph) {
        let field = field?;
        match field.number {
            GRAPH_NODE => nodes.push(Node::parse(field.bytes)?),
            GRAPH_INITIALIZER => {
                for part in Fields::new(field.bytes) {
                    let part = part?;
                    if part.number == TENSOR_NAME {
                        constants.insert(name(part.bytes)?, field.bytes);
                    }
                }
            }
            _ => {}
        }
    }
    let (products, gone) = products(&nodes)?;

    let mut out = Written::default();
    let mut unpacked = HashSet::new();
    for (index, node) in nodes.iter().enumerate() {
        if let Some(product) = products.get(&index) {
            let weights = format!("{}_unpacked", product.weights[0]);
            if unpacked.insert(product.weights[0]) {
                out.node("DequantizeLinear", &product.weights, &[&weights], None)?;
            }
            out.node("MatMul", &[product.input, &weights], &node.outputs, None)?;
        } else if gone.contains(&index) {
            // Part of a multiplication that is written already.
        } else if node.op == "Split" && node.outputs.len() > MOST_OUTPUTS {
            let sizes = node.inputs.get(1).and_then(|sizes| constants.get(sizes));
            split_in_two_rows(node, &numbers_of(sizes.ok_or_else(unknown)?)?, &mut out)?;
        } else if node.op == "Softmax" {
            softmax_in_parts(node, &mut out)?;
        } else {
            put_bytes(&mut out.graph, GRAPH_NODE, node.bytes)?;
        }
    }
    let rest = rewrite(graph, |field, out| match field.number {
        GRAPH_NODE => Ok(()),
        _ => keep(out, field),
    })?;
    out.graph.extend(rest);
    Ok(out.graph)
}

fn unknown() -> String {
    "The model is not built as expected".into()
}

/// A multiplication of `input` with weights: their name, scale and zero point.
struct Product<'a> {
    input: &'a str,
    weights: [&'a str; 3],
}

/// Finds the multiplications with 8 bit numbers. Each consists of five steps:
///
/// ```text
/// bits, scale, zero = DynamicQuantizeLinear(input)
/// sum               = Cast(MatMulInteger(bits, weights, zero, weights_zero))
/// result            = Mul(sum, Mul(scale, weights_scale))
/// ```
///
/// Gives back what each comes to, by the place of its last step, and the
/// places of the others.
#[allow(clippy::type_complexity)]
fn products<'a>(
    nodes: &[Node<'a>],
) -> Result<(HashMap<usize, Product<'a>>, HashSet<usize>), String> {
    let mut made_by = HashMap::new();
    let mut used_by: HashMap<&str, Vec<usize>> = HashMap::new();
    for (index, node) in nodes.iter().enumerate() {
        made_by.extend(node.outputs.iter().map(|output| (*output, index)));
        for input in &node.inputs {
            used_by.entry(*input).or_default().push(index);
        }
    }
    let maker = |name: &str, op: &str| {
        let index = *made_by.get(name).ok_or_else(unknown)?;
        (nodes[index].op == op).then_some(index).ok_or_else(unknown)
    };
    let only_user = |name: &str, op: &str| match used_by.get(name).map(Vec::as_slice) {
        Some(&[index]) if nodes[index].op == op => Ok(index),
        _ => Err(unknown()),
    };
    let other = |node: &Node<'a>, than: &str| match node.inputs[..] {
        [a, b] if a == than => Ok(b),
        [a, b] if b == than => Ok(a),
        _ => Err(unknown()),
    };

    let (mut products, mut gone) = (HashMap::new(), HashSet::new());
    for (index, node) in nodes.iter().enumerate() {
        if node.op != "MatMulInteger" {
            continue;
        }
        let [bits, weights, _, weights_zero] = node.inputs[..] else {
            return Err(unknown());
        };
        let quantize = maker(bits, "DynamicQuantizeLinear")?;
        let [input] = nodes[quantize].inputs[..] else {
            return Err(unknown());
        };
        let scale = nodes[quantize].outputs.get(1).ok_or_else(unknown)?;
        let cast = only_user(node.outputs[0], "Cast")?;
        let sum = nodes[cast].outputs[0];
        let result = only_user(sum, "Mul")?;
        let scales = maker(other(&nodes[result], sum)?, "Mul")?;
        let weights_scale = other(&nodes[scales], scale)?;
        gone.extend([quantize, index, cast, scales]);
        let weights = [weights, weights_scale, weights_zero];
        products.insert(result, Product { input, weights });
    }
    Ok((products, gone))
}

/// The whole numbers of a constant.
fn numbers_of(tensor: &[u8]) -> Result<Vec<i64>, String> {
    for field in Fields::new(tensor) {
        let field = field?;
        if field.number == TENSOR_RAW {
            let numbers = field.bytes.as_chunks::<8>().0;
            return Ok(numbers.iter().map(|n| i64::from_le_bytes(*n)).collect());
        }
    }
    Err(unknown())
}

fn as_strs(names: &[String]) -> Vec<&str> {
    names.iter().map(String::as_str).collect()
}

/// First into groups, then each group into its parts.
fn split_in_two_rows(node: &Node, sizes: &[i64], out: &mut Written) -> Result<(), String> {
    if sizes.len() != node.outputs.len() {
        return Err(unknown());
    }
    let base = node.outputs[0];
    let groups: Vec<String> = (0..sizes.len().div_ceil(MOST_OUTPUTS))
        .map(|group| format!("{base}_group{group}"))
        .collect();
    let names = as_strs(&groups);
    let parts = || sizes.chunks(MOST_OUTPUTS);
    let all = format!("{base}_groups");
    out.numbers(&all, &parts().map(|s| s.iter().sum()).collect::<Vec<_>>())?;
    out.node("Split", &[node.inputs[0], &all], &names, node.axis)?;
    let outputs = node.outputs.chunks(MOST_OUTPUTS);
    for ((group, sizes), outputs) in names.iter().zip(parts()).zip(outputs) {
        let name = format!("{group}_sizes");
        out.numbers(&name, sizes)?;
        out.node("Split", &[group, &name], outputs, node.axis)?;
    }
    Ok(())
}

fn softmax_in_parts(node: &Node, out: &mut Written) -> Result<(), String> {
    let (input, output) = (node.inputs[0], node.outputs[0]);
    let sizes = format!("{output}_parts");
    out.numbers(&sizes, &[1; HEADS])?;
    let named = |what: &str| -> Vec<String> {
        (0..HEADS)
            .map(|part| format!("{output}_{what}{part}"))
            .collect()
    };
    let (before, after) = (named("in"), named("out"));
    out.node(
        "Split",
        &[input, &sizes],
        &as_strs(&before),
        Some(HEADS_AXIS),
    )?;
    for (before, after) in before.iter().zip(&after) {
        out.node("Softmax", &[before], &[after], node.axis)?;
    }
    out.node("Concat", &as_strs(&after), &[output], Some(HEADS_AXIS))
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

    fn node(op: &str, inputs: &[&str], outputs: &[&str], axis: Option<i64>) -> Vec<u8> {
        let mut out = Written::default();
        out.node(op, inputs, outputs, axis).unwrap();
        out.graph
    }

    fn constant(name: &str, values: &[i64]) -> Vec<u8> {
        let mut out = Written::default();
        out.numbers(name, values).unwrap();
        out.graph
    }

    /// The steps of a model, one line each.
    fn steps(model: &[u8]) -> Vec<String> {
        let graph = &only(model, MODEL_GRAPH)[0];
        only(graph, GRAPH_NODE)
            .iter()
            .map(|bytes| {
                let node = Node::parse(bytes).unwrap();
                let axis = node.axis.map_or(String::new(), |axis| format!(" @{axis}"));
                let (inputs, outputs) = (node.inputs.join(","), node.outputs.join(","));
                format!("{outputs} = {}({inputs}){axis}", node.op)
            })
            .collect()
    }

    #[test]
    fn multiplications_with_small_numbers_become_usual_ones() {
        let mut graph = vec![node(
            "DynamicQuantizeLinear",
            &["x"],
            &["xq", "xs", "xz"],
            None,
        )];
        // One input goes into two of them, and two share their weights.
        for (n, weights) in [("a", "w"), ("b", "w"), ("c", "v")] {
            let named = |what: &str| format!("{n}{what}");
            let weight = |what: &str| format!("{weights}{what}");
            graph.extend([
                node(
                    "MatMulInteger",
                    &["xq", weights, "xz", &weight("z")],
                    &[&named("i")],
                    None,
                ),
                node("Mul", &["xs", &weight("s")], &[&named("s")], None),
                node("Cast", &[&named("i")], &[&named("f")], None),
                node("Mul", &[&named("f"), &named("s")], &[n], None),
            ]);
        }
        graph.push(node("Add", &["a", "b"], &["sum"], None));
        let out = for_graphics_card(&model_of(&graph)).unwrap();
        assert_eq!(
            steps(&out),
            [
                "w_unpacked = DequantizeLinear(w,ws,wz)",
                "a = MatMul(x,w_unpacked)",
                "b = MatMul(x,w_unpacked)",
                "v_unpacked = DequantizeLinear(v,vs,vz)",
                "c = MatMul(x,v_unpacked)",
                "sum = Add(a,b)",
            ]
        );
        // Without its last step it is something this does not know.
        graph.remove(4);
        assert!(for_graphics_card(&model_of(&graph)).is_err());
    }

    #[test]
    fn a_step_with_too_many_outputs_becomes_two_rows() {
        let outputs: Vec<String> = (0..10).map(|i| format!("o{i}")).collect();
        let model = model_of(&[
            node("Split", &["x", "sizes"], &as_strs(&outputs), Some(2)),
            node("Split", &["y", "two"], &["p", "q"], Some(1)),
            constant("sizes", &[8, 8, 8, 8, 8, 8, 8, 8, 24, 48]),
        ]);
        let out = for_graphics_card(&model).unwrap();
        assert_eq!(
            steps(&out),
            [
                "o0_group0,o0_group1 = Split(x,o0_groups) @2",
                "o0,o1,o2,o3,o4,o5,o6,o7 = Split(o0_group0,o0_group0_sizes) @2",
                "o8,o9 = Split(o0_group1,o0_group1_sizes) @2",
                "p,q = Split(y,two) @1",
            ]
        );
        let sizes: Vec<_> = only(&only(&out, MODEL_GRAPH)[0], GRAPH_INITIALIZER)
            .iter()
            .map(|tensor| numbers_of(tensor).unwrap())
            .collect();
        assert_eq!(sizes[0], [64, 72]);
        assert_eq!(sizes[2], [24, 48]);
    }

    #[test]
    fn softmax_is_done_in_parts() {
        let model = model_of(&[node("Softmax", &["x"], &["y"], Some(-1))]);
        let out = for_graphics_card(&model).unwrap();
        let steps = steps(&out);
        assert_eq!(steps.len(), 10);
        assert!(steps[0].ends_with("y_in6,y_in7 = Split(x,y_parts) @1"));
        assert_eq!(steps[1], "y_out0 = Softmax(y_in0) @-1");
        assert!(steps[9].starts_with("y = Concat(y_out0,y_out1"));
        assert!(steps[9].ends_with(") @1"));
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
