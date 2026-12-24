/** Sample organizations for Settings and the organization screens. Nothing is sent. */
import { createStore } from './store';

export type Role = 'Owner' | 'Admin' | 'Recruiter' | 'Member';
export const roles: Role[] = ['Owner', 'Admin', 'Recruiter', 'Member'];

export type Member = {
  id: string;
  name: string;
  email: string;
  role: Role;
  status: 'Active' | 'Invited';
  /** Empty until the invitation is accepted. */
  lastActive: string;
  tone: string;
};

export type Membership = {
  id: string;
  name: string;
  initials: string;
  tone: string;
  role: Role;
};

export const memberships: Membership[] = [
  { id: 'kestrel', name: 'Kestrel Studio', initials: 'KS', tone: 'kestrel', role: 'Owner' },
  { id: 'harbor', name: 'Harbor & Pine', initials: 'HP', tone: 'harbor', role: 'Recruiter' },
];

const person = (
  id: string,
  name: string,
  role: Role,
  lastActive: string,
  tone: string,
): Member => ({
  id,
  name,
  email: `${id}@example.test`,
  role,
  status: lastActive ? 'Active' : 'Invited',
  lastActive,
  tone,
});

export const organization = createStore('organization', {
  /** `personal`, or the organization the person is working in. */
  current: 'personal',
  name: 'Kestrel Studio',
  type: 'Company',
  website: 'https://kestrel.example.test',
  location: 'Tbilisi',
  members: [
    person('mira', 'Mira Tester', 'Owner', 'Now', 'blue'),
    person('nora', 'Nora Bell', 'Admin', '2 h ago', 'plum'),
    person('leon', 'Leon Vogel', 'Recruiter', 'Yesterday', 'steel'),
    person('priya', 'Priya Raman', 'Member', 'Dec 12', 'cyan'),
    person('omar', 'Omar Haddad', 'Member', '', 'moss'),
  ] as Member[],
  /** Organizations made in this preview. */
  created: [] as Membership[],
});

export const initialsFor = (name: string) =>
  name
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0]!.toUpperCase())
    .join('');

export function invite(email: string, role: Role) {
  const id = email.split('@')[0]!.toLowerCase();
  organization.set((state) => ({
    members: [
      ...state.members.filter((member) => member.email !== email),
      {
        id: `${id}-${state.members.length}`,
        name: email,
        email,
        role,
        status: 'Invited' as const,
        lastActive: '',
        tone: 'grey',
      },
    ],
  }));
}

export function setRole(id: string, role: Role) {
  organization.set((state) => ({
    members: state.members.map((member) => (member.id === id ? { ...member, role } : member)),
  }));
}

export function removeMember(id: string) {
  organization.set((state) => ({ members: state.members.filter((member) => member.id !== id) }));
}

/** An organization made in this preview: the person who made it is its owner. */
export function createOrganization(name: string) {
  const id = `org-${organization.get().created.length + 1}`;
  organization.set((state) => ({
    created: [
      ...state.created,
      { id, name, initials: initialsFor(name), tone: 'steel', role: 'Owner' },
    ],
  }));
  return id;
}

/* ---- The overview of the sample organization (demonstration figures) ---- */

export const applicationsPerWeek = [12, 18, 9, 24, 31, 22].map((value, index) => ({
  label: `W${index + 1}`,
  name: `Week ${index + 1}`,
  value,
}));

export const recentActivity = [
  { text: 'Nora Bell invited Omar Haddad', when: 'Today' },
  { text: 'Leon Vogel moved a candidate to Interview', when: 'Yesterday' },
  { text: 'Mira Tester published “Product Designer”', when: 'Dec 12' },
];

/** What each role may do; the planned product checks these on the server. */
export const permissions: { name: string; roles: Role[] }[] = [
  { name: 'Edit organization profile', roles: ['Owner', 'Admin'] },
  { name: 'Manage members and roles', roles: ['Owner', 'Admin'] },
  { name: 'Create and publish jobs', roles: ['Owner', 'Admin', 'Recruiter'] },
  { name: 'Review applicants', roles: ['Owner', 'Admin', 'Recruiter'] },
  { name: 'Message candidates', roles: ['Owner', 'Admin', 'Recruiter'] },
  { name: 'View workspace overview', roles: ['Owner', 'Admin', 'Recruiter', 'Member'] },
];
