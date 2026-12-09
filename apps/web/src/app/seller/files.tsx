'use client';

import { useState } from 'react';
import { api } from '../(auth)/api';
import { Icon } from './icons';
import { imageUrl, marketplace, type Passport, type Product } from './seller';
import styles from './seller.module.css';

const maxArchive = 50 * 1024 * 1024;
/** Without Blob storage (development) the archive travels inside the request. */
const maxInline = 6 * 1024 * 1024;
const maxImages = 5;

export function base64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Any picture becomes a WebP of at most 1600px; redrawing also drops its metadata. */
export async function toWebp(file: File): Promise<Blob | null> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1600 / bitmap.width, 1600 / bitmap.height);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/webp', 0.85));
  return blob?.type === 'image/webp' ? blob : null;
}

export const checkName: Record<string, string> = {
  archive: 'Archive safety',
  secrets: 'Leaked secrets',
  binaries: 'Programs and nested archives',
  commands: 'Risky commands',
  contents: 'Contents',
};

const resultName = { passed: 'Passed', notes: 'Notes', failed: 'Failed' };

export function PassportReport({ passport }: { passport: Passport }) {
  return (
    <div className={styles.passport}>
      <dl className={styles.facts}>
        {passport.checks.map((item) => (
          <div key={item.id}>
            <dt>{checkName[item.id] ?? item.id}</dt>
            <dd data-result={item.result}>{resultName[item.result]}</dd>
          </div>
        ))}
      </dl>
      {passport.checks.some((item) => item.findings.length) ? (
        <ul>
          {passport.checks.flatMap((item) =>
            item.findings.map((finding) => <li key={`${item.id}:${finding}`}>{finding}</li>),
          )}
        </ul>
      ) : null}
      <small>
        Checked {passport.checkedAt.slice(0, 10)} · {passport.files} files · {passport.scanner} ·
        SHA-256 {passport.sha256.slice(0, 12)}…
      </small>
      <small>Not checked: {passport.notCovered.join(', ')}.</small>
    </div>
  );
}

type Props = {
  product: Pick<Product, 'id' | 'version' | 'images' | 'package'> | null;
  onChange: (product: Product) => void;
};

/** Files attach to a saved product, so a new one offers to save first. */
function SaveFirst() {
  return (
    <button type="submit" form="product" className={styles.primary}>
      Save draft to choose files
    </button>
  );
}

export function Gallery({ product, onChange }: Props) {
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);

  async function add(file: File) {
    if (!product) return;
    setBusy(true);
    setMessage('Uploading…');
    const blob = await toWebp(file).catch(() => null);
    const result = blob
      ? await api<Product>(marketplace(`seller/products/${product.id}/images`), {
          method: 'POST',
          ifMatch: product.version,
          body: { data: await base64(blob) },
        })
      : null;
    setBusy(false);
    if (result?.ok) {
      onChange(result.data);
      return setMessage('Image added.');
    }
    setMessage('This image could not be added.');
  }

  async function remove(sha256: string) {
    if (!product) return;
    const result = await api<Product>(
      marketplace(`seller/products/${product.id}/images/${sha256}`),
      { method: 'DELETE', ifMatch: product.version },
    );
    if (result.ok) onChange(result.data);
    setMessage(result.ok ? 'Image removed.' : 'This image could not be removed.');
  }

  return (
    <>
      {product ? null : <SaveFirst />}
      <label className={styles.drop}>
        <Icon name="upload" />
        <strong>Upload Cover & Gallery</strong>
        <span>The first image is the cover.</span>
        <input
          type="file"
          accept="image/png,image/jpeg,image/webp"
          disabled={!product || busy || product.images.length >= maxImages}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void add(file);
          }}
        />
        <small>PNG, JPG, WEBP · up to {maxImages} images · 1600 × 900 recommended</small>
      </label>
      <p aria-live="polite">{message}</p>
      <div className={styles.thumbs}>
        {product?.images.map((sha256, index) => (
          <figure key={sha256}>
            <img src={imageUrl(product.id, sha256)} alt={`Image ${index + 1}`} />
            <button type="button" onClick={() => void remove(sha256)}>
              Remove image {index + 1}
            </button>
          </figure>
        ))}
      </div>
    </>
  );
}

/** Puts the archive where the server will check it; a string is what went wrong. */
async function archiveBody(
  id: string,
  file: File,
): Promise<{ data: string } | { upload: string } | string> {
  const ticket = await api<{ mode: 'blob' | 'inline'; pathname?: string; token?: string }>(
    marketplace(`seller/products/${id}/uploads`),
    { method: 'POST', body: {} },
  );
  if (!ticket.ok) return 'Uploading isn’t available right now.';
  const { mode, pathname, token } = ticket.data;
  if (mode !== 'blob' || !pathname || !token) {
    if (file.size > maxInline) return 'On this computer the ZIP must be 6 MB or smaller.';
    return { data: await base64(file) };
  }
  try {
    const { put } = await import('@vercel/blob/client');
    await put(pathname, file, {
      access: 'private',
      token,
      contentType: 'application/zip',
      multipart: file.size > 8 * 1024 * 1024,
    });
  } catch {
    return 'The upload did not finish. Try again.';
  }
  return { upload: pathname };
}

export function CodePackage({ product, onChange }: Props) {
  const [message, setMessage] = useState('');
  const [refused, setRefused] = useState<Passport | null>(null);
  const [busy, setBusy] = useState(false);

  async function add(file: File) {
    if (!product) return;
    if (file.size > maxArchive) return setMessage('The ZIP must be 50 MB or smaller.');
    setBusy(true);
    setRefused(null);
    setMessage('Uploading…');
    const body = await archiveBody(product.id, file);
    if (typeof body === 'string') {
      setBusy(false);
      return setMessage(body);
    }
    setMessage('Checking…');
    const result = await api<{ accepted: boolean; passport: Passport; product?: Product }>(
      marketplace(`seller/products/${product.id}/package`),
      { method: 'POST', ifMatch: product.version, body },
    );
    setBusy(false);
    if (!result.ok) return setMessage('The file could not be checked, so it was not accepted.');
    if (result.data.product) {
      onChange(result.data.product);
      return setMessage('Checks passed. The code is stored privately.');
    }
    setRefused(result.data.passport);
    setMessage('Not accepted. Fix these and upload again; the file was not stored.');
  }

  const shown = refused ?? product?.package;
  return (
    <>
      {product ? null : <SaveFirst />}
      <label>
        Code archive (ZIP, up to 50 MB)
        <input
          type="file"
          accept=".zip,application/zip"
          disabled={!product || busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = '';
            if (file) void add(file);
          }}
        />
      </label>
      <p aria-live="polite">{message}</p>
      {shown ? <PassportReport passport={shown} /> : null}
    </>
  );
}
