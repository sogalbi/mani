import type { ReactNode } from "react";

// External links never carry the visitor's identity: no referrer, no opener.
// Callers pass URLs that already went through safeExternalUrl().
export function ExternalLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      referrerPolicy="no-referrer"
      className="text-blue-800 underline underline-offset-2"
    >
      {children}
    </a>
  );
}
