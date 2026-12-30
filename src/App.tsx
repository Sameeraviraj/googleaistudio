import { useCallback, useEffect, useRef, useState } from 'react';
import { Upload } from 'lucide-react';
import type {
  AOSettings,
  AnimationClipEdit,
  CustomEmbeddedJson,
  DockTab,
  EnvironmentSettings,
  GizmoMode,
  GlbExportReport,
  GlbStudioExtras,
  LightConfig,
  LightType,
  LightingPreset,
  MaterialPatch,
  MaterialSnapshot,
  MaterialTextureChannel,
  ModelStats,
  ProceduralMotionType,
  SavedProjectSummary,
  SceneExportOptions,
  SceneMaterialSummary,
  ShadowSettings,
  Vec3,
} from './types/editor';
import {
  DEFAULT_AO_SETTINGS,
  DEFAULT_ENVIRONMENT,
  DEFAULT_LIGHTS,
  DEFAULT_SHADOW_SETTINGS,
  cloneLights,
} from './engine/presets';
import {
  AUTOSAVE_PROJECT_ID,
  deleteProjectRecord,
  listSavedProjects,
  loadProjectRecord,
  saveProjectRecord,
} from './engine/projectStore';
import { SceneManager } from './engine/SceneManager';
import { TopBar } from './components/TopBar';
import { HierarchyPanel } from './components/HierarchyPanel';
import { InspectorPanel } from './components/InspectorPanel';
import { LightsPanel } from './components/LightsPanel';
import { EffectsPanel } from './components/EffectsPanel';
import { MaterialPanel } from './components/MaterialPanel';
import { AnimationPanel } from './components/AnimationPanel';
import { ExportPanel } from './components/ExportPanel';
import { ProjectsModal } from './components/ProjectsModal';

interface ToastMessage {
  id: number;
  text: string;
  tone: 'neutral' | 'error' | 'success';
}

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const managerRef = useRef<SceneManager | null>(null);

  const [lights, setLights] = useState<LightConfig[]>(() => cloneLights(DEFAULT_LIGHTS));
  const [selectedLightId, setSelectedLightId] = useState<string | null>(DEFAULT_LIGHTS[0].id);
  const [gizmoMode, setGizmoMode] = useState<GizmoMode>('translate');
  const [showHelpers, setShowHelpers] = useState(true);

  const [shadows, setShadows] = useState<ShadowSettings>(DEFAULT_SHADOW_SETTINGS);
  const [ao, setAO] = useState<AOSettings>(DEFAULT_AO_SETTINGS);
  const [environment, setEnvironment] = useState<EnvironmentSettings>(DEFAULT_ENVIRONMENT);

  // Material inspector state
  const [sceneMaterials, setSceneMaterials] = useState<SceneMaterialSummary[]>([]);
  const [selectedMaterial, setSelectedMaterial] = useState<MaterialSnapshot | null>(null);
  const [selectedMeshName, setSelectedMeshName] = useState<string | null>(null);

  const [clips, setClips] = useState<AnimationClipEdit[]>([]);
  const [activeClipId, setActiveClipId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [animTime, setAnimTime] = useState(0);
  const [animDuration, setAnimDuration] = useState(0);

  const [modelStats, setModelStats] = useState<ModelStats | null>(null);
  const [isSoftwareGl, setIsSoftwareGl] = useState(false);
  const [contextLost, setContextLost] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [lastReport, setLastReport] = useState<GlbExportReport | null>(null);

  const [leftOpen, setLeftOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [rightOpen, setRightOpen] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 1024 : true,
  );
  const [activeTab, setActiveTab] = useState<DockTab>('lights');
  const [exportOptions, setExportOptions] = useState<SceneExportOptions>({
    fileName: 'studio-gimbal-edited',
    embedLights: true,
    embedEffectsExtras: true,
    bakeAnimationEdits: true,
    includeGroundPlane: true,
    bakeAoOnExport: true,
    bakeShadowsOnExport: true,
  });
  const [customJson, setCustomJson] = useState<CustomEmbeddedJson | null>(null);

  // Saved projects & auto-save state
  const [projectsOpen, setProjectsOpen] = useState(false);
  const [savedProjects, setSavedProjects] = useState<SavedProjectSummary[]>([]);
  const [activeProjectId, setActiveProjectId] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [dirtyVersion, setDirtyVersion] = useState(0);
  const [autoSaveEnabled, setAutoSaveEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('lumenglb_autosave_enabled') !== 'false';
    } catch {
      return true;
    }
  });
  const hasBootedRef = useRef(false);
  const autoSaveTimerRef = useRef<number | null>(null);
  const saveHandlerRef = useRef<(() => void) | null>(null);

  const markDirty = useCallback(() => {
    if (hasBootedRef.current) {
      setDirtyVersion((v) => v + 1);
    }
  }, []);

  const [toast, setToast] = useState<ToastMessage | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const timeThrottleRef = useRef(0);

  const showToast = useCallback(
    (text: string, tone: ToastMessage['tone'] = 'neutral') => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      setToast({ id: Date.now(), text, tone });
      toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
    },
    [],
  );

  const refreshMaterials = useCallback((preferredMatUuid?: string | null) => {
    const manager = managerRef.current;
    if (!manager) return;
    const list = manager.getSceneMaterials();
    setSceneMaterials(list);
    const targetUuid = preferredMatUuid ?? list[0]?.uuid ?? null;
    if (targetUuid) {
      setSelectedMaterial(manager.getMaterialSnapshot(targetUuid));
    } else {
      setSelectedMaterial(null);
    }
  }, []);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const manager = new SceneManager(
      container,
      DEFAULT_SHADOW_SETTINGS,
      DEFAULT_AO_SETTINGS,
      DEFAULT_ENVIRONMENT,
      {
        onSelectLight: (id) => {
          setSelectedLightId(id);
          if (id) {
            setActiveTab('lights');
            setRightOpen(true);
          }
        },
        onSelectMesh: (meshUuid, materialUuid) => {
          if (meshUuid && materialUuid) {
            const snap = manager.getMaterialSnapshot(materialUuid, meshUuid);
            setSceneMaterials(manager.getSceneMaterials());
            setSelectedMaterial(snap);
            setSelectedMeshName(snap?.meshName ?? null);
            setActiveTab('material');
            setRightOpen(true);
          } else {
            setSelectedMeshName(null);
          }
        },
        onLightTransform: (id, pos) => {
          setLights((prev) =>
            prev.map((l) => (l.id === id ? { ...l, position: pos } : l)),
          );
        },
        onAnimationTime: (time, dur) => {
          const now = performance.now();
          if (now - timeThrottleRef.current > 45) {
            timeThrottleRef.current = now;
            setAnimTime(time);
            setAnimDuration(dur);
          }
        },
        onContextLost: (lost) => setContextLost(lost),
      },
    );

    managerRef.current = manager;
    setIsSoftwareGl(manager.isSoftwareGl);

    const applyDemo = () => {
      const initial = manager.loadDefaultModel();
      setModelStats(initial.stats);
      setClips(initial.clipEdits);
      if (initial.clipEdits.length > 0) {
        setActiveClipId(initial.clipEdits[0].id);
        manager.playClipEdit(initial.clipEdits[0]);
        setAnimDuration(initial.clipEdits[0].originalDuration);
      }
      const mats = manager.getSceneMaterials();
      setSceneMaterials(mats);
      if (mats[0]) {
        setSelectedMaterial(manager.getMaterialSnapshot(mats[0].uuid));
      }
      manager.syncLights(DEFAULT_LIGHTS);
      manager.selectLight(DEFAULT_LIGHTS[0].id);
      manager.setShowHelpers(true);
      manager.setGizmoMode('translate');
    };

    // Load saved projects list & auto-restore last session if available
    void (async () => {
      try {
        const list = await listSavedProjects();
        setSavedProjects(list);
        const shouldRestore = (() => {
          try {
            return localStorage.getItem('lumenglb_autosave_enabled') !== 'false';
          } catch {
            return true;
          }
        })();
        const autoRec = shouldRestore
          ? await loadProjectRecord(AUTOSAVE_PROJECT_ID)
          : null;

        if (autoRec && managerRef.current === manager) {
          const restoredFile = new File([autoRec.glbBuffer], autoRec.fileName, {
            type: 'model/gltf-binary',
          });
          const result = await manager.loadGLBFile(restoredFile);
          setModelStats(result.stats);
          setExportOptions((prev) => ({
            ...prev,
            fileName: autoRec.fileName.replace(/\.(glb|gltf)$/i, ''),
          }));
          setLastSavedAt(autoRec.updatedAt);

          if (result.studioExtras) {
            const ex = result.studioExtras;
            if (Array.isArray(ex.lights) && ex.lights.length > 0) {
              setLights(cloneLights(ex.lights));
              setSelectedLightId(ex.lights[0].id);
            }
            if (ex.shadows) setShadows({ ...DEFAULT_SHADOW_SETTINGS, ...ex.shadows });
            if (ex.ao) setAO({ ...DEFAULT_AO_SETTINGS, ...ex.ao });
            if (ex.environment) setEnvironment({ ...DEFAULT_ENVIRONMENT, ...ex.environment });
            if (ex.camera) manager.setCameraState(ex.camera);
          }
          if (result.customJson) {
            setCustomJson(result.customJson);
          }

          const mats = manager.getSceneMaterials();
          setSceneMaterials(mats);
          if (mats[0]) setSelectedMaterial(manager.getMaterialSnapshot(mats[0].uuid));

          let nextClips = result.clipEdits;
          if (result.studioExtras?.animations?.length) {
            const metaMap = new Map(
              result.studioExtras.animations.map((a) => [a.name, a]),
            );
            nextClips = nextClips.map((c) => {
              const m = metaMap.get(c.name);
              if (!m) return c;
              return {
                ...c,
                speed: m.speed,
                loopMode: m.loopMode,
                reverse: m.reverse,
                trimStart: m.trimStart,
                trimEnd: m.trimEnd,
                included: m.included ?? true,
              };
            });
          }
          setClips(nextClips);
          if (nextClips.length > 0) {
            const targetClip =
              nextClips.find((c) => c.name === result.studioExtras?.activeClipName) ??
              nextClips[0];
            setActiveClipId(targetClip.id);
            manager.playClipEdit(targetClip);
            setAnimDuration(targetClip.originalDuration);
          }
          manager.setShowHelpers(true);
          manager.setGizmoMode('translate');
          showToast('Resumed your last saved session.', 'success');
        } else {
          applyDemo();
        }
      } catch {
        applyDemo();
      } finally {
        window.setTimeout(() => {
          hasBootedRef.current = true;
        }, 150);
      }
    })();

    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
      manager.dispose();
      managerRef.current = null;
    };
  }, [showToast]);

  useEffect(() => {
    managerRef.current?.syncLights(lights);
  }, [lights]);

  useEffect(() => {
    managerRef.current?.selectLight(selectedLightId);
  }, [selectedLightId]);

  useEffect(() => {
    managerRef.current?.setShowHelpers(showHelpers);
  }, [showHelpers]);

  useEffect(() => {
    managerRef.current?.setGizmoMode(gizmoMode);
  }, [gizmoMode]);

  useEffect(() => {
    managerRef.current?.applyShadows(shadows);
  }, [shadows]);

  useEffect(() => {
    managerRef.current?.applyAO(ao);
  }, [ao]);

  useEffect(() => {
    managerRef.current?.applyEnvironment(environment);
  }, [environment]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
        e.preventDefault();
        saveHandlerRef.current?.();
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.code === 'KeyH') {
        setLeftOpen((prevL) => {
          const next = !prevL;
          setRightOpen(next);
          return next;
        });
      } else if (e.code === 'KeyG') {
        setGizmoMode((prev) => (prev === 'translate' ? 'off' : 'translate'));
      } else if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((prev) => {
          const next = !prev;
          managerRef.current?.setPlaying(next);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Track edits to trigger debounced auto-save
  useEffect(() => {
    markDirty();
  }, [lights, shadows, ao, environment, clips, customJson, markDirty]);

  const buildExtras = useCallback((): GlbStudioExtras => {
    const activeClip = clips.find((c) => c.id === activeClipId);
    return {
      version: 1,
      generator: 'LumenGLB',
      lights,
      shadows,
      ao,
      environment,
      customJson,
      animations: clips.map((c) => ({
        name: c.name,
        speed: c.speed,
        loopMode: c.loopMode,
        reverse: c.reverse,
        trimStart: c.trimStart,
        trimEnd: c.trimEnd,
        included: c.included,
        isProcedural: c.isProcedural,
        proceduralType: c.proceduralType,
        proceduralAmplitude: c.proceduralAmplitude,
      })),
      activeClipName: activeClip ? activeClip.name : null,
    };
  }, [lights, shadows, ao, environment, clips, activeClipId, customJson]);

  const refreshSavedProjectsList = useCallback(async () => {
    try {
      const list = await listSavedProjects();
      setSavedProjects(list);
    } catch {
      // Ignore storage read failure silently
    }
  }, []);

  const persistProject = useCallback(
    async (
      id: string,
      name: string,
      isAutoSave: boolean,
      silent = false,
    ): Promise<void> => {
      const manager = managerRef.current;
      if (!manager || !modelStats) return;
      if (!silent) setIsSaving(true);
      try {
        const snapshot = await manager.createProjectSnapshot(
          lights,
          clips,
          buildExtras(),
          `${exportOptions.fileName || 'lumen-project'}.glb`,
        );
        const displayName =
          name.trim() || modelStats.name.replace(/\.(glb|gltf)$/i, '') || 'Untitled Scene';
        const now = Date.now();
        await saveProjectRecord({
          id,
          name: displayName,
          fileName: modelStats.name.endsWith('.glb')
            ? modelStats.name
            : `${modelStats.name.replace(/\.gltf$/i, '')}.glb`,
          triangles: modelStats.triangles,
          lightCount: lights.filter((l) => l.enabled).length,
          clipCount: clips.length,
          byteLength: snapshot.byteLength,
          thumbnailDataUrl: snapshot.thumbnailDataUrl,
          updatedAt: now,
          isAutoSave,
          glbBuffer: snapshot.buffer,
        });
        setLastSavedAt(now);
        if (!isAutoSave) setActiveProjectId(id);
        await refreshSavedProjectsList();
        if (!silent) {
          showToast(`Saved "${displayName}" locally.`, 'success');
        }
      } catch (err) {
        if (!silent) {
          const msg = err instanceof Error ? err.message : 'Unable to save locally.';
          showToast(`Save failed: ${msg}`, 'error');
        }
      } finally {
        if (!silent) setIsSaving(false);
      }
    },
    [modelStats, lights, clips, buildExtras, exportOptions.fileName, refreshSavedProjectsList, showToast],
  );

  // Quick Save handler (updates active named project, or saves a new named snapshot)
  const handleQuickSave = useCallback(() => {
    if (activeProjectId && activeProjectId !== AUTOSAVE_PROJECT_ID) {
      const existing = savedProjects.find((p) => p.id === activeProjectId);
      void persistProject(
        activeProjectId,
        existing?.name || modelStats?.name.replace(/\.(glb|gltf)$/i, '') || 'Saved Scene',
        false,
      );
      return;
    }
    const defaultName =
      exportOptions.fileName.replace(/-edited$/i, '') ||
      modelStats?.name.replace(/\.(glb|gltf)$/i, '') ||
      'Saved Scene';
    const newId = `proj-${Date.now()}`;
    void persistProject(newId, defaultName, false);
  }, [activeProjectId, savedProjects, modelStats, exportOptions.fileName, persistProject]);

  saveHandlerRef.current = handleQuickSave;

  // Debounced background auto-save
  useEffect(() => {
    if (!hasBootedRef.current || !autoSaveEnabled || dirtyVersion === 0) return;
    if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    autoSaveTimerRef.current = window.setTimeout(() => {
      void persistProject(AUTOSAVE_PROJECT_ID, 'Auto-saved Session', true, true);
    }, 3500);
    return () => {
      if (autoSaveTimerRef.current) window.clearTimeout(autoSaveTimerRef.current);
    };
  }, [dirtyVersion, autoSaveEnabled, persistProject]);

  const handleSaveNewSnapshot = (name: string) => {
    const newId = `proj-${Date.now()}`;
    void persistProject(newId, name, false);
  };

  const handleOverwriteProject = (id: string) => {
    const target = savedProjects.find((p) => p.id === id);
    if (!target) return;
    void persistProject(id, target.name, false);
  };

  const handleToggleAutoSave = (enabled: boolean) => {
    setAutoSaveEnabled(enabled);
    try {
      localStorage.setItem('lumenglb_autosave_enabled', enabled ? 'true' : 'false');
    } catch {
      // Ignore storage errors
    }
    showToast(enabled ? 'Auto-save session enabled.' : 'Auto-save session paused.');
  };

  const handleLoadSavedProject = async (id: string) => {
    try {
      const record = await loadProjectRecord(id);
      if (!record) {
        showToast('Saved project could not be found.', 'error');
        return;
      }
      const file = new File([record.glbBuffer], record.fileName, {
        type: 'model/gltf-binary',
      });
      await handleFileLoad(file, false);
      setActiveProjectId(record.isAutoSave ? null : record.id);
      setLastSavedAt(record.updatedAt);
      setProjectsOpen(false);
      showToast(`Resumed "${record.name}".`, 'success');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to open project.';
      showToast(`Failed to resume: ${msg}`, 'error');
    }
  };

  const handleDownloadSavedProject = async (id: string) => {
    const record = await loadProjectRecord(id);
    if (!record) return;
    const blob = new Blob([record.glbBuffer], { type: 'model/gltf-binary' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${record.name.replace(/[^a-z0-9-_]+/gi, '_')}.glb`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDeleteSavedProject = async (id: string) => {
    await deleteProjectRecord(id);
    if (activeProjectId === id) setActiveProjectId(null);
    await refreshSavedProjectsList();
    showToast('Deleted saved project.');
  };

  // Handle GLB file loading (used by Upload, Drag & Drop, and Resume Project)

  const handleFileLoad = useCallback(
    async (file: File, isUserUpload = true) => {
      const manager = managerRef.current;
      if (!manager) return;

      const lower = file.name.toLowerCase();
      if (!lower.endsWith('.glb') && !lower.endsWith('.gltf')) {
        showToast('Please select a .glb or .gltf 3D file.', 'error');
        return;
      }

      try {
        const result = await manager.loadGLBFile(file);
        setModelStats(result.stats);
        setSelectedMeshName(null);
        setLastReport(null);
        if (isUserUpload) {
          setActiveProjectId(null);
        }
        refreshMaterials(null);

        const baseName = file.name.replace(/\.(glb|gltf)$/i, '');
        setExportOptions((prev) => ({
          ...prev,
          fileName: `${baseName}-edited`,
        }));

        if (result.studioExtras) {
          const ex = result.studioExtras;
          if (Array.isArray(ex.lights) && ex.lights.length > 0) {
            setLights(cloneLights(ex.lights));
            setSelectedLightId(ex.lights[0].id);
          }
          if (ex.shadows) setShadows({ ...DEFAULT_SHADOW_SETTINGS, ...ex.shadows });
          if (ex.ao) setAO({ ...DEFAULT_AO_SETTINGS, ...ex.ao });
          if (ex.environment) setEnvironment({ ...DEFAULT_ENVIRONMENT, ...ex.environment });
          if (ex.camera) manager.setCameraState(ex.camera);
          showToast(
            result.customJson
              ? `Loaded ${file.name} with studio settings and ${result.customJson.fileName}.`
              : `Loaded ${file.name} and restored embedded studio settings.`,
            'success',
          );
        } else if (result.importedLights.length > 0) {
          setLights(result.importedLights);
          setSelectedLightId(result.importedLights[0].id);
          setAO((prev) => ({ ...prev, bakedAoApplied: false }));
          showToast(
            `Loaded ${file.name} with ${result.importedLights.length} embedded lights.`,
            'success',
          );
        } else {
          setAO((prev) => ({ ...prev, bakedAoApplied: false }));
          showToast(
            result.customJson
              ? `Loaded ${file.name} with embedded JSON (${result.customJson.fileName}).`
              : `Loaded ${file.name}. Click any part to edit its material.`,
            'success',
          );
        }
        setCustomJson(result.customJson);

        let nextClips = result.clipEdits;
        if (result.studioExtras?.animations?.length) {
          const metaMap = new Map(
            result.studioExtras.animations.map((a) => [a.name, a]),
          );
          nextClips = nextClips.map((c) => {
            const m = metaMap.get(c.name);
            if (!m) return c;
            return {
              ...c,
              speed: m.speed,
              loopMode: m.loopMode,
              reverse: m.reverse,
              trimStart: m.trimStart,
              trimEnd: m.trimEnd,
              included: m.included ?? true,
            };
          });
        }

        setClips(nextClips);
        if (nextClips.length > 0) {
          const targetClip =
            nextClips.find((c) => c.name === result.studioExtras?.activeClipName) ??
            nextClips[0];
          setActiveClipId(targetClip.id);
          manager.playClipEdit(targetClip);
          manager.setPlaying(true);
          setIsPlaying(true);
          setAnimDuration(targetClip.originalDuration);
        } else {
          setActiveClipId(null);
          manager.playClipEdit(null);
          setAnimTime(0);
          setAnimDuration(0);
        }

        if (isUserUpload) {
          markDirty();
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to parse GLB file.';
        showToast(`Failed to load GLB: ${msg}`, 'error');
      }
    },
    [refreshMaterials, showToast, markDirty],
  );

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    if (!isDraggingFile) setIsDraggingFile(true);
  };
  const handleDragLeave = (e: React.DragEvent) => {
    if (e.currentTarget === e.target) setIsDraggingFile(false);
  };
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDraggingFile(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void handleFileLoad(file);
  };

  // Material editing handlers
  const handleSelectMaterial = (uuid: string) => {
    const snap = managerRef.current?.selectMaterialByUuid(uuid) ?? null;
    setSelectedMaterial(snap);
    setSelectedMeshName(snap?.meshName ?? null);
  };

  const handleUpdateMaterial = (uuid: string, patch: MaterialPatch) => {
    const snap = managerRef.current?.updateMaterial(uuid, patch) ?? null;
    if (snap) {
      setSelectedMaterial(snap);
      markDirty();
      if (patch.name !== undefined || patch.color !== undefined) {
        setSceneMaterials(managerRef.current?.getSceneMaterials() ?? []);
      }
    }
  };

  const handleUploadTexture = async (
    uuid: string,
    channel: MaterialTextureChannel,
    file: File,
  ) => {
    try {
      const snap = await managerRef.current?.uploadMaterialTexture(uuid, channel, file);
      if (snap) {
        setSelectedMaterial(snap);
        markDirty();
        showToast(`Loaded ${file.name} onto ${channel.replace('Map', ' map')}.`, 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Invalid image file.';
      showToast(`Texture upload failed: ${msg}`, 'error');
    }
  };

  const handleClearTexture = (uuid: string, channel: MaterialTextureChannel) => {
    const snap = managerRef.current?.clearMaterialTexture(uuid, channel) ?? null;
    if (snap) {
      setSelectedMaterial(snap);
      markDirty();
    }
  };

  const handleMakeMaterialUnique = () => {
    const snap = managerRef.current?.makeMaterialUniqueForSelectedMesh() ?? null;
    if (snap) {
      setSelectedMaterial(snap);
      setSceneMaterials(managerRef.current?.getSceneMaterials() ?? []);
      markDirty();
      showToast(`Cloned material as "${snap.name}".`, 'success');
    }
  };

  // Light CRUD
  const handleAddLight = (type: LightType) => {
    const id = `light-${type}-${Date.now()}`;
    const count = lights.filter((l) => l.type === type).length + 1;
    const defaultPos: Vec3 =
      type === 'point'
        ? [0, 1.8, 0]
        : type === 'spot'
          ? [3.5, 5.0, -3.2]
          : [4.0, 5.5, -2.5];

    const newLight: LightConfig = {
      id,
      name: `${type === 'directional' ? 'Dir' : type === 'spot' ? 'Spot' : 'Point'} ${count}`,
      type,
      color: '#ffffff',
      intensity: type === 'directional' ? 1.5 : type === 'spot' ? 22 : 12,
      position: defaultPos,
      target: type === 'point' ? [0, 0, 0] : [0, 1.0, 0],
      distance: type === 'directional' ? 0 : 18,
      angle: Math.PI / 5,
      penumbra: 0.45,
      castShadow: false,
      enabled: true,
    };
    setLights((prev) => [...prev, newLight]);
    setSelectedLightId(id);
    setActiveTab('lights');
    setRightOpen(true);
  };

  const handleUpdateLight = (id: string, patch: Partial<LightConfig>) => {
    setLights((prev) => prev.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  };

  const handleDuplicateLight = (id: string) => {
    const src = lights.find((l) => l.id === id);
    if (!src) return;
    const copyId = `light-${src.type}-${Date.now()}`;
    const copy: LightConfig = {
      ...src,
      id: copyId,
      name: `${src.name} Copy`,
      position: [src.position[0] + 0.8, src.position[1], src.position[2] + 0.6],
      target: [...src.target] as Vec3,
      castShadow: false,
    };
    setLights((prev) => [...prev, copy]);
    setSelectedLightId(copyId);
  };

  const handleDeleteLight = (id: string) => {
    setLights((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((l) => l.id !== id);
      if (selectedLightId === id) {
        setSelectedLightId(next[0]?.id ?? null);
      }
      return next;
    });
  };

  const handleApplyPreset = (preset: LightingPreset) => {
    const nextLights = cloneLights(preset.lights);
    setLights(nextLights);
    setSelectedLightId(nextLights[0]?.id ?? null);
    setEnvironment({ ...preset.environment });
    if (preset.shadows) setShadows((prev) => ({ ...prev, ...preset.shadows }));
    if (preset.ao) setAO((prev) => ({ ...prev, ...preset.ao }));
    showToast(`Applied ${preset.label} lighting preset.`);
  };

  const handleBakeVertexAO = () => {
    const manager = managerRef.current;
    if (!manager) return;
    const count = manager.bakeShadowsAndAO(lights);
    setAO((prev) => ({ ...prev, bakedAoApplied: true }));
    showToast(`Baked smooth shadows & AO into ${count.toLocaleString()} vertices.`, 'success');
  };

  const handleClearVertexAO = () => {
    managerRef.current?.clearVertexAO();
    setAO((prev) => ({ ...prev, bakedAoApplied: false }));
    showToast('Reverted baked vertex AO.');
  };

  const handleSelectClip = (id: string) => {
    setActiveClipId(id);
    const clip = clips.find((c) => c.id === id);
    if (clip) {
      managerRef.current?.playClipEdit(clip, false);
      setAnimTime(0);
    }
  };

  const handleTogglePlay = () => {
    setIsPlaying((prev) => {
      const next = !prev;
      managerRef.current?.setPlaying(next);
      return next;
    });
  };

  const handleStop = () => {
    setIsPlaying(false);
    setAnimTime(0);
    managerRef.current?.stopAnimation();
  };

  const handleScrub = (time: number) => {
    setAnimTime(time);
    managerRef.current?.scrubTo(time);
  };

  const handleUpdateClip = (id: string, patch: Partial<AnimationClipEdit>) => {
    setClips((prev) => {
      const next = prev.map((c) => (c.id === id ? { ...c, ...patch } : c));
      if (id === activeClipId) {
        const updated = next.find((c) => c.id === id);
        if (updated) {
          managerRef.current?.playClipEdit(updated, true);
        }
      }
      return next;
    });
  };

  const handleAddProceduralClip = (type: ProceduralMotionType, label: string) => {
    const created = managerRef.current?.addProceduralClip(type, label, 4, 1);
    if (!created) return;
    setClips((prev) => [...prev, created]);
    setActiveClipId(created.id);
    managerRef.current?.playClipEdit(created, false);
    managerRef.current?.setPlaying(true);
    setIsPlaying(true);
    setAnimTime(0);
    setAnimDuration(created.originalDuration);
    showToast(`Added "${label}" clip — ready to embed in GLB.`, 'success');
  };

  const handleDeleteClip = (id: string) => {
    managerRef.current?.removeClip(id);
    setClips((prev) => {
      const next = prev.filter((c) => c.id !== id);
      if (activeClipId === id) {
        const fallback = next[0] ?? null;
        setActiveClipId(fallback?.id ?? null);
        managerRef.current?.playClipEdit(fallback, false);
        setAnimTime(0);
        setAnimDuration(fallback?.originalDuration ?? 0);
      }
      return next;
    });
  };

  const handleLoadDemo = () => {
    const manager = managerRef.current;
    if (!manager) return;
    const initial = manager.loadDefaultModel();
    setModelStats(initial.stats);
    setClips(initial.clipEdits);
    setLights(cloneLights(DEFAULT_LIGHTS));
    setSelectedLightId(DEFAULT_LIGHTS[0].id);
    setShadows(DEFAULT_SHADOW_SETTINGS);
    setAO(DEFAULT_AO_SETTINGS);
    setEnvironment(DEFAULT_ENVIRONMENT);
    setSelectedMeshName(null);
    setActiveProjectId(null);
    setCustomJson(null);
    setExportOptions((prev) => ({ ...prev, fileName: 'studio-gimbal-edited' }));
    setLastReport(null);
    refreshMaterials(null);
    if (initial.clipEdits.length > 0) {
      setActiveClipId(initial.clipEdits[0].id);
      manager.playClipEdit(initial.clipEdits[0]);
      manager.setPlaying(true);
      setIsPlaying(true);
    }
    showToast('Loaded built-in studio gimbal model.');
  };

  const handleUploadCustomJson = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as unknown;
      const byteLength = new Blob([text]).size;
      setCustomJson({ fileName: file.name, data: parsed, byteLength });
      showToast(`Attached "${file.name}" — it will be embedded inside your exported GLB.`, 'success');
    } catch {
      showToast(`Could not parse "${file.name}". Please select a valid .json file.`, 'error');
    }
  };

  const handleDownloadCustomJson = () => {
    if (!customJson) return;
    const blob = new Blob([JSON.stringify(customJson.data, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = customJson.fileName.endsWith('.json')
      ? customJson.fileName
      : `${customJson.fileName}.json`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleRemoveCustomJson = () => {
    setCustomJson(null);
    showToast('Removed attached custom JSON.');
  };

  const handleExportGLB = async () => {
    const manager = managerRef.current;
    if (!manager || isExporting) return;
    setIsExporting(true);
    try {
      const res = await manager.exportGLB(
        lights,
        clips,
        buildExtras(),
        exportOptions,
      );
      setLastReport(res.report);
      showToast(
        `Exported ${res.fileName}: ${res.report.lightsCount} lights, ${res.report.bakedColorPrimitives} baked meshes, JSON embedded.`,
        'success',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Export failed.';
      showToast(`Export error: ${msg}`, 'error');
    } finally {
      setIsExporting(false);
    }
  };

  const handleCopyExtrasJson = () => {
    const extras = buildExtras();
    const { customJson: attached, ...studioOnly } = extras;
    const payload: Record<string, unknown> = {};
    if (exportOptions.embedEffectsExtras) payload.glbStudio = studioOnly;
    if (attached) payload.customJson = attached;
    const json = JSON.stringify(payload, null, 2);
    void navigator.clipboard?.writeText(json).catch(() => {});
    showToast('Copied the embedded GLB JSON preview to clipboard.');
  };

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden bg-[#0E1014]"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".glb,.gltf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFileLoad(f);
          e.target.value = '';
        }}
      />

      <TopBar
        leftOpen={leftOpen}
        rightOpen={rightOpen}
        onToggleLeft={() => setLeftOpen((v) => !v)}
        onToggleRight={() => setRightOpen((v) => !v)}
        onUploadClick={() => fileInputRef.current?.click()}
        onSaveClick={handleQuickSave}
        onOpenProjects={() => {
          void refreshSavedProjectsList();
          setProjectsOpen(true);
        }}
        onLoadDemo={handleLoadDemo}
        onResetView={() => managerRef.current?.resetCamera()}
        showHelpers={showHelpers}
        onToggleHelpers={() => setShowHelpers((v) => !v)}
        onExportClick={() => {
          setActiveTab('export');
          setRightOpen(true);
          void handleExportGLB();
        }}
        isExporting={isExporting}
        isSaving={isSaving}
        savedCount={savedProjects.length}
      />

      {/* Unity-style 3-column workspace: Left Hierarchy | Center Viewport | Right Inspector */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        <HierarchyPanel
          open={leftOpen}
          activeTab={activeTab}
          modelStats={modelStats}
          lights={lights}
          selectedLightId={selectedLightId}
          materials={sceneMaterials}
          selectedMaterialUuid={selectedMaterial?.uuid ?? null}
          clips={clips}
          activeClipId={activeClipId}
          onClose={() => setLeftOpen(false)}
          onSelectTab={(tab) => {
            setActiveTab(tab);
            setRightOpen(true);
          }}
          onSelectLight={(id) => {
            setSelectedLightId(id);
            setActiveTab('lights');
            setRightOpen(true);
          }}
          onToggleLightEnabled={(id, enabled) => handleUpdateLight(id, { enabled })}
          onAddLight={handleAddLight}
          onSelectMaterial={(uuid) => {
            handleSelectMaterial(uuid);
            setActiveTab('material');
            setRightOpen(true);
          }}
          onSelectClip={(id) => {
            handleSelectClip(id);
            setActiveTab('animation');
            setRightOpen(true);
          }}
        />

        {/* Center Unobstructed 3D Viewport */}
        <main className="relative flex-1 min-w-0 min-h-0 bg-[#0E1014]">
          <div
            ref={mountRef}
            className="absolute inset-0 h-full w-full"
            aria-label="3D GLB studio viewport"
          />

          {/* Compact edge tabs only shown when a sidebar is collapsed */}
          {!leftOpen && (
            <button
              type="button"
              onClick={() => setLeftOpen(true)}
              className="absolute top-3 left-2.5 z-10 rounded border border-white/12 bg-[#12151c]/90 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-[#1a1f29] hover:text-white cursor-pointer"
            >
              Hierarchy
            </button>
          )}
          {!rightOpen && (
            <button
              type="button"
              onClick={() => setRightOpen(true)}
              className="absolute top-3 right-2.5 z-10 rounded border border-white/12 bg-[#12151c]/90 px-2 py-1 text-[11px] font-medium text-slate-300 hover:bg-[#1a1f29] hover:text-white cursor-pointer"
            >
              Inspector
            </button>
          )}

          {/* Selected mesh subtle corner indicator */}
          {selectedMeshName && (
            <div className="pointer-events-none absolute bottom-2.5 left-3 z-10 text-[11px] font-mono text-slate-400">
              Selected: <span className="text-amber-300">{selectedMeshName}</span>
            </div>
          )}

          {toast && (
            <div
              key={toast.id}
              role="status"
              className={`absolute top-3 left-1/2 z-20 -translate-x-1/2 rounded-md border px-3.5 py-2 text-[12px] font-medium shadow-lg max-w-[calc(100%-32px)] truncate ${
                toast.tone === 'error'
                  ? 'border-rose-500/40 bg-[#231417] text-rose-200'
                  : toast.tone === 'success'
                    ? 'border-amber-500/40 bg-[#1a1812] text-amber-100'
                    : 'border-white/12 bg-[#141820] text-slate-100'
              }`}
            >
              {toast.text}
            </div>
          )}

          {contextLost && (
            <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#0E1014]/95 p-6 text-center">
              <div className="max-w-sm rounded-lg border border-white/12 bg-[#141820] p-6">
                <h2 className="text-[16px] font-semibold text-white">Graphics Context Interrupted</h2>
                <p className="mt-2 text-[13px] text-slate-300">
                  WebGL paused temporarily. It will restore automatically, or reload the page if needed.
                </p>
              </div>
            </div>
          )}
        </main>

        <InspectorPanel
          open={rightOpen}
          activeTab={activeTab}
          onClose={() => setRightOpen(false)}
          onSelectTab={setActiveTab}
        >
          {activeTab === 'lights' && (
            <LightsPanel
              lights={lights}
              selectedLightId={selectedLightId}
              gizmoMode={gizmoMode}
              onSelectLight={setSelectedLightId}
              onAddLight={handleAddLight}
              onUpdateLight={handleUpdateLight}
              onDuplicateLight={handleDuplicateLight}
              onDeleteLight={handleDeleteLight}
              onApplyPreset={handleApplyPreset}
              onSetGizmoMode={setGizmoMode}
            />
          )}

          {activeTab === 'effects' && (
            <EffectsPanel
              shadows={shadows}
              ao={ao}
              environment={environment}
              hasEmbeddedAoMap={Boolean(modelStats?.hasEmbeddedAoMap)}
              isSoftwareGl={isSoftwareGl}
              onChangeShadows={(patch) => setShadows((prev) => ({ ...prev, ...patch }))}
              onChangeAO={(patch) => setAO((prev) => ({ ...prev, ...patch }))}
              onChangeEnvironment={(patch) =>
                setEnvironment((prev) => ({ ...prev, ...patch }))
              }
              onBakeVertexAO={handleBakeVertexAO}
              onClearVertexAO={handleClearVertexAO}
            />
          )}

          {activeTab === 'material' && (
            <MaterialPanel
              materials={sceneMaterials}
              selected={selectedMaterial}
              onSelectMaterial={handleSelectMaterial}
              onUpdate={handleUpdateMaterial}
              onUploadTexture={(uuid, ch, file) => void handleUploadTexture(uuid, ch, file)}
              onClearTexture={handleClearTexture}
              onMakeUnique={handleMakeMaterialUnique}
            />
          )}

          {activeTab === 'animation' && (
            <AnimationPanel
              clips={clips}
              activeClipId={activeClipId}
              isPlaying={isPlaying}
              currentTime={animTime}
              currentDuration={animDuration}
              onSelectClip={handleSelectClip}
              onTogglePlay={handleTogglePlay}
              onStop={handleStop}
              onScrub={handleScrub}
              onUpdateClip={handleUpdateClip}
              onAddProceduralClip={handleAddProceduralClip}
              onDeleteClip={handleDeleteClip}
            />
          )}

          {activeTab === 'export' && (
            <ExportPanel
              options={exportOptions}
              lights={lights}
              shadows={shadows}
              ao={ao}
              clips={clips}
              customJson={customJson}
              isExporting={isExporting}
              lastReport={lastReport}
              onChangeOptions={(patch) =>
                setExportOptions((prev) => ({ ...prev, ...patch }))
              }
              onUploadCustomJson={(file) => void handleUploadCustomJson(file)}
              onDownloadCustomJson={handleDownloadCustomJson}
              onRemoveCustomJson={handleRemoveCustomJson}
              onExport={() => void handleExportGLB()}
              onCopyExtrasJson={handleCopyExtrasJson}
            />
          )}
        </InspectorPanel>
      </div>

      {isDraggingFile && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#0E1014]/82 border-2 border-dashed border-amber-400 pointer-events-none">
          <div className="flex flex-col items-center gap-2 text-center">
            <Upload className="h-8 w-8 text-amber-400" aria-hidden="true" />
            <p className="text-[16px] font-semibold text-white">Drop your .glb or .gltf file</p>
            <p className="text-[12px] text-slate-300">
              Embedded lights, materials, animations, and studio settings load automatically.
            </p>
          </div>
        </div>
      )}

      <ProjectsModal
        open={projectsOpen}
        projects={savedProjects}
        activeProjectId={activeProjectId}
        defaultSaveName={
          exportOptions.fileName.replace(/-edited$/i, '') ||
          modelStats?.name.replace(/\.(glb|gltf)$/i, '') ||
          'My 3D Scene'
        }
        autoSaveEnabled={autoSaveEnabled}
        isSaving={isSaving}
        lastSavedAt={lastSavedAt}
        onClose={() => setProjectsOpen(false)}
        onSaveNew={handleSaveNewSnapshot}
        onOverwrite={handleOverwriteProject}
        onLoad={(id) => void handleLoadSavedProject(id)}
        onDownload={(id) => void handleDownloadSavedProject(id)}
        onDelete={(id) => void handleDeleteSavedProject(id)}
        onToggleAutoSave={handleToggleAutoSave}
      />
    </div>
  );
}
