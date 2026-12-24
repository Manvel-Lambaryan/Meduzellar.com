/** The sample meetings and what this tab changed about them: new, cancelled, invited. */
import { meetings, type Meeting } from './call-data';
import { createStore } from './store';

export const meetingStore = createStore<{
  added: Meeting[];
  cancelled: string[];
  invited: Record<string, string[]>;
}>('meetings', { added: [], cancelled: [], invited: {} });

export function useMeetings() {
  const { added, cancelled, invited } = meetingStore.use();
  return [...meetings, ...added].map((meeting) => ({
    ...meeting,
    status: cancelled.includes(meeting.id) ? ('Cancelled' as const) : meeting.status,
    people: [...meeting.people, ...(invited[meeting.id] ?? [])],
  }));
}

export const cancelMeeting = (id: string) =>
  meetingStore.set((state) => ({ cancelled: [...state.cancelled, id] }));

export const invite = (id: string, personId: string) =>
  meetingStore.set((state) => ({
    invited: { ...state.invited, [id]: [...(state.invited[id] ?? []), personId] },
  }));

export const addMeeting = (meeting: Meeting) =>
  meetingStore.set((state) => ({ added: [...state.added, meeting] }));
