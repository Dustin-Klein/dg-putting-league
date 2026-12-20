import Link from "next/link";
import { Mail } from "lucide-react";
import { AuthCard, AuthPage } from "@/components/auth-card";

export default function Page() {
  return (
    <AuthPage>
      <AuthCard
        title="Check your email"
        description="Confirm your address to finish signing up."
        icon={<Mail />}
      >
        <p className="text-[15px] leading-normal text-muted-foreground">
          If this address can be used for a new account, we sent it a
          confirmation link. Open the link to sign in.
        </p>
        <p className="text-[15px] leading-normal text-muted-foreground">
          No email? Check your spam folder, or sign in to get another link. You
          may also already have an account: sign in or reset your password.
        </p>
        <Link href="/auth/login" className="text-sm text-info underline-offset-4 hover:underline">
          Back to sign in
        </Link>
      </AuthCard>
    </AuthPage>
  );
}
