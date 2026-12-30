import { Copy, Crosshair, Eye, EyeOff, Move, Plus, Trash2 } from 'lucide-react';
import type { GizmoMode, LightConfig, LightType, LightingPreset } from '../types/editor';
import { LIGHTING_PRESETS } from '../engine/presets';
import { SliderField } from './SliderField';

interface LightsPanelProps {
  lights: LightConfig[];
  selectedLightId: string | null;
  gizmoMode: GizmoMode;
  onSelectLight: (id: string) => void;
  onAddLight: (type: LightType) => void;
  onUpdateLight: (id: string, patch: Partial<LightConfig>) => void;
  onDuplicateLight: (id: string) => void;
  onDeleteLight: (id: string) => void;
  onApplyPreset: (preset: LightingPreset) => void;
  onSetGizmoMode: (mode: GizmoMode) => void;
}

export function LightsPanel({
  lights,
  selectedLightId,
  gizmoMode,
  onSelectLight,
  onAddLight,
  onUpdateLight,
  onDuplicateLight,
  onDeleteLight,
  onApplyPreset,
  onSetGizmoMode,
}: LightsPanelProps) {
  const selected = lights.find((l) => l.id === selectedLightId) ?? lights[0] ?? null;
  const maxIntensity = selected?.type === 'directional' ? 8 : 80;
  const intensityStep = selected?.type === 'directional' ? 0.05 : 0.5;

  return (
    <div className="flex flex-col gap-4">
      {/* Presets */}
      <div className="flex flex-col gap-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Lighting Presets
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          {LIGHTING_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => onApplyPreset(preset)}
              title={preset.description}
              className="rounded border border-white/8 bg-white/4 px-2 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-white/10 transition-colors cursor-pointer truncate text-left"
            >
              {preset.label}
            </button>
          ))}
        </div>
      </div>

      {/* Add Light & Gizmo Toggle */}
      <div className="flex flex-col gap-1.5 border-t border-white/8 pt-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Add Light
          </span>
          <button
            type="button"
            onClick={() => onSetGizmoMode(gizmoMode === 'translate' ? 'off' : 'translate')}
            className={`flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-medium transition-colors cursor-pointer whitespace-nowrap ${
              gizmoMode === 'translate'
                ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/50'
                : 'bg-white/5 text-slate-300 hover:bg-white/12'
            }`}
            title="Toggle 3D move handle (G)"
          >
            <Move className="h-3 w-3" aria-hidden="true" />
            <span>Move Handle</span>
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1.5">
          <button
            type="button"
            onClick={() => onAddLight('point')}
            className="flex items-center justify-center gap-1 rounded bg-white/6 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-white/12 transition-colors cursor-pointer"
          >
            <Plus className="h-3 w-3" />
            <span>Point</span>
          </button>
          <button
            type="button"
            onClick={() => onAddLight('spot')}
            className="flex items-center justify-center gap-1 rounded bg-white/6 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-white/12 transition-colors cursor-pointer"
          >
            <Plus className="h-3 w-3" />
            <span>Spot</span>
          </button>
          <button
            type="button"
            onClick={() => onAddLight('directional')}
            className="flex items-center justify-center gap-1 rounded bg-white/6 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-white/12 transition-colors cursor-pointer"
          >
            <Plus className="h-3 w-3" />
            <span>Dir</span>
          </button>
        </div>
      </div>

      {/* Selected Light Inspector */}
      {selected ? (
        <div className="flex flex-col gap-3 border-t border-white/8 pt-3">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={selected.name}
              onChange={(e) => onUpdateLight(selected.id, { name: e.target.value })}
              className="flex-1 min-w-0 rounded border border-white/10 bg-white/6 px-2 py-1 text-[12px] font-medium text-white outline-none focus:border-amber-400"
              aria-label="Light name"
            />
            <button
              type="button"
              onClick={() => onUpdateLight(selected.id, { enabled: !selected.enabled })}
              className="rounded bg-white/6 p-1.5 text-slate-300 hover:bg-white/12 hover:text-white cursor-pointer"
              title={selected.enabled ? 'Disable light' : 'Enable light'}
              aria-label={selected.enabled ? 'Disable light' : 'Enable light'}
            >
              {selected.enabled ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => onDuplicateLight(selected.id)}
              className="rounded bg-white/6 p-1.5 text-slate-300 hover:bg-white/12 hover:text-white cursor-pointer"
              title="Duplicate light"
              aria-label="Duplicate light"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={lights.length <= 1}
              onClick={() => onDeleteLight(selected.id)}
              className="rounded bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 disabled:opacity-35 cursor-pointer"
              title="Remove light"
              aria-label="Remove light"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
            <span className="font-mono text-[10px] uppercase tracking-wider text-amber-300">
              {selected.type === 'point'
                ? 'Point (Omnidirectional)'
                : selected.type === 'spot'
                  ? 'Spot Light'
                  : 'Directional Light'}
            </span>
            <div className="flex items-center gap-2">
              <input
                type="color"
                value={selected.color}
                onChange={(e) => onUpdateLight(selected.id, { color: e.target.value })}
                className="h-5 w-7 cursor-pointer rounded border border-white/15 bg-transparent"
                aria-label="Light color"
              />
              <label className="flex items-center gap-1 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={selected.castShadow}
                  onChange={(e) =>
                    onUpdateLight(selected.id, { castShadow: e.target.checked })
                  }
                  className="accent-amber-500 cursor-pointer"
                />
                Shadow
              </label>
            </div>
          </div>

          {selected.type === 'point' && (
            <div className="flex items-center justify-between gap-2 rounded border border-white/8 bg-white/4 px-2.5 py-1.5">
              <span className="text-[10px] text-slate-300 leading-tight">
                Emits equally in all directions from its center.
              </span>
              <button
                type="button"
                onClick={() =>
                  onUpdateLight(selected.id, { position: [0, 1.2, 0] })
                }
                className="flex items-center gap-1 rounded bg-white/10 px-2 py-1 text-[10px] font-medium text-white hover:bg-white/16 cursor-pointer whitespace-nowrap shrink-0"
                title="Move point light to the center of the scene"
              >
                <Crosshair className="h-3 w-3 text-amber-400" />
                <span>Center</span>
              </button>
            </div>
          )}

          {/* Intensity */}
          <SliderField
            label="Intensity"
            value={selected.intensity}
            min={0}
            max={maxIntensity}
            step={intensityStep}
            format={(v) => v.toFixed(selected.type === 'directional' ? 2 : 1)}
            onChange={(v) => onUpdateLight(selected.id, { intensity: v })}
          />

          {/* Transform Position */}
          <div className="flex flex-col gap-2 border-t border-white/8 pt-2.5">
            <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Position
            </span>
            <SliderField
              label="X"
              value={selected.position[0]}
              min={-12}
              max={12}
              step={0.1}
              format={(v) => v.toFixed(1)}
              onChange={(v) =>
                onUpdateLight(selected.id, {
                  position: [v, selected.position[1], selected.position[2]],
                })
              }
            />
            <SliderField
              label="Y"
              value={selected.position[1]}
              min={selected.type === 'point' ? -4 : 0.2}
              max={14}
              step={0.1}
              format={(v) => v.toFixed(1)}
              onChange={(v) =>
                onUpdateLight(selected.id, {
                  position: [selected.position[0], v, selected.position[2]],
                })
              }
            />
            <SliderField
              label="Z"
              value={selected.position[2]}
              min={-12}
              max={12}
              step={0.1}
              format={(v) => v.toFixed(1)}
              onChange={(v) =>
                onUpdateLight(selected.id, {
                  position: [selected.position[0], selected.position[1], v],
                })
              }
            />
          </div>

          {/* Type-specific settings */}
          {selected.type === 'point' && (
            <div className="flex flex-col gap-2 border-t border-white/8 pt-2.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Point Light
              </span>
              <SliderField
                label="Range"
                value={selected.distance}
                min={0}
                max={40}
                step={0.5}
                format={(v) => (v === 0 ? 'Infinite' : `${v.toFixed(1)}m`)}
                onChange={(v) => onUpdateLight(selected.id, { distance: v })}
              />
            </div>
          )}

          {selected.type === 'spot' && (
            <div className="flex flex-col gap-2 border-t border-white/8 pt-2.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Spot Cone &amp; Target
              </span>
              <SliderField
                label="Range"
                value={selected.distance}
                min={0}
                max={40}
                step={0.5}
                format={(v) => (v === 0 ? 'Infinite' : `${v.toFixed(1)}m`)}
                onChange={(v) => onUpdateLight(selected.id, { distance: v })}
              />
              <SliderField
                label="Cone Angle"
                value={selected.angle}
                min={0.12}
                max={Math.PI / 2 - 0.05}
                step={0.02}
                format={(v) => `${Math.round((v * 180) / Math.PI)}°`}
                onChange={(v) => onUpdateLight(selected.id, { angle: v })}
              />
              <SliderField
                label="Penumbra"
                value={selected.penumbra}
                min={0}
                max={1}
                step={0.02}
                onChange={(v) => onUpdateLight(selected.id, { penumbra: v })}
              />
              <SliderField
                label="Aim Height"
                value={selected.target[1]}
                min={0}
                max={4}
                step={0.1}
                format={(v) => v.toFixed(1)}
                onChange={(v) =>
                  onUpdateLight(selected.id, {
                    target: [selected.target[0], v, selected.target[2]],
                  })
                }
              />
            </div>
          )}

          {selected.type === 'directional' && (
            <div className="flex flex-col gap-2 border-t border-white/8 pt-2.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Direction Target
              </span>
              <SliderField
                label="Aim Height"
                value={selected.target[1]}
                min={0}
                max={4}
                step={0.1}
                format={(v) => v.toFixed(1)}
                onChange={(v) =>
                  onUpdateLight(selected.id, {
                    target: [selected.target[0], v, selected.target[2]],
                  })
                }
              />
            </div>
          )}

          {/* Compact switch list for quick cycling */}
          {lights.length > 1 && (
            <div className="flex flex-col gap-1 border-t border-white/8 pt-2.5">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                All Lights
              </span>
              <div className="flex flex-col gap-0.5">
                {lights.map((l) => (
                  <button
                    key={l.id}
                    type="button"
                    onClick={() => onSelectLight(l.id)}
                    className={`flex items-center justify-between rounded px-2 py-1 text-[11px] cursor-pointer transition-colors ${
                      selected.id === l.id
                        ? 'bg-white/12 text-white'
                        : 'text-slate-400 hover:bg-white/6 hover:text-slate-200'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <span
                        className="h-2 w-2 rounded-full shrink-0"
                        style={{ backgroundColor: l.color, opacity: l.enabled ? 1 : 0.3 }}
                      />
                      <span className="truncate">{l.name}</span>
                    </span>
                    <span className="text-[9px] font-mono text-slate-500">
                      {l.type === 'directional' ? 'DIR' : l.type === 'spot' ? 'SPT' : 'PNT'}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <p className="text-[12px] text-slate-400">Add a light to start shaping the scene.</p>
      )}
    </div>
  );
}
