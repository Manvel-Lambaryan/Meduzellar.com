'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { Icon } from '../icons';
import chat from '../chat.module.css';
import {
  audioTypes,
  documentTypes,
  imageTypes,
  kindOf,
  sizeText,
  videoTypes,
  type AttachmentKind,
} from './files';
import { FloatingMenu, MenuItem } from './floating-menu';
import { LocalPreview } from './media';
import styles from './media.module.css';
import type { UploadItem, UploadManager } from './uploads';

/** Files waiting in the composer (MA-DEC-038): choosing, ordering and removing them. */

type Choice = 'photo' | 'video' | 'file' | 'document' | 'audio';
const accepts: Record<Choice, string> = {
  photo: imageTypes,
  video: videoTypes,
  audio: audioTypes,
  document: documentTypes,
  file: '',
};

/** A photo or video the chat cannot show (HEIC, MOV) is sent as a file instead. */
const kindFor = (file: File, choice: Choice | null): AttachmentKind => {
  const kind = kindOf(file.name, file.type);
  if (!choice) return kind;
  const wanted = { photo: 'image', video: 'video', audio: 'audio', file: 'file', document: 'file' }[
    choice
  ] as AttachmentKind;
  return wanted === kind ? kind : 'file';
};

/** Adds files and says what could not be added. */
export function useAddFiles(
  uploads: UploadManager,
  conversationId: string,
  announce: (text: string) => void,
) {
  return async (files: readonly File[], choice: Choice | null = null) => {
    if (!files.length) return;
    const problem = await uploads.add(
      conversationId,
      files.map((file) => ({ file, kind: kindFor(file, choice) })),
    );
    if (problem) announce(problem);
  };
}

export function AttachMenu({
  anchor,
  onClose,
  onFiles,
  onVoice,
}: {
  anchor: HTMLElement | null;
  onClose: () => void;
  onFiles: (files: File[], choice: Choice) => void;
  onVoice: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const choice = useRef<Choice>('file');
  const pick = (next: Choice) => () => {
    onClose();
    choice.current = next;
    const element = input.current;
    if (!element) return;
    element.accept = accepts[next];
    element.click();
  };
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        data-testid="file-input"
        onChange={(event) => {
          onFiles([...(event.target.files ?? [])], choice.current);
          // Choosing the same file again is a change too.
          event.target.value = '';
        }}
      />
      {anchor ? (
        <FloatingMenu anchor={anchor} label="Attach" onClose={onClose}>
          <MenuItem icon="image" onClick={pick('photo')}>
            Photo
          </MenuItem>
          <MenuItem icon="video" onClick={pick('video')}>
            Video
          </MenuItem>
          <MenuItem icon="file" onClick={pick('file')}>
            File
          </MenuItem>
          <MenuItem icon="fileText" onClick={pick('document')}>
            Document
          </MenuItem>
          <MenuItem icon="music" onClick={pick('audio')}>
            Audio file
          </MenuItem>
          <MenuItem
            icon="mic"
            onClick={() => {
              onClose();
              onVoice();
            }}
          >
            Voice message
          </MenuItem>
        </FloatingMenu>
      ) : null}
    </>
  );
}

const dragType = 'application/x-meduzellar-upload';

/** Files dragged over the conversation; true while they are above it. */
export function useFileDrop(
  target: RefObject<HTMLElement | null>,
  enabled: boolean,
  onFiles: (files: File[]) => void,
  onFolder: () => void,
): boolean {
  const [over, setOver] = useState(false);
  const latest = useRef({ onFiles, onFolder });
  useEffect(() => {
    latest.current = { onFiles, onFolder };
  });
  useEffect(() => {
    const element = target.current;
    if (!element || !enabled) return;
    let depth = 0;
    const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files') ?? false;
    const enter = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      depth += 1;
      setOver(true);
    };
    const leave = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setOver(false);
    };
    const above = (event: DragEvent) => {
      if (!hasFiles(event) || !event.dataTransfer) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
    };
    const drop = (event: DragEvent) => {
      depth = 0;
      setOver(false);
      if (!hasFiles(event) || !event.dataTransfer) return;
      event.preventDefault();
      const files: File[] = [];
      let folder = false;
      for (const item of event.dataTransfer.items) {
        if (item.kind !== 'file') continue;
        if (item.webkitGetAsEntry()?.isDirectory) folder = true;
        else {
          const file = item.getAsFile();
          if (file) files.push(file);
        }
      }
      if (folder) latest.current.onFolder();
      if (files.length) latest.current.onFiles(files);
    };
    element.addEventListener('dragenter', enter);
    element.addEventListener('dragleave', leave);
    element.addEventListener('dragover', above);
    element.addEventListener('drop', drop);
    return () => {
      element.removeEventListener('dragenter', enter);
      element.removeEventListener('dragleave', leave);
      element.removeEventListener('dragover', above);
      element.removeEventListener('drop', drop);
      setOver(false);
    };
  }, [enabled, target]);
  return over;
}

const stateText = (item: UploadItem) =>
  item.state === 'failed'
    ? (item.error ?? 'Not uploaded')
    : item.state === 'ready'
      ? sizeText(item.size)
      : item.state === 'checking'
        ? 'Checking…'
        : item.state === 'waiting'
          ? 'Waiting…'
          : `${Math.floor(item.progress * 100)}%`;

/** The chosen files above the message field, in the order they will be sent. */
export function AttachmentTray({
  items,
  uploads,
  conversationId,
  announce,
}: {
  items: readonly UploadItem[];
  uploads: UploadManager;
  conversationId: string;
  announce: (text: string) => void;
}) {
  const list = useRef<HTMLUListElement>(null);
  const convertible = items.filter((item) => {
    const kind = kindOf(item.name, item.file.type);
    return kind === 'image' || kind === 'video';
  });
  const asFiles = convertible.length > 0 && convertible.every((item) => item.kind === 'file');
  const ready = items.filter((item) => item.state === 'ready').length;
  const failed = items.filter((item) => item.state === 'failed').length;

  function remove(id: string) {
    const index = items.findIndex((item) => item.id === id);
    uploads.remove(id);
    // Focus goes to the neighbour, not to the top of the page.
    requestAnimationFrame(() => {
      const left = list.current?.querySelectorAll<HTMLElement>('[data-remove]');
      (
        left?.[Math.min(index, left.length - 1)] ??
        document.querySelector<HTMLElement>('[data-composer-field]')
      )?.focus();
    });
  }

  return (
    <div className={styles.tray} data-testid="attachment-tray">
      <ul ref={list} aria-label="Files to send">
        {items.map((item, index) => (
          <li
            key={item.id}
            className={styles.trayItem}
            data-state={item.state}
            data-testid="tray-item"
            draggable
            onDragStart={(event) => {
              event.dataTransfer.setData(dragType, item.id);
              event.dataTransfer.effectAllowed = 'move';
            }}
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes(dragType)) event.preventDefault();
            }}
            onDrop={(event) => {
              const id = event.dataTransfer.getData(dragType);
              if (!id) return;
              event.preventDefault();
              uploads.place(id, item.id);
            }}
          >
            <div className={styles.trayPicture}>
              <LocalPreview item={item} />
              {item.state !== 'ready' && item.state !== 'failed' ? (
                <progress max={1} value={item.progress} aria-label={`Uploading ${item.name}`} />
              ) : null}
            </div>
            <p className={styles.trayName} title={item.name}>
              {item.name}
            </p>
            <p className={styles.trayState}>{stateText(item)}</p>
            <div className={styles.trayTools}>
              {items.length > 1 ? (
                <>
                  <button
                    type="button"
                    aria-label={`Move ${item.name} earlier`}
                    disabled={index === 0}
                    onClick={() => uploads.move(item.id, -1)}
                  >
                    <Icon name="back" />
                  </button>
                  <button
                    type="button"
                    aria-label={`Move ${item.name} later`}
                    disabled={index === items.length - 1}
                    data-flip
                    onClick={() => uploads.move(item.id, 1)}
                  >
                    <Icon name="back" />
                  </button>
                </>
              ) : null}
              {item.state === 'failed' && item.canRetry ? (
                <button
                  type="button"
                  aria-label={`Retry ${item.name}`}
                  onClick={() => uploads.retry(item.id)}
                >
                  <Icon name="refresh" />
                </button>
              ) : null}
              <button
                type="button"
                data-remove
                aria-label={
                  item.state === 'ready' || item.state === 'failed'
                    ? `Remove ${item.name}`
                    : `Cancel ${item.name}`
                }
                onClick={() => remove(item.id)}
              >
                <Icon name="close" />
              </button>
            </div>
          </li>
        ))}
      </ul>
      {convertible.length ? (
        <label className={styles.asFiles}>
          <input
            type="checkbox"
            checked={asFiles}
            onChange={(event) =>
              void uploads
                .sendAsFiles(conversationId, event.target.checked)
                .then((problem) => problem && announce(problem))
            }
          />
          <span>
            Send as files
            <small>
              {asFiles
                ? 'Originals, unchanged. Details such as the place stay inside.'
                : 'Off: photos are made lighter and lose details such as the place.'}
            </small>
          </span>
        </label>
      ) : null}
      <p className={chat.visuallyHidden} role="status">
        {failed
          ? `${failed} of ${items.length} files didn’t upload.`
          : ready === items.length
            ? `${items.length === 1 ? 'File' : `${items.length} files`} ready to send.`
            : `${ready} of ${items.length} files uploaded.`}
      </p>
    </div>
  );
}
