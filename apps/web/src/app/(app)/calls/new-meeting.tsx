'use client';

/** "New meeting": a title, a day and a time, kept in this tab only. */
import { useState } from 'react';
import { toast } from '../../../components/shell/toast';
import { Button, Dialog, Field } from '../../../components/shell/ui';
import { addMeeting } from '../../../demo/meetings';

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function NewMeeting({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [date, setDate] = useState('2026-12-28');
  const [time, setTime] = useState('10:00');
  const ready = title.trim() && date && time;
  const create = () => {
    const when = new Date(`${date}T${time}`);
    const day = String(when.getDate());
    const month = months[when.getMonth()]!;
    addMeeting({
      id: `new-${when.getTime()}`,
      title: title.trim(),
      when: `${days[when.getDay()]}, ${month} ${day}, ${time}`,
      day,
      month,
      time,
      minutes: 30,
      detail: 'Organized by you',
      status: 'Awaiting reply',
      agenda: 'No agenda yet.',
      people: [],
    });
    setTitle('');
    onClose();
    toast('Meeting added. Invitations are simulated.');
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="New meeting"
      footer={
        <>
          <Button size="md" onClick={onClose}>
            Cancel
          </Button>
          <Button kind="primary" size="md" disabled={!ready} onClick={create}>
            Create
          </Button>
        </>
      }
    >
      <Field
        label="Title"
        value={title}
        maxLength={80}
        onChange={(event) => setTitle(event.target.value)}
      />
      <Field
        label="Date"
        type="date"
        value={date}
        onChange={(event) => setDate(event.target.value)}
      />
      <Field
        label="Time"
        type="time"
        value={time}
        onChange={(event) => setTime(event.target.value)}
      />
    </Dialog>
  );
}
