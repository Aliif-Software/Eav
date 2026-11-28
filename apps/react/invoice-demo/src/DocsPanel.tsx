import { docsSections } from '../../../shared/docs-content';

export function DocsPanel() {
  return (
    <div className="w-full space-y-8 pb-12">
      <div>
        <h1 className="text-2xl font-semibold text-foreground tracking-tight">Documentation</h1>
        <p className="text-sm text-muted mt-1">
          A quick guide to the EAV packages used by this demo.
        </p>
      </div>

      {docsSections.map((section) => (
        <section key={section.title} className="space-y-3 border-b border-line pb-6">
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
  );
}
