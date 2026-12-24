import { useEffect, useState } from 'react';
import { FrameScheduler, Timeline, Transport, Tween } from '@dhaakon/motion';
import { AudioClip, renderAudio } from '@dhaakon/motion/audio';
import { midiOutput, noteCue } from '@dhaakon/motion/midi';
import {
  ManualDriver,
  fakeAudioBuffer,
  fakeMidiPort,
  fakeOfflineAudioContext,
} from '@dhaakon/motion/testing';
import { control } from '../../components/Demo';
import { Exhibit, Figure } from './Exhibit';

const hex = (bytes: number[]) =>
  bytes.map((byte) => byte.toString(16).padStart(2, '0').toUpperCase()).join(' ');
const describe = (bytes: number[]) =>
  (bytes[0] & 0xf0) === 0x90 && bytes[2] > 0 ? 'note on' : 'note off';

/** Play into a one-second note, then pause in the middle of it. */
function pauseMidNote() {
  const driver = new ManualDriver();
  const scheduler = new FrameScheduler(driver);
  const port = fakeMidiPort();
  const timeline = new Timeline({ scheduler }).add(new Tween({ from: 0, to: 1, duration: 2000 }));
  noteCue(timeline, 100, 60, { duration: 1000 });
  const transport = new Transport({ root: timeline, scheduler });
  transport.attach(midiOutput(port as never));
  transport.play();
  driver.step(0);
  driver.step(500);
  const whilePlaying = port.sent.length;
  transport.pause();
  const log = port.sent.map((message, index) => ({
    bytes: hex(message.data),
    what: describe(message.data) + (index >= whilePlaying ? ' · sent by pause()' : ''),
  }));
  const sounding = port.notesOn.length;
  transport.dispose();
  return { log, sounding };
}

export function MidiExhibit() {
  const [run, setRun] = useState(() => pauseMidNote());
  return (
    <Exhibit
      kicker="13 / MIDI"
      title="Pausing ends the notes that are sounding"
      was="The output forwarded cue payloads and nothing else: pause or stop mid-note and the note-off never came. Scrubbing backwards over a note sent off, then on, and left it sounding."
      now="midiOutput tracks the notes that are on and releases them on pause, stop, finish, seek, detach and a loop wrap. A note-on crossed backwards ends the note."
    >
      <table className="rx-table">
        <thead>
          <tr>
            <th scope="col">BYTES SENT</th>
            <th scope="col">MEANING</th>
          </tr>
        </thead>
        <tbody>
          {run.log.map((entry, index) => (
            <tr key={index}>
              <th scope="row">{entry.bytes}</th>
              <td>{entry.what}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="rx-figures">
        <Figure label="NOTES STILL SOUNDING AFTER pause()" value={run.sounding} tone="good" />
        <Figure label="0.8" value="1, for ever" tone="bad" />
      </div>
      <div className="lab-controls">
        {control('Play 500 ms, then pause', () => setRun(pauseMidNote()), true)}
        <span>
          noteCue(timeline, 100, 60, {'{'} duration: 1000 {'}'})
        </span>
      </div>
    </Exhibit>
  );
}

interface ScheduledSource {
  startTime: number;
  startOffset: number;
  startDuration?: number;
}

export function AudioExhibit() {
  const [source, setSource] = useState<ScheduledSource | null>(null);
  useEffect(() => {
    let live = true;
    // A four-second clip at 0, exported from its middle.
    const context = fakeOfflineAudioContext();
    const clip = new AudioClip({ context: context as never, buffer: fakeAudioBuffer(4) as never });
    void renderAudio(new Timeline().add(clip, 0), context as never, { from: '2s' }).then(() => {
      if (live) setSource((context.sources[0] as ScheduledSource | undefined) ?? null);
    });
    return () => {
      live = false;
    };
  }, []);
  return (
    <Exhibit
      kicker="14 / AUDIO"
      title="An export starts where you asked"
      was="renderAudio from the middle of a clip started the clip from its beginning, and never ended a source at the clip's duration or at to. A clip added after the output was attached never played, and lookahead was documented but not implemented."
      now="Each source covers exactly the overlap of its clip with [from, to). The output follows the timeline's revision, schedules lookahead at the exact context time, and takes time literals."
    >
      <div className="rx-figures">
        <Figure label="0.8 · start(when, offset)" value="0 s, 0 s" tone="bad" />
        <Figure
          label="1.0 LIVE · start(when, offset, duration)"
          value={
            source
              ? `${source.startTime} s, ${source.startOffset} s, ${source.startDuration ?? '—'} s`
              : '…'
          }
          tone="good"
        />
      </div>
      <p className="rx-caption">
        renderAudio(timeline, context, {'{'} from: '2s' {'}'}) on a 4-second clip placed at 0.
      </p>
    </Exhibit>
  );
}
