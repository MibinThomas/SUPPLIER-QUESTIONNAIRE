"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { FormConfig } from "@/lib/forms";
import {
  DOC_SLOTS,
  ENHANCED_THRESHOLD,
  FIELDS,
  FIELD_MAP,
  SECTIONS,
  brandText,
  declarationText,
  displayValue,
  emptySupplierData,
  isDocRequired,
  isFieldApplicable,
  normalizeSupplierData,
  parseAmount,
  validateDocuments,
  validateSupplierData,
  type DocCode,
  type Errors,
  type SectionId,
  type SupplierData,
} from "@/lib/questionnaire";
import { SubmitError, postJson, uploadFileInChunks } from "@/lib/upload-client";
import { FormCtx, Label, Q, Section } from "./Controls";
import FileSlot, { formatBytes } from "./FileSlot";
import SignaturePad from "./SignaturePad";

const STEPS: { title: string; sections: SectionId[] }[] = [
  { title: "Supplier", sections: ["H", "A"] },
  { title: "Supply", sections: ["B"] },
  { title: "Risk & verification", sections: ["C", "D"] },
  { title: "Documents", sections: ["E"] },
  { title: "Review & sign", sections: ["F"] },
];

type Phase = "idle" | "starting" | "uploading" | "finalizing" | "error";

function sectionOf(key: string): SectionId {
  if (key.startsWith("doc:")) return "E";
  if (key === "signature") return "F";
  return FIELD_MAP[key as keyof SupplierData]?.section ?? "H";
}

function stepOf(key: string): number {
  const s = sectionOf(key);
  return STEPS.findIndex((st) => st.sections.includes(s));
}

export default function SupplierForm({ form, maxFileMb = 50, initialStep = 0 }: { form: FormConfig; maxFileMb?: number; initialStep?: number }) {
  const maxFileBytes = maxFileMb * 1024 * 1024;
  const draftKey = `supplier-questionnaire:${form.id}:v1`;
  const [data, setData] = useState<SupplierData>(emptySupplierData);
  const [files, setFiles] = useState<Partial<Record<DocCode, File[]>>>({});
  const [fileErrors, setFileErrors] = useState<Errors>({});
  const [serverErrors, setServerErrors] = useState<Errors>({});
  const [signature, setSignature] = useState<string | null>(null);
  const [step, setStep] = useState(initialStep);
  const [attempted, setAttempted] = useState<Set<number>>(new Set());
  const [phase, setPhase] = useState<Phase>("idle");
  const [message, setMessage] = useState("");
  const [progress, setProgress] = useState({ sent: 0, total: 0 });
  const [result, setResult] = useState<{ submissionId: string; submittedAt: string } | null>(null);
  const [honeypot, setHoneypot] = useState("");
  const [loaded, setLoaded] = useState(false);
  const topRef = useRef<HTMLDivElement>(null);

  /* ---------- Draft persistence & prefill ---------- */

  useEffect(() => {
    try {
      const raw = localStorage.getItem(draftKey);
      const params = new URLSearchParams(window.location.search);
      const base = raw ? normalizeSupplierData({ ...emptySupplierData(), ...JSON.parse(raw) }) : emptySupplierData();
      if (!base.date) base.date = emptySupplierData().date;
      if (!base.fDate) base.fDate = emptySupplierData().fDate;
      const ref = params.get("ref") ?? params.get("po");
      if (ref && !base.ourReference) base.ourReference = ref.slice(0, 120);
      const name = params.get("supplier");
      if (name && !base.supplierName) base.supplierName = base.a1LegalName = name.slice(0, 200);
      setData(base);
    } catch {
      /* ignore corrupt drafts */
    }
    setLoaded(true);
  }, [draftKey]);

  useEffect(() => {
    if (!loaded || result) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(draftKey, JSON.stringify(data));
      } catch {
        /* storage full / disabled */
      }
    }, 400);
    return () => clearTimeout(t);
  }, [data, draftKey, loaded, result]);

  const dirty = useMemo(() => {
    const empty = emptySupplierData();
    return FIELDS.some((f) => f.kind !== "date" && data[f.key] !== empty[f.key]);
  }, [data]);
  useEffect(() => {
    if (!dirty || result) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, result]);

  /* ---------- Field updates (with convenience mirroring) ---------- */

  const set = useCallback(<K extends keyof SupplierData>(key: K, value: SupplierData[K]) => {
    setData((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "supplierName" && (!prev.a1LegalName || prev.a1LegalName === prev.supplierName)) next.a1LegalName = value as string;
      if (key === "a9RepName" && (!prev.fName || prev.fName === prev.a9RepName)) next.fName = value as string;
      if (key === "a9RepPosition" && (!prev.fPosition || prev.fPosition === prev.a9RepPosition)) next.fPosition = value as string;
      if (key === "c1Changes" && /^\d{1,3}$/.test(String(value).trim())) next.c2MoreThanTwo = Number(value) > 2 ? "yes" : "no";
      return next;
    });
    setServerErrors((prev) => {
      if (!(key in prev)) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  }, []);

  /* ---------- Validation ---------- */

  const counts = useMemo(() => {
    const c: Partial<Record<DocCode, number>> = {};
    for (const [k, v] of Object.entries(files)) c[k as DocCode] = v?.length ?? 0;
    return c;
  }, [files]);

  const allErrors = useMemo<Errors>(() => {
    const e: Errors = { ...validateSupplierData(data), ...validateDocuments(data, counts), ...fileErrors, ...serverErrors };
    if (!signature) e.signature = "Please sign the declaration";
    for (const k of Object.keys(e)) if (!e[k]) delete e[k];
    return e;
  }, [data, counts, fileErrors, serverErrors, signature]);

  const errorsForStep = useCallback(
    (i: number) => Object.fromEntries(Object.entries(allErrors).filter(([k]) => stepOf(k) === i)) as Errors,
    [allErrors],
  );

  const visibleErrors = useMemo<Errors>(() => {
    const e: Errors = {};
    for (const [k, v] of Object.entries(allErrors)) if (attempted.has(stepOf(k)) || k in serverErrors) e[k] = v;
    return e;
  }, [allErrors, attempted, serverErrors]);

  const scrollToFirstError = (errs: Errors) => {
    requestAnimationFrame(() => {
      const first = Object.keys(errs)[0];
      const el = first ? document.querySelector(`[data-field="${CSS.escape(first)}"]`) : null;
      (el ?? topRef.current)?.scrollIntoView({ behavior: "smooth", block: "center" });
      (el?.querySelector("input,textarea,[role=button]") as HTMLElement | null)?.focus({ preventScroll: true });
    });
  };

  const goTo = (i: number) => {
    setStep(i);
    requestAnimationFrame(() => topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
  };

  const next = () => {
    setAttempted((s) => new Set(s).add(step));
    const errs = errorsForStep(step);
    if (Object.keys(errs).length) return scrollToFirstError(errs);
    goTo(step + 1);
  };

  /* ---------- Submit ---------- */

  async function submit() {
    setAttempted(new Set(STEPS.map((_, i) => i)));
    const firstBad = STEPS.findIndex((_, i) => Object.keys(errorsForStep(i)).length);
    if (firstBad >= 0) {
      setStep(firstBad);
      return scrollToFirstError(errorsForStep(firstBad));
    }

    const list = DOC_SLOTS.flatMap((s) => (files[s.code] ?? []).map((file) => ({ code: s.code, file })));
    const total = list.reduce((n, x) => n + x.file.size, 0);
    setMessage("");
    setPhase("starting");
    setProgress({ sent: 0, total });

    try {
      const start = await postJson<{ submissionId: string; submissionToken: string; uploads: { index: number; uploadToken: string }[] }>(
        "/api/submit/start",
        { formId: form.id, data, files: list.map((x) => ({ code: x.code, name: x.file.name, size: x.file.size })), website: honeypot },
      );

      setPhase("uploading");
      const sent = new Array<number>(list.length).fill(0);
      const queue = list.map((x, i) => ({ ...x, i }));
      await Promise.all(
        Array.from({ length: Math.min(3, queue.length) }, async () => {
          for (let item = queue.shift(); item; item = queue.shift()) {
            const token = start.uploads.find((u) => u.index === item.i)?.uploadToken;
            if (!token) throw new SubmitError("Upload could not be prepared. Please try again.");
            const idx = item.i;
            await uploadFileInChunks(item.file, token, (b) => {
              sent[idx] = b;
              setProgress({ sent: sent.reduce((a, c) => a + c, 0), total });
            });
          }
        }),
      );

      setPhase("finalizing");
      const done = await postJson<{ submissionId: string; submittedAt: string }>("/api/submit/complete", {
        submissionToken: start.submissionToken,
        formId: form.id,
        data,
        signature,
      });
      localStorage.removeItem(draftKey);
      setResult(done);
      setPhase("idle");
      requestAnimationFrame(() => window.scrollTo({ top: 0, behavior: "smooth" }));
    } catch (e) {
      const err = e instanceof SubmitError ? e : new SubmitError("We could not reach the server. Please check your connection and try again.");
      setPhase("error");
      setMessage(err.message);
      if (err.errors && Object.keys(err.errors).length) {
        setServerErrors(err.errors);
        const first = Object.keys(err.errors)[0];
        setStep(stepOf(first));
        scrollToFirstError(err.errors);
      } else {
        requestAnimationFrame(() => topRef.current?.scrollIntoView({ behavior: "smooth" }));
      }
    }
  }

  function reset() {
    setData(emptySupplierData());
    setFiles({});
    setSignature(null);
    setAttempted(new Set());
    setServerErrors({});
    setFileErrors({});
    setResult(null);
    setStep(0);
  }

  /* ---------- Render ---------- */

  if (result) {
    return (
      <div className="card success">
        <div className="tick" aria-hidden>
          ✓
        </div>
        <h2 style={{ margin: "0 0 6px" }}>Thank you – your questionnaire has been submitted</h2>
        <p style={{ color: "var(--muted)", margin: 0 }}>Your submission reference is</p>
        <div className="ref">{result.submissionId}</div>
        <p style={{ color: "var(--muted)", maxWidth: 520, margin: "0 auto 20px" }}>
          {form.companyName} has received your information and documents. Please quote this reference in any correspondence.
          We will contact the authorised representative if anything further is needed.
        </p>
        <button className="btn btn-secondary" onClick={reset} type="button">
          Submit another questionnaire
        </button>
      </div>
    );
  }

  const busy = phase === "starting" || phase === "uploading" || phase === "finalizing";
  const pct = progress.total ? Math.round((progress.sent / progress.total) * 100) : 0;
  const estTotal = parseAmount(data.b10EstimatedTotal) ?? 0;

  return (
    <FormCtx.Provider value={{ form, data, errors: visibleErrors, set }}>
      <div ref={topRef} style={{ scrollMarginTop: 16 }} />

      <ol className="stepper" aria-label="Progress">
        {STEPS.map((s, i) => (
          <li key={s.title} className={i === step ? "current" : i < step ? "done" : ""}>
            <button type="button" onClick={() => goTo(i)} disabled={busy} aria-current={i === step ? "step" : undefined}>
              <span className="bar" />
              <span className="step-label">
                {i + 1}. {s.title}
              </span>
            </button>
          </li>
        ))}
      </ol>
      <p className="step-mobile" aria-hidden>
        Step {step + 1} of {STEPS.length} · <strong>{STEPS[step].title}</strong>
      </p>

      {phase === "error" && message && (
        <div className="alert" role="alert">
          {message}
        </div>
      )}

      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          if (step < STEPS.length - 1) next();
          else void submit();
        }}
      >
        {/* Honeypot – hidden from people, catches naive bots */}
        <div className="sr-only" aria-hidden>
          <label>
            Website <input tabIndex={-1} autoComplete="off" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} />
          </label>
        </div>

        {step === 0 && (
          <>
            <div className="note">
              Collected to meet <strong>FTA Decision No. 13 of 2026</strong> (verification of the validity and integrity of supplies
              before input tax is deducted; effective 1 October 2026). Fields marked <strong>Required</strong> are mandatory for all
              suppliers; <strong>If applicable</strong> fields depend on your answers. You will be asked to upload supporting documents in
              step 4.
            </div>
            <Section title="Questionnaire details">
              <div className="grid grid-3">
                <Q k="supplierName" />
                <Q k="date" />
                <Q k="ourReference" />
              </div>
            </Section>
            <Section title="A. Supplier identification" article="Art. 3 – supplier">
              <div className="grid">
                <Q k="a1LegalName" className="full" />
                <Q k="a2LegalForm" className="full" />
                <Q k="a3LicenceNo" />
                <Q k="a3IssuingAuthority" />
                <Q k="a4RegisteredAddress" />
                <Q
                  k="a5OperatingAddress"
                  extra={
                    <button type="button" className="inline-btn" style={{ marginTop: 6 }} onClick={() => set("a5OperatingAddress", data.a4RegisteredAddress)}>
                      Same as registered address
                    </button>
                  }
                />
                <Q k="a6BusinessActivity" className="full" />
                <Q k="a7VatRegistered" />
                {data.a7VatRegistered === "yes" ? <Q k="a8Trn" /> : <div />}
                <Q k="a9RepName" />
                <Q k="a9RepPosition" />
                <Q k="a10RepPhone" />
                <Q k="a11RepEmail" />
                <Q k="a12RepAuthorised" className="full" />
              </div>
            </Section>
          </>
        )}

        {step === 1 && (
          <Section title="B. Supply information" article="Art. 4 – supply">
            <div className="grid">
              <Q k="b0SupplyType" className="full" />
              <Q k="b1Description" className="full" />
              <Q k="b2Purpose" className="full" />
              <Q k="b3Role" className="full" />
              {data.b3Role === "intermediary" && <Q k="b4SourceSupplier" className="full" />}
              {isFieldApplicable("b5Origin", data) && (
                <>
                  <Q k="b5Origin" />
                  <Q k="b6Sourcing" />
                  <Q k="b7Ownership" className="full" />
                </>
              )}
              {isFieldApplicable("b8ServicePerformance", data) && <Q k="b8ServicePerformance" className="full" />}
              <Q k="b9AgreedPrice" />
              <Q k="b10EstimatedTotal" />
              <Q k="b11PaymentMethod" className={data.b11PaymentMethod === "other" ? "" : "full"} />
              {data.b11PaymentMethod === "other" && <Q k="b11PaymentOther" />}
            </div>
            <div className="grid grid-3" style={{ marginTop: 16 }}>
              <Q k="b12Beneficiary" />
              <Q k="b12Bank" />
              <Q k="b12Iban" />
            </div>
            <div className="grid" style={{ marginTop: 16 }}>
              <Q k="b13BeneficiarySame" className="full" />
              {data.b13BeneficiarySame === "no" && <Q k="b14Reason" className="full" />}
            </div>
          </Section>
        )}

        {step === 2 && (
          <>
            <Section title="C. Risk indicators" article="Art. 3 – risk indicators (conditional)" note={SECTIONS[3].note}>
              <div className="grid">
                <Q k="c1Changes" className="full" />
                <Q k="c2MoreThanTwo" className="full" hint="Filled in automatically from C1." />
                <Q k="c3Unusual" className="full" />
                {isFieldApplicable("c4Explanation", data) && <Q k="c4Explanation" className="full" />}
              </div>
            </Section>
            <Section title="D. Enhanced verification – high-value suppliers" article="Art. 3(4) – conditional" note={brandText(SECTIONS[4].note!, form)}>
              {estTotal > ENHANCED_THRESHOLD && (
                <div className="callout" style={{ marginBottom: 14 }}>
                  Your estimated supplies (B10) exceed AED 375,000, so a bank confirmation letter is likely required.
                </div>
              )}
              <Q k="d1BankConfirmation" hint={data.d1BankConfirmation === "attached" ? "Upload the letter in step 4 (E9)." : undefined} />
            </Section>
          </>
        )}

        {step === 3 && (
          <Section title="E. Supporting documents" article="attach copies">
            <div className="note">
              Attach clear copies (scans or photos). Documents marked <strong>Required</strong> depend on your earlier answers. You can
              attach several files per item.
            </div>
            {DOC_SLOTS.map((slot) => (
              <FileSlot
                key={slot.code}
                slot={slot}
                files={files[slot.code] ?? []}
                required={isDocRequired(slot.code, data)}
                error={visibleErrors[`doc:${slot.code}`]}
                maxBytes={maxFileBytes}
                onChange={(list, err) => {
                  setFiles((f) => ({ ...f, [slot.code]: list }));
                  setFileErrors((fe) => ({ ...fe, [`doc:${slot.code}`]: err }));
                  setServerErrors((se) => {
                    const c = { ...se };
                    delete c[`doc:${slot.code}`];
                    return c;
                  });
                  if (err) setAttempted((s) => new Set(s).add(3));
                }}
              />
            ))}
          </Section>
        )}

        {step === 4 && (
          <>
            <Review form={form} data={data} files={files} onEdit={goTo} />
            <Section title="F. Supplier declaration">
              <div className="note" style={{ color: "var(--ink)" }}>
                {declarationText(form)}
              </div>
              <div className="grid grid-3">
                <Q k="fName" />
                <Q k="fPosition" />
                <Q k="fDate" />
              </div>
              <div style={{ marginTop: 18 }}>
                <Label text="Authorised signature" tag="M" as="span" />
                <SignaturePad value={signature} onChange={setSignature} error={visibleErrors.signature} />
              </div>
              <div style={{ marginTop: 18 }}>
                <Q k="fAccepted" />
              </div>
            </Section>
          </>
        )}

        <p className="draft-note">
          Answers are saved as a draft on this device. Documents and signature need to be added before submitting.
        </p>
        <div className="actions">
          {step > 0 && (
            <button type="button" className="btn btn-secondary" onClick={() => goTo(step - 1)} disabled={busy}>
              ← Back
            </button>
          )}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {step < STEPS.length - 1 ? "Continue →" : "Submit questionnaire"}
          </button>
        </div>
      </form>

      {busy && (
        <div className="overlay" role="dialog" aria-modal="true" aria-live="polite">
          <div className="card">
            <strong>
              {phase === "starting" && "Preparing your submission…"}
              {phase === "uploading" && "Uploading documents…"}
              {phase === "finalizing" && "Saving your questionnaire…"}
            </strong>
            <div className="progress">
              <span style={{ width: `${phase === "starting" ? 3 : phase === "finalizing" ? 100 : Math.max(3, pct)}%` }} />
            </div>
            <div className="hint">
              {phase === "uploading" ? `${formatBytes(progress.sent)} of ${formatBytes(progress.total)} (${pct}%)` : "This can take a few seconds."} Please keep
              this page open.
            </div>
          </div>
        </div>
      )}
    </FormCtx.Provider>
  );
}

/* ------------------------------------------------------------------ */

function Review({
  form,
  data,
  files,
  onEdit,
}: {
  form: FormConfig;
  data: SupplierData;
  files: Partial<Record<DocCode, File[]>>;
  onEdit: (step: number) => void;
}) {
  const sections = SECTIONS.filter((s) => ["H", "A", "B", "C", "D"].includes(s.id));
  return (
    <Section title="Review your answers">
      <div className="review">
        {sections.map((s) => (
          <div key={s.id}>
            <h3>
              {s.title}
              <button type="button" className="inline-btn" onClick={() => onEdit(stepOf(FIELDS.find((f) => f.section === s.id)!.key))}>
                Edit
              </button>
            </h3>
            <dl>
              {FIELDS.filter((f) => f.section === s.id && isFieldApplicable(f.key, data)).map((f) => (
                <div key={f.key} style={{ display: "contents" }}>
                  <dt>
                    {f.code && <strong>{f.code} </strong>}
                    {brandText(f.label, form)}
                  </dt>
                  <dd>{displayValue(f, data, form) || "—"}</dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
        <h3>
          E. Supporting documents
          <button type="button" className="inline-btn" onClick={() => onEdit(3)}>
            Edit
          </button>
        </h3>
        <dl>
          {DOC_SLOTS.filter((s) => (files[s.code]?.length ?? 0) > 0 || isDocRequired(s.code, data)).map((s) => (
            <div key={s.code} style={{ display: "contents" }}>
              <dt>
                <strong>{s.code === "STAMP" ? "" : `${s.code} `}</strong>
                {s.fileLabel}
              </dt>
              <dd>{files[s.code]?.map((f) => f.name).join("\n") || "Missing"}</dd>
            </div>
          ))}
        </dl>
      </div>
    </Section>
  );
}
