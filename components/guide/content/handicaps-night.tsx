import { Callout, GuideLink, Steps, Ui } from '../guide-parts';
import type { GuidePage } from '../types';

export const handicapsNightPage: GuidePage = {
  slug: 'handicaps-night',
  title: 'Handicaps on the night',
  audience: 'Organizers',
  summary:
    'Change distances, confirm starting zones, fix zones during an event, and what completing it does.',
  sections: [
    {
      id: 'distances-tonight',
      title: 'Change distances for one night',
      body: (
        <>
          <p>
            A night starts from the league’s zone ladder. If the room doesn’t fit it, change the
            distances for this event only.
          </p>
          <Steps>
            <li>
              On the event page, tap the distances under <Ui>Distances tonight</Ui> in the header.
              The <Ui>Tonight</Ui> chip above the Players list opens the same thing.
            </li>
            <li>
              In <Ui>Zone distances tonight</Ui>, type the new distances. If the night has a
              qualification round, <Ui>Qualifying, everyone</Ui> is where everyone qualifies from.
            </li>
            <li>Tap <Ui>Save distances</Ui>.</li>
          </Steps>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              Every zone needs a distance, increasing and at least 3 ft apart. A distance more
              than 2 ft from the league ladder gets a warning, but you can still save.
            </li>
            <li>
              Zone distances apply in the bracket, to everyone except players with a{' '}
              <GuideLink to="handicaps-night#zone-on-the-night">custom distance</GuideLink>. The
              qualifying distance applies to everyone.
            </li>
            <li>Players keep their zone and their record, so a shorter room doesn’t reset anyone.</li>
          </ul>
          <Callout kind="warning">
            <p>
              The qualifying distance is fixed after the first qualifying frame. Zone distances are
              fixed when the bracket starts. Measure the lines before anyone putts.
            </p>
          </Callout>
          <p>
            Does a zone night with a qualification round have no <Ui>Qualifying, everyone</Ui> row?
            It was created before this option and finishes the old way: players qualify from their own
            zone, those putts can count toward zone moves, and the first qualifying frame fixes the
            zone distances. A custom distance is fixed
            at that player’s first frame.
          </p>
        </>
      ),
    },
    {
      id: 'starting-zones',
      title: 'Confirm starting zones for new players',
      body: (
        <>
          <p>
            On a zone night with a qualifying distance, a <Ui>Starting zones</Ui> card appears above
            the Players list before the bracket starts. It lists paid players who haven’t played a
            zone night in this league and whose zone you haven’t already set. Nights where everyone
            putted from one distance don’t count.
          </p>
          <p>
            Once a player finishes qualifying, the app starts from the zone nearest the qualifying
            distance. Above the league’s <Ui>Move up above (%)</Ui> line, it suggests one zone
            farther; below <Ui>Flag below (%)</Ui>, one zone closer. It never moves more than one
            zone, never goes past the closest or farthest zone, and counts putts made (not bonus
            points). At the default 75% and 50% settings over 15 putts: 12 or more suggests one zone
            farther, 8 to 11 suggests the zone nearest the qualifying distance, and 7 or fewer
            suggests one zone closer.
          </p>
          <p>
            <Ui>A suggestion from a few putts. You decide.</Ui> A short round can easily mislead, so
            a suggestion changes nothing until you confirm it.
          </p>
          <Steps>
            <li>
              Wait for a player to finish qualifying. Players still putting show{' '}
              <Ui>Still qualifying</Ui> and can’t be confirmed yet.
            </li>
            <li>
              Check their score, such as <Ui dynamic>11 of 15 from 27 ft</Ui>. The picker starts on
              the suggested zone; tap another zone if you’d rather place them there.
            </li>
            <li>
              Tap <Ui>Confirm</Ui> on that row, or tap <Ui>Confirm all</Ui> to confirm every
              finished, unconfirmed player with the zone currently picked.
            </li>
          </Steps>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              A confirmed zone becomes the player’s zone in the league, for tonight’s bracket and
              future nights.
            </li>
            <li>
              A confirmed row shows <Ui>Confirmed</Ui>. You can pick another zone and tap{' '}
              <Ui>Confirm</Ui> again until the bracket starts.
            </li>
            <li>
              If you don’t confirm someone, they play from the zone shown in the Players list. The{' '}
              <GuideLink to="start-bracket#roster-check">roster check</GuideLink> warns about them
              but doesn’t block the start.
            </li>
            <li>
              If you{' '}
              <GuideLink to="troubleshooting#wrong-qualification-score">correct a confirmed player’s score</GuideLink>,
              their confirmed zone stays and the card shows <Ui>Score changed</Ui> with the new
              suggestion. To use it, tap <Ui>Confirm</Ui> on their row. <Ui>Confirm all</Ui> skips
              them.
            </li>
            <li>
              If you remove a confirmed player and add them back, they keep the zone they were
              confirmed in and get no new suggestion. Change it from their zone badge in the Players list.
            </li>
          </ul>
        </>
      ),
    },
    {
      id: 'zone-on-the-night',
      title: "Fix someone's zone on the night",
      body: (
        <>
          <p>
            Tap the player’s zone badge to open their handicap controls. It’s in the Players list
            before the bracket, on the <Ui>Teams</Ui> tab during the bracket, and in the results
            afterwards.
          </p>
          <p className="font-semibold">To move them to another zone:</p>
          <Steps>
            <li>Under Zone, tap the zone they should be in.</li>
            <li>Write why. The note is required and kept in their zone history.</li>
            <li>Tap <Ui dynamic>Move to Zone 2</Ui>.</li>
          </Steps>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              This changes their zone in the league, not just tonight. Before you complete the
              event, they putt from the new zone from their next frame. In qualification, they
              still putt from the shared distance. Frames already scored don’t change.
            </li>
            <li>After the event is completed, the move applies from their next event.</li>
            <li>A move clears any custom distance they had.</li>
          </ul>
          <p className="font-semibold">To change only tonight’s distance:</p>
          <Steps>
            <li>
              Under <Ui>Custom distance tonight</Ui>, type the distance and tap <Ui>Set</Ui>.
            </li>
            <li>
              In the Players list, the badge shows <Ui>Set by hand</Ui>. To undo it, tap{' '}
              <Ui dynamic>Reset to 27</Ui>.
            </li>
          </Steps>
          <p>
            Use it for one player who can’t use their zone’s line, such as a station off the
            ladder. They keep their zone, and their bracket putts still count toward it. You can set
            it until the bracket starts. It doesn’t change where they qualify.
          </p>
          <Callout kind="tip">
            <p>
              If a player putted from the wrong line, move them right away so the rest of their
              frames are right. If the frames already scored shouldn’t count, also turn on{' '}
              <GuideLink to="handicaps-night#dont-count">Don’t count this night</GuideLink>.
            </p>
          </Callout>
        </>
      ),
    },
    {
      id: 'dont-count',
      title: 'Leave a night out',
      body: (
        <>
          <p>
            Some nights shouldn’t decide a player’s zone: an injury, a borrowed disc, putting from
            the wrong line.
          </p>
          <Steps>
            <li>Tap the player’s zone badge.</li>
            <li>Turn on <Ui>Don&apos;t count this night</Ui>.</li>
            <li>
              Optionally write a note for organizers and tap <Ui>Save note</Ui>.
            </li>
          </Steps>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              In the Players list, the badge shows <Ui>Not counted</Ui>. That player isn’t judged when you complete the
              event, and the night stays out of their later zone decisions.
            </li>
            <li>The night still shows in their career stats.</li>
            <li>
              Turn it on before you complete the event. Turned on afterwards, it can’t undo a move
              that already happened.
            </li>
          </ul>
        </>
      ),
    },
    {
      id: 'after-an-event',
      title: 'What completing does to zones',
      body: (
        <>
          <p>
            When you tap <Ui>Complete Event</Ui> (see{' '}
            <GuideLink to="bracket-play#complete-event">Finish the night</GuideLink>), the app
            judges every player who putted from zones:
          </p>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              It uses their putts since they entered their current zone, tonight included, up to
              the league’s <Ui>Most recent putts</Ui>. Putts from a shared qualifying distance don’t
              count toward zones.
            </li>
            <li>Players short of the league minimums stay where they are.</li>
            <li>
              Above the <Ui>Move up above (%)</Ui> line, they move one zone back. Players already in
              the farthest zone stay there.
            </li>
            <li>
              Below the <Ui>Flag below (%)</Ui> line, they’re flagged for review, or moved one zone
              closer if the league moves players automatically. Players in Zone 1 stay there.
            </li>
          </ul>
          <p>
            Moves apply from the next event. The settings are on the league’s{' '}
            <GuideLink to="handicaps#handicap-settings">Handicaps tab</GuideLink>.
          </p>
          <p>
            Then the event’s Results show a <Ui>Handicap results</Ui> card, for admins only:
          </p>
          <ul className="list-disc space-y-2 pl-6">
            <li><Ui>Moved up</Ui> and <Ui>Moved closer</Ui>, with each player’s make %.</li>
            <li>
              <Ui>Flagged for review</Ui>, with a link back to the league. Open its{' '}
              <Ui>Handicaps</Ui> tab to{' '}
              <GuideLink to="handicaps#review-queue">review them</GuideLink>.
            </li>
            <li>
              <Ui>Not evaluated</Ui>: players marked “don’t count”, and players whose zone was
              changed on the league’s Handicaps tab while the event ran.
            </li>
          </ul>
          <p>
            A night run with <Ui>One distance for everyone</Ui> moves nobody and has no card. An
            event created with zones is judged even if the league has turned handicaps off since.
          </p>
          <Callout kind="gap">
            <p>
              Completing can’t be undone, and neither can its zone moves. If someone moved who
              shouldn’t have, put them back with <Ui>Change zone</Ui> on the league’s Handicaps
              tab and write why in the note.
            </p>
          </Callout>
        </>
      ),
    },
  ],
};
