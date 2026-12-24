'use client';

import Link from 'next/link';
import { useId } from 'react';
import { personById } from '../../../demo/people';
import { Avatar } from '../avatar';
import { Icon } from '../icons';
import s from './details-panel.module.css';

/** The details of a sample person's chat: their profile and this chat's notifications. */
export function SampleDetails({
  id,
  name,
  muted,
  onMute,
}: {
  id: string;
  name: string;
  muted: boolean;
  onMute: (muted: boolean) => void;
}) {
  const label = useId();
  return (
    <>
      <div className={s.hero}>
        <Avatar name={name} size="large" />
        <p className={s.name}>{name}</p>
        <p className={s.title}>{personById(id)?.headline}</p>
        <Link href={`/network/profiles/${id}`} className={s.profile}>
          <Icon name="user" />
          View professional profile
        </Link>
      </div>
      <div className={s.notifications}>
        <span id={label}>Notifications</span>
        <button
          type="button"
          role="switch"
          aria-checked={!muted}
          aria-labelledby={label}
          className={s.switch}
          onClick={() => onMute(!muted)}
        />
      </div>
    </>
  );
}
