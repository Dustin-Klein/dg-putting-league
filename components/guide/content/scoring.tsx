import { Callout, GuideLink, Steps, Ui } from '../guide-parts';
import type { GuidePage } from '../types';

export const scoringPage: GuidePage = {
  slug: 'scoring',
  title: 'Keep score',
  audience: 'Scorers',
  summary:
    'Use the scoring code to score qualification rounds and matches from a phone or tablet.',
  sections: [
    {
      id: 'get-in',
      title: 'Get into scoring',
      body: (
        <>
          <p>
            Scan the scoring QR code to enter automatically. Or type the event code on the home
            page and tap <Ui>Keep score</Ui>. On <code>/score</code>, tap <Ui>Enter</Ui>.
            You don’t need an account.
          </p>
          <p>
            This browser remembers the code for 12 hours. If you leave, open the home page or{' '}
            <code>/score</code> and tap <Ui>Continue scoring</Ui>.
          </p>
          <p>
            To score another event, such as a second chance, tap <Ui>Change event</Ui> at the top of
            the match or player list, then enter its code. The code at the top of the list
            shows which event you’re scoring.
          </p>
          <p>
            <Ui>Invalid access code</Ui>? Check tonight’s code with the organizer.
            If you see <Ui>Event is not accepting scores at this time</Ui>, ask whether
            qualification or bracket play is open.
          </p>
        </>
      ),
    },
    {
      id: 'qualification-scoring',
      title: 'Score a qualification round',
      body: (
        <>
          <Steps>
            <li>
              Under <Ui>Who&apos;s putting on your lane?</Ui>, select everyone you’re scoring
              for. Tap the button with your count, for example <Ui dynamic>Score 2 Players</Ui>.
            </li>
            <li>
              Tap the number of putts each player made, from 0 to 3. Enter 0 for three misses.
              Check each frame with each player before tapping <Ui>Next frame</Ui> or,
              on the last frame, <Ui>Review</Ui>. Each tap saves that frame to the server.
            </li>
            <li>
              Check each total with the player. Tap a frame to correct it, then tap
              {' '}<Ui>Review</Ui> to return to the totals. Tap <Ui>Submit scores</Ui> when
              everyone agrees.
            </li>
          </Steps>
          <p>
            Once you save a player’s last frame, they’re marked <Ui>Done</Ui> and you
            can’t select them again, even if you haven’t tapped <Ui>Submit scores</Ui>.
            After you leave the review screen, ask the organizer to{' '}
            <GuideLink to="troubleshooting#wrong-qualification-score">fix a wrong qualification score</GuideLink>.
          </p>
          <p>
            If you’re signed in with a <GuideLink to="players#claim-profile">linked profile</GuideLink>,
            your name is at the top, marked <Ui>You</Ui>. You still select who you’re scoring for. If
            you’re marked but not at the top, tap <Ui>Refresh</Ui>.
          </p>
          <p>
            Missing a name? Ask the organizer to check payment. Only paid players appear.
          </p>
        </>
      ),
    },
    {
      id: 'pick-lane',
      title: 'Pick your lane',
      body: (
        <>
          <p>
            Below the matches, under <Ui>This device scores</Ui>, choose your lane. Its next match
            opens automatically. Choose <Ui>All lanes</Ui> to find a match yourself and tap <Ui>Score this match</Ui>.
          </p>
          <Callout kind="tip">
            <p>
              If you have tablets, leave one on each lane. On a personal phone, check the
              lane when you move. The browser remembers your choice.
            </p>
          </Callout>
        </>
      ),
    },
    {
      id: 'your-match',
      title: 'Find your own match',
      body: (
        <>
          <p>
            Sign in and <GuideLink to="players#claim-profile">link your profile</GuideLink> to see
            only your match when <Ui>This device scores</Ui> is set to <Ui>All lanes</Ui>.
          </p>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              Scoring for someone else? Tap <Ui>Show all matches</Ui>. Yours is labeled{' '}
              <Ui>Your match</Ui>. Tap <Ui>Show only my match</Ui> to switch back. This browser tab
              remembers your choice for the event.
            </li>
            <li>
              If this device scores another lane, look below the list for a note like{' '}
              <Ui dynamic>Your match is on Lane 4</Ui>. Tap <Ui>Open my match</Ui> to score it. The
              device stays set to its lane.
            </li>
            <li>
              If you see <Ui>None of these matches are yours right now</Ui>, your match may still be
              waiting for a lane. Tap <Ui>Refresh</Ui> once you’re called.
            </li>
          </ul>
        </>
      ),
    },
    {
      id: 'score-a-match',
      title: 'Score a match',
      body: (
        <Steps>
          <li>
            On <Ui>Check the teams</Ui>, read the names aloud. If they don’t match the
            players on your lane, stop and tell the organizer.
          </li>
          <li>
            Tap <Ui>Begin Scoring</Ui>. Enter each player’s made putts for the frame.
            If the bonus is on, tap 3 for a perfect frame. The app awards 4 points.
          </li>
          <li>
            Check both teams, then tap <Ui>Next frame</Ui> to save. Repeat until you see <Ui>Review match</Ui> or <Ui>Overtime</Ui>.
          </li>
        </Steps>
      ),
    },
    {
      id: 'resume-scoring',
      title: 'Pick up where you left off',
      body: (
        <Steps>
          <li>
            If the tab closes, open <code>/score</code> on the same device and
            tap <Ui>Continue scoring</Ui>. On another phone or tablet, enter the same event code.
          </li>
          <li>
            Find your <Ui>In Progress</Ui> match and tap <Ui>Continue scoring</Ui>.
            If it isn’t listed, tap <Ui>Show all matches</Ui> if you see it. If the match opens
            automatically, check the teams.
          </li>
          <li>
            Tap <Ui>Resume scoring</Ui>. Saved frames carry over. Check the current frame
            with both teams and re-enter any unsaved putts. If no frame was saved,
            use <Ui>Begin Scoring</Ui>.
          </li>
        </Steps>
      ),
    },
    {
      id: 'overtime',
      title: 'Ties and overtime',
      body: (
        <p>
          Tied after the last frame? Tap <Ui>Overtime</Ui> and score a full extra frame
          for both teams. Repeat while tied. Once one team leads, tap <Ui>Review match</Ui>.
        </p>
      ),
    },
    {
      id: 'review-and-submit',
      title: 'Review and submit',
      body: (
        <>
          <p>
            Tap <Ui>Review match</Ui> and show both teams the frame scores, totals and
            winner. To fix a mistake, tap the frame and correct the score. Tap <Ui>Next frame</Ui>
            {' '}through the later frames until <Ui>Review match</Ui> returns. Tap it and
            check the totals again.
          </p>
          <Callout kind="warning">
            <p>
              Tap <Ui>Submit Match</Ui> only when both teams agree. After submission,
              only an event admin can change the result.
            </p>
          </Callout>
        </>
      ),
    },
    {
      id: 'david-scoring',
      title: 'David scoring',
      body: (
        <>
          <p>
            To count makes one at a time, tap the gear on the scoreboard. In <Ui>Scoring settings</Ui>,
            turn on <Ui>David scoring</Ui> and tap <Ui>Done</Ui>. Tap + for each make
            or − to undo one. From a blank score, tap − to record zero.
          </p>
          <p>
            The box shows points, so three makes can show 4 with the bonus. Switching
            modes keeps your scores. The setting applies to qualification and matches
            on this device.
          </p>
        </>
      ),
    },
    {
      id: 'scoring-problems',
      title: 'If something goes wrong',
      body: (
        <>
          <p>
            If <Ui>Next frame</Ui> doesn’t move you forward or the screen seems stuck,
            read the message above the buttons. The app couldn’t confirm the save. Check the
            frame’s scores, then tap <Ui>Next frame</Ui> again. Saving a frame twice doesn’t
            count it twice. If it still fails, show the organizer the message and tell them your
            match number and lane.
          </p>
          <p>
            If you see <Ui>Match is already completed</Ui>, its result is already in. Stop
            scoring and tap <Ui>Back to matches</Ui>. If the result is wrong, give the organizer
            the correct scores.
          </p>
        </>
      ),
    },
  ],
};
