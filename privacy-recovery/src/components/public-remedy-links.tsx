import { ExternalLink } from "./external-link";

// Public bodies listed in LEGAL_COMPLIANCE.md (checked 2026-12-07).
const LINKS = [
  { href: "https://privacy.kisa.or.kr/", name: "개인정보침해 신고센터 (KISA)", what: "개인정보 침해 신고·상담" },
  { href: "https://www.kopico.go.kr/", name: "개인정보 분쟁조정위원회", what: "분쟁조정 신청" },
  { href: "https://www.privacy.go.kr/", name: "개인정보보호 포털", what: "개인정보 보호 안내" },
];

export function PublicRemedyLinks() {
  return (
    <ul className="space-y-1">
      {LINKS.map((link) => (
        <li key={link.href}>
          <ExternalLink href={link.href}>{link.name}</ExternalLink> — {link.what}
        </li>
      ))}
    </ul>
  );
}
