//! Pure numeric sampling shared by native and Wasm. No clock, renderer or host callbacks.
//! Successful warm sampling does not allocate and writes one retained f64 output buffer.
//!
//! Lap folding and the polynomial easings below are written operation for operation
//! like `src/cycle.ts` and `src/easing.ts`. They use only correctly rounded IEEE
//! operations (no `powi`, no fused multiply-add), so those results are bit-identical
//! to the JavaScript engines. `spring` calls `exp`/`sin`/`cos`, whose last bits are
//! library-defined: it is compared with a tolerance, not bit for bit.

use motion_ir::{Direction, EasingKind, Error, Plan, ValidPlan};

/// Relative tolerance for deciding that a time sits exactly on a lap boundary.
const LAP_EPSILON: f64 = 1e-9;
/// Within this band of critical damping the three closed forms agree to float precision.
const CRITICAL_BAND: f64 = 1e-7;

/// Which lap `active` falls in: `lapIndex` in `src/cycle.ts`. Laps are half-open, and a
/// time within float error of a boundary belongs to the lap that starts there.
fn lap_index(active: f64, cycle: f64) -> f64 {
    let quotient = active / cycle;
    let floor = quotient.floor();
    // `Math.round` for a non-negative quotient: halves round up. The subtraction is exact.
    let nearest = if quotient - floor >= 0.5 {
        floor + 1.0
    } else {
        floor
    };
    if (quotient - nearest).abs() <= LAP_EPSILON * nearest.max(1.0) {
        nearest
    } else {
        floor
    }
}

#[derive(Debug, Clone, Copy)]
enum Spring {
    Under { omega: f64, ratio: f64, damped: f64 },
    Critical { omega: f64 },
    Over { slow: f64, fast: f64 },
}

impl Spring {
    fn new(stiffness: f64, damping: f64, mass: f64) -> Self {
        let omega = (stiffness / mass).sqrt();
        let ratio = damping / (2.0 * (stiffness * mass).sqrt());
        if ratio < 1.0 - CRITICAL_BAND {
            Self::Under {
                omega,
                ratio,
                damped: omega * (1.0 - ratio * ratio).sqrt(),
            }
        } else if ratio > 1.0 + CRITICAL_BAND {
            // Overdamped: two real decay rates, the slower of which dominates the approach.
            // The slow rate is written as a quotient: the difference it equals cancels to
            // zero once the ratio is very large. Same expressions as src/easing.ts.
            let root = (ratio * ratio - 1.0).sqrt();
            Self::Over {
                slow: -omega / (ratio + root),
                fast: -omega * (ratio + root),
            }
        } else {
            Self::Critical { omega }
        }
    }

    fn response(self, t: f64) -> f64 {
        match self {
            Self::Under {
                omega,
                ratio,
                damped,
            } => {
                1.0 - (-ratio * omega * t).exp()
                    * ((damped * t).cos() + (ratio * omega / damped) * (damped * t).sin())
            }
            Self::Over { slow, fast } => {
                1.0 - (fast * (slow * t).exp() - slow * (fast * t).exp()) / (fast - slow)
            }
            Self::Critical { omega } => 1.0 - (-omega * t).exp() * (1.0 + omega * t),
        }
    }
}

enum Curve {
    Linear,
    InQuad,
    OutQuad,
    InOutQuad,
    InCubic,
    OutCubic,
    InOutCubic,
    InQuart,
    OutQuart,
    InOutQuart,
    OutBack,
    Bezier([f64; 4]),
    Spring { spring: Spring, end: f64 },
    Steps { count: f64, start: bool },
}

fn bezier(a: f64, b: f64, t: f64) -> f64 {
    let u = 1.0 - t;
    3.0 * a * (u * u) * t + 3.0 * b * u * (t * t) + t * t * t
}

impl Curve {
    fn compile(easing: motion_ir::Easing) -> Self {
        let args = easing.args.as_slice();
        match easing.kind {
            EasingKind::Linear => Self::Linear,
            EasingKind::EaseInQuad => Self::InQuad,
            EasingKind::EaseOutQuad => Self::OutQuad,
            EasingKind::EaseInOutQuad => Self::InOutQuad,
            EasingKind::EaseInCubic => Self::InCubic,
            EasingKind::EaseOutCubic => Self::OutCubic,
            EasingKind::EaseInOutCubic => Self::InOutCubic,
            EasingKind::EaseInQuart => Self::InQuart,
            EasingKind::EaseOutQuart => Self::OutQuart,
            EasingKind::EaseInOutQuart => Self::InOutQuart,
            EasingKind::EaseOutBack => Self::OutBack,
            EasingKind::CubicBezier => Self::Bezier([args[0], args[1], args[2], args[3]]),
            EasingKind::Steps => Self::Steps {
                count: args[0],
                start: args[1] == 1.0,
            },
            EasingKind::Spring => {
                let spring = Spring::new(args[0], args[1], args[2]);
                let end = spring.response(1.0);
                Self::Spring {
                    spring,
                    // JavaScript's `response(1) || 1`: zero and NaN both fall back to 1.
                    end: if end == 0.0 || end.is_nan() { 1.0 } else { end },
                }
            }
        }
    }

    fn sample(&self, t: f64) -> f64 {
        match *self {
            Self::Linear => t,
            Self::InQuad => t * t,
            Self::OutQuad => t * (2.0 - t),
            Self::InOutQuad => {
                if t < 0.5 {
                    2.0 * t * t
                } else {
                    let u = -2.0 * t + 2.0;
                    1.0 - u * u / 2.0
                }
            }
            Self::InCubic => t * t * t,
            Self::OutCubic => {
                let u = 1.0 - t;
                1.0 - u * u * u
            }
            Self::InOutCubic => {
                if t < 0.5 {
                    4.0 * t * t * t
                } else {
                    let u = -2.0 * t + 2.0;
                    1.0 - u * u * u / 2.0
                }
            }
            Self::InQuart => t * t * t * t,
            Self::OutQuart => {
                let u = 1.0 - t;
                1.0 - u * u * u * u
            }
            Self::InOutQuart => {
                if t < 0.5 {
                    8.0 * t * t * t * t
                } else {
                    let u = -2.0 * t + 2.0;
                    1.0 - u * u * u * u / 2.0
                }
            }
            Self::OutBack => {
                let u = t - 1.0;
                1.0 + 2.70158 * u * u * u + 1.70158 * u * u
            }
            Self::Bezier([x1, y1, x2, y2]) => {
                let mut low = 0.0;
                let mut high = 1.0;
                let mut value = t;
                for _ in 0..12 {
                    let estimate = bezier(x1, x2, value);
                    if (estimate - t).abs() < 0.0001 {
                        break;
                    }
                    if estimate < t {
                        low = value;
                    } else {
                        high = value;
                    }
                    value = (low + high) / 2.0;
                }
                bezier(y1, y2, value)
            }
            Self::Spring { spring, end } => spring.response(t) / end,
            Self::Steps { count, start } => {
                let value = t * count;
                (if start { value.ceil() } else { value.floor() } / count).clamp(0.0, 1.0)
            }
        }
    }
}

struct CompiledTrack {
    times: Vec<f64>,
    values: Vec<f64>,
    curves: Vec<Curve>,
    width: usize,
    delay: f64,
    repeat: i32,
    repeat_delay: f64,
    direction: Direction,
    output_offset: usize,
}

impl CompiledTrack {
    /// `sampleCycle` in `src/cycle.ts`, returning `progress * duration`.
    fn local_time(&self, ms: f64) -> f64 {
        let duration = self.times[self.times.len() - 1];
        if duration == 0.0 {
            return 0.0;
        }
        let active = (ms - self.delay).max(0.0);
        let cycle = duration + self.repeat_delay;
        let lap = lap_index(active, cycle);
        let iteration = if self.repeat == -1 {
            lap
        } else {
            lap.min(f64::from(self.repeat))
        };
        let local = (active - iteration * cycle).max(0.0).min(duration);
        let alternate = matches!(
            self.direction,
            Direction::Alternate | Direction::AlternateReverse
        );
        let reverse = matches!(
            self.direction,
            Direction::Reverse | Direction::AlternateReverse
        );
        // Keep Track.sampleAt's progress→duration evaluation order for parity.
        let progress = local / duration;
        (if reverse ^ (alternate && iteration % 2.0 == 1.0) {
            1.0 - progress
        } else {
            progress
        })
        .clamp(0.0, 1.0)
            * duration
    }

    fn sample_into(&self, ms: f64, output: &mut [f64]) {
        let time = self.local_time(ms);
        let last = self.times.len() - 1;
        let endpoint = if last == 0 || time <= self.times[0] {
            Some(0)
        } else if time >= self.times[last] {
            Some(last)
        } else {
            None
        };
        if let Some(key) = endpoint {
            output.copy_from_slice(&self.values[key * self.width..(key + 1) * self.width]);
            return;
        }
        // Lower bound preserves first-ending-segment behavior at duplicate keys.
        let to = self.times.partition_point(|&at| at < time);
        let from = to - 1;
        let span = self.times[to] - self.times[from];
        let progress = if span <= 0.0 {
            1.0
        } else {
            (time - self.times[from]) / span
        };
        let eased = self.curves[from].sample(progress.clamp(0.0, 1.0));
        for (channel, value) in output.iter_mut().enumerate() {
            let start = self.values[from * self.width + channel];
            let end = self.values[to * self.width + channel];
            *value = start + (end - start) * eased;
        }
    }
}

pub struct NumericPlan {
    tracks: Vec<CompiledTrack>,
    output: Vec<f64>,
    key_scalars: usize,
}

impl NumericPlan {
    pub fn from_bytes(bytes: &[u8]) -> Result<Self, Error> {
        Ok(Self::new(Plan::from_bytes(bytes)?))
    }

    #[cfg(feature = "json")]
    pub fn from_json(json: &str) -> Result<Self, Error> {
        Ok(Self::new(Plan::from_json(json)?))
    }

    /// Validate a directly constructed plan, then compile it.
    pub fn compile(plan: Plan) -> Result<Self, Error> {
        Ok(Self::new(plan.validate()?))
    }

    /// Compile an already validated plan. Infallible: validation happened exactly once.
    pub fn new(valid: ValidPlan) -> Self {
        let (plan, shape) = valid.into_parts();
        let mut offset = 0;
        let tracks = plan
            .tracks
            .into_iter()
            .map(|track| {
                let width = track.values[0].len();
                let compiled = CompiledTrack {
                    times: track.times,
                    values: track.values.into_iter().flatten().collect(),
                    curves: track.easings.into_iter().map(Curve::compile).collect(),
                    width,
                    delay: track.delay,
                    repeat: track.repeat,
                    repeat_delay: track.repeat_delay,
                    direction: track.direction,
                    output_offset: offset,
                };
                offset += width;
                compiled
            })
            .collect();
        let mut compiled = Self {
            tracks,
            output: vec![0.0; shape.output_scalars],
            key_scalars: shape.key_scalars,
        };
        compiled.sample_checked(0.0);
        compiled
    }

    pub fn sample(&mut self, milliseconds: f64) -> Result<(), Error> {
        if !milliseconds.is_finite() || milliseconds.abs() > 1e15 {
            return Err(Error::new(
                "INVALID_TIME",
                "sample time must be finite milliseconds with magnitude <=1e15",
            ));
        }
        self.sample_checked(milliseconds);
        Ok(())
    }

    fn sample_checked(&mut self, milliseconds: f64) {
        for track in &self.tracks {
            track.sample_into(
                milliseconds,
                &mut self.output[track.output_offset..track.output_offset + track.width],
            );
        }
    }

    /// Borrowed until the next sample or plan destruction. Wasm hosts also track memory growth.
    pub fn values(&self) -> &[f64] {
        &self.output
    }
    pub fn key_scalars(&self) -> usize {
        self.key_scalars
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn lap_index_snaps_boundaries_within_float_error_and_floors_otherwise() {
        // Frame 35 of a 5-frame loop at 24 fps: the quotient is 6.999999999999999.
        let frame = 1000.0 / 24.0;
        assert_eq!(lap_index(35.0 * frame, 5.0 * frame), 7.0);
        assert_eq!(lap_index(34.0 * frame, 5.0 * frame), 6.0);
        // Frame 260 of a 20-frame loop at 30 fps: the quotient rounds up to 13 by itself.
        let frame = 1000.0 / 30.0;
        assert_eq!(lap_index(260.0 * frame, 20.0 * frame), 13.0);
        assert_eq!(lap_index(0.0, 100.0), 0.0);
        assert_eq!(lap_index(99.999, 100.0), 0.0);
        assert_eq!(lap_index(100.0, 100.0), 1.0);
        assert_eq!(lap_index(149.9, 100.0), 1.0);
        assert_eq!(lap_index(150.0, 100.0), 1.0);
        // Halves are not boundaries.
        assert_eq!(lap_index(250.0, 100.0), 2.0);
        // An infinite quotient (subnormal cycle) stays infinite instead of becoming NaN.
        assert_eq!(lap_index(1e15, f64::from_bits(1)), f64::INFINITY);
    }

    #[test]
    fn spring_regimes_follow_the_damping_ratio() {
        assert!(matches!(
            Spring::new(170.0, 26.0, 1.0),
            Spring::Under { .. }
        ));
        assert!(matches!(
            Spring::new(100.0, 20.0, 1.0),
            Spring::Critical { .. }
        ));
        assert!(matches!(Spring::new(100.0, 60.0, 1.0), Spring::Over { .. }));
        // Overdamped response is monotonic and slower than the critical one.
        let over = Spring::new(100.0, 60.0, 1.0);
        let critical = Spring::new(100.0, 20.0, 1.0);
        let mut previous = 0.0;
        for step in 1..=20 {
            let t = f64::from(step) / 20.0;
            let value = over.response(t);
            assert!(value > previous && value < critical.response(t));
            previous = value;
        }
    }
}
