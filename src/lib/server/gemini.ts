import "server-only";
import { GoogleGenAI } from "@google/genai";

/** Override with GEMINI_MODEL to try a newer Flash model without a code change. */
export const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

let client: GoogleGenAI | null = null;

/** Lazily created so `next build` works without the key present. */
export function getGemini(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new MissingKeyError();
  client ??= new GoogleGenAI({ apiKey });
  return client;
}

export class MissingKeyError extends Error {
  constructor() {
    super("GEMINI_API_KEY is not set");
  }
}
