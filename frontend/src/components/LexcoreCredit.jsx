import { LEXCORE } from "../utils/branding";

/**
 * Clickable “Powered By Lexcore Solution” credit.
 * Opens https://lexcoresolutions.com in a new tab.
 */
export default function LexcoreCredit({ className = "", compact = false }) {
  return (
    <a
      className={`lexcore-credit lexcore-credit--text${
        compact ? " lexcore-credit--compact" : ""
      }${className ? ` ${className}` : ""}`}
      href={LEXCORE.url}
      target="_blank"
      rel="noopener noreferrer"
      title={`${LEXCORE.poweredBy} — ${LEXCORE.url}`}
    >
      {LEXCORE.poweredBy}
    </a>
  );
}
