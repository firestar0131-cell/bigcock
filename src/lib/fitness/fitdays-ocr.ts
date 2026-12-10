import { parseReportNumber, parseReportTime, type ImageValues } from "./fitdays-image.ts";
import type { BodyMetric } from "./model.ts";

type Region = { x: number; y: number; width: number; height: number };
type RegionKey = BodyMetric | "measuredAt";
export type OcrField = {
  text: string;
  confidence: number;
  preview: string;
  value: number | string | null;
};
export type OcrReport = {
  fields: Record<RegionKey, OcrField>;
  values: ImageValues;
  measuredAt: string | null;
};

// Coordinates refer to the full 1086 × 1536 Traditional Chinese Fitdays report.
// The five segment regions are exclusively in the right-hand 肌肉均衡 panel.
const regions: Record<RegionKey, Region> = {
  measuredAt: { x: 785, y: 78, width: 210, height: 35 },
  weight: { x: 252, y: 190, width: 48, height: 23 },
  fatMass: { x: 264, y: 221, width: 28, height: 22 },
  skeletalMuscleMass: { x: 254, y: 371, width: 45, height: 23 },
  bodyFatPercentage: { x: 810, y: 591, width: 45, height: 25 },
  leftArmMuscle: { x: 348, y: 808, width: 53, height: 27 },
  rightArmMuscle: { x: 560, y: 808, width: 55, height: 27 },
  trunkMuscle: { x: 348, y: 899, width: 65, height: 28 },
  leftLegMuscle: { x: 348, y: 1002, width: 53, height: 27 },
  rightLegMuscle: { x: 560, y: 1002, width: 53, height: 27 },
};
const fieldOrder: RegionKey[] = [
  "measuredAt",
  "weight",
  "skeletalMuscleMass",
  "bodyFatPercentage",
  "fatMass",
  "leftArmMuscle",
  "rightArmMuscle",
  "leftLegMuscle",
  "rightLegMuscle",
  "trunkMuscle",
];

function crop(bitmap: ImageBitmap, region: Region): HTMLCanvasElement {
  const scaleX = bitmap.width / 1086;
  const scaleY = bitmap.height / 1536;
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(120, Math.round(region.width * 4));
  canvas.height = Math.max(80, Math.round(region.height * 4));
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("此瀏覽器無法處理報告圖片。 ");
  context.fillStyle = "#fff";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.imageSmoothingQuality = "high";
  context.drawImage(
    bitmap,
    region.x * scaleX,
    region.y * scaleY,
    region.width * scaleX,
    region.height * scaleY,
    0,
    0,
    canvas.width,
    canvas.height,
  );
  return canvas;
}

export async function recognizeFitdaysReport(
  file: File,
  offsetMinutes: number,
  onProgress: (percent: number) => void,
): Promise<OcrReport> {
  if (
    !/^image\/(png|jpeg)$/.test(file.type) &&
    !(file.type === "" && /\.(png|jpe?g)$/i.test(file.name))
  )
    throw new Error("請選擇 PNG 或 JPEG 報告圖片。");
  if (file.size > 20 * 1024 * 1024) throw new Error("圖片超過 20 MB，請選擇較小的原始報告。");
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const ratio = bitmap.width / bitmap.height;
  if (bitmap.width < 700 || bitmap.height < 990 || ratio < 0.62 || ratio > 0.8) {
    bitmap.close();
    throw new Error("圖片解析度不足、報告遭裁切，或版面不符合目前支援的繁體中文完整報告。");
  }
  let worker: Awaited<ReturnType<(typeof import("tesseract.js"))["createWorker"]>> | null = null;
  try {
    onProgress(2);
    const { createWorker, PSM } = await import("tesseract.js");
    const base = new URL("/ocr/", window.location.origin).href;
    const response = await fetch(`${base}eng.traineddata.gz`, {
      credentials: "same-origin",
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok)
      throw new Error(`OCR 語言檔載入失敗（HTTP ${response.status}）。請重新整理後重試。`);
    const languageFile = new Uint8Array(await response.arrayBuffer());
    if (languageFile[0] !== 31 || languageFile[1] !== 139)
      throw new Error("OCR 語言檔回傳內容不正確；請重新登入預覽站後重試。");
    onProgress(5);
    let rejectInitialization: (error: Error) => void = () => {};
    const initializationError = new Promise<never>((_, reject) => {
      rejectInitialization = reject;
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error("OCR 初始化逾時。請重新整理頁面後再試一次。")),
        45_000,
      );
    });
    try {
      worker = await Promise.race([
        createWorker("eng", 1, {
          workerPath: `${base}worker.min.js`,
          workerBlobURL: false,
          corePath: base,
          langPath: base.replace(/\/$/, ""),
          cachePath: "burnlog-fitdays-eng-v2",
          gzip: true,
          errorHandler: (cause) =>
            rejectInitialization(new Error(`OCR 初始化失敗：${String(cause)}`)),
        }),
        initializationError,
        timeout,
      ]);
    } finally {
      clearTimeout(timer);
    }
    onProgress(20);
    const fields = {} as Record<RegionKey, OcrField>;
    for (const [index, key] of fieldOrder.entries()) {
      await worker.setParameters({
        tessedit_pageseg_mode:
          key === "measuredAt" || key === "bodyFatPercentage" ? PSM.SINGLE_LINE : PSM.SINGLE_WORD,
        tessedit_char_whitelist: key === "measuredAt" ? "0123456789/:-" : "0123456789.kg",
      });
      const canvas = crop(bitmap, regions[key]);
      const result = await worker.recognize(canvas);
      const text = result.data.text.trim();
      const value =
        key === "measuredAt" ? parseReportTime(text, offsetMinutes) : parseReportNumber(text);
      fields[key] = {
        text,
        confidence: result.data.confidence,
        value,
        preview: canvas.toDataURL("image/png"),
      };
      onProgress(20 + Math.round(((index + 1) / fieldOrder.length) * 80));
    }
    const values = Object.fromEntries(
      fieldOrder.filter((key) => key !== "measuredAt").map((key) => [key, fields[key].value]),
    ) as ImageValues;
    return { fields, values, measuredAt: fields.measuredAt.value as string | null };
  } finally {
    bitmap.close();
    await worker?.terminate();
  }
}
