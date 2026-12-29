import type { OutputLevelEdit } from "@/types";
import type { OutputLevelLayout } from "@/utils/outputLevel";

export interface LevelSelection {
  start: number;
  /** Exclusive end, or equal to start for a single point. */
  end: number;
}
export interface OutputLevelControls {
  layout: OutputLevelLayout;
  selection: LevelSelection | null;
  snap: boolean;
  bypassed: boolean;
  select: (selection: LevelSelection | null) => void;
  preview: (edit: OutputLevelEdit | null) => void;
  commit: (edit: OutputLevelEdit) => void;
}

export function clampDb(db: number) {
  return db === -Infinity ? db : Math.max(-60, Math.min(6, Math.round(db * 10) / 10));
}
export function gainToDb(gain: number) {
  return 20 * Math.log10(gain);
}
export function dbToGain(db: number) {
  return 10 ** (db / 20);
}
export function formatGain(gain: number) {
  if (!gain) return "−∞ dB";
  const db = Math.round(gainToDb(gain) * 10) / 10;
  return `${db > 0 ? "+" : ""}${db.toFixed(1).replace("-", "−")} dB`;
}
