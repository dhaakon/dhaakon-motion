import { TransportOutput, Timeline, TimelinePosition, TimeInput } from '@dhaakon/motion';

/** Byte-array builders for the common Channel Voice messages. */
declare const midi: {
    noteOn(note: number, velocity?: number, channel?: number): number[];
    noteOff(note: number, channel?: number): number[];
    cc(controller: number, value: number, channel?: number): number[];
    programChange(program: number, channel?: number): number[];
};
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
declare function midiOutput(port: Pick<MIDIOutput, 'send'>, options?: {
    name?: string;
}): TransportOutput;
/**
 * Adds a pair of cues to `timeline`: a note-on at `at`, and a note-off `duration` later
 * (default: at the same instant, which is enough to trigger a one-shot sound).
 *
 * Both times are resolved to milliseconds when this is called, at the frame rate `timeline` has
 * then. If you author in frames or timecode, give the timeline its `frameRate` (or its
 * `Transport`) before adding notes.
 */
declare function noteCue(timeline: Timeline, at: TimelinePosition, note: number, options?: {
    velocity?: number;
    duration?: TimeInput;
    channel?: number;
}): Timeline;

export { midi, midiOutput, noteCue };
