/**
 * Sample call history, meetings and the prepared conversation of the translated call (PDF
 * section 7). None of it is a real person, call or recording.
 */
import { people } from './people';

export type Contact = {
  id: string;
  name: string;
  first: string;
  initials: string;
  tone: string;
  role: string;
};

const contact = (
  person: { id: string; name: string; initials: string; tone: string },
  role: string,
) => ({
  id: person.id,
  name: person.name,
  first: person.name.split(' ')[0]!,
  initials: person.initials,
  tone: person.tone,
  role,
});

/** The people of Messenger that the call screens list. */
export const contacts: Record<string, Contact> = {
  'leo-kim': contact(people.leo, 'Frontend engineer, Lumen Labs'),
  'ani-melkonyan': contact(people.ani, 'Product designer, design systems'),
  'sona-avetyan': contact(
    { id: 'sona-avetyan', name: 'Sona Avetyan', initials: 'SA', tone: 'plum' },
    'UX writer',
  ),
  'david-mart': contact(
    { id: 'david-mart', name: 'David Mart', initials: 'DM', tone: 'amber' },
    'Partnerships',
  ),
};

/** The order of "Start a call" and of "Add people". */
export const contactOrder = ['leo-kim', 'ani-melkonyan', 'sona-avetyan', 'david-mart'];

export const contactById = (id: string): Contact =>
  contacts[id] ??
  contact(Object.values(people).find((person) => person.id === id) ?? people.leo, 'On Meduzellar');

export type CallDirection = 'incoming' | 'outgoing' | 'missed';

export type CallRecord = {
  id: string;
  personId: string;
  direction: CallDirection;
  kind: 'voice' | 'ai';
  day: string;
  time: string;
  /** `m:ss`, absent when the call was never answered. */
  duration?: string | undefined;
  languages?: string | undefined;
};

export const callHistory: CallRecord[] = [
  {
    id: 'c1',
    personId: 'leo-kim',
    direction: 'outgoing',
    kind: 'ai',
    day: 'Today',
    time: '18:31',
    duration: '12:34',
    languages: 'Armenian and English',
  },
  {
    id: 'c2',
    personId: 'ani-melkonyan',
    direction: 'incoming',
    kind: 'voice',
    day: 'Today',
    time: '17:06',
    duration: '5:18',
  },
  {
    id: 'c3',
    personId: 'sona-avetyan',
    direction: 'missed',
    kind: 'voice',
    day: 'Today',
    time: '02:36',
  },
  {
    id: 'c4',
    personId: 'david-mart',
    direction: 'incoming',
    kind: 'ai',
    day: 'Yesterday',
    time: '19:06',
    duration: '21:05',
    languages: 'Armenian and French',
  },
  {
    id: 'c5',
    personId: 'leo-kim',
    direction: 'outgoing',
    kind: 'voice',
    day: '20 December',
    time: '20:16',
    duration: '1:32',
  },
];

/** "Outgoing AI call, 12:34, Armenian and English" */
export function callSummary(record: CallRecord) {
  const kind = record.kind === 'ai' ? 'AI call' : 'voice call';
  const direction = { incoming: 'Incoming', outgoing: 'Outgoing', missed: 'Missed' }[
    record.direction
  ];
  return [`${direction} ${kind}`, record.duration, record.languages].filter(Boolean).join(', ');
}

export type MeetingStatus = 'Accepted' | 'Awaiting reply' | 'Attended' | 'Missed' | 'Cancelled';

export type Meeting = {
  id: string;
  title: string;
  /** "Wed, Dec 23, 10:00" */
  when: string;
  /** "Thu, Dec 24" and "11:00" for the phone lists. */
  day: string;
  month: string;
  time: string;
  minutes: number;
  detail: string;
  status: MeetingStatus;
  past?: boolean;
  agenda: string;
  people: string[];
};

export const meetings: Meeting[] = [
  {
    id: 'partner',
    title: 'Partner introduction',
    when: 'Wed, Dec 23, 10:00',
    day: '23',
    month: 'Dec',
    time: '10:00',
    minutes: 30,
    detail: 'With David Mart',
    status: 'Accepted',
    agenda: 'Introductions and how both teams work.',
    people: ['david-mart'],
  },
  {
    id: 'interview',
    title: 'Interview, Mobile Developer',
    when: 'Thu, Dec 24, 11:00',
    day: '24',
    month: 'Dec',
    time: '11:00',
    minutes: 45,
    detail: 'Lumen Labs, with Leo Kim',
    status: 'Accepted',
    agenda: 'Experience, a short walkthrough of two projects, questions.',
    people: ['leo-kim'],
  },
  {
    id: 'portfolio',
    title: 'Portfolio review with Leo Kim',
    when: 'Fri, Dec 25, 15:00',
    day: '25',
    month: 'Dec',
    time: '15:00',
    minutes: 30,
    detail: 'Organized by you',
    status: 'Awaiting reply',
    agenda: 'Two recent projects and next steps.',
    people: ['leo-kim'],
  },
  {
    id: 'handover',
    title: 'Design handover',
    when: 'Yesterday, 16:00',
    day: '21',
    month: 'Dec',
    time: '16:00',
    minutes: 30,
    detail: 'Organized by you',
    status: 'Attended',
    past: true,
    agenda: 'Component notes and open questions.',
    people: ['ani-melkonyan'],
  },
  {
    id: 'budget',
    title: 'Budget review',
    when: 'Sun, Dec 20, 11:30',
    day: '20',
    month: 'Dec',
    time: '11:30',
    minutes: 45,
    detail: 'With Leo Kim',
    status: 'Missed',
    past: true,
    agenda: 'Scope and budget for the next quarter.',
    people: ['leo-kim'],
  },
  {
    id: 'one-to-one',
    title: 'One-to-one',
    when: 'Sun, Dec 20, 15:00',
    day: '20',
    month: 'Dec',
    time: '15:00',
    minutes: 30,
    detail: 'With Ani Melkonyan',
    status: 'Cancelled',
    past: true,
    agenda: 'Weekly catch-up.',
    people: ['ani-melkonyan'],
  },
];

/** The order the phone "Upcoming" list shows. */
export const phoneUpcoming = ['interview', 'portfolio', 'partner'];

export const liveMeeting = {
  id: 'weekly-sync',
  title: 'Weekly product sync',
  people: ['leo-kim', 'ani-melkonyan'],
};

export type Phrase = { from: 'them' | 'you'; original: string; translated: string };

/** The prepared Armenian and English conversation of the translated call. */
export const phrases: Phrase[] = [
  {
    from: 'them',
    original: 'Hello! Thank you for finding the time today.',
    translated: 'Բարև ձեզ։ Շնորհակալություն այսօր ժամանակ գտնելու համար։',
  },
  {
    from: 'you',
    original: 'Բարև ձեզ։ Ուրախ եմ, որ յուրաքանչյուրս կարող ենք խոսել մեր լեզվով։',
    translated: 'Hello! I am glad we can each speak our own language.',
  },
  {
    from: 'them',
    original: 'We read your proposal this morning. The design looks very strong.',
    translated: 'Այս առավոտ կարդացինք ձեր առաջարկը։ Դիզայնը շատ ուժեղ է։',
  },
  {
    from: 'you',
    original:
      'Շնորհակալություն։ Ուզում ենք, որ գործընկերները համագործակցեն առանց լեզվական արգելքի։',
    translated: 'Thank you. We want partners to work together without a language barrier.',
  },
  {
    from: 'them',
    original: 'Could we plan a short follow-up next week?',
    translated: 'Կարո՞ղ ենք հաջորդ շաբաթ կարճ հանդիպում նշանակել։',
  },
  {
    from: 'you',
    original: 'Հաճույքով։ Երեքշաբթի ինձ հարմար է։',
    translated: 'With pleasure. Tuesday works for me.',
  },
];

export const languages = ['Armenian', 'English', 'French', 'Russian'] as const;
export const languageCodes: Record<string, string> = {
  Armenian: 'HY',
  English: 'EN',
  French: 'FR',
  Russian: 'RU',
};
