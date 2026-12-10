"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { FormConfig } from "@/lib/forms";
import { FIELD_MAP, brandText, type Errors, type SupplierData } from "@/lib/questionnaire";

export interface FormCtxValue {
  form: FormConfig;
  data: SupplierData;
  errors: Errors;
  set: <K extends keyof SupplierData>(key: K, value: SupplierData[K]) => void;
}

export const FormCtx = createContext<FormCtxValue | null>(null);

export function useFormCtx(): FormCtxValue {
  const ctx = useContext(FormCtx);
  if (!ctx) throw new Error("FormCtx missing");
  return ctx;
}

export function Label({ code, tag, text, htmlFor, as = "label" }: { code?: string; tag?: string; text: string; htmlFor?: string; as?: "label" | "span" }) {
  const content = (
    <>
      {code && <span className="code">{code}</span>}
      {text}
      {tag && <span className={`tag tag-${tag}`}>{tag === "M" ? "Required" : "If applicable"}</span>}
    </>
  );
  return as === "label" ? (
    <label className="label" htmlFor={htmlFor}>
      {content}
    </label>
  ) : (
    <span className="label">{content}</span>
  );
}

/**
 * Renders one questionnaire field from its definition in questionnaire.ts.
 */
export function Q({
  k,
  className = "",
  hint,
  extra,
  labelOverride,
}: {
  k: keyof SupplierData;
  className?: string;
  hint?: ReactNode;
  extra?: ReactNode;
  labelOverride?: string;
}) {
  const { form, data, errors, set } = useFormCtx();
  const def = FIELD_MAP[k];
  const id = `f-${k}`;
  const error = errors[k];
  const label = brandText(labelOverride ?? def.label, form);
  const hintText = hint ?? (def.hint ? brandText(def.hint, form) : undefined);
  const describedBy = [error ? `${id}-err` : "", hintText ? `${id}-hint` : ""].filter(Boolean).join(" ") || undefined;
  const value = data[k];

  let control: ReactNode;
  switch (def.kind) {
    case "textarea":
      control = (
        <textarea
          id={id}
          className="textarea"
          value={value as string}
          maxLength={def.max}
          placeholder={def.placeholder}
          aria-invalid={!!error}
          aria-describedby={describedBy}
          onChange={(e) => set(k, e.target.value as never)}
        />
      );
      break;
    case "choice":
      control = (
        <div
          className={`choices ${def.options!.length === 2 && def.options!.every((o) => brandText(o.label, form).length <= 12) ? "choices-pair" : ""}`}
          role="radiogroup" aria-labelledby={`${id}-label`} aria-describedby={describedBy}>
          {def.options!.map((o) => (
            <label key={o.value} className="choice">
              <input type="radio" name={id} value={o.value} checked={value === o.value} onChange={() => set(k, o.value as never)} />
              {brandText(o.label, form)}
            </label>
          ))}
        </div>
      );
      break;
    case "check":
      control = (
        <label className="check">
          <input id={id} type="checkbox" checked={value as boolean} aria-describedby={describedBy} onChange={(e) => set(k, e.target.checked as never)} />
          <span>{label}</span>
        </label>
      );
      break;
    default: {
      const type = def.kind === "number" ? "text" : def.kind;
      control = (
        <input
          id={id}
          className="input"
          type={type}
          inputMode={def.kind === "number" ? "decimal" : def.kind === "tel" ? "tel" : undefined}
          autoComplete={def.kind === "email" ? "email" : def.kind === "tel" ? "tel" : "off"}
          value={value as string}
          maxLength={def.max}
          placeholder={def.placeholder}
          aria-invalid={!!error}
          aria-describedby={describedBy}
          onChange={(e) => set(k, e.target.value as never)}
        />
      );
    }
  }

  return (
    <div className={`field ${error ? "has-error" : ""} ${className}`} data-field={k}>
      {def.kind === "check" ? (
        def.code && <Label code={def.code} tag={def.tag} text="" as="span" />
      ) : def.kind === "choice" ? (
        <span id={`${id}-label`}>
          <Label code={def.code} tag={def.tag} text={label} as="span" />
        </span>
      ) : (
        <Label code={def.code} tag={def.tag} text={label} htmlFor={id} />
      )}
      {control}
      {extra}
      {hintText && !error && (
        <div className="hint" id={`${id}-hint`}>
          {hintText}
        </div>
      )}
      {error && (
        <div className="error" id={`${id}-err`} role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

export function Section({ title, article, children, note }: { title: string; article?: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section className="card">
      <div className="section-head">
        <h2>{title}</h2>
        {article && <span>{article}</span>}
      </div>
      <div className="section-body">
        {note && <div className="note">{note}</div>}
        {children}
      </div>
    </section>
  );
}
