"use client";

import { useRef, useState } from "react";
import { ALLOWED_EXTENSIONS, IMAGE_EXTENSIONS, MAX_FILES_PER_SLOT, fileExtension, type DocSlot } from "@/lib/questionnaire";

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1048576) return `${(n / 1024).toFixed(0)} KB`;
  const mb = n / 1048576;
  return `${Number.isInteger(mb) ? mb : mb.toFixed(1)} MB`;
}

export default function FileSlot({
  slot,
  files,
  required,
  error,
  maxBytes,
  onChange,
}: {
  slot: DocSlot;
  files: File[];
  required: boolean;
  error?: string;
  maxBytes: number;
  onChange: (files: File[], error?: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const allowed = slot.imagesOnly ? IMAGE_EXTENSIONS : ALLOWED_EXTENSIONS;
  const single = slot.code === "STAMP";

  function add(list: FileList | null) {
    if (!list?.length) return;
    const next = single ? [] : [...files];
    const problems: string[] = [];
    for (const f of Array.from(list)) {
      if (!allowed.includes(fileExtension(f.name))) problems.push(`"${f.name}" is not an accepted file type`);
      else if (f.size === 0) problems.push(`"${f.name}" is empty`);
      else if (f.size > maxBytes) problems.push(`"${f.name}" is larger than ${formatBytes(maxBytes)}`);
      else if (!next.some((x) => x.name === f.name && x.size === f.size)) next.push(f);
    }
    const limited = next.slice(0, single ? 1 : MAX_FILES_PER_SLOT);
    if (next.length > limited.length) problems.push(`At most ${MAX_FILES_PER_SLOT} files`);
    onChange(limited, problems.join(". ") || undefined);
    if (input.current) input.current.value = "";
  }

  const id = `doc-${slot.code}`;
  return (
    <div className={`doc ${required ? "required" : ""} ${error ? "has-error" : ""}`} data-field={`doc:${slot.code}`}>
      <div className="doc-head">
        <div className="doc-title">
          {slot.code !== "STAMP" && <span className="code">{slot.code}</span>}
          {slot.label}
          {slot.article && <span className="doc-article">({slot.article})</span>}
        </div>
        {files.length ? (
          <span className="pill pill-ok">✓ {files.length} attached</span>
        ) : required ? (
          <span className="pill pill-req">Required</span>
        ) : (
          <span className="pill pill-opt">{slot.code === "STAMP" ? "Optional" : "Not required"}</span>
        )}
      </div>
      <div
        className={`drop ${over ? "over" : ""}`}
        role="button"
        tabIndex={0}
        aria-describedby={error ? `${id}-err` : undefined}
        onClick={() => input.current?.click()}
        onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && (e.preventDefault(), input.current?.click())}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          add(e.dataTransfer.files);
        }}
      >
        <strong>
          <span className="touch-only">Tap to choose </span>
          <span className="no-touch">Choose </span>
          file{single ? "" : "s"}
        </strong>
        <span className="no-touch"> or drag and drop here</span>
        <div className="hint">
          {slot.imagesOnly ? "PNG or JPG image" : "PDF, photos/scans (JPG, PNG, HEIC), Word or Excel"} · up to {formatBytes(maxBytes)} each
        </div>
        <input
          ref={input}
          id={id}
          type="file"
          hidden
          multiple={!single}
          accept={allowed.map((x) => `.${x}`).join(",")}
          onChange={(e) => add(e.target.files)}
        />
      </div>
      {files.length > 0 && (
        <ul className="files">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`}>
              <span className="name" title={f.name}>
                {f.name}
                <span className="size">{formatBytes(f.size)}</span>
              </span>
              <button type="button" className="remove" onClick={() => onChange(files.filter((_, j) => j !== i))} aria-label={`Remove ${f.name}`}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      )}
      {error && (
        <div className="error" id={`${id}-err`} role="alert">
          {error}
        </div>
      )}
    </div>
  );
}
