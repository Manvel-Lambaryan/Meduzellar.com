'use client';

import { useState, useRef } from 'react';
import { Icon } from '../icons';
import s from './community.module.css';

function Poll() {
  const [question, ask] = useState('');
  const [options, update] = useState(['', '']);
  const [quiz, toggle] = useState(false);
  const [multiple, setMultiple] = useState(false);
  const [anonymous, setAnonymous] = useState(true);
  const [correct, setCorrect] = useState<number | null>(null);
  const clean = options.map((x) => x.trim().toLowerCase());
  const valid =
    !!question.trim() &&
    clean.every(Boolean) &&
    new Set(clean).size === options.length &&
    (!quiz || correct !== null);
  return (
    <fieldset>
      <legend>Poll composer</legend>
      <label>
        Question
        <input maxLength={200} value={question} onChange={(e) => ask(e.target.value)} />
      </label>
      {options.map((text, i) => (
        <div key={i} className={s.option}>
          <input
            aria-label={'Option ' + (i + 1)}
            maxLength={80}
            value={text}
            placeholder={'Option ' + (i + 1)}
            onChange={(e) => update(options.map((x, j) => (i === j ? e.target.value : x)))}
          />
          {quiz && (
            <label>
              <input
                name="correct"
                type="radio"
                aria-label={'Correct answer ' + (i + 1)}
                checked={correct === i}
                onChange={() => setCorrect(i)}
              />
              Correct
            </label>
          )}
          <button
            disabled={options.length <= 2}
            aria-label={'Remove option ' + (i + 1)}
            onClick={() => {
              update(options.filter((_, j) => j !== i));
              setCorrect(null);
            }}
          >
            <Icon name="close" />
          </button>
        </div>
      ))}
      <button disabled={options.length >= 10} onClick={() => update([...options, ''])}>
        <Icon name="plus" />
        Add option
      </button>
      <label>
        <input
          type="checkbox"
          checked={anonymous}
          onChange={(e) => setAnonymous(e.target.checked)}
        />{' '}
        Anonymous voting
      </label>
      <label>
        <input
          type="checkbox"
          checked={multiple && !quiz}
          disabled={quiz}
          onChange={(e) => setMultiple(e.target.checked)}
        />{' '}
        Multiple answers
      </label>
      <label>
        <input type="checkbox" checked={quiz} onChange={(e) => toggle(e.target.checked)} /> Quiz
        mode
      </label>
      <div className={s.preview}>
        <strong>Poll preview</strong>
        {valid ? (
          <>
            <h3>{question}</h3>
            {options.map((x, i) => (
              <p key={i}>
                {quiz && correct === i ? '✓' : multiple && !quiz ? '□' : '○'} {x}
              </p>
            ))}
            <small>
              {anonymous ? 'Anonymous' : 'Named'} ·{' '}
              {quiz ? 'Quiz' : multiple ? 'Multiple answers' : 'Single answer'}
            </small>
          </>
        ) : (
          <p>
            Enter a question and distinct answers{quiz ? ' and select the correct answer' : ''}.
          </p>
        )}
      </div>
    </fieldset>
  );
}

export function Composer({
  channel,
  initial = '',
  schedule = false,
  quote,
}: {
  channel: boolean;
  initial?: string;
  schedule?: boolean;
  quote?: string | undefined;
}) {
  const [text, set] = useState(initial);
  const [emoji, show] = useState(false);
  const [media, attach] = useState('');
  const [poll, showPoll] = useState(false);
  const [later, delay] = useState(schedule);
  const [date, setDate] = useState('');
  const [silent, mute] = useState(false);
  const [noComments, disable] = useState(false);
  const [bold, strong] = useState(false);
  const [italic, em] = useState(false);
  const [code, mono] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  function insert(x: string) {
    const pos = area.current?.selectionStart ?? text.length;
    const next = text.slice(0, pos) + x + text.slice(area.current?.selectionEnd ?? pos);
    if (next.length > 4000) return;
    set(next);
    show(false);
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(pos + x.length, pos + x.length);
    });
  }
  return (
    <>
      {quote && <blockquote>{quote}</blockquote>}
      <div className={s.tools} role="group" aria-label="Format draft">
        <button aria-label="Bold" aria-pressed={bold} onClick={() => strong(!bold)}>
          <b>B</b>
        </button>
        <button aria-label="Italic" aria-pressed={italic} onClick={() => em(!italic)}>
          <i>I</i>
        </button>
        <button aria-label="Monospace" aria-pressed={code} onClick={() => mono(!code)}>
          <Icon name="fileCode" />
        </button>
        <button aria-label="Choose emoji" aria-expanded={emoji} onClick={() => show(!emoji)}>
          <Icon name="smile" />
        </button>
        <button aria-pressed={poll} onClick={() => showPoll(!poll)}>
          <Icon name="fileTable" />
          Poll
        </button>
      </div>
      {emoji && (
        <div className={s.tools}>
          {['🙂', '🎉', '👍', '❤️', '🚀', '👏'].map((x) => (
            <button key={x} onClick={() => insert(x)}>
              {x}
            </button>
          ))}
        </div>
      )}
      <label>
        {channel ? 'Post text' : 'Message draft'}
        <textarea
          maxLength={4000}
          ref={area}
          rows={4}
          value={text}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <div className={s.tools} role="group" aria-label="Attachment preview">
        {(['image', 'video', 'file'] as const).map((x) => (
          <button key={x} aria-pressed={media === x} onClick={() => attach(media === x ? '' : x)}>
            <Icon name={x} />
            {x === 'image' ? 'Image' : x === 'video' ? 'Video' : 'File'}
          </button>
        ))}
      </div>
      {channel && (
        <>
          <label>
            <input
              type="checkbox"
              checked={noComments}
              onChange={(e) => disable(e.target.checked)}
            />{' '}
            Disable comments
          </label>
          <label>
            <input type="checkbox" checked={silent} onChange={(e) => mute(e.target.checked)} />{' '}
            Silent publication
          </label>
          <label>
            <input type="checkbox" checked={later} onChange={(e) => delay(e.target.checked)} />{' '}
            Schedule publication
          </label>
          {later && (
            <label>
              Local date and time
              <input type="datetime-local" value={date} onChange={(e) => setDate(e.target.value)} />
            </label>
          )}
        </>
      )}
      <article className={s.preview}>
        <strong>{channel ? 'Post' : 'Message'} preview</strong>
        {media && (
          <div className={s.placeholder}>
            <Icon name={media === 'image' ? 'image' : media === 'video' ? 'play' : 'fileText'} />
            {media} placeholder · no upload
          </div>
        )}
        <p
          style={{
            fontWeight: bold ? 700 : 400,
            fontStyle: italic ? 'italic' : 'normal',
            fontFamily: code ? 'monospace' : 'inherit',
          }}
        >
          {text || 'Your text will appear here.'}
        </p>
        {/https?:\/\//i.test(text) && <small>Link preview unavailable · no page fetched</small>}
        {channel && (
          <small>
            {noComments ? 'Comments off' : 'Comments on'} · {silent ? 'Silent' : 'Standard'}{' '}
            {later ? '· ' + (date.replace('T', ' ') || 'Choose a time') : ''}
          </small>
        )}
      </article>
      {poll && <Poll />}
      <button disabled>
        {channel ? (later ? 'Schedule post' : 'Publish post') : 'Send message'} · unavailable
      </button>
    </>
  );
}
