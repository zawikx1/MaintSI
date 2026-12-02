import Link from "next/link";
import { Card } from "@/components/ui";

export default function RequestNotFound() {
  return <Card>
    <h1 className="text-xl font-bold">Request unavailable</h1>
    <p className="mt-2 text-sm text-muted">Check the request link and your building access.</p>
    <Link href="/gm" className="mt-4 inline-block text-sm font-semibold text-burgundy underline">Back to dashboard</Link>
  </Card>;
}
