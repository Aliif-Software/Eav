import { getNodeValue } from '../invoice.models';

export function EngineStatePanel({
  state,
  version,
}: {
  state: Record<string, unknown>;
  version: string | undefined;
}) {
  return (
    <details className="group" open>
      <summary className="flex items-center justify-between cursor-pointer text-xs font-medium text-muted hover:text-dim select-none">
        <span>Engine State (v{version ?? '1'})</span>
        <span>▼</span>
      </summary>
      <div className="mt-3 bg-surface border border-line rounded-lg overflow-hidden max-h-56 overflow-y-auto">
        <table className="w-full text-[11px] font-mono">
          <thead className="bg-page border-b border-line">
            <tr>
              <th className="pl-3 pr-6 py-1.5 text-left text-muted font-medium">Key</th>
              <th className="px-3 py-1.5 text-left text-muted font-medium">Value</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {Object.entries(state).map(([key, value]) => (
              <tr key={key}>
                <td className="pl-3 pr-6 py-1.5 text-muted whitespace-nowrap">{key}</td>
                <td className="px-3 py-1.5 text-dim">{getNodeValue(value)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
