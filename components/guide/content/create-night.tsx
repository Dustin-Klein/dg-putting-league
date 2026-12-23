import { Callout, GuideLink, Steps, Ui } from '../guide-parts';
import type { GuidePage } from '../types';

export const createNightPage: GuidePage = {
  slug: 'create-night',
  title: 'Create a night and set up the venue',
  audience: 'Organizers',
  summary:
    "Create an event, bring last week's players, set fees and payouts, and set up the room.",
  sections: [
    {
      id: 'create-event',
      title: 'Create a night',
      body: (
        <>
          <Steps>
            <li>
              Open the league and tap <Ui>Create Event</Ui>. In a league with no nights yet, the
              button is in the empty <Ui>Events</Ui> tab.
            </li>
            <li>
              If the league has a finished night, you first see <Ui>Which night?</Ui> Pick{' '}
              <Ui>Next one</Ui>, <Ui>The week after</Ui> or <Ui>Other date</Ui>, and check the{' '}
              <Ui>Location</Ui>.
            </li>
            <li>
              Under <Ui>Start from</Ui>, choose one:
              <ul className="mt-2 list-disc space-y-2 pl-6">
                <li>
                  <Ui>Same as last event</Ui> copies the last finished night’s settings. Tap{' '}
                  <Ui>Review</Ui> to see them as a sentence, and tap anything underlined to change
                  it.
                </li>
                <li>
                  <Ui>Set up from scratch</Ui> walks through the steps below. A league’s first
                  night always starts here.
                </li>
              </ul>
            </li>
            <li>
              The steps are <Ui>Night</Ui> (date, location, <Ui>Lanes</Ui>), <Ui>Format</Ui> (team
              size, <GuideLink to="setup#team-formats">team forming</GuideLink>,{' '}
              <GuideLink to="setup#seeding">qualification</GuideLink>), <Ui>Scoring</Ui> (
              <Ui>Frames per match</Ui>, <Ui>How far do players putt?</Ui>,{' '}
              <Ui>Bracket format</Ui>), <Ui>Money</Ui> and <Ui>Review</Ui>.
            </li>
            <li>
              On the last screen, check the <Ui>Scoring code</Ui>. Scorers type it at{' '}
              <code>/score</code>. Tap <Ui>New code</Ui> for another, or type your own (at least 6
              characters, not used by any other night).
            </li>
            <li>
              Tap <Ui>Create event</Ui>. The night opens in Registration. Next,{' '}
              <GuideLink to="league-night#open-event">open registration</GuideLink> when players
              arrive.
            </li>
          </Steps>
          <p>
            Set <Ui>Lanes</Ui> to the number of matches you can run at once. You can add or remove
            lanes once the bracket is running, not before.
          </p>
        </>
      ),
    },
    {
      id: 'night-limit',
      title: 'When you can’t add a night',
      body: (
        <>
          <p>
            This only happens while new nights are limited by the league owner’s plan. See{' '}
            <GuideLink to="setup#plans">Plans and free nights</GuideLink>.
          </p>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <strong>The date is too late:</strong> the message shows the latest date you can use.
              Choose that date or an earlier one.
            </li>
            <li>
              <strong>You own the league and have no free nights left:</strong> open{' '}
              <Ui>Your plan</Ui> on <Ui>Manage leagues</Ui> to see how to get more nights.
            </li>
            <li>
              <strong>You’re an admin but not the owner:</strong> ask the owner to update their plan.
              You can’t do it for them, and a plan of your own won’t cover their league.
            </li>
            <li>
              <strong>The league has no owner:</strong> ask a site admin to assign one.
            </li>
          </ul>
          <p>
            Nights already created still work as usual, and you can still add a second chance on the
            same date as its main event.
          </p>
        </>
      ),
    },
    {
      id: 'copy-players',
      title: "Bring last week's players",
      body: (
        <>
          <p>Two ways, both while creating the night:</p>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              With <Ui>Same as last event</Ui>, leave <Ui dynamic>Also add its 24 players</Ui>{' '}
              ticked. It’s on by default; untick it or tap <Ui>Remove</Ui> on the review to skip.
            </li>
            <li>
              With <Ui>Set up from scratch</Ui>, pick a finished night under{' '}
              <Ui>Start with players from</Ui> on the <Ui>Review</Ui> step. <Ui>Nobody yet</Ui>{' '}
              copies no one.
            </li>
          </ul>
          <p>
            Everyone on that night’s player list comes in unpaid. Mark payments as people pay, and
            remove anyone who doesn’t show up. Both need the night to be open.
          </p>
          <p>
            The copy includes that night’s substitutes, and anyone swapped out after they had
            putted.
          </p>
          <p>
            This is the only way to have players on a night before <Ui>Open Event</Ui>. The one
            exception is a second chance, which takes knocked-out players straight away. See{' '}
            <GuideLink to="second-chance#add-second-chance-players">Second chance</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'fixed-after-creation',
      title: "What you can't change later",
      body: (
        <>
          <Callout kind="gap">
            <p>
              Once a night is created, admins can’t change its date, location, team size, team
              forming (except switching a random draw to hand-built teams, below), qualification
              round, frames per match, bracket format, putting distance, fees or scoring code.
            </p>
          </Callout>
          <p>If you got one wrong:</p>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <strong>Random draw, but you want to pick teams:</strong> no need to recreate the
              night. Switch at the team preview. See{' '}
              <GuideLink to="start-bracket#build-teams-by-hand">Build teams by hand</GuideLink>.
            </li>
            <li>
              <strong>Before you open registration:</strong> delete the night and create it again.
              Nothing is lost if no one has been checked in. If you shared the scoring code, share
              the new one.
            </li>
            <li>
              <strong>Wrong date or location:</strong> a site admin can change these until the
              bracket starts.
            </li>
            <li>
              <strong>Wrong fees:</strong> during the bracket, set the payout pool by hand. See{' '}
              <GuideLink to="bracket-play#payouts">Set payouts</GuideLink>.
            </li>
          </ul>
          <p>These can change on the night:</p>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              Lanes, during the bracket: <GuideLink to="bracket-play#manage-lanes">Add, remove or assign lanes</GuideLink>.
            </li>
            <li>
              Payout split, during the bracket: <GuideLink to="bracket-play#payouts">Set payouts</GuideLink>.
            </li>
            <li>
              Bracket reset, until the night is complete:{' '}
              <GuideLink to="bracket-play#grand-final-reset">Grand final reset</GuideLink>.
            </li>
            <li>
              Zone distances, until the bracket starts or the first frame is scored, whichever
              comes first:{' '}
              <GuideLink to="handicaps-night#distances-tonight">Change distances for one night</GuideLink>.
            </li>
          </ul>
        </>
      ),
    },
    {
      id: 'fees-and-payouts',
      title: 'Fees and payouts',
      body: (
        <>
          <p>
            On the <Ui>Money</Ui> step, set <Ui>Entry fee per player</Ui>. Leave it empty for a free
            night: there’s then no pot and no payouts. Turn on <Ui>Admin fees</Ui> to keep money
            out of the payouts, either <Ui>Per player</Ui>, <Ui>Per event</Ui>, or both.
          </p>
          <p>
            The app doesn’t take payments. You collect cash or electronic payments yourself and
            mark each player in the app. A player marked Waived counts as a full entry in the pot.
          </p>
          <p>The payout pool is:</p>
          <p className="rounded-xl bg-muted px-4 py-3 font-medium">
            entries × entry fee − per-player admin fee × entries − per-event admin fee
          </p>
          <p>The app splits it by the number of teams:</p>
          <ul className="list-disc space-y-1 pl-6">
            <li>Up to 4 teams: 100% to 1st.</li>
            <li>5 to 8 teams: 70 / 30.</li>
            <li>9 to 16 teams: 50 / 30 / 20.</li>
            <li>17 teams or more: 40 / 25 / 20 / 15.</li>
          </ul>
          <p>
            Every place but 1st is rounded to the nearest multiple of the entry fee, and 1st gets
            what’s left, so the total always matches the pool.
          </p>
          <p>
            <strong>Example:</strong> 24 players at $10 with a $3 per-player admin fee. $240 − $72
            = $168. That’s 12 teams, so 50 / 30 / 20: 2nd gets $50, 3rd gets $30 and 1st gets $88.
          </p>
          <p>
            Before the bracket, the <strong>Pot</strong> in the event header shows a full entry fee
            for every paid or waived entry so far, before admin fees. During the bracket you can change the split or the pool. See{' '}
            <GuideLink to="bracket-play#payouts">Set payouts</GuideLink>.
          </p>
          <Callout kind="tip">
            <p>
              We’ve found a $10 entry works, with about $3 a player kept for the venue, the app and
              the organizer, so about $7 a player goes to payouts. Players paying by PayPal send
              $11 to cover the fees. Keep the entry fee at $10 in the app and mark them Electronic.
              The amounts are your league’s choice.
            </p>
          </Callout>
        </>
      ),
    },
    {
      id: 'venue',
      title: 'Set up the venue',
      body: (
        <>
          <Callout kind="tip">
            <p>This is what has worked for us. Adapt it to your room.</p>
          </Callout>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <strong>Lanes:</strong> about 4 lanes suits 30 to 50 players. Space them so someone
              fetching discs doesn’t walk through another lane.
            </li>
            <li>
              <strong>Lines:</strong> tape the putting lines and put a numbered cone at each lane,
              matching the lane numbers in the app.
            </li>
            <li>
              <strong>Distance:</strong> leave room for 25 to 33 ft. With zones, tape a line for
              each zone on your ladder.
            </li>
            <li>
              <strong>TV:</strong> show the roster at check-in and the bracket during play. See{' '}
              <GuideLink to="league-night#roster-screen">Put the roster on the TV</GuideLink> and{' '}
              <GuideLink to="bracket-play#present-on-tv">Show the bracket on the TV</GuideLink>.
            </li>
            <li>
              <strong>Scoring devices:</strong> players can score on their phones. A tablet at each
              lane flows better: set <Ui>This device scores</Ui> to that lane and its next match
              opens by itself.
            </li>
            <li>
              <strong>QR code:</strong> the QR button next to the scoring code in the event header
              opens scoring with the code filled in. Show it to scorers, or put the bracket on the
              TV from the admin full view, which shows the code too. See{' '}
              <GuideLink to="league-night#share-scoring">Give scorers the code</GuideLink>.
            </li>
          </ul>
        </>
      ),
    },
    {
      id: 'first-night-checklist',
      title: 'First-night checklist',
      body: (
        <>
          <p><strong>Before the night</strong></p>
          <ul className="list-disc space-y-1 pl-6">
            <li><GuideLink to="setup#create-league">Create the league</GuideLink> and <GuideLink to="setup#league-admins">add your helpers</GuideLink>.</li>
            <li><GuideLink to="setup#choose-format">Choose teams and distance</GuideLink>. For zones, <GuideLink to="handicaps#turn-on-handicaps">turn on handicaps</GuideLink> first.</li>
            <li><GuideLink to="create-night#create-event">Create the night</GuideLink> with the right <GuideLink to="create-night#fees-and-payouts">fees</GuideLink>.</li>
            <li>Send scorers the <GuideLink to="scoring">scoring guide</GuideLink>.</li>
          </ul>
          <p><strong>At the venue</strong></p>
          <ul className="list-disc space-y-1 pl-6">
            <li><GuideLink to="create-night#venue">Set up lanes, lines and the TV</GuideLink>.</li>
            <li><GuideLink to="league-night#open-event">Open registration</GuideLink> and <GuideLink to="league-night#check-in">check players in</GuideLink>.</li>
            <li><GuideLink to="league-night#roster-screen">Put the roster on the TV</GuideLink> and <GuideLink to="league-night#share-scoring">share the scoring code</GuideLink>.</li>
            <li><GuideLink to="start-bracket#roster-check">Close registration and start the bracket</GuideLink>.</li>
            <li><GuideLink to="bracket-play#present-on-tv">Show the bracket</GuideLink> and keep the <GuideLink to="bracket-play#lanes">lanes</GuideLink> moving.</li>
          </ul>
          <p><strong>At the end</strong></p>
          <ul className="list-disc space-y-1 pl-6">
            <li><GuideLink to="bracket-play#payouts">Check payouts</GuideLink> and <GuideLink to="bracket-play#complete-event">finish the night</GuideLink>.</li>
          </ul>
          <p>
            If something goes wrong, see <GuideLink to="troubleshooting">Something went wrong</GuideLink>.
          </p>
        </>
      ),
    },
  ],
};
