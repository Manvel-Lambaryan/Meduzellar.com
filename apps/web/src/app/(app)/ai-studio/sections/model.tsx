'use client';

import { useState } from 'react';
import { Button, Field, PageHead, Select, Switch, Tag } from '../../../../components/shell/ui';
import { can, problem, studio, type ModelInfo, type ReleaseConfig, type StudioError } from '../api';
import { DraftBar, useDraft } from '../draft';
import { Notice, Panel, Resource, Table } from '../parts';
import { useStudio } from '../shell';
import { useLoad } from '../use-load';
import styles from '../ai-studio.module.css';

type Model = ReleaseConfig['model'];

const checks: Record<string, string> = {
  AI_NOT_CONFIGURED: 'No Gemini key is configured on the server.',
  AI_KEY_REJECTED: 'Google didn’t accept the key.',
  AI_MODEL_UNAVAILABLE: 'Google doesn’t offer this model to this key.',
  AI_REGION_UNSUPPORTED: 'The Gemini API isn’t offered where this server runs.',
};

export function ModelSettings() {
  const { role } = useStudio();
  const draft = useDraft();
  const info = useLoad<ModelInfo>('models');
  const editable = can(role, 'editor');
  const model = draft.config?.model;
  const models = draft.state.data?.options.models ?? [];
  const [checked, setChecked] = useState<{ model: string; text: string; ok: boolean } | null>(null);
  const set = (change: Partial<Model>) =>
    draft.edit((config) => ({ ...config, model: { ...config.model, ...change } }));
  const number = (label: string, key: keyof Model, min: number, max: number, hint?: string) =>
    model ? (
      <Field
        label={label}
        hint={hint}
        type="number"
        min={min}
        max={max}
        value={String(model[key])}
        onChange={(event) => set({ [key]: Number(event.target.value) } as Partial<Model>)}
      />
    ) : null;
  const check = async (name: string) => {
    const result = await studio<{ available: boolean; code?: string }>('models/check', {
      body: { model: name },
    });
    if (!result.ok)
      return setChecked({ model: name, ok: false, text: problem(result.error as StudioError) });
    setChecked({
      model: name,
      ok: result.data.available,
      text: result.data.available
        ? 'Google answered: the model is available to this key.'
        : (checks[result.data.code ?? ''] ?? 'The model can’t be reached right now.'),
    });
  };
  return (
    <>
      <PageHead title="Model Settings" text="Which model answers, and how long it may take." />
      <DraftBar role={role} />
      <Resource of={draft.state}>
        {() =>
          model ? (
            <Panel
              title="Generation"
              actions={
                editable ? (
                  <Button onClick={() => void check(model.model)}>Check model</Button>
                ) : null
              }
            >
              {checked ? (
                <Notice tone={checked.ok ? 'info' : 'warn'}>
                  {checked.model}: {checked.text}
                </Notice>
              ) : null}
              <fieldset className={styles.formGrid} disabled={!editable}>
                <Select
                  label="Model"
                  value={model.model}
                  options={models}
                  onChange={(value) => set({ model: value })}
                  hint="Free-tier Gemini models only."
                />
                <div className={styles.switchRow}>
                  <span>Stream answers</span>
                  <Switch
                    label="Stream answers"
                    checked={model.streaming}
                    disabled={!editable}
                    onChange={(streaming) => set({ streaming })}
                  />
                </div>
                <div className={styles.switchRow}>
                  <span>Model’s own temperature</span>
                  <Switch
                    label="Use the model’s own temperature"
                    checked={model.temperature === null}
                    disabled={!editable}
                    onChange={(own) => set({ temperature: own ? null : 0.7 })}
                  />
                </div>
                {model.temperature === null ? null : (
                  <Field
                    label="Temperature"
                    type="number"
                    step="0.1"
                    min={0}
                    max={2}
                    value={String(model.temperature)}
                    onChange={(event) => set({ temperature: Number(event.target.value) })}
                  />
                )}
                {number(
                  'Longest answer (tokens)',
                  'maxOutputTokens',
                  64,
                  8192,
                  info.data
                    ? `The server allows up to ${info.data.limits.maxOutputTokens}.`
                    : undefined,
                )}
                {number('Time limit (seconds)', 'timeoutSeconds', 10, 120)}
                {number('Silence limit (seconds)', 'idleTimeoutSeconds', 5, 28)}
                <Select
                  label="Retry after an outage"
                  value={String(model.retries)}
                  options={[
                    { id: '0', label: 'No' },
                    { id: '1', label: 'Once' },
                  ]}
                  onChange={(value) => set({ retries: Number(value) })}
                />
                {number('Earlier turns sent', 'contextTurns', 2, 40)}
                {number('Earlier text sent (characters)', 'contextChars', 2000, 48_000)}
                <div className={styles.switchRow}>
                  <span>Estimate costs</span>
                  <Switch
                    label="Estimate costs"
                    checked={model.pricing !== null}
                    disabled={!editable}
                    onChange={(on) =>
                      set({ pricing: on ? { inputPerMillion: 0, outputPerMillion: 0 } : null })
                    }
                  />
                </div>
                {model.pricing ? (
                  <>
                    <Field
                      label="USD per million input tokens"
                      type="number"
                      step="0.001"
                      min={0}
                      value={String(model.pricing.inputPerMillion)}
                      onChange={(event) =>
                        set({
                          pricing: {
                            ...model.pricing!,
                            inputPerMillion: Number(event.target.value),
                          },
                        })
                      }
                    />
                    <Field
                      label="USD per million output tokens"
                      type="number"
                      step="0.001"
                      min={0}
                      value={String(model.pricing.outputPerMillion)}
                      onChange={(event) =>
                        set({
                          pricing: {
                            ...model.pricing!,
                            outputPerMillion: Number(event.target.value),
                          },
                        })
                      }
                    />
                  </>
                ) : null}
              </fieldset>
            </Panel>
          ) : null
        }
      </Resource>
      <Resource of={info}>
        {(data) => (
          <Panel
            title="Providers"
            text={`${data.keyConfigured ? 'A Gemini key is configured' : 'No Gemini key is configured'}. Keys live only in the server’s environment.`}
          >
            <Table
              label="Providers"
              rows={data.providers}
              keyOf={(provider) => provider.id}
              empty="No providers."
              columns={[
                { name: 'Provider', cell: (p) => p.name, wide: true },
                {
                  name: 'Status',
                  cell: (p) =>
                    p.implemented ? <Tag tone="ok">Connected</Tag> : <Tag>Not implemented</Tag>,
                },
                { name: 'Models', cell: (p) => p.models.join(', ') || '—', wide: true },
              ]}
            />
            <p className={styles.muted}>
              Limits: {data.limits.monthlyMessages} messages per person a month,{' '}
              {data.limits.dailyRequests} model requests a day for everyone,{' '}
              {data.limits.dailyEmbeddings} embedding requests a day. Search uses{' '}
              {data.embeddingModel}.
            </p>
          </Panel>
        )}
      </Resource>
    </>
  );
}
