export default function KpiCard({ icon: Icon, label, value, delta, tone, variant = "compact" }) {
  const formattedValue = typeof value === "number" ? value.toLocaleString("zh-CN") : value;

  if (variant === "sparkline") {
    const isDown = typeof delta === "string" && delta.includes("-");
    return (
      <div className="kpi-card">
        <div className={`kpi-icon ${tone}`}><Icon size={20} /></div>
        <div className="kpi-content">
          <span>{label}</span>
          <strong>{formattedValue}</strong>
          <small className={isDown ? "kpi-delta-down" : "kpi-delta-up"}>{delta}</small>
        </div>
        <span className={`kpi-sparkline ${tone}`} aria-hidden="true">
          <svg viewBox="0 0 72 28" preserveAspectRatio="none">
            <path d="M2 22 C10 9 18 19 26 12 S42 7 50 15 S64 18 70 6" />
          </svg>
        </span>
      </div>
    );
  }

  return (
    <div className="kpi-card">
      <span className={`kpi-icon ${tone}`}><Icon size={18} /></span>
      <div>
        <span>{label}</span>
        <strong>{formattedValue}</strong>
        {delta ? <small>{delta}</small> : null}
      </div>
    </div>
  );
}
