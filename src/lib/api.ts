import "server-only";
import { randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { ConfigError } from "./env";
import { GraphError } from "./graph/client";
import type { FormConfig } from "./forms";

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

export function errorResponse(e: unknown, context: string) {
  if (e instanceof ConfigError) {
    console.error(`[${context}] configuration error:`, e.message);
    return json({ error: "The submission service is not configured yet. Please contact us." }, 503);
  }
  if (e instanceof GraphError) {
    console.error(`[${context}] Microsoft Graph error:`, e.status, e.code, e.message);
    if (e.status === 429 || e.status === 503) {
      return json({ error: "The document service is busy. Please wait a minute and try again." }, 503);
    }
  } else {
    console.error(`[${context}]`, e);
  }
  return json({ error: "Something went wrong while saving your submission. Please try again." }, 500);
}

export async function readJson<T>(req: Request, maxBytes: number): Promise<T | null> {
  const len = Number(req.headers.get("content-length") || 0);
  if (len > maxBytes) return null;
  const text = await req.text();
  if (text.length > maxBytes) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

const B32 = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

export function makeSubmissionId(form: FormConfig, at: Date): string {
  const ymd = at.toISOString().slice(0, 10).replaceAll("-", "");
  const rnd = Array.from(randomBytes(6), (b) => B32[b % B32.length]).join("");
  return `${form.refPrefix}-${ymd}-${rnd}`;
}

/** e.g. "2026-12-10 1432 AYN-20261210-K7P2QX" (UAE time, UTC+4). */
export function submissionFolderName(submissionId: string, at: Date): string {
  const uae = new Date(at.getTime() + 4 * 3600 * 1000).toISOString();
  return `${uae.slice(0, 10)} ${uae.slice(11, 13)}${uae.slice(14, 16)} ${submissionId}`;
}

export interface SubmissionTokenPayload extends Record<string, unknown> {
  f: string; // form id
  sid: string; // submission id
  at: number; // submitted-at (ms)
  nm: string; // supplier folder name
  sfi: string; // supplier folder id
  sfu: string; // supplier folder url
  ssi: string; // submission folder id
  ssu: string; // submission folder url
}

export interface UploadTokenPayload extends Record<string, unknown> {
  u: string; // pre-authenticated upload URL
  s: number; // file size
  sid: string;
}
