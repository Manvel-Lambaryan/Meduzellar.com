'use client';

/**
 * The media library (PDF 10.6): the pictures of the sample shop. A chosen file is read in the
 * browser and kept for this visit only; nothing is uploaded anywhere.
 */
import { useRouter } from 'next/navigation';
import { useMemo, useRef, useState, type ChangeEvent } from 'react';
import { usePhone } from '../../../components/shell/account-menu';
import { Icon } from '../../../components/shell/icons';
import { toast } from '../../../components/shell/toast';
import { Button, Dialog, IconButton, LinkButton, cx } from '../../../components/shell/ui';
import {
  editDraft,
  folders,
  pageIds,
  pageNames,
  studioStore,
  type Folder,
  type MediaItem,
  type PageId,
  type ShopDoc,
} from '../../../demo/shop-studio';
import { Segmented } from './controls';
import { StudioFrame, tabHref } from './frame';
import styles from './media.module.css';
import { draftStatus, type Studio } from './sample-studio';

type Place = { page: PageId; block: string; label: string };

/** Where the draft shows a picture. */
function placesOf(doc: ShopDoc, src: string): Place[] {
  return pageIds.flatMap((page) =>
    doc.pages[page].flatMap((block) => {
      const used =
        (block.kind === 'hero' && block.cover === src) ||
        (block.kind === 'image' && block.src === src) ||
        (block.kind === 'gallery' && block.items.some((item) => item.src === src));
      if (!used) return [];
      const name = block.kind === 'hero' ? 'hero' : block.kind === 'image' ? 'picture' : 'gallery';
      return [{ page, block: block.id, label: `${pageNames[page]} ${name}` }];
    }),
  );
}

/** The draft with one picture's address changed everywhere it is shown. */
const swap = (doc: ShopDoc, from: string, to: string): ShopDoc => ({
  ...doc,
  pages: Object.fromEntries(
    pageIds.map((page) => [
      page,
      doc.pages[page].map((block) =>
        block.kind === 'hero' && block.cover === from
          ? { ...block, cover: to }
          : block.kind === 'image' && block.src === from
            ? { ...block, src: to }
            : block.kind === 'gallery'
              ? {
                  ...block,
                  items: block.items.flatMap((item) =>
                    item.src !== from ? [item] : to ? [{ ...item, src: to }] : [],
                  ),
                }
              : block,
      ),
    ]),
  ) as ShopDoc['pages'],
});

const types = ['image/png', 'image/jpeg', 'image/webp'];

/** A picture chosen from the device, read here. */
async function read(
  file: File,
): Promise<Pick<MediaItem, 'name' | 'src' | 'width' | 'height' | 'kb'>> {
  if (!types.includes(file.type)) throw new Error('Choose a PNG, JPEG or WebP picture.');
  // The library lives in this browser's storage, which holds only small files.
  if (file.size > 1_500_000) throw new Error('Choose a picture under 1.5 MB.');
  const src = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('That file could not be read.'));
    reader.readAsDataURL(file);
  });
  const size = await new Promise<{ width: number; height: number }>((resolve, reject) => {
    const image = new window.Image();
    image.onload = () => resolve({ width: image.naturalWidth, height: image.naturalHeight });
    image.onerror = () => reject(new Error('That file is not a picture.'));
    image.src = src;
  });
  return { name: file.name, src, ...size, kb: Math.max(1, Math.round(file.size / 1024)) };
}

const setMedia = (change: (media: MediaItem[]) => MediaItem[]) =>
  studioStore.set((state) => ({ media: change(state.media) }));

export function Media({ studio }: { studio: Studio }) {
  const phone = usePhone();
  const router = useRouter();
  const items = studio.state.media;
  const [folder, setFolder] = useState<Folder | 'All media'>('All media');
  const [query, setQuery] = useState('');
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [chosen, setChosen] = useState('studio-crystal');
  const [ticked, setTicked] = useState<string[]>([]);
  const [removing, setRemoving] = useState<string[]>();
  const upload = useRef<HTMLInputElement>(null);
  const replace = useRef<HTMLInputElement>(null);

  const shown = useMemo(
    () =>
      items.filter(
        (item) =>
          (folder === 'All media' || item.folder === folder) &&
          item.name.toLowerCase().includes(query.trim().toLowerCase()),
      ),
    [items, folder, query],
  );
  const item = items.find((entry) => entry.id === chosen) ?? shown[0];
  const count = (name: Folder | 'All media') =>
    name === 'All media' ? items.length : items.filter((entry) => entry.folder === name).length;
  const places = item ? placesOf(studio.state.draft, item.src) : [];

  const pick = (event: ChangeEvent<HTMLInputElement>, run: (file: File) => Promise<void>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (file) void run(file).catch((error: Error) => toast(error.message));
  };
  const add = async (file: File) => {
    const picture = await read(file);
    const id = `upload-${Date.now().toString(36)}`;
    setMedia((media) => [...media, { ...picture, id, folder: 'Uploads', alt: '' }]);
    setFolder('All media');
    setQuery('');
    setChosen(id);
    toast('Added to your sample library. Nothing was uploaded.');
  };
  const swapFile = async (file: File) => {
    if (!item) return;
    const picture = await read(file);
    setMedia((media) =>
      media.map((entry) => (entry.id === item.id ? { ...entry, ...picture } : entry)),
    );
    if (places.length) editDraft((doc) => swap(doc, item.src, picture.src));
    toast('Picture replaced.');
  };
  const remove = (ids: string[]) => {
    const gone = items.filter((entry) => ids.includes(entry.id));
    setMedia((media) => media.filter((entry) => !ids.includes(entry.id)));
    const used = gone.filter((entry) => placesOf(studio.state.draft, entry.src).length);
    if (used.length)
      editDraft((doc) => used.reduce((next, entry) => swap(next, entry.src, ''), doc));
    setTicked((list) => list.filter((id) => !ids.includes(id)));
    setRemoving(undefined);
    toast(gone.length === 1 ? `${gone[0]!.name} deleted.` : `${gone.length} files deleted.`);
  };

  const open = (place: Place) => {
    studio.setCanvas({ page: place.page, selected: place.block });
    router.push(tabHref('builder'));
  };

  const search = (
    <label className={styles.search}>
      <Icon name="search" size={15} />
      <span className={styles.unseen}>Search files</span>
      <input
        type="search"
        placeholder="Search files"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
    </label>
  );

  const altField = item ? (
    <label className={styles.alt}>
      <span>Alternative text</span>
      {phone ? (
        <input
          value={item.alt}
          onChange={(event) =>
            setMedia((media) =>
              media.map((entry) =>
                entry.id === item.id ? { ...entry, alt: event.target.value } : entry,
              ),
            )
          }
        />
      ) : (
        <textarea
          value={item.alt}
          onChange={(event) =>
            setMedia((media) =>
              media.map((entry) =>
                entry.id === item.id ? { ...entry, alt: event.target.value } : entry,
              ),
            )
          }
        />
      )}
    </label>
  ) : null;

  const usedIn = (
    <div className={styles.used}>
      <h3>Used in</h3>
      {places.length ? (
        <ul>
          {places.map((place) => (
            <li key={`${place.page}-${place.block}`}>
              <button type="button" onClick={() => open(place)}>
                <Icon name="link" size={15} />
                {place.label}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p>Not used on a page yet.</p>
      )}
    </div>
  );

  const actions = item ? (
    <div className={styles.actions}>
      <Button icon="refresh" onClick={() => replace.current?.click()}>
        Replace
      </Button>
      <Button kind="danger" icon="trash" onClick={() => setRemoving([item.id])}>
        Delete
      </Button>
    </div>
  ) : null;

  const size = item ? `${item.width} × ${item.height}` : '';

  return (
    <StudioFrame
      tab="media"
      name={studio.live.name}
      live={studio.liveLabel}
      status={draftStatus(studio)}
      actions={
        <LinkButton icon="back" href={tabHref('builder')}>
          Back to builder
        </LinkButton>
      }
      phone={{
        title: 'Media library',
        back: tabHref('overview'),
        actions: (
          <IconButton
            icon="upload"
            label="Upload"
            size={20}
            className={styles.phoneUpload}
            onClick={() => upload.current?.click()}
          />
        ),
      }}
      fit="all"
    >
      <h1 className={styles.unseen}>Media library</h1>
      <input
        ref={upload}
        type="file"
        accept={types.join(',')}
        hidden
        aria-label="Choose a picture to add"
        onChange={(event) => pick(event, add)}
      />
      <input
        ref={replace}
        type="file"
        accept={types.join(',')}
        hidden
        aria-label="Choose a replacement picture"
        onChange={(event) => pick(event, swapFile)}
      />

      <div className={styles.library}>
        {phone ? (
          <div className={styles.phoneTop}>
            {search}
            <div className={styles.folderChips} role="group" aria-label="Folders">
              {(['All media', ...folders] as const).map((name) => (
                <button
                  key={name}
                  type="button"
                  aria-pressed={folder === name}
                  onClick={() => setFolder(name)}
                >
                  {name} {count(name)}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <nav className={styles.folders} aria-label="Folders">
            <ul>
              {(['All media', ...folders] as const).map((name) => (
                <li key={name}>
                  <button
                    type="button"
                    aria-pressed={folder === name}
                    onClick={() => setFolder(name)}
                  >
                    <Icon name={name === 'All media' ? 'image' : 'folder'} size={15} />
                    <span>{name}</span>
                    <small>{count(name)}</small>
                  </button>
                </li>
              ))}
            </ul>
            <p>Files here can be used on any of your three shop pages.</p>
          </nav>
        )}

        <section className={styles.files} aria-label={folder}>
          {phone ? null : (
            <header className={styles.head}>
              <h2>{folder}</h2>
              {search}
              <Segmented
                label="View"
                value={view}
                options={[
                  { id: 'grid', label: <Icon name="grid" size={16} />, name: 'Grid' },
                  { id: 'list', label: <Icon name="list" size={16} />, name: 'List' },
                ]}
                onChange={setView}
                className={styles.views}
              />
              <Button kind="primary" icon="upload" onClick={() => upload.current?.click()}>
                Upload
              </Button>
            </header>
          )}
          <div className={styles.scroll}>
            {shown.length ? (
              <ul className={cx(styles.cards, view === 'list' && !phone && styles.list)}>
                {shown.map((entry) => {
                  const on = entry.id === item?.id;
                  return (
                    <li key={entry.id} className={styles.card} data-on={on || undefined}>
                      <button
                        type="button"
                        className={styles.open}
                        aria-current={on || undefined}
                        onClick={() => setChosen(entry.id)}
                      >
                        <span className={styles.thumb}>
                          <img src={entry.src} alt="" />
                        </span>
                        <strong>{entry.name}</strong>
                        <small>
                          {entry.width} × {entry.height}
                        </small>
                        {view === 'list' && !phone ? (
                          <small>
                            {entry.kb} KB, {entry.folder}
                          </small>
                        ) : null}
                      </button>
                      {phone ? (
                        on ? (
                          <span className={styles.tick} data-marked aria-hidden="true">
                            <span aria-hidden="true">
                              <Icon name="check" size={13} />
                            </span>
                          </span>
                        ) : null
                      ) : (
                        <label className={styles.tick}>
                          <input
                            type="checkbox"
                            checked={ticked.includes(entry.id)}
                            onChange={(event) => {
                              setChosen(entry.id);
                              setTicked((list) =>
                                event.target.checked
                                  ? [...list, entry.id]
                                  : list.filter((id) => id !== entry.id),
                              );
                            }}
                          />
                          <span aria-hidden="true">
                            <Icon name="check" size={13} />
                          </span>
                          <span className={styles.unseen}>Select {entry.name}</span>
                        </label>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className={styles.empty}>
                {query ? 'No files match your search.' : 'No files in this folder yet.'}
              </p>
            )}
          </div>
        </section>

        {item ? (
          <aside className={styles.details} aria-label="File details">
            {phone ? (
              <>
                <span className={styles.grab} aria-hidden="true" />
                <div className={styles.summary}>
                  <img src={item.src} alt="" />
                  <div>
                    <h2>{item.name}</h2>
                    <p>
                      {size}, {item.kb} KB, in {item.folder}
                    </p>
                  </div>
                </div>
              </>
            ) : ticked.length > 1 ? (
              <>
                <h2>{ticked.length} files selected</h2>
                <Button kind="danger" icon="trash" onClick={() => setRemoving(ticked)}>
                  Delete
                </Button>
              </>
            ) : (
              <>
                <span className={styles.preview}>
                  <img src={item.src} alt={item.alt} />
                </span>
                <h2>{item.name}</h2>
                <dl>
                  <dt>Dimensions</dt>
                  <dd>{size}</dd>
                  <dt>Size</dt>
                  <dd>{item.kb} KB</dd>
                  <dt>Folder</dt>
                  <dd>{item.folder}</dd>
                </dl>
              </>
            )}
            {!phone && ticked.length > 1 ? null : (
              <>
                {altField}
                {usedIn}
                {actions}
              </>
            )}
          </aside>
        ) : null}
      </div>

      <Dialog
        open={Boolean(removing)}
        onClose={() => setRemoving(undefined)}
        title={removing && removing.length > 1 ? 'Delete these files?' : 'Delete this file?'}
        footer={
          <>
            <Button onClick={() => setRemoving(undefined)}>Cancel</Button>
            <Button kind="danger" onClick={() => remove(removing ?? [])}>
              Delete
            </Button>
          </>
        }
      >
        <p>
          {removing?.some((id) => {
            const entry = items.find((value) => value.id === id);
            return entry && placesOf(studio.state.draft, entry.src).length;
          })
            ? 'Your draft shows it. The sections that use it will lose the picture.'
            : 'It leaves your sample library.'}
        </p>
      </Dialog>
    </StudioFrame>
  );
}
