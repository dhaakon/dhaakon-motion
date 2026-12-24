import { readFileSync } from 'node:fs';
import { describe, test, expect } from 'vitest';
import { Timeline, Transport, type TransportOptions } from '@dhaakon/motion';
import { createTestScheduler, fakeMidiPort } from '@dhaakon/motion/testing';
import { midi, midiOutput, noteCue } from '@dhaakon/motion/midi';

const ON = midi.noteOn(60, 90);
const OFF = midi.noteOff(60);

/** A root built by `build`, on a transport with a MIDI output attached to a fake port. */
function rig(build: (timeline: Timeline) => void, options: Pick<TransportOptions, 'duration' | 'loop'> = {}) {
  const { driver, scheduler: loop } = createTestScheduler();
  const timeline = new Timeline();
  build(timeline);
  const transport = new Transport({ scheduler: loop, root: timeline, duration: 1000, ...options });
  const port = fakeMidiPort();
  const detach = transport.attach(midiOutput(port));
  return { driver, timeline, transport, port, detach, sent: () => port.sent.map((message) => message.data) };
}

/** Middle C from 100ms to 300ms. */
const oneNote = (timeline: Timeline) => { noteCue(timeline, 100, 60, { velocity: 90, duration: 200 }); };
const isNoteOn = (data: number[]) => (data[0] & 0xf0) === 0x90 && data[2] > 0;

test('midi byte builders produce the expected status/data bytes', () => {
  expect(midi.noteOn(60, 100, 0)).toEqual([0x90, 60, 100]);
  expect(midi.noteOff(60, 0)).toEqual([0x80, 60, 0]);
  expect(midi.cc(7, 127, 1)).toEqual([0xb1, 7, 127]);
  expect(midi.programChange(5, 2)).toEqual([0xc2, 5]);
});

test('noteCue emits a note-on and a note-off, duration apart', () => {
  const { driver, transport, sent } = rig(oneNote, { duration: 400 });
  transport.play();
  driver.step(110);
  expect(sent()).toEqual([ON]);
  driver.step(305);
  expect(sent()).toEqual([ON, OFF]);
});

test('noteCue accepts time literals for the position and the duration', () => {
  const timeline = new Timeline({ frameRate: 24 });
  noteCue(timeline, '00:00:01:00', 60, { duration: '12f' });
  expect(timeline.cues).toEqual([{ name: 'note60-on', time: 1000 }, { name: 'note60-off', time: 1500 }]);
});

test('cue payload routing ignores cues without a `midi` payload', () => {
  const { driver, transport, port } = rig((timeline) => {
    timeline.cue('not-midi', 50, () => {}, { payload: { signal: { type: 'dmx' } } });
    timeline.cue('no-payload', 60, () => {});
  }, { duration: 100 });
  transport.play();
  driver.step(70);
  expect(port.sent).toEqual([]);
});

test('several cues in one tick are sent in the order they fired', () => {
  const { driver, transport, port, sent } = rig((timeline) => {
    timeline.cue('a', 10, () => {}, { payload: { midi: midi.noteOn(60) } });
    timeline.cue('b', 10, () => {}, { payload: { midi: midi.noteOn(64) } });
    timeline.cue('c', 15, () => {}, { payload: { midi: midi.cc(7, 100) } });
  }, { duration: 100 });
  transport.play();
  driver.step(20);
  expect(sent()).toEqual([midi.noteOn(60), midi.noteOn(64), midi.cc(7, 100)]);
  const stamps = port.sent.map((message) => message.timestamp ?? 0);
  expect(stamps).toEqual([...stamps].sort((a, b) => a - b));
});

// Nothing used to end a note but its own note-off cue, and crossing that cue backwards started the note.
describe('notes are never left sounding', () => {
  test('pausing mid-note sends its note-off', () => {
    const { driver, transport, port, sent } = rig(oneNote);
    transport.play();
    driver.step(150);
    expect(port.notesOn).toEqual([[0, 60]]);
    transport.pause();
    expect(sent()).toEqual([ON, OFF]);
    expect(port.notesOn).toEqual([]);
  });

  test('stopping mid-note sends its note-off', () => {
    const { driver, transport, sent } = rig(oneNote);
    transport.play();
    driver.step(150);
    transport.stop();
    expect(sent()).toEqual([ON, OFF]);
  });

  test('reaching the end of the transport mid-note sends its note-off', () => {
    const { driver, transport, sent } = rig(oneNote, { duration: 200 });
    transport.play();
    driver.step(250);
    expect(transport.state).toBe('finished');
    expect(sent()).toEqual([ON, OFF]);
  });

  test('detaching the output, or disposing of the transport, mid-note sends its note-off', () => {
    const detached = rig(oneNote);
    detached.transport.play();
    detached.driver.step(150);
    detached.detach();
    expect(detached.sent()).toEqual([ON, OFF]);

    const disposed = rig(oneNote);
    disposed.transport.play();
    disposed.driver.step(150);
    disposed.transport.dispose();
    expect(disposed.sent()).toEqual([ON, OFF]);
  });

  test('a seek releases the note that was on, whether or not the seek fires cues', () => {
    const within = rig(oneNote);
    within.transport.play();
    within.driver.step(150);
    within.transport.seek(200); // still inside the note: no cue is crossed
    expect(within.sent()).toEqual([ON, OFF]);

    const skipping = rig(oneNote);
    skipping.transport.play();
    skipping.driver.step(150);
    skipping.transport.seek(500, { cues: 'skip' }); // past the note-off, which is never crossed
    expect(skipping.sent()).toEqual([ON, OFF]);

    const firing = rig(oneNote);
    firing.transport.play();
    firing.driver.step(150);
    firing.transport.seek(500); // the note-off cue itself fires: one note-off, not two
    expect(firing.sent()).toEqual([ON, OFF]);
  });

  test('scrubbing backwards out of a note while playing ends it, and does not start it again', () => {
    const { driver, transport, port, sent } = rig(oneNote);
    transport.play();
    driver.step(150);
    transport.seek(50); // back across the note-on: the playhead has left the note
    expect(sent()).toEqual([ON, OFF]);
    expect(port.notesOn).toEqual([]);
  });

  test('scrubbing backwards over a whole note sends no note-on', () => {
    const { driver, transport, port, sent } = rig(oneNote);
    transport.play();
    driver.step(350);
    expect(sent()).toEqual([ON, OFF]);
    transport.seek(50); // back across the note-off, then the note-on
    expect(sent().slice(2).some(isNoteOn)).toBe(false);
    expect(port.notesOn).toEqual([]);
  });

  test('playing in reverse across a note never starts it', () => {
    const { driver, transport, port, sent } = rig(oneNote);
    transport.seek(500, { cues: 'skip' });
    transport.setRate(-1).play();
    driver.step(250); // 250ms: inside the note, having crossed its note-off backwards
    expect(sent()).toEqual([]);
    driver.step(450); // 50ms: out past its note-on
    expect(sent().some(isNoteOn)).toBe(false);
    expect(port.notesOn).toEqual([]);
  });

  test('scrubbing a parked transport across notes never starts one', () => {
    const { transport, port, sent } = rig(oneNote);
    transport.seek(150); // forwards into the note, while idle
    expect(sent()).toEqual([]);
    transport.seek(400);
    transport.seek(0);
    transport.play();
    transport.pause();
    transport.seek(150);
    expect(sent().some(isNoteOn)).toBe(false);
    expect(port.notesOn).toEqual([]);
  });

  test('a seek while playing that lands inside a note lets it sound until its note-off', () => {
    const { driver, transport, port, sent } = rig(oneNote);
    transport.play();
    driver.step(50);
    transport.seek(150); // forwards across the note-on
    expect(sent()).toEqual([ON]);
    expect(port.notesOn).toEqual([[0, 60]]);
    driver.step(250); // 200ms after the seek: the playhead is at 350ms
    expect(sent()).toEqual([ON, OFF]);
  });

  test('a note that runs past a transport loop point is released when the loop wraps', () => {
    const { driver, transport, port, sent } = rig(oneNote, { loop: [0, 200] }); // the note-off at 300ms is never reached
    transport.play();
    driver.step(150);
    expect(sent()).toEqual([ON]);
    driver.step(250); // wrapped: the playhead is at 50ms
    expect(sent()).toEqual([ON, OFF]);
    driver.step(350); // 150ms on the second lap: the note starts again
    expect(sent()).toEqual([ON, OFF, ON]);
    driver.step(450);
    expect(sent()).toEqual([ON, OFF, ON, OFF]);
    expect(port.notesOn).toEqual([]);
  });

  test('a note started in the same tick as the wrap is released too, and one started just after it is kept', () => {
    const before = rig((timeline) => { noteCue(timeline, 190, 60, { velocity: 90, duration: 200 }); }, { loop: [0, 200] });
    before.transport.play();
    before.driver.step(150);
    before.driver.step(250); // crosses the note-on at 190ms and the loop point in one tick
    expect(before.sent()).toEqual([ON, OFF]);

    const after = rig((timeline) => { noteCue(timeline, 10, 60, { velocity: 90, duration: 100 }); }, { loop: [0, 200] });
    after.transport.play();
    after.driver.step(150);
    expect(after.sent()).toEqual([ON, OFF]);
    after.driver.step(215); // wraps to 15ms, crossing the note-on at 10ms on the new lap
    expect(after.sent()).toEqual([ON, OFF, ON]);
    expect(after.port.notesOn).toEqual([[0, 60]]);
  });

  test('notes are tracked per channel and note number, from the bytes sent', () => {
    const { driver, transport, port, sent } = rig((timeline) => {
      timeline.cue('chord', 10, () => {}, { payload: { midi: [...midi.noteOn(60, 80, 0), ...midi.noteOn(60, 80, 1), ...midi.noteOn(64, 80, 1)] } });
      timeline.cue('running-off', 20, () => {}, { payload: { midi: [0x91, 64, 0] } }); // note-on, velocity 0: a note-off
      timeline.cue('volume', 30, () => {}, { payload: { midi: midi.cc(7, 100, 1) } });
    });
    transport.play();
    driver.step(50);
    expect(port.notesOn).toEqual([[0, 60], [1, 60]]);
    transport.pause();
    expect(sent().slice(-2)).toEqual([midi.noteOff(60, 0), midi.noteOff(60, 1)]);
    expect(port.notesOn).toEqual([]);
  });

  test('a note turned on twice is released twice', () => {
    const { driver, transport, sent } = rig((timeline) => {
      timeline.cue('first', 10, () => {}, { payload: { midi: ON } });
      timeline.cue('second', 20, () => {}, { payload: { midi: ON } });
    });
    transport.play();
    driver.step(50);
    transport.pause();
    expect(sent()).toEqual([ON, ON, OFF, OFF]);
  });

  test('All Notes Off on a channel means its notes need no release', () => {
    const { driver, transport, sent } = rig((timeline) => {
      timeline.cue('on', 10, () => {}, { payload: { midi: ON } });
      timeline.cue('panic', 20, () => {}, { payload: { midi: midi.cc(123, 0) } });
    });
    transport.play();
    driver.step(50);
    transport.pause();
    expect(sent()).toEqual([ON, midi.cc(123, 0)]);
  });

  test('other messages are sent in both directions, parked or playing', () => {
    const { transport, sent } = rig((timeline) => {
      timeline.cue('volume', 50, () => {}, { payload: { midi: midi.cc(7, 100) } });
      timeline.cue('patch', 60, () => {}, { payload: { midi: midi.programChange(5) } });
    });
    transport.seek(100);
    expect(sent()).toEqual([midi.cc(7, 100), midi.programChange(5)]);
    transport.seek(0);
    expect(sent()).toEqual([midi.cc(7, 100), midi.programChange(5), midi.programChange(5), midi.cc(7, 100)]);
  });
});

test('the adapter reaches the core only through the package entry, so a build shares one copy of the engine', () => {
  const source = readFileSync(new URL('../../src/midi.ts', import.meta.url), 'utf8');
  const imports = [...source.matchAll(/from\s+'([^']+)'/g)].map((match) => match[1]);
  expect(imports).toEqual(['@dhaakon/motion']);
});
