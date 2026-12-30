import { Layers, RotateCcw } from 'lucide-react';
import type { AOSettings, EnvironmentSettings, ShadowSettings } from '../types/editor';
import { SliderField } from './SliderField';

interface EffectsPanelProps {
  shadows: ShadowSettings;
  ao: AOSettings;
  environment: EnvironmentSettings;
  hasEmbeddedAoMap: boolean;
  isSoftwareGl: boolean;
  onChangeShadows: (patch: Partial<ShadowSettings>) => void;
  onChangeAO: (patch: Partial<AOSettings>) => void;
  onChangeEnvironment: (patch: Partial<EnvironmentSettings>) => void;
  onBakeVertexAO: () => void;
  onClearVertexAO: () => void;
}

const MAP_SIZES: Array<ShadowSettings['mapSize']> = [512, 1024, 2048, 4096];

export function EffectsPanel({
  shadows,
  ao,
  environment,
  hasEmbeddedAoMap,
  isSoftwareGl,
  onChangeShadows,
  onChangeAO,
  onChangeEnvironment,
  onBakeVertexAO,
  onClearVertexAO,
}: EffectsPanelProps) {
  return (
    <div className="flex flex-col gap-4">
      {/* Shadows */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between border-b border-white/8 pb-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-200">
            Shadows
          </span>
          <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={shadows.enabled}
              onChange={(e) => onChangeShadows({ enabled: e.target.checked })}
              className="accent-amber-500 cursor-pointer"
            />
            Enabled
          </label>
        </div>

        <SliderField
          label="Softness"
          value={shadows.radius}
          min={0.5}
          max={10}
          step={0.25}
          format={(v) => v.toFixed(1)}
          disabled={!shadows.enabled}
          onChange={(v) => onChangeShadows({ radius: v })}
        />
        <SliderField
          label="Floor Opacity"
          value={shadows.groundOpacity}
          min={0}
          max={0.9}
          step={0.02}
          onChange={(v) => onChangeShadows({ groundOpacity: v })}
        />
        <div className="grid grid-cols-2 gap-3">
          <SliderField
            label="Depth Bias"
            value={shadows.bias}
            min={-0.005}
            max={0.002}
            step={0.0001}
            format={(v) => v.toFixed(4)}
            disabled={!shadows.enabled}
            onChange={(v) => onChangeShadows({ bias: v })}
          />
          <SliderField
            label="Normal Bias"
            value={shadows.normalBias}
            min={0}
            max={0.12}
            step={0.005}
            format={(v) => v.toFixed(3)}
            disabled={!shadows.enabled}
            onChange={(v) => onChangeShadows({ normalBias: v })}
          />
        </div>

        <div className="flex items-center justify-between gap-2 pt-0.5">
          <div className="flex items-center gap-1">
            {MAP_SIZES.map((sz) => (
              <button
                key={sz}
                type="button"
                disabled={!shadows.enabled}
                onClick={() => onChangeShadows({ mapSize: sz })}
                className={`rounded px-1.5 py-0.5 text-[10px] font-mono tabular-nums cursor-pointer transition-colors disabled:opacity-40 ${
                  shadows.mapSize === sz
                    ? 'bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/45'
                    : 'bg-white/5 text-slate-300 hover:bg-white/12'
                }`}
              >
                {sz}
              </button>
            ))}
          </div>
          <div className="flex items-center gap-2.5 text-[11px] text-slate-300">
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={shadows.showGround}
                onChange={(e) => onChangeShadows({ showGround: e.target.checked })}
                className="accent-amber-500 cursor-pointer"
              />
              Floor
            </label>
            <label className="flex items-center gap-1 cursor-pointer">
              <input
                type="checkbox"
                checked={shadows.showGrid}
                onChange={(e) => onChangeShadows({ showGrid: e.target.checked })}
                className="accent-amber-500 cursor-pointer"
              />
              Grid
            </label>
          </div>
        </div>
      </div>

      {/* Ambient Occlusion */}
      <div className="flex flex-col gap-2.5 border-t border-white/8 pt-3">
        <div className="flex items-center justify-between border-b border-white/8 pb-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-200">
            Ambient Occlusion
          </span>
          <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={ao.ssaoEnabled}
              onChange={(e) => onChangeAO({ ssaoEnabled: e.target.checked })}
              className="accent-amber-500 cursor-pointer"
            />
            SSAO
          </label>
        </div>

        <SliderField
          label="SSAO Strength"
          value={ao.ssaoIntensity}
          min={0}
          max={2.6}
          step={0.05}
          disabled={!ao.ssaoEnabled}
          onChange={(v) => onChangeAO({ ssaoIntensity: v })}
        />
        <SliderField
          label="SSAO Radius"
          value={ao.ssaoRadius}
          min={0.08}
          max={1.4}
          step={0.02}
          disabled={!ao.ssaoEnabled}
          onChange={(v) => onChangeAO({ ssaoRadius: v })}
        />
        <div className="grid grid-cols-2 gap-3">
          <SliderField
            label="Bake Strength"
            value={ao.bakedAoStrength}
            min={0.1}
            max={1.0}
            step={0.05}
            onChange={(v) => onChangeAO({ bakedAoStrength: v })}
          />
          <SliderField
            label={hasEmbeddedAoMap ? 'Material AO' : 'Bake Radius'}
            value={hasEmbeddedAoMap ? ao.materialAoIntensity : ao.bakedAoRadius}
            min={hasEmbeddedAoMap ? 0 : 0.3}
            max={hasEmbeddedAoMap ? 2 : 3}
            step={0.05}
            onChange={(v) =>
              hasEmbeddedAoMap
                ? onChangeAO({ materialAoIntensity: v })
                : onChangeAO({ bakedAoRadius: v })
            }
          />
        </div>

        <div className="flex items-center gap-2 pt-0.5">
          <button
            type="button"
            onClick={onBakeVertexAO}
            className="flex flex-1 items-center justify-center gap-1.5 rounded bg-white/10 px-2.5 py-1.5 text-[11px] font-medium text-white hover:bg-white/16 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Layers className="h-3 w-3 text-amber-400" aria-hidden="true" />
            <span>{ao.bakedAoApplied ? 'Re-bake Shadows & AO' : 'Bake Shadows & AO'}</span>
          </button>
          {ao.bakedAoApplied && (
            <button
              type="button"
              onClick={onClearVertexAO}
              className="flex items-center gap-1 rounded bg-white/5 px-2 py-1.5 text-[11px] text-slate-300 hover:bg-white/12 cursor-pointer whitespace-nowrap"
              title="Revert baked vertex AO"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>Clear</span>
            </button>
          )}
        </div>
        {isSoftwareGl && (
          <p className="text-[10px] text-slate-400 leading-tight">
            Bake AO embeds smooth occlusion into vertex colors for universal GLB viewers.
          </p>
        )}
      </div>

      {/* Environment & Tone */}
      <div className="flex flex-col gap-2.5 border-t border-white/8 pt-3">
        <div className="flex items-center justify-between border-b border-white/8 pb-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-200">
            Environment &amp; Tone
          </span>
          <div className="flex items-center gap-1.5">
            <span className="text-[10px] text-slate-400">BG</span>
            <input
              type="color"
              value={environment.backgroundColor}
              onChange={(e) => onChangeEnvironment({ backgroundColor: e.target.value })}
              className="h-4.5 w-6 cursor-pointer rounded border border-white/15 bg-transparent"
              aria-label="Background color"
            />
          </div>
        </div>

        <SliderField
          label="Exposure"
          value={environment.exposure}
          min={0.3}
          max={2.4}
          step={0.02}
          onChange={(v) => onChangeEnvironment({ exposure: v })}
        />
        <SliderField
          label="Reflection IBL"
          value={environment.envIntensity}
          min={0}
          max={2.0}
          step={0.02}
          onChange={(v) => onChangeEnvironment({ envIntensity: v })}
        />
        <SliderField
          label="Hemisphere Fill"
          value={environment.hemiIntensity}
          min={0}
          max={2.5}
          step={0.05}
          onChange={(v) => onChangeEnvironment({ hemiIntensity: v })}
        />
        <div className="flex items-center justify-between gap-3 pt-0.5">
          <label className="flex items-center gap-2 text-[11px] text-slate-300">
            <span>Sky</span>
            <input
              type="color"
              value={environment.hemiSkyColor}
              onChange={(e) => onChangeEnvironment({ hemiSkyColor: e.target.value })}
              className="h-5 w-8 cursor-pointer rounded border border-white/15 bg-transparent"
            />
          </label>
          <label className="flex items-center gap-2 text-[11px] text-slate-300">
            <span>Ground</span>
            <input
              type="color"
              value={environment.hemiGroundColor}
              onChange={(e) => onChangeEnvironment({ hemiGroundColor: e.target.value })}
              className="h-5 w-8 cursor-pointer rounded border border-white/15 bg-transparent"
            />
          </label>
        </div>
      </div>
    </div>
  );
}
