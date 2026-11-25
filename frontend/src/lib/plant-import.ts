export type PlantInput = {
  name: string;
  company?: string;
  doeTargetCod?: string;
  plantStatus?: string;
  ratedMwacCapacityAsPerDoeFile?: number;
};

type Cell = string | number | boolean | Date | null | undefined;
const aliases = {
  name: ["plant name", "project name as per doe file"],
  company: ["developer", "company name", "company"],
  doeTargetCod: [
    "doe target cod",
    "target commercial operation date (cod) as per doe file",
  ],
  plantStatus: ["status", "plant status"],
  ratedMwacCapacityAsPerDoeFile: [
    "capacity (mwac)",
    "rated mwac capacity as per doe file",
  ],
} satisfies Record<keyof PlantInput, string[]>;

export const headers = Object.values(aliases).map((list) => list[0]);

const months = [
  "jan",
  "feb",
  "mar",
  "apr",
  "may",
  "jun",
  "jul",
  "aug",
  "sep",
  "oct",
  "nov",
  "dec",
];
function parseCod(value: Cell): string | null | undefined {
  if (value instanceof Date)
    return Number.isFinite(value.valueOf())
      ? value.toISOString().slice(0, 7)
      : undefined;
  const text = String(value ?? "").trim();
  if (!text || /^(TBD|TBA|N\/A|no data|-)$/i.test(text)) return null;
  if (/^\d{4}-(0[1-9]|1[0-2])$/.test(text)) return text;
  if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const date = new Date(text);
    return Number.isFinite(date.valueOf()) &&
      date.toISOString().slice(0, 10) === text
      ? text.slice(0, 7)
      : undefined;
  }
  const label = /^([a-z]{3})[- ](\d{4})$/i.exec(text);
  const month = label ? months.indexOf(label[1].toLowerCase()) + 1 : 0;
  return label && month
    ? label[2] + "-" + String(month).padStart(2, "0")
    : undefined;
}

export function parsePlantRows(sheet: Cell[][]) {
  const normalize = (value: Cell) =>
    String(value ?? "")
      .trim()
      .toLowerCase();
  const header = (sheet[0] ?? []).map(normalize);
  const columns = Object.entries(aliases).map(([key, names]) => ({
    key: key as keyof PlantInput,
    matches: header.flatMap((label, index) =>
      names.includes(label) ? [index] : [],
    ),
  }));
  if (!columns[0].matches.length)
    throw new Error("Row 1 needs a Plant Name column.");
  if (columns.some(({ matches }) => matches.length > 1))
    throw new Error("Use each supported column only once.");
  const mapped = Object.fromEntries(
    columns.map(({ key, matches }) => [key, matches[0]]),
  ) as Record<keyof PlantInput, number | undefined>;
  const rows: PlantInput[] = [];
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const [index, row] of sheet.slice(1).entries()) {
    if (
      row.every(
        (value) =>
          value == null || (typeof value === "string" && !value.trim()),
      )
    )
      continue;
    const read = (key: keyof PlantInput) => row[mapped[key] ?? -1];
    const text = (key: keyof PlantInput) => {
      const value = read(key);
      return typeof value === "string" || typeof value === "number"
        ? String(value).trim()
        : "";
    };
    const name = text("name"),
      company = text("company"),
      plantStatus = text("plantStatus");
    const cod = read("doeTargetCod");
    const capacity = read("ratedMwacCapacityAsPerDoeFile");
    const date = parseCod(cod);
    const number =
      typeof capacity === "number"
        ? capacity
        : /^\d+(?:\.\d+)?$/.test(text("ratedMwacCapacityAsPerDoeFile"))
          ? Number(capacity)
          : NaN;
    const key = JSON.stringify([name.toLowerCase(), company.toLowerCase()]);
    const issues: string[] = [];
    if (!name || name.length > 255)
      issues.push("plant name is required and must be at most 255 characters");
    if (company.length > 255 || plantStatus.length > 255)
      issues.push("developer and status must be at most 255 characters");
    if (date === undefined)
      issues.push(
        "use a month and year such as 2030-02 or Feb-2030 for DOE target COD",
      );
    if (
      capacity != null &&
      capacity !== "" &&
      (!Number.isFinite(number) || number < 0 || number > 2147483647)
    )
      issues.push("capacity must be a non-negative number");
    if (seen.has(key)) issues.push("duplicate plant and developer");
    seen.add(key);
    if (issues.length) errors.push(`Row ${index + 2} — ${issues.join(", ")}.`);
    else
      rows.push({
        name,
        company: company || undefined,
        plantStatus: plantStatus || undefined,
        doeTargetCod: date || undefined,
        ratedMwacCapacityAsPerDoeFile: Number.isFinite(number)
          ? number
          : undefined,
      });
    if (rows.length + errors.length > 100)
      throw new Error("Import up to 100 plants per workbook.");
  }
  if (!rows.length && !errors.length)
    throw new Error("The first worksheet has no plant records.");
  return { rows, errors };
}
