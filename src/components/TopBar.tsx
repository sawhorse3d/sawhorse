import { useEffect, useRef, useState } from "react";
import { BrandMark } from "./glyphs";
import { BAR_VIEWS, type ViewId } from "../viewport/camera";
import type { ProjectSetup } from "../cam/project";
import { feet, millimetres } from "../nesting/sheetset";

// "Plugins" (lane 11) sits after Tools: commands from enabled plugins, and managing them.
// "Shop" is the owner's own tools in one place: project and CNC setup, plans, the review file.
// Lane 67 (#97): a title is in the bar only while its menu has an entry, so no title does
// nothing on a click. Draw and Window have none in any build, so they are not shown.
const MENUS = ["File", "Edit", "View", "Draw", "Tools", "Plugins", "Window", "Shop", "Help"];

/** One entry in a drop-down menu ("-" is a separator; `items` opens a submenu). */
export type MenuItem =
  | "-"
  | {
      label: string;
      /** Shortcut shown on the right (display only; the app owns the keys). */
      keys?: string;
      checked?: boolean;
      disabled?: boolean;
      /** Shown as a tooltip and to screen readers. */
      title?: string;
      onSelect: () => void;
    }
  | { label: string; items: MenuItem[]; disabled?: boolean };

export interface TopBarProps {
  /** The standard view the camera is on, or null after orbiting away. */
  view: ViewId | null;
  onView: (v: ViewId) => void;
  /** Credits on this device; null while the render service is not connected. */
  credits: number | null;
  /** Lane 15: the chip is shown only when renders are on (a service set and answering). */
  showCredits?: boolean;
  /** Connection state of the render service (data attribute and tooltip). */
  creditsState?: string;
  creditsTitle?: string;
  /** Click on the chip (opens the Render pane). */
  onCredits?: () => void;
  /** Drop-down contents by menu name; a menu without an entry is not in the bar (lane 67). */
  menus?: Partial<Record<string, MenuItem[]>>;
  /** The saved project setup (null: none); the machine chip says what it holds. */
  setup?: ProjectSetup | null;
  /** The chip's sheet size in millimetres, not feet. */
  metric?: boolean;
  /** Click on the machine chip (opens Project setup). */
  onSetup?: () => void;
}

/** The machine chip's one line: "Shapeoko 5 Pro · 4 × 4 ft · track saw", or a prompt with no setup. */
export function machineLine(s: ProjectSetup | null | undefined, metric = false): string {
  if (!s) return "Set up the project";
  const parts: string[] = [];
  if (s.cnc) parts.push("Shapeoko 5 Pro", metric ? `${millimetres(s.sheet.width, s.sheet.length).replace(" x ", " × ")} mm` : `${feet(s.sheet.width, s.sheet.length).replace(" x ", " × ")} ft`);
  if (s.cnc && s.head === "spindle") parts.push("spindle");
  if (s.trackSaw) parts.push("track saw");
  if (s.tableSaw) parts.push("table saw");
  return parts.join(" · ") || "No machine";
}

function Entry({ item: it, sub, setSub, close }: { item: MenuItem; sub: string | null; setSub: (s: string | null) => void; close: () => void }) {
  if (it === "-") return <hr />;
  if ("items" in it) {
    const isOpen = sub === it.label;
    // Pointing opens the submenu and a click (or Enter) opens it too; a click never closes it.
    // It used to toggle, so the usual point-then-click shut the submenu the pointer had just
    // opened, and whether a fast click did depended on whether React had rendered the hover
    // yet (a red CI run, plugins-ui.spec). Esc, a click outside or another entry closes it.
    return (
      <span className="subwrap" onMouseEnter={() => !it.disabled && setSub(it.label)}>
        <button type="button" role="menuitem" aria-haspopup="menu" aria-expanded={isOpen} disabled={it.disabled} onClick={() => setSub(it.label)}>
          <span>{it.label}</span>
          <kbd aria-hidden="true">▸</kbd>
        </button>
        {isOpen ? (
          <div className="drop sub" role="menu" aria-label={it.label}>
            {it.items.map((x, k) => (
              <Entry key={k} item={x} sub={null} setSub={() => {}} close={close} />
            ))}
          </div>
        ) : null}
      </span>
    );
  }
  return (
    <button
      type="button"
      role={it.checked === undefined ? "menuitem" : "menuitemcheckbox"}
      aria-checked={it.checked}
      disabled={it.disabled}
      title={it.title}
      onMouseEnter={() => setSub(null)}
      onClick={() => {
        close();
        it.onSelect();
      }}
    >
      <span>
        {it.checked === undefined ? "" : it.checked ? "✓ " : "   "}
        {it.label}
      </span>
      {it.keys ? <kbd>{it.keys}</kbd> : null}
    </button>
  );
}

export function TopBar({ view, onView, credits, showCredits = true, creditsState, creditsTitle, onCredits, menus, setup, metric, onSetup }: TopBarProps) {
  const [open, setOpen] = useState<string | null>(null);
  const [sub, setSub] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);

  useEffect(() => setSub(null), [open]);

  // The open menu's title left the bar (its last entry went): nothing is left open.
  const shown = MENUS.filter((m) => !!menus?.[m]?.length);
  const openShown = open !== null && shown.includes(open);
  useEffect(() => {
    if (open !== null && !openShown) setOpen(null);
  }, [open, openShown]);

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent && e.key !== "Escape") return;
      if (e instanceof PointerEvent && navRef.current?.contains(e.target as Node)) return;
      setOpen(null);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <header className="top">
      <div className="brand" title="Sawpeoko">
        <BrandMark />
        Sawpeoko
      </div>
      <nav className="menu" aria-label="Menu" ref={navRef}>
        {shown.map((m) => {
          const items = menus![m]!;
          return (
            <span key={m} style={{ position: "relative" }}>
              <button type="button" aria-haspopup="menu" aria-expanded={open === m} onClick={() => setOpen(open === m ? null : m)}>
                {m}
              </button>
              {open === m ? (
                <div className="drop" role="menu" aria-label={m}>
                  {items.map((it, i) => (
                    <Entry key={i} item={it} sub={sub} setSub={setSub} close={() => setOpen(null)} />
                  ))}
                </div>
              ) : null}
            </span>
          );
        })}
      </nav>
      <div className="spacer"></div>
      {onSetup ? (
        <button type="button" className="chip machine" title="Project setup: your machine, sheets and bits" onClick={onSetup}>
          {machineLine(setup, metric)}
        </button>
      ) : null}
      <div className="views" role="group" aria-label="Views">
        {BAR_VIEWS.map((v) => (
          <button key={v.id} type="button" title={v.title} aria-pressed={view === v.id} onClick={() => onView(v.id)}>
            {v.label}
          </button>
        ))}
      </div>
      {showCredits ? (
      <button type="button" className="chip" title={creditsTitle ?? "Render credits on this device"} data-state={creditsState} onClick={onCredits}>
        Credits <b id="credits">{credits ?? "—"}</b>
      </button>
      ) : null}
    </header>
  );
}
