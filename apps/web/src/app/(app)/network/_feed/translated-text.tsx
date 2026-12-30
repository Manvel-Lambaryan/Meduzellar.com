'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { ApiResult } from '../../../(auth)/api';
import s from './feed.module.css';

export type TranslationResource = {
  module: 'network.feed';
  type: 'post';
  id: string;
  field: 'text';
  contentVersion: number;
};
export type TranslationRequest = { resource: TranslationResource; targetLanguage: string };
type Languages = { resource: TranslationResource; sourceLanguage: string; targetLanguage: string };
export type TranslationResult = Languages &
  ({ status: 'translated'; translatedText: string } | { status: 'same_language' });
export type TranslationClient = {
  translate(
    request: TranslationRequest,
    options?: { signal?: AbortSignal },
  ): Promise<ApiResult<TranslationResult>>;
};
// Local lifecycle identifiers from the owner of the authorized Feed view.
// These are revisions and identity keys, never credentials or wire parameters.
export type TranslationScope = {
  account: string;
  identity: string;
  sessionRevision: string;
  accessRevision: string;
};
type Activation = { client: TranslationClient; targetLanguage: string; scope: TranslationScope };
type State =
  | { kind: 'original' | 'loading' | 'same_language' | 'unavailable' | 'revoked' }
  | { kind: 'translated'; text: string; language: string }
  | { kind: 'retry'; until: number };

export function translationLanguage(value: unknown) {
  if (typeof value !== 'string' || !value) return undefined;
  try {
    return Intl.getCanonicalLocales(value)[0];
  } catch {
    return undefined;
  }
}

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

export function translationOutcome(
  result: unknown,
  request: TranslationRequest,
  now = Date.now(),
): State {
  const response = record(result);
  if (response?.ok === true) {
    const data = record(response.data);
    const resource = record(data?.resource);
    const language = translationLanguage(data?.targetLanguage);
    const sourceLanguage = translationLanguage(data?.sourceLanguage);
    const expected = request.resource;
    if (
      resource?.module !== expected.module ||
      resource.type !== expected.type ||
      resource.id !== expected.id ||
      resource.field !== expected.field ||
      resource.contentVersion !== expected.contentVersion ||
      !language ||
      language !== request.targetLanguage ||
      !sourceLanguage
    )
      return { kind: 'unavailable' };
    if (data?.status === 'same_language')
      return sourceLanguage === language ? { kind: 'same_language' } : { kind: 'unavailable' };
    if (
      data?.status === 'translated' &&
      typeof data.translatedText === 'string' &&
      data.translatedText.trim()
    ) {
      return { kind: 'translated', text: data.translatedText, language };
    }
  }
  if (response?.ok === false && typeof response.status === 'number') {
    if ([401, 403, 404].includes(response.status)) return { kind: 'revoked' };
    if ([0, 429, 500, 502, 503, 504].includes(response.status)) {
      const seconds = record(response.error)?.retryAfter;
      const delay =
        typeof seconds === 'number' && Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0;
      return { kind: 'retry', until: Math.min(Number.MAX_SAFE_INTEGER, now + delay) };
    }
  }
  return { kind: 'unavailable' };
}

export function TranslatedText({
  original,
  resource,
  activation,
  lifecycle,
  onAccessRejected,
}: {
  original: string;
  resource: TranslationResource;
  activation?: Activation | undefined;
  lifecycle?: string | undefined;
  onAccessRejected?: (() => void) | undefined;
}) {
  const targetLanguage = translationLanguage(activation?.targetLanguage);
  if (
    !activation ||
    !targetLanguage ||
    !original.trim() ||
    !resource.id ||
    !Number.isSafeInteger(resource.contentVersion) ||
    resource.contentVersion < 1 ||
    !activation.scope.account ||
    !activation.scope.identity ||
    !activation.scope.sessionRevision ||
    !activation.scope.accessRevision
  ) {
    return <p className={s.body}>{original}</p>;
  }
  const { account, identity, sessionRevision, accessRevision } = activation.scope;
  return (
    <TranslationInteraction
      key={JSON.stringify([
        resource.module,
        resource.type,
        resource.id,
        resource.field,
        resource.contentVersion,
        account,
        identity,
        sessionRevision,
        accessRevision,
        targetLanguage,
        lifecycle,
        original,
      ])}
      original={original}
      request={{ resource, targetLanguage }}
      client={activation.client}
      onAccessRejected={onAccessRejected}
    />
  );
}

function TranslationInteraction({
  original,
  request,
  client,
  onAccessRejected,
}: {
  original: string;
  request: TranslationRequest;
  client: TranslationClient;
  onAccessRejected?: (() => void) | undefined;
}) {
  const [binding, setBinding] = useState(() => ({ client, generation: 0 }));
  // A replacement client starts a new generation even when the resource and
  // permission revisions are identical.
  if (binding.client !== client) {
    setBinding({ client, generation: binding.generation + 1 });
  }
  return (
    <TranslationRequestView
      key={binding.generation}
      original={original}
      request={request}
      client={client}
      onAccessRejected={onAccessRejected}
    />
  );
}

function TranslationRequestView({
  original,
  request,
  client,
  onAccessRejected,
}: {
  original: string;
  request: TranslationRequest;
  client: TranslationClient;
  onAccessRejected?: (() => void) | undefined;
}) {
  const [state, setState] = useState<State>({ kind: 'original' });
  const [clock, setClock] = useState(0);
  const pending = useRef<AbortController | null>(null);

  useLayoutEffect(
    () => () => {
      const previous = pending.current;
      pending.current = null;
      previous?.abort();
    },
    [],
  );

  const retryUntil = state.kind === 'retry' ? state.until : 0;
  useEffect(() => {
    if (!retryUntil) return;
    let timer: number;
    function update() {
      const now = Date.now();
      setClock(now);
      if (now < retryUntil)
        timer = window.setTimeout(update, Math.min(2_147_483_647, retryUntil - now));
    }
    update();
    return () => window.clearTimeout(timer);
  }, [retryUntil]);

  async function translate() {
    if (
      pending.current ||
      (state.kind !== 'original' && state.kind !== 'retry') ||
      (state.kind === 'retry' && Date.now() < state.until)
    )
      return;
    const current = new AbortController();
    pending.current = current;
    setState({ kind: 'loading' });
    let next: State;
    try {
      next = translationOutcome(
        await client.translate(request, { signal: current.signal }),
        request,
      );
    } catch {
      next = { kind: 'retry', until: 0 };
    }
    if (pending.current !== current || current.signal.aborted) return;
    pending.current = null;
    if (next.kind === 'retry') setClock(Date.now());
    setState(next);
    if (next.kind === 'revoked') onAccessRejected?.();
  }

  const translated = state.kind === 'translated';
  const loading = state.kind === 'loading';
  const failed = ['retry', 'unavailable', 'revoked'].includes(state.kind);
  const showAction = ['original', 'loading', 'translated', 'retry'].includes(state.kind);
  return (
    <div className={s.translationContent}>
      <p className={s.body} dir="auto" lang={translated ? state.language : undefined}>
        {translated ? state.text : original}
      </p>
      <div className={s.translationControls}>
        {showAction && (
          <button
            className={s.translationAction}
            type="button"
            aria-disabled={loading || (state.kind === 'retry' && clock < retryUntil)}
            onClick={() => {
              if (translated) setState({ kind: 'original' });
              else void translate();
            }}
          >
            {translated
              ? 'Show original'
              : loading
                ? 'Translating…'
                : failed
                  ? 'Retry'
                  : 'Translate'}
          </button>
        )}
        <span
          role="status"
          className={failed || state.kind === 'same_language' ? s.note : s.translationAnnouncement}
        >
          {failed
            ? 'Translation unavailable'
            : loading
              ? 'Translating…'
              : translated
                ? 'Translation ready.'
                : state.kind === 'same_language'
                  ? 'Already in the selected language.'
                  : ''}
        </span>
      </div>
    </div>
  );
}
