/**
 * Reads the Excel timesheet template: rates in rows 5-6, one row per date from row 10
 * (B = date, D = shift, E = day type). An .xlsx file is a zip of XML files, read here without a library,
 * in the browser: the file never leaves the device.
 */
import { DAY_TYPES, daysInMonth, type DayType, type TimesheetDay, type TimesheetParams } from "@/lib/timesheet";

/** A spreadsheet of this size is a few dozen kilobytes; anything far bigger is not the template. */
const MAX_FILE = 2_000_000;
const MAX_PART = 8_000_000;

export type ImportedTimesheet = {
  month: string;
  days: TimesheetDay[];
  /** Base salary in major units, as typed in the file (the caller converts it to its currency). */
  baseSalary: number | null;
  params: Partial<Omit<TimesheetParams, "baseSalary">>;
};

const TYPE_WORDS: Record<string, DayType> = {
  обычный: "normal",
  праздник: "holiday",
  больничный: "sick",
  "без содержания": "unpaid",
};

async function unzip(bytes: Uint8Array, wanted: string[]): Promise<Map<string, string>> {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out = new Map<string, string>();
  // the "end of central directory" record sits at the end of the file
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 70_000); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) return out;
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const decoder = new TextDecoder();

  for (let n = 0; n < count && at + 46 <= bytes.length; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) break;
    const method = view.getUint16(at + 10, true);
    const packed = view.getUint32(at + 20, true);
    const size = view.getUint32(at + 24, true);
    const nameLength = view.getUint16(at + 28, true);
    const next = at + 46 + nameLength + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
    at = next;
    if (!wanted.includes(name) || size > MAX_PART) continue;

    const dataAt = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const data = bytes.slice(dataAt, dataAt + packed);
    if (method === 0) out.set(name, decoder.decode(data));
    else if (method === 8) {
      const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
      out.set(name, await new Response(stream).text());
    }
  }
  return out;
}

const unescapeXml = (s: string) =>
  s
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, "&");

const textOf = (xml: string) => unescapeXml([...xml.matchAll(/<t(?:\s[^>]*)?>([^<]*)<\/t>/g)].map((m) => m[1]).join(""));

function readCells(sheet: string, shared: string[]): Map<string, string | number> {
  const cells = new Map<string, string | number>();
  for (const m of sheet.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
    const ref = /\br="([A-Z]+\d+)"/.exec(m[1])?.[1];
    const body = m[2];
    if (!ref || body === undefined) continue;
    const type = /\bt="(\w+)"/.exec(m[1])?.[1];
    if (type === "inlineStr") cells.set(ref, textOf(body));
    else {
      const raw = /<v>([^<]*)<\/v>/.exec(body)?.[1];
      if (raw === undefined) continue;
      if (type === "s") cells.set(ref, shared[Number(raw)] ?? "");
      else if (type === "str") cells.set(ref, unescapeXml(raw));
      else cells.set(ref, Number(raw));
    }
  }
  return cells;
}

/** Excel counts days from 30 December 1899. */
const serialToDate = (serial: number) => new Date(Date.UTC(1899, 11, 30) + Math.round(serial) * 86_400_000);

/** Returns null when the file is not this template. */
export async function readTimesheetXlsx(bytes: Uint8Array): Promise<ImportedTimesheet | null> {
  if (bytes.length > MAX_FILE) return null;
  let parts: Map<string, string>;
  try {
    parts = await unzip(bytes, ["xl/worksheets/sheet1.xml", "xl/sharedStrings.xml"]);
  } catch {
    return null;
  }
  const sheet = parts.get("xl/worksheets/sheet1.xml");
  if (!sheet) return null;
  const shared = [...(parts.get("xl/sharedStrings.xml") ?? "").matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => textOf(m[1]));
  const cells = readCells(sheet, shared);

  const first = cells.get("B10");
  if (typeof first !== "number") return null;
  const start = serialToDate(first);
  if (start.getUTCDate() !== 1) return null;
  const month = start.toISOString().slice(0, 7);

  const days: TimesheetDay[] = [];
  for (let i = 0; i < daysInMonth(month); i++) {
    const row = 10 + i;
    const shift = cells.get(`D${row}`);
    const type = String(cells.get(`E${row}`) ?? "").trim().toLowerCase();
    days.push({
      shift: typeof shift === "string" ? shift.trim().slice(0, 40) : "",
      type: TYPE_WORDS[type] ?? DAY_TYPES[0],
    });
  }

  const num = (ref: string) => {
    const v = cells.get(ref);
    return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : undefined;
  };
  const params: ImportedTimesheet["params"] = {};
  const set = <K extends keyof ImportedTimesheet["params"]>(key: K, value: ImportedTimesheet["params"][K] | undefined) => {
    if (value !== undefined) params[key] = value;
  };
  set("coefficient", num("D5"));
  set("normHours", num("F5"));
  const lunch = num("H5");
  set("lunchMinutes", lunch === undefined ? undefined : Math.round(lunch * 60));
  set("nightMultiplier", num("J5"));
  set("holidayMultiplier", num("L5"));
  set("taxRate", num("F6"));
  set("sickHours", num("H6"));
  set("sickShare", num("J6"));

  return { month, days, baseSalary: num("B5") ?? null, params };
}
