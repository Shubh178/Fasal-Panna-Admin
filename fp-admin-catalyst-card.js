/* =======================================================================
   FASAL PANNA ADMIN DESK — ZERO-IMPACT SAATHI PEER CATALYST TOWER (v5.0)
   - Standalone or embeddable: touches 0 existing admin/partner UI files
   - Zero-404 Orphan Sweep (uses Edge Function only when `use_edge_function` is ON)
   - Built-in 🩺 SQL Health & Trigger Debugger (`fp_admin_debug_catalyst_health`)
   - Searchable Peer Graph Directory (Mute/Unmute & Cooldown Reset) + CSV Export
   ======================================================================= */
(function initFasalPannaAdminCatalystCardV5() {
  if (window.FPCatalystAdminCard) return;

  const CFG = Object.assign(
    {
      SUPABASE_URL: "https://vtsbvpebwbacgrrybewz.supabase.co",
      SUPABASE_KEY: "sb_publishable_m3xss_BNMrxvNK8DhVpQsQ_nRCjCgtI",
      MAIN_APP_URL: "https://fasalpanna.in"
    },
    window.FP_ADMIN_CATALYST_CFG || window.FP_PARTNER_CONFIG || {}
  );

  const SS_KEY = "fp_admin_catalyst_passkey_ss";
  const state = {
    passkey: "",
    windowDays: 7,
    loading: false,
    sweeping: false,
    probing: false,
    showGuardrails: false,
    peerQuery: "",
    flashMsg: "",
    errorMsg: "",
    healthReport: null,
    data: null
  };
  let rootHost = null;

  function esc(s) {
    return String(s == null ? "" : s)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function sbHeaders(includeBearer) {
    const key = String(CFG.SUPABASE_ANON_KEY || CFG.SUPABASE_KEY || "").trim();
    const h = {
      "apikey": key,
      "Content-Type": "application/json",
      "Accept": "application/json"
    };
    if (includeBearer) h["Authorization"] = "Bearer " + key;
    return h;
  }

  async function callRpc(fnName, payload) {
    const key = String(CFG.SUPABASE_ANON_KEY || CFG.SUPABASE_KEY || "").trim();
    const isJwt = key.startsWith("eyJ");
    const url = String(CFG.SUPABASE_URL).replace(/\/+$/, "") + "/rest/v1/rpc/" + fnName;
    const bodyStr = JSON.stringify(payload || {});

    let res = await fetch(url, {
      method: "POST",
      headers: sbHeaders(isJwt),
      body: bodyStr
    });
    if (!res.ok && (res.status === 401 || res.status === 403)) {
      res = await fetch(url, {
        method: "POST",
        headers: sbHeaders(!isJwt),
        body: bodyStr
      });
    }
    const json = await res.json().catch(function () { return null; });
    if (!res.ok) {
      throw new Error((json && (json.message || json.error)) || ("HTTP " + res.status));
    }
    return json;
  }

  function detectExistingAdminPasskey() {
    const ssKeys = [SS_KEY, "fp_approver_passkey", "fp_agronomist_passkey", "fp_admin_passkey"];
    for (let i = 0; i < ssKeys.length; i++) {
      try {
        const v = (sessionStorage.getItem(ssKeys[i]) || "").trim();
        if (v) return v;
      } catch (e) {}
    }
    return "";
  }

  function injectStyles() {
    if (document.getElementById("fpAdmCatalystStylesV5")) return;
    const st = document.createElement("style");
    st.id = "fpAdmCatalystStylesV5";
    st.textContent = `
      .fpadm-cat-card{background:#fff;border:1px solid #cbd5e1;border-radius:16px;padding:16px;box-shadow:0 4px 16px rgba(15,23,42,.05);font-family:system-ui,-apple-system,sans-serif;color:#0f172a;margin:14px 0}
      .fpadm-cat-hdr{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding-bottom:12px;border-bottom:1px solid #e2e8f0}
      .fpadm-cat-title{display:flex;align-items:center;gap:9px;min-width:0}
      .fpadm-cat-title h3{margin:0;font-size:1rem;font-weight:850;color:#064e3b}
      .fpadm-cat-sub{font-size:.74rem;color:#64748b;margin-top:2px}
      .fpadm-cat-pill{display:inline-flex;align-items:center;gap:5px;padding:3px 10px;border-radius:999px;font-size:.71rem;font-weight:800}
      .fpadm-cat-pill.live{background:#ecfdf5;color:#047857;border:1px solid #6ee7b7}
      .fpadm-cat-pill.paused{background:#fef2f2;color:#b91c1c;border:1px solid #fca5a5}
      .fpadm-cat-pill.quiet{background:#eff6ff;color:#1d4ed8;border:1px solid #93c5fd}
      .fpadm-cat-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap}
      .fpadm-cat-btn{height:33px;padding:0 11px;border-radius:9px;border:1px solid #cbd5e1;background:#f8fafc;color:#0f172a;font-size:.74rem;font-weight:800;cursor:pointer;display:inline-flex;align-items:center;gap:5px}
      .fpadm-cat-btn:hover{background:#f1f5f9}
      .fpadm-cat-btn.primary{background:#059669;border-color:#059669;color:#fff}
      .fpadm-cat-btn.primary:hover{background:#047857}
      .fpadm-cat-btn.danger{background:#fef2f2;border-color:#fca5a5;color:#b91c1c}
      .fpadm-cat-btn.active-win{background:#0f172a;border-color:#0f172a;color:#fff}
      .fpadm-cat-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(175px,1fr));gap:10px;margin-top:13px}
      .fpadm-cat-kpi{padding:11px 12px;border-radius:12px;background:#f8fafc;border:1px solid #e2e8f0}
      .fpadm-cat-kpi small{display:block;font-size:.69rem;font-weight:800;color:#64748b;text-transform:uppercase;letter-spacing:.03em}
      .fpadm-cat-kpi strong{display:block;font-size:1.32rem;font-weight:900;color:#0f172a;margin-top:3px;font-variant-numeric:tabular-nums}
      .fpadm-cat-kpi span{display:block;font-size:.72rem;color:#047857;font-weight:700;margin-top:2px}
      .fpadm-cat-guard{margin-top:12px;padding:12px;border-radius:12px;background:#f0fdf4;border:1px solid #bbf7d0}
      .fpadm-cat-ggrid{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:9px}
      .fpadm-cat-ggrid label{display:block;font-size:.7rem;font-weight:800;color:#065f46;margin-bottom:3px}
      .fpadm-cat-ggrid input[type="number"]{width:100%;height:34px;border-radius:8px;border:1px solid #86efac;padding:0 9px;font-size:.8rem;font-weight:800;background:#fff;box-sizing:border-box}
      .fpadm-cat-split{display:grid;grid-template-columns:1.25fr 1fr;gap:12px;margin-top:13px}
      @media(max-width:860px){.fpadm-cat-split{grid-template-columns:1fr}}
      .fpadm-cat-box{border:1px solid #e2e8f0;border-radius:12px;padding:11px 12px;background:#fff;overflow-x:auto}
      .fpadm-cat-box h4{margin:0 0 8px;font-size:.8rem;font-weight:850;color:#1e293b;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
      .fpadm-cat-tbl{width:100%;border-collapse:collapse;font-size:.74rem;font-variant-numeric:tabular-nums}
      .fpadm-cat-tbl th{text-align:left;padding:5px 6px;color:#64748b;font-weight:800;border-bottom:1px solid #e2e8f0;white-space:nowrap}
      .fpadm-cat-tbl td{padding:6px;border-bottom:1px solid #f1f5f9;color:#1e293b;white-space:nowrap}
      .fpadm-cat-row{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:6px 0;border-bottom:1px dashed #e2e8f0;font-size:.74rem}
      .fpadm-cat-row:last-child{border-bottom:none}
      .fpadm-cat-msg{margin-top:10px;padding:8px 11px;border-radius:9px;font-size:.75rem;font-weight:800}
      .fpadm-cat-msg.ok{background:#ecfdf5;color:#065f46;border:1px solid #6ee7b7}
      .fpadm-cat-msg.err{background:#fef2f2;color:#b91c1c;border:1px solid #fca5a5}
      .fpadm-cat-probe{margin-top:10px;padding:11px 12px;border-radius:11px;background:#0f172a;color:#e2e8f0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:.72rem;overflow-x:auto}
    `;
    document.head.appendChild(st);
  }

  async function refreshDashboard() {
    if (!state.passkey) {
      render();
      return;
    }
    state.loading = true;
    state.errorMsg = "";
    render();
    try {
      const res = await callRpc("fp_admin_get_catalyst_dashboard", {
        p_admin_passkey: state.passkey,
        p_days: state.windowDays
      });
      if (!res || !res.ok) {
        state.passkey = "";
        try { sessionStorage.removeItem(SS_KEY); } catch (e) {}
        throw new Error((res && res.error) || "Invalid passkey");
      }
      try { sessionStorage.setItem(SS_KEY, state.passkey); } catch (e) {}
      state.data = res;
    } catch (err) {
      state.errorMsg = err.message || "Could not load Peer Catalyst metrics";
    } finally {
      state.loading = false;
      render();
    }
  }

  async function mutateConfig(patch, okBanner) {
    if (!state.passkey) return;
    state.loading = true;
    state.errorMsg = "";
    state.flashMsg = "";
    render();
    try {
      const res = await callRpc(
        "fp_admin_update_catalyst_config",
        Object.assign({ p_admin_passkey: state.passkey }, patch)
      );
      if (!res || !res.ok) throw new Error((res && res.error) || "Update failed");
      state.flashMsg = okBanner || "✓ Peer Catalyst settings updated";
      await refreshDashboard();
    } catch (err) {
      state.loading = false;
      state.errorMsg = err.message || "Update error";
      render();
    }
  }

  async function triggerZero404OrphanSweep() {
    if (state.sweeping) return;
    state.sweeping = true;
    state.flashMsg = "";
    state.errorMsg = "";
    render();
    try {
      let j = null;
      const useEdge = Boolean(state.data && state.data.config && state.data.config.use_edge_function);
      let usedEngine = useEdge ? "Gemini Edge Function" : "PostgreSQL Zero-CLI Engine";

      if (useEdge) {
        try {
          const key = String(CFG.SUPABASE_ANON_KEY || CFG.SUPABASE_KEY || "").trim();
          const fnUrl = String(CFG.SUPABASE_URL).replace(/\/+$/, "") + "/functions/v1/saathi-peer-catalyst";
          const res = await fetch(fnUrl, {
            method: "POST",
            headers: sbHeaders(key.startsWith("eyJ")),
            body: JSON.stringify({ mode: "sweep_orphans", force: true, admin_passkey: state.passkey })
          });
          if (res && res.ok) j = await res.json().catch(function () { return null; });
        } catch (eEdge) {}
      }

      if (!j || j.ok === false) {
        usedEngine = "PostgreSQL Zero-CLI Engine";
        j = await callRpc("fp_run_zero_cli_orphan_rescue", {
          p_admin_passkey: state.passkey,
          p_force: true,
          p_limit: 4
        });
      }

      state.flashMsg = (j && j.skipped)
        ? "ℹ️ Sweep skipped (" + usedEngine + "): " + j.reason
        : "✓ Orphan sweep complete via " + usedEngine + " — bridged " + Number((j && j.processed) || 0) + " unanswered post(s)";
      await refreshDashboard();
    } catch (err) {
      state.errorMsg = "Orphan sweep error: " + (err.message || "check SQL setup");
    } finally {
      state.sweeping = false;
      render();
    }
  }

  async function runSqlHealthProbe() {
    if (state.probing || !state.passkey) return;
    if (state.healthReport) {
      state.healthReport = null;
      render();
      return;
    }
    state.probing = true;
    state.errorMsg = "";
    render();
    try {
      const rep = await callRpc("fp_admin_debug_catalyst_health", {
        p_admin_passkey: state.passkey,
        p_sample_crop: "mustard",
        p_sample_district: "Dausa"
      });
      state.healthReport = rep;
    } catch (err) {
      state.errorMsg = "Health Probe error: " + (err.message || "verify v5.0 SQL setup");
    } finally {
      state.probing = false;
      render();
    }
  }

  function exportCsv() {
    if (!state.data) return;
    const rows = [
      ["Date_IST", "Instant_Peer_Pings", "AI_Orphan_Bridges", "Bell_Nudges_Sent", "Seen", "Acted", "Conversion_Pct"]
    ];
    (state.data.daily_series || []).forEach(function (r) {
      rows.push([r.date_iso, r.instant_pings, r.orphan_bridges, r.sent, r.seen, r.acted, r.action_pct + "%"]);
    });
    const csv = rows.map(function (line) {
      return line.map(function (v) { return '"' + String(v == null ? "" : v).replace(/"/g, '""') + '"'; }).join(",");
    }).join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "fasalpanna-peer-catalyst-" + state.windowDays + "d.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function computeStatusBadge(cfg, istHour) {
    if (!cfg || !cfg.is_enabled) return { cls: "paused", txt: "⏸️ Paused" };
    const s = Number(cfg.quiet_hours_start_ist ?? 21);
    const e = Number(cfg.quiet_hours_end_ist ?? 6);
    const quiet = s > e ? (istHour >= s || istHour < e) : (istHour >= s && istHour < e);
    if (quiet) return { cls: "quiet", txt: "🌙 IST Quiet Hours (" + s + ":00–" + e + ":00)" };
    return { cls: "live", txt: "🟢 Live • Zero-UI + Human-First (" + cfg.wait_for_human_minutes + "m)" };
  }

  function render() {
    if (!rootHost) return;
    injectStyles();

    if (!state.passkey || !state.data) {
      rootHost.innerHTML = `
        <section class="fpadm-cat-card" id="fpAdminCatalystDeskCard">
          <div class="fpadm-cat-hdr" style="border-bottom:none;padding-bottom:0">
            <div class="fpadm-cat-title">
              <span style="font-size:1.35rem">🌾</span>
              <div>
                <h3>Saathi Peer Catalyst • Zero-UI Control &amp; Debug Tower</h3>
                <div class="fpadm-cat-sub">Enter your Agronomist Passkey (<code>fp_admin_secrets</code>) or Portal Approver Passkey to unlock.</div>
              </div>
            </div>
            <form id="fpAdmCatUnlockForm" style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
              <input type="password" id="fpAdmCatPassInp" placeholder="Admin / Agronomist Passkey" required
                style="height:36px;border-radius:9px;border:1px solid #cbd5e1;padding:0 11px;font-size:.82rem;font-weight:700">
              <button type="submit" class="fpadm-cat-btn primary" style="height:36px" ${state.loading ? "disabled" : ""}>
                ${state.loading ? "Verifying..." : "🔓 Unlock Desk"}
              </button>
            </form>
          </div>
          ${state.errorMsg ? `<div class="fpadm-cat-msg err">⚠️ ${esc(state.errorMsg)}</div>` : ""}
        </section>
      `;
      rootHost.querySelector("#fpAdmCatUnlockForm")?.addEventListener("submit", function (ev) {
        ev.preventDefault();
        const v = (rootHost.querySelector("#fpAdmCatPassInp")?.value || "").trim();
        if (!v) return;
        state.passkey = v;
        refreshDashboard();
      });
      return;
    }

    const d = state.data;
    const cfg = d.config || {};
    const k = d.kpis || {};
    const badge = computeStatusBadge(cfg, Number(d.ist_hour_now || 12));
    const daily = Array.isArray(d.daily_series) ? d.daily_series : [];
    const recent = Array.isArray(d.recent_nudges) ? d.recent_nudges : [];
    const directory = Array.isArray(d.peer_directory) ? d.peer_directory : [];
    const qLow = state.peerQuery.trim().toLowerCase();
    const filteredPeers = qLow
      ? directory.filter(function (p) {
          return (
            String(p.handle || "").toLowerCase().indexOf(qLow) !== -1 ||
            String(p.display_name || "").toLowerCase().indexOf(qLow) !== -1 ||
            String(p.district || "").toLowerCase().indexOf(qLow) !== -1 ||
            String(p.role_tag || "").toLowerCase().indexOf(qLow) !== -1
          );
        })
      : directory;

    rootHost.innerHTML = `
      <section class="fpadm-cat-card" id="fpAdminCatalystDeskCard">
        <div class="fpadm-cat-hdr">
          <div class="fpadm-cat-title">
            <span style="font-size:1.4rem">🌾</span>
            <div>
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
                <h3>Saathi Peer Catalyst</h3>
                <span class="fpadm-cat-pill ${badge.cls}">${esc(badge.txt)}</span>
              </div>
              <div class="fpadm-cat-sub">Agent <b>@${esc(cfg.ai_agent_handle || "fasal.saathi")}</b> • Zero-UI Headless Mode • Engine: <b>${cfg.use_edge_function ? "Gemini Edge Fn" : "PostgreSQL Zero-CLI"}</b></div>
            </div>
          </div>

          <div class="fpadm-cat-actions">
            ${[7, 14, 30].map(function (w) {
              return `<button type="button" class="fpadm-cat-btn ${state.windowDays === w ? "active-win" : ""}" data-cat-win="${w}">${w}d</button>`;
            }).join("")}
            <button type="button" class="fpadm-cat-btn" id="fpAdmCatProbeBtn" ${state.probing ? "disabled" : ""}>
              ${state.probing ? "🩺 Probing..." : (state.healthReport ? "🩺 Hide Debug" : "🩺 Debug Health")}
            </button>
            <button type="button" class="fpadm-cat-btn" id="fpAdmCatGuardBtn">⚙️ Guardrails</button>
            <button type="button" class="fpadm-cat-btn" id="fpAdmCatSweepBtn" ${state.sweeping ? "disabled" : ""}>
              ${state.sweeping ? "⏳ Sweeping..." : "⚡ Sweep Orphans"}
            </button>
            <button type="button" class="fpadm-cat-btn" id="fpAdmCatCsvBtn">📥 CSV</button>
            <button type="button" class="fpadm-cat-btn" id="fpAdmCatRefreshBtn" ${state.loading ? "disabled" : ""}>↻</button>
            <button type="button" class="fpadm-cat-btn ${cfg.is_enabled ? "danger" : "primary"}" id="fpAdmCatToggleBtn" ${state.loading ? "disabled" : ""}>
              ${cfg.is_enabled ? "⏸️ Pause" : "▶️ Resume"}
            </button>
          </div>
        </div>

        ${state.flashMsg ? `<div class="fpadm-cat-msg ok">${esc(state.flashMsg)}</div>` : ""}
        ${state.errorMsg ? `<div class="fpadm-cat-msg err">⚠️ ${esc(state.errorMsg)}</div>` : ""}
        ${state.healthReport ? `<pre class="fpadm-cat-probe">${esc(JSON.stringify(state.healthReport, null, 2))}</pre>` : ""}

        ${state.showGuardrails ? `
          <form class="fpadm-cat-guard" id="fpAdmCatGuardForm">
            <div class="fpadm-cat-ggrid">
              <div>
                <label>Human-First Wait (mins)</label>
                <input type="number" id="fpCatWaitInp" min="5" max="240" value="${esc(cfg.wait_for_human_minutes)}">
              </div>
              <div>
                <label>Max Bell Nudges / 24h</label>
                <input type="number" id="fpCatCapInp" min="1" max="5" value="${esc(cfg.max_inapp_nudges_per_24h)}">
              </div>
              <div>
                <label>Quiet Start (IST Hour 0–23)</label>
                <input type="number" id="fpCatQsInp" min="0" max="23" value="${esc(cfg.quiet_hours_start_ist)}">
              </div>
              <div>
                <label>Quiet End (IST Hour 0–23)</label>
                <input type="number" id="fpCatQeInp" min="0" max="23" value="${esc(cfg.quiet_hours_end_ist)}">
              </div>
            </div>
            <label style="display:flex;align-items:center;gap:8px;margin-top:10px;font-size:.75rem;font-weight:800;color:#065f46;cursor:pointer">
              <input type="checkbox" id="fpCatEdgeChk" ${cfg.use_edge_function ? "checked" : ""}>
              <span>Use deployed <code>saathi-peer-catalyst</code> Gemini Edge Function (leave unchecked for 0-404 PostgreSQL Zero-CLI mode)</span>
            </label>
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:10px;flex-wrap:wrap">
              <button type="button" class="fpadm-cat-btn" id="fpAdmCatResetBackoffBtn">
                🔄 Reset 72h+ Cooldowns (${esc(k.fatigued_peers || 0)} peers)
              </button>
              <button type="submit" class="fpadm-cat-btn primary">✓ Save Guardrails</button>
            </div>
          </form>
        ` : ""}

        <div class="fpadm-cat-grid">
          <div class="fpadm-cat-kpi">
            <small>Peer Action Conversion (${esc(k.window_days)}d)</small>
            <strong>${esc(k.action_pct)}%</strong>
            <span>${esc(k.nudges_acted)} acted / ${esc(k.nudges_sent)} sent (${esc(k.seen_pct)}% seen)</span>
          </div>
          <div class="fpadm-cat-kpi">
            <small>Human-First Resolution</small>
            <strong>${esc(k.human_first_pct)}%</strong>
            <span>${esc(k.human_first_resolved)} posts answered organically before AI timer</span>
          </div>
          <div class="fpadm-cat-kpi">
            <small>Orphan Posts Rescued</small>
            <strong>${esc(k.orphan_bridges)}</strong>
            <span>${esc(k.posts_pinged)} instant peer matches triggered</span>
          </div>
          <div class="fpadm-cat-kpi">
            <small>Peer Graph Health</small>
            <strong>${esc(k.active_peers_24h)} / ${esc(k.tracked_peers)}</strong>
            <span style="color:#475569">24h active • ${esc(k.fatigued_peers)} backoff • ${esc(k.muted_peers)} muted</span>
          </div>
        </div>

        <div class="fpadm-cat-split">
          <div class="fpadm-cat-box">
            <h4>
              <span>📊 Daily Peer-Bridge Funnel (IST)</span>
              <small style="color:#64748b;font-weight:700">Last ${esc(k.window_days)} days</small>
            </h4>
            <table class="fpadm-cat-tbl">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Pings</th>
                  <th>AI Bridges</th>
                  <th>Nudges</th>
                  <th>Seen</th>
                  <th>Acted</th>
                  <th>Conv %</th>
                </tr>
              </thead>
              <tbody>
                ${daily.map(function (r) {
                  return `<tr>
                    <td><b>${esc(r.label)}</b></td>
                    <td>${esc(r.instant_pings)}</td>
                    <td>${esc(r.orphan_bridges)}</td>
                    <td>${esc(r.sent)}</td>
                    <td>${esc(r.seen)}</td>
                    <td><b>${esc(r.acted)}</b></td>
                    <td style="color:${Number(r.action_pct) > 0 ? "#047857" : "#64748b"};font-weight:800">${esc(r.action_pct)}%</td>
                  </tr>`;
                }).join("")}
              </tbody>
            </table>
          </div>

          <div class="fpadm-cat-box">
            <h4>
              <span>🔗 Recent Peer Bridges</span>
              <small style="color:#64748b;font-weight:700">1-tap thread check &amp; mute</small>
            </h4>
            ${recent.length === 0
              ? `<div style="font-size:.76rem;color:#64748b;padding:12px 0">No peer nudges dispatched yet. Publish a live post or click <b>⚡ Sweep Orphans</b>.</div>`
              : recent.map(function (n) {
                  const statusIcon = n.was_acted_on ? "✅ Acted" : (n.is_seen ? "👀 Seen" : "⏳ Queued");
                  const postHref = n.target_post_id
                    ? `${CFG.MAIN_APP_URL}/#tab=community&post=${encodeURIComponent(n.target_post_id)}`
                    : `${CFG.MAIN_APP_URL}/#tab=community`;
                  return `<div class="fpadm-cat-row">
                    <div style="min-width:0">
                      <div style="font-weight:800;color:#0f172a;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">
                        @${esc(n.source_handle || "post")} → <span style="color:#047857">@${esc(n.target_handle)}</span>
                      </div>
                      <div style="font-size:.68rem;color:#64748b">${esc(n.time_ist)} • ${statusIcon} • Score ${esc(n.match_score)}</div>
                    </div>
                    <div style="display:flex;gap:5px;flex-shrink:0">
                      <a href="${esc(postHref)}" target="_blank" rel="noopener" class="fpadm-cat-btn" style="height:26px;padding:0 8px;font-size:.68rem;text-decoration:none">Post ↗</a>
                      <button type="button" class="fpadm-cat-btn" style="height:26px;padding:0 8px;font-size:.68rem"
                        data-mute-h="${esc(n.target_handle)}" data-mute-next="${n.target_muted ? "false" : "true"}">
                        ${n.target_muted ? "🔊 Unmute" : "🔕 Mute"}
                      </button>
                    </div>
                  </div>`;
                }).join("")}
          </div>
        </div>

        <div class="fpadm-cat-box" style="margin-top:12px">
          <h4>
            <span>👥 Tracked Community Peer Graph (${esc(filteredPeers.length)})</span>
            <input type="search" id="fpAdmPeerSearchInp" placeholder="Search @handle, district, role..."
              value="${esc(state.peerQuery)}" style="height:30px;border-radius:8px;border:1px solid #cbd5e1;padding:0 10px;font-size:.75rem;min-width:210px">
          </h4>
          <table class="fpadm-cat-tbl">
            <thead>
              <tr>
                <th>@Handle</th>
                <th>Role</th>
                <th>District</th>
                <th>Crops</th>
                <th>Helpful Replies</th>
                <th>Cooldown</th>
                <th>Last Organic</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              ${filteredPeers.length === 0
                ? `<tr><td colspan="8" style="color:#64748b;text-align:center;padding:12px">No matching peers in memory yet.</td></tr>`
                : filteredPeers.slice(0, 25).map(function (p) {
                    const cdTxt = p.muted_catalyst
                      ? "🔕 Muted"
                      : (Number(p.consecutive_ignored) >= 3 ? "168h Backoff" : (Number(p.consecutive_ignored) === 2 ? "72h Backoff" : "🟢 Ready"));
                    const cropsTxt = Array.isArray(p.crops) && p.crops.length ? p.crops.slice(0, 3).join(", ") : "—";
                    return `<tr>
                      <td><b>@${esc(p.handle)}</b></td>
                      <td>${esc(p.role_tag)}</td>
                      <td>${esc(p.district || p.state_code || "—")}</td>
                      <td>${esc(cropsTxt)}</td>
                      <td><b>${esc(p.helpful_replies_count || 0)}</b></td>
                      <td>${esc(cdTxt)}</td>
                      <td>${esc(p.last_active_ist || "—")}</td>
                      <td style="display:flex;gap:5px">
                        ${Number(p.consecutive_ignored) > 0 ? `<button type="button" class="fpadm-cat-btn" style="height:24px;padding:0 7px;font-size:.68rem" data-reset-one="${esc(p.handle)}">Reset</button>` : ""}
                        <button type="button" class="fpadm-cat-btn" style="height:24px;padding:0 7px;font-size:.68rem"
                          data-mute-h="${esc(p.handle)}" data-mute-next="${p.muted_catalyst ? "false" : "true"}">
                          ${p.muted_catalyst ? "Unmute" : "Mute"}
                        </button>
                      </td>
                    </tr>`;
                  }).join("")}
            </tbody>
          </table>
        </div>
      </section>
    `;

    rootHost.querySelectorAll("[data-cat-win]").forEach(function (b) {
      b.addEventListener("click", function () {
        state.windowDays = Number(b.getAttribute("data-cat-win") || 7);
        refreshDashboard();
      });
    });

    rootHost.querySelector("#fpAdmCatProbeBtn")?.addEventListener("click", runSqlHealthProbe);
    rootHost.querySelector("#fpAdmCatCsvBtn")?.addEventListener("click", exportCsv);
    rootHost.querySelector("#fpAdmCatRefreshBtn")?.addEventListener("click", refreshDashboard);
    rootHost.querySelector("#fpAdmCatSweepBtn")?.addEventListener("click", triggerZero404OrphanSweep);

    rootHost.querySelector("#fpAdmCatToggleBtn")?.addEventListener("click", function () {
      mutateConfig(
        { p_is_enabled: !cfg.is_enabled },
        !cfg.is_enabled ? "▶️ Peer Catalyst resumed live" : "⏸️ Peer Catalyst paused globally"
      );
    });

    rootHost.querySelector("#fpAdmCatGuardBtn")?.addEventListener("click", function () {
      state.showGuardrails = !state.showGuardrails;
      render();
    });

    rootHost.querySelector("#fpAdmCatGuardForm")?.addEventListener("submit", function (ev) {
      ev.preventDefault();
      mutateConfig({
        p_wait_for_human_minutes: Number(rootHost.querySelector("#fpCatWaitInp")?.value || 25),
        p_max_inapp_nudges_per_24h: Number(rootHost.querySelector("#fpCatCapInp")?.value || 1),
        p_quiet_hours_start_ist: Number(rootHost.querySelector("#fpCatQsInp")?.value || 21),
        p_quiet_hours_end_ist: Number(rootHost.querySelector("#fpCatQeInp")?.value || 6),
        p_use_edge_function: Boolean(rootHost.querySelector("#fpCatEdgeChk")?.checked)
      }, "✓ Catalyst guardrails saved");
    });

    rootHost.querySelector("#fpAdmCatResetBackoffBtn")?.addEventListener("click", function () {
      mutateConfig({ p_reset_fatigued_backoff: true }, "✓ Cleared 72h+ peer cooldown counters");
    });

    rootHost.querySelectorAll("[data-mute-h]").forEach(function (b) {
      b.addEventListener("click", function () {
        const h = b.getAttribute("data-mute-h");
        const nextMute = b.getAttribute("data-mute-next") === "true";
        mutateConfig(
          { p_mute_handle: h, p_mute_state: nextMute },
          (nextMute ? "🔕 Muted @" : "🔊 Unmuted @") + h + " from catalyst pings"
        );
      });
    });

    rootHost.querySelectorAll("[data-reset-one]").forEach(function (b) {
      b.addEventListener("click", function () {
        const h = b.getAttribute("data-reset-one");
        mutateConfig({ p_reset_handle: h }, "✓ Reset cooldown for @" + h);
      });
    });

    const pSearch = rootHost.querySelector("#fpAdmPeerSearchInp");
    if (pSearch) {
      pSearch.addEventListener("input", function (e) {
        const pos = e.target.selectionStart;
        state.peerQuery = e.target.value;
        render();
        const again = document.getElementById("fpAdmPeerSearchInp");
        if (again) {
          again.focus();
          try { again.setSelectionRange(pos, pos); } catch (err) {}
        }
      });
    }
  }

  function mount(targetSelectorOrEl) {
    let el = typeof targetSelectorOrEl === "string"
      ? document.querySelector(targetSelectorOrEl)
      : targetSelectorOrEl;
    if (!el) el = document.getElementById("fpPeerCatalystAdminMount");
    if (!el) {
      const hostContainer = document.querySelector("main, .container, #app") || document.body;
      el = document.createElement("div");
      el.id = "fpPeerCatalystAdminMount";
      hostContainer.appendChild(el);
    }
    rootHost = el;
    state.passkey = detectExistingAdminPasskey();
    if (state.passkey) refreshDashboard();
    else render();
  }

  window.FPCatalystAdminCard = {
    mount: mount,
    refresh: refreshDashboard,
    probeHealth: runSqlHealthProbe,
    setPasskey: function (key) {
      state.passkey = String(key || "").trim();
      refreshDashboard();
    }
  };

  function autoBoot() {
    const dedicatedMount = document.getElementById("fpPeerCatalystAdminMount");
    const scriptTag = document.querySelector('script[src*="fp-admin-catalyst-card.js"]');
    if (dedicatedMount || (scriptTag && scriptTag.getAttribute("data-auto-mount") !== "false")) {
      mount(dedicatedMount);
    }
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", autoBoot);
  } else {
    autoBoot();
  }
})();
