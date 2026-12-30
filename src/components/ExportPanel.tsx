import { Check, CheckCircle2, ChevronDown, ChevronRight, Copy, Download, FileJson, Upload, X } from 'lucide-react';
import { useRef, useState } from 'react';
import type {
  AOSettings,
  AnimationClipEdit,
  CustomEmbeddedJson,
  GlbExportReport,
  LightConfig,
  SceneExportOptions,
  ShadowSettings,
} from '../types/editor';
import { formatBytes } from '../engine/glbIO';

interface ExportPanelProps {
  options: SceneExportOptions;
  lights: LightConfig[];
  shadows: ShadowSettings;
  ao: AOSettings;
  clips: AnimationClipEdit[];
  customJson: CustomEmbeddedJson | null;
  isExporting: boolean;
  lastReport: GlbExportReport | null;
  onChangeOptions: (patch: Partial<SceneExportOptions>) => void;
  onUploadCustomJson: (file: File) => void;
  onDownloadCustomJson: () => void;
  onRemoveCustomJson: () => void;
  onExport: () => void;
  onCopyExtrasJson: () => void;
}

export function ExportPanel({
  options,
  lights,
  shadows,
  ao,
  clips,
  customJson,
  isExporting,
  lastReport,
  onChangeOptions,
  onUploadCustomJson,
  onDownloadCustomJson,
  onRemoveCustomJson,
  onExport,
  onCopyExtrasJson,
}: ExportPanelProps) {
  const [copied, setCopied] = useState(false);
  const [showRawJson, setShowRawJson] = useState(false);
  const jsonInputRef = useRef<HTMLInputElement | null>(null);

  const enabledLights = lights.filter((l) => l.enabled).length;
  const includedClips = clips.filter((c) => c.included).length;

  const handleCopy = () => {
    onCopyExtrasJson();
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Embed Checkboxes */}
      <div className="flex flex-col gap-2">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
          Embedded Inside GLB
        </span>
        <div className="flex flex-col gap-2 text-[12px] text-slate-200">
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={options.embedLights}
              onChange={(e) => onChangeOptions({ embedLights: e.target.checked })}
              className="accent-amber-500 cursor-pointer shrink-0"
            />
            <span>Embed Lights (KHR_lights_punctual)</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={options.bakeShadowsOnExport}
              onChange={(e) => onChangeOptions({ bakeShadowsOnExport: e.target.checked })}
              className="accent-amber-500 cursor-pointer shrink-0"
            />
            <span>Bake Shadows into Mesh (COLOR_0)</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={options.bakeAoOnExport}
              onChange={(e) => onChangeOptions({ bakeAoOnExport: e.target.checked })}
              className="accent-amber-500 cursor-pointer shrink-0"
            />
            <span>Bake Smooth AO into Mesh (COLOR_0)</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={options.includeGroundPlane}
              onChange={(e) => onChangeOptions({ includeGroundPlane: e.target.checked })}
              className="accent-amber-500 cursor-pointer shrink-0"
            />
            <span>Bake Floor Shadow Plane (PNG)</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={options.embedEffectsExtras}
              onChange={(e) => onChangeOptions({ embedEffectsExtras: e.target.checked })}
              className="accent-amber-500 cursor-pointer shrink-0"
            />
            <span>Embed Studio JSON (extras)</span>
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={options.bakeAnimationEdits}
              onChange={(e) => onChangeOptions({ bakeAnimationEdits: e.target.checked })}
              className="accent-amber-500 cursor-pointer shrink-0"
            />
            <span>Bake Animation Edits</span>
          </label>
        </div>
        <p className="text-[10px] text-slate-400 leading-snug">
          Baking writes smooth shadows &amp; AO directly into the GLB geometry and floor texture so they show up in Blender, Unity, Windows 3D Viewer, and web viewers.
        </p>
      </div>

      {/* Optional Custom JSON Attachment */}
      <div className="flex flex-col gap-2 border-t border-white/8 pt-3">
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Attach Custom JSON
          </span>
          <input
            ref={jsonInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) onUploadCustomJson(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            className="flex items-center gap-1 rounded bg-white/8 px-2 py-1 text-[10px] font-medium text-slate-200 hover:bg-white/14 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Upload className="h-3 w-3 text-amber-400" aria-hidden="true" />
            <span>{customJson ? 'Replace .json' : 'Attach .json'}</span>
          </button>
        </div>

        {customJson ? (
          <div className="flex items-center justify-between gap-2 rounded border border-amber-500/35 bg-amber-500/8 px-2.5 py-2">
            <div className="flex items-center gap-2 min-w-0">
              <FileJson className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
              <div className="flex flex-col min-w-0">
                <span className="text-[11px] font-medium text-white truncate">
                  {customJson.fileName}
                </span>
                <span className="text-[10px] font-mono tabular-nums text-slate-400">
                  {formatBytes(customJson.byteLength)} · Embedded in GLB
                </span>
              </div>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onDownloadCustomJson}
                className="rounded p-1 text-slate-300 hover:bg-white/10 hover:text-white cursor-pointer"
                title="Extract .json file"
                aria-label="Extract attached JSON file"
              >
                <Download className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={onRemoveCustomJson}
                className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300 cursor-pointer"
                title="Remove attached .json"
                aria-label="Remove attached JSON file"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        ) : (
          <p className="text-[10px] text-slate-500 leading-snug">
            Optional: bundle any extra <span className="font-mono">.json</span> file straight inside <span className="font-mono">scenes[0].extras.customJson</span>.
          </p>
        )}
      </div>

      {/* Filename & Actions */}
      <div className="flex flex-col gap-2.5 border-t border-white/8 pt-3">
        <label className="flex flex-col gap-1">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            File Name
          </span>
          <input
            type="text"
            value={options.fileName}
            onChange={(e) => onChangeOptions({ fileName: e.target.value })}
            placeholder="edited-model"
            className="w-full rounded-md border border-white/12 bg-white/6 px-2.5 py-1.5 text-[12px] font-mono text-white outline-none focus:border-amber-400"
            aria-label="Export filename"
          />
        </label>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onExport}
            disabled={isExporting}
            className="flex flex-1 items-center justify-center gap-1.5 rounded-md bg-amber-500 px-3 py-2 text-[12px] font-semibold text-[#0e1014] hover:bg-amber-400 disabled:opacity-60 transition-colors cursor-pointer"
          >
            <Download className="h-3.5 w-3.5" aria-hidden="true" />
            <span>{isExporting ? 'Baking & Exporting…' : 'Download GLB'}</span>
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="flex items-center gap-1 rounded-md bg-white/8 px-2.5 py-2 text-[12px] font-medium text-slate-200 hover:bg-white/14 transition-colors cursor-pointer"
            title="Copy embedded studio + custom JSON preview"
          >
            {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
            <span>{copied ? 'Copied' : 'JSON'}</span>
          </button>
        </div>
      </div>

      {/* Verified GLB Binary Contents Report */}
      {lastReport ? (
        <div className="flex flex-col gap-2 border-t border-white/8 pt-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Verified in GLB Binary
            </span>
            <span className="text-[10px] font-mono tabular-nums text-slate-400">
              {formatBytes(lastReport.byteLength)}
            </span>
          </div>

          <div className="flex flex-col gap-1 rounded border border-emerald-500/25 bg-emerald-500/5 p-2.5 text-[11px] text-slate-200">
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Lights (KHR_lights_punctual)</span>
              <span className="font-mono tabular-nums text-emerald-300">
                {lastReport.lightsCount}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Baked AO &amp; Shadows</span>
              <span className="font-mono tabular-nums text-emerald-300">
                {lastReport.bakedColorPrimitives}/{lastReport.totalPrimitives} meshes
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Floor Shadow Map</span>
              <span className="font-mono text-emerald-300">
                {lastReport.hasGroundShadowMap ? 'Embedded PNG' : 'Off'}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Textures Embedded</span>
              <span className="font-mono tabular-nums text-slate-200">
                {lastReport.texturesCount}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Animation Clips</span>
              <span className="font-mono tabular-nums text-slate-200">
                {lastReport.clipsCount}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-400">Embedded JSON</span>
              <span className="font-mono text-emerald-300">
                {lastReport.hasStudioJson
                  ? lastReport.hasCustomJson
                    ? 'Studio + Custom'
                    : 'Studio JSON'
                  : lastReport.hasCustomJson
                    ? 'Custom JSON'
                    : 'None'}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowRawJson((v) => !v)}
            className="flex items-center gap-1 text-[11px] font-medium text-slate-300 hover:text-amber-300 cursor-pointer"
          >
            {showRawJson ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronRight className="h-3.5 w-3.5" />}
            <span>Inspect Embedded GLB JSON Chunk</span>
          </button>

          {showRawJson && (
            <pre className="max-h-52 overflow-auto studio-scroll rounded border border-white/10 bg-[#0b0d12] p-2 text-[10px] font-mono leading-relaxed text-slate-300 whitespace-pre-wrap break-all">
              {lastReport.rawJsonPreview}
            </pre>
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-1 border-t border-white/8 pt-3 text-[11px] font-mono tabular-nums text-slate-400">
          <span>
            Ready: {options.embedLights ? enabledLights : 0} lights · {includedClips} clips ·{' '}
            {shadows.enabled && options.bakeShadowsOnExport ? 'Baked Shadows' : 'No Shadow Bake'} ·{' '}
            {options.bakeAoOnExport && (ao.ssaoEnabled || ao.bakedAoApplied) ? 'Baked AO' : 'No AO Bake'}
          </span>
        </div>
      )}
    </div>
  );
}
