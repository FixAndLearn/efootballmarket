"use client";

import Link from "next/link";

export default function NewsError({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return <main role="alert" className="mx-auto max-w-xl space-y-3 px-4 py-20 text-center">
    <h1 className="text-xl font-bold text-sx-ink">News and guides are temporarily unavailable</h1>
    <p className="text-sm text-sx-muted">We could not confirm the complete published archive. Please retry rather than treating a missing article as unpublished.</p>
    <div className="flex justify-center gap-4 text-sm font-bold text-sx-green-text"><button type="button" onClick={reset} className="underline">Retry</button><Link href="/" className="underline">Home</Link></div>
  </main>;
}
