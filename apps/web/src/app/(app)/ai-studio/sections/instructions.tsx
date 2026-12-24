'use client';

import { useState } from 'react';
import {
  Area,
  Button,
  Chips,
  Dialog,
  Field,
  IconButton,
  PageHead,
  Select,
  Switch,
  Tag,
} from '../../../../components/shell/ui';
import { can, type Instruction } from '../api';
import { DraftBar, useDraft } from '../draft';
import { Panel, Resource } from '../parts';
import { useStudio } from '../shell';
import styles from '../ai-studio.module.css';

function Editor({
  instruction,
  categories,
  onSave,
  onClose,
}: {
  instruction: Instruction;
  categories: Array<{ id: string; name: string }>;
  onSave: (instruction: Instruction) => void;
  onClose: () => void;
}) {
  const [value, setValue] = useState(instruction);
  const ready = value.title.trim() && value.text.trim();
  return (
    <Dialog
      open
      onClose={onClose}
      title={instruction.title ? 'Edit instruction' : 'New instruction'}
      wide
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button kind="primary" disabled={!ready} onClick={() => onSave(value)}>
            Keep in draft
          </Button>
        </>
      }
    >
      <div className={styles.form}>
        <Field
          label="Title"
          maxLength={120}
          value={value.title}
          onChange={(event) => setValue({ ...value, title: event.target.value })}
        />
        <Select
          label="Category"
          value={value.category}
          options={categories.map((c) => ({ id: c.id, label: c.name }))}
          onChange={(category) => setValue({ ...value, category })}
        />
        <Area
          label="Instruction"
          hint="Plain statements. Secrets and claims about training a model are refused at publication."
          maxLength={4000}
          rows={8}
          value={value.text}
          onChange={(event) => setValue({ ...value, text: event.target.value })}
        />
      </div>
    </Dialog>
  );
}

export function Instructions() {
  const { role } = useStudio();
  const draft = useDraft();
  const editable = can(role, 'editor');
  const [filter, setFilter] = useState('all');
  const [editing, setEditing] = useState<Instruction | null>(null);
  const items = draft.config?.instructions;
  const categories = draft.state.data?.options.categories ?? [];
  const name = (id: string) => categories.find((c) => c.id === id)?.name ?? id;
  const set = (next: (items: Instruction[]) => Instruction[]) =>
    draft.edit((config) => ({ ...config, instructions: next(config.instructions) }));
  const move = (id: string, step: number) =>
    set((current) => {
      const at = current.findIndex((item) => item.id === id);
      const to = at + step;
      if (at < 0 || to < 0 || to >= current.length) return current;
      const next = [...current];
      [next[at], next[to]] = [next[to]!, next[at]!];
      return next;
    });
  return (
    <>
      <PageHead
        title="System Instructions"
        text="Sent with every conversation, after the rules that always apply. People using the assistant never see them."
      />
      <DraftBar role={role} />
      <Resource of={draft.state}>
        {() =>
          items ? (
            <Panel
              actions={
                editable ? (
                  <Button
                    icon="plus"
                    disabled={items.length >= 40}
                    onClick={() =>
                      setEditing({
                        id: crypto.randomUUID(),
                        title: '',
                        category: categories[0]?.id ?? 'identity',
                        text: '',
                        enabled: true,
                      })
                    }
                  >
                    New instruction
                  </Button>
                ) : null
              }
            >
              <Chips
                label="Category"
                value={filter}
                onChange={setFilter}
                options={[
                  { id: 'all', label: 'All' },
                  ...categories
                    .filter((c) => items.some((item) => item.category === c.id))
                    .map((c) => ({ id: c.id, label: c.name })),
                ]}
              />
              <ul className={styles.cards}>
                {items
                  .filter((item) => filter === 'all' || item.category === filter)
                  .map((item) => (
                    <li key={item.id} data-off={!item.enabled || undefined}>
                      <div>
                        <h3>{item.title}</h3>
                        <Tag>{name(item.category)}</Tag>
                        <p>{item.text}</p>
                      </div>
                      <div className={styles.cardTools}>
                        <Switch
                          label={`Enable ${item.title}`}
                          checked={item.enabled}
                          disabled={!editable}
                          onChange={(enabled) =>
                            set((current) =>
                              current.map((entry) =>
                                entry.id === item.id ? { ...entry, enabled } : entry,
                              ),
                            )
                          }
                        />
                        {editable ? (
                          <>
                            <IconButton
                              icon="arrowUp"
                              label={`Move ${item.title} up`}
                              onClick={() => move(item.id, -1)}
                            />
                            <IconButton
                              icon="arrowDown"
                              label={`Move ${item.title} down`}
                              onClick={() => move(item.id, 1)}
                            />
                            <IconButton
                              icon="edit"
                              label={`Edit ${item.title}`}
                              onClick={() => setEditing(item)}
                            />
                            <IconButton
                              icon="trash"
                              label={`Remove ${item.title}`}
                              onClick={() =>
                                set((current) => current.filter((entry) => entry.id !== item.id))
                              }
                            />
                          </>
                        ) : null}
                      </div>
                    </li>
                  ))}
              </ul>
              {items.length ? null : <p className={styles.muted}>No instructions.</p>}
            </Panel>
          ) : null
        }
      </Resource>
      {editing ? (
        <Editor
          key={editing.id}
          instruction={editing}
          categories={categories}
          onClose={() => setEditing(null)}
          onSave={(value) => {
            set((current) =>
              current.some((entry) => entry.id === value.id)
                ? current.map((entry) => (entry.id === value.id ? value : entry))
                : [...current, value],
            );
            setEditing(null);
          }}
        />
      ) : null}
    </>
  );
}
