import fs from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import {
  outlineText,
  resolveOverlayFontFile
} from "./overlay-font-render.js";
import {
  clampWatermarkStyle,
  watermarkTextSize,
  type WatermarkStyle
} from "./watermark-style.js";

function escapeXml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function even(value: number): number {
  const rounded = Math.max(2, Math.round(value));
  return rounded % 2 === 0 ? rounded : rounded + 1;
}

export async function renderWatermarkPng(
  style: WatermarkStyle,
  outputPath: string
): Promise<{
  file: string;
  width: number;
  height: number;
  pad: number;
}> {
  const clamped = clampWatermarkStyle(style);
  const size = watermarkTextSize(clamped);
  const fontFile = resolveOverlayFontFile(clamped.fontFamily);
  const outlined = fontFile
    ? outlineText(clamped.text, fontFile, size.fontSize)
    : undefined;
  const width = even(Math.max(size.width, outlined?.width ?? 0));
  const height = even(
    Math.max(
      size.height,
      outlined ? outlined.ascent + outlined.descent : 0
    )
  );
  const markup = outlined?.d
    ? `<path d="${escapeXml(outlined.d)}" transform="translate(0 ${Math.round(outlined.ascent * 100) / 100})" fill="${clamped.color}"/>`
    : `<text
        x="0"
        y="${size.fontSize * 0.92}"
        font-family="${escapeXml(clamped.fontFamily)}"
        font-size="${size.fontSize}px"
        font-weight="700"
        fill="${clamped.color}"
      >${escapeXml(clamped.text)}</text>`;
  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
      ${markup}
    </svg>
  `;

  await fs.mkdir(path.dirname(outputPath), { recursive: true });
  await sharp(Buffer.from(svg)).png().toFile(outputPath);
  return {
    file: outputPath,
    width,
    height,
    pad: 0
  };
}
