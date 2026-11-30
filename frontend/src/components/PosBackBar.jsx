import { useNavigate } from "react-router-dom";
import { ArrowLeftIcon } from "./Icons";

/**
 * Compact POS page header with Back → Home. Replaces ModuleNav on operational pages.
 */
export default function PosBackBar({ title, subtitle = "" }) {
  const navigate = useNavigate();

  return (
    <header className="pos-backbar">
      <button
        type="button"
        className="pos-backbar-btn"
        onClick={() => navigate("/home")}
      >
        <ArrowLeftIcon />
        <span>Back</span>
      </button>
      <div className="pos-backbar-copy">
        <h1>{title}</h1>
        {subtitle ? <p>{subtitle}</p> : null}
      </div>
    </header>
  );
}
