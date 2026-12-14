import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import { readTimesheetXlsx } from "@/lib/timesheet-xlsx";

/** A minimal zip (deflated entries), enough to build a test spreadsheet. */
function zip(files: Record<string, string>): Uint8Array {
  const chunks: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const nameBytes = Buffer.from(name);
    const data = deflateRawSync(Buffer.from(content));
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(8, 8);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(Buffer.byteLength(content), 22);
    local.writeUInt16LE(nameBytes.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(8, 10);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(Buffer.byteLength(content), 24);
    central.writeUInt16LE(nameBytes.length, 28);
    central.writeUInt32LE(offset, 42);
    chunks.push(local, nameBytes, data);
    directory.push(central, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const size = directory.reduce((s, b) => s + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(size, 12);
  end.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...chunks, ...directory, end]));
}

const serial = (iso: string) => (Date.parse(iso) - Date.UTC(1899, 11, 30)) / 86_400_000;

const sheet = `<worksheet><sheetData>
<row r="5"><c r="B5"><v>5000</v></c><c r="D5"><v>1.25</v></c><c r="F5"><v>160</v></c><c r="H5"><v>1</v></c><c r="J5"><v>1.5</v></c><c r="L5"><v>2</v></c></row>
<row r="6"><c r="F6"><v>0.1</v></c><c r="H6"><v>8</v></c><c r="J6"><v>0.6</v></c></row>
<row r="10"><c r="B10"><v>${serial("2026-12-01")}</v></c><c r="D10" t="s"><v>0</v></c><c r="E10" t="s"><v>1</v></c></row>
<row r="11"><c r="B11"><v>${serial("2026-12-02")}</v></c><c r="D11" t="inlineStr"><is><t>21:00-09:00 / 01:00</t></is></c><c r="E11" t="s"><v>2</v></c></row>
<row r="12"><c r="D12"/><c r="E12" t="str"><v>Больничный</v></c></row>
</sheetData></worksheet>`;
const strings = `<sst><si><t>16:00-02:00</t></si><si><t>Обычный</t></si><si><r><t>Празд</t></r><r><t>ник</t></r></si></sst>`;
const file = zip({ "xl/worksheets/sheet1.xml": sheet, "xl/sharedStrings.xml": strings });

describe("reading the Excel timesheet", () => {
  it("takes the month, the shifts, the day types and the rates", async () => {
    const r = (await readTimesheetXlsx(file))!;
    expect(r.month).toBe("2026-12");
    expect(r.days).toHaveLength(31);
    expect(r.days[0]).toEqual({ shift: "16:00-02:00", type: "normal" });
    expect(r.days[1]).toEqual({ shift: "21:00-09:00 / 01:00", type: "holiday" });
    expect(r.days[2]).toEqual({ shift: "", type: "sick" });
    expect(r.days[30]).toEqual({ shift: "", type: "normal" });
    expect(r.baseSalary).toBe(5000);
    expect(r.params).toEqual({ coefficient: 1.25, normHours: 160, lunchMinutes: 60, nightMultiplier: 1.5, holidayMultiplier: 2, taxRate: 0.1, sickHours: 8, sickShare: 0.6 });
  });

  it("refuses anything that is not the template", async () => {
    expect(await readTimesheetXlsx(new TextEncoder().encode("date,shift\n1,16-03"))).toBeNull();
    expect(await readTimesheetXlsx(new Uint8Array(0))).toBeNull();
    expect(await readTimesheetXlsx(new Uint8Array(3_000_000))).toBeNull();
    expect(await readTimesheetXlsx(zip({ "xl/worksheets/sheet1.xml": "<worksheet/>" }))).toBeNull();
    expect(await readTimesheetXlsx(zip({ "other.txt": "hello" }))).toBeNull();
  });
});
