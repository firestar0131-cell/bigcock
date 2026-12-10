import { parseFitdaysSheet, type FitdaysParse, type SpreadsheetCell } from "./fitdays.ts";

export function parseCsv(text: string): SpreadsheetCell[][] {
  const firstLine = text.replace(/^\uFEFF/, "").split(/\r?\n/, 1)[0] ?? "";
  const delimiter =
    (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  const source = text.replace(/^\uFEFF/, "");
  for (let index = 0; index < source.length; index++) {
    const char = source[index];
    if (char === '"') {
      if (quoted && source[index + 1] === '"') {
        value += '"';
        index++;
      } else quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      row.push(value);
      value = "";
    } else if ((char === "\n" || char === "\r") && !quoted) {
      if (char === "\r" && source[index + 1] === "\n") index++;
      row.push(value);
      rows.push(row);
      row = [];
      value = "";
    } else value += char;
  }
  if (quoted) throw new Error("CSV 引號未正確結束。");
  if (value || row.length) {
    row.push(value);
    rows.push(row);
  }
  return rows;
}

export async function readFitdaysFile(file: File, offsetMinutes: number): Promise<FitdaysParse> {
  if (file.size > 10 * 1024 * 1024) throw new Error("檔案超過 10 MB，請改用較小的匯出檔。");
  if (/\.csv$/i.test(file.name)) {
    const text = await file.text();
    if (text.includes("\uFFFD")) throw new Error("CSV 編碼無法辨識，請使用 UTF-8。");
    return parseFitdaysSheet(parseCsv(text), file.name, offsetMinutes);
  }
  if (!/\.xlsx$/i.test(file.name)) throw new Error("請選擇 .xlsx 或 .csv 檔案。");
  const { default: readExcelFile } = await import("read-excel-file/browser");
  const sheets = await readExcelFile(file);
  for (const sheet of sheets) {
    try {
      return parseFitdaysSheet(sheet.data as SpreadsheetCell[][], sheet.sheet, offsetMinutes);
    } catch (error) {
      if (!(error instanceof Error) || !error.message.includes("找不到")) throw error;
    }
  }
  throw new Error("所有工作表都找不到 Fitdays 的測量時間與體重欄位。");
}
