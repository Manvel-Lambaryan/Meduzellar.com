import { useEffect, useRef, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { projectById } from '../../../../demo/network';
import { personById } from '../../../../demo/people';
import { safeLink } from './rules';
import s from './feed.module.css';

function inline(text: string, onTopic?: (tag: string) => void): ReactNode {
  return text
    .split(
      /(https?:\/\/[^\s<>]+|\*\*[^*\n]+\*\*|__[^_\n]+__|\*[^*\n]+\*|[#@][\p{L}\p{M}\p{N}_.-]+)/gu,
    )
    .map((s, i) => {
      if (i % 2 === 0) return s;
      if (s.startsWith('#') && onTopic)
        return (
          <button type="button" key={i} onClick={() => onTopic(s.slice(1))}>
            {s}
          </button>
        );
      if (s.startsWith('@') && personById(s.slice(1)))
        return (
          <Link key={i} href={'/network/profiles/' + s.slice(1)}>
            {s}
          </Link>
        );
      if (s.startsWith('**')) return <strong key={i}>{s.slice(2, -2)}</strong>;
      if (s.startsWith('__')) return <u key={i}>{s.slice(2, -2)}</u>;
      if (s.startsWith('*')) return <em key={i}>{s.slice(1, -1)}</em>;
      const url = safeLink(s);
      return url ? (
        <a key={i} href={url} target="_blank" rel="noopener noreferrer nofollow">
          {s}
        </a>
      ) : (
        s
      );
    });
}
export function Body({
  text,
  attached = false,
  onTopic,
}: {
  text: string;
  attached?: boolean;
  onTopic?: (tag: string) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false),
    [expanded, setExpanded] = useState(false);
  useEffect(() => {
    const node = ref.current;
    if (!node || expanded) return;
    const measure = () => setMore(node.scrollHeight > node.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [text, expanded, attached]);
  return (
    <div className={s.body}>
      <div
        className={expanded ? undefined : s.clamped}
        ref={ref}
        style={{ WebkitLineClamp: attached ? 3 : 6 }}
      >
        {inline(text, onTopic)}
      </div>
      {more && (
        <button type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
          {expanded ? 'Show less' : 'Read more'}
        </button>
      )}
    </div>
  );
}
export function Project({ id, small = false }: { id: string; small?: boolean }) {
  const p = projectById(id);
  if (!p) return null;
  const stack = [p.language, ...p.topics];
  return (
    <Link className={s.project} href={'/network/projects/' + id}>
      <strong>{p.name}</strong>
      {!small && <span>{p.text}</span>}
      <small>
        {stack.slice(0, 3).join(' · ')}
        {stack.length > 3 ? ' +' + (stack.length - 3) : ''}
      </small>
    </Link>
  );
}
