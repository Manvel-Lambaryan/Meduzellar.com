/** Sample companies from the approved design. */
export type Company = {
  id: string;
  name: string;
  initials: string;
  tone: string;
  /** "Planning tools, Yerevan": the short line in lists. */
  line: string;
  about: string;
  offers: string[];
  location: string;
  workStyle: string;
  website: string;
  tagline: string;
  people: string[];
};

export const companies = {
  lumen: {
    id: 'lumen-labs',
    name: 'Lumen Labs',
    initials: 'LL',
    tone: 'lumen',
    line: 'Planning tools, Yerevan',
    tagline: 'Planning tools for small engineering teams. Yerevan',
    about:
      'Lumen Labs builds planning tools for small engineering teams. Design and engineering work side by side, and releases ship weekly.',
    offers: [
      'Flexible working hours',
      'Annual learning budget',
      'Equipment allowance',
      '25 days of paid leave',
    ],
    location: 'Yerevan',
    workStyle: 'Remote and hybrid roles',
    website: 'lumenlabs.example',
    people: ['leo-kim', 'nora-bell'],
  },
  northline: {
    id: 'northline-software',
    name: 'Northline Software',
    initials: 'NL',
    tone: 'northline',
    line: 'Developer infrastructure, London',
    tagline: 'Developer infrastructure. London',
    about: 'Northline Software builds developer infrastructure for distributed teams.',
    offers: ['Flexible working hours', 'Annual learning budget'],
    location: 'London',
    workStyle: 'Hybrid and on-site roles',
    website: 'northline.example',
    people: ['david-chen', 'maria-santos'],
  },
  kestrel: {
    id: 'kestrel-studio',
    name: 'Kestrel Studio',
    initials: 'KS',
    tone: 'kestrel',
    line: 'Product design, Tbilisi',
    tagline: 'Product design. Tbilisi',
    about: 'Kestrel Studio designs digital products for young companies.',
    offers: ['Flexible working hours', 'Equipment allowance'],
    location: 'Tbilisi',
    workStyle: 'Hybrid and on-site roles',
    website: 'kestrel.example.test',
    people: ['ani-melkonyan'],
  },
  orbit: {
    id: 'orbit-works',
    name: 'Orbit Works',
    initials: 'OW',
    tone: 'orbit',
    line: 'Web services, Warsaw',
    tagline: 'Web services. Warsaw',
    about: 'Orbit Works builds and runs web services for other teams.',
    offers: ['Remote work', 'Flexible working hours'],
    location: 'Warsaw',
    workStyle: 'Remote roles',
    website: 'orbitworks.example',
    people: ['tigran-avetisyan'],
  },
  harbor: {
    id: 'harbor-and-pine',
    name: 'Harbor & Pine',
    initials: 'HP',
    tone: 'harbor',
    line: 'Community spaces, Yerevan',
    tagline: 'Community spaces. Yerevan',
    about: 'Harbor & Pine runs community spaces and events.',
    offers: ['Flexible working hours'],
    location: 'Yerevan',
    workStyle: 'On-site roles',
    website: 'harborpine.example',
    people: [],
  },
  quill: {
    id: 'quill-analytics',
    name: 'Quill Analytics',
    initials: 'QA',
    tone: 'quill',
    line: 'Product analytics, remote',
    tagline: 'Product analytics. Remote',
    about: 'Quill Analytics makes product data easy to read.',
    offers: ['Remote work'],
    location: 'Remote',
    workStyle: 'Remote roles',
    website: 'quill.example',
    people: [],
  },
} satisfies Record<string, Company>;

export type CompanyKey = keyof typeof companies;

export const companyById = (id: string): Company | undefined =>
  Object.values(companies).find((company) => company.id === id);
