import { LogOut, Wrench } from "lucide-react";
import { Button } from "@/components/ui";

export function SiteHeader({ signedIn }: { signedIn: boolean }) {
  const brandMark = process.env.MAINTSI_BRAND_MARK;
  return <header className="border-b border-line bg-white">
    <a href="#main-content" className="skip-link">Skip to main content</a>
    <div className="mx-auto flex max-w-[96rem] items-center justify-between gap-3 px-4 py-4 sm:px-8">
      <a href="/" className="flex min-w-0 items-center gap-3">
        <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-navy text-white">
          {brandMark ? <img src={brandMark} alt="" className="size-7 object-contain" /> : <Wrench size={19} aria-hidden />}
        </span>
        <div><p className="font-bold leading-tight">MaintSI</p>
          <p className="text-xs text-muted">AUI Maintenance Assistant</p></div>
      </a>
      {signedIn && <form action="/api/auth" method="post">
        <input type="hidden" name="action" value="logout" />
        <Button variant="ghost" className="px-2"><LogOut size={15} aria-hidden /> Sign out</Button>
      </form>}
    </div>
  </header>;
}
