export interface ChangelogSection {
  title: string;
  items: string[];
}

export interface ChangelogRelease {
  /** Only on older entries. */
  version?: string;
  /** YYYY-MM-DD */
  date: string;
  sections: ChangelogSection[];
}

/** Newest first. One entry without a version per date: add to it if the date already has one. */
export const changelog: ChangelogRelease[] = [
  {
    date: '2027-01-01',
    sections: [
      {
        title: 'New',
        items: [
          'On zone nights with a shared qualifying distance, a Starting zones card appears above the player list for new players who have paid. After they finish qualifying, confirm the suggested zone or pick another — one at a time or with Confirm all — and adjust it any time until the bracket starts.',
          'Before the bracket starts, the roster check now names any players whose starting zone isn’t confirmed and shows which zone they’ll play from. It warns without stopping you from starting.',
        ],
      },
    ],
  },
  {
    date: '2026-12-31',
    sections: [
      {
        title: 'New',
        items: [
          'Organizers can remove a knocked-out player who isn’t interested in the second chance. In the admin’s Present on TV view, move the mouse over the list or tap it, then tap the X beside their name. Undo it right away, or put them back later on the second chance’s page.',
          'Event stats pages now show your own stats at the top when you’re signed in and linked to a player who took part.',
          'Before the bracket starts, admins can tap a paid player’s score or dash in the Qualification column to correct a submitted score or enter missing frames.',
        ],
      },
      {
        title: 'Improved',
        items: [
          'Tap a player’s name to open their profile on the public bracket, in match results, on the Lanes view and in event stats. On a phone, zoom in to tap names on running or finished matches, or tap the match and choose a name in its results.',
          'You can also open teammates’ profiles from a player’s page and the profile you’ve reported as yours from My player. Organizers can follow names in team lists, results, handicap summaries and the Stats tab.',
          'Beside the TV bracket, players already signed up for the second chance now fill the free space, so more names show at once.',
          'On the TV Lanes view, doubles names are larger and easier to read from across the room, with a first initial and last name for each player.',
          'Tied qualification totals now go to the better last frame, then the frame before it, working backwards. If every frame matches, Pool A/B draws check Default Pool (A first), then all formats use registration order.',
          'If a qualification score changes while you’re checking the draw, you’ll need a fresh team preview before starting the bracket.',
        ],
      },
    ],
  },
  {
    date: '2026-12-28',
    sections: [
      {
        title: 'New',
        items: [
          'On new zone nights with a qualification round, everyone qualifies from the same distance, so scores compare fairly. Qualifying putts don’t count toward zone moves, so the Count qualification putts setting is gone.',
          'Organizers choose the qualifying distance when they create a zone night. It starts at the starting zone’s distance, and can be changed on the event page until the first qualifying frame.',
          'On those nights, zone distances and distances set by hand can now change until the bracket starts.',
          'Events created before this update finish the old way.',
          'DG Putting League has a new address, dgputtingleague.app. Your existing bookmarks, shared links and scoring QR codes still work.',
        ],
      },
    ],
  },
  {
    date: '2026-12-27',
    sections: [
      {
        title: 'Improved',
        items: ['Updates on this page are now listed by date instead of version number.'],
      },
    ],
  },
  {
    version: '0.12.2',
    date: '2026-12-27',
    sections: [
      {
        title: 'New',
        items: [
          'Sign in and link your player profile, and the app points out your matches on league night.',
          'With a linked profile, the scoring page shows only your match. Tap Show all matches to score for someone else. If the device is set to another lane, tap Open my match under the list.',
          'In a qualification round, you’re at the top of the player list, marked You.',
          'On the public bracket, your matches are outlined and marked You. Tap Lanes during bracket play to see your lane and name marked too. The TV doesn’t show these marks.',
        ],
      },
      {
        title: 'Improved',
        items: [
          'When you refresh the match or player list while scoring, the list stays on screen as it updates.',
          'On the scoring page, matches come first. This device scores, where you pick a lane, is now below them.',
        ],
      },
    ],
  },
  {
    version: '0.12.1',
    date: '2026-12-27',
    sections: [
      {
        title: 'Fixed',
        items: [
          'Clear Placements now also removes the bracket’s scores, so a cleared match can’t finish on old scores.',
          'Removing a team from a match frees its lane for the next match.',
          'A team can’t be placed against itself in a match.',
          'Overtime only counts when a match is tied after regulation. If an overtime frame was scored by mistake, an admin can enter the final scores instead.',
          'Players can’t be added or removed once the bracket starts. If a qualification score changes while you start the bracket, you’re asked to refresh the preview, so teams always match what you saw.',
          'Once an event is completed, its results, payouts and scores stay final and can’t be corrected.',
          'A scorer using the public scoring code needs the match to have a lane before starting it.',
        ],
      },
    ],
  },
  {
    version: '0.12.0',
    date: '2026-12-25',
    sections: [
      {
        title: 'New',
        items: [
          'Sign in and open Practice to log sets in Putting practice, play Ladder or Pressure 18 and track accuracy by distance.',
          'After a Putting practice session, see your accuracy from each distance and how it compares with your previous 30 days.',
          'After a Ladder or Pressure 18 game, see every result on one grid, what went well and how your score compares with your best.',
          'Your practice sessions stay private, even if you link a player profile. The Privacy Policy explains what we save and how to delete it.',
        ],
      },
    ],
  },
  {
    version: '0.11.7',
    date: '2026-12-25',
    sections: [
      {
        title: 'New',
        items: [
          'See what every lane is playing. During bracket play, open the full or public bracket and tap Lanes for each match’s live scores, player by player and frame by frame.',
          'Tap Present on TV to put the lanes on the big screen. To switch between Bracket and Lanes there, move the mouse to the top of the screen.',
          'The main event and its second chance share one lanes screen, with the second chance in blue. When an admin presents it, the TV shows the scoring codes of both.',
          'On a phone, tap a lane to see its scorecard. On a wide screen with more than 4 lanes, every lane’s score stays on top while the scorecards change every 15 seconds.',
        ],
      },
    ],
  },
  {
    version: '0.11.6',
    date: '2026-12-25',
    sections: [
      {
        title: 'New',
        items: [
          'If you’re an owner or admin of a league, its public page now has a Manage league button that takes you to the admin page.',
        ],
      },
      {
        title: 'Improved',
        items: [
          'My Leagues is now called Manage leagues, so it’s easier to tell from the public Leagues page.',
          'Admin league pages now show a colored League admin badge at the top.',
          'Some links have clearer names: Manage league, View event and View public page.',
        ],
      },
    ],
  },
  {
    version: '0.11.5',
    date: '2026-12-24',
    sections: [
      {
        title: 'New',
        items: [
          'While second chance sign-ups are open, open the main bracket on the screen connected to the TV. Tap Show second chance on TV, then Present on TV, to list who’s in and who can still sign up. The screen must be at least as wide as it is tall.',
        ],
      },
    ],
  },
  {
    version: '0.11.4',
    date: '2026-12-24',
    sections: [
      {
        title: 'New',
        items: [
          'Scorers no longer retype the event code after leaving the page. For 12 hours, tap Continue scoring on the home page or /score to go back in.',
          'To score a different event, such as a second chance, tap Change event at the top of the match or player list and enter its code. The list now shows which code you’re using.',
        ],
      },
      {
        title: 'Fixed',
        items: [
          'If a match can’t load, scorers see why and can try again or go back to the matches.',
        ],
      },
    ],
  },
  {
    version: '0.11.3',
    date: '2026-12-24',
    sections: [
      {
        title: 'New',
        items: [
          'Remove everyone who hasn’t paid in one step before the bracket starts. Tap Remove unpaid above the player list, check the names and confirm.',
        ],
      },
    ],
  },
  {
    version: '0.11.2',
    date: '2026-12-21',
    sections: [
      {
        title: 'Fixed',
        items: [
          'Resetting a match result clears every later match that result had sent a team to, so nobody is left in the wrong round.',
          'Complete anyway places teams still in the bracket above teams already knocked out, and payouts follow those places.',
          'A double-elimination bracket with only 2 teams finishes normally, with the winner in first place.',
          'Scorers see a message right away when a start, save or submit doesn’t go through. A frame that didn’t save stays on screen so you can try again.',
          'If Pool A and Pool B have different numbers of players, the team preview shows both counts instead of leaving a paid player off every team.',
          'A player who was substituted out stays out of the draw after you reopen registration. Their entry is marked Substituted out, and their payment stays on file.',
          'The roster check before bracket play shows current payment counts, including payments marked on another device.',
          'Smaller fixes: the Missed a player? menu fits phones, new players start in Pool B, removing a player warns that their qualification frames go too, and the zone distances card says why distances are fixed.',
        ],
      },
    ],
  },
  {
    version: '0.11.1',
    date: '2026-12-21',
    sections: [
      {
        title: 'New',
        items: [
          'Privacy Policy and Terms of Service pages, linked from the bottom of every page and the sign-in and sign-up forms.',
        ],
      },
    ],
  },
  {
    version: '0.11.0',
    date: '2026-12-21',
    sections: [
      {
        title: 'New',
        items: [
          'The guide at /guide walks organizers, scorers and players through league night. Find it in the footer and mobile menu, or follow the “How do I…?” links on admin screens and /score.',
          'Tap “Is this you?” on your player profile to link it to your account right away. Open it from My player in the menu or unlink it on the profile.',
          "If someone else claimed your profile, report it from the profile page. We'll review it and move the profile to your account if it's yours.",
          'You can sign up or sign in with Google. Signing in takes you back to the page you came from.',
        ],
      },
      {
        title: 'Improved',
        items: [
          'Player profiles now have Overview, Seasons and Events tabs. See your make percentage by distance and your season records by league.',
          'Each league sets its own default pool for each player. Pool seeding uses that league’s history plus comparable putts from other leagues.',
          'Improvements for site administrators.',
        ],
      },
      {
        title: 'Fixed',
        items: [
          'The team preview includes only paid players.',
          'The bracket key no longer covers matches in present mode.',
          'If registration fails when you add a new player to an event, you no longer end up with a stray player profile.',
          'Email confirmation links always bring you back to this site.',
        ],
      },
    ],
  },
  {
    version: '0.10.2',
    date: '2026-12-01',
    sections: [
      {
        title: 'Improved',
        items: [
          'A substitute takes the place of the player they replace: no extra entry fee and the payout stays the same. If the player leaving already putted, the substitute plays as waived; if not, the substitute takes over their entry and payment.',
        ],
      },
    ],
  },
  {
    version: '0.10.1',
    date: '2026-11-25',
    sections: [
      {
        title: 'Fixed',
        items: [
          'The handicap roster fits phones, iPads and computers: on narrow screens each player is a card, and the table no longer hides the Change zone button off the right edge.',
        ],
      },
    ],
  },
  {
    version: '0.10.0',
    date: '2026-11-24',
    sections: [
      {
        title: 'New',
        items: [
          'Event stats: a public stats report for every event, live during bracket play, with standings, a sortable player table, zones, putts mix and match margins. Admins get a Stats tab with data warnings, team detail, handicap evaluations and CSV export.',
          'Roster screen for the TV: every registered player alphabetically with their zone, refreshed every 10 seconds, so a missed or wrongly zoned player can speak up before the bracket is drawn.',
          'Starting bracket play opens a checklist first: player count against cash, electronic and waived payments, and whether every player has a zone.',
          'Missed a player? From the Bracket tab, substitute them onto a team between matches, enter them with the floater into a Round 1 bye, or reopen registration, keeping the announced teams if you like.',
          'Move a player’s zone mid-event. Frames scored before the move stay with the old zone and later ones use the new one.',
          'Waived payment type: waived players count as paid and as a full entry in the payout pot.',
        ],
      },
      {
        title: 'Improved',
        items: [
          'League pages are a timeline of event nights, with each second chance branching off its main event and live nights showing bracket progress.',
          'The Leagues and My Leagues lists are redesigned, with live leagues first and each league’s current night at a glance.',
          'The team preview and the build-teams-by-hand editor show each player’s zone badge.',
          'The bracket lane queue labels the next two matches On deck and In the hole.',
          'Dialogs and popovers stay above the on-screen keyboard on phones and tablets, and iPad no longer zooms in when you tap a field.',
        ],
      },
      {
        title: 'Fixed',
        items: [
          'Byes no longer count as wins on player profiles.',
          'Roster zone badges and the demotion review show the current ladder distances after a league edits its ladder.',
        ],
      },
    ],
  },
  {
    version: '0.9.0',
    date: '2026-11-18',
    sections: [
      {
        title: 'New',
        items: [
          'Second-chance events: run a second bracket for players knocked out of the main event while the main bracket is still going. Start it empty and add knocked-out players one at a time.',
          'Lend main-event lanes to the second chance. Pick them when creating it, including lanes in use, which pass over once their match finishes. Either side can take a lane back.',
          'Choose zones or one distance for everyone when creating a second chance.',
          'Single-elimination brackets, with an optional third-place match.',
          'Guided create-event wizard: repeat your last event with a new date, or walk through night, format, scoring and money step by step.',
          'Handicap leagues can run a one-distance event.',
          'Scoreboard header on the admin event page with the scoring code (copy or QR), a status track and stats for the current stage.',
          'David scoring: an optional − / + stepper for entering putts, turned on from the gear on the scoring screens and saved on that device.',
          'Present mode shows the bracket key and a QR code that opens scoring with the event code filled in.',
        ],
      },
      {
        title: 'Improved',
        items: [
          'Match scoring fits on one screen, so team totals and Next never scroll away.',
          'Tap a selected putt score again to clear it.',
          'The scoring match list shows how many frames each match has completed.',
          'Pinch and zoom the bracket on phones.',
          'Anyone can open a finished match’s frame scores on the public bracket, even after the event is completed, with players’ zone badges.',
          'The main event’s lanes stay listed while lent to the second chance, and the second chance’s header shows the lanes it borrowed.',
        ],
      },
    ],
  },
];
