import type { ReactNode } from 'react';

export type GuideAudience = 'Organizers' | 'Scorers' | 'Players' | 'Everyone';

export interface GuideSection {
  /** Part of the link contract: other pages and the app link to it, so never rename or remove one. */
  id: string;
  title: string;
  body: ReactNode;
}

export interface GuidePage {
  slug: string;
  title: string;
  audience: GuideAudience;
  summary: string;
  sections: GuideSection[];
}
