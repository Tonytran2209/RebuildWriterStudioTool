import type { OutlineStructureSnapshot } from "../../shared/outlineStructures"
import { readOutlineStructures } from "../../shared/outlineStructures"
import type { DocumentFile } from "../types"
import { useI18n } from "../lib/i18n"
import { I } from "./ui"

type Props = { files: DocumentFile[]; allowedIds?: string[]; value?: OutlineStructureSnapshot | "auto" | null; onChange: (value: OutlineStructureSnapshot | "auto") => void; disabled?: boolean; /** Offer "AI chooses per topic" (batch creation only). */ allowAuto?: boolean }

/** Outline structure picker in the demo's form vocabulary (frow + select.inp). */
export default function StructureSelect({ files, allowedIds, value: picked, onChange, disabled, allowAuto }: Props) {
  const auto = picked === "auto"
  const value = auto ? null : picked
  const { tr } = useI18n()
  const { structures, errors } = readOutlineStructures(files, allowedIds)
  const key = (s: OutlineStructureSnapshot) => `${s.sourceId}:${s.id}:${s.sourceHash}`
  const historical = value && !structures.some(s => key(s) === key(value))
  const choices = historical ? [value, ...structures] : structures
  return <div>
    <div className="frow"><div className="flabel"><I n="list-tree" />{tr("Cấu trúc", "Structure")}</div>
      <div className="fval"><select aria-label={tr("Cấu trúc outline", "Outline structure")} value={auto ? "auto" : value ? key(value) : ""} disabled={disabled || !choices.length} onChange={e => { if (e.target.value === "auto") return onChange("auto"); const s = choices.find(c => key(c) === e.target.value); if (s) onChange(s) }}>
        {!value && !auto && <option value="" disabled>{tr("Chọn cấu trúc (bắt buộc)…", "Choose a structure (required)…")}</option>}
        {allowAuto && choices.length > 1 && <option value="auto">{tr("Tự chọn theo keyword (AI chọn ở G1)", "Choose by keyword (AI picks at G1)")}</option>}
        {choices.map((s, i) => <option key={key(s)} value={key(s)}>{s.name}{historical && i === 0 ? ` · ${tr("bản đã lưu", "saved version")}` : ""}</option>)}
      </select></div>
    </div>
    {value && <div style={{ color: "var(--f3)", lineHeight: 1.5, padding: "2px 0 4px 128px" }}>{value.useWhen || value.description}</div>}
    {auto && <div style={{ color: "var(--f3)", lineHeight: 1.5, padding: "2px 0 4px 128px" }}>{tr("G1 chọn dạng bài cho từng topic theo intent của keyword. Topic có nhãn dạng bài trong Content Plan (ví dụ [T3]) dùng đúng khung đó.", "G1 picks the page type for each topic from its keyword intent. A topic tagged in the Content Plan (for example [T3]) uses that structure.")}</div>}
    {!choices.length && <div style={{ color: "var(--c-orange, var(--f3))", padding: "2px 0 4px 128px" }} role="status">{tr("Chưa có cấu trúc. Kiểm tra file outline generator trong Skills & Rules và quyền truy cập của Draft Outline.", "No structures available. Check the outline generator file in Skills & Rules and Draft Outline access.")}</div>}
    {errors.map(error => <div key={error} role="alert" style={{ color: "var(--c-red, var(--f3))", padding: "2px 0 4px 128px" }}>{error}</div>)}
  </div>
}
