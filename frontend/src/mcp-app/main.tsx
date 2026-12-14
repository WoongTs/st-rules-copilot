import { App } from "@modelcontextprotocol/ext-apps"
import { Component, type ReactNode } from "react"
import { createRoot } from "react-dom/client"
import { RulePreviewCard } from "./RulePreviewCard"
import { stableJson } from "../editor/apply-contract"
import { applyCardIcons, readResult } from "./result"
import { editContext, type CheckAgain, type ShareResult } from "./checked-edit"
import { OPTIONS_TOOL_NAME, TOOL_NAME } from "../../../worker/src/mcp-beta/contract"
import type { ReadOptions } from "./editor-options"
import "./card.css"

function Notice({ text }: { text: string }) {
  return <p role="status" className="preview-notice">{text}</p>
}

const invalid = "검토 결과를 표시할 수 없습니다. 새 미리보기를 요청해 주세요."

class CardBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false }
  static getDerivedStateFromError() { return { failed: true } }
  render() { return this.state.failed ? <Notice text={invalid} /> : this.props.children }
}

const root = createRoot(document.getElementById("root")!)
const app = new App({ name: "rule-preview", version: "1.0.0" }, {}, { autoResize: true })
let previous: string | undefined
let revision = 0
let closed = false

function notice(text: string) {
  previous = undefined
  if (!closed) root.render(<Notice text={text} />)
}

function updateTheme() {
  document.documentElement.dataset.theme = app.getHostContext()?.theme ?? "light"
}

const checkAgain: CheckAgain = input => app.callServerTool({
  name: TOOL_NAME, arguments: { ...input }
}, { timeout: 15000 })

const readOptions: ReadOptions = (input, signal) => app.callServerTool({
  name: OPTIONS_TOOL_NAME, arguments: { ...input }
}, { timeout: 12000, signal })

app.addEventListener("hostcontextchanged", updateTheme)
app.addEventListener("toolcancelled", () => notice("미리보기가 취소되었습니다."))
app.addEventListener("toolresult", ({ isError, structuredContent, _meta }) => {
  if (closed) return
  try {
    const result = !isError && readResult(structuredContent)
    if (!result) return notice(invalid)
    const context = app.getHostContext()?._meta as Record<string, unknown> | undefined
    // The fixture host can opt out of editing. An ordinary host doesn't
    // have that private flag and may support only manual copy.
    const allowEdit = context?.["rules-copilot/allowEdit"] !== false && context?.["rules-copilot/allowDurationEdit"] !== false
    const caps = app.getHostCapabilities()
    const identity = stableJson([allowEdit, result])
    // Re-delivery of the very same result must not discard a local edit.
    if (identity === previous) return
    // Optional icon metadata may be missing on replay. It is not draft identity.
    applyCardIcons(result.devices, _meta)
    previous = identity
    const current = ++revision
    const isCurrent = () => !closed && current === revision && identity === previous
    const modalities = caps?.updateModelContext
    const canMessage = !!caps?.message?.text
    const deliver: ShareResult["deliver"] = async edit => {
      let withContext = false
      if (modalities?.structuredContent || modalities?.text) {
        try {
          await app.updateModelContext(editContext(edit, modalities), { timeout: 5000 })
          withContext = true
        } catch {
          // The message is self-contained. Never send a second visible turn to retry context.
        }
      }
      if (!isCurrent()) return "unconfirmed"
      if (!canMessage) return withContext ? "contextOnly" : "unsupported"
      const reply = await app.sendMessage({
        role: "user", content: [{ type: "text", text: edit.text }]
      }, { timeout: 15000 })
      if (reply.isError) return "rejected"
      // A host may still ask for permission or put this message in its composer.
      return withContext ? "accepted" : "messageOnly"
    }
    root.render(<CardBoundary key={current}>
      <RulePreviewCard result={result} allowEdit={allowEdit}
        current={isCurrent}
        readOptions={caps?.serverTools ? readOptions : undefined}
        checkAgain={caps?.serverTools ? checkAgain : undefined} share={{ canMessage, deliver }} />
    </CardBoundary>)
  } catch {
    notice(invalid)
  }
})
app.onteardown = async () => {
  closed = true
  previous = undefined
  root.unmount()
  return {}
}
app.onclose = () => notice("미리보기 연결이 종료되었습니다.")
notice("검토 결과를 기다리고 있습니다.")
app.connect().then(updateTheme).catch(() => notice("미리보기 연결에 실패했습니다."))
