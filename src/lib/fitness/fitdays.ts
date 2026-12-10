import { localDate, type WeightEntry } from "./model.ts";

export type SpreadsheetCell = string | number | boolean | Date | null | undefined;
export type FitdaysRow = { rowNumber: number; entry: WeightEntry };
export type InvalidFitdaysRow = { rowNumber: number; reason: string };
export type FitdaysParse = {
  sheetName: string;
  headers: string[];
  totalRows: number;
  rows: FitdaysRow[];
  invalid: InvalidFitdaysRow[];
};

const aliases = {
  measuredAt: ["時間", "測量時間", "measurementtime", "measuredat", "datetime"],
  weight: ["體重", "weight", "weightkg"],
  bodyFatPercentage: ["體脂率", "bodyfatpercentage", "bodyfat%"],
  fatMass: ["脂肪量", "fatmass", "fatmasskg"],
  skeletalMusclePercentage: [
    "骨骼肌率",
    "骨骼肌百分比",
    "skeletalmusclepercentage",
    "skeletalmuscle%",
  ],
  skeletalMuscleMass: ["骨骼肌重", "骨骼肌量", "skeletalmusclemass", "skeletalmusclemasskg"],
} as const;
type Column = keyof typeof aliases;
type Columns = Partial<Record<Column, number>>;
const importedMetrics = [
  "weight",
  "bodyFatPercentage",
  "fatMass",
  "skeletalMusclePercentage",
  "skeletalMuscleMass",
] as const;

function normalizeHeader(value: SpreadsheetCell): string {
  return String(value ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s_()（）【】]/g, "")
    .replaceAll("[", "")
    .replaceAll("]", "");
}
function detectColumns(row: SpreadsheetCell[]): Columns {
  const found: Columns = {};
  row.forEach((value, index) => {
    const name = normalizeHeader(value);
    for (const [key, names] of Object.entries(aliases) as [Column, readonly string[]][]) {
      if (names.includes(name)) found[key] = index;
    }
  });
  return found;
}

export function parseFitdaysNumber(value: SpreadsheetCell, percent = false): number | null {
  if (value === null || value === undefined) return null;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error("數值不是有限數字");
    return percent && value > 0 && value < 1 ? value * 100 : value;
  }
  if (typeof value !== "string") throw new Error("數值格式不正確");
  const raw = value.trim();
  if (!raw || /^(?:-\s*-|n\/a|null|無|—)$/i.test(raw)) return null;
  const match = raw.replace(/,/g, "").match(/^([+-]?\d+(?:\.\d+)?)\s*(kg|%|％)?$/i);
  if (!match) throw new Error("數值格式不正確");
  const number = Number(match[1]);
  if (!Number.isFinite(number)) throw new Error("數值不是有限數字");
  return number;
}

function calendarParts(value: SpreadsheetCell): [number, number, number, number, number] | null {
  if (value instanceof Date && Number.isFinite(value.getTime())) {
    // Excel dates have no timezone. Spreadsheet readers represent their wall time in UTC.
    return [
      value.getUTCFullYear(),
      value.getUTCMonth() + 1,
      value.getUTCDate(),
      value.getUTCHours(),
      value.getUTCMinutes(),
    ];
  }
  if (typeof value === "number" && Number.isFinite(value)) {
    const date = new Date(Math.round((value - 25569) * 86400000));
    return calendarParts(date);
  }
  if (typeof value !== "string") return null;
  const text = value.trim();
  const dayFirst = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})\s+(\d{1,2}):(\d{2})(?::\d{2})?$/);
  if (dayFirst)
    return [
      Number(dayFirst[3]),
      Number(dayFirst[2]),
      Number(dayFirst[1]),
      Number(dayFirst[4]),
      Number(dayFirst[5]),
    ];
  const yearFirst = text.match(
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})[ T](\d{1,2}):(\d{2})(?::\d{2})?$/,
  );
  if (yearFirst)
    return [
      Number(yearFirst[1]),
      Number(yearFirst[2]),
      Number(yearFirst[3]),
      Number(yearFirst[4]),
      Number(yearFirst[5]),
    ];
  return null;
}

export function parseFitdaysTime(value: SpreadsheetCell, offsetMinutes: number) {
  const parts = calendarParts(value);
  if (!parts || !Number.isInteger(offsetMinutes) || Math.abs(offsetMinutes) > 14 * 60) return null;
  const [year, month, day, hour, minute] = parts;
  const wall = new Date(Date.UTC(year, month - 1, day, hour, minute));
  if (
    wall.getUTCFullYear() !== year ||
    wall.getUTCMonth() + 1 !== month ||
    wall.getUTCDate() !== day ||
    wall.getUTCHours() !== hour ||
    wall.getUTCMinutes() !== minute
  )
    return null;
  const instant = new Date(wall.getTime() - offsetMinutes * 60000);
  return {
    measuredAt: instant.toISOString(),
    date: `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`,
  };
}

export function parseFitdaysSheet(
  data: SpreadsheetCell[][],
  sheetName: string,
  offsetMinutes: number,
): FitdaysParse {
  const headerIndex = data.findIndex((row) => {
    const columns = detectColumns(row);
    return columns.measuredAt !== undefined && columns.weight !== undefined;
  });
  if (headerIndex < 0)
    throw new Error("找不到「測量時間」與「體重」欄位；請選擇 Fitdays 匯出的原始檔案。");
  if (data.length - headerIndex - 1 > 5000)
    throw new Error("單次匯入超過 5000 筆，請分批匯出較小的檔案。");
  const headers = data[headerIndex]!.map((cell) => String(cell ?? ""));
  const columns = detectColumns(data[headerIndex]!);
  const rows: FitdaysRow[] = [];
  const invalid: InvalidFitdaysRow[] = [];
  let totalRows = 0;
  for (let index = headerIndex + 1; index < data.length; index++) {
    const cells = data[index] ?? [];
    if (cells.every((cell) => cell === null || cell === undefined || String(cell).trim() === ""))
      continue;
    totalRows++;
    const rowNumber = index + 1;
    try {
      const time = parseFitdaysTime(cells[columns.measuredAt!], offsetMinutes);
      if (!time) throw new Error("測量時間無法辨識");
      const weight = parseFitdaysNumber(cells[columns.weight!]);
      if (weight === null || weight <= 0 || weight > 500) throw new Error("體重缺失或超出範圍");
      const optional = (key: Column, percent = false) => {
        const column = columns[key];
        const value = column === undefined ? null : parseFitdaysNumber(cells[column], percent);
        if (value !== null && (value <= 0 || value > (percent ? 100 : 500)))
          throw new Error(`${key} 數值超出範圍`);
        return value;
      };
      const bodyFatPercentage = optional("bodyFatPercentage", true);
      const fatMass = optional("fatMass");
      const skeletalMusclePercentage = optional("skeletalMusclePercentage", true);
      const directMuscle = optional("skeletalMuscleMass");
      const skeletalMuscleMass =
        directMuscle ??
        (skeletalMusclePercentage === null ? null : (weight * skeletalMusclePercentage) / 100);
      const entry: WeightEntry = {
        id: crypto.randomUUID(),
        date: time.date,
        measuredAt: time.measuredAt,
        measurementOffsetMinutes: offsetMinutes,
        weight,
        note: "",
        source: "fitdays_excel",
        bodyFatPercentage,
        fatMass,
        skeletalMusclePercentage,
        skeletalMuscleMass,
        provenance: Object.fromEntries(
          importedMetrics
            .filter((metric) => entryValue(metric) !== null)
            .map((metric) => [
              metric,
              {
                source: "fitdays_excel",
                calculated: metric === "skeletalMuscleMass" && directMuscle === null,
              },
            ]),
        ) as WeightEntry["provenance"],
      };
      function entryValue(metric: (typeof importedMetrics)[number]) {
        return { weight, bodyFatPercentage, fatMass, skeletalMusclePercentage, skeletalMuscleMass }[
          metric
        ];
      }
      rows.push({ rowNumber, entry });
    } catch (error) {
      invalid.push({ rowNumber, reason: error instanceof Error ? error.message : "無法解析" });
    }
  }
  return { sheetName, headers, totalRows, rows, invalid };
}

export function measurementDate(entry: WeightEntry) {
  return entry.measuredAt ? localDate(new Date(entry.measuredAt)) : entry.date;
}
