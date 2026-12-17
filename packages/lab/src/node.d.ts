import type { LineChannel } from './index';
export function spawnChannel(command: string, args?: string[], opts?: { cwd?: string; env?: Record<string, string> }): LineChannel & { child: import('node:child_process').ChildProcess };
export function connectChannel(host: string, port: number, opts?: { timeoutMs?: number }): Promise<LineChannel>;
export function stdioChannel(): LineChannel;
export function spawnTcpChannel(command: string, args?: string[], opts?: { cwd?: string; env?: Record<string, string>; timeoutMs?: number }): Promise<LineChannel & { child: import('node:child_process').ChildProcess }>;
