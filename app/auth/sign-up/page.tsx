import { AuthPage } from "@/components/auth-card";
import { SignUpForm } from "@/components/sign-up-form";
import { safeInternalPath } from "@/lib/utils/safe-redirect";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;

  return (
    <AuthPage>
        <SignUpForm next={safeInternalPath(typeof next === "string" ? next : null, "") || undefined} />
    </AuthPage>
  );
}
