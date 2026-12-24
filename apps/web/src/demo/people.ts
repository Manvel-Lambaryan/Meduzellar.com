/** Sample people and companies from the approved design. None of them is a real account. */
export type Person = {
  id: string;
  name: string;
  initials: string;
  tone: string;
  headline: string;
  /** What Discover and the phone screens show under the headline. */
  place: string;
  mutual: number;
  open?: boolean;
  tags: string[];
  connected?: string;
};

export const people = {
  mira: {
    id: 'mira',
    name: 'Mira Tester',
    initials: 'MT',
    tone: 'blue',
    headline: 'Product designer · marketplaces and creator tools',
    place: 'Independent, Yerevan',
    mutual: 0,
    open: true,
    tags: ['Figma', 'Design systems', 'Research'],
  },
  david: {
    id: 'david-chen',
    name: 'David Chen',
    initials: 'DC',
    tone: 'teal',
    headline: 'Senior software engineer · distributed systems',
    place: 'Northline Software, London',
    mutual: 6,
    open: true,
    tags: ['TypeScript', 'Go', 'PostgreSQL'],
  },
  ani: {
    id: 'ani-melkonyan',
    name: 'Ani Melkonyan',
    initials: 'AM',
    tone: 'indigo',
    headline: 'Product designer · design systems',
    place: 'Yerevan',
    mutual: 12,
    open: true,
    tags: ['Figma', 'Design systems', 'Research'],
    connected: 'March 2026',
  },
  leo: {
    id: 'leo-kim',
    name: 'Leo Kim',
    initials: 'LK',
    tone: 'green',
    headline: 'Frontend engineer · React',
    place: 'Lumen Labs, Seoul',
    mutual: 3,
    tags: ['React', 'CSS', 'Accessibility'],
    connected: 'June 2026',
  },
  tigran: {
    id: 'tigran-avetisyan',
    name: 'Tigran Avetisyan',
    initials: 'TA',
    tone: 'violet',
    headline: 'Mobile developer · React Native',
    place: 'Yerevan',
    mutual: 9,
    tags: ['React Native', 'iOS', 'Android'],
  },
  nora: {
    id: 'nora-bell',
    name: 'Nora Bell',
    initials: 'NB',
    tone: 'plum',
    headline: 'Frontend engineer · accessibility',
    place: 'Dublin',
    mutual: 8,
    open: true,
    tags: ['React', 'Accessibility', 'CSS'],
    connected: 'August 2026',
  },
  daniel: {
    id: 'daniel-okafor',
    name: 'Daniel Okafor',
    initials: 'DO',
    tone: 'amber',
    headline: 'Full-stack engineer · Node.js, React',
    place: 'Lagos',
    mutual: 4,
    tags: ['Node.js', 'React', 'TypeScript'],
  },
  yuki: {
    id: 'yuki-tanaka',
    name: 'Yuki Tanaka',
    initials: 'YT',
    tone: 'rose',
    headline: 'Illustrator · editorial and brand',
    place: 'Osaka',
    mutual: 2,
    tags: ['Illustration', 'Editorial', 'Brand'],
  },
  maria: {
    id: 'maria-santos',
    name: 'Maria Santos',
    initials: 'MS',
    tone: 'olive',
    headline: 'UX researcher',
    place: 'Lisbon',
    mutual: 2,
    tags: ['Research', 'Interviews', 'Usability'],
  },
  leon: {
    id: 'leon-vogel',
    name: 'Leon Vogel',
    initials: 'LV',
    tone: 'steel',
    headline: 'Engineering manager',
    place: 'Berlin',
    mutual: 5,
    tags: ['Leadership', 'Hiring', 'Platform'],
    connected: 'October 2026',
  },
  priya: {
    id: 'priya-raman',
    name: 'Priya Raman',
    initials: 'PR',
    tone: 'cyan',
    headline: 'Data analyst',
    place: 'Bengaluru',
    mutual: 3,
    tags: ['SQL', 'Python', 'Dashboards'],
    connected: 'November 2026',
  },
} satisfies Record<string, Person>;

export type PersonKey = keyof typeof people;

export const personById = (id: string): Person | undefined =>
  Object.values(people).find((person) => person.id === id);

/** The sample persona behind "you" on screens without a service. */
export const me: Person & { username: string; plan: string } = {
  ...people.mira,
  username: 'mira.tester',
  plan: 'Free plan',
};
