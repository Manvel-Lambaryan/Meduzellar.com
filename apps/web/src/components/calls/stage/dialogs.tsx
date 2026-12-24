'use client';

/** The layers a running call can open: devices, more people, and consent to translate. */
import { useState } from 'react';
import { call, setCallKind, type CallSession } from '../../../demo/calls';
import { contactById, contactOrder } from '../../../demo/call-data';
import { Avatar, Button, Dialog, Select } from '../../shell/ui';
import { consentText } from './setup';
import styles from './stage.module.css';

export function Devices({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [microphone, setMicrophone] = useState('Default microphone');
  const [speaker, setSpeaker] = useState('Default speaker');
  const [camera, setCamera] = useState('Default camera');
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Devices"
      footer={
        <Button kind="primary" size="md" onClick={onClose}>
          Done
        </Button>
      }
    >
      <Select
        label="Microphone"
        value={microphone}
        options={['Default microphone']}
        onChange={setMicrophone}
      />
      <Select label="Speaker" value={speaker} options={['Default speaker']} onChange={setSpeaker} />
      <Select label="Camera" value={camera} options={['Default camera']} onChange={setCamera} />
    </Dialog>
  );
}

export function AddPeople({
  session,
  open,
  onClose,
}: {
  session: CallSession;
  open: boolean;
  onClose: () => void;
}) {
  const others = contactOrder.filter((id) => !session.people.includes(id));
  return (
    <Dialog open={open} onClose={onClose} title="Add people">
      {others.length ? (
        <ul className={styles.addList}>
          {others.map((id) => {
            const person = contactById(id);
            return (
              <li key={id}>
                <Avatar face={person} size={32} />
                <span>{person.name}</span>
                <Button
                  aria-label={`Add ${person.name}`}
                  onClick={() => call.set({ people: [...session.people, id] })}
                >
                  Add
                </Button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p>Everyone is in the call.</p>
      )}
    </Dialog>
  );
}

export function Consent({
  name,
  open,
  onClose,
}: {
  name: string;
  open: boolean;
  onClose: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="AI translation call (planned)"
      footer={
        <>
          <Button size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button
            kind="primary"
            size="md"
            icon="translate"
            onClick={() => {
              setCallKind('ai');
              onClose();
            }}
          >
            I agree, translate
          </Button>
        </>
      }
    >
      <p>{consentText(name)}</p>
    </Dialog>
  );
}
