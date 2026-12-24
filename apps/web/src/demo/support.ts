/** Sample support cases for the seller workspace and Settings. Nothing is sent. */
import { createStore } from './store';

export type Ticket = {
  id: string;
  subject: string;
  category: string;
  state: 'Open' | 'Answered' | 'Closed';
  when: string;
  body: string;
  reply?: string | undefined;
};

export const supportStore = createStore('support', {
  tickets: [
    {
      id: 'T-1042',
      subject: 'Download link shows “not available”',
      category: 'Purchases',
      state: 'Open',
      when: '2 h ago',
      body: 'The download button on my last order says the file is not available.',
    },
    {
      id: 'T-1031',
      subject: 'Change the email on my account',
      category: 'Account',
      state: 'Answered',
      when: '11 Dec',
      body: 'I would like to sign in with a different email address.',
      reply: 'Use Settings, then Account, to change it. We send a code to confirm. (Sample reply.)',
    },
    {
      id: 'T-0987',
      subject: 'Question about shop publishing',
      category: 'Seller',
      state: 'Closed',
      when: '28 Nov',
      body: 'Do visitors see my draft changes before I publish them?',
      reply: 'No. The live shop changes only when you publish. (Sample reply.)',
    },
  ] as Ticket[],
});

export function addSampleTicket(category: string, subject: string, body: string) {
  supportStore.set((state) => {
    const last = Math.max(...state.tickets.map((ticket) => Number(ticket.id.slice(2)) || 0));
    const ticket: Ticket = {
      id: `T-${last + 1}`,
      subject,
      category,
      state: 'Open',
      when: 'just now',
      body,
    };
    return { tickets: [ticket, ...state.tickets] };
  });
}
