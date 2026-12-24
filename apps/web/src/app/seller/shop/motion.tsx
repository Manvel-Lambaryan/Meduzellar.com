'use client';

/**
 * The animation tool (PDF 10.7): when each part of the home hero appears. The preview runs in
 * the page; visitors who ask for reduced motion see the finished page.
 */
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { usePhone } from '../../../components/shell/account-menu';
import { Icon, type IconName } from '../../../components/shell/icons';
import { toast } from '../../../components/shell/toast';
import { Button, Switch, cx } from '../../../components/shell/ui';
import {
  easings,
  layerIds,
  layerNames,
  presets,
  saveDraft,
  studioStore,
  type LayerId,
  type LayerMotion,
  type Motion,
} from '../../../demo/shop-studio';
import { Control, Segmented } from './controls';
import { StudioFrame, tabHref } from './frame';
import styles from './motion.module.css';
import { draftStatus, type Studio } from './sample-studio';

const layerIcons: Record<LayerId, IconName> = {
  name: 'type',
  headline: 'type',
  text: 'type',
  button: 'pointer',
  cover: 'image',
};
const durations = [1.6, 2.4, 4] as const;

const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));
/** How much of a slider is behind its thumb. */
const fill = (value: number, low: number, high: number) =>
  ({
    '--fill': `${(clamp(value - low, 0, high - low) / (high - low || 1)) * 100}%`,
  }) as CSSProperties;
const hundredths = (value: number) => Math.round(value * 100) / 100;

/** How far along a movement is (0 to 1, a spring may pass it) after the share `p` of its time. */
function ease(kind: LayerMotion['easing'], p: number) {
  if (p <= 0) return 0;
  if (p >= 1) return 1;
  if (kind === 'Linear') return p;
  if (kind === 'Ease out') return 1 - (1 - p) ** 3;
  if (kind === 'In and out') return p < 0.5 ? 4 * p ** 3 : 1 - (-2 * p + 2) ** 3 / 2;
  return 1 - Math.cos(p * Math.PI * 2.5) * Math.exp(-p * 5);
}

/** The look of one layer at the moment `time`; travel is measured on a 720 px wide card. */
function lookAt(motion: LayerMotion, time: number): CSSProperties {
  if (motion.preset === 'None') return {};
  const p = ease(motion.easing, (time - motion.start) / motion.length);
  const along = (share: number) => `calc(${share * motion.travel} * var(--u))`;
  return {
    opacity: clamp(p, 0, 1),
    transform:
      motion.preset === 'Fade up'
        ? `translateY(${along(1 - p)})`
        : motion.preset === 'Slide in'
          ? `translateX(${along(p - 1)})`
          : motion.preset === 'Scale in'
            ? `scale(${0.9 + 0.1 * p})`
            : undefined,
  };
}

/** The second column of the keyframe table: what moves besides the opacity. */
const moved = (motion: LayerMotion) =>
  motion.preset === 'Slide in'
    ? { name: 'Offset X', from: `-${motion.travel} px`, to: '0 px' }
    : motion.preset === 'Scale in'
      ? { name: 'Scale', from: '90%', to: '100%' }
      : {
          name: 'Offset Y',
          from: `${motion.preset === 'Fade up' ? motion.travel : 0} px`,
          to: '0 px',
        };

function Curve({ kind }: { kind: LayerMotion['easing'] }) {
  const points = Array.from({ length: 51 }, (_, step) => {
    const p = step / 50;
    return `${15 + p * 251},${89 - ease(kind, p) * 68}`;
  });
  return (
    <svg className={styles.curve} viewBox="0 0 278 105" aria-hidden="true">
      <path className={styles.goal} d="M15 21H266" />
      <path className={styles.floor} d="M15 89H266" />
      <polyline points={points.join(' ')} />
    </svg>
  );
}

export function Animations({ studio }: { studio: Studio }) {
  const phone = usePhone();
  const router = useRouter();
  const motion = studio.state.motion;
  const doc = studio.state.draft;
  const hero = doc.pages.home.find((block) => block.kind === 'hero');
  const [picked, setLayer] = useState<LayerId>('headline');
  const [time, setTime] = useState(1.02);
  const [playing, setPlaying] = useState(false);
  const [still, setStill] = useState(false);
  const clock = useRef(time);
  const now = still ? motion.duration : Math.min(time, motion.duration);
  const layer = motion.layers[picked];

  const seek = (value: number) => {
    clock.current = value;
    setTime(value);
  };
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let last = performance.now();
    const tick = (stamp: number) => {
      let next = clock.current + Math.max(0, stamp - last) / 1000;
      last = stamp;
      const over = next >= motion.duration;
      if (over) next = motion.loop ? next % motion.duration : motion.duration;
      clock.current = next;
      setTime(next);
      if (over && !motion.loop) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, motion.duration, motion.loop]);

  const change = (next: Partial<Motion>) =>
    studioStore.set((state) => ({ motion: { ...state.motion, ...next }, saved: false }));
  const tune = (next: Partial<LayerMotion>) =>
    change({ layers: { ...motion.layers, [picked]: { ...layer, ...next } } });
  const setDuration = (duration: number) => {
    // Every movement still has to end inside the new length.
    const layers = Object.fromEntries(
      layerIds.map((id) => {
        const item = motion.layers[id];
        const start = Math.min(item.start, hundredths(duration - 0.1));
        return [
          id,
          { ...item, start, length: Math.min(item.length, hundredths(duration - start)) },
        ];
      }),
    ) as Motion['layers'];
    change({ duration, layers });
    seek(Math.min(clock.current, duration));
  };
  const stagger = () => {
    const layers = Object.fromEntries(
      layerIds.map((id, index) => {
        const item = motion.layers[id];
        const start = hundredths(Math.min(index * 0.15, motion.duration - 0.1));
        const length = Math.min(item.length, hundredths(motion.duration - start));
        return [id, { ...item, start, length }];
      }),
    ) as Motion['layers'];
    change({ layers });
    toast('Layers now start 0.15 s apart.');
  };
  const play = () => {
    if (playing) return setPlaying(false);
    if (clock.current >= motion.duration) seek(0);
    setPlaying(true);
  };
  const restart = () => {
    seek(0);
    setPlaying(true);
  };

  const look = (id: LayerId) => (still ? {} : lookAt(motion.layers[id], now));
  const mark = (id: LayerId) => (picked === id ? true : undefined);
  const seconds = (value: number) => `${value.toFixed(2)} s`;
  const end = hundredths(layer.start + layer.length);
  const other = moved(layer);
  const travelMost = Math.max(phone ? 60 : 80, layer.travel);
  const startMost = hundredths(
    phone ? motion.duration : Math.max(layer.start, motion.duration - layer.length),
  );

  const card = hero ? (
    <div className={styles.frame}>
      <div className={styles.card} role="img" aria-label="Preview of the home page hero">
        {hero.cover ? (
          <span className={styles.art} style={look('cover')} data-mark={mark('cover')}>
            <img src={hero.cover} alt="" />
          </span>
        ) : null}
        <div className={styles.words}>
          {hero.showName ? (
            <span className={styles.name} style={look('name')} data-mark={mark('name')}>
              {doc.name}
            </span>
          ) : null}
          <span className={styles.headline} style={look('headline')} data-mark={mark('headline')}>
            {hero.headline}
          </span>
          {hero.text ? (
            <span className={styles.text} style={look('text')} data-mark={mark('text')}>
              {/* The small preview has room for the first sentence. */}
              {phone ? hero.text.split(/(?<=[.!?])\s+/)[0] : hero.text}
            </span>
          ) : null}
          {hero.button ? (
            <span className={styles.button} style={look('button')} data-mark={mark('button')}>
              {hero.button}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  ) : (
    <p className={styles.none}>Add a hero to the home page to animate it.</p>
  );

  const caption = still
    ? 'Visitors who ask for reduced motion see the page like this.'
    : `${motion.loop ? 'Loops while the page is open.' : 'Plays once when the page opens.'} ${
        phone ? 'The selected' : 'Selected'
      } layer is outlined.`;

  const transport = (
    <>
      <button type="button" className={styles.restart} aria-label="Restart" onClick={restart}>
        <Icon name="refresh" size={16} />
      </button>
      <Button
        kind={phone ? 'outline' : 'primary'}
        icon={playing ? 'pause' : 'play'}
        className={styles.play}
        disabled={still}
        onClick={play}
      >
        {playing ? 'Pause' : 'Play'}
      </Button>
      <span className={styles.clock}>
        {now.toFixed(2)} / {seconds(motion.duration)}
      </span>
    </>
  );
  const scrubber = (
    <input
      type="range"
      className={styles.scrubber}
      aria-label="Time"
      aria-valuetext={seconds(now)}
      min={0}
      max={motion.duration}
      step={0.01}
      value={now}
      style={fill(now, 0, motion.duration)}
      disabled={still}
      onChange={(event) => {
        setPlaying(false);
        seek(Number(event.target.value));
      }}
    />
  );
  const loop = (
    <span className={styles.loop}>
      <span aria-hidden="true">Loop</span>
      <Switch checked={motion.loop} label="Loop" onChange={(value) => change({ loop: value })} />
    </span>
  );
  const duration = (
    <span className={styles.duration}>
      <span aria-hidden="true">Duration</span>
      <Segmented
        label="Duration"
        value={String(motion.duration)}
        options={durations.map((value) => ({ id: String(value), label: `${value} s` }))}
        onChange={(value) => setDuration(Number(value))}
      />
    </span>
  );

  const percent = (value: number) => `${(value / motion.duration) * 100}%`;
  const timeline = (
    <div className={styles.timeline} style={{ ['--at' as string]: now / motion.duration }}>
      <div className={styles.ruler} aria-hidden="true">
        <span>{phone ? '' : 'Layers'}</span>
        <span className={styles.ticks}>
          {[0, 1, 2, 3, 4].map((step) => {
            const at = (motion.duration * step) / 4;
            const text = phone ? `${hundredths(at)}` : at.toFixed(1);
            return (
              <span key={step} style={{ insetInlineStart: `${step * 25}%` }}>
                {text}
                {phone ? (step ? '' : ' s') : ' s'}
              </span>
            );
          })}
        </span>
      </div>
      <ul className={styles.rows}>
        {layerIds.map((id) => {
          const item = motion.layers[id];
          return (
            <li key={id}>
              <button
                type="button"
                aria-pressed={picked === id}
                aria-label={`${layerNames[id]}, ${seconds(item.start)} to ${seconds(
                  hundredths(item.start + item.length),
                )}`}
                onClick={() => setLayer(id)}
              >
                <span className={styles.rowName}>
                  {phone ? null : <Icon name={layerIcons[id]} size={13} />}
                  {layerNames[id]}
                </span>
                <span className={styles.track}>
                  {item.preset === 'None' ? null : (
                    <span
                      className={styles.bar}
                      style={{
                        insetInlineStart: percent(item.start),
                        inlineSize: percent(item.length),
                      }}
                    />
                  )}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <span className={styles.head} aria-hidden="true" />
    </div>
  );

  const panel = (
    <section className={styles.panel} aria-label={`${layerNames[picked]} animation`}>
      <header>
        <h2>{layerNames[picked]}</h2>
        <p>
          {layer.preset === 'None'
            ? 'No animation'
            : phone
              ? `${seconds(layer.start)} to ${seconds(end)}`
              : `Entrance animation, ${seconds(layer.start)} to ${seconds(end)}`}
        </p>
      </header>

      <div className={styles.group}>
        <h3>Preset</h3>
        <div className={styles.presets} role="group" aria-label="Preset">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              aria-pressed={layer.preset === preset}
              onClick={() => tune({ preset })}
            >
              {preset}
            </button>
          ))}
        </div>
      </div>

      <div className={cx(styles.group, styles.timing)}>
        <h3>Timing</h3>
        <Control
          label={phone ? 'Starts at' : `Starts at ${seconds(layer.start)}`}
          end={phone ? seconds(layer.start) : undefined}
        >
          {(id) => (
            <input
              id={id}
              type="range"
              min={0}
              max={startMost}
              step={0.05}
              value={layer.start}
              style={fill(layer.start, 0, startMost)}
              onChange={(event) => {
                const start = hundredths(Number(event.target.value));
                tune({
                  start: Math.min(start, hundredths(motion.duration - 0.1)),
                  length: Math.min(
                    layer.length,
                    Math.max(0.1, hundredths(motion.duration - start)),
                  ),
                });
              }}
            />
          )}
        </Control>
        <Control
          label={phone ? 'Lasts' : `Lasts ${seconds(layer.length)}`}
          end={phone ? seconds(layer.length) : undefined}
        >
          {(id) => (
            <input
              id={id}
              type="range"
              min={0.1}
              max={motion.duration}
              step={0.05}
              value={layer.length}
              style={fill(layer.length, 0.1, motion.duration)}
              onChange={(event) =>
                tune({
                  length: Math.min(
                    hundredths(Number(event.target.value)),
                    hundredths(motion.duration - layer.start),
                  ),
                })
              }
            />
          )}
        </Control>
        <Control
          label={phone ? 'Travels' : `Travels ${layer.travel} px`}
          end={phone ? `${layer.travel} px` : undefined}
        >
          {(id) => (
            <input
              id={id}
              type="range"
              min={0}
              max={travelMost}
              step={2}
              value={layer.travel}
              style={fill(layer.travel, 0, travelMost)}
              onChange={(event) => tune({ travel: Number(event.target.value) })}
            />
          )}
        </Control>
      </div>

      <div className={styles.group}>
        <h3>Easing</h3>
        <Segmented
          label="Easing"
          value={layer.easing}
          options={easings.map((id) => ({ id, label: id }))}
          onChange={(easing) => tune({ easing })}
          className={styles.easing}
        />
        <div className={styles.graph}>
          <Curve kind={layer.easing} />
        </div>
      </div>

      <div className={styles.group}>
        <h3>Keyframes</h3>
        <table className={styles.frames}>
          <thead>
            <tr>
              <th scope="col">Time</th>
              <th scope="col">Opacity</th>
              <th scope="col">{other.name}</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>{seconds(layer.start)}</td>
              <td>{layer.preset === 'None' ? '100%' : '0%'}</td>
              <td>{layer.preset === 'None' ? other.to : other.from}</td>
            </tr>
            <tr>
              <td>{seconds(end)}</td>
              <td>100%</td>
              <td>{other.to}</td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className={styles.foot}>
        {phone ? duration : null}
        <Button icon="layers" wide onClick={stagger}>
          Stagger layers by 0.15 s
        </Button>
      </div>
    </section>
  );

  const save = () => {
    saveDraft();
    toast('Draft saved.');
  };
  const toBuilder = () => {
    if (hero) studio.setCanvas({ page: 'home', selected: hero.id });
    router.push(tabHref('builder'));
  };

  return (
    <StudioFrame
      tab="animations"
      name={studio.live.name}
      live={studio.liveLabel}
      status={draftStatus(studio)}
      actions={
        <>
          <Button onClick={save}>Save draft</Button>
          <Button icon="eye" onClick={toBuilder}>
            Open in builder
          </Button>
        </>
      }
      tabsEnd={
        <span className={styles.still}>
          <span aria-hidden="true">Preview reduced motion</span>
          <Switch
            checked={still}
            label="Preview reduced motion"
            onChange={(value) => {
              setPlaying(false);
              setStill(value);
            }}
          />
        </span>
      }
      phone={{
        title: 'Animations',
        back: tabHref('overview'),
        actions: (
          <Button kind="link" className={styles.phoneSave} onClick={save}>
            Save draft
          </Button>
        ),
      }}
      fit="desktop"
    >
      <h1 className={styles.unseen}>Animations</h1>
      {phone ? (
        <div className={styles.pocket}>
          <div className={styles.stage}>
            {card}
            <p className={styles.caption}>{caption}</p>
          </div>
          <div className={styles.transport}>
            {transport}
            {loop}
          </div>
          {scrubber}
          {timeline}
          {panel}
        </div>
      ) : (
        <div className={styles.desk}>
          <div className={styles.main}>
            <div className={styles.stage}>
              {card}
              <p className={styles.caption}>{caption}</p>
            </div>
            <div className={styles.transport}>
              {transport}
              {scrubber}
              {loop}
              {duration}
            </div>
            {timeline}
          </div>
          {panel}
        </div>
      )}
    </StudioFrame>
  );
}
