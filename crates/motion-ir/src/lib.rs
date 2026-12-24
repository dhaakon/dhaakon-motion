//! Version-two portable numeric tracks. This is not the authored cue-sheet or scene schema.
//! A plan is validated exactly once, by `Plan::validate`, before it can become a sampling resource.

#[cfg(feature = "json")]
use serde::{Deserialize, Serialize};
use std::{collections::HashSet, fmt};

mod binary;

/// Numeric IR version. Version 2 added `delay`, removed the `dhaakon` alias kind and
/// changed lap folding, so a version-1 descriptor is rejected rather than reinterpreted.
pub const VERSION: u32 = 2;
/// DHM binary descriptor version.
pub const BINARY_VERSION: u32 = 2;
#[cfg(feature = "json")]
pub const MAX_JSON_BYTES: usize = 64 * 1024 * 1024;
pub const MAX_BINARY_BYTES: usize = 64 * 1024 * 1024;
pub const MAX_TRACKS: usize = 100_000;
pub const MAX_KEYS: usize = 4_096;
pub const MAX_WIDTH: usize = 64;
pub const MAX_KEY_SCALARS: usize = 4_000_000;
pub const MAX_OUTPUT_SCALARS: usize = 1_000_000;
pub const MAX_ID_BYTES: usize = 256;
pub const MAX_TIME: f64 = 1e12;
pub const MAX_VALUE: f64 = 1e100;
pub const MAX_REPEAT: i32 = 1_000_000;

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Error {
    pub code: &'static str,
    pub message: String,
}

impl Error {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self {
            code,
            message: message.into(),
        }
    }
}

impl fmt::Display for Error {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "{}: {}", self.code, self.message)
    }
}
impl std::error::Error for Error {}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(feature = "json", derive(Deserialize, Serialize))]
#[cfg_attr(feature = "json", serde(rename_all = "kebab-case"))]
pub enum Direction {
    Normal,
    Reverse,
    Alternate,
    AlternateReverse,
}

/// The one Rust definition of every easing kind: its name, its binary code (its
/// position here) and its argument count. The TypeScript table is checked against
/// `easing_table()` when a runtime is created, so the two cannot drift unnoticed.
macro_rules! easing_kinds {
    ($($variant:ident => $name:literal, $args:literal;)+) => {
        #[derive(Debug, Clone, Copy, PartialEq, Eq)]
        #[repr(u8)]
        pub enum EasingKind { $($variant),+ }

        impl EasingKind {
            pub const ALL: &'static [EasingKind] = &[$(EasingKind::$variant),+];
            pub const fn name(self) -> &'static str {
                match self { $(EasingKind::$variant => $name),+ }
            }
            pub const fn arg_count(self) -> usize {
                match self { $(EasingKind::$variant => $args),+ }
            }
        }
    };
}

easing_kinds! {
    Linear => "linear", 0;
    EaseInQuad => "easeInQuad", 0;
    EaseOutQuad => "easeOutQuad", 0;
    EaseInOutQuad => "easeInOutQuad", 0;
    EaseInCubic => "easeInCubic", 0;
    EaseOutCubic => "easeOutCubic", 0;
    EaseInOutCubic => "easeInOutCubic", 0;
    EaseInQuart => "easeInQuart", 0;
    EaseOutQuart => "easeOutQuart", 0;
    EaseInOutQuart => "easeInOutQuart", 0;
    EaseOutBack => "easeOutBack", 0;
    CubicBezier => "cubicBezier", 4;
    Spring => "spring", 3;
    Steps => "steps", 2;
}

impl EasingKind {
    pub const fn code(self) -> u8 {
        self as u8
    }
    pub fn from_code(code: u8) -> Option<Self> {
        Self::ALL.get(usize::from(code)).copied()
    }
    pub fn from_name(name: &str) -> Option<Self> {
        Self::ALL.iter().copied().find(|kind| kind.name() == name)
    }
}

/// `name:argCount` pairs in code order, e.g. `linear:0,easeInQuad:0,…,steps:2`.
pub fn easing_table() -> String {
    EasingKind::ALL
        .iter()
        .map(|kind| format!("{}:{}", kind.name(), kind.arg_count()))
        .collect::<Vec<_>>()
        .join(",")
}

#[cfg(feature = "json")]
impl Serialize for EasingKind {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.serialize_str(self.name())
    }
}
#[cfg(feature = "json")]
impl<'de> Deserialize<'de> for EasingKind {
    fn deserialize<D: serde::Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        let name = String::deserialize(deserializer)?;
        Self::from_name(&name)
            .ok_or_else(|| serde::de::Error::custom(format!("unknown easing kind: {name}")))
    }
}

#[derive(Debug, Clone)]
#[cfg_attr(feature = "json", derive(Deserialize, Serialize))]
#[cfg_attr(feature = "json", serde(deny_unknown_fields))]
pub struct Easing {
    pub kind: EasingKind,
    pub args: Vec<f64>,
}

#[derive(Debug, Clone)]
#[cfg_attr(feature = "json", derive(Deserialize, Serialize))]
#[cfg_attr(feature = "json", serde(deny_unknown_fields, rename_all = "camelCase"))]
pub struct Track {
    pub id: String,
    /// Time before the first lap, during which the first lap's start state holds.
    pub delay: f64,
    pub times: Vec<f64>,
    pub values: Vec<Vec<f64>>,
    /// One descriptor per segment, associated with its ending key.
    pub easings: Vec<Easing>,
    /// -1 means infinite. Nonnegative values count additional iterations.
    pub repeat: i32,
    pub repeat_delay: f64,
    pub direction: Direction,
}

#[derive(Debug, Clone)]
#[cfg_attr(feature = "json", derive(Deserialize, Serialize))]
#[cfg_attr(feature = "json", serde(deny_unknown_fields))]
pub struct Plan {
    pub version: u32,
    pub tracks: Vec<Track>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Shape {
    pub key_scalars: usize,
    pub output_scalars: usize,
}

/// A plan that has passed `Plan::validate`. It can only be built there, so holding
/// one is the proof that validation happened, and nothing downstream repeats it.
#[derive(Debug, Clone)]
pub struct ValidPlan {
    plan: Plan,
    shape: Shape,
}

impl ValidPlan {
    pub fn plan(&self) -> &Plan {
        &self.plan
    }
    pub fn shape(&self) -> Shape {
        self.shape
    }
    pub fn into_parts(self) -> (Plan, Shape) {
        (self.plan, self.shape)
    }
}

fn bounded(value: f64, minimum: f64, maximum: f64) -> bool {
    value.is_finite() && value >= minimum && value <= maximum
}

impl Easing {
    pub fn validate(&self) -> Result<(), Error> {
        let args = self.args.as_slice();
        let valid = args.len() == self.kind.arg_count()
            && match self.kind {
                // As in the JavaScript engine, x outside 0..1 is not a function of time.
                EasingKind::CubicBezier => {
                    bounded(args[0], 0.0, 1.0)
                        && bounded(args[2], 0.0, 1.0)
                        && bounded(args[1], -100.0, 100.0)
                        && bounded(args[3], -100.0, 100.0)
                }
                EasingKind::Spring => {
                    bounded(args[0], 1e-6, 1e6)
                        && bounded(args[1], 0.0, 1e6)
                        && bounded(args[2], 1e-6, 1e6)
                }
                EasingKind::Steps => {
                    bounded(args[0], 1.0, 1e6)
                        && args[0].fract() == 0.0
                        && (args[1] == 0.0 || args[1] == 1.0)
                }
                _ => true,
            };
        if valid {
            Ok(())
        } else {
            Err(Error::new(
                "INVALID_EASING",
                format!("invalid arguments for {}", self.kind.name()),
            ))
        }
    }
}

impl Plan {
    /// Decode a bounded little-endian DHM2 descriptor and validate it once.
    pub fn from_bytes(bytes: &[u8]) -> Result<ValidPlan, Error> {
        binary::decode(bytes)?.validate()
    }

    /// Diagnostic and native-conformance creation path; not compiled into the Wasm artifact.
    #[cfg(feature = "json")]
    pub fn from_json(json: &str) -> Result<ValidPlan, Error> {
        if json.len() > MAX_JSON_BYTES {
            return Err(Error::new("RESOURCE_LIMIT", "plan JSON exceeds 64 MiB"));
        }
        let plan: Self = serde_json::from_str(json)
            .map_err(|error| Error::new("INVALID_JSON", error.to_string()))?;
        plan.validate()
    }

    /// The single validation boundary for every creation path.
    pub fn validate(self) -> Result<ValidPlan, Error> {
        let shape = self.check()?;
        Ok(ValidPlan { plan: self, shape })
    }

    fn check(&self) -> Result<Shape, Error> {
        if self.version != VERSION {
            return Err(Error::new(
                "VERSION_MISMATCH",
                format!("numeric IR version must be {VERSION}"),
            ));
        }
        if self.tracks.len() > MAX_TRACKS {
            return Err(Error::new("RESOURCE_LIMIT", "too many tracks"));
        }
        let mut ids = HashSet::with_capacity(self.tracks.len());
        let mut shape = Shape {
            key_scalars: 0,
            output_scalars: 0,
        };
        for (index, track) in self.tracks.iter().enumerate() {
            let fail =
                |message: &str| Error::new("INVALID_TRACK", format!("tracks[{index}]: {message}"));
            // Rust strings are UTF-8, so ids are compared by their encoded bytes.
            if track.id.is_empty()
                || track.id.len() > MAX_ID_BYTES
                || !ids.insert(track.id.as_str())
            {
                return Err(fail("id must be unique and contain 1..256 UTF-8 bytes"));
            }
            if track.times.is_empty() || track.times.len() > MAX_KEYS {
                return Err(fail("expected 1..4096 keys"));
            }
            if track.times.len() != track.values.len()
                || track.easings.len() != track.times.len() - 1
            {
                return Err(fail("key/value/segment lengths do not match"));
            }
            if !track.times.iter().all(|&time| bounded(time, 0.0, MAX_TIME))
                || track.times.windows(2).any(|pair| pair[0] > pair[1])
            {
                return Err(fail(
                    "times must be finite, nondecreasing and in 0..1e12 milliseconds",
                ));
            }
            let width = track.values[0].len();
            if width == 0 || width > MAX_WIDTH {
                return Err(fail("vector width must be 1..64"));
            }
            if track.values.iter().any(|value| {
                value.len() != width
                    || value
                        .iter()
                        .any(|&number| !bounded(number, -MAX_VALUE, MAX_VALUE))
            }) {
                return Err(fail(
                    "vectors must have equal widths and finite values with magnitude <=1e100",
                ));
            }
            if !(-1..=MAX_REPEAT).contains(&track.repeat)
                || !bounded(track.repeat_delay, 0.0, MAX_TIME)
                || !bounded(track.delay, 0.0, MAX_TIME)
            {
                return Err(fail("invalid repeat, repeatDelay or delay"));
            }
            for (segment, easing) in track.easings.iter().enumerate() {
                easing
                    .validate()
                    .map_err(|error| fail(&format!("easings[{segment}]: {error}")))?;
            }
            shape.key_scalars += width * track.times.len();
            shape.output_scalars += width;
            if shape.key_scalars > MAX_KEY_SCALARS || shape.output_scalars > MAX_OUTPUT_SCALARS {
                return Err(Error::new(
                    "RESOURCE_LIMIT",
                    "plan exceeds numeric channel budget",
                ));
            }
        }
        Ok(shape)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn linear() -> Easing {
        Easing {
            kind: EasingKind::Linear,
            args: vec![],
        }
    }

    fn plan() -> Plan {
        Plan {
            version: VERSION,
            tracks: vec![Track {
                id: "x".into(),
                delay: 0.0,
                times: vec![0.0, 1.0],
                values: vec![vec![0.0], vec![1.0]],
                easings: vec![linear()],
                repeat: 0,
                repeat_delay: 0.0,
                direction: Direction::Normal,
            }],
        }
    }

    #[test]
    fn rejects_nonfinite_values_times_and_delays() {
        for value in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY, 1e101] {
            let mut p = plan();
            p.tracks[0].values[0][0] = value;
            assert!(p.validate().is_err());
        }
        for time in [f64::NAN, f64::INFINITY, -1.0, MAX_TIME + 1.0] {
            let mut p = plan();
            p.tracks[0].times[1] = time;
            assert!(p.validate().is_err());
            let mut p = plan();
            p.tracks[0].delay = time;
            assert!(p.validate().is_err());
            let mut p = plan();
            p.tracks[0].repeat_delay = time;
            assert!(p.validate().is_err());
        }
    }

    #[test]
    fn validates_shapes_sorting_duplicates_and_unique_ids() {
        let mut p = plan();
        p.tracks[0].times[1] = 0.0;
        assert!(p.validate().is_ok());
        let mut p = plan();
        p.tracks[0].times = vec![1.0, 0.0];
        assert!(p.validate().is_err());
        let mut p = plan();
        p.tracks[0].values[1].push(2.0);
        assert!(p.validate().is_err());
        let mut p = plan();
        p.tracks[0].easings.clear();
        assert!(p.validate().is_err());
        let mut p = plan();
        p.tracks.push(p.tracks[0].clone());
        assert!(p.validate().is_err());
        let mut p = plan();
        p.tracks[0].id = "é".repeat(129);
        assert!(p.validate().is_err());
    }

    #[test]
    fn a_valid_plan_reports_its_shape_once() {
        let valid = plan().validate().unwrap();
        assert_eq!(
            valid.shape(),
            Shape {
                key_scalars: 2,
                output_scalars: 1
            }
        );
        assert_eq!(valid.plan().tracks.len(), 1);
    }

    #[test]
    fn rejects_other_versions_and_oversized_shapes() {
        for version in [0, 1, 3] {
            let mut p = plan();
            p.version = version;
            assert_eq!(p.validate().unwrap_err().code, "VERSION_MISMATCH");
        }
        let mut p = plan();
        p.tracks[0].times = vec![0.0; MAX_KEYS + 1];
        assert!(p.validate().is_err());
        let mut p = plan();
        p.tracks[0].values[0] = vec![0.0; MAX_WIDTH + 1];
        assert!(p.validate().is_err());
        let mut p = plan();
        p.tracks[0].repeat = MAX_REPEAT + 1;
        assert!(p.validate().is_err());
    }

    #[cfg(feature = "json")]
    #[test]
    fn json_rejects_versions_unknown_fields_kinds_and_oversized_input() {
        assert!(Plan::from_json(r#"{"version":2,"tracks":[]}"#).is_ok());
        assert!(Plan::from_json(r#"{"version":1,"tracks":[]}"#).is_err());
        assert!(Plan::from_json(r#"{"version":2,"tracks":[],"unexpected":true}"#).is_err());
        assert!(Plan::from_json(&" ".repeat(MAX_JSON_BYTES + 1)).is_err());
        let track = |kind: &str| {
            format!(
                r#"{{"version":2,"tracks":[{{"id":"x","delay":0,"times":[0,1],"values":[[0],[1]],"easings":[{{"kind":"{kind}","args":[]}}],"repeat":0,"repeatDelay":0,"direction":"normal"}}]}}"#
            )
        };
        assert!(Plan::from_json(&track("linear")).is_ok());
        for kind in ["__proto__", "dhaakon", "Linear"] {
            assert!(Plan::from_json(&track(kind)).is_err(), "accepted {kind}");
        }
    }

    #[test]
    fn rejects_unbounded_or_miscounted_easing_parameters() {
        for (kind, args) in [
            (EasingKind::Linear, vec![1.0]),
            (EasingKind::Spring, vec![0.0, 26.0, 1.0]),
            (EasingKind::Spring, vec![170.0, 26.0]),
            (EasingKind::Steps, vec![1.5, 0.0]),
            (EasingKind::Steps, vec![2.0, 2.0]),
            (EasingKind::CubicBezier, vec![-1.0, 0.0, 1.0, 1.0]),
            (EasingKind::CubicBezier, vec![0.0, 0.0, 1.5, 1.0]),
            (EasingKind::CubicBezier, vec![0.0, 0.0, 1.0]),
        ] {
            assert!(Easing { kind, args }.validate().is_err());
        }
    }

    #[test]
    fn easing_codes_names_and_table_come_from_one_definition() {
        for (code, kind) in EasingKind::ALL.iter().enumerate() {
            assert_eq!(usize::from(kind.code()), code);
            assert_eq!(EasingKind::from_code(kind.code()), Some(*kind));
            assert_eq!(EasingKind::from_name(kind.name()), Some(*kind));
        }
        assert_eq!(EasingKind::from_code(EasingKind::ALL.len() as u8), None);
        assert_eq!(EasingKind::from_name("dhaakon"), None);
        assert_eq!(
            easing_table(),
            "linear:0,easeInQuad:0,easeOutQuad:0,easeInOutQuad:0,easeInCubic:0,easeOutCubic:0,\
             easeInOutCubic:0,easeInQuart:0,easeOutQuart:0,easeInOutQuart:0,easeOutBack:0,\
             cubicBezier:4,spring:3,steps:2"
        );
    }

    #[test]
    fn enforces_aggregate_key_and_output_budgets() {
        let make = |count: usize, keys: usize| Plan {
            version: VERSION,
            tracks: (0..count)
                .map(|index| Track {
                    id: index.to_string(),
                    delay: 0.0,
                    times: vec![0.0; keys],
                    values: vec![vec![0.0; MAX_WIDTH]; keys],
                    easings: vec![linear(); keys - 1],
                    repeat: 0,
                    repeat_delay: 0.0,
                    direction: Direction::Normal,
                })
                .collect(),
        };
        let keys = make(MAX_KEY_SCALARS / (MAX_WIDTH * 64) + 1, 64);
        assert_eq!(keys.validate().unwrap_err().code, "RESOURCE_LIMIT");
        let output = make(MAX_OUTPUT_SCALARS / MAX_WIDTH + 1, 1);
        assert_eq!(output.validate().unwrap_err().code, "RESOURCE_LIMIT");
    }
}
