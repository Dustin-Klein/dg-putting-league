import { Callout, GuideLink, Steps, Ui } from '../guide-parts';
import type { GuidePage } from '../types';

export const fixResultsPage: GuidePage = {
  slug: 'fix-results',
  title: 'Fix scores and results',
  audience: 'Organizers',
  summary:
    'Correct a wrong score, reset a match the wrong team won, and move teams by hand.',
  sections: [
    {
      id: 'fix-a-score',
      title: 'Fix a wrong score',
      body: (
        <>
          <p>
            <strong>Before submission</strong>, have the scorer tap the wrong frame on the review
            screen, correct the putts and review the totals again before tapping <Ui>Submit Match</Ui>.
          </p>
          <p><strong>After submission</strong>, an admin can correct the score if the same team won.</p>
          <Steps>
            <li>
              On <Ui>Bracket</Ui>, tap the completed match outside edit mode. Look for{' '}
              <Ui>Changes will not affect bracket progression.</Ui>
            </li>
            <li>
              For a wrong frame, choose <Ui>Frame Scores</Ui> and tap <Ui>Edit Scores</Ui>. Change
              the player’s putts in that frame. Each change saves as you go.
            </li>
            <li>
              If the match has a manual score, correct the totals instead. Choose{' '}
              <Ui>Final Scores Only</Ui>, tap <Ui>Edit Scores</Ui>, enter both totals and tap{' '}
              <Ui>Save Score</Ui>.
            </li>
          </Steps>
          <Callout kind="warning">
            <p>
              In <Ui>Frame Scores</Ui>, the app rejects an edit that changes the winner.
              Earlier edits stay saved. Check the frames before you leave.
            </p>
          </Callout>
          <p>
            If the other team won, <GuideLink to="fix-results#reset-match">reset the result</GuideLink>.
            If the app rejects a winner change, tap <Ui>Reset match…</Ui> when offered to open the match actions.
          </p>
        </>
      ),
    },
    {
      id: 'reset-match',
      title: 'Reset a match when the wrong team won',
      body: (
        <>
          <Callout kind="warning">
            <p>
              A reset deletes frame scores and manual totals for this match and every later match
              affected by its result. Pause those games and write down any scores you’ll need first.
            </p>
          </Callout>
          <Steps>
            <li>
              On <Ui>Bracket</Ui>, open the cog, choose <Ui>Edit Bracket</Ui> and tap the completed
              match. Under <Ui>Completed Match Actions</Ui>, tap <Ui>Reset Match Result</Ui>.
            </li>
            <li>
              Verify the corrected winner and trace both teams through later matches. Check the
              first box. Tell both teams and the staff involved, then check the second box.
            </li>
            <li>
              Explain what went wrong in <Ui>Correction Reason</Ui> and tap <Ui>Confirm Reset</Ui>.
            </li>
            <li>
              <strong>Before replaying,</strong> open <Ui>Edit Bracket</Ui> and check every
              affected match. Teams can still appear in later rounds because of the old result.
              Tap each later match and use <Ui>Remove</Ui> beside any team that no longer belongs.
            </li>
            <li>
              Tap <Ui>Exit Edit Mode</Ui>. If you removed a team from a match already called to a
              lane, open <Ui>Edit Lanes</Ui> and tap <Ui>Release</Ui> on that lane.
            </li>
            <li>
              <GuideLink to="bracket-play#admin-scoring">Score the original match</GuideLink> again.
              Check the new pairings, then replay affected matches or re-enter valid results in order.
            </li>
          </Steps>
        </>
      ),
    },
    {
      id: 'edit-bracket',
      title: 'Move a team by hand',
      body: (
        <>
          <p>
            Use this to fix a misplaced team before play starts or to rebuild empty slots. If a
            wrong winner sent a team here, <GuideLink to="fix-results#reset-match">reset that result</GuideLink>.
          </p>
          <Steps>
            <li>
              From the <Ui>Bracket</Ui> cog, choose <Ui>Edit Bracket</Ui>. Tap a match that hasn’t
              started to open <Ui>Manage Match Teams</Ui>.
            </li>
            <li>
              If a team is in the wrong slot, tap <Ui>Remove</Ui> beside its name. Open the
              destination match.
            </li>
            <li>
              If both slots are empty, choose <Ui>Top Slot</Ui> or <Ui>Bottom Slot</Ui>. Otherwise
              check the remaining slot. Tap <Ui>Select team</Ui>, pick the team and tap <Ui>Advance Team</Ui>.
            </li>
            <li>Check both match cards, then tap <Ui>Exit Edit Mode</Ui>.</li>
            <li>
              After <Ui>Advance Team</Ui> or <Ui>Remove</Ui>, open the cog and choose{' '}
              <Ui>Edit Lanes</Ui>. If you removed a team from a match already called to a lane,
              tap <Ui>Release</Ui> on that lane. Tap <Ui>Auto-Assign</Ui> to call rebuilt matches
              to idle lanes.
            </li>
          </Steps>
        </>
      ),
    },
    {
      id: 'clear-placements',
      title: 'Clear Placements (last resort)',
      body: (
        <>
          <Callout kind="warning">
            <p>
              <Ui>Clear Placements</Ui> empties both slots in every match, sets every match to
              waiting and removes all lane assignments and manual scores. The app keeps recorded
              frames. If you put the same two teams back in the same match, their old frames
              reappear in the scoring dialog even though the totals show 0–0. You may also see
              an extra OT1 column.
            </p>
          </Callout>
          <p>
            For a wrong result, <GuideLink to="fix-results#reset-match">reset that match</GuideLink>.
            Only clear placements if you intend to rebuild the entire bracket by hand.
          </p>
          <p>
            Record the pairings first. Open the <Ui>Bracket</Ui> cog, choose <Ui>Clear Placements</Ui>{' '}
            and confirm. Then use <GuideLink to="fix-results#edit-bracket"><Ui>Advance Team</Ui></GuideLink>{' '}
            to put teams back one slot at a time.
          </p>
        </>
      ),
    },
  ],
};
