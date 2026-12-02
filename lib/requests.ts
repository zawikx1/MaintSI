export const priorities = ["Emergency", "High", "Normal", "Needs Review"] as const;
export type Priority = (typeof priorities)[number];
export const pendingAssessment = "Pending Assessment";

export const statuses = [
  "Submitted", "Awaiting Human Review", "Awaiting Student Information",
  "Scheduled", "In Progress", "Resolved", "Reopened",
] as const;
export type RequestStatus = (typeof statuses)[number];

type AssessmentEvidence = {
  priority: Priority;
  emergency_flag: boolean;
  explanation: string;
  assessed_at: string;
};

export type RequestAssessment = AssessmentEvidence & (
  | { source: "ai"; model_version: string; prompt_version: string; reviewer_id: null }
  | { source: "human"; model_version: null; prompt_version: null; reviewer_id: string }
);

export type AssessmentState = "pending" | "processing" | "provisional" | "failed" | "assessed";

export const assessmentStateText: Record<AssessmentState, string> = {
  pending: "Waiting for analysis",
  processing: "Analysis in progress",
  provisional: "Awaiting staff verification",
  failed: "Analysis unavailable · Staff review required",
  assessed: "Assessment recorded",
};

export type QueueRow = {
  assessment_state: AssessmentState;
  possible_danger: boolean;
  request_id: string;
  student_id: string;
  student_email: string | null;
  building_name: string;
  room: string;
  description_preview: string;
  submitted_at: string;
  priority: Priority | null;
  status: RequestStatus;
  acknowledged_at: string | null;
  total_count: number;
};

export type RequestCounts = {
  total: number;
  emergency: number;
  high: number;
  normal: number;
  awaiting_review: number;
  unacknowledged: number;
  resolved: number;
};

export type RequestDetail = Omit<QueueRow, "request_id" | "description_preview" | "total_count"> & {
  id: string;
  description: string;
  availability: string;
  acknowledged_by: string | null;
  emergency_flag: boolean | null;
  explanation: string | null;
  assessed_at: string | null;
  source: RequestAssessment["source"] | null;
  model_version: string | null;
  prompt_version: string | null;
};

export const requestIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
