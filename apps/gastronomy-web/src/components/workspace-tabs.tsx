import type { Icon } from "@phosphor-icons/react";
import "./workspace-tabs.css";

export function WorkspaceTabs<Id extends string>({
  label,
  tabs,
  active,
  onSelect,
  idPrefix = "",
}: {
  label: string;
  tabs: readonly (readonly [Id, string, Icon])[];
  active: Id;
  onSelect: (id: Id) => void;
  idPrefix?: string;
}) {
  return (
    <div
      className="workspace-tabs"
      role="tablist"
      aria-label={label}
      aria-orientation="horizontal"
      onKeyDown={(event) => {
        const index = tabs.findIndex(([id]) => id === active);
        let next: number;
        if (event.key === "ArrowRight") next = (index + 1) % tabs.length;
        else if (event.key === "ArrowLeft")
          next = (index - 1 + tabs.length) % tabs.length;
        else if (event.key === "Home") next = 0;
        else if (event.key === "End") next = tabs.length - 1;
        else return;
        event.preventDefault();
        const id = tabs[next]![0];
        onSelect(id);
        document.getElementById(`${idPrefix}tab-${id}`)?.focus();
      }}
    >
      {tabs.map(([id, title, TabIcon]) => (
        <button
          key={id}
          type="button"
          role="tab"
          id={`${idPrefix}tab-${id}`}
          aria-controls={`${idPrefix}panel-${id}`}
          aria-selected={active === id}
          tabIndex={active === id ? 0 : -1}
          onClick={() => onSelect(id)}
        >
          <TabIcon size={17} aria-hidden="true" />
          {title}
        </button>
      ))}
    </div>
  );
}
