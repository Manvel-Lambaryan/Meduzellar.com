import { Icon, type IconName } from './icons';
import { initials, type Conversation } from './model';
import styles from './chat.module.css';

type Size = 'small' | 'medium' | 'large';

/** Initials or an icon on a tinted circle. No photos: the fixtures have none. */
export function Avatar({
  name,
  icon,
  online,
  size = 'medium',
  tone,
  mark,
}: {
  name: string;
  icon?: IconName | undefined;
  online?: boolean | undefined;
  size?: Size;
  tone?: Tone | undefined;
  /** Letters to show instead of the initials of the name. */
  mark?: string | undefined;
}) {
  return (
    <span
      className={styles.avatar}
      data-size={size}
      data-tone={tone ?? toneOf(name)}
      aria-hidden="true"
    >
      {icon ? <Icon name={icon} /> : <span>{mark ?? initials(name)}</span>}
      {online ? <span className={styles.presence} /> : null}
    </span>
  );
}

const tones = ['blue', 'teal', 'indigo', 'violet', 'plum', 'green', 'steel', 'orchid'] as const;
export type Tone = (typeof tones)[number] | 'navy' | 'azure';

/** The tints of the people and spaces in the approved design. */
const known: Record<string, Tone> = {
  'Saved Messages': 'blue',
  'Meduzellar Team': 'navy',
  'Leo Kim': 'teal',
  'Ani Melkonyan': 'indigo',
  'Meduzellar News': 'azure',
  'Product Updates': 'steel',
  'Tech & AI': 'violet',
  'Design Team': 'plum',
  Community: 'green',
  'Sona Avetyan': 'orchid',
};

/** A stable tint per name, so a person keeps their color everywhere. */
export function toneOf(name: string): Tone {
  const set = known[name];
  if (set) return set;
  let total = 0;
  for (const char of name) total = (total + char.charCodeAt(0)) % 997;
  return tones[total % tones.length]!;
}

export function ConversationAvatar({
  conversation,
  size = 'medium',
}: {
  conversation: Conversation;
  size?: Size;
}) {
  switch (conversation.kind) {
    case 'private':
      return <Avatar name={conversation.name} online={conversation.peer.online} size={size} />;
    case 'saved':
      return <Avatar name={conversation.name} icon="bookmark" size={size} />;
    case 'group':
    case 'channel':
      return <Avatar name={conversation.name} mark={conversation.mark} size={size} />;
    case 'ai':
      return <Avatar name={conversation.name} icon="robot" size={size} tone="violet" />;
  }
}
