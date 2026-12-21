import { GuideLink, Ui } from '../guide-parts';
import type { GuidePage } from '../types';

export const glossaryPage: GuidePage = {
  slug: 'glossary',
  title: 'Glossary',
  audience: 'Everyone',
  summary:
    'What the league terms mean, with a link to where each one matters.',
  sections: [
    {
      id: 'pfa',
      title: 'PFA',
      body: (
        <p>
          Per Frame Average: the putts a player made per frame in bracket matches over the last 18
          months. It seeds a night with no qualification round. It counts match frames from this
          league, plus match frames from leagues with{' '}
          <GuideLink to="glossary#verified-history">verified history</GuideLink> putted within 1 ft
          of the night’s distance. Qualification frames don’t count.
          A player with no frames shows <strong>X</strong>.{' '}
          <GuideLink to="setup#seeding">More on seeding</GuideLink>.
        </p>
      ),
    },
    {
      id: 'pool',
      title: 'Pool',
      body: (
        <p>
          Pool A and Pool B split the field in half by score, with the higher scorers in A (A gets
          the odd player). With <Ui>Random draw, one from Pool A and Pool B</Ui>, each doubles team
          gets one player from each pool. Other team formats ignore pools.{' '}
          <GuideLink to="setup#pools">How the pools are filled</GuideLink>.
        </p>
      ),
    },
    {
      id: 'default-pool',
      title: 'Default Pool',
      body: (
        <p>
          The pool a player with no score goes into, chosen when the player is created (B if not
          set). It’s a preference: each pool holds only half the field, so extra newcomers
          overflow into the other pool. <GuideLink to="setup#pools">See the example</GuideLink>.
        </p>
      ),
    },
    {
      id: 'seed',
      title: 'Seed',
      body: (
        <p>
          A team’s rank going into the bracket, from its players’ combined qualification totals or{' '}
          <GuideLink to="glossary#pfa">PFA</GuideLink>. Seed 1 is the strongest. A team added into
          a bye later takes the next seed. <GuideLink to="start-bracket#team-preview">Team preview</GuideLink>.
        </p>
      ),
    },
    {
      id: 'zone',
      title: 'Zone',
      body: (
        <p>
          In a handicap league, a putting distance on the league’s ladder. Zone 1 is closest;
          higher zones are farther. Players move up a zone when they putt well enough and can be
          moved closer when they struggle. <GuideLink to="handicaps#how-zones-work">How zones work</GuideLink>.
        </p>
      ),
    },
    {
      id: 'zone-period',
      title: 'Zone period',
      body: (
        <p>
          One stretch a player spends in one zone. Every move ends the period and starts a new one,
          and zone decisions only look at putts from the current period.{' '}
          <GuideLink to="handicaps#handicap-settings">What each setting does</GuideLink>.
        </p>
      ),
    },
    {
      id: 'floater',
      title: 'Floater',
      body: (
        <p>
          An extra player who plays only when needed: to even out doubles, to sub for someone, or
          to join a missed player as a new team. It’s a league habit, not an app setting.{' '}
          <GuideLink to="start-bracket#floater">Odd numbers and the floater</GuideLink>.
        </p>
      ),
    },
    {
      id: 'bye',
      title: 'Bye',
      body: (
        <p>
          An empty slot when the number of teams isn’t 4, 8, 16 and so on. A team with a bye moves
          on without playing. A late team can fill a first-round bye until the match it leads to
          starts. <GuideLink to="late-changes#late-team">Add a team into an open bye</GuideLink>.
        </p>
      ),
    },
    {
      id: 'frame',
      title: 'Frame',
      body: (
        <p>
          One turn of 3 putts for each player. A player scores a point per putt made, and 4 for
          making all 3 (the <GuideLink to="glossary#bonus-point">bonus point</GuideLink>). A match
          is usually 5 frames. <GuideLink to="scoring#score-a-match">Score a match</GuideLink>.
        </p>
      ),
    },
    {
      id: 'bonus-point',
      title: 'Bonus point',
      body: (
        <p>
          The extra point for making 3 of 3 in a frame, so it scores 4. It’s always on: the app
          has no way to turn it off. <GuideLink to="setup#bracket-formats">Bracket and match rules</GuideLink>.
        </p>
      ),
    },
    {
      id: 'overtime',
      title: 'Overtime',
      body: (
        <p>
          Extra full frames after a tied match, one at a time, until one team leads. Shown as OT.{' '}
          <GuideLink to="scoring#overtime">Ties and overtime</GuideLink>.
        </p>
      ),
    },
    {
      id: 'double-elimination',
      title: 'Double elimination',
      body: (
        <p>
          A team is out after its second loss: a first loss drops it into the losers bracket. One
          exception: with no <GuideLink to="glossary#bracket-reset">bracket reset</GuideLink>, the
          unbeaten team’s first loss, in the grand final, ends it. With only 2 teams it’s a
          single match, and the app’s placements and payouts are wrong; use single elimination
          instead.{' '}
          <GuideLink to="setup#bracket-formats">Bracket and match rules</GuideLink>.
        </p>
      ),
    },
    {
      id: 'single-elimination',
      title: 'Single elimination',
      body: (
        <p>
          One loss and a team is out of the running for the title. Semifinal losers may still
          play a <GuideLink to="glossary#third-place-match">third-place match</GuideLink>. Second
          chances use it by default.{' '}
          <GuideLink to="setup#bracket-formats">Bracket and match rules</GuideLink>.
        </p>
      ),
    },
    {
      id: 'grand-final',
      title: 'Grand final',
      body: (
        <p>
          In double elimination, the last match: the winners-bracket champion against the
          losers-bracket champion. <GuideLink to="bracket-play#grand-final-reset">Grand final reset</GuideLink>.
        </p>
      ),
    },
    {
      id: 'bracket-reset',
      title: 'Bracket reset',
      body: (
        <p>
          If the losers-bracket team wins the grand final, both teams have one loss, so one more
          match decides it. With it off, the undefeated team can lose the title on its first loss.
          Chosen when creating the night (<Ui>Bracket reset</Ui>) and switchable
          during play (<Ui>Grand Final Reset</Ui>).{' '}
          <GuideLink to="bracket-play#grand-final-reset">Grand final reset</GuideLink>.
        </p>
      ),
    },
    {
      id: 'third-place-match',
      title: 'Third-place match',
      body: (
        <p>
          In single elimination, an optional match between the two semifinal losers.{' '}
          <GuideLink to="setup#bracket-formats">Bracket and match rules</GuideLink>.
        </p>
      ),
    },
    {
      id: 'qualification-round',
      title: 'Qualification round',
      body: (
        <p>
          Frames every paid player putts before the bracket (5 by default). The totals set seeds
          and pools. <GuideLink to="league-night#qualification">Run the qualification round</GuideLink>.
        </p>
      ),
    },
    {
      id: 'access-code',
      title: 'Access code',
      body: (
        <p>
          The event’s code that scorers type at <code>/score</code>; no account needed. It’s shown
          as <Ui>Scoring code</Ui> in the event header with a QR code. Capitals don’t matter, and a
          second chance has its own. <GuideLink to="league-night#share-scoring">Give scorers the code</GuideLink>.
        </p>
      ),
    },
    {
      id: 'second-chance',
      title: 'Second chance',
      body: (
        <p>
          A separate singles bracket on the same night, usually for players knocked out of the main
          event, with its own code and fee and no qualification.{' '}
          <GuideLink to="second-chance#what-it-is">What a second chance is</GuideLink>.
        </p>
      ),
    },
    {
      id: 'lane-queue',
      title: 'Lane queue',
      body: (
        <p>
          Matches waiting for a lane, in play order. Free lanes go to them automatically. The next
          two are marked <Ui>On deck</Ui> and <Ui>In the hole</Ui>.{' '}
          <GuideLink to="bracket-play#lanes">How lanes are assigned</GuideLink>.
        </p>
      ),
    },
    {
      id: 'maintenance',
      title: 'Maintenance',
      body: (
        <p>
          A lane taken out of use. It gets no new matches until you tap <Ui>Activate</Ui>.{' '}
          <GuideLink to="bracket-play#lane-maintenance">Take a lane out for maintenance</GuideLink>.
        </p>
      ),
    },
    {
      id: 'waived',
      title: 'Waived',
      body: (
        <p>
          A payment type for a player who plays without paying. It counts as paid, and when you
          set it, it still adds a full entry fee to the <GuideLink to="glossary#pot">pot</GuideLink>.
          A substitute who replaces someone with recorded frames also shows as waived, but adds
          nothing to the pot.{' '}
          <GuideLink to="league-night#check-in">Check players in</GuideLink>.
        </p>
      ),
    },
    {
      id: 'pot',
      title: 'Pot',
      body: (
        <p>
          A full entry fee for every paid or waived entry, before admin fees: the{' '}
          <strong>Pot</strong> in the event header. A substitute doesn’t add an entry. What’s paid out is the{' '}
          <GuideLink to="glossary#payout-pool">payout pool</GuideLink>.{' '}
          <GuideLink to="create-night#fees-and-payouts">Fees and payouts</GuideLink>.
        </p>
      ),
    },
    {
      id: 'payout-pool',
      title: 'Payout pool',
      body: (
        <p>
          The money split among the places: entry fee × entries, minus admin fees, unless you set
          a <Ui>Payout pool override</Ui>. The money itself changes hands outside the app.{' '}
          <GuideLink to="bracket-play#payouts">Set payouts</GuideLink>.
        </p>
      ),
    },
    {
      id: 'ppf',
      title: 'PPF',
      body: (
        <p>
          Points per frame, bonus points included, so the most is 4.{' '}
          <GuideLink to="players#your-stats">Your stats</GuideLink>.
        </p>
      ),
    },
    {
      id: 'make-percent',
      title: 'Make %',
      body: (
        <p>
          Putts made out of putts attempted. Zone moves are based on it.{' '}
          <GuideLink to="players#your-stats">Your stats</GuideLink>.
        </p>
      ),
    },
    {
      id: 'verified-history',
      title: 'Verified history',
      body: (
        <p>
          A mark a site admin puts on a league whose scores can be trusted. Its frames then count
          toward <GuideLink to="glossary#pfa">PFA</GuideLink> in other leagues, when putted within
          1 ft of the night’s distance. <GuideLink to="setup#seeding">Qualification round or past average?</GuideLink>
        </p>
      ),
    },
  ],
};
