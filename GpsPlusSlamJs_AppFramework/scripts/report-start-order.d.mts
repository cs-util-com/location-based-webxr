/** Types for the apps' tests; see report-start-order.mjs.md. */
export interface Chunk {
  readonly fileName: string;
  readonly entry: string | null;
  readonly imports: readonly string[];
  readonly moduleIds: readonly string[];
  readonly code: string;
}
export function builtChunks(result: unknown): Chunk[];
export function reportStartOf(
  chunks: readonly Chunk[],
  page: string
): { starts: string[]; foreign: string[] };
