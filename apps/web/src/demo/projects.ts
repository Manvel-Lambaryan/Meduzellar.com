/** Sample repositories from the approved design. Plain data: server pages read it too. */
export type Project = {
  id: string;
  name: string;
  owner: string;
  language: string;
  /** Colour of the language dot, as code hosts show it. */
  dot: string;
  stars: number;
  forks: number;
  text: string;
  topics: string[];
  update: string;
  files: { name: string; text: string; when: string; folder?: boolean }[];
  readme: { intro: string; sections: [string, string][] };
  shared?: string;
};

export const projects: Project[] = [
  {
    id: 'relay-kit',
    name: 'relay-kit',
    owner: 'david-chen',
    language: 'TypeScript',
    dot: '#4a90f5',
    stars: 128,
    forks: 19,
    text: 'A lightweight event layer for distributed applications.',
    topics: ['events', 'distributed-systems', 'typescript'],
    update: 'Make retry defaults safer',
    files: [
      { name: 'docs', text: 'Guides for publishing and handling', when: '2d', folder: true },
      { name: 'examples', text: 'Small services that use the toolkit', when: '5d', folder: true },
      { name: 'src', text: 'Publisher, handler and retry logic', when: '2d', folder: true },
      { name: 'LICENSE', text: 'Open-source license', when: '3w' },
      { name: 'package.json', text: 'Package details and scripts', when: '1w' },
      { name: 'README.md', text: 'What it does and how to start', when: '2d' },
    ],
    readme: {
      intro:
        'A small toolkit for reliable event delivery between services. Publish an event once and let the toolkit handle retries, backoff and duplicate delivery.',
      sections: [
        [
          'Getting started',
          'Start with the examples folder. Each example is a small service you can read in a few minutes.',
        ],
        ['Contributing', 'Feedback is welcome. Open an issue before a large change.'],
      ],
    },
    shared: '“I released a small open-source toolkit for reliable event delivery.”',
  },
  {
    id: 'go-observe',
    name: 'go-observe',
    owner: 'david-chen',
    language: 'Go',
    dot: '#4cc3cf',
    stars: 74,
    forks: 8,
    text: 'Simple observability tools for Go services.',
    topics: ['observability', 'go'],
    update: 'Add request timing example',
    files: [
      { name: 'cmd', text: 'Command line entry point', when: '1w', folder: true },
      { name: 'examples', text: 'Small services with tracing', when: '2w', folder: true },
      { name: 'LICENSE', text: 'Open-source license', when: '5w' },
      { name: 'README.md', text: 'What it does and how to start', when: '1w' },
    ],
    readme: {
      intro: 'Simple observability tools for Go services.',
      sections: [['Getting started', 'Start with the examples folder.']],
    },
  },
];

export const projectById = (id: string) => projects.find((project) => project.id === id);
