'use client';

import { Area, Field, PageHead, Select } from '../../../../components/shell/ui';
import { can, languageNames, type Language, type ReleaseConfig } from '../api';
import { DraftBar, useDraft } from '../draft';
import { Notice, Panel, Resource } from '../parts';
import { useStudio } from '../shell';
import styles from '../ai-studio.module.css';

export function Identity() {
  const { role } = useStudio();
  const draft = useDraft();
  const editable = can(role, 'editor');
  const identity = draft.config?.identity;
  const set = (change: Partial<ReleaseConfig['identity']>) =>
    draft.edit((config) => ({ ...config, identity: { ...config.identity, ...change } }));
  const toggle = (language: Language, on: boolean) => {
    if (!identity) return;
    const languages = (['en', 'hy', 'ru'] as const).filter((entry) =>
      entry === language ? on : identity.languages.includes(entry),
    );
    if (languages.length) set({ languages });
  };
  return (
    <>
      <PageHead
        title="AI Identity"
        text="Who the assistant says it is, and how it introduces Meduzellar."
      />
      <DraftBar role={role} />
      <Resource of={draft.state}>
        {() =>
          identity ? (
            <Panel>
              <fieldset className={styles.form} disabled={!editable}>
                <Field
                  label="Public name"
                  maxLength={60}
                  value={identity.name}
                  onChange={(event) => set({ name: event.target.value })}
                />
                <Area
                  label="Description"
                  maxLength={500}
                  rows={3}
                  value={identity.description}
                  onChange={(event) => set({ description: event.target.value })}
                />
                <Area
                  label="Brand"
                  maxLength={1000}
                  rows={3}
                  value={identity.brand}
                  onChange={(event) => set({ brand: event.target.value })}
                />
                <Area
                  label="Personality and tone"
                  maxLength={500}
                  rows={2}
                  value={identity.personality}
                  onChange={(event) => set({ personality: event.target.value })}
                />
                <Area
                  label="Positioning"
                  hint="How to answer when someone asks why Meduzellar. Only documented features."
                  maxLength={1000}
                  rows={3}
                  value={identity.positioning}
                  onChange={(event) => set({ positioning: event.target.value })}
                />
                <fieldset className={styles.checks}>
                  <legend>Supported languages</legend>
                  {(['en', 'hy', 'ru'] as const).map((language) => (
                    <label key={language}>
                      <input
                        type="checkbox"
                        checked={identity.languages.includes(language)}
                        onChange={(event) => toggle(language, event.target.checked)}
                      />
                      {languageNames[language]}
                    </label>
                  ))}
                </fieldset>
                <Select
                  label="Default language"
                  value={identity.defaultLanguage}
                  options={[
                    { id: 'auto', label: 'The language of the question' },
                    ...identity.languages.map((id) => ({ id, label: languageNames[id] })),
                  ]}
                  onChange={(defaultLanguage) => set({ defaultLanguage })}
                />
                <Select
                  label="Naming the model"
                  value={identity.providerDisclosure}
                  options={[
                    { id: 'when-asked', label: 'Only when asked' },
                    { id: 'proactive', label: 'When relevant' },
                  ]}
                  onChange={(providerDisclosure) => set({ providerDisclosure })}
                />
              </fieldset>
              <Notice tone="info">
                The model is Google Gemini, and the assistant always says so truthfully when asked.
                Publication is refused if the settings claim Meduzellar built or trained the model.
              </Notice>
            </Panel>
          ) : null
        }
      </Resource>
    </>
  );
}
