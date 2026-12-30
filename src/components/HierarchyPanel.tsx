import { useState } from 'react';
import {
  Box,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  Film,
  Lightbulb,
  PanelLeftClose,
  Plus,
  Sparkles,
  Sun,
} from 'lucide-react';
import type {
  AnimationClipEdit,
  DockTab,
  LightConfig,
  LightType,
  ModelStats,
  SceneMaterialSummary,
} from '../types/editor';

interface HierarchyPanelProps {
  open: boolean;
  activeTab: DockTab;
  modelStats: ModelStats | null;
  lights: LightConfig[];
  selectedLightId: string | null;
  materials: SceneMaterialSummary[];
  selectedMaterialUuid: string | null;
  clips: AnimationClipEdit[];
  activeClipId: string | null;
  onClose: () => void;
  onSelectTab: (tab: DockTab) => void;
  onSelectLight: (id: string) => void;
  onToggleLightEnabled: (id: string, enabled: boolean) => void;
  onAddLight: (type: LightType) => void;
  onSelectMaterial: (uuid: string) => void;
  onSelectClip: (id: string) => void;
}

function formatCount(n: number): string {
  if (n >= 1000) return `${(n / 1000).toFixed(1)}k`;
  return String(n);
}

export function HierarchyPanel({
  open,
  activeTab,
  modelStats,
  lights,
  selectedLightId,
  materials,
  selectedMaterialUuid,
  clips,
  activeClipId,
  onClose,
  onSelectTab,
  onSelectLight,
  onToggleLightEnabled,
  onAddLight,
  onSelectMaterial,
  onSelectClip,
}: HierarchyPanelProps) {
  const [lightsOpen, setLightsOpen] = useState(true);
  const [materialsOpen, setMaterialsOpen] = useState(true);
  const [clipsOpen, setClipsOpen] = useState(true);

  if (!open) return null;

  return (
    <aside
      className="fixed inset-y-11 left-0 z-20 flex w-[256px] shrink-0 flex-col border-r border-white/10 bg-[#12151c] lg:static lg:inset-auto lg:w-[248px] shadow-2xl lg:shadow-none"
      aria-label="Scene Hierarchy"
    >
      {/* Header */}
      <div className="flex h-9 shrink-0 items-center justify-between border-b border-white/10 bg-[#101319] px-3">
        <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
          Hierarchy
        </span>
        <button
          type="button"
          onClick={onClose}
          className="rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
          title="Collapse Hierarchy"
          aria-label="Collapse Hierarchy"
        >
          <PanelLeftClose className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* Scrollable Tree */}
      <div className="flex-1 min-h-0 overflow-y-auto studio-scroll py-2 px-1.5 flex flex-col gap-1">
        {/* Scene Root */}
        <button
          type="button"
          onClick={() => onSelectTab('effects')}
          className={`flex items-center gap-2 rounded px-2 py-1.5 text-left text-[12px] transition-colors cursor-pointer ${
            activeTab === 'effects'
              ? 'bg-amber-500/15 text-amber-200 ring-1 ring-amber-500/35'
              : 'text-slate-200 hover:bg-white/6'
          }`}
        >
          <Box className="h-3.5 w-3.5 text-amber-400 shrink-0" />
          <div className="flex flex-col min-w-0 flex-1">
            <span className="truncate font-medium">
              {modelStats?.name || 'Scene'}
            </span>
            {modelStats && (
              <span className="text-[10px] font-mono tabular-nums text-slate-400">
                {modelStats.meshes} meshes · {formatCount(modelStats.triangles)} tris
              </span>
            )}
          </div>
        </button>

        {/* Lights Section */}
        <div className="mt-1.5">
          <div className="flex items-center justify-between px-1 py-1">
            <button
              type="button"
              onClick={() => setLightsOpen((v) => !v)}
              className="flex items-center gap-1 text-[11px] font-semibold text-slate-300 hover:text-white cursor-pointer"
            >
              {lightsOpen ? (
                <ChevronDown className="h-3 w-3 text-slate-400" />
              ) : (
                <ChevronRight className="h-3 w-3 text-slate-400" />
              )}
              <Sun className="h-3 w-3 text-amber-400" />
              <span>Lights</span>
              <span className="ml-0.5 text-[10px] font-mono text-slate-500">
                {lights.length}
              </span>
            </button>
            <div className="flex items-center gap-0.5">
              <button
                type="button"
                onClick={() => onAddLight('point')}
                className="rounded px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                title="Add Point Light (Omnidirectional)"
              >
                +Pt
              </button>
              <button
                type="button"
                onClick={() => onAddLight('spot')}
                className="rounded px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                title="Add Spot Light"
              >
                +Sp
              </button>
              <button
                type="button"
                onClick={() => onAddLight('directional')}
                className="rounded px-1.5 py-0.5 text-[10px] text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                title="Add Directional Light"
              >
                +Dr
              </button>
            </div>
          </div>

          {lightsOpen && (
            <div className="flex flex-col gap-0.5 pl-3">
              {lights.map((l) => {
                const selected = activeTab === 'lights' && selectedLightId === l.id;
                return (
                  <div
                    key={l.id}
                    onClick={() => onSelectLight(l.id)}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectLight(l.id);
                      }
                    }}
                    className={`flex items-center justify-between gap-1.5 rounded px-2 py-1 text-[12px] cursor-pointer transition-colors ${
                      selected
                        ? 'bg-amber-500/18 text-white ring-1 ring-amber-500/40'
                        : 'text-slate-300 hover:bg-white/6 hover:text-white'
                    }`}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Lightbulb
                        className="h-3 w-3 shrink-0"
                        style={{ color: l.color, opacity: l.enabled ? 1 : 0.35 }}
                      />
                      <span className={`truncate ${!l.enabled ? 'line-through opacity-50' : ''}`}>
                        {l.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="text-[9px] font-mono text-slate-500">
                        {l.type === 'directional' ? 'DIR' : l.type === 'spot' ? 'SPT' : 'PNT'}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleLightEnabled(l.id, !l.enabled);
                        }}
                        className="p-0.5 text-slate-400 hover:text-white cursor-pointer"
                        aria-label={l.enabled ? `Hide ${l.name}` : `Show ${l.name}`}
                      >
                        {l.enabled ? (
                          <Eye className="h-3 w-3" />
                        ) : (
                          <EyeOff className="h-3 w-3" />
                        )}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Scene Effects shortcut */}
        <button
          type="button"
          onClick={() => onSelectTab('effects')}
          className={`mt-1 flex items-center gap-1.5 rounded px-2 py-1 text-[11px] font-medium cursor-pointer transition-colors ${
            activeTab === 'effects'
              ? 'bg-white/10 text-white'
              : 'text-slate-300 hover:bg-white/6 hover:text-white'
          }`}
        >
          <Sparkles className="h-3 w-3 text-slate-400 shrink-0" />
          <span>Shadows, AO &amp; Environment</span>
        </button>

        {/* Materials Section */}
        <div className="mt-1.5">
          <button
            type="button"
            onClick={() => setMaterialsOpen((v) => !v)}
            className="flex w-full items-center gap-1 px-1 py-1 text-[11px] font-semibold text-slate-300 hover:text-white cursor-pointer"
          >
            {materialsOpen ? (
              <ChevronDown className="h-3 w-3 text-slate-400" />
            ) : (
              <ChevronRight className="h-3 w-3 text-slate-400" />
            )}
            <span className="h-2.5 w-2.5 rounded-full border border-white/25 bg-slate-400/50" />
            <span>Materials</span>
            <span className="ml-0.5 text-[10px] font-mono text-slate-500">
              {materials.length}
            </span>
          </button>

          {materialsOpen && (
            <div className="flex flex-col gap-0.5 pl-3">
              {materials.length === 0 ? (
                <span className="px-2 py-1 text-[11px] text-slate-500">
                  No editable materials
                </span>
              ) : (
                materials.map((m) => {
                  const selected =
                    activeTab === 'material' && selectedMaterialUuid === m.uuid;
                  return (
                    <button
                      key={m.uuid}
                      type="button"
                      onClick={() => onSelectMaterial(m.uuid)}
                      className={`flex items-center justify-between gap-2 rounded px-2 py-1 text-[12px] cursor-pointer text-left transition-colors ${
                        selected
                          ? 'bg-amber-500/18 text-white ring-1 ring-amber-500/40'
                          : 'text-slate-300 hover:bg-white/6 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="h-2.5 w-2.5 rounded-sm border border-white/25 shrink-0"
                          style={{ backgroundColor: m.color }}
                        />
                        <span className="truncate">{m.name}</span>
                      </div>
                      {m.meshCount > 1 && (
                        <span className="text-[10px] font-mono text-slate-500 shrink-0">
                          {m.meshCount}
                        </span>
                      )}
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Animations Section */}
        <div className="mt-1.5">
          <div className="flex items-center justify-between px-1 py-1">
            <button
              type="button"
              onClick={() => setClipsOpen((v) => !v)}
              className="flex items-center gap-1 text-[11px] font-semibold text-slate-300 hover:text-white cursor-pointer"
            >
              {clipsOpen ? (
                <ChevronDown className="h-3 w-3 text-slate-400" />
              ) : (
                <ChevronRight className="h-3 w-3 text-slate-400" />
              )}
              <Film className="h-3 w-3 text-slate-400" />
              <span>Animations</span>
              <span className="ml-0.5 text-[10px] font-mono text-slate-500">
                {clips.length}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onSelectTab('animation')}
              className="rounded p-0.5 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
              title="Open Animation Inspector"
              aria-label="Open Animation Inspector"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>

          {clipsOpen && (
            <div className="flex flex-col gap-0.5 pl-3">
              {clips.length === 0 ? (
                <button
                  type="button"
                  onClick={() => onSelectTab('animation')}
                  className="px-2 py-1 text-left text-[11px] text-slate-500 hover:text-amber-300 cursor-pointer"
                >
                  + Add motion clip…
                </button>
              ) : (
                clips.map((c) => {
                  const selected = activeTab === 'animation' && activeClipId === c.id;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onSelectClip(c.id)}
                      className={`flex items-center justify-between gap-2 rounded px-2 py-1 text-[12px] cursor-pointer text-left transition-colors ${
                        selected
                          ? 'bg-amber-500/18 text-white ring-1 ring-amber-500/40'
                          : 'text-slate-300 hover:bg-white/6 hover:text-white'
                      }`}
                    >
                      <span
                        className={`truncate ${
                          !c.included ? 'line-through opacity-50' : ''
                        }`}
                      >
                        {c.name}
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-slate-500 shrink-0">
                        {c.speed.toFixed(1)}×
                      </span>
                    </button>
                  );
                })
              )}
            </div>
          )}
        </div>
      </div>

      {/* Subtle Footer Hint */}
      <div className="shrink-0 border-t border-white/8 px-3 py-2 text-[10px] text-slate-500 leading-snug">
        Click any mesh in the viewport to inspect its material · Drag lights with Move Handle (G).
      </div>
    </aside>
  );
}
