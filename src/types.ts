export type HttpMethod = 'POST' | 'GET';
export type GetVariant = 'path' | 'query';
export type TargetMode = 'sandbox' | 'remote';
export type NavSection = 'testbench' | 'code' | 'android' | 'deploy';

export interface TraceStep {
  step: string;
  selector: string;
  durationMs: number;
  status: 'passed' | 'failed';
  detail: string;
}

export interface LookupApiPayload {
  status: 'success' | 'error';
  nickname?: string;
  message?: string;
}

export interface LookupResponse {
  mode: TargetMode;
  endpoint: string;
  httpStatus: number;
  latencyMs: number;
  payload: LookupApiPayload;
  trace: TraceStep[];
}

export interface HistoryEntry {
  id: string;
  timestamp: string;
  method: HttpMethod;
  endpoint: string;
  playerId: string;
  mode: TargetMode;
  httpStatus: number;
  latencyMs: number;
  payload: LookupApiPayload;
}

export interface PythonServiceFile {
  path: string;
  label: string;
  role: string;
  language: string;
  content: string;
  lines: number;
}
