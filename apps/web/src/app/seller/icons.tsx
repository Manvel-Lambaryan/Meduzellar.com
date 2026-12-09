const paths = {
  home: 'M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10',
  bag: 'M5 8h14v12H5zM9 8V6a3 3 0 016 0v2',
  jobs: 'M3 8h18v12H3zM9 8V5h6v3M3 13h18',
  chat: 'M4 5h16v11H9l-5 4z',
  phone: 'M6 3h4l1 5-2 1a12 12 0 006 6l1-2 5 1v4c0 1-1 2-2 2A17 17 0 014 5c0-1 1-2 2-2z',
  spark: 'M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z',
  list: 'M5 4h14v16H5zM9 9h6M9 13h6',
  orders: 'M4 4h16v16H4zM4 10h16M10 10v10',
  heart: 'M12 20S4 15 4 9a4 4 0 018-1 4 4 0 018 1c0 6-8 11-8 11z',
  chart: 'M5 20v-7M12 20V4M19 20v-11',
  gear: 'M12 9a3 3 0 100 6 3 3 0 000-6zM12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M18 6l-2 2M8 16l-2 2',
  layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l5 5',
  box: 'M12 3l8 4v10l-8 4-8-4V7zM4 7l8 4 8-4M12 11v10',
  file: 'M6 3h9l4 4v14H6zM9 12h7M9 16h7',
  pencil: 'M4 20l1-5L16 4l4 4L9 19z',
  image: 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4',
  upload: 'M7 18a5 5 0 010-10 6 6 0 0111 2 4 4 0 01-1 8M12 20v-9M9 14l3-3 3 3',
  calendar: 'M4 6h16v14H4zM4 11h16M8 3v5M16 3v5',
  book: 'M3 5h7l2 2 2-2h7v14h-7l-2 2-2-2H3zM12 7v14',
  save: 'M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6',
  rocket: 'M14 4c3-1 5-1 6 0 1 1 1 3 0 6l-7 7-6-6zM7 11l-4 2 4 1M13 17l-2 4-1-4M5 19l2-2',
};

export type IconName = keyof typeof paths;

export const Icon = ({ name }: { name: IconName }) => (
  <svg
    viewBox="0 0 24 24"
    width="20"
    height="20"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={paths[name]} />
  </svg>
);
