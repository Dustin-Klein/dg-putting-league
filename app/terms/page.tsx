import type { Metadata } from 'next';
import Link from 'next/link';
import { ContactEmail, LegalPage, LegalSection } from '@/components/legal-page';
import { LEGAL_OPERATOR } from '@/lib/legal';

export const metadata: Metadata = {
  title: 'Terms of Service · DG Putting League',
};

const linkClass = 'font-semibold text-info underline-offset-4 hover:underline';

export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service">
      <p>
        These terms cover your use of the site run by {LEGAL_OPERATOR} (&quot;we&quot;, &quot;us&quot;). By using
        it, you agree to them and to our{' '}
        <Link href="/privacy" className={linkClass}>
          Privacy Policy
        </Link>
        .
      </p>

      <LegalSection title="Using the service">
        <p>
          The site helps disc golf putting leagues run events, keep score and share results. You may use it for that
          purpose. We do not charge for playing, scoring or viewing results. Creating league nights is free too,
          unless the limit described under Paid plans is on. The site may change or be unavailable at times.
        </p>
      </LegalSection>

      <LegalSection title="Accounts">
        <p>
          Keep your sign-in details to yourself; you are responsible for what happens under your account. Give an
          email address you can access, and link your account only to your own player record.
        </p>
      </LegalSection>

      <LegalSection title="League admins">
        <p>
          League admins are responsible for the leagues and events they run: the players they add, the scores and
          results they record, and the entry fees and payouts they track. Entry fees and payouts are collected and
          paid out by the league in person, not through this site, and any dispute about them is between the league
          and its players.
        </p>
      </LegalSection>

      <LegalSection title="Paid plans">
        <p>
          We may limit how many new nights (events) can be created without a paid plan or complimentary coverage from
          us. We will tell league owners before a limit starts. Until then, new nights are free and unlimited, and no
          one needs a plan. Nights already created are not affected by a limit or by a plan ending.
        </p>
        <p>While the limit is on:</p>
        <ul>
          <li>Each league owner gets 2 free nights in total, shared by all the leagues they own.</li>
          <li>
            Every new night in those leagues counts toward the 2, whoever creates it, even if a paid plan or
            complimentary coverage covers it. An owner may therefore have no free nights left when a plan or coverage
            ends.
          </li>
          <li>
            A second chance on the same date as its main event does not count. A night deleted before its registration
            opens no longer counts.
          </li>
        </ul>
        <p>If you subscribe to a paid plan:</p>
        <ul>
          <li>
            <strong>What it covers.</strong> The plan belongs to your account and covers all the leagues you own. It
            covers nights up to the latest date shown under Your plan on the Manage leagues page. If a league is transferred
            to someone else, your plan stays with you and stops covering that league.
          </li>
          <li>
            <strong>Renewal.</strong> You see the price and how often it renews before you pay. You are charged when you
            subscribe, and the plan then renews and charges you automatically each period until you cancel. Stripe
            handles the payment.
          </li>
          <li>
            <strong>Cancelling.</strong> You can cancel at any time from the Manage leagues page, or email us if you
            can&apos;t. The plan then stops renewing, and you keep it until the end of the period you have paid for.
          </li>
          <li>
            <strong>Refunds.</strong> We do not automatically refund part of a period. If you think you should get a
            refund, email us at <ContactEmail />.
          </li>
          <li>
            <strong>Deleting a league.</strong> Deleting or transferring a league does not cancel your plan. You need to
            cancel it yourself.
          </li>
        </ul>
        <p>A paid plan is only for using this site. It is separate from any league&apos;s entry fees and payouts.</p>
      </LegalSection>

      <LegalSection title="Acceptable use">
        <ul>
          <li>Do not enter scores or other information you know to be false.</li>
          <li>Do not share an event&apos;s access code with people who should not score for that event.</li>
          <li>Do not use someone else&apos;s account or claim a player record that is not yours.</li>
          <li>Do not try to break, overload or get around the security of the site.</li>
          <li>Do not post offensive or unlawful content, such as in player names or notes.</li>
        </ul>
      </LegalSection>

      <LegalSection title="Content and scores">
        <p>
          You are responsible for the information you enter. Scores, results and the names they belong to become part
          of a league&apos;s history and may be shown publicly, as described in the Privacy Policy. You let us store
          and display that content to run the service. We may correct or remove content that breaks these terms.
        </p>
      </LegalSection>

      <LegalSection title="No warranty">
        <p>
          The service is provided &quot;as is&quot; and &quot;as available&quot;, without warranties of any kind. We
          do not promise that it will be error-free or always available, or that scores, stats and payouts it shows
          are correct. Check anything important before relying on it.
        </p>
      </LegalSection>

      <LegalSection title="Limitation of liability">
        <p>
          To the extent the law allows, {LEGAL_OPERATOR} is not liable for any indirect, incidental or consequential
          damages, or for any loss of data, winnings or entry fees, arising from your use of the service.
        </p>
      </LegalSection>

      <LegalSection title="Ending your use">
        <p>
          You can stop using the service at any time and ask us to delete your account. We may suspend or end access
          for anyone who breaks these terms. If we delete your account or end your access, we also cancel any paid plan
          you have, and it ends right away.
        </p>
      </LegalSection>

      <LegalSection title="Changes to these terms">
        <p>
          We may update these terms. We will post the new version on this page with a new effective date, and using
          the service after that means you accept the update.
        </p>
      </LegalSection>

      <LegalSection title="Contact">
        <p>
          Questions about these terms: <ContactEmail />.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
