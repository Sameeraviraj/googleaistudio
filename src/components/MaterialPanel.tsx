import { useRef } from 'react';
import { Copy, ImagePlus, X } from 'lucide-react';
import type {
  MaterialPatch,
  MaterialSnapshot,
  MaterialTextureChannel,
  SceneMaterialSummary,
} from '../types/editor';
import { SliderField } from './SliderField';

interface MaterialPanelProps {
  materials: SceneMaterialSummary[];
  selected: MaterialSnapshot | null;
  onSelectMaterial: (uuid: string) => void;
  onUpdate: (uuid: string, patch: MaterialPatch) => void;
  onUploadTexture: (uuid: string, channel: MaterialTextureChannel, file: File) => void;
  onClearTexture: (uuid: string, channel: MaterialTextureChannel) => void;
  onMakeUnique: () => void;
}

interface TextureSlotProps {
  label: string;
  channel: MaterialTextureChannel;
  info: MaterialSnapshot['textures'][MaterialTextureChannel];
  onPick: (channel: MaterialTextureChannel, file: File) => void;
  onClear: (channel: MaterialTextureChannel) => void;
}

function TextureSlot({ label, channel, info, onPick, onClear }: TextureSlotProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);

  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <input
        ref={inputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onPick(channel, f);
          e.target.value = '';
        }}
      />
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="group relative h-8 w-8 shrink-0 overflow-hidden rounded border border-white/15 bg-white/6 hover:border-amber-400/70 transition-colors cursor-pointer flex items-center justify-center"
        title={info ? `Replace ${label}` : `Upload ${label}`}
      >
        {info?.previewUrl ? (
          <img src={info.previewUrl} alt={label} className="h-full w-full object-cover" />
        ) : (
          <ImagePlus className="h-3.5 w-3.5 text-slate-400 group-hover:text-amber-300" />
        )}
      </button>
      <div className="flex flex-col min-w-0 flex-1">
        <span className="text-[11px] font-medium text-slate-200 truncate">{label}</span>
        <div className="flex items-center gap-1.5 min-w-0">
          <button
            type="button"
            onClick={() => inputRef.current?.click()}
            className="text-[10px] text-slate-400 hover:text-amber-300 truncate cursor-pointer text-left"
          >
            {info ? info.name : 'Assign texture…'}
          </button>
          {info && (
            <button
              type="button"
              onClick={() => onClear(channel)}
              className="text-slate-500 hover:text-rose-300 cursor-pointer shrink-0"
              aria-label={`Remove ${label}`}
              title={`Remove ${label}`}
            >
              <X className="h-3 w-3" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function MaterialPanel({
  materials,
  selected,
  onSelectMaterial,
  onUpdate,
  onUploadTexture,
  onClearTexture,
  onMakeUnique,
}: MaterialPanelProps) {
  if (materials.length === 0) {
    return (
      <p className="text-[12px] text-slate-400 py-2">
        No editable standard PBR materials found in this model.
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-3.5">
      {/* Selector & Name */}
      <div className="flex flex-col gap-2">
        <select
          value={selected?.uuid ?? ''}
          onChange={(e) => onSelectMaterial(e.target.value)}
          className="w-full rounded border border-white/12 bg-[#1a1f29] px-2.5 py-1.5 text-[12px] text-white outline-none focus:border-amber-400 cursor-pointer"
          aria-label="Select material"
        >
          {materials.map((m) => (
            <option key={m.uuid} value={m.uuid}>
              {m.name} {m.meshCount > 1 ? `(${m.meshCount} meshes)` : ''}
            </option>
          ))}
        </select>

        {selected && (
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={selected.name}
              onChange={(e) => onUpdate(selected.uuid, { name: e.target.value })}
              className="flex-1 min-w-0 rounded border border-white/10 bg-white/6 px-2 py-1 text-[11px] font-medium text-white outline-none focus:border-amber-400"
              aria-label="Material name"
            />
            {selected.isShared && (
              <button
                type="button"
                onClick={onMakeUnique}
                className="flex items-center gap-1 rounded bg-white/8 px-2 py-1 text-[10px] text-slate-200 hover:bg-white/14 cursor-pointer whitespace-nowrap shrink-0"
                title="Clone this material for only the selected mesh"
              >
                <Copy className="h-3 w-3 text-amber-400" />
                <span>Unique</span>
              </button>
            )}
          </div>
        )}

        {selected && (
          <span className="text-[10px] text-slate-400 truncate">
            Object: <span className="text-slate-200">{selected.meshName}</span>
          </span>
        )}
      </div>

      {selected ? (
        <>
          {/* Surface Inputs */}
          <div className="flex flex-col gap-2.5 border-t border-white/8 pt-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Surface Inputs
              </span>
              <div className="flex items-center gap-1.5">
                <span className="text-[10px] text-slate-400">Albedo</span>
                <input
                  type="color"
                  value={selected.color}
                  onChange={(e) => onUpdate(selected.uuid, { color: e.target.value })}
                  className="h-5 w-7 cursor-pointer rounded border border-white/15 bg-transparent"
                  aria-label="Base albedo color"
                />
              </div>
            </div>

            <TextureSlot
              label="Base Map (Albedo)"
              channel="map"
              info={selected.textures.map}
              onPick={(ch, file) => onUploadTexture(selected.uuid, ch, file)}
              onClear={(ch) => onClearTexture(selected.uuid, ch)}
            />

            <SliderField
              label="Metallic"
              value={selected.metalness}
              min={0}
              max={1}
              step={0.01}
              onChange={(v) => onUpdate(selected.uuid, { metalness: v })}
            />
            <TextureSlot
              label="Metallic Map"
              channel="metalnessMap"
              info={selected.textures.metalnessMap}
              onPick={(ch, file) => onUploadTexture(selected.uuid, ch, file)}
              onClear={(ch) => onClearTexture(selected.uuid, ch)}
            />

            <SliderField
              label="Roughness"
              value={selected.roughness}
              min={0}
              max={1}
              step={0.01}
              onChange={(v) => onUpdate(selected.uuid, { roughness: v })}
            />
            <TextureSlot
              label="Roughness Map"
              channel="roughnessMap"
              info={selected.textures.roughnessMap}
              onPick={(ch, file) => onUploadTexture(selected.uuid, ch, file)}
              onClear={(ch) => onClearTexture(selected.uuid, ch)}
            />

            <TextureSlot
              label="Normal Map"
              channel="normalMap"
              info={selected.textures.normalMap}
              onPick={(ch, file) => onUploadTexture(selected.uuid, ch, file)}
              onClear={(ch) => onClearTexture(selected.uuid, ch)}
            />
            <SliderField
              label="Normal Strength"
              value={selected.normalScale}
              min={0}
              max={2.5}
              step={0.05}
              disabled={!selected.textures.normalMap}
              onChange={(v) => onUpdate(selected.uuid, { normalScale: v })}
            />

            <TextureSlot
              label="Occlusion (AO)"
              channel="aoMap"
              info={selected.textures.aoMap}
              onPick={(ch, file) => onUploadTexture(selected.uuid, ch, file)}
              onClear={(ch) => onClearTexture(selected.uuid, ch)}
            />
            <SliderField
              label="Occlusion Strength"
              value={selected.aoMapIntensity}
              min={0}
              max={2}
              step={0.05}
              disabled={!selected.textures.aoMap}
              onChange={(v) => onUpdate(selected.uuid, { aoMapIntensity: v })}
            />
          </div>

          {/* Emission */}
          <div className="flex flex-col gap-2.5 border-t border-white/8 pt-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Emission
              </span>
              <input
                type="color"
                value={selected.emissive}
                onChange={(e) => onUpdate(selected.uuid, { emissive: e.target.value })}
                className="h-5 w-7 cursor-pointer rounded border border-white/15 bg-transparent"
                aria-label="Emission color"
              />
            </div>
            <TextureSlot
              label="Emission Map"
              channel="emissiveMap"
              info={selected.textures.emissiveMap}
              onPick={(ch, file) => onUploadTexture(selected.uuid, ch, file)}
              onClear={(ch) => onClearTexture(selected.uuid, ch)}
            />
            <SliderField
              label="Emission Power"
              value={selected.emissiveIntensity}
              min={0}
              max={5}
              step={0.05}
              onChange={(v) => onUpdate(selected.uuid, { emissiveIntensity: v })}
            />
          </div>

          {/* Surface Options & Tiling */}
          <div className="flex flex-col gap-2.5 border-t border-white/8 pt-3">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Surface &amp; Tiling
              </span>
              <div className="flex items-center gap-2.5 text-[11px] text-slate-300">
                <label className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selected.transparent}
                    onChange={(e) =>
                      onUpdate(selected.uuid, { transparent: e.target.checked })
                    }
                    className="accent-amber-500 cursor-pointer"
                  />
                  Alpha
                </label>
                <label className="flex items-center gap-1 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selected.doubleSided}
                    onChange={(e) =>
                      onUpdate(selected.uuid, { doubleSided: e.target.checked })
                    }
                    className="accent-amber-500 cursor-pointer"
                  />
                  2-Sided
                </label>
              </div>
            </div>

            {selected.transparent ? (
              <SliderField
                label="Opacity"
                value={selected.opacity}
                min={0}
                max={1}
                step={0.02}
                onChange={(v) => onUpdate(selected.uuid, { opacity: v })}
              />
            ) : (
              <SliderField
                label="Alpha Cutoff"
                value={selected.alphaTest}
                min={0}
                max={1}
                step={0.02}
                onChange={(v) => onUpdate(selected.uuid, { alphaTest: v })}
              />
            )}

            <div className="grid grid-cols-2 gap-3">
              <SliderField
                label="Tiling X"
                value={selected.tilingX}
                min={0.1}
                max={8}
                step={0.1}
                format={(v) => v.toFixed(1)}
                onChange={(v) => onUpdate(selected.uuid, { tilingX: v })}
              />
              <SliderField
                label="Tiling Y"
                value={selected.tilingY}
                min={0.1}
                max={8}
                step={0.1}
                format={(v) => v.toFixed(1)}
                onChange={(v) => onUpdate(selected.uuid, { tilingY: v })}
              />
            </div>

            <div className="flex items-center justify-between gap-2 text-[11px] text-slate-300">
              <label className="flex items-center gap-1.5 cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={selected.flipY}
                  onChange={(e) => onUpdate(selected.uuid, { flipY: e.target.checked })}
                  className="accent-amber-500 cursor-pointer"
                />
                Flip Y
              </label>
              <div className="flex items-center gap-1">
                <span className="text-[10px] text-slate-400">Offset</span>
                <input
                  type="number"
                  step="0.05"
                  value={Number(selected.offsetX.toFixed(2))}
                  onChange={(e) =>
                    onUpdate(selected.uuid, { offsetX: parseFloat(e.target.value) || 0 })
                  }
                  className="w-12 rounded bg-white/6 px-1.5 py-0.5 text-[10px] font-mono tabular-nums text-white outline-none focus:ring-1 focus:ring-amber-400"
                  aria-label="UV offset X"
                />
                <input
                  type="number"
                  step="0.05"
                  value={Number(selected.offsetY.toFixed(2))}
                  onChange={(e) =>
                    onUpdate(selected.uuid, { offsetY: parseFloat(e.target.value) || 0 })
                  }
                  className="w-12 rounded bg-white/6 px-1.5 py-0.5 text-[10px] font-mono tabular-nums text-white outline-none focus:ring-1 focus:ring-amber-400"
                  aria-label="UV offset Y"
                />
              </div>
            </div>
          </div>
        </>
      ) : (
        <p className="text-[12px] text-slate-400">
          Click any part of the 3D model or pick a material from the Hierarchy.
        </p>
      )}
    </div>
  );
}
