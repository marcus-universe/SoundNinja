//! JSON pointer set/delete used to fold incremental board patches into the
//! cached snapshot new browsers receive on connect.

use serde_json::{Map, Value};

fn decode_token(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut chars = raw.chars().peekable();
    while let Some(c) = chars.next() {
        if c == '~' {
            match chars.next() {
                Some('0') => out.push('~'),
                Some('1') => out.push('/'),
                Some(other) => {
                    out.push('~');
                    out.push(other);
                }
                None => out.push('~'),
            }
        } else {
            out.push(c);
        }
    }
    out
}

fn tokens(path: &str) -> Vec<String> {
    let trimmed = path.trim();
    if trimmed.is_empty() || trimmed == "/" {
        return Vec::new();
    }
    trimmed
        .trim_start_matches('/')
        .split('/')
        .map(decode_token)
        .collect()
}

fn key_index(key: &str) -> Option<usize> {
    if key.is_empty() || (key.len() > 1 && key.starts_with('0')) {
        return None;
    }
    key.parse::<usize>().ok()
}

/// The position `key` names in `cur` when it is to be read as an array index.
///
/// What is there decides: a key of an object stays a key even when it reads
/// as a number (tab orders are kept per tab name, and a tab can be called
/// "5"). Only where there is no object does a number mean an index. What a
/// path creates on its way is an object, so below it keys are keys.
fn slot_index(cur: &Value, key: &str) -> Option<usize> {
    if cur.is_object() {
        return None;
    }
    key_index(key)
}

/// Set `path` (JSON pointer) on `root`, creating objects along the way.
pub fn set_pointer(root: &mut Value, path: &str, value: Value) -> bool {
    let parts = tokens(path);
    if parts.is_empty() {
        *root = value;
        return true;
    }
    let mut cur = root;
    for (i, part) in parts.iter().enumerate() {
        let last = i + 1 == parts.len();
        if last {
            return write_slot(cur, part, value);
        }
        cur = descend_mut(cur, part);
    }
    false
}

fn write_slot(cur: &mut Value, key: &str, value: Value) -> bool {
    if let Some(idx) = slot_index(cur, key) {
        if !cur.is_array() {
            *cur = Value::Array(Vec::new());
        }
        let arr = cur.as_array_mut().expect("array");
        if idx > arr.len() {
            return false;
        }
        if idx == arr.len() {
            arr.push(value);
        } else {
            arr[idx] = value;
        }
        return true;
    }
    if !cur.is_object() {
        *cur = Value::Object(Map::new());
    }
    cur.as_object_mut()
        .expect("object")
        .insert(key.to_string(), value);
    true
}

fn descend_mut<'a>(cur: &'a mut Value, key: &str) -> &'a mut Value {
    if let Some(idx) = slot_index(cur, key) {
        if !cur.is_array() {
            *cur = Value::Array(Vec::new());
        }
        let arr = cur.as_array_mut().expect("array");
        while arr.len() <= idx {
            arr.push(Value::Object(Map::new()));
        }
        return &mut arr[idx];
    }
    if !cur.is_object() {
        *cur = Value::Object(Map::new());
    }
    let obj = cur.as_object_mut().expect("object");
    if !obj.contains_key(key) {
        obj.insert(key.to_string(), Value::Object(Map::new()));
    }
    obj.get_mut(key).expect("just inserted")
}

/// Remove what `path` (JSON pointer) names. An array element is taken out and
/// the ones after it move up. Returns `false`, changing nothing, when the path
/// is empty (the root cannot be deleted) or does not lead anywhere.
pub fn delete_pointer(root: &mut Value, path: &str) -> bool {
    let parts = tokens(path);
    if parts.is_empty() {
        return false;
    }
    let mut cur = root;
    for part in &parts[..parts.len() - 1] {
        cur = match step_mut(cur, part) {
            Some(next) => next,
            None => return false,
        };
    }
    let leaf = parts.last().expect("non-empty");
    if let Some(idx) = slot_index(cur, leaf) {
        if let Some(arr) = cur.as_array_mut() {
            if idx < arr.len() {
                arr.remove(idx);
                return true;
            }
        }
        return false;
    }
    if let Some(obj) = cur.as_object_mut() {
        return obj.remove(leaf).is_some();
    }
    false
}

fn step_mut<'a>(cur: &'a mut Value, key: &str) -> Option<&'a mut Value> {
    if let Some(idx) = slot_index(cur, key) {
        return cur.as_array_mut().and_then(|arr| arr.get_mut(idx));
    }
    cur.as_object_mut().and_then(|obj| obj.get_mut(key))
}

/// Apply `{op, path, value?}` ops. Unknown ops are skipped.
pub fn apply_ops(root: &mut Value, ops: &[Value]) {
    for op in ops {
        let kind = op.get("op").and_then(|v| v.as_str()).unwrap_or("");
        let path = op.get("path").and_then(|v| v.as_str()).unwrap_or("");
        match kind {
            "set" | "replace" | "add" => {
                let value = op.get("value").cloned().unwrap_or(Value::Null);
                let _ = set_pointer(root, path, value);
            }
            "del" | "remove" => {
                let _ = delete_pointer(root, path);
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn set_nested_and_array_index() {
        let mut root = json!({});
        assert!(set_pointer(
            &mut root,
            "/config/files",
            json!([{"id": "a", "active": false}])
        ));
        assert!(set_pointer(
            &mut root,
            "/config/files/0/active",
            json!(true)
        ));
        assert_eq!(root["config"]["files"][0]["active"], json!(true));
    }

    #[test]
    fn delete_object_key() {
        let mut root = json!({"settings": {"a": 1, "b": 2}});
        assert!(delete_pointer(&mut root, "/settings/a"));
        assert!(root["settings"].get("a").is_none());
        assert_eq!(root["settings"]["b"], json!(2));
    }

    #[test]
    fn a_key_that_reads_as_a_number_stays_a_key_of_its_object() {
        // Orders are kept per tab name, and "5" is a fine name for a tab.
        let mut root = json!({"files": [{"tabIndexes": {"All": 0}}], "byTab": {"5": {"n": 1}}});
        assert!(set_pointer(&mut root, "/files/0/tabIndexes/5", json!(3)));
        assert_eq!(root["files"][0]["tabIndexes"], json!({"All": 0, "5": 3}));

        assert!(set_pointer(&mut root, "/byTab/5/n", json!(2)));
        assert_eq!(root["byTab"], json!({"5": {"n": 2}}));

        assert!(delete_pointer(&mut root, "/byTab/5/n"));
        assert!(delete_pointer(&mut root, "/files/0/tabIndexes/5"));
        assert_eq!(
            root,
            json!({"files": [{"tabIndexes": {"All": 0}}], "byTab": {"5": {}}})
        );
    }

    #[test]
    fn a_number_is_an_index_where_there_is_an_array() {
        let mut root = json!({"list": ["a", "b"]});
        assert!(set_pointer(&mut root, "/list/1", json!("c")));
        assert!(set_pointer(&mut root, "/list/2", json!("d")));
        assert_eq!(root["list"], json!(["a", "c", "d"]));
        assert!(delete_pointer(&mut root, "/list/0"));
        assert_eq!(root["list"], json!(["c", "d"]));
        // Past the end there is nothing to write to.
        assert!(!set_pointer(&mut root, "/list/9", json!("z")));
    }

    #[test]
    fn pointer_unescapes_slash() {
        let mut root = json!({});
        assert!(set_pointer(&mut root, "/config/tab~1name", json!("x")));
        assert_eq!(root["config"]["tab/name"], json!("x"));
    }

    #[test]
    fn pointer_keeps_unicode_key() {
        let mut root = json!({});
        assert!(set_pointer(&mut root, "/config/音声", json!(1)));
        assert_eq!(root["config"]["音声"], json!(1));
    }
}
