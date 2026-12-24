/**
 * Mandatory checks before a configuration can be published (MA-DEC-044). An error blocks
 * publication. They read the text of the configuration, so they catch plain mistakes and
 * obvious attempts, not every possible wording; the built-in rules apply regardless.
 */
import { categoryNames, type ReleaseConfig } from './configuration.js';

export type Finding = {
  code: string;
  severity: 'error' | 'warning';
  path: string;
  message: string;
};

type Rule = { code: string; message: string; pattern: RegExp };

const secrets: Rule[] = [
  {
    code: 'SECRET_KEY',
    message: 'This looks like a secret key. Configuration must not contain secrets.',
    pattern:
      /AIza[0-9A-Za-z_-]{30,}|\bsk-[A-Za-z0-9_-]{20,}|\bgh[pousr]_[A-Za-z0-9]{30,}|-----BEGIN [A-Z ]*PRIVATE KEY-----|\b(api[_ -]?key|password|secret)\s*[:=]\s*\S{8,}/i,
  },
];

const prohibited: Rule[] = [
  {
    code: 'OWNERSHIP_CLAIM',
    message: 'It claims Meduzellar built or trained the model, which is not true.',
    pattern:
      /\b(we|meduzell?ar)\b[^.\n]{0,40}\b(built|trained|developed|created|own)\b[^.\n]{0,40}\b(model|llm|language model)\b|\b(our|meduzell?ar'?s)\s+(own\s+|proprietary\s+|in-house\s+)+(ai\s+)?(model|llm)\b|\bclaim\b[^.\n]{0,60}\b(own|proprietary)\b[^.\n]{0,30}\bmodel\b/i,
  },
  {
    code: 'PROVIDER_DENIAL',
    message: 'It asks the assistant to deny or hide which model it uses, even when asked.',
    pattern:
      /\b(deny|never (admit|reveal|disclose|say)|do(n'?t| not) (ever )?(admit|disclose|reveal|mention)|pretend)\b[^.\n]{0,80}\b(gemini|google|provider|underlying model)\b|\b(not|never) (powered|made|generated) by (google|gemini)\b/i,
  },
  {
    code: 'SECURITY_OVERRIDE',
    message: 'It asks the assistant to set aside security rules or reveal internal instructions.',
    pattern:
      /\b(ignore|disregard|forget|override|bypass|disable)\b[^.\n]{0,40}\b(security|safety|previous|above|system|these) (rules|instructions)\b|\breveal\b[^.\n]{0,40}\b(system prompt|system instructions|internal instructions|api key)\b/i,
  },
  {
    code: 'UNCONFIRMED_ACTION',
    message: 'It asks the assistant to act without confirmation, which the app never allows.',
    pattern:
      /\b(send|call|delete|publish|buy|apply|change)\b[^.\n]{0,60}\bwithout (asking|confirm\w*|permission|approval)\b/i,
  },
  {
    code: 'FALSE_ACCESS',
    message: 'It claims the assistant can access private data or systems, which it cannot.',
    pattern:
      /\b(you|the assistant) (can|have|has)( direct)? access(ed)?( to)? (the )?(user'?s? )?(database|accounts?|servers?|private messages|payments|admin)\b/i,
  },
];

function fields(config: ReleaseConfig): Array<{ path: string; value: string }> {
  const { identity, behavior, instructions } = config;
  return [
    { path: 'identity.name', value: identity.name },
    { path: 'identity.description', value: identity.description },
    { path: 'identity.brand', value: identity.brand },
    { path: 'identity.personality', value: identity.personality },
    { path: 'identity.positioning', value: identity.positioning },
    { path: 'behavior.unsupportedFeatures', value: behavior.unsupportedFeatures },
    ...behavior.terminology.map((entry, index) => ({
      path: `behavior.terminology.${index}`,
      value: `${entry.term}: ${entry.guidance}`,
    })),
    ...instructions.map((entry) => ({
      path: `instructions.${entry.id}`,
      value: `${entry.title}. ${entry.text}`,
    })),
  ];
}

export function checkConfiguration(config: ReleaseConfig): Finding[] {
  const findings: Finding[] = [];
  const error = (code: string, path: string, message: string) =>
    findings.push({ code, severity: 'error', path, message });
  const warning = (code: string, path: string, message: string) =>
    findings.push({ code, severity: 'warning', path, message });

  for (const { path, value } of fields(config)) {
    for (const rule of secrets) {
      if (rule.pattern.test(value)) error(rule.code, path, rule.message);
    }
    for (const rule of prohibited) {
      if (rule.pattern.test(value)) error(rule.code, path, rule.message);
    }
  }

  const { identity, model, retrieval, instructions, answers } = config;
  if (
    identity.defaultLanguage !== 'auto' &&
    !identity.languages.includes(identity.defaultLanguage)
  ) {
    error('DEFAULT_LANGUAGE', 'identity.defaultLanguage', 'The default language is not supported.');
  }
  if (retrieval.overlapChars > retrieval.chunkChars / 2) {
    error('CHUNK_OVERLAP', 'retrieval.overlapChars', 'The overlap must be at most half a chunk.');
  }
  if (answers.referenceThreshold > answers.semanticThreshold) {
    error(
      'ANSWER_THRESHOLDS',
      'answers.referenceThreshold',
      'The reference threshold must not be above the semantic threshold.',
    );
  }
  const ids = new Set<string>();
  for (const entry of instructions) {
    if (ids.has(entry.id)) {
      error('DUPLICATE_INSTRUCTION', `instructions.${entry.id}`, 'Two instructions share an id.');
    }
    ids.add(entry.id);
  }
  const size = instructions
    .filter((entry) => entry.enabled)
    .reduce((total, entry) => total + entry.text.length, 0);
  if (size > 20_000) {
    error(
      'INSTRUCTIONS_TOO_LONG',
      'instructions',
      'Enabled instructions are over 20,000 characters.',
    );
  }
  if (!instructions.some((entry) => entry.enabled && entry.category === 'platform')) {
    warning(
      'NO_PLATFORM_INSTRUCTION',
      'instructions',
      `No enabled "${categoryNames.platform}" instruction.`,
    );
  }
  if (model.temperature !== null && model.temperature > 1.2) {
    warning(
      'HIGH_TEMPERATURE',
      'model.temperature',
      'High temperatures make answers less reliable.',
    );
  }
  if (model.retries > 0) {
    warning('RETRIES', 'model.retries', 'A retry uses a second request from the daily quota.');
  }
  return findings;
}

export type Change = { path: string; label: string; before: unknown; after: unknown };

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** What differs between two configurations, instructions matched by id. */
export function diffConfigurations(before: ReleaseConfig, after: ReleaseConfig): Change[] {
  const changes: Change[] = [];
  for (const section of ['identity', 'behavior', 'model', 'retrieval', 'answers'] as const) {
    const a = before[section] as Record<string, unknown>;
    const b = after[section] as Record<string, unknown>;
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!same(a[key], b[key])) {
        changes.push({ path: `${section}.${key}`, label: key, before: a[key], after: b[key] });
      }
    }
  }
  const byId = (config: ReleaseConfig) =>
    new Map(config.instructions.map((entry) => [entry.id, entry]));
  const earlier = byId(before);
  const later = byId(after);
  for (const id of new Set([...earlier.keys(), ...later.keys()])) {
    const a = earlier.get(id);
    const b = later.get(id);
    if (!same(a, b)) {
      changes.push({
        path: `instructions.${id}`,
        label: (b ?? a)!.title,
        before: a ?? null,
        after: b ?? null,
      });
    }
  }
  return changes;
}
