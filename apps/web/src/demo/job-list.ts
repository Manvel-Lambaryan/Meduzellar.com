import { companies, type Company } from './companies';

/* Sample jobs from the approved design. Plain data: server pages read it too. */

export type JobMode = 'Remote' | 'Hybrid' | 'On-site';
export type JobType = 'Full-time' | 'Part-time' | 'Contract' | 'Freelance' | 'Internship';
export type Job = {
  id: string;
  title: string;
  company: Company;
  place: string;
  mode: JobMode;
  type: JobType;
  /** "2d", as the list shows it, and the same in words. */
  posted: string;
  postedLong: string;
  salary: string;
  applicants: number;
  summary: string;
  about: string;
  tags: string[];
  requirements: string[];
  benefits: string[];
  process: string;
};

const process =
  'Application, a 45 minute video interview, then a short paid exercise. You see each status change in My applications.';
const benefits = [
  'Flexible working hours',
  'Annual learning budget',
  'Equipment allowance',
  '25 days paid leave',
];

export const jobList: Job[] = [
  {
    id: 'senior-frontend-engineer',
    title: 'Senior Frontend Engineer',
    company: companies.lumen,
    place: 'Yerevan',
    mode: 'Remote',
    type: 'Full-time',
    posted: '2d',
    postedLong: '2 days ago',
    salary: '$4,200 – $6,000 / mo',
    applicants: 41,
    summary: 'Lead the interface of a collaboration product used by distributed teams.',
    about:
      'Lumen Labs builds planning tools for small engineering teams. You will own the component platform, work with two designers, and ship weekly.',
    tags: ['React', 'TypeScript', 'Design systems'],
    requirements: [
      '5+ years building production React interfaces',
      'Strong TypeScript and accessibility fundamentals',
      'Experience maintaining a shared component library',
      'Comfortable reviewing design decisions with product designers',
    ],
    benefits,
    process,
  },
  {
    id: 'product-designer',
    title: 'Product Designer',
    company: companies.kestrel,
    place: 'Tbilisi',
    mode: 'Hybrid',
    type: 'Full-time',
    posted: '3d',
    postedLong: '3 days ago',
    salary: '$2,800 – $4,000 / mo',
    applicants: 63,
    summary: 'Design marketplace and creator tools from the first sketch to release.',
    about:
      'Kestrel Studio designs digital products for young companies. You will own two client products together with an engineer.',
    tags: ['Figma', 'Design systems', 'Research'],
    requirements: [
      '4+ years designing digital products',
      'A portfolio with shipped interface work',
      'Confident with design systems in Figma',
    ],
    benefits,
    process,
  },
  {
    id: 'backend-developer',
    title: 'Backend Developer (Node.js)',
    company: companies.orbit,
    place: 'Warsaw',
    mode: 'Remote',
    type: 'Full-time',
    posted: '4d',
    postedLong: '4 days ago',
    salary: '$3,800 – $5,400 / mo',
    applicants: 28,
    summary: 'Build and run web services for teams that depend on them every day.',
    about: 'Orbit Works builds and runs web services for other teams. You will own two services.',
    tags: ['Node.js', 'PostgreSQL', 'TypeScript'],
    requirements: [
      '3+ years with Node.js in production',
      'Good knowledge of PostgreSQL',
      'Experience operating what you build',
    ],
    benefits,
    process,
  },
  {
    id: 'community-manager',
    title: 'Community Manager',
    company: companies.harbor,
    place: 'Yerevan',
    mode: 'On-site',
    type: 'Part-time',
    posted: '5d',
    postedLong: '5 days ago',
    salary: '$900 – $1,300 / mo',
    applicants: 17,
    summary: 'Welcome members and plan small events in the Yerevan space.',
    about: 'Harbor & Pine runs community spaces and events.',
    tags: ['Events', 'Communication'],
    requirements: ['Experience planning events', 'Fluent Armenian and English'],
    benefits: ['Flexible working hours'],
    process,
  },
  {
    id: 'ux-researcher',
    title: 'UX Researcher',
    company: companies.northline,
    place: 'Berlin',
    mode: 'Hybrid',
    type: 'Full-time',
    posted: '1w',
    postedLong: '1 week ago',
    salary: '$3,600 – $4,900 / mo',
    applicants: 34,
    summary: 'Help developer teams understand how people use their tools.',
    about: 'Northline Software builds developer infrastructure for distributed teams.',
    tags: ['Research', 'Interviews', 'Usability'],
    requirements: ['3+ years of product research', 'Clear written reports'],
    benefits,
    process,
  },
  {
    id: 'freelance-illustrator',
    title: 'Freelance Illustrator',
    company: companies.quill,
    place: 'Remote',
    mode: 'Remote',
    type: 'Freelance',
    posted: '1w',
    postedLong: '1 week ago',
    salary: '$40 – $60 / h',
    applicants: 22,
    summary: 'Draw a set of editorial illustrations for product articles.',
    about: 'Quill Analytics makes product data easy to read.',
    tags: ['Illustration', 'Editorial'],
    requirements: ['A portfolio of editorial work'],
    benefits: ['Remote work'],
    process,
  },
  {
    id: 'mobile-developer',
    title: 'Mobile Developer (React Native)',
    company: companies.lumen,
    place: 'Yerevan',
    mode: 'Hybrid',
    type: 'Full-time',
    posted: '1w',
    postedLong: '1 week ago',
    salary: '$3,500 – $5,000 / mo',
    applicants: 26,
    summary: 'Bring the planning tool to phones together with a small mobile team.',
    about:
      'Lumen Labs builds planning tools for small engineering teams. You will work next to design and ship every week.',
    tags: ['React Native', 'iOS', 'Android'],
    requirements: [
      '3+ years building mobile apps',
      'Published at least one React Native app',
      'Good sense for interface details',
    ],
    benefits,
    process,
  },
  {
    id: 'data-analyst-intern',
    title: 'Data Analyst Intern',
    company: companies.northline,
    place: 'Berlin',
    mode: 'On-site',
    type: 'Internship',
    posted: '2w',
    postedLong: '2 weeks ago',
    salary: '$1,100 – $1,400 / mo',
    applicants: 58,
    summary: 'Prepare weekly reports with the data team for six months.',
    about: 'Northline Software builds developer infrastructure for distributed teams.',
    tags: ['SQL', 'Spreadsheets'],
    requirements: ['Basic SQL', 'Curiosity about product data'],
    benefits: ['Annual learning budget'],
    process,
  },
  {
    id: 'technical-writer',
    title: 'Technical Writer',
    company: companies.orbit,
    place: 'Remote',
    mode: 'Remote',
    type: 'Freelance',
    posted: '2w',
    postedLong: '2 weeks ago',
    salary: '$35 – $50 / h',
    applicants: 12,
    summary: 'Turn service documentation into guides people finish reading.',
    about: 'Orbit Works builds and runs web services for other teams.',
    tags: ['Documentation', 'APIs'],
    requirements: ['Samples of technical writing', 'Comfortable reading code'],
    benefits: ['Remote work'],
    process,
  },
  {
    id: 'head-of-design',
    title: 'Head of Design',
    company: companies.kestrel,
    place: 'Tbilisi',
    mode: 'On-site',
    type: 'Full-time',
    posted: '3w',
    postedLong: '3 weeks ago',
    salary: '$4,500 – $6,200 / mo',
    applicants: 9,
    summary: 'Lead a team of six designers and set the quality of client work.',
    about: 'Kestrel Studio designs digital products for young companies.',
    tags: ['Leadership', 'Design systems'],
    requirements: ['Experience leading a design team', 'A clear point of view on quality'],
    benefits,
    process,
  },
];

export const jobById = (id: string) => jobList.find((job) => job.id === id);
