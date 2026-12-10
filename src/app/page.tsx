import Link from "next/link";
import { FORMS } from "@/lib/forms";

export default function Home() {
  return (
    <main className="landing">
      <h1>Supplier VAT Compliance Questionnaire</h1>
      <p>
        Collected to meet FTA Decision No. 13 of 2026. Please choose the company you supply to. You will need your trade
        licence, VAT certificate (if registered), ID documents and supply evidence ready to upload.
      </p>
      <div className="form-cards">
        {Object.values(FORMS).map((f) => (
          <Link key={f.id} href={`/${f.id}`} className="form-card">
            <div className="band" style={{ background: f.theme.primary, borderBottom: `5px solid ${f.theme.accent}` }}>
              {f.companyName}
            </div>
            <div className="body">
              Supplier VAT compliance questionnaire for suppliers of {f.companyName}.
              <br />
              <span className="go" style={{ color: f.theme.primary }}>
                Start questionnaire →
              </span>
            </div>
          </Link>
        ))}
      </div>
    </main>
  );
}
