export interface OverlayFont {
  label: string;
  family: string;
  css: string;
  file?: string;
  group: "Sans" | "Serif" | "Viết tay" | "Hệ thống";
}

function stack(
  family: string,
  generic: "sans-serif" | "serif" | "cursive"
): string {
  return `"${family}", ${generic}`;
}

export const OVERLAY_FONT_GROUPS = [
  "Sans",
  "Serif",
  "Viết tay",
  "Hệ thống"
] as const;

/**
 * Faces the title card and watermark can use.
 * Bundled files are SIL OFL fonts with Vietnamese glyphs, weight 700.
 * System faces stay so older projects keep their saved font.
 */
export const OVERLAY_FONTS: readonly OverlayFont[] = [
  { label: "Be Vietnam Pro", family: "Be Vietnam Pro", css: stack("Be Vietnam Pro", "sans-serif"), file: "BeVietnamPro-Bold.ttf", group: "Sans" },
  { label: "Roboto", family: "Roboto", css: "Roboto, Arial, sans-serif", file: "Roboto-Bold.ttf", group: "Sans" },
  { label: "Inter", family: "Inter", css: stack("Inter", "sans-serif"), file: "Inter-Bold.ttf", group: "Sans" },
  { label: "Nunito", family: "Nunito", css: stack("Nunito", "sans-serif"), file: "Nunito-Bold.ttf", group: "Sans" },
  { label: "Montserrat", family: "Montserrat", css: stack("Montserrat", "sans-serif"), file: "Montserrat-Bold.ttf", group: "Sans" },
  { label: "Open Sans", family: "Open Sans", css: stack("Open Sans", "sans-serif"), file: "OpenSans-Bold.ttf", group: "Sans" },
  { label: "Noto Sans", family: "Noto Sans", css: stack("Noto Sans", "sans-serif"), file: "NotoSans-Bold.ttf", group: "Sans" },
  { label: "Source Sans 3", family: "Source Sans 3", css: stack("Source Sans 3", "sans-serif"), file: "SourceSans3-Bold.ttf", group: "Sans" },
  { label: "Quicksand", family: "Quicksand", css: stack("Quicksand", "sans-serif"), file: "Quicksand-Bold.ttf", group: "Sans" },
  { label: "Comfortaa", family: "Comfortaa", css: stack("Comfortaa", "sans-serif"), file: "Comfortaa-Bold.ttf", group: "Sans" },
  { label: "Lexend", family: "Lexend", css: stack("Lexend", "sans-serif"), file: "Lexend-Bold.ttf", group: "Sans" },
  { label: "Manrope", family: "Manrope", css: stack("Manrope", "sans-serif"), file: "Manrope-Bold.ttf", group: "Sans" },
  { label: "Mulish", family: "Mulish", css: stack("Mulish", "sans-serif"), file: "Mulish-Bold.ttf", group: "Sans" },
  { label: "Barlow", family: "Barlow", css: stack("Barlow", "sans-serif"), file: "Barlow-Bold.ttf", group: "Sans" },
  { label: "Fira Sans", family: "Fira Sans", css: stack("Fira Sans", "sans-serif"), file: "FiraSans-Bold.ttf", group: "Sans" },
  { label: "IBM Plex Sans", family: "IBM Plex Sans", css: stack("IBM Plex Sans", "sans-serif"), file: "IBMPlexSans-Bold.ttf", group: "Sans" },
  { label: "Exo 2", family: "Exo 2", css: stack("Exo 2", "sans-serif"), file: "Exo2-Bold.ttf", group: "Sans" },
  { label: "Josefin Sans", family: "Josefin Sans", css: stack("Josefin Sans", "sans-serif"), file: "JosefinSans-Bold.ttf", group: "Sans" },
  { label: "Oswald", family: "Oswald", css: stack("Oswald", "sans-serif"), file: "Oswald-Bold.ttf", group: "Sans" },
  { label: "Raleway", family: "Raleway", css: stack("Raleway", "sans-serif"), file: "Raleway-Bold.ttf", group: "Sans" },
  { label: "Baloo 2", family: "Baloo 2", css: stack("Baloo 2", "sans-serif"), file: "Baloo2-Bold.ttf", group: "Sans" },
  { label: "Chakra Petch", family: "Chakra Petch", css: stack("Chakra Petch", "sans-serif"), file: "ChakraPetch-Bold.ttf", group: "Sans" },
  { label: "Prompt", family: "Prompt", css: stack("Prompt", "sans-serif"), file: "Prompt-Bold.ttf", group: "Sans" },
  { label: "Sarabun", family: "Sarabun", css: stack("Sarabun", "sans-serif"), file: "Sarabun-Bold.ttf", group: "Sans" },
  { label: "Playfair Display", family: "Playfair Display", css: stack("Playfair Display", "serif"), file: "PlayfairDisplay-Bold.ttf", group: "Serif" },
  { label: "Merriweather", family: "Merriweather", css: stack("Merriweather", "serif"), file: "Merriweather-Bold.ttf", group: "Serif" },
  { label: "Lora", family: "Lora", css: stack("Lora", "serif"), file: "Lora-Bold.ttf", group: "Serif" },
  { label: "Noto Serif", family: "Noto Serif", css: stack("Noto Serif", "serif"), file: "NotoSerif-Bold.ttf", group: "Serif" },
  { label: "Bitter", family: "Bitter", css: stack("Bitter", "serif"), file: "Bitter-Bold.ttf", group: "Serif" },
  { label: "Spectral", family: "Spectral", css: stack("Spectral", "serif"), file: "Spectral-Bold.ttf", group: "Serif" },
  { label: "Crimson Pro", family: "Crimson Pro", css: stack("Crimson Pro", "serif"), file: "CrimsonPro-Bold.ttf", group: "Serif" },
  { label: "Pacifico", family: "Pacifico", css: stack("Pacifico", "cursive"), file: "Pacifico-Regular.ttf", group: "Viết tay" },
  { label: "Dancing Script", family: "Dancing Script", css: stack("Dancing Script", "cursive"), file: "DancingScript-Bold.ttf", group: "Viết tay" },
  { label: "Patrick Hand", family: "Patrick Hand", css: stack("Patrick Hand", "cursive"), file: "PatrickHand-Regular.ttf", group: "Viết tay" },
  { label: "Itim", family: "Itim", css: stack("Itim", "cursive"), file: "Itim-Regular.ttf", group: "Viết tay" },
  { label: "Rowdies", family: "Rowdies", css: stack("Rowdies", "cursive"), file: "Rowdies-Bold.ttf", group: "Viết tay" },
  { label: "Paytone One", family: "Paytone One", css: stack("Paytone One", "cursive"), file: "PaytoneOne-Regular.ttf", group: "Viết tay" },
  { label: "Arial", family: "Arial", css: "Arial, sans-serif", group: "Hệ thống" },
  { label: "Segoe UI", family: "Segoe UI", css: '"Segoe UI", sans-serif', group: "Hệ thống" },
  { label: "Verdana", family: "Verdana", css: "Verdana, sans-serif", group: "Hệ thống" },
  { label: "Tahoma", family: "Tahoma", css: "Tahoma, sans-serif", group: "Hệ thống" },
  { label: "Times New Roman", family: "Times New Roman", css: '"Times New Roman", Times, serif', group: "Hệ thống" },
  { label: "Georgia", family: "Georgia", css: "Georgia, serif", group: "Hệ thống" },
  { label: "Impact", family: "Impact", css: "Impact, sans-serif", group: "Hệ thống" }
];

export function overlayFontFaceCss(directory = "fonts"): string {
  return OVERLAY_FONTS
    .filter((font) => font.file)
    .map((font) => {
      const href = `${directory}/${font.file}`;
      return `@font-face{font-family:${JSON.stringify(font.family)};src:url("${href}") format("truetype");font-weight:700;font-style:normal;font-display:swap;}`;
    })
    .join("");
}
