import { useState, useEffect, useLayoutEffect, useRef } from "react";
import { pushToCloud, pullFromCloud, deleteFromCloud, mergeCharacters, mergeTombs } from "../sync/firestore.js";

export function useCloudSync({
  user, signInWithGoogle, loaded,
  characters, orderUpdatedAt, settingsUpdatedAt,
  deletedChars, setDeletedChars,
  setCharacters, setOrderUpdatedAt, setSettingsUpdatedAt,
  theme, lang, viewMode, activeTool, toolSuffixes, history,
  setTheme, setLang, setViewMode, setActiveTool, setToolSuffixes, setHistory,
}) {
  const [syncStatus, setSyncStatus] = useState('');
  const [syncErrToast, setSyncErrToast] = useState(false);
  const [syncErrCode, setSyncErrCode] = useState('');
  const [dataSizeToast, setDataSizeToast] = useState(false);
  const cloudPushTimer = useRef(null);
  const pullRequest = useRef(null);
  const [ready, setReady] = useState(null);
  const needsRead = useRef(true);
  const deleteRequest = useRef(null);
  const unchanged = useRef(null);
  const lastCloudPullAt = useRef(0);
  // 初回の既定値は編集ではない。別端末で保存した設定の時刻を追い越さない。
  const isApplyingRemoteSettings = useRef(true);
  const hasPendingPush = useRef(false);

  // 遅れて返った結果を取り込む直前に、確定済みの最新編集と照らし合わせる。
  const liveRef = useRef(null);
  useLayoutEffect(() => {
    liveRef.current = { user, orderUpdatedAt, settingsUpdatedAt, characters, deletedChars,
      theme, lang, viewMode, activeTool, toolSuffixes, history };
  });

  useEffect(() => {
    if (syncStatus !== 'error') return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSyncErrToast(true);
    const t = setTimeout(() => setSyncErrToast(false), 7000);
    return () => clearTimeout(t);
  }, [syncStatus]);

  // Bump settingsUpdatedAt on user-driven setting changes (skip when applying remote)
  useEffect(() => {
    if (!loaded) return;
    if (isApplyingRemoteSettings.current) { isApplyingRemoteSettings.current = false; return; }
    setSettingsUpdatedAt(Date.now());
  }, [theme, lang, viewMode, activeTool, toolSuffixes, history, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Pull logic ──────────────────────────────────────────────────────────────
  // force=true bypasses the 30s throttle (for the manual "sync now" button).
  const execPull = async (force = false) => {
    const { user: u } = liveRef.current;
    if (!u || pullRequest.current || deleteRequest.current) return;
    const before = liveRef.current;
    if (!force && !needsRead.current && Date.now() - lastCloudPullAt.current < 30_000) return;
    clearTimeout(cloudPushTimer.current);
    const request = pullRequest.current = {};
    needsRead.current = true;
    setReady(null);
    setSyncStatus('syncing');
    try {
      const remote = await pullFromCloud(u.uid);
      if (pullRequest.current !== request || liveRef.current.user?.uid !== u.uid) return;
      const { orderUpdatedAt: oAt, settingsUpdatedAt: sAt, deletedChars: dl } = liveRef.current;
      lastCloudPullAt.current = Date.now();
      if (remote) {
        // 墓標を先に合流させ、そのうえでキャラをマージ（削除の復活防止）
        const tombs = mergeTombs(dl, remote.deletedChars);
        setDeletedChars(tombs);
        setCharacters(prev => mergeCharacters(prev, remote.characters, remote.characterOrder, oAt, remote.orderUpdatedAt, tombs));
        if ((remote.orderUpdatedAt ?? 0) > oAt) setOrderUpdatedAt(remote.orderUpdatedAt);
        if (remote.settings && (remote.settingsUpdatedAt ?? 0) > sAt) {
          isApplyingRemoteSettings.current = true;
          const s = remote.settings;
          if (s.theme) setTheme(s.theme);
          if (s.lang) setLang(s.lang);
          if (s.viewMode) setViewMode(s.viewMode);
          if (s.activeTool) setActiveTool(s.activeTool);
          if (s.toolSuffixes) setToolSuffixes(s.toolSuffixes);
          if (s.history) setHistory(s.history);
          setSettingsUpdatedAt(remote.settingsUpdatedAt);
        }
      }
      // 「保存なし」と返っただけで、削除されたクラウド側に同じデータを作り直さない。
      unchanged.current = remote || hasPendingPush.current ? null : (unchanged.current ?? before);
      needsRead.current = false;
      setReady({ uid: u.uid });
      setSyncErrToast(false);
      // 実際に書き込むまでは「保存済み」と表示しない。
      setSyncStatus(remote || hasPendingPush.current ? 'syncing' : '');
    } catch (error) {
      if (pullRequest.current !== request || liveRef.current.user?.uid !== u.uid) return;
      // 読み直しに成功した時点で、失敗中の編集を「元からあった内容」に含めない。
      unchanged.current ??= before;
      setSyncErrCode(error?.code ?? 'read-failed');
      setSyncStatus('error');
    } finally {
      if (pullRequest.current === request) pullRequest.current = null;
    }
  };

  // Pull on login
  useEffect(() => {
    if (!user || !loaded) return;
    execPull(true);
    return () => {
      pullRequest.current = null;
      deleteRequest.current = null;
      unchanged.current = null;
      needsRead.current = true;
      hasPendingPush.current = false;
      clearTimeout(cloudPushTimer.current);
    };
  }, [user?.uid, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // Pull on tab/PWA foreground (Page Visibility API), throttled to 30s
  useEffect(() => {
    if (!user || !loaded) return;
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible') return;
      execPull(); // throttle checked inside execPull
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [user?.uid, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Push logic ──────────────────────────────────────────────────────────────
  const execPush = async () => {
    const { user: u, characters: chars, orderUpdatedAt: oAt, settingsUpdatedAt: sAt, deletedChars: dl,
            theme: t, lang: l, viewMode: vm, activeTool: at, toolSuffixes: ts, history: h } = liveRef.current;
    if (!u || needsRead.current || pullRequest.current) return;
    setSyncStatus('syncing');
    const result = await pushToCloud(u.uid, chars, oAt, { theme: t, lang: l, viewMode: vm, activeTool: at, toolSuffixes: ts, history: h }, sAt, dl);
    if (liveRef.current.user?.uid !== u.uid || needsRead.current) return;
    setSyncStatus(result.ok ? 'synced' : 'error');
    hasPendingPush.current = !result.ok;
    if (!result.ok) setSyncErrCode(result.code ?? '');
    if (!result.ok && result.tooBig) { setDataSizeToast(true); setTimeout(() => setDataSizeToast(false), 6000); }
  };

  // Debounced push on data change (3 s delay)
  useEffect(() => {
    if (!user || !loaded || ready?.uid !== user.uid || needsRead.current) return;
    const initial = unchanged.current;
    if (initial && characters === initial.characters && orderUpdatedAt === initial.orderUpdatedAt &&
      settingsUpdatedAt === initial.settingsUpdatedAt && deletedChars === initial.deletedChars) return;
    unchanged.current = null;
    hasPendingPush.current = true;
    const timer = setTimeout(execPush, 3000);
    cloudPushTimer.current = timer;
    return () => clearTimeout(timer);
  }, [characters, orderUpdatedAt, settingsUpdatedAt, deletedChars, user, loaded, ready]);

  // Online recovery: retry failed push when connection is restored
  useEffect(() => {
    if (!user || !loaded) return;
    const handleOnline = () => {
      // 回線復帰時はサーバー側の変更を読み直してから送る。
      if (needsRead.current || hasPendingPush.current) execPull(true);
    };
    window.addEventListener('online', handleOnline);
    return () => window.removeEventListener('online', handleOnline);
  }, [user?.uid, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSignIn = async () => {
    try { await signInWithGoogle(); }
    catch (e) { if (e.code !== 'auth/popup-closed-by-user') console.error(e); }
  };

  // Exposed for the "sync now" button — bypasses the 30s throttle
  const handleForcePull = () => execPull(true);

  const markRemoteApply = () => { isApplyingRemoteSettings.current = true; };

  const handleDeleteCloud = async () => {
    const { user: u } = liveRef.current;
    if (!u || deleteRequest.current) return { ok: false };
    const request = deleteRequest.current = {};
    clearTimeout(cloudPushTimer.current);
    pullRequest.current = null;
    needsRead.current = true;
    setReady(null);
    setSyncStatus('syncing');
    const result = await deleteFromCloud(u.uid);
    if (deleteRequest.current !== request || liveRef.current.user?.uid !== u.uid) return result;
    deleteRequest.current = null;
    if (result.ok) {
      hasPendingPush.current = false;
      unchanged.current = liveRef.current;
      needsRead.current = false;
      setReady({ uid: u.uid });
    }
    setSyncStatus(result.ok ? '' : 'error');
    return result;
  };

  return { syncStatus, syncErrToast, setSyncErrToast, syncErrCode, dataSizeToast, handleSignIn, handleForcePull, handleDeleteCloud, markRemoteApply };
}
