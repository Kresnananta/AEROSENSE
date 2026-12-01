import React from "react";

interface PageHeadingProps {
  eyebrow?: string;
  title: string;
  titleAccent?: string;
  description?: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
}

export function PageHeading({
  eyebrow,
  title,
  titleAccent,
  description,
  badge,
  actions,
}: PageHeadingProps) {
  return (
    <header className="page-heading d-flex flex-wrap align-items-center justify-content-between gap-3">
      <div className="min-w-0">
        {eyebrow && (
          <p className="d-flex align-items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-[1.6px] text-[#3f5f79] mb-2">
            {eyebrow}
          </p>
        )}
        <h1 className="text-2xl font-bold tracking-tight leading-tight text-[#0b2342] m-0">
          {title} {titleAccent && <span className="text-[#0868dc]">{titleAccent}</span>}
        </h1>
        {description && <p className="page-heading-description mt-1 mb-0">{description}</p>}
      </div>

      {(badge || actions) && (
        <div className="d-flex flex-wrap align-items-center gap-2 max-w-full">
          {badge}
          {actions}
        </div>
      )}
    </header>
  );
}
