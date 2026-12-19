// Shapes for saved suites. Pure code: safe in client and server components.
export interface SuiteStoredItem {
  url: string;
  runId: string | null;
  status: "ok" | "error";
  error: string | null;
}
/** What public.get_suite(id) returns. */
export interface SavedSuite {
  id: string;
  name: string;
  agent_model: string | null;
  items: SuiteStoredItem[];
  created_at: string;
}
/** What GET /api/suites returns per suite. */
export type SuiteSummaryRow = Pick<SavedSuite, "id" | "name" | "agent_model" | "items" | "created_at">;
