'use client';

import { useEffect, useState, useTransition, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ContactEmail } from '@/components/legal-page';
import { Button } from '@/components/ui/button';
import { useToast } from '@/components/ui/use-toast';
import { LEGAL_CONTACT_EMAIL } from '@/lib/legal';
import type { LeaguePlan, OwnerPlan } from '@/lib/types/billing';
import { formatShortDate } from '@/lib/utils/date-utils';

const REFRESH_EVERY_MS = 3_000;

const REFRESH_FOR_MS = { checkout: 60_000, portal: 10_000 };

export const hasOpenSubscription = ({ billing }: OwnerPlan) => billing !== null && billing !== 'ended';

function BeforeSubscribe({ price, ended, plan: { coveredThrough, freeNightsLeft } }: {
  price: OwnerPlan['price'];
  ended: boolean;
  plan: LeaguePlan;
}) {
  return (
    <>
      {ended && <p>Your last subscription has ended.</p>}
      <p>
        One subscription covers every league you own.{' '}
        {price
          ? <>You’re charged <strong>{price.amount}</strong> today, then every {price.interval} until you cancel.</>
          : 'You’re charged today, then every billing period until you cancel. The price is shown before you pay.'}{' '}
        You can create nights up to 31 days after each paid period. Cancel any time and keep the time you’ve paid for.
        Partial periods aren’t refunded automatically. See the{' '}
        <Link href="/terms" className="font-semibold text-info hover:underline">Terms</Link>.
      </p>
      {coveredThrough && (
        <p>
          Your nights are already covered through {formatShortDate(coveredThrough)}. A new subscription still starts, and is
          charged, today.
        </p>
      )}
      <p>
        {freeNightsLeft > 0
          ? `You still have ${freeNightsLeft} free night${freeNightsLeft === 1 ? '' : 's'}, so you don’t need to subscribe yet. New nights in your leagues count toward them while you’re subscribed, so you may have none left when it ends.`
          : `You’ve used your 2 free nights, so you’ll need a subscription to create more${coveredThrough ? ' once your current coverage runs out' : ''}.`}
      </p>
    </>
  );
}

function openText({ billing, canSubscribe }: OwnerPlan, needed: boolean): ReactNode {
  switch (billing) {
    case 'checkout':
      return canSubscribe
        ? 'Waiting for payment. If you didn’t finish paying, you can continue. Checkout shows the price. If you did, this can take a minute.'
        : 'Waiting for payment. If you didn’t finish paying, you haven’t been charged. If you did, this can take a minute.';
    case 'processing':
      return 'Your subscription has started, but its payment isn’t confirmed yet. Check it under Manage billing.';
    case 'renewing':
      return 'Your subscription renews automatically until you cancel.';
    case 'overdue':
      return `Your payment is overdue.${needed ? ' Update your card to keep your plan.' : ''}`;
    case 'ending':
      return `Your subscription won’t renew.${needed ? ' You can resume it before it ends.' : ''}`;
    default:
      return <>Something is wrong with your subscription. Email <ContactEmail />.</>;
  }
}

export function OwnerSubscription({ owner, plan, returned }: {
  owner: OwnerPlan;
  plan: LeaguePlan;
  /** Says only that the owner came back from Stripe, not that anything was paid or changed. */
  returned?: keyof typeof REFRESH_FOR_MS;
}) {
  const { billing, canSubscribe, enforced, ownsLeague } = owner;
  const { toast } = useToast();
  const router = useRouter();
  const [leaving, setLeaving] = useState(false);
  const open = hasOpenSubscription(owner);
  const fromCheckout = returned === 'checkout';
  const unconfirmed = fromCheckout && (billing === 'checkout' || billing === 'processing');
  const [timedOut, setTimedOut] = useState(false);
  const [refreshing, startRefresh] = useTransition();
  const refreshAgain = !timedOut && !refreshing && !leaving && (unconfirmed || returned === 'portal');
  const complimentary = enforced && owner.comp?.through === null;

  useEffect(() => {
    const onPageShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setLeaving(false);
      router.refresh();
    };
    window.addEventListener('pageshow', onPageShow);
    return () => window.removeEventListener('pageshow', onPageShow);
  }, [router]);

  useEffect(() => {
    if (!returned) return;
    const timer = setTimeout(() => setTimedOut(true), REFRESH_FOR_MS[returned]);
    return () => clearTimeout(timer);
  }, [returned]);

  useEffect(() => {
    if (!refreshAgain) return;
    const timer = setInterval(() => {
      // Offline, a failed refresh would reload the page into the browser's error screen.
      if (navigator.onLine) startRefresh(() => router.refresh());
    }, REFRESH_EVERY_MS);
    return () => clearInterval(timer);
  }, [refreshAgain, router]);

  async function go(path: 'checkout' | 'portal') {
    setLeaving(true);
    let refusal: string | undefined;
    try {
      const response = await fetch(`/api/billing/${path}`, { method: 'POST' });
      const data = await response.json();
      if (response.ok) {
        window.location.assign(data.url);
        return;
      }
      if (response.status === 409) refusal = data.error;
      router.refresh();
    } catch {
      // Shown below, like any other failure.
    }
    setLeaving(false);
    // A toast, because the refresh can remove this card.
    toast({
      title: 'Couldn’t open billing',
      description: refusal ?? (
        <>
          Something went wrong. Wait a minute, then try again.
          {/* ContactEmail's color is too faint on this background. */}
          {path === 'portal' && (
            <>
              {' '}If you can’t cancel here, email{' '}
              <a href={`mailto:${LEGAL_CONTACT_EMAIL}`} className="inline-block py-1 font-semibold wrap-anywhere underline underline-offset-4">
                {LEGAL_CONTACT_EMAIL}
              </a>.
            </>
          )}
        </>
      ),
      variant: 'destructive',
      duration: 15_000,
    });
  }

  if (!open && !canSubscribe) return null;
  return (
    <div className="flex flex-col gap-3 border-t pt-3">
      {open
        ? (
          <p role={fromCheckout ? 'status' : undefined}>
            {!unconfirmed ? openText(owner, enforced && ownsLeague && !complimentary)
              : !timedOut ? 'Confirming payment. This can take a minute.'
              : 'Your payment isn’t confirmed yet. This can take longer than a minute. Manage billing checks again.'}
          </p>
        )
        : <BeforeSubscribe price={owner.price} ended={billing === 'ended'} plan={plan} />}
      {open && complimentary && (
        <p>
          You don’t need {billing === 'checkout' ? 'a' : 'your'} subscription while you have complimentary coverage.
          {billing !== 'checkout' && billing !== 'ending' && ' Cancel it so you aren’t charged again.'}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {canSubscribe && !unconfirmed && (
          <Button type="button" disabled={leaving} onClick={() => void go('checkout')}>
            {open ? 'Continue to payment' : 'Subscribe'}
          </Button>
        )}
        {open && (
          <Button type="button" variant="outline" disabled={leaving} onClick={() => void go('portal')}>
            Manage billing
          </Button>
        )}
      </div>
    </div>
  );
}
