const paths: Record<string, string> = {
  software: 'm8 8-4 4 4 4m8-8 4 4-4 4M14 5l-4 14',
  'ai-ml': 'M9 9h6v6H9zM6 6h12v12H6zM9 2v4m6-4v4M9 18v4m6-4v4M2 9h4m-4 6h4m12-6h4m-4 6h4',
  design: 'm4 20 4-1L19 8l-3-3L5 16zM14 7l3 3',
  data: 'M4 20V10m8 10V4m8 16v-7',
  'devops-cloud': 'M7 18h10a4 4 0 0 0 .5-8A6 6 0 0 0 6 9a4.5 4.5 0 0 0 1 9Z',
  security: 'M12 3 5 6v5c0 5 3 8 7 10 4-2 7-5 7-10V6zM9 12l2 2 4-4',
  qa: 'M9 4h6v3H9zM9 5H5v16h14V5h-4M8 14l3 3 5-6',
  'architecture-leadership': 'M9 3h6v5H9zM3 16h6v5H3zm12 0h6v5h-6zM12 8v4M6 16v-4h12v4',
  'product-project': 'M4 4h16v16H4zM9 4v16m6-16v10',
  'marketing-growth': 'm3 17 6-6 4 4 8-9m-6 0h6v6',
  'hardware-iot': 'M5 9h14v10H5zM12 9V4M9 14h.01M15 14h.01',
  'it-support': 'M4 14v-2a8 8 0 0 1 16 0v2M4 13h3v6H4zm13 0h3v6h-3zm2 6c0 2-3 2-6 2',
  'hr-recruitment': 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM2 21a7 7 0 0 1 14 0M19 8v6m-3-3h6',
  business: 'M3 8h18v12H3zM9 8V4h6v4M3 13h18',
  'education-research': 'm2 9 10-5 10 5-10 5zM6 11v6c3 3 9 3 12 0v-6',
  exploring: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Zm4-14-2 6-6 2 2-6z',
};

/** Decorative: the card's text names the direction. */
export function CategoryIcon({ code }: { code: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d={paths[code] ?? paths.exploring} />
    </svg>
  );
}
