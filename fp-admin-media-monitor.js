/* ============================================================================
   FASAL PANNA v65.0 — ADMIN CLOUD MEDIA & 200 MB QUOTA MONITOR
   For admin.fasalpanna.in (Netlify) & fasalpanna.in/admin
   - Mode 1 (Inline): Renders full dashboard inside #fpAdminMediaMonitorHost
   - Mode 2 (Plug-in): Injects floating launcher + drawer into any admin.html
   - Dual Telemetry: <15ms Postgres RPC (fp_get_media_storage_report) +
     Automatic Zero-SQL Storage REST Fallback (/storage/v1/object/list)
   ============================================================================ */
(function initFasalPannaAdminMediaMonitor() {
  if (window.FPAdminMediaMonitor) return;

  const DEFAULT_GAS_URL = "https://script.google.com/macros/s/AKfycbwow0ofQubZ8WcclrPQUsCYLrHNhI2CVcRotowI1CDPG3E9Sp4KhRUdh24V85DdSOIT/exec";
  const SB_CFG_KEY      = "fp_supabase_cfg_v42";
  const ADMIN_CFG_KEY   = "fp_admin_media_cfg_v65";

  const FOLDER_META = {
    reels:   { label: "Video Reels",     path: "reels/",   color: "#7c3aed", bg: "#f5f3ff", icon: "🎬" },
    posts:   { label: "HD Photo Posts",  path: "posts/",   color: "#059669", bg: "#ecfdf5", icon: "🖼️" },
    chat:    { label: "Direct Inbox",    path: "chat/",    color: "#2563eb", bg: "#eff6ff", icon: "💬" },
    avatars: { label: "Profile Avatars", path: "avatars/", color: "#d97706", bg: "#fffbeb", icon: "🪪" },
    _health: { label: "Health Pings",    path: "_health/", color: "#64748b", bg: "#f8fafc", icon: "🩺" },
    other:   { label: "Other / Root",    path: "/",        color: "#475569", bg: "#f1f5f9", icon: "📁" }
  };

  const RPC_AND_200MB_SQL = `-- Run once in Supabase -> SQL Editor -> New Query:
insert into storage.buckets (id, name, public, file_size_limit)
values ('fasal-media', 'fasal-media', true, 209715200)
on conflict (id) do update set public = true, file_size_limit = 209715200;

drop policy if exists "fasal_media_public_read" on storage.objects;
create policy "fasal_media_public_read" on storage.objects for select to public using (bucket_id = 'fasal-media');

drop policy if exists "fasal_media_public_insert" on storage.objects;
create policy "fasal_media_public_insert" on storage.objects for insert to public with check (bucket_id = 'fasal-media');

drop policy if exists "fasal_media_public_update" on storage.objects;
create policy "fasal_media_public_update" on storage.objects for update to public using (bucket_id = 'fasal-media') with check (bucket_id = 'fasal-media');

create or replace function public.fp_get_media_storage_report(p_bucket text default 'fasal-media')
returns jsonb language plpgsql security definer set search_path = public, storage as $$
declare
  v_bucket_id text := coalesce(nullif(trim(p_bucket), ''), 'fasal-media');
  v_limit bigint := 52428800; v_public boolean := true;
  v_total_bytes bigint := 0; v_total_files bigint := 0;
  v_folders jsonb := '[]'::jsonb; v_daily jsonb := '[]'::jsonb;
  v_largest jsonb := '[]'::jsonb; v_recent jsonb := '[]'::jsonb;
begin
  select coalesce(b.file_size_limit, 52428800), coalesce(b.public, false) into v_limit, v_public from storage.buckets b where b.id = v_bucket_id;
  if not coalesce(v_public, false) then return jsonb_build_object('ok', false, 'error', 'Bucket not public'); end if;
  select count(*), coalesce(sum(case when (o.metadata->>'size') ~ '^[0-9]+$' then (o.metadata->>'size')::bigint else 0 end), 0)
    into v_total_files, v_total_bytes from storage.objects o where o.bucket_id = v_bucket_id and o.name not like '%.emptyFolderPlaceholder';
  select coalesce(jsonb_agg(row_to_json(f) order by f.total_bytes desc), '[]'::jsonb) into v_folders from (
    select case when position('/' in o.name) > 0 then split_part(o.name, '/', 1) else 'root' end as folder,
           count(*)::bigint as file_count,
           coalesce(sum(case when (o.metadata->>'size') ~ '^[0-9]+$' then (o.metadata->>'size')::bigint else 0 end), 0)::bigint as total_bytes,
           coalesce(max(case when (o.metadata->>'size') ~ '^[0-9]+$' then (o.metadata->>'size')::bigint else 0 end), 0)::bigint as max_bytes,
           max(o.created_at) as last_uploaded_at
      from storage.objects o where o.bucket_id = v_bucket_id and o.name not like '%.emptyFolderPlaceholder' group by 1
  ) f;
  select coalesce(jsonb_agg(row_to_json(d) order by d.day asc), '[]'::jsonb) into v_daily from (
    select to_char(date_trunc('day', o.created_at at time zone 'Asia/Kolkata'), 'YYYY-MM-DD') as day,
           count(*)::bigint as file_count,
           coalesce(sum(case when (o.metadata->>'size') ~ '^[0-9]+$' then (o.metadata->>'size')::bigint else 0 end), 0)::bigint as total_bytes
      from storage.objects o where o.bucket_id = v_bucket_id and o.created_at >= (now() - interval '14 days') and o.name not like '%.emptyFolderPlaceholder' group by 1
  ) d;
  select coalesce(jsonb_agg(row_to_json(l)), '[]'::jsonb) into v_largest from (
    select o.name, case when position('/' in o.name) > 0 then split_part(o.name, '/', 1) else 'root' end as folder,
           coalesce(case when (o.metadata->>'size') ~ '^[0-9]+$' then (o.metadata->>'size')::bigint else 0 end, 0) as size_bytes,
           coalesce(o.metadata->>'mimetype', 'application/octet-stream') as mimetype, o.created_at
      from storage.objects o where o.bucket_id = v_bucket_id and o.name not like '%.emptyFolderPlaceholder' order by size_bytes desc, o.created_at desc limit 40
  ) l;
  select coalesce(jsonb_agg(row_to_json(r)), '[]'::jsonb) into v_recent from (
    select o.name, case when position('/' in o.name) > 0 then split_part(o.name, '/', 1) else 'root' end as folder,
           coalesce(case when (o.metadata->>'size') ~ '^[0-9]+$' then (o.metadata->>'size')::bigint else 0 end, 0) as size_bytes,
           coalesce(o.metadata->>'mimetype', 'application/octet-stream') as mimetype, o.created_at
      from storage.objects o where o.bucket_id = v_bucket_id and o.name not like '%.emptyFolderPlaceholder' order by o.created_at desc limit 25
  ) r;
  return jsonb_build_object('ok', true, 'source', 'rpc_v65', 'bucket', v_bucket_id, 'file_size_limit', v_limit,
    'total_files', v_total_files, 'total_bytes', v_total_bytes, 'folders', v_folders, 'daily_14d', v_daily,
    'largest_files', v_largest, 'recent_files', v_recent, 'generated_at', now());
end; $$;
grant execute on function public.fp_get_media_storage_report(text) to anon, authenticated;`;

  let state = {
    sbUrl: "",
    anonKey: "",
    bucket: "fasal-media",
    gasUrl: DEFAULT_GAS_URL,
    adminKey: "",
    planTier: "auto", // "auto" | "free" (1 GB) | "pro" (100 GB)
    activeView: "largest", // "largest" | "recent"
    folderFilter: "all",
    onlyHeavy: false,
    searchQ: "",
    showConfig: false,
    loading: false,
    error: "",
    report: null,
    previewItem: null
  };

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function fmtBytes(bytes) {
    const b = Number(bytes || 0);
    if (!b || b <= 0) return "0 B";
    if (b < 1024) return b + " B";
    if (b < 1024 * 1024) return (b / 1024).toFixed(1) + " KB";
    if (b < 1024 * 1024 * 1024) return (b / (1024 * 1024)).toFixed(2) + " MB";
    return (b / (1024 * 1024 * 1024)).toFixed(3) + " GB";
  }

  function fmtDateShort(iso) {
    if (!iso) return "—";
    const d = new Date(iso);
    if (isNaN(d.getTime())) return String(iso).slice(0, 16);
    return d.toLocaleString("en-IN", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
  }

  function sbHeaders(extra) {
    const h = Object.assign({ "apikey": state.anonKey, "Content-Type": "application/json" }, extra || {});
    if (String(state.anonKey || "").startsWith("eyJ")) {
      h["Authorization"] = "Bearer " + state.anonKey;
    }
    return h;
  }

  function publicObjectUrl(objName) {
    const encoded = String(objName || "").split("/").map(encodeURIComponent).join("/");
    return `${state.sbUrl}/storage/v1/object/public/${encodeURIComponent(state.bucket)}/${encoded}`;
  }

  function getEffectiveQuotaBytes() {
    if (state.planTier === "pro") return 100 * 1024 * 1024 * 1024;
    if (state.planTier === "free") return 1 * 1024 * 1024 * 1024;
    const lim = Number(state.report?.file_size_limit || 0);
    const used = Number(state.report?.total_bytes || 0);
    if (lim > 52428800 || used > 1024 * 1024 * 1024) return 100 * 1024 * 1024 * 1024;
    return 1 * 1024 * 1024 * 1024;
  }

  function loadStoredConfig() {
    try {
      const adm = JSON.parse(localStorage.getItem(ADMIN_CFG_KEY) || "null");
      if (adm) {
        if (adm.sbUrl) state.sbUrl = adm.sbUrl;
        if (adm.anonKey) state.anonKey = adm.anonKey;
        if (adm.bucket) state.bucket = adm.bucket;
        if (adm.gasUrl) state.gasUrl = adm.gasUrl;
        if (adm.planTier) state.planTier = adm.planTier;
      }
      const sb42 = JSON.parse(localStorage.getItem(SB_CFG_KEY) || "null");
      if (sb42) {
        if (!state.sbUrl && sb42.url) state.sbUrl = String(sb42.url).replace(/\/+$/, "");
        if (!state.anonKey && sb42.anonKey) state.anonKey = String(sb42.anonKey).trim();
        if (sb42.bucket) state.bucket = sb42.bucket;
      }
      const sessionKey = sessionStorage.getItem("fp_admin_passkey") || sessionStorage.getItem("admin_key") || "";
      if (sessionKey && !state.adminKey) state.adminKey = sessionKey;
    } catch (e) {}

    if (!state.sbUrl && window.SUPABASE_URL) state.sbUrl = String(window.SUPABASE_URL).replace(/\/+$/, "");
    if (!state.anonKey && window.SUPABASE_ANON_KEY) state.anonKey = String(window.SUPABASE_ANON_KEY).trim();
  }

  function persistConfig() {
    try {
      localStorage.setItem(ADMIN_CFG_KEY, JSON.stringify({
        sbUrl: state.sbUrl,
        anonKey: state.anonKey,
        bucket: state.bucket,
        gasUrl: state.gasUrl,
        planTier: state.planTier
      }));
      if (state.sbUrl && state.anonKey) {
        localStorage.setItem(SB_CFG_KEY, JSON.stringify({
          url: state.sbUrl,
          anonKey: state.anonKey,
          bucket: state.bucket
        }));
      }
      if (state.adminKey) sessionStorage.setItem("fp_admin_passkey", state.adminKey);
    } catch (e) {}
  }

  async function autoDiscoverConfigFromGas() {
    if (state.sbUrl && state.anonKey) return true;
    if (!navigator.onLine || !state.gasUrl) return false;
    try {
      const res = await fetch(state.gasUrl, {
        method: "POST",
        credentials: "omit",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ action: "media_config_get" })
      });
      if (res.ok) {
        const j = await res.json();
        if (j && j.ok && j.supabaseConfig && j.supabaseConfig.url && j.supabaseConfig.anonKey) {
          state.sbUrl = String(j.supabaseConfig.url).replace(/\/+$/, "");
          state.anonKey = String(j.supabaseConfig.anonKey).trim();
          state.bucket = String(j.supabaseConfig.bucket || "fasal-media").trim();
          persistConfig();
          return true;
        }
      }
    } catch (e) {}
    return Boolean(state.sbUrl && state.anonKey);
  }

  /* Engine 1: <15ms Server-Side Postgres RPC */
  async function fetchViaPostgresRpc() {
    const res = await fetch(`${state.sbUrl}/rest/v1/rpc/fp_get_media_storage_report`, {
      method: "POST",
      headers: sbHeaders(),
      body: JSON.stringify({ p_bucket: state.bucket })
    });
    if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
    const data = await res.json();
    if (!data || data.ok === false) throw new Error((data && data.error) || "RPC returned empty");
    return data;
  }

  /* Engine 2: Zero-SQL Automatic Fallback via Supabase Storage REST /object/list */
  async function fetchViaStorageListFallback() {
    const prefixes = ["reels", "posts", "chat", "avatars", "_health", ""];
    const allFiles = [];

    for (let p = 0; p < prefixes.length; p++) {
      const pref = prefixes[p];
      let offset = 0;
      const limit = 500;
      while (offset < 2500) {
        const res = await fetch(`${state.sbUrl}/storage/v1/object/list/${encodeURIComponent(state.bucket)}`, {
          method: "POST",
          headers: sbHeaders(),
          body: JSON.stringify({
            prefix: pref,
            limit: limit,
            offset: offset,
            sortBy: { column: "created_at", order: "desc" }
          })
        });
        if (!res.ok) {
          if (p === 0) throw new Error(`Storage list HTTP ${res.status}`);
          break;
        }
        const rows = await res.json();
        if (!Array.isArray(rows) || !rows.length) break;

        rows.forEach(item => {
          if (!item || !item.id || item.name === ".emptyFolderPlaceholder") return;
          if (pref === "" && FOLDER_META[item.name]) return; // skip folder placeholders at root
          const fullPath = pref ? `${pref}/${item.name}` : item.name;
          const sz = Number((item.metadata && item.metadata.size) || 0);
          const mime = (item.metadata && item.metadata.mimetype) || "application/octet-stream";
          allFiles.push({
            name: fullPath,
            folder: pref || "other",
            size_bytes: Number.isFinite(sz) ? sz : 0,
            mimetype: mime,
            created_at: item.created_at || item.updated_at || null
          });
        });

        if (rows.length < limit) break;
        offset += limit;
      }
    }

    const folderMap = {};
    const dailyMap = {};
    const cutoff14d = Date.now() - 14 * 86400000;
    let totalBytes = 0;

    allFiles.forEach(f => {
      totalBytes += f.size_bytes;
      const fk = f.folder || "other";
      if (!folderMap[fk]) {
        folderMap[fk] = { folder: fk, file_count: 0, total_bytes: 0, max_bytes: 0, last_uploaded_at: null };
      }
      const g = folderMap[fk];
      g.file_count++;
      g.total_bytes += f.size_bytes;
      if (f.size_bytes > g.max_bytes) g.max_bytes = f.size_bytes;
      if (f.created_at && (!g.last_uploaded_at || f.created_at > g.last_uploaded_at)) {
        g.last_uploaded_at = f.created_at;
      }
      if (f.created_at) {
        const ts = new Date(f.created_at).getTime();
        if (ts >= cutoff14d) {
          const dayKey = new Date(ts + 19800000).toISOString().slice(0, 10);
          if (!dailyMap[dayKey]) dailyMap[dayKey] = { day: dayKey, file_count: 0, total_bytes: 0 };
          dailyMap[dayKey].file_count++;
          dailyMap[dayKey].total_bytes += f.size_bytes;
        }
      }
    });

    const byLargest = allFiles.slice().sort((a, b) => b.size_bytes - a.size_bytes).slice(0, 40);
    const byRecent  = allFiles.slice().sort((a, b) => String(b.created_at || "").localeCompare(String(a.created_at || ""))).slice(0, 25);

    return {
      ok: true,
      source: "rest_list_fallback",
      bucket: state.bucket,
      file_size_limit: 0,
      total_files: allFiles.length,
      total_bytes: totalBytes,
      folders: Object.values(folderMap).sort((a, b) => b.total_bytes - a.total_bytes),
      daily_14d: Object.values(dailyMap).sort((a, b) => a.day.localeCompare(b.day)),
      largest_files: byLargest,
      recent_files: byRecent,
      generated_at: new Date().toISOString()
    };
  }

  async function refreshStorageTelemetry() {
    state.loading = true;
    state.error = "";
    renderAllHosts();

    const okCfg = await autoDiscoverConfigFromGas();
    if (!okCfg || !/^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(state.sbUrl)) {
      state.loading = false;
      state.showConfig = true;
      state.error = "Connect your Supabase Project URL & Public Anon Key below to inspect live fasal-media usage.";
      renderAllHosts();
      return;
    }

    try {
      state.report = await fetchViaPostgresRpc();
    } catch (rpcErr) {
      try {
        state.report = await fetchViaStorageListFallback();
      } catch (fbErr) {
        state.error = `Could not reach Supabase Storage (${fbErr.message || rpcErr.message})`;
      }
    } finally {
      state.loading = false;
      updateFloatingPillBadge();
      renderAllHosts();
    }
  }

  async function deleteMediaPathsViaGas(pathsArr) {
    if (!pathsArr || !pathsArr.length) return;
    let key = state.adminKey || prompt("Enter Admin Passkey to permanently delete from fasal-media:");
    if (!key) return;
    state.adminKey = key.trim();
    persistConfig();

    if (!confirm(`Permanently delete ${pathsArr.length} file(s) from '${state.bucket}'?\n\n${pathsArr.slice(0, 5).join("\n")}`)) {
      return;
    }

    try {
      const res = await fetch(state.gasUrl, {
        method: "POST",
        credentials: "omit",
        headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({
          action: "media_admin_delete",
          key: state.adminKey,
          sbUrl: state.sbUrl,
          bucket: state.bucket,
          paths: pathsArr
        })
      });
      const j = await res.json().catch(() => null);
      if (j && j.ok) {
        alert(`✓ Deleted ${j.deletedCount || pathsArr.length} file(s) from ${state.bucket}.`);
        refreshStorageTelemetry();
      } else {
        alert(`⚠️ Delete failed: ${(j && j.error) || "Add handleAdminMediaDelete_ + SUPABASE_SERVICE_KEY in Apps Script Properties."}`);
      }
    } catch (err) {
      alert("⚠️ Network error contacting Apps Script delete proxy: " + (err.message || err));
    }
  }

  function exportCsvAudit() {
    const rep = state.report;
    if (!rep) return;
    const rows = [
      ["Section", "Folder_or_Path", "File_Count_or_MIME", "Size_Bytes", "Size_Human", "Created_At"]
    ];
    (rep.folders || []).forEach(f => {
      rows.push(["FOLDER_SUMMARY", f.folder, f.file_count, f.total_bytes, fmtBytes(f.total_bytes), f.last_uploaded_at || ""]);
    });
    (rep.largest_files || []).forEach(f => {
      rows.push(["LARGEST_FILE", f.name, f.mimetype, f.size_bytes, fmtBytes(f.size_bytes), f.created_at || ""]);
    });
    const csv = rows.map(r => r.map(v => `"${String(v == null ? "" : v).replace(/"/g, '""')}"`).join(",")).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `fasal-panna-media-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }

  function injectStylesOnce() {
    if (document.getElementById("fpAdmMediaMonStyles")) return;
    const st = document.createElement("style");
    st.id = "fpAdmMediaMonStyles";
    st.textContent = `
      .fpamm-wrap{font-family:system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;color:#0f172a;background:#f8fafc;border:1px solid #e2e8f0;border-radius:18px;padding:18px;box-sizing:border-box}
      .fpamm-wrap *{box-sizing:border-box}
      .fpamm-hdr{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap;margin-bottom:14px}
      .fpamm-title{font-size:1.12rem;font-weight:900;color:#064e3b;margin:0;display:flex;align-items:center;gap:8px;flex-wrap:wrap}
      .fpamm-sub{font-size:.78rem;color:#475569;margin-top:3px}
      .fpamm-btns{display:flex;gap:7px;flex-wrap:wrap;align-items:center}
      .fpamm-btn{height:34px;padding:0 12px;border-radius:10px;border:1px solid #cbd5e1;background:#fff;color:#0f172a;font-size:.76rem;font-weight:800;cursor:pointer;display:inline-flex;align-items:center;gap:5px}
      .fpamm-btn:hover{background:#f1f5f9}
      .fpamm-btn.pri{background:#059669;border-color:#059669;color:#fff}
      .fpamm-btn.pri:hover{background:#047857}
      .fpamm-btn.warn{background:#fffbeb;border-color:#fcd34d;color:#92400e}

      .fpamm-hero{background:linear-gradient(135deg,#052e16,#065f46);color:#fff;border-radius:16px;padding:16px;margin-bottom:14px}
      .fpamm-hero-top{display:flex;justify-content:space-between;align-items:flex-end;gap:12px;flex-wrap:wrap}
      .fpamm-big{font-size:1.65rem;font-weight:900;letter-spacing:-.02em;line-height:1.1}
      .fpamm-qpill{padding:4px 10px;border-radius:999px;font-size:.71rem;font-weight:850;background:rgba(255,255,255,.15);border:1px solid rgba(255,255,255,.25)}
      .fpamm-qpill.warn{background:#fef3c7;color:#92400e;border-color:#fcd34d}
      .fpamm-qpill.crit{background:#fee2e2;color:#991b1b;border-color:#fca5a5}
      .fpamm-stackbar{height:12px;border-radius:999px;background:rgba(255,255,255,.16);overflow:hidden;display:flex;margin:12px 0 9px}
      .fpamm-seg{height:100%;transition:width .3s ease}
      .fpamm-runway{display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:.74rem;color:#d1fae5;font-weight:700}

      .fpamm-grid4{display:grid;grid-template-columns:repeat(auto-fit,minmax(185px,1fr));gap:10px;margin-bottom:14px}
      .fpamm-fcard{background:#fff;border:1.5px solid #e2e8f0;border-radius:14px;padding:12px;cursor:pointer;transition:all .15s}
      .fpamm-fcard:hover,.fpamm-fcard.on{border-color:#059669;box-shadow:0 4px 14px rgba(5,150,105,.11)}
      .fpamm-fcard-top{display:flex;justify-content:space-between;align-items:center;margin-bottom:6px;font-size:.77rem;font-weight:850;color:#334155}
      .fpamm-fcard-val{font-size:1.18rem;font-weight:900;color:#0f172a}
      .fpamm-fcard-sub{font-size:.7rem;color:#64748b;margin-top:3px;font-weight:700}

      .fpamm-chartbox{background:#fff;border:1px solid #e2e8f0;border-radius:14px;padding:12px 14px;margin-bottom:14px}
      .fpamm-bars14{display:flex;align-items:flex-end;gap:6px;height:68px;padding-top:10px}
      .fpamm-bcol{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:3px;height:100%;justify-content:flex-end}
      .fpamm-bfill{width:100%;max-width:26px;background:linear-gradient(180deg,#10b981,#059669);border-radius:5px 5px 2px 2px;min-height:3px}
      .fpamm-blbl{font-size:.58rem;color:#64748b;font-weight:750;white-space:nowrap}

      .fpamm-tbar{display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:9px}
      .fpamm-chips{display:flex;gap:5px;flex-wrap:wrap}
      .fpamm-chip{height:29px;padding:0 10px;border-radius:999px;border:1px solid #cbd5e1;background:#fff;color:#334155;font-size:.72rem;font-weight:800;cursor:pointer}
      .fpamm-chip.on{background:#064e3b;border-color:#064e3b;color:#fff}
      .fpamm-inp{height:31px;border-radius:9px;border:1px solid #cbd5e1;padding:0 10px;font-size:.75rem;min-width:180px;background:#fff}

      .fpamm-table-wrap{background:#fff;border:1px solid #e2e8f0;border-radius:14px;overflow-x:auto}
      .fpamm-tbl{width:100%;border-collapse:collapse;font-size:.76rem}
      .fpamm-tbl th{text-align:left;padding:9px 11px;background:#f8fafc;border-bottom:1px solid #e2e8f0;font-size:.67rem;text-transform:uppercase;letter-spacing:.35px;color:#475569;font-weight:900}
      .fpamm-tbl td{padding:8px 11px;border-bottom:1px solid #f1f5f9;vertical-align:middle}
      .fpamm-tbl tr:last-child td{border-bottom:none}
      .fpamm-badge{display:inline-flex;align-items:center;gap:4px;padding:2px 8px;border-radius:999px;font-size:.66rem;font-weight:850}
      .fpamm-path{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.72rem;color:#0f172a;word-break:break-all;max-width:340px}

      .fpamm-cfg{background:#fff;border:1.5px solid #cbd5e1;border-radius:14px;padding:13px;margin-bottom:14px;display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:9px}
      .fpamm-cfg label{display:block;font-size:.68rem;font-weight:850;color:#334155;margin-bottom:3px}
      .fpamm-cfg input,.fpamm-cfg select{width:100%;height:35px;border-radius:9px;border:1px solid #cbd5e1;padding:0 10px;font-size:.77rem}

      /* Floating Plug-In Launcher & Slide-Over Drawer when dropped into existing admin.html */
      .fpamm-fab{position:fixed;right:18px;bottom:18px;z-index:9990;height:42px;padding:0 15px;border-radius:999px;border:1px solid #34d399;background:linear-gradient(135deg,#052e16,#059669);color:#fff;font-family:system-ui,sans-serif;font-size:.79rem;font-weight:900;cursor:pointer;box-shadow:0 8px 24px rgba(5,46,22,.35);display:inline-flex;align-items:center;gap:7px}
      .fpamm-drawer-bg{position:fixed;inset:0;z-index:9995;background:rgba(15,23,42,.58);backdrop-filter:blur(3px);display:none;justify-content:flex-end}
      .fpamm-drawer-bg.open{display:flex}
      .fpamm-drawer{width:min(980px,100vw);height:100dvh;background:#f8fafc;overflow-y:auto;padding:16px;box-shadow:-10px 0 35px rgba(0,0,0,.28)}
      .fpamm-prev-bg{position:fixed;inset:0;z-index:9999;background:rgba(15,23,42,.78);display:flex;align-items:center;justify-content:center;padding:16px}
      .fpamm-prev-box{background:#fff;border-radius:16px;max-width:680px;width:100%;padding:14px;max-height:90dvh;overflow:auto}
    `;
    document.head.appendChild(st);
  }

  function updateFloatingPillBadge() {
    const fab = document.getElementById("fpAmmFloatingBtn");
    if (!fab) return;
    if (!state.report) {
      fab.innerHTML = `☁️ <span>Media Quota Monitor</span>`;
      return;
    }
    const used = Number(state.report.total_bytes || 0);
    const quota = getEffectiveQuotaBytes();
    const pct = Math.min(100, (used / Math.max(1, quota)) * 100);
    const dot = pct >= 85 ? "🔴" : (pct >= 70 ? "🟡" : "🟢");
    fab.innerHTML = `${dot} <span>Media: ${fmtBytes(used)} (${pct.toFixed(1)}%)</span>`;
  }

  function buildDashboardHtml(isDrawer) {
    const rep = state.report;
    const quota = getEffectiveQuotaBytes();
    const used = Number((rep && rep.total_bytes) || 0);
    const totalFiles = Number((rep && rep.total_files) || 0);
    const pct = Math.min(100, (used / Math.max(1, quota)) * 100);
    const remBytes = Math.max(0, quota - used);
    const fileLimitBytes = Number((rep && rep.file_size_limit) || 0);
    const is200MbActive = fileLimitBytes >= 200 * 1024 * 1024;
    const estReelsLeft = Math.floor(remBytes / (45 * 1024 * 1024));
    const estPhotosLeft = Math.floor(remBytes / (180 * 1024));

    const folderMap = {};
    (rep?.folders || []).forEach(f => {
      const key = FOLDER_META[f.folder] ? f.folder : "other";
      if (!folderMap[key]) folderMap[key] = { folder: key, file_count: 0, total_bytes: 0, max_bytes: 0 };
      folderMap[key].file_count += Number(f.file_count || 0);
      folderMap[key].total_bytes += Number(f.total_bytes || 0);
      folderMap[key].max_bytes = Math.max(folderMap[key].max_bytes, Number(f.max_bytes || 0));
    });

    const segHtml = ["reels", "posts", "chat", "avatars", "other"].map(k => {
      const fb = folderMap[k]?.total_bytes || 0;
      if (!fb || !quota) return "";
      const w = Math.max(0.4, Math.min(100, (fb / quota) * 100));
      return `<div class="fpamm-seg" style="width:${w.toFixed(2)}%;background:${FOLDER_META[k].color}" title="${FOLDER_META[k].label}: ${fmtBytes(fb)}"></div>`;
    }).join("");

    const cardsHtml = ["reels", "posts", "chat", "avatars"].map(k => {
      const meta = FOLDER_META[k];
      const d = folderMap[k] || { file_count: 0, total_bytes: 0, max_bytes: 0 };
      const share = used > 0 ? ((d.total_bytes / used) * 100).toFixed(1) : "0.0";
      const on = state.folderFilter === k ? "on" : "";
      return `
        <div class="fpamm-fcard ${on}" data-amm-fcard="${k}">
          <div class="fpamm-fcard-top">
            <span>${meta.icon} ${esc(meta.label)}</span>
            <span style="color:${meta.color};background:${meta.bg};padding:2px 7px;border-radius:99px;font-size:.66rem">${share}%</span>
          </div>
          <div class="fpamm-fcard-val">${fmtBytes(d.total_bytes)}</div>
          <div class="fpamm-fcard-sub">${d.file_count.toLocaleString("en-IN")} files • Max ${fmtBytes(d.max_bytes)}</div>
        </div>`;
    }).join("");

    const dailyArr = rep?.daily_14d || [];
    const maxDayBytes = Math.max(1024 * 1024, ...dailyArr.map(d => Number(d.total_bytes || 0)));
    const chartHtml = dailyArr.length ? `
      <div class="fpamm-chartbox">
        <div style="display:flex;justify-content:space-between;align-items:center;font-size:.76rem;font-weight:850;color:#334155">
          <span>📈 Last 14 Days Upload Velocity (IST)</span>
          <span style="color:#059669">${dailyArr.reduce((s, x) => s + Number(x.file_count || 0), 0)} uploads • ${fmtBytes(dailyArr.reduce((s, x) => s + Number(x.total_bytes || 0), 0))}</span>
        </div>
        <div class="fpamm-bars14">
          ${dailyArr.map(d => {
            const hPct = Math.max(5, Math.round((Number(d.total_bytes || 0) / maxDayBytes) * 100));
            return `<div class="fpamm-bcol" title="${d.day}: ${fmtBytes(d.total_bytes)} (${d.file_count} files)">
              <div class="fpamm-bfill" style="height:${hPct}%"></div>
              <span class="fpamm-blbl">${esc(String(d.day).slice(5))}</span>
            </div>`;
          }).join("")}
        </div>
      </div>` : "";

    const rawList = state.activeView === "recent" ? (rep?.recent_files || []) : (rep?.largest_files || []);
    const q = state.searchQ.trim().toLowerCase();
    const filtered = rawList.filter(f => {
      const fk = FOLDER_META[f.folder] ? f.folder : "other";
      if (state.folderFilter !== "all" && fk !== state.folderFilter) return false;
      if (state.onlyHeavy && Number(f.size_bytes || 0) < 25 * 1024 * 1024) return false;
      if (q && !`${f.name} ${f.mimetype}`.toLowerCase().includes(q)) return false;
      return true;
    });

    const rpcNotice = (rep && rep.source === "rest_list_fallback") ? `
      <div style="background:#fffbeb;border:1px solid #fcd34d;color:#92400e;border-radius:12px;padding:9px 12px;margin-bottom:12px;font-size:.75rem;display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap">
        <span>⚡ <b>Zero-SQL REST Fallback Active:</b> Run the 1-Time Admin Telemetry RPC SQL in Supabase for instant &lt;15ms server-side aggregation &amp; 200 MB bucket limit verification.</span>
        <button type="button" class="fpamm-btn warn" data-amm-act="copysql">📋 Copy 200MB + RPC SQL</button>
      </div>` : "";

    const cfgHtml = state.showConfig ? `
      <div class="fpamm-cfg">
        <div>
          <label>Supabase Project URL</label>
          <input type="url" id="fpAmmInpSbUrl" value="${esc(state.sbUrl)}" placeholder="https://xxxx.supabase.co">
        </div>
        <div>
          <label>Public Anon / Publishable Key</label>
          <input type="text" id="fpAmmInpAnon" value="${esc(state.anonKey)}" placeholder="eyJhbGci... or sb_publishable_...">
        </div>
        <div>
          <label>Bucket ID &amp; Quota Tier</label>
          <div style="display:flex;gap:6px">
            <input type="text" id="fpAmmInpBucket" value="${esc(state.bucket)}" style="width:52%">
            <select id="fpAmmInpTier" style="width:48%">
              <option value="auto" ${state.planTier === "auto" ? "selected" : ""}>Auto Detect</option>
              <option value="free" ${state.planTier === "free" ? "selected" : ""}>Free (1 GB)</option>
              <option value="pro"  ${state.planTier === "pro"  ? "selected" : ""}>Pro (100 GB)</option>
            </select>
          </div>
        </div>
        <div>
          <label>Admin Passkey (For File Purge)</label>
          <div style="display:flex;gap:6px">
            <input type="password" id="fpAmmInpAdmKey" value="${esc(state.adminKey)}" placeholder="Admin Passkey">
            <button type="button" class="fpamm-btn pri" data-amm-act="savecfg">Save</button>
          </div>
        </div>
      </div>` : "";

    return `
      <div class="fpamm-wrap">
        <div class="fpamm-hdr">
          <div>
            <h2 class="fpamm-title">
              <span>☁️ Supabase Media &amp; 200 MB Quota Monitor</span>
              ${rep ? `<span style="font-size:.68rem;padding:2.5px 9px;border-radius:99px;background:${is200MbActive ? "#dcfce7;color:#166534" : "#fef3c7;color:#92400e"}">${fileLimitBytes ? ("Max File: " + fmtBytes(fileLimitBytes)) : "Bucket: " + esc(state.bucket)}</span>` : ""}
            </h2>
            <div class="fpamm-sub">Live breakdown across <b>reels/</b>, <b>posts/</b>, <b>chat/</b> &amp; <b>avatars/</b> • ${rep ? ("Synced " + fmtDateShort(rep.generated_at)) : "Connecting..."}</div>
          </div>
          <div class="fpamm-btns">
            <button type="button" class="fpamm-btn" data-amm-act="copysql">📋 200MB + RPC SQL</button>
            <button type="button" class="fpamm-btn" data-amm-act="csv" ${!rep ? "disabled" : ""}>📥 Export CSV</button>
            <button type="button" class="fpamm-btn" data-amm-act="togglecfg">⚙️ Config</button>
            <button type="button" class="fpamm-btn pri" data-amm-act="refresh">${state.loading ? "⏳ Scanning..." : "↻ Refresh"}</button>
            ${isDrawer ? `<button type="button" class="fpamm-btn" data-amm-act="closedrawer">✕ Close</button>` : ""}
          </div>
        </div>

        ${cfgHtml}
        ${state.error ? `<div style="background:#fef2f2;border:1px solid #fecaca;color:#991b1b;border-radius:12px;padding:10px 12px;margin-bottom:12px;font-size:.78rem;font-weight:750">⚠️ ${esc(state.error)}</div>` : ""}
        ${rpcNotice}

        <div class="fpamm-hero">
          <div class="fpamm-hero-top">
            <div>
              <div style="font-size:.71rem;text-transform:uppercase;letter-spacing:.45px;color:#a7f3d0;font-weight:850">TOTAL FASAL-MEDIA STORAGE USED</div>
              <div class="fpamm-big">${fmtBytes(used)} <span style="font-size:.95rem;font-weight:700;color:#a7f3d0">/ ${fmtBytes(quota)} (${pct.toFixed(2)}%)</span></div>
            </div>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
              <span class="fpamm-qpill ${pct >= 85 ? "crit" : (pct >= 70 ? "warn" : "")}">${totalFiles.toLocaleString("en-IN")} Total Files</span>
              <span class="fpamm-qpill">${quota > 2 * 1024 * 1024 * 1024 ? "🚀 Pro 100 GB Plan" : "🌱 Free 1 GB Plan"}</span>
            </div>
          </div>
          <div class="fpamm-stackbar">${segHtml}</div>
          <div class="fpamm-runway">
            <span>Remaining Capacity: <b>${fmtBytes(remBytes)}</b></span>
            <span>Est. Runway: <b>~${estReelsLeft.toLocaleString("en-IN")}</b> HD Reels (45 MB avg) or <b>~${estPhotosLeft.toLocaleString("en-IN")}</b> Crisp WebP Posts</span>
          </div>
        </div>

        <div class="fpamm-grid4">${cardsHtml}</div>
        ${chartHtml}

        <div class="fpamm-tbar">
          <div class="fpamm-chips">
            <button type="button" class="fpamm-chip ${state.activeView === "largest" ? "on" : ""}" data-amm-view="largest">🔥 Top Largest Files</button>
            <button type="button" class="fpamm-chip ${state.activeView === "recent" ? "on" : ""}" data-amm-view="recent">🕒 Latest Uploads</button>
            <button type="button" class="fpamm-chip ${state.folderFilter === "all" ? "on" : ""}" data-amm-fcard="all">All Folders</button>
            <button type="button" class="fpamm-chip ${state.onlyHeavy ? "on" : ""}" data-amm-act="toggleheavy">&gt; 25 MB Only</button>
            ${(folderMap._health?.file_count > 0) ? `<button type="button" class="fpamm-chip" style="border-color:#fcd34d;background:#fffbeb;color:#92400e" data-amm-act="cleanhealth">🧹 Clean ${folderMap._health.file_count} Health Pings</button>` : ""}
          </div>
          <input type="search" class="fpamm-inp" id="fpAmmSearchInp" value="${esc(state.searchQ)}" placeholder="Filter filename, UID or MIME...">
        </div>

        <div class="fpamm-table-wrap">
          <table class="fpamm-tbl">
            <thead>
              <tr>
                <th>Folder</th>
                <th>Object Path &amp; Uploader</th>
                <th>Type</th>
                <th>Size</th>
                <th>Uploaded (IST)</th>
                <th style="text-align:right">Actions</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.length ? filtered.map(f => {
                const fk = FOLDER_META[f.folder] ? f.folder : "other";
                const fm = FOLDER_META[fk];
                const isHeavy = Number(f.size_bytes || 0) >= 50 * 1024 * 1024;
                const url = publicObjectUrl(f.name);
                return `
                  <tr>
                    <td><span class="fpamm-badge" style="color:${fm.color};background:${fm.bg}">${fm.icon} ${esc(fk)}</span></td>
                    <td><div class="fpamm-path">${esc(f.name)}</div></td>
                    <td style="color:#64748b;font-weight:700">${esc(String(f.mimetype || "").split(";")[0])}</td>
                    <td style="font-weight:900;color:${isHeavy ? "#b91c1c" : "#0f172a"};white-space:nowrap">${fmtBytes(f.size_bytes)}</td>
                    <td style="color:#475569;white-space:nowrap">${esc(fmtDateShort(f.created_at))}</td>
                    <td style="text-align:right;white-space:nowrap">
                      <button type="button" class="fpamm-btn" style="height:28px;padding:0 8px" data-amm-prev="${esc(f.name)}" data-amm-mime="${esc(f.mimetype || "")}">👁️</button>
                      <button type="button" class="fpamm-btn" style="height:28px;padding:0 8px" data-amm-copy="${esc(url)}" title="Copy CDN URL">🔗</button>
                      <button type="button" class="fpamm-btn" style="height:28px;padding:0 8px;color:#b91c1c;border-color:#fecaca" data-amm-del="${esc(f.name)}" title="Delete File">🗑️</button>
                    </td>
                  </tr>`;
              }).join("") : `<tr><td colspan="6" style="text-align:center;padding:24px;color:#64748b;font-weight:700">${state.loading ? "Scanning fasal-media bucket..." : "No media files match this filter."}</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function wireHostEvents(hostEl) {
    if (!hostEl || hostEl._fpAmmWired) return;
    hostEl._fpAmmWired = true;

    hostEl.addEventListener("click", async ev => {
      const actBtn = ev.target.closest("[data-amm-act]");
      if (actBtn) {
        const act = actBtn.getAttribute("data-amm-act");
        if (act === "refresh") refreshStorageTelemetry();
        else if (act === "togglecfg") { state.showConfig = !state.showConfig; renderAllHosts(); }
        else if (act === "savecfg") {
          state.sbUrl = (hostEl.querySelector("#fpAmmInpSbUrl")?.value || "").trim().replace(/\/+$/, "");
          state.anonKey = (hostEl.querySelector("#fpAmmInpAnon")?.value || "").trim();
          state.bucket = (hostEl.querySelector("#fpAmmInpBucket")?.value || "fasal-media").trim();
          state.planTier = hostEl.querySelector("#fpAmmInpTier")?.value || "auto";
          state.adminKey = (hostEl.querySelector("#fpAmmInpAdmKey")?.value || "").trim();
          persistConfig();
          state.showConfig = false;
          refreshStorageTelemetry();
        } else if (act === "copysql") {
          try {
            await navigator.clipboard.writeText(RPC_AND_200MB_SQL);
            alert("✓ Copied 200 MB Bucket + Admin Telemetry RPC SQL! Paste & Run once in Supabase SQL Editor.");
          } catch (e) {}
        } else if (act === "csv") exportCsvAudit();
        else if (act === "toggleheavy") { state.onlyHeavy = !state.onlyHeavy; renderAllHosts(); }
        else if (act === "closedrawer") document.getElementById("fpAmmDrawerBg")?.classList.remove("open");
        else if (act === "cleanhealth") {
          const all = [].concat(state.report?.largest_files || [], state.report?.recent_files || []);
          const paths = Array.from(new Set(all.filter(x => x.folder === "_health" || String(x.name).startsWith("_health/")).map(x => x.name)));
          if (paths.length) deleteMediaPathsViaGas(paths);
          else deleteMediaPathsViaGas(["_health/ping.txt"]);
        }
        return;
      }

      const fCard = ev.target.closest("[data-amm-fcard]");
      if (fCard) {
        const fk = fCard.getAttribute("data-amm-fcard");
        state.folderFilter = (state.folderFilter === fk && fk !== "all") ? "all" : fk;
        renderAllHosts();
        return;
      }

      const vChip = ev.target.closest("[data-amm-view]");
      if (vChip) {
        state.activeView = vChip.getAttribute("data-amm-view") || "largest";
        renderAllHosts();
        return;
      }

      const prevBtn = ev.target.closest("[data-amm-prev]");
      if (prevBtn) {
        openMediaPreviewModal(prevBtn.getAttribute("data-amm-prev"), prevBtn.getAttribute("data-amm-mime"));
        return;
      }

      const copyBtn = ev.target.closest("[data-amm-copy]");
      if (copyBtn) {
        const u = copyBtn.getAttribute("data-amm-copy");
        navigator.clipboard?.writeText(u);
        copyBtn.textContent = "✓";
        setTimeout(() => { copyBtn.textContent = "🔗"; }, 1100);
        return;
      }

      const delBtn = ev.target.closest("[data-amm-del]");
      if (delBtn) {
        deleteMediaPathsViaGas([delBtn.getAttribute("data-amm-del")]);
      }
    });

    hostEl.addEventListener("input", ev => {
      if (ev.target && ev.target.id === "fpAmmSearchInp") {
        state.searchQ = ev.target.value || "";
        const pos = ev.target.selectionStart;
        renderAllHosts();
        const nextInp = hostEl.querySelector("#fpAmmSearchInp");
        if (nextInp) { nextInp.focus(); try { nextInp.setSelectionRange(pos, pos); } catch (e) {} }
      }
    });
  }

  function openMediaPreviewModal(objName, mime) {
    document.getElementById("fpAmmPrevModal")?.remove();
    const url = publicObjectUrl(objName);
    const isVid = /^video\//i.test(mime) || /\.(mp4|webm|mov)$/i.test(objName);
    const isImg = /^image\//i.test(mime) || /\.(webp|jpg|jpeg|png|gif)$/i.test(objName);

    const modal = document.createElement("div");
    modal.id = "fpAmmPrevModal";
    modal.className = "fpamm-prev-bg";
    modal.addEventListener("click", e => { if (e.target === modal) modal.remove(); });
    modal.innerHTML = `
      <div class="fpamm-prev-box">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:10px">
          <strong style="font-size:.82rem;word-break:break-all">${esc(objName)}</strong>
          <button type="button" class="fpamm-btn" onclick="document.getElementById('fpAmmPrevModal').remove()">✕</button>
        </div>
        <div style="background:#0f172a;border-radius:12px;overflow:hidden;display:flex;justify-content:center;align-items:center;min-height:220px;max-height:68dvh">
          ${isVid
            ? `<video src="${esc(url)}" controls autoplay playsinline style="max-width:100%;max-height:66dvh"></video>`
            : (isImg
              ? `<img src="${esc(url)}" alt="" style="max-width:100%;max-height:66dvh;object-fit:contain">`
              : `<a href="${esc(url)}" target="_blank" rel="noopener" class="fpamm-btn pri">↗ Open File in New Tab</a>`)}
        </div>
      </div>`;
    document.body.appendChild(modal);
  }

  function renderAllHosts() {
    const inlineHost = document.getElementById("fpAdminMediaMonitorHost");
    if (inlineHost) {
      inlineHost.innerHTML = buildDashboardHtml(false);
      wireHostEvents(inlineHost);
    }
    const drawerHost = document.getElementById("fpAmmDrawerHost");
    if (drawerHost && document.getElementById("fpAmmDrawerBg")?.classList.contains("open")) {
      drawerHost.innerHTML = buildDashboardHtml(true);
      wireHostEvents(drawerHost);
    }
  }

  function mountPluginDrawerIfNeeded() {
    if (document.getElementById("fpAdminMediaMonitorHost")) return;
    if (document.getElementById("fpAmmFloatingBtn")) return;

    const fab = document.createElement("button");
    fab.type = "button";
    fab.id = "fpAmmFloatingBtn";
    fab.className = "fpamm-fab";
    fab.innerHTML = `☁️ <span>Media Quota Monitor</span>`;

    const bg = document.createElement("div");
    bg.id = "fpAmmDrawerBg";
    bg.className = "fpamm-drawer-bg";
    bg.innerHTML = `<div class="fpamm-drawer" id="fpAmmDrawerHost"></div>`;
    bg.addEventListener("click", e => { if (e.target === bg) bg.classList.remove("open"); });

    fab.addEventListener("click", () => {
      bg.classList.add("open");
      renderAllHosts();
      if (!state.report && !state.loading) refreshStorageTelemetry();
    });

    document.body.appendChild(fab);
    document.body.appendChild(bg);
  }

  function boot() {
    injectStylesOnce();
    loadStoredConfig();
    mountPluginDrawerIfNeeded();
    renderAllHosts();
    refreshStorageTelemetry();
  }

  window.FPAdminMediaMonitor = {
    open: () => {
      const bg = document.getElementById("fpAmmDrawerBg");
      if (bg) { bg.classList.add("open"); renderAllHosts(); }
      refreshStorageTelemetry();
    },
    refresh: refreshStorageTelemetry,
    getState: () => state
  };

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot);
  else boot();
})();
