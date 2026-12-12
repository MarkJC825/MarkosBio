export type DossierPdfSection = { heading: string; lines: string[] };

const ascii = (value: unknown) => String(value ?? "")
  .normalize("NFKD")
  .replace(/[µμ]/g, "u")
  .replace(/[–—]/g, "-")
  .replace(/[→]/g, " -> ")
  .replace(/[≤]/g, "<=")
  .replace(/[≥]/g, ">=")
  .replace(/[·•]/g, " | ")
  .replace(/[^\x20-\x7E]/g, "")
  .replace(/\s+/g, " ")
  .trim();

const escapePdf = (value: string) => value.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");

const wrap = (value: string, limit = 96) => {
  const words = ascii(value).split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    if (word.length > limit) {
      if (line) lines.push(line);
      line = "";
      for (let i = 0; i < word.length; i += limit) lines.push(word.slice(i, i + limit));
      continue;
    }
    if (!line) line = word;
    else if ((line + " " + word).length <= limit) line += " " + word;
    else { lines.push(line); line = word; }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [""];
};

export function buildDossierPdfBytes(input: {
  title: string;
  subtitle: string;
  sections: DossierPdfSection[];
}): Uint8Array {
  const pages: string[][] = [];
  let commands: string[] = [];
  let y = 794;
  const newPage = () => {
    if (commands.length) pages.push(commands);
    commands = [];
    y = 794;
  };
  const draw = (text: string, size: number, bold = false, indent = 0) => {
    const font = bold ? "F2" : "F1";
    commands.push(`BT /${font} ${size} Tf 1 0 0 1 ${44 + indent} ${y} Tm (${escapePdf(text)}) Tj ET`);
    y -= size + (bold ? 8 : 5);
  };

  draw(input.title, 19, true);
  draw(input.subtitle, 9);
  draw("Generated " + new Date().toISOString(), 8);
  y -= 8;

  for (const section of input.sections) {
    if (y < 105) newPage();
    y -= 4;
    draw(section.heading.toUpperCase(), 11, true);
    y -= 2;
    for (const raw of section.lines) {
      const isLabel = raw.startsWith("## ");
      const text = isLabel ? raw.slice(3) : raw;
      for (const line of wrap(text, isLabel ? 88 : 100)) {
        if (y < 58) newPage();
        draw(line, isLabel ? 9 : 8, isLabel, isLabel ? 5 : 10);
      }
    }
    y -= 8;
  }
  if (commands.length) pages.push(commands);

  const objects: string[] = [];
  const add = (value: string) => { objects.push(value); return objects.length; };
  add("<< /Type /Catalog /Pages 2 0 R >>");
  add("");
  const regularFont = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const boldFont = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const pageRefs: number[] = [];
  pages.forEach((pageCommands, index) => {
    const stream = pageCommands.join("\n") + `\nBT /F1 8 Tf 1 0 0 1 500 24 Tm (${index + 1} / ${pages.length}) Tj ET\n`;
    const streamId = add(`<< /Length ${stream.length} >>\nstream\n${stream}endstream`);
    const pageId = add(`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 ${regularFont} 0 R /F2 ${boldFont} 0 R >> >> /Contents ${streamId} 0 R >>`);
    pageRefs.push(pageId);
  });
  objects[1] = `<< /Type /Pages /Kids [${pageRefs.map(id => id + " 0 R").join(" ")}] /Count ${pageRefs.length} >>`;

  let pdf = "%PDF-1.4\n";
  const offsets = [0];
  objects.forEach((object, index) => {
    offsets.push(new TextEncoder().encode(pdf).length);
    pdf += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xrefOffset = new TextEncoder().encode(pdf).length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  offsets.slice(1).forEach(offset => { pdf += String(offset).padStart(10, "0") + " 00000 n \n"; });
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;

  return new TextEncoder().encode(pdf);
}

export function downloadDossierPdf(input: {
  title: string;
  subtitle: string;
  filename: string;
  sections: DossierPdfSection[];
}) {
  const bytes = buildDossierPdfBytes(input);
  const blob = new Blob([bytes.slice().buffer as ArrayBuffer], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = input.filename.endsWith(".pdf") ? input.filename : input.filename + ".pdf";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}
