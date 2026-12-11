export type SemanticIconKind = "device" | "automation" | "time" | "condition";

const body = "var(--editor-pictogram-body, #595b5d)";
const blue = "var(--editor-pictogram-blue, #9dccf4)";
const green = "var(--editor-pictogram-green, #abd98b)";
const violet = "var(--editor-pictogram-violet, #b9b1e4)";

/** Original editor pictograms, drawn on the same 40-unit canvas as the device assets. */
export function SemanticIcon({ kind }: { kind: SemanticIconKind }) {
  return <svg className="editor-semantic-icon" viewBox="0 0 40 40" width={32} height={32}
    aria-hidden="true" focusable="false" fill="none">
    {kind === "device" && <>
      <rect x="7" y="8" width="26" height="24" rx="5" fill={body}/>
      <rect x="15.5" y="25" width="9" height="3" rx="1.5" fill={blue}/>
      <circle cx="26.5" cy="14.5" r="1.75" fill={green}/>
    </>}
    {kind === "automation" && <>
      <path d="M13 17V23.5A3 3 0 0 0 16 26.5H23" stroke={body} strokeWidth="3" strokeLinecap="round"/>
      <rect x="6" y="6" width="14" height="14" rx="4" fill={body}/>
      <rect x="20" y="20" width="14" height="14" rx="4" fill={body}/>
      <path d="M10.5 13H15.5" stroke={blue} strokeWidth="2.5" strokeLinecap="round"/>
      <path d="M24.5 27H29.5" stroke={green} strokeWidth="2.5" strokeLinecap="round"/>
    </>}
    {kind === "time" && <>
      <circle cx="20" cy="20" r="14" fill={body}/>
      <circle cx="20" cy="20" r="10.75" fill="#f7f8fa"/>
      <path d="M20 12.5V20L25 23" stroke={body} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"/>
      <path d="M18.5 7.5H21.5" stroke={violet} strokeWidth="2" strokeLinecap="round"/>
      <circle cx="20" cy="20" r="1.75" fill={violet}/>
    </>}
    {kind === "condition" && <>
      <path d="M20 27V23C20 18 11 20 11 15V12M20 23C20 18 29 20 29 15V12"
        stroke={body} strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
      <rect x="7" y="6" width="8" height="8" rx="2.5" fill={blue}/>
      <rect x="25" y="6" width="8" height="8" rx="2.5" fill={violet}/>
      <circle cx="20" cy="30" r="4" fill={body}/>
    </>}
  </svg>;
}
