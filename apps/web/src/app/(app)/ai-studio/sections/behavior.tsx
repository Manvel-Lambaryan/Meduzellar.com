'use client';

import {
  Area,
  Button,
  Field,
  IconButton,
  PageHead,
  Select,
  Switch,
} from '../../../../components/shell/ui';
import { can, type ReleaseConfig } from '../api';
import { DraftBar, useDraft } from '../draft';
import { Notice, Panel, Resource } from '../parts';
import { useStudio } from '../shell';
import styles from '../ai-studio.module.css';

type Behaviour = ReleaseConfig['behavior'];

const choices = {
  formality: [
    { id: 'casual', label: 'Casual' },
    { id: 'neutral', label: 'Neutral' },
    { id: 'formal', label: 'Formal' },
  ],
  conciseness: [
    { id: 'brief', label: 'Brief' },
    { id: 'balanced', label: 'Balanced' },
    { id: 'thorough', label: 'Thorough' },
  ],
  technicalDepth: [
    { id: 'plain', label: 'Plain words' },
    { id: 'balanced', label: 'Balanced' },
    { id: 'technical', label: 'Technical' },
  ],
  greeting: [
    { id: 'none', label: 'No greeting' },
    { id: 'brief', label: 'Brief greeting' },
    { id: 'warm', label: 'Warm greeting' },
  ],
  formatting: [
    { id: 'markdown', label: 'Headings and lists when useful' },
    { id: 'plain', label: 'Plain paragraphs' },
  ],
  uncertainty: [
    { id: 'state', label: 'Say it is unsure' },
    { id: 'ask', label: 'Ask a clarifying question' },
  ],
  competitors: [
    { id: 'factual', label: 'Answer factually' },
    { id: 'decline', label: 'Decline to compare' },
  ],
} as const;

export function Behavior() {
  const { role } = useStudio();
  const draft = useDraft();
  const editable = can(role, 'editor');
  const behavior = draft.config?.behavior;
  const set = (change: Partial<Behaviour>) =>
    draft.edit((config) => ({ ...config, behavior: { ...config.behavior, ...change } }));
  const choice = <K extends keyof typeof choices>(label: string, key: K) =>
    behavior ? (
      <Select
        label={label}
        value={behavior[key] as string}
        options={choices[key] as readonly { id: string; label: string }[]}
        onChange={(value) => set({ [key]: value } as Partial<Behaviour>)}
      />
    ) : null;
  return (
    <>
      <PageHead title="Behavior" text="How answers are written." />
      <DraftBar role={role} />
      <Resource of={draft.state}>
        {() =>
          behavior ? (
            <>
              <Panel>
                <fieldset className={styles.formGrid} disabled={!editable}>
                  {choice('Formality', 'formality')}
                  {choice('Length', 'conciseness')}
                  {choice('Technical depth', 'technicalDepth')}
                  {choice('Greeting', 'greeting')}
                  {choice('Formatting', 'formatting')}
                  {choice('When unsure', 'uncertainty')}
                  {choice('Other products', 'competitors')}
                  <div className={styles.switchRow}>
                    <span>Offer follow-up suggestions</span>
                    <Switch
                      label="Offer follow-up suggestions"
                      checked={behavior.followUps}
                      disabled={!editable}
                      onChange={(followUps) => set({ followUps })}
                    />
                  </div>
                  <Area
                    className={styles.span}
                    label="Features Meduzellar doesn’t have"
                    maxLength={500}
                    rows={2}
                    value={behavior.unsupportedFeatures}
                    onChange={(event) => set({ unsupportedFeatures: event.target.value })}
                  />
                </fieldset>
                <Notice tone="info">
                  These settings can’t turn off the rules that always apply: honesty about the
                  model, no claimed actions, private instructions and no requests for secrets.
                </Notice>
              </Panel>
              <Panel
                title="Terminology"
                text="Words the assistant should use a certain way."
                actions={
                  editable ? (
                    <Button
                      icon="plus"
                      disabled={behavior.terminology.length >= 30}
                      onClick={() =>
                        set({ terminology: [...behavior.terminology, { term: '', guidance: '' }] })
                      }
                    >
                      Add term
                    </Button>
                  ) : null
                }
              >
                <fieldset className={styles.form} disabled={!editable}>
                  {behavior.terminology.map((entry, index) => {
                    const change = (next: Partial<typeof entry>) =>
                      set({
                        terminology: behavior.terminology.map((item, at) =>
                          at === index ? { ...item, ...next } : item,
                        ),
                      });
                    return (
                      <div key={index} className={styles.termRow}>
                        <Field
                          label="Term"
                          maxLength={60}
                          value={entry.term}
                          onChange={(event) => change({ term: event.target.value })}
                        />
                        <Field
                          label="Guidance"
                          maxLength={200}
                          value={entry.guidance}
                          onChange={(event) => change({ guidance: event.target.value })}
                        />
                        {editable ? (
                          <IconButton
                            icon="trash"
                            label={`Remove ${entry.term || 'term'}`}
                            onClick={() =>
                              set({
                                terminology: behavior.terminology.filter((_, at) => at !== index),
                              })
                            }
                          />
                        ) : null}
                      </div>
                    );
                  })}
                  {behavior.terminology.length ? null : (
                    <p className={styles.muted}>No terms yet.</p>
                  )}
                </fieldset>
              </Panel>
            </>
          ) : null
        }
      </Resource>
    </>
  );
}
