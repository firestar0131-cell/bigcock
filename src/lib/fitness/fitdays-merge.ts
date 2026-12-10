import type { WeightEntry } from "./model.ts";
import type { FitdaysParse, FitdaysRow } from "./fitdays.ts";

export type ConflictDecision =
  "keep_existing" | "use_excel" | "merge_manual" | "keep_both" | "skip" | `merge:${string}`;
export type ConflictKind = "same_time" | "manual_date" | "minute_precision" | "within_file";
export type ImportPlanItem = {
  key: string;
  rowNumbers: number[];
  entry: WeightEntry;
  action: "new" | "existing" | "update" | "conflict" | "skip";
  conflictKind?: ConflictKind;
  conflictFields?: string[];
  targetId?: string;
  matchCandidateIds?: string[];
};
export type ImportPlan = {
  totalRows: number;
  internalDuplicates: number;
  internalMerged: number;
  invalidCount: number;
  newCount: number;
  existingCount: number;
  updateCount: number;
  conflictCount: number;
  unresolvedCount: number;
  items: ImportPlanItem[];
  nextWeights: WeightEntry[];
};
const importFields = [
  "weight",
  "bodyFatPercentage",
  "fatMass",
  "skeletalMusclePercentage",
  "skeletalMuscleMass",
] as const;
type ImportField = (typeof importFields)[number];
const sameNumber = (a: number, b: number) => Math.abs(a - b) <= 1e-8;
function compare(a: WeightEntry, b: WeightEntry) {
  const conflicts: string[] = [];
  const additions: ImportField[] = [];
  for (const field of importFields) {
    const before = a[field];
    const after = b[field];
    if (after === null || after === undefined) continue;
    if (before === null || before === undefined) additions.push(field);
    else if (
      !(
        field === "skeletalMuscleMass" &&
        Math.abs(before - after) <= 0.06 &&
        (a.provenance?.skeletalMuscleMass?.calculated ||
          b.provenance?.skeletalMuscleMass?.calculated)
      ) &&
      !sameNumber(before, after)
    )
      conflicts.push(field);
  }
  return { conflicts, additions };
}
function merge(
  target: WeightEntry,
  incoming: WeightEntry,
  overwrite = false,
  adoptTime = false,
): WeightEntry {
  const next: WeightEntry = { ...target, provenance: { ...target.provenance } };
  if (adoptTime) next.measuredAt = incoming.measuredAt;
  for (const field of importFields) {
    const value = incoming[field];
    if (value === null || value === undefined) continue;
    if (
      field === "skeletalMuscleMass" &&
      incoming.provenance?.skeletalMuscleMass?.calculated &&
      next[field] != null &&
      !next.provenance?.skeletalMuscleMass?.calculated
    )
      continue;
    if (
      next[field] === null ||
      next[field] === undefined ||
      (overwrite && !sameNumber(next[field]!, value))
    ) {
      next[field] = value;
      if (incoming.provenance?.[field]) next.provenance![field] = incoming.provenance[field];
    }
  }
  return next;
}
function findExisting(incoming: WeightEntry, working: WeightEntry[]) {
  const exactTime = working.filter(
    (entry) => entry.measuredAt && entry.measuredAt === incoming.measuredAt,
  );
  const compatible = exactTime
    .map((entry) => ({ entry, comparison: compare(entry, incoming) }))
    .filter((item) => item.comparison.conflicts.length === 0)
    .sort((a, b) => a.comparison.additions.length - b.comparison.additions.length);
  if (compatible.length) return { kind: "compatible" as const, ...compatible[0]! };
  if (exactTime.length)
    return {
      kind: "same_time" as const,
      entry: exactTime[0]!,
      comparison: compare(exactTime[0]!, incoming),
    };
  const minuteMatches = working.filter(
    (entry) =>
      (entry.source === "fitdays_image" ||
        Object.values(entry.provenance ?? {}).some((value) => value?.source === "fitdays_image")) &&
      entry.measuredAt &&
      incoming.measuredAt &&
      Math.abs(Date.parse(entry.measuredAt) - Date.parse(incoming.measuredAt)) < 60_000 &&
      Math.abs(entry.weight - incoming.weight) <= 0.03,
  );
  if (minuteMatches.length)
    return {
      kind: "minute_precision" as const,
      entry: minuteMatches[0]!,
      comparison: compare(minuteMatches[0]!, incoming),
      candidates: minuteMatches,
    };
  const manual = working.find(
    (entry) =>
      !entry.measuredAt &&
      entry.date === incoming.date &&
      sameNumber(entry.weight, incoming.weight),
  );
  if (manual)
    return { kind: "manual_date" as const, entry: manual, comparison: compare(manual, incoming) };
  return null;
}
function collapseFile(rows: FitdaysRow[]) {
  const candidates: {
    key: string;
    rowNumbers: number[];
    entry: WeightEntry;
    withinFileConflict: boolean;
  }[] = [];
  let internalDuplicates = 0;
  let internalMerged = 0;
  for (const row of rows) {
    const sameTime = candidates.filter(
      (candidate) => candidate.entry.measuredAt === row.entry.measuredAt,
    );
    const compatible = sameTime.find(
      (candidate) => compare(candidate.entry, row.entry).conflicts.length === 0,
    );
    if (compatible) {
      const additions = compare(compatible.entry, row.entry).additions;
      if (additions.length) {
        compatible.entry = merge(compatible.entry, row.entry);
        internalMerged++;
      } else internalDuplicates++;
      compatible.rowNumbers.push(row.rowNumber);
    } else {
      for (const candidate of sameTime) candidate.withinFileConflict = true;
      candidates.push({
        key: String(row.rowNumber),
        rowNumbers: [row.rowNumber],
        entry: row.entry,
        withinFileConflict: sameTime.length > 0,
      });
    }
  }
  return { candidates, internalDuplicates, internalMerged };
}

export function planFitdaysImport(
  parsed: FitdaysParse,
  existing: WeightEntry[],
  decisions: Record<string, ConflictDecision> = {},
): ImportPlan {
  const { candidates, internalDuplicates, internalMerged } = collapseFile(parsed.rows);
  const working = [...existing];
  const items: ImportPlanItem[] = [];
  let newCount = 0;
  let existingCount = 0;
  let updateCount = 0;
  let conflictCount = 0;
  let unresolvedCount = 0;
  for (const candidate of candidates) {
    const incoming = candidate.entry;
    const found = findExisting(incoming, working);
    const conflictKind: ConflictKind | null =
      found?.kind === "same_time" ||
      found?.kind === "manual_date" ||
      found?.kind === "minute_precision"
        ? found.kind
        : candidate.withinFileConflict && found?.kind !== "compatible"
          ? "within_file"
          : null;
    const item: ImportPlanItem = {
      key: candidate.key,
      rowNumbers: candidate.rowNumbers,
      entry: incoming,
      action: "new",
    };
    if (conflictKind) {
      item.action = "conflict";
      item.conflictKind = conflictKind;
      item.conflictFields = found?.comparison.conflicts ?? [];
      if (found) item.targetId = found.entry.id;
      if (found?.kind === "minute_precision")
        item.matchCandidateIds = found.candidates.map((entry) => entry.id);
      conflictCount++;
      const decision = decisions[item.key];
      const allowed =
        conflictKind === "within_file"
          ? ["keep_both", "skip"]
          : conflictKind === "minute_precision"
            ? [...(item.matchCandidateIds ?? []).map((id) => `merge:${id}`), "keep_both", "skip"]
            : conflictKind === "manual_date"
              ? ["merge_manual", "keep_both", "skip"]
              : ["keep_existing", "use_excel", "keep_both", "skip"];
      if (!decision || !allowed.includes(decision)) unresolvedCount++;
      else if (decision === "skip") item.action = "skip";
      else if (decision === "keep_both") {
        working.push(incoming);
        item.action = "new";
        newCount++;
      } else if (
        found &&
        (decision === "keep_existing" ||
          decision === "use_excel" ||
          decision === "merge_manual" ||
          decision.startsWith("merge:"))
      ) {
        const target = decision.startsWith("merge:")
          ? working.find((entry) => entry.id === decision.slice(6))!
          : found.entry;
        const merged = merge(
          target,
          incoming,
          decision === "use_excel",
          decision === "merge_manual" && conflictKind === "manual_date",
        );
        working.splice(
          working.findIndex((entry) => entry.id === target.id),
          1,
          merged,
        );
        item.action = "update";
        item.targetId = target.id;
        updateCount++;
      }
    } else if (found?.kind === "compatible") {
      item.targetId = found.entry.id;
      if (found.comparison.additions.length) {
        const merged = merge(found.entry, incoming);
        working.splice(
          working.findIndex((entry) => entry.id === found.entry.id),
          1,
          merged,
        );
        item.action = "update";
        updateCount++;
      } else {
        item.action = "existing";
        existingCount++;
      }
    } else {
      working.push(incoming);
      newCount++;
    }
    items.push(item);
  }
  return {
    totalRows: parsed.totalRows,
    internalDuplicates,
    internalMerged,
    invalidCount: parsed.invalid.length,
    newCount,
    existingCount,
    updateCount,
    conflictCount,
    unresolvedCount,
    items,
    nextWeights: working,
  };
}
