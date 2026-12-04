// Finishes: the cabinets' colour, the countertop and the pulls. Every pick is kept at once
// (finishes/finishes.ts); "Color this model" gives them to what is already drawn.
import { LAMINATE_URL, PRICED, PULLS, TOPS, pullCost, type Finishes } from "../finishes/finishes";

export interface FinishesDialogProps {
  value: Finishes;
  /** Pulls the model's cabinets need (null: not known yet). */
  pulls: number | null;
  onChange: (f: Finishes) => void;
  /** Give the finishes to the model as it is. */
  onModel: () => void;
  onLink: (url: string) => void;
  onClose: () => void;
}

const usd = (n: number) => `$${n.toFixed(2)}`;

export function FinishesDialog({ value: f, pulls, onChange, onModel, onLink, onClose }: FinishesDialogProps) {
  const link = (url: string, what: string) => (
    <button type="button" className="btn" onClick={() => onLink(url)} title={url} aria-label={`Open ${what}`}>
      View
    </button>
  );
  return (
    <section
      className="name-dialog stock-dialog cam-dialog project-dialog"
      role="dialog"
      aria-label="Finishes"
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") onClose();
      }}
    >
      <header>
        <b>Finishes</b>
      </header>
      <div className="cam-panel">
        <h5>Cabinets</h5>
        <div className="finish-row">
          <input type="color" aria-label="Cabinet color" value={f.cabinet.color} onChange={(e) => onChange({ ...f, cabinet: { ...f.cabinet, color: e.currentTarget.value } })} />
          <span>
            {f.cabinet.name}
            <small>Match the color to your sample.</small>
          </span>
          {link(LAMINATE_URL, f.cabinet.name)}
        </div>
        <h5>Countertop</h5>
        {TOPS.map((t) => (
          <div className="finish-row" key={t.id}>
            <label className="check">
              <input type="radio" name="finish-top" checked={f.top === t.id} onChange={() => onChange({ ...f, top: t.id })} />
              <span>
                {t.name}
                <small>{t.look}</small>
              </span>
            </label>
            <b>{t.perSqFt === null ? "ask for a price" : `$${t.perSqFt}/sq ft installed`}</b>
            {link(t.url, t.name)}
          </div>
        ))}
        <h5>Pulls, champagne bronze{pulls ? `: ${pulls} needed` : ""}</h5>
        {PULLS.map((p) => {
          const c = pulls ? pullCost(p, pulls) : null;
          return (
            <div className="finish-row" key={p.id}>
              <label className="check">
                <input type="radio" name="finish-pull" checked={f.pull === p.id} onChange={() => onChange({ ...f, pull: p.id })} />
                <span>
                  {p.name}
                  <small>
                    {p.shop} · {usd(p.price)}
                    {p.pack > 1 ? ` for ${p.pack}` : ""} · {p.spacing === null ? "holes: measure them" : `holes ${Math.round(p.spacing * 1000)} mm`}
                  </small>
                </span>
              </label>
              <b>{c ? usd(c.cost) : `${usd(p.price / p.pack)} each`}</b>
              {link(p.url, p.name)}
            </div>
          );
        })}
        <p className="note">New cabinets are drilled for the pull when its holes are in mm. Prices seen {PRICED}; check before buying.</p>
      </div>
      <div className="btnrow">
        <button type="button" className="btn primary" onClick={onModel}>
          Color this model
        </button>
        <button type="button" className="btn" onClick={onClose}>
          Close
        </button>
      </div>
    </section>
  );
}
