/**
 * The sample shop's custom sections, drawn as outlines (PDF 10.8): coloured bars stand for
 * words, so nothing here can run. Each line names what it is about, for Find.
 */
export type Tone = 'tag' | 'name' | 'value' | 'mark' | 'note' | 'teal';
export type Line = { about: string; indent: number; bars: [Tone, number][] };
export type FileId = 'hero' | 'grid' | 'theme';

export const files: { id: FileId; page: string; label: string }[] = [
  { id: 'hero', page: 'Home', label: 'Hero section' },
  { id: 'grid', page: 'Shop', label: 'Product grid' },
  { id: 'theme', page: 'Shared', label: 'Theme colours' },
];

const tones: Record<string, Tone> = {
  t: 'tag',
  n: 'name',
  v: 'value',
  m: 'mark',
  c: 'note',
  l: 'teal',
};

/** "headline size|1|n80 m36": what the line is about, how deep it sits and its bars. */
const lines = (rows: string[]): Line[] =>
  rows.map((row) => {
    const [about = '', indent = '0', bars = ''] = row.split('|');
    return {
      about,
      indent: Number(indent),
      bars: bars
        .split(' ')
        .filter(Boolean)
        .map((bar) => [tones[bar[0]!]!, Number(bar.slice(1))]),
    };
  });

/** As the desktop editor draws them. */
export const wide: Record<FileId, Line[]> = {
  hero: lines([
    'section hero|0|t58 n92',
    'cover image|1|t40 v120',
    'cover image size|1|t40 n64 m30',
    'comment about the words|1|c220',
    'words column|1|t72',
    'studio name|2|n48 v96',
    'studio name colour|2|n48 v70 m22',
    'studio name words|2|n60 v210',
    'end of studio name|1|t34',
    'end of words column|0|t40',
    'comment about the headline|0|c160',
    'headline style|0|t66 n70',
    'headline size|1|n80 m36',
    'headline words|1|n54 v180 v160 v190 m44',
    'headline weight|1|n92 m28',
    'supporting text|1|t50 n110',
    'supporting text colour|2|n70 v64',
    'supporting text size|2|n40 m30',
    'end of supporting text|1|t26',
    'end of headline|0|t40',
    'comment about the button|0|c120',
    'button style|0|t66 n96',
    'button label|1|n58 v90',
    'end of hero|0|t30',
  ]),
  grid: lines([
    'section product grid|0|t58 n70',
    'grid columns|1|n64 m30',
    'gap between cards|1|n40 m24',
    'comment about the cards|0|c190',
    'card style|0|t50 n88',
    'card border|1|n72 v60 m20',
    'card corner|1|n58 m26',
    'card picture|1|t46 n60 v80',
    'picture shape|2|n44 m36',
    'card title|1|t40 n96',
    'title size|2|n62 m28',
    'card price|1|t40 n64 v70',
    'end of card|0|t34',
    'comment about phones|0|c140',
    'phone columns|0|t66 n56 m18',
    'end of grid|0|t30',
  ]),
  theme: lines([
    'theme colours|0|t58 n60',
    'accent colour|1|n64 v72',
    'accent words|1|n90 v72',
    'background colour|1|n84 v72',
    'surface colour|1|n70 v72',
    'border colour|1|n62 v72',
    'comment about light pages|0|c200',
    'light pages|0|t50 n64',
    'light background|1|n84 v72',
    'light words|1|n54 v72',
    'end of theme|0|t30',
  ]),
};

/** As the phone editor draws them. */
export const narrow: Record<FileId, Line[]> = {
  hero: lines([
    'section hero|0|t50 l32',
    'cover image|1|l30 v72 m24',
    'cover image size|1|v42 m56',
    'words column|2|m64 t37',
    'studio name|2|t27 l46 v32',
    'studio name words|3|l56 v54',
    'headline style|3|v35 m70',
    'headline size|2|m19',
    'headline words|2|t78 l42',
    'supporting text|1|l32 v25',
    'supporting text colour|1|v53 m58 t22',
    'button style|2|m46 t35',
    'button label|1|t16',
    'end of hero|0|l24',
  ]),
  grid: lines([
    'section product grid|0|t46 l40',
    'grid columns|1|l36 m22',
    'card style|1|t30 v44',
    'card border|2|m52 v24',
    'card picture|2|t40 l36',
    'picture shape|3|v48 m20',
    'card title|2|t34 v52',
    'title size|3|l28 m26',
    'card price|2|v30 l44',
    'end of card|1|t18',
    'phone columns|1|l44 m18',
    'end of grid|0|l24',
  ]),
  theme: lines([
    'theme colours|0|t48 l28',
    'accent colour|1|l40 v52',
    'accent words|1|l56 v52',
    'background colour|1|l50 v52',
    'surface colour|1|l44 v52',
    'border colour|1|l38 v52',
    'light pages|1|t32 l40',
    'light background|2|l48 v52',
    'light words|2|l30 v52',
    'end of theme|0|l24',
  ]),
};
