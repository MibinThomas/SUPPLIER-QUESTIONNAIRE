/**
 * The two branded supplier questionnaires. Both use the same question set
 * (see questionnaire.ts); they differ in company name, theme and where their
 * submissions are stored in SharePoint.
 */

export type FormId = "ayn-musk" | "evergreen";

export interface FormTheme {
  primary: string; // header / section bars
  primaryDark: string;
  accent: string; // accent rule under headers
  tint: string; // light background for fields / notes
  border: string;
}

export interface FormConfig {
  id: FormId;
  /** Full legal name, as printed on the questionnaire. */
  companyName: string;
  /** Short name used in sentences ("confirmed by Ayn Musk"). */
  shortName: string;
  /** Prefix for submission reference numbers. */
  refPrefix: string;
  theme: FormTheme;
  /** Folder (under SHAREPOINT_ROOT_FOLDER) that holds this company's supplier folders. */
  sharepointFolder: string;
  /** Excel register file name, stored in the company folder. */
  registerFileName: string;
}

export const FORMS: Record<FormId, FormConfig> = {
  "ayn-musk": {
    id: "ayn-musk",
    companyName: "Ayn Musk for Furniture Co LLC",
    shortName: "Ayn Musk",
    refPrefix: "AYN",
    theme: {
      primary: "#7a1f2e",
      primaryDark: "#5c1622",
      accent: "#e8822a",
      tint: "#fdf6f2",
      border: "#e9d5d0",
    },
    sharepointFolder: "Ayn Musk for Furniture Co LLC",
    registerFileName: "Ayn Musk - Supplier Register.xlsx",
  },
  evergreen: {
    id: "evergreen",
    companyName: "Evergreen Living Furniture",
    shortName: "Evergreen",
    refPrefix: "EVG",
    theme: {
      primary: "#1f5c3f",
      primaryDark: "#16452f",
      accent: "#e5b83b",
      tint: "#f3f8f1",
      border: "#d3e3d4",
    },
    sharepointFolder: "Evergreen Living Furniture",
    registerFileName: "Evergreen - Supplier Register.xlsx",
  },
};

export const FORM_IDS = Object.keys(FORMS) as FormId[];

export function getForm(id: string | null | undefined): FormConfig | null {
  if (!id) return null;
  return (FORMS as Record<string, FormConfig>)[id] ?? null;
}
