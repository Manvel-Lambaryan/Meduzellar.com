/**
 * The administration screen's sample queue. No real review, report or verification is read or
 * changed; decisions only update this browser.
 */
import { createStore } from './store';

export type QueueType = 'Seller verification' | 'Product review' | 'Report';

export type QueueItem = { id: string; type: QueueType; title: string; waiting: string };

export const admin = createStore('admin', {
  queue: [
    { id: 'plotwork', type: 'Seller verification', title: 'Plotwork', waiting: '2 d' },
    { id: 'aurora', type: 'Product review', title: 'Aurora Dashboard Kit v1.5', waiting: '5 h' },
    { id: 'comment', type: 'Report', title: 'Comment on “Signal Charts Plugin”', waiting: '1 d' },
  ] as QueueItem[],
  decisions: 0,
});

export function decide(id: string) {
  admin.set((state) => ({
    queue: state.queue.filter((item) => item.id !== id),
    decisions: state.decisions + 1,
  }));
}

export const moderationActivity = [
  ['M', 'Monday', 8],
  ['T', 'Tuesday', 12],
  ['W', 'Wednesday', 6],
  ['T', 'Thursday', 14],
  ['F', 'Friday', 9],
].map(([label, name, value]) => ({
  label: String(label),
  name: String(name),
  value: Number(value),
}));

/** Audit entries before any decision made here. */
export const auditBaseline = 38;
