import { Callout, GuideLink, Steps, Ui } from '../guide-parts';
import type { GuidePage } from '../types';

export const handicapsPage: GuidePage = {
  slug: 'handicaps',
  title: 'Distance handicaps',
  audience: 'Organizers',
  summary:
    'How zones work, and the league settings that place and move players between nights.',
  sections: [
    {
      id: 'how-zones-work',
      title: 'How zones work',
      body: (
        <>
          <p>
            With handicaps, each player putts from their zone’s distance in the bracket. Stronger
            putters stand farther back. Scoring doesn’t change: same frames, same points, same bonus point. The
            distance is the handicap.
          </p>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              Zones are numbered from the basket out: Zone 1 is closest. Scorers see each
              player’s zone and distance when they score a match.
            </li>
            <li>
              A player’s record belongs to their zone, not to a distance. Their make % counts
              only the putts since they entered their current zone. Moving zones starts a fresh
              count.
            </li>
            <li>
              In a qualification round, everyone putts from{' '}
              <GuideLink to="setup#seeding">one shared distance</GuideLink>, whatever their zone.
              Those putts don’t count toward zone moves.
            </li>
            <li>
              Nothing moves during a live event unless you move someone by hand. Zones change when
              you complete an event, or when an organizer changes them.
            </li>
          </ul>
          <Callout kind="tip">
            <p>
              We’ve found zones make for a more even night, with less partner resentment in a
              random draw. They take more work: someone has to place new players and keep an eye
              on the flags. Whether that’s worth it is up to your league.
            </p>
          </Callout>
        </>
      ),
    },
    {
      id: 'turn-on-handicaps',
      title: 'Turn on handicaps',
      body: (
        <>
          <Steps>
            <li>Open your league and tap the <Ui>Handicaps</Ui> tab (admins only).</li>
            <li>Turn on <Ui>Use handicaps for new events</Ui>.</li>
            <li>
              Check the zones and settings below, then tap <Ui>Save settings</Ui>.
            </li>
          </Steps>
          <p>
            It only affects events created after you save. Events already created keep the
            setting they started with, even if you turn handicaps off later.
          </p>
          <p>
            After the first save, the tab also shows your league’s players with their zones. If
            any other league has scores from nights without handicaps, it also shows{' '}
            <Ui>Set starting zones from past putting</Ui>.
          </p>
          <p>
            Each new night still offers a choice: <Ui>From handicap zones</Ui> or{' '}
            <Ui>One distance for everyone</Ui>. With one distance, nobody changes zone from that
            night. Its results still count in player stats. See{' '}
            <GuideLink to="setup#choose-format">Two choices</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'zone-ladder',
      title: 'Set the zone ladder',
      body: (
        <>
          <p>
            The ladder is the default distance for each zone. Every new event starts from it. You
            can adjust distances for one night on the event page (see{' '}
            <GuideLink to="handicaps-night#distances-tonight">Change distances for one night</GuideLink>).
          </p>
          <Steps>
            <li>Under Zones, type each distance in feet. The default is 21, 27 and 33 ft.</li>
            <li>
              <Ui>Add zone</Ui> adds one 6 ft past the last. <Ui>Remove last zone</Ui> drops the
              farthest.
            </li>
            <li>Tap <Ui>Save settings</Ui>.</li>
          </Steps>
          <ul className="list-disc space-y-2 pl-6">
            <li>You need 2 to 9 zones.</li>
            <li>
              Distances must increase, at least 3 ft apart. Otherwise the form shows an error,
              such as <Ui dynamic>Zone ladder: adjacent zones must be at least 3 ft apart</Ui>,
              and you can’t save.
            </li>
            <li>
              You can’t remove a zone that players or events use. The app says which zone is in
              use.
            </li>
            <li>
              Changing a distance doesn’t reset anyone’s record. Players keep their zone and it
              measures the new distance from the next event.
            </li>
          </ul>
          <Callout kind="tip">
            <p>
              Tape a line for each zone at every lane, so scorers can check who stands where.
              Zones 1 to 4 each have their own color in the app; matching tape or cones helps.
            </p>
          </Callout>
        </>
      ),
    },
    {
      id: 'handicap-settings',
      title: 'What each setting does',
      body: (
        <>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <Ui>Move players closer automatically</Ui> (default off). Off: players below the
              flag line are flagged for you to review. On: they move one zone closer when you
              complete the event.
            </li>
            <li>
              <Ui>Move up above (%)</Ui> (default 75). A player above this make % moves one zone
              back. This is always automatic. Players in the farthest zone stay there.
            </li>
            <li>
              <Ui>Flag below (%)</Ui> (default 50). A player below this is flagged, or moved
              closer if the switch above is on. Players in Zone 1 stay there. It must
              be lower than the move-up number.
            </li>
            <li>
              <Ui>Minimum putts (0 = off)</Ui> (default 50) and{' '}
              <Ui>…or minimum matches (0 = off)</Ui> (default 3). A player isn’t judged until
              they reach either one in their current zone. At least one must be above 0.
            </li>
            <li>
              <Ui>Starting zone</Ui> (default 2). Where new players start.
            </li>
            <li>
              <Ui>Most recent putts</Ui> (default 150). Only the newest putts count, taken as
              whole nights. Leave it empty to count every putt since they entered the zone.
            </li>
          </ul>
          <Callout kind="warning">
            <p>
              If you turn on <Ui>Move players closer automatically</Ui>, tell your players before
              the next night. Being moved closer without warning feels like a demotion.
            </p>
          </Callout>
        </>
      ),
    },
    {
      id: 'starting-zones',
      title: 'Set starting zones from past putting',
      body: (
        <>
          <p>
            New players start in the <Ui>Starting zone</Ui>. If they putted in another league
            without handicaps, such as last season, you can place them from that history instead. For
            players you haven’t placed, you can{' '}
            <GuideLink to="handicaps-night#starting-zones">confirm a suggested starting zone</GuideLink>{' '}
            after they qualify on a zone night.
          </p>
          <Steps>
            <li>
              On the <Ui>Handicaps</Ui> tab, open <Ui>Set starting zones from past putting</Ui>.
            </li>
            <li>
              Check <Ui>Based on:</Ui>. If there’s more than one past league, pick the one to use.
            </li>
            <li>
              Drag the cut lines between zones on the chart. Scores are average points per
              5-frame match. The tiles show how many players land in each zone.
            </li>
            <li>
              <Ui>Points gained or lost per zone</Ui> is a guess at how much a zone changes a
              score. It shapes the suggested cuts only until you drag one; after that, your cuts
              win. <Ui>Reset cuts</Ui> goes back to the suggested cuts.
            </li>
            <li>
              Tap <Ui dynamic>Review 12 players</Ui> to see everyone. Pick a zone next to a name to
              override the cuts for that player. <Ui>Changed only</Ui> narrows the list.
            </li>
            <li>Tap <Ui dynamic>Apply 8 starting zones</Ui>.</li>
          </Steps>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              Players marked <Ui>Too few putts</Ui> stay in the <Ui>Starting zone</Ui> unless you
              override them.
            </li>
            <li>
              Anyone who already has a frame in this league — including qualifying frames — or has
              been moved is skipped. Use <Ui>Change zone</Ui> for them.
            </li>
            <li>
              Apply starting zones before each player’s first frame in this league and before
              their bracket starts. Until then you can run it again. Cut lines aren’t saved and
              don’t change your league settings.
            </li>
          </ul>
        </>
      ),
    },
    {
      id: 'change-zone',
      title: 'Move a player between nights',
      body: (
        <>
          <Steps>
            <li>
              On the <Ui>Handicaps</Ui> tab, find the player in the Players list and tap{' '}
              <Ui>Change zone</Ui>.
            </li>
            <li>Pick the zone.</li>
            <li>
              Write why in <Ui>Note (required)</Ui>. Only organizers see the note. The player’s
              history shows that an organizer moved them.
            </li>
            <li>Tap <Ui>Change zone</Ui>.</li>
          </Steps>
          <p>
            It applies from the next event they play. Their make % starts fresh in the new zone.
            To move someone during tonight’s event, use the event page instead (see{' '}
            <GuideLink to="handicaps-night#zone-on-the-night">Fix someone’s zone on the night</GuideLink>).
          </p>
        </>
      ),
    },
    {
      id: 'review-queue',
      title: 'Players flagged for review',
      body: (
        <>
          <p>
            When <Ui>Move players closer automatically</Ui> is off, completing an event flags
            players who have enough putts and are below the <Ui>Flag below (%)</Ui> line. Zone 1
            players can’t go closer, so they’re never flagged. They
            appear in a box at the top of the <Ui>Handicaps</Ui> tab, such as{' '}
            <Ui dynamic>2 players below 50% at their zone</Ui>.
          </p>
          <p>For each player, choose one:</p>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <Ui dynamic>Move to Zone 1</Ui> moves them one zone closer from their next event.
            </li>
            <li>
              <Ui>Dismiss</Ui> keeps them where they are. Write a note for the other organizers,
              then tap <Ui>Dismiss suggestion</Ui>. Players never see it.
            </li>
          </ul>
          <p>
            A dismissed player who stays low is flagged again after their next event. The box
            shows how many times they’ve been flagged before.
          </p>
          <Callout kind="tip">
            <p>
              A bad night or an injury can drag someone below the line. Dismissing with a short
              note (“back problem, review in two weeks”) is often kinder than moving them.
            </p>
          </Callout>
        </>
      ),
    },
  ],
};
