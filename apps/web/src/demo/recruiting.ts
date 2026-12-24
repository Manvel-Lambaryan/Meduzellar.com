import type { JobMode, JobType } from './job-list';
import { createStore } from './store';

/* The recruiting workspace of the approved design: roles, one draft and their applicants. */

export type RoleStatus = 'Published' | 'Draft' | 'Closed';
export type Role = {
  id: string;
  company: string;
  title: string;
  status: RoleStatus;
  applicants: number;
  /** As the desktop table and the phone rows say it. */
  posted: string;
  postedLong: string;
};

export type JobForm = {
  company: string;
  title: string;
  place: string;
  mode: JobMode;
  type: JobType;
  salary: string;
  skills: string;
  summary: string;
  requirements: string;
  portfolio: boolean;
};

export const stages = ['New', 'Screening', 'Interview', 'Offer'] as const;
export type CandidateStage = (typeof stages)[number];
export type Candidate = {
  person: string;
  role: string;
  stage: CandidateStage;
  starred: boolean;
  compared: boolean;
  /** The time of the invitation, once it was prepared. */
  invited?: string;
};

export const employers = [
  { id: 'kestrel-studio', label: 'Kestrel Studio (owner)' },
  { id: 'harbor-and-pine', label: 'Harbor & Pine (recruiter)' },
] as const;
export type Employer = (typeof employers)[number]['id'];

/** Counts the workspace gets from its applications, not from the boards below. */
export const activity: Record<
  Employer,
  { fresh: number; interviews: number; attention: { title: string; role: string }[] }
> = {
  'kestrel-studio': {
    fresh: 14,
    interviews: 4,
    attention: [
      { title: '14 applications to review', role: 'product-designer' },
      { title: '2 interviews to confirm', role: 'head-of-design' },
    ],
  },
  'harbor-and-pine': {
    fresh: 3,
    interviews: 0,
    attention: [{ title: '3 applications to review', role: 'community-manager' }],
  },
};

const candidate = (
  role: string,
  person: string,
  stage: CandidateStage,
  marked = false,
): Candidate => ({ role, person, stage, starred: marked, compared: marked });

type RecruitingState = {
  company: Employer;
  roles: Role[];
  forms: Record<string, JobForm>;
  candidates: Candidate[];
};

export const recruiting = createStore<RecruitingState>('recruiting', {
  company: 'kestrel-studio',
  roles: [
    {
      id: 'product-designer',
      company: 'kestrel-studio',
      title: 'Product Designer',
      status: 'Published',
      applicants: 63,
      posted: '3d ago',
      postedLong: 'posted 3 days ago',
    },
    {
      id: 'head-of-design',
      company: 'kestrel-studio',
      title: 'Head of Design',
      status: 'Published',
      applicants: 9,
      posted: '3w ago',
      postedLong: 'posted 3 weeks ago',
    },
    {
      id: 'design-intern',
      company: 'kestrel-studio',
      title: 'Design Intern',
      status: 'Draft',
      applicants: 0,
      posted: 'Not posted',
      postedLong: 'not posted',
    },
    {
      id: 'ux-writer',
      company: 'kestrel-studio',
      title: 'UX Writer',
      status: 'Closed',
      applicants: 27,
      posted: 'Oct 2',
      postedLong: 'posted Oct 2',
    },
    {
      id: 'community-manager',
      company: 'harbor-and-pine',
      title: 'Community Manager',
      status: 'Published',
      applicants: 17,
      posted: '5d ago',
      postedLong: 'posted 5 days ago',
    },
  ],
  forms: {
    'design-intern': {
      company: 'kestrel-studio',
      title: 'Design Intern',
      place: 'Tbilisi',
      mode: 'Hybrid',
      type: 'Internship',
      salary: '$900 – $1,200 / mo',
      skills: 'Figma, Research',
      summary: 'Six months with the design team on two client products.',
      requirements: 'A small portfolio of student or personal work\nBasic Figma\nWritten English',
      portfolio: true,
    },
    'ux-writer': {
      company: 'kestrel-studio',
      title: 'UX Writer',
      place: 'Tbilisi',
      mode: 'Remote',
      type: 'Contract',
      salary: '$2,000 – $2,800 / mo',
      skills: 'Interface writing, Editing',
      summary: 'Write the words of two client products together with the design team.',
      requirements: 'Samples of interface writing\nFluent English',
      portfolio: true,
    },
  },
  candidates: [
    candidate('product-designer', 'daniel-okafor', 'New'),
    candidate('product-designer', 'yuki-tanaka', 'New'),
    candidate('product-designer', 'priya-raman', 'New'),
    candidate('product-designer', 'maria-santos', 'Screening', true),
    candidate('product-designer', 'nora-bell', 'Screening'),
    candidate('product-designer', 'ani-melkonyan', 'Interview', true),
    candidate('head-of-design', 'leon-vogel', 'Interview'),
    candidate('head-of-design', 'maria-santos', 'Interview'),
    candidate('community-manager', 'yuki-tanaka', 'New'),
  ],
});

const change = (role: string, person: string, next: (candidate: Candidate) => Candidate) =>
  recruiting.set(({ candidates }) => ({
    candidates: candidates.map((item) =>
      item.role === role && item.person === person ? next(item) : item,
    ),
  }));

export const toggleStar = (role: string, person: string) =>
  change(role, person, (item) => ({ ...item, starred: !item.starred }));

export const toggleCompare = (role: string, person: string) =>
  change(role, person, (item) => ({ ...item, compared: !item.compared }));

export const moveTo = (role: string, person: string, stage: CandidateStage) =>
  change(role, person, (item) => ({ ...item, stage }));

export const inviteCandidate = (role: string, person: string, invited: string) =>
  change(role, person, (item) => ({
    ...item,
    invited,
    stage: item.stage === 'Offer' ? item.stage : 'Interview',
  }));

export const closeRole = (id: string) =>
  recruiting.set(({ roles }) => ({
    roles: roles.map((role) => (role.id === id ? { ...role, status: 'Closed' } : role)),
  }));

export const emptyForm = (company: Employer): JobForm => ({
  company,
  title: '',
  place: '',
  mode: 'Remote',
  type: 'Full-time',
  salary: '',
  skills: '',
  summary: '',
  requirements: '',
  portfolio: false,
});

/** Keeps the form as a draft, or publishes it inside this preview. Returns the role's id. */
export function saveRole(id: string | null, form: JobForm, publish: boolean) {
  const { roles, forms } = recruiting.get();
  const known = roles.find((role) => role.id === id);
  const own = known?.id ?? `role-${roles.length + 1}`;
  const status: RoleStatus = publish ? 'Published' : (known?.status ?? 'Draft');
  const fresh = publish && known?.status !== 'Published';
  const role: Role = {
    id: own,
    company: form.company,
    applicants: known?.applicants ?? 0,
    posted: fresh ? 'Today' : (known?.posted ?? 'Not posted'),
    postedLong: fresh ? 'posted today' : (known?.postedLong ?? 'not posted'),
    title: form.title.trim() || 'Untitled job',
    status,
  };
  recruiting.set({
    roles: known ? roles.map((item) => (item.id === own ? role : item)) : [...roles, role],
    forms: { ...forms, [own]: form },
  });
  return own;
}
