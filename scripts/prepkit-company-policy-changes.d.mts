export type PolicyChangeField =
  | "allowsAI"
  | "verificationStatus"
  | "policySourceUrl"
  | "sourcePublishedAt";
export const POLICY_CHANGE_FIELDS: readonly PolicyChangeField[];
export const COMPANY_CHANGE_TYPES: readonly ["ai_policy"];

export type PolicyRecord = {
  allowsAI?: string | null;
  verificationStatus?: string | null;
  policySourceUrl?: string | null;
  sourcePublishedAt?: string | Date | null;
};
export type DetectedPolicyChange = {
  companyId: string;
  changeType: "ai_policy";
  field: PolicyChangeField;
  oldValue: string | null;
  newValue: string | null;
  sourceUrl: string | null;
  sourceDate: string | null;
  idempotencyKey: string;
};
export type RegisterRow = {
  id: string;
  company: string;
  supersedes?: string | null;
  allowsAI: string;
  evidenceStatus: string;
  sourceUrl: string;
  sourceDate: string;
  verifiedAt: string;
};

export function policyFieldValue(
  record: PolicyRecord | null | undefined,
  field: PolicyChangeField,
): string | null;
export function policyChangeKey(
  change: Omit<DetectedPolicyChange, "idempotencyKey">,
): string;
export function detectPolicyChanges(
  before: PolicyRecord | null | undefined,
  after: PolicyRecord | null | undefined,
  companyId: string,
): DetectedPolicyChange[];
export function registerVerification(rows: RegisterRow[]): string;
export function registerAllowsAI(
  rows: RegisterRow[],
  verification: string,
): string;
export function registerPrimary(rows: RegisterRow[]): RegisterRow;
export function registerPolicy(rows: RegisterRow[]): Required<PolicyRecord>;
export function registerHistory(
  baseline: RegisterRow[],
  revisions: RegisterRow[],
  companyIds: Map<string, string>,
): Array<DetectedPolicyChange & { recordedOn: string }>;
