import { useLayoutEffect, useRef, useState } from "react";
import { Check } from "lucide-react";

export type ChoiceOption = { value: string; label: string; disabled?: boolean; reason?: string };

/** Focus belongs to the listbox while it is open. Navigating options never commits a value. */
export function ChoiceMenu({ id, label, value, options, onSelect }: {
  id: string; label: string; value?: string; options: ChoiceOption[]; onSelect: (value: string) => void;
}) {
  const items = useRef<HTMLDivElement>(null);
  const [hovered, setHovered] = useState<string>();
  const enabled = options.filter(option => !option.disabled);
  const active = enabled.find(option => option.value === hovered) ??
    enabled.find(option => option.value === value) ?? enabled[0];
  const index = active ? options.indexOf(active) : -1;
  useLayoutEffect(() => {
    const row = items.current?.querySelector<HTMLElement>('[data-active="true"]');
    const popup = items.current?.closest<HTMLElement>(".editor-choice-popup");
    if (!row || !popup) return;
    const distance = row.getBoundingClientRect().top - popup.getBoundingClientRect().top;
    if (distance < 0) popup.scrollTop += distance;
    else if (distance + row.offsetHeight > popup.clientHeight) popup.scrollTop += distance + row.offsetHeight - popup.clientHeight;
  }, [index]);
  return <div ref={items} id={id} role="listbox" aria-label={label} tabIndex={0} data-initial-focus
    aria-activedescendant={index >= 0 ? id + "-" + index : undefined}
    onKeyDown={event => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        if (active) onSelect(active.value);
        return;
      }
      if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key) || !active) return;
      event.preventDefault();
      const position = enabled.indexOf(active);
      const next = event.key === "Home" ? 0 : event.key === "End" ? enabled.length - 1
        : (position + (event.key === "ArrowDown" ? 1 : -1) + enabled.length) % enabled.length;
      setHovered(enabled[next].value);
    }}>
    {options.map((option, i) => <button key={option.value} id={id + "-" + i} type="button" role="option" tabIndex={-1}
      aria-selected={option.value === value} aria-disabled={option.disabled || undefined} title={option.reason}
      data-active={index === i} onPointerMove={() => { if (!option.disabled) setHovered(option.value); }}
      onMouseDown={event => event.preventDefault()} onClick={() => { if (!option.disabled) onSelect(option.value); }}>
      <span>{option.label}{option.reason && <small>{option.reason}</small>}</span>
      {value === option.value && <Check size={16} aria-hidden="true"/>}
    </button>)}
  </div>;
}
