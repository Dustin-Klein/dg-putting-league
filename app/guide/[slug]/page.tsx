import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { GuideArticle } from '@/components/guide/guide-parts';
import { adjacentPages, findPage, guidePages } from '@/components/guide/registry';

export const dynamicParams = false;

export function generateStaticParams() {
  return guidePages.map((page) => ({ slug: page.slug }));
}

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const page = findPage((await params).slug);
  return page ? { title: `${page.title} · Guide · DG Putting League`, description: page.summary } : {};
}

export default async function GuideSlugPage({ params }: Props) {
  const { slug } = await params;
  const page = findPage(slug);
  if (!page) notFound();
  const { previous, next } = adjacentPages(slug);
  return <GuideArticle page={page} previous={previous} next={next} />;
}
