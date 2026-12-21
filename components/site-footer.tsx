import Link from "next/link";
import pkg from "@/package.json";

const linkClass = "underline-offset-4 hover:text-foreground hover:underline";

export function SiteFooter() {
  return (
    <footer className="w-full border-t">
      <div className="mx-auto flex max-w-[1200px] flex-wrap items-center justify-center gap-3 px-4 py-3 text-xs text-muted-foreground md:px-6">
        <span data-app-version className="tabular-nums">v{pkg.version}</span>
        <span aria-hidden="true">·</span>
        <Link href="/guide" className={linkClass}>
          Guide
        </Link>
        <span aria-hidden="true">·</span>
        <Link href="/whats-new" className={linkClass}>
          What&apos;s new?
        </Link>
        <span aria-hidden="true">·</span>
        <Link href="/privacy" className={linkClass}>
          Privacy
        </Link>
        <span aria-hidden="true">·</span>
        <Link href="/terms" className={linkClass}>
          Terms
        </Link>
      </div>
    </footer>
  );
}
