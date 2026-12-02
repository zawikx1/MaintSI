"use client";

import { Button, Card } from "@/components/ui";

export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="mx-auto max-w-xl p-6">
    <Card><h1 className="text-xl font-bold">MaintSI could not load</h1>
      <Button className="mt-4" onClick={reset}>Try again</Button></Card>
  </main>;
}
