import { useEffect, useRef, useState } from 'react';
import {
  Marker,
  Transport,
  Tween,
  motion,
  useMotionValue,
  useMotionValueState,
  useTransport,
  useTransportState,
} from '@dhaakon/motion/react';
import type { MotionValue } from '@dhaakon/motion';
import { control } from '../../components/Demo';
import { Choice, Exhibit, Figure } from './Exhibit';

const STOPS = [0, 80, 160, 240] as const;

export function RetargetExhibit() {
  const [x, setX] = useState<(typeof STOPS)[number]>(0);
  return (
    <Exhibit
      kicker="11 / REACT"
      title="A new target continues from where the element is"
      was="Changing animate from x: 80 to x: 160 jumped back to 0 first: a transform cannot be read off the element, and the component had forgotten what it wrote. An easing function written inline restarted the animation on every render."
      now="The component keeps what it has written and starts from there. Inline easing functions and callbacks are read through the latest render, so their identity restarts nothing."
    >
      <div className="rx-rail">
        <motion.div
          className="rx-puck"
          animate={{ x }}
          transition={{ duration: 700, easing: (progress) => 1 - (1 - progress) ** 3 }}
        />
      </div>
      <div className="rx-controls">
        <Choice
          label="animate={{ x }}"
          options={STOPS}
          value={x}
          onChange={setX}
          format={(stop) => `${stop}px`}
        />
      </div>
      <p className="rx-caption">
        Click a new stop while it is still moving. The easing here is an arrow function written
        inline in JSX.
      </p>
    </Exhibit>
  );
}

function Lane({ label, value }: { label: string; value: MotionValue<number> }) {
  const progress = useMotionValueState(value);
  return (
    <div>
      <small>{label}</small>
      <div className="rx-bar" style={{ ['--p' as string]: progress }} />
    </div>
  );
}

function Layout() {
  const transport = useTransport();
  const { state, duration, rate } = useTransportState();
  const starts = transport.root.items.map((entry) => Math.round(entry.start));
  return (
    <div className="rx-figures">
      <Figure label="STATE" value={state.toUpperCase()} />
      <Figure label="DURATION · FROM THE HOOK" value={`${Math.round(duration)} ms`} tone="good" />
      <Figure label="ITEM STARTS" value={starts.length ? starts.join(' · ') : '—'} />
      <Figure label="RATE" value={`${rate}×`} />
    </div>
  );
}

export function DeclarativeExhibit() {
  const first = useMotionValue(0);
  const second = useMotionValue(0);
  const [paused, setPaused] = useState(true);
  const [rate, setRate] = useState<0.5 | 1 | 2>(1);
  const [loop, setLoop] = useState(true);
  return (
    <Exhibit
      wide
      kicker="10 / REACT"
      title="Declarative timelines that follow their props"
      was={`<Tween at="drop"> beside <Marker name="drop"> threw inside a microtask, outside any error boundary, and left the composition empty. rate and loop were read once. useTransportState().duration stayed 0 until something else changed.`}
      now="Registrations replay in JSX order, a failed rebuild reaches the nearest error boundary, rate and loop are live, and the hook reports the duration as soon as children register."
    >
      <Transport paused={paused} rate={rate} loop={loop}>
        <Marker name="drop" at="600ms" />
        <Tween target={first} from={0} to={1} duration={600} easing="easeInOutCubic" />
        <Tween target={second} from={0} to={1} duration={600} easing="easeInOutCubic" at="drop" />
        <div className="rx-rows">
          <Lane label={'<Tween />'} value={first} />
          <Lane
            label={'<Tween at="drop" />  ·  <Marker name="drop" at="600ms" />'}
            value={second}
          />
        </div>
        <Layout />
      </Transport>
      <div className="rx-controls">
        {control(paused ? 'Play' : 'Pause', () => setPaused((value) => !value), paused)}
        <Choice
          label="rate"
          options={[0.5, 1, 2] as const}
          value={rate}
          onChange={setRate}
          format={(value) => `${value}×`}
        />
        <Choice
          label="loop"
          options={['on', 'off'] as const}
          value={loop ? 'on' : 'off'}
          onChange={(value) => setLoop(value === 'on')}
        />
      </div>
    </Exhibit>
  );
}

export function GestureExhibit() {
  const rail = useRef<HTMLDivElement>(null);
  const tapTarget = useRef<HTMLElement>(null);
  const button = useRef<HTMLElement>(null);
  const [clicks, setClicks] = useState(0);
  const [taps, setTaps] = useState(0);
  const [facts, setFacts] = useState({ touchAction: '…', role: '…' });
  useEffect(() => {
    // Read what the gesture layer actually put on the elements.
    setFacts({
      touchAction: tapTarget.current?.style.touchAction || 'auto',
      role: button.current?.getAttribute('role') ?? 'button (its own)',
    });
  }, []);
  return (
    <Exhibit
      kicker="12 / GESTURES"
      title="Tap targets scroll, and a draggable button is still a button"
      was="Any gesture set touch-action: none, so a card with only a tap handler could not be scrolled from on a phone. Every draggable was given role=slider and swallowed Enter and Space. Bounds given as an element were wrong from the second drag on."
      now="touch-action is what the gestures need (manipulation for a tap). Keyboard control is opt-in and never replaces a role. Element bounds are measured from where the item is now."
    >
      <div className="rx-rail" ref={rail}>
        <motion.button
          ref={button}
          type="button"
          className="rx-puck rx-puck--button"
          drag="x"
          dragBounds={() => rail.current}
          dragMomentum={false}
          onClick={() => setClicks((count) => count + 1)}
        >
          DRAG · OR PRESS ENTER
        </motion.button>
      </div>
      <motion.div ref={tapTarget} className="rx-tap" onTap={() => setTaps((count) => count + 1)}>
        TAP HERE · ON A TOUCH SCREEN YOU CAN ALSO SCROLL THE PAGE FROM HERE
      </motion.div>
      <div className="rx-figures">
        <Figure label="touch-action ON THE TAP TARGET" value={facts.touchAction} tone="good" />
        <Figure label="role ON THE DRAGGABLE" value={facts.role} tone="good" />
        <Figure label="BUTTON ACTIVATIONS" value={clicks} />
        <Figure label="TAPS" value={taps} />
      </div>
      <p className="rx-caption">
        Drag the button to an edge, let go, and drag again: it stays inside the rail every time.
      </p>
    </Exhibit>
  );
}
