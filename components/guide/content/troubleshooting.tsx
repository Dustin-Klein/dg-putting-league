import { Callout, GuideLink, Steps, Ui } from '../guide-parts';
import type { GuidePage } from '../types';

export const troubleshootingPage: GuidePage = {
  slug: 'troubleshooting',
  title: 'Something went wrong',
  audience: 'Everyone',
  summary:
    'Find the problem, apply the quick fix, then follow the link for the full steps.',
  sections: [
    {
      id: 'wrong-score-before-submit',
      title: 'A score is wrong and not submitted yet',
      body: (
        <>
          <p>
            On the review screen, the scorer taps the wrong frame, fixes the putts and reviews
            again. Show both teams, then tap <Ui>Submit Match</Ui>.
          </p>
          <p>
            In qualification, <Ui>Review scores</Ui> works the same way: tap the frame, fix it,
            then tap <Ui>Submit scores</Ui>.
          </p>
          <p>
            Details: <GuideLink to="scoring#review-and-submit">Review and submit</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'wrong-score-after-submit',
      title: 'A submitted score is wrong',
      body: (
        <>
          <p>Only an admin can change a submitted match. If the same team still wins:</p>
          <Steps>
            <li>On <Ui>Bracket</Ui>, tap the completed match.</li>
            <li>Tap <Ui>Edit Scores</Ui>, fix the frame and save.</li>
          </Steps>
          <p>
            If the fix would change the winner, the app stops you. See{' '}
            <GuideLink to="troubleshooting#winner-flipped">The wrong team won</GuideLink>.
          </p>
          <p>
            Details: <GuideLink to="fix-results#fix-a-score">Fix a wrong score</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'winner-flipped',
      title: 'The wrong team won',
      body: (
        <>
          <Callout kind="warning">
            <p>
              Resetting a match deletes its scores and the scores of every later match its result
              fed into. Pause those matches and write their scores down first.
            </p>
          </Callout>
          <Steps>
            <li>
              Open the cog, choose <Ui>Edit Bracket</Ui>, tap the match and choose{' '}
              <Ui>Reset Match Result</Ui>. From a blocked correction, <Ui>Reset match…</Ui> gets you
              there too.
            </li>
            <li>Tick both boxes, fill in <Ui>Correction Reason</Ui> and tap <Ui>Confirm Reset</Ui>.</li>
            <li>
              The reset clears later slots that depended on the old result. Replay the match or
              enter the correct result, then replay the affected matches in order.
            </li>
          </Steps>
          <p>
            Don’t reach for <Ui>Clear Placements</Ui> here. It empties the whole bracket.
          </p>
          <p>
            Details: <GuideLink to="fix-results#reset-match">Reset a match</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'wrong-qualification-score',
      title: 'A qualification score is wrong',
      body: (
        <>
          <p>
            <strong>Ask the scorer first.</strong> A player can already show <Ui>Done</Ui> while
            their scorer is still scoring them. Until the scorer taps <Ui>Submit scores</Ui> or
            goes back to <Ui>Players</Ui>, they can tap the frame (on <Ui>Review scores</Ui> or in
            the frame numbers), fix the putts and tap <Ui>Next frame</Ui> or <Ui>Review</Ui>. The fix
            saves only then.
          </p>
          <p>
            <strong>Player not done yet?</strong> A scorer can pick them again in{' '}
            <Ui>Who&apos;s putting on your lane?</Ui>, tap the wrong frame’s number, enter the right
            putts and tap <Ui>Next frame</Ui> or <Ui>Review</Ui> to save.
          </p>
          <Callout kind="gap">
            <p>
              Once a player shows <Ui>Done</Ui> and no scorer still has them selected, nobody can
              change their qualification frames, not even an admin. If the difference doesn’t
              change pools or seeds, we suggest leaving it.
            </p>
          </Callout>
          <p>
            <strong>Last resort, before <Ui>Start Bracket Play</Ui> only.</strong>
          </p>
          <Callout kind="warning">
            <p>
              Removing a player deletes all their qualification frames. They also lose their
              place in the registration order.
            </p>
            <p>
              <strong>Check first:</strong> if their zone was changed partway through qualifying,
              stop. Every re-entered frame would count at the new zone.
            </p>
          </Callout>
          <Steps>
            <li>
              Write down every frame’s putts, their payment type, any custom distance, and whether{' '}
              <Ui>Don&apos;t count this night</Ui> is on, with its note.
            </li>
            <li>Remove them with the X on their row, then add them back with <Ui>Add Player</Ui>.</li>
            <li>Set their payment under <Ui>Paid</Ui> again.</li>
            <li>
              Set the custom distance again <em>before</em> any frame: it locks after their first
              frame.
            </li>
            <li>
              Have every scorer save their current frame (<Ui>Next frame</Ui> or <Ui>Review</Ui>),
              then reload <code>/score</code> so no phone still shows the old entry. Reloading
              throws away putts that weren’t saved. Then re-enter every frame.
            </li>
            <li>
              Turn <Ui>Don&apos;t count this night</Ui> back on if it was on, then re-type the note and
              tap <Ui>Save note</Ui>.
            </li>
          </Steps>
          <p>
            Their zone belongs to the league, so it comes back by itself. The corrected total can
            change pools and seeds, and a random draw reshuffles anyway, so check the{' '}
            <GuideLink to="start-bracket#team-preview">team preview</GuideLink> before you start.
          </p>
        </>
      ),
    },
    {
      id: 'missed-player',
      title: 'Someone missed registration',
      body: (
        <>
          <p>
            <strong>Bracket not started yet:</strong> tap <Ui>Add Player</Ui> and mark them paid.
            If you’ve already tapped <Ui>Start Bracket Play</Ui> but not confirmed, tap{' '}
            <Ui>Keep registration open</Ui> first.
          </p>
          <p>
            <strong>Bracket already started:</strong> on <Ui>Bracket</Ui>, tap{' '}
            <Ui>Missed a player?</Ui> and pick, in this order:
          </p>
          <Steps>
            <li>
              <Ui>Substitute a player</Ui>: they take the floater’s spot (or anyone willing) between
              matches.
            </li>
            <li>
              <Ui>Add a team into an open bye</Ui>: they join with the floater as a new team, if a
              bye is still open.
            </li>
            <li>
              <Ui>Reopen registration</Ui>: deletes the bracket and any scores, then you draw again.
            </li>
          </Steps>
          <Callout kind="warning">
            <p>
              Reopening registration deletes every match score so far. Check the list of matches in
              the dialog before you confirm.
            </p>
          </Callout>
          <p>
            Details: <GuideLink to="late-changes#missed-player-menu">The Missed a player? menu</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'player-leaves-early',
      title: 'A player has to leave',
      body: (
        <>
          <p>
            Between their matches, use <Ui>Substitute a player</Ui> with the reason{' '}
            <Ui>Left early</Ui> or <Ui>Injury</Ui>. The floater is the usual pick.
          </p>
          <p>
            There’s no forfeit button. If nobody can step in, see{' '}
            <GuideLink to="late-changes#leaves-early">A player has to leave</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'wrong-player-entered',
      title: 'The wrong player was entered',
      body: (
        <>
          <p>
            <strong>Bracket not started:</strong> remove them with the X on their row and add the
            right player. Any qualification frames under the wrong name are deleted, so re-enter
            them for the right player.
          </p>
          <p>
            <strong>Bracket started:</strong> use <Ui>Substitute a player</Ui> with the reason{' '}
            <Ui>Wrong player entered</Ui>. Frames already putted stay on the name they were scored
            under. The player swapped out can’t be substituted back in. If you later{' '}
            <GuideLink to="late-changes#reopen-registration">reopen registration</GuideLink>,
            their entry is marked <Ui>Substituted out</Ui> and stays out of the draw. Leave it in
            place to keep their qualification frames, payment and payout entry. Bracket frames go
            with the bracket.
          </p>
          <p>
            Details: <GuideLink to="late-changes#substitute">Substitute a player</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'lane-problem',
      title: "A lane can't be used",
      body: (
        <>
          <Steps>
            <li>Open the cog, choose <Ui>Edit Lanes</Ui> and note the match number on that lane.</li>
            <li>
              Idle lane, or a match called but not started: tap <Ui>Maintenance</Ui>. Match being
              scored: tap <Ui>After this match</Ui> to let it finish, or{' '}
              <Ui>Now (stops scoring on this lane)</Ui>.
            </li>
            <li>When it’s fixed, tap <Ui>Activate</Ui>.</li>
          </Steps>
          <p>
            Stopped it now? Then follow{' '}
            <GuideLink to="troubleshooting#displaced-match">A match lost its lane</GuideLink>.
          </p>
          <p>
            Details: <GuideLink to="bracket-play#lane-maintenance">Take a lane out for maintenance</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'displaced-match',
      title: 'A match lost its lane',
      body: (
        <>
          <p>
            A match taken off its lane mid-game doesn’t get one back on its own, even when the
            lane is activated again. <Ui>Auto-Assign</Ui> skips it too. Scorers can’t see it until
            it has a lane.
          </p>
          <Steps>
            <li>In <Ui>Edit Lanes</Ui>, find an idle lane.</li>
            <li>Type the match number in <Ui>Match #</Ui> and tap <Ui>Assign</Ui>.</li>
            <li>
              On the scorer’s phone, set <Ui>This device scores</Ui> to the new lane or{' '}
              <Ui>All lanes</Ui>. A phone still set to the old lane won’t show the match.
            </li>
            <li>
              The scorer taps <Ui>Continue scoring</Ui>, then <Ui>Resume scoring</Ui>. Saved frames
              are kept. If no frame was saved, it’s <Ui>Begin Scoring</Ui>.
            </li>
          </Steps>
        </>
      ),
    },
    {
      id: 'wrong-zone',
      title: 'A player is in the wrong zone',
      body: (
        <>
          <p>
            On the event page, tap the player’s zone, pick the right zone, add a note and tap{' '}
            <Ui dynamic>Move to Zone 2</Ui>. It applies from their next frame and to future events.
            Frames already scored stay at the old zone.
          </p>
          <p>
            Putting from a spot off the ladder tonight only? Use <Ui>Custom distance tonight</Ui>{' '}
            before their first frame and before the bracket starts.
          </p>
          <p>
            Details: <GuideLink to="handicaps-night#zone-on-the-night">Fix someone’s zone on the night</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'odd-player-count',
      title: 'An odd number of players',
      body: (
        <>
          <p>
            If the eligible players don’t split evenly into teams, the roster check shows a size
            warning and disables <Ui>Preview teams</Ui>. If you kept teams, the remaining players
            still need partners.
          </p>
          <p>
            If uneven pools stop the preview, check any unpaid players it reports first. Once
            everyone is marked paid, the preview shows both pool counts if they’re still uneven.
          </p>
          <p>
            Add your floater with <Ui>Add Player</Ui>, or remove someone who agrees to sit out.
            Byes take care of an odd number of <em>teams</em>.
          </p>
          <p>
            Details: <GuideLink to="start-bracket#floater">Odd numbers and the floater</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'cant-start-bracket',
      title: "The bracket won't start",
      body: (
        <>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <Ui>All players must be marked as paid before starting bracket play</Ui>: set{' '}
              <Ui>Paid</Ui> for everyone, or remove whoever isn’t playing.
            </li>
            <li>
              <Ui dynamic>All players must complete 5 qualifying frames before starting bracket play</Ui>:
              find who isn’t <Ui>Done</Ui> and have them finish.
            </li>
            <li>
              <Ui dynamic>9 players can&apos;t be split into teams of 2</Ui>: see{' '}
              <GuideLink to="troubleshooting#odd-player-count">An odd number of players</GuideLink>.
            </li>
            <li>
              <Ui>No players have been marked as paid yet</Ui>: mark payments first.
            </li>
          </ul>
          <p>
            Details: <GuideLink to="start-bracket#blocked-start">When the bracket won’t start</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'scorer-cant-get-in',
      title: "A scorer can't get in",
      body: (
        <>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <Ui>Invalid access code</Ui>: check the code in the event header. Capitals don’t matter.
              A second chance has its own code.
            </li>
            <li>
              <Ui>Event is not accepting scores at this time</Ui>: the event isn’t open for scoring.
              Qualification scoring needs <Ui>Open Event</Ui>; match scoring needs{' '}
              <Ui>Start Bracket Play</Ui>. Nothing is scored after completion.
            </li>
            <li>
              <Ui>Too many requests. Please try again later.</Ui>: wait a minute and try again.
            </li>
          </ul>
          <p>
            Fastest fix: let them scan the QR code from the event header.
          </p>
          <p>
            Details: <GuideLink to="scoring#get-in">Get into scoring</GuideLink> and{' '}
            <GuideLink to="league-night#share-scoring">Give scorers the code</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'scorer-phone-died',
      title: "A scorer's phone died",
      body: (
        <>
          <p>
            Any phone can take over. Open <code>/score</code>, enter the code, tap{' '}
            <Ui>Continue scoring</Ui> on the match, then <Ui>Resume scoring</Ui>. Saved frames carry
            over; check the current frame with both teams.
          </p>
          <p>
            Details: <GuideLink to="scoring#resume-scoring">Pick up where you left off</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'match-has-no-lane',
      title: 'A match has no lane',
      body: (
        <>
          <p>
            A scorer who taps <Ui>Begin Scoring</Ui> sees <Ui>Match has no lane assigned</Ui> when
            the match hasn’t been called to a lane yet. Usually it’s just early: lanes go out in
            play order as matches finish.
          </p>
          <p>
            To start it now, put it on an idle lane: <Ui>Edit Lanes</Ui>, type its number in{' '}
            <Ui>Match #</Ui> and tap <Ui>Assign</Ui>.
          </p>
          <p>
            Details: <GuideLink to="bracket-play#lanes">How lanes are assigned</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'wrong-event-settings',
      title: 'An event setting is wrong',
      body: (
        <>
          <Callout kind="gap">
            <p>
              The date, location, fees, frames, qualification and format can’t be changed after
              the event is created.
            </p>
          </Callout>
          <ul className="list-disc space-y-2 pl-6">
            <li>Nothing has happened yet: delete the event and create it again.</li>
            <li>Wrong date or location: a site admin can fix them before the bracket starts.</li>
            <li>
              Lanes, payouts, the grand final reset and zone distances can still change on the
              night.
            </li>
          </ul>
          <p>
            Details: <GuideLink to="create-night#fixed-after-creation">What you can’t change later</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'deleted-by-mistake',
      title: 'Something was deleted by mistake',
      body: (
        <>
          <p>
            <strong>A league or event:</strong> stop and contact a site admin. They can restore it
            from <Ui>Deleted</Ui>. Lanes it had lent to a second chance don’t come back.
          </p>
          <p>
            <strong>A player removed from tonight:</strong> add them back with{' '}
            <Ui>Add Player</Ui> and set their payment. Their qualification frames are gone; re-enter
            them as in{' '}
            <GuideLink to="troubleshooting#wrong-qualification-score">A qualification score is wrong</GuideLink>.
          </p>
          <p>
            Details: <GuideLink to="setup#delete-and-restore">Deleting a night or league</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'public-cant-see-event',
      title: "The public can't see the event",
      body: (
        <>
          <p>That’s usually on purpose.</p>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              After <Ui>Open Event</Ui>, an event with a qualification round is listed on the
              league page, but nobody can open it yet.
            </li>
            <li>After <Ui>Start Bracket Play</Ui>, anyone can open it, with its bracket and stats.</li>
          </ul>
          <p>
            Before then, only the league’s admins see it. To show the room, use{' '}
            <GuideLink to="bracket-play#present-on-tv">Show the bracket on the TV</GuideLink>.
          </p>
          <p>
            Details: <GuideLink to="players#watch-live">Follow a night</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'second-chance-late-entry',
      title: 'A late second-chance entry',
      body: (
        <>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <strong>Not opened yet:</strong> tap their name under{' '}
              <Ui>Knocked out, not entered yet:</Ui>. Anyone else waits until you tap{' '}
              <Ui>Open Event</Ui>.
            </li>
            <li>
              <strong>Opened, bracket not started:</strong> tap their name, or use{' '}
              <Ui>Add Player</Ui> for anyone else.
            </li>
            <li>
              <strong>Bracket started:</strong> use <Ui>Missed a player?</Ui> as in{' '}
              <GuideLink to="troubleshooting#missed-player">Someone missed registration</GuideLink>.
            </li>
          </ul>
          <p>
            Details: <GuideLink to="second-chance#add-second-chance-players">Who can join, and how</GuideLink>.
          </p>
        </>
      ),
    },
    {
      id: 'forgot-to-complete',
      title: 'The night was never completed',
      body: (
        <>
          <p>Until you complete it:</p>
          <ul className="list-disc space-y-2 pl-6">
            <li>Final places and payouts aren’t recorded.</li>
            <li>Nobody’s zone moves.</li>
            <li><Ui>Same as last event</Ui> can’t copy this night.</li>
            <li>A second chance keeps the lanes it borrowed.</li>
          </ul>
          <p>
            Fix: open the event any time later and tap <Ui>Complete Event</Ui>. If the bracket
            isn’t decided, the app asks you to confirm with <Ui>Complete anyway</Ui>. Complete the
            second chance as well.
          </p>
          <Callout kind="warning">
            <p>Completing can’t be undone. Check the bracket and payouts first.</p>
          </Callout>
          <p>
            Details: <GuideLink to="bracket-play#complete-event">Finish the night</GuideLink>.
          </p>
        </>
      ),
    },
  ],
};
