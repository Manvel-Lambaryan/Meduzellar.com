import type { ReactNode } from 'react';

/** Line icons on a 24-unit grid, drawn with currentColor. Decorative: names go on the control. */
const paths = {
  home: <path d="M3 10.5 12 3l9 7.5M5.5 9v11h13V9M10 20v-6h4v6" />,
  store: (
    <path d="M4 9.5 5.5 4h13L20 9.5M4 9.5h16M4 9.5a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0 2.7 2.7 0 0 0 5.3 0M5.5 12v8h13v-8M10 20v-4.5h4V20" />
  ),
  briefcase: (
    <path d="M4 7.5h16v11.5H4zM9 7.5V5.2C9 4.5 9.5 4 10.2 4h3.6c.7 0 1.2.5 1.2 1.2v2.3M4 12.5h16M11 12.5v1.5h2v-1.5" />
  ),
  chat: (
    <path d="M5.5 4.5h13a2 2 0 0 1 2 2v8.5a2 2 0 0 1-2 2H11l-4.5 3.5V17h-1a2 2 0 0 1-2-2V6.5a2 2 0 0 1 2-2Z" />
  ),
  phone: (
    <path d="M6.6 3.5 9 3.9l1.2 4.3-1.9 1.6a12.4 12.4 0 0 0 5.9 5.9l1.6-1.9 4.3 1.2.4 2.4c.1.9-.6 1.8-1.5 1.8A16.4 16.4 0 0 1 4.8 5c0-.9.9-1.6 1.8-1.5Z" />
  ),
  calendar: <path d="M4.5 6h15v14h-15zM4.5 10.5h15M8.5 3.5V8M15.5 3.5V8M8 14h2M14 14h2M8 17h2" />,
  sparkle: (
    <path d="M12 3.5 13.8 9l5.7 1.9-5.7 1.9L12 18.5l-1.8-5.7-5.7-1.9L10.2 9ZM18.5 3.5v3M17 5h3M5.5 16.5v3M4 18h3" />
  ),
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2.8 14 4l2.3-.3 1.2 2 2 1.2-.2 2.3 1 2-1 2 .2 2.3-2 1.2-1.2 2L14 20l-2 1.2-2-1.2-2.3.3-1.2-2-2-1.2.2-2.3-1-2 1-2-.2-2.3 2-1.2 1.2-2L10 4Z" />
    </>
  ),
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5" />
    </>
  ),
  bell: <path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15ZM10 20.5a2.2 2.2 0 0 0 4 0" />,
  chevronDown: <path d="m6.5 9.5 5.5 5.5 5.5-5.5" />,
  back: <path d="M15 5.5 8.5 12l6.5 6.5" />,
  arrowLeft: <path d="M19 12H5.5M11 6l-6 6 6 6" />,
  plus: <path d="M12 5v14M5 12h14" />,
  video: <path d="M3.5 7h11.5v10H3.5zM15 10.5l5.5-3.5v10L15 13.5" />,
  more: (
    <>
      <circle cx="5.5" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.4" fill="currentColor" stroke="none" />
      <circle cx="18.5" cy="12" r="1.4" fill="currentColor" stroke="none" />
    </>
  ),
  userPlus: (
    <>
      <circle cx="9.5" cy="8" r="3.5" />
      <path d="M3.5 19.5a6 6 0 0 1 12 0M18.5 8v6M15.5 11h6" />
    </>
  ),
  sliders: <path d="M5 6h9M18 6h1M5 12h3M12 12h7M5 18h11M20 18h-1M14 4v4M8 10v4M16 16v4" />,
  paperclip: (
    <path d="m19 11.5-7.2 7.2a4.6 4.6 0 0 1-6.5-6.5l7.7-7.7a3.1 3.1 0 0 1 4.4 4.4l-7.6 7.6a1.5 1.5 0 0 1-2.2-2.2l7-7" />
  ),
  smile: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5v.5M15 9.5v.5" />
    </>
  ),
  mic: <path d="M9 5.5a3 3 0 0 1 6 0V12a3 3 0 0 1-6 0ZM5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />,
  send: <path d="M20.5 3.5 10 14M20.5 3.5l-6.5 17-4-6.5-6.5-4Z" />,
  play: <path d="M8 5.2v13.6L19 12Z" />,
  pause: <path d="M8 5v14M16 5v14" />,
  stop: <path d="M6.5 6.5h11v11h-11z" />,
  trash: <path d="M4.5 6.5h15M9.5 6.5V4.5h5v2M6.5 6.5l1 13h9l1-13M10 10.5v6M14 10.5v6" />,
  translate: (
    <path d="M3.5 5.5h9M8 3.5v2M10.5 5.5c-.8 3.6-3.2 6.4-6.5 8M5.5 8.5c1.2 2.3 3 4 5 5M13 20.5l3.8-9 3.7 9M14.3 17.5h5" />
  ),
  megaphone: (
    <path d="M4 10v4h3l8 4.5v-13L7 10Zm3 4 1.5 5.5h2.5L10 14.6M18 9.5a3.5 3.5 0 0 1 0 5" />
  ),
  broadcast: (
    <>
      <circle cx="12" cy="12" r="1.8" />
      <path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8" />
    </>
  ),
  chip: (
    <path d="M7 7h10v10H7zM10 10h4v4h-4zM9.5 3.5V7M14.5 3.5V7M9.5 17v3.5M14.5 17v3.5M3.5 9.5H7M3.5 14.5H7M17 9.5h3.5M17 14.5h3.5" />
  ),
  team: (
    <>
      <circle cx="12" cy="8" r="3" />
      <circle cx="5.5" cy="9.5" r="2.2" />
      <circle cx="18.5" cy="9.5" r="2.2" />
      <path d="M6.5 19a5.5 5.5 0 0 1 11 0M2.5 17.5a3.5 3.5 0 0 1 4.2-3.3M21.5 17.5a3.5 3.5 0 0 0-4.2-3.3" />
    </>
  ),
  community: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M3.5 12h17M12 3.5c2.4 2.4 3.4 5.2 3.4 8.5s-1 6.1-3.4 8.5c-2.4-2.4-3.4-5.2-3.4-8.5s1-6.1 3.4-8.5Z" />
    </>
  ),
  palette: (
    <>
      <path d="M12 3.5a8.5 8.5 0 0 0 0 17c1.3 0 1.8-1 1.3-2-.7-1.4.3-2.5 1.6-2.5H17a3.5 3.5 0 0 0 3.5-3.5c0-5-3.8-9-8.5-9Z" />
      <circle cx="7.5" cy="11" r="1" />
      <circle cx="10" cy="7.3" r="1" />
      <circle cx="14.5" cy="7.3" r="1" />
    </>
  ),
  layers: <path d="m12 3.5 8.5 4.5L12 12.5 3.5 8ZM3.5 12l8.5 4.5 8.5-4.5M3.5 16l8.5 4.5 8.5-4.5" />,
  headset: (
    <path d="M4.5 14v-2a7.5 7.5 0 0 1 15 0v2M4.5 13.5h3v5h-3zM16.5 13.5h3v5h-3zM19.5 18.5c0 1.5-1.5 2.5-4 2.5H13" />
  ),
  copy: <path d="M8.5 8.5h11v11h-11zM15.5 8.5v-4h-11v11h4" />,
  reply: <path d="M9.5 6 4 11.5 9.5 17M4.5 11.5H14a6 6 0 0 1 6 6V19" />,
  forward: <path d="M14.5 6 20 11.5 14.5 17M19.5 11.5H10a6 6 0 0 0-6 6V19" />,
  pin: <path d="M9 4h6l-.8 6.2 3.3 3.3V15h-11v-1.5l3.3-3.3ZM12 15v5.5" />,
  bellOff: (
    <path d="M6 16.5V11c0-1 .2-1.9.7-2.7M9 5.8A6 6 0 0 1 18 11v4M16.5 18.5h-12l1.5-2M10 20.5a2.2 2.2 0 0 0 4 0M4 3.5l16 17" />
  ),
  archive: <path d="M4 4.5h16v4H4zM5.5 8.5v11h13v-11M10 12h4" />,
  folder: <path d="M3.5 18.5v-13h6l2 2.5h9v10.5z" />,
  select: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="m8 12.3 2.8 2.8L16 9.7" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5.5M12 7.8v.2" />
    </>
  ),
  flag: <path d="M6 20.5v-16h11.5l-2.5 4 2.5 4H6" />,
  arrowDown: <path d="M12 5v14M5.5 12.5 12 19l6.5-6.5" />,
  chevronUp: <path d="M6.5 14.5 12 9l5.5 5.5" />,
  shield: <path d="M12 3.5 19 6v5.5c0 4.2-2.8 7.3-7 9-4.2-1.7-7-4.8-7-9V6Z" />,
  unread: (
    <>
      <path d="M13 5.5H5.5a2 2 0 0 0-2 2V15a2 2 0 0 0 2 2h1v3.5L11 17h7.5a2 2 0 0 0 2-2v-4" />
      <circle cx="18.5" cy="5.5" r="2.5" fill="currentColor" stroke="none" />
    </>
  ),
  eraser: <path d="m4 14.5 9-9 6.5 6.5-7.5 7.5H8ZM8.5 10l6.5 6.5M12 19.5h8" />,
  refresh: <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 4.5v4h-4" />,
  history: <path d="M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v4h4M12 8v4.5l3 2" />,
  edit: <path d="M4.5 19.5h4l10-10-4-4-10 10ZM13 7l4 4" />,
  check: <path d="m5 12.5 4.5 4.5L19 7.5" />,
  checks: <path d="m2.5 12.5 4.5 4.5 9.5-9.5M10.5 15.5l1.5 1.5 9.5-9.5" />,
  eye: (
    <>
      <path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="2.8" />
    </>
  ),
  close: <path d="m6 6 12 12M18 6 6 18" />,
  image: (
    <>
      <path d="M4 5h16v14H4zM4.5 16.5l4.5-4.5 4 4 2.5-2.5 4 4" />
      <circle cx="15.5" cy="9" r="1.4" />
    </>
  ),
  music: (
    <>
      <path d="M9 17.5V6l10-2v11.5" />
      <circle cx="6.8" cy="17.5" r="2.2" />
      <circle cx="16.8" cy="15.5" r="2.2" />
    </>
  ),
  file: <path d="M6.5 3.5h7.5l4 4v13H6.5zM13.5 3.5v4.5H18" />,
  fileText: (
    <path d="M6.5 3.5h7.5l4 4v13H6.5zM13.5 3.5v4.5H18M9.5 12h5.5M9.5 14.75h5.5M9.5 17.5h3" />
  ),
  filePdf: (
    <path d="M6.5 3.5h7.5l4 4v13H6.5zM13.5 3.5v4.5H18M9.5 17.5v-5h1.8a1.5 1.5 0 0 1 0 3H9.5" />
  ),
  fileTable: (
    <path d="M6.5 3.5h7.5l4 4v13H6.5zM13.5 3.5v4.5H18M9 12h6.5v5.5H9zM9 14.75h6.5M12.25 12v5.5" />
  ),
  fileSlides: <path d="M6.5 3.5h7.5l4 4v13H6.5zM13.5 3.5v4.5H18M9 12h6.5v4H9zM12.25 16v2" />,
  fileCode: (
    <path d="M6.5 3.5h7.5l4 4v13H6.5zM13.5 3.5v4.5H18m10.75 12.5-2 2.25 2 2.25m3-4.5 2 2.25-2 2.25" />
  ),
  fileZip: (
    <path d="M6.5 3.5h7.5l4 4v13H6.5zM13.5 3.5v4.5H18M10 4v1.5M10 7.5V9M10 11v1.5M8.75 14.5h2.5v3h-2.5z" />
  ),
  download: <path d="M12 4v11M7 10.5l5 5 5-5M5 19.5h14" />,
  zoomIn: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5M11 8.25v5.5M8.25 11h5.5" />
    </>
  ),
  zoomOut: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="m16 16 4.5 4.5M8.25 11h5.5" />
    </>
  ),
  signOut: <path d="M14.5 4.5h-9v15h9M10 12h10.5M17 8.5l3.5 3.5-3.5 3.5" />,
  bookmark: <path d="M7 4h10v16l-5-3.8L7 20Z" />,
  marker: (
    <>
      <path d="M12 21s-6.3-5.6-6.3-10.8a6.3 6.3 0 0 1 12.6 0C18.3 15.4 12 21 12 21Z" />
      <circle cx="12" cy="10.2" r="2.1" />
    </>
  ),
  chats: (
    <path d="M3 20.4v-9.2a7 7 0 1 1 11 5.7c-1.3.9-2.8 1.1-4.7 1.1-2.7 0-4.4.8-6.3 2.4ZM16.9 8.6a6.7 6.7 0 0 1 4.1 6.2v6.2c-1.5-1.3-3-2-5.2-2h-2.3a6 6 0 0 1-3-.8" />
  ),
  jellyfish: (
    <path d="M4 12.4a8 8 0 0 1 16 0ZM8 12.4c0 3-2.6 3.4-2.6 6.4M10.7 12.4c0 3-1 4.6-1 8M13.3 12.4c0 3 1 4.6 1 8M16 12.4c0 3 2.6 3.4 2.6 6.4" />
  ),
  people: (
    <>
      <circle cx="9.2" cy="8.5" r="3.4" />
      <path d="M2.8 19.5a6.4 6.4 0 0 1 12.8 0M15.6 5.4a3.4 3.4 0 0 1 0 6.2M17.9 14.1a6.4 6.4 0 0 1 3.3 5.4" />
    </>
  ),
  panel: <path d="M4.5 4.5h15v15h-15zM14.5 4.5v15" />,
  lock: (
    <path d="M6.5 10.5h11A1.5 1.5 0 0 1 19 12v7a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 5 19v-7a1.5 1.5 0 0 1 1.5-1.5ZM8 10.5V7.8a4 4 0 0 1 8 0v2.7" />
  ),
  robot: (
    <>
      <path d="M5.5 9.5h13v9h-13zM12 9.5v-4M3 13.5v2M21 13.5v2" />
      <circle cx="12" cy="4.5" r="1.2" />
      <circle cx="9" cy="14" r="1.2" fill="currentColor" stroke="none" />
      <circle cx="15" cy="14" r="1.2" fill="currentColor" stroke="none" />
    </>
  ),
  user: (
    <>
      <circle cx="12" cy="8.5" r="4" />
      <path d="M4.5 20a7.5 7.5 0 0 1 15 0" />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof paths;

export function Icon({ name, className }: { name: IconName; className?: string | undefined }) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {paths[name]}
    </svg>
  );
}
