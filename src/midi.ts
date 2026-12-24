import {
  parseTime,
  type CueEvent,
  type Timeline,
  type TimelinePosition,
  type TimeInput,
  type Transport,
  type TransportOutput,
} from '@dhaakon/motion';

/** Byte-array builders for the common Channel Voice messages. */
export const midi = {
  noteOn(note: number, velocity = 100, channel = 0): number[] {
    return [0x90 | (channel & 0x0f), note & 0x7f, velocity & 0x7f];
  },
  noteOff(note: number, channel = 0): number[] {
    return [0x80 | (channel & 0x0f), note & 0x7f, 0];
  },
  cc(controller: number, value: number, channel = 0): number[] {
    return [0xb0 | (channel & 0x0f), controller & 0x7f, value & 0x7f];
  },
  programChange(program: number, channel = 0): number[] {
    return [0xc0 | (channel & 0x0f), program & 0x7f];
  },
};

const NOTE_OFF = 0x80;
const NOTE_ON = 0x90;
const CONTROL_CHANGE = 0xb0;

/**
 * Split a cue's bytes into the messages they hold, so each note can be followed on its own.
 * Channel Voice messages are sized by their status byte; anything else (a system message, data
 * with no status byte in front) is kept whole.
 */
function splitMessages(bytes: ArrayLike<number>): number[][] {
  const messages: number[][] = [];
  for (let index = 0; index < bytes.length;) {
    const kind = bytes[index] & 0xf0;
    const size =
      kind < 0x80 || kind === 0xf0 ? bytes.length - index : kind === 0xc0 || kind === 0xd0 ? 2 : 3;
    messages.push(Array.prototype.slice.call(bytes, index, index + size));
    index += size;
  }
  return messages;
}

/**
 * Routes cue payloads shaped `{ midi: number[] }` to a Web MIDI output port, in the order the
 * cues fired, and keeps count of the notes it has turned on so that none is left sounding.
 *
 * - Played forwards, a cue's bytes are sent as they are.
 * - Notes are not played backwards. Crossing a note-on backwards means the playhead is leaving
 *   that note, so its note-off is sent instead; crossing a note-off backwards sends nothing.
 *   Other messages (controllers, program changes) are sent in either direction.
 * - Every note still on is released, with a note-off, when the transport stops playing
 *   (pause, stop, reaching the end), when it is detached, and when a `Transport` loop wraps.
 *   Resuming inside a note does not start it again.
 * - A seek releases the notes that were on before it. If the seek itself crosses a note-on
 *   forwards while playing, the playhead has landed inside that note and it is left to sound
 *   until its note-off. Seeking backwards into the middle of a note does not start it.
 * - A note-on is only sent while the transport is playing: scrubbing a parked transport across
 *   notes is silent, since nothing would come along to end them.
 */
export function midiOutput(
  port: Pick<MIDIOutput, 'send'>,
  options: { name?: string } = {},
): TransportOutput {
  /** Note-ons still owed a note-off, counted per `channel << 7 | note` from the bytes sent. */
  const sounding = new Map<number, number>();
  /** Notes started by the latest tick. A seek's own tick comes just before its `onSeek`, and these are the notes it landed in. */
  const fresh = new Set<number>();
  let owner: Transport | undefined;
  let stopListening: (() => void) | undefined;
  /** Set when the transport's loop wraps, for the tick that reports it. */
  let wrapped = false;

  const send = (message: number[]) => {
    const kind = message[0] & 0xf0;
    const channel = message[0] & 0x0f;
    const key = (channel << 7) | (message[1] & 0x7f);
    if (kind === NOTE_ON && message[2] > 0) {
      sounding.set(key, (sounding.get(key) ?? 0) + 1);
      fresh.add(key);
    } else if (kind === NOTE_ON || kind === NOTE_OFF) {
      // A note-on with velocity 0 is a note-off.
      const left = (sounding.get(key) ?? 0) - 1;
      if (left > 0) sounding.set(key, left);
      else sounding.delete(key);
    } else if (kind === CONTROL_CHANGE && (message[1] === 120 || message[1] >= 123)) {
      // All Sound Off, All Notes Off and the mode changes that imply it: the device has let go of the channel.
      for (const held of [...sounding.keys()]) if (held >> 7 === channel) sounding.delete(held);
    }
    port.send(message, globalThis.performance?.now?.());
  };

  /** Send a note-off for every note that is on, other than those in `keep`. */
  const release = (keep?: ReadonlySet<number>) => {
    for (const [key, count] of [...sounding]) {
      if (keep?.has(key)) continue;
      // One for each note-on: a device that stacks repeated notes needs them all.
      for (let sent = 0; sent < count; sent += 1) send(midi.noteOff(key & 0x7f, key >> 7));
    }
  };

  const route = (cue: CueEvent) => {
    const bytes = (cue.payload as { midi?: ArrayLike<number> } | null | undefined)?.midi;
    if (!bytes) return;
    for (const message of splitMessages(bytes)) {
      const kind = message[0] & 0xf0;
      const starts = kind === NOTE_ON && message[2] > 0;
      const ends = kind === NOTE_OFF || (kind === NOTE_ON && !starts);
      if (cue.direction < 0) {
        // Backwards, the two ends of a note swap roles: its note-on is where the playhead leaves it.
        if (starts) send(midi.noteOff(message[1], message[0] & 0x0f));
        else if (!ends) send(message);
      } else if (!starts || !owner || owner.state === 'playing') {
        send(message);
      }
    }
  };

  return {
    name: options.name ?? 'midi',
    supportsOffline: false,
    onAttach(transport) {
      owner = transport;
      stopListening = transport.onLoop(() => {
        wrapped = true;
      });
    },
    onTick(info) {
      fresh.clear();
      const cues = info.cues ?? [];
      let index = 0;
      if (wrapped) {
        wrapped = false;
        // Cues crossed on the way to the loop point fired in an earlier render of this tick and
        // carry that render's frame. A note still on once they are sent runs past the loop point,
        // where its note-off will never be reached.
        while (index < cues.length && cues[index].frame !== info) route(cues[index++]);
        release();
      }
      while (index < cues.length) route(cues[index++]);
    },
    onStateChange(state) {
      if (state !== 'playing') release();
    },
    onSeek() {
      release(fresh);
    },
    onDetach() {
      release();
      stopListening?.();
      stopListening = undefined;
      owner = undefined;
      wrapped = false;
    },
  };
}

/**
 * Adds a pair of cues to `timeline`: a note-on at `at`, and a note-off `duration` later
 * (default: at the same instant, which is enough to trigger a one-shot sound).
 *
 * Both times are resolved to milliseconds when this is called, at the frame rate `timeline` has
 * then. If you author in frames or timecode, give the timeline its `frameRate` (or its
 * `Transport`) before adding notes.
 */
export function noteCue(
  timeline: Timeline,
  at: TimelinePosition,
  note: number,
  options: { velocity?: number; duration?: TimeInput; channel?: number } = {},
): Timeline {
  const velocity = options.velocity ?? 100;
  const channel = options.channel ?? 0;
  const onMs = timeline.explain(at).ms;
  const durationMs = options.duration != null ? parseTime(options.duration, timeline.frameRate) : 0;
  timeline.cue(`note${note}-on`, onMs, () => {}, {
    payload: { midi: midi.noteOn(note, velocity, channel) },
  });
  timeline.cue(`note${note}-off`, onMs + durationMs, () => {}, {
    payload: { midi: midi.noteOff(note, channel) },
  });
  return timeline;
}
