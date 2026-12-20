import { createClient } from "@/lib/supabase/server";
import { safeInternalPath } from "@/lib/utils/safe-redirect";
import { type EmailOtpType } from "@supabase/supabase-js";
import { redirect } from "next/navigation";
import { type NextRequest } from "next/server";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const token_hash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;

  if (token_hash && type) {
    const supabase = await createClient();

    const { error } = await supabase.auth.verifyOtp({
      type,
      token_hash,
    });
    if (error) {
      redirect("/auth/error?error=" + encodeURIComponent(error.message));
    }
    redirect(safeInternalPath(searchParams.get("next"), type === "email" ? "/admin/leagues" : "/"));
  }

  redirect("/auth/error?error=" + encodeURIComponent("No token hash or type"));
}
