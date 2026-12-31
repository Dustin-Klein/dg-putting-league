import { Callout, GuideLink, Steps, Ui } from '../guide-parts';
import type { GuidePage } from '../types';

export const bracketPlayPage: GuidePage = {
  slug: 'bracket-play',
  title: 'Run the bracket',
  audience: 'Organizers',
  summary:
    'Show the bracket, manage lanes, score matches yourself, set payouts and finish the night.',
  sections: [
    {
      id: 'bracket-tab',
      title: 'The bracket screen',
      body: (
        <>
          <p>
            Open <Ui>Bracket</Ui>. Tap <Ui>Refresh</Ui> for a fresh copy or <Ui>Full View</Ui> for
            more room. The cog opens bracket edits, lane controls and payouts.
          </p>
          <p>The card key is in <Ui>Full View</Ui>. On a phone, tap <Ui>Key</Ui> there.</p>
          <ul className="list-disc space-y-2 pl-6">
            <li><Ui>Waiting</Ui> means the match is still waiting for teams or a lane.</li>
            <li><Ui>On deck</Ui> marks a match near the front of the lane queue.</li>
            <li><Ui>Called to lane</Ui> means a lane is assigned. Send the teams there.</li>
            <li><Ui>Lane idle</Ui> means scoring hasn’t started after the call. Check on the teams.</li>
            <li><Ui>Playing</Ui> means scoring is underway.</li>
            <li>
              The key lists finished matches as <Ui>Completed</Ui>. Their cards show <Ui>Final</Ui>. Tap a card to{' '}
              <GuideLink to="fix-results#fix-a-score">correct a score</GuideLink>.
            </li>
          </ul>
          <p>
            On <Ui>Public bracket</Ui>, signed-in players with a linked profile see{' '}
            <GuideLink to="players#your-matches">their own matches</GuideLink> outlined and marked{' '}
            <Ui>You</Ui>. The admin bracket and the TV don’t show this.
          </p>
        </>
      ),
    },
    {
      id: 'present-on-tv',
      title: 'Show the bracket on the TV',
      body: (
        <Steps>
          <li>
            Do these steps in one browser tab on the screen connected to the TV.
            To let players scan in for scoring, open the admin <Ui>Full View</Ui>. Its presentation
            shows the QR code and <Ui>Access Code</Ui>. To keep both off the TV, open{' '}
            <Ui>Public bracket</Ui> from the event header instead.
          </li>
          <li>
            While second chance sign-ups are open, tap <Ui>Show second chance on TV</Ui> above the
            main bracket to list who’s been knocked out and hasn’t signed up yet.
            Check <Ui>Already signed up</Ui> to see who’s in. Players who weren’t in the main
            event are shown only as a separate count, not by name. The lists refresh every 15
            seconds. They need a screen at least as wide as it is tall.
          </li>
          <li>Tap <Ui>Present on TV</Ui>.</li>
          <li>
            Move the mouse to the top edge of the screen to show the buttons, including{' '}
            <Ui>Hide second chance</Ui>. They hide again when the mouse moves away.
          </li>
          <li>
            If you opened the TV view from the admin <Ui>Full View</Ui>, you can take a knocked-out
            player who isn’t interested off the list. Move the mouse over the list or tap it, then
            tap the X beside their name. Tap <Ui>Undo</Ui> if you picked the wrong one, or{' '}
            <GuideLink to="second-chance#add-second-chance-players">put them back later</GuideLink>.
            The list stays put while the X buttons show. They hide after 10 seconds.
          </li>
          <li>
            Use <Ui>Hide finished</Ui> to focus on remaining matches. Choose <Ui>Auto-fit</Ui> to
            fit the bracket to the screen after zooming manually.
          </li>
        </Steps>
      ),
    },
    {
      id: 'lanes-view',
      title: 'Watch the lanes',
      body: (
        <>
          <p>
            During bracket play, open <Ui>Full View</Ui> or <Ui>Public bracket</Ui> and tap{' '}
            <Ui>Lanes</Ui> to see every player’s score, frame by frame. Scores update on their own
            after each frame. Tap <Ui>Bracket</Ui> to go back.
          </p>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              Green lanes are playing. Yellow lanes are waiting for the called teams to start. Blue
              lanes are playing a <GuideLink to="second-chance#lend-lanes">second chance</GuideLink> match.
            </li>
            <li>The matches coming up next are listed below the lanes.</li>
            <li>
              When a signed-in player with a linked profile opens <Ui>Public bracket</Ui>,{' '}
              <Ui>You</Ui> marks their lane and name. The TV doesn’t show this.
            </li>
            <li>On a phone or small screen, tap a lane at the top to see its scorecard.</li>
            <li>
              On a wide screen with more than 4 lanes, every lane’s score stays on top. Below, the
              scorecards of lanes with a match take turns, 4 at a time, every 15 seconds.
            </li>
          </ul>
          <p>
            <strong>On the TV.</strong> Tap <Ui>Present on TV</Ui> while <Ui>Lanes</Ui> is showing.
            To switch between <Ui>Bracket</Ui> and <Ui>Lanes</Ui> while presenting, move the mouse to
            the top edge of the screen. From the admin <Ui>Full View</Ui>, the top of the TV shows the
            scoring code, plus the second chance’s code while both are playing. From{' '}
            <Ui>Public bracket</Ui>, no codes are shown.
          </p>
        </>
      ),
    },
    {
      id: 'lanes',
      title: 'How lanes are assigned',
      body: (
        <p>
          The app assigns free lanes in play order. Call <Ui>On deck</Ui> first and ask the teams
          marked <Ui>In the hole</Ui> to get ready next. When the scorer submits the result, the
          lane frees up for the next match.
        </p>
      ),
    },
    {
      id: 'lane-maintenance',
      title: 'Take a lane out for maintenance',
      body: (
        <>
          <Steps>
            <li>Open the cog, then <Ui>Edit Lanes</Ui>. Note the match number before moving anyone.</li>
            <li>
              If scoring hasn’t started, tap <Ui>Maintenance</Ui>. For a running match, tap{' '}
              <Ui>After this match</Ui> to let it finish, or{' '}
              <Ui>Now (stops scoring on this lane)</Ui> and confirm to stop immediately.
            </li>
          </Steps>
          <Callout kind="warning">
            <p>
              Both <Ui>Now</Ui> and <Ui>Activate</Ui> immediately fill idle lanes from the queue.
              A running match that lost its lane won’t get another one automatically.
            </p>
          </Callout>
          <p>
            If you stopped a running match, assign it as soon as a lane is idle. If none is idle,
            tap <Ui>Release</Ui> on a lane where the called match hasn’t started. That frees the
            lane without a force prompt.
          </p>
          <p>
            Enter the stopped match’s number in <Ui>Match #</Ui> and tap <Ui>Assign</Ui>. Have the
            scorer tap <Ui>Continue scoring</Ui>, then <Ui>Resume scoring</Ui> to pick up at the
            next frame.
          </p>
          <p>Tap <Ui>Activate</Ui> when the lane under maintenance is ready again.</p>
        </>
      ),
    },
    {
      id: 'manage-lanes',
      title: 'Add, remove or assign lanes',
      body: (
        <>
          <p>Open the cog and choose <Ui>Edit Lanes</Ui>.</p>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              Set the count and tap <Ui dynamic>Add lane</Ui> or <Ui dynamic>Add lanes</Ui>.
              New lanes stay idle until you assign matches. Tap <Ui>Auto-Assign</Ui> to fill
              idle lanes from the queue.
            </li>
            <li>To remove an idle lane, check its number first. The trash icon deletes it immediately.</li>
            <li>
              To call a specific match, enter just the digits from its card in <Ui>Match #</Ui> on
              an idle lane. Tap <Ui>Assign</Ui>.
            </li>
            <li>
              Tap <Ui>Release</Ui> to free a lane. Only confirm <Ui>Force release?</Ui> if you’re
              ready to take a running match off its lane.
            </li>
          </ul>
        </>
      ),
    },
    {
      id: 'admin-scoring',
      title: 'Score a match yourself',
      body: (
        <>
          <p>Open the match card outside bracket edit mode. Choose how to record the result.</p>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              For frame details, choose <Ui>Frame Scores</Ui>, tap <Ui>Edit Scores</Ui> and
              enter each frame. Check the totals and tap <Ui>Complete Match</Ui>.
            </li>
            <li>
              If you only have totals, choose <Ui>Final Scores Only</Ui>, tap <Ui>Edit Scores</Ui>,
              enter both scores and tap <Ui>Save Score</Ui>. This finishes the match too.
            </li>
          </ul>
          <p>
            A tie needs a winner before you finish. A manual total takes priority over frames.
            Use <Ui>Clear manual score</Ui> to return to saved frames if they give the same winner.
          </p>
        </>
      ),
    },
    {
      id: 'grand-final-reset',
      title: 'Grand final reset',
      body: (
        <p>
          For double elimination, open the cog and choose <Ui>Edit Bracket</Ui>. Turn on{' '}
          <Ui>Grand Final Reset</Ui> for a deciding match if the undefeated team loses the first
          final. Leave it off for one final. Tap <Ui>Exit Edit Mode</Ui> when done. The setting
          locks when you complete the event.
        </p>
      ),
    },
    {
      id: 'payouts',
      title: 'Set payouts',
      body: (
        <>
          <Steps>
            <li>During bracket play, open the cog, choose <Ui>Edit Payouts</Ui> and tap <Ui>Edit</Ui>.</li>
            <li>
              Check the player count and fees. Leave <Ui>Payout pool override</Ui> blank to use
              entry fees minus admin fees, or enter the actual amount to split.
            </li>
            <li>
              The default split may pay only first place. Tap <Ui>Add place</Ui> for each
              additional place you want to pay. Adjust each place’s percentage until the total is 100%. Tap <Ui>Save</Ui>. Look for{' '}
              <Ui>Custom</Ui> beside the saved payout structure.
            </li>
          </Steps>
          <Callout kind="tip">
            <p>Count the money you collected before paying out. Handle payments outside the app.</p>
          </Callout>
        </>
      ),
    },
    {
      id: 'complete-event',
      title: 'Finish the night',
      body: (
        <>
          <Callout kind="warning">
            <p>
              You can’t undo completion. Check the final, any reset or third-place match, and the
              payout split before you close scoring.
            </p>
          </Callout>
          <Steps>
            <li>Tap <Ui>Complete Event</Ui>. If the bracket is decided, confirm completion.</li>
            <li>
              If the app warns that the bracket is undecided, cancel and finish the bracket first.{' '}
              <Ui>Complete anyway</Ui> ends the night where it stands: teams still in the bracket
              place above eliminated teams. Fewer losses rank first, then the furthest round
              reached, then the better seed. If a reset is pending, the winner of the first
              grand final takes first place. Payouts follow those places.
            </li>
          </Steps>
          <p>The app saves placements and evaluates handicaps where applicable.</p>
        </>
      ),
    },
    {
      id: 'after-the-night',
      title: 'Results and exports',
      body: (
        <Steps>
          <li>
            Open <Ui>Results</Ui> and check <Ui>Final results</Ui>. Share <Ui>Public bracket</Ui>{' '}
            or <Ui>Public stats</Ui> from the event header.
          </li>
          <li>For a copy, open <Ui>Stats</Ui> and download <Ui>Players CSV</Ui> or <Ui>Teams CSV</Ui>.</li>
          <li>
            For a handicap night, check <Ui>Handicap results</Ui> and{' '}
            <GuideLink to="handicaps-night#after-an-event">review distance changes</GuideLink>.
          </li>
        </Steps>
      ),
    },
  ],
};
