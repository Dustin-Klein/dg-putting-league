import { createClient } from "@/lib/supabase/server";
import { AUTH_NEXT_COOKIE, AUTH_NEXT_COOKIE_PATH } from "@/lib/utils/auth-next-cookie";
import { describeError, logger } from "@/lib/utils/logger";
import { getRequestId } from "@/lib/utils/request-id";
import { safeInternalPath } from "@/lib/utils/safe-redirect";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { type NextRequest } from "next/server";

function redirectToError(message: string): never {
  redirect("/auth/error?error=" + encodeURIComponent(message));
}

export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;

  const cookieStore = await cookies();
  const next = safeInternalPath(cookieStore.get(AUTH_NEXT_COOKIE)?.value ?? null, "/auth/landing");
  cookieStore.delete({ name: AUTH_NEXT_COOKIE, path: AUTH_NEXT_COOKIE_PATH });

  const providerError = searchParams.get("error");
  if (providerError) {
    // Supabase also reports its own refusals (banned user, sign-ups off) as access_denied,
    // but only those carry an error_code.
    if (providerError === "access_denied" && !searchParams.get("error_code")) {
      redirect("/auth/login");
    }
    redirectToError(searchParams.get("error_description") || providerError);
  }

  const code = searchParams.get("code");
  if (!code) redirectToError("No sign-in code");

  const supabase = await createClient();
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) {
    // warn, not error: a replayed or made-up code lands here too.
    logger.warn("Sign-in code exchange failed", { requestId: await getRequestId(), ...describeError(error) });
    redirectToError("Sign-in could not be completed");
  }

  redirect(next);
}
