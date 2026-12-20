import { Anton, Archivo } from "next/font/google";

/** Title-screen display face (self-hosted by next/font: no runtime <link>, no swap flicker) */
export const anton = Anton({ weight: "400", subsets: ["latin"], variable: "--font-anton", display: "swap" });

/** Title-screen text face (variable font) */
export const archivo = Archivo({ subsets: ["latin"], variable: "--font-archivo", display: "swap" });

export const DISPLAY_FAMILY = 'var(--font-anton), Anton, Impact, "Arial Narrow Bold", sans-serif';
export const TEXT_FAMILY = 'var(--font-archivo), Archivo, "Helvetica Neue", Arial, sans-serif';
