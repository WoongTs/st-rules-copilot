import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ChevronRight } from "lucide-react";

export function anchorAttributes(id: string, open: boolean, popup: "dialog" | "listbox" = "dialog") {
  return { id, "aria-haspopup": popup, "aria-expanded": open, "aria-controls": open ? id + "-panel" : undefined,
    onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
      if (!open && (event.key === "ArrowDown" || event.key === "ArrowUp")) { event.preventDefault(); event.currentTarget.click(); }
    }
  };
}

export function SettingsButton({ anchorId, open, label, owner, onClick }: {
  anchorId: string; open: boolean; label: string; owner?: string; onClick: () => void;
}) {
  return <button type="button" {...anchorAttributes(anchorId, open)} className="editor-direct-value editor-field-settings"
    data-edit-owner={owner} title={label} aria-label={label} onClick={onClick}>
    <ChevronRight size={18} aria-hidden="true"/>
  </button>;
}

/** The button remains in the flow. Menus and forms share only placement, dismissal and focus. */
export function AnchoredEditor({ anchorId, label, children, list = false, dirty = false, focusKey, cancel }: {
  anchorId: string; label: string; children: ReactNode; list?: boolean; dirty?: boolean;
  focusKey?: string; cancel: () => void;
}) {
  // Restoring an in-progress edit can mount the button and its popup in the
  // same commit. Resolve the button after React has inserted it into the DOM.
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => { setAnchor(document.getElementById(anchorId)); }, [anchorId]);
  const host = anchor?.closest("dialog, .rule-editor");
  const panel = useRef<HTMLDivElement>(null);
  const onOutside = useRef({ dirty, cancel });
  onOutside.current = { dirty, cancel };

  useLayoutEffect(() => {
    const element = panel.current;
    if (!element || !anchor) return;
    const viewport = window.visualViewport;
    const settings = !!element.querySelector(".editor-routine-form");
    const detailPanel = !!element.querySelector(".editor-settings-panel");
    function place() {
      if (!element || !anchor) return;
      const rect = anchor.getBoundingClientRect();
      const left = viewport?.offsetLeft ?? 0, top = viewport?.offsetTop ?? 0;
      // A stable scrollbar gutter can be included in clientWidth even when
      // the root content box is narrower than the visual viewport.
      const width = Math.min(viewport?.width ?? window.innerWidth, document.documentElement.getBoundingClientRect().width);
      const height = viewport?.height ?? window.innerHeight;
      const gutter = 8, gap = 5;
      const below = Math.max(0, top + height - gutter - rect.bottom - gap);
      const above = Math.max(0, rect.top - gap - top - gutter);
      const flip = below < Math.min(above, list ? 264 : settings ? 510 : 330);
      const panelWidth = Math.min(Math.max(rect.width, list ? 220 : settings ? 360 : 294), width - 2 * gutter);
      element.style.width = panelWidth + "px";
      // Let a full settings form overlap its row when neither side fits. The
      // viewport clamp below keeps the footer visible without an inner scroll.
      const available = settings && !list ? height - 2 * gutter : Math.max(112, flip ? above : below);
      const limit = list ? 300 : detailPanel ? 720 : settings ? 560 : 430;
      element.style.maxHeight = Math.min(limit, height - 2 * gutter, available) + "px";
      const x = Math.max(left + gutter, Math.min(rect.left, left + width - gutter - panelWidth));
      const y = Math.max(top + gutter, Math.min(flip ? rect.top - gap - element.offsetHeight : rect.bottom + gap,
        top + height - gutter - element.offsetHeight));
      element.style.left = x + "px";
      element.style.top = y + "px";
    }
    place();
    const embedded = !!anchor.closest(".rule-editor--embedded");
    let lastHeight = 0;
    const observer = new ResizeObserver(() => {
      place();
      // The iframe may be as tall as the entire Rule, even if only a few
      // rows are visible in the chat. Reveal the active form when it grows.
      // Ordinary scrolling and late replies after focus moved stay untouched.
      const height = element.offsetHeight;
      if (embedded && height > lastHeight && element.contains(document.activeElement)) {
        element.scrollIntoView({ block: "nearest", inline: "nearest" });
      }
      lastHeight = height;
    });
    observer.observe(anchor);
    observer.observe(element);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    viewport?.addEventListener("resize", place);
    viewport?.addEventListener("scroll", place);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
      viewport?.removeEventListener("resize", place);
      viewport?.removeEventListener("scroll", place);
    };
  }, [anchor, list]);

  useLayoutEffect(() => {
    const element = panel.current;
    if (!element || !anchor) return;
    const previousRole = anchor.getAttribute("aria-haspopup");
    anchor.setAttribute("aria-haspopup", list ? "listbox" : "dialog");
    // A response arriving after the user has moved focus must not take it back.
    const focused = document.activeElement;
    if (focused === document.body || focused === anchor || element.contains(focused)) {
      const target = element.querySelector<HTMLElement>("[data-initial-focus]:not(:disabled)") ?? element;
      target.focus({ preventScroll: true });
      if (target instanceof HTMLInputElement && target.type !== "checkbox") target.select();
    }
    return () => {
      if (previousRole === null) anchor.removeAttribute("aria-haspopup");
      else anchor.setAttribute("aria-haspopup", previousRole);
    };
  }, [anchor, focusKey, list]);

  useEffect(() => {
    if (!anchor) return;
    function outside(event: PointerEvent) {
      const target = event.target;
      if (!(target instanceof Element) || panel.current?.contains(target) || anchor?.contains(target)) return;
      // A same-row detail/field transition belongs to the existing command session.
      const owner = target.closest<HTMLElement>("[data-edit-owner]");
      if (anchor?.dataset.editOwner && owner?.dataset.editOwner === anchor.dataset.editOwner) return;
      if (!onOutside.current.dirty) onOutside.current.cancel();
    }
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [anchor]);

  return host && createPortal(<div ref={panel} className={"editor-choice-popup" + (list ? "" : " editor-form-popup")}
    role={list ? undefined : "dialog"} aria-label={list ? undefined : label} id={list ? undefined : anchorId + "-panel"} tabIndex={-1}
    onKeyDown={event => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); cancel(); }
      if (event.key === "Tab" && list) { anchor?.focus({ preventScroll: true }); cancel(); }
    }}>{children}</div>, host);
}
