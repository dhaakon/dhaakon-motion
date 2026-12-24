//! Bounded, alignment-independent DHM2 reader. No unchecked casts or allocations
//! based solely on untrusted lengths. Sampling never sees this creation format.
//!
//! The reader checks structure: lengths, counts, codes, remaining bytes and the
//! aggregate budgets it needs before it allocates. What the numbers mean (ordering,
//! ranges, unique ids, easing parameters) is checked once, by `Plan::validate`.

use super::*;

const MAGIC_FAMILY: &[u8; 3] = b"DHM";
const MAGIC_VERSION: u8 = b'2';
/// Smallest possible track record: id length, one id byte, width, key count, repeat,
/// delay, repeatDelay, direction, one time and one value.
const MIN_TRACK_BYTES: usize = 4 + 1 + 4 + 4 + 4 + 8 + 8 + 1 + 8 + 8;

struct Reader<'a> {
    bytes: &'a [u8],
    position: usize,
}
impl<'a> Reader<'a> {
    fn error(&self, message: &str) -> Error {
        Error::new(
            "INVALID_BINARY",
            format!("byte {}: {message}", self.position),
        )
    }
    fn require(&self, count: usize) -> Result<(), Error> {
        if count > self.bytes.len() - self.position {
            Err(self.error("truncated numeric descriptor"))
        } else {
            Ok(())
        }
    }
    fn take(&mut self, count: usize) -> Result<&'a [u8], Error> {
        self.require(count)?;
        let start = self.position;
        self.position += count; // require() proves this addition stays within bytes.len().
        Ok(&self.bytes[start..self.position])
    }
    fn u8(&mut self) -> Result<u8, Error> {
        Ok(self.take(1)?[0])
    }
    fn u32(&mut self) -> Result<u32, Error> {
        Ok(u32::from_le_bytes(
            self.take(4)?.try_into().expect("four checked bytes"),
        ))
    }
    fn i32(&mut self) -> Result<i32, Error> {
        Ok(i32::from_le_bytes(
            self.take(4)?.try_into().expect("four checked bytes"),
        ))
    }
    fn f64(&mut self) -> Result<f64, Error> {
        Ok(f64::from_le_bytes(
            self.take(8)?.try_into().expect("eight checked bytes"),
        ))
    }
}

fn checked_sum(left: usize, right: usize) -> Result<usize, Error> {
    left.checked_add(right)
        .ok_or_else(|| Error::new("RESOURCE_LIMIT", "binary size overflow"))
}
fn checked_product(left: usize, right: usize) -> Result<usize, Error> {
    left.checked_mul(right)
        .ok_or_else(|| Error::new("RESOURCE_LIMIT", "binary size overflow"))
}

/// Structural decode only: the caller validates the returned plan.
pub(crate) fn decode(bytes: &[u8]) -> Result<Plan, Error> {
    if bytes.len() > MAX_BINARY_BYTES {
        return Err(Error::new(
            "RESOURCE_LIMIT",
            "binary descriptor exceeds 64 MiB",
        ));
    }
    let mut reader = Reader { bytes, position: 0 };
    let magic = reader.take(4)?;
    if &magic[..3] != MAGIC_FAMILY {
        return Err(reader.error("expected DHM2 magic"));
    }
    let version = reader.u32()?;
    // A descriptor from another format version is a version error, not a malformed one.
    if magic[3] != MAGIC_VERSION || version != BINARY_VERSION {
        return Err(Error::new(
            "VERSION_MISMATCH",
            format!("numeric binary version must be {BINARY_VERSION}"),
        ));
    }
    let count = reader.u32()? as usize;
    if count > MAX_TRACKS {
        return Err(Error::new("RESOURCE_LIMIT", "too many binary tracks"));
    }
    // Reject count-only / undersized payloads before reserving track storage.
    reader.require(checked_product(count, MIN_TRACK_BYTES)?)?;
    let mut tracks = Vec::with_capacity(count);
    let mut key_scalars = 0;
    let mut output_scalars = 0;

    for _ in 0..count {
        let id_len = reader.u32()? as usize;
        if id_len == 0 || id_len > MAX_ID_BYTES {
            return Err(reader.error("ID length must be 1..256 UTF-8 bytes"));
        }
        let id = std::str::from_utf8(reader.take(id_len)?)
            .map_err(|_| reader.error("ID is not valid UTF-8"))?;
        let width = reader.u32()? as usize;
        let keys = reader.u32()? as usize;
        if width == 0 || width > MAX_WIDTH || keys == 0 || keys > MAX_KEYS {
            return Err(reader.error("expected width 1..64 and keys 1..4096"));
        }
        let scalars = checked_product(keys, width)?;
        key_scalars = checked_sum(key_scalars, scalars)?;
        output_scalars = checked_sum(output_scalars, width)?;
        if key_scalars > MAX_KEY_SCALARS || output_scalars > MAX_OUTPUT_SCALARS {
            return Err(Error::new(
                "RESOURCE_LIMIT",
                "binary plan exceeds numeric channel budget",
            ));
        }
        let repeat = reader.i32()?;
        let delay = reader.f64()?;
        let repeat_delay = reader.f64()?;
        let direction = match reader.u8()? {
            0 => Direction::Normal,
            1 => Direction::Reverse,
            2 => Direction::Alternate,
            3 => Direction::AlternateReverse,
            _ => return Err(reader.error("unknown direction code")),
        };
        let numeric_bytes = checked_product(checked_sum(keys, scalars)?, 8)?;
        let easing_headers = checked_product(keys - 1, 2)?;
        reader.require(checked_sum(numeric_bytes, easing_headers)?)?;
        let mut times = Vec::with_capacity(keys);
        for _ in 0..keys {
            times.push(reader.f64()?);
        }
        let mut values = Vec::with_capacity(keys);
        for _ in 0..keys {
            let mut value = Vec::with_capacity(width);
            for _ in 0..width {
                value.push(reader.f64()?);
            }
            values.push(value);
        }
        let mut easings = Vec::with_capacity(keys - 1);
        for _ in 1..keys {
            let code = reader.u8()?;
            let arg_count = usize::from(reader.u8()?);
            let kind =
                EasingKind::from_code(code).ok_or_else(|| reader.error("unknown easing code"))?;
            if arg_count != kind.arg_count() {
                return Err(reader.error("easing argument count does not match kind"));
            }
            reader.require(checked_product(arg_count, 8)?)?;
            let mut args = Vec::with_capacity(arg_count);
            for _ in 0..arg_count {
                args.push(reader.f64()?);
            }
            easings.push(Easing { kind, args });
        }
        tracks.push(Track {
            id: id.into(),
            delay,
            times,
            values,
            easings,
            repeat,
            repeat_delay,
            direction,
        });
    }
    if reader.position != bytes.len() {
        return Err(reader.error("trailing bytes after numeric descriptor"));
    }
    Ok(Plan {
        version: VERSION,
        tracks,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn easing(kind: EasingKind) -> Easing {
        let args = match kind {
            EasingKind::CubicBezier => vec![0.16, 1.0, 0.3, 1.0],
            EasingKind::Spring => vec![170.0, 26.0, 1.0],
            EasingKind::Steps => vec![4.0, 1.0],
            _ => vec![],
        };
        Easing { kind, args }
    }

    fn fixture() -> Plan {
        Plan {
            version: VERSION,
            tracks: vec![Track {
                id: "x".into(),
                delay: 12.5,
                times: vec![0.0, 5.0, 5.0, 10.0],
                values: vec![
                    vec![0.0, -2.0],
                    vec![5.0, 2.0],
                    vec![7.0, 3.0],
                    vec![10.0, 20.0],
                ],
                easings: vec![
                    easing(EasingKind::Linear),
                    easing(EasingKind::Steps),
                    easing(EasingKind::Spring),
                ],
                repeat: -1,
                repeat_delay: 0.25,
                direction: Direction::AlternateReverse,
            }],
        }
    }

    fn encode(plan: &Plan) -> Vec<u8> {
        let mut bytes = b"DHM2".to_vec();
        bytes.extend(BINARY_VERSION.to_le_bytes());
        bytes.extend((plan.tracks.len() as u32).to_le_bytes());
        for track in &plan.tracks {
            bytes.extend((track.id.len() as u32).to_le_bytes());
            bytes.extend(track.id.as_bytes());
            bytes.extend((track.values[0].len() as u32).to_le_bytes());
            bytes.extend((track.times.len() as u32).to_le_bytes());
            bytes.extend(track.repeat.to_le_bytes());
            bytes.extend(track.delay.to_le_bytes());
            bytes.extend(track.repeat_delay.to_le_bytes());
            bytes.push(match track.direction {
                Direction::Normal => 0,
                Direction::Reverse => 1,
                Direction::Alternate => 2,
                Direction::AlternateReverse => 3,
            });
            for value in &track.times {
                bytes.extend(value.to_le_bytes());
            }
            for row in &track.values {
                for value in row {
                    bytes.extend(value.to_le_bytes());
                }
            }
            for curve in &track.easings {
                bytes.push(curve.kind.code());
                bytes.push(curve.args.len() as u8);
                for arg in &curve.args {
                    bytes.extend(arg.to_le_bytes());
                }
            }
        }
        bytes
    }

    #[test]
    fn binary_roundtrip_preserves_every_code_direction_and_field() {
        let mut plan = fixture();
        for (index, kind) in EasingKind::ALL.iter().copied().enumerate() {
            let mut track = plan.tracks[0].clone();
            track.id = format!("曲線-{index}");
            track.delay = index as f64;
            track.direction = [
                Direction::Normal,
                Direction::Reverse,
                Direction::Alternate,
                Direction::AlternateReverse,
            ][index % 4];
            track.easings = vec![easing(kind); 3];
            plan.tracks.push(track);
        }
        let decoded = Plan::from_bytes(&encode(&plan)).unwrap();
        assert_eq!(format!("{:?}", decoded.plan()), format!("{plan:?}"));
        assert_eq!(decoded.shape().output_scalars, 2 * plan.tracks.len());
        let empty = Plan {
            version: VERSION,
            tracks: vec![],
        };
        assert!(
            Plan::from_bytes(&encode(&empty))
                .unwrap()
                .plan()
                .tracks
                .is_empty()
        );
    }

    #[test]
    fn every_truncated_prefix_and_trailing_byte_is_rejected() {
        let bytes = encode(&fixture());
        for length in 0..bytes.len() {
            assert!(
                Plan::from_bytes(&bytes[..length]).is_err(),
                "accepted prefix {length}"
            );
        }
        let mut trailing = bytes;
        trailing.push(0);
        assert!(Plan::from_bytes(&trailing).is_err());
    }

    #[test]
    fn malformed_headers_counts_codes_and_utf8_are_rejected() {
        let bytes = encode(&fixture());
        assert_eq!(bytes.len(), 188);
        for (offset, replacement) in [
            (0, b"BAD!".as_slice()),
            (8, &u32::MAX.to_le_bytes()),
            (12, &u32::MAX.to_le_bytes()),
            (16, &[255]),
            (17, &u32::MAX.to_le_bytes()),
            (21, &u32::MAX.to_le_bytes()),
            (25, &(-2i32).to_le_bytes()),
            (29, &f64::NAN.to_le_bytes()),
            (37, &f64::NAN.to_le_bytes()),
            (45, &[4]),
            (142, &[255]),
            (143, &[255]),
        ] {
            let mut corrupt = bytes.clone();
            corrupt[offset..offset + replacement.len()].copy_from_slice(replacement);
            assert!(
                Plan::from_bytes(&corrupt).is_err(),
                "accepted corruption at {offset}"
            );
        }
        let mut duplicate = fixture();
        duplicate.tracks.push(duplicate.tracks[0].clone());
        assert!(Plan::from_bytes(&encode(&duplicate)).is_err());
        let mut no_payload = b"DHM2".to_vec();
        no_payload.extend(BINARY_VERSION.to_le_bytes());
        no_payload.extend((MAX_TRACKS as u32).to_le_bytes());
        assert!(Plan::from_bytes(&no_payload).is_err());
        assert!(Plan::from_bytes(&vec![0; MAX_BINARY_BYTES + 1]).is_err());
    }

    #[test]
    fn other_format_versions_are_version_errors_not_malformed_input() {
        let bytes = encode(&fixture());
        let mut old_magic = bytes.clone();
        old_magic[3] = b'1';
        assert_eq!(
            Plan::from_bytes(&old_magic).unwrap_err().code,
            "VERSION_MISMATCH"
        );
        for version in [1u32, 3] {
            let mut other = bytes.clone();
            other[4..8].copy_from_slice(&version.to_le_bytes());
            assert_eq!(
                Plan::from_bytes(&other).unwrap_err().code,
                "VERSION_MISMATCH"
            );
        }
        let mut foreign = bytes;
        foreign[..4].copy_from_slice(b"RIFF");
        assert_eq!(
            Plan::from_bytes(&foreign).unwrap_err().code,
            "INVALID_BINARY"
        );
    }

    #[test]
    fn numeric_semantics_and_unaligned_input_are_validated() {
        let bytes = encode(&fixture());
        let mut padded = vec![0];
        padded.extend(&bytes);
        assert!(Plan::from_bytes(&padded[1..]).is_ok());
        for time in [f64::NAN, f64::INFINITY, -1.0, MAX_TIME + 1.0] {
            let mut invalid = fixture();
            invalid.tracks[0].times[1] = time;
            assert!(Plan::from_bytes(&encode(&invalid)).is_err());
            let mut invalid = fixture();
            invalid.tracks[0].delay = time;
            assert!(Plan::from_bytes(&encode(&invalid)).is_err());
        }
        for number in [f64::NAN, f64::INFINITY, f64::NEG_INFINITY, MAX_VALUE * 2.0] {
            let mut invalid = fixture();
            invalid.tracks[0].values[0][0] = number;
            assert!(Plan::from_bytes(&encode(&invalid)).is_err());
        }
        let mut unsorted = fixture();
        unsorted.tracks[0].times[1] = 6.0;
        assert!(Plan::from_bytes(&encode(&unsorted)).is_err());
        let mut steps = fixture();
        steps.tracks[0].easings[1].args[0] = 1.5;
        assert_eq!(
            Plan::from_bytes(&encode(&steps)).unwrap_err().code,
            "INVALID_TRACK"
        );
    }

    #[test]
    fn checked_length_arithmetic_cannot_wrap() {
        assert!(checked_sum(usize::MAX, 1).is_err());
        assert!(checked_product(usize::MAX, 2).is_err());
    }
}
