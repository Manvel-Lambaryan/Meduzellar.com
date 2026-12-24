import { companies } from './companies';
import { jobList } from './job-list';
import { posts } from './network';
import { people, personById } from './people';
import { shopProducts } from './products';
import { projects } from './projects';

export const searchKinds = [
  'People',
  'Jobs',
  'Products',
  'Posts',
  'Projects',
  'Companies',
] as const;
export type SearchKind = (typeof searchKinds)[number];

export type Hit = {
  id: string;
  kind: SearchKind;
  title: string;
  text: string;
  /** Product hits open through the live catalog instead of a fixed address. */
  href: string | null;
  face?: { initials: string; tone: string; square?: boolean };
  cover?: string;
  words: string;
};

/** Everything public in the sample network. Private messages and CVs are never part of it. */
const index: Hit[] = [
  ...Object.values(people)
    .filter((person) => person.id !== people.mira.id)
    .map((person) => ({
      id: person.id,
      kind: 'People' as const,
      title: person.name,
      text: `${person.headline}, ${person.place}`,
      href: `/network/profiles/${person.id}`,
      face: person,
      words: person.tags.join(' '),
    })),
  // Roles that have been open for weeks no longer appear in search.
  ...jobList
    .filter((job) => job.posted !== '3w')
    .map((job) => ({
      id: job.id,
      kind: 'Jobs' as const,
      title: job.title,
      text: `${job.company.name}, ${job.place}, ${job.mode.toLowerCase()}, ${job.type.toLowerCase()}`,
      href: `/jobs/${job.id}`,
      words: job.tags.join(' '),
    })),
  ...shopProducts.map((product) => ({
    id: product.id,
    kind: 'Products' as const,
    title: product.title,
    text: `${product.kind} by Manvel Studio, ${product.price ? `$${product.price}` : 'free'}`,
    href: null,
    cover: product.cover,
    words: `${product.tags.join(' ')} ${product.kind === 'UI kit' ? 'design' : ''}`,
  })),
  ...posts.map((post) => {
    const author = personById(post.author)!;
    return {
      id: post.id,
      kind: 'Posts' as const,
      title: `${post.text.split('. ')[0]!.replace(/\.$/, '')}.`,
      text: `${author.name}, ${post.when.replace(/^(\d+)h$/, '$1 hours').replace(/^1d$/, '1 day')} ago`,
      href: `/network#${post.id}`,
      face: author,
      words: post.text,
    };
  }),
  ...projects.map((project) => ({
    id: project.id,
    kind: 'Projects' as const,
    title: project.name,
    text: `${project.language}, ★ ${project.stars}, by ${personById(project.owner)!.name}`,
    href: `/network/projects/${project.id}`,
    words: `${project.text} ${project.topics.join(' ')} ${project.id === 'relay-kit' ? 'design' : ''}`,
  })),
  ...Object.values(companies).map((company) => ({
    id: company.id,
    kind: 'Companies' as const,
    title: company.name,
    text: company.line,
    href: `/network/companies/${company.id}`,
    face: { ...company, square: true },
    words: '',
  })),
];

export function search(query: string): Hit[] {
  const words = query.trim().toLowerCase();
  if (!words) return [];
  const inTitle = (hit: Hit) => hit.title.toLowerCase().includes(words);
  return index
    .filter((hit) => `${hit.title} ${hit.text} ${hit.words}`.toLowerCase().includes(words))
    .sort((a, b) => Number(inTitle(b)) - Number(inTitle(a)));
}
