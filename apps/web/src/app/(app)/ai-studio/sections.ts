/** The Studio's areas, in navigation order. */
export const sections = [
  { id: 'overview', label: 'Overview' },
  { id: 'identity', label: 'AI Identity' },
  { id: 'instructions', label: 'System Instructions' },
  { id: 'behavior', label: 'Behavior' },
  { id: 'knowledge', label: 'Knowledge Base' },
  { id: 'retrieval', label: 'RAG Engine' },
  { id: 'answers', label: 'Answer Management' },
  { id: 'playground', label: 'Playground' },
  { id: 'feedback', label: 'Feedback Center' },
  { id: 'analytics', label: 'Analytics & Usage' },
  { id: 'tools', label: 'Tools & Actions' },
  { id: 'model', label: 'Model Settings' },
  { id: 'versions', label: 'Version History' },
  { id: 'security', label: 'Security & Permissions' },
] as const;

export type SectionId = (typeof sections)[number]['id'];

export const hrefOf = (id: SectionId) => (id === 'overview' ? '/ai-studio' : `/ai-studio/${id}`);
