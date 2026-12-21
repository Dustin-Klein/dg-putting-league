"use client";

import { createClient } from "@/lib/supabase/client";
import { AUTH_NEXT_COOKIE, AUTH_NEXT_COOKIE_PATH } from "@/lib/utils/auth-next-cookie";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";

function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" aria-hidden="true" className="size-5">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

// Browsers silently drop oversized cookies, so a long next is skipped rather than written.
const MAX_ENCODED_NEXT = 2000;

function rememberNext(next: string | undefined) {
  const attributes = `Path=${AUTH_NEXT_COOKIE_PATH}; SameSite=Lax${window.location.protocol === "https:" ? "; Secure" : ""}`;
  document.cookie = `${AUTH_NEXT_COOKIE}=; Max-Age=0; ${attributes}`;
  const encoded = next ? encodeURIComponent(next) : "";
  if (encoded && encoded.length <= MAX_ENCODED_NEXT) {
    document.cookie = `${AUTH_NEXT_COOKIE}=${encoded}; Max-Age=600; ${attributes}`;
  }
}

/** Google button and the "or" divider shown above an email form. */
export function GoogleSignIn({ disabled = false, next }: { disabled?: boolean; next?: string }) {
  const [error, setError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);

  useEffect(() => {
    // Back from Google can restore this page from bfcache with isLoading still set.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setIsLoading(false);
    };
    window.addEventListener("pageshow", onPageShow);
    return () => window.removeEventListener("pageshow", onPageShow);
  }, []);

  const handleClick = async () => {
    setIsLoading(true);
    setError(null);

    try {
      rememberNext(next);
      const { error } = await createClient().auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) throw error;
      // Stay loading: the browser is now navigating to Google.
    } catch (error: unknown) {
      setError(error instanceof Error ? error.message : "An error occurred");
      setIsLoading(false);
    }
  };

  return (
    <div className="flex flex-col gap-[18px]">
      <Button
        type="button"
        variant="outline"
        className="h-[50px] w-full rounded-xl text-base"
        disabled={disabled || isLoading}
        onClick={handleClick}
      >
        <GoogleMark />
        {isLoading ? "Redirecting to Google..." : "Continue with Google"}
      </Button>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <div className="flex items-center gap-3 text-sm text-muted-foreground">
        <span className="h-px flex-1 bg-border" />
        or
        <span className="h-px flex-1 bg-border" />
      </div>
    </div>
  );
}
