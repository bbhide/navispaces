import localFont from "next/font/local";

// Archivo (SIL Open Font License, kept in the files' name table), cut down to what the pages use: Latin letters,
// weights 400 to 800, widths 72% to 100%. The rupee sign has a file of its own, or it would pull in all of the
// extended Latin letters. Accented letters outside the first file are drawn in the fallback font.
// next/font reads these calls at build time, so the values are written out in each.
export const archivo = localFont({
  src: "./archivo-latin.woff2", weight: "400 800", declarations: [{ prop: "font-stretch", value: "72% 100%" }],
  variable: "--font-archivo", display: "swap",
});
export const rupee = localFont({
  src: "./archivo-rupee.woff2", weight: "400 800",
  declarations: [{ prop: "font-stretch", value: "72% 100%" }, { prop: "unicode-range", value: "U+20B9" }],
  variable: "--font-rupee", display: "swap", adjustFontFallback: false,
});

/** Both variables, for the <html> element. */
export const fontClasses = `${archivo.variable} ${rupee.variable}`;
