import { Callout, GuideLink, Steps, Ui } from '../guide-parts';
import type { GuidePage } from '../types';

export const lateChangesPage: GuidePage = {
  slug: 'late-changes',
  title: 'Late players and swaps',
  audience: 'Organizers',
  summary:
    'Substitute players, add a late team, reopen registration, and handle players who leave.',
  sections: [
    {
      id: 'missed-player-menu',
      title: 'The Missed a player? menu',
      body: (
        <>
          <p>
            While registration is open, use <Ui>Add Player</Ui>. Once play starts, open the{' '}
            <Ui>Bracket</Ui> tab and tap <Ui>Missed a player?</Ui>
          </p>
          <table className="w-full table-fixed text-left text-sm [&_td]:py-3 [&_th]:pr-3 [&_tr]:border-b">
            <thead>
              <tr><th scope="col">Choose</th><th scope="col">When to use it</th></tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row"><Ui>Substitute a player</Ui></th>
                <td>Someone can give up their spot between matches.</td>
              </tr>
              <tr>
                <th scope="row"><Ui>Add a team into an open bye</Ui></th>
                <td>You have a full team and an open first-round bye.</td>
              </tr>
              <tr>
                <th scope="row"><Ui>Reopen registration</Ui></th>
                <td>You’re willing to delete the bracket and all its scores to start over.</td>
              </tr>
            </tbody>
          </table>
          <Callout kind="tip">
            <p>
              In doubles, a floater can step aside for a missed player. If the floater hasn’t
              entered yet, the two can join together as a new team.
            </p>
          </Callout>
        </>
      ),
    },
    {
      id: 'substitute',
      title: 'Substitute a player',
      body: (
        <>
          <Steps>
            <li>
              Tap <Ui>Substitute a player</Ui> and choose the team. Or open <Ui>Teams</Ui> and
              tap the swap icon beside the team.
            </li>
            <li>
              Under <Ui>Who comes out</Ui>, tap the outgoing player. Under <Ui>Who goes in</Ui>,
              find the replacement. They can’t already be on a team or have been substituted out
              of this event.
            </li>
            <li>
              Set <Ui>Reason</Ui> to <Ui>Missed at registration</Ui>, <Ui>Left early</Ui>,{' '}
              <Ui>Injury</Ui> or <Ui>Wrong player entered</Ui>.
            </li>
            <li>
              Check both names before tapping <Ui dynamic>Substitute Alex for Sam</Ui>.
              In this example Alex comes in and Sam can’t be swapped back in. With handicaps, Alex
              putts from Alex’s own zone starting next match.
            </li>
          </Steps>
          <p>
            If the team is playing, the swap is blocked. Finish the match and try again before
            the next one starts.
          </p>
          <p>
            The payout entry count stays the same. If the outgoing player has no recorded frames,
            a new player takes over their entry and payment. If there’s even one frame, including
            qualification, it stays on the original player’s record and the new player plays free.
          </p>
        </>
      ),
    },
    {
      id: 'late-team',
      title: 'Add a team into an open bye',
      body: (
        <>
          <Steps>
            <li>
              Tap <Ui>Add a team into an open bye</Ui>. Under <Ui>Open bye</Ui>, choose the team
              that will play the newcomers in round one. Check when the bye closes.
            </li>
            <li>
              Under <Ui>New team</Ui>, pick two different players for doubles or one for singles.
              They must be new to this event.
            </li>
            <li>
              For each player, choose <Ui>Cash</Ui>, <Ui>Electronic</Ui>, <Ui>Waived</Ui> or{' '}
              <Ui>Not yet</Ui>. Check their putting distances if shown.
            </li>
            <li>
              Tap the button naming the opponent, for example <Ui dynamic>Add team vs Seed 1</Ui>.
              The new team gets the next seed. Matches after the new one in bracket order are
              renumbered, even those already on a lane. For example, M1 can become M2.
              Ask scorers to check their match numbers.
            </li>
          </Steps>
          <p>
            If you see “That bye just closed”, a match affected by the change has started.
            Pick another open bye. If none remain, look for a substitute before you consider reopening.
          </p>
        </>
      ),
    },
    {
      id: 'reopen-registration',
      title: 'Reopen registration',
      body: (
        <>
          <Callout kind="warning">
            <p>
              Stop scoring first. Reopening removes the bracket, its lane assignments and all
              bracket scores, even if you keep teams. Scorecards close and matches must be replayed.
              Players, payments and zones stay.
            </p>
          </Callout>
          <p>
            Once the second-chance bracket starts, the main event’s menu still offers{' '}
            <Ui>Reopen registration</Ui>. Only after you confirm does a brief message tell you
            the main event can’t reopen. If the second chance is still taking entries, its
            players stay entered when you reopen.
          </p>
          <Steps>
            <li>
              Tap <Ui>Reopen registration</Ui>. If scores are listed, review the matches and
              check <Ui>Delete these scores</Ui> only if you’re ready to lose them.
            </li>
            <li>
              Choose the option with your team count, such as <Ui dynamic>Keep the 8 teams already announced</Ui>, to preserve partners and
              pair players who still need a team. Seeds are recalculated. In pool formats, kept
              players stay in their pools. Of the players who still need a team, the higher half
              goes to Pool A by <GuideLink to="setup#seeding">qualification rank</GuideLink> or
              past average. With past averages, this split ignores Default Pool.
              Choose <Ui>Draw all teams again</Ui>{' '}
              to redo the draw, including pools where used. Partners may change.
            </li>
            <li>Tap <Ui>Delete scores and reopen</Ui> or, if there are no scores, <Ui>Reopen registration</Ui>.</li>
            <li>
              Use <Ui>Add Player</Ui> and record payment. If you kept teams, the notice above
              the roster names anyone still needing a team and says how many more players you need.
            </li>
            <li>Tap <Ui>Start Bracket Play</Ui>, check the new draw and confirm.</li>
          </Steps>
          <Callout kind="warning">
            <p>
              Check the roster and remove anyone who left without a substitute. Leave entries
              marked <Ui>Substituted out</Ui> in place: they stay out of the draw whether you
              keep teams or draw again. Their qualification frames, payment and payout entry stay
              too, but removing them deletes all three. Bracket frames go with the bracket.
            </p>
          </Callout>
        </>
      ),
    },
    {
      id: 'leaves-early',
      title: 'A player has to leave',
      body: (
        <>
          <p>
            Between matches, <GuideLink to="late-changes#substitute">substitute a player</GuideLink>{' '}
            and choose <Ui>Left early</Ui> or <Ui>Injury</Ui>.
          </p>
          <Callout kind="gap">
            <p>
              There’s no forfeit button or mid-match swap. If nobody can step in, apply your
              league’s rule. The short-handed team stays in the bracket. In double elimination,
              a loss in the winners’ bracket sends them to the losers’ bracket for another match.
            </p>
            <p>
              If your league awards a final score, record it for each remaining match as it comes
              up. Once both teams are known, open the{' '}
              <GuideLink to="bracket-play#admin-scoring">match card</GuideLink>, choose{' '}
              <Ui>Final Scores Only</Ui> and tap <Ui>Edit Scores</Ui>. Enter the agreed score and tap <Ui>Save Score</Ui>.
              This records a match result and requires a winner.
            </p>
          </Callout>
        </>
      ),
    },
  ],
};
