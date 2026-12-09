import { Icon, type IconName } from './icons';
import { initials, type Conversation } from './model';
import styles from './chat.module.css';

type Size = 'small' | 'medium' | 'large';

/** Initials or an icon on a sapphire tile. No photos: the fixtures have none. */
export function Avatar({
  name,
  icon,
  online,
  size = 'medium',
  tone = 0,
}: {
  name: string;
  icon?: IconName | undefined;
  online?: boolean | undefined;
  size?: Size;
  tone?: number;
}) {
  return (
    <span className={styles.avatar} data-size={size} data-tone={tone % 4} aria-hidden="true">
      {icon ? <Icon name={icon} /> : <span>{initials(name)}</span>}
      {online ? <span className={styles.presence} /> : null}
    </span>
  );
}

const groupIcons = {
  team: 'team',
  community: 'community',
  palette: 'palette',
  layers: 'layers',
  support: 'headset',
} as const satisfies Record<string, IconName>;

/** A stable tint per name, so a person keeps their color everywhere. */
export function toneOf(name: string): number {
  let total = 0;
  for (const char of name) total = (total + char.charCodeAt(0)) % 997;
  return total % 4;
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
      return (
        <Avatar
          name={conversation.name}
          online={conversation.peer.online}
          size={size}
          tone={toneOf(conversation.name)}
        />
      );
    case 'group':
      return <Avatar name={conversation.name} icon={groupIcons[conversation.icon]} size={size} />;
    case 'channel':
      return <Avatar name={conversation.name} icon={conversation.icon} size={size} />;
    case 'ai':
      return <Avatar name={conversation.name} icon="robot" online size={size} tone={3} />;
  }
}
