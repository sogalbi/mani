// Korean labels for the status and evidence vocabulary of the incident contract.
// Incident, investigation and remedy states are separate on purpose (D01).

export const INCIDENT_STATUS: Record<string, string> = {
  UNKNOWN: "유출 여부 미확인",
  INVESTIGATING: "유출 여부 조사 중",
  CONFIRMED: "유출 확인",
  CLOSED_NO_LEAK: "유출 없음으로 종결",
};

export const INVESTIGATION_STATUS: Record<string, string> = {
  UNKNOWN: "기관 조사 정보 없음",
  ONGOING: "기관 조사 진행 중",
  CLOSED: "기관 조사 종료",
};

export const REMEDY_STATUS: Record<string, string> = {
  UNKNOWN: "구제 절차 정보 없음",
  ANNOUNCED: "구제 절차 발표",
  ONGOING: "구제 절차 진행 중",
  CLOSED: "구제 절차 종료",
};

export const CERTAINTY: Record<string, string> = {
  REPORTED: "보도",
  CONFIRMED: "공식 확인",
  DISPUTED: "자료 간 상충",
};

export const SCALE_UNIT: Record<string, string> = {
  PERSONS: "명",
  RECORDS: "건",
  ACCOUNTS: "개 계정",
  UNKNOWN: "(단위 미상)",
};

export const SOURCE_KIND: Record<string, string> = {
  GOV_NOTICE: "정부·공공기관 발표",
  COMPANY_NOTICE: "기업 공지",
  NEWS_ARTICLE: "언론 보도",
  LAW_FIRM: "법무법인 공지",
};

export const LEGAL_ACTION_TYPE: Record<string, string> = {
  PUBLIC_MEDIATION: "공공 분쟁조정",
  COMPANY_SUPPORT: "기업 지원",
  JOINT_LITIGATION: "공동소송",
  LEGAL_INFORMATION: "법률 정보",
};

export const LEGAL_ACTION_STATE: Record<string, string> = {
  UNKNOWN: "상태 미상",
  ANNOUNCED: "발표됨",
  OPEN: "접수 중",
  CLOSED: "접수 마감",
  IN_PROGRESS: "진행 중",
  RESOLVED: "종결",
  CANCELLED: "취소",
};

export const APPROVAL_BLOCKER: Record<string, string> = {
  REVISION_NOT_FOUND: "리비전을 찾을 수 없음",
  NOT_IN_REVIEW: "검수 대기 상태가 아님",
  NO_OFFICIAL_SOURCE: "공식 출처(정부·공공기관 발표 또는 기업 공지)가 없음",
  CLAIM_WITHOUT_EVIDENCE: "근거 출처가 없는 항목이 있음",
  CONFIRMED_WITHOUT_OFFICIAL_EVIDENCE: "'공식 확인' 항목에 공식 출처 근거가 없음",
  LEGAL_ACTION_WITHOUT_EVIDENCE: "근거가 없는 구제 절차가 있음",
  CHANGE_LOG_WITHOUT_EVIDENCE: "근거가 없는 변경 기록이 있음",
  SCALE_WITHOUT_EVIDENCE: "유출 규모 숫자에 근거 출처가 없음",
  NOT_NEWER_THAN_APPROVED: "이미 승인된 리비전보다 오래된 리비전",
};

export function label(map: Record<string, string>, key: string | null | undefined): string {
  if (!key) return "-";
  return map[key] ?? key;
}

const KST = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "long",
  day: "numeric",
});
const KST_TIME = new Intl.DateTimeFormat("ko-KR", {
  timeZone: "Asia/Seoul",
  year: "numeric",
  month: "long",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});

// Dates in the contract are calendar dates (YYYY-MM-DD): print them as such,
// without moving them through a time zone or adding precision.
export function formatDate(value: string | null | undefined): string {
  if (!value) return "확인되지 않음";
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (m) return `${Number(m[1])}년 ${Number(m[2])}월 ${Number(m[3])}일`;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : KST.format(d);
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return "-";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : `${KST_TIME.format(d)} (KST)`;
}
