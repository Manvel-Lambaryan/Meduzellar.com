import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { projectById } from '../../../../../demo/projects';
import { ProjectPage } from '../../project';

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const project = projectById((await params).id);
  return { title: `${project?.name ?? 'Project'} · Meduzellar` };
}

export default async function Page({ params }: Props) {
  const project = projectById((await params).id);
  if (!project) notFound();
  return <ProjectPage project={project} />;
}
