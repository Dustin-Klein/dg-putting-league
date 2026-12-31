import { Callout, GuideLink, Steps, Ui } from '../guide-parts';
import type { GuidePage } from '../types';

export const secondChancePage: GuidePage = {
  slug: 'second-chance',
  title: 'Second chance',
  audience: 'Organizers',
  summary:
    'Run a singles bracket for knocked-out players and share lanes with the main event.',
  sections: [
    {
      id: 'what-it-is',
      title: 'What a second chance is',
      body: (
        <>
          <p>
            Give players another game after they’re knocked out. The second chance is a separate
            singles bracket with no qualification round. It has its own roster, entry fee and
            scoring code, and borrows lanes from the main event.
          </p>
          <Callout kind="tip">
            <p>
              One option is to start around 7:30, collect $5 per player and pay out the whole pot
              with the biggest share going to first place. Your league sets the terms and handles
              money outside the app.
            </p>
          </Callout>
        </>
      ),
    },
    {
      id: 'create-second-chance',
      title: 'Start one',
      body: (
        <Steps>
          <li>
            Once the main bracket starts, open the main event and tap <Ui>Create second chance</Ui>.
            On the league page, <Ui>Add second chance</Ui> takes you to the main event.
            You can also create one after the event ends if there are eligible players:
            everyone but the winning team. After <Ui>Complete anyway</Ui>, that includes teams that
            hadn’t lost.
          </li>
          <li>
            Set <Ui>Bracket format</Ui>. For <Ui>Single elimination</Ui>, turn on <Ui>Third-place match</Ui>{' '}
            if you want the semifinal losers to play for third. For <Ui>Double elimination</Ui>,
            leave <Ui>Grand final reset</Ui> on if the undefeated finalist must lose twice.
          </li>
          <li>
            Under <Ui>Putting distance</Ui>, pick <Ui>One distance for everyone</Ui> and enter
            feet, or use <Ui>Zones (handicap distances)</Ui> if available.
          </li>
          <li>
            Under <Ui>Lanes</Ui>, tap the lanes to lend now or leave them for later. A busy lane
            finishes its match first.
          </li>
          <li>
            Set <Ui>Entry fee (optional)</Ui> per player. Check the <Ui>Access code</Ui> or tap{' '}
            <Ui>Generate</Ui> for a new one.
          </li>
          <li>
            Tap <Ui>Create second chance</Ui>. The roster starts empty. To get back later, tap{' '}
            <Ui>Open second chance</Ui> on the main event.
          </li>
        </Steps>
      ),
    },
    {
      id: 'add-second-chance-players',
      title: 'Who can join, and how',
      body: (
        <>
          <p>
            You can <GuideLink to="bracket-play#present-on-tv">show sign-ups on the TV</GuideLink>{' '}
            beside the main bracket. Players sign up with you. To add someone who hasn’t been
            knocked out, tap <Ui>Open Event</Ui> on the second chance first.
          </p>
          <p>
            <strong>Before opening.</strong> Tap names under <Ui>Knocked out, not entered yet:</Ui>{' '}
            or <Ui>Not interested:</Ui> one at a time. Only these players can join at this stage.
          </p>
          <p>
            <strong>After <Ui>Open Event</Ui>.</strong> Keep tapping names as players are knocked
            out. Anyone can buy in with <Ui>Add Player</Ui>, even if they skipped the main event.
          </p>
          <p>
            <strong>Not interested.</strong> If someone passes, remove them from the list in the
            admin’s <GuideLink to="bracket-play#present-on-tv">TV view</GuideLink>. On the second
            chance they move to <Ui>Not interested:</Ui>. If they change their mind, tap their name to
            add them, or <Ui>Put back</Ui> to return them to the knocked-out list.
          </p>
          <Callout kind="warning">
            <p>
              If you use <Ui>Add Player</Ui> for someone still competing in the main event, the
              app adds them and shows <Ui>Entered but still alive in the main event:</Ui>.
              Check the names and remove anyone
              who shouldn’t play before starting the bracket.
            </p>
          </Callout>
          <p>
            <strong>During bracket play.</strong> On <Ui>Bracket</Ui>, tap <Ui>Missed a player?</Ui>{' '}
            to <GuideLink to="late-changes#missed-player-menu">substitute, fill a bye or reopen registration</GuideLink>.
            In singles, one player fills a bye. Reopening deletes the bracket and its scores.
          </p>
        </>
      ),
    },
    {
      id: 'run-second-chance',
      title: 'Run it',
      body: (
        <Steps>
          <li>On the second chance, tap <Ui>Open Event</Ui> and confirm if you haven’t already.</li>
          <li>
            Finish adding players. Under <Ui>Paid</Ui>, choose <Ui>Cash</Ui>, <Ui>Electronic</Ui>{' '}
            or <Ui>Waived</Ui> for each player.
          </li>
          <li>
            Tap <Ui>Start Bracket Play</Ui>, check the preview, then tap <Ui>Start bracket play</Ui>.
          </li>
          <li>
            Give scorers the code under <Ui>Scoring code · /score</Ui> in the second-chance event header.
          </li>
        </Steps>
      ),
    },
    {
      id: 'lend-lanes',
      title: 'Share lanes with the main event',
      body: (
        <>
          <p>
            To open the <GuideLink to="bracket-play#manage-lanes">lane controls</GuideLink>, tap
            the cog on <Ui>Bracket</Ui> and choose <Ui>Edit Lanes</Ui>.
          </p>
          <Steps>
            <li>
              In the main event, tap <Ui>Lend to second chance</Ui> on a free lane. The app
              immediately calls the next waiting second-chance match to that lane. On a busy lane,
              tap <Ui>Second chance after this match</Ui> to reserve it for the next handoff.
            </li>
            <li>
              To bring a lane back, tap <Ui>Take back</Ui> in the main event or <Ui>Return</Ui>{' '}
              in the second chance. As soon as a match is called, even before scoring starts,{' '}
              <Ui>Take back</Ui> is disabled and <Ui>Return</Ui> disappears. Wait until the
              lane is free again.
            </li>
          </Steps>
          <p>
            While both events are in bracket play, <GuideLink to="bracket-play#lanes-view">Lanes</GuideLink>{' '}
            shows all their lanes together, whichever event you open it from. Lent lanes are marked{' '}
            <Ui>Second chance</Ui>.
          </p>
          <p>Completing or deleting the second chance returns its borrowed lanes automatically.</p>
        </>
      ),
    },
  ],
};
