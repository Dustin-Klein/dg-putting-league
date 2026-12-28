import { Callout, GuideLink, Steps, Ui } from '../guide-parts';
import type { GuidePage } from '../types';

export const playersPage: GuidePage = {
  slug: 'players',
  title: 'Players',
  audience: 'Players',
  summary:
    'Find and link your profile, read your stats and zone, and follow a night live.',
  sections: [
    {
      id: 'find-yourself',
      title: 'Find your profile',
      body: (
        <p>
          Open <code>/players</code> and type your name or player number. For a number,
          enter just the digits. Tap your name and check the events you played to make
          sure you’ve got the right profile.
        </p>
      ),
    },
    {
      id: 'claim-profile',
      title: 'Link your profile to your account',
      body: (
        <>
          <Steps>
            <li>
              If you’re signed out, tap <Ui>Is this you? Sign in to link this profile</Ui>
              {' '}and sign in.
            </li>
            <li>
              Tap <Ui>Is this you?</Ui>, check the account email and tap <Ui>Link profile</Ui>.
              Look for <Ui>This is you</Ui> to confirm the link.
            </li>
          </Steps>
          <p>
            While you’re signed in, the app{' '}
            <GuideLink to="players#your-matches">points out your matches</GuideLink> on league
            night. Linking gives you no league access. You can link one profile per account.
            To switch, open your current profile, tap <Ui>Unlink</Ui> and confirm.
          </p>
          <Callout kind="warning">
            <p>Once you unlink a profile, someone else can claim it.</p>
          </Callout>
        </>
      ),
    },
    {
      id: 'already-claimed',
      title: 'Someone else has linked it',
      body: (
        <>
          <Steps>
            <li>
              Sign in. If your account is linked to another profile, the report button
              won’t appear. Open that profile first, tap <Ui>Unlink</Ui> and confirm.
            </li>
            <li>On your profile, tap <Ui>Already claimed. Is this you?</Ui>.</li>
            <li>
              Explain how to verify it’s you. Include your league and a night you played.
              A site admin will see your note and account email.
            </li>
            <li>
              Tap <Ui>Send report</Ui>. A site admin reviews it. Check back on the
              profile for the outcome.
            </li>
          </Steps>
          <Callout kind="warning">
            <p>
              Sending a report replaces your report for another player. Linking a
              profile also removes your existing report.
            </p>
          </Callout>
        </>
      ),
    },
    {
      id: 'your-stats',
      title: 'Your stats',
      body: (
        <>
          <p>
            Start with <Ui>Overview</Ui> for your results. Tap <Ui>Seasons</Ui> to compare
            leagues. Each league counts as one season. Tap <Ui>Events</Ui> to find a
            particular night.
          </p>
          <p>
            <Ui>PPF</Ui> means average points per frame, including bonuses. Make % is the
            share of attempted putts you made. With a bonus, making all three earns
            4 points and counts as 3 makes out of 3 attempts.
          </p>
          <p>
            <Ui>Make %</Ui> shows a dash (–) until you’ve attempted 30 putts at one
            distance. With a league selected, it also says <Ui>Under 30 putts</Ui>.
            Once you reach 30 attempts at one distance, you’ll see your make rate
            for that distance with a label like <Ui dynamic>15 ft make</Ui>.
            The <Ui>Make % by distance</Ui> card also appears then. Each distance
            needs 30 attempts of its own to appear.
          </p>
        </>
      ),
    },
    {
      id: 'your-zone',
      title: 'Your zone',
      body: (
        <>
          <p>
            On <Ui>Overview</Ui>, find <Ui>Handicap</Ui> if you have a zone. Check the
            league name before you step up to the line. Your putting distance can
            differ by league.
          </p>
          <p>
            The card shows your results in this zone and what it takes to move up.
            Under <Ui>History</Ui>, look for the date of your move, your previous make
            percentage when available, and whether an organizer changed your zone.
            Ask the organizer if you need more detail.
          </p>
        </>
      ),
    },
    {
      id: 'watch-live',
      title: 'Follow a night',
      body: (
        <p>
          Open <code>/leagues</code> and tap <Ui>Watch</Ui> beside a live league to
          follow the public bracket. For scores and stats, tap the league name and
          find the night. Tap <Ui>Stats</Ui> during bracket play or after it ends.
        </p>
      ),
    },
    {
      id: 'your-matches',
      title: 'Spot your matches',
      body: (
        <>
          <p>
            Link your profile and stay signed in on the phone you use on league night. The app then
            points you out:
          </p>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <strong>Public bracket.</strong> Your team’s matches have a thick outline, with{' '}
              <Ui>You</Ui> beside your team. Finished and upcoming matches are marked too.
            </li>
            <li>
              <strong>Lanes.</strong> During bracket play, tap <Ui>Lanes</Ui> on the public bracket.
              When your match has a lane, <Ui>You</Ui> marks that lane and your name on its scorecard.
            </li>
            <li>
              <strong>Scoring.</strong> With the event code, you see{' '}
              <GuideLink to="scoring#your-match">your own match first</GuideLink>. In a
              qualification round, you’re at the top of the player list.
            </li>
          </ul>
          <p>
            Only you see these marks. They don’t appear on the TV. If they’re missing, check that
            you’re signed in and your profile says <Ui>This is you</Ui>, then tap <Ui>Refresh</Ui>.
          </p>
        </>
      ),
    },
    {
      id: 'account',
      title: 'Accounts and passwords',
      body: (
        <>
          <p>You don’t need an account to play or score. To link a profile, sign in first.</p>
          <Steps>
            <li>
              On <Ui>Sign in</Ui>, tap <Ui>Continue with Google</Ui> or choose <Ui>Create an account</Ui> for email and password.
            </li>
            <li>
              For email sign-up, enter your email and password, repeat the password
              and tap <Ui>Sign up</Ui>. If prompted, follow the confirmation link in your email.
            </li>
            <li>
              Forgot your password? On <Ui>Sign in</Ui>, tap <Ui>Forgot password?</Ui>,
              enter your email and tap <Ui>Send reset email</Ui>. Follow the link to
              choose a new password.
            </li>
          </Steps>
          <p>The app only sends email for sign-up confirmation and password resets.</p>
        </>
      ),
    },
  ],
};
