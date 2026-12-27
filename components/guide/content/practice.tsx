import { GuideLink, Ui } from '../guide-parts';
import type { GuidePage } from '../types';

export const practicePage: GuidePage = {
  slug: 'practice',
  title: 'Practice',
  audience: 'Players',
  summary: 'Log practice sessions, play two solo putting games and compare accuracy by distance.',
  sections: [
    {
      id: 'start',
      title: 'Start or resume a session',
      body: (
        <>
          <p>
            Open <Ui>Practice</Ui> and sign in. Choose a mode and tap <Ui>Start</Ui>. You can have one
            unfinished session at a time. Tap <Ui>Resume</Ui> to continue it or <Ui>Discard</Ui> to remove it.
            You need an internet connection to save each entry.
          </p>
          <p>
            Only you can view your practice in the app. You can use <Ui>My player</Ui> to{' '}
            <GuideLink to="players#claim-profile">link a league profile</GuideLink> if you want.
            Your practice stays with your account and never changes league standings or handicaps.
          </p>
        </>
      ),
    },
    {
      id: 'putting-practice',
      title: 'Putting practice',
      body: (
        <p>
          Choose a distance in whole feet from 1 to 100 and a set of 1 to 20 putts.
          Tap the number you made to save the set. For example, if you made three of five from 15 ft,
          tap 3. Keep putting from there or change the distance for the next set.
        </p>
      ),
    },
    {
      id: 'ladder',
      title: 'Ladder',
      body: (
        <>
          <p>
            Start at 10 ft and throw six sets of five. Make four or five to move 5 ft farther away,
            three to stay or two or fewer to move 5 ft closer. Stay between 10 and 30 ft.
            Each make earns 1 point at 10 ft, 2 at 15 ft, 3 at 20 ft, 4 at 25 ft and 5 at 30 ft.
            A perfect game earns 100 points.
          </p>
          <p>
            When you finish, a grid shows the distance, makes and points of each set. Below it are your best set
            by points and the farthest distance you reached. Your score appears next to your best Ladder score.
          </p>
        </>
      ),
    },
    {
      id: 'pressure-18',
      title: 'Pressure 18',
      body: (
        <>
          <p>
            Take one putter. Throw once from 15 ft, once from 25 ft and once from 20 ft.
            Tap <Ui>Made</Ui> or <Ui>Missed</Ui> after each throw. Change your angle to the basket
            after each group of three. Play six groups for a maximum of 18 points, one per make.
          </p>
          <p>
            When you finish, a table shows every putt by distance and round, with totals for each. Below it are
            your best round and weakest distance. Your score appears next to your best Pressure 18 score.
          </p>
        </>
      ),
    },
    {
      id: 'results',
      title: 'Review your results',
      body: (
        <>
          <p>
            Tap <Ui>Undo</Ui> to correct the last entry. Tap <Ui>Finish</Ui> to review your sets,
            then <Ui>Finish session</Ui> to save the result. Finished sessions cannot be edited.
            Open <Ui>History</Ui> to review or permanently delete one.
          </p>
          <p>
            A finished Putting practice shows your accuracy from each distance and compares it with your usual:
            your other Putting practice sessions from the 30 days before you finished. A distance needs at least
            10 earlier putts to have a usual rate. The overall result uses only those distances and appears when
            they cover at least half of the session. <Ui>About your usual</Ui> means the difference is under
            3 percentage points or less than one putt.
          </p>
          <p>
            <Ui>Stats</Ui> counts only finished sessions. Accuracy is total makes divided by attempts.
            The 30-day view compares the last 30 days with the 30 days before that. Going from 50% to 60%
            means you improved by 10 percentage points. Personal bests compare scores under the same game rules.
          </p>
        </>
      ),
    },
  ],
};
