import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ConversationView } from '../conversation-view';
import { findConversation } from '../fixtures';
import { LiveConversationView } from '../live/live-conversation';
import { isLiveId } from '../live/api';

type Props = { params: Promise<{ conversationId: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const conversation = findConversation((await params).conversationId);
  return { title: conversation ? `${conversation.name} · Chat · Meduzellar` : 'Chat · Meduzellar' };
}

/**
 * A UUID is a real private conversation: the Messenger API decides whether this viewer may
 * see it. Any other id is a sample group, channel or AI conversation, or does not exist.
 */
export default async function ConversationPage({ params }: Props) {
  const { conversationId } = await params;
  if (isLiveId(conversationId)) return <LiveConversationView id={conversationId.toLowerCase()} />;
  if (!findConversation(conversationId)) notFound();
  return <ConversationView id={conversationId} />;
}
