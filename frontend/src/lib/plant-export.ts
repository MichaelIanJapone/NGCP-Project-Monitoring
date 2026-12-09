import { strToU8, zipSync } from "fflate";

type Cell = string | number | Date | null | undefined;
type Sheet = { name: string; rows: Cell[][]; widths: number[]; filter?: boolean };
const spreadsheet = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const documentRelationships = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packageRelationships = "http://schemas.openxmlformats.org/package/2006/relationships";
const mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function cellXml(value: Cell) {
  if (value == null) return "<c/>";
  if (value instanceof Date) {
    const serial = (value.getTime() - Date.UTC(1899, 11, 30)) / 86_400_000;
    return Number.isFinite(serial) ? `<c s="1"><v>${serial}</v></c>` : "<c/>";
  }
  if (typeof value === "number") return `<c><v>${value}</v></c>`;
  const text = value.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "")
    .replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
  return `<c t="inlineStr"><is><t xml:space="preserve">${text}</t></is></c>`;
}

export function plantWorkbook(sheets: Sheet[]) {
  const entries = sheets.map((sheet, index) => ({
    ...sheet, number: index + 1, path: `xl/worksheets/sheet${index + 1}.xml`,
  }));
  const files: Record<string, Uint8Array> = {
    "[Content_Types].xml": strToU8(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      `<Override PartName="/xl/workbook.xml" ContentType="${mime}.main+xml"/>` +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      entries.map(({ path }) => `<Override PartName="/${path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`).join("") +
      "</Types>",
    ),
    "_rels/.rels": strToU8(`<Relationships xmlns="${packageRelationships}"><Relationship Id="rId1" Type="${documentRelationships}/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(`<workbook xmlns="${spreadsheet}" xmlns:r="${documentRelationships}"><sheets>${
      entries.map(({ name, number }) => `<sheet name="${name}" sheetId="${number}" r:id="rId${number}"/>`).join("")
    }</sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<Relationships xmlns="${packageRelationships}">${
      entries.map(({ number }) => `<Relationship Id="rId${number}" Type="${documentRelationships}/worksheet" Target="worksheets/sheet${number}.xml"/>`).join("")
    }<Relationship Id="rIdStyles" Type="${documentRelationships}/styles" Target="styles.xml"/></Relationships>`),
    "xl/styles.xml": strToU8(`<styleSheet xmlns="${spreadsheet}">
      <numFmts count="1"><numFmt numFmtId="164" formatCode="mmm yyyy"/></numFmts>
      <fonts count="1"><font><sz val="11"/><name val="Calibri"/></font></fonts>
      <fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>
      <borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>
      <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
      <cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/></cellXfs>
      <cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>
    </styleSheet>`),
  };
  for (const { path, rows, widths, filter } of entries) {
    const sheetData = rows.map(row => "<row>" + row.map(cellXml).join("") + "</row>").join("");
    const cols = widths.map((width, i) => `<col min="${i + 1}" max="${i + 1}" width="${width}" customWidth="1"/>`).join("");
    const filterXml = filter ? `<autoFilter ref="A1:${String.fromCharCode(64 + widths.length)}${rows.length}"/>` : "";
    files[path] = strToU8(`<worksheet xmlns="${spreadsheet}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><cols>${cols}</cols><sheetData>${sheetData}</sheetData>${filterXml}</worksheet>`);
  }
  return zipSync(files);
}

export function downloadPlants(sheets: Sheet[]) {
  const url = URL.createObjectURL(new Blob([plantWorkbook(sheets)], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "power-plants.xlsx";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
