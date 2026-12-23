import { Callout, GuideLink, Steps, Ui } from '../guide-parts';
import type { GuidePage } from '../types';

const cell = 'border-t px-3 py-2 align-top';

export const setupPage: GuidePage = {
  slug: 'setup',
  title: 'Set up a league',
  audience: 'Organizers',
  summary:
    'Create a league, add helpers, and choose how teams form and how far people putt.',
  sections: [
    {
      id: 'roles',
      title: 'Who does what',
      body: (
        <>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <strong>Owner:</strong> whoever created the league. Runs nights, and is the only one
              in the league who can add or remove helpers and delete the league.
            </li>
            <li>
              <strong>Admin:</strong> a helper the owner adds. Creates and runs nights and manages
              handicaps.
            </li>
            <li>
              <strong>Scorer:</strong> anyone with the night’s scoring code. No account needed: they
              type the code at <code>/score</code> and can only enter scores for that night.
            </li>
            <li>
              <strong>Player:</strong> needs no account to play. Players can sign up later to{' '}
              <GuideLink to="players#claim-profile">link their profile</GuideLink>.
            </li>
            <li>
              <strong>Site admin:</strong> runs the whole site. Can rename a league, move an event’s
              date or location, manage a league’s admins, transfer ownership, delete a league and
              restore deleted nights.
            </li>
          </ul>
          <p>
            Helpers need an account before you can add them. Ask them to sign up first, with the
            email you’ll use to add them.
          </p>
        </>
      ),
    },
    {
      id: 'create-league',
      title: 'Create a league',
      body: (
        <>
          <Steps>
            <li>Sign in and open <Ui>Manage leagues</Ui>.</li>
            <li>Tap <Ui>Create League</Ui>.</li>
            <li>
              Fill in <Ui>League Name</Ui> (at least 3 characters) and <Ui>City</Ui>.
            </li>
            <li>Tap <Ui>Create League</Ui>. The app opens your new league, and you’re its owner.</li>
          </Steps>
          <p>
            Check the spelling before you save. Only a site admin can change the name or city later.
          </p>
        </>
      ),
    },
    {
      id: 'league-admins',
      title: 'Add or remove helpers',
      body: (
        <>
          <p>Only the owner (and site admins) see the <Ui>Admins</Ui> tab.</p>
          <Steps>
            <li>Open the league and tap <Ui>Admins</Ui>.</li>
            <li>Under <Ui>League Admins</Ui>, tap <Ui>Add Admin</Ui>.</li>
            <li>
              Enter the email of their account and tap <Ui>Add Admin</Ui>. “No account found with
              that email” means they haven’t signed up yet, or used another email.
            </li>
          </Steps>
          <p>
            To remove a helper, tap the trash icon next to their email. It takes effect right away,
            with no confirmation.
          </p>
          <p>
            Admins can’t add or remove other admins, can’t remove themselves and can’t delete the
            league. The owner can’t be removed. To hand the league to someone else, the owner asks a
            site admin, who uses <Ui>Transfer</Ui>.
          </p>
        </>
      ),
    },
    {
      id: 'plans',
      title: 'Plans and free nights',
      body: (
        <>
          <p>
            New nights can be limited by the league owner’s plan. If you own a league and don’t see{' '}
            <Ui>Your plan</Ui> on <Ui>Manage leagues</Ui>, nights aren’t limited right now, and you don’t
            need a plan.
          </p>
          <p>While nights are limited:</p>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <strong>One plan per owner:</strong> a paid plan or complimentary coverage belongs to
              the owner’s account and covers every league they own. Helpers don’t need a plan.
            </li>
            <li>
              <strong>2 free nights:</strong> each owner gets 2 in total, not 2 per league. Every new
              night in their leagues counts toward them, whoever creates it, even on a paid plan or
              complimentary coverage. So there may be none left when a plan ends.
            </li>
            <li>
              <strong>What doesn’t count:</strong> a second chance on the same date as its main
              event. A night you delete before opening it no longer counts.
            </li>
            <li>
              <strong>Nights you already have:</strong> you can always run, score and finish them,
              even after a plan ends.
            </li>
            <li>
              <strong>Paid plans:</strong> these renew until you cancel. You can cancel any time and
              keep the time you’ve paid for. Partial periods aren’t refunded automatically.
            </li>
            <li>
              <strong>Transferred or deleted leagues:</strong> a transferred league uses its new
              owner’s plan from then on. Deleting or transferring a league doesn’t cancel your
              subscription.
            </li>
          </ul>
          <p>
            <Ui>Your plan</Ui> shows what you have now, with the latest covered date and the free nights
            left when those apply. If you can’t create a night, see{' '}
            <GuideLink to="create-night#night-limit">When you can’t add a night</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'choose-format',
      title: 'Two choices: how teams form and how far people putt',
      body: (
        <>
          <p>You make two separate choices each night. Neither one forces the other.</p>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <strong>Teams:</strong> a random draw with one player from Pool A and one from Pool B,
              a random draw without pools, teams you pick, or singles. See{' '}
              <GuideLink to="setup#team-formats">team forming</GuideLink>.
            </li>
            <li>
              <strong>Distance:</strong> one distance for everyone, or each player putts from their
              handicap zone. Zones are a league setting. Once they’re on, each night can still choose{' '}
              <Ui>One distance for everyone</Ui> instead of <Ui>From handicap zones</Ui>.
            </li>
          </ul>
          <div className="overflow-x-auto rounded-xl border">
            <table className="w-full text-left text-sm">
              <thead className="bg-muted/50">
                <tr>
                  <th className="px-3 py-2">Teams</th>
                  <th className="px-3 py-2">Distance</th>
                  <th className="px-3 py-2">Fits when</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <td className={cell}>Pools</td>
                  <td className={cell}>One</td>
                  <td className={cell}>Mixed skill levels and one line to set up. Pools spread the strong putters across teams.</td>
                </tr>
                <tr>
                  <td className={cell}>Pools</td>
                  <td className={cell}>Zones</td>
                  <td className={cell}>A wide skill range. Pools balance the teams and zones balance each putt.</td>
                </tr>
                <tr>
                  <td className={cell}>No pools</td>
                  <td className={cell}>One</td>
                  <td className={cell}>A casual night, a small or evenly matched group, or singles.</td>
                </tr>
                <tr>
                  <td className={cell}>No pools</td>
                  <td className={cell}>Zones</td>
                  <td className={cell}>Zones do the balancing, so a random draw stays fair.</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p>
            Creating a night with <Ui>Same as last event</Ui> copies the last finished night’s
            choices, including zones or one distance. If you turned handicaps on after that night,
            the copy still says one distance: tap the distance and choose{' '}
            <Ui>From handicap zones</Ui>.
          </p>
          <Callout kind="tip">
            <p>
              We’ve found zones give a more rounded night, with less resentment between partners,
              but placing everyone in a zone takes more work. With one distance, 27 or 28 ft works
              well. The app starts at 15 ft, so change it when you create the night. It’s up to your
              league.
            </p>
          </Callout>
          <p>
            Handicaps only apply to nights created after you turn them on. See{' '}
            <GuideLink to="handicaps">Distance handicaps</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'team-formats',
      title: 'Team sizes and team forming',
      body: (
        <>
          <p>
            Under <Ui>How do players enter the bracket?</Ui> pick <Ui>Singles</Ui>,{' '}
            <Ui>Doubles</Ui>, <Ui>Triples</Ui> or <Ui>Teams of 4</Ui>. Then, under{' '}
            <Ui>How are teams formed?</Ui>:
          </p>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <Ui>Random draw, one from Pool A and Pool B</Ui> (doubles only): every team gets one
              stronger and one newer or weaker putter. See{' '}
              <GuideLink to="setup#pools">how the pools fill</GuideLink>.
            </li>
            <li><Ui>Random draw, no pools</Ui>: anyone can end up with anyone.</li>
            <li>
              <Ui>Organizer picks teams</Ui>: you build every team when you start the bracket. See{' '}
              <GuideLink to="start-bracket#build-teams-by-hand">Build teams by hand</GuideLink>.
            </li>
            <li>
              Choosing <Ui>Singles</Ui> skips this question: every player enters alone, seeded by
              score.
            </li>
          </ul>
          <p>
            Teams are seeded by their players’ scores added together. The player count must divide
            evenly into teams before the bracket can start.
          </p>
          <Callout kind="tip">
            <p>Doubles is the only format we’ve run so far. The others work, but are less tested on a real night.</p>
          </Callout>
        </>
      ),
    },
    {
      id: 'seeding',
      title: 'Qualification round or past average?',
      body: (
        <>
          <p>
            The app needs a score for each player to seed teams and fill pools. Pick under{' '}
            <Ui>Seed with a qualification round?</Ui>
          </p>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <strong>Yes:</strong> everyone putts a short round before the bracket (
              <Ui>Qualification frames</Ui>, 5 by default). Their total sets the seeds. Only paid
              players can qualify.
            </li>
            <li>
              <strong>No:</strong> the app uses each player’s past average (PFA): putts made per
              frame over the last 18 months in this league. It also counts frames at about the same
              distance from leagues a site admin has marked <Ui>Verified history</Ui>.
            </li>
          </ul>
          <p>
            A player with no frames in that window shows as “X” in the team preview and counts as
            0. See <GuideLink to="glossary#pfa">PFA</GuideLink>.
          </p>
          <Callout kind="tip">
            <p>
              Once our players had scores on record, we dropped the qualification round. It stopped
              people putting badly on purpose to land an easier seed, and the bracket starts about
              15 minutes sooner. Up to your league.
            </p>
          </Callout>
        </>
      ),
    },
    {
      id: 'pools',
      title: 'How Pool A and Pool B are filled',
      body: (
        <>
          <p>
            Pools only apply to <Ui>Random draw, one from Pool A and Pool B</Ui>. The app fills them
            when you start the bracket:
          </p>
          <Steps>
            <li>Each pool holds half the field. With an odd count, Pool A gets the extra player.</li>
            <li>
              Players with no score (usually newcomers) go to their <Ui>Default Pool</Ui>. If more
              of them want a pool than it holds, the rest go to the other pool.
            </li>
            <li>Players with a score fill the spots left, highest scores to Pool A.</li>
          </Steps>
          <p>
            You choose a new player’s Default Pool when you add them with{' '}
            <Ui>Add New Player</Ui> at check-in. The choice appears only for a Pool A/B draw without
            handicaps, and starts on Pool B each time you open the form.
            A player who never had one set counts as Pool B.
          </p>
          <p>
            <strong>Example:</strong> 12 players, 8 of them newcomers who all default to Pool B.
            Pool B holds 6, so 2 newcomers overflow into Pool A. All 4 scored players go to Pool A
            too, however low their scores: A is 4 scored players and 2 newcomers.
          </p>
          <p>
            You don’t pick which newcomers overflow, and it isn’t by skill: it follows the order
            the app reads the roster in, which isn’t guaranteed. If a pairing matters,
            change it in <GuideLink to="start-bracket#build-teams-by-hand">Build teams by hand</GuideLink>.
          </p>
          <p>
            With a qualification round, everyone has a score, so the pools are the top and bottom
            half by qualification total. The Default Pool only breaks ties: at equal scores, a
            player who defaults to Pool A goes ahead of one who defaults to Pool B.
          </p>
          <p>
            These rules apply to a fresh draw. If you{' '}
            <GuideLink to="late-changes#reopen-registration">reopen registration</GuideLink> and keep
            teams, kept players stay in their pools, and players who still need a team are split by
            score, the higher half to Pool A, without using Default Pool.
          </p>
        </>
      ),
    },
    {
      id: 'bracket-formats',
      title: 'Bracket and match rules',
      body: (
        <>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <Ui>Double elimination</Ui> (the default): a team is out after two losses. With{' '}
              <Ui>Bracket reset</Ui> on, if the losers-bracket team wins the final, one more match
              decides it.
            </li>
            <li>
              <Ui>Single elimination</Ui>: one loss and a team is out. Turn on{' '}
              <Ui>Third-place match</Ui> to have the semifinal losers play for 3rd.
            </li>
            <li>
              <Ui>Frames per match</Ui>: 5 by default. Each player putts 3 times a frame.
            </li>
            <li>A tie after the last frame goes to overtime frames until one team leads.</li>
            <li>Making all 3 putts in a frame scores 4 points (the bonus point).</li>
          </ul>
          <Callout kind="gap">
            <p>The bonus point is always on. There’s no setting to turn it off.</p>
          </Callout>
          <p>
            Double elimination with only 2 teams plays a single match, with no grand final: the
            winner takes 1st.
          </p>
        </>
      ),
    },
    {
      id: 'delete-and-restore',
      title: 'Deleting a night or league',
      body: (
        <>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <strong>A night:</strong> on the league’s <Ui>Events</Ui> tab, tap the trash icon
              next to it and confirm. Any admin can.
            </li>
            <li>
              <strong>A league:</strong> on <Ui>Manage leagues</Ui>, tap the trash icon on its card.
              Only the owner sees it; a site admin can also delete a league. Every night in the
              league is deleted with it.
            </li>
            <li>
              Deleting a main event also deletes its second chance if that hasn’t opened yet. Once
              the second chance has opened, delete it first. Deleting a second chance gives its
              borrowed lanes back.
            </li>
          </ul>
          <Callout kind="warning">
            <p>
              A deleted night disappears with its scores, results and stats. Only a site admin can
              restore it, and only in an emergency. Lanes it had lent to a second chance don’t come
              back.
            </p>
          </Callout>
        </>
      ),
    },
  ],
};
