import { Callout, GuideLink, Steps, Ui } from '../guide-parts';
import type { GuidePage } from '../types';

export const startBracketPage: GuidePage = {
  slug: 'start-bracket',
  title: 'Close registration and start the bracket',
  audience: 'Organizers',
  summary:
    'Check the roster, preview or build teams, and start bracket play.',
  sections: [
    {
      id: 'roster-check',
      title: 'The roster check',
      body: (
        <>
          <p>
            Starting the bracket closes registration. After that, adding someone means a
            substitution, an open bye or reopening registration, so the app asks you to check
            the roster first.
          </p>
          <Steps>
            <li>
              Tap <Ui>Start Bracket Play</Ui> in the event header. The{' '}
              <Ui>Close registration and start the bracket?</Ui> check opens.
            </li>
            <li>
              Read the count line, for example <Ui dynamic>20 players · 10 teams · everyone marked paid</Ui>,
              and the split by payment below it. <Ui>Does that match the cash box and payment app?</Ui>{' '}
              If not, someone is missing or marked wrong.
            </li>
            <li>
              On a handicap night, check the zone lines. <Ui>Every player has a zone</Ui> is what
              you want; if it says <Ui dynamic>2 without a zone</Ui>, it names them. On a qualifying
              night with new players, it also checks{' '}
              <GuideLink to="handicaps-night#starting-zones">starting zones</GuideLink>: if anyone
              isn’t confirmed, <Ui dynamic>2 starting zones not confirmed</Ui> names them and says
              which zone they’ll play from. Once all are confirmed, it shows{' '}
              <Ui>Starting zones confirmed</Ui>.
            </li>
            <li>
              Call last call, then tick{' '}
              <Ui>I called last call for registration and everyone has confirmed their name</Ui>.
            </li>
            <li>
              Tap <Ui>Preview teams</Ui>.
            </li>
          </Steps>
          <p>
            Anything wrong? Tap <Ui>Keep registration open</Ui>. Nothing changes, so fix the
            roster and start again. A line marked <strong>!</strong> is a warning; only a player
            count that doesn’t split into teams stops you here (see{' '}
            <GuideLink to="start-bracket#blocked-start">When the bracket won’t start</GuideLink>).
          </p>
          <p>
            If you reopened registration and chose to keep the teams, a notice at the top says how
            many teams are kept and names the players who still need a team. There’s no notice if
            you chose to redraw. See <GuideLink to="late-changes#reopen-registration">Reopen registration</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'team-preview',
      title: 'Team preview',
      body: (
        <>
          <p>
            The <Ui>Team preview</Ui> shows the draw the app made. Nothing is saved until you
            start, so you can look as often as you like.
          </p>
          <ul className="flex list-disc flex-col gap-2 pl-6">
            <li>
              Each row is a team with its <Ui>Seed</Ui>. In a Pool A/B draw, every team has one
              player from each pool.
            </li>
            <li>
              Next to each name is their score: the qualification total, or their past average.
              An <strong>X</strong> means no score history, which counts as 0. On a qualification
              night, the preview counts missing frames as zero. Everyone still has to finish
              before the bracket starts.
            </li>
            <li>
              <Ui>Combined</Ui> adds up the team. Seeds go from the highest combined score down.{' '}
              <Ui>Incomplete</Ui> means one partner has no history; <Ui>No data</Ui> means none
              of them do.
            </li>
          </ul>
          <p>
            If teams tie on qualification points, the team with the highest-ranked player gets
            the better seed. See <GuideLink to="setup#seeding">how qualification ties are broken</GuideLink>.
          </p>
          <Steps>
            <li>
              Don’t like the draw? Tap <Ui>Reshuffle</Ui> for new partners. Pools stay the same.
              (It’s hidden when registration was reopened with kept teams.)
            </li>
            <li>
              Want to swap a few people? Tap <Ui>Build teams by hand</Ui> (see below).
            </li>
            <li>
              Happy? Tap <Ui>Start bracket play</Ui>.
            </li>
          </Steps>
          <Callout kind="warning">
            <p>
              If the eligible players don’t split evenly into teams, the roster check shows a
              size warning and disables <Ui>Preview teams</Ui>. Doubles need an even number,
              triples a multiple of 3 and teams of 4 a multiple of 4. Singles takes any count.
            </p>
            <p>
              The preview only includes paid players. If uneven pools stop the preview, it
              tells you how many players aren’t marked paid. Once everyone is marked paid,
              it shows both pool counts if they’re still uneven. Add or remove players to
              balance the pools, even if you kept teams when you reopened registration.
            </p>
          </Callout>
          <p>
            In singles, the preview lists players by seed instead of teams. On a night set up with
            the organizer picking teams, the roster check leads to <Ui>Build teams</Ui> instead.
          </p>
        </>
      ),
    },
    {
      id: 'build-teams-by-hand',
      title: 'Build teams by hand',
      body: (
        <>
          <p>
            <Ui>Build teams by hand</Ui> starts from the current draw. <Ui>Unassigned players</Ui>{' '}
            are listed at the top, best score first, with one box per team below.
          </p>
          <ul className="flex list-disc flex-col gap-2 pl-6">
            <li>Tap a player at the top to drop them into the first open slot.</li>
            <li>
              Or tap an <Ui>Add player</Ui> box to choose who goes in that exact slot.
            </li>
            <li>Tap the X next to a name to take them off a team.</li>
            <li>
              <Ui>Fill open slots</Ui> puts everyone still unassigned into the empty slots at
              random. Place the players you care about first, then fill the rest.
            </li>
            <li>
              <Ui>Clear</Ui> empties every team. <Ui>Back to draw</Ui> throws away your edits and
              shows the draw again. It’s only there when you started from a draw.
            </li>
          </ul>
          <p>
            <Ui>Start bracket play</Ui> stays greyed out until every player is on exactly one
            team. The line above the buttons says what’s missing, for example{' '}
            <Ui dynamic>2 players not on a team yet</Ui>.
          </p>
          <p>
            Seeds still follow combined score. Teams built this way don’t keep Pool A/B, and the
            night is recorded as organizer-picked teams.
          </p>
          <Callout kind="warning">
            <p>
              Edits to a draw are lost if you close the dialog. On a night set up with
              organizer-picked teams, your teams are kept in that browser tab, but if the paid
              players change in the meantime (a paid player added or removed, or someone marked
              paid or unpaid), they’re dropped without a warning. You start again from empty
              teams, or from the kept teams if registration was reopened.
            </p>
          </Callout>
        </>
      ),
    },
    {
      id: 'blocked-start',
      title: "When the bracket won't start",
      body: (
        <>
          <p>Each of these stops the start. Fix it, then tap <Ui>Start Bracket Play</Ui> again.</p>
          <ul className="flex list-disc flex-col gap-3 pl-6">
            <li>
              <strong>The count doesn’t split into teams.</strong> The roster check says something
              like <Ui dynamic>21 players can&apos;t be split into teams of 2: add 1 player or remove 1 player</Ui>{' '}
              and <Ui>Preview teams</Ui> stays greyed out. Add or remove players, or bring in the{' '}
              <GuideLink to="start-bracket#floater">floater</GuideLink>.
            </li>
            <li>
              <strong>Nobody is marked paid.</strong> Instead of teams, the preview says{' '}
              <Ui>No players have been marked as paid yet</Ui>.
              Close the dialog and set the <Ui>Paid</Ui> column (see{' '}
              <GuideLink to="league-night#check-in">Check players in</GuideLink>).
            </li>
            <li>
              <strong>Someone is still unpaid.</strong> The preview leaves unpaid players out,
              and starting fails with{' '}
              <Ui>All players must be marked as paid before starting bracket play</Ui>. If
              the paid players don’t split into even teams, the preview stops first and says how
              many aren’t marked paid. Don’t remove anyone because of it: check the <Ui>Paid</Ui> column, mark players paid or waived, and remove only
              people who left.
            </li>
            <li>
              <strong>Qualification isn’t finished.</strong> Starting fails with{' '}
              <Ui dynamic>All players must complete 5 qualifying frames before starting bracket play</Ui>.
              Sort the <Ui>Qualification</Ui> column to find who’s short. Have them finish, or{' '}
              <GuideLink to="troubleshooting#wrong-qualification-score">enter missing frames</GuideLink>{' '}
              if they’ve already putted. Remove a paid player who went home without finishing.
            </li>
            <li>
              <strong>Qualification changed while the preview was open.</strong> A corrected frame
              can change the ranking even when the total stays the same. If the preview is out
              of date, open a fresh preview and check the seeds and teams again.
            </li>
            <li>
              <strong>Only one team.</strong> Two players in doubles pass the roster check, but
              starting fails with <Ui>At least 2 teams are required to create a bracket</Ui>. Add
              more players.
            </li>
            <li>
              <strong>The roster changed while the preview was open</strong> (someone added,
              removed or marked paid on another phone). Depending on the change, starting fails
              with the team-size error, the payment error above, or{' '}
              <Ui>Preview is out of date — regenerate the team preview.</Ui> Tap <Ui>Cancel</Ui>,
              then <Ui>Start Bracket Play</Ui> again: the roster check loads the current counts. If
              someone still isn’t paid, reload the event page to see who.
            </li>
          </ul>
        </>
      ),
    },
    {
      id: 'floater',
      title: 'Odd numbers and the floater',
      body: (
        <>
          <p>
            Doubles needs an even number of players. The app has no floater setting: a floater is
            just a regular player your league keeps on standby.
          </p>
          <Callout kind="tip">
            <p>
              We’ve found it works to have one person, often an organizer, who plays only when the
              count is odd. Add them before you start the bracket, and leave them out when the
              count is already even.
            </p>
          </Callout>
          <p>If someone turns up after the bracket starts:</p>
          <ul className="flex list-disc flex-col gap-2 pl-6">
            <li>
              The floater is playing: the newcomer can{' '}
              <GuideLink to="late-changes#substitute">take the floater’s place</GuideLink>.
            </li>
            <li>
              The floater sat out: the newcomer and the floater can join together as a{' '}
              <GuideLink to="late-changes#late-team">new team in an open bye</GuideLink>.
            </li>
          </ul>
          <p>
            Decide how your floater pays. If you mark them <Ui>Waived</Ui>, their entry still
            counts toward the pot.
          </p>
        </>
      ),
    },
    {
      id: 'what-happens',
      title: 'What starting does',
      body: (
        <>
          <p>Everything below happens together. If any part fails, nothing changes.</p>
          <ul className="flex list-disc flex-col gap-2 pl-6">
            <li>
              Each player’s score, how it was worked out, and their pool (Pool A/B draw only) are
              saved with the night.
            </li>
            <li>The teams and seeds from the preview are saved.</li>
            <li>The bracket is built, with byes when the team count isn’t 2, 4, 8, 16 and so on.</li>
            <li>
              The night’s lanes are created and the first matches go straight onto them. Matches
              beyond the lane count wait their turn (see{' '}
              <GuideLink to="bracket-play#lanes">How lanes are assigned</GuideLink>).
            </li>
            <li>
              The status moves to <Ui>Bracket</Ui>, the scoring code switches to bracket matches,
              and the header shows <Ui>Public bracket</Ui> and <Ui>Public stats</Ui> links anyone
              can open.
            </li>
          </ul>
          <p>
            The player list and payment column are gone from the event page now. Late changes go
            through the <GuideLink to="late-changes#missed-player-menu">Missed a player? menu</GuideLink>.
            Next: <GuideLink to="bracket-play">Run the bracket</GuideLink>.
          </p>
        </>
      ),
    },
  ],
};
