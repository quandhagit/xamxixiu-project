import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { OVERLAY_FONTS } from "./overlay-fonts.js";
import { getRuntimeRoot } from "./binaries.js";

const require = createRequire(import.meta.url);

interface GlyphPath {
  scale(x: number, y: number): GlyphPath;
  translate(x: number, y: number): GlyphPath;
  toSVG(): string;
}

interface LaidGlyph {
  path: GlyphPath;
}

interface GlyphPosition {
  xOffset: number;
  yOffset: number;
  xAdvance: number;
}

interface LaidText {
  glyphs: LaidGlyph[];
  positions: GlyphPosition[];
}

interface OpenTypeFont {
  unitsPerEm: number;
  ascent: number;
  descent: number;
  layout(text: string): LaidText;
}

const fontkit = require("fontkit") as {
  openSync(file: string): OpenTypeFont;
};

const fontCache = new Map<string, OpenTypeFont>();

function resourcesRoot(): string | undefined {
  const value = (process as NodeJS.Process & {
    resourcesPath?: string;
  }).resourcesPath;
  return typeof value === "string" && value.length > 0
    ? value
    : undefined;
}

export function resolveOverlayFontsDirectory(): string | undefined {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const resources = resourcesRoot();
  const candidates = [
    resources ? path.join(resources, "fonts") : undefined,
    path.join(getRuntimeRoot(), "renderer", "public", "fonts"),
    path.resolve(here, "../renderer/public/fonts"),
    path.resolve(here, "../../renderer/public/fonts")
  ];
  for (const candidate of candidates) {
    if (!candidate) {
      continue;
    }
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isDirectory()) {
        const sample = path.join(candidate, "BeVietnamPro-Bold.ttf");
        if (fs.existsSync(sample)) {
          return candidate;
        }
      }
    } catch {
      // Try the next location.
    }
  }
  return undefined;
}

export function resolveOverlayFontFile(
  fontFamily: string
): string | undefined {
  const font = OVERLAY_FONTS.find(
    (item) => item.css === fontFamily && item.file
  );
  const directory = resolveOverlayFontsDirectory();
  if (!font?.file || !directory) {
    return undefined;
  }
  const file = path.join(directory, font.file);
  return fs.existsSync(file) ? file : undefined;
}

function loadFont(file: string): OpenTypeFont | undefined {
  const cached = fontCache.get(file);
  if (cached) {
    return cached;
  }
  try {
    const font = fontkit.openSync(file);
    fontCache.set(file, font);
    return font;
  } catch {
    return undefined;
  }
}

export interface OutlinedText {
  d: string;
  width: number;
  ascent: number;
  descent: number;
}

/** Glyph outlines in font units scaled so the baseline sits on y = 0. */
export function outlineText(
  text: string,
  fontFile: string,
  fontSize: number
): OutlinedText | undefined {
  if (!text || !Number.isFinite(fontSize) || fontSize <= 0) {
    return undefined;
  }
  const font = loadFont(fontFile);
  if (!font || !font.unitsPerEm) {
    return undefined;
  }
  const scale = fontSize / font.unitsPerEm;
  const run = font.layout(text);
  let cursor = 0;
  const commands: string[] = [];
  for (let index = 0; index < run.glyphs.length; index += 1) {
    const glyph = run.glyphs[index];
    const position = run.positions[index];
    if (!glyph || !position) {
      continue;
    }
    const x = cursor + position.xOffset * scale;
    const y = -(position.yOffset * scale);
    const path = glyph.path.scale(scale, -scale).translate(x, y).toSVG();
    if (path) {
      commands.push(path);
    }
    cursor += position.xAdvance * scale;
  }
  const ascent = Math.max(0, font.ascent * scale);
  const descent = Math.max(0, -font.descent * scale);
  return {
    d: commands.join(" "),
    width: Math.max(0, cursor),
    ascent,
    descent
  };
}
