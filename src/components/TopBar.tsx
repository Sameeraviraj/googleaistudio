import { Download, PanelLeft, PanelRight } from 'lucide-react';

interface TopBarProps {
  leftOpen: boolean;
  rightOpen: boolean;
  onToggleLeft: () => void;
  onToggleRight: () => void;
  onUploadClick: () => void;
  onSaveClick: () => void;
  onOpenProjects: () => void;
  onLoadDemo: () => void;
  onResetView: () => void;
  showHelpers: boolean;
  onToggleHelpers: () => void;
  onExportClick: () => void;
  isExporting: boolean;
  isSaving: boolean;
  savedCount: number;
}

export function TopBar({
  leftOpen,
  rightOpen,
  onToggleLeft,
  onToggleRight,
  onUploadClick,
  onSaveClick,
  onOpenProjects,
  onLoadDemo,
  onResetView,
  showHelpers,
  onToggleHelpers,
  onExportClick,
  isExporting,
  isSaving,
  savedCount,
}: TopBarProps) {
  return (
    <header className="relative z-30 flex h-11 shrink-0 items-center justify-between gap-2 sm:gap-4 border-b border-white/10 bg-[#0d1015] px-2.5 sm:px-3.5">
      {/* Zone 1: Left sidebar toggle + wordmark */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onToggleLeft}
          className={`rounded p-1.5 transition-colors cursor-pointer ${
            leftOpen
              ? 'text-amber-400 bg-white/8'
              : 'text-slate-400 hover:bg-white/8 hover:text-white'
          }`}
          title={leftOpen ? 'Hide Hierarchy' : 'Show Hierarchy'}
          aria-label={leftOpen ? 'Hide Hierarchy' : 'Show Hierarchy'}
        >
          <PanelLeft className="h-4 w-4" />
        </button>
        <span className="text-[14px] font-semibold tracking-tight text-slate-100 whitespace-nowrap">
          LumenGLB
        </span>
      </div>

      {/* Zone 2: Responsive single-line editor actions */}
      <nav className="flex items-center gap-3 sm:gap-5 text-[12px] font-medium text-slate-300 overflow-x-auto studio-scroll min-w-0">
        <button
          type="button"
          onClick={onUploadClick}
          className="cursor-pointer transition-colors hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded-sm"
        >
          Upload GLB
        </button>
        <button
          type="button"
          onClick={onSaveClick}
          disabled={isSaving}
          className="cursor-pointer transition-colors hover:text-white hover:underline underline-offset-4 disabled:opacity-50 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded-sm"
          title="Save progress locally (Ctrl+S / Cmd+S)"
        >
          {isSaving ? 'Saving…' : 'Save'}
        </button>
        <button
          type="button"
          onClick={onOpenProjects}
          className="cursor-pointer transition-colors hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded-sm"
        >
          {savedCount > 0 ? `Projects (${savedCount})` : 'Projects'}
        </button>
        <button
          type="button"
          onClick={onLoadDemo}
          className="hidden sm:inline-block cursor-pointer transition-colors hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded-sm"
        >
          Demo
        </button>
        <button
          type="button"
          onClick={onResetView}
          className="hidden md:inline-block cursor-pointer transition-colors hover:text-white hover:underline underline-offset-4 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded-sm"
        >
          Reset View
        </button>
        <button
          type="button"
          onClick={onToggleHelpers}
          className={`hidden lg:inline-block cursor-pointer transition-colors hover:underline underline-offset-4 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 rounded-sm ${
            showHelpers ? 'text-amber-400' : 'text-slate-300 hover:text-white'
          }`}
        >
          {showHelpers ? 'Gizmos On' : 'Gizmos Off'}
        </button>
      </nav>

      {/* Zone 3: Primary Export CTA + Right sidebar toggle */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onExportClick}
          disabled={isExporting}
          className="flex items-center gap-1.5 rounded-md bg-amber-500 px-3 py-1.5 text-[12px] font-semibold text-[#0e1014] transition-colors hover:bg-amber-400 disabled:opacity-60 cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
        >
          <Download className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{isExporting ? 'Exporting…' : 'Export GLB'}</span>
        </button>
        <button
          type="button"
          onClick={onToggleRight}
          className={`rounded p-1.5 transition-colors cursor-pointer ${
            rightOpen
              ? 'text-amber-400 bg-white/8'
              : 'text-slate-400 hover:bg-white/8 hover:text-white'
          }`}
          title={rightOpen ? 'Hide Inspector' : 'Show Inspector'}
          aria-label={rightOpen ? 'Hide Inspector' : 'Show Inspector'}
        >
          <PanelRight className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}
