import { notFound } from 'next/navigation';
import { Analytics } from '../sections/analytics';
import { Answers } from '../sections/answers';
import { Behavior } from '../sections/behavior';
import { FeedbackCenter } from '../sections/feedback';
import { Identity } from '../sections/identity';
import { Instructions } from '../sections/instructions';
import { Knowledge } from '../sections/knowledge';
import { ModelSettings } from '../sections/model';
import { Playground } from '../sections/playground';
import { RagEngine } from '../sections/retrieval';
import { Security } from '../sections/security';
import { Tools } from '../sections/tools';
import { Versions } from '../sections/versions';

const pages = {
  identity: Identity,
  instructions: Instructions,
  behavior: Behavior,
  knowledge: Knowledge,
  retrieval: RagEngine,
  answers: Answers,
  feedback: FeedbackCenter,
  analytics: Analytics,
  tools: Tools,
  model: ModelSettings,
  versions: Versions,
  security: Security,
};

export default async function Page({
  params,
  searchParams,
}: {
  params: Promise<{ section: string }>;
  searchParams: Promise<{ tab?: string | string[] }>;
}) {
  const { section } = await params;
  if (section === 'playground') {
    return <Playground evaluation={(await searchParams).tab === 'evaluation'} />;
  }
  if (!Object.hasOwn(pages, section)) notFound();
  const Section = pages[section as keyof typeof pages];
  return <Section />;
}
