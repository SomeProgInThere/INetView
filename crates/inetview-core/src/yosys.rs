use serde::{Deserialize, Deserializer, Serialize};
use std::collections::BTreeMap;

/// Raw Yosys `write_json` top-level schema.
#[derive(Debug, Deserialize)]
pub struct YosysJson {
    #[serde(default)]
    pub creator: String,
    #[serde(default)]
    pub modules: BTreeMap<String, YosysModule>,
}

#[derive(Debug, Deserialize)]
pub struct YosysModule {
    #[serde(default)]
    pub attributes: BTreeMap<String, RawAttrValue>,
    #[serde(default)]
    pub parameter_default_values: BTreeMap<String, RawAttrValue>,
    #[serde(default)]
    pub ports: BTreeMap<String, YosysPort>,
    #[serde(default)]
    pub cells: BTreeMap<String, YosysCell>,
    #[serde(default)]
    pub netnames: BTreeMap<String, YosysNetname>,
}

#[derive(Debug, Deserialize)]
pub struct YosysPort {
    pub direction: PortDirection,
    #[serde(default)]
    pub bits: Vec<BitVal>,
    #[serde(default)]
    pub offset: i64,
    #[serde(default)]
    pub upto: u8,
    #[serde(default)]
    pub signed: u8,
}

#[derive(Debug, Deserialize)]
pub struct YosysCell {
    #[serde(default)]
    pub hide_name: u8,
    #[serde(rename = "type")]
    pub cell_type: String,
    #[serde(default)]
    pub parameters: BTreeMap<String, RawAttrValue>,
    #[serde(default)]
    pub attributes: BTreeMap<String, RawAttrValue>,
    #[serde(default)]
    pub port_directions: BTreeMap<String, PortDirection>,
    #[serde(default)]
    pub connections: BTreeMap<String, Vec<BitVal>>,
}

#[derive(Debug, Deserialize)]
pub struct YosysNetname {
    #[serde(default)]
    pub hide_name: u8,
    #[serde(default)]
    pub bits: Vec<BitVal>,
    #[serde(default)]
    pub offset: i64,
    #[serde(default)]
    pub upto: u8,
    #[serde(default)]
    pub signed: u8,
    #[serde(default)]
    pub attributes: BTreeMap<String, RawAttrValue>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum PortDirection {
    Input,
    Output,
    Inout,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum ConstBit {
    Zero,
    One,
    X,
    Z,
}

impl ConstBit {
    pub fn as_char(self) -> char {
        match self {
            ConstBit::Zero => '0',
            ConstBit::One => '1',
            ConstBit::X => 'x',
            ConstBit::Z => 'z',
        }
    }
}

/// A single entry in a Yosys `bits` or `connections` array: either a numeric net bit ID
/// or a string constant literal (`"0"`, `"1"`, `"x"`, `"z"`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize)]
pub enum BitVal {
    Net(u32),
    Const(ConstBit),
}

impl<'de> Deserialize<'de> for BitVal {
    fn deserialize<D>(deserializer: D) -> std::result::Result<Self, D::Error>
    where
        D: Deserializer<'de>,
    {
        struct BitValVisitor;

        impl<'de> serde::de::Visitor<'de> for BitValVisitor {
            type Value = BitVal;

            fn expecting(&self, formatter: &mut std::fmt::Formatter) -> std::fmt::Result {
                formatter.write_str("a positive integer bit ID or constant string ('0','1','x','z')")
            }

            fn visit_u64<E>(self, value: u64) -> std::result::Result<BitVal, E>
            where
                E: serde::de::Error,
            {
                u32::try_from(value)
                    .map(BitVal::Net)
                    .map_err(|_| E::custom(format!("bit ID out of u32 range: {value}")))
            }

            fn visit_i64<E>(self, value: i64) -> std::result::Result<BitVal, E>
            where
                E: serde::de::Error,
            {
                u32::try_from(value)
                    .map(BitVal::Net)
                    .map_err(|_| E::custom(format!("negative bit ID: {value}")))
            }

            fn visit_str<E>(self, v: &str) -> std::result::Result<BitVal, E>
            where
                E: serde::de::Error,
            {
                match v {
                    "0" => Ok(BitVal::Const(ConstBit::Zero)),
                    "1" => Ok(BitVal::Const(ConstBit::One)),
                    "x" | "X" => Ok(BitVal::Const(ConstBit::X)),
                    "z" | "Z" => Ok(BitVal::Const(ConstBit::Z)),
                    other => Err(E::custom(format!("invalid constant bit literal: {other}"))),
                }
            }
        }

        deserializer.deserialize_any(BitValVisitor)
    }
}

/// Flexible Yosys attribute/parameter JSON value (most are strings, some tools emit numbers).
#[derive(Debug, Clone, Deserialize)]
#[serde(untagged)]
pub enum RawAttrValue {
    Str(String),
    Int(i64),
    Uint(u64),
    Float(f64),
    Bool(bool),
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DecodedAttr {
    pub key: String,
    pub display: String,
    pub raw: String,
}

impl RawAttrValue {
    pub fn as_raw_string(&self) -> String {
        match self {
            RawAttrValue::Str(s) => s.clone(),
            RawAttrValue::Int(i) => i.to_string(),
            RawAttrValue::Uint(u) => u.to_string(),
            RawAttrValue::Float(f) => f.to_string(),
            RawAttrValue::Bool(b) => b.to_string(),
        }
    }

    pub fn is_truthy_flag(&self) -> bool {
        match self {
            RawAttrValue::Bool(b) => *b,
            RawAttrValue::Int(i) => *i != 0,
            RawAttrValue::Uint(u) => *u != 0,
            RawAttrValue::Float(f) => *f != 0.0,
            RawAttrValue::Str(s) => {
                if s.is_empty() {
                    return false;
                }
                if s.bytes().all(|b| b == b'0' || b == b'1') {
                    s.bytes().any(|b| b == b'1')
                } else {
                    s == "true" || s == "1"
                }
            }
        }
    }

    /// Decodes Yosys binary strings like `"00000000000000000000000000100000"` into `"32 (0x20)"`,
    /// while leaving regular strings (like `"top.v:12.1-12.9"`) untouched.
    pub fn decode(&self, key: &str) -> DecodedAttr {
        let raw = self.as_raw_string();
        let display = match self {
            RawAttrValue::Str(s) => {
                if !s.is_empty()
                    && s.len() <= 128
                    && s.bytes().all(|b| matches!(b, b'0' | b'1'))
                    && key != "src"
                    && !key.ends_with("_name")
                {
                    if s.len() <= 64 {
                        if let Ok(val) = u64::from_str_radix(s, 2) {
                            if val >= 10 {
                                format!("{val} (0x{val:X})")
                            } else {
                                val.to_string()
                            }
                        } else {
                            s.clone()
                        }
                    } else {
                        format!("{}'b{}", s.len(), s)
                    }
                } else {
                    s.clone()
                }
            }
            RawAttrValue::Int(i) => i.to_string(),
            RawAttrValue::Uint(u) => u.to_string(),
            RawAttrValue::Float(f) => f.to_string(),
            RawAttrValue::Bool(b) => b.to_string(),
        };
        DecodedAttr {
            key: key.to_string(),
            display,
            raw,
        }
    }
}

/// Formats a Yosys LSB-first slice of constant bits into compact Verilog literal syntax
/// (e.g., `1'b0`, `4'b1010`, `8'hFF`, `32'h00000001`).
pub fn format_const_bits(bits: &[ConstBit]) -> String {
    let width = bits.len();
    if width == 0 {
        return "0'b0".to_string();
    }
    let has_xz = bits
        .iter()
        .any(|b| matches!(b, ConstBit::X | ConstBit::Z));

    // Yosys stores bits LSB-first; Verilog literals are written MSB-first.
    if !has_xz && width >= 4 && width <= 64 {
        let mut val: u64 = 0;
        for (i, b) in bits.iter().enumerate() {
            if matches!(b, ConstBit::One) {
                val |= 1u64 << i;
            }
        }
        let hex_digits = width.div_ceil(4);
        return format!("{width}'h{val:0hex_digits$X}");
    }

    let msb_first: String = bits.iter().rev().map(|b| b.as_char()).collect();
    if width > 16 {
        format!("{width}'b{}..{}", &msb_first[..6], &msb_first[msb_first.len() - 4..])
    } else {
        format!("{width}'b{msb_first}")
    }
}
