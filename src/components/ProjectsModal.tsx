import { useEffect, useState } from 'react';
import { Download, FolderOpen, Save, Trash2, X } from 'lucide-react';
import type { SavedProjectSummary } from '../types/editor';
import { formatBytes } from '../engine/glbIO';
import { formatRelativeTime } from '../engine/projectStore';

interface ProjectsModalProps {
  open: boolean;
  projects: SavedProjectSummary[];
  activeProjectId: string | null;
  defaultSaveName: string;
  autoSaveEnabled: boolean;
  isSaving: boolean;
  lastSavedAt: number | null;
  onClose: () => void;
  onSaveNew: (name: string) => void;
  onOverwrite: (id: string) => void;
  onLoad: (id: string) => void;
  onDownload: (id: string) => void;
  onDelete: (id: string) => void;
  onToggleAutoSave: (enabled: boolean) => void;
}

export function ProjectsModal({
  open,
  projects,
  activeProjectId,
  defaultSaveName,
  autoSaveEnabled,
  isSaving,
  lastSavedAt,
  onClose,
  onSaveNew,
  onOverwrite,
  onLoad,
  onDownload,
  onDelete,
  onToggleAutoSave,
}: ProjectsModalProps) {
  const [nameInput, setNameInput] = useState(defaultSaveName);

  useEffect(() => {
    if (open) {
      setNameInput(defaultSaveName);
    }
  }, [open, defaultSaveName]);

  if (!open) return null;

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = nameInput.trim() || defaultSaveName || 'Untitled Scene';
    onSaveNew(cleaned);
    setNameInput('');
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Saved projects"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[85vh] flex flex-col rounded-lg border border-white/12 bg-[#141820] shadow-2xl overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-4 border-b border-white/10 px-5 py-3.5">
          <div>
            <h2 className="text-[15px] font-semibold text-white">Saved Projects</h2>
            <p className="text-[11px] text-slate-400">
              Saves your model, textures, material edits, lights, shadows, AO, camera, and animations locally in this browser.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
            aria-label="Close saved projects"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Save current work form */}
        <form
          onSubmit={handleCreate}
          className="flex flex-wrap items-center gap-2.5 border-b border-white/10 bg-[#101319] px-5 py-3"
        >
          <input
            type="text"
            value={nameInput}
            onChange={(e) => setNameInput(e.target.value)}
            placeholder={defaultSaveName || 'Project name'}
            className="flex-1 min-w-[180px] rounded-md border border-white/12 bg-white/6 px-3 py-1.5 text-[12px] text-white outline-none focus:border-amber-400"
            aria-label="New project name"
          />
          <button
            type="submit"
            disabled={isSaving}
            className="flex items-center gap-1.5 rounded-md bg-amber-500 px-3.5 py-1.5 text-[12px] font-semibold text-[#0e1014] hover:bg-amber-400 disabled:opacity-60 cursor-pointer whitespace-nowrap"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isSaving ? 'Saving…' : 'Save Snapshot'}</span>
          </button>

          <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer whitespace-nowrap ml-1">
            <input
              type="checkbox"
              checked={autoSaveEnabled}
              onChange={(e) => onToggleAutoSave(e.target.checked)}
              className="accent-amber-500 cursor-pointer"
            />
            Auto-save session
          </label>
        </form>

        {/* Saved project list */}
        <div className="flex-1 overflow-y-auto studio-scroll px-5 py-3.5">
          {projects.length === 0 ? (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <FolderOpen className="h-7 w-7 text-slate-500 mb-2" aria-hidden="true" />
              <p className="text-[13px] font-medium text-slate-200">No saved projects yet</p>
              <p className="mt-1 text-[12px] text-slate-400">
                Save a snapshot above or press Ctrl+S / Cmd+S to keep your progress.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {projects.map((proj) => {
                const isActive = proj.id === activeProjectId;
                return (
                  <div
                    key={proj.id}
                    className={`flex flex-col rounded-md border bg-[#191e28] overflow-hidden ${
                      isActive ? 'border-amber-500/60' : 'border-white/10'
                    }`}
                  >
                    <div className="relative h-28 w-full bg-[#0e1014] flex items-center justify-center overflow-hidden">
                      {proj.thumbnailDataUrl ? (
                        <img
                          src={proj.thumbnailDataUrl}
                          alt={proj.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <span className="text-[11px] text-slate-500">No preview</span>
                      )}
                    </div>

                    <div className="flex flex-col gap-1.5 p-3">
                      <div className="flex items-center justify-between gap-2 min-w-0">
                        <span className="text-[13px] font-semibold text-white truncate">
                          {proj.name}
                        </span>
                        <span className="text-[10px] font-mono text-slate-400 shrink-0">
                          {formatRelativeTime(proj.updatedAt)}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] font-mono tabular-nums text-slate-400">
                        <span>{formatBytes(proj.byteLength)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{proj.lightCount} lights</span>
                        <span aria-hidden="true">·</span>
                        <span>{proj.clipCount} clips</span>
                        {proj.isAutoSave && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-300 font-sans">Auto-save</span>
                          </>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 pt-1.5">
                        <button
                          type="button"
                          onClick={() => onLoad(proj.id)}
                          className="flex-1 rounded bg-white/10 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-white/18 cursor-pointer whitespace-nowrap"
                        >
                          Resume
                        </button>
                        {!proj.isAutoSave && (
                          <button
                            type="button"
                            onClick={() => onOverwrite(proj.id)}
                            disabled={isSaving}
                            className="rounded bg-white/6 px-2 py-1.5 text-[11px] text-slate-200 hover:bg-white/14 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                            title="Overwrite with current scene"
                          >
                            Update
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onDownload(proj.id)}
                          className="rounded bg-white/6 p-1.5 text-slate-300 hover:bg-white/14 hover:text-white cursor-pointer"
                          title="Download backup GLB file"
                          aria-label={`Download ${proj.name}`}
                        >
                          <Download className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDelete(proj.id)}
                          className="rounded bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                          title="Delete saved project"
                          aria-label={`Delete ${proj.name}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-white/10 px-5 py-2.5 text-[11px] text-slate-400">
          <span>
            {lastSavedAt
              ? `Last saved ${formatRelativeTime(lastSavedAt)} · Tip: Ctrl+S / Cmd+S saves anytime`
              : 'Tip: Press Ctrl+S / Cmd+S to save your work anytime'}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-300 hover:text-white cursor-pointer font-medium"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
