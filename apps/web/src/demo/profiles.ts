import { people } from './people';
import { createStore } from './store';

export type Experience = {
  id: string;
  title: string;
  company: string;
  years: string;
  text?: string;
};

/** What a public professional profile adds to the person. Sections without content stay away. */
export type ProfileDetails = {
  about: string;
  experience: Experience[];
  /** The code-host name, shown only when the person connected one. */
  handle?: string;
  website?: string;
  mutual: { id: string; line: string }[];
};

const details: Record<string, ProfileDetails> = {
  'david-chen': {
    about: 'Building accessible, resilient tools for distributed teams.',
    handle: 'davidchen-demo',
    website: 'davidchen.example',
    experience: [
      {
        id: 'northline',
        title: 'Senior Software Engineer',
        company: 'Northline Software',
        years: '2022 to present',
        text: 'Event delivery, observability and developer tooling for distributed teams.',
      },
      {
        id: 'orbit',
        title: 'Software Engineer',
        company: 'Orbit Works',
        years: '2018 to 2022',
        text: 'Web services and internal platforms.',
      },
    ],
    mutual: [
      { id: 'ani-melkonyan', line: 'Product designer' },
      { id: 'leo-kim', line: 'Frontend engineer' },
    ],
  },
  'ani-melkonyan': {
    about:
      'Designs tools for teams. Eight years across marketplaces, fintech and developer products.',
    experience: [],
    mutual: [
      { id: 'leo-kim', line: 'Frontend engineer' },
      { id: 'nora-bell', line: 'Frontend engineer' },
    ],
  },
  'leo-kim': {
    about: 'Frontend engineer at Lumen Labs.',
    experience: [],
    mutual: [{ id: 'ani-melkonyan', line: 'Product designer' }],
  },
};

export const detailsOf = (id: string): ProfileDetails =>
  details[id] ?? { about: '', experience: [], mutual: [] };

export type MyProfile = {
  name: string;
  location: string;
  headline: string;
  industry: string;
  role: string;
  company: string;
  about: string;
  website: string;
  skills: string[];
  experience: Experience[];
  /** Repositories shown on the profile; null until an account is connected. */
  repositories: string[] | null;
  /** Items brought in from LinkedIn; null until the import is finished. */
  linkedin: string[] | null;
  open: boolean;
  arrangements: string[];
  cv: string;
  publicProfile: boolean;
  searchable: boolean;
};

export const sampleProfile: MyProfile = {
  name: people.mira.name,
  location: 'Yerevan',
  headline: people.mira.headline,
  industry: 'Software',
  role: 'Product Designer',
  company: 'Independent',
  about: 'I design practical digital tools for creators and teams.',
  website: '',
  skills: people.mira.tags,
  experience: [
    {
      id: 'kestrel',
      title: 'Product Designer',
      company: 'Kestrel Studio',
      years: '2023 to present',
    },
  ],
  repositories: null,
  linkedin: null,
  open: true,
  arrangements: ['Remote', 'Hybrid'],
  cv: 'Mira Tester, product design CV.pdf',
  publicProfile: true,
  searchable: true,
};

/** The approved phone screen words the same person differently until the profile is edited. */
export const phoneSample = {
  headline: 'Product designer and builder',
  place: 'Yerevan',
  about:
    'I design product interfaces and ship the front end for them. Open to product design roles.',
  skills: ['Product design', 'Figma', 'React'],
};

/** This person's own sample profile. The live account keeps its name and sign-in elsewhere. */
export const myProfile = createStore<MyProfile>('profile', sampleProfile);

export const myInsights = { views: 124, appearances: 58 };

/** Repositories of the sample GitHub account behind "Authorize sample account". */
export const myRepositories = [
  {
    name: 'creator-tools-ui',
    text: 'Interface patterns for creator tools',
    language: 'TypeScript',
  },
  { name: 'prototype-notes', text: 'Short notes from product prototypes', language: 'Markdown' },
];
