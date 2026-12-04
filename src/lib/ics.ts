import { buildClassIcs as buildSharedClassIcs } from "../../shared/ics.mjs";
import type { ScheduleState } from "../types.ts";

export function buildClassIcs(state: ScheduleState, classGroupId: string): string {
  return buildSharedClassIcs(state, classGroupId);
}

export function downloadTextFile(filename: string, content: string, mime = "text/plain"): void {
  const blob = new Blob([content], { type: `${mime};charset=utf-8` });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
