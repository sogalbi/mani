// Operator details shown in the footer and the privacy policy. They come from
// the hosting settings, not the repository; a production build refuses to run
// without them (config/deploy-guard.ts).

export type Operator = { name: string; officer: string; email: string };

export function operatorInfo(): Operator | null {
  const name = process.env.OPERATOR_NAME?.trim();
  const officer = process.env.PRIVACY_OFFICER?.trim();
  const email = process.env.CONTACT_EMAIL?.trim();
  if (!name || !officer || !email) return null;
  return { name, officer, email };
}

export function mailto(email: string, subject: string): string {
  return `mailto:${email}?subject=${encodeURIComponent(subject)}`;
}

// Search engines are kept out until the operator turns indexing on after the
// legal review LEGAL_COMPLIANCE.md requires before launch.
export function indexingEnabled(): boolean {
  return process.env.SITE_INDEXING === "on";
}
