import type { GuidePage } from '../types';

export const createNightPage: GuidePage = {
  slug: 'create-night',
  title: 'Create a night and set up the venue',
  audience: 'Organizers',
  summary:
    "Create an event, bring last week's players, set fees and payouts, and set up the room.",
  sections: [
    {
      id: 'create-event',
      title: 'Create a night',
      body: <p>This part of the guide is being written.</p>,
    },
    {
      id: 'copy-players',
      title: "Bring last week's players",
      body: <p>This part of the guide is being written.</p>,
    },
    {
      id: 'fixed-after-creation',
      title: "What you can't change later",
      body: <p>This part of the guide is being written.</p>,
    },
    {
      id: 'fees-and-payouts',
      title: 'Fees and payouts',
      body: <p>This part of the guide is being written.</p>,
    },
    {
      id: 'venue',
      title: 'Set up the venue',
      body: <p>This part of the guide is being written.</p>,
    },
    {
      id: 'first-night-checklist',
      title: 'First-night checklist',
      body: <p>This part of the guide is being written.</p>,
    },
  ],
};
