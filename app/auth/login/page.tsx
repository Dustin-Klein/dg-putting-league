import { AuthPage } from "@/components/auth-card";
import { LoginForm } from "@/components/login-form";
import { safeInternalPath } from "@/lib/utils/safe-redirect";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ next?: string | string[] }>;
}) {
  const { next } = await searchParams;

  return (
    <AuthPage>
        <LoginForm next={safeInternalPath(typeof next === "string" ? next : null, "") || undefined} />
    </AuthPage>
  );
}
