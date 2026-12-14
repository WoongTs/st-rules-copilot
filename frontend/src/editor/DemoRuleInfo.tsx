import { useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Info, X } from "lucide-react";
import { demoCatalog } from "./demo-catalog";

// A separate control beside the rule button keeps reading independent of navigation.
export function DemoRuleInfo({ ruleId }: { ruleId: string }) {
  const [anchor, setAnchor] = useState<HTMLButtonElement | null>(null);
  const id = useId();
  const rule = demoCatalog.find(item => "example-" + item.id === ruleId);
  if (!rule?.description) return null;
  const host = anchor?.closest(".rule-editor");
  return <>
    <button type="button" className="demo-info-button" aria-label={rule.name + " 작동 방식"}
      aria-haspopup="dialog" aria-expanded={!!anchor} aria-controls={anchor ? id : undefined}
      onClick={event => setAnchor(anchor ? null : event.currentTarget)}>
      <Info size={19} aria-hidden="true" />
    </button>
    {anchor && host && createPortal(
      <Explanation id={id} anchor={anchor} rule={rule} onDismiss={() => setAnchor(null)} />, host
    )}
  </>;
}

function Explanation({ anchor, id, rule, onDismiss }: {
  anchor: HTMLButtonElement;
  id: string;
  rule: typeof demoCatalog[number];
  onDismiss: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const dragStart = useRef<number | null>(null);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const mobile = window.matchMedia("(max-width: 700px)");
    if (mobile.matches) dialog.showModal();
    else dialog.show();

    const library = anchor.closest(".editor-library");
    function place() {
      if (mobile.matches) return;
      const rect = anchor.getBoundingClientRect();
      const rail = library?.getBoundingClientRect();
      if (rect.bottom <= Math.max(0, rail?.top ?? 0) || rect.top >= Math.min(window.innerHeight, rail?.bottom ?? Infinity)) {
        dialog.close();
        return;
      }
      const margin = 12;
      const right = document.documentElement.getBoundingClientRect().right - dialog.offsetWidth - margin;
      // The list stays clickable. In detail, leave the trigger visible even on a short screen.
      const above = rect.top - margin - 6;
      const below = window.innerHeight - rect.bottom - margin - 6;
      const flip = !rail && above > below;
      const limit = rail ? window.innerHeight - margin * 2 : Math.max(above, below);
      dialog.style.maxHeight = limit + "px";
      const x = rail?.right ?? rect.left - 16;
      const y = rail ? rect.top - 16 : flip ? rect.top - dialog.offsetHeight - 6 : rect.bottom + 6;
      const bottom = window.innerHeight - dialog.offsetHeight - margin;
      dialog.style.left = Math.max(margin, Math.min(x, right)) + "px";
      dialog.style.top = Math.max(margin, Math.min(y, bottom)) + "px";
    }
    function outside(event: Event) {
      if (event.target instanceof Node && !dialog.contains(event.target) && !anchor.contains(event.target)) dialog.close();
    }
    const close = () => dialog.close();
    mobile.addEventListener("change", close);
    const observer = new ResizeObserver(place);
    if (!mobile.matches) {
      place();
      observer.observe(dialog);
      observer.observe(anchor);
      document.addEventListener("pointerdown", outside);
      document.addEventListener("focusin", outside);
      window.addEventListener("scroll", place, true);
      window.addEventListener("resize", place);
    }
    return () => {
      observer.disconnect();
      mobile.removeEventListener("change", close);
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      window.removeEventListener("scroll", place, true);
      window.removeEventListener("resize", place);
    };
  }, [anchor]);

  return <dialog ref={ref} id={id} className="demo-info" aria-labelledby={id + "-title"}
    aria-describedby={id + "-body"} onClose={onDismiss}
    onKeyDown={event => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.currentTarget.close();
      }
    }}
    onClick={event => {
      if (event.target === event.currentTarget) event.currentTarget.close();
    }}>
    <header onPointerDown={event => {
      if (!event.isPrimary || event.button !== 0 || (event.target instanceof Element && event.target.closest("button")) ||
        !ref.current?.matches(":modal")) return;
      dragStart.current = event.clientY;
      event.currentTarget.setPointerCapture(event.pointerId);
    }} onPointerMove={event => {
      if (dragStart.current === null || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
      ref.current!.style.translate = "0 " + Math.max(0, event.clientY - dragStart.current) + "px";
    }} onPointerUp={event => {
      if (dragStart.current !== null && event.clientY - dragStart.current >= 56) ref.current?.close();
    }} onLostPointerCapture={() => {
      dragStart.current = null;
      ref.current?.style.removeProperty("translate");
    }}>
      <div>
        <span>기본 설정의 작동 방식</span>
        <h3 id={id + "-title"}>{rule.name}</h3>
      </div>
      <button type="button" className="demo-info-button" aria-label="설명 닫기" onClick={() => ref.current?.close()}>
        <X size={20} aria-hidden="true" />
      </button>
    </header>
    <div id={id + "-body"} className="demo-info-body">
      {rule.description.map(text => <p key={text}>{text}</p>)}
    </div>
  </dialog>;
}
