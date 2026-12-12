import { highlightParts } from './thread';

/** Text with every match marked. Plain text only: nothing a person wrote becomes HTML. */
export function Highlight({ text, query }: { text: string; query: string }) {
  if (!query.trim()) return text;
  return highlightParts(text, query).map((part, index) =>
    part.match ? <mark key={index}>{part.text}</mark> : part.text,
  );
}
