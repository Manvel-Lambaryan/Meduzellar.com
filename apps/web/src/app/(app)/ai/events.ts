/** Server-sent events, read from a `fetch` response (no DOM, so Jest can test it). */

export type ServerEvent = { event: string; data: string };

/** Splits a server-sent event stream; each call returns the events it completed. */
export function eventSplitter() {
  let buffer = '';
  return (chunk: string): ServerEvent[] => {
    buffer += chunk;
    const blocks = buffer.split(/\r?\n\r?\n/);
    buffer = blocks.pop() ?? '';
    return blocks.flatMap((block) => {
      let event = 'message';
      const data: string[] = [];
      for (const line of block.split(/\r?\n/)) {
        if (line.startsWith('event:')) event = line.slice(6).trim();
        else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      }
      return data.length ? [{ event, data: data.join('\n') }] : [];
    });
  };
}
