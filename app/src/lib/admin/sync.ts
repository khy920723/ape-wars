/** D-109: BO 지정 날짜 수동 배치 결과 (/api/admin/sync) */
export type ManualSyncStatus = 'success' | 'no_new_data' | 'error' | 'skipped_duplicate';

export interface ManualSyncResult {
  ok: boolean;
  error?: string;
  result?: {
    ok: boolean;
    status: ManualSyncStatus;
    basDt: string | null;
    rowCount: number;
    newsSaved: number;
    newsFailed: number;
    message: string;
    steps?: Record<string, unknown>;
  };
}
