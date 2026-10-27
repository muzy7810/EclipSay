import Link from "next/link";
import { UserRound } from "lucide-react";

export function AccountEntry() {
  return (
    <Link
      href="/account"
      className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border bg-card px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
    >
      <UserRound aria-hidden="true" className="size-4" />
      账号
    </Link>
  );
}
