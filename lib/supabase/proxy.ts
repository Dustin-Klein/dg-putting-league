import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { hasEnvVars } from "../utils/utils";
import { getOriginMismatchReason, requiresCsrfCheck } from "../utils/same-origin";
import { REQUEST_ID_HEADER } from "../utils/request-id";

export async function updateSession(request: NextRequest) {
  // Request id: handlers read it from the request headers (getRequestId) and log it
  // with every error; clients see it on the response. Any client-sent value is replaced.
  const requestId = crypto.randomUUID();
  request.headers.set(REQUEST_ID_HEADER, requestId);
  const response = await handleSession(request);
  response.headers.set(REQUEST_ID_HEADER, requestId);
  return response;
}

async function handleSession(request: NextRequest) {
  // CSRF: every state-changing API request must come from our own origin.
  if (
    requiresCsrfCheck(request.method, request.nextUrl.pathname) &&
    getOriginMismatchReason(request)
  ) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  let supabaseResponse = NextResponse.next({
    request,
  });

  // If the env vars are not set, skip proxy check. You can remove this
  // once you setup the project.
  if (!hasEnvVars) {
    return supabaseResponse;
  }

  // With Fluid compute, don't put this client in a global environment
  // variable. Always create a new one on each request.
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value }) =>
            request.cookies.set(name, value),
          );
          supabaseResponse = NextResponse.next({
            request,
          });
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options),
          );
        },
      },
    },
  );

  // Do not run code between createServerClient and
  // supabase.auth.getClaims(). A simple mistake could make it very hard to debug
  // issues with users being randomly logged out.

  // IMPORTANT: If you remove getClaims() and you use server-side rendering
  // with the Supabase client, your users may be randomly logged out.
  const { data } = await supabase.auth.getClaims();
  const user = data?.claims;

  if (!user && /^\/api\/practice(?:\/|$)/.test(request.nextUrl.pathname)) {
    return NextResponse.json({ error: "Unauthorized" }, {
      status: 401, headers: { "Cache-Control": "private, no-store" },
    });
  }

  if (
    request.nextUrl.pathname !== "/" &&
    !user &&
    !request.nextUrl.pathname.startsWith("/login") &&
    !request.nextUrl.pathname.startsWith("/auth") &&
    !/^\/score(?:\/|$)/.test(request.nextUrl.pathname) &&
    !/^\/api\/score(?:\/|$)/.test(request.nextUrl.pathname) &&
    !/^\/players(?:\/|$)/.test(request.nextUrl.pathname) &&
    !/^\/player(?:\/|$)/.test(request.nextUrl.pathname) &&
    !/^\/api\/player(?:s)?(?:\/|$)/.test(request.nextUrl.pathname) &&
    !/^\/leagues(?:\/|$)/.test(request.nextUrl.pathname) &&
    !/^\/event(?:\/|$)/.test(request.nextUrl.pathname) &&
    !/^\/whats-new(?:\/|$)/.test(request.nextUrl.pathname) &&
    !/^\/guide(?:\/|$)/.test(request.nextUrl.pathname) &&
    !/^\/(?:privacy|terms)\/?$/.test(request.nextUrl.pathname) &&
    !/^\/api\/public(?:\/|$)/.test(request.nextUrl.pathname)
  ) {
    // no user, potentially respond by redirecting the user to the login page
    const url = request.nextUrl.clone();
    url.pathname = "/auth/login";
    if (request.nextUrl.pathname === "/me") url.searchParams.set("next", "/me");
    if (/^\/practice(?:\/|$)/.test(request.nextUrl.pathname)) {
      url.search = "";
      url.searchParams.set("next", "/practice");
    }
    return NextResponse.redirect(url);
  }

  // IMPORTANT: You *must* return the supabaseResponse object as it is.
  // If you're creating a new response object with NextResponse.next() make sure to:
  // 1. Pass the request in it, like so:
  //    const myNewResponse = NextResponse.next({ request })
  // 2. Copy over the cookies, like so:
  //    myNewResponse.cookies.setAll(supabaseResponse.cookies.getAll())
  // 3. Change the myNewResponse object to fit your needs, but avoid changing
  //    the cookies!
  // 4. Finally:
  //    return myNewResponse
  // If this is not done, you may be causing the browser and server to go out
  // of sync and terminate the user's session prematurely!

  return supabaseResponse;
}
