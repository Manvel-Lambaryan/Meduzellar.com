import { companyById } from './companies';
import { jobList, type Job } from './job-list';
import { network } from './network';
import { recruiting, type JobForm } from './recruiting';
import { createStore } from './store';

export { jobById, jobList, type Job, type JobMode, type JobType } from './job-list';

export type ApplicationStatus = 'Sent' | 'In review' | 'Interview' | 'Offer' | 'Withdrawn';
export type Application = { jobId: string; date: string; status: ApplicationStatus };
export type Slot = { id: string; short: string; long: string };

/** Times Lumen Labs offers for the Mobile Developer interview. */
export const slots: Slot[] = [
  { id: 'thu', short: 'Thu, Dec 24, 11:00', long: 'Thursday, Dec 24, 11:00 to 11:45' },
  { id: 'fri', short: 'Fri, Dec 25, 14:00', long: 'Friday, Dec 25, 14:00 to 14:45' },
];

type JobsState = {
  applications: Application[];
  /** Jobs whose button no longer says "Apply now". */
  applied: string[];
  invitation: 'pending' | 'confirmed' | 'cancelled' | 'asked';
  slot: string;
  /** The person tapped one of the offered times. */
  slotPicked: boolean;
  prepared: string[];
};

export const jobs = createStore<JobsState>('jobs', {
  applications: [
    { jobId: 'senior-frontend-engineer', date: 'Today', status: 'Sent' },
    { jobId: 'mobile-developer', date: 'Dec 2', status: 'Interview' },
    { jobId: 'backend-developer', date: 'Dec 9', status: 'In review' },
  ],
  applied: ['mobile-developer', 'backend-developer'],
  invitation: 'pending',
  slot: 'thu',
  slotPicked: false,
  prepared: ['read'],
});

export const savedJobIds = (saved: { id: string }[]) =>
  saved.filter((item) => item.id.startsWith('job:')).map((item) => item.id.slice(4));

export const useSavedJobs = () => savedJobIds(network.use().saved);

/** The line under Jobs & Recruitment in the phone menu. */
export function useInvitationNote() {
  const { invitation, slot } = jobs.use();
  if (invitation === 'pending') return 'Interview invite from Lumen Labs';
  if (invitation === 'confirmed')
    return `Interview ${slots.find((own) => own.id === slot)?.short ?? ''}`.trim();
  return null;
}

export const applyTo = (jobId: string) =>
  jobs.set(({ applications, applied }) => ({
    applied: [...applied.filter((id) => id !== jobId), jobId],
    applications: [
      { jobId, date: 'Today', status: 'Sent' },
      ...applications.filter((item) => item.jobId !== jobId),
    ],
  }));

const lines = (text: string, mark: RegExp) =>
  text
    .split(mark)
    .map((line) => line.trim())
    .filter(Boolean);

/** A role of the recruiting workspace as candidates see it. */
export function jobFromForm(id: string, form: JobForm, base?: Job): Job {
  return {
    id,
    company: companyById(form.company)!,
    title: form.title.trim() || 'Untitled job',
    place: form.place.trim(),
    mode: form.mode,
    type: form.type,
    salary: form.salary.trim(),
    summary: form.summary.trim(),
    tags: lines(form.skills, /,/),
    requirements: lines(form.requirements, /\n/),
    about: base?.about ?? companyById(form.company)!.about,
    benefits: base?.benefits ?? companyById(form.company)!.offers,
    process:
      base?.process ??
      'Application, then a video interview. You see each status change in My applications.',
    posted: base?.posted ?? 'today',
    postedLong: base?.postedLong ?? 'today',
    applicants: base?.applicants ?? 0,
  };
}

/** The public list: sample jobs with whatever the recruiting workspace changed in them. */
export function useJobList(): Job[] {
  const { roles, forms } = recruiting.use();
  const listed = jobList
    .filter((job) => roles.find((role) => role.id === job.id)?.status !== 'Closed')
    .map((job) => (forms[job.id] ? jobFromForm(job.id, forms[job.id]!, job) : job));
  const fresh = roles
    .filter((role) => role.status === 'Published' && !jobList.some((job) => job.id === role.id))
    .flatMap((role) => (forms[role.id] ? [jobFromForm(role.id, forms[role.id]!)] : []));
  return [...fresh, ...listed];
}

/** Jobs shows Northline Software with its two-word initials. */
export const jobFace = ({ company }: Pick<Job, 'company'>) =>
  company.id === 'northline-software' ? { ...company, initials: 'NS' } : company;

export const ago = (posted: string) => (posted === 'today' ? 'today' : `${posted} ago`);

/** The recruiting form of a role: what was saved here, or the published job itself. */
export function formOf(roleId: string): JobForm | null {
  const saved = recruiting.get().forms[roleId];
  if (saved) return saved;
  const job = jobList.find((item) => item.id === roleId);
  return job
    ? {
        company: job.company.id,
        title: job.title,
        place: job.place,
        mode: job.mode,
        type: job.type,
        salary: job.salary,
        skills: job.tags.join(', '),
        summary: job.summary,
        requirements: job.requirements.join('\n'),
        portfolio: true,
      }
    : null;
}
