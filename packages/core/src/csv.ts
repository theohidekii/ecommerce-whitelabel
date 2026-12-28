/** Planilhas em CSV, no formato que o Excel em português abre direto. */

const NUMBER = /^-?\d+([.,]\d+)?$/;

/** Separador `;`, com BOM. Texto que o Excel leria como fórmula ganha um apóstrofo. */
export function toCsv(rows: (string | number | null)[][]) {
  const cell = (value: string | number | null) => {
    let text = value === null ? "" : String(value);
    if (/^[=+\-@\t\r]/.test(text) && !NUMBER.test(text)) text = `'${text}`;
    return /[;,"\n\r]/.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
  };
  return `\uFEFF${rows.map((row) => row.map(cell).join(";")).join("\r\n")}\r\n`;
}

/** Aceita `;` ou `,` (o que aparecer no cabeçalho) e campos entre aspas. */
export function parseCsv(input: string): string[][] {
  const text = input.replace(/^\uFEFF/, "");
  const header = text.slice(0, text.search(/\r?\n/) >>> 0);
  const separator = header.includes(";") ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let value = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (quoted) {
      if (char !== '"') value += char;
      else if (text[i + 1] === '"') value += text[++i];
      else quoted = false;
    } else if (char === '"' && value === "") quoted = true;
    else if (char === separator) {
      row.push(value);
      value = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[i + 1] === "\n") i++;
      row.push(value);
      rows.push(row);
      row = [];
      value = "";
    } else value += char;
  }
  if (value !== "" || row.length > 0) rows.push([...row, value]);
  // Desfaz a proteção de toCsv: um apóstrofo antes de = + - @ não faz parte do texto.
  return rows
    .filter((cells) => cells.some((cell) => cell.trim() !== ""))
    .map((cells) => cells.map((cell) => (/^'[=+\-@\t\r]/.test(cell) ? cell.slice(1) : cell)));
}
