/** Which turns go with a question (MA-DEC-043). No DOM here; the API trims again. */
import { outcomeOf, type Source, type TurnAction } from './targets';

export type Turn = {
  id: string;
  from: 'you' | 'ai';
  text: string;
  /** How an answer ended, when it did not simply finish. */
  end?: 'stopped' | 'interrupted' | 'length' | 'blocked' | undefined;
  /** A question Gemini would not take: it does not go with later ones. */
  refused?: boolean | undefined;
  liked?: boolean | undefined;
  /** What the person sent the team about this answer. */
  feedback?: 'up' | 'down' | 'incorrect' | 'poor' | undefined;
  /** An action proposed with this answer (MA-DEC-044). */
  action?: TurnAction | undefined;
  /** Knowledge the answer drew on. */
  sources?: Source[] | undefined;
};

export type ChatTurn = {
  role: 'user' | 'assistant';
  text: string;
  action?: { tool: string; outcome: ReturnType<typeof outcomeOf> };
};

/** Outcomes that say the text itself was refused. */
export const refusals: ReadonlySet<string> = new Set([
  'AI_BLOCKED',
  'AI_REQUEST_REJECTED',
  'VALIDATION_FAILED',
]);

/**
 * The newest turns before the answer `answerId`, oldest first: at most 20 and 24,000
 * characters. The question being asked always goes; a refused one never goes again.
 */
export function contextFor(turns: readonly Turn[], answerId: string): ChatTurn[] {
  const before = turns
    .slice(
      0,
      turns.findIndex((turn) => turn.id === answerId),
    )
    .reverse();
  const context: ChatTurn[] = [];
  let chars = 0;
  for (const [index, turn] of before.entries()) {
    if (index > 0 && (turn.refused || turn.end === 'blocked')) continue;
    // An answer that was only an action still says what was done.
    const action = turn.from === 'ai' ? turn.action : undefined;
    if (!turn.text.trim() && !action) continue;
    chars += turn.text.length;
    if (context.length && (context.length >= 20 || chars > 24_000)) break;
    context.unshift({
      role: turn.from === 'ai' ? 'assistant' : 'user',
      text: turn.text,
      ...(action ? { action: { tool: action.tool, outcome: outcomeOf(action.status) } } : {}),
    });
  }
  return context;
}
