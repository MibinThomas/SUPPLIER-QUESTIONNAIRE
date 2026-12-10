import type { Metadata } from "next";
import { notFound } from "next/navigation";
import SupplierForm from "@/components/SupplierForm";
import { FORM_IDS, getForm } from "@/lib/forms";

export const dynamicParams = false;

export function generateStaticParams() {
  return FORM_IDS.map((formId) => ({ formId }));
}

export async function generateMetadata({ params }: { params: Promise<{ formId: string }> }): Promise<Metadata> {
  const form = getForm((await params).formId);
  return { title: form ? `${form.companyName} – Supplier VAT Compliance Questionnaire` : "Not found" };
}

export default async function FormPage({ params }: { params: Promise<{ formId: string }> }) {
  const form = getForm((await params).formId);
  if (!form) notFound();

  const style = {
    "--primary": form.theme.primary,
    "--primary-dark": form.theme.primaryDark,
    "--accent": form.theme.accent,
    "--tint": form.theme.tint,
    "--border": form.theme.border,
  } as React.CSSProperties;

  return (
    <div style={style}>
      <header className="hero">
        <div className="hero-inner">
          <h1>{form.companyName}</h1>
          <p>Supplier VAT Compliance Questionnaire</p>
        </div>
      </header>
      <main className="container">
        <SupplierForm form={form} maxFileMb={Number(process.env.MAX_FILE_MB) > 0 ? Number(process.env.MAX_FILE_MB) : 50} />
      </main>
      <footer className="footer">
        {form.companyName} – Supplier VAT Compliance Questionnaire (FTA Decision No. 13 of 2026). Your information is
        stored securely and used only for supplier verification.
      </footer>
    </div>
  );
}
