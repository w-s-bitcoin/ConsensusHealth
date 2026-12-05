/**
 * Expandable, balanced context for a non-BIP topic: scope, background,
 * arguments on both sides and neutral source links. Content comes only from
 * the bundled presentation module (never from the database or user input).
 */
export function ProposalContextDetails({
  presentation,
  idPrefix = "proposal-context",
  className = "",
  defaultOpen = false,
  summaryLabel = "About this question",
  /** When false, render a plain section (for use inside another disclosure). */
  collapsible = true,
}) {
  if (!presentation || presentation.kind !== "topic") return null;
  const context = Array.isArray(presentation.context) ? presentation.context : [];
  const sources = Array.isArray(presentation.sources) ? presentation.sources : [];
  if (!presentation.scope && !context.length && !sources.length) return null;
  const body = (
      <div className="proposalContext__body">
        {presentation.scope ? (
          <p className="proposalContext__scope" id={`${idPrefix}-scope`}>
            {presentation.scope}
          </p>
        ) : null}
        {context.map((block, i) => (
          <section key={block.heading} aria-labelledby={`${idPrefix}-h${i}`} className="proposalContext__block">
            <h4 id={`${idPrefix}-h${i}`} className="proposalContext__heading">
              {block.heading}
            </h4>
            <p className="proposalContext__text">{block.body}</p>
          </section>
        ))}
        {sources.length ? (
          <section aria-labelledby={`${idPrefix}-sources`} className="proposalContext__block">
            <h4 id={`${idPrefix}-sources`} className="proposalContext__heading">
              Sources and background
            </h4>
            <ul className="proposalContext__sources">
              {sources.map((src) => (
                <li key={src.href}>
                  <a href={src.href} target="_blank" rel="noopener noreferrer">
                    {src.label}
                  </a>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
  );
  if (!collapsible) {
    return (
      <section className={`proposalContext ${className}`.trim()} aria-labelledby={`${idPrefix}-title`}>
        <h3 id={`${idPrefix}-title`} className="proposalContext__summary">
          {summaryLabel}
        </h3>
        {body}
      </section>
    );
  }
  return (
    <details className={`proposalContext ${className}`.trim()} open={defaultOpen || undefined}>
      <summary className="proposalContext__summary">{summaryLabel}</summary>
      {body}
    </details>
  );
}
