import { Pause, Play, Plus, Square, Trash2 } from 'lucide-react';
import type {
  AnimationClipEdit,
  LoopMode,
  ProceduralMotionType,
} from '../types/editor';
import { SliderField } from './SliderField';

interface AnimationPanelProps {
  clips: AnimationClipEdit[];
  activeClipId: string | null;
  isPlaying: boolean;
  currentTime: number;
  currentDuration: number;
  onSelectClip: (id: string) => void;
  onTogglePlay: () => void;
  onStop: () => void;
  onScrub: (time: number) => void;
  onUpdateClip: (id: string, patch: Partial<AnimationClipEdit>) => void;
  onAddProceduralClip: (type: ProceduralMotionType, label: string) => void;
  onDeleteClip: (id: string) => void;
}

const PROCEDURAL_OPTIONS: Array<{ type: ProceduralMotionType; label: string }> = [
  { type: 'turntable', label: 'Turntable Spin' },
  { type: 'hover', label: 'Gentle Hover' },
  { type: 'pulse', label: 'Breathing Pulse' },
  { type: 'pendulum', label: 'Pendulum Sway' },
];

const LOOP_MODES: Array<{ value: LoopMode; label: string }> = [
  { value: 'repeat', label: 'Repeat' },
  { value: 'once', label: 'Once' },
  { value: 'pingpong', label: 'Ping-Pong' },
];

export function AnimationPanel({
  clips,
  activeClipId,
  isPlaying,
  currentTime,
  currentDuration,
  onSelectClip,
  onTogglePlay,
  onStop,
  onScrub,
  onUpdateClip,
  onAddProceduralClip,
  onDeleteClip,
}: AnimationPanelProps) {
  const active = clips.find((c) => c.id === activeClipId) ?? clips[0] ?? null;

  const progress =
    currentDuration > 0.001 ? Math.min(1, Math.max(0, currentTime / currentDuration)) : 0;

  return (
    <div className="flex flex-col gap-4">
      {/* Add Procedural Motion */}
      <div className="flex flex-col gap-1.5">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1">
          <Plus className="h-3 w-3 text-amber-400" />
          Add Procedural Clip
        </span>
        <div className="grid grid-cols-2 gap-1.5">
          {PROCEDURAL_OPTIONS.map((opt) => (
            <button
              key={opt.type}
              type="button"
              onClick={() => onAddProceduralClip(opt.type, opt.label)}
              className="rounded border border-white/8 bg-white/4 px-2 py-1.5 text-[11px] font-medium text-slate-200 hover:bg-white/10 transition-colors cursor-pointer truncate text-left"
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Clips List */}
      <div className="flex flex-col gap-1 border-t border-white/8 pt-3">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Clips ({clips.length})
        </span>
        {clips.length === 0 ? (
          <p className="text-[11px] text-slate-400 py-1">
            No animation clips yet. Add a procedural clip above to bake motion into the GLB.
          </p>
        ) : (
          <div className="flex flex-col gap-1">
            {clips.map((clip) => {
              const isSelected = active?.id === clip.id;
              return (
                <button
                  key={clip.id}
                  type="button"
                  onClick={() => onSelectClip(clip.id)}
                  className={`flex items-center justify-between rounded px-2.5 py-1.5 text-[12px] cursor-pointer transition-colors text-left ${
                    isSelected
                      ? 'bg-amber-500/18 text-white ring-1 ring-amber-500/40'
                      : 'bg-white/4 text-slate-300 hover:bg-white/8'
                  } ${!clip.included ? 'opacity-50 line-through' : ''}`}
                >
                  <span className="truncate">{clip.name}</span>
                  <span className="text-[10px] font-mono tabular-nums text-slate-400 shrink-0">
                    {clip.speed.toFixed(1)}×
                  </span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Active Clip Transport & Properties */}
      {active && (
        <div className="flex flex-col gap-3 border-t border-white/8 pt-3">
          {/* Scrubber */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={onTogglePlay}
                  className="flex h-7 w-7 items-center justify-center rounded bg-amber-500 text-[#0e1014] hover:bg-amber-400 cursor-pointer transition-colors"
                  aria-label={isPlaying ? 'Pause animation' : 'Play animation'}
                >
                  {isPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={onStop}
                  className="flex h-7 w-7 items-center justify-center rounded bg-white/8 text-slate-200 hover:bg-white/14 cursor-pointer transition-colors"
                  aria-label="Stop and reset animation"
                >
                  <Square className="h-3 w-3" />
                </button>
              </div>
              <span className="font-mono tabular-nums text-[11px] text-slate-300">
                {currentTime.toFixed(2)}s / {currentDuration.toFixed(2)}s
              </span>
            </div>

            <div className="relative h-2.5 flex items-center">
              <div className="relative h-1.5 w-full rounded bg-white/10 overflow-hidden">
                <div
                  className="absolute inset-y-0 left-0 bg-amber-500/85"
                  style={{ width: `${progress * 100}%` }}
                />
              </div>
              <input
                type="range"
                min={0}
                max={Math.max(currentDuration, 0.05)}
                step={0.01}
                value={Math.min(currentTime, currentDuration)}
                onChange={(e) => onScrub(parseFloat(e.target.value))}
                className="absolute inset-0 h-full w-full opacity-0 cursor-pointer"
                aria-label="Timeline scrub"
              />
            </div>
          </div>

          {/* Name & Delete */}
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={active.name}
              onChange={(e) => onUpdateClip(active.id, { name: e.target.value })}
              className="flex-1 min-w-0 rounded border border-white/10 bg-white/6 px-2 py-1 text-[12px] font-medium text-white outline-none focus:border-amber-400"
              aria-label="Animation clip name"
            />
            <button
              type="button"
              onClick={() => onDeleteClip(active.id)}
              className="rounded bg-rose-500/10 p-1.5 text-rose-300 hover:bg-rose-500/20 cursor-pointer shrink-0"
              aria-label="Delete clip"
              title="Delete clip"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* Loop mode */}
          <div className="grid grid-cols-3 gap-1 rounded bg-white/5 p-0.5">
            {LOOP_MODES.map((m) => (
              <button
                key={m.value}
                type="button"
                onClick={() => onUpdateClip(active.id, { loopMode: m.value })}
                className={`rounded py-1 text-[10px] font-medium cursor-pointer transition-colors ${
                  active.loopMode === m.value
                    ? 'bg-white/18 text-white'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-4 text-[11px] text-slate-300">
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={active.reverse}
                onChange={(e) => onUpdateClip(active.id, { reverse: e.target.checked })}
                className="accent-amber-500 cursor-pointer"
              />
              Reverse
            </label>
            <label className="flex items-center gap-1.5 cursor-pointer">
              <input
                type="checkbox"
                checked={active.included}
                onChange={(e) => onUpdateClip(active.id, { included: e.target.checked })}
                className="accent-amber-500 cursor-pointer"
              />
              Include in GLB
            </label>
          </div>

          {/* Sliders */}
          <SliderField
            label="Speed"
            value={active.speed}
            min={0.2}
            max={3.5}
            step={0.05}
            format={(v) => `${v.toFixed(2)}×`}
            onChange={(v) => onUpdateClip(active.id, { speed: v })}
          />
          <div className="grid grid-cols-2 gap-3">
            <SliderField
              label="Trim Start"
              value={active.trimStart}
              min={0}
              max={Math.max(active.originalDuration - 0.1, 0)}
              step={0.05}
              format={(v) => `${v.toFixed(2)}s`}
              onChange={(v) =>
                onUpdateClip(active.id, {
                  trimStart: Math.min(v, active.trimEnd - 0.08),
                })
              }
            />
            <SliderField
              label="Trim End"
              value={active.trimEnd}
              min={0.1}
              max={active.originalDuration}
              step={0.05}
              format={(v) => `${v.toFixed(2)}s`}
              onChange={(v) =>
                onUpdateClip(active.id, {
                  trimEnd: Math.max(v, active.trimStart + 0.08),
                })
              }
            />
          </div>
        </div>
      )}
    </div>
  );
}
