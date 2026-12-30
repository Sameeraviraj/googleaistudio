import { PanelRightClose } from 'lucide-react';
import type { ReactNode } from 'react';
import type { DockTab } from '../types/editor';

interface InspectorPanelProps {
  open: boolean;
  activeTab: DockTab;
  onClose: () => void;
  onSelectTab: (tab: DockTab) => void;
  children: ReactNode;
}

const TABS: Array<{ id: DockTab; label: string }> = [
  { id: 'lights', label: 'Light' },
  { id: 'material', label: 'Mat' },
  { id: 'effects', label: 'FX' },
  { id: 'animation', label: 'Anim' },
  { id: 'export', label: 'Export' },
];

export function InspectorPanel({
  open,
  activeTab,
  onClose,
  onSelectTab,
  children,
}: InspectorPanelProps) {
  if (!open) return null;

  return (
    <aside
      className="fixed inset-y-11 right-0 z-20 flex w-[308px] xl:w-[328px] shrink-0 flex-col border-l border-white/10 bg-[#12151c] lg:static lg:inset-auto shadow-2xl lg:shadow-none"
      aria-label="Inspector"
    >
      {/* Header */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-white/10 bg-[#101319] px-3">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
          Inspector
        </span>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
          title="Collapse Inspector"
          aria-label="Collapse Inspector"
        >
          <PanelRightClose className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Compact single-row tab strip */}
      <div
        className="grid grid-cols-5 shrink-0 border-b border-white/10 bg-[#101319]/60"
        role="tablist"
        aria-label="Inspector sections"
      >
        {TABS.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onSelectTab(tab.id)}
              className={`relative py-2 text-[11px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
                active
                  ? 'text-white bg-white/6'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/4'
              }`}
            >
              {tab.label}
              {active && (
                <span className="absolute bottom-0 left-1.5 right-1.5 h-[2px] bg-amber-500 rounded-t" />
              )}
            </button>
          );
        })}
      </div>

      {/* Scrollable Inspector Body */}
      <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-3.5">
        {children}
      </div>
    </aside>
  );
}
