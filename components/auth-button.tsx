"use client";

import Link from "next/link";
import { Button } from "./ui/button";
import { createClient } from "@/lib/supabase/client";
import { LogoutButton } from "./logout-button";
import { useEffect, useState } from "react";
import { User } from "@supabase/supabase-js";
import { SITE_ADMIN_HREF, useSiteAdminLink } from "./use-site-admin-link";

export function AuthButton() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const showSiteAdmin = useSiteAdminLink(user?.id);

  useEffect(() => {
    const supabase = createClient();

    // Get initial user
    supabase.auth
      .getUser()
      .then(({ data }) => {
        setUser(data.user);
      })
      .catch(() => {
        // If this fails, treat as signed out so the UI is usable.
        setUser(null);
      })
      .finally(() => {
        setLoading(false);
      });

    // Listen for auth state changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, session) => {
      setUser(session?.user ?? null);
    });

    return () => subscription.unsubscribe();
  }, []);

  if (loading) {
    return <div className="h-10 w-24" />; // Placeholder to prevent layout shift
  }

  return (
    <div className="flex items-center gap-2">
      {user ? (
        <>
          {showSiteAdmin && (
            <Button asChild variant="ghost" className="h-10 px-2">
              <Link href={SITE_ADMIN_HREF}>Site admin</Link>
            </Button>
          )}
          <Button asChild variant="ghost" className="h-10 px-2">
            <Link href="/me" prefetch={false}>My player</Link>
          </Button>
          <Button asChild variant="outline" className="h-10 px-3">
            <Link href="/admin/leagues">Manage leagues</Link>
          </Button>
          <span className="hidden max-w-36 truncate text-sm text-muted-foreground xl:block">{user.email}</span>
          <LogoutButton />
        </>
      ) : (
        <div className="flex gap-2">
          <Button asChild variant={"outline"} className="h-10">
            <Link href="/auth/login">Sign in</Link>
          </Button>
          <Button asChild variant={"default"} className="h-10">
            <Link href="/auth/sign-up">Sign up</Link>
          </Button>
        </div>
      )}
    </div>
  );
}
