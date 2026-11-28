import { useState } from 'react';

import { docsSections, sectionId } from '../../../shared/docs-content';

export function DocsPanel() {
  const [framework, setFramework] = useState<'angular' | 'react'>('angular');
  const sections = docsSections.filter(
    (section) => !section.framework || section.framework === framework,
  );

  return (
    <div className="w-full space-y-8 pb-12">
      <div>
        <h1 className="text-2xl font-semibold text-foreground tracking-tight">Documentation</h1>
        <p className="text-sm text-muted mt-1">Reference for the EAV packages used in this demo.</p>
      </div>

      <nav className="flex items-center gap-2 border-b border-line">
        {(['angular', 'react'] as const).map((tab) => (
          <button
            key={tab}
            type="button"
            data-cy={`docs-tab-${tab}`}
            className={`nav-link${framework === tab ? ' active' : ''}`}
            onClick={() => setFramework(tab)}
          >
            {tab === 'angular' ? 'Angular' : 'React'}
          </button>
        ))}
      </nav>

      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_200px]">
        <div className="space-y-8">
          {sections.map((section) => (
            <section
              key={section.title}
              id={sectionId(section.title)}
              className="scroll-mt-20 space-y-3 border-b border-line pb-6"
            >
              <h2 className="text-base font-semibold text-foreground">{section.title}</h2>
              {section.paragraphs.map((paragraph) => (
                <p key={paragraph} className="max-w-3xl text-sm text-dim leading-relaxed">
                  {paragraph}
                </p>
              ))}
              {section.bullets ? (
                <ul className="list-disc space-y-1 pl-5 text-sm text-dim">
                  {section.bullets.map((item) => (
                    <li key={item}>{item}</li>
                  ))}
                </ul>
              ) : null}
              {section.code ? (
                <pre className="overflow-x-auto rounded-md bg-surface border border-line p-4 text-xs leading-relaxed text-foreground">
                  <code>{section.code}</code>
                </pre>
              ) : null}
            </section>
          ))}
        </div>

        <aside className="hidden lg:block">
          <div className="sticky top-20 border-l border-line pl-4">
            <p className="mb-3 text-xs font-semibold uppercase tracking-wide text-muted">
              Contents
            </p>
            <ul className="space-y-2">
              {sections.map((section) => (
                <li key={section.title}>
                  <a
                    className="text-xs text-dim hover:text-brand"
                    href={`#${sectionId(section.title)}`}
                    onClick={(event) => {
                      event.preventDefault();
                      const id = sectionId(section.title);
                      document
                        .getElementById(id)
                        ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      history.replaceState(null, '', `${location.pathname}#${id}`);
                    }}
                  >
                    {section.title}
                  </a>
                </li>
              ))}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}
