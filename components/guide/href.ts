/** `'<slug>'` or `'<slug>#<section id>'`. The guide test checks every literal target resolves. */
export type GuideTarget = string;

export function guideHref(to: GuideTarget): string {
  return `/guide/${to}`;
}
