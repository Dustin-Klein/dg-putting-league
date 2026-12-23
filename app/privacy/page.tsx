import type { Metadata } from 'next';
import Link from 'next/link';
import { ContactEmail, LegalPage, LegalSection } from '@/components/legal-page';
import { LEGAL_OPERATOR } from '@/lib/legal';

export const metadata: Metadata = {
  title: 'Privacy Policy · DG Putting League',
};

const linkClass = 'font-semibold text-info underline-offset-4 hover:underline';

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <p>
        {LEGAL_OPERATOR} (&quot;we&quot;, &quot;us&quot;) runs this site to help disc golf putting leagues run
        events, keep score and track stats. This policy explains what we collect, what is public and how to
        reach us. By using the site you also agree to our{' '}
        <Link href="/terms" className={linkClass}>
          Terms of Service
        </Link>
        .
      </p>

      <LegalSection title="What we collect">
        <ul>
          <li>
            <strong>Account details.</strong> If you create an account, your email address and a securely stored
            password. Accounts are optional: you can play or score with an event&apos;s access code without one.
          </li>
          <li>
            <strong>Google sign-in.</strong> If you continue with Google, Google shares your email address and basic
            profile (name and profile picture) with our sign-in provider, which stores them with your account.
          </li>
          <li>
            <strong>Player records.</strong> Your name, an optional nickname, an email address entered by a league
            admin, and the player number we assign. If you link your account to a player record, we store that link,
            and any note you send when reporting a profile.
          </li>
          <li>
            <strong>League data.</strong> The leagues and events you take part in, your pool and handicap zone, and
            the teams you play on.
          </li>
          <li>
            <strong>Admin notes.</strong> League admins can record why a player was substituted (for example an
            injury or leaving early) and add free-text notes about a player&apos;s handicap, such as why their
            distance was changed. These are for running the league and are not shown on public pages.
          </li>
          <li>
            <strong>Scores and stats.</strong> Putts made, points, match results, placements and the statistics we
            calculate from them.
          </li>
          <li>
            <strong>Event entries.</strong> League admins record who entered an event and how each entry was paid
            (for example cash, electronic or waived). Entry payments happen outside this site, and we never handle card
            or bank details for them.
          </li>
          <li>
            <strong>Plan coverage.</strong> If you own a league, any complimentary coverage we give your account, its end
            date, and who gave it and when. While new nights are limited, we also record which nights count toward your
            free ones and what covered each night.
          </li>
          <li>
            <strong>Paid plans.</strong> When you start a checkout for a paid plan, we store your account&apos;s internal
            ID, Stripe&apos;s reference numbers for the checkout and price, and when the checkout started. We keep this
            even if you don&apos;t finish paying, and add when we recorded that the checkout expired. If you have paid
            through Stripe before, we also store its reference number for you as a customer. If you subscribe, we add Stripe&apos;s
            reference numbers for you and your subscription, the subscription&apos;s status, any planned cancellation
            date, the date you have paid through, and when we recorded that it ended.
          </li>
          <li>
            <strong>Payment details.</strong> You enter your email address, card and billing details on Stripe&apos;s
            site, and Stripe takes the payment. In our Stripe account we can see your billing details, your payments and
            limited card details, such as the last four digits. We never see or store your full card number.
          </li>
          <li>
            <strong>Technical data.</strong> Your IP address is used to limit repeated requests and prevent abuse,
            and our hosting and database providers keep standard server logs.
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="What is public">
        <p>Anyone can view these without signing in:</p>
        <ul>
          <li>Player search, by name, showing each player&apos;s name and player number.</li>
          <li>
            Player pages: name, nickname, player number, stats, handicap zone history, and the date, league, location,
            pool, teammate and results of each event they played, including events still in progress.
          </li>
          <li>
            League pages, and each event as it progresses: its details, players and scores once qualification is
            running (if the event uses it) or bracket play starts, and its teams, bracket and standings once bracket
            play starts. Before that, the event is not public.
          </li>
        </ul>
        <p>
          Anyone with an event&apos;s access code can also see that event&apos;s players, teams and matches to enter
          scores.
        </p>
        <p>
          Email addresses are never shown on public pages. An account&apos;s email is visible only to the admins of
          leagues it helps run and to the site operator, and how an entry was paid is visible only to that
          league&apos;s admins and the site operator.
        </p>
        <p>
          Details of a league owner&apos;s plan are visible only to that owner and the site operator. Other admins of the
          league can see only whether the plan allows a new night and, if a date is too late, the latest date it allows.
        </p>
      </LegalSection>

      <LegalSection title="How we use it">
        <p>
          We use this information only to run the service: signing you in, running events, scoring, building
          brackets and teams, showing stats, managing plans, preventing abuse and answering your requests. Our sign-in
          provider may send you account emails, such as password resets. If you subscribe to a paid plan, Stripe may
          email you about your payments.
        </p>
      </LegalSection>

      <LegalSection title="Cookies and storage">
        <p>
          We use only cookies that are essential for the site to work: the session cookies that keep you signed in, a
          temporary verification cookie used while you sign in, and a short-lived cookie that returns you to the page
          you were on after signing in with Google. If you pay for a plan, you do that on Stripe&apos;s own site, which
          uses its own cookies.
        </p>
        <p>The site also keeps some data in your browser, on your device only:</p>
        <ul>
          <li>
            <strong>Preferences that stay until you clear them:</strong> your light or dark theme, your scoring mode
            and the lane you score from.
          </li>
          <li>
            <strong>Remembered for up to 12 hours:</strong> the last event access code you scored with and that
            event&apos;s location and date, so you can continue scoring without typing it again.{' '}
            <strong>Change event</strong> on the scoring screen removes it sooner.
          </li>
          <li>
            <strong>Temporary data cleared when you close the tab:</strong> the event access code that tab is
            scoring with, the players you picked for qualification, a league admin&apos;s draft teams and similar view settings.
          </li>
        </ul>
        <p>We do not use analytics, advertising or tracking cookies, so there is no cookie banner.</p>
      </LegalSection>

      <LegalSection title="Service providers">
        <p>
          We rely on these providers to run the site. Except where noted for Stripe, they process data only on our
          behalf:
        </p>
        <ul>
          <li>
            <strong>Supabase</strong> for the database and account sign-in.
          </li>
          <li>
            <strong>Google Drive</strong> for encrypted backup copies of the database.
          </li>
          <li>
            <strong>Vercel</strong> for hosting.
          </li>
          <li>
            <strong>Google</strong> for &quot;Continue with Google&quot; sign-in, if you choose it.
          </li>
          <li>
            <strong>Stripe</strong> for paid plans, if you start a checkout for one. Stripe also uses payment data for its
            own purposes, such as preventing fraud, meeting its legal duties and improving its services. See{' '}
            <a href="https://stripe.com/privacy" className={linkClass}>
              Stripe&apos;s privacy policy
            </a>
            .
          </li>
        </ul>
      </LegalSection>

      <LegalSection title="No sale or sharing">
        <p>
          We do not sell your personal information, and we do not share it with anyone for advertising or marketing.
        </p>
      </LegalSection>

      <LegalSection title="Retention and deletion">
        <p>
          We keep account and league data while the service runs so that leagues keep their history. The database,
          including accounts, is backed up nightly to an encrypted private backup and to encrypted Google Drive
          storage. When an admin deletes an event or league, we keep a copy so it can be restored if it was deleted by
          mistake.
        </p>
        <p>
          Your account and your player record are separate. Deleting your account removes your sign-in and the link
          to your player record, but the player record and its results stay in league history. If you want the player
          record removed or anonymized too, say so in your request.
        </p>
        <p>
          We keep plan records after an account is deleted, so that we have a history of payments and of the nights that
          were counted. These are the plan coverage and paid plan records described above, including checkouts that were
          never paid. They identify the account by an
          internal ID, not by name or email address. Stripe keeps its own payment records.
        </p>
        <p>
          To see, correct or delete your account, player record or a saved copy, email us at <ContactEmail />.
          Deleted data can remain in backups until those backups are replaced in the normal rotation.
        </p>
      </LegalSection>

      <LegalSection title="Children">
        <p>
          The service is not intended for children under 13, and we do not knowingly collect their personal
          information. If we learn that a child under 13 has an account or a player record, we will delete it. If you
          believe this has happened, email us at <ContactEmail />.
        </p>
      </LegalSection>

      <LegalSection title="United States">
        <p>The service is run from and intended for users in the United States.</p>
      </LegalSection>

      <LegalSection title="California residents">
        <p>
          <strong>Do Not Track.</strong> We do not track you across other websites and do not use third-party
          tracking, so we treat every visit the same whether or not your browser sends a Do Not Track signal.
        </p>
        <p>
          <strong>Reviewing and changing your information.</strong> You can see your public information on the site.
          To review the personal information we hold about you or ask us to correct or delete it, email us at{' '}
          <ContactEmail />.
        </p>
      </LegalSection>

      <LegalSection title="Changes to this policy">
        <p>
          If we change this policy, we will post the new version on this page with a new effective date. If a change
          is significant, we will also note it on the What&apos;s new page.
        </p>
      </LegalSection>

      <LegalSection title="Contact">
        <p>
          Questions or requests about your privacy: <ContactEmail />.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
