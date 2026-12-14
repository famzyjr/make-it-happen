export function PageContainer({ width = "standard", className = "", ...props }) {
  return <div className={`ui-page ui-page--${width} ${className}`} {...props} />;
}

export function PageHeader({ title, description, actions }) {
  return (
    <header className="ui-page-header">
      <div className="min-w-0">
        <h1 className="ui-page-title">{title}</h1>
        {description && <p className="ui-description">{description}</p>}
      </div>
      {actions && <div className="ui-page-actions">{actions}</div>}
    </header>
  );
}
