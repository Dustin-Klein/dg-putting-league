import { Callout, GuideLink, Steps, Ui } from '../guide-parts';
import type { GuidePage } from '../types';

export const leagueNightPage: GuidePage = {
  slug: 'league-night',
  title: 'Run a league night',
  audience: 'Organizers',
  summary:
    'From doors open to the end of qualification: registration, check-in, the roster screen and scoring codes.',
  sections: [
    {
      id: 'run-of-show',
      title: 'A typical night',
      body: (
        <>
          <p>
            Every league runs its own schedule. This is the one we’ve found works for a weeknight
            league that wants to be done before closing time.
          </p>
          <ul className="flex list-disc flex-col gap-2 pl-6">
            <li>
              <strong>Before doors:</strong> <GuideLink to="league-night#open-event">open registration</GuideLink>{' '}
              and <GuideLink to="create-night#venue">set up the lanes</GuideLink>.
            </li>
            <li>
              <strong>5:00</strong> Doors open. Players warm up while you{' '}
              <GuideLink to="league-night#check-in">check them in</GuideLink> and take their money.
              Put the <GuideLink to="league-night#roster-screen">roster on the TV</GuideLink>.
              If you qualify, players <GuideLink to="league-night#qualification">score their round</GuideLink>{' '}
              now.
            </li>
            <li>
              <strong>6:00</strong> (6:15 with a qualification round) Last call, then{' '}
              <GuideLink to="start-bracket#roster-check">draw teams and start the bracket</GuideLink>.
            </li>
            <li>
              <strong>About 7:30</strong> Knocked-out players start a{' '}
              <GuideLink to="second-chance">second chance</GuideLink>.
            </li>
            <li>
              <strong>Before 9:00</strong> The last match ends and you{' '}
              <GuideLink to="bracket-play#complete-event">finish the night</GuideLink>.
            </li>
          </ul>
          <Callout kind="tip">
            <p>
              We’ve found an hour of warmup and check-in is enough for 30–50 players. Add 15
              minutes if everyone also has to finish a qualification round.
            </p>
          </Callout>
        </>
      ),
    },
    {
      id: 'open-event',
      title: 'Open registration',
      body: (
        <>
          <p>
            A new night starts in the <Ui>Registration</Ui> step, but you can’t add players yet.
            Players you brought over from last week when you{' '}
            <GuideLink to="create-night#copy-players">created the night</GuideLink> are already
            there.
          </p>
          <Steps>
            <li>Open the night from your league’s events list.</li>
            <li>
              Tap <Ui>Open Event</Ui>, then <Ui>Open Event</Ui> again in the confirmation.
            </li>
          </Steps>
          <p>
            The status moves to <Ui>Qualifying</Ui> (or <Ui>Pre-bracket</Ui> without a qualification
            round). <Ui>Add Player</Ui> and <Ui>Show roster</Ui> appear. With a qualification round,
            the scoring code starts working too.
          </p>
          <Callout kind="warning">
            <p>
              There’s no way back to the setup step once the event is open.
            </p>
          </Callout>
          <p>
            With a qualification round, the night also shows on your league’s public page with
            its player count (no names), and anyone with the scoring code can see the names of
            paid players on <strong>/score</strong>. Without one, nothing is public until the
            bracket starts. For the room, use <GuideLink to="league-night#roster-screen">the roster screen</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'check-in',
      title: 'Check players in',
      body: (
        <>
          <p>Add each player as they arrive, then mark how they paid.</p>
          <Steps>
            <li>
              Tap <Ui>Add Player</Ui> and type part of their name or their player number.
            </li>
            <li>Tap their name in the results. The dialog closes and they’re on the list.</li>
            <li>
              Not there? Tap <Ui>Add New Player</Ui>, fill in <Ui>Full Name</Ui> and <Ui>Email</Ui>,
              and tap <Ui>Add Player</Ui>. A Pool A/B draw without handicaps also asks for a{' '}
              <Ui>Default Pool</Ui>.
            </li>
            <li>
              In the <Ui>Paid</Ui> column, change <Ui>Not paid</Ui> to <Ui>Cash</Ui>,{' '}
              <Ui>Electronic</Ui> or <Ui>Waived</Ui>.
            </li>
          </Steps>
          <p>
            Always search before adding someone new. The app doesn’t stop you from creating a
            second profile for the same person, and their stats would be split between the two.
          </p>
          <p>
            <Ui>Default Pool</Ui> only matters in a Pool A/B draw. It places players with no score
            history and breaks ties between equal past averages (Pool A first). In qualification,
            it breaks ties only when every frame matches. The form starts on Pool B. Each pool
            holds half the field, so your choice is a preference.
            See <GuideLink to="setup#pools">how pools are filled</GuideLink>.
          </p>
          <p>
            The header keeps count: <Ui dynamic>3 unpaid</Ui> in orange until everyone has paid,
            then <Ui>all paid</Ui>. <Ui dynamic>2 new</Ui> counts players at their first night in
            this league. If the night has an entry fee, the <Ui dynamic>Pot · $10 entry</Ui> total
            adds up cash, electronic and waived entries.
          </p>
          <Callout kind="tip">
            <p>
              <Ui>Waived</Ui> means the player doesn’t pay, but they still count toward the pot and
              the payouts. If that’s not what your league wants, set a payout pool override once
              the bracket starts (see <GuideLink to="bracket-play#payouts">Set payouts</GuideLink>).
            </p>
          </Callout>
          <p>
            To remove someone, tap the <strong>X</strong> at the end of their row and confirm. This
            also deletes any qualification frames they’ve scored. You can add and remove players
            until the bracket starts.
          </p>
          <p>
            Some people never showed up or paid? Tap <Ui dynamic>Remove unpaid (3)</Ui> above the
            list, check the names and confirm to take them all off at once.
          </p>
          <p>
            On a handicap night, the <Ui>Zone</Ui> column shows where each player putts from in
            the bracket. To fix one, see <GuideLink to="handicaps-night#zone-on-the-night">Fix someone’s zone on the night</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'roster-screen',
      title: 'Put the roster on the TV',
      body: (
        <>
          <p>
            The roster screen lists every registered player in big type so people can find their
            name, and their zone on a handicap night, before teams are drawn.
          </p>
          <Steps>
            <li>
              On the computer connected to the TV, sign in as a league admin and open the night.
            </li>
            <li>
              Tap <Ui>Show roster</Ui>, next to <Ui>Add Player</Ui> at the top of the player list.
            </li>
            <li>
              Move the mouse to the top edge of the screen and click <Ui>Full screen</Ui>. The
              buttons hide again when the mouse moves away.
            </li>
            <li>
              When you’re done, click <Ui>Close</Ui>, or press Esc (twice in full screen).
            </li>
          </Steps>
          <ul className="flex list-disc flex-col gap-2 pl-6">
            <li>
              A gold <strong>*</strong> after a name marks someone’s first league night, so you
              can welcome them.
            </li>
            <li>
              It checks for new players every 10 seconds, so check-ins show up without touching
              the TV.
            </li>
            <li>
              More than 64 names don’t fit on one screen, so it turns the page every 15 seconds.
            </li>
            <li>
              It lists everyone registered, paid or not, and asks anyone who paid but isn’t listed
              to tell an organizer.
            </li>
          </ul>
          <p>
            The button only shows while registration is open. Once the bracket starts, put the
            bracket on the TV instead (see <GuideLink to="bracket-play#present-on-tv">Show the bracket on the TV</GuideLink>).
          </p>
        </>
      ),
    },
    {
      id: 'qualification',
      title: 'Run the qualification round',
      body: (
        <>
          <p>
            If the night has a qualification round, every player has to finish it before the
            bracket can start. Scores set seeds and, in a Pool A/B draw, pools.
            See <GuideLink to="setup#seeding">how qualification ties are broken</GuideLink>.
          </p>
          <p>
            Everyone putts from the same distance, even on a zone night. The scoring page shows it:{' '}
            <Ui dynamic>Everyone putts from 27 ft</Ui>. On a zone night, you can{' '}
            <GuideLink to="handicaps-night#distances-tonight">change it on the event page</GuideLink>{' '}
            until the first qualifying frame.
          </p>
          <Steps>
            <li>Mark players paid first. Unpaid players can’t be picked for qualification.</li>
            <li>
              Scorers go to <strong>/score</strong> and enter the{' '}
              <GuideLink to="league-night#share-scoring">scoring code</GuideLink>. Under{' '}
              <Ui>Who&apos;s putting on your lane?</Ui> they tick the players, tap{' '}
              <Ui dynamic>Score 3 Players</Ui>, enter putts frame by frame, then tap <Ui>Review</Ui>{' '}
              and <Ui>Submit scores</Ui>. The <GuideLink to="scoring#qualification-scoring">scoring guide</GuideLink> walks
              through it.
            </li>
            <li>
              Watch the <Ui>Qualification</Ui> column fill in: frames done, points, and a trophy
              when a player is finished. Unpaid players show <Ui>Pay to qualify</Ui>.
            </li>
          </Steps>
          <Callout kind="tip">
            <p>
              We’ve found players can score their own qualification round during warmup. That also
              means a paid player rarely gets missed, because they notice they can’t find their
              name.
            </p>
          </Callout>
          <p>
            Until the bracket starts, an admin can tap a paid player’s score or dash in the{' '}
            <Ui>Qualification</Ui> column to{' '}
            <GuideLink to="troubleshooting#wrong-qualification-score">correct a score or enter missing frames</GuideLink>.
            This works even after the scorer submits.
          </p>
          <p>
            On a zone night with a qualifying distance, a <Ui>Starting zones</Ui> card also appears
            above the Players list for new players. See{' '}
            <GuideLink to="handicaps-night#starting-zones">Confirm starting zones for new players</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'share-scoring',
      title: 'Give scorers the code',
      body: (
        <>
          <p>
            The event header shows the code under <Ui>Scoring code · /score</Ui>. Only league
            admins can see it. Scorers don’t need an account.
          </p>
          <ul className="flex list-disc flex-col gap-2 pl-6">
            <li>Tap the copy button next to the code to paste it into a group chat.</li>
            <li>
              Tap the QR button and let scorers scan it. The QR code skips the code screen and
              takes them straight to scoring.
            </li>
            <li>
              Or read it out: scorers type it on <strong>/score</strong> or under{' '}
              <Ui>Event access code</Ui> on the home page.
            </li>
          </ul>
          <p>
            The code works during a qualification round and during the bracket. At any other
            time, scorers see <Ui>Event is not accepting scores at this time</Ui>. A second chance has
            its own code.
          </p>
          <p>
            To show the code and QR on the TV during the bracket, see{' '}
            <GuideLink to="bracket-play#present-on-tv">Show the bracket on the TV</GuideLink>.
          </p>
        </>
      ),
    },
  ],
};
