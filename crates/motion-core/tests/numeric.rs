use motion_core::NumericPlan;
use motion_ir::{Direction, Easing, EasingKind, Plan, Track, VERSION};

/// `delay` here is the repeat delay; the leading `Track::delay` defaults to zero.
fn track(times: &[f64], values: &[f64], direction: Direction, repeat: i32, delay: f64) -> Track {
    Track {
        id: "fixture".into(),
        delay: 0.0,
        times: times.to_vec(),
        values: values.iter().map(|&v| vec![v]).collect(),
        easings: (1..times.len())
            .map(|_| Easing {
                kind: EasingKind::Linear,
                args: vec![],
            })
            .collect(),
        repeat,
        repeat_delay: delay,
        direction,
    }
}
fn compile(track: Track) -> NumericPlan {
    NumericPlan::compile(Plan {
        version: VERSION,
        tracks: vec![track],
    })
    .unwrap()
}
fn sample(plan: &mut NumericPlan, time: f64) -> f64 {
    plan.sample(time).unwrap();
    plan.values()[0]
}
fn close(actual: f64, expected: f64) {
    assert!(
        (actual - expected).abs() <= 1e-9 * expected.abs().max(1.0),
        "{actual} != {expected}"
    );
}

#[test]
fn scalar_random_access_and_retained_buffer() {
    let mut p = compile(track(
        &[0.0, 100.0],
        &[0.0, 10.0],
        Direction::Normal,
        0,
        0.0,
    ));
    let pointer = p.values().as_ptr();
    for (time, expected) in [
        (200.0, 10.0),
        (-5.0, 0.0),
        (50.0, 5.0),
        (25.0, 2.5),
        (100.0, 10.0),
    ] {
        close(sample(&mut p, time), expected);
        assert_eq!(p.values().as_ptr(), pointer);
    }
}

#[test]
fn concatenates_vector_tracks_in_authored_order() {
    let mut first = track(&[0.0, 100.0], &[0.0, 10.0], Direction::Normal, 0, 0.0);
    first.values = vec![vec![0.0, 20.0], vec![10.0, 40.0]];
    let mut second = track(&[0.0, 100.0], &[100.0, 200.0], Direction::Normal, 0, 0.0);
    second.id = "second".into();
    let mut p = NumericPlan::compile(Plan {
        version: VERSION,
        tracks: vec![first, second],
    })
    .unwrap();
    p.sample(50.0).unwrap();
    assert_eq!(p.values(), &[5.0, 30.0, 150.0]);
}

#[test]
fn repeat_delay_half_open_edges_and_all_directions() {
    for (direction, expected) in [
        (Direction::Normal, [0.0, 10.0, 0.0, 5.0, 10.0]),
        (Direction::Reverse, [10.0, 0.0, 10.0, 5.0, 0.0]),
        (Direction::Alternate, [0.0, 10.0, 10.0, 5.0, 0.0]),
        (Direction::AlternateReverse, [10.0, 0.0, 0.0, 5.0, 10.0]),
    ] {
        let mut p = compile(track(&[0.0, 100.0], &[0.0, 10.0], direction, 1, 20.0));
        for (time, value) in [0.0, 110.0, 120.0, 170.0, 1000.0].into_iter().zip(expected) {
            close(sample(&mut p, time), value);
        }
    }
}

#[test]
fn submillisecond_and_infinite_cycles_remain_finite() {
    let mut p = compile(track(&[0.0, 0.25], &[0.0, 1.0], Direction::Normal, 3, 0.0));
    close(sample(&mut p, 0.375), 0.5);
    let mut p = compile(track(
        &[0.0, 0.25],
        &[0.0, 1.0],
        Direction::Alternate,
        -1,
        0.0,
    ));
    close(sample(&mut p, 0.3125), 0.75);
    close(sample(&mut p, 0.5), 0.0);
    let mut p = compile(track(
        &[0.0, f64::from_bits(1)],
        &[0.0, 1.0],
        Direction::Alternate,
        -1,
        0.0,
    ));
    assert!(sample(&mut p, 1e15).is_finite());
}

#[test]
fn zero_duration_single_key_and_duplicate_key_contracts() {
    for repeat in [-1, 0, 1, 2] {
        let mut p = compile(track(
            &[0.0, 0.0],
            &[5.0, 10.0],
            Direction::AlternateReverse,
            repeat,
            0.0,
        ));
        assert_eq!(sample(&mut p, 100.0), 5.0);
    }
    let mut p = compile(track(
        &[0.0, 5.0, 5.0, 10.0],
        &[0.0, 10.0, 20.0, 30.0],
        Direction::Normal,
        0,
        0.0,
    ));
    close(sample(&mut p, 5.0), 10.0);
    close(sample(&mut p, 7.5), 25.0);
    let mut p = compile(track(&[100.0], &[42.0], Direction::Reverse, -1, 20.0));
    close(sample(&mut p, -100.0), 42.0);
    close(sample(&mut p, 999.0), 42.0);
}

#[test]
fn rejects_invalid_sample_without_changing_output() {
    let mut p = compile(track(&[0.0, 100.0], &[0.0, 1.0], Direction::Normal, 0, 0.0));
    p.sample(25.0).unwrap();
    for time in [
        f64::NAN,
        f64::INFINITY,
        f64::NEG_INFINITY,
        1e15 + 1.0,
        -1e15 - 1.0,
    ] {
        assert!(p.sample(time).is_err());
        assert_eq!(p.values(), &[0.25]);
    }
    assert!(p.sample(1e15).is_ok());
    assert!(p.sample(-1e15).is_ok());
}

#[test]
fn builtins_and_parameterized_easings_have_known_samples() {
    for (kind, args, expected) in [
        (EasingKind::Linear, vec![], 0.25),
        (EasingKind::EaseInQuad, vec![], 0.0625),
        (EasingKind::EaseOutQuad, vec![], 0.4375),
        (EasingKind::EaseInOutQuad, vec![], 0.125),
        (EasingKind::EaseInCubic, vec![], 0.015625),
        (EasingKind::EaseOutCubic, vec![], 0.578125),
        (EasingKind::EaseInOutCubic, vec![], 0.0625),
        (EasingKind::EaseInQuart, vec![], 0.00390625),
        (EasingKind::EaseOutQuart, vec![], 0.68359375),
        (EasingKind::EaseInOutQuart, vec![], 0.03125),
        (EasingKind::EaseOutBack, vec![], 0.8174096875000002),
        (EasingKind::Steps, vec![3.0, 0.0], 0.0),
        (EasingKind::Steps, vec![3.0, 1.0], 1.0 / 3.0),
        (
            EasingKind::CubicBezier,
            vec![0.0, 0.0, 1.0, 1.0],
            0.2500041658372538,
        ),
        // The library's default `dhaakon` curve is authored as this Bezier.
        (
            EasingKind::CubicBezier,
            vec![0.16, 1.0, 0.3, 1.0],
            0.8256465404263054,
        ),
        // Underdamped, critically damped and overdamped springs.
        (
            EasingKind::Spring,
            vec![170.0, 26.0, 1.0],
            0.8377453226552745,
        ),
        (
            EasingKind::Spring,
            vec![100.0, 20.0, 1.0],
            0.7130586057331392,
        ),
        (
            EasingKind::Spring,
            vec![100.0, 60.0, 1.0],
            0.40387821779201116,
        ),
    ] {
        let mut t = track(&[0.0, 100.0], &[0.0, 1.0], Direction::Normal, 0, 0.0);
        t.easings[0] = Easing { kind, args };
        let mut p = compile(t);
        close(sample(&mut p, 25.0), expected);
    }
}

#[test]
fn bounded_springs_are_finite_across_parameter_extremes() {
    for args in [
        vec![170.0, 26.0, 1.0],
        vec![1e-6, 0.0, 1e6],
        vec![1e6, 1e6, 1e-6],
        vec![1e-6, 1e6, 1e6],
    ] {
        let mut t = track(&[0.0, 100.0], &[-1e100, 1e100], Direction::Normal, 0, 0.0);
        t.easings[0] = Easing {
            kind: EasingKind::Spring,
            args,
        };
        let mut p = compile(t);
        for time in [0.0, 1.0, 25.0, 50.0, 99.0, 100.0] {
            assert!(sample(&mut p, time).is_finite());
        }
    }
}

#[test]
fn empty_plan_has_an_empty_output() {
    let mut p = NumericPlan::compile(Plan {
        version: VERSION,
        tracks: vec![],
    })
    .unwrap();
    p.sample(42.0).unwrap();
    assert!(p.values().is_empty());
}

#[cfg(feature = "json")]
#[test]
fn binary_and_json_creation_sample_identically() {
    use motion_ir::BINARY_VERSION;
    let mut fixture = track(
        &[0.0, 0.25],
        &[-2.0, 8.0],
        Direction::AlternateReverse,
        -1,
        0.125,
    );
    fixture.delay = 0.0625;
    let descriptor = Plan {
        version: VERSION,
        tracks: vec![fixture],
    };
    let mut json = NumericPlan::from_json(&serde_json::to_string(&descriptor).unwrap()).unwrap();
    let mut bytes = b"DHM2".to_vec();
    bytes.extend(BINARY_VERSION.to_le_bytes());
    bytes.extend(1u32.to_le_bytes());
    bytes.extend(7u32.to_le_bytes());
    bytes.extend(b"fixture");
    bytes.extend(1u32.to_le_bytes());
    bytes.extend(2u32.to_le_bytes());
    bytes.extend((-1i32).to_le_bytes());
    bytes.extend(0.0625f64.to_le_bytes()); // delay
    bytes.extend(0.125f64.to_le_bytes()); // repeatDelay
    bytes.push(3);
    for value in [0.0f64, 0.25, -2.0, 8.0] {
        bytes.extend(value.to_le_bytes());
    }
    bytes.extend([0, 0]); // linear, no arguments
    let mut binary = NumericPlan::from_bytes(&bytes).unwrap();
    for time in [-1.0, 0.0, 0.0625, 0.25, 0.375, 0.4375, 1e15, 0.125] {
        json.sample(time).unwrap();
        binary.sample(time).unwrap();
        assert_eq!(json.values(), binary.values());
    }
}

#[test]
fn frame_aligned_lap_boundaries_start_the_next_lap_for_finite_and_infinite_repeats() {
    // At sample frame k*N of an N-frame loop the playhead is at the start of lap k,
    // whichever way the float quotient happens to round.
    for fps in [24.0, 30.0, 60.0, 30000.0 / 1001.0, 24000.0 / 1001.0] {
        let frame = 1000.0 / fps;
        for frames in [1.0, 2.0, 5.0, 12.0, 20.0, 48.0] {
            for repeat in [-1, 1000] {
                let mut p = compile(track(
                    &[0.0, frames * frame],
                    &[0.0, 100.0],
                    Direction::Normal,
                    repeat,
                    0.0,
                ));
                for lap in 1..=200 {
                    let value = sample(&mut p, f64::from(lap) * frames * frame);
                    assert!(
                        value < 1e-6,
                        "fps {fps}, {frames}-frame loop, lap {lap}, repeat {repeat}: {value}"
                    );
                }
            }
        }
    }
    // The two cases that used to disagree with the JavaScript Track.
    let mut p = compile(track(
        &[0.0, 20.0 * 1000.0 / 30.0],
        &[0.0, 100.0],
        Direction::Normal,
        -1,
        0.0,
    ));
    assert!(sample(&mut p, 260.0 * 1000.0 / 30.0) < 1e-6);
    let mut p = compile(track(
        &[0.0, 5.0 * 1000.0 / 24.0],
        &[0.0, 100.0],
        Direction::Normal,
        -1,
        0.0,
    ));
    assert!(sample(&mut p, 35.0 * 1000.0 / 24.0) < 1e-6);
}

#[test]
fn alternate_laps_fold_at_frame_aligned_boundaries_without_a_jump() {
    let frame = 1000.0 / 30.0;
    let mut p = compile(track(
        &[0.0, 20.0 * frame],
        &[0.0, 100.0],
        Direction::Alternate,
        -1,
        0.0,
    ));
    for lap in 1..=200 {
        let expected = if lap % 2 == 1 { 100.0 } else { 0.0 };
        close(sample(&mut p, f64::from(lap) * 20.0 * frame), expected);
    }
}

#[test]
fn delay_holds_the_first_lap_start_state_then_shifts_every_lap() {
    for (direction, held) in [
        (Direction::Normal, 0.0),
        (Direction::Reverse, 10.0),
        (Direction::Alternate, 0.0),
        (Direction::AlternateReverse, 10.0),
    ] {
        let mut t = track(&[0.0, 100.0], &[0.0, 10.0], direction, 1, 20.0);
        t.delay = 50.0;
        let mut p = compile(t);
        for time in [-10.0, 0.0, 25.0, 50.0] {
            close(sample(&mut p, time), held);
        }
    }
    let mut t = track(&[0.0, 100.0], &[0.0, 10.0], Direction::Normal, 1, 20.0);
    t.delay = 50.0;
    let mut p = compile(t);
    // delay 50, lap 0 at 50..150, repeat delay 150..170, lap 1 at 170..270.
    for (time, expected) in [
        (75.0, 2.5),
        (150.0, 10.0),
        (160.0, 10.0),
        (170.0, 0.0),
        (220.0, 5.0),
        (270.0, 10.0),
        (5000.0, 10.0),
    ] {
        close(sample(&mut p, time), expected);
    }
}

#[test]
fn rejects_descriptors_from_other_ir_versions() {
    for version in [1, 3] {
        let error = NumericPlan::compile(Plan {
            version,
            tracks: vec![],
        })
        .err()
        .unwrap();
        assert_eq!(error.code, "VERSION_MISMATCH");
    }
}
