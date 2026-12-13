import { useState, useEffect, useLayoutEffect, useRef, useCallback } from "react";

import { DndContext, closestCenter, MouseSensor, TouchSensor, useSensor, useSensors } from "@dnd-kit/core";
import CharVersions from "./components/CharVersions.jsx";
import { useOutputDrag } from "./hooks/useOutputDrag.js";
import { useVariations } from "./hooks/useVariations.js";
import { SortableContext, arrayMove, rectSortingStrategy, horizontalListSortingStrategy } from "@dnd-kit/sortable";
import CharTab from "./components/CharTab.jsx";
import db, { loadState, saveState, saveCharImages, loadCharImages, deleteCharImages } from "./storage.js";
import WelcomeHint from "./components/WelcomeHint.jsx";
import LibraryModal from "./components/modals/LibraryModal.jsx";
import {
  CHAR_COLORS, CHAR_COLORS_LIGHT, CHAR_EMOJIS, WARN_LEN, LIMIT_LEN,
  uid, appendTag, splitTags, bareTag, countTags, toggleTag, hasTag, removeTag,
  deep, downloadJSON, stripWeights, toNaiWeights, SPECIES_PARTS_MAP,
} from "./data/constants.js";
import { detectConflicts } from "./data/conflicts.js";
import { findHinoko, sendToHinoko, openHinoko } from "./hinoko.js";
import { TOOLS } from "./data/tools.js";
import { makeCharacter, makeCustomBlock, BLOCKS_DEF } from "./data/blocks.js";
import PresetChip from "./components/PresetChip.jsx";
import BlockCard from "./components/BlockCard.jsx";
import HistoryModal from "./components/modals/HistoryModal.jsx";
import ComparePanel from "./components/modals/ComparePanel.jsx";
import TemplateModal from "./components/modals/TemplateModal.jsx";
import ColorPickerModal from "./components/modals/ColorPickerModal.jsx";
import FeatureMakerModal from "./components/modals/FeatureMakerModal.jsx";
import MaterialMakerModal from "./components/modals/MaterialMakerModal.jsx";
import GroupMakerModal from "./components/modals/GroupMakerModal.jsx";
import { CUTOUT_MAKER } from "./data/cutouts.js";
import { ASYM_MAKER } from "./data/asymmetry.js";
import SceneComposeModal from "./components/modals/SceneComposeModal.jsx";
import SettingsModal from "./components/modals/SettingsModal.jsx";
import CharListModal from "./components/modals/CharListModal.jsx";
import SupportModal from "./components/modals/SupportModal.jsx";
import CommandPalette from "./components/CommandPalette.jsx";
import GlobalTagSearch from "./components/GlobalTagSearch.jsx";
import { toNaturalJa, toNaturalEn } from "./utils/naturalLanguage.js";
import { BLOCK_TO_COLOR_TARGET, BLOCK_TO_ALLOWED_TARGETS } from "./data/colors.js";
import { useColorPicker } from "./hooks/useColorPicker.js";
import { callAI, callTagSuggest, localizeApiError } from "./utils/aiApi.js";
import NaturalToTagsModal from "./components/modals/NaturalToTagsModal.jsx";
import CharacterNote from "./CharacterNote/index.jsx";
import { useAuth } from "./hooks/useAuth.js";
import AuthButton from "./components/AuthButton.jsx";
import { useCloudSync } from "./hooks/useCloudSync.js";
import { useRandomGen } from "./hooks/useRandomGen.js";

// Lazy alias map: tag alias (old en name) → current en name.
// Built once from BLOCKS_DEF on first call. Add `aliases: ['old-name']` to any
// tag definition in blocks.js to register a migration path.
let _tagAliasMap = null;
function getTagAliasMap() {
  if (_tagAliasMap) return _tagAliasMap;
  _tagAliasMap = new Map();
  for (const def of BLOCKS_DEF) {
    for (const cat of (def.cats || [])) {
      for (const tag of cat.t) {
        if (Array.isArray(tag.aliases)) {
          for (const alias of tag.aliases) {
            _tagAliasMap.set(alias.toLowerCase(), tag.en);
          }
        }
      }
    }
  }
  return _tagAliasMap;
}

// Replace any aliased (renamed) tags in a comma-separated tag string.
function migrateAliasesInText(text) {
  if (!text) return text;
  const aliasMap = getTagAliasMap();
  if (aliasMap.size === 0) return text;
  return splitTags(text).map(seg => {
    const bare = bareTag(seg.trim()).toLowerCase();
    const newEn = aliasMap.get(bare);
    if (!newEn) return seg;
    // Replace just the tag name, preserving weight notation like (tag:1.2)
    const escaped = bare.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return seg.trim().replace(new RegExp(escaped, 'i'), newEn);
  }).join(', ');
}

// Merge saved blocks with current BLOCKS_DEF so newly added/removed tags
// are always reflected in existing characters without wiping user data.
// ブロックIDのリネーム履歴。旧IDで保存されたデータを新IDに移行する。
const LEGACY_BLOCK_IDS = { feature: 'outfit_detail' };
const EMPTY_BLOCKS = Object.freeze([]);

// ★保存のスリム化（2026-08-06全体見直し）：cats は BLOCKS_DEF の複製（1キャラ約40KB・
//   997タグ）で、読み込み側の mergeCharacterBlocks が毎回 BLOCKS_DEF から作り直す
//   ＝ディスクに保存する意味がない。クラウドpush（firestore.js toCloudChars）は
//   最初から剥がしていた＝ローカル保存だけ取り残されていた（30キャラ＋版履歴で
//   1回の自動保存が数MB級になり得た）。カスタムブロックは cats を持たないので素通し。
const slimBlockForSave = (b) => {
  if (b.isCustomBlock) return b;
  const { cats: _cats, ...rest } = b;
  return rest;
};
const slimCharForSave = (c) => ({
  ...c,
  blocks:   (c.blocks   || []).map(slimBlockForSave),
  versions: (c.versions || []).map(v => ({ ...v, blocks: (v.blocks || []).map(slimBlockForSave) })),
});

function mergeCharacterBlocks(savedBlocks) {
  const defById = Object.fromEntries(BLOCKS_DEF.map(def => [def.id, def]));
  const processedIds = new Set();

  const merged = (savedBlocks || []).map(saved => {
    if (saved.isCustomBlock) return saved;
    const resolvedId = LEGACY_BLOCK_IDS[saved.id] ?? saved.id;
    const def = defById[resolvedId];
    if (!def) return null;
    processedIds.add(resolvedId);
    return {
      ...deep(def),
      text:            migrateAliasesInText(saved.text ?? def.text),
      enabled:         saved.enabled    !== false,
      strength:        saved.strength   ?? def.strength,
      locked:          saved.locked     ?? false,
      favTags:         saved.favTags    ?? [],
      customTags:      saved.customTags ?? [],
      collapsed:       saved.collapsed  !== undefined ? saved.collapsed : def.collapsed,
      catStates:       saved.catStates  ?? {},
      lastRandomPicks: saved.lastRandomPicks ?? [],
    };
  }).filter(Boolean);

  const newBlocks = BLOCKS_DEF
    .filter(def => !processedIds.has(def.id))
    .map(def => deep(def));

  return [...merged, ...newBlocks];
}

// 覚えておいた「文」と「入切」をブロックへ戻す。無い物は触らない。
// ★テンプレの取り消しと、ベースへの復帰で同じ7行を書いていた
//   （2026-08-31 tools/check-dup.py が発見）＝戻し方を直す時に片方だけ古くなる。
const applyBlockSnapshot = (blocks, texts, enabled) => blocks.map(b => {
  const t  = texts?.[b.id];
  const en = enabled?.[b.id];
  if (t === undefined && en === undefined) return b;
  return { ...b, ...(t !== undefined ? { text: t } : {}), ...(en !== undefined ? { enabled: en } : {}) };
});

// Map<tagLower, 'error'|'warn'> — 'error' wins if a tag appears in both levels
function getConflictTagMap(conflicts) {
  const m = new Map();
  for (const c of conflicts) {
    const lvl = c.level ?? 'error';
    for (const t of c.tags) {
      const key = t.toLowerCase();
      if (!m.has(key) || lvl === 'error') m.set(key, lvl);
    }
  }
  return m;
}

export default function Loom() {
  const [characters, setCharactersRaw] = useState([makeCharacter('キャラ 1', CHAR_COLORS[0], CHAR_EMOJIS[0])]);
  // ★同期の時計（2026-08-06全体見直しで根治）：中身が変わったキャラだけ lastModified を自動で進める。
  //   mergeCharacters（sync/firestore.js）はこの時計で勝敗を決めるのに、時計が動くのは
  //   updateChar とランダム生成だけだった＝タグ操作・メーカー・テンプレ等の編集が
  //   別端末の pull で丸ごと巻き戻り得た（ランダム生成の「Pull競合対策」コメントの一般化）。
  //   仕組み＝全書き込みが map で「触っていないキャラは同一参照」を返す前提を使い、
  //   参照が変わった要素にだけ now を打つ。クラウドのマージと初期ロードは
  //   setCharactersRaw（素のsetter）を使う＝リモート由来の中身を「いま編集した」ことにしない。
  const setCharacters = useCallback((updater) => {
    setCharactersRaw(prev => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      if (next === prev) return prev;
      const prevSet = new Set(prev);
      const now = Date.now();
      return next.map(c => prevSet.has(c) ? c : { ...c, lastModified: now });
    });
  }, []);
  const [activeCharId, setActiveCharId] = useState(() => characters[0]?.id);
  const [charPanelOpen, setCharPanelOpen] = useState(false);
  const [lang, setLang] = useState('ja');
  const [activeTool, setActiveTool] = useState('general');
  const [toolSuffixes, setToolSuffixes] = useState(Object.fromEntries(TOOLS.map(t => [t.id, t.suffix])));
  const [editingSuffix, setEditingSuffix] = useState(false);
  const [outputTab, setOutputTab] = useState('positive');
  const [copyDraft, setCopyDraft] = useState(null);
  const [clipboardResult, setClipboardResult] = useState(null);
  const [badShare, setBadShare] = useState(false);
  /* ★HINOKO（このPCで動くAI制作工房）連携。
     繋がっている時だけボタンが出る＝公開版（prompt-loom.com）には現れない。
     コードを分岐させず、実行時に確かめる（RIN-OS DESIGN §3t）。 */
  const [hinoko, setHinoko] = useState(null);
  const [sentToHinoko, setSentToHinoko] = useState(false);
  const [snapped, setSnapped] = useState(false);
  const shared = clipboardResult?.shared && clipboardResult.charId === activeCharId;
  const [outputExpanded, setOutputExpanded] = useState(true);
  const [outputHeight, setOutputHeight] = useState(() =>
    typeof window !== 'undefined' && window.innerWidth < 600 ? 185 : 220
  );
  const [history, setHistory] = useState([]);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [compareCharId, setCompareCharId] = useState(null);
  const [templateOpen, setTemplateOpen] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [saveNotice, setSaveNotice] = useState(null);
  const [theme, setTheme] = useState('light');
  const [featureMakerOpen, setFeatureMakerOpen] = useState(false);
  const [featureMakerFilterBlock, setFeatureMakerFilterBlock] = useState(null);
  const [materialMakerOpen, setMaterialMakerOpen] = useState(false);
  const [cutoutMakerOpen, setCutoutMakerOpen] = useState(false);
  const [asymMakerOpen, setAsymMakerOpen] = useState(false);
  const [sceneOpen, setSceneOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [quickOpen, setQuickOpen] = useState(false);
  const quickMenuRef = useRef(null);
  const [quickOpenPos, setQuickOpenPos] = useState(null);
  const dataMenuRef = useRef(null);
  const [dataMenuPos, setDataMenuPos] = useState(null);
  const [viewMode, setViewMode] = useState('normal'); // 'simple' | 'normal' | 'expert'
  const simpleMode = viewMode === 'simple';
  const expertMode = viewMode === 'expert';
  const cycleViewMode = () => setViewMode(m => m === 'normal' ? 'simple' : m === 'simple' ? 'expert' : 'normal');
  const [mainTab, setMainTab] = useState(() => localStorage.getItem('loom_mainTab') || 'editor');
  useEffect(() => { localStorage.setItem('loom_mainTab', mainTab); }, [mainTab]);

  /* HINOKOが居るか確かめる。居なければ何も起きない（公開版はいつもこちら）。
     起動し忘れて後から立ち上げる事もあるので、たまに見直す。 */
  useEffect(() => {
    let alive = true;
    const look = () => { findHinoko().then(h => { if (alive) setHinoko(h); }); };
    look();
    const t = setInterval(look, 20000);
    return () => { alive = false; clearInterval(t); };
  }, []);
  const [thumbs, setThumbs] = useState({});
  const [thumbPreview, setThumbPreview] = useState(null);
  const [thumbDragOver, setThumbDragOver] = useState(false);
  const [layout, setLayout] = useState('1col');
  const [focusBlockId, setFocusBlockId] = useState(null);
  const prevFocusId = useRef(null);

  useEffect(() => {
    if (focusBlockId) {
      prevFocusId.current = focusBlockId;
    } else if (prevFocusId.current) {
      const id = prevFocusId.current;
      prevFocusId.current = null;
      requestAnimationFrame(() => {
        document.getElementById(`block-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      });
    }
  }, [focusBlockId]);
  const [showWelcome, setShowWelcome] = useState(false);
  const [vw, setVw] = useState(typeof window !== 'undefined' ? window.innerWidth : 1200);

  // ── Auth & cloud sync ──
  const { user, signInWithGoogle, signOut } = useAuth();

  useEffect(() => {
    const onResize = () => setVw(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const isWide = vw >= 900;
  const isMobile = vw < 600;
  const effLayout = isWide ? layout : '1col';
  const contentMax = '58.33rem';

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.setAttribute('data-theme', theme);
    }
  }, [theme]);

  const saveTimer = useRef(null);
  const statusTimer = useRef(null);
  const fileRef = useRef(null);
  const presetFileRef = useRef(null);
  const [settingsTab, setSettingsTab] = useState('shortcuts');

  // ── Feature states ──
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [charListOpen, setCharListOpen] = useState(false);
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  const [analyzeOpen, setAnalyzeOpen] = useState(false);
  const [analyzeText, setAnalyzeText] = useState('');
  const [dataMenuOpen, setDataMenuOpen] = useState(false);
  const [naturalLang, setNaturalLang] = useState('ja');
  const [apiConfig, setApiConfig] = useState({ provider: 'openai', apiKey: '' });
  const [aiResult, setAiResult] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState('');
  const [naturalToTagsOpen, setNaturalToTagsOpen] = useState(false);
  const [naturalToTagsTab, setNaturalToTagsTab] = useState('text'); // 'text' | 'image'
  const [importToast, setImportToast] = useState(null); // null | { name: string }
  const [autoLogToast, setAutoLogToast] = useState(false);
  const [orderUpdatedAt, setOrderUpdatedAt] = useState(0);
  // 墓標＝消したキャラ {id: 削除時刻}。同期の「削除の復活」防止（sync/firestore.js参照）
  const [deletedChars, setDeletedChars] = useState({});
  const [settingsUpdatedAt, setSettingsUpdatedAt] = useState(0);
  const [blockStatusOpen, setBlockStatusOpen] = useState(false);
  const [blockStatusPos, setBlockStatusPos] = useState(null);
  const blockStatusRef = useRef(null);
  const charBarRef = useRef(null);
  const gridIconRef = useRef(null);
  const [tagSuggestOpen, setTagSuggestOpen] = useState(false);
  const [tagSuggestions, setTagSuggestions] = useState([]);
  const [tagSuggestBusy, setTagSuggestBusy] = useState(false);
  const [tagSuggestError, setTagSuggestError] = useState('');
  const [jumpOpen, setJumpOpen] = useState(false);
  // Template undo buffer: stores block text snapshot before template apply
  const [lastTemplate, setTemplateUndoBuf] = useState(null);
  // キャラを切り替えても、適用元へ戻った時だけ12秒以内の取り消しを使える。
  const templateUndoBuf = lastTemplate?.charId === activeCharId ? lastTemplate : null;
  const templateUndoTimerRef = useRef(null);
  const sidebarLastTapRef = useRef({});

  const activeChar = characters.find(c => c.id === activeCharId) || characters[0];
  const blocks = activeChar?.blocks || EMPTY_BLOCKS;

  const { syncStatus, syncErrToast, setSyncErrToast, syncErrCode, dataSizeToast, handleSignIn, handleForcePull, handleDeleteCloud, markRemoteApply } = useCloudSync({
    user, signInWithGoogle, loaded,
    characters, orderUpdatedAt, settingsUpdatedAt,
    deletedChars, setDeletedChars,
    setCharacters: setCharactersRaw, setOrderUpdatedAt, setSettingsUpdatedAt,
    theme, lang, viewMode, activeTool, toolSuffixes, history,
    setTheme, setLang, setViewMode, setActiveTool, setToolSuffixes, setHistory,
  });
  const { randomMode, setRandomMode, generateRandomChar } = useRandomGen({ blocks, lang, activeCharId, setCharacters });
  const toggleRandomMode = () => {
    const next = randomMode === 'chardesign' ? 'illust' : 'chardesign';
    setRandomMode(next);
    localStorage.setItem('loom_randomMode', next);
  };
  const modeLabel = randomMode === 'chardesign'
    ? (lang === 'ja' ? 'キャラ特化' : 'Character')
    : (lang === 'ja' ? 'イラスト' : 'Illustration');

  // ── Storage: load on mount ──
  useEffect(() => {
    (async () => {
      try {
        const d = await loadState();
        if (d) {
          if (d.characters?.length) {
            // Merge saved characters with current BLOCKS_DEF so newly added tags always appear
            const migrated = d.characters.map(c => ({
              ...c,
              blocks: mergeCharacterBlocks(c.blocks),
            }));
            const selected = migrated.find(c => c.id === d.activeCharId) ?? migrated.find(c => !c.archived) ?? migrated[0];
            setCharactersRaw(migrated); setActiveCharId(selected.id);
            // load thumbnails
            const tmap = {};
            for (const c of d.characters) {
              const imgs = await loadCharImages(c.id);
              if (imgs.length > 0) tmap[c.id] = imgs;
            }
            setThumbs(tmap);
          }
          markRemoteApply();
          if (d.history) setHistory(d.history);
          if (d.lang) setLang(d.lang);
          if (d.activeTool) setActiveTool(d.activeTool);
          if (d.toolSuffixes) setToolSuffixes(d.toolSuffixes);
          if (d.theme) setTheme(d.theme);
          if (d.viewMode) setViewMode(d.viewMode);
          if (d.outputHeight) setOutputHeight(d.outputHeight);
          if (d.orderUpdatedAt) setOrderUpdatedAt(d.orderUpdatedAt);
          if (d.settingsUpdatedAt) setSettingsUpdatedAt(d.settingsUpdatedAt);
          if (d.deletedChars) setDeletedChars(d.deletedChars);
        }
      } catch {}
      // First-visit welcome hint
      try {
        const seen = await db.kv.get('welcomeSeen');
        if (!seen) setShowWelcome(true);
      } catch {}
      // API config
      try {
        const ac = await db.kv.get('apiConfig');
        if (ac?.value) setApiConfig(ac.value);
      } catch {}
      // Check for ?share= URL param
      try {
        const sp = new URLSearchParams(window.location.search);
        const shareParam = sp.get('share');
        if (shareParam) {
          // 旧リンクでは Base64 の + が URLSearchParams によって空白に変わる。
          if (shareParam.length > 30000) throw new Error('Share too long');
          const binStr = atob(shareParam.replaceAll(' ', '+'));
          const payload = JSON.parse(new TextDecoder().decode(Uint8Array.from(binStr, c => c.charCodeAt(0))));
          if (!Array.isArray(payload?.blocks) ||
              [payload.name, payload.color, payload.emoji].some(value => value != null && typeof value !== 'string') ||
              payload.blocks.some(b => typeof b?.id !== 'string' || typeof b.text !== 'string')) {
            throw new Error('Invalid shared character');
          }
          const imported = makeCharacter(payload.name || 'Shared', payload.color || CHAR_COLORS[0], payload.emoji || CHAR_EMOJIS[0]);
          imported.blocks = imported.blocks.map(b => {
            const src = payload.blocks.find(pb => pb.id === b.id);
            return src ? { ...b, text: src.text || '', enabled: src.enabled !== false } : b;
          });
          setCharacters(prev => [...prev, imported]);
          setActiveCharId(imported.id);
          window.history.replaceState({}, '', window.location.pathname);
        }
      } catch {
        setBadShare(true);
        // 次回の再読み込みでも同じ長い URL を要求し続けない。
        const url = new URL(window.location.href);
        url.searchParams.delete('share');
        window.history.replaceState({}, '', url);
      }
      // 読み込めない共有リンクでも、端末内のキャラの自動保存は有効にする。
      setLoaded(true);
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Storage: auto-save on change ──
  // 確定した画面の状態を保存する。途中で中断されたrenderの値を閉じ際に書かない。
  const persistRef = useRef(null);
  const persist = useCallback(() => saveState({
    activeCharId, characters: characters.map(slimCharForSave),
    history, lang, activeTool, toolSuffixes, theme, viewMode, outputHeight,
    orderUpdatedAt, settingsUpdatedAt, deletedChars,
  }), [activeCharId, characters, history, lang, activeTool, toolSuffixes, theme, viewMode, outputHeight, orderUpdatedAt, settingsUpdatedAt, deletedChars]);
  useLayoutEffect(() => {
    persistRef.current = persist;
  }, [persist]);
  // 前の編集の「保存済み」は、新しい編集が確定した時点で表示を終える。
  const savedCurrentEdit = saveNotice?.write === persist;
  const saveFailed = saveNotice === 'err';
  useEffect(() => {
    if (!loaded) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(async () => {
      try {
        if (!await persist()) throw new Error('local save failed');
        if (persist !== persistRef.current) return;
        setSaveNotice({ write: persist });
        if (statusTimer.current) clearTimeout(statusTimer.current);
        statusTimer.current = setTimeout(() => setSaveNotice(null), 2600);
      } catch {
        if (persist !== persistRef.current) return;
        if (statusTimer.current) clearTimeout(statusTimer.current);
        setSaveNotice('err');
      }
    }, 800);
  }, [persist, loaded]);

  // ★閉じ際フラッシュ（2026-08-06）：800msデバウンスの最中にタブを閉じると最後の編集が
  //   消えていた。pagehide／裏に回った瞬間に即保存（IndexedDBはbest-effort）。
  useEffect(() => {
    if (!loaded) return;
    const flush = async () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      const write = persistRef.current;
      try {
        const saved = await write?.();
        if (saved === false) throw new Error('local save failed');
        if (saved && write === persistRef.current) setSaveNotice(previous => previous === 'err' ? null : previous);
      } catch {
        if (write !== persistRef.current) return;
        if (statusTimer.current) clearTimeout(statusTimer.current);
        setSaveNotice('err');
      }
    };
    const onVis = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [loaded]);

  // ── Drag-and-drop ──
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 8 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 5 } }),
  );
  const handleDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return;
    setCharacters(prev => prev.map(c => {
      if (c.id !== activeCharId) return c;
      const oldIdx = c.blocks.findIndex(b => b.id === active.id);
      const newIdx = c.blocks.findIndex(b => b.id === over.id);
      return { ...c, blocks: arrayMove(c.blocks, oldIdx, newIdx) };
    }));
  };

  const handleCharReorder = (reorderedVisible) => {
    const archived = characters.filter(c => c.archived);
    setCharacters([...reorderedVisible, ...archived]);
    setOrderUpdatedAt(Date.now());
  };

  const handleCharDragEnd = ({ active, over }) => {
    if (!over || active.id === over.id) return;
    const visible = characters.filter(c => !c.archived || c.id === activeCharId);
    const oldIdx = visible.findIndex(c => c.id === active.id);
    const newIdx = visible.findIndex(c => c.id === over.id);
    if (oldIdx === -1 || newIdx === -1) return;
    const reordered = arrayMove(visible, oldIdx, newIdx);
    // rebuild full characters array preserving archived order for non-visible
    const archivedOnly = characters.filter(c => c.archived && c.id !== activeCharId);
    setCharacters([...reordered, ...archivedOnly]);
    setOrderUpdatedAt(Date.now());
  };

  // ── Block helpers ──
  const updateBlock = (blockId, upd) => setCharacters(prev => prev.map(c => c.id === activeCharId ? { ...c, blocks: c.blocks.map(b => b.id === blockId ? { ...b, ...upd } : b) } : c));

  // ── Auto-rename default character names on language switch ──
  useEffect(() => {
    if (!loaded) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setCharacters(prev => prev.map(c => {
      const jaMatch = c.name.match(/^キャラ (\d+)$/);
      const enMatch = c.name.match(/^Character (\d+)$/);
      if (lang === 'en' && jaMatch) return { ...c, name: `Character ${jaMatch[1]}` };
      if (lang === 'ja' && enMatch) return { ...c, name: `キャラ ${enMatch[1]}` };
      return c;
    }));
  }, [lang]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── SFW ↔ nsfw (negative) auto-linkage ──
  useEffect(() => {
    if (!loaded) return;
    const qualBlock = blocks.find(b => b.id === 'quality');
    const negBlock  = blocks.find(b => b.id === 'negative');
    if (!qualBlock || !negBlock) return;
    const sfwOn     = hasTag(qualBlock.text, 'SFW');
    const nsfwInNeg = hasTag(negBlock.text, 'nsfw');
    if (sfwOn === nsfwInNeg) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (sfwOn) updateBlock('negative', { text: appendTag(negBlock.text, 'nsfw', '1.0') });
    else       updateBlock('negative', { text: removeTag(negBlock.text, 'nsfw') });
  }, [blocks, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // Wraps updateBlock; auto-links species → special parts for the attribute block
  const handleBlockUpdate = (blockId, upd) => {
    if (blockId === 'attribute' && upd.text !== undefined) {
      const attrBlock = blocks.find(b => b.id === 'attribute');
      if (attrBlock) {
        const oldText = attrBlock.text;
        const speciesEns = Object.keys(SPECIES_PARTS_MAP);
        let resultText = upd.text;
        for (const speciesEn of speciesEns) {
          const wasActive = hasTag(oldText, speciesEn);
          const isNowActive = hasTag(resultText, speciesEn);
          if (!wasActive && isNowActive) {
            for (const partEn of SPECIES_PARTS_MAP[speciesEn]) {
              if (!hasTag(resultText, partEn)) resultText = appendTag(resultText, partEn, attrBlock.strength || '1.0');
            }
          } else if (wasActive && !isNowActive) {
            for (const partEn of SPECIES_PARTS_MAP[speciesEn]) {
              const stillNeeded = speciesEns.some(
                other => other !== speciesEn && hasTag(resultText, other) && (SPECIES_PARTS_MAP[other] || []).includes(partEn)
              );
              if (!stillNeeded) resultText = removeTag(resultText, partEn);
            }
          }
        }
        upd = { ...upd, text: resultText };
      }
    }
    updateBlock(blockId, upd);
  };

  const moveBlock = (blockId, dir) =>setCharacters(prev => prev.map(c => { if (c.id !== activeCharId) return c; const bs = [...c.blocks]; const i = bs.findIndex(b => b.id === blockId); const j = i + dir; if (j < 0 || j >= bs.length) return c; [bs[i], bs[j]] = [bs[j], bs[i]]; return { ...c, blocks: bs }; }));
  const addCustomBlock = () => {
    const customCount = blocks.filter(b => b.isCustomBlock).length;
    const limit = isMobile ? 3 : 5;
    if (customCount >= limit) {
      alert(lang === 'ja' ? `カスタムブロックは${limit}つまでです` : `Custom blocks are limited to ${limit}`);
      return;
    }
    const suffix = customCount === 0 ? '' : String(customCount + 1);
    const jaLabel = `カスタム${suffix}`;
    const enLabel = `Custom${suffix}`;
    const newBlock = makeCustomBlock(jaLabel, enLabel);
    setCharacters(prev => prev.map(c => c.id === activeCharId ? { ...c, blocks: [...c.blocks, newBlock] } : c));
    setTimeout(() => {
      document.getElementById(`block-${newBlock.id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 80);
  };
  const removeBlock = (blockId) => setCharacters(prev => prev.map(c => c.id === activeCharId ? { ...c, blocks: c.blocks.filter(b => b.id !== blockId) } : c));
  const resetBlockOrder = () => {
    if (!window.confirm(lang === 'ja' ? 'ブロックの並び順を初期配列に戻しますか？\n（テキストやタグの内容は変わりません）' : 'Reset block order to default?\n(Text and tags are not affected)')) return;
    const defOrder = BLOCKS_DEF.map(d => d.id);
    setCharacters(prev => prev.map(c => {
      if (c.id !== activeCharId) return c;
      const sorted = [...c.blocks].sort((a, b) => {
        const ai = a.isCustomBlock ? Infinity : defOrder.indexOf(a.id);
        const bi = b.isCustomBlock ? Infinity : defOrder.indexOf(b.id);
        return ai - bi;
      });
      return { ...c, blocks: sorted };
    }));
  };
  // プリセット束：衣装＝ディテール込み、構図＝背景・照明・効果込みで保存/適用する
  // （タグの並び順・隣接はブロックtextにそのまま残るため、束ごと再現される）
  const PRESET_BUNDLE = {
    costumePresets: ['outfit', 'outfit_detail'],
    shotPresets: ['composition', 'background', 'lighting', 'effect'],
  };
  const savePreset = (blockId, presetKey, name, text) => {
    if ((activeChar[presetKey] || []).length >= 50) { alert(lang === 'ja' ? 'プリセットは最大50件まで保存できます' : 'Preset limit: 50'); return; }
    const bundle = {};
    for (const id of (PRESET_BUNDLE[presetKey] || [])) {
      if (id === blockId) continue;
      const b = blocks.find(x => x.id === id);
      if (b?.enabled !== false && b?.text?.trim()) bundle[id] = b.text.trim();
    }
    const preset = { id: uid(), name, text, ...(Object.keys(bundle).length ? { bundle } : {}) };
    setCharacters(prev => prev.map(c => c.id === activeCharId ? { ...c, [presetKey]: [...(c[presetKey] || []), preset] } : c));
  };
  const loadPreset = (blockId, preset) => {
    const p = typeof preset === 'string' ? { text: preset } : preset; // 旧形式（文字列text）互換
    updateBlock(blockId, { text: p.text ?? '', enabled: true });
    for (const [bid, btext] of Object.entries(p.bundle || {})) updateBlock(bid, { text: btext, enabled: true });
    if (p.negAdd?.trim()) {
      const negBlock = blocks.find(b => b.id === 'negative');
      let t = negBlock?.text || '';
      for (const seg of splitTags(p.negAdd)) t = appendTag(t, seg, '1.0');
      updateBlock('negative', { text: t, enabled: true });
    }
  };
  const updatePreset = (presetKey, presetId, upd) => setCharacters(prev => prev.map(c => c.id === activeCharId ? { ...c, [presetKey]: (c[presetKey] || []).map(p => p.id === presetId ? { ...p, ...upd } : p) } : c));
  const deletePreset = (presetKey, presetId) => setCharacters(prev => prev.map(c => c.id === activeCharId ? { ...c, [presetKey]: (c[presetKey] || []).filter(p => p.id !== presetId) } : c));
  const copyPresetToChar = (presetKey, preset, targetCharId) => setCharacters(prev => prev.map(c => c.id === targetCharId ? { ...c, [presetKey]: [...(c[presetKey] || []), { ...preset, id: uid() }] } : c));

  // ── Character helpers ──
  const updateChar = (id, upd) => setCharacters(prev => prev.map(c => c.id === id ? { ...c, ...upd, lastModified: Date.now() } : c));
  const dismissWelcome = async () => {
    setShowWelcome(false);
    try { await db.kv.put({ key: 'welcomeSeen', value: true }); } catch {}
  };
  const reshowWelcome = async () => {
    setSettingsOpen(false);
    try { await db.kv.delete('welcomeSeen'); } catch {}
    setShowWelcome(true);
  };

  const saveApiConfig = async (cfg) => {
    setApiConfig(cfg);
    setAiResult('');
    try { await db.kv.put({ key: 'apiConfig', value: cfg }); } catch {}
  };

  const handleAddTagsFromNatural = (tagsByBlock) => {
    setCharacters(prev => prev.map(c => {
      if (c.id !== activeCharId) return c;
      const newBlocks = c.blocks.map(b => {
        const tags = tagsByBlock[b.id];
        if (!tags?.length) return b;
        const knownEns = new Set(b.cats?.flatMap(cat => cat.t.map(t => t.en.toLowerCase())) || []);
        let text = b.text;
        const newCustomTags = [...(b.customTags || [])];
        tags.forEach(t => {
          text = appendTag(text, t, '1.0');
          // Unknown tag → also register in customTags so it's togglable in the UI
          if (!knownEns.has(t.toLowerCase()) && !newCustomTags.some(ct => ct.text.toLowerCase() === t.toLowerCase())) {
            newCustomTags.push({ id: uid(), text: t });
          }
        });
        return { ...b, text, customTags: newCustomTags, enabled: true };
      });
      return { ...c, blocks: newBlocks };
    }));
  };

  const applyAllAnalyzed = () => {
    setCharacters(prev => prev.map(c => {
      if (c.id !== activeCharId) return c;
      const newBlocks = c.blocks.map(block => {
        if (block.locked || block.id === 'negative' || !block.cats?.length) return block;
        const matched = block.cats.flatMap(cat => cat.t)
          .filter(t => hasTag(analyzeText, t.en) && !hasTag(block.text, t.en));
        if (matched.length === 0) return block;
        let text = block.text;
        for (const t of matched) text = appendTag(text, t.en, block.strength);
        return { ...block, text, enabled: true };
      });
      return { ...c, blocks: newBlocks };
    }));
  };

  const handleTagSuggest = async () => {
    if (!apiConfig.apiKey || !posText) return;
    setTagSuggestBusy(true); setTagSuggestError(''); setTagSuggestions([]);
    try {
      const res = await callTagSuggest({ provider: apiConfig.provider, apiKey: apiConfig.apiKey, currentTags: posText, lang });
      setTagSuggestions(res);
      setTagSuggestOpen(true);
    } catch (e) {
      setTagSuggestError(localizeApiError(e.message, lang));
      setTagSuggestOpen(true);
    } finally {
      setTagSuggestBusy(false);
    }
  };

  const handleAiPolish = async () => {
    if (!naturalText || !apiConfig.apiKey) return;
    setAiBusy(true);
    setAiError('');
    try {
      const result = await callAI({ provider: apiConfig.provider, apiKey: apiConfig.apiKey, text: naturalText, naturalLang });
      setAiResult(result);
    } catch (e) {
      setAiError(localizeApiError(e.message, lang));
    } finally {
      setAiBusy(false);
    }
  };

  const addCharacter = () => {
    if (characters.length >= 30) { alert(lang === 'ja' ? 'キャラクターは最大30体まで登録できます' : 'Character limit: 30'); return; }
    const ci = characters.length % CHAR_COLORS.length; const ei = characters.length % CHAR_EMOJIS.length; const c = makeCharacter(`${lang === 'ja' ? 'キャラ' : 'Character'} ${characters.length + 1}`, CHAR_COLORS[ci], CHAR_EMOJIS[ei]); setCharacters(prev => [...prev, c]); setActiveCharId(c.id); setCharPanelOpen(true); setOrderUpdatedAt(Date.now());
  };
  const duplicateCharacter = (id) => { const src = characters.find(c => c.id === id); if (!src) return; const copy = { ...deep(src), id: uid(), name: src.name + (lang === 'ja' ? ' (コピー)' : ' (copy)') }; setCharacters(prev => { const i = prev.findIndex(c => c.id === id); const next = [...prev]; next.splice(i + 1, 0, copy); return next; }); setActiveCharId(copy.id); setOrderUpdatedAt(Date.now()); };
  const deleteCharacter = async (id) => {
    if (characters.length <= 1) return;
    const charName = characters.find(c => c.id === id)?.name ?? '';
    if (!window.confirm(lang === 'ja'
      ? `「${charName}」を削除しますか？（この操作は取り消せません）`
      : `Delete "${charName}"? This cannot be undone.`)) return;
    await deleteCharImages(id);
    setThumbs(prev => { const n = { ...prev }; delete n[id]; return n; });
    setDeletedChars(prev => ({ ...prev, [id]: Date.now() }));
    const r = characters.filter(c => c.id !== id);
    setCharacters(r);
    setOrderUpdatedAt(Date.now());
    if (activeCharId === id) setActiveCharId(r.find(c => !c.archived)?.id ?? r[0]?.id ?? null);
  };
  const archiveCharacter = (id, archive) => {
    const nonArchivedCount = characters.filter(c => !c.archived).length;
    if (archive && nonArchivedCount <= 1) return; // guard: can't archive last active char
    updateChar(id, { archived: archive });
    // If archiving the active character, switch to first non-archived char
    if (archive && id === activeCharId) {
      const next = characters.find(c => c.id !== id && !c.archived);
      if (next) setActiveCharId(next.id);
    }
  };
  const setCharFolder = (id, folder) => updateChar(id, { folder });

  // ── LoRA helpers ──
  const addLora = () => {
    if ((activeChar.loras || []).length >= 30) { alert(lang === 'ja' ? 'LoRAは最大30件まで登録できます' : 'LoRA limit: 30'); return; }
    updateChar(activeCharId, { loras: [...(activeChar.loras || []), { id: uid(), name: '', weight: '0.8' }] });
  };
  const updateLora = (lid, upd) => updateChar(activeCharId, { loras: (activeChar.loras || []).map(l => l.id === lid ? { ...l, ...upd } : l) });
  const deleteLora = (lid) => updateChar(activeCharId, { loras: (activeChar.loras || []).filter(l => l.id !== lid) });
  const loraString = (loras, tool) => {
    if (!loras?.length) return '';
    return loras.filter(l => l.name.trim()).map(l => tool === 'nai' ? `{${l.name.trim()}:${l.weight}}` : `<lora:${l.name.trim()}:${l.weight}>`).join(' ');
  };

  // ── Character version helpers ──
  const saveVersion = (name) => {
    if (!name?.trim()) return;
    const ver = { id: uid(), name: name.trim(), ts: Date.now(), blocks: deep(activeChar.blocks.map(slimBlockForSave)), memo: activeChar.memo };
    updateChar(activeCharId, { versions: [ver, ...(activeChar.versions || [])].slice(0, 10) });
  };
  const restoreVersion = (ver) => {
    if (!window.confirm(lang === 'ja' ? `"${ver.name}" を復元しますか？（現在のブロックが上書きされます）` : `Restore "${ver.name}"? Current blocks will be overwritten.`)) return;
    // mergeCharacterBlocks re-adds cats from BLOCKS_DEF (needed for cloud-loaded versions where cats were stripped)
    updateChar(activeCharId, { blocks: mergeCharacterBlocks(ver.blocks), memo: ver.memo });
  };
  const deleteVersion = (verId) => updateChar(activeCharId, { versions: (activeChar.versions || []).filter(v => v.id !== verId) });

  // ── Image compression (Canvas, max 600px long-edge, prefer WebP → JPEG fallback) ──
  const compressImage = (file) => new Promise((resolve) => {
    const MAX_PX = 600;
    const QUALITY = 0.72;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      const scale = Math.min(1, MAX_PX / Math.max(img.width, img.height));
      const w = Math.round(img.width * scale);
      const h = Math.round(img.height * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').drawImage(img, 0, 0, w, h);
      const webp = canvas.toDataURL('image/webp', QUALITY);
      resolve(webp.startsWith('data:image/webp') ? webp : canvas.toDataURL('image/jpeg', QUALITY));
    };
    img.onerror = () => { URL.revokeObjectURL(url); resolve(null); };
    img.src = url;
  });

  // ── Thumbnail helpers (multi-image, max 4) ──
  const handleThumbUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;
    const ext = file.name.split('.').pop().toLowerCase();
    const mimeOk = ['image/jpeg', 'image/png'].includes(file.type);
    const extOk  = ['jpg', 'jpeg', 'png'].includes(ext);
    if (!mimeOk || !extOk) {
      alert(lang === 'ja' ? '対応フォーマットは JPG / PNG のみです' : 'Only JPG/PNG files are supported');
      e.target.value = '';
      return;
    }
    const current = thumbs[activeCharId] || [];
    if (current.length >= 4) return;
    const dataUrl = await compressImage(file);
    if (!dataUrl) return;
    const next = [...current, dataUrl];
    await saveCharImages(activeCharId, next);
    setThumbs(prev => ({ ...prev, [activeCharId]: next }));
    e.target.value = '';
  };
  const removeThumbAt = async (index) => {
    const current = thumbs[activeCharId] || [];
    const next = current.filter((_, i) => i !== index);
    await saveCharImages(activeCharId, next);
    setThumbs(prev => ({ ...prev, [activeCharId]: next }));
  };
  const handleThumbDrop = async (e) => {
    e.preventDefault();
    setThumbDragOver(false);
    const current = thumbs[activeCharId] || [];
    if (current.length >= 4) return;
    const file = e.dataTransfer.files[0];
    if (!file) return;
    const ext = file.name.split('.').pop().toLowerCase();
    if (!['image/jpeg', 'image/png'].includes(file.type) || !['jpg', 'jpeg', 'png'].includes(ext)) {
      alert(lang === 'ja' ? '対応フォーマットは JPG / PNG のみです' : 'Only JPG/PNG files are supported');
      return;
    }
    const dataUrl = await compressImage(file);
    if (!dataUrl) return;
    const next = [...current, dataUrl];
    await saveCharImages(activeCharId, next);
    setThumbs(prev => ({ ...prev, [activeCharId]: next }));
  };

  // ── Block transfer ──
  const transferBlock = (blockId, targetCharId) => {
    const srcBlock = blocks.find(b => b.id === blockId);
    if (!srcBlock) return;
    setCharacters(prev => prev.map(c => c.id === targetCharId ? { ...c, blocks: c.blocks.map(b => b.id === blockId ? { ...b, text: srcBlock.text } : b) } : c));
  };

  // コピー時点の結果だけを表示する。古い表示のタイマーで次の結果を消さない。
  const showClipboardResult = result => {
    setClipboardResult(result);
    setTimeout(() => setClipboardResult(prev => prev === result ? null : prev), result.error ? 5000 : 2200);
  };

  // ── Share URL ──
  const copyShareUrl = async () => {
    try {
      // Only include non-empty enabled blocks to keep URL short
      const payload = { name: activeChar.name, emoji: activeChar.emoji, color: activeChar.color, blocks: activeChar.blocks.filter(b => b.enabled !== false && b.text?.trim()).map(b => ({ id: b.id, text: b.text })) };
      const bytes = new TextEncoder().encode(JSON.stringify(payload));
      const encoded = btoa(Array.from(bytes, b => String.fromCharCode(b)).join(''));
      if (encoded.length > 30000) {
        showClipboardResult({ error: 'length' });
        return;
      }
      const url = `${window.location.origin}${window.location.pathname}?share=${encodeURIComponent(encoded)}`;
      await navigator.clipboard.writeText(url);
      showClipboardResult({ shared: true, charId: activeCharId });
    } catch {
      showClipboardResult({ error: 'copy' });
    }
  };

  // ── 素体モード（シーン系ブロック一括mute）──
  // キャラ情報のみのプロンプトを出すためのトグル。タグは温存し出力だけOFF
  const SCENE_BLOCK_IDS = ['artstyle', 'effect', 'composition', 'background', 'lighting'];
  const sceneMuted = blocks.length > 0 && blocks.filter(b => SCENE_BLOCK_IDS.includes(b.id)).every(b => b.enabled === false);
  const toggleSotaiMode = () => {
    const mute = !sceneMuted;
    setCharacters(prev => prev.map(c => c.id !== activeCharId ? c : {
      ...c,
      blocks: c.blocks.map(b => SCENE_BLOCK_IDS.includes(b.id) ? { ...b, enabled: !mute } : b),
    }));
  };

  // ── Templates ──
  // キャラの現在状態（全ブロックの text / enabled）をベースとして記録する
  const snapshotTmplBase = (c) => ({
    texts:   Object.fromEntries(c.blocks.map(b => [b.id, b.text])),
    enabled: Object.fromEntries(c.blocks.map(b => [b.id, b.enabled !== false])),
    savedAt: Date.now(),
  });

  const applyTemplate = (tmpl, clearMode = false) => {
    const muteIds = new Set(tmpl.mute || []);
    // Save undo snapshot of blocks that will be overwritten / muted
    const snapshot = {};
    const enabledSnapshot = {};
    for (const b of activeChar.blocks) {
      if (tmpl.apply[b.id] !== undefined) snapshot[b.id] = b.text;
      // removeCats で削るブロックも「元に戻す」の対象に入れる（消しっぱなしにしない）
      if (tmpl.removeCats?.[b.id] && snapshot[b.id] === undefined) snapshot[b.id] = b.text;
      if (muteIds.has(b.id)) enabledSnapshot[b.id] = b.enabled !== false;
    }
    // negHint がある場合、undo 対象に negative ブロックも含める
    if (tmpl.negHintEn) {
      const negB = activeChar.blocks.find(b => b.id === 'negative');
      if (negB) snapshot['negative'] = negB.text;
    }
    if (templateUndoTimerRef.current) clearTimeout(templateUndoTimerRef.current);
    setTemplateUndoBuf({ charId: activeCharId, blockTexts: snapshot, blockEnabled: enabledSnapshot, mutedCount: muteIds.size, negHintJa: tmpl.negHintJa, negHintEn: tmpl.negHintEn });
    templateUndoTimerRef.current = setTimeout(() => setTemplateUndoBuf(null), 12000);

    setCharacters(prev => prev.map(c => {
      if (c.id !== activeCharId) return c;
      // 初回テンプレ適用時にベース（派生前の姿）を永続記録。以降は明示更新まで維持
      const tmplBase = c.tmplBase ?? snapshotTmplBase(c);
      return {
        ...c,
        tmplBase,
        blocks: c.blocks.map(b => {
          let nb = b;
          // removeCats: そのテンプレと両立しないカテゴリのタグを**先に落とす**。
          //   ブロックごと上書きすると同居している他の指定（髪色・目色など）まで
          //   消えてしまうので、カテゴリ単位で狙って外す。merge より前に実行する
          //   ＝このテンプレが足したタグは消さない。
          //   タグ名ではなくカテゴリで指定する＝タグが増えても追従する。
          const rmCats = tmpl.removeCats?.[b.id];
          if (rmCats?.length && nb.text) {
            const doomed = new Set();
            for (const cat of (nb.cats || [])) {
              if (!rmCats.includes(cat.n)) continue;
              for (const t of (cat.t || [])) doomed.add(t.en.toLowerCase());
            }
            if (doomed.size) {
              let text = nb.text;
              for (const seg of splitTags(text)) {
                const tag = bareTag(seg);
                if (tag && doomed.has(tag.toLowerCase())) text = removeTag(text, tag);
              }
              if (text !== nb.text) nb = { ...nb, text };
            }
          }
          // テンプレート指定ブロックを適用
          const v = tmpl.apply[b.id];
          if (v !== undefined) {
            if (typeof v === 'object' && v.mode === 'merge') {
              let text = clearMode ? '' : (nb.text || '');
              for (const seg of splitTags(v.tags || '')) {
                const tag = bareTag(seg);
                if (tag && !hasTag(text, tag)) text = appendTag(text, tag, nb.strength);
              }
              nb = { ...nb, text };
            } else {
              nb = { ...nb, text: v };
            }
          } else if (b.id === 'negative' && tmpl.negHintEn) {
            // negHint をネガティブブロックに追記（重複スキップ）
            let text = b.text || '';
            for (const seg of splitTags(tmpl.negHintEn)) {
              const tag = bareTag(seg);
              if (tag && !hasTag(text, tag)) text = appendTag(text, tag, '1.0');
            }
            if (text !== b.text) nb = { ...b, text };
          }
          // mute: このテンプレでノイズになるブロックを、タグ温存のまま出力OFF
          if (muteIds.has(nb.id) && nb.enabled !== false) nb = { ...nb, enabled: false };
          return nb;
        }),
      };
    }));
    setTemplateOpen(false);
  };

  const undoTemplate = () => {
    if (!templateUndoBuf) return;
    setCharacters(prev => prev.map(c => {
      if (c.id !== activeCharId) return c;
      return { ...c, blocks: applyBlockSnapshot(c.blocks, templateUndoBuf.blockTexts, templateUndoBuf.blockEnabled) };
    }));
    clearTimeout(templateUndoTimerRef.current);
    setTemplateUndoBuf(null);
  };

  // ベース（テンプレ派生前の姿）へ全ブロックを復帰。ベース自体は保持する
  const restoreTemplateBase = () => {
    setCharacters(prev => prev.map(c => {
      if (c.id !== activeCharId || !c.tmplBase) return c;
      return { ...c, blocks: applyBlockSnapshot(c.blocks, c.tmplBase.texts, c.tmplBase.enabled) };
    }));
    if (templateUndoBuf) {
      clearTimeout(templateUndoTimerRef.current);
      setTemplateUndoBuf(null);
    }
  };

  // 現在の状態を新しいベースとして記録し直す
  const saveTemplateBase = () => {
    setCharacters(prev => prev.map(c => c.id !== activeCharId ? c : { ...c, tmplBase: snapshotTmplBase(c) }));
  };

  // 1ブロックだけベースへ復帰（text＋enabled）
  const restoreBlockFromBase = (blockId) => {
    setCharacters(prev => prev.map(c => {
      if (c.id !== activeCharId || !c.tmplBase) return c;
      return { ...c, blocks: c.blocks.map(b => b.id === blockId
        ? { ...b,
            ...(c.tmplBase.texts[blockId]   !== undefined ? { text: c.tmplBase.texts[blockId] } : {}),
            ...(c.tmplBase.enabled[blockId] !== undefined ? { enabled: c.tmplBase.enabled[blockId] } : {}) }
        : b) };
    }));
  };

  // ブロックがベースから乖離しているか（⟲チップの表示判定）
  const blockDiffersFromBase = (b) => {
    const base = activeChar?.tmplBase;
    if (!base) return false;
    const t  = base.texts[b.id];
    const en = base.enabled[b.id];
    return (t !== undefined && t !== b.text) || (en !== undefined && en !== (b.enabled !== false));
  };

  const undoSingleBlock = (blockId) => {
    if (!templateUndoBuf || templateUndoBuf.blockTexts[blockId] === undefined) return;
    const restoredText = templateUndoBuf.blockTexts[blockId];
    setCharacters(prev => prev.map(c => {
      if (c.id !== activeCharId) return c;
      return { ...c, blocks: c.blocks.map(b => b.id === blockId ? { ...b, text: restoredText } : b) };
    }));
    setTemplateUndoBuf(prev => {
      if (!prev) return null;
      const newBlockTexts = { ...prev.blockTexts };
      delete newBlockTexts[blockId];
      if (Object.keys(newBlockTexts).length === 0) {
        clearTimeout(templateUndoTimerRef.current);
        return null;
      }
      return { ...prev, blockTexts: newBlockTexts };
    });
  };

  // ── Output computation ──
  const posText = blocks.filter(b => b.enabled !== false && b.id !== 'negative' && b.text?.trim()).map(b => b.text.trim()).join(', ');
  const negBlock = blocks.find(b => b.id === 'negative');
  const negText = negBlock?.enabled !== false ? negBlock?.text?.trim() || '' : '';

  const tool = TOOLS.find(t => t.id === activeTool) || TOOLS[0];
  const suffix = toolSuffixes[activeTool] || '';
  let finalPosText = posText;
  if (tool.stripWeights) finalPosText = stripWeights(finalPosText);
  if (activeTool === 'nai') finalPosText = toNaiWeights(finalPosText);
  const loraStr = (activeTool === 'sd' || activeTool === 'nai') ? loraString(activeChar?.loras, activeTool) : '';
  if (loraStr) finalPosText = finalPosText + (finalPosText ? ', ' : '') + loraStr;
  if (suffix) finalPosText = finalPosText + (finalPosText ? (tool.sep || ', ') : '') + suffix;

  const naturalText = naturalLang === 'ja' ? toNaturalJa(blocks) : toNaturalEn(blocks);
  // Reset AI result when source text or language changes
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { setAiResult(''); setAiError(''); }, [naturalText, naturalLang]);
  // Auto-call AI when switching TO natural tab (not on every tag change)
  const prevOutputTabRef = useRef('positive');
  useEffect(() => {
    if (outputTab === 'natural' && prevOutputTabRef.current !== 'natural' && apiConfig.apiKey && naturalText) {
      handleAiPolish();
    }
    prevOutputTabRef.current = outputTab;
  }, [outputTab]); // eslint-disable-line react-hooks/exhaustive-deps
  const displayNaturalText = aiResult || naturalText;
  const currentText = outputTab === 'positive' ? finalPosText : outputTab === 'natural' ? displayNaturalText : negText;
  // コピー直前の手直しは、そのキャラ・形式・出力内容だけに使う。
  const outputEditMode = copyDraft?.charId === activeCharId && copyDraft?.tool === activeTool &&
    copyDraft?.tab === outputTab && copyDraft?.source === currentText;
  const textToCopy = outputEditMode ? copyDraft.text : currentText;
  const copied = clipboardResult?.charId === activeCharId && clipboardResult?.tab === outputTab &&
    clipboardResult.tool === activeTool && clipboardResult.text === textToCopy;
  const toggleOutputEdit = () => {
    setCopyDraft(outputEditMode ? null : { charId: activeCharId, tool: activeTool, tab: outputTab, source: currentText, text: currentText });
    setOutputExpanded(true);
  };
  const goodColor = theme === 'dark' ? '#4fffb0' : '#059655';
  const warnColor = theme === 'dark' ? '#fbbf24' : '#b45309';
  const dangerColor = theme === 'dark' ? '#f87171' : '#dc2626';
  const charColor = (raw) => {
    if (theme !== 'light' || !raw) return raw;
    const idx = CHAR_COLORS.indexOf(raw);
    return idx >= 0 ? CHAR_COLORS_LIGHT[idx] : raw;
  };
  const blockTextColor = (b) => theme === 'light' ? (b.colorLight ?? b.color) : b.color;
  const tokenColor = textToCopy.length > LIMIT_LEN ? dangerColor : textToCopy.length > WARN_LEN ? warnColor : goodColor;
  const conflicts = detectConflicts(posText);
  const conflictTagMap = getConflictTagMap(conflicts);

  // ── History ──
  const makeHistoryEntry = (isSnapshot = false) => {
    if (!posText) return null;
    // Strip cats from blocks — they're in BLOCKS_DEF and can be reconstructed on restore.
    // This prevents history from ballooning to megabytes and breaking cloud sync.
    const slimBlocks = activeChar.blocks.map(b =>
      b.isCustomBlock
        ? { id: b.id, name: b.name, nameEn: b.nameEn, icon: b.icon, color: b.color, text: b.text, enabled: b.enabled, strength: b.strength, locked: b.locked, isCustomBlock: true }
        : { id: b.id, text: b.text, enabled: b.enabled, strength: b.strength, locked: b.locked }
    );
    return { id: uid(), ts: Date.now(), isSnapshot, charId: activeChar.id, charName: activeChar.name, charColor: activeChar.color, charEmoji: activeChar.emoji, blocks: slimBlocks, posText, negText };
  };
  const pushHistory = (entry) => { if (!entry) return; setHistory(prev => [entry, ...prev.filter(e => e.posText !== posText)].slice(0, 20)); };

  const {
    colorPickerOpen, setColorPickerOpen,
    colorPickerAllowedTargets, colorPickerDefaultTarget, colorPickerBlockText,
    colorToast,
    applyColorTag, applyFeatureTag, applyMaterialTag, applyMakerTagPairs, openColorPicker,
  } = useColorPicker({ activeCharId, blocks, setCharacters, pushHistory, makeHistoryEntry, lang });

  const addToPromptLog = (entry) =>
    setCharacters(prev => prev.map(c => c.id === activeCharId ? { ...c, promptLog: [entry, ...(c.promptLog || [])].slice(0, 100) } : c));

  const handleCopy = async () => {
    if (!textToCopy) return;
    try {
      await navigator.clipboard.writeText(textToCopy);
    } catch {
      showClipboardResult({ error: 'copy' });
      return;
    }
    showClipboardResult({ charId: activeCharId, tab: outputTab, tool: activeTool, text: textToCopy });
    pushHistory(makeHistoryEntry(false));
    if (outputTab === 'positive' && textToCopy && localStorage.getItem('loom_autolog_copy') !== 'false') {
      const log = activeChar.promptLog || [];
      const lastEntry = log[0];
      if (lastEntry && lastEntry.posText === textToCopy) {
        // Same content: update timestamp only, don't create duplicate entry
        setCharacters(prev => prev.map(c => c.id !== activeCharId ? c : {
          ...c, promptLog: [{ ...lastEntry, ts: Date.now() }, ...log.slice(1)],
        }));
        setAutoLogToast('saved');
        setTimeout(() => setAutoLogToast(false), 2200);
      } else if (log.length >= 100) {
        setAutoLogToast('full');
        setTimeout(() => setAutoLogToast(false), 2800);
      } else {
        const autoTitle = textToCopy.split(',')[0]?.trim().slice(0, 30) || '';
        const slimBlocks = activeChar.blocks.map(b => { const { cats: _cats, lastRandomPicks: _lrp, ...r } = b; return r; });
        addToPromptLog({ id: uid(), ts: Date.now(), title: autoTitle, tool: activeTool, labels: [], posText: textToCopy, negText, memo: '', blocks: slimBlocks });
        setAutoLogToast('saved');
        setTimeout(() => setAutoLogToast(false), 2200);
      }
    }
  };

  // ── Keyboard shortcuts ──
  useEffect(() => {
    const onKey = (e) => {
      if (e.isComposing || e.defaultPrevented || e.target.closest?.('dialog[open]')) return;
      const inInput = ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName) || e.target.isContentEditable;

      // Ctrl/Cmd + K → command palette
      if ((e.ctrlKey || e.metaKey) && e.key === 'k') {
        e.preventDefault();
        setPaletteOpen(p => !p);
        return;
      }

      // Ctrl/Cmd + Enter → copy
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        e.preventDefault();
        handleCopy();
        return;
      }

      // Ctrl/Cmd + F → global tag search
      if ((e.ctrlKey || e.metaKey) && e.key === 'f') {
        e.preventDefault();
        setGlobalSearchOpen(p => !p);
        return;
      }

      // Escape → close top modal (or exit focus mode)
      if (e.key === 'Escape') {
        if (jumpOpen)         { setJumpOpen(false);         return; }
        if (naturalToTagsOpen){ setNaturalToTagsOpen(false); return; }
        if (thumbPreview)     { setThumbPreview(null);      return; }
        if (paletteOpen)      { setPaletteOpen(false);      return; }
        if (blockStatusOpen)  { setBlockStatusOpen(false);  return; }
        if (globalSearchOpen) { setGlobalSearchOpen(false); return; }
        if (charListOpen)     { setCharListOpen(false);     return; }
        if (libraryOpen)      { setLibraryOpen(false);      return; }
        if (supportOpen)      { setSupportOpen(false);      return; }
        if (settingsOpen)     { setSettingsOpen(false);     return; }
        if (historyOpen)      { setHistoryOpen(false);      return; }
        if (templateOpen)     { setTemplateOpen(false);     return; }
        if (colorPickerOpen)   { setColorPickerOpen(false);   return; }
        if (featureMakerOpen)    { setFeatureMakerOpen(false);    return; }
        if (materialMakerOpen)   { setMaterialMakerOpen(false);   return; }
        if (cutoutMakerOpen)     { setCutoutMakerOpen(false);     return; }
        if (asymMakerOpen)       { setAsymMakerOpen(false);       return; }
        if (sceneOpen)        { setSceneOpen(false);        return; }
        if (analyzeOpen)      { setAnalyzeOpen(false); setAnalyzeText(''); return; }
        if (quickOpen)        { setQuickOpen(false);        return; }
        if (dataMenuOpen)     { setDataMenuOpen(false);     return; }
        if (focusBlockId)     { setFocusBlockId(null);      return; }
        return;
      }

      // ? → open settings (not in input)
      if (!inInput && e.key === '?') {
        setSettingsOpen(s => !s);
        return;
      }

      // Single-key shortcuts — skip when typing
      if (inInput || e.ctrlKey || e.metaKey || e.altKey) return;

      // H → history, T → template, G → global search, A → analyze
      if (e.key === 'h' || e.key === 'H') { setHistoryOpen(p => !p);      return; }
      if (e.key === 't' || e.key === 'T') { setTemplateOpen(p => !p);     return; }
      if (e.key === 'g' || e.key === 'G') { setGlobalSearchOpen(p => !p); return; }
      if (e.key === 'a' || e.key === 'A') {
        setAnalyzeOpen(p => { if (p) setAnalyzeText(''); return !p; });
        return;
      }

      // [ ] → fold / expand all
      if (e.key === '[') {
        setCharacters(prev => prev.map(c => c.id === activeCharId
          ? { ...c, blocks: c.blocks.map(b => ({ ...b, collapsed: true })) } : c));
        return;
      }
      if (e.key === ']') {
        setCharacters(prev => prev.map(c => c.id === activeCharId
          ? { ...c, blocks: c.blocks.map(b => ({ ...b, collapsed: false })) } : c));
        return;
      }

      // P / N → switch output tab
      if (e.key === 'p' || e.key === 'P') { setOutputTab('positive'); return; }
      if (e.key === 'n' || e.key === 'N') { setOutputTab('negative'); return; }

      // Number keys → switch output format
      const num = parseInt(e.key, 10);
      if (num >= 1 && num <= TOOLS.length) {
        setActiveTool(TOOLS[num - 1].id);
        setEditingSuffix(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paletteOpen, globalSearchOpen, libraryOpen, analyzeOpen, historyOpen, templateOpen, colorPickerOpen, featureMakerOpen, materialMakerOpen, cutoutMakerOpen, sceneOpen, settingsOpen, blockStatusOpen, focusBlockId,
      activeCharId, currentText, textToCopy, outputTab, activeTool, posText, negText, activeChar, charListOpen, supportOpen,
      asymMakerOpen, dataMenuOpen, quickOpen, jumpOpen, naturalToTagsOpen, thumbPreview]);

  // DALL-E selected → auto-switch to natural language tab; leaving DALL-E → back to positive
  const prevToolRef = useRef(activeTool);
  useEffect(() => {
    const prev = prevToolRef.current;
    prevToolRef.current = activeTool;
    if (activeTool === 'dalle') {
      setOutputTab('natural'); // eslint-disable-line react-hooks/set-state-in-effect
    } else if (prev === 'dalle') {
      setOutputTab('positive');
    }
  }, [activeTool]);

  const startOutputDrag = useOutputDrag(outputHeight, setOutputHeight);

  useEffect(() => {
    const el = charBarRef.current;
    if (!el) return;
    const onWheel = e => {
      if (e.deltaY === 0 || el.scrollWidth <= el.clientWidth) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, []);

  // キャラ切り替え時にブロックリストを先頭に戻す
  useEffect(() => {
    if (!loaded) return;
    window.scrollTo(0, 0);
    const bar = charBarRef.current;
    const selected = bar?.querySelector('[aria-current="true"]');
    if (bar && selected) {
      const item = selected.getBoundingClientRect();
      const area = bar.getBoundingClientRect();
      if (item.right > area.right || item.left < area.left) {
        bar.scrollLeft += item.left - area.left - (area.width - item.width) / 2;
      }
    }
  }, [activeCharId, loaded]);

  // キャラ切り替え時に charBar 内の対応タブをスクロールして見せる
  const scrollCharBarToActive = (id) => {
    setTimeout(() => {
      charBarRef.current?.querySelector(`[data-charid="${id}"]`)?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }, 50);
  };

  const handleSnapshot = () => {
    const e = makeHistoryEntry(true);
    if (!e) return;
    pushHistory(e);
    setSnapped(true); setTimeout(() => setSnapped(false), 1800);
  };

  const handleResetAll = () => {
    if (!window.confirm(
      lang === 'ja'
        ? 'すべてのブロックのプロンプトをリセットしますか？\n（テキストが全削除されます）'
        : 'Reset all block prompts?\n(All text will be cleared)'
    )) return;
    setCharacters(prev => prev.map(c =>
      c.id === activeCharId ? { ...c, blocks: c.blocks.map(b => ({ ...b, text: '' })) } : c
    ));
    setCopyDraft(null);
    setAiResult('');
  };

  const restoreFromHistory = (entry) => {
    // Rebuild full block objects (with cats) from slim history snapshot
    setCharacters(prev => prev.map(c => c.id === activeCharId ? { ...c, blocks: mergeCharacterBlocks(entry.blocks) } : c));
    setHistoryOpen(false);
    setCopyDraft(null);
    setMainTab('editor');
  };

  // ── Export/Import (1 character) ──
  // Both exports use .loom. Check file contents before scheduling any state updates.
  const isPresetFile = d => Array.isArray(d?.costumePresets) || Array.isArray(d?.shotPresets);
  const readPresetList = items => (items ?? []).map(item => {
    // Legacy presets may contain just the prompt text.
    const p = typeof item === 'string' ? { text: item } : item;
    if (typeof p?.text !== 'string' || [p.name, p.memo, p.negAdd].some(v => v != null && typeof v !== 'string')
      || (p.bundle != null && (typeof p.bundle !== 'object' || Array.isArray(p.bundle)
        || Object.values(p.bundle).some(v => typeof v !== 'string')))) throw new Error('invalid preset');
    return { ...p, id: p.id ?? uid(), name: p.name || p.text };
  });
  const handleExport = () => downloadJSON(
    { version: 'loom-v4', character: slimCharForSave(activeChar) },
    `loom-${activeChar.name}-${Date.now()}.loom`
  );
  const handleImport = (e) => {
    const file = e.target.files[0];
    if (!file) return;
    if (file.size > 5_000_000) { alert(lang === 'ja' ? 'ファイルが大きすぎます（最大5MB）' : 'File too large (max 5 MB)'); e.target.value = ''; return; }
    const r = new FileReader();
    r.onerror = () => alert(lang === 'ja' ? '読み込みに失敗しました' : 'Failed to import file');
    r.onload = (ev) => {
      try {
        const d = JSON.parse(ev.target.result);
        // Support new single-char format and old multi-char format
        const src = d.character ?? d.characters?.[0];
        if (!src && isPresetFile(d)) {
          alert(lang === 'ja' ? '衣装・構図のファイルです。「プリセットを追加読み込み」を選んでください。'
            : 'This file contains presets. Choose “Add presets from file”.');
          return;
        }
        if (!src || typeof src !== 'object' || Array.isArray(src) ||
          [src.name, src.color, src.emoji].some(v => v != null && typeof v !== 'string')) throw new Error('invalid character');
        const imported = {
          ...src, id: uid(), blocks: mergeCharacterBlocks(src.blocks),
          costumePresets: readPresetList(src.costumePresets),
          shotPresets: readPresetList(src.shotPresets),
        };
        setCharacters(prev => [...prev, imported]);
        setActiveCharId(imported.id);
        setOrderUpdatedAt(Date.now());
        setImportToast({ name: imported.name });
        setTimeout(() => setImportToast(null), 3500);
      } catch { alert(lang === 'ja' ? '読み込みに失敗しました' : 'Failed to import file'); }
    };
    r.readAsText(file);
    e.target.value = '';
  };

  // ── Preset export / import (costume & shot presets only) ──
  const handlePresetExport = () => {
    const { costumePresets = [], shotPresets = [] } = activeChar;
    downloadJSON({ version: 'loom-presets-v1', costumePresets, shotPresets }, `loom-presets-${Date.now()}.loom`);
  };
  const handlePresetImport = (e) => {
    const file = e.target.files[0]; if (!file) return;
    if (file.size > 1_000_000) { alert(lang === 'ja' ? 'ファイルが大きすぎます（最大1MB）' : 'File too large (max 1 MB)'); e.target.value = ''; return; }
    const r = new FileReader();
    r.onerror = () => alert(lang === 'ja' ? 'プリセットの読み込みに失敗しました' : 'Failed to import presets');
    r.onload = (ev) => {
      try {
        const d = JSON.parse(ev.target.result);
        if (d.character || d.characters?.[0]) {
          alert(lang === 'ja' ? 'キャラのファイルです。「バックアップから復元」を選んでください。'
            : 'This is a character file. Choose “Restore from backup”.');
          return;
        }
        if (!isPresetFile(d)) throw new Error('no presets');
        const costumes = readPresetList(d.costumePresets);
        const shots = readPresetList(d.shotPresets);
        if (!costumes.length && !shots.length) {
          alert(lang === 'ja' ? 'プリセットが空です。衣装か構図を保存してから書き出してください。'
            : 'This file is empty. Save a costume or shot preset before exporting.');
          return;
        }
        const merge = (existing, incoming) => {
          const ids = new Set((existing || []).map(p => p.name + p.text));
          return [...(existing || []), ...(incoming || []).filter(p => !ids.has(p.name + p.text)).map(p => ({ ...p, id: uid() }))];
        };
        setCharacters(prev => prev.map(c => c.id === activeCharId ? {
          ...c,
          costumePresets: merge(c.costumePresets, costumes),
          shotPresets:    merge(c.shotPresets,    shots),
        } : c));
      } catch { alert(lang === 'ja' ? 'プリセットの読み込みに失敗しました' : 'Failed to import presets'); }
    };
    r.readAsText(file); e.target.value = '';
  };

  // ── Global tag toggle (for GlobalTagSearch) ──
  const handleGlobalTagToggle = (blockId, tagEn) => {
    const block = blocks.find(b => b.id === blockId);
    if (!block || block.locked) return;
    handleBlockUpdate(blockId, { text: toggleTag(block.text, tagEn, block.strength || '1.0'), enabled: true });
  };

  const compareChar = compareCharId ? characters.find(c => c.id === compareCharId) : null;
  const tagCount = textToCopy ? countTags(textToCopy) : 0;

  // ── Block visibility ──
  const SIMPLE_BLOCK_IDS = ['quality', 'artstyle', 'attribute', 'face', 'body', 'outfit', 'outfit_detail', 'background', 'negative'];
  const hiddenBlockIds = new Set(activeChar.hiddenBlocks || []);
  const toggleHideBlock = (blockId) => {
    const hidden = activeChar.hiddenBlocks || [];
    updateChar(activeCharId, {
      hiddenBlocks: hidden.includes(blockId) ? hidden.filter(id => id !== blockId) : [...hidden, blockId],
    });
  };
  const visibleBlocks = simpleMode
    ? blocks.filter(b => (SIMPLE_BLOCK_IDS.includes(b.id) || b.isCustomBlock) && !hiddenBlockIds.has(b.id))
           .map(b => ({ ...b, collapsed: false }))
    : blocks.filter(b => !hiddenBlockIds.has(b.id));

  // 検索・コマンド・スマホの一覧から、同じ手順で編集位置に戻る。
  const jumpToBlock = block => {
    setGlobalSearchOpen(false);
    setJumpOpen(false);
    setMainTab('editor');
    setFocusBlockId(null);
    if (hiddenBlockIds.has(block.id)) toggleHideBlock(block.id);
    if (simpleMode && !SIMPLE_BLOCK_IDS.includes(block.id) && !block.isCustomBlock) setViewMode('normal');
    if (block.collapsed) updateBlock(block.id, { collapsed: false });
    requestAnimationFrame(() => {
      const target = document.getElementById(`block-${block.id}`);
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'start' });
    });
  };

  // ── Balance meter ──
  const balanceBlocks = blocks.filter(b => b.enabled !== false && b.id !== 'negative' && b.text?.trim());
  const totalTags = balanceBlocks.reduce((s, b) => s + countTags(b.text), 0);

  // ── Variation expansion ──
  const { variations, variationsOpen, setVariationsOpen, varCopied, generateVariations, copyVariation } = useVariations(blocks, tool, randomMode);
  const [varNatSet, setVarNatSet] = useState(new Set());
  const toggleVarNat = (i) => setVarNatSet(prev => { const n = new Set(prev); n.has(i) ? n.delete(i) : n.add(i); return n; });

  // ── Variation ⇄ main swap system ──
  const [varSource, setVarSource] = useState('original');  // 'original' | 'var0' | 'var1' | 'var2'
  const [varBuffers, setVarBuffers] = useState({});         // { source: { blockId: text } }

  const captureBlockTexts = () => blocks.reduce((acc, b) => ({ ...acc, [b.id]: b.text }), {});

  const startVariations = () => {
    if (!posText) return;
    setVarBuffers({ original: captureBlockTexts() });
    setVarSource('original');
    generateVariations();
    setVarNatSet(new Set());
  };

  const applyVariation = (varIdx) => {
    const sourceKey = `var${varIdx}`;
    const buf = varBuffers[sourceKey];
    const targetVarBlocks = variations[varIdx]?.blocks ?? [];
    setVarBuffers(prev => ({ ...prev, [varSource]: captureBlockTexts() }));
    setCharacters(prev => prev.map(c => {
      if (c.id !== activeCharId) return c;
      return { ...c, blocks: c.blocks.map(b => {
        const text = buf?.[b.id] ?? (targetVarBlocks.find(vb => vb.id === b.id)?.text ?? b.text);
        return { ...b, text };
      })};
    }));
    setVarSource(sourceKey);
  };

  const restoreOriginal = () => {
    if (varSource === 'original') return;
    const buf = varBuffers.original;
    if (!buf) return;
    setVarBuffers(prev => ({ ...prev, [varSource]: captureBlockTexts() }));
    setCharacters(prev => prev.map(c => {
      if (c.id !== activeCharId) return c;
      return { ...c, blocks: c.blocks.map(b => ({ ...b, text: buf[b.id] ?? b.text })) };
    }));
    setVarSource('original');
  };

  // 出力欄を畳んでも全形式を選べるよう、端末の選択リストを使う。
  const toolPicker = (
    <label className="relative flex items-center min-w-0 rounded-md bg-tint-accent border border-accent/40 text-accent text-xs font-bold px-2 py-1.5 gap-1 focus-within:ring-2 focus-within:ring-accent"
      title={lang === 'ja' ? tool.note : tool.noteEn}>
      <span className="truncate">{tool.icon} {lang === 'ja' ? tool.name : tool.nameEn}</span>
      {!isMobile && tool.stripWeights && <span className="text-warn whitespace-nowrap">w-off</span>}
      <span aria-hidden="true">▾</span>
      <select value={activeTool} aria-label={lang === 'ja' ? '出力形式' : 'Output format'}
        className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
        onChange={e => { setActiveTool(e.target.value); setEditingSuffix(false); }}>
        {TOOLS.map(t => (
          <option key={t.id} value={t.id}>
            {t.icon} {lang === 'ja' ? t.name : t.nameEn} — {lang === 'ja' ? t.note : t.noteEn}
          </option>
        ))}
      </select>
    </label>
  );

  // ── Command Palette commands ──
  const paletteCommands = [
    // Actions
    { id: 'copy', group: lang === 'ja' ? 'アクション' : 'Actions', icon: '📋', label: 'Copy prompt', labelJa: 'プロンプトをコピー', shortcut: 'Ctrl+Enter', action: handleCopy },
    { id: 'snapshot', group: lang === 'ja' ? 'アクション' : 'Actions', icon: '📸', label: 'Snapshot', labelJa: 'スナップショット保存', action: handleSnapshot },
    { id: 'fold', group: lang === 'ja' ? 'アクション' : 'Actions', icon: '⊟', label: 'Fold all blocks', labelJa: '全ブロックを折りたたむ', shortcut: '[', action: () => setCharacters(prev => prev.map(c => c.id === activeCharId ? { ...c, blocks: c.blocks.map(b => ({ ...b, collapsed: true })) } : c)) },
    { id: 'expand', group: lang === 'ja' ? 'アクション' : 'Actions', icon: '⊞', label: 'Expand all blocks', labelJa: '全ブロックを展開', shortcut: ']', action: () => setCharacters(prev => prev.map(c => c.id === activeCharId ? { ...c, blocks: c.blocks.map(b => ({ ...b, collapsed: false })) } : c)) },
    { id: 'enable-all', group: lang === 'ja' ? 'アクション' : 'Actions', icon: '✓', label: 'Enable all blocks', labelJa: '全ブロックを有効化', action: () => setCharacters(prev => prev.map(c => c.id === activeCharId ? { ...c, blocks: c.blocks.map(b => ({ ...b, enabled: true })) } : c)) },
    { id: 'disable-all', group: lang === 'ja' ? 'アクション' : 'Actions', icon: '✗', label: 'Disable all blocks', labelJa: '全ブロックを無効化', action: () => setCharacters(prev => prev.map(c => c.id === activeCharId ? { ...c, blocks: c.blocks.map(b => b.id === 'negative' ? b : { ...b, enabled: false }) } : c)) },
    { id: 'random-char', group: lang === 'ja' ? 'アクション' : 'Actions', icon: '🎲', label: 'Random character (all blocks)', labelJa: 'おまかせランダム生成（全ブロック）', action: generateRandomChar },
    { id: 'variations', group: lang === 'ja' ? 'アクション' : 'Actions', icon: '✦', label: 'Generate variations', labelJa: 'バリエーション生成', description: lang === 'ja' ? '衣装・背景を3パターン振り直す' : 'Reroll outfit & scene (3 variants)', action: () => { generateVariations(); setOutputExpanded(true); } },
    { id: 'addchar', group: lang === 'ja' ? 'アクション' : 'Actions', icon: '👤', label: 'Add character', labelJa: '新キャラクターを追加', action: addCharacter },
    { id: 'dupchar', group: lang === 'ja' ? 'アクション' : 'Actions', icon: '⊕', label: 'Duplicate current character', labelJa: 'キャラクターを複製', action: () => duplicateCharacter(activeCharId) },
    // Panels
    { id: 'global-search', group: lang === 'ja' ? 'パネル' : 'Panels', icon: '🔍', label: 'Global tag search', labelJa: 'タグ全体検索', shortcut: 'G / Ctrl+F', action: () => setGlobalSearchOpen(true) },
    { id: 'analyze', group: lang === 'ja' ? 'パネル' : 'Panels', icon: '◎', label: 'Analyze prompt', labelJa: 'プロンプト逆解析', shortcut: 'A', action: () => { setAnalyzeOpen(true); setOutputExpanded(true); } },
    { id: 'text-to-tags', group: lang === 'ja' ? 'パネル' : 'Panels', icon: '✎', label: 'Text → tags (AI)', labelJa: '文章からタグ生成（AI）', action: () => { setNaturalToTagsTab('text'); setNaturalToTagsOpen(true); } },
    { id: 'image-to-tags', group: lang === 'ja' ? 'パネル' : 'Panels', icon: '🖼️', label: 'Image → tags (AI)', labelJa: '画像からタグ生成（AI）', action: () => { setNaturalToTagsTab('image'); setNaturalToTagsOpen(true); } },
    { id: 'open-history', group: lang === 'ja' ? 'パネル' : 'Panels', icon: '🕐', label: 'Open history', labelJa: '履歴を開く', shortcut: 'H', action: () => setHistoryOpen(true) },
    { id: 'open-template', group: lang === 'ja' ? 'パネル' : 'Panels', icon: '✦', label: 'Open templates', labelJa: 'テンプレートを開く', shortcut: 'T', action: () => setTemplateOpen(true) },
    { id: 'open-color',    group: lang === 'ja' ? 'パネル' : 'Panels', icon: '🎨', label: 'Open color picker',    labelJa: 'カラーメーカーを開く',    action: () => openColorPicker() },
    { id: 'open-feature',  group: lang === 'ja' ? 'パネル' : 'Panels', icon: '🎯', label: 'Open feature maker',   labelJa: '特徴メーカーを開く',     action: () => setFeatureMakerOpen(true) },
    { id: 'open-material', group: lang === 'ja' ? 'パネル' : 'Panels', icon: '🧵', label: 'Open material maker', labelJa: 'マテリアルメーカーを開く', action: () => setMaterialMakerOpen(true) },
    { id: 'open-cutout',   group: lang === 'ja' ? 'パネル' : 'Panels', icon: '✂️', label: 'Open cutout maker',   labelJa: 'カットメーカーを開く',     action: () => setCutoutMakerOpen(true) },
    { id: 'open-asym',     group: lang === 'ja' ? 'パネル' : 'Panels', icon: '🌓', label: 'Open asymmetry maker', labelJa: '左右メーカーを開く',       action: () => setAsymMakerOpen(true) },
    ...(characters.length > 1 ? [{ id: 'open-scene', group: lang === 'ja' ? 'パネル' : 'Panels', icon: '🎬', label: 'Open Collab', labelJa: 'キャラ共演を開く', action: () => setSceneOpen(true) }] : []),
    { id: 'open-settings', group: lang === 'ja' ? 'パネル' : 'Panels', icon: '⚙️', label: 'Open settings / shortcuts', labelJa: '設定・ショートカット', shortcut: '?', action: () => setSettingsOpen(true) },
    // AI Tools
    ...TOOLS.map((t, i) => ({ id: `tool-${t.id}`, group: lang === 'ja' ? 'AIツール' : 'AI Tools', icon: t.icon, label: t.name, labelJa: t.name, shortcut: String(i + 1), action: () => { setActiveTool(t.id); setEditingSuffix(false); } })),
    // App
    { id: 'tab-pos', group: lang === 'ja' ? 'アプリ設定' : 'App', icon: '✦', label: 'Switch to Positive tab', labelJa: 'Positive タブへ切替', shortcut: 'P', action: () => setOutputTab('positive') },
    { id: 'tab-neg', group: lang === 'ja' ? 'アプリ設定' : 'App', icon: '✕', label: 'Switch to Negative tab', labelJa: 'Negative タブへ切替', shortcut: 'N', action: () => setOutputTab('negative') },
    { id: 'view-mode', group: lang === 'ja' ? 'アプリ設定' : 'App', icon: viewMode === 'simple' ? '📋' : viewMode === 'expert' ? '🔧' : '🗂️', label: `View mode: ${viewMode} → cycle`, labelJa: `表示モード切替 (現在: ${viewMode === 'simple' ? 'シンプル' : viewMode === 'expert' ? 'エキスパート' : '通常'})`, action: cycleViewMode },
    { id: 'toggle-random-mode', group: lang === 'ja' ? 'アプリ設定' : 'App', icon: randomMode === 'chardesign' ? '🧍' : '🖼️', label: `Random mode: ${modeLabel} → toggle`, labelJa: `ランダムモード切替 (現在: ${modeLabel})`, action: toggleRandomMode },
    { id: 'share-url', group: lang === 'ja' ? 'アプリ設定' : 'App', icon: '🔗', label: 'Share prompt', labelJa: 'プロンプトをシェア', action: copyShareUrl },
    { id: 'toggle-theme', group: lang === 'ja' ? 'アプリ設定' : 'App', icon: theme === 'dark' ? '☀️' : '🌙', label: 'Toggle theme', labelJa: 'テーマを切替', action: () => setTheme(t => t === 'dark' ? 'light' : 'dark') },
    { id: 'toggle-lang', group: lang === 'ja' ? 'アプリ設定' : 'App', icon: '🌐', label: 'Toggle language JA/EN', labelJa: '言語を切替 JA/EN', action: () => setLang(l => l === 'ja' ? 'en' : 'ja') },
    { id: 'export', group: lang === 'ja' ? 'アプリ設定' : 'App', icon: '💾', label: 'Backup character', labelJa: 'キャラをバックアップ', action: handleExport },
    // Characters — active character first
    ...[...characters].sort((a, b) => a.id === activeCharId ? -1 : b.id === activeCharId ? 1 : 0).map(c => {
      const isActive = c.id === activeCharId;
      const activeCount = c.blocks?.filter(b => b.enabled !== false && b.text?.trim()).length || 0;
      return { id: `char-${c.id}`, group: lang === 'ja' ? 'キャラクター' : 'Characters', icon: c.emoji, label: c.name, labelJa: c.name, description: isActive ? (lang === 'ja' ? '▶ 選択中' : '▶ Active') : `${activeCount} active blocks`, action: () => { setActiveCharId(c.id); setCharPanelOpen(true); } };
    }),
    // Blocks
    ...blocks.map(b => ({ id: `block-${b.id}`, group: lang === 'ja' ? 'ブロック' : 'Blocks', icon: b.icon, label: lang === 'ja' ? b.name : b.nameEn, labelJa: b.name, description: b.text ? b.text.slice(0, 50) : (lang === 'ja' ? '空' : 'empty'), action: () => jumpToBlock(b) })),
  ];

  // 衣装・構図のプリセット行。狭い画面と広い画面で**外側の余白だけ**違う。
  // ★前はこの21行を丸ごと2ヶ所に書いていた（2026-08-31 tools/check-dup.py が発見）＝
  //   プリセットの扱いを1つ直すと、**片方の画面幅でだけ古い動きが残る**。
  const presetRow = (marginCls) => (
    <div className={`flex gap-0 ${marginCls} min-h-7`}>
      {[
        { key: 'costumePresets', label: lang === 'ja' ? '🎀 衣装' : '🎀 Costume', blockId: 'outfit' },
        { key: 'shotPresets',    label: lang === 'ja' ? '📐 構図' : '📐 Shot',    blockId: 'composition' },
      ].map(({ key, label, blockId }, i) => (
        <div key={key} className={`flex-1 flex flex-col gap-1 min-w-0 ${i === 0 ? 'pr-2' : 'pl-2 border-l border-dim'}`}>
          <span className="text-muted text-[0.625rem] font-mono flex-shrink-0">{label}:</span>
          <div className="flex flex-wrap gap-1">
            {(activeChar[key] || []).length === 0
              ? <span className="text-muted text-[0.625rem] font-mono">{lang === 'ja' ? '（💾で保存）' : '(use 💾)'}</span>
              : (activeChar[key] || []).map(p => (
                  <PresetChip key={p.id} preset={p} color={activeChar.color} lang={lang}
                    otherChars={characters.filter(c => c.id !== activeCharId)}
                    onLoad={() => loadPreset(blockId, p)} onDelete={() => deletePreset(key, p.id)}
                    onEditMemo={() => { const v = window.prompt(lang === 'ja' ? 'プリセットメモ（構造ノート等）:' : 'Preset memo:', p.memo || ''); if (v !== null) updatePreset(key, p.id, { memo: v }); }}
                    onEditNeg={() => { const v = window.prompt(lang === 'ja' ? '適用時に追加するネガタグ（カンマ区切り）:' : 'Negative tags added on load (comma-separated):', p.negAdd || ''); if (v !== null) updatePreset(key, p.id, { negAdd: v }); }}
                    onCopyTo={(tid) => copyPresetToChar(key, p, tid)} />
                ))}
          </div>
        </div>
      ))}
    </div>
  );

  const randomControls = (
    <div className="loom-random flex items-center gap-1.5" role="group" aria-label={lang === 'ja' ? 'おまかせ生成' : 'Random generation'}>
      <button onClick={toggleRandomMode} className="border border-dim bg-surface text-fg"
        title={lang === 'ja' ? 'イラストとキャラ特化を切り替え' : 'Switch between illustration and character design'}
        aria-label={lang === 'ja' ? `生成モードを切り替え（現在は${modeLabel}）` : `Switch mode (currently ${modeLabel})`}>
        <span aria-hidden="true" className="text-sm">⇄</span> {modeLabel}
      </button>
      <button onClick={() => generateRandomChar()} className="loom-roll"
        title={lang === 'ja' ? 'ロック中の指定とカスタム欄を残して生成' : 'Randomize while keeping locked and custom blocks'}>
        <svg aria-hidden="true" viewBox="0 0 16 16" width="15" height="15" fill="currentColor">
          <rect x="1" y="1" width="14" height="14" rx="3" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="5" cy="5" r="1.25"/><circle cx="11" cy="5" r="1.25"/>
          <circle cx="8" cy="8" r="1.25"/>
          <circle cx="5" cy="11" r="1.25"/><circle cx="11" cy="11" r="1.25"/>
        </svg>
        {lang === 'ja' ? 'おまかせ' : 'Random'}
      </button>
    </div>
  );

  return (
    <div className="bg-bg text-fg min-h-screen font-sans" style={{ paddingBottom: mainTab === 'note' ? 16 : outputExpanded ? outputHeight : 96 }}>

      {/* ── HEADER ── */}
      <div className="bg-surface border-b border-line sticky top-0 z-50">
        <div className="loom-header max-w-[58.33rem] mx-auto px-3.5 py-2 flex items-center gap-1.5 flex-wrap">
        <div className="flex items-center gap-2">
          <button
            ref={gridIconRef}
            onClick={() => {
              if (isMobile) { setJumpOpen(p => !p); return; }
              if (!blockStatusOpen && gridIconRef.current) {
                const r = gridIconRef.current.getBoundingClientRect();
                const w = 380;
                setBlockStatusPos({ top: r.bottom + 6, left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), width: w });
              }
              setBlockStatusOpen(p => !p);
            }}
            aria-expanded={isMobile ? jumpOpen : blockStatusOpen}
            title={isMobile ? (lang === 'ja' ? 'ブロック一覧' : 'Blocks') : (lang === 'ja' ? 'キャラクター一覧' : 'Characters')}
            className="w-[1.875rem] h-[1.875rem] rounded-lg flex items-center justify-center flex-shrink-0 bg-[linear-gradient(135deg,#5a7fff,#b06fff)] cursor-pointer active:opacity-70 select-none"
          >
            <svg width="15" height="15" viewBox="0 0 15 15" fill="white">
              <circle cx="2.5" cy="2.5" r="1.5"/><circle cx="7.5" cy="2.5" r="1.5"/><circle cx="12.5" cy="2.5" r="1.5"/>
              <circle cx="2.5" cy="7.5" r="1.5"/><circle cx="7.5" cy="7.5" r="1.5"/><circle cx="12.5" cy="7.5" r="1.5"/>
              <circle cx="2.5" cy="12.5" r="1.5"/><circle cx="7.5" cy="12.5" r="1.5"/><circle cx="12.5" cy="12.5" r="1.5"/>
            </svg>
          </button>
          <div className="cursor-pointer select-none" onClick={() => window.location.reload()} title={lang === 'ja' ? 'ページを再読み込み' : 'Reload page'}>
            <div className="text-xl font-black tracking-[0.22em] leading-none" style={{ fontFamily: "'Century Gothic', 'AppleGothic', 'Gill Sans', sans-serif" }}>LOOM</div>
            <div className="loom-subtitle text-[0.5625rem] text-muted tracking-[0.08em]">The Prompt Weaving Studio</div>
          </div>
        </div>
        <div className="flex-1" />
        {/* ☕ Donate */}
        <button
          onClick={() => setSupportOpen(true)}
          title={lang === 'ja' ? '開発を支援する（Buy Me a Coffee）' : 'Support development'}
          className="bg-[#fbbf2412] border border-[#fbbf2440] rounded-md px-[0.5625rem] py-1 text-warn text-[0.6875rem] font-mono flex-shrink-0 cursor-pointer">☕</button>
        {/* ✦ ツール dropdown: Template / Color / Scene / +Custom(Expert) / Reset order */}
        <div ref={quickMenuRef} className="loom-tools relative flex-shrink-0">
          <button onClick={() => {
            if (!quickOpen && quickMenuRef.current) {
              const r = quickMenuRef.current.getBoundingClientRect();
              const qw = Math.min(380, window.innerWidth - 16);
              setQuickOpenPos({ top: r.bottom + 4, left: Math.max(8, Math.min(r.right - qw, window.innerWidth - qw - 8)), width: qw, maxHeight: `calc(100dvh - ${r.bottom + 20}px)`, overflowY: 'auto' });
            }
            setQuickOpen(p => !p);
          }}
            title={lang === 'ja' ? 'テンプレート・カラー・キャラ共演' : 'Template / Color / Collab'}
            className="flex items-center gap-1 rounded-md px-[0.5625rem] py-1 cursor-pointer text-[0.625rem] font-mono font-bold transition-colors duration-[120ms] whitespace-nowrap border text-accent"
            style={{ background: quickOpen ? 'rgb(var(--c-blue) / 0.19)' : 'rgb(var(--c-blue) / 0.08)', borderColor: quickOpen ? 'rgb(var(--c-blue) / 0.5)' : 'rgb(var(--c-blue) / 0.31)' }}>
            <span className="loom-tools-icon">✦</span> {lang === 'ja' ? 'ツール' : 'Tools'} <span className="text-[0.5rem] opacity-80">▾</span>
          </button>
          {quickOpen && (
            <>
              <div className="fixed inset-0 z-[199]" onClick={() => setQuickOpen(false)} />
              <div className="fixed z-[200] bg-surface border border-line rounded-[0.5625rem] shadow-xl py-1.5" style={quickOpenPos}>
                <button onClick={() => { setTemplateOpen(true); setQuickOpen(false); }}
                  className="w-full text-left px-3.5 py-2 text-xs font-mono cursor-pointer hover:bg-surfalt text-accent flex items-center gap-2.5 whitespace-nowrap">
                  ✦ {lang === 'ja' ? 'テンプレート' : 'Template'}
                </button>
                <button onClick={() => { toggleSotaiMode(); }}
                  title={lang === 'ja'
                    ? 'シーン系5ブロック（作風・効果・構図・背景・照明）を一括で一時OFF/ON。タグは保持されます — キャラ情報のみのプロンプトをワンタッチで'
                    : 'Mute/unmute the 5 scene blocks (artstyle, effect, composition, background, lighting) at once. Tags are kept — character-only prompt in one tap'}
                  className="w-full text-left px-3.5 py-2 text-xs font-mono cursor-pointer hover:bg-surfalt flex items-center gap-2.5 whitespace-nowrap"
                  style={{ color: sceneMuted ? 'rgb(76 175 80)' : 'rgb(var(--c-orange, 251 146 60))' }}>
                  🧍 {lang === 'ja'
                    ? (sceneMuted ? '素体モード中（シーン復帰）' : '素体モード（シーンOFF）')
                    : (sceneMuted ? 'Base-body ON (restore scene)' : 'Base-body mode (mute scene)')}
                  {sceneMuted && <span className="ml-auto text-[0.5625rem]">✓</span>}
                </button>
                {apiConfig.apiKey && (
                  <button onClick={() => { setNaturalToTagsTab('text'); setNaturalToTagsOpen(true); setQuickOpen(false); }}
                    className="w-full text-left px-3.5 py-2 text-xs font-mono cursor-pointer hover:bg-surfalt flex items-center gap-2.5 whitespace-nowrap"
                    style={{ color: 'rgb(var(--c-blue))' }}>
                    ✍️ {lang === 'ja' ? '自然文からタグ生成' : 'Text to Tags'}
                  </button>
                )}
                {apiConfig.apiKey && (
                  <button onClick={() => { setNaturalToTagsTab('image'); setNaturalToTagsOpen(true); setQuickOpen(false); }}
                    className="w-full text-left px-3.5 py-2 text-xs font-mono cursor-pointer hover:bg-surfalt flex items-center gap-2.5 whitespace-nowrap"
                    style={{ color: 'rgb(var(--c-purple))' }}>
                    👁️ {lang === 'ja' ? '画像からタグ生成' : 'Image to Tags'}
                  </button>
                )}
                <div className="text-dim text-[0.5625rem] font-mono px-3.5 pt-1.5 pb-0.5 tracking-[0.08em] uppercase">
                  {lang === 'ja' ? '色・外見' : 'Color & Look'}
                </div>
                <button onClick={() => { openColorPicker(); setQuickOpen(false); }}
                  className="w-full text-left px-3.5 py-2 text-xs font-mono cursor-pointer hover:bg-surfalt flex items-center gap-2.5 whitespace-nowrap"
                  style={{ color: 'rgb(var(--c-purple))' }}>
                  🎨 {lang === 'ja' ? (isMobile ? 'カラー' : 'カラーメーカー') : (isMobile ? 'Color' : 'Color Maker')}
                </button>
                <button onClick={() => { setFeatureMakerFilterBlock(null); setFeatureMakerOpen(true); setQuickOpen(false); }}
                  className="w-full text-left px-3.5 py-2 text-xs font-mono cursor-pointer hover:bg-surfalt flex items-center gap-2.5 whitespace-nowrap"
                  style={{ color: 'rgb(var(--c-purple))' }}>
                  🎯 {lang === 'ja' ? (isMobile ? '特徴' : '特徴メーカー') : (isMobile ? 'Feature' : 'Feature Maker')}
                </button>
                <div className="text-dim text-[0.5625rem] font-mono px-3.5 pt-1.5 pb-0.5 tracking-[0.08em] uppercase">
                  {lang === 'ja' ? '衣装' : 'Outfit'}
                </div>
                <button onClick={() => { setMaterialMakerOpen(true); setQuickOpen(false); }}
                  className="w-full text-left px-3.5 py-2 text-xs font-mono cursor-pointer hover:bg-surfalt flex items-center gap-2.5 whitespace-nowrap"
                  style={{ color: 'rgb(var(--c-purple))' }}>
                  🧵 {lang === 'ja' ? (isMobile ? 'マテリアル' : 'マテリアルメーカー') : (isMobile ? 'Material' : 'Material Maker')}
                </button>
                <button onClick={() => { setCutoutMakerOpen(true); setQuickOpen(false); }}
                  className="w-full text-left px-3.5 py-2 text-xs font-mono cursor-pointer hover:bg-surfalt flex items-center gap-2.5 whitespace-nowrap"
                  style={{ color: 'rgb(var(--c-purple))' }}>
                  ✂️ {lang === 'ja' ? (isMobile ? 'カット' : 'カットメーカー') : (isMobile ? 'Cutout' : 'Cutout Maker')}
                </button>
                <button onClick={() => { setAsymMakerOpen(true); setQuickOpen(false); }}
                  className="w-full text-left px-3.5 py-2 text-xs font-mono cursor-pointer hover:bg-surfalt flex items-center gap-2.5 whitespace-nowrap"
                  style={{ color: 'rgb(var(--c-purple))' }}>
                  🌓 {lang === 'ja' ? (isMobile ? '左右' : '左右メーカー') : (isMobile ? 'Asym' : 'Asymmetry Maker')}
                </button>
                {characters.length > 1 && (
                  <button onClick={() => { setSceneOpen(true); setQuickOpen(false); }}
                    className="w-full text-left px-3.5 py-2 text-xs font-mono cursor-pointer hover:bg-surfalt flex items-center gap-2.5 whitespace-nowrap"
                    style={{ color: 'rgb(var(--c-green))' }}>
                    🎬 {lang === 'ja' ? 'キャラ共演' : 'Collab'}
                  </button>
                )}
                {expertMode && (
                  <button onClick={() => { addCustomBlock(); setQuickOpen(false); }}
                    className="w-full text-left px-3.5 py-2 text-xs font-mono cursor-pointer hover:bg-surfalt text-muted flex items-center gap-2.5 whitespace-nowrap">
                    ✏️ {lang === 'ja' ? '+カスタムブロック' : '+Custom block'}
                  </button>
                )}
                <div className="border-t border-line mx-2 my-1" />
                <button onClick={() => { resetBlockOrder(); setQuickOpen(false); }}
                  className="w-full text-left px-3.5 py-2 text-xs font-mono cursor-pointer hover:bg-surfalt text-muted flex items-center gap-2.5 whitespace-nowrap">
                  ↺ {lang === 'ja' ? 'ブロック順をリセット' : 'Reset block order'}
                </button>
              </div>
            </>
          )}
        </div>
        {/* 列表示切替 (PC wide only) */}
        {isWide && (
          <button
            onClick={() => { setLayout(l => l === '1col' ? '2col' : l === '2col' ? '3col' : '1col'); setFocusBlockId(null); }}
            title={lang === 'ja' ? '列数切替 (1→2→3)' : 'Cycle columns (1→2→3)'}
            className={`rounded-[0.3125rem] px-[0.5625rem] py-1 cursor-pointer text-[0.625rem] font-mono flex-shrink-0 ${layout !== '1col' ? 'border' : 'bg-transparent border border-dim text-muted'}`}
            style={layout !== '1col' ? { background: 'rgb(var(--c-green) / 0.13)', borderColor: 'rgb(var(--c-green) / 0.38)', color: 'rgb(var(--c-green))' } : undefined}>
            {layout === '3col' ? `▦ ${lang === 'ja' ? '3列' : '3col'}` : layout === '2col' ? `▥ ${lang === 'ja' ? '2列' : '2col'}` : `▢ ${lang === 'ja' ? '1列' : '1col'}`}
          </button>
        )}
        {/* 🕐 履歴 */}
        <button onClick={() => setHistoryOpen(true)}
          title={lang === 'ja' ? 'プロンプト履歴 (H)' : 'Prompt history (H)'}
          className={`loom-history bg-transparent rounded-md px-[0.5625rem] py-1 cursor-pointer text-[0.625rem] font-mono whitespace-nowrap flex-shrink-0 border ${history.length > 0 ? 'text-accent' : 'border-dim text-muted'}`}
          style={history.length > 0 ? { borderColor: 'rgb(var(--c-blue) / 0.5)' } : undefined}>
          <span className="loom-history-icon">🕐 </span>{lang === 'ja' ? '履歴' : 'History'}{!isMobile && history.length > 0 && ` · ${history.length}`}
        </button>
        <button onClick={() => setGlobalSearchOpen(true)} title={lang === 'ja' ? 'タグ全体検索 (G / Ctrl+F)' : 'Global tag search (G / Ctrl+F)'}
          className="loom-find bg-tint-accent border border-accent/40 rounded-md px-2 py-1.5 text-accent font-bold text-xs whitespace-nowrap">
          🔍 {lang === 'ja' ? 'タグ検索' : 'Search tags'}
        </button>
        {!isMobile && <button onClick={() => setPaletteOpen(true)} title={lang === 'ja' ? 'コマンドパレット (Ctrl+K)' : 'Command Palette (Ctrl+K)'} className="bg-transparent border border-dim rounded-md px-[0.5625rem] py-1 text-muted cursor-pointer text-[0.625rem] font-mono">Ctrl+K</button>}
        {/* 💾 データ */}
        <div ref={dataMenuRef} className="loom-backup relative flex-shrink-0 flex items-center">
          <button onClick={() => {
            if (!dataMenuOpen && dataMenuRef.current) {
              const r = dataMenuRef.current.getBoundingClientRect();
              const dw = Math.min(210, window.innerWidth - 16);
              setDataMenuPos({ top: r.bottom + 4, left: Math.max(8, Math.min(r.right - dw, window.innerWidth - dw - 8)), width: dw });
            }
            setDataMenuOpen(p => !p);
          }}
            title={lang === 'ja' ? 'キャラのバックアップ・復元' : 'Backup / Restore character'}
            className={`bg-transparent border rounded-md px-[0.5625rem] py-1 text-muted cursor-pointer text-[0.625rem] font-mono whitespace-nowrap ${dataMenuOpen ? 'border-accent/50 text-accent' : 'border-dim'}`}>
            <span className="loom-backup-icon">💾 </span>{lang === 'ja' ? 'バックアップ' : 'Backup'}<span className="loom-backup-icon"> ▾</span>
          </button>
          {dataMenuOpen && (
            <>
              <div className="fixed inset-0 z-[199]" onClick={() => setDataMenuOpen(false)} />
              <div className="fixed z-[200] bg-surface border border-line rounded-[0.5625rem] shadow-xl py-1" style={dataMenuPos}>
                <div className="px-2.5 py-1 text-[0.5625rem] font-mono text-muted uppercase tracking-wider">
                  {lang === 'ja' ? `選択中: ${activeChar?.name}` : `Selected: ${activeChar?.name}`}
                </div>
                <button onClick={() => { handleExport(); setDataMenuOpen(false); }}
                  className="w-full text-left px-3 py-1.5 text-[0.6875rem] font-mono cursor-pointer hover:bg-surfalt text-muted flex items-center gap-2">
                  <span className="text-dim">↓</span>{lang === 'ja' ? 'キャラをバックアップ' : 'Backup character'}
                </button>
                <button onClick={() => { fileRef.current?.click(); setDataMenuOpen(false); }}
                  className="w-full text-left px-3 py-1.5 text-[0.6875rem] font-mono cursor-pointer hover:bg-surfalt text-muted flex items-center gap-2">
                  <span className="text-dim">↑</span>{lang === 'ja' ? 'バックアップから復元' : 'Restore from backup'}
                </button>
                <div className="border-t border-line mx-2 my-1" />
                <div className="px-2.5 py-1 text-[0.5625rem] font-mono text-muted uppercase tracking-wider">{lang === 'ja' ? 'プリセット' : 'Presets'}</div>
                <button onClick={() => { handlePresetExport(); setDataMenuOpen(false); }}
                  className="w-full text-left px-3 py-1.5 text-[0.6875rem] font-mono cursor-pointer hover:bg-surfalt text-muted flex items-center gap-2">
                  <span className="text-dim">↓</span>{lang === 'ja' ? '衣装・構図プリセット書き出し' : 'Export costume & shot presets'}
                </button>
                <button onClick={() => { presetFileRef.current?.click(); setDataMenuOpen(false); }}
                  className="w-full text-left px-3 py-1.5 text-[0.6875rem] font-mono cursor-pointer hover:bg-surfalt text-muted flex items-center gap-2">
                  <span className="text-dim">↑</span>{lang === 'ja' ? 'プリセットを追加読み込み' : 'Add presets from file'}
                </button>
              </div>
            </>
          )}
        </div>
        {/* 🔐 Auth */}
        <div className="loom-account">
          <AuthButton
          user={user}
          loading={user === undefined}
          onSignIn={handleSignIn}
          onSignOut={signOut}
          syncStatus={syncStatus}
          lang={lang}
          onForcePull={handleForcePull}
        />
        </div>
        {/* ⚙️ 設定 */}
        <button onClick={() => setSettingsOpen(true)} title={lang === 'ja' ? 'テーマ・言語・表示モード・ショートカット (?)' : 'Theme / Language / View mode / Shortcuts (?)'}
          className="loom-settings bg-transparent border border-dim rounded-md px-[0.5625rem] py-1 text-muted cursor-pointer text-[0.625rem] font-mono whitespace-nowrap">
          ⚙️{!isMobile && ` ${lang === 'ja' ? '設定' : 'Settings'}`}
        </button>
        <input ref={fileRef} type="file" accept=".json,.loom" onChange={handleImport} className="hidden" />
        <input ref={presetFileRef} type="file" accept=".json,.loom" onChange={handlePresetImport} className="hidden" />
        </div>
      </div>

      {/* ── CHARACTER BAR ── */}
      <div className="bg-surface border-b border-line">
        <div className="loom-characters max-w-[58.33rem] mx-auto px-3.5 py-1 flex items-center gap-2">
        <div ref={charBarRef} className="flex-1 min-w-0 flex items-center gap-1.5 overflow-x-auto py-1">
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleCharDragEnd}>
          <SortableContext
            items={characters.filter(c => !c.archived || c.id === activeCharId).map(c => c.id)}
            strategy={horizontalListSortingStrategy}
          >
            {characters.filter(c => !c.archived || c.id === activeCharId).map(c => (
              <CharTab
                key={c.id}
                c={c}
                isActive={activeCharId === c.id}
                isMobile={isMobile}
                lang={lang}
                canDelete={characters.length > 1}
                charColor={charColor}
                onSelect={() => { setActiveCharId(c.id); setCompareCharId(null); }}
                onDuplicate={() => duplicateCharacter(c.id)}
                onDelete={() => deleteCharacter(c.id)}
              />
            ))}
          </SortableContext>
        </DndContext>
        <button onClick={addCharacter} className="bg-transparent border border-dashed border-muted/60 rounded-[1.25rem] px-[0.6875rem] py-1 text-fg/65 cursor-pointer text-[0.6875rem] flex-shrink-0 whitespace-nowrap">+ {lang === 'ja' ? '新キャラ' : 'New'}</button>
        <button onClick={() => setLibraryOpen(true)}
          title={lang === 'ja' ? 'キャラクター格納庫' : 'Character Library'}
          className="bg-transparent border border-dim rounded-[1.25rem] px-[0.5625rem] py-1 text-muted cursor-pointer text-[0.6875rem] flex-shrink-0 whitespace-nowrap">
          📚{characters.some(c => c.archived) ? ` ${characters.filter(c => c.archived).length}` : ''}
        </button>
        <button onClick={() => setCharListOpen(true)}
          title={lang === 'ja' ? 'キャラ一覧・並べ替え' : 'Character list & reorder'}
          className="bg-transparent border border-dim rounded-[1.25rem] px-[0.5625rem] py-1 text-muted cursor-pointer text-[0.6875rem] flex-shrink-0 whitespace-nowrap">
          ≡
        </button>
        <div className="flex-1" />
        {characters.length > 1 && (
          <select value={compareCharId || ''} onChange={e => setCompareCharId(e.target.value || null)}
            style={{ border: `1px solid ${compareCharId ? warnColor + '60' : 'rgb(var(--dim))'}`, color: compareCharId ? warnColor : 'rgb(var(--muted))' }}
            className="bg-surfalt rounded-md px-[0.4375rem] py-1 text-[0.625rem] cursor-pointer font-mono outline-none flex-shrink-0">
            <option value="">{lang === 'ja' ? '🆚 比較' : '🆚 Compare'}</option>
            {characters.filter(c => c.id !== activeCharId).map(c => <option key={c.id} value={c.id}>{c.emoji} {c.name}</option>)}
          </select>
        )}
        </div>
        <div className="flex gap-1.5 items-center shrink-0">
        {isMobile && <button aria-expanded={charPanelOpen} onClick={() => setCharPanelOpen(p => !p)} className="bg-transparent border border-dim rounded-[0.3125rem] text-muted cursor-pointer text-[0.6875rem] px-[0.5625rem] py-1 flex-shrink-0 whitespace-nowrap">{charPanelOpen ? '▲' : '▼'} {lang === 'ja' ? '詳細' : 'Info'}</button>}
        {['editor', 'note'].map(tab => (
          <button key={tab} aria-pressed={mainTab === tab} onClick={() => setMainTab(tab)}
            className="rounded-md px-2.5 py-1.5 text-xs text-muted border border-line aria-pressed:bg-tint-accent aria-pressed:border-accent aria-pressed:text-accent aria-pressed:font-bold">
            {tab === 'editor' ? (lang === 'ja' ? '🧩 エディタ' : '🧩 Editor') : (lang === 'ja' ? '📖 キャラノート' : '📖 Note')}
          </button>
        ))}
        </div>
        </div>
      </div>

      {/* ── COMPARE PANEL ── */}
      {compareCharId && compareChar && <ComparePanel charA={activeChar} charB={compareChar} lang={lang} onClose={() => setCompareCharId(null)} />}

      {/* ── CHARACTER PANEL (mobile: toggle, PC: compact strip always) ── */}
      {activeChar && isMobile && charPanelOpen && (
        <div className="bg-panel border-b border-line px-3.5 py-[0.6875rem]">
          <div style={{ maxWidth: contentMax }} className="mx-auto">
            <div className="flex flex-col gap-1.5 mb-[0.5625rem]">
              <div className="flex items-center gap-1.5">
                <input aria-label={lang === 'ja' ? 'キャラ名' : 'Character name'} value={activeChar.name} onChange={e => updateChar(activeChar.id, { name: e.target.value.slice(0, 20) })}
                  maxLength={20}
                  style={{ background: 'rgb(var(--bg))', border: `1px solid ${activeChar.color}60`, color: 'rgb(var(--text))' }}
                  className="rounded-[0.4375rem] text-[0.8125rem] font-bold px-2.5 py-[0.3125rem] outline-none flex-1 min-w-0" />
                <button onClick={() => duplicateCharacter(activeChar.id)}
                  title={lang === 'ja' ? '複製' : 'Duplicate'}
                  className="flex-shrink-0 rounded-md px-[0.5625rem] py-[0.3125rem] text-[0.6875rem] cursor-pointer font-mono border border-dim text-muted bg-transparent">⊕</button>
                {characters.length > 1 && (
                  <button onClick={() => deleteCharacter(activeChar.id)}
                    title={lang === 'ja' ? '削除' : 'Delete'}
                    className="flex-shrink-0 rounded-md px-[0.5625rem] py-[0.3125rem] text-[0.6875rem] cursor-pointer font-mono border border-dim text-muted bg-transparent">✕</button>
                )}
              </div>
              <div className="flex items-center gap-1.5">
                <div className="flex gap-[0.1875rem] items-center flex-shrink-0">
                  {CHAR_COLORS.map(col => <div key={col} onClick={() => updateChar(activeChar.id, { color: col })}
                    style={{ background: col, border: `2px solid ${activeChar.color === col ? 'white' : 'rgba(0,0,0,0.18)'}` }}
                    className="w-[0.9375rem] h-[0.9375rem] rounded-full cursor-pointer box-border transition-all duration-[120ms]" />)}
                </div>
              </div>
            </div>
            <div className="mb-[0.5625rem]">
              <div className="flex flex-wrap items-center justify-between gap-1.5 mb-[0.1875rem]">
                <div className="text-muted text-[0.625rem] font-mono tracking-[0.07em]">📝 {lang === 'ja' ? 'キャラクターメモ（LoRA・設定・コツなど）' : 'Character Memo'}</div>
                {randomControls}
              </div>
              <textarea value={activeChar.memo} onChange={e => updateChar(activeChar.id, { memo: e.target.value.slice(0, 500) })}
                maxLength={500}
                placeholder={lang === 'ja' ? 'LoRA名、使用モデル、生成のコツなど自由にメモ...' : 'LoRA names, model, tips...'}
                style={{ background: 'rgb(var(--bg))', border: `1px solid ${activeChar.color}40`, color: 'rgb(var(--text))' }}
                className="w-full min-h-[2.875rem] rounded-[0.4375rem] text-xs px-2.5 py-[0.4375rem] font-mono resize-y box-border outline-none leading-[1.6]"
                onFocus={e => e.target.style.borderColor = activeChar.color + '80'}
                onBlur={e => e.target.style.borderColor = activeChar.color + '40'} />
              <div className="text-right text-[0.5625rem] font-mono mt-[0.1875rem]"
                style={{ color: (activeChar.memo?.length ?? 0) >= 480 ? 'rgb(var(--c-orange))' : 'rgb(var(--muted))' }}>
                {activeChar.memo?.length ?? 0}/500
              </div>
            </div>
            {presetRow("mb-[0.3125rem]")}
            <div className="mb-[0.5625rem]">
              <div className="flex items-center gap-2 mb-[0.3125rem]">
                <span className="text-muted text-[0.625rem] font-mono">🔗 LoRA</span>
                {(activeTool === 'sd' || activeTool === 'nai') && (activeChar.loras || []).some(l => l.name.trim()) && (
                  <span className="text-muted text-[0.625rem] font-mono">{lang === 'ja' ? '→ 出力に自動追加中' : '→ auto-appended'}</span>
                )}
                <button onClick={addLora} style={{ color: charColor(activeChar.color), borderColor: activeChar.color + '60' }} className="ml-auto border rounded-[0.3125rem] px-[0.4375rem] py-0.5 text-[0.625rem] cursor-pointer font-mono bg-transparent">+ LoRA</button>
              </div>
              {(activeChar.loras || []).length === 0
                ? <span className="text-muted text-[0.6875rem] font-mono">{lang === 'ja' ? '（SD/NAI使用時は出力に自動追加されます）' : '(auto-added to output for SD/NAI)'}</span>
                : (activeChar.loras || []).map(l => (
                  <div key={l.id} className="flex gap-[0.3125rem] items-center mb-[0.1875rem]">
                    <input value={l.name} onChange={e => updateLora(l.id, { name: e.target.value })}
                      placeholder={lang === 'ja' ? 'LoRA名' : 'LoRA name'}
                      style={{ border: `1px solid ${activeChar.color}40` }}
                      className="flex-1 min-w-0 bg-bg rounded-[0.3125rem] text-[0.6875rem] px-[0.4375rem] py-[0.1875rem] outline-none font-mono text-fg" />
                    <input value={l.weight} onChange={e => updateLora(l.id, { weight: e.target.value })}
                      type="number" step="0.05" min="0.1" max="1.5"
                      style={{ border: `1px solid ${activeChar.color}40` }}
                      className="w-[3.375rem] bg-bg rounded-[0.3125rem] text-[0.6875rem] px-[0.3125rem] py-[0.1875rem] outline-none font-mono text-fg" />
                    <button onClick={() => deleteLora(l.id)} className="text-muted text-[0.6875rem] cursor-pointer px-1">✕</button>
                  </div>
                ))
              }
            </div>
            <CharVersions activeChar={activeChar} lang={lang} onSave={saveVersion} onRestore={restoreVersion} onDelete={deleteVersion} color={activeChar.color} />
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-muted text-[0.625rem] font-mono">🖼 {lang === 'ja' ? `サムネイル (${(thumbs[activeCharId] || []).length}/4)` : `Images (${(thumbs[activeCharId] || []).length}/4)`}</span>
                <button onClick={copyShareUrl}
                  style={shared ? { borderColor: goodColor + '60', color: goodColor } : undefined}
                  className="border border-dim rounded-[0.3125rem] px-[0.4375rem] py-0.5 text-muted text-[0.625rem] cursor-pointer font-mono">
                  {shared ? `✓ ${lang === 'ja' ? 'コピー済み' : 'Copied!'}` : `🔗 ${lang === 'ja' ? 'プロンプトをシェア' : 'Share prompt'}`}
                </button>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                {(thumbs[activeCharId] || []).map((img, i) => (
                  <div key={i} className="relative flex-shrink-0">
                    <img src={img} alt={`thumb-${i}`} onClick={() => setThumbPreview(img)} className="w-[3.25rem] h-[3.25rem] rounded-md object-cover border border-line cursor-pointer hover:opacity-85 transition-opacity" />
                    <button onClick={() => removeThumbAt(i)}
                      className="absolute -top-[0.3125rem] -right-[0.3125rem] bg-surface border border-dim rounded-full w-[0.9375rem] h-[0.9375rem] text-[0.5rem] flex items-center justify-center cursor-pointer text-muted leading-none">✕</button>
                  </div>
                ))}
                {(thumbs[activeCharId] || []).length < 4 && (
                  <label style={{ borderColor: activeChar.color + '50', color: charColor(activeChar.color) }}
                    className="w-[3.25rem] h-[3.25rem] border border-dashed rounded-md flex items-center justify-center text-lg cursor-pointer flex-shrink-0">
                    +
                    <input type="file" accept=".jpg,.jpeg,.png" onChange={handleThumbUpload} className="hidden" />
                  </label>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ── CHARACTER PANEL (PC: compact strip always + collapsible detail) ── */}
      {activeChar && !isMobile && (
        <div className="bg-panel border-b border-line py-[0.4375rem]">
          <div style={{ maxWidth: contentMax }} className="mx-auto px-3.5">
            {/* Compact 1-line strip */}
            <div className="flex flex-wrap items-center gap-[0.5625rem]">
              <input aria-label={lang === 'ja' ? 'キャラ名' : 'Character name'} value={activeChar.name} onChange={e => updateChar(activeChar.id, { name: e.target.value.slice(0, 20) })}
                maxLength={20}
                style={{ background: 'rgb(var(--bg))', border: `1px solid ${activeChar.color}60`, color: 'rgb(var(--text))' }}
                className="rounded-[0.4375rem] text-[0.8125rem] font-bold px-2.5 py-1 outline-none min-w-[5.625rem] max-w-[9.375rem]" />
              <div className="flex-1" />
              {randomControls}
              <button aria-expanded={charPanelOpen} onClick={() => setCharPanelOpen(p => !p)}
                className="flex-shrink-0 border border-dim rounded-md px-2 min-h-8 text-fg cursor-pointer text-xs whitespace-nowrap">
                {charPanelOpen ? `▲ ${lang === 'ja' ? '閉じる' : 'Close'}` : `⚙ ${lang === 'ja' ? 'キャラ詳細' : 'Details'}`}
              </button>
            </div>

            {/* Detail section */}
            {charPanelOpen && (
              <div className="mt-2.5 pt-2.5 border-t border-line">
                <div className="flex flex-wrap items-center gap-3 mb-3">
              <div className="flex gap-[0.1875rem] items-center flex-shrink-0">
                {CHAR_COLORS.map(col => <div key={col} onClick={() => updateChar(activeChar.id, { color: col })}
                  style={{ background: col, border: `2px solid ${activeChar.color === col ? 'white' : 'rgba(0,0,0,0.18)'}` }}
                  className="w-3.5 h-3.5 rounded-full cursor-pointer box-border transition-all duration-[120ms]" />)}
              </div>
              <div className="w-px h-3 bg-dim flex-shrink-0" />
              <div style={{ display:'grid', gridTemplateColumns:'repeat(11, auto)', gap:'2px' }}>
                {CHAR_EMOJIS.map(em => <span key={em} onClick={() => updateChar(activeChar.id, { emoji: em })}
                  style={{ background: activeChar.emoji === em ? activeChar.color + '30' : 'transparent' }}
                  className="text-xs cursor-pointer p-[0.0625rem] leading-none rounded-[0.1875rem] text-center">{em}</span>)}
              </div>
              <input
                key={`emoji-${activeChar.id}`}
                type="text"
                defaultValue={CHAR_EMOJIS.includes(activeChar.emoji) ? '' : activeChar.emoji}
                placeholder="✏️"
                maxLength={8}
                onBlur={e => {
                  const raw = e.target.value.trim();
                  if (!raw) return;
                  const first = (typeof Intl !== 'undefined' && Intl.Segmenter)
                    ? ([...new Intl.Segmenter().segment(raw)][0]?.segment ?? '')
                    : ([...raw][0] ?? '');
                  if (first) updateChar(activeChar.id, { emoji: first });
                }}
                onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                title={lang === 'ja' ? '絵文字をカスタム入力（任意の絵文字をペーストまたは入力）' : 'Custom emoji — paste or type any emoji'}
                style={{
                  width: '1.875rem', textAlign: 'center', fontSize: '0.75rem',
                  background: 'rgb(var(--bg))',
                  border: `1px solid ${CHAR_EMOJIS.includes(activeChar.emoji) ? 'rgb(var(--dim))' : activeChar.color + '80'}`,
                  color: 'rgb(var(--text))',
                }}
                className="flex-shrink-0 rounded-[0.25rem] outline-none py-[0.0625rem] font-mono"
              />
                </div>
                {/* Memo */}
                <div className="mb-[0.5625rem]">
                  <div className="text-muted text-[0.625rem] font-mono tracking-[0.07em] mb-[0.1875rem]">📝 {lang === 'ja' ? 'キャラクターメモ（LoRA・設定・コツなど）' : 'Character Memo'}</div>
                  <textarea value={activeChar.memo} onChange={e => updateChar(activeChar.id, { memo: e.target.value.slice(0, 500) })}
                    maxLength={500}
                    placeholder={lang === 'ja' ? 'LoRA名、使用モデル、生成のコツなど自由にメモ...' : 'LoRA names, model, tips...'}
                    style={{ background: 'rgb(var(--bg))', border: `1px solid ${activeChar.color}40`, color: 'rgb(var(--text))' }}
                    className="w-full min-h-[2.375rem] rounded-[0.4375rem] text-xs px-2.5 py-1.5 font-mono resize-y box-border outline-none leading-[1.6]"
                    onFocus={e => e.target.style.borderColor = activeChar.color + '80'}
                    onBlur={e => e.target.style.borderColor = activeChar.color + '40'} />
                  <div className="text-right text-[0.5625rem] font-mono mt-[0.1875rem]"
                    style={{ color: (activeChar.memo?.length ?? 0) >= 480 ? 'rgb(var(--c-orange))' : 'rgb(var(--muted))' }}>
                    {activeChar.memo?.length ?? 0}/500
                  </div>
                </div>
                {/* Preset row */}
                {presetRow("mb-[0.5625rem]")}
                {/* LoRA / Versions / Thumbnails in 3-col grid */}
                <div className="grid grid-cols-3 gap-4">
                  <div>
                    <div className="flex items-center gap-2 mb-[0.3125rem]">
                      <span className="text-muted text-[0.625rem] font-mono">🔗 LoRA</span>
                      {(activeTool === 'sd' || activeTool === 'nai') && (activeChar.loras || []).some(l => l.name.trim()) && (
                        <span className="text-muted text-[0.5625rem] font-mono">{lang === 'ja' ? '→ 出力追加中' : '→ appended'}</span>
                      )}
                      <button onClick={addLora} style={{ color: charColor(activeChar.color), borderColor: activeChar.color + '60' }} className="ml-auto border rounded-[0.3125rem] px-[0.4375rem] py-0.5 text-[0.625rem] cursor-pointer font-mono bg-transparent">+ LoRA</button>
                    </div>
                    {(activeChar.loras || []).length === 0
                      ? <span className="text-muted text-[0.625rem] font-mono">{lang === 'ja' ? 'SD/NAI用（出力に自動追加）' : 'SD/NAI: auto-appended'}</span>
                      : (activeChar.loras || []).map(l => (
                        <div key={l.id} className="flex gap-[0.3125rem] items-center mb-[0.1875rem]">
                          <input value={l.name} onChange={e => updateLora(l.id, { name: e.target.value })}
                            placeholder={lang === 'ja' ? 'LoRA名' : 'LoRA name'}
                            style={{ border: `1px solid ${activeChar.color}40` }}
                            className="flex-1 bg-bg rounded-[0.3125rem] text-[0.6875rem] px-[0.4375rem] py-[0.1875rem] outline-none font-mono text-fg min-w-0" />
                          <input value={l.weight} onChange={e => updateLora(l.id, { weight: e.target.value })}
                            type="number" step="0.05" min="0.1" max="1.5"
                            style={{ border: `1px solid ${activeChar.color}40` }}
                            className="w-[3.375rem] bg-bg rounded-[0.3125rem] text-[0.6875rem] px-[0.3125rem] py-[0.1875rem] outline-none font-mono text-fg flex-shrink-0" />
                          <button onClick={() => deleteLora(l.id)} className="text-muted text-[0.6875rem] cursor-pointer px-1 flex-shrink-0">✕</button>
                        </div>
                      ))
                    }
                  </div>
                  <div>
                    <CharVersions activeChar={activeChar} lang={lang} onSave={saveVersion} onRestore={restoreVersion} onDelete={deleteVersion} color={activeChar.color} />
                  </div>
                  <div>
                    <div className="flex items-center justify-between mb-[0.3125rem]">
                      <span className="text-muted text-[0.625rem] font-mono">🖼 {lang === 'ja' ? `サムネイル (${(thumbs[activeCharId] || []).length}/4)` : `Images (${(thumbs[activeCharId] || []).length}/4)`}</span>
                      <button onClick={copyShareUrl}
                        style={shared ? { borderColor: goodColor + '60', color: goodColor } : undefined}
                        className="border border-dim rounded-[0.3125rem] px-[0.4375rem] py-0.5 text-muted text-[0.625rem] cursor-pointer font-mono">
                        {shared ? `✓ ${lang === 'ja' ? 'コピー済み' : 'Copied!'}` : `🔗 ${lang === 'ja' ? 'プロンプトをシェア' : 'Share prompt'}`}
                      </button>
                    </div>
                    {(() => {
                      const thumbCount = (thumbs[activeCharId] || []).length;
                      return (
                        <div
                          className="flex items-center gap-[0.3125rem] flex-wrap rounded-[0.4375rem] transition-all duration-150"
                          style={thumbDragOver && thumbCount < 4 ? { outline: `2px dashed ${activeChar.color}90`, background: activeChar.color + '0d', padding: '4px', margin: '-4px' } : undefined}
                          onDragOver={thumbCount < 4 ? e => { e.preventDefault(); setThumbDragOver(true); } : undefined}
                          onDragLeave={() => setThumbDragOver(false)}
                          onDrop={thumbCount < 4 ? handleThumbDrop : undefined}
                        >
                          {(thumbs[activeCharId] || []).map((img, i) => (
                            <div key={i} className="relative flex-shrink-0">
                              <img src={img} alt={`thumb-${i}`} onClick={() => setThumbPreview(img)} className="w-12 h-12 rounded-md object-cover border border-line cursor-pointer hover:opacity-85 transition-opacity" />
                              <button onClick={() => removeThumbAt(i)}
                                className="absolute -top-[0.3125rem] -right-[0.3125rem] bg-surface border border-dim rounded-full w-[0.9375rem] h-[0.9375rem] text-[0.5rem] flex items-center justify-center cursor-pointer text-muted leading-none">✕</button>
                            </div>
                          ))}
                          {thumbCount < 4 && (
                            <label
                              style={{
                                borderColor: thumbDragOver ? activeChar.color : activeChar.color + '50',
                                color: activeChar.color,
                                background: thumbDragOver ? activeChar.color + '18' : undefined,
                              }}
                              title={lang === 'ja' ? '画像をドラッグ＆ドロップ、またはクリックして選択（JPG/PNG）' : 'Drag & drop or click to select (JPG/PNG)'}
                              className="w-12 h-12 border border-dashed rounded-md flex items-center justify-center text-xl cursor-pointer flex-shrink-0 transition-all duration-150"
                            >
                              {thumbDragOver ? '↓' : '+'}
                              <input type="file" accept=".jpg,.jpeg,.png" onChange={handleThumbUpload} className="hidden" />
                            </label>
                          )}
                        </div>
                      );
                    })()}
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ── CHARACTER NOTE ── */}
      {mainTab === 'note' && activeChar && (
        <CharacterNote
          char={{ ...activeChar, color: charColor(activeChar.color) }}
          lang={lang}
          activeTool={activeTool}
          posText={finalPosText}
          negText={negText}
          onUpdateChar={upd => updateChar(activeCharId, upd)}
          onRestoreBlocks={savedBlocks => { updateChar(activeCharId, { blocks: mergeCharacterBlocks(savedBlocks) }); setMainTab('editor'); }}
        />
      )}

      {/* ── BLOCKS ── */}
      {mainTab === 'editor' && (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={handleDragEnd}>
          <SortableContext items={visibleBlocks.map(b => b.id)} strategy={rectSortingStrategy}>
            {(() => {
              const focusBlock = focusBlockId ? visibleBlocks.find(b => b.id === focusBlockId) : null;
              const otherChars = characters.filter(c => c.id !== activeCharId);
              const renderCard = (block, idx, isFocusMode = false) => (
                <BlockCard key={block.id} block={block} lang={lang} orderNum={idx + 1}
                  onUpdate={upd => handleBlockUpdate(block.id, upd)}
                  onMove={dir => moveBlock(block.id, dir)}
                  isFirst={idx === 0} isLast={idx === visibleBlocks.length - 1}
                  onSavePreset={block.isPresetBlock ? (name, text) => savePreset(block.id, block.presetKey, name, text) : undefined}
                  onFocus={() => setFocusBlockId(focusBlockId === block.id ? null : block.id)}
                  focused={focusBlockId === block.id}
                  otherChars={isMobile ? [] : otherChars}
                  onTransfer={(blockId, targetCharId) => transferBlock(blockId, targetCharId)}
                  conflictTags={conflictTagMap}
                  onRemove={block.isCustomBlock ? () => removeBlock(block.id) : undefined}
                  onHide={expertMode ? () => toggleHideBlock(block.id) : undefined}
                  isMobile={isMobile}
                  focusMode={isFocusMode}
                  isCompact={effLayout === '3col' && !focusBlockId}
                  sceneActive={sceneOpen}
                  analyzeText={analyzeText}
                  allBlocks={blocks}
                  onUndoBackup={templateUndoBuf?.blockTexts[block.id] !== undefined ? () => undoSingleBlock(block.id)
                    : blockDiffersFromBase(block) ? () => restoreBlockFromBase(block.id) : undefined}
                  onColorPicker={BLOCK_TO_COLOR_TARGET[block.id] ? () => openColorPicker(BLOCK_TO_COLOR_TARGET[block.id], BLOCK_TO_ALLOWED_TARGETS[block.id], block.text) : undefined}
                  onFeatureMaker={['face','body','outfit_detail'].includes(block.id) ? () => { setFeatureMakerFilterBlock(block.id === 'outfit_detail' ? 'outfit' : block.id); setFeatureMakerOpen(true); } : undefined}
                  onMaterialMaker={['outfit', 'outfit_detail'].includes(block.id) ? () => setMaterialMakerOpen(true) : undefined}
                  onCutoutMaker={block.id === 'outfit_detail' ? () => setCutoutMakerOpen(true) : undefined}
                  onAsymmetryMaker={(block.id === 'outfit' || block.id === 'outfit_detail') ? () => setAsymMakerOpen(true) : undefined}
                  isLight={theme === 'light'} />
              );

              if (isWide && focusBlock) {
                const focusIdx = visibleBlocks.findIndex(b => b.id === focusBlockId);
                const focusTagMapRows = (activeChar.tagMap || []).filter(r => r.targetBlock === focusBlockId);
                const insertTagMapRow = row => {
                  const tags = splitTags(row.promptTags);
                  if (tags.length === 0) return;
                  const target = visibleBlocks.find(b => b.id === row.targetBlock);
                  if (!target || target.locked) return;
                  let text = target.text;
                  for (const tag of tags) text = appendTag(text, tag, target.strength || '1.0');
                  handleBlockUpdate(target.id, { text });
                };
                return (
                  <>
                    {/* Backdrop */}
                    <div className="fixed inset-0 z-[248] bg-black/70 backdrop-blur-[0.1875rem]" onClick={() => setFocusBlockId(null)} />
                    {/* Centered canvas */}
                    <div className="fixed inset-0 z-[249] flex items-center justify-center p-10 pointer-events-none">
                      <div className="w-full max-w-[58rem] flex gap-4 items-stretch pointer-events-auto" style={{ height: 'calc(100vh - 80px)', maxHeight: '90vh' }}>

                        {/* Editor canvas */}
                        <div className="flex-1 min-w-0 flex flex-col overflow-hidden rounded-2xl"
                          style={{ background: 'rgb(var(--surface))', border: `1.5px solid ${blockTextColor(focusBlock)}55`, boxShadow: `0 0 40px ${blockTextColor(focusBlock)}18` }}>
                          {/* Canvas header */}
                          <div className="flex items-center gap-2 flex-shrink-0 px-3.5 py-2.5"
                            style={{ borderBottom: `1px solid ${blockTextColor(focusBlock)}30` }}>
                            <span style={{ background: blockTextColor(focusBlock) + '22', border: `1px solid ${blockTextColor(focusBlock)}80`, color: blockTextColor(focusBlock), textShadow: '0 0 8px currentColor' }} className="text-xs font-mono font-bold px-2.5 py-[0.1875rem] rounded-full tracking-[0.08em]">
                              🔍 {lang === 'ja' ? '集中編集モード' : 'FOCUS MODE'}
                            </span>
                            <button onClick={() => setFocusBlockId(null)}
                              style={{ borderColor: blockTextColor(focusBlock) + '60', color: blockTextColor(focusBlock) }}
                              className="ml-auto border rounded-[0.3125rem] px-[0.5625rem] py-[0.1875rem] text-[0.6875rem] font-mono font-semibold cursor-pointer bg-transparent">
                              {lang === 'ja' ? '閉じる' : 'Close'} ✕
                            </button>
                          </div>
                          <div className="overflow-y-auto flex-1">{renderCard(focusBlock, focusIdx, true)}</div>
                        </div>

                        {/* Tool palette */}
                        <div className="w-[10.9375rem] flex-shrink-0 flex flex-col gap-3 overflow-y-auto">

                          {/* TagMap section */}
                          {focusTagMapRows.length > 0 && (
                            <div className="bg-surface border border-line rounded-xl p-3 flex flex-col flex-shrink-0">
                              <div className="text-muted text-[0.5625rem] font-mono mb-2 tracking-[0.06em]">
                                🔗 {lang === 'ja' ? 'タグ対応表' : 'Tag Map'}
                              </div>
                              <div className="flex flex-col gap-1.5 overflow-y-auto" style={{ maxHeight: '17.5rem' }}>
                                {focusTagMapRows.map(row => (
                                  <div key={row.id} className="bg-panel border border-dim rounded-[0.4375rem] px-[0.5625rem] py-[0.4375rem]">
                                    <div className="text-fg text-[0.625rem] font-mono font-semibold mb-[0.1875rem] truncate">{row.label}</div>
                                    <div className="text-prompt text-[0.5625rem] font-mono break-all leading-[1.4] mb-[0.3125rem] opacity-80">{row.promptTags}</div>
                                    {row.notes && <div className="text-muted text-[0.5625rem] font-mono mb-1 leading-tight">{row.notes}</div>}
                                    <button onClick={() => insertTagMapRow(row)}
                                      style={{ borderColor: activeChar.color + '60', color: charColor(activeChar.color) }}
                                      className="border rounded px-[0.4375rem] py-0.5 text-[0.5625rem] font-mono font-bold cursor-pointer bg-transparent">
                                      → {lang === 'ja' ? '挿入' : 'Insert'}
                                    </button>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Block navigation section */}
                          <div className="bg-surface border border-line rounded-xl p-3 flex flex-col flex-1 min-h-0">
                            <div className="text-muted text-[0.5625rem] font-mono mb-2 tracking-[0.06em] flex-shrink-0">
                              {lang === 'ja' ? '他のブロック' : 'Other blocks'}
                            </div>
                            <div className="flex flex-col gap-1.5 overflow-y-auto flex-1">
                              {visibleBlocks.filter(b => b.id !== focusBlockId).map(b => {
                                const num = visibleBlocks.findIndex(x => x.id === b.id) + 1;
                                return (
                                  <div key={b.id} onClick={() => setFocusBlockId(b.id)}
                                    style={{ borderLeft: `3px solid ${b.enabled !== false ? blockTextColor(b) : 'rgb(var(--dim))'}`, opacity: b.enabled === false ? 0.5 : 1 }}
                                    className="bg-panel border border-dim flex items-center gap-1.5 rounded-md px-[0.4375rem] py-[0.3125rem] cursor-pointer transition-all duration-[120ms]"
                                    onMouseOver={e => e.currentTarget.style.background = 'rgb(var(--surface-alt))'}
                                    onMouseOut={e => e.currentTarget.style.background = 'rgb(var(--panel))'}>
                                    <span style={{ background: blockTextColor(b) + '22', border: `1px solid ${blockTextColor(b)}60`, color: blockTextColor(b) }} className="min-w-4 h-4 rounded-full text-[0.5625rem] font-bold flex items-center justify-center font-mono flex-shrink-0">{num}</span>
                                    <span className="text-[0.6875rem]">{b.icon}</span>
                                    <span className="text-fg text-[0.625rem] font-semibold truncate flex-1">{lang === 'ja' ? b.name : b.nameEn}</span>
                                    {b.text && <span style={{ color: blockTextColor(b) + '99' }} className="text-[0.5625rem] font-mono flex-shrink-0">{countTags(b.text)}</span>}
                                  </div>
                                );
                              })}
                            </div>
                          </div>

                        </div>
                      </div>
                    </div>
                  </>
                );
              }

              if (isWide && effLayout === '3col') {
                const cols = [[], [], []];
                visibleBlocks.forEach((b, i) => cols[i % 3].push([b, i]));
                return (
                  <div className="max-w-[58.33rem] mx-auto px-3.5 py-[0.8125rem] flex gap-3 items-start">
                    {cols.map((col, ci) => (
                      <div key={ci} className="flex-1 min-w-0">{col.map(([b, i]) => renderCard(b, i))}</div>
                    ))}
                  </div>
                );
              }

              if (isWide && effLayout === '2col') {
                const col1 = [], col2 = [];
                visibleBlocks.forEach((b, i) => (i % 2 === 0 ? col1 : col2).push([b, i]));
                return (
                  <div className="max-w-[58.33rem] mx-auto px-3.5 py-[0.8125rem] flex gap-3 items-start">
                    <div className="flex-1 min-w-0">{col1.map(([b, i]) => renderCard(b, i))}</div>
                    <div className="flex-1 min-w-0">{col2.map(([b, i]) => renderCard(b, i))}</div>
                  </div>
                );
              }

              return (
                <div className="max-w-[58.33rem] mx-auto px-3.5 py-[0.8125rem]">
                  {visibleBlocks.map((b, i) => renderCard(b, i))}
                </div>
              );
            })()}
          </SortableContext>
        </DndContext>
      )}

      {/* ── Mobile focus mode fullscreen overlay ── */}
      {!isWide && focusBlockId && mainTab === 'editor' && (() => {
        const mFocusBlock = visibleBlocks.find(b => b.id === focusBlockId);
        if (!mFocusBlock) return null;
        const mFocusIdx = visibleBlocks.findIndex(b => b.id === focusBlockId);
        return (
          <div className="fixed inset-0 z-[260] bg-bg overflow-y-auto">
            <div className="px-3.5 py-3">
              <div className="flex items-center gap-2 mb-3 flex-shrink-0">
                <span className="text-fg text-xs font-bold font-mono">🔍 {lang === 'ja' ? '集中編集' : 'Focus'}</span>
                <span className="text-muted text-[0.625rem] font-mono">{mFocusBlock.icon} {lang === 'ja' ? mFocusBlock.name : mFocusBlock.nameEn}</span>
                <button onClick={() => setFocusBlockId(null)}
                  className="ml-auto bg-transparent border border-dim rounded-md px-2.5 py-1 text-[0.6875rem] font-mono text-muted cursor-pointer">
                  ✕ {lang === 'ja' ? '閉じる' : 'Close'}
                </button>
              </div>
              <BlockCard block={mFocusBlock} lang={lang} orderNum={mFocusIdx + 1}
                onUpdate={upd => handleBlockUpdate(mFocusBlock.id, upd)}
                onMove={dir => moveBlock(mFocusBlock.id, dir)}
                isFirst={mFocusIdx === 0} isLast={mFocusIdx === visibleBlocks.length - 1}
                onFocus={undefined}
                focused={true}
                otherChars={[]}
                onTransfer={undefined}
                conflictTags={conflictTagMap}
                onRemove={mFocusBlock.isCustomBlock ? () => { removeBlock(mFocusBlock.id); setFocusBlockId(null); } : undefined}
                onHide={undefined}
                isMobile={true}
                focusMode={true}
                isCompact={false}
                sceneActive={sceneOpen}
                analyzeText={analyzeText}
                allBlocks={blocks}
                isLight={theme === 'light'} />
            </div>
          </div>
        );
      })()}

      {/* ── Mobile sidebar drawer — opened by LOOM logo icon ── */}
      {isMobile && jumpOpen && (
        <>
          <div className="fixed inset-0 z-[200] bg-black/50" onClick={() => setJumpOpen(false)} />
          <div className="fixed left-0 top-0 bottom-0 z-[201] w-[13.75rem] bg-surface border-r border-line flex flex-col shadow-2xl">
            <div className="flex items-center justify-between px-4 py-3 border-b border-line flex-shrink-0">
              <span className="text-xs font-bold text-fg font-mono">
                {lang === 'ja' ? 'ブロック一覧' : 'Blocks'}
              </span>
              <button onClick={() => setJumpOpen(false)} className="text-muted text-lg cursor-pointer bg-transparent border-none leading-none">✕</button>
            </div>
            <div className="flex-1 overflow-y-auto">
              {visibleBlocks.map(b => {
                if (b.isCustomBlock) {
                  const handleCustomTap = () => {
                    const now = Date.now();
                    const last = sidebarLastTapRef.current[b.id] || 0;
                    if (now - last < 350 && last !== 0) {
                      sidebarLastTapRef.current[b.id] = 0;
                      const msg = lang === 'ja'
                        ? `"${b.name}" を非表示にしますか？\n※ ⚙️ 設定 → 使い方Tipsタブから再表示できます。`
                        : `Hide "${b.name}"?\n※ To restore, open ⚙️ Settings → Tips tab.`;
                      if (window.confirm(msg)) {
                        toggleHideBlock(b.id);
                        setJumpOpen(false);
                      }
                    } else {
                      sidebarLastTapRef.current[b.id] = now;
                      const savedTs = now;
                      setTimeout(() => {
                        if (sidebarLastTapRef.current[b.id] === savedTs) {
                          const newName = window.prompt(
                            lang === 'ja' ? '新しいブロック名を入力してください' : 'Enter new block name',
                            b.name
                          );
                          if (newName?.trim()) {
                            const trimmed = newName.trim().slice(0, 20);
                            updateBlock(b.id, { name: trimmed, nameEn: trimmed });
                          }
                        }
                      }, 350);
                    }
                  };
                  return (
                    <button
                      key={b.id}
                      onClick={handleCustomTap}
                      className="w-full flex items-center gap-2 px-3 py-2.5 text-left cursor-pointer bg-transparent border-b border-line last:border-b-0"
                      style={{ borderLeftWidth: '3px', borderLeftStyle: 'solid', borderLeftColor: b.enabled !== false ? blockTextColor(b) : 'rgb(var(--dim))' }}
                    >
                      <span className="text-sm flex-shrink-0">{b.icon}</span>
                      <div className="flex-1 min-w-0 flex flex-col">
                        <span className="text-[0.6875rem] font-mono truncate" style={{ color: b.enabled !== false ? 'rgb(var(--text))' : 'rgb(var(--muted))' }}>
                          {b.name}
                        </span>
                        <span className="text-[0.5625rem] font-mono text-muted leading-none mt-0.5">
                          {lang === 'ja' ? 'タップ:名前変更 · 2回:非表示' : 'Tap:rename · 2×:hide'}
                        </span>
                      </div>
                      <span className="text-[0.5625rem] font-mono text-muted flex-shrink-0">✎</span>
                      {b.text && (
                        <span className="text-[0.5625rem] font-mono font-bold flex-shrink-0" style={{ color: blockTextColor(b) }}>
                          {countTags(b.text)}t
                        </span>
                      )}
                    </button>
                  );
                }
                return (
                  <button
                    key={b.id}
                    onClick={() => jumpToBlock(b)}
                    className="w-full flex items-center gap-2 px-3 py-2.5 text-left cursor-pointer bg-transparent border-b border-line last:border-b-0"
                    style={{ borderLeftWidth: '3px', borderLeftStyle: 'solid', borderLeftColor: b.enabled !== false ? blockTextColor(b) : 'rgb(var(--dim))' }}
                  >
                    <span className="text-sm flex-shrink-0">{b.icon}</span>
                    <span className="text-[0.6875rem] font-mono flex-1 truncate" style={{ color: b.enabled !== false ? 'rgb(var(--text))' : 'rgb(var(--muted))' }}>
                      {lang === 'ja' ? b.name : b.nameEn}
                    </span>
                    {b.text && (
                      <span className="text-[0.5625rem] font-mono font-bold flex-shrink-0" style={{ color: blockTextColor(b) }}>
                        {countTags(b.text)}t
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            {/* Add custom block button — expert mode only */}
            {expertMode && blocks.filter(b => b.isCustomBlock).length < 3 && (
              <div className="flex-shrink-0 border-t border-line p-2">
                <button
                  onClick={() => { addCustomBlock(); setJumpOpen(false); }}
                  className="w-full rounded-[0.4375rem] py-2 text-[0.6875rem] font-mono cursor-pointer border border-dashed flex items-center justify-center gap-[0.3125rem]"
                  style={{ borderColor: 'rgb(var(--dim))', color: 'rgb(var(--muted))', background: 'transparent' }}
                >
                  ＋ {lang === 'ja' ? 'カスタムブロック追加' : 'Add custom block'}
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {/* ── キャラクターパネル (PC) ── */}
      {!isMobile && blockStatusOpen && (
        <>
          <div className="fixed inset-0 z-[199] bg-black/40 transition-opacity duration-150" onClick={() => setBlockStatusOpen(false)} />
          <div
            ref={blockStatusRef}
            className="fixed z-[200] rounded-[0.75rem] overflow-hidden"
            style={{
              top: blockStatusPos?.top,
              left: blockStatusPos?.left,
              width: blockStatusPos?.width ?? 380,
              maxHeight: '80vh',
              background: 'rgb(var(--surface))',
              border: theme === 'light' ? '1px solid rgba(0,0,0,0.12)' : '1px solid rgb(var(--border-bright))',
              boxShadow: theme === 'light' ? '0 12px 40px rgba(0,0,0,0.16), 0 2px 6px rgba(0,0,0,0.08)' : '0 12px 40px rgba(0,0,0,0.6)',
            }}
          >
            {/* ヘッダー */}
            <div className="px-3 py-[0.4375rem] flex items-center gap-2 flex-shrink-0"
              style={{ borderBottom: theme === 'light' ? '1px solid rgba(0,0,0,0.08)' : '1px solid rgb(var(--border))' }}>
              <span className="text-[0.5625rem] font-mono font-bold tracking-[0.1em] uppercase"
                style={{ color: theme === 'light' ? 'rgba(0,0,0,0.4)' : 'rgb(var(--muted))' }}>
                {lang === 'ja' ? 'キャラクター' : 'Characters'}
              </span>
              <span className="text-[0.5rem] font-mono rounded-full px-[0.3125rem] py-[0.0625rem]"
                style={{ background: theme === 'light' ? 'rgba(0,0,0,0.07)' : 'rgb(var(--surface-alt))', color: theme === 'light' ? 'rgba(0,0,0,0.4)' : 'rgb(var(--muted))' }}>
                {characters.length}
              </span>
            </div>
            {/* キャラ行リスト */}
            <div className="overflow-y-auto" style={{ maxHeight: 'calc(80vh - 2rem)', scrollbarWidth: 'thin' }}>
              {characters.map(c => {
                const isActive = c.id === activeCharId;
                const cc = theme === 'light' ? (c.colorLight ?? c.color) : c.color;
                const thumb = thumbs[c.id]?.[0];
                const nonNeg = c.blocks.filter(b => b.id !== 'negative');
                const total  = nonNeg.length;
                const active = nonNeg.filter(b => b.enabled !== false && b.text).length;
                const tags   = nonNeg.filter(b => b.enabled !== false).reduce((s, b) => s + countTags(b.text), 0);
                const fill   = total > 0 ? active / total : 0;
                const dots   = nonNeg.slice(0, 16);
                // ── プロンプト健康診断 ──
                const allText   = nonNeg.filter(b => b.enabled !== false && b.text).map(b => b.text).join(', ');
                const conflicts = allText ? detectConflicts(allText) : [];
                const errCount  = conflicts.filter(r => !r.level || r.level === 'error').length;
                const warnCount = conflicts.filter(r => r.level === 'warn').length;
                const maxBlock  = nonNeg.reduce((m, b) => Math.max(m, countTags(b.text)), 0);
                // ── 一貫性チェック（生成ごとに同じキャラが出るか）──
                const faceB = c.blocks.find(b => b.id === 'face');
                const faceT = (faceB?.enabled !== false ? faceB?.text : '') || '';
                const hasHairColor = allText ? /\b(?:red|pink|orange|yellow|blonde|brown|black|white|gray|grey|silver|purple|blue|green|teal|gold|lavender|crimson|amber|cobalt|coral|rose|ash|dark|light|pale|navy|aqua|lime|magenta|violet|ivory|platinum|chocolate|strawberry)[\w ]*\bhair\b/i.test(faceT) : true;
                const hasEyeColor  = allText ? /\b(?:red|pink|orange|yellow|brown|black|white|gray|grey|silver|purple|blue|green|teal|gold|lavender|amber|violet|dark|light|pale|aqua|navy|lime|crimson)[\w ]*\beyes\b/i.test(faceT) : true;
                const hasEnoughTags = !allText || tags >= 8;
                // 女性キャラ＋胸サイズなしチェック
                const isFemaleChar = allText && /\b(?:1girl|2girls|girl|female|woman|wife|sister|mother)\b/i.test(allText);
                const hasBustSize  = allText && /\b(?:flat chest|small breasts|medium breasts|large breasts|huge breasts)\b/i.test(allText);
                const missingBust  = isFemaleChar && !hasBustSize;
                // ── 素体の抜け（肌色・身長感）＝v2.7後日枠「一貫性監査の拡張」。
                //    まとめて1件の注意（1項目ずつ数えると大半のキャラが「中」になり、狼少年化する）
                //    判定はタグ単位（部分一致だと short hair の short を身長と誤読する）
                const tagsPerBlock = nonNeg.filter(b => b.enabled !== false && b.text)
                  .map(b => ({ name: b[lang === 'ja' ? 'name' : 'nameEn'], set: new Set(splitTags(b.text).map(s => bareTag(s).toLowerCase())) }));
                const tagSet = new Set(tagsPerBlock.flatMap(x => [...x.set]));
                const SKIN_TAGS   = ['fair skin','pale skin','tan skin','dark skin','olive skin','red skin','blue skin','grey skin','green skin'];
                const HEIGHT_TAGS = ['tall','petite','short stature','tall female','tall male'];
                const bodyGaps = allText ? [
                  !SKIN_TAGS.some(x => tagSet.has(x))   && (lang === 'ja' ? '肌色' : 'skin tone'),
                  !HEIGHT_TAGS.some(x => tagSet.has(x)) && (lang === 'ja' ? '身長感' : 'height'),
                ].filter(Boolean) : [];
                // ── 同じタグが複数ブロックに重複（票の無駄・強度が割れる）──
                const dupTags = (() => {
                  const seen = new Map(); // tag → 初出ブロック名
                  const dups = new Set();
                  for (const x of tagsPerBlock) for (const tag of x.set) {
                    if (seen.has(tag) && seen.get(tag) !== x.name) dups.add(tag);
                    else if (!seen.has(tag)) seen.set(tag, x.name);
                  }
                  return [...dups];
                })();
                // ── 全体のタグ過密（1ブロック14の全体版。多すぎると1タグあたりの票が薄まる）──
                const overloaded = tags > 45;
                const consistIssues = [!hasHairColor, !hasEyeColor, !hasEnoughTags, missingBust, bodyGaps.length > 0].filter(Boolean).length;
                const totalWarn = warnCount + (maxBlock >= 14 ? 1 : 0) + consistIssues + (dupTags.length ? 1 : 0) + (overloaded ? 1 : 0);
                const risk = !allText            ? null
                           : errCount >= 2       ? { label: '大', color: '#f87171' }
                           : errCount === 1      ? { label: '中', color: '#fb923c' }
                           : totalWarn >= 2      ? { label: '中', color: '#fbbf24' }
                           : totalWarn === 1     ? { label: '小', color: '#a3e635' }
                           :                      { label: '良', color: '#4ade80' };
                return (
                  <button
                    key={c.id}
                    onClick={() => { setActiveCharId(c.id); setCharPanelOpen(true); setBlockStatusOpen(false); }}
                    className="w-full flex items-center gap-[0.625rem] px-3 py-[0.5625rem] cursor-pointer transition-colors duration-100 text-left"
                    style={{
                      borderLeft: `3px solid ${isActive ? cc : 'transparent'}`,
                      background: isActive ? (theme === 'light' ? `${cc}0e` : `${cc}18`) : 'transparent',
                      borderBottom: theme === 'light' ? '1px solid rgba(0,0,0,0.06)' : '1px solid rgb(var(--border))',
                    }}
                    onMouseEnter={e => { if (!isActive) e.currentTarget.style.background = theme === 'light' ? 'rgba(0,0,0,0.03)' : 'rgb(var(--surface-alt))'; }}
                    onMouseLeave={e => { if (!isActive) e.currentTarget.style.background = 'transparent'; }}
                  >
                    {/* サムネ or 絵文字 */}
                    <div className="flex-shrink-0 rounded-[0.4375rem] overflow-hidden flex items-center justify-center"
                      style={{
                        width: 40, height: 40,
                        background: thumb ? undefined : `${cc}22`,
                        border: `1.5px solid ${isActive ? cc + '80' : (theme === 'light' ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.08)')}`,
                      }}>
                      {thumb
                        ? <img src={thumb} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }} />
                        : <span className="text-[1.375rem] leading-none select-none">{c.emoji}</span>
                      }
                    </div>
                    {/* 情報エリア */}
                    <div className="flex-1 min-w-0">
                      {/* 名前 */}
                      <div className="text-[0.6875rem] font-mono font-bold truncate leading-tight mt-1.5"
                        style={{ color: isActive ? cc : 'rgb(var(--text))' }}>
                        {c.name}
                      </div>
                      {/* grid 2列: 左=dots/bar(1fr)、右=バッジ/統計(auto) → 右列幅が自動統一 */}
                      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto', columnGap: '0.5rem', rowGap: '0.3125rem', marginTop: '0.4375rem' }}>
                        {/* row1 左: ドット */}
                        <div className="flex flex-wrap gap-[0.3125rem] min-w-0" style={{ alignSelf: 'end' }}>
                          {dots.map(b => {
                            const hasTag = b.enabled !== false && b.text;
                            const bc = theme === 'light' ? (b.colorLight ?? b.color) : b.color;
                            return (
                              <div key={b.id} title={lang === 'ja' ? b.name : b.nameEn}
                                style={{
                                  width: 10, height: 10, borderRadius: '50%', flexShrink: 0,
                                  background: hasTag ? bc : (theme === 'light' ? 'rgba(0,0,0,0.13)' : 'rgba(255,255,255,0.1)'),
                                  opacity: b.enabled === false ? 0.3 : 1,
                                }} />
                            );
                          })}
                        </div>
                        {/* row1 右: 健康診断バッジ（統計の真上・中央揃え） */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                          {risk && (
                            <div
                              title={(() => {
                                const parts = [];
                                if (errCount > 0) parts.push(lang === 'ja' ? `競合 ${errCount}件` : `${errCount} conflict${errCount > 1 ? 's' : ''}`);
                                const baseWarn = warnCount + (maxBlock >= 14 ? 1 : 0);
                                if (baseWarn > 0) parts.push(lang === 'ja' ? `注意 ${baseWarn}件` : `${baseWarn} soft`);
                                if (!hasHairColor) parts.push(lang === 'ja' ? '髪色未設定' : 'Hair color missing');
                                if (!hasEyeColor)  parts.push(lang === 'ja' ? '目の色未設定' : 'Eye color missing');
                                if (!hasEnoughTags) parts.push(lang === 'ja' ? 'タグ不足' : 'Too few tags');
                                if (missingBust)   parts.push(lang === 'ja' ? '胸サイズ未設定' : 'Bust size missing');
                                if (bodyGaps.length) parts.push((lang === 'ja' ? '素体の抜け: ' : 'Base gaps: ') + bodyGaps.join('・'));
                                if (dupTags.length)  parts.push((lang === 'ja' ? 'ブロック間の重複: ' : 'Cross-block dup: ') + dupTags.slice(0, 3).join(', ') + (dupTags.length > 3 ? ` +${dupTags.length - 3}` : ''));
                                if (overloaded)      parts.push(lang === 'ja' ? `タグ過密（全体${tags}）` : `Overloaded (${tags} tags)`);
                                return parts.length ? parts.join(' / ') : (lang === 'ja' ? '問題なし' : 'No issues');
                              })()}
                              style={{
                                fontSize: '0.625rem', fontFamily: 'monospace', fontWeight: 800,
                                color: risk.color,
                                background: `${risk.color}18`,
                                border: `1px solid ${risk.color}60`,
                                borderRadius: '0.3125rem',
                                padding: '2px 6px',
                                lineHeight: 1.4,
                                letterSpacing: '0.03em',
                                whiteSpace: 'nowrap',
                              }}>
                              {risk.label}
                            </div>
                          )}
                        </div>
                        {/* row2 左: 充実度バー */}
                        <div className="rounded-full overflow-hidden self-center"
                          style={{ height: 3, background: theme === 'light' ? 'rgba(0,0,0,0.1)' : 'rgba(255,255,255,0.08)' }}>
                          <div style={{ width: `${fill * 100}%`, height: '100%', background: cc, borderRadius: 9999 }} />
                        </div>
                        {/* row2 右: 統計テキスト */}
                        <span className="text-[0.5rem] font-mono text-center self-center"
                          style={{ color: theme === 'light' ? 'rgba(0,0,0,0.55)' : 'rgb(var(--muted))' }}>
                          <span style={{ color: tags > 0 ? cc : undefined, fontWeight: tags > 0 ? 700 : 400 }}>{tags}t</span>
                          {' · '}{active}/{total}b
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })}
              {/* ➕ 新キャラ */}
              <button
                onClick={() => { addCharacter(); setBlockStatusOpen(false); }}
                className="w-full flex items-center gap-[0.625rem] px-3 py-[0.5rem] cursor-pointer transition-opacity duration-150 hover:opacity-60"
                style={{
                  borderLeft: '3px solid transparent',
                  color: theme === 'light' ? 'rgba(0,0,0,0.32)' : 'rgb(var(--muted))',
                }}
              >
                <div className="flex-shrink-0 rounded-[0.4375rem] flex items-center justify-center"
                  style={{ width: 40, height: 40, border: theme === 'light' ? '1.5px dashed rgba(0,0,0,0.18)' : '1.5px dashed rgb(var(--dim))' }}>
                  <span className="text-base leading-none">＋</span>
                </div>
                <span className="text-[0.625rem] font-mono">{lang === 'ja' ? '新キャラクターを追加' : 'Add character'}</span>
              </button>
            </div>
          </div>
        </>
      )}

      {/* ── OUTPUT BAR ── */}
      {mainTab === 'note' ? null : /* output bar shown only in editor mode */
      <div
        className="loom-output fixed bottom-0 left-0 right-0 z-[100] bg-surface border-t-2 border-output-border flex flex-col"
        style={{ height: outputExpanded ? outputHeight : undefined }}
      >
        {/* Drag handle — visible only when expanded */}
        {outputExpanded && (
          <div
            onMouseDown={startOutputDrag}
            onTouchStart={startOutputDrag}
            className="flex-shrink-0 h-3.5 flex items-center justify-center cursor-ns-resize group select-none"
            style={{ touchAction: 'none' }}
            title={lang === 'ja' ? 'ドラッグで高さ調整' : 'Drag to resize'}
          >
            <div className="w-10 h-[0.1875rem] rounded-full bg-dim group-hover:bg-muted transition-colors duration-150" />
          </div>
        )}
        <div style={{ maxWidth: contentMax }} className="mx-auto px-3.5 pb-2 pt-1 flex flex-col flex-1 min-h-0 w-full overflow-y-auto">

          {/* ── Output controls: Tool + Tabs + Actions ── */}
          {isMobile ? (
            <>
              {/* Mobile Row 1: Tool picker + Tab buttons */}
              <div className="flex-shrink-0 flex items-center gap-[0.3125rem] mb-[0.3125rem] flex-wrap">
                {toolPicker}
                {[{ id: 'positive', label: '✦ Pos', col: 'rgb(var(--c-blue))', bg: 'rgb(var(--c-blue) / 0.12)', bd: 'rgb(var(--c-blue) / 0.5)' }, { id: 'negative', label: '✕ Neg', col: 'rgb(var(--c-red))', bg: 'rgb(var(--c-red) / 0.12)', bd: 'rgb(var(--c-red) / 0.5)' }, { id: 'natural', label: lang === 'ja' ? '✎ 文' : '✎ Nat', col: 'rgb(var(--c-green))', bg: 'rgb(var(--c-green) / 0.12)', bd: 'rgb(var(--c-green) / 0.5)' }].map(tab => (
                  <button key={tab.id} aria-pressed={outputTab === tab.id} onClick={() => setOutputTab(tab.id)}
                    style={{ background: outputTab === tab.id ? tab.bg : 'transparent', border: `1px solid ${outputTab === tab.id ? tab.bd : 'rgb(var(--dim))'}`, color: outputTab === tab.id ? tab.col : 'rgb(var(--muted))', fontWeight: outputTab === tab.id ? 700 : 400 }}
                    className="rounded-md px-[0.5625rem] py-[0.1875rem] text-[0.6875rem] cursor-pointer font-mono transition-all duration-[120ms] flex-shrink-0 whitespace-nowrap">
                    {tab.label}
                  </button>
                ))}
                {outputTab === 'natural' && (
                  <>
                    <button onClick={() => setNaturalLang(l => l === 'ja' ? 'en' : 'ja')}
                      className="rounded-md px-1.5 py-[0.1875rem] text-[0.625rem] font-mono cursor-pointer flex-shrink-0"
                      style={{ background: 'rgb(var(--c-green) / 0.1)', border: '1px solid rgb(var(--c-green) / 0.35)', color: 'rgb(var(--c-green))' }}>
                      {naturalLang === 'ja' ? 'JA' : 'EN'}
                    </button>
                    {apiConfig.apiKey && (
                      aiBusy
                        ? <span className="text-[0.625rem] font-mono text-muted flex-shrink-0">✨...</span>
                        : <button onClick={handleAiPolish} disabled={!naturalText}
                            className="rounded-md px-[0.4375rem] py-[0.1875rem] text-[0.625rem] font-mono cursor-pointer flex-shrink-0 disabled:opacity-40"
                            style={{ background: 'rgb(var(--c-purple) / 0.1)', border: '1px solid rgb(var(--c-purple) / 0.4)', color: 'rgb(var(--c-purple))' }}
                            title={lang === 'ja' ? '再生成' : 'Regenerate'}>🔄</button>
                    )}
                    {aiResult && (
                      <button onClick={() => setAiResult('')}
                        className="rounded-md px-1.5 py-[0.1875rem] text-[0.625rem] font-mono cursor-pointer flex-shrink-0 text-muted border border-dim bg-transparent"
                        title={lang === 'ja' ? 'AIテキストをクリア' : 'Clear AI text'}>✕</button>
                    )}
                  </>
                )}
              </div>
              {/* Mobile Row 2: Action buttons — PC order: ▼ 📸 ✏️ 🗑 | flex-1 | token | COPY */}
              <div className={`flex-shrink-0 flex flex-wrap items-center gap-[0.3125rem] ${outputExpanded ? 'mb-1.5' : 'mb-0'}`}>
                <button aria-label={lang === 'ja' ? '出力欄' : 'Output'} aria-expanded={outputExpanded} onClick={() => setOutputExpanded(p => !p)}
                  className="bg-transparent border border-dim rounded-md text-muted cursor-pointer text-[0.6875rem] px-[0.4375rem] py-[0.3125rem]">{outputExpanded ? '▼' : '▲'}</button>
                <button onClick={handleSnapshot} disabled={!posText} title={lang === 'ja' ? 'スナップショット（履歴に手動保存）' : 'Snapshot'}
                  style={{ background: snapped ? warnColor + '22' : 'none', border: `1px solid ${snapped ? warnColor + '60' : 'rgb(var(--dim))'}` }}
                  className={`rounded-md px-[0.5625rem] py-[0.3125rem] text-xs inline-flex items-center justify-center leading-none transition-all duration-200 ${snapped ? 'text-warn' : 'text-muted'} ${posText ? 'cursor-pointer' : 'cursor-default'}`}>📸</button>
                {outputTab !== 'natural' && (
                  <button aria-pressed={outputEditMode} onClick={toggleOutputEdit}
                    disabled={!currentText} title={lang === 'ja' ? 'コピー前に手直し' : 'Edit before copy'}
                    style={{ background: outputEditMode ? warnColor + '22' : 'none', border: `1px solid ${outputEditMode ? warnColor + '60' : 'rgb(var(--dim))'}`, color: outputEditMode ? warnColor : 'rgb(var(--muted))' }}
                    className="rounded-md px-[0.5625rem] py-[0.3125rem] text-[0.6875rem] transition-all duration-200 cursor-pointer disabled:cursor-default font-mono">✏️</button>
                )}
                <button onClick={handleResetAll} title={lang === 'ja' ? 'プロンプトをすべてリセット' : 'Reset all'}
                  className="rounded-md px-[0.5625rem] py-[0.3125rem] text-[0.6875rem] cursor-pointer font-mono border border-dim text-muted"
                  onMouseOver={e => { e.currentTarget.style.borderColor = dangerColor + '80'; e.currentTarget.style.color = dangerColor; }}
                  onMouseOut={e => { e.currentTarget.style.borderColor = ''; e.currentTarget.style.color = ''; }}>🗑</button>
                {/* ★HINOKOが動いている時だけ出る。公開版では findHinoko が失敗するので現れない。
                       押しても描き始めず、向こうの作業台に置くだけ（主導権は人に残す）。 */}
                {/* ★渡すのは currentText ではなく finalPosText。
                       currentText は「いま見ているタブの中身」なので、
                       否定タブを開いていると同じ文が指示と避けたい物の両方に入る。 */}
                {hinoko && finalPosText && (
                  <button
                    onClick={() => {
                      sendToHinoko(finalPosText, negText || '')
                        .then(() => { setSentToHinoko(true); openHinoko(); setTimeout(() => setSentToHinoko(false), 2600); })
                        .catch(err => alert(err.message));
                    }}
                    title={lang === 'ja' ? 'この指示をHINOKOの作業台に置く（描き始めません）' : 'Send to HINOKO'}
                    style={{ background: sentToHinoko ? 'rgb(var(--c-green) / 0.13)' : 'none',
                             border: `1px solid ${sentToHinoko ? 'rgb(var(--c-green) / 0.5)' : 'rgb(var(--dim))'}`,
                             color: sentToHinoko ? 'rgb(var(--c-green))' : 'rgb(var(--muted))' }}
                    className="rounded-md px-[0.5625rem] py-1 text-[0.6875rem] cursor-pointer font-mono transition-all duration-200 flex-shrink-0">
                    {sentToHinoko ? '✓' : '🔥'}
                  </button>
                )}
                {/* Mobile MJ AR chips */}
                {activeTool === 'mj' && outputTab !== 'natural' && (() => {
                  const sfxVal = toolSuffixes[activeTool] || '';
                  const currentAr = sfxVal.match(/--ar\s+(\S+)/)?.[1] ?? null;
                  const applyAr = (ratio) => {
                    const replaced = sfxVal.replace(/--ar\s+\S+/, `--ar ${ratio}`).trim();
                    const next = replaced.includes('--ar') ? replaced : (sfxVal ? `${sfxVal} --ar ${ratio}` : `--ar ${ratio}`);
                    setToolSuffixes(prev => ({ ...prev, [activeTool]: next }));
                  };
                  return (
                    <div className="flex order-last flex-shrink-0 rounded-md overflow-hidden border border-dim">
                      {['1:1', '3:2', '16:9', '9:16'].map(r => (
                        <button key={r} onClick={() => applyAr(r)}
                          className="bg-transparent border-r border-dim last:border-r-0 px-1.5 py-[0.1875rem] text-[0.5625rem] font-mono cursor-pointer whitespace-nowrap transition-colors duration-100"
                          style={{ background: currentAr === r ? 'rgb(var(--c-blue) / 0.15)' : 'transparent', color: currentAr === r ? 'rgb(var(--c-blue))' : 'rgb(var(--muted))' }}>
                          {r}
                        </button>
                      ))}
                    </div>
                  );
                })()}
                <div className="flex-1" />
                {outputTab !== 'natural' && tagCount > 0 && (
                  <span style={{ color: tokenColor, background: tokenColor + '15', border: `1px solid ${tokenColor}40` }}
                    className="text-[0.625rem] font-mono px-1.5 py-[0.1875rem] rounded whitespace-nowrap">
                    {tagCount}t·{textToCopy.length}
                  </span>
                )}
                <button onClick={handleCopy} disabled={!textToCopy}
                  style={{ background: copied ? goodColor + '20' : textToCopy ? 'linear-gradient(135deg,#4a6fff,#8a4fff)' : 'rgb(var(--dim))', border: `1px solid ${copied ? goodColor + '60' : 'transparent'}`, color: copied ? goodColor : textToCopy ? 'white' : 'rgb(var(--muted))', cursor: textToCopy ? 'pointer' : 'default', letterSpacing: '0.04em' }}
                  className="rounded-lg px-2 py-1.5 text-xs font-bold transition-all duration-200 min-w-[4rem]">
                  {copied ? '✓' : '📋 COPY'}
                </button>
              </div>
            </>
          ) : (
            /* PC: 2-row layout */
            <div className="flex-shrink-0 flex flex-col gap-[0.3125rem]">
              {/* Row 1: Tool | │ | ポジティブ ネガティブ 自然文 [JA/EN] | flex-1 | 🎲バリエ | ◎解析 */}
              <div className="flex flex-wrap items-center gap-1.5">
                {toolPicker}
                <span className="text-dim flex-shrink-0 select-none text-[0.6875rem]">│</span>
                {/* Tabs */}
                {[{ id: 'positive', label: lang === 'ja' ? '✦ ポジティブ' : '✦ Positive', col: 'rgb(var(--c-blue))', bg: 'rgb(var(--c-blue) / 0.12)', bd: 'rgb(var(--c-blue) / 0.5)' }, { id: 'negative', label: lang === 'ja' ? '✕ ネガティブ' : '✕ Negative', col: 'rgb(var(--c-red))', bg: 'rgb(var(--c-red) / 0.12)', bd: 'rgb(var(--c-red) / 0.5)' }, { id: 'natural', label: lang === 'ja' ? '✎ 自然文' : '✎ Natural', col: 'rgb(var(--c-green))', bg: 'rgb(var(--c-green) / 0.12)', bd: 'rgb(var(--c-green) / 0.5)' }].map(tab => (
                  <button key={tab.id} aria-pressed={outputTab === tab.id} onClick={() => setOutputTab(tab.id)}
                    style={{ background: outputTab === tab.id ? tab.bg : 'transparent', border: `1px solid ${outputTab === tab.id ? tab.bd : 'rgb(var(--dim))'}`, color: outputTab === tab.id ? tab.col : 'rgb(var(--muted))', fontWeight: outputTab === tab.id ? 700 : 400 }}
                    className="rounded-md px-2.5 py-1 text-[0.6875rem] cursor-pointer font-mono transition-all duration-[120ms] flex-shrink-0">
                    {tab.label}
                  </button>
                ))}
                {outputTab === 'natural' && (
                  <>
                    <button onClick={() => setNaturalLang(l => l === 'ja' ? 'en' : 'ja')}
                      title={lang === 'ja' ? '日本語/英語を切替' : 'Toggle Japanese / English'}
                      className="rounded-md px-2 py-1 text-[0.625rem] font-mono cursor-pointer flex-shrink-0"
                      style={{ background: 'rgb(var(--c-green) / 0.1)', border: '1px solid rgb(var(--c-green) / 0.35)', color: 'rgb(var(--c-green))' }}>
                      {naturalLang === 'ja' ? '日本語' : 'EN'}
                    </button>
                    {apiConfig.apiKey && (
                      aiBusy
                        ? <span className="text-[0.625rem] font-mono text-muted flex-shrink-0">✨...</span>
                        : <button onClick={handleAiPolish} disabled={!naturalText}
                            className="rounded-md px-2 py-1 text-[0.625rem] font-mono cursor-pointer flex-shrink-0 disabled:opacity-40"
                            style={{ background: 'rgb(var(--c-purple) / 0.1)', border: '1px solid rgb(var(--c-purple) / 0.4)', color: 'rgb(var(--c-purple))' }}
                            title={lang === 'ja' ? '再生成' : 'Regenerate'}>🔄</button>
                    )}
                    {aiResult && (
                      <button onClick={() => setAiResult('')}
                        className="rounded-md px-[0.4375rem] py-1 text-[0.625rem] font-mono cursor-pointer flex-shrink-0 text-muted border border-dim bg-transparent"
                        title={lang === 'ja' ? 'AIテキストをクリア' : 'Clear AI text'}>✕</button>
                    )}
                  </>
                )}
                <div className="ml-auto flex gap-1.5">
                {/* バリエ + 解析 */}
                <button onClick={startVariations} disabled={!posText}
                  title={lang === 'ja' ? 'バリエーションを3種類生成' : 'Generate 3 variations'}
                  style={{ background: variationsOpen ? 'rgb(var(--tint-accent))' : 'none', border: `1px solid ${variationsOpen ? 'rgb(var(--c-blue) / 0.5)' : 'rgb(var(--dim))'}`, color: variationsOpen ? 'rgb(var(--c-blue-s))' : 'rgb(var(--muted))' }}
                  className="rounded-md px-[0.5625rem] py-1 text-[0.6875rem] cursor-pointer disabled:cursor-default font-mono flex-shrink-0">
                  🔀 {lang === 'ja' ? 'バリエ' : 'Vary'}
                </button>
                <button onClick={() => { setAnalyzeOpen(p => { if (p) setAnalyzeText(''); return !p; }); setOutputExpanded(true); }}
                  title={lang === 'ja' ? 'プロンプト逆解析 — 貼り付けたプロンプトのタグをハイライト (A)' : 'Analyze prompt — highlight matching tags (A)'}
                  style={{ background: analyzeOpen ? 'rgb(var(--c-teal) / 0.13)' : 'none', border: `1px solid ${analyzeOpen ? 'rgb(var(--c-teal) / 0.4)' : 'rgb(var(--dim))'}`, color: analyzeOpen ? 'rgb(var(--c-teal))' : 'rgb(var(--muted))' }}
                  className="rounded-md px-[0.5625rem] py-1 text-[0.6875rem] cursor-pointer font-mono flex-shrink-0">
                  ◎ {lang === 'ja' ? '解析' : 'Analyze'}
                </button>
                </div>
              </div>
              {/* Row 2: ▼ 📸 ✏️ 🗑 [sfx] | flex-1 | [token] [COPY] */}
              <div className={`flex flex-wrap items-center gap-1.5 ${outputExpanded ? 'mb-0.5' : 'mb-0'}`}>
                {/* Left: collapse + snapshot + edit + reset */}
                <button aria-expanded={outputExpanded} onClick={() => setOutputExpanded(p => !p)} title={lang === 'ja' ? '出力エリアを折りたたむ/展開' : 'Collapse/expand output'}
                  className="bg-transparent border border-dim rounded-md text-muted cursor-pointer text-[0.6875rem] px-[0.4375rem] py-1 flex-shrink-0">{outputExpanded ? '▼' : '▲'}</button>
                <button onClick={handleSnapshot} disabled={!posText} title={lang === 'ja' ? 'スナップショット（履歴に手動保存）' : 'Snapshot'}
                  style={{ background: snapped ? warnColor + '22' : 'none', border: `1px solid ${snapped ? warnColor + '60' : 'rgb(var(--dim))'}` }}
                  className={`rounded-md px-[0.5625rem] py-1 text-xs inline-flex items-center justify-center leading-none transition-all duration-200 flex-shrink-0 ${snapped ? 'text-warn' : 'text-muted'} ${posText ? 'cursor-pointer' : 'cursor-default'}`}>📸</button>
                {outputTab !== 'natural' && (
                  <button aria-pressed={outputEditMode} onClick={toggleOutputEdit}
                    disabled={!currentText} title={lang === 'ja' ? 'コピー前に手直し' : 'Edit before copy'}
                    style={{ background: outputEditMode ? warnColor + '22' : 'none', border: `1px solid ${outputEditMode ? warnColor + '60' : 'rgb(var(--dim))'}`, color: outputEditMode ? warnColor : 'rgb(var(--muted))' }}
                    className="rounded-md px-[0.5625rem] py-1 text-[0.6875rem] transition-all duration-200 cursor-pointer disabled:cursor-default font-mono flex-shrink-0">✏️</button>
                )}
                <button onClick={handleResetAll} title={lang === 'ja' ? 'プロンプトをすべてリセット' : 'Reset all prompts'}
                  className="rounded-md px-[0.5625rem] py-1 text-[0.6875rem] cursor-pointer font-mono border border-dim text-muted transition-all duration-200 flex-shrink-0"
                  onMouseOver={e => { e.currentTarget.style.borderColor = dangerColor + '80'; e.currentTarget.style.color = dangerColor; }}
                  onMouseOut={e => { e.currentTarget.style.borderColor = ''; e.currentTarget.style.color = ''; }}>🗑</button>
                {/* ★HINOKOが動いている時だけ出る。公開版では findHinoko が失敗するので現れない。
                       押しても描き始めず、向こうの作業台に置くだけ（主導権は人に残す）。 */}
                {/* ★渡すのは currentText ではなく finalPosText。
                       currentText は「いま見ているタブの中身」なので、
                       否定タブを開いていると同じ文が指示と避けたい物の両方に入る。 */}
                {hinoko && finalPosText && (
                  <button
                    onClick={() => {
                      sendToHinoko(finalPosText, negText || '')
                        .then(() => { setSentToHinoko(true); openHinoko(); setTimeout(() => setSentToHinoko(false), 2600); })
                        .catch(err => alert(err.message));
                    }}
                    title={lang === 'ja' ? 'この指示をHINOKOの作業台に置く（描き始めません）' : 'Send to HINOKO'}
                    style={{ background: sentToHinoko ? 'rgb(var(--c-green) / 0.13)' : 'none',
                             border: `1px solid ${sentToHinoko ? 'rgb(var(--c-green) / 0.5)' : 'rgb(var(--dim))'}`,
                             color: sentToHinoko ? 'rgb(var(--c-green))' : 'rgb(var(--muted))' }}
                    className="rounded-md px-[0.5625rem] py-1 text-[0.6875rem] cursor-pointer font-mono transition-all duration-200 flex-shrink-0">
                    {sentToHinoko ? '✓' : '🔥'}
                  </button>
                )}
                {apiConfig.apiKey && outputTab === 'positive' && (
                  <button onClick={() => { if (tagSuggestOpen) { setTagSuggestOpen(false); } else { handleTagSuggest(); setOutputExpanded(true); } }}
                    disabled={tagSuggestBusy || !posText}
                    title={lang === 'ja' ? 'AIタグ提案' : 'AI tag suggestions'}
                    style={{ background: tagSuggestOpen ? 'rgb(var(--c-green) / 0.13)' : 'none', border: `1px solid ${tagSuggestOpen ? 'rgb(var(--c-green) / 0.5)' : 'rgb(var(--dim))'}`, color: tagSuggestOpen ? 'rgb(var(--c-green))' : 'rgb(var(--muted))' }}
                    className="rounded-md px-[0.5625rem] py-1 text-[0.6875rem] cursor-pointer disabled:opacity-40 disabled:cursor-default font-mono flex-shrink-0 transition-all duration-150">
                    {tagSuggestBusy ? '🤖...' : `🤖 ${lang === 'ja' ? '提案' : 'Suggest'}`}
                  </button>
                )}
                {/* Suffix editor + AR chips */}
                {activeTool !== 'general' && (() => {
                  const sfxVal = toolSuffixes[activeTool] || '';
                  const currentAr = sfxVal.match(/--ar\s+(\S+)/)?.[1] ?? null;
                  const applyAr = (ratio) => {
                    const replaced = sfxVal.replace(/--ar\s+\S+/, `--ar ${ratio}`).trim();
                    const next = replaced.includes('--ar') ? replaced : (sfxVal ? `${sfxVal} --ar ${ratio}` : `--ar ${ratio}`);
                    setToolSuffixes(prev => ({ ...prev, [activeTool]: next }));
                  };
                  return (
                    <>
                      {editingSuffix ? (
                        <>
                          <input autoFocus value={sfxVal}
                            onChange={e => setToolSuffixes(prev => ({ ...prev, [activeTool]: e.target.value }))}
                            onKeyDown={e => { if (e.key === 'Enter' || e.key === 'Escape') setEditingSuffix(false); }}
                            placeholder="e.g. --ar 16:9 --v 8"
                            className="bg-bg rounded-[0.3125rem] text-fg text-[0.6875rem] px-[0.5625rem] py-[0.1875rem] outline-none font-mono flex-shrink-0"
                            style={{ border: '1px solid rgb(var(--c-blue) / 0.4)', width: '150px' }}
                          />
                          <button onClick={() => setEditingSuffix(false)}
                            className="bg-transparent border border-dim rounded-md text-muted px-[0.4375rem] py-1 text-[0.6875rem] cursor-pointer flex-shrink-0">✓</button>
                        </>
                      ) : (
                        <button onClick={() => setEditingSuffix(s => !s)} title={lang === 'ja' ? 'suffixを編集' : 'Edit suffix'}
                          className="rounded-md px-[0.4375rem] py-1 text-[0.625rem] font-mono cursor-pointer whitespace-nowrap flex-shrink-0"
                          style={{ background: sfxVal ? 'rgb(var(--tint-accent))' : 'transparent', border: `1px solid ${sfxVal ? 'rgb(var(--c-blue) / 0.4)' : 'rgb(var(--dim))'}`, color: sfxVal ? 'rgb(var(--c-blue))' : 'rgb(var(--muted))' }}>
                          {sfxVal ? (sfxVal.length > 16 ? sfxVal.slice(0, 16) + '…' : sfxVal) : '+ sfx'}
                        </button>
                      )}
                      {/* AR ratio quick chips — shown alongside sfx */}
                      {!editingSuffix && (
                        <div className="flex flex-shrink-0 rounded-md overflow-hidden border border-dim">
                          {['1:1', '3:2', '16:9', '9:16'].map(r => (
                            <button key={r} onClick={() => applyAr(r)}
                              className="bg-transparent border-r border-dim last:border-r-0 px-1.5 py-[0.1875rem] text-[0.5625rem] font-mono cursor-pointer whitespace-nowrap transition-colors duration-100"
                              style={{ background: currentAr === r ? 'rgb(var(--c-blue) / 0.15)' : 'transparent', color: currentAr === r ? 'rgb(var(--c-blue))' : 'rgb(var(--muted))' }}>
                              {r}
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  );
                })()}
                <div className="flex-1 min-w-0" />
                {/* Right: token count + COPY */}
                {outputTab !== 'natural' && tagCount > 0 && (
                  <span style={{ color: tokenColor, background: tokenColor + '15', border: `1px solid ${tokenColor}40` }}
                    className="text-[0.625rem] font-mono px-2 py-[0.1875rem] rounded whitespace-nowrap flex-shrink-0">
                    {tagCount}{lang === 'ja' ? 'タグ' : 't'} · {textToCopy.length}{lang === 'ja' ? '字' : 'ch'}{textToCopy.length > WARN_LEN && ' ⚠️'}
                  </span>
                )}
                <button onClick={handleCopy} disabled={!textToCopy}
                  style={{ background: copied ? goodColor + '20' : textToCopy ? 'linear-gradient(135deg,#4a6fff,#8a4fff)' : 'rgb(var(--dim))', border: `1px solid ${copied ? goodColor + '60' : 'transparent'}`, color: copied ? goodColor : textToCopy ? 'white' : 'rgb(var(--muted))', cursor: textToCopy ? 'pointer' : 'default', letterSpacing: '0.04em' }}
                  className="rounded-lg px-5 py-1.5 text-[0.8125rem] font-bold transition-all duration-200 min-w-[5.625rem] flex-shrink-0">
                  {copied ? '✓ Copied!' : '📋 COPY'}
                </button>
              </div>
            </div>
          )}

          {/* Tag suggest panel */}
          {outputExpanded && tagSuggestOpen && (
            <div className="flex-shrink-0 mb-1.5 p-2.5 rounded-lg"
              style={{ background: 'rgb(var(--c-green) / 0.04)', border: '1px solid rgb(var(--c-green) / 0.2)' }}>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[0.625rem] font-mono font-bold" style={{ color: 'rgb(var(--c-green))' }}>
                  🤖 {lang === 'ja' ? 'AIタグ提案' : 'AI Tag Suggestions'}
                </span>
                <button onClick={() => setTagSuggestOpen(false)}
                  className="text-[0.625rem] font-mono text-muted cursor-pointer bg-transparent border-none">✕</button>
              </div>
              {tagSuggestError && (
                <div className="text-[0.6875rem] font-mono text-red-400 mb-1.5">{tagSuggestError}</div>
              )}
              <div className="flex flex-col gap-[0.3125rem]">
                {tagSuggestions.map((s, i) => {
                  const block = blocks.find(b => b.id === s.block);
                  return (
                    <div key={i} className="flex items-center gap-2 bg-surface rounded-md px-2.5 py-[0.4375rem]">
                      <div className="flex-1 min-w-0">
                        <span className="text-[0.6875rem] font-mono text-fg font-bold">{s.tag}</span>
                        <span className="text-[0.625rem] font-mono text-dim ml-[0.4375rem]">→ {block?.name ?? s.block}</span>
                        <div className="text-[0.625rem] font-mono text-muted mt-[0.0625rem]">{s.reason}</div>
                      </div>
                      <button
                        onClick={() => {
                          if (!block) return;
                          updateBlock(block.id, { text: appendTag(block.text, s.tag, '1.0'), enabled: true });
                          setTagSuggestions(prev => prev.filter((_, j) => j !== i));
                        }}
                        disabled={!block}
                        className="rounded-[0.3125rem] px-[0.5625rem] py-1 text-[0.625rem] font-mono cursor-pointer disabled:opacity-40 flex-shrink-0 border-none text-white"
                        style={{ background: 'rgb(var(--c-green) / 0.8)' }}>
                        + {lang === 'ja' ? '追加' : 'Add'}
                      </button>
                    </div>
                  );
                })}
                {tagSuggestions.length === 0 && !tagSuggestError && (
                  <div className="text-[0.6875rem] font-mono text-muted text-center py-1">
                    {lang === 'ja' ? 'すべて追加しました' : 'All suggestions added'}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* Analyze panel */}
          {outputExpanded && analyzeOpen && (
            <div className="flex-shrink-0 mb-1.5 p-2 rounded-[0.4375rem]"
              style={{ background: 'rgb(var(--c-teal) / 0.05)', border: '1px solid rgb(var(--c-teal) / 0.2)' }}>
              {/* Header row */}
              <div className="flex items-center gap-2 mb-[0.3125rem]">
                <span className="text-[0.625rem] font-mono font-bold" style={{ color: 'rgb(var(--c-teal))' }}>◎ {lang === 'ja' ? 'プロンプト逆解析' : 'Prompt Analyze'}</span>
                {analyzeText && (() => {
                  const newCount = blocks.filter(b => !b.locked && b.id !== 'negative').reduce(
                    (s, b) => s + (b.cats?.flatMap(c => c.t).filter(t => hasTag(analyzeText, t.en) && !hasTag(b.text, t.en)).length || 0), 0
                  );
                  return (
                    <>
                      <span className="text-[0.625rem] font-mono text-muted">— {newCount}{lang === 'ja' ? '件を追加可能' : ' new'}</span>
                      {newCount > 0 && (
                        <button
                          onClick={applyAllAnalyzed}
                          style={{ background: 'rgb(var(--c-teal) / 0.15)', border: '1px solid rgb(var(--c-teal) / 0.4)', color: 'rgb(var(--c-teal))' }}
                          className="text-[0.625rem] font-mono cursor-pointer rounded-md px-[0.4375rem] py-[0.1875rem]">
                          ⊕ {lang === 'ja' ? '一括追加' : 'Apply all'}
                        </button>
                      )}
                    </>
                  );
                })()}
                <button onClick={() => { setAnalyzeText(''); setAnalyzeOpen(false); }}
                  className="ml-auto text-[0.625rem] text-muted cursor-pointer bg-transparent border-none">✕ {lang === 'ja' ? '閉じる' : 'Close'}</button>
              </div>
              {/* Paste area */}
              <textarea
                value={analyzeText}
                onChange={e => setAnalyzeText(e.target.value)}
                placeholder={lang === 'ja' ? 'プロンプトをここに貼り付け → 一致するタグが緑でハイライトされます' : 'Paste a prompt here → matching tags are highlighted green in the blocks above'}
                className="w-full bg-bg border border-dim rounded-[0.3125rem] text-fg text-[0.6875rem] font-mono px-[0.5625rem] py-1.5 outline-none resize-none"
                style={{ minHeight: '3.375rem' }}
              />
              {/* Unrecognized tags */}
              {analyzeText && (() => {
                const normSeg = s => s.trim().replace(/^\((.+?)(?::\d[\d.]*)?[\)]+$/, '$1').replace(/^\[(.+?)\]$/, '$1').trim().toLowerCase();
                const allKnown = new Set(blocks.flatMap(b => b.cats?.flatMap(c => c.t.map(t => t.en.toLowerCase())) || []));
                const unknown = [...new Set(analyzeText.split(',').map(normSeg).filter(e => e && !allKnown.has(e)))];
                if (unknown.length === 0) return null;
                return (
                  <div className="mt-1.5">
                    <span className="text-[0.5625rem] font-mono text-muted">
                      {lang === 'ja' ? `未認識タグ: ${unknown.length}件` : `Unrecognized: ${unknown.length}`}
                    </span>
                    <div className="flex flex-wrap gap-1 mt-0.5">
                      {unknown.map((t, i) => (
                        <span key={i} className="text-[0.5625rem] font-mono px-1.5 py-[0.0625rem] rounded border border-dim text-muted">{t}</span>
                      ))}
                    </div>
                  </div>
                );
              })()}
            </div>
          )}

          {/* Balance Meter */}
          {outputExpanded && totalTags > 0 && outputTab === 'positive' && (
            <div className="flex-shrink-0 mb-1.5">
              <div className="flex h-1.5 rounded-full overflow-hidden gap-[0.0625rem]" title={lang === 'ja' ? 'ブロック別タグ配分' : 'Tag distribution by block'}>
                {balanceBlocks.map(b => (
                  <div key={b.id} style={{ background: b.color, flex: countTags(b.text) / totalTags }}
                    title={`${lang === 'ja' ? b.name : b.nameEn}: ${countTags(b.text)}${lang === 'ja' ? 'タグ' : 't'}`}
                    className="h-full min-w-[0.1875rem] opacity-80" />
                ))}
              </div>
              <div className="flex gap-1.5 flex-wrap mt-[0.1875rem]">
                {balanceBlocks.map(b => (
                  <span key={b.id} style={{ color: blockTextColor(b) }} className="text-[0.625rem] font-mono font-semibold">
                    {b.icon}{countTags(b.text)}
                  </span>
                ))}
              </div>
            </div>
          )}

          {outputExpanded && conflicts.length > 0 && outputTab === 'positive' && (
            <div className="flex-shrink-0 mb-1.5 px-2.5 py-1.5 bg-tint-warn border border-warn/30 rounded-[0.4375rem] flex items-center gap-2 flex-wrap">
              <span className="text-warn-text text-[0.625rem] font-bold flex-shrink-0">⚠️ {lang === 'ja' ? '矛盾の可能性' : 'Possible conflict'}</span>
              {conflicts.map((c, i) => (
                <span key={i} className={`text-[0.625rem] font-mono px-[0.4375rem] py-0.5 rounded ${(c.level ?? 'error') === 'warn' ? 'text-warn-text/50 bg-tint-warn-tag/50' : 'text-warn-text/80 bg-tint-warn-tag'}`}>
                  {(c.level ?? 'error') === 'warn' ? '〜 ' : ''}{lang === 'ja' ? c.ja : c.en}
                </span>
              ))}
            </div>
          )}
          {/* Variation panel */}
          {outputExpanded && variationsOpen && variations.length > 0 && outputTab === 'positive' && (
            <div className="flex-shrink-0 mb-1.5 bg-bg border border-linebright rounded-lg overflow-hidden">
              <div className="flex items-center justify-between px-3 py-1.5 border-b border-line">
                <div className="flex items-center gap-1.5">
                  <span className="text-[0.625rem] font-mono text-muted">🔀 {lang === 'ja' ? `バリエーション (${variations.length}種)` : `Variations (${variations.length})`}</span>
                  {/* Source indicator */}
                  <span className="text-[0.5625rem] font-mono px-[0.3125rem] py-[0.0625rem] rounded-[0.1875rem]"
                    style={varSource === 'original'
                      ? { background: 'rgb(var(--surface-alt))', color: 'rgb(var(--muted))' }
                      : { background: 'rgb(var(--c-blue) / 0.15)', color: 'rgb(var(--c-blue))' }}>
                    {varSource === 'original' ? `🏠 ${lang === 'ja' ? 'オリジナル' : 'Original'}` : `🎲${parseInt(varSource.slice(3)) + 1} ${lang === 'ja' ? '編集中' : 'Editing'}`}
                  </span>
                </div>
                <div className="flex gap-1.5 items-center">
                  {varSource !== 'original' && varBuffers.original && (
                    <button onClick={restoreOriginal}
                      className="text-[0.5625rem] font-mono cursor-pointer border border-dim rounded px-1.5 py-[0.0625rem] text-muted">
                      🏠 {lang === 'ja' ? '戻す' : 'Restore'}
                    </button>
                  )}
                  <button onClick={startVariations} className="text-accent text-[0.625rem] font-mono cursor-pointer border border-[#4a6fff50] rounded px-[0.4375rem] py-[0.0625rem]">↻ {lang === 'ja' ? '再生成' : 'Re-roll'}</button>
                  <button onClick={() => setVariationsOpen(false)} className="text-muted text-[0.625rem] cursor-pointer">✕</button>
                </div>
              </div>
              <div className="divide-y divide-line max-h-[15rem] overflow-y-auto">
                {variations.map((v, i) => {
                  const isNat = varNatSet.has(i);
                  const natText = naturalLang === 'ja' ? toNaturalJa(v.blocks) : toNaturalEn(v.blocks);
                  const natColor = theme === 'dark' ? '#34d399' : '#0a7a4a';
                  const isActive = varSource === `var${i}`;
                  return (
                    <div key={i} className="flex gap-2 items-start px-3 py-[0.4375rem]"
                      style={isActive ? { background: 'rgb(var(--c-blue) / 0.06)' } : undefined}>
                      <span className="text-muted text-[0.625rem] font-mono font-semibold flex-shrink-0 mt-0.5">{i + 1}</span>
                      <span className={`text-[0.6875rem] flex-1 break-words leading-[1.6] select-all ${isNat ? 'font-sans' : 'font-mono break-all text-prompt'}`}
                        style={isNat ? { color: natColor } : undefined}>
                        {isNat ? natText : v.prompt}
                      </span>
                      <div className="flex gap-[0.3125rem] flex-shrink-0 items-center">
                        {/* Apply to main */}
                        <button onClick={() => applyVariation(i)}
                          className="rounded px-1.5 py-0.5 text-[0.5625rem] font-mono cursor-pointer border"
                          style={isActive
                            ? { background: 'rgb(var(--c-blue) / 0.15)', borderColor: 'rgb(var(--c-blue) / 0.5)', color: 'rgb(var(--c-blue))' }
                            : { background: 'transparent', borderColor: 'rgb(var(--dim))', color: 'rgb(var(--muted))' }}>
                          {isActive ? (lang === 'ja' ? '✏️ 編集中' : '✏️ Editing') : (lang === 'ja' ? '→ 適用' : '→ Apply')}
                        </button>
                        <button onClick={() => toggleVarNat(i)}
                          className="rounded px-1.5 py-0.5 text-[0.5625rem] font-mono cursor-pointer border"
                          style={isNat
                            ? { background: natColor + '20', borderColor: natColor + '60', color: natColor }
                            : { background: 'transparent', borderColor: 'rgb(var(--dim))', color: 'rgb(var(--muted))' }}>
                          {isNat ? '📝' : '🗣'}
                        </button>
                        <button onClick={() => copyVariation(v.prompt, i)}
                          style={{ background: varCopied === i ? goodColor + '20' : 'linear-gradient(135deg,#4a6fff,#8a4fff)', color: varCopied === i ? goodColor : 'white' }}
                          className="rounded-[0.3125rem] px-2 py-0.5 text-[0.625rem] font-bold cursor-pointer border-none">
                          {varCopied === i ? '✓' : '📋'}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {outputExpanded && aiError && outputTab === 'natural' && (
            <div className="flex-shrink-0 mb-[0.3125rem] px-2.5 py-1.5 rounded-[0.4375rem] text-[0.6875rem] font-mono text-red-400 bg-red-400/10 border border-red-400/30">
              ⚠ {aiError}
            </div>
          )}
          {outputExpanded && (outputEditMode && outputTab !== 'natural' ? (
            <textarea
              value={copyDraft.text}
              onChange={e => setCopyDraft({ ...copyDraft, text: e.target.value })}
              style={{ border: `2px solid ${warnColor}60` }}
              className="flex-1 min-h-[2.625rem] bg-bg rounded-lg px-3 py-[0.5625rem] text-xs font-mono leading-[1.65] break-all text-prompt outline-none resize-none"
              autoFocus
              placeholder={lang === 'ja' ? 'テキストを手直ししてからコピー...' : 'Edit text then copy...'}
            />
          ) : (
            <div style={{
                border: `1px solid ${outputTab === 'natural' ? (theme === 'dark' ? '#34d39940' : '#0a7a4a40') : outputTab === 'positive' ? 'rgb(var(--output-border))' : 'rgb(var(--tint-danger))'}`,
                color: outputTab === 'natural' ? (theme === 'dark' ? '#34d399' : '#0a7a4a') : undefined,
              }}
              className={`flex-1 min-h-[2.625rem] overflow-y-auto bg-bg rounded-lg px-3 py-[0.5625rem] leading-[1.75] break-words select-all ${outputTab === 'natural' ? 'text-[0.8125rem] font-sans' : 'text-xs font-mono break-all'} ${currentText ? outputTab === 'positive' ? 'text-prompt' : outputTab === 'natural' ? '' : 'text-danger' : 'text-muted'}`}>
              {currentText || (outputTab === 'positive' ? (lang === 'ja' ? '← ブロックを有効にしてタグをクリック' : '← Enable blocks and click tags') : outputTab === 'natural' ? (lang === 'ja' ? '← ブロックにタグを追加すると自然文が生成されます' : '← Add tags to blocks to generate natural language') : (lang === 'ja' ? '← ネガティブブロックにタグを追加' : '← Add tags to Negative block'))}
            </div>
          ))}
        </div>
      </div>}

      {/* ── MODALS ── */}
      {charListOpen && <CharListModal open={charListOpen} onClose={() => setCharListOpen(false)} characters={characters} activeCharId={activeCharId} lang={lang} onSelect={id => { setActiveCharId(id); setCharPanelOpen(true); scrollCharBarToActive(id); }} onReorder={handleCharReorder} />}
      {libraryOpen && <LibraryModal characters={characters} activeCharId={activeCharId} lang={lang} onClose={() => setLibraryOpen(false)}
        onActivate={id => { setActiveCharId(id); setCharPanelOpen(true); }}
        onArchive={archiveCharacter}
        onDelete={deleteCharacter}
        onSetFolder={setCharFolder} />}
      {historyOpen && <HistoryModal history={history} lang={lang} onClose={() => setHistoryOpen(false)} onRestore={restoreFromHistory} onDelete={id => setHistory(prev => prev.filter(h => h.id !== id))} />}
      {naturalToTagsOpen && <NaturalToTagsModal lang={lang} apiConfig={apiConfig} blocks={blocks} onAddTags={handleAddTagsFromNatural} onClose={() => setNaturalToTagsOpen(false)} initialTab={naturalToTagsTab} />}
      {templateOpen && <TemplateModal lang={lang} isMobile={isMobile} onApply={applyTemplate} onClose={() => setTemplateOpen(false)}
        hasBase={!!activeChar?.tmplBase} baseSavedAt={activeChar?.tmplBase?.savedAt}
        onRestoreBase={restoreTemplateBase} onSaveBase={saveTemplateBase} />}
      {colorPickerOpen && <ColorPickerModal lang={lang} onApply={applyColorTag} onClose={() => setColorPickerOpen(false)} defaultTarget={colorPickerDefaultTarget} allowedTargets={colorPickerAllowedTargets} blockText={colorPickerBlockText} />}
      {featureMakerOpen && <FeatureMakerModal lang={lang} blocks={blocks} onApply={applyFeatureTag} onClose={() => setFeatureMakerOpen(false)} filterBlockId={featureMakerFilterBlock} />}
      {materialMakerOpen && <MaterialMakerModal lang={lang} blocks={blocks} onApply={applyMaterialTag} onClose={() => setMaterialMakerOpen(false)} />}
      {cutoutMakerOpen && <GroupMakerModal lang={lang} blocks={blocks} config={CUTOUT_MAKER} onApply={(pairs) => { applyMakerTagPairs(pairs, '✂️'); setCutoutMakerOpen(false); }} onClose={() => setCutoutMakerOpen(false)} />}
      {asymMakerOpen && <GroupMakerModal lang={lang} blocks={blocks} config={ASYM_MAKER} onApply={(pairs) => { applyMakerTagPairs(pairs, '🌓'); setAsymMakerOpen(false); }} onClose={() => setAsymMakerOpen(false)} />}
      {sceneOpen && <SceneComposeModal characters={characters} lang={lang} activeTool={activeTool} theme={theme} hinoko={hinoko} onClose={() => setSceneOpen(false)} defaultQuality={blocks.find(b => b.id === 'quality')?.text || ''} />}
      {supportOpen && <SupportModal lang={lang} isMobile={isMobile} onClose={() => setSupportOpen(false)} />}
      {settingsOpen && <SettingsModal lang={lang} isMobile={isMobile} defaultTab={settingsTab} onClose={() => { setSettingsOpen(false); setSettingsTab('shortcuts'); }}
        hiddenBlockIds={hiddenBlockIds} allBlocks={blocks}
        onRestoreBlock={blockId => toggleHideBlock(blockId)}
        onRestoreAllBlocks={() => updateChar(activeCharId, { hiddenBlocks: [] })}
        theme={theme} onToggleTheme={() => setTheme(t => t === 'dark' ? 'light' : 'dark')}
        viewMode={viewMode} onSetViewMode={setViewMode}
        onToggleLang={() => setLang(l => l === 'ja' ? 'en' : 'ja')}
        onShowWelcome={reshowWelcome}
        apiConfig={apiConfig} onSaveApiConfig={saveApiConfig}
        user={user} onDeleteCloud={handleDeleteCloud} />}
      {paletteOpen && <CommandPalette commands={paletteCommands} lang={lang} onClose={() => setPaletteOpen(false)} />}

      {/* ── THUMBNAIL PREVIEW MODAL ── */}
      {thumbPreview && (
        <div
          className="fixed inset-0 z-[600] flex items-center justify-center"
          style={{ background: 'rgba(0,0,0,0.85)' }}
          onClick={() => setThumbPreview(null)}
        >
          <img
            src={thumbPreview}
            alt="preview"
            className="max-w-[90vw] max-h-[88vh] rounded-xl shadow-2xl object-contain"
          />
          <button
            onClick={() => setThumbPreview(null)}
            className="absolute top-4 right-4 bg-surface border border-dim rounded-full w-8 h-8 flex items-center justify-center text-muted cursor-pointer text-sm leading-none"
          >✕</button>
        </div>
      )}

      {/* ── SAVE TOAST ── */}
      {(savedCurrentEdit || saveFailed) && (
        <div className={`fixed z-[500] flex justify-center pointer-events-none ${saveFailed ? "top-[6rem] left-0 right-0" : "bottom-3 right-1"}`}>
          <div key={saveFailed ? 'err' : 'saved'} role={saveFailed ? 'alert' : 'status'}
            className="mx-3 px-3.5 py-[0.4375rem] rounded-[1.25rem] text-center text-xs font-semibold shadow-lg"
            style={{
              animation: savedCurrentEdit ? 'loom-toast-full 2.6s ease-out forwards' : undefined,
              background: 'rgb(var(--surface))',
              border: `1px solid ${savedCurrentEdit ? goodColor + '50' : 'rgb(var(--c-red) / 0.4)'}`,
              color: savedCurrentEdit ? 'rgb(var(--good-text))' : 'rgb(var(--c-red))',
              backdropFilter: 'blur(8px)',
            }}>
            {savedCurrentEdit
              ? `💾 ${lang === 'ja' ? '保存済み' : 'Saved'}`
              : (lang === 'ja' ? 'この端末に保存できませんでした。閉じる前に「バックアップ」からキャラを保存してください。'
                               : 'Couldn’t save on this device. Use Backup to export your character before closing.')}
          </div>
        </div>
      )}

      {/* ── Stacked toast container (bottom-right) ── */}
      <div
        className="fixed z-[500] right-4 flex flex-col-reverse gap-2"
        style={{ bottom: (outputExpanded ? outputHeight : 80) + 12 }}
      >
        {badShare && (
          <div role="alert" className="flex gap-2 bg-surface border border-line rounded-lg shadow-xl px-3 py-2 text-fg text-xs max-w-[17.5rem]">
            {lang === 'ja' ? '共有リンクを読み込めませんでした。端末のデータで続けられます。' : 'Could not open this link. You can keep editing your local data.'}
            <button onClick={() => setBadShare(false)} aria-label={lang === 'ja' ? '閉じる' : 'Dismiss'}>×</button>
          </div>
        )}
        {clipboardResult?.error && (
          <div role="alert" className="bg-surface border border-line rounded-lg shadow-xl px-3 py-2 text-fg text-xs max-w-[17.5rem]">
            {clipboardResult.error === 'length'
              ? (lang === 'ja' ? '共有リンクには長すぎます。バックアップで書き出してください。' : 'Too long for a share link. Export a backup instead.')
              : (lang === 'ja' ? 'コピーできませんでした。ブラウザーのクリップボードの許可を確認してください。' : 'Copy failed. Check clipboard permission in your browser.')}
          </div>
        )}
        {/* Template undo snackbar */}
        {templateUndoBuf && (
          <div className="bg-surface border border-accent/40 rounded-[0.625rem] shadow-xl px-4 py-3 text-[0.6875rem] font-mono max-w-[17.5rem]">
            <div className="flex items-center gap-3">
              <span className="text-fg flex-1">{lang === 'ja' ? '✦ テンプレートを適用しました' : '✦ Template applied'}</span>
              <button
                onClick={undoTemplate}
                className="border border-accent/60 rounded-md px-2.5 py-1 text-accent text-[0.625rem] font-bold cursor-pointer bg-transparent whitespace-nowrap"
              >
                {lang === 'ja' ? '元に戻す' : 'Undo'}
              </button>
              <button onClick={() => { clearTimeout(templateUndoTimerRef.current); setTemplateUndoBuf(null); }} className="text-muted cursor-pointer bg-transparent border-none text-[0.6875rem] leading-none p-0">×</button>
            </div>
            {templateUndoBuf.mutedCount > 0 && (
              <div className="mt-1 text-[0.5625rem] font-mono text-muted">
                {lang === 'ja'
                  ? `🔇 ${templateUndoBuf.mutedCount}ブロックを一時OFF（タグは保持・スイッチかベース復帰で戻せます）`
                  : `🔇 ${templateUndoBuf.mutedCount} block(s) muted (tags kept — re-enable via toggle or base restore)`}
              </div>
            )}
            {(lang === 'ja' ? templateUndoBuf.negHintJa : templateUndoBuf.negHintEn) && (
              <div className="mt-1.5 text-[0.5625rem] font-mono leading-[1.5] px-1.5 py-[0.1875rem] rounded"
                style={{ background: 'rgb(var(--c-blue) / 0.08)', color: 'rgb(var(--c-blue))', border: '1px solid rgb(var(--c-blue) / 0.25)' }}>
                💡 {lang === 'ja' ? `ネガ推奨: ${templateUndoBuf.negHintJa}` : `Neg hint: ${templateUndoBuf.negHintEn}`}
              </div>
            )}
          </div>
        )}

        {/* Color Maker toast */}
        {colorToast && (
          <div
            className="bg-surface border rounded-[0.625rem] shadow-xl px-4 py-3 text-[0.6875rem] font-mono max-w-[17.5rem]"
            style={{ borderColor: 'rgb(var(--c-purple) / 0.4)' }}
          >
            <div className="font-bold" style={{ color: 'rgb(var(--c-purple))' }}>{colorToast.msg}</div>
          </div>
        )}

        {/* Data size warning toast */}
        {dataSizeToast && (
          <div
            className="bg-surface border rounded-[0.625rem] shadow-xl px-4 py-3 text-[0.6875rem] font-mono max-w-[17.5rem]"
            style={{ borderColor: 'rgb(var(--c-orange, var(--c-warn)) / 0.5)' }}
          >
            <div className="font-bold mb-1" style={{ color: 'rgb(var(--warn-text, var(--c-orange)))' }}>
              ⚠ {lang === 'ja' ? 'データが大きすぎます' : 'Data too large'}
            </div>
            <div className="text-muted leading-[1.55]">
              {lang === 'ja'
                ? 'クラウド同期できませんでした。プロンプトログを削除してデータを減らしてください。'
                : 'Cloud sync failed. Delete some prompt log entries to reduce data size.'}
            </div>
          </div>
        )}

        {/* Auto-log toast */}
        {autoLogToast && (
          <div
            className="bg-surface border rounded-[0.625rem] shadow-xl px-4 py-3 text-[0.6875rem] font-mono max-w-[17.5rem]"
            style={{ borderColor: autoLogToast === 'full' ? 'rgb(var(--c-red) / 0.4)' : 'rgb(var(--c-blue) / 0.4)' }}
          >
            <div className="font-bold" style={{ color: autoLogToast === 'full' ? 'rgb(var(--c-red))' : 'rgb(var(--c-blue))' }}>
              {autoLogToast === 'full'
                ? (lang === 'ja' ? '⚠ ログが100件に達しています。手動で削除してください。' : '⚠ Log full (100 entries). Delete old entries first.')
                : (lang === 'ja' ? '📝 プロンプトログに自動記録しました' : '📝 Auto-saved to Prompt Log')}
            </div>
          </div>
        )}

        {/* Import success toast */}
        {importToast && (
          <div
            className="bg-surface border rounded-[0.625rem] shadow-xl px-4 py-3 text-[0.6875rem] font-mono max-w-[16.25rem]"
            style={{ borderColor: 'rgb(var(--c-teal) / 0.5)' }}
          >
            <div className="font-bold" style={{ color: 'rgb(var(--c-teal))' }}>
              ✓ {lang === 'ja' ? `「${importToast.name}」を追加しました` : `"${importToast.name}" added`}
            </div>
          </div>
        )}

        {/* Sync error toast */}
        {syncErrToast && user && (
          <div className="bg-surface border border-red-400/50 rounded-[0.625rem] shadow-xl px-4 py-3 text-[0.6875rem] font-mono max-w-[15rem]">
            <div className="font-bold mb-1" style={{ color: 'rgb(var(--c-red))' }}>
              ⚠ {lang === 'ja' ? '同期に失敗しました' : 'Sync failed'}
            </div>
            <div className="text-muted leading-[1.55]">
              {syncErrCode === 'resource-exhausted'
                ? (lang === 'ja' ? 'Firebaseの無料枠上限に達した可能性があります（日本時間09:00リセット）。' : 'Firebase free quota may be exceeded (resets at 09:00 JST).')
                : syncErrCode === 'permission-denied'
                ? (lang === 'ja' ? 'Firestoreのアクセス権限エラーです。ログインし直してみてください。' : 'Firestore permission denied. Try signing out and back in.')
                : syncErrCode === 'unauthenticated'
                ? (lang === 'ja' ? '認証が切れています。ログインし直してください。' : 'Authentication expired. Please sign in again.')
                : (lang === 'ja' ? 'ネットワークを確認してください。データはこの端末に保存されています。' : 'Check your network. Data is saved locally on this device.')}
              {syncErrCode && <span className="block mt-1 opacity-50 text-[0.6rem]">{syncErrCode}</span>}
            </div>
            <button
              onClick={() => setSyncErrToast(false)}
              className="mt-2 text-muted cursor-pointer bg-transparent border-none text-[0.625rem] p-0"
            >
              {lang === 'ja' ? '閉じる' : 'Dismiss'}
            </button>
          </div>
        )}
      </div>

      {showWelcome && loaded && (
        <WelcomeHint
          lang={lang}
          theme={theme}
          onSetLang={setLang}
          onSetTheme={setTheme}
          onDismiss={dismissWelcome}
          onOpenGuide={() => { setSettingsTab('guide'); dismissWelcome(); setSettingsOpen(true); }}
          onOpenSettings={() => { setSettingsTab('api'); dismissWelcome(); setSettingsOpen(true); }}
        />
      )}
      {globalSearchOpen && <GlobalTagSearch
        visibleBlocks={visibleBlocks}
        onJump={jumpToBlock}
        onClose={() => setGlobalSearchOpen(false)}
        blocks={blocks}
        lang={lang}
        onToggleTag={handleGlobalTagToggle}
      />}
    </div>
  );
}
