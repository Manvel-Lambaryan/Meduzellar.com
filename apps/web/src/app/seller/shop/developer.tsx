'use client';

/**
 * Developer (PDF 10.8): the shop's custom sections as outlines. Checks read the draft; nothing
 * here runs code, and checkout and product pages are out of reach.
 */
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { usePhone } from '../../../components/shell/account-menu';
import { Icon } from '../../../components/shell/icons';
import { toast } from '../../../components/shell/toast';
import { Button, IconButton, Switch, cx } from '../../../components/shell/ui';
import {
  saveDraft,
  studioStore,
  themeNames,
  type MediaItem,
  type ShopDoc,
} from '../../../demo/shop-studio';
import { files, narrow, wide, type FileId } from './code-outlines';
import { Segmented } from './controls';
import styles from './developer.module.css';
import { StudioFrame, tabHref } from './frame';
import { draftStatus, type Studio } from './sample-studio';

type Check = { ok: boolean; title: string; text: string; line?: number | undefined };

/** What can be read from the draft itself; `line` points into the open outline. */
function checksOf(doc: ShopDoc, media: MediaItem[], headlineLine: number): Check[] {
  const shown = Object.values(doc.pages).flatMap((blocks) =>
    blocks.flatMap((block) =>
      block.kind === 'hero'
        ? [block.cover]
        : block.kind === 'image'
          ? [block.src]
          : block.kind === 'gallery'
            ? block.items.map((item) => item.src)
            : [],
    ),
  );
  const silent = [...new Set(shown.filter(Boolean))].filter(
    (src) => !media.find((item) => item.src === src)?.alt.trim(),
  ).length;
  const hero = doc.pages.home.find((block) => block.kind === 'hero');
  const long = (hero?.headline.length ?? 0) > 24;
  return [
    { ok: true, title: 'Layout fits', text: 'Checked at 1280, 768 and 390 px wide.' },
    silent
      ? {
          ok: false,
          title: 'Images without a description',
          text: `${silent} ${silent === 1 ? 'picture needs' : 'pictures need'} alternative text.`,
        }
      : { ok: true, title: 'Images described', text: 'Every image has alternative text.' },
    {
      ok: true,
      title: 'Allowed elements only',
      text: 'Nothing reaches checkout or accounts.',
    },
    long
      ? {
          ok: false,
          title: 'Headline may wrap',
          text: `Three lines on a 390 px phone. Line ${headlineLine}.`,
          line: headlineLine,
        }
      : { ok: true, title: 'Headline fits', text: 'Two lines at most on a 390 px phone.' },
  ];
}

const counted = (checks: Check[]) => {
  const passed = checks.filter((check) => check.ok).length;
  const warnings = checks.length - passed;
  return { passed, warnings: `${warnings} ${warnings === 1 ? 'warning' : 'warnings'}` };
};

/** A small picture of what the open file draws. */
function Sample({ studio, file, width }: { studio: Studio; file: FileId; width: string }) {
  const doc = studio.state.draft;
  const hero = doc.pages.home.find((block) => block.kind === 'hero');
  if (file === 'grid')
    return (
      <div className={styles.sample} data-width={width} data-file="grid">
        {studio.products.slice(0, width === 'phone' ? 2 : 3).map((product) => (
          <span key={product.id}>
            {product.cover ? <img src={product.cover} alt="" /> : <i />}
            <strong>{product.title}</strong>
          </span>
        ))}
      </div>
    );
  if (file === 'theme')
    return (
      <div className={styles.sample} data-width={width} data-file="theme">
        <p>{themeNames[doc.theme]}</p>
        <i data-theme={doc.theme} />
        <i data-deep />
        <i data-line />
      </div>
    );
  if (!hero) return <p className={styles.none}>The home page has no hero.</p>;
  return (
    <div className={styles.sample} data-width={width} data-file="hero">
      {hero.cover ? (
        <span className={styles.art}>
          <img src={hero.cover} alt="" />
        </span>
      ) : null}
      {hero.showName ? <small>{doc.name}</small> : null}
      <strong>{hero.headline}</strong>
      {hero.button ? <b>{hero.button}</b> : null}
    </div>
  );
}

export function Developer({ studio }: { studio: Studio }) {
  const phone = usePhone();
  const router = useRouter();
  const on = studio.state.developer;
  const [file, setFile] = useState<FileId>('hero');
  const [wrap, setWrap] = useState(false);
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState('');
  const [line, setLine] = useState(1);
  const [width, setWidth] = useState<'desktop' | 'phone'>('desktop');
  const [marked, setMarked] = useState(0);
  const code = useRef<HTMLOListElement>(null);

  const rows = (phone ? narrow : wide)[file];
  const headline = (phone ? narrow : wide).hero.findIndex((row) => row.about === 'headline words');
  const checks = checksOf(studio.state.draft, studio.state.media, headline + 1);
  const total = counted(checks);
  const found =
    finding && query.trim()
      ? rows.flatMap((row, index) =>
          row.about.includes(query.trim().toLowerCase()) ? [index + 1] : [],
        )
      : [];
  const current = found[0] ?? line;

  // The line that was asked for is brought into view.
  useEffect(() => {
    if (marked) code.current?.children[marked - 1]?.scrollIntoView({ block: 'nearest' });
  }, [marked, file]);

  const open = (id: FileId) => {
    setFile(id);
    setMarked(0);
    setLine(1);
  };
  const show = (target: number) => {
    open('hero');
    setLine(target);
    setMarked(target);
  };
  const validate = () =>
    toast(`${total.passed} checks passed, ${total.warnings}. Your draft was checked.`);
  const apply = () => toast('Applied to your draft. The live shop only changes when you publish.');
  const save = () => {
    saveDraft();
    toast('Draft saved.');
  };
  const toBuilder = () => router.push(tabHref('builder'));
  const switchMode = (value: boolean) => studioStore.set({ developer: value });

  const tools = (
    <div className={styles.tools}>
      <Button
        className={styles.tool}
        disabled={!on}
        onClick={() => toast('The file is already formatted.')}
      >
        Format
      </Button>
      <Button
        className={styles.tool}
        icon="search"
        disabled={!on}
        aria-pressed={finding}
        onClick={() => setFinding((value) => !value)}
      >
        Find
      </Button>
      <Button
        className={cx(styles.tool, styles.wrapTool)}
        disabled={!on}
        aria-pressed={wrap}
        onClick={() => setWrap((value) => !value)}
      >
        Wrap lines
      </Button>
      {phone ? null : (
        <span className={styles.toolsEnd}>
          <Button icon="shield" disabled={!on} onClick={validate}>
            Validate
          </Button>
          <Button kind="primary" disabled={!on} onClick={apply}>
            Apply to draft
          </Button>
        </span>
      )}
    </div>
  );

  const finder = finding ? (
    <div className={styles.finder} role="search">
      <label>
        <span className={styles.unseen}>Find in file</span>
        <input
          autoFocus
          type="search"
          placeholder="Find in file, for example “headline”"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setFinding(false);
          }}
        />
      </label>
      <output>
        {query.trim() ? `${found.length} ${found.length === 1 ? 'line' : 'lines'}` : ''}
      </output>
      <IconButton icon="close" label="Close find" size={14} onClick={() => setFinding(false)} />
    </div>
  ) : null;

  const editor = on ? (
    <ol
      ref={code}
      className={styles.code}
      data-wrap={wrap || undefined}
      aria-label={`Outline of ${files.find((entry) => entry.id === file)!.label}, ${rows.length} lines`}
      tabIndex={0}
    >
      {rows.map((row, index) => (
        <li
          key={`${file}-${index}`}
          data-marked={marked === index + 1 || found.includes(index + 1) || undefined}
        >
          <span aria-hidden="true">{index + 1}</span>
          <span className={styles.bars} style={{ ['--in' as string]: row.indent }}>
            {row.bars.map(([tone, size], at) => (
              <i key={at} data-tone={tone} style={{ ['--w' as string]: size }} />
            ))}
          </span>
          <span className={styles.unseen}>{row.about}</span>
        </li>
      ))}
    </ol>
  ) : (
    <div className={styles.off}>
      <p>Developer mode is off. Your pages use the built-in sections.</p>
      <Button onClick={() => switchMode(true)}>Turn on developer mode</Button>
    </div>
  );

  const validation = (
    <section className={styles.validation} aria-labelledby="validation-title">
      <div className={styles.validationHead}>
        <h2 id="validation-title">Validation</h2>
        <p>
          <span data-tone="ok">
            {total.passed} {phone ? 'passed' : 'checks passed'}
          </span>
          , <span data-tone="warn">{total.warnings}</span>
        </p>
      </div>
      <ul>
        {checks.map((check) => (
          <li key={check.title} data-ok={check.ok || undefined}>
            <Icon name={check.ok ? 'check' : 'warning'} size={16} />
            <div>
              <h3>{check.title}</h3>
              <p>{check.text}</p>
            </div>
            {check.line ? (
              <Button kind="link" onClick={() => show(check.line!)}>
                Show line
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );

  const preview = (
    <section className={styles.preview} aria-labelledby="preview-title">
      <div className={styles.previewHead}>
        <h2 id="preview-title">Preview</h2>
        <Segmented
          label="Preview width"
          value={width}
          options={[
            { id: 'desktop', label: <Icon name="desktop" size={16} />, name: 'Desktop' },
            { id: 'phone', label: <Icon name="mobile" size={16} />, name: 'Phone' },
          ]}
          onChange={setWidth}
          className={styles.widths}
        />
      </div>
      <Sample studio={studio} file={file} width={width} />
    </section>
  );

  return (
    <StudioFrame
      tab="developer"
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
        <span className={styles.mode}>
          <span aria-hidden="true">Developer mode</span>
          <Switch checked={on} label="Developer mode" onChange={switchMode} />
        </span>
      }
      phone={{
        title: 'Developer',
        back: tabHref('overview'),
        actions: (
          <span className={cx(styles.mode, styles.phoneMode)}>
            <span aria-hidden="true">Developer mode</span>
            <Switch checked={on} label="Developer mode" onChange={switchMode} />
          </span>
        ),
      }}
      bottom={
        phone ? (
          <>
            <Button size="lg" disabled={!on} onClick={validate}>
              Validate
            </Button>
            <Button kind="primary" size="lg" disabled={!on} onClick={apply}>
              Apply to draft
            </Button>
          </>
        ) : undefined
      }
      fit="desktop"
    >
      <h1 className={styles.unseen}>Developer</h1>
      <div className={styles.developer}>
        {phone ? (
          <div className={styles.chips} role="group" aria-label="Files">
            {files.map((entry) => (
              <button
                key={entry.id}
                type="button"
                aria-pressed={file === entry.id}
                onClick={() => open(entry.id)}
              >
                {entry.label}
              </button>
            ))}
          </div>
        ) : (
          <nav className={styles.files} aria-label="Files">
            {files.map((entry) => (
              <div key={entry.id}>
                <h2>{entry.page}</h2>
                <button
                  type="button"
                  aria-current={file === entry.id || undefined}
                  onClick={() => open(entry.id)}
                >
                  <Icon name="file" size={14} />
                  {entry.label}
                </button>
              </div>
            ))}
            <p>
              Custom sections run only inside your shop pages. Checkout and product pages stay with
              Meduzellar.
            </p>
          </nav>
        )}

        <section className={styles.editor} aria-label="Code">
          {phone ? null : (
            <div className={styles.fileTabs} role="group" aria-label="Open files">
              {files.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  aria-pressed={file === entry.id}
                  onClick={() => open(entry.id)}
                >
                  {entry.label}
                </button>
              ))}
            </div>
          )}
          {tools}
          {finder}
          {editor}
          {phone ? null : (
            <p className={styles.status} role="status">
              <span>Line {current}</span>
              <span>Code is drawn as an outline in this concept</span>
            </p>
          )}
        </section>

        <div className={styles.side}>
          {phone ? (
            <>
              {validation}
              {preview}
            </>
          ) : (
            <>
              {preview}
              {validation}
            </>
          )}
        </div>
      </div>
    </StudioFrame>
  );
}
