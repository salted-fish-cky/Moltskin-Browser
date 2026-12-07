/* ============================================================================
 * 工作台模式切换器 · 智能内存池（时间片换出） · 社媒运营工作台（月历 / 数据检测 / 询盘雷达）
 * ============================================================================ */
(function initWorkspaceModesAndSocialOps() {
  const WS_MODES = {
    base: { label: "基础环境", sub: "指纹窗口、住宅代理池与加密保险箱", defaultPage: "windows" },
    social: { label: "社媒运营", sub: "账号看板、定时发帖日历、自动养号与竞品监听", defaultPage: "social-analytics", special: true },
    ai_web: { label: "AI 网页", sub: "Claude / ChatGPT / Gemini 防封防降智稳定环境", defaultPage: "ai-web-hub", special: true, beta: true },
    ecommerce: { label: "跨境电商", sub: "一店一固定代理 IP、测试宽带/机房 IP 与老店 Cookie 免登录导入", defaultPage: "ecommerce-hub", special: true, beta: true },
    scraper: { label: "数据采集", sub: "多小号轮流抓取达人邮箱、客户联系方式与商品评价，抓完自动休眠省内存", defaultPage: "scraper-hub", special: true, beta: true },
  };
  const SPECIAL_MODES = ["social", "ai_web", "ecommerce", "scraper"];

  let defaultSpecialMode = localStorage.getItem("moltskin.ws_default_special") || "social";
  if (!SPECIAL_MODES.includes(defaultSpecialMode)) defaultSpecialMode = "social";

  let currentWsMode = localStorage.getItem("moltskin.ws_mode") || "base";
  if (!WS_MODES[currentWsMode]) currentWsMode = "base";

  function syncSpecialSlotButton() {
    const slotBtn = $("wsSpecialSlotBtn");
    if (!slotBtn) return;
    const meta = WS_MODES[defaultSpecialMode] || WS_MODES.social;
    slotBtn.dataset.wsPick = defaultSpecialMode;
    slotBtn.innerHTML = `${esc(meta.label)}${meta.beta ? '<span class="ws-beta-tag ws-slot-beta">Beta</span>' : ""}`;
  }

  function applyWsModeDom(mode) {
    currentWsMode = WS_MODES[mode] ? mode : "base";
    localStorage.setItem("moltskin.ws_mode", currentWsMode);
    syncSpecialSlotButton();
    const side = $("sidePanel");
    if (side) side.dataset.wsMode = currentWsMode;
    document.querySelectorAll("#wsModeSwitcher [data-ws-pick]").forEach((btn) => {
      const active = btn.dataset.wsPick === currentWsMode;
      btn.classList.toggle("active", active);
      btn.setAttribute("aria-selected", String(active));
    });
    const moreBtn = $("wsMoreModesBtn");
    if (moreBtn) {
      const unpinnedActive = currentWsMode !== "base" && currentWsMode !== defaultSpecialMode;
      moreBtn.classList.toggle("active", unpinnedActive);
    }
  }

  function buildWsMenuPopoverHtml() {
    const itemsHtml = Object.entries(WS_MODES).map(([key, meta]) => {
      const isCur = currentWsMode === key;
      const isDefaultSpecial = meta.special && defaultSpecialMode === key;
      const curTag = isCur ? '<span class="ws-stage-tag">当前</span>' : "";
      let pinControl = "";
      if (meta.special) {
        pinControl = isDefaultSpecial
          ? '<span class="ws-stage-tag is-default">默认展示</span>'
          : `<button type="button" class="ws-default-btn" data-ws-set-default="${key}">设为默认</button>`;
      }
      return `
        <div class="ws-pop-item" role="menuitem" tabindex="0" data-ws-menu-pick="${key}">
          <div class="ws-pop-top">
            <span class="ws-pop-title-wrap"><span>${esc(meta.label)}</span>${meta.beta ? '<span class="ws-beta-tag">Beta</span>' : ""}</span>
            <span class="ws-pop-badges">${curTag}${pinControl}</span>
          </div>
          <div class="ws-pop-sub">${esc(meta.sub)}</div>
        </div>
      `;
    }).join("");
    return `<div class="pop-title">切换业务工作台</div>${itemsHtml}`;
  }

  window.setDefaultSpecialWorkspace = async function setDefaultSpecialWorkspace(mode, switchNow = true) {
    if (!SPECIAL_MODES.includes(mode)) return;
    defaultSpecialMode = mode;
    localStorage.setItem("moltskin.ws_default_special", mode);
    syncSpecialSlotButton();
    if (switchNow) {
      window.setWorkspaceMode(mode, true);
    } else {
      applyWsModeDom(currentWsMode);
    }
    try {
      await api("/settings", {
        method: "PUT",
        body: JSON.stringify({ default_special_workspace: mode }),
      });
    } catch (_) { /* best-effort persistence */ }
    toast(`已将「${WS_MODES[mode].label}」设为默认展示工作台`);
  };

  window.setWorkspaceMode = function setWorkspaceMode(mode, navigateDefault = false) {
    applyWsModeDom(mode);
    if (navigateDefault && WS_MODES[currentWsMode]) {
      go(WS_MODES[currentWsMode].defaultPage);
    }
  };

  window.syncWorkspaceModeForPage = function syncWorkspaceModeForPage(page) {
    if (currentWsMode && document.querySelector(`.nav-group[data-ws-group="${currentWsMode}"] [data-page="${page}"]`)) {
      return;
    }
    if (["social-analytics", "social-calendar", "social-warmup", "social-radar"].includes(page)) {
      applyWsModeDom("social");
    } else if (page === "ai-web-hub") {
      applyWsModeDom("ai_web");
    } else if (["ecommerce-hub", "ecommerce-preflight", "ecommerce-migration", "ecommerce-listings", "ecommerce-profit", "ecommerce-voc"].includes(page)) {
      applyWsModeDom("ecommerce");
    } else if (["scraper-hub", "scraper-cli", "scraper-results"].includes(page)) {
      applyWsModeDom("scraper");
    } else if (["groups", "proxies", "vault", "extensions", "schedules", "logs", "settings"].includes(page)) {
      applyWsModeDom("base");
    }
  };

  applyWsModeDom(currentWsMode);
  api("/settings").then((cfg) => {
    const saved = cfg && cfg.default_special_workspace;
    if (SPECIAL_MODES.includes(saved) && saved !== defaultSpecialMode) {
      defaultSpecialMode = saved;
      localStorage.setItem("moltskin.ws_default_special", saved);
      applyWsModeDom(currentWsMode);
    }
  }).catch(() => {});

  $("wsModeSwitcher")?.addEventListener("click", (e) => {
    const pick = e.target.closest("[data-ws-pick]");
    if (pick) {
      window.setWorkspaceMode(pick.dataset.wsPick, true);
      return;
    }
    const more = e.target.closest("#wsMoreModesBtn");
    if (more) {
      openPop(more, buildWsMenuPopoverHtml(), { align: "left" });
    }
  });

  $("pop")?.addEventListener("click", (e) => {
    const pinBtn = e.target.closest("[data-ws-set-default]");
    if (pinBtn) {
      e.stopPropagation();
      const targetMode = pinBtn.dataset.wsSetDefault;
      closePop();
      window.setDefaultSpecialWorkspace(targetMode, true);
      return;
    }
    const pick = e.target.closest("[data-ws-menu-pick]");
    if (!pick) return;
    closePop();
    window.setWorkspaceMode(pick.dataset.wsMenuPick, true);
  });

  $("sideMemStrip")?.addEventListener("click", () => go("memory-pool"));

  function profileOptionsHtml(includeEmptyLabel = "") {
    const sorted = [...(state.profiles || [])].sort((a, b) => profileSeq(a.id) - profileSeq(b.id));
    const head = includeEmptyLabel ? `<option value="">${esc(includeEmptyLabel)}</option>` : "";
    return head + sorted.map((p) => {
      const plat = p.social_platform ? ` · ${p.social_platform.split(",")[0]}` : "";
      return `<option value="${esc(p.id)}">#${profileSeq(p.id)} ${esc(p.name)}${esc(plat)}</option>`;
    }).join("");
  }

  function fmtCompact(n) {
    const num = Number(n || 0);
    if (num >= 1e6) return (num / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
    if (num >= 1e4) return (num / 1e4).toFixed(1).replace(/\.0$/, "") + "w";
    return num.toLocaleString("zh-CN");
  }

  /* ---------------- 1. 全局智能内存池与闲置休眠换出 ---------------- */
  async function refreshSideMemSummary() {
    try {
      const data = await api("/memory-pool");
      if ($("sideMemSummary")) {
        $("sideMemSummary").textContent = `驻留 ${data.resident_count}/${data.config.max_concurrent} · 休眠 ${data.hibernated_count}`;
      }
      if ($("navHibernated")) {
        $("navHibernated").hidden = !data.hibernated_count;
        $("navHibernated").textContent = String(data.hibernated_count);
      }
      return data;
    } catch (_) {
      return null;
    }
  }

  window.hibernateWindowById = async function hibernateWindowById(profileId) {
    try {
      const res = await api(`/profiles/${profileId}/hibernate`, {
        method: "POST",
        body: JSON.stringify({ reason: "manual", force: true }),
      });
      const tabCnt = (res.saved_tabs || []).length;
      toast(`已休眠释放内存${tabCnt ? `（保留 ${tabCnt} 个标签页）` : ""}`);
      await refresh();
      await refreshSideMemSummary();
      if (state.page === "memory-pool") window.loadMemoryPool();
    } catch (err) {
      toast(err.message, true);
    }
  };

  window.togglePinResidentById = async function togglePinResidentById(profileId) {
    const prof = (state.profiles || []).find((x) => x.id === profileId);
    const nextPinned = !(prof && prof.pinned_resident);
    try {
      await api(`/profiles/${profileId}/pin-resident`, {
        method: "POST",
        body: JSON.stringify({ pinned_resident: nextPinned }),
      });
      toast(nextPinned ? "已设为常驻锁定（豁免自动休眠换出）" : "已解除常驻锁定");
      await refresh();
      if (state.page === "memory-pool") window.loadMemoryPool();
    } catch (err) {
      toast(err.message, true);
    }
  };

  function resolveMemRowBrand(profileId, winName) {
    const prof = (state.profiles || []).find((p) => p.id === profileId);
    const plats = prof ? parseProfilePlatforms(prof) : [];
    if (plats.length && socialMeta(plats[0], prof)) return socialMeta(plats[0], prof);
    const low = String(winName || "").toLowerCase();
    for (const [k, meta] of Object.entries(SOCIAL_META)) {
      if (k === "custom") continue;
      if (low.includes(meta.label.toLowerCase()) || low.includes(k)) return meta;
    }
    return SOCIAL_META.custom;
  }

  function syncMemPolicyStatusUi(markDirty = false) {
    const pill = $("memGovStatusPill");
    const govOn = Boolean($("memGovEnabled")?.checked);
    const swapOn = Boolean($("memAutoSwap")?.checked);
    if (pill) {
      pill.classList.toggle("off", !govOn);
      pill.textContent = !govOn
        ? "已暂停自动回收"
        : (swapOn ? "已启用 · 满额自动腾挪" : "已启用 · 仅闲置回收");
    }
    const saveBtn = $("memPolicySaveBtn");
    if (saveBtn) {
      saveBtn.classList.toggle("primary", Boolean(markDirty));
      saveBtn.textContent = markDirty ? "保存修改" : "保存策略";
    }
  }

  window.loadMemoryPool = async function loadMemoryPool() {
    if (!state.profiles?.length && typeof refresh === "function") {
      await refresh({ silent: true }).catch(() => {});
    }
    const data = await refreshSideMemSummary();
    if (!data) return;
    const cfg = data.config || {};
    if ($("memGovEnabled")) $("memGovEnabled").checked = Boolean(cfg.memory_governor_enabled);
    if ($("memMaxConc")) $("memMaxConc").value = cfg.max_concurrent ?? 10;
    if ($("memIdleMin")) $("memIdleMin").value = cfg.idle_hibernate_minutes ?? 20;
    if ($("memAutoSwap")) $("memAutoSwap").checked = Boolean(cfg.auto_swap_on_cap);
    if ($("memSliceConc")) $("memSliceConc").value = cfg.timeslice_concurrency ?? 3;
    syncMemPolicyStatusUi(false);

    const capPct = Math.min(100, (data.resident_count / Math.max(1, cfg.max_concurrent)) * 100);
    const totalWinBase = Math.max(data.hibernated_count + data.resident_count, (state.profiles || []).length, 6);
    const savedPct = Math.min(100, (data.hibernated_count / Math.max(1, totalWinBase)) * 100);
    const slicePct = Math.min(100, (data.active_leases_count / Math.max(1, cfg.timeslice_concurrency)) * 100);
    const swapTotal = data.stats?.total_hibernations || 0;
    const swapPct = Math.min(100, (swapTotal / Math.max(10, swapTotal)) * 100);

    $("memPoolKpis").innerHTML = `
      <div class="quota-card">
        <div class="quota-top"><span class="quota-label">驻留运行窗口</span><span class="quota-meta">${data.resident_mb.toLocaleString("zh-CN")} MB 物理内存</span></div>
        <div class="quota-main"><div class="quota-value"><strong>${data.resident_count}</strong><span class="quota-limit">/ ${cfg.max_concurrent} 窗上限</span></div></div>
        <div class="quota-track" aria-hidden="true"><span class="bar-resident" style="width:${capPct.toFixed(1)}%"></span></div>
      </div>
      <div class="quota-card">
        <div class="quota-top"><span class="quota-label">已休眠省内存</span><span class="quota-meta">0 MB 进程占用</span></div>
        <div class="quota-main"><div class="quota-value"><strong>${data.hibernated_count}</strong><span class="quota-limit">窗 · 省约 ${data.estimated_saved_mb.toLocaleString("zh-CN")} MB</span></div></div>
        <div class="quota-track" aria-hidden="true"><span class="bar-saved" style="width:${savedPct.toFixed(1)}%"></span></div>
      </div>
      <div class="quota-card">
        <div class="quota-top"><span class="quota-label">时间片波次调度</span><span class="quota-meta">并发槽位 ${cfg.timeslice_concurrency}</span></div>
        <div class="quota-main"><div class="quota-value"><strong>${data.active_leases_count}</strong><span class="quota-limit">运行 · ${data.queued_calendar_tasks} 待跑排期</span></div></div>
        <div class="quota-track" aria-hidden="true"><span class="bar-slice" style="width:${slicePct.toFixed(1)}%"></span></div>
      </div>
      <div class="quota-card">
        <div class="quota-top"><span class="quota-label">累计无损换出</span><span class="quota-meta">自动腾挪 ${data.stats?.auto_swaps || 0} 次</span></div>
        <div class="quota-main"><div class="quota-value"><strong>${swapTotal}</strong><span class="quota-limit">次保存换出</span></div></div>
        <div class="quota-track" aria-hidden="true"><span class="bar-total" style="width:${swapPct.toFixed(1)}%"></span></div>
      </div>`;

    $("memResidentBadge").textContent = String(data.resident_count);
    $("memHibernatedBadge").textContent = String(data.hibernated_count);
    if ($("memHibernatedMeta")) {
      $("memHibernatedMeta").textContent = data.hibernated_count > 0
        ? `共省约 ${data.estimated_saved_mb.toLocaleString("zh-CN")} MB`
        : "唤醒自动恢复会话";
    }

    $("memResidentList").innerHTML = data.resident_windows.length
      ? data.resident_windows.map((w) => {
          const brand = resolveMemRowBrand(w.profile_id, w.name);
          const idleLabel = w.idle_seconds < 60 ? `${w.idle_seconds}s` : `${Math.floor(w.idle_seconds / 60)}m`;
          const badge = w.protected_reason
            ? `<span class="ops-badge accent">${esc(w.protected_reason)}</span>`
            : `<span class="ops-badge">闲置 ${esc(idleLabel)}</span>`;
          const seq = profileSeq(w.profile_id);
          return `<div class="mini-row">
            ${brand === SOCIAL_META.custom ? `<span class="mem-row-ico is-neutral"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="4" width="19" height="16" rx="2.5"/><path d="M2.5 9h19"/><path d="M6 6.5h.01M9 6.5h.01"/></svg></span>` : `<span class="mem-row-ico" style="background:${brand.color}">${brandIcon(brand.icon)}</span>`}
            <div class="grow">
              <div class="nm-line">
                ${seq ? `<span class="home-seq">#${seq}</span>` : ""}
                <span class="nm">${esc(w.name)}</span>
                ${badge}
              </div>
              <div class="sub">PID ${w.pid || "—"} · <strong>${w.memory_mb} MB</strong>${w.account_username ? ` · ${esc(w.account_username)}` : ""}</div>
            </div>
            <div class="mini-row-actions">
              <button class="btn small" type="button" data-mem-pin="${esc(w.profile_id)}">${w.pinned_resident ? "取消常驻" : "常驻"}</button>
              <button class="btn small" type="button" data-mem-hib="${esc(w.profile_id)}">休眠</button>
            </div>
          </div>`;
        }).join("")
      : `<div class="panel-empty-clean">
          <span class="empty-badge"><svg class="i"><use href="#i-window"/></svg></span>
          <strong>当前无驻留浏览器进程</strong>
          <span>排期任务到点将按时间片静默唤醒并在完成后自动换出</span>
          <button class="btn small" type="button" data-mem-goto-win="1" style="margin-top:8px">查看浏览器窗口</button>
        </div>`;

    $("memHibernatedList").innerHTML = data.hibernated_windows.length
      ? data.hibernated_windows.map((h) => {
          const brand = resolveMemRowBrand(h.profile_id, h.name);
          const tabPreview = (h.tabs || []).map((t) => t.title || t.url).filter(Boolean).slice(0, 2).join(" · ");
          const tabSub = h.tabs_count > 0
            ? `<div class="sub">${h.tabs_count} 个标签页${tabPreview ? ` · ${esc(tabPreview)}` : ""}</div>`
            : "";
          const seq = profileSeq(h.profile_id);
          return `<div class="mini-row">
            ${brand === SOCIAL_META.custom ? `<span class="mem-row-ico is-neutral"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2.5" y="4" width="19" height="16" rx="2.5"/><path d="M2.5 9h19"/><path d="M6 6.5h.01M9 6.5h.01"/></svg></span>` : `<span class="mem-row-ico" style="background:${brand.color}">${brandIcon(brand.icon)}</span>`}
            <div class="grow">
              <div class="nm-line">
                ${seq ? `<span class="home-seq">#${seq}</span>` : ""}
                <span class="nm">${esc(h.name)}</span>
              </div>
              ${tabSub}
            </div>
            <div class="mini-row-actions">
              <span class="mem-row-time">${esc(relTime(h.hibernated_at))}</span>
              <button class="btn small mem-wake-btn" type="button" data-mem-wake="${esc(h.profile_id)}">唤醒</button>
            </div>
          </div>`;
        }).join("")
      : `<div class="panel-empty-clean">
          <span class="empty-badge"><svg class="i"><use href="#i-layers"/></svg></span>
          <strong>暂无休眠窗口</strong>
          <span>闲置超期或手动休眠的窗口会在此保留标签页与登录态</span>
        </div>`;
  };

  $("memPolicyForm")?.addEventListener("input", () => syncMemPolicyStatusUi(true));
  $("memPolicyForm")?.addEventListener("change", () => syncMemPolicyStatusUi(true));

  $("memRefreshBtn")?.addEventListener("click", () => window.loadMemoryPool());
  $("memReclaimAllBtn")?.addEventListener("click", async () => {
    try {
      const res = await api("/memory-pool/reclaim", { method: "POST", body: "{}" });
      toast(res.reclaimed_count
        ? `已无损休眠 ${res.reclaimed_count} 个闲置窗口，释放约 ${res.reclaimed_mb} MB 内存`
        : "当前没有可换出的闲置窗口（常驻或操控中窗口已自动豁免）");
      await refresh();
      window.loadMemoryPool();
    } catch (err) {
      toast(err.message, true);
    }
  });

  $("memPolicyForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/settings", {
        method: "PUT",
        body: JSON.stringify({
          memory_governor_enabled: $("memGovEnabled").checked,
          max_concurrent: Math.max(1, Number($("memMaxConc").value) || 10),
          idle_hibernate_minutes: Math.max(0, Number($("memIdleMin").value) || 0),
          auto_swap_on_cap: $("memAutoSwap").checked,
          timeslice_concurrency: Math.max(1, Number($("memSliceConc").value) || 3),
        }),
      });
      toast("智能内存池与时间片策略已保存");
      await refresh();
      window.loadMemoryPool();
    } catch (err) {
      toast(err.message, true);
    }
  });

  $("page-memory-pool")?.addEventListener("click", async (e) => {
    if (e.target.closest("[data-mem-goto-win]")) return go("windows");
    const pinBtn = e.target.closest("[data-mem-pin]");
    if (pinBtn) return window.togglePinResidentById(pinBtn.dataset.memPin);
    const hibBtn = e.target.closest("[data-mem-hib]");
    if (hibBtn) return window.hibernateWindowById(hibBtn.dataset.memHib);
    const wakeBtn = e.target.closest("[data-mem-wake]");
    if (wakeBtn) {
      await startProfile(wakeBtn.dataset.memWake);
      window.loadMemoryPool();
    }
  });

  /* ---------------- 2. 社媒账号数据与限流异常检测 ---------------- */
  let cachedAnalytics = null;

  function healthBadgeHtml(status) {
    const map = {
      healthy: ["分发正常", "ok"],
      shadowban_risk: ["疑似 0 播限流", "danger"],
      proxy_issue: ["代理异常", "warn"],
      auth_expired: ["需验登录态", "warn"],
      warning: ["延迟偏高", "warn"],
    };
    const [label, cls] = map[status] || ["待检测", ""];
    return `<span class="ops-badge ${cls}">${esc(label)}</span>`;
  }

  function renderAnalyticsTable() {
    if (!cachedAnalytics) return;
    const list = cachedAnalytics.accounts || [];

    $("socialAnalyticsCount").textContent = `共 ${list.length} 个纳管环境`;
    $("socialAnalyticsRows").innerHTML = list.length
      ? list.map((a) => {
          const deltaStr = a.followers_delta > 0 ? `+${fmtCompact(a.followers_delta)}` : String(a.followers_delta || 0);
          const profRef = state.profiles.find((p) => p.id === a.profile_id) || { id: a.profile_id, name: a.profile_name, social_platform: a.platform };
          const platBadge = typeof agentAvatar === "function"
            ? agentAvatar(profRef, true)
            : `<span class="tag">${esc(a.platform || "Web")}</span>`;
          return `<tr>
            <td style="max-width:250px">
              <div style="display:flex;align-items:center;gap:8px;min-width:0">
                ${platBadge}
                <div style="min-width:0">
                  <div style="font-weight:580;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis">#${profileSeq(a.profile_id)} ${esc(a.profile_name)}</div>
                  <div class="muted" style="font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(a.handle)}${a.hibernated ? " · 已休眠省内存" : (a.status === "running" ? " · 运行中" : "")}</div>
                </div>
              </div>
            </td>
            <td class="muted nowrap">${a.proxy_country ? `${esc(flagOf(a.proxy_country))} ${esc(a.proxy_country)}` : (state.directIp?.country ? `${esc(flagOf(state.directIp.country))} 系统网络(${esc(state.directIp.country)})` : "系统网络")}${a.proxy_latency ? ` · ${a.proxy_latency}ms` : ""}</td>
            <td class="nowrap" style="font-variant-numeric:tabular-nums">
              <strong>${fmtCompact(a.followers)}</strong>
              <span class="muted" style="font-size:11.5px;margin-left:4px">(${esc(deltaStr)})</span>
            </td>
            <td style="text-align:right;white-space:nowrap">
              <button class="btn small" type="button" data-sa-post="${esc(a.profile_id)}" data-sa-plat="${esc(a.platform)}">定时发帖</button>
              ${a.status === "running"
                ? `<button class="btn small" type="button" data-sa-stop="${esc(a.profile_id)}">关闭</button>`
                : `<button class="btn small primary" type="button" data-sa-open="${esc(a.profile_id)}">打开</button>`}
            </td>
          </tr>`;
        }).join("")
      : `<tr><td colspan="4" class="panel-empty">暂无匹配的社媒环境记录</td></tr>`;
  }

  window.loadSocialAnalytics = async function loadSocialAnalytics() {
    try {
      const plat = $("socialAnalyticsPlatFilter")?.value || "all";
      const data = await api(`/social-ops/analytics?platform=${encodeURIComponent(plat)}`);
      cachedAnalytics = data;
      const s = data.summary || {};
      const accs = data.accounts || [];
      const totalAcc = Number(s.accounts_total || accs.length || 0);
      const runningCnt = accs.filter((a) => a.status === "running").length;
      const proxiedCnt = accs.filter((a) => Boolean(a.proxy_country || a.proxy_exit_ip)).length;
      const handleCnt = accs.filter((a) => a.handle && a.handle !== "—").length;
      const proxyPct = totalAcc ? Math.round((proxiedCnt / totalAcc) * 100) : 0;
      const handlePct = totalAcc ? Math.round((handleCnt / totalAcc) * 100) : 0;
      $("socialAnalyticsKpis").innerHTML = `
        <div class="quota-card">
          <div class="quota-top"><span class="quota-label">纳管社媒环境</span><span class="quota-meta">运行中 ${runningCnt}</span></div>
          <div class="quota-main"><div class="quota-value"><strong>${totalAcc}</strong><span class="quota-limit">个矩阵号</span></div></div>
          <div class="quota-track" aria-hidden="true"><span style="width:${totalAcc ? 100 : 0}%"></span></div>
        </div>
        <div class="quota-card">
          <div class="quota-top"><span class="quota-label">已绑代理环境</span><span class="quota-meta">${proxyPct}%</span></div>
          <div class="quota-main"><div class="quota-value"><strong>${proxiedCnt}</strong><span class="quota-limit">/ ${totalAcc}</span></div></div>
          <div class="quota-track" aria-hidden="true"><span style="width:${proxyPct}%"></span></div>
        </div>
        <div class="quota-card">
          <div class="quota-top"><span class="quota-label">已绑定账号凭据</span><span class="quota-meta">${handlePct}%</span></div>
          <div class="quota-main"><div class="quota-value"><strong>${handleCnt}</strong><span class="quota-limit">/ ${totalAcc}</span></div></div>
          <div class="quota-track" aria-hidden="true"><span style="width:${handlePct}%"></span></div>
        </div>
        <div class="quota-card">
          <div class="quota-top"><span class="quota-label">矩阵总粉丝规模</span><span class="quota-meta">净变化 ${s.followers_delta >= 0 ? "+" : ""}${fmtCompact(s.followers_delta || 0)}</span></div>
          <div class="quota-main"><div class="quota-value"><strong>${fmtCompact(s.total_followers || 0)}</strong><span class="quota-limit">粉丝</span></div></div>
          <div class="quota-track" aria-hidden="true"><span style="width:${s.total_followers ? 100 : 0}%"></span></div>
        </div>`;
      renderAnalyticsTable();
    } catch (err) {
      toast(err.message, true);
    }
  };

  $("socialAnalyticsPlatFilter")?.addEventListener("change", () => window.loadSocialAnalytics());
  $("socialAnalyticsHealthFilter")?.addEventListener("change", renderAnalyticsTable);
  $("socialAnalyticsRefreshBtn")?.addEventListener("click", () => window.loadSocialAnalytics());
  $("socialExportCsvBtn")?.addEventListener("click", async () => {
    try {
      const res = await fetch("/api/v1/social-ops/analytics/export.csv", {
        headers: { Authorization: "Bearer " + TOKEN },
      });
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `moltskin-social-analytics-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      toast("已导出社媒运营数据报表 CSV");
    } catch (err) {
      toast(err.message, true);
    }
  });

  $("socialInspectAllBtn")?.addEventListener("click", async () => {
    try {
      toast("正在从已打开的社媒窗口同步最新粉丝数…");
      const res = await api("/social-ops/accounts/inspect-all", {
        method: "POST",
        body: JSON.stringify({ auto_launch_slice: false }),
      });
      toast(`已同步 ${res.inspected_count} 个社媒账号状态`);
      window.loadSocialAnalytics();
    } catch (err) {
      toast(err.message, true);
    }
  });

  $("socialAnalyticsRows")?.addEventListener("click", async (e) => {
    const openBtn = e.target.closest("[data-sa-open]");
    if (openBtn) {
      await startProfile(openBtn.dataset.saOpen);
      window.loadSocialAnalytics();
      return;
    }
    const stopBtn = e.target.closest("[data-sa-stop]");
    if (stopBtn) {
      await stopProfile(stopBtn.dataset.saStop);
      window.loadSocialAnalytics();
      return;
    }
    const ins = e.target.closest("[data-sa-inspect]");
    if (ins) {
      try {
        await api(`/social-ops/accounts/${ins.dataset.saInspect}/inspect`, { method: "POST", body: "{}" });
        toast("已同步该账号粉丝数");
        window.loadSocialAnalytics();
      } catch (err) { toast(err.message, true); }
      return;
    }
    const postBtn = e.target.closest("[data-sa-post]");
    if (postBtn) {
      openCalendarTaskModal({
        profile_id: postBtn.dataset.saPost,
        platform: postBtn.dataset.saPlat || "TikTok",
        task_type: "post",
      });
    }
  });

  /* ---------------- 3. 社媒排期与养号月历 ---------------- */
  const nowDate = new Date();
  let calYear = nowDate.getFullYear();
  let calMonth = nowDate.getMonth() + 1;
  let calView = "month";
  let calTasks = [];

  function calMonthStr() {
    return `${calYear}-${String(calMonth).padStart(2, "0")}`;
  }

  const TASK_TYPE_LABEL = {
    post: "定时发帖",
    warmup: "站内养号",
    inspect: "数据体检",
    interact: "互动巡检",
  };
  const TASK_STATUS_LABEL = {
    draft: ["草稿", ""],
    pending_approval: ["待确认发布", "warn"],
    scheduled: ["已排期", "accent"],
    running: ["时间片运行中", "ok"],
    completed: ["已完成", "ok"],
    failed: ["执行异常", "danger"],
    cancelled: ["已取消", ""],
  };

  let calModalMedia = [];
  let cbmQueueItems = [];

  function mediaPreviewUrl(u) {
    if (!u) return "";
    if (String(u).startsWith("/api/v1/social-ops/media/")) {
      return `${u}${u.includes("?") ? "&" : "?"}token=${encodeURIComponent(TOKEN)}`;
    }
    return u;
  }

  function fmtMediaSize(bytes) {
    const n = Number(bytes) || 0;
    if (!n) return "";
    if (n >= 1048576) return `${(n / 1048576).toFixed(1)} MB`;
    return `${Math.max(1, Math.round(n / 1024))} KB`;
  }

  async function uploadSocialMediaFile(file) {
    const res = await fetch(`/api/v1/social-ops/media?filename=${encodeURIComponent(file.name)}`, {
      method: "POST",
      headers: {
        Authorization: "Bearer " + TOKEN,
        "Content-Type": file.type || "application/octet-stream",
      },
      body: file,
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body?.error?.message || "素材上传失败");
    return body.data;
  }

  function renderCalModalMediaList() {
    const box = $("calMediaList");
    if (!box) return;
    box.innerHTML = calModalMedia.map((m, idx) => {
      const thumb = m.kind === "video"
        ? `<video class="cal-media-thumb" src="${esc(mediaPreviewUrl(m.url))}" muted preload="metadata"></video>`
        : `<img class="cal-media-thumb" src="${esc(mediaPreviewUrl(m.url))}" alt="" loading="lazy">`;
      const sub = [m.kind === "video" ? "视频" : "图片", fmtMediaSize(m.size_bytes)].filter(Boolean).join(" · ");
      return `<div class="cal-media-card">
        ${thumb}
        <div class="cal-media-meta">
          <span class="cal-media-name" title="${esc(m.filename || "")}">${esc(m.filename || "素材")}</span>
          <span class="cal-media-sub">${esc(sub)}</span>
        </div>
        <button type="button" class="cal-media-rm" data-cal-med-rm="${idx}" aria-label="移除素材" title="移除素材">${icon("x")}</button>
      </div>`;
    }).join("");
  }

  async function ingestFilesIntoCalModal(fileList) {
    const files = [...(fileList || [])];
    if (!files.length) return;
    const textFiles = files.filter((f) => /\.(txt|md)$/i.test(f.name));
    const mediaFiles = files.filter((f) => !/\.(txt|md)$/i.test(f.name));
    for (const tf of textFiles) {
      const txt = (await tf.text()).trim();
      if (txt) {
        $("calTaskContent").value = $("calTaskContent").value.trim()
          ? `${$("calTaskContent").value.trim()}\n\n${txt}`
          : txt;
        if (!$("calTaskTitle").value.trim()) {
          $("calTaskTitle").value = tf.name.replace(/\.[^.]+$/, "").slice(0, 80);
        }
      }
    }
    for (const mf of mediaFiles) {
      try {
        const uploaded = await uploadSocialMediaFile(mf);
        calModalMedia.push(uploaded);
        if (!$("calTaskTitle").value.trim()) {
          $("calTaskTitle").value = mf.name.replace(/\.[^.]+$/, "").slice(0, 80);
        }
      } catch (err) {
        toast(err.message, true);
      }
    }
    renderCalModalMediaList();
  }

  function openCalendarTaskModal(prefill = {}) {
    $("calTaskProfile").innerHTML = profileOptionsHtml("不指定（仅日历备忘）");
    $("calTaskId").value = prefill.id || "";
    $("calTaskModalTitle").textContent = prefill.id ? "编辑定时发帖" : "新建定时发帖";
    $("calTaskType").value = "post";
    $("calTaskProfile").value = prefill.profile_id || (state.profiles[0]?.id || "");
    const selProf = state.profiles.find((p) => p.id === $("calTaskProfile").value);
    const rawPlat = prefill.platform || (selProf?.social_platform ? selProf.social_platform.split(",")[0].trim() : "TikTok");
    if ($("calTaskPlatform")) {
      const matchedOpt = [...$("calTaskPlatform").options].find((o) => o.value.toLowerCase() === String(rawPlat).toLowerCase());
      $("calTaskPlatform").value = matchedOpt ? matchedOpt.value : "TikTok";
    }

    const defaultDt = prefill.scheduled_at
      ? prefill.scheduled_at.slice(0, 16)
      : `${calMonthStr()}-${String(new Date().getDate()).padStart(2, "0")}T20:00`;
    $("calTaskScheduledAt").value = defaultDt;
    $("calTaskTitle").value = prefill.title || "";
    $("calTaskJitter").value = prefill.jitter_minutes ?? 12;
    $("calTaskSliceMin").value = prefill.slice_duration_min ?? 8;
    $("calTaskContent").value = prefill.content_body || "";
    $("calTaskUrl").value = prefill.target_url || "";
    $("calTaskSwapAfter").checked = prefill.swap_out_after !== false;
    calModalMedia = Array.isArray(prefill.media_items) && prefill.media_items.length
      ? prefill.media_items.map((x) => ({ ...x }))
      : (prefill.media_urls || []).map((u) => ({
          url: u,
          filename: String(u).split("/").pop(),
          kind: /\.(mp4|mov|webm|m4v)(\?|$)/i.test(u) ? "video" : "image",
        }));
    renderCalModalMediaList();
    if ($("calMediaFileInput")) $("calMediaFileInput").value = "";
    openModal("calendarTaskMask");
  }

  $("calTaskProfile")?.addEventListener("change", () => {
    const selProf = state.profiles.find((p) => p.id === $("calTaskProfile").value);
    if (selProf?.social_platform) {
      const p0 = selProf.social_platform.split(",")[0].trim().toLowerCase();
      const matched = [...$("calTaskPlatform").options].find((o) => o.value.toLowerCase() === p0);
      if (matched) $("calTaskPlatform").value = matched.value;
    }
  });

  function renderCalendarBoard() {
    $("calCurrentMonthLabel").textContent = `${calYear} 年 ${String(calMonth).padStart(2, "0")} 月`;
    $("calMonthWrap").hidden = calView !== "month";
    $("calListWrap").hidden = calView !== "list";

    if ($("navSocialCal")) {
      const pendingCnt = calTasks.filter((t) => t.status === "scheduled" || t.status === "running").length;
      $("navSocialCal").hidden = !pendingCnt;
      $("navSocialCal").textContent = String(pendingCnt);
    }

    // Build 7-column Monday-first month grid
    const firstDay = new Date(calYear, calMonth - 1, 1);
    const startOffset = (firstDay.getDay() + 6) % 7;
    const daysInMonth = new Date(calYear, calMonth, 0).getDate();
    const totalCells = Math.ceil((startOffset + daysInMonth) / 7) * 7;
    const todayIso = new Date().toLocaleDateString("sv-SE");

    const byDate = new Map();
    for (const t of calTasks) {
      const dKey = String(t.scheduled_at || "").slice(0, 10);
      if (!byDate.has(dKey)) byDate.set(dKey, []);
      byDate.get(dKey).push(t);
    }

    const cells = [];
    for (let idx = 0; idx < totalCells; idx++) {
      const cellDate = new Date(calYear, calMonth - 1, idx - startOffset + 1);
      const inMonth = cellDate.getMonth() === calMonth - 1;
      const y = cellDate.getFullYear();
      const m = String(cellDate.getMonth() + 1).padStart(2, "0");
      const d = String(cellDate.getDate()).padStart(2, "0");
      const isoDay = `${y}-${m}-${d}`;
      const isToday = isoDay === todayIso;
      const dayItems = byDate.get(isoDay) || [];

      const pillsHtml = dayItems.slice(0, 4).map((item) => {
        const hm = String(item.scheduled_at || "").slice(11, 16) || "00:00";
        const doneCls = item.status === "completed" ? "done" : "";
        const mItems = item.media_items || [];
        const hasVid = mItems.some((m) => m.kind === "video");
        const mediaTag = mItems.length
          ? `<span class="cal-item-media-tag">${hasVid ? "视频" : `${mItems.length}图`}</span>`
          : "";
        return `<button type="button" class="cal-item type-${esc(item.task_type)} ${doneCls}" data-cal-edit="${esc(item.id)}" title="${esc(`${hm} [${item.platform}] ${item.title}`)}">
          <span class="cal-item-time">${esc(hm)}</span>
          ${mediaTag}
          <span class="cal-item-title">${esc(item.platform)} · ${esc(item.title)}</span>
        </button>`;
      }).join("");
      const moreHtml = dayItems.length > 4 ? `<span class="muted" style="font-size:10.5px;padding-left:4px">+${dayItems.length - 4} 项排期</span>` : "";

      cells.push(`<div class="cal-cell ${inMonth ? "" : "outside"} ${isToday ? "today" : ""}" data-cal-day="${isoDay}">
        <div class="cal-cell-head">
          <span class="cal-day-num">${cellDate.getDate()}</span>
          <button type="button" class="cal-add-quick" data-cal-new-day="${isoDay}" title="在此日期新建排期">+</button>
        </div>
        ${pillsHtml}${moreHtml}
      </div>`);
    }
    $("calMonthGrid").innerHTML = cells.join("");

    // Render queue table
    $("calListRows").innerHTML = calTasks.length
      ? calTasks.map((t) => {
          const [stLabel, stCls] = TASK_STATUS_LABEL[t.status] || [t.status, ""];
          return `<tr>
            <td class="nowrap" style="font-variant-numeric:tabular-nums">
              <strong>${esc(String(t.scheduled_at || "").replace("T", " ").slice(0, 16))}</strong>
              <div class="muted" style="font-size:11px">${esc(t.timezone || "UTC")} · ±${t.jitter_minutes || 0}m 随机偏移</div>
            </td>
            <td><span class="ops-badge">${esc(TASK_TYPE_LABEL[t.task_type] || t.task_type)}</span></td>
            <td>
              <div style="font-weight:560">${esc(t.platform)} · ${esc(t.profile_name ? `#${profileSeq(t.profile_id)} ${t.profile_name}` : "未绑定窗口")}</div>
              ${t.account_username ? `<div class="muted" style="font-size:11px">${esc(t.account_username)}</div>` : ""}
            </td>
            <td style="max-width:260px">
              <div style="display:flex;align-items:center;gap:8px;min-width:0">
                ${(t.media_items && t.media_items.length)
                  ? (t.media_items[0].kind === "video"
                      ? `<video class="cal-media-thumb" src="${esc(mediaPreviewUrl(t.media_items[0].url))}" muted preload="metadata"></video>`
                      : `<img class="cal-media-thumb" src="${esc(mediaPreviewUrl(t.media_items[0].url))}" alt="" loading="lazy">`)
                  : ""}
                <div style="min-width:0">
                  <div style="font-weight:550;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(t.title)}</div>
                  ${t.content_body ? `<div class="muted" style="font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(t.content_body)}</div>` : ""}
                </div>
              </div>
            </td>
            <td class="nowrap">${t.swap_out_after ? '<span class="ops-badge ok">跑完休眠省内存</span>' : '<span class="ops-badge">保持常驻</span>'}</td>
            <td style="max-width:220px">
              <span class="ops-badge ${stCls}">${esc(stLabel)}</span>
              ${t.result_summary ? `<div class="muted" style="font-size:11px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${esc(t.result_summary)}">${esc(t.result_summary)}</div>` : ""}
            </td>
            <td style="text-align:right;white-space:nowrap">
              <button class="btn small" type="button" data-cal-run="${esc(t.id)}">立即执行</button>
              <button class="btn small" type="button" data-cal-edit="${esc(t.id)}">编辑</button>
              <button class="btn small" type="button" data-cal-del="${esc(t.id)}">删除</button>
            </td>
          </tr>`;
        }).join("")
      : `<tr><td colspan="7" class="panel-empty">本月暂无发布排期，可点击右上角「批量拖入素材」「新建排期」或直接将视频图片拖入日期格子</td></tr>`;
  }

  window.loadSocialCalendar = async function loadSocialCalendar() {
    try {
      const allTasks = await api(`/social-ops/calendar?domain=social&month=${encodeURIComponent(calMonthStr())}`);
      calTasks = (allTasks || []).filter((t) => t.task_type === "post");
      renderCalendarBoard();
    } catch (err) {
      toast(err.message, true);
    }
  };

  $("calViewTabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-cal-view]");
    if (!btn) return;
    calView = btn.dataset.calView;
    document.querySelectorAll("#calViewTabs button").forEach((b) => b.classList.toggle("active", b === btn));
    renderCalendarBoard();
  });
  $("calPrevMonthBtn")?.addEventListener("click", () => {
    calMonth -= 1;
    if (calMonth < 1) { calMonth = 12; calYear -= 1; }
    window.loadSocialCalendar();
  });
  $("calNextMonthBtn")?.addEventListener("click", () => {
    calMonth += 1;
    if (calMonth > 12) { calMonth = 1; calYear += 1; }
    window.loadSocialCalendar();
  });
  $("calTodayBtn")?.addEventListener("click", () => {
    const d = new Date();
    calYear = d.getFullYear();
    calMonth = d.getMonth() + 1;
    window.loadSocialCalendar();
  });
  $("calCreateTaskBtn")?.addEventListener("click", () => openCalendarTaskModal());

  // Single-task dropzone & direct day-cell drag-and-drop
  function bindDropSurface(el, onFiles) {
    if (!el) return;
    el.addEventListener("dragover", (e) => {
      e.preventDefault();
      el.classList.add("drag-over");
    });
    el.addEventListener("dragleave", () => el.classList.remove("drag-over"));
    el.addEventListener("drop", (e) => {
      e.preventDefault();
      el.classList.remove("drag-over");
      if (e.dataTransfer?.files?.length) onFiles(e.dataTransfer.files);
    });
  }

  $("calMediaDropzone")?.addEventListener("click", () => $("calMediaFileInput")?.click());
  $("calMediaDropzone")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      $("calMediaFileInput")?.click();
    }
  });
  $("calMediaFileInput")?.addEventListener("change", (e) => {
    if (e.target.files?.length) ingestFilesIntoCalModal(e.target.files);
    e.target.value = "";
  });
  bindDropSurface($("calMediaDropzone"), (files) => ingestFilesIntoCalModal(files));
  $("calMediaList")?.addEventListener("click", (e) => {
    const rm = e.target.closest("[data-cal-med-rm]");
    if (!rm) return;
    calModalMedia.splice(Number(rm.dataset.calMedRm), 1);
    renderCalModalMediaList();
  });

  // Drag video/image/caption directly onto any day cell in the calendar month grid
  $("calMonthGrid")?.addEventListener("dragover", (e) => {
    const cell = e.target.closest(".cal-cell");
    if (!cell) return;
    e.preventDefault();
    document.querySelectorAll("#calMonthGrid .cal-cell.drag-over").forEach((c) => {
      if (c !== cell) c.classList.remove("drag-over");
    });
    cell.classList.add("drag-over");
  });
  $("calMonthGrid")?.addEventListener("dragleave", (e) => {
    const cell = e.target.closest(".cal-cell");
    if (cell && !cell.contains(e.relatedTarget)) cell.classList.remove("drag-over");
  });
  $("calMonthGrid")?.addEventListener("drop", async (e) => {
    const cell = e.target.closest(".cal-cell");
    document.querySelectorAll("#calMonthGrid .cal-cell.drag-over").forEach((c) => c.classList.remove("drag-over"));
    if (!cell || !e.dataTransfer?.files?.length) return;
    e.preventDefault();
    openCalendarTaskModal({ scheduled_at: `${cell.dataset.calDay}T20:00` });
    await ingestFilesIntoCalModal(e.dataTransfer.files);
  });

  // Batch drag-and-drop media + matching .txt/.md caption modal
  function renderCbmQueue() {
    const list = $("cbmQueueList");
    if (!list) return;
    if ($("cbmCountLabel")) {
      $("cbmCountLabel").textContent = cbmQueueItems.length
        ? `共 ${cbmQueueItems.length} 条待排期素材`
        : "尚未拖入素材";
    }
    list.innerHTML = cbmQueueItems.map((it, idx) => {
      const m0 = it.media[0];
      const thumb = m0
        ? (m0.kind === "video"
            ? `<video class="cbm-row-thumb" src="${esc(mediaPreviewUrl(m0.url))}" muted preload="metadata"></video>`
            : `<img class="cbm-row-thumb" src="${esc(mediaPreviewUrl(m0.url))}" alt="" loading="lazy">`)
        : `<div class="cbm-row-thumb" style="display:grid;place-items:center;color:#94a3b8;font-size:11px">纯文本</div>`;
      return `<div class="cbm-row" data-cbm-idx="${idx}">
        ${thumb}
        <div style="display:flex;flex-direction:column;gap:5px;min-width:0">
          <input class="input" data-cbm-title="${idx}" value="${esc(it.title)}" placeholder="排期标题" style="height:28px;font-size:12px">
          <textarea class="input" data-cbm-body="${idx}" rows="2" placeholder="发布正文与 #标签（可选）" style="font-size:12px">${esc(it.content_body)}</textarea>
        </div>
        <button type="button" class="cal-media-rm" data-cbm-rm="${idx}" aria-label="移除">${icon("x")}</button>
      </div>`;
    }).join("");
  }

  async function ingestFilesIntoBatchModal(fileList) {
    const files = [...(fileList || [])];
    if (!files.length) return;
    const textByStem = new Map();
    const mediaFiles = [];
    for (const f of files) {
      const stem = f.name.replace(/\.[^.]+$/, "").toLowerCase();
      if (/\.(txt|md)$/i.test(f.name)) {
        textByStem.set(stem, (await f.text()).trim());
      } else {
        mediaFiles.push({ file: f, stem, rawStem: f.name.replace(/\.[^.]+$/, "") });
      }
    }
    const usedStems = new Set();
    for (const mf of mediaFiles) {
      try {
        const uploaded = await uploadSocialMediaFile(mf.file);
        const pairedTxt = textByStem.get(mf.stem) || "";
        if (pairedTxt) usedStems.add(mf.stem);
        cbmQueueItems.push({
          title: mf.rawStem.slice(0, 80) || "社媒素材发布",
          content_body: pairedTxt,
          media: [uploaded],
        });
      } catch (err) {
        toast(err.message, true);
      }
    }
    for (const [stem, txt] of textByStem.entries()) {
      if (!usedStems.has(stem) && txt) {
        cbmQueueItems.push({ title: stem.slice(0, 80), content_body: txt, media: [] });
      }
    }
    renderCbmQueue();
  }

  $("calBatchImportBtn")?.addEventListener("click", () => {
    $("cbmProfile").innerHTML = profileOptionsHtml("不指定（仅日历备忘）");
    $("cbmProfile").value = state.profiles[0]?.id || "";
    const now = new Date();
    now.setHours(20, 0, 0, 0);
    const pad = (n) => String(n).padStart(2, "0");
    $("cbmStartAt").value = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}T20:00`;
    cbmQueueItems = [];
    renderCbmQueue();
    openModal("calBatchMediaMask");
  });

  $("cbmDropzone")?.addEventListener("click", () => $("cbmFileInput")?.click());
  $("cbmFileInput")?.addEventListener("change", (e) => {
    if (e.target.files?.length) ingestFilesIntoBatchModal(e.target.files);
    e.target.value = "";
  });
  bindDropSurface($("cbmDropzone"), (files) => ingestFilesIntoBatchModal(files));

  $("cbmQueueList")?.addEventListener("input", (e) => {
    const tEl = e.target.closest("[data-cbm-title]");
    if (tEl && cbmQueueItems[tEl.dataset.cbmTitle]) cbmQueueItems[tEl.dataset.cbmTitle].title = tEl.value;
    const bEl = e.target.closest("[data-cbm-body]");
    if (bEl && cbmQueueItems[bEl.dataset.cbmBody]) cbmQueueItems[bEl.dataset.cbmBody].content_body = bEl.value;
  });
  $("cbmQueueList")?.addEventListener("click", (e) => {
    const rm = e.target.closest("[data-cbm-rm]");
    if (!rm) return;
    cbmQueueItems.splice(Number(rm.dataset.cbmRm), 1);
    renderCbmQueue();
  });

  $("calBatchMediaForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!cbmQueueItems.length) {
      return toast("请先拖入或选择至少 1 个视频、图片或文案文件", true);
    }
    const btn = $("cbmSubmitBtn");
    btn.disabled = true;
    try {
      const intervalMin = Math.max(60, (Number($("cbmIntervalHours").value) || 12) * 60);
      const res = await api("/social-ops/calendar/batch", {
        method: "POST",
        body: JSON.stringify({
          profile_id: $("cbmProfile").value || null,
          platform: $("cbmPlatform").value,
          start_at: $("cbmStartAt").value,
          interval_minutes: intervalMin,
          items: cbmQueueItems.map((it) => ({
            title: it.title.trim() || "社媒素材排期",
            content_body: it.content_body,
            media_urls: it.media.map((m) => m.url),
          })),
        }),
      });
      closeModal("calBatchMediaMask");
      toast(`已错峰排入 ${res.created_count} 条社媒素材任务`);
      window.loadSocialCalendar();
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  $("calendarTaskForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const id = $("calTaskId").value;
    const payload = {
      domain: "social",
      task_type: $("calTaskType").value,
      profile_id: $("calTaskProfile").value || null,
      platform: $("calTaskPlatform").value,
      scheduled_at: $("calTaskScheduledAt").value,
      title: $("calTaskTitle").value.trim(),
      jitter_minutes: Number($("calTaskJitter").value) || 0,
      slice_duration_min: Number($("calTaskSliceMin").value) || 8,
      content_body: $("calTaskContent").value,
      media_urls: calModalMedia.map((m) => m.url),
      target_url: $("calTaskUrl").value.trim(),
      swap_out_after: $("calTaskSwapAfter").checked,
    };
    try {
      if (id) {
        await api(`/social-ops/calendar/${id}`, { method: "PATCH", body: JSON.stringify(payload) });
        toast("排期任务已更新");
      } else {
        await api("/social-ops/calendar", { method: "POST", body: JSON.stringify(payload) });
        toast("已加入运营排期月历");
      }
      closeModal("calendarTaskMask");
      if (state.page !== "social-calendar") go("social-calendar");
      else window.loadSocialCalendar();
    } catch (err) {
      toast(err.message, true);
    }
  });

  $("page-social-calendar")?.addEventListener("click", async (e) => {
    const addDay = e.target.closest("[data-cal-new-day]");
    if (addDay) {
      openCalendarTaskModal({ scheduled_at: `${addDay.dataset.calNewDay}T20:00` });
      return;
    }
    const editBtn = e.target.closest("[data-cal-edit]");
    if (editBtn) {
      const item = calTasks.find((x) => x.id === editBtn.dataset.calEdit);
      if (item) openCalendarTaskModal(item);
      return;
    }
    const runBtn = e.target.closest("[data-cal-run]");
    if (runBtn) {
      try {
        toast("已分配时间片启动任务执行…");
        const res = await api(`/social-ops/calendar/${runBtn.dataset.calRun}/run`, { method: "POST", body: "{}" });
        toast(res.summary || "时间片任务执行完毕");
        await refresh();
        await refreshSideMemSummary();
        window.loadSocialCalendar();
      } catch (err) { toast(err.message, true); }
      return;
    }
    const delBtn = e.target.closest("[data-cal-del]");
    if (delBtn) {
      try {
        await api(`/social-ops/calendar/${delBtn.dataset.calDel}`, { method: "DELETE" });
        toast("已删除排期");
        window.loadSocialCalendar();
      } catch (err) { toast(err.message, true); }
    }
  });

  /* ---------------- 4. 竞品爆款监控与 B2B 高意向询盘雷达 ---------------- */
  let radarTab = "signals";
  let radarSignals = [];
  let radarCompetitors = [];

  const SENTIMENT_META = {
    high_intent: ["高意向 B2B 询盘", "ok"],
    negative: ["负面客诉预警", "danger"],
    positive: ["正面互动", "accent"],
    neutral: ["常规提及", ""],
  };

  function renderRadar() {
    $("radarSignalsPanel").hidden = radarTab !== "signals";
    $("radarCompetitorsPanel").hidden = radarTab !== "competitors";

    const unreadLeads = radarSignals.filter((s) => s.status === "unread").length;
    if ($("navSocialSignals")) {
      $("navSocialSignals").hidden = !unreadLeads;
      $("navSocialSignals").textContent = String(unreadLeads);
    }

    $("radarSignalCount").textContent = `共 ${radarSignals.length} 条线索`;
    $("radarSignalList").innerHTML = radarSignals.length
      ? radarSignals.map((s) => {
          const [sLabel, sCls] = SENTIMENT_META[s.sentiment] || ["提及", ""];
          return `<div class="signal-card">
            <div class="signal-head">
              <div class="signal-meta">
                <span class="ops-badge ${sCls}">${esc(sLabel)}</span>
                <strong>${esc(s.platform)} · ${esc(s.author_handle)}</strong>
                ${s.keyword_matched ? `<span class="muted">命中词：${esc(s.keyword_matched)}</span>` : ""}
                ${s.profile_name ? `<span class="muted">→ 归属 #${profileSeq(s.profile_id)} ${esc(s.profile_name)}</span>` : ""}
              </div>
              <span class="muted" style="font-size:11.5px">${esc(relTime(s.captured_at))}</span>
            </div>
            <div class="signal-body">${esc(s.content)}</div>
            ${s.ai_suggested_reply ? `<div class="signal-reply-box"><strong>建议回复草稿：</strong>${esc(s.ai_suggested_reply)}</div>` : ""}
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
              <button class="btn small" type="button" data-sig-copy="${esc(s.id)}">复制建议回复</button>
              ${s.profile_id ? `<button class="btn small" type="button" data-sig-open-win="${esc(s.profile_id)}">打开归属窗口跟进</button>` : ""}
              ${s.status !== "followed_up" ? `<button class="btn small primary" type="button" data-sig-status="${esc(s.id)}" data-next="followed_up">标记已跟进</button>` : '<span class="ops-badge ok">已跟进</span>'}
              ${s.status !== "archived" ? `<button class="btn small ghost" type="button" data-sig-status="${esc(s.id)}" data-next="archived">归档</button>` : ""}
            </div>
          </div>`;
        }).join("")
      : `<div class="panel-empty-clean"><strong>暂无待跟进的询盘或舆情线索</strong><span>点击右上角「录入监听线索」或通过巡检时间片捕获高意向客户评论</span></div>`;

    $("radarCompetitorRows").innerHTML = radarCompetitors.length
      ? radarCompetitors.map((c) => `<tr>
          <td>
            <div style="font-weight:580">${esc(c.platform)} · ${esc(c.handle)}</div>
            <div class="muted" style="font-size:11.5px">${esc(c.category || c.profile_url)}</div>
          </td>
          <td class="nowrap" style="font-variant-numeric:tabular-nums"><strong>${fmtCompact(c.followers)}</strong></td>
          <td class="nowrap" style="font-variant-numeric:tabular-nums">${c.posts_per_week || 0} 篇/周 · 均播 ${fmtCompact(c.avg_views)}</td>
          <td style="max-width:260px">
            ${c.viral_alert ? `<span class="ops-badge danger">爆款异动 · ${fmtCompact(c.latest_viral_views)} 播</span>` : `<span class="ops-badge">平稳</span>`}
            ${c.latest_viral_title ? `<div class="muted" style="font-size:11.5px;margin-top:2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${esc(c.latest_viral_title)}">${esc(c.latest_viral_title)}</div>` : ""}
          </td>
          <td class="muted nowrap">${c.scout_profile_name ? `#${profileSeq(c.scout_profile_id)} ${esc(c.scout_profile_name)}` : "默认侦察池"}</td>
          <td style="text-align:right;white-space:nowrap">
            <a class="btn small" href="${esc(c.profile_url)}" target="_blank" rel="noopener">查看主页</a>
            <button class="btn small" type="button" data-comp-del="${esc(c.id)}">移除</button>
          </td>
        </tr>`).join("")
      : `<tr><td colspan="6" class="panel-empty">尚未添加对标竞品账号，点击右上角「添加对标竞品」即可盯防同行爆款</td></tr>`;
  }

  window.loadSocialRadar = async function loadSocialRadar() {
    try {
      const sent = $("radarSentimentFilter")?.value || "all";
      const st = $("radarStatusFilter")?.value || "all";
      const [sigs, comps] = await Promise.all([
        api(`/social-ops/signals?sentiment=${encodeURIComponent(sent)}&status=${encodeURIComponent(st)}`),
        api("/social-ops/competitors"),
      ]);
      radarSignals = sigs || [];
      radarCompetitors = comps || [];
      renderRadar();
    } catch (err) {
      toast(err.message, true);
    }
  };

  $("radarViewTabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-radar-tab]");
    if (!btn) return;
    radarTab = btn.dataset.radarTab;
    document.querySelectorAll("#radarViewTabs button").forEach((b) => b.classList.toggle("active", b === btn));
    renderRadar();
  });
  $("radarSentimentFilter")?.addEventListener("change", () => window.loadSocialRadar());
  $("radarStatusFilter")?.addEventListener("change", () => window.loadSocialRadar());

  $("radarAddCompBtn")?.addEventListener("click", () => {
    $("compScoutProfile").innerHTML = profileOptionsHtml("不指定（公用）");
    $("competitorForm").reset();
    openModal("competitorMask");
  });
  $("competitorForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/social-ops/competitors", {
        method: "POST",
        body: JSON.stringify({
          platform: $("compPlatform").value,
          handle: $("compHandle").value.trim(),
          category: $("compCategory").value.trim(),
          scout_profile_id: $("compScoutProfile").value || null,
          followers: Number($("compFollowers").value) || 0,
          avg_views: Number($("compAvgViews").value) || 0,
          latest_viral_views: Number($("compViralViews").value) || 0,
          posts_per_week: Number($("compPostsWeek").value) || 0,
          latest_viral_title: $("compViralTitle").value.trim(),
        }),
      });
      closeModal("competitorMask");
      radarTab = "competitors";
      document.querySelectorAll("#radarViewTabs button").forEach((b) => b.classList.toggle("active", b.dataset.radarTab === "competitors"));
      toast("已加入对标竞品监控池");
      window.loadSocialRadar();
    } catch (err) { toast(err.message, true); }
  });

  $("radarAddSignalBtn")?.addEventListener("click", () => {
    $("sigProfile").innerHTML = profileOptionsHtml("不绑定特定窗口");
    $("signalForm").reset();
    openModal("signalMask");
  });
  $("signalForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/social-ops/signals", {
        method: "POST",
        body: JSON.stringify({
          platform: $("sigPlatform").value,
          author_handle: $("sigAuthor").value.trim(),
          profile_id: $("sigProfile").value || null,
          keyword_matched: $("sigKeyword").value.trim(),
          content: $("sigContent").value.trim(),
          source_url: $("sigUrl").value.trim(),
        }),
      });
      closeModal("signalMask");
      radarTab = "signals";
      document.querySelectorAll("#radarViewTabs button").forEach((b) => b.classList.toggle("active", b.dataset.radarTab === "signals"));
      toast("线索已识别入库并自动生成建议回复");
      window.loadSocialRadar();
    } catch (err) { toast(err.message, true); }
  });

  $("page-social-radar")?.addEventListener("click", async (e) => {
    const cp = e.target.closest("[data-sig-copy]");
    if (cp) {
      const item = radarSignals.find((x) => x.id === cp.dataset.sigCopy);
      if (item?.ai_suggested_reply) {
        await navigator.clipboard.writeText(item.ai_suggested_reply);
        toast("已复制建议回复草稿");
      }
      return;
    }
    const ow = e.target.closest("[data-sig-open-win]");
    if (ow) {
      await startProfile(ow.dataset.sigOpenWin);
      return;
    }
    const stBtn = e.target.closest("[data-sig-status]");
    if (stBtn) {
      try {
        await api(`/social-ops/signals/${stBtn.dataset.sigStatus}`, {
          method: "PATCH",
          body: JSON.stringify({ status: stBtn.dataset.next }),
        });
        window.loadSocialRadar();
      } catch (err) { toast(err.message, true); }
      return;
    }
    const delComp = e.target.closest("[data-comp-del]");
    if (delComp) {
      try {
        await api(`/social-ops/competitors/${delComp.dataset.compDel}`, { method: "DELETE" });
        toast("已移除竞品监控");
        window.loadSocialRadar();
      } catch (err) { toast(err.message, true); }
    }
  });

  /* ---------------- 5. 数据采集工作台（网址/关键词搜索/子链接深挖/AI提取/结果导出） ---------------- */
  let scraperDash = null;
  let sjSourceMode = "urls"; // 'urls' | 'search' | 'sublinks'
  let sjActiveFields = ["handle", "display_name", "platform", "followers", "email", "bio_summary"];

  const SCRAPER_TPL_FIELDS = {
    ai_prompt: ["title", "email", "phone", "price", "summary"],
    kol_contact: ["handle", "display_name", "platform", "followers", "email", "bio_summary"],
    b2b_lead_directory: ["company_name", "website", "email", "phone", "social_links", "summary"],
    ecommerce_product_reviews: ["product_title", "price", "rating", "review_count", "pain_points"],
    article_markdown: ["title", "published_date", "word_count", "summary", "markdown_body"],
    list_table_items: ["page_title", "item_count", "items_list", "sublinks", "prices"],
    social_pain_points: ["topic_title", "author_handle", "pain_points", "high_intent_quotes", "views_or_votes"],
    job_listing: ["role_or_title", "company_or_poster", "salary_or_budget", "location", "email", "summary"],
    custom_schema: ["title", "price", "email", "phone", "summary"],
  };

  const SCRAPER_SCENARIO_PRESETS = [
    {
      id: "kw_search",
      tpl: "b2b_lead_directory",
      srcMode: "search",
      chipLabel: "关键词搜客户/达人",
      icon: "search",
      color: "#2563eb",
      defaultName: "Google 关键词搜索获客",
    },
    {
      id: "ai_free",
      tpl: "ai_prompt",
      srcMode: "urls",
      chipLabel: "AI 自由提取网页",
      icon: "bolt",
      color: "#7c3aed",
      defaultName: "AI 自定义提取任务",
      urlPlaceholder: "https://example.com/pricing\nhttps://competitor.io/features",
    },
    {
      id: "kol",
      tpl: "kol_contact",
      srcMode: "urls",
      chipLabel: "TikTok / IG 找达人",
      icon: "tiktok",
      color: "#09090b",
      defaultName: "社媒达人合作邮箱采集",
      urlPlaceholder: "https://www.tiktok.com/@creator_one\nhttps://www.tiktok.com/@creator_two",
    },
    {
      id: "b2b",
      tpl: "b2b_lead_directory",
      srcMode: "sublinks",
      chipLabel: "官网 / 黄页找邮箱",
      icon: "web",
      color: "#0284c7",
      defaultName: "企业官网与目录深挖联系方式",
      urlPlaceholder: "https://directory-example.com/suppliers?page={1..3}",
    },
    {
      id: "amz",
      tpl: "ecommerce_product_reviews",
      srcMode: "urls",
      chipLabel: "Amazon 抓价格差评",
      icon: "amazon",
      color: "#232F3E",
      defaultName: "电商商品价格与差评采集",
      urlPlaceholder: "https://www.amazon.com/dp/B0CX92M8LP\nhttps://www.amazon.com/dp/B09V3KXJPB",
    },
    {
      id: "md",
      tpl: "article_markdown",
      srcMode: "urls",
      chipLabel: "文章正文转 Markdown",
      icon: "doc",
      color: "#0f766e",
      defaultName: "行业文章转存 Markdown",
      urlPlaceholder: "https://blog.example.com/post-1\nhttps://news.ycombinator.com/...",
    },
  ];

  const FIELD_LABELS_ZH = {
    handle: "达人账号",
    author_handle: "作者账号",
    display_name: "昵称",
    company_name: "公司/站点",
    platform: "平台",
    followers: "粉丝数",
    email: "邮箱",
    phone: "电话",
    website: "网址",
    social_links: "社媒主页",
    bio_summary: "主页简介",
    summary: "正文摘要",
    topic_title: "帖子标题",
    pain_points: "差评/痛点",
    high_intent_quotes: "求推荐原话",
    views_or_votes: "互动热度",
    product_title: "商品名称",
    price: "价格",
    prices: "价格列表",
    rating: "星级评分",
    review_count: "评论数",
    title: "文章标题",
    published_date: "发布日期",
    word_count: "正文字数",
    markdown_body: "Markdown 全文",
    page_title: "页面标题",
    item_count: "列表条数",
    items_list: "列表内容",
    sublinks: "子链接",
    role_or_title: "岗位/标题",
    company_or_poster: "公司/发布方",
    salary_or_budget: "薪资/预算",
    location: "地区",
  };

  function scraperJobStatusBadge(st) {
    const map = {
      ready: ["待开始", ""],
      running: ["采集中", "accent"],
      completed: ["已完成", "ok"],
      paused_cooldown: ["遇验证已暂停", "warn"],
      failed: ["执行异常", "danger"],
    };
    const [label, cls] = map[st] || [st || "待开始", ""];
    return `<span class="ops-badge ${cls}">${esc(label)}</span>`;
  }

  async function downloadAuthedFile(urlPath, filename, okMsg) {
    try {
      const res = await fetch(urlPath, { headers: { Authorization: "Bearer " + TOKEN } });
      if (!res.ok) throw new Error("导出失败");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      if (okMsg) toast(okMsg);
    } catch (err) {
      toast(err.message, true);
    }
  }

  function syncSjSourceModeUi(mode) {
    sjSourceMode = ["urls", "search", "sublinks"].includes(mode) ? mode : "urls";
    document.querySelectorAll("#sjSourceModeTabs [data-sj-src]").forEach((b) => {
      b.classList.toggle("active", b.dataset.sjSrc === sjSourceMode);
    });
    if ($("sjUrlsPane")) $("sjUrlsPane").hidden = sjSourceMode === "search";
    if ($("sjSearchPane")) $("sjSearchPane").hidden = sjSourceMode !== "search";
    if ($("sjUrlsLabel")) {
      $("sjUrlsLabel").textContent = sjSourceMode === "sublinks"
        ? "目录页 / 列表页网址（将自动打开页面并点进里面的子链接抓取详情）"
        : "要抓取的网页链接（每行 1 个，支持 {1..5} 自动翻页）";
    }
    if ($("sjOptSublinks")) {
      if (sjSourceMode === "sublinks" || sjSourceMode === "search") $("sjOptSublinks").checked = true;
    }
  }

  function renderSjFieldChips() {
    const tpl = $("sjTemplate")?.value || "kol_contact";
    const isAi = tpl === "ai_prompt";
    if ($("sjAiPromptWrap")) $("sjAiPromptWrap").hidden = !isAi;
    if ($("sjFieldChipsWrap")) $("sjFieldChipsWrap").hidden = isAi;
    if ($("sjFields")) $("sjFields").value = sjActiveFields.join(", ");
    const listEl = $("sjFieldChipsList");
    if (!listEl || isAi) return;
    const baseCandidates = [...new Set([...(SCRAPER_TPL_FIELDS[tpl] || []), ...sjActiveFields])];
    listEl.innerHTML = baseCandidates.map((f) => {
      const on = sjActiveFields.includes(f);
      const lbl = FIELD_LABELS_ZH[f] || f;
      return `<button type="button" class="sj-field-chip${on ? " is-on" : ""}" data-sj-toggle-field="${esc(f)}">
        <span>${on ? "✓" : "+"}</span><span>${esc(lbl)}</span>
      </button>`;
    }).join("");
  }

  function syncSjTemplateUi(tpl) {
    sjActiveFields = [...(SCRAPER_TPL_FIELDS[tpl] || SCRAPER_TPL_FIELDS.custom_schema)];
    if ($("sjOptMarkdown")) $("sjOptMarkdown").checked = tpl === "article_markdown";
    renderSjFieldChips();
  }

  function openScraperJobModal(presetIdOrTpl = "kol_contact") {
    $("scraperJobForm")?.reset();
    const preset = SCRAPER_SCENARIO_PRESETS.find((p) => p.id === presetIdOrTpl || p.tpl === presetIdOrTpl);
    const tpl = preset ? preset.tpl : (SCRAPER_TPL_FIELDS[presetIdOrTpl] ? presetIdOrTpl : "kol_contact");
    const srcMode = preset?.srcMode || "urls";
    if ($("sjTemplate")) $("sjTemplate").value = tpl;
    syncSjSourceModeUi(srcMode);
    syncSjTemplateUi(tpl);
    if ($("sjName") && preset) $("sjName").placeholder = `留空自动命名，如：${preset.defaultName}`;
    if ($("sjUrls") && preset?.urlPlaceholder) $("sjUrls").placeholder = preset.urlPlaceholder;
    if ($("sjSubmitBtn")) $("sjSubmitBtn").textContent = "开始抓取";

    const eligibleIds = new Set((scraperDash?.eligible_profiles || []).map((x) => x.id));
    const sorted = [...(state.profiles || [])]
      .filter((p) => Boolean(p.store_guard_enabled) || !eligibleIds.size || eligibleIds.has(p.id))
      .sort((a, b) => profileSeq(a.id) - profileSeq(b.id));
    if ($("sjPoolGrid")) {
      $("sjPoolGrid").innerHTML = sorted.map((p) => {
        const guarded = Boolean(p.store_guard_enabled);
        return `<label class="pool-check-item${guarded ? " guarded" : ""}">
          <input type="checkbox" name="sjPoolPid" value="${esc(p.id)}" ${guarded ? "disabled" : ""}>
          <span>#${profileSeq(p.id)} ${esc(p.name)}${guarded ? " · 跨境店铺已排除" : ""}</span>
        </label>`;
      }).join("") || `<div class="muted" style="font-size:12px">暂无可用小号窗口</div>`;
    }
    openModal("scraperJobMask");
  }

  function renderLiveOpenWindowBar() {
    const bar = $("scraperLiveOpenBar");
    const btnWrap = $("slRunningWinButtons");
    if (!bar || !btnWrap || !scraperDash) return;
    const running = (scraperDash.eligible_profiles || []).filter((p) => Boolean(p.is_running) || p.status === "running");
    if (!running.length) {
      bar.hidden = true;
      return;
    }
    bar.hidden = false;
    btnWrap.innerHTML = running.map((p) => {
      const seq = profileSeq(p.id);
      return `<button class="btn small primary" type="button" data-sl-capture="${esc(p.id)}">抓取 #${seq} ${esc(p.name)}</button>`;
    }).join("");
  }

  function renderScraperResultsPage() {
    if (!scraperDash) return;
    const jobs = scraperDash.jobs || [];
    const curFilter = $("scraperRecJobFilter")?.value || "all";
    if ($("scraperRecJobFilter")) {
      $("scraperRecJobFilter").innerHTML = `<option value="all">全部任务结果</option>` +
        jobs.map((j) => `<option value="${esc(j.id)}"${j.id === curFilter ? " selected" : ""}>${esc(j.name)} (${j.record_count || 0})</option>`).join("");
    }

    const q = ($("scraperRecSearch")?.value || "").trim().toLowerCase();
    let recs = scraperDash.records || [];
    if (q) {
      recs = recs.filter((r) => {
        const hay = `${r.source_url || ""} ${r.job_name || ""} ${JSON.stringify(r.data || {})}`.toLowerCase();
        return hay.includes(q);
      });
    }

    if ($("scraperRecordsCount")) $("scraperRecordsCount").textContent = `共 ${recs.length} 条结果`;
    if ($("scraperSelectAllRecs")) $("scraperSelectAllRecs").checked = false;
    const tbody = $("scraperRecordsRows");
    if (!tbody) return;

    if (!recs.length) {
      tbody.innerHTML = `<tr><td colspan="5">
        <div class="panel-empty-clean" style="padding:36px 20px">
          <span class="empty-badge"><svg class="i"><use href="#i-export"/></svg></span>
          <strong>当前暂无采集结果</strong>
          <span>在「网页数据采集」中按网址、按关键词搜索或 AI 提取后，所有结果都会汇总在这里支持导出 Excel 与 Markdown</span>
        </div>
      </td></tr>`;
      return;
    }

    tbody.innerHTML = recs.map((r) => {
      const d = r.data || {};
      const emailVal = String(d.email || d["邮箱"] || "").trim();
      const shotFile = String(d.screenshot_file || "").trim();
      const hasMd = Boolean(d.markdown_body);
      const kvPairs = Object.entries(d)
        .filter(([k, v]) => k !== "markdown_body" && k !== "screenshot_file" && v !== null && v !== undefined && String(v).trim() !== "" && String(v).trim() !== "—")
        .slice(0, 5)
        .map(([k, v]) => {
          const lbl = FIELD_LABELS_ZH[k] || k;
          return `<span style="margin-right:10px;display:inline-block"><strong style="color:var(--text);font-weight:580">${esc(lbl)}：</strong>${esc(String(v).slice(0, 72))}</span>`;
        })
        .join("");
      const extraPills = [
        hasMd ? '<span class="ops-badge accent" style="margin-right:6px">含 Markdown 全文</span>' : "",
      ].join("");
      return `<tr>
        <td><input type="checkbox" class="scr-rec-cb" value="${esc(r.id)}" ${r.exported_to_social ? "" : "checked"}></td>
        <td>
          <div style="font-weight:560;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"><a href="${esc(r.source_url)}" target="_blank" rel="noopener" style="color:var(--text);text-decoration:none" title="${esc(r.source_url)}">${esc(r.source_url)}</a></div>
          <div class="muted" style="font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(r.job_name || "")}${r.profile_name ? ` · ${esc(r.profile_name)}` : ""}</div>
        </td>
        <td style="font-size:12px;color:var(--muted);line-height:1.55;word-break:break-word">${extraPills}${kvPairs || "—"}</td>
        <td class="nowrap">
          ${r.exported_to_social ? '<span class="ops-badge ok">已转跟进</span>' : '<span class="ops-badge">未跟进</span>'}
        </td>
        <td style="text-align:right;white-space:nowrap"><div class="action-cell" style="justify-content:flex-end;gap:4px">
          ${shotFile ? `<button class="btn small" type="button" data-scr-shot="${esc(shotFile)}">看截图</button>` : ""}
          ${emailVal ? `<button class="btn small" type="button" data-scr-copy-email="${esc(emailVal)}" title="复制邮箱 ${esc(emailVal)}">复制邮箱</button>` : ""}
          ${!r.exported_to_social ? `<button class="btn small" type="button" data-scr-push-one="${esc(r.id)}">去跟进</button>` : ""}
          <button class="icon-btn danger" type="button" data-scr-del-rec="${esc(r.id)}" title="删除此条记录" aria-label="删除记录">${icon("trash")}</button>
        </div></td>
      </tr>`;
    }).join("");
  }

  function renderPresetChipIcon(iconKey) {
    if (iconKey === "search") return `<svg class="ln" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>`;
    if (iconKey === "bolt") return `<svg class="ln" viewBox="0 0 24 24" aria-hidden="true"><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/></svg>`;
    if (iconKey === "web") return `<svg class="ln" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/></svg>`;
    if (iconKey === "doc") return `<svg class="ln" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M8 13h8M8 17h5"/></svg>`;
    return brandIcon(iconKey);
  }

  function renderScraperHub() {
    if (!scraperDash) return;
    const s = scraperDash.summary || {};
    setNavBadge("navScraperJobs", s.total_jobs || 0);
    setNavBadge("navScraperRecs", s.total_records || 0);

    // 1. 6-Scenario Quick-Create Strip
    const scenGrid = $("scraperScenarioGrid");
    if (scenGrid) {
      scenGrid.innerHTML = SCRAPER_SCENARIO_PRESETS.map((sc) => {
        return `<button class="aiw-plat-btn" type="button" data-scr-preset="${esc(sc.id)}" title="快速新建：${esc(sc.defaultName)}">
          <span class="aiw-plat-ico" style="background:${sc.color}">${renderPresetChipIcon(sc.icon)}</span>
          <span>${esc(sc.chipLabel)}</span>
          <svg class="i aiw-plat-plus" aria-hidden="true"><use href="#i-plus"/></svg>
        </button>`;
      }).join("");
    }

    // 2. Live Running-Window Quick Bar + Results Page
    renderLiveOpenWindowBar();
    renderScraperResultsPage();

    const quickRecBtn = $("scraperQuickViewRecsBtn");
    if (quickRecBtn) {
      if ((s.total_records || 0) > 0) {
        quickRecBtn.hidden = false;
        quickRecBtn.textContent = `已抓 ${s.total_records} 条结果${s.email_records_count ? `（${s.email_records_count} 个邮箱）` : ""} · 查看导出 →`;
      } else {
        quickRecBtn.hidden = true;
      }
    }

    // 3. Jobs Table
    const tplFilter = $("scraperJobTplFilter")?.value || "all";
    let jobs = scraperDash.jobs || [];
    if (tplFilter !== "all") {
      jobs = jobs.filter((j) => j.template_key === tplFilter);
    }
    if ($("scraperJobsCount")) $("scraperJobsCount").textContent = `共 ${jobs.length} 个任务`;

    const jobsBody = $("scraperJobsRows");
    if (!jobsBody) return;
    if (!jobs.length) {
      jobsBody.innerHTML = `<tr><td colspan="5">
        <div class="panel-empty-clean" style="padding:36px 20px">
          <span class="empty-badge"><svg class="i"><use href="#i-bolt"/></svg></span>
          <strong>暂无网页采集任务</strong>
          <span>点击上方快捷场景（支持关键词自动搜索、目录深挖子链接、文章转 Markdown、AI 自由提取）或点击右上角「新建采集」</span>
        </div>
      </td></tr>`;
      return;
    }

    jobsBody.innerHTML = jobs.map((j) => {
      const pct = j.progress_total ? Math.round((j.progress_done / j.progress_total) * 100) : 0;
      const poolCnt = (j.pool_profile_ids || []).length || s.eligible_pool_windows || 0;
      const opts = j.options || {};
      const featTags = [
        opts.source_mode === "search" ? "关键词搜索" : "",
        opts.follow_sublinks ? "深挖子页" : "",
        opts.save_markdown ? "转MD" : "",
        opts.save_screenshot ? "存截图" : "",
      ].filter(Boolean).join(" · ");
      return `<tr>
        <td>
          <div style="font-weight:580;color:var(--text);white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${esc(j.name)}">${esc(j.name)}</div>
          <div class="muted" style="font-size:11.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(j.template_label)}${featTags ? ` · ${esc(featTags)}` : ""}</div>
        </td>
        <td class="muted" style="font-size:12px">
          <div>${poolCnt} 个窗口轮流抓 · 每 ${j.rotate_every_n_urls} 页换号</div>
          <div style="font-size:11px">${j.swap_out_after ? "抓完自动休眠省内存" : "保持窗口打开"}</div>
        </td>
        <td style="font-variant-numeric:tabular-nums">
          <strong>${j.progress_done} / ${j.progress_total}</strong>
          <div class="muted" style="font-size:11px">${pct}% · 已存 ${j.record_count || 0} 条</div>
        </td>
        <td>
          <div style="margin-bottom:2px">${scraperJobStatusBadge(j.status)}</div>
          <div class="muted" style="font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="${esc(j.cooldown_reason || "")}">${esc(j.cooldown_reason || "可随时开始采集")}</div>
        </td>
        <td style="text-align:right;white-space:nowrap"><div class="action-cell" style="justify-content:flex-end;gap:4px">
          <button class="btn small primary" type="button" data-scr-run="${esc(j.id)}">开始采集</button>
          <button class="btn small" type="button" data-scr-view-recs="${esc(j.id)}">看结果</button>
          <button class="icon-btn danger" type="button" data-scr-del-job="${esc(j.id)}" title="删除任务" aria-label="删除任务">${icon("trash")}</button>
        </div></td>
      </tr>`;
    }).join("");
  }

  window.loadScraperHub = async function loadScraperHub() {
    try {
      if (!state.profiles?.length && typeof refresh === "function") {
        await refresh({ silent: true }).catch(() => {});
      }
      const jf = $("scraperRecJobFilter")?.value || "all";
      const qs = jf && jf !== "all" ? `?job_id=${encodeURIComponent(jf)}` : "";
      scraperDash = await api(`/scraper-ops/dashboard${qs}`);
      renderScraperHub();
    } catch (err) {
      toast(err.message, true);
    }
  };

  $("scraperJobTplFilter")?.addEventListener("change", renderScraperHub);
  $("scraperRefreshBtn")?.addEventListener("click", () => window.loadScraperHub());
  $("scraperRecJobFilter")?.addEventListener("change", () => window.loadScraperHub());
  $("scraperRecSearch")?.addEventListener("input", renderScraperResultsPage);
  $("scraperSelectAllRecs")?.addEventListener("change", (e) => {
    const checked = e.target.checked;
    document.querySelectorAll("#scraperRecordsRows .scr-rec-cb").forEach((cb) => { cb.checked = checked; });
  });

  // Rich Modal Interactions
  $("sjSourceModeTabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-sj-src]");
    if (btn) syncSjSourceModeUi(btn.dataset.sjSrc);
  });
  $("sjTemplate")?.addEventListener("change", () => syncSjTemplateUi($("sjTemplate").value));
  $("sjInsertPageRangeBtn")?.addEventListener("click", () => {
    const ta = $("sjUrls");
    if (!ta) return;
    const cur = ta.value.trim();
    ta.value = cur ? `${cur}\nhttps://example.com/list?page={1..5}` : "https://example.com/list?page={1..5}";
    ta.focus();
  });
  $("scraperJobForm")?.addEventListener("click", (e) => {
    const aiEx = e.target.closest("[data-sj-ai-ex]");
    if (aiEx && $("sjAiPrompt")) {
      $("sjAiPrompt").value = aiEx.dataset.sjAiEx;
      $("sjAiPrompt").focus();
      return;
    }
    const chip = e.target.closest("[data-sj-toggle-field]");
    if (chip) {
      const f = chip.dataset.sjToggleField;
      if (sjActiveFields.includes(f)) {
        if (sjActiveFields.length > 1) sjActiveFields = sjActiveFields.filter((x) => x !== f);
      } else {
        sjActiveFields.push(f);
      }
      renderSjFieldChips();
    }
  });
  function appendCustomSjField() {
    const inp = $("sjAddCustomFieldInput");
    const val = (inp?.value || "").trim();
    if (!val) return;
    if (!sjActiveFields.includes(val)) sjActiveFields.push(val);
    inp.value = "";
    renderSjFieldChips();
  }
  $("sjAddCustomFieldBtn")?.addEventListener("click", appendCustomSjField);
  $("sjAddCustomFieldInput")?.addEventListener("keydown", (e) => {
    if (e.key === "Enter") { e.preventDefault(); appendCustomSjField(); }
  });

  $("scraperNewJobBtn")?.addEventListener("click", () => openScraperJobModal("kol_contact"));
  $("scraperQuickViewRecsBtn")?.addEventListener("click", () => go("scraper-results"));
  $("scraperGoCliBtn")?.addEventListener("click", () => go("scraper-cli"));
  $("sjAutoStart")?.addEventListener("change", () => {
    if ($("sjSubmitBtn")) $("sjSubmitBtn").textContent = $("sjAutoStart").checked ? "开始抓取" : "保存任务";
  });

  $("scraperJobForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const submitBtn = $("sjSubmitBtn");
    if (submitBtn) submitBtn.disabled = true;
    try {
      const poolIds = [...document.querySelectorAll('input[name="sjPoolPid"]:checked')].map((el) => el.value);
      const autoStart = Boolean($("sjAutoStart")?.checked);
      const searchMaxSub = Number($("sjMaxSublinks")?.value ?? 5);
      const followSub = sjSourceMode === "search"
        ? (searchMaxSub > 0 || Boolean($("sjOptSublinks")?.checked))
        : (sjSourceMode === "sublinks" || Boolean($("sjOptSublinks")?.checked));
      const created = await api("/scraper-ops/jobs", {
        method: "POST",
        body: JSON.stringify({
          name: $("sjName").value.trim(),
          template_key: $("sjTemplate").value,
          source_mode: sjSourceMode,
          search_platform: $("sjSearchPlatform")?.value || "google",
          keywords: $("sjKeywords")?.value?.trim() || "",
          target_urls: $("sjUrls")?.value?.trim() || "",
          ai_prompt: $("sjAiPrompt")?.value?.trim() || "",
          schema_fields: sjActiveFields,
          follow_sublinks: followSub,
          max_sublinks: searchMaxSub > 0 ? searchMaxSub : 5,
          extract_contacts: Boolean($("sjOptContacts")?.checked),
          save_markdown: Boolean($("sjOptMarkdown")?.checked),
          save_screenshot: Boolean($("sjOptScreenshot")?.checked),
          pool_profile_ids: poolIds,
          rotate_every_n_urls: Number($("sjRotateN").value) || 5,
          scroll_rounds: Number($("sjScrollRounds")?.value ?? 2),
          swap_out_after: $("sjSwapAfter").value === "1",
          webhook_url: $("sjWebhook")?.value?.trim() || "",
        }),
      });
      closeModal("scraperJobMask");
      if (autoStart && created?.id) {
        toast("已开始网页采集任务（自动轮换小号，抓完休眠释放内存）…");
        await api(`/scraper-ops/jobs/${created.id}/run`, {
          method: "POST",
          body: JSON.stringify({ async_run: true, reset_progress: true }),
        });
        setTimeout(() => { if (state.page === "scraper-hub") window.loadScraperHub(); }, 1600);
      } else {
        toast("已保存采集任务");
      }
      window.loadScraperHub();
    } catch (err) {
      toast(err.message, true);
    } finally {
      if (submitBtn) submitBtn.disabled = false;
    }
  });

  async function pushSelectedScraperRecords(ids) {
    if (!ids.length) {
      toast("请先勾选要转去跟进的记录", true);
      return;
    }
    try {
      const res = await api("/scraper-ops/records/push-to-social", {
        method: "POST",
        body: JSON.stringify({ record_ids: ids }),
      });
      toast(`已将 ${res.pushed_count} 条线索转去社媒跟进，并生成联系草稿`);
      window.loadScraperHub();
    } catch (err) { toast(err.message, true); }
  }

  $("scraperPushSocialBtn")?.addEventListener("click", () => {
    const ids = [...document.querySelectorAll("#scraperRecordsRows .scr-rec-cb:checked")].map((el) => el.value);
    pushSelectedScraperRecords(ids);
  });

  $("srCopyEmailsBtn")?.addEventListener("click", async () => {
    const emails = [...new Set(
      (scraperDash?.records || [])
        .flatMap((r) => String(r.data?.email || r.data?.["邮箱"] || "").split(","))
        .map((x) => x.trim())
        .filter(Boolean)
    )];
    if (!emails.length) return toast("当前结果中还没有提取到邮箱地址", true);
    await navigator.clipboard.writeText(emails.join("\n")).catch(() => {});
    toast(`已复制全部 ${emails.length} 个去重邮箱到剪贴板`);
  });

  $("scraperExportCsvBtn")?.addEventListener("click", () => {
    const jf = $("scraperRecJobFilter")?.value || "all";
    const qs = jf !== "all" ? `?job_id=${encodeURIComponent(jf)}` : "";
    downloadAuthedFile(`/api/v1/scraper-ops/records/export.csv${qs}`, `moltskin-scraper-${new Date().toISOString().slice(0, 10)}.csv`, "已导出 Excel (CSV) 文件");
  });
  $("scraperExportJsonlBtn")?.addEventListener("click", () => {
    const jf = $("scraperRecJobFilter")?.value || "all";
    const qs = jf !== "all" ? `?job_id=${encodeURIComponent(jf)}` : "";
    downloadAuthedFile(`/api/v1/scraper-ops/records/export.jsonl${qs}`, `moltskin-scraper-${new Date().toISOString().slice(0, 10)}.jsonl`, "已导出 JSONL 文件");
  });
  $("scraperExportMdBtn")?.addEventListener("click", () => {
    const jf = $("scraperRecJobFilter")?.value || "all";
    const qs = jf !== "all" ? `?job_id=${encodeURIComponent(jf)}` : "";
    downloadAuthedFile(`/api/v1/scraper-ops/records/export.md${qs}`, `moltskin-scraper-${new Date().toISOString().slice(0, 10)}.md`, "已导出 Markdown 文档");
  });

  $("page-scraper-hub")?.addEventListener("click", async (e) => {
    const capBtn = e.target.closest("[data-sl-capture]");
    if (capBtn) {
      const pid = capBtn.dataset.slCapture;
      const tpl = $("slLiveTemplate")?.value || "kol_contact";
      capBtn.disabled = true;
      try {
        toast("正在从已打开窗口提取当前页面…");
        const res = await api("/scraper-ops/capture-live", {
          method: "POST",
          body: JSON.stringify({ profile_id: pid, template_key: tpl, save_record: true }),
        });
        const banner = $("slLiveResultBanner");
        if (res.blocked_by_verification) {
          toast(res.warning || "当前页面正在显示人机验证，已自动停下", true);
        } else {
          const emails = res.emails || [];
          if (banner) {
            banner.hidden = false;
            banner.innerHTML = `<div class="ecom-probe-box" style="flex-direction:row;align-items:center;justify-content:space-between;flex-wrap:wrap;padding:9px 12px">
              <span style="font-size:12.5px"><strong>✓ 已抓取入库：</strong>${esc(res.page_title || res.page_url)}${emails.length ? ` · 邮箱 <strong>${esc(emails[0])}</strong>` : ""}</span>
              <div style="display:flex;gap:6px">
                ${emails.length ? `<button class="btn small" type="button" data-sl-copy-em="${esc(emails.join(", "))}">复制邮箱</button>` : ""}
                <button class="btn small primary" type="button" data-scr-goto="scraper-results">查看结果 →</button>
              </div>
            </div>`;
          }
          toast(`抓取成功${emails.length ? `（提取到邮箱：${emails[0]}）` : ""}`);
          await window.loadScraperHub();
        }
      } catch (err) {
        toast(err.message, true);
      } finally {
        capBtn.disabled = false;
      }
      return;
    }
    const copyEmBtn = e.target.closest("[data-sl-copy-em]");
    if (copyEmBtn) {
      await navigator.clipboard.writeText(copyEmBtn.dataset.slCopyEm || "").catch(() => {});
      toast(`已复制邮箱：${copyEmBtn.dataset.slCopyEm}`);
      return;
    }
    const presetBtn = e.target.closest("[data-scr-preset]");
    if (presetBtn) {
      openScraperJobModal(presetBtn.dataset.scrPreset);
      return;
    }
    if (e.target.closest("[data-scr-new-job]")) {
      openScraperJobModal("kol_contact");
      return;
    }
    const gotoBtn = e.target.closest("[data-scr-goto]");
    if (gotoBtn) {
      go(gotoBtn.dataset.scrGoto);
      return;
    }
    const runBtn = e.target.closest("[data-scr-run]");
    if (runBtn) {
      try {
        toast("已开始采集（多窗口自动轮换，抓完自动休眠省内存）…");
        await api(`/scraper-ops/jobs/${runBtn.dataset.scrRun}/run`, {
          method: "POST",
          body: JSON.stringify({ async_run: true, reset_progress: true }),
        });
        setTimeout(() => { if (state.page === "scraper-hub") window.loadScraperHub(); }, 1500);
      } catch (err) { toast(err.message, true); }
      return;
    }
    const viewBtn = e.target.closest("[data-scr-view-recs]");
    if (viewBtn) {
      if ($("scraperRecJobFilter")) $("scraperRecJobFilter").value = viewBtn.dataset.scrViewRecs;
      go("scraper-results");
      return;
    }
    const delJob = e.target.closest("[data-scr-del-job]");
    if (delJob) {
      try {
        await api(`/scraper-ops/jobs/${delJob.dataset.scrDelJob}`, { method: "DELETE" });
        toast("已删除采集任务");
        window.loadScraperHub();
      } catch (err) { toast(err.message, true); }
    }
  });

  $("page-scraper-results")?.addEventListener("click", async (e) => {
    const shotBtn = e.target.closest("[data-scr-shot]");
    if (shotBtn) {
      try {
        const res = await fetch(`/api/v1/scraper-ops/screenshots/${encodeURIComponent(shotBtn.dataset.scrShot)}`, {
          headers: { Authorization: "Bearer " + TOKEN },
        });
        if (!res.ok) throw new Error("截图读取失败");
        const blob = await res.blob();
        if ($("scraperShotImg")) $("scraperShotImg").src = URL.createObjectURL(blob);
        openModal("scraperShotMask");
      } catch (err) { toast(err.message, true); }
      return;
    }
    const copyBtn = e.target.closest("[data-scr-copy-email]");
    if (copyBtn) {
      await navigator.clipboard.writeText(copyBtn.dataset.scrCopyEmail || "").catch(() => {});
      toast(`已复制邮箱：${copyBtn.dataset.scrCopyEmail}`);
      return;
    }
    const pushOne = e.target.closest("[data-scr-push-one]");
    if (pushOne) {
      await pushSelectedScraperRecords([pushOne.dataset.scrPushOne]);
      return;
    }
    const delRec = e.target.closest("[data-scr-del-rec]");
    if (delRec) {
      try {
        await api(`/scraper-ops/records/${delRec.dataset.scrDelRec}`, { method: "DELETE" });
        window.loadScraperHub();
      } catch (err) { toast(err.message, true); }
    }
  });

  /* ---------------- 5.5 多平台 CLI 极速采集工作台（14 平台 · 105 动作） ---------------- */
  const SCLI_PLATFORM_STYLE = {
    youtube: {
      bg: "#ffffff", fg: "#FF0000", svg: "b-youtube", sizeCls: "wide-glyph",
      desc: "支持关键词搜索、热榜、频道作品与订阅数、双语字幕提取与热门评论",
    },
    tiktok: {
      bg: "#000000", fg: "#ffffff", svg: "b-tiktok-color",
      desc: "支持短视频搜索、趋势热榜、达人主页粉丝量与近期作品提取",
    },
    x: {
      bg: "#000000", fg: "#ffffff", svg: "b-x",
      desc: "支持实时推文搜索、全球趋势榜、大 V 主页推文与完整回复串",
    },
    instagram: {
      bg: "radial-gradient(circle at 30% 107%, #fdf497 0%, #fdf497 5%, #fd5949 45%, #d6249f 60%, #285AEB 90%)",
      fg: "#ffffff", svg: "b-instagram",
      desc: "支持达人主页粉丝/帖子数与简介、单帖详情及话题探索",
    },
    xhs: {
      bg: "#FF2442", fg: "#ffffff", svg: "b-xiaohongshu", sizeCls: "wide-glyph",
      desc: "支持种草笔记搜索、发现页热榜、博主主页粉丝与笔记详情提取",
    },
    douyin: {
      bg: "#000000", fg: "#ffffff", svg: "b-tiktok-color",
      desc: "支持抖音视频搜索、实时热榜、达人主页粉丝获赞与作品列表",
    },
    bilibili: {
      bg: "#00AEEC", fg: "#ffffff", svg: "b-bilibili",
      desc: "支持视频搜索、全站热门、UP 主主页粉丝投稿、单视频数据与热评",
    },
    amazon: {
      bg: "#232F3E", fg: "#ffffff", svg: "b-amazon-color",
      desc: "支持选品关键词搜索（价格/星级/评论数）与 ASIN 商品详情抓取",
    },
    linkedin: {
      bg: "#ffffff", fg: "#0A66C2", svg: "b-linkedin", sizeCls: "full-bleed",
      desc: "支持 B2B 行业动态搜索、全球职位搜索与人物/企业主页提取",
    },
    reddit: {
      bg: "#ffffff", fg: "#FF4500", svg: "b-reddit", sizeCls: "wide-glyph",
      desc: "支持社区口碑痛点搜索与指定 Subreddit 热门讨论抓取",
    },
    github: {
      bg: "#181717", fg: "#ffffff", svg: "b-github",
      desc: "支持开源仓库 Star/Fork 详情、关键词搜索与 Trending 趋势榜",
    },
    threads: {
      bg: "#000000", fg: "#ffffff", svg: "b-threads",
      desc: "支持 Threads 用户主页与帖子、回复转发、关键词搜索与账号发现",
    },
    facebook: {
      bg: "#1877F2", fg: "#ffffff", svg: "b-facebook", sizeCls: "full-bleed",
      desc: "支持公共主页动态、视频与 Reels、帖子搜索、小组发现与 Marketplace 商品",
    },
    hn: {
      bg: "#FF6600", fg: "#ffffff", svg: "b-ycombinator", sizeCls: "full-bleed",
      desc: "支持 Hacker News 首页技术热榜与历史高赞讨论极速检索",
    },
  };

  const SCLI_QUICK_EXAMPLES = {
    youtube: [
      { action: "search", query: "AI agent", label: "搜视频：AI agent" },
      { action: "channel", query: "@JeffSu", label: "查频道作品：@JeffSu" },
      { action: "transcript", query: "FwOTs4UxQS4", label: "提字幕：FwOTs4UxQS4" },
    ],
    tiktok: [
      { action: "search", query: "desk setup", label: "搜视频：desk setup" },
      { action: "profile", query: "@tiktok", label: "查达人：@tiktok" },
      { action: "trending", query: "", label: "看 TikTok 热榜" },
    ],
    x: [
      { action: "search", query: "AI browser agent", label: "搜推文：AI browser agent" },
      { action: "profile", query: "@OpenAI", label: "查主页：@OpenAI" },
    ],
    instagram: [
      { action: "profile", query: "@instagram", label: "查主页：@instagram" },
      { action: "search", query: "minimalistdesk", label: "探话题：#minimalistdesk" },
    ],
    xhs: [
      { action: "search", query: "桌面好物", label: "搜笔记：桌面好物" },
      { action: "hot", query: "", label: "看发现页热榜" },
    ],
    douyin: [
      { action: "hot", query: "", label: "看抖音实时热榜" },
      { action: "search", query: "效率工具", label: "搜视频：效率工具" },
    ],
    bilibili: [
      { action: "hot", query: "", label: "看 B 站全站热门" },
      { action: "user", query: "946974", label: "查 UP 主投稿：946974" },
      { action: "video", query: "BV1ypkyzWEus", label: "查视频：BV1ypkyzWEus" },
    ],
    amazon: [
      { action: "search", query: "usb c hub", label: "搜商品：usb c hub" },
      { action: "product", query: "B09B8V1LZ3", label: "查 ASIN：B09B8V1LZ3" },
    ],
    linkedin: [
      { action: "jobs", query: "AI Engineer", label: "搜职位：AI Engineer" },
      { action: "search", query: "B2B SaaS growth", label: "搜动态：B2B SaaS" },
    ],
    reddit: [
      { action: "hot", query: "LocalLLaMA", label: "看热帖：r/LocalLLaMA" },
      { action: "search", query: "anti detect browser", label: "搜讨论：anti detect browser" },
    ],
    github: [
      { action: "repo", query: "yushui2022/Moltskin-Browser", label: "查本仓库：Moltskin-Browser" },
      { action: "trending", query: "", label: "看 GitHub Trending" },
    ],
    threads: [
      { action: "profile", query: "@zuck", label: "查主页：@zuck" },
      { action: "search", query: "AI agent", label: "搜帖子：AI agent" },
    ],
    facebook: [
      { action: "page", query: "nasa", label: "查主页：nasa" },
      { action: "search", query: "ai tools", label: "搜帖子：ai tools" },
    ],
    hn: [
      { action: "top", query: "", label: "看 HN 首页热榜" },
      { action: "search", query: "chromium", label: "搜技术帖：chromium" },
    ],
  };

  const SCLI_STORE_KEY = "moltskin.scli.state.v3";
  const SCLI_HISTORY_KEY = "moltskin.scli.history.v1";
  const SCLI_PLAT_ORDER = ["youtube", "tiktok", "douyin", "xhs", "bilibili", "x", "instagram", "amazon", "linkedin", "reddit", "threads", "facebook", "github", "hn"];
  const SCLI_CAT_ICON = { search: "search", trending: "bolt", user_info: "at", post: "window", comment: "send", transcript: "list", shop: "tag", jobs: "folder", hashtag: "at", discover: "globe", media: "window" };
  const SCLI_LOGIN_TEXT = { none: "免登录", recommended: "建议登录", required: "需登录" };
  const SCLI_ITEM_METRICS = [
    ["views", "播放"], ["play", "播放"], ["likes", "赞"], ["points", "热度"], ["stars", "Stars"],
    ["stars_today", "今日"], ["comments", "评论"], ["danmaku", "弹幕"], ["price", "价格"], ["rating", "评分"],
    ["reviews", "评价"], ["location", "地点"], ["published", "时间"], ["duration", "时长"],
  ];
  const SCLI_META_LABELS = {
    name: "账号名称", handle: "账号标识", subscribers: "订阅 / 粉丝", followers: "粉丝数", following: "关注数",
    likes: "获赞总数", videos: "作品数", posts: "帖子数", notes: "笔记数", bio: "主页简介", description: "简介",
  };

  function scliLoadJson(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key) || "") || fallback; } catch (_) { return fallback; }
  }
  const scliPrefs = Object.assign(
    {
      filters: { plat: "all", cat: "all", route: "all", login: "all" },
      queryByKey: {}, profileByPlat: {}, lastMsByKey: {}, limit: 8, swap: false, fmt: "table", view: "table", tab: "result",
    },
    scliLoadJson(SCLI_STORE_KEY, {}),
  );
  let scliHistory = scliLoadJson(SCLI_HISTORY_KEY, []);
  const scliSavePrefs = () => { try { localStorage.setItem(SCLI_STORE_KEY, JSON.stringify(scliPrefs)); } catch (_) { /* quota */ } };

  let scliDirectory = null;
  let scliEndpoints = [];
  let scliSearch = "";
  let scliPlatform = "youtube";
  let scliAction = "search";
  let scliViewMode = scliPrefs.view || "table";
  let scliTab = scliPrefs.tab === "result" ? "result" : (scliPrefs.tab || "result");
  const scliRuns = new Map();
  let scliTicker = null;

  const scliKey = (p = scliPlatform, a = scliAction) => `${p}:${a}`;
  const scliCurrentRun = () => scliRuns.get(scliKey()) || null;
  const scliCurrentResult = () => { const r = scliCurrentRun(); return r && r.status === "ok" ? r.result : null; };
  const scliEndpoint = (p = scliPlatform, a = scliAction) => scliEndpoints.find((e) => e.platform === p && e.key === a) || null;

  function renderScliPlatIcon(p, extraCls = "") {
    const st = SCLI_PLATFORM_STYLE[p] || { bg: "#475569", fg: "#ffffff", short: (p || "?").slice(0, 1).toUpperCase() };
    const cls = ["scli-plat-ico", st.sizeCls, extraCls].filter(Boolean).join(" ");
    const style = `background:${st.bg || "#475569"};color:${st.fg || "#fff"}`;
    return st.svg
      ? `<span class="${cls}" style="${style}"><svg aria-hidden="true"><use href="#${st.svg}"/></svg></span>`
      : `<span class="${cls}" style="${style}">${esc(st.short || "S")}</span>`;
  }

  /* ---------- 粘贴链接识别 ---------- */
  function scliDetectFromInput(raw) {
    const v = String(raw || "").trim();
    if (!v) return null;
    if (/^BV[0-9A-Za-z]{10}$/.test(v)) return { platform: "bilibili", action: "video" };
    if (/^B0[0-9A-Z]{8}$/.test(v)) return { platform: "amazon", action: "product" };
    let u;
    try { u = new URL(/^https?:\/\//i.test(v) ? v : `https://${v}`); } catch (_) { return null; }
    if (!/\.[a-z]{2,}$/i.test(u.hostname)) return null;
    const h = u.hostname.replace(/^www\.|^m\./, "");
    const path = u.pathname;
    if (h === "youtu.be" || (h.endsWith("youtube.com") && (path.startsWith("/watch") || path.startsWith("/shorts/")))) return { platform: "youtube", action: "transcript" };
    if (h.endsWith("youtube.com") && /^\/(@|c\/|channel\/)/.test(path)) return { platform: "youtube", action: "channel" };
    if (h === "x.com" || h === "twitter.com") {
      if (/\/status\/\d+/.test(path)) return { platform: "x", action: "thread" };
      if (/^\/[A-Za-z0-9_]{1,15}\/?$/.test(path)) return { platform: "x", action: "profile" };
    }
    if (h.endsWith("tiktok.com")) {
      if (/\/video\/\d+/.test(path)) return { platform: "tiktok", action: "video" };
      if (path.startsWith("/@")) return { platform: "tiktok", action: "profile" };
    }
    if (h.endsWith("instagram.com")) {
      if (/^\/(p|reel)\//.test(path)) return { platform: "instagram", action: "post" };
      if (/^\/[A-Za-z0-9_.]+\/?$/.test(path)) return { platform: "instagram", action: "profile" };
    }
    if (h.endsWith("xiaohongshu.com")) {
      if (/\/(explore|discovery\/item)\//.test(path)) return { platform: "xhs", action: "note" };
      if (path.startsWith("/user/profile")) return { platform: "xhs", action: "user" };
    }
    if (h.endsWith("douyin.com")) {
      if (path.startsWith("/video/")) return { platform: "douyin", action: "video" };
      if (path.startsWith("/user/")) return { platform: "douyin", action: "profile" };
    }
    if (h === "space.bilibili.com") return { platform: "bilibili", action: "user" };
    if (h.endsWith("bilibili.com") && /\/video\/BV/.test(path)) return { platform: "bilibili", action: "video" };
    if (/(^|\.)amazon\./.test(h) && /\/(dp|gp\/product)\//.test(path)) return { platform: "amazon", action: "product" };
    if (h.endsWith("linkedin.com") && /^\/(in|company)\//.test(path)) return { platform: "linkedin", action: "profile" };
    if (h.endsWith("reddit.com") && /^\/r\/[^/]+/.test(path)) return { platform: "reddit", action: "hot", query: path.split("/")[2] };
    if (h === "github.com" && /^\/[^/]+\/[^/]+/.test(path)) return { platform: "github", action: "repo", query: path.split("/").slice(1, 3).join("/") };
    if (h === "threads.com" || h === "threads.net") {
      if (/\/post\//.test(path)) return { platform: "threads", action: "post" };
      if (path.startsWith("/@")) return { platform: "threads", action: "profile" };
    }
    if (h === "facebook.com" || h === "fb.com" || h === "fb.watch") {
      if (/\/(posts|videos|reel|permalink)/.test(path)) return { platform: "facebook", action: "post" };
      if (/^\/[A-Za-z0-9.]+\/?$/.test(path)) return { platform: "facebook", action: "page" };
    }
    if (h === "news.ycombinator.com") return { platform: "hn", action: "top", query: "" };
    return null;
  }

  /* ---------- 市场：筛选与卡片 ---------- */
  function scliMatches(ep, f = scliPrefs.filters, q = scliSearch) {
    if (f.plat !== "all" && ep.platform !== f.plat) return false;
    if (f.cat !== "all" && ep.category !== f.cat) return false;
    if (f.route !== "all" && ep.route !== f.route) return false;
    if (f.login === "none" && ep.login !== "none") return false;
    if (f.login === "login" && ep.login === "none") return false;
    if (q) {
      const hay = [ep.platform, ep.siteLabel, ep.key, ep.title, ep.label, ep.description, ep.category_label, ep.endpoint, ...(ep.fields || [])].join(" ").toLowerCase();
      return q.toLowerCase().split(/\s+/).filter(Boolean).every((t) => hay.includes(t));
    }
    return true;
  }

  function scliPill({ attr, value, active, label, count, iconHtml }) {
    return `<button type="button" class="smk-pill${active ? " active" : ""}" ${attr}="${esc(value)}" role="tab" aria-selected="${active}">
      ${iconHtml || ""}<span>${esc(label)}</span>${typeof count === "number" ? `<em>${count}</em>` : ""}
    </button>`;
  }

  function renderScliStats() {
    const el = $("scliStats");
    if (!el) return;
    const api = scliEndpoints.filter((e) => e.route === "api").length;
    const free = scliEndpoints.filter((e) => e.login === "none").length;
    const plats = new Set(scliEndpoints.map((e) => e.platform)).size;
    el.innerHTML = [
      `${plats} 平台`,
      `${api} 公共直连`,
      `${free} 免登录`,
    ].map((t) => `<span>${esc(t)}</span>`).join(`<i aria-hidden="true">·</i>`);
  }

  function renderScliFilters() {
    const f = scliPrefs.filters;
    const base = (key) => scliEndpoints.filter((e) => scliMatches(e, { ...f, [key]: "all" }));
    const platPool = base("plat");
    const catPool = base("cat");
    const sites = [...(scliDirectory?.sites || [])].sort((a, b) => SCLI_PLAT_ORDER.indexOf(a.platform) - SCLI_PLAT_ORDER.indexOf(b.platform));

    const platRow = $("scliPlatformGrid");
    if (platRow) {
      platRow.innerHTML = scliPill({ attr: "data-scli-plat", value: "all", active: f.plat === "all", label: "全部", count: platPool.length,
        iconHtml: `<svg class="i" aria-hidden="true"><use href="#i-layers"/></svg>` })
        + sites.map((s) => scliPill({
          attr: "data-scli-plat", value: s.platform, active: f.plat === s.platform, label: s.label.replace(/\s*\(.*\)$/, ""),
          count: platPool.filter((e) => e.platform === s.platform).length, iconHtml: renderScliPlatIcon(s.platform, "xs"),
        })).join("");
    }
    const catRow = $("scliCategoryRow");
    if (catRow) {
      catRow.innerHTML = scliPill({ attr: "data-scli-cat", value: "all", active: f.cat === "all", label: "全部", count: catPool.length,
        iconHtml: `<svg class="i" aria-hidden="true"><use href="#i-grid2"/></svg>` })
        + (scliDirectory?.categories || []).map((c) => {
          const n = catPool.filter((e) => e.category === c.key).length;
          return scliPill({ attr: "data-scli-cat", value: c.key, active: f.cat === c.key, label: c.label, count: n,
            iconHtml: `<svg class="i" aria-hidden="true"><use href="#i-${SCLI_CAT_ICON[c.key] || "tag"}"/></svg>` });
        }).join("");
    }
    document.querySelectorAll("#page-scraper-cli [data-scli-toggle]").forEach((g) => {
      const cur = f[g.dataset.scliToggle];
      g.querySelectorAll("button[data-v]").forEach((b) => b.classList.toggle("active", b.dataset.v === cur));
    });
    const dirty = f.plat !== "all" || f.cat !== "all" || f.route !== "all" || f.login !== "all" || scliSearch;
    if ($("scliResetFilters")) $("scliResetFilters").hidden = !dirty;
  }

  function scliCardHtml(ep) {
    const key = scliKey(ep.platform, ep.key);
    const run = scliRuns.get(key);
    const lastMs = scliPrefs.lastMsByKey[key];
    const latency = typeof lastMs === "number"
      ? `<span class="smk-lat" title="本机上次实测耗时">${lastMs} ms</span>`
      : (ep.benchmark_ms ? `<span class="smk-lat" title="真机实测参考耗时">${ep.benchmark_ms} ms</span>` : "");
    const state = run?.status === "running" ? `<span class="smk-state busy">运行中</span>`
      : run?.status === "ok" ? `<span class="smk-state ok">已有结果</span>`
      : run?.status === "error" ? `<span class="smk-state err">失败</span>`
      : `<span class="smk-card-cta">调试 <span aria-hidden="true">→</span></span>`;
    return `<button type="button" class="smk-card" data-scli-open="${esc(key)}">
      <div class="smk-card-top">
        ${renderScliPlatIcon(ep.platform, "sm")}
        <span class="smk-card-plat">${esc(ep.siteLabel.replace(/\s*\(.*\)$/, ""))}</span>
        <span class="smk-route ${ep.route}">${ep.route === "api" ? "公共直连" : "指纹窗口"}</span>
      </div>
      <div class="smk-card-head">
        <div class="smk-card-title">${esc(ep.title)}</div>
        <code class="smk-card-path">${esc(ep.endpoint)}</code>
      </div>
      <div class="smk-card-desc">${esc(ep.description)}</div>
      <div class="smk-card-foot">
        <div class="smk-card-meta">
          <span class="smk-login ${ep.login}"><i></i>${esc(SCLI_LOGIN_TEXT[ep.login] || "")}</span>
          ${latency}
        </div>
        ${state}
      </div>
    </button>`;
  }

  function renderScliGrid() {
    const grid = $("scliEndpointGrid");
    if (!grid) return;
    const list = scliEndpoints.filter((e) => scliMatches(e));
    if ($("scliResultCount")) $("scliResultCount").textContent = `共 ${list.length} 个接口${list.length !== scliEndpoints.length ? ` / ${scliEndpoints.length}` : ""}`;
    grid.innerHTML = list.length
      ? list.map(scliCardHtml).join("")
      : `<div class="smk-empty">
          <strong>没有匹配的接口</strong>
          <span>换个关键词，或者<button type="button" class="smk-link" data-scli-reset="1">清除全部筛选</button></span>
        </div>`;
  }

  function renderScliHistory() {
    const row = $("scliHistoryRow");
    if (!row) return;
    const items = scliHistory.slice(0, 8);
    row.hidden = !items.length;
    if (!items.length) { row.innerHTML = ""; return; }
    row.innerHTML = `<span class="smk-recent-label">最近调用</span>` + items.map((h, idx) => {
      const ep = scliEndpoint(h.p, h.a);
      return `<button type="button" class="smk-recent-chip" data-scli-hist="${idx}" title="${esc(ep?.title || h.a)}${h.q ? ` · ${esc(h.q)}` : ""}">
        ${renderScliPlatIcon(h.p, "xs")}<span>${esc(ep?.title || h.a)}${h.q ? ` · ${esc(h.q)}` : ""}</span>${typeof h.count === "number" ? `<em>${h.count}</em>` : ""}
      </button>`;
    }).join("") + `<button type="button" class="smk-link" id="scliHistoryClearBtn">清空</button>`;
  }

  function renderScliMarket() {
    renderScliStats();
    renderScliFilters();
    renderScliHistory();
    renderScliGrid();
    if ($("navScraperCliSites")) $("navScraperCliSites").textContent = String(scliEndpoints.length || 105);
  }

  /* ---------- 调试抽屉 ---------- */
  function scliOpenDrawer(platform, action, { query } = {}) {
    const ep = scliEndpoint(platform, action);
    if (!ep) return;
    const qi = $("scliQueryInput");
    if (qi && $("scliDrawer")?.open) scliPrefs.queryByKey[scliKey()] = qi.value;
    scliPlatform = platform;
    scliAction = action;
    if (qi) qi.value = ep.accepts_query ? (query !== undefined ? query : (scliPrefs.queryByKey[scliKey()] || "")) : "";
    renderScliDrawer();
    const dlg = $("scliDrawer");
    if (dlg && !dlg.open) dlg.showModal();
    if (qi && ep.accepts_query) setTimeout(() => qi.focus(), 30);
  }

  function renderScliDrawer() {
    const ep = scliEndpoint();
    if (!ep) return;
    if ($("scliDrawerIco")) $("scliDrawerIco").innerHTML = renderScliPlatIcon(ep.platform, "lg");
    if ($("scliDrawerPlat")) $("scliDrawerPlat").textContent = `${ep.siteLabel} · ${ep.category_label}`;
    if ($("scliDrawerTitle")) $("scliDrawerTitle").textContent = ep.title;
    if ($("scliDrawerEndpoint")) $("scliDrawerEndpoint").textContent = ep.endpoint;
    if ($("scliDrawerDesc")) $("scliDrawerDesc").textContent = ep.description;
    if ($("scliDrawerBadges")) {
      $("scliDrawerBadges").innerHTML = [
        `<span class="smk-route ${ep.route}">${ep.route === "api" ? "公共直连" : "指纹窗口"}</span>`,
        `<span class="smk-login ${ep.login}"><i></i>${esc(SCLI_LOGIN_TEXT[ep.login])}</span>`,
        ep.benchmark_ms ? `<span class="smk-lat">实测 ${ep.benchmark_ms} ms</span>` : "",
      ].join("");
    }
    if ($("scliDrawerFields")) {
      $("scliDrawerFields").innerHTML = (ep.fields || []).length
        ? `<span class="smk-fields-label">返回字段</span>` + ep.fields.map((f) => `<code>${esc(f)}</code>`).join("")
        : "";
    }
    const qi = $("scliQueryInput");
    if (qi) {
      qi.disabled = !ep.accepts_query;
      qi.placeholder = ep.accepts_query ? (ep.placeholder || "输入参数…") : "该接口无需参数，直接点击「运行」";
      qi.setAttribute("aria-invalid", "false");
    }
    if ($("scliQueryLabel")) $("scliQueryLabel").textContent = ep.accepts_query ? "query 参数" : "query 参数（无需填写）";
    if ($("scliQueryReq")) {
      $("scliQueryReq").hidden = !ep.accepts_query;
      $("scliQueryReq").textContent = ep.requires_query ? "必填" : "可选";
      $("scliQueryReq").classList.toggle("opt", !ep.requires_query);
    }
    const exRow = $("scliExamplesRow");
    if (exRow) {
      const exs = (SCLI_QUICK_EXAMPLES[ep.platform] || []).filter((x) => x.action === ep.key && x.query);
      exRow.innerHTML = exs.length
        ? `<span class="scli-row-label">示例</span>` + exs.map((x) => `<button type="button" class="scli-ex-chip" data-scli-exq="${esc(x.query)}">${esc(x.query)}</button>`).join("")
        : "";
      exRow.hidden = !exs.length;
    }
    const site = (scliDirectory?.sites || []).find((s) => s.platform === ep.platform);
    const profSel = $("scliProfileSelect");
    if (profSel) {
      const profs = scliDirectory?.eligible_profiles || [];
      const opt = (p) => `<option value="${esc(p.name)}">${esc(p.name)}${p.proxy_id ? " · 已绑代理" : ""}</option>`;
      const running = profs.filter((p) => p.is_running);
      const idle = profs.filter((p) => !p.is_running);
      profSel.innerHTML = `<option value="">自动匹配（${esc(site?.default_profile || `cli-${ep.platform}`)}）</option>`
        + (running.length ? `<optgroup label="运行中 · 秒级复用">${running.map(opt).join("")}</optgroup>` : "")
        + (idle.length ? `<optgroup label="待命窗口">${idle.map(opt).join("")}</optgroup>` : "");
      const want = scliPrefs.profileByPlat[ep.platform] || "";
      profSel.value = [...profSel.options].some((o) => o.value === want) ? want : "";
      profSel.disabled = ep.route === "api" && !want;
      profSel.title = ep.route === "api" ? "该接口默认走公共接口直连；若默认窗口绑定了代理会自动改走窗口以防 IP 泄露" : "";
    }
    if ($("scliLimitSelect")) $("scliLimitSelect").value = String(scliPrefs.limit || 8);
    if ($("scliSwapOutCheck")) $("scliSwapOutCheck").checked = Boolean(scliPrefs.swap);
    if ($("scliCmdFmtSelect")) $("scliCmdFmtSelect").value = scliPrefs.fmt || "table";
    scliSetTab(scliTab);
    updateScliRunButton();
    renderScliResult();
  }

  function scliCurrentParams() {
    const ep = scliEndpoint();
    return {
      platform: scliPlatform,
      action: scliAction,
      query: ep?.accepts_query ? ($("scliQueryInput")?.value || "").trim() : "",
      profile: $("scliProfileSelect")?.value || "",
      limit: Number($("scliLimitSelect")?.value || 8),
      swap_out_after: Boolean($("scliSwapOutCheck")?.checked),
    };
  }

  function scliBuildCode(kind) {
    const ep = scliEndpoint();
    const p = scliCurrentParams();
    const q = p.query || (ep?.requires_query ? "<关键词/链接>" : "");
    if (kind === "cli") {
      const quote = (s) => (/[\s@/"'&|;<>()$]/.test(s) ? `"${s.replace(/(["\\$`])/g, "\\$1")}"` : s);
      const parts = ["moltskin-browser", "site", p.platform, p.action];
      if (q) parts.push(quote(q));
      if (p.profile) parts.push("--profile", quote(p.profile));
      if (p.limit !== 8) parts.push("--limit", String(p.limit));
      const fmt = $("scliCmdFmtSelect")?.value || "table";
      if (fmt !== "json") parts.push("--format", fmt);
      return parts.join(" ");
    }
    const body = { platform: p.platform, action: p.action };
    if (q) body.query = q;
    if (p.profile) body.profile = p.profile;
    body.limit = p.limit;
    if (p.swap_out_after) body.swap_out_after = true;
    const url = `${location.origin}${scliDirectory?.run_endpoint || "/api/v1/scraper-ops/site-cli/run"}`;
    if (kind === "curl") {
      const json = JSON.stringify(body).replace(/'/g, "'\\''");
      return `curl -s -X POST ${url} \\\n  -H "Authorization: Bearer $MOLTSKIN_TOKEN" \\\n  -H "Content-Type: application/json" \\\n  -d '${json}'`;
    }
    const pyVal = (v) => (typeof v === "boolean" ? (v ? "True" : "False") : JSON.stringify(v));
    const pyBody = Object.entries(body).map(([k, v]) => `        "${k}": ${pyVal(v)},`).join("\n");
    return `import os\nimport httpx\n\nresp = httpx.post(\n    "${url}",\n    headers={"Authorization": f"Bearer {os.environ['MOLTSKIN_TOKEN']}"},\n    json={\n${pyBody}\n    },\n    timeout=60,\n)\ndata = resp.json()["data"]\nprint(data.get("count"), data.get("items", [])[:3])`;
  }

  function scliSetTab(tab) {
    scliTab = tab;
    scliPrefs.tab = tab;
    document.querySelectorAll("#scliDrawer [data-scli-tab]").forEach((b) => b.classList.toggle("active", b.dataset.scliTab === tab));
    const isResult = tab === "result";
    if ($("scliTabResult")) $("scliTabResult").hidden = !isResult;
    if ($("scliTabCode")) $("scliTabCode").hidden = isResult;
    if (!isResult) updateScliCode();
  }

  function updateScliCode() {
    if (scliTab === "result") return;
    if ($("scliCmdPreview")) $("scliCmdPreview").textContent = scliBuildCode(scliTab);
    if ($("scliCmdFmtSelect")) $("scliCmdFmtSelect").hidden = scliTab !== "cli";
    if ($("scliCodeHint")) {
      $("scliCodeHint").textContent = scliTab === "cli"
        ? "在终端运行（需本机 Moltskin 服务已启动）"
        : "本机 HTTP 接口 · 将 $MOLTSKIN_TOKEN 替换为面板访问 Token";
    }
  }

  function updateScliRunButton() {
    const ep = scliEndpoint();
    const runBtn = $("scliRunBtn");
    const runLbl = $("scliRunBtnLabel");
    const qi = $("scliQueryInput");
    const run = scliCurrentRun();
    const q = (qi?.value || "").trim();
    if ($("scliClearQueryBtn")) $("scliClearQueryBtn").hidden = !q || Boolean(qi?.disabled);
    if (!runBtn || !runLbl) return;
    if (run?.status === "running") {
      runBtn.disabled = true;
      runLbl.textContent = `运行中 ${((Date.now() - run.startedAt) / 1000).toFixed(1)}s`;
      return;
    }
    const missing = Boolean(ep?.requires_query) && !q;
    runBtn.disabled = missing;
    runBtn.title = missing ? "请先填写 query 参数" : "回车也可运行";
    runLbl.textContent = run?.status === "ok" ? "重新运行" : "运行";
  }

  function scliSyncTicker() {
    const anyRunning = [...scliRuns.values()].some((r) => r.status === "running");
    if (anyRunning && !scliTicker) {
      scliTicker = setInterval(() => {
        if ($("scliDrawer")?.open) updateScliRunButton();
        const run = scliCurrentRun();
        const el = $("scliRunningElapsed");
        if (run?.status === "running" && el) el.textContent = ((Date.now() - run.startedAt) / 1000).toFixed(1);
      }, 100);
    } else if (!anyRunning && scliTicker) {
      clearInterval(scliTicker);
      scliTicker = null;
    }
  }

  /* ---------- 结果渲染 ---------- */
  function scliEmptyHtml(iconName, title, sub, extra = "") {
    return `<div class="panel-empty-clean" style="padding:36px 20px">
      <span class="empty-badge"><svg class="i"><use href="#i-${iconName}"/></svg></span>
      <strong>${title}</strong><span>${sub}</span>${extra}
    </div>`;
  }

  function renderScliResult() {
    const toolbar = $("scliResultToolbar");
    const body = $("scliResultBody");
    if (!body) return;
    const ep = scliEndpoint();
    const run = scliCurrentRun();
    const res = scliCurrentResult();
    if (toolbar) toolbar.hidden = !res;
    if ($("scliSaveRecordsBtn")) $("scliSaveRecordsBtn").disabled = !res || Boolean(run?.saved);

    if (!run) {
      body.innerHTML = scliEmptyHtml("play", "还没有运行",
        ep?.requires_query ? "填写 query 参数后按回车或点击「运行」，响应会显示在这里" : "该接口无需参数，直接点击「运行」");
      return;
    }
    if (run.status === "running") {
      body.innerHTML = `<div class="scli-loading">
        <div class="scli-spinner" aria-hidden="true"></div>
        <strong>正在调用 ${esc(ep?.endpoint || "")}${run.query ? ` · ${esc(run.query)}` : ""}</strong>
        <span>已用时 <b id="scliRunningElapsed">0.0</b>s · ${ep?.route === "api" ? "优先走公共接口直连" : "复用隔离指纹窗口提取页面数据"}</span>
        <span class="muted" style="font-size:11.5px">可以关闭抽屉继续浏览其他接口，完成后会提示</span>
      </div>`;
      return;
    }
    if (run.status === "error") {
      body.innerHTML = scliEmptyHtml("x", "调用失败", esc(run.error || "未知错误"),
        `<div style="display:flex;gap:8px;margin-top:12px"><button type="button" class="btn small primary" data-scli-retry="1">重试</button><button type="button" class="btn small" data-scli-goto-windows="1">检查指纹窗口</button></div>`);
      return;
    }

    toolbar?.querySelectorAll("[data-scli-view]").forEach((b) => b.classList.toggle("active", b.dataset.scliView === scliViewMode));
    const items = Array.isArray(res.items) ? res.items : [];
    if ($("scliCopyLinksBtn")) $("scliCopyLinksBtn").hidden = !items.some((it) => it && it.url);
    const badges = $("scliTelemetryBadges");
    if (badges) {
      badges.innerHTML = [
        res.mode === "fast_api"
          ? `<span class="ops-badge ok">API 直连</span>`
          : res.mode === "window_fetch"
            ? `<span class="ops-badge ok" title="隔离世界白名单 fetch 直连（走窗口代理与 Cookie，零页面渲染）">⚡ 窗口直连 · ${esc(res.profile || "isolated")}</span>`
            : res.mode === "network_intercept"
              ? `<span class="ops-badge ok" title="CDP Network 旁路截获原始 JSON（零逆向、零 DOM 解析）">⚡ 旁路 JSON · ${esc(res.profile || "isolated")}</span>`
              : `<span class="ops-badge ok" title="隔离指纹窗口 DOM 提取">窗口 · ${esc(res.profile || "isolated")}</span>`,
        `<span class="ops-badge">${Number(res.elapsed_ms || 0)} ms</span>`,
        typeof res.count === "number" ? `<span class="ops-badge">${res.count} 条</span>` : "",
        res.hibernated_after ? `<span class="ops-badge warn">已休眠</span>` : "",
        res.login_required ? `<span class="ops-badge danger">需登录验证</span>` : "",
        run.saved ? `<span class="ops-badge ok">已存入</span>` : "",
      ].filter(Boolean).join("");
    }
    if (scliViewMode === "md") { body.innerHTML = `<pre class="scli-code-view">${esc(res.markdown_preview || "")}</pre>`; return; }
    if (scliViewMode === "json") {
      const clone = { ...res };
      delete clone.markdown_preview;
      body.innerHTML = `<pre class="scli-code-view">${esc(JSON.stringify(clone, null, 2))}</pre>`;
      return;
    }

    const sections = [];
    if (res.login_required) {
      sections.push(`<div class="scli-warn-bar">该平台触发了登录墙或验证。请到「管理指纹窗口」打开 <b>${esc(res.profile || "")}</b> 手动登录一次，之后即可免登录复用。</div>`);
    }
    const pm = res.profile_meta;
    if (pm && typeof pm === "object" && Object.values(pm).some(Boolean)) {
      const cards = Object.entries(pm).filter(([, v]) => v).map(([k, v]) => `<div class="scli-stat-box${["bio", "description"].includes(k) ? " wide" : ""}">
        <div class="k">${esc(SCLI_META_LABELS[k] || k)}</div><div class="v">${esc(String(v).slice(0, 240))}</div></div>`);
      if (cards.length) sections.push(`<div class="scli-meta-banner">${cards.join("")}</div>`);
    }
    const detailObj = res.product || res.video || res.note;
    if (detailObj && typeof detailObj === "object") {
      const cards = Object.entries(detailObj)
        .filter(([, v]) => v !== null && v !== undefined && v !== "" && !(Array.isArray(v) && !v.length))
        .map(([k, v]) => {
          const val = Array.isArray(v) ? v.join(" · ") : (typeof v === "object" ? JSON.stringify(v) : String(v));
          return `<div class="scli-stat-box${val.length > 60 ? " wide" : ""}"><div class="k">${esc(k)}</div><div class="v" style="font-size:12.5px;font-weight:500">${esc(val.slice(0, 320))}</div></div>`;
        });
      if (cards.length) sections.push(`<div class="scli-meta-banner">${cards.join("")}</div>`);
    }
    if (res.transcript_text) {
      sections.push(`<div style="padding:12px 16px;border-bottom:1px solid var(--border-soft)">
        <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;gap:8px">
          <strong style="font-size:12.5px">字幕 · ${Number(res.segment_count || 0)} 段 · ${esc(res.language || "auto")}</strong>
          <button type="button" class="btn small" data-scli-copy-transcript="1">复制全部字幕</button>
        </div>
        <pre class="scli-code-view" style="border-radius:8px;border:1px solid var(--border-soft);max-height:260px">${esc(res.transcript_text)}</pre>
      </div>`);
    }
    if (items.length) {
      const rows = items.map((it, i) => {
        const title = String(it.title || it.text || it.name || it.repo || `条目 #${i + 1}`).slice(0, 200);
        const url = it.url || "";
        const author = String(it.author || it.channel || it.owner || it.company || "").slice(0, 60);
        const metrics = SCLI_ITEM_METRICS.filter(([k]) => it[k] !== undefined && it[k] !== null && it[k] !== "")
          .map(([k, l]) => `<span class="scli-metric"><i>${l}</i>${esc(String(it[k]))}</span>`).join("");
        const desc = it.description || it.snippet;
        return `<tr>
          <td class="scli-td-idx">${i + 1}</td>
          <td>
            <div class="scli-item-title">${url ? `<a href="${esc(url)}" target="_blank" rel="noopener noreferrer">${esc(title)}</a>` : esc(title)}</div>
            ${author ? `<div class="muted scli-item-desc">${esc(author)}</div>` : ""}
            ${desc ? `<div class="muted scli-item-desc">${esc(String(desc).slice(0, 160))}</div>` : ""}
          </td>
          <td class="scli-td-metrics">${metrics || `<span class="muted">—</span>`}</td>
          <td class="scli-td-act">${url ? `<button type="button" class="icon-btn" data-scli-copy-url="${esc(url)}" title="复制链接" aria-label="复制链接">${icon("copy")}</button>` : ""}</td>
        </tr>`;
      }).join("");
      sections.push(`<table class="grid aiw-table scli-items-table" aria-label="接口响应结果">
        <thead><tr><th class="scli-td-idx">#</th><th>标题 / 作者</th><th class="scli-td-metrics">核心指标</th><th class="scli-td-act"></th></tr></thead>
        <tbody>${rows}</tbody></table>`);
    }
    if (!sections.length) {
      sections.push(scliEmptyHtml("search", "没有提取到数据", "换个参数，或先在对应指纹窗口登录 / 预热该平台后再试",
        `<div style="margin-top:12px"><button type="button" class="btn small" data-scli-retry="1">重试</button></div>`));
    }
    body.innerHTML = sections.join("");
  }

  /* ---------- 执行 ---------- */
  async function runScliActionNow() {
    const ep = scliEndpoint();
    if (!ep) return;
    const key = scliKey();
    if (scliRuns.get(key)?.status === "running") return;
    const params = scliCurrentParams();
    if (ep.requires_query && !params.query) {
      $("scliQueryInput")?.setAttribute("aria-invalid", "true");
      $("scliQueryInput")?.focus();
      return;
    }
    scliPrefs.queryByKey[key] = params.query;
    scliSavePrefs();
    scliRuns.set(key, { status: "running", startedAt: Date.now(), query: params.query });
    scliSyncTicker();
    renderScliResult();
    updateScliRunButton();
    renderScliGrid();
    if (scliTab !== "result") scliSetTab("result");

    try {
      const result = await api("/scraper-ops/site-cli/run", { method: "POST", body: JSON.stringify(params) });
      scliRuns.set(key, { status: "ok", result, query: params.query });
      if (typeof result?.elapsed_ms === "number") scliPrefs.lastMsByKey[key] = result.elapsed_ms;
      scliSavePrefs();
      scliHistory = [{ p: ep.platform, a: ep.key, q: params.query, count: typeof result?.count === "number" ? result.count : undefined, ts: Date.now() },
        ...scliHistory.filter((h) => !(h.p === ep.platform && h.a === ep.key && h.q === params.query))].slice(0, 12);
      try { localStorage.setItem(SCLI_HISTORY_KEY, JSON.stringify(scliHistory)); } catch (_) { /* quota */ }
      toast(`${ep.title} 完成：${typeof result?.count === "number" ? `${result.count} 条 · ` : ""}${result?.elapsed_ms || 0} ms`);
    } catch (err) {
      scliRuns.set(key, { status: "error", error: err.message || "调用失败", query: params.query });
      if (key !== scliKey() || !$("scliDrawer")?.open) toast(`${ep.title} 失败：${err.message || ""}`, true);
    } finally {
      scliSyncTicker();
      renderScliHistory();
      renderScliGrid();
      if (key === scliKey()) { renderScliResult(); updateScliRunButton(); }
    }
  }

  async function scliSaveCurrent() {
    const run = scliCurrentRun();
    if (!run || run.status !== "ok" || run.saved) return;
    if ($("scliSaveRecordsBtn")) $("scliSaveRecordsBtn").disabled = true;
    try {
      const saved = await api("/scraper-ops/site-cli/save-records", { method: "POST", body: JSON.stringify(run.result) });
      run.saved = true;
      toast(`已存入「${saved.job_name}」${saved.saved_count} 条，可在结果库导出 CSV / Markdown`);
      scliRefreshRecCount(true);
      renderScliResult();
    } catch (err) {
      if ($("scliSaveRecordsBtn")) $("scliSaveRecordsBtn").disabled = false;
      toast(err.message || "存入结果库失败", true);
    }
  }

  async function scliRefreshRecCount(reloadHub = false) {
    try {
      if (reloadHub && typeof window.loadScraperHub === "function") await window.loadScraperHub();
      const dash = await api("/scraper-ops/dashboard");
      const total = Number(dash?.summary?.total_records || 0);
      const el = $("scliRecCount");
      if (el) { el.textContent = String(total); el.hidden = total <= 0; }
    } catch (_) { /* ignore */ }
  }

  function scliDownloadCurrent() {
    const res = scliCurrentResult();
    if (!res) return;
    const asMd = scliViewMode === "md";
    const clone = { ...res };
    delete clone.markdown_preview;
    const blob = asMd
      ? new Blob([res.markdown_preview || ""], { type: "text/markdown;charset=utf-8" })
      : new Blob([JSON.stringify(clone, null, 2)], { type: "application/json;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `moltskin-${res.platform}-${res.action}-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, "")}.${asMd ? "md" : "json"}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  window.loadScraperCliHub = async function loadScraperCliHub() {
    try {
      scliDirectory = await api("/scraper-ops/site-cli/directory");
      scliEndpoints = [];
      const sites = [...(scliDirectory.sites || [])].sort((a, b) => SCLI_PLAT_ORDER.indexOf(a.platform) - SCLI_PLAT_ORDER.indexOf(b.platform));
      for (const s of sites) {
        for (const m of s.actions_meta || []) scliEndpoints.push({ ...m, platform: s.platform, siteLabel: s.label });
      }
      const f = scliPrefs.filters;
      if (f.plat !== "all" && !sites.some((s) => s.platform === f.plat)) f.plat = "all";
      renderScliMarket();
      if ($("scliDrawer")?.open) renderScliDrawer();
      scliRefreshRecCount();
    } catch (err) {
      toast(err.message || "加载采集接口目录失败", true);
    }
  };

  /* ---------- 事件 ---------- */
  function scliSetFilter(key, value) {
    scliPrefs.filters[key] = value;
    scliSavePrefs();
    renderScliFilters();
    renderScliGrid();
  }

  $("scliSearchInput")?.addEventListener("input", (e) => {
    scliSearch = e.target.value.trim();
    renderScliFilters();
    renderScliGrid();
  });
  $("scliSearchInput")?.addEventListener("paste", () => {
    setTimeout(() => {
      const inp = $("scliSearchInput");
      const det = scliDetectFromInput(inp?.value || "");
      if (!det || !scliEndpoint(det.platform, det.action)) return;
      const raw = inp.value.trim();
      inp.value = "";
      scliSearch = "";
      renderScliFilters();
      renderScliGrid();
      scliOpenDrawer(det.platform, det.action, { query: det.query !== undefined ? det.query : raw });
      toast(`已识别链接 → ${scliEndpoint(det.platform, det.action)?.title}`);
    }, 0);
  });
  $("scliResetFilters")?.addEventListener("click", () => {
    scliPrefs.filters = { plat: "all", cat: "all", route: "all", login: "all" };
    scliSearch = "";
    if ($("scliSearchInput")) $("scliSearchInput").value = "";
    scliSavePrefs();
    renderScliFilters();
    renderScliGrid();
  });
  $("scliGotoResultsBtn")?.addEventListener("click", () => go("scraper-results"));

  $("page-scraper-cli")?.addEventListener("click", (e) => {
    const plat = e.target.closest("[data-scli-plat]");
    if (plat) { scliSetFilter("plat", plat.dataset.scliPlat); return; }
    const cat = e.target.closest("[data-scli-cat]");
    if (cat) { scliSetFilter("cat", cat.dataset.scliCat); return; }
    const tog = e.target.closest("[data-scli-toggle] button[data-v]");
    if (tog) { scliSetFilter(tog.closest("[data-scli-toggle]").dataset.scliToggle, tog.dataset.v); return; }
    const card = e.target.closest("[data-scli-open]");
    if (card) { const [p, a] = card.dataset.scliOpen.split(":"); scliOpenDrawer(p, a); return; }
    const hist = e.target.closest("[data-scli-hist]");
    if (hist) { const h = scliHistory[Number(hist.dataset.scliHist)]; if (h) scliOpenDrawer(h.p, h.a, { query: h.q || "" }); return; }
    if (e.target.closest("#scliHistoryClearBtn")) {
      scliHistory = [];
      try { localStorage.removeItem(SCLI_HISTORY_KEY); } catch (_) { /* ignore */ }
      renderScliHistory();
      return;
    }
    if (e.target.closest("[data-scli-reset]")) $("scliResetFilters")?.click();
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "/" || state.page !== "scraper-cli" || $("scliDrawer")?.open) return;
    if (/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || "")) return;
    e.preventDefault();
    $("scliSearchInput")?.focus();
  });

  // 抽屉
  const scliDrawer = $("scliDrawer");
  scliDrawer?.addEventListener("click", (e) => {
    if (e.target === scliDrawer) { scliDrawer.close(); return; }
    if (e.target.closest("#scliDrawerClose")) { scliDrawer.close(); return; }
    const tab = e.target.closest("[data-scli-tab]");
    if (tab) { scliSetTab(tab.dataset.scliTab); scliSavePrefs(); return; }
    const exq = e.target.closest("[data-scli-exq]");
    if (exq) {
      $("scliQueryInput").value = exq.dataset.scliExq;
      $("scliQueryInput").setAttribute("aria-invalid", "false");
      updateScliRunButton();
      updateScliCode();
      return;
    }
    const view = e.target.closest("[data-scli-view]");
    if (view) { scliViewMode = view.dataset.scliView; scliPrefs.view = scliViewMode; scliSavePrefs(); renderScliResult(); return; }
    if (e.target.closest("[data-scli-retry]")) { runScliActionNow(); return; }
    if (e.target.closest("[data-scli-goto-windows]")) { scliDrawer.close(); go("windows"); return; }
    const copyUrl = e.target.closest("[data-scli-copy-url]");
    if (copyUrl) { navigator.clipboard.writeText(copyUrl.dataset.scliCopyUrl || "").catch(() => {}); toast("已复制链接"); return; }
    if (e.target.closest("[data-scli-copy-transcript]")) {
      const t = scliCurrentResult()?.transcript_text;
      if (t) { navigator.clipboard.writeText(t).catch(() => {}); toast("已复制完整字幕"); }
    }
  });
  scliDrawer?.addEventListener("close", () => {
    if ($("scliQueryInput")) scliPrefs.queryByKey[scliKey()] = $("scliQueryInput").value;
    scliSavePrefs();
  });
  $("scliForm")?.addEventListener("submit", (e) => { e.preventDefault(); runScliActionNow(); });
  $("scliQueryInput")?.addEventListener("input", () => {
    $("scliQueryInput").setAttribute("aria-invalid", "false");
    updateScliRunButton();
    updateScliCode();
  });
  $("scliQueryInput")?.addEventListener("paste", () => {
    setTimeout(() => {
      const raw = $("scliQueryInput")?.value || "";
      const det = scliDetectFromInput(raw);
      if (!det || (det.platform === scliPlatform && det.action === scliAction && det.query === undefined)) return;
      if (det.platform === scliPlatform && det.query === undefined) return; // 同平台链接，保留用户当前选择的接口
      if (!scliEndpoint(det.platform, det.action)) return;
      scliOpenDrawer(det.platform, det.action, { query: det.query !== undefined ? det.query : raw.trim() });
      toast(`已识别链接 → ${scliEndpoint()?.title}`);
    }, 0);
  });
  $("scliClearQueryBtn")?.addEventListener("click", () => {
    $("scliQueryInput").value = "";
    $("scliQueryInput").focus();
    updateScliRunButton();
    updateScliCode();
  });
  $("scliProfileSelect")?.addEventListener("change", (e) => { scliPrefs.profileByPlat[scliPlatform] = e.target.value; scliSavePrefs(); updateScliCode(); });
  $("scliLimitSelect")?.addEventListener("change", (e) => { scliPrefs.limit = Number(e.target.value) || 8; scliSavePrefs(); updateScliCode(); });
  $("scliSwapOutCheck")?.addEventListener("change", (e) => { scliPrefs.swap = e.target.checked; scliSavePrefs(); updateScliCode(); });
  $("scliCmdFmtSelect")?.addEventListener("change", (e) => { scliPrefs.fmt = e.target.value; scliSavePrefs(); updateScliCode(); });
  $("scliCopyCmdBtn")?.addEventListener("click", () => {
    navigator.clipboard.writeText(scliBuildCode(scliTab === "result" ? "cli" : scliTab)).catch(() => {});
    toast("已复制调用代码");
  });
  $("scliSaveRecordsBtn")?.addEventListener("click", scliSaveCurrent);
  $("scliDownloadBtn")?.addEventListener("click", scliDownloadCurrent);
  $("scliCopyLinksBtn")?.addEventListener("click", () => {
    const links = (scliCurrentResult()?.items || []).map((it) => it?.url).filter(Boolean);
    if (!links.length) return;
    navigator.clipboard.writeText(links.join("\n")).catch(() => {});
    toast(`已复制 ${links.length} 条链接`);
  });

  /* ---------------- 6. 跨境电商工作台（我的跨境店铺 · 代理 IP 检测 · 导入 Cookie 免登录） ---------------- */
  let ecomDash = null;
  let ecomVocTab = "voc";
  let activeWarningListingId = "";

  const LOCAL_FEE_PRESETS = {
    "Amazon": { platform_fee_pct: 15.0, fulfillment_fee: 5.40, affiliate_or_ad_pct: 12.0, return_rate_pct: 4.5, note: "含 15% 类目佣金 + FBA 尾程派送费 + 12% PPC 广告 TACoS" },
    "TikTok Shop": { platform_fee_pct: 6.0, fulfillment_fee: 4.80, affiliate_or_ad_pct: 18.0, return_rate_pct: 5.0, note: "含 6% 小店佣金 + FBT 尾程 + 15% 达人佣金 + 3% 投流" },
    "Shopify": { platform_fee_pct: 3.4, fulfillment_fee: 7.50, affiliate_or_ad_pct: 25.0, return_rate_pct: 3.0, note: "含 Stripe/PayPal 费率 + 国际专线运费 + Meta/Google CPA" },
    "Temu": { platform_fee_pct: 0.0, fulfillment_fee: 3.90, affiliate_or_ad_pct: 5.0, return_rate_pct: 4.0, note: "半托管核价模型：本土仓尾程 + 活动促销预留" },
    "Shopee": { platform_fee_pct: 8.0, fulfillment_fee: 2.20, affiliate_or_ad_pct: 10.0, return_rate_pct: 3.5, note: "含佣金 + 免运活动服务费 + 站内搜索广告预留" },
    "Walmart": { platform_fee_pct: 15.0, fulfillment_fee: 5.10, affiliate_or_ad_pct: 10.0, return_rate_pct: 4.0, note: "含 15% 类目佣金 + WFS 仓配费 + 站内广告预留" },
  };

  function storeHealthBadge(st, guarded) {
    if (st === "ip_conflict") return `<span class="ops-badge danger">防关联拦截 / IP 风险</span>`;
    if (st === "urgent_action") return `<span class="ops-badge danger">紧急履约 / 绩效告警</span>`;
    if (st === "risk_warning") return `<span class="ops-badge warn">库存 / 差评预警</span>`;
    return guarded
      ? `<span class="ops-badge ok">已锁固定 IP</span>`
      : `<span class="ops-badge warn">未开启保护</span>`;
  }

  function profitStageBadge(stage) {
    const map = {
      evaluating: ["测算评估中", ""],
      sampling: ["立项打样中", "accent"],
      launched: ["已上架在售", "ok"],
      dropped: ["已淘汰", "warn"],
    };
    const [label, cls] = map[stage] || [stage, ""];
    return `<span class="ops-badge ${cls}">${esc(label)}</span>`;
  }

  function affStageBadge(stage) {
    const map = {
      outreach: ["建联洽谈中", ""],
      shipped: ["样品在途", "warn"],
      delivered: ["已签收催片", "accent"],
      posted: ["已发片挂车", "ok"],
      converting: ["持续爆单", "ok"],
    };
    const [label, cls] = map[stage] || [stage, ""];
    return `<span class="ops-badge ${cls}">${esc(label)}</span>`;
  }

  function recomputeLiveProfitCard() {
    if (!$("pfSalePrice")) return;
    const fx = Math.max(0.01, Number($("pfFxRate").value) || 7.2);
    const sale = Math.max(0, Number($("pfSalePrice").value) || 0);
    const cogsCny = Math.max(0, Number($("pfCogsCny").value) || 0);
    const legCny = Math.max(0, Number($("pfFirstLegCny").value) || 0);
    const fba = Math.max(0, Number($("pfFulfillment").value) || 0);
    const platPct = Math.max(0, Number($("pfPlatFeePct").value) || 0);
    const adPct = Math.max(0, Number($("pfAdPct").value) || 0);
    const retPct = Math.max(0, Number($("pfReturnPct").value) || 0);
    const other = Math.max(0, Number($("pfOtherCost").value) || 0);

    const landedUsd = (cogsCny + legCny) / fx;
    const fixedUsd = landedUsd + fba + other;
    const platUsd = sale * (platPct / 100);
    const adUsd = sale * (adPct / 100);
    const retUsd = sale * (retPct / 100);
    const totalCost = fixedUsd + platUsd + adUsd + retUsd;
    const netUsd = sale - totalCost;
    const netCny = netUsd * fx;
    const margin = sale > 0 ? (netUsd / sale) * 100 : 0;
    const roi = landedUsd > 0 ? (netUsd / landedUsd) * 100 : 0;
    const keepRatio = 1 - (platPct + adPct + retPct) / 100;
    const bePrice = keepRatio > 0.02 ? fixedUsd / keepRatio : 0;
    const preAdRatio = sale > 0 ? (sale - fixedUsd - platUsd - retUsd) / sale : 0;
    const beRoas = preAdRatio > 0.02 ? 1 / preAdRatio : 0;
    const maxCpa = Math.max(0, sale - fixedUsd - platUsd - retUsd);

    $("pfHeroWrap").classList.toggle("loss", netUsd < 0);
    $("pfNetUsd").textContent = `${netUsd < 0 ? "-" : ""}$${Math.abs(netUsd).toFixed(2)}`;
    $("pfNetCny").textContent = `≈ ${netCny < 0 ? "-" : ""}¥${Math.abs(netCny).toFixed(2)} / 单`;
    $("pfMarginPct").textContent = `${margin.toFixed(1)}%`;
    $("pfRoiPct").textContent = `${roi.toFixed(1)}%`;
    $("pfBreakevenPrice").textContent = `$${bePrice.toFixed(2)}`;
    $("pfBreakevenRoas").textContent = beRoas > 0 ? `${beRoas.toFixed(2)}x ($${maxCpa.toFixed(2)})` : "亏损不可投";
    $("pfCostBreakdown").textContent =
      `成本拆解：头程到岸 $${landedUsd.toFixed(2)} + 尾程 $${fba.toFixed(2)} + 平台佣金 $${platUsd.toFixed(2)} + 营销佣金 $${adUsd.toFixed(2)} + 退货损耗 $${retUsd.toFixed(2)}`;

    const badge = $("pfVerdictBadge");
    if (margin >= 20) { badge.className = "ops-badge ok"; badge.textContent = "高毛利推荐立项"; }
    else if (margin >= 10) { badge.className = "ops-badge warn"; badge.textContent = "薄利需控投流"; }
    else { badge.className = "ops-badge danger"; badge.textContent = netUsd < 0 ? "单品亏损预警" : "利润过薄慎入"; }
  }

  let ecomTotpTimer = null;
  let activePreflightPid = "";

  function formatTotpSpaced(code) {
    const s = String(code || "").trim();
    return s.length === 6 ? `${s.slice(0, 3)} ${s.slice(3)}` : s;
  }

  function ensureEcomTotpTicker() {
    if (ecomTotpTimer) return;
    ecomTotpTimer = setInterval(async () => {
      if (state.page !== "ecommerce-hub") return;
      const pills = document.querySelectorAll("#ecomStoresRows [data-ec-copy-totp]");
      if (!pills.length) return;
      for (const el of pills) {
        let rem = Number(el.dataset.remain || 0) - 1;
        if (rem <= 0) {
          const pid = el.dataset.ecCopyTotp;
          const plat = el.dataset.plat || "";
          el.dataset.remain = "30";
          try {
            const fresh = await api(`/profiles/${encodeURIComponent(pid)}/totp?platform=${encodeURIComponent(plat)}`);
            if (fresh?.code) {
              el.dataset.code = fresh.code;
              rem = Number(fresh.remaining_seconds || 30);
              const codeSpan = el.querySelector(".ecom-totp-val");
              if (codeSpan) codeSpan.textContent = formatTotpSpaced(fresh.code);
            }
          } catch { /* ignore transient error */ }
        }
        el.dataset.remain = String(Math.max(0, rem));
        el.classList.toggle("is-expiring", rem <= 5);
        const secSpan = el.querySelector(".ecom-totp-sec");
        if (secSpan) secSpan.textContent = `${Math.max(0, rem)}s`;
      }
    }, 1000);
  }

  function openEcomPreflightReport(report) {
    if (!report) return;
    activePreflightPid = report.profile_id || "";
    const meta = SOCIAL_META[report.platform_slug || "amazon"] || SOCIAL_META.amazon;
    const ico = $("epfBrandIco");
    if (ico) {
      ico.style.background = meta.color;
      ico.innerHTML = brandIcon(meta.icon);
    }
    if ($("ecomPreflightTitle")) $("ecomPreflightTitle").textContent = `${report.store_name || report.platform} · 代理 IP 检测报告`;
    if ($("epfSubMeta")) $("epfSubMeta").textContent = `${report.platform} · ${report.region || "US"} 站 · 检测时间 ${String(report.checked_at || "").slice(11, 19) || "刚刚"}`;

    const vBadge = $("epfVerdictBadge");
    if (vBadge) {
      if (report.verdict === "pass") { vBadge.className = "ops-badge ok"; vBadge.textContent = "五项检测全部正常"; }
      else if (report.verdict === "warn") { vBadge.className = "ops-badge warn"; vBadge.textContent = "检测通过（含风险提示）"; }
      else { vBadge.className = "ops-badge danger"; vBadge.textContent = "未绑代理或 IP 异常 · 禁止打开"; }
    }

    if ($("epfExitIp")) $("epfExitIp").textContent = report.exit_ip || "未连通";
    if ($("epfIspType")) {
      $("epfIspType").textContent = report.isp_org ? `${report.ip_type_label} · ${report.isp_org}` : (report.ip_type_label || "未识别");
      $("epfIspType").title = $("epfIspType").textContent;
    }
    if ($("epfGeoLatency")) {
      const geoPart = [report.country, report.timezone].filter(Boolean).join(" · ") || "—";
      const msPart = report.latency_ms != null ? `${report.latency_ms}ms` : "";
      $("epfGeoLatency").textContent = [geoPart, msPart].filter(Boolean).join(" · ");
    }

    const listEl = $("epfChecksList");
    if (listEl) {
      listEl.innerHTML = (report.checks || []).map((c) => {
        const cls = c.status === "pass" ? "ok" : (c.status === "warn" ? "warn" : "danger");
        const txt = c.status === "pass" ? "通过" : (c.status === "warn" ? "提示" : "阻断");
        return `<div class="pf-check-row">
          <div style="min-width:0">
            <div class="pf-check-title">${esc(c.label)}</div>
            <div class="pf-check-sub">${esc(c.detail)}</div>
          </div>
          <span class="ops-badge ${cls}" style="flex:none">${txt}</span>
        </div>`;
      }).join("");
    }

    const openBtn = $("epfOpenStoreBtn");
    if (openBtn) {
      openBtn.disabled = !report.can_open;
      openBtn.textContent = report.can_open ? "安全打开店铺" : "请先修复阻断项";
    }
    openModal("ecomPreflightMask");
  }

  async function launchStoreWithRoleGuard(profileId) {
    const st = (ecomDash?.stores || []).find((x) => x.profile_id === profileId);
    if (st && st.account_role === "master") {
      const ok = await askConfirm({
        title: "法人主账号防误触确认",
        text: `店铺「<b>${esc(st.store_name)}</b>」已标记为法人主账号。<br>确认当前独享代理环境无误并继续打开窗口吗？`,
        okText: "确认安全打开",
      });
      if (!ok) return;
    }
    await startProfile(profileId);
    window.loadEcommerceHub();
  }

  function shortTzName(tz) {
    const s = String(tz || "").trim();
    if (!s) return "跟随代理";
    return s.includes("/") ? s.split("/").pop().replace(/_/g, " ") : s;
  }

  function renderEcomSecurityStrip(allStores) {
    const strip = $("ecomSecurityStrip");
    if (!strip) return;
    const total = allStores.length;
    const lockedSafe = allStores.filter((x) => x.isolation_state === "locked_safe").length;
    const noProxy = allStores.filter((x) => !x.proxy_id).length;
    const conflicts = allStores.filter((x) => x.isolation_state === "ip_conflict" || x.isolation_state === "ip_drift").length;
    const gated = allStores.filter((x) => x.preflight_gate !== false).length;
    const totpReady = allStores.filter((x) => x.has_totp).length;
    const totalCookies = allStores.reduce((acc, x) => acc + Number(x.cookie_count || 0), 0);

    const ipSub = conflicts > 0
      ? `⛔ ${conflicts} 家店铺撞 IP 或 IP 变动`
      : (noProxy > 0 ? `${noProxy} 家未绑代理（禁止本机直连打开）` : "全部店铺已绑定独立固定 IP");
    strip.innerHTML = `
      <div class="ecom-posture-card">
        <div class="ecom-posture-top">
          <span class="ecom-posture-k"><svg class="i" style="width:13px;height:13px;flex:none" aria-hidden="true"><use href="#i-lock"/></svg><span>固定代理 IP</span></span>
          <button class="ecom-posture-act" type="button" data-ec-goto="ecommerce-preflight">测 IP 绑定 →</button>
        </div>
        <div class="ecom-posture-v">${lockedSafe} / ${total} 家已绑代理 IP</div>
        <div class="ecom-posture-sub" title="${esc(ipSub)}">${esc(ipSub)}</div>
      </div>
      <div class="ecom-posture-card">
        <div class="ecom-posture-top">
          <span class="ecom-posture-k"><svg class="i" style="width:13px;height:13px;flex:none" aria-hidden="true"><use href="#i-shield"/></svg><span>打开前先测 IP</span></span>
          <button class="ecom-posture-act" type="button" data-ec-preview-gate="1">查看效果</button>
        </div>
        <div class="ecom-posture-v">${gated} / ${total} 家开启安全起始页</div>
        <div class="ecom-posture-sub">先看 IP 通不通，再进卖家后台</div>
      </div>
      <div class="ecom-posture-card">
        <div class="ecom-posture-top">
          <span class="ecom-posture-k"><svg class="i" style="width:13px;height:13px;flex:none" aria-hidden="true"><use href="#i-cookie"/></svg><span>2FA 与老店免登录</span></span>
          <button class="ecom-posture-act" type="button" data-ec-goto="ecommerce-migration">导入 Cookie →</button>
        </div>
        <div class="ecom-posture-v">${totpReady} 家 2FA · ${totalCookies} 条 Cookie</div>
        <div class="ecom-posture-sub">自动刷新验证码 · 导入 Cookie 免密</div>
      </div>`;
  }

  function renderEcommercePreflightPage() {
    if (!ecomDash) return;
    const stores = ecomDash.stores || [];
    if ($("epPickExistingProxy")) {
      const curVal = $("epPickExistingProxy").value;
      const opts = [["", "不选（使用下方粘贴的新代理串测试）"], ...(state.proxies || []).map((px) => [
        px.id,
        `${px.name} · ${(px.protocol || "http").toUpperCase()}://${px.host}:${px.port}${px.exit_ip ? " (" + px.exit_ip + ")" : ""}`,
      ])];
      $("epPickExistingProxy").innerHTML = opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("");
      if (curVal && opts.some(([v]) => v === curVal)) $("epPickExistingProxy").value = curVal;
    }
    if ($("epMatrixCount")) $("epMatrixCount").textContent = `共 ${stores.length} 家店铺`;
    const listEl = $("epStoreMatrixList");
    if (!listEl) return;
    if (!stores.length) {
      listEl.innerHTML = `<div class="panel-empty-clean" style="padding:28px 16px"><strong>暂无跨境店铺</strong><span>先在「我的跨境店铺」创建店铺窗口，即可在此测试和查看各店代理状态</span></div>`;
      return;
    }
    listEl.innerHTML = stores.map((st) => {
      const slug = st.platform_slug || "amazon";
      const meta = SOCIAL_META[slug] || SOCIAL_META.amazon;
      const seq = profileSeq(st.profile_id);
      const lpf = st.last_preflight || {};
      const checks = Array.isArray(lpf.checks) && lpf.checks.length ? lpf.checks : [
        { label: "代理连通", status: st.proxy_id ? "pass" : "block" },
        { label: "多店防撞 IP", status: st.isolation_state === "ip_conflict" ? "block" : "pass" },
        { label: "固定 IP 锁", status: st.bound_exit_ip ? "pass" : "warn" },
        { label: "宽带 / 机房", status: lpf.ip_type === "datacenter" ? "warn" : (st.proxy_id ? "pass" : "warn") },
        { label: "时区/WebRTC", status: st.webrtc_policy === "proxy" ? "pass" : "warn" },
      ];
      const pillsHtml = checks.map((c) => {
        const cls = c.status === "pass" ? "ok" : (c.status === "warn" ? "warn" : "danger");
        const sym = c.status === "pass" ? "✓" : (c.status === "warn" ? "!" : "✕");
        return `<span class="ops-badge ${cls}" title="${esc(c.detail || c.label)}">${sym} ${esc(c.label)}</span>`;
      }).join("");
      return `<div class="ecom-matrix-row">
        <div class="ecom-matrix-top">
          <div style="display:flex;align-items:center;gap:8px;min-width:0">
            <span class="vault-brand-ico" style="width:24px;height:24px;border-radius:6px;background:${meta.color}">${brandIcon(meta.icon)}</span>
            <strong style="font-size:13px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${seq ? `#${seq} ` : ""}${esc(st.store_name)}</strong>
            <span class="muted" style="font-size:11.5px;white-space:nowrap">${esc(st.platform)} · ${esc(st.region || "US")}站</span>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex:none">
            <label style="display:inline-flex;align-items:center;gap:5px;font-size:11.5px;color:var(--muted);cursor:pointer" title="打开店铺窗口前先显示本地代理 IP 检测页">
              <span>打开前先测 IP</span>
              <input class="mem-switch" type="checkbox" data-ep-toggle-gate="${esc(st.profile_id)}" ${st.preflight_gate !== false ? "checked" : ""}>
            </label>
            <button class="btn small" type="button" data-ep-single-probe="${esc(st.profile_id)}">测 IP 详情</button>
          </div>
        </div>
        <div class="ecom-matrix-pills">${pillsHtml}</div>
      </div>`;
    }).join("");
  }

  function renderEcommerceMigrationPage() {
    if (!ecomDash) return;
    const stores = ecomDash.stores || [];
    if ($("emTargetStore")) {
      const prev = $("emTargetStore").value;
      $("emTargetStore").innerHTML = stores.length
        ? stores.map((st) => {
            const seq = profileSeq(st.profile_id);
            return `<option value="${esc(st.profile_id)}">${seq ? `#${seq} ` : ""}${esc(st.store_name)}（当前 ${st.cookie_count || 0} 条 Cookie）</option>`;
          }).join("")
        : `<option value="">请先创建跨境店铺窗口</option>`;
      if (prev && stores.some((s) => s.profile_id === prev)) $("emTargetStore").value = prev;
    }

    if ($("emStoreCount")) $("emStoreCount").textContent = `共 ${stores.length} 家店铺`;
    const patrolEl = $("emPatrolStoreList");
    if (!patrolEl) return;
    if (!stores.length) {
      patrolEl.innerHTML = `<div class="panel-empty-clean" style="padding:28px 16px"><strong>暂无跨境店铺</strong><span>创建店铺窗口后，可在此查看各店已存 Cookie 数量与卖家后台书签</span></div>`;
      return;
    }
    patrolEl.innerHTML = stores.map((st) => {
      const slug = st.platform_slug || "amazon";
      const meta = SOCIAL_META[slug] || SOCIAL_META.amazon;
      const seq = profileSeq(st.profile_id);
      const ckCount = Number(st.cookie_count || 0);
      const bms = (st.seller_bookmarks || []).slice(0, 4);
      const bmPills = bms.map((b) => `<span class="ops-badge" title="${esc(b.url)}">${esc(b.title)}</span>`).join("");
      return `<div class="ecom-matrix-row">
        <div class="ecom-matrix-top">
          <div style="display:flex;align-items:center;gap:8px;min-width:0">
            <span class="vault-brand-ico" style="width:24px;height:24px;border-radius:6px;background:${meta.color}">${brandIcon(meta.icon)}</span>
            <div style="min-width:0">
              <div style="font-size:13px;font-weight:600;color:var(--text)">${seq ? `#${seq} ` : ""}${esc(st.store_name)}</div>
              <div class="muted" style="font-size:11px">已存 ${ckCount} 条 Cookie · 内置 ${bms.length} 个卖家后台书签</div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex:none">
            ${ckCount > 0
              ? `<button class="btn small" type="button" data-em-export-one="${esc(st.profile_id)}">导出备份</button>`
              : `<button class="btn small" type="button" data-em-pick-store="${esc(st.profile_id)}">填入导入</button>`}
            <button class="btn small primary" type="button" data-em-open-store="${esc(st.profile_id)}">打开店铺</button>
          </div>
        </div>
        <div class="ecom-matrix-pills">${bmPills}</div>
      </div>`;
    }).join("");
  }

  function openGatePreviewModal(preferPid = "") {
    const stores = ecomDash?.stores || [];
    const sel = $("egpStoreSelect");
    if (sel) {
      sel.innerHTML = stores.length
        ? stores.map((st) => `<option value="${esc(st.profile_id)}">#${profileSeq(st.profile_id)} ${esc(st.store_name)}</option>`).join("")
        : `<option value="">示例：Amazon · US 北美旗舰店</option>`;
      if (preferPid && stores.some((x) => x.profile_id === preferPid)) sel.value = preferPid;
    }
    renderGatePreviewContent();
    openModal("ecomGatePreviewMask");
  }

  function renderGatePreviewContent() {
    const stores = ecomDash?.stores || [];
    const pid = $("egpStoreSelect")?.value || "";
    const st = stores.find((x) => x.profile_id === pid) || {
      store_name: "Amazon · US 店",
      platform: "Amazon",
      platform_slug: "amazon",
      region: "US",
      proxy_id: "",
      proxy_exit_ip: "",
      bound_exit_ip: "",
      browser_timezone: "America/New_York",
      seller_bookmarks: [{ title: "Seller Central 卖家后台" }, { title: "Brand Registry 品牌备案" }, { title: "Amazon Ads 广告中心" }, { title: "17TRACK 国际物流查询" }],
    };
    const meta = SOCIAL_META[st.platform_slug || "amazon"] || SOCIAL_META.amazon;
    const hasPx = Boolean(st.proxy_id);
    const ipShow = st.proxy_exit_ip || st.bound_exit_ip || (hasPx ? "已绑独立代理" : "尚未绑定代理 IP（已禁止直接打开）");
    const box = $("egpMockBody");
    if (!box) return;
    box.innerHTML = `
      <div class="ecom-gate-mock-top">
        <span>Moltskin Browser · 开店前代理 IP 安全起始页</span>
        <span style="opacity:.85">确认 IP 正常再进卖家后台</span>
      </div>
      <div class="ecom-gate-mock-body">
        <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap">
          <div style="display:flex;align-items:center;gap:9px">
            <span class="vault-brand-ico" style="width:30px;height:30px;background:${meta.color}">${brandIcon(meta.icon)}</span>
            <div>
              <div style="font-size:13.5px;font-weight:640;color:#0f172a">${esc(st.store_name)} · 打开前代理 IP 检测</div>
              <div style="font-size:11.5px;color:#64748b">${esc(st.platform)} · ${esc(st.region || "US")} 站 · 检测通过前不会连接卖家后台，防止代理掉线暴露本机 IP</div>
            </div>
          </div>
          <span class="ops-badge ${hasPx ? "ok" : "danger"}">${hasPx ? "✓ 代理 IP 检测正常" : "⛔ 未绑代理 IP · 已禁止跳转"}</span>
        </div>
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px">
          <div class="pf-check-row" style="padding:8px 10px"><div><div class="pf-check-title">固定代理 IP 核对</div><div class="pf-check-sub">${esc(ipShow)}</div></div><span class="ops-badge ${hasPx ? "ok" : "danger"}">${hasPx ? "一致" : "未绑"}</span></div>
          <div class="pf-check-row" style="padding:8px 10px"><div><div class="pf-check-title">代理国家与站点对齐</div><div class="pf-check-sub">目标站点 ${esc(st.region || "US")} 站</div></div><span class="ops-badge ${hasPx ? "ok" : "warn"}">${hasPx ? "一致" : "待检"}</span></div>
          <div class="pf-check-row" style="padding:8px 10px"><div><div class="pf-check-title">宽带 / 机房 IP 识别</div><div class="pf-check-sub">自动提示 AWS / Vultr 等机房 IP</div></div><span class="ops-badge ok">实时识别</span></div>
          <div class="pf-check-row" style="padding:8px 10px"><div><div class="pf-check-title">时区 · 语言 · WebRTC</div><div class="pf-check-sub">WebRTC 锁代理 · ${esc(st.browser_timezone || "America/New_York")}</div></div><span class="ops-badge ok">已保护</span></div>
        </div>
        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding-top:4px;border-top:1px solid #e2e8f0">
          <div style="display:flex;gap:5px;flex-wrap:wrap">${(st.seller_bookmarks || []).slice(0, 3).map((b) => `<span class="ops-badge">${esc(b.title)}</span>`).join("")}</div>
          <span class="ops-badge ${hasPx ? "ok" : "danger"}" style="height:26px;padding:0 10px">${hasPx ? `检测正常 · 进入 ${esc(st.platform)} 卖家后台 ↗` : "⛔ 代理异常已拦截，保护店铺安全"}</span>
        </div>
      </div>`;
  }

  let editingEcomCredPid = "";
  let editingEcomCredPlat = "";
  function openEcomCredQuickModal(pid, platSlug = "amazon") {
    const st = (ecomDash?.stores || []).find((x) => x.profile_id === pid);
    if (!st) return;
    editingEcomCredPid = pid;
    editingEcomCredPlat = platSlug || st.platform_slug || "amazon";
    const meta = SOCIAL_META[editingEcomCredPlat] || SOCIAL_META.amazon;
    if ($("ecCredBrandIco")) {
      $("ecCredBrandIco").style.background = meta.color;
      $("ecCredBrandIco").innerHTML = brandIcon(meta.icon);
    }
    if ($("ecomCredTitle")) $("ecomCredTitle").textContent = `${st.store_name} · 卖家账密与 2FA`;
    if ($("ecCredRole")) $("ecCredRole").value = st.account_role === "master" ? "master" : "sub";
    if ($("ecCredUser")) $("ecCredUser").value = st.cred_username || "";
    if ($("ecCredPass")) {
      $("ecCredPass").value = "";
      $("ecCredPass").placeholder = st.has_password ? "已加密保存卖家密码（留空保持不变）" : "输入卖家后台登录密码";
    }
    if ($("ecCredTotp")) {
      $("ecCredTotp").value = "";
      $("ecCredTotp").placeholder = st.has_totp ? "已绑定 2FA 密钥（留空保持不变，可右侧解绑）" : "粘贴 Base32 密钥或 otpauth:// 链接";
    }
    if ($("ecCredClearTotpBtn")) $("ecCredClearTotpBtn").hidden = !st.has_totp;
    const prevBox = $("ecCredTotpPreviewBox");
    if (prevBox) {
      if (st.has_totp && st.totp_code) {
        prevBox.hidden = false;
        $("ecCredTotpLiveCode").textContent = `${formatTotpSpaced(st.totp_code)} · ${st.totp_remaining || 30}s`;
      } else {
        prevBox.hidden = true;
      }
    }
    openModal("ecomCredMask");
  }

  function renderEcommerceHub() {
    if (!ecomDash) return;
    ensureEcomTotpTicker();
    const s = ecomDash.summary || {};
    const allStores = ecomDash.stores || [];

    // Sidebar badge
    setNavBadge("navEcomCount", s.total_stores || allStores.length || 0);

    // 1. Quick-Create Brand Strip
    const catalog = ecomDash.catalog || [
      { key: "amazon", label: "Amazon", platform: "Amazon", count: 0 },
      { key: "tiktok_shop", label: "TikTok Shop", platform: "TikTok Shop", count: 0 },
      { key: "shopify", label: "Shopify", platform: "Shopify", count: 0 },
      { key: "temu", label: "Temu", platform: "Temu", count: 0 },
      { key: "shopee", label: "Shopee", platform: "Shopee", count: 0 },
      { key: "walmart", label: "Walmart", platform: "Walmart", count: 0 },
      { key: "ebay", label: "eBay", platform: "eBay", count: 0 },
      { key: "etsy", label: "Etsy", platform: "Etsy", count: 0 },
    ];
    const catGrid = $("ecomCatalogGrid");
    if (catGrid) {
      catGrid.innerHTML = catalog.map((c) => {
        const meta = SOCIAL_META[c.key] || { color: "#0f172a", icon: "web", label: c.label };
        return `<button class="aiw-plat-btn" type="button" data-ec-quick-create="${esc(c.platform || c.label)}" title="一键新建 ${esc(c.label)} 店铺窗口（默认打开前先测 IP 并内置卖家书签栏）">
          <span class="aiw-plat-ico" style="background:${meta.color}">${brandIcon(meta.icon)}</span>
          <span>${esc(c.label)}</span>
          ${c.count > 0 ? `<span class="aiw-plat-cnt">${c.count}</span>` : ""}
          <svg class="i aiw-plat-plus" aria-hidden="true"><use href="#i-plus"/></svg>
        </button>`;
      }).join("");
    }

    // 1.5 Live Anti-Association Security Posture Strip
    renderEcomSecurityStrip(allStores);
    renderEcommercePreflightPage();
    renderEcommerceMigrationPage();

    // 2. Store Isolation Table
    const hFilter = $("ecomHealthFilter")?.value || "all";
    let stores = allStores;
    if (hFilter === "locked_safe") {
      stores = stores.filter((x) => x.isolation_state === "locked_safe");
    } else if (hFilter === "no_proxy") {
      stores = stores.filter((x) => x.isolation_state === "no_proxy");
    } else if (hFilter === "ip_conflict") {
      stores = stores.filter((x) => x.isolation_state === "ip_conflict" || x.isolation_state === "ip_drift");
    }
    if ($("ecomStoresCount")) $("ecomStoresCount").textContent = `共 ${stores.length} 家店铺`;
    if ($("ecomExportCsvBtn")) $("ecomExportCsvBtn").hidden = allStores.length === 0;

    if ($("ecomStoresRows")) {
      if (!stores.length) {
        $("ecomStoresRows").innerHTML = `<tr><td colspan="4">
          <div class="panel-empty-clean" style="padding:36px 20px">
            <span class="empty-badge"><svg class="i"><use href="#i-shield"/></svg></span>
            <strong>当前暂无纳管的跨境店铺</strong>
            <span>点击上方平台按钮一键创建防关联卖家后台窗口，或点击右上角「新建 / 绑定店铺」</span>
          </div>
        </td></tr>`;
      } else {
        $("ecomStoresRows").innerHTML = stores.map((st) => {
          const slug = st.platform_slug || "amazon";
          const meta = SOCIAL_META[slug] || { color: "#232F3E", icon: "web", label: st.platform };
          const seq = profileSeq(st.profile_id);
          const isRunning = st.profile_status === "running";
          const isBusy = state.busy.has(st.profile_id);
          const runBadge = isRunning
            ? '<span class="ops-badge ok">运行中</span>'
            : (st.hibernated ? '<span class="ops-badge">已休眠</span>' : "");
          const roleBadge = st.account_role === "master"
            ? '<span class="ops-badge warn" title="法人主账号：打开前将二次确认防误触">主号</span>'
            : "";
          const tzShort = shortTzName(st.browser_timezone);
          const gateTxt = st.preflight_gate !== false ? " · 打开先测IP" : "";
          const ckTxt = st.cookie_count > 0 ? ` · ${st.cookie_count} Cookie` : "";
          const nameHasPlat = String(st.store_name || "").toLowerCase().includes(String(st.platform || "").toLowerCase());
          const subLine = `${nameHasPlat ? "" : st.platform + " · "}${st.region || "US"}站 · ${tzShort}${gateTxt}${ckTxt}`;

          // Column 2: Seller Credentials & Live 6-Digit 2FA Ticker + Autofill
          const hasCred = Boolean(st.cred_username || st.has_password || st.has_totp);
          let credHtml = "";
          if (st.has_totp && st.totp_code) {
            const rem = Number(st.totp_remaining || 30);
            credHtml = `<div class="aiw-proxy-row">
              <button type="button" class="ecom-totp-pill${rem <= 5 ? " is-expiring" : ""}" data-ec-copy-totp="${esc(st.profile_id)}" data-plat="${esc(slug)}" data-code="${esc(st.totp_code)}" data-remain="${rem}" title="点击复制实时 6 位 2FA 验证码${st.cred_username ? "（账号：" + esc(st.cred_username) + "）" : ""}">
                <span class="ecom-totp-val">${esc(formatTotpSpaced(st.totp_code))}</span>
                <span class="ecom-totp-sec">${rem}s</span>
              </button>
              ${isRunning ? `<button type="button" class="ops-badge accent ai-quota-btn" data-ec-autofill="${esc(st.profile_id)}" data-plat="${esc(slug)}" title="向运行中的卖家登录页自动填入账号、密码与实时 2FA">填入</button>` : ""}
              <button type="button" class="icon-btn" style="width:24px;height:24px" data-ec-cred="${esc(st.profile_id)}" data-plat="${esc(slug)}" title="编辑卖家账号与 2FA 密钥" aria-label="编辑卖家账号与 2FA">${icon("edit")}</button>
            </div>`;
          } else if (hasCred) {
            credHtml = `<div class="aiw-proxy-row">
              <button type="button" class="aiw-proxy-pill" data-ec-cred="${esc(st.profile_id)}" data-plat="${esc(slug)}" title="点击补充 2FA 密钥或修改卖家密码">
                <span>${esc(st.cred_username || "已存卖家密码")}</span>
                <svg class="i" aria-hidden="true"><use href="#i-edit"/></svg>
              </button>
              ${isRunning ? `<button type="button" class="ops-badge accent ai-quota-btn" data-ec-autofill="${esc(st.profile_id)}" data-plat="${esc(slug)}" title="向运行中的卖家登录页自动填入账号密码">填入</button>` : ""}
            </div>`;
          } else {
            credHtml = `<button type="button" class="aiw-bind-proxy" data-ec-cred="${esc(st.profile_id)}" data-plat="${esc(slug)}" title="保存卖家后台账号密码与 2FA 密钥（支持行内自动刷新 6 位验证码与一键填入）">
              <svg class="i" style="width:12px;height:12px" aria-hidden="true"><use href="#i-plus"/></svg><span>配置账号 / 2FA</span>
            </button>`;
          }

          // Column 3: Dedicated Proxy, ISP Type & Anti-Association Protection
          const note = (st.guard_notes && st.guard_notes[0]) || "";
          const guardOn = Boolean(st.store_guard_enabled);
          const lpf = st.last_preflight || {};
          const probeBtn = `<button type="button" class="ops-badge ai-quota-btn" data-ec-preflight="${esc(st.profile_id)}" title="测试当前店铺代理 IP 通不通、是不是机房 IP、有没有与其他店铺撞 IP"><svg class="i" style="width:10.5px;height:10.5px" aria-hidden="true"><use href="#i-bolt"/></svg><span>测 IP</span></button>`;
          let proxyCellHtml = "";
          if (!st.proxy_id) {
            const gateChip = guardOn
              ? `<button type="button" class="ops-badge warn ai-quota-btn" data-ec-guard="${esc(st.profile_id)}" data-enabled="1" title="防关联保护已开启：未绑定代理 IP 时禁止用本机网络直接打开，点击可关闭">未绑代理禁开</button>`
              : `<button type="button" class="ops-badge ai-quota-btn" data-ec-guard="${esc(st.profile_id)}" data-enabled="0" title="点击开启未绑代理禁开保护">开启保护</button>`;
            proxyCellHtml = `<div class="aiw-proxy-row">
              <button type="button" class="aiw-bind-proxy" data-ec-proxy="${esc(st.profile_id)}" data-seq="${seq}" ${isRunning ? "disabled" : ""} title="为该店铺绑定独立的静态住宅或本土宽带代理 IP">
                <svg class="i" style="width:12px;height:12px" aria-hidden="true"><use href="#i-plus"/></svg><span>绑定代理 IP</span>
              </button>
              ${gateChip}${probeBtn}
            </div>`;
          } else {
            const fl = flagOf(st.proxy_country);
            const cn = countryNameZh(st.proxy_country);
            const ipPart = st.proxy_exit_ip || (st.proxy_host ? `${st.proxy_host}:${st.proxy_port}` : st.proxy_name);
            const msPart = st.proxy_latency_ms != null ? `${st.proxy_latency_ms}ms` : "";
            const proxyLabel = [fl, cn, ipPart, msPart].filter(Boolean).join(" · ") || st.proxy_name || "独立代理";
            let gatePill = "";
            if (st.isolation_state === "ip_conflict") {
              gatePill = `<span class="ops-badge danger" title="${esc(note || "检测到与同平台其他店铺共用同一个代理 IP，已禁止打开")}">撞 IP 已拦截</span>`;
            } else if (st.isolation_state === "ip_drift") {
              gatePill = `<button type="button" class="ops-badge danger ai-quota-btn" data-ec-guard="${esc(st.profile_id)}" data-enabled="1" title="${esc(note || "当前出口 IP 与锁定的固定 IP 不一致，点击解除重新校准")}">IP 变动已拦</button>`;
            } else if (guardOn) {
              gatePill = `<button type="button" class="ops-badge ok ai-quota-btn" data-ec-guard="${esc(st.profile_id)}" data-enabled="1" title="已锁定固定出口 IP ${esc(st.bound_exit_ip || st.proxy_exit_ip || "")}，点击解除"><svg class="i" style="width:10.5px;height:10.5px" aria-hidden="true"><use href="#i-lock"/></svg><span>已锁固定 IP</span></button>`;
            } else {
              gatePill = `<button type="button" class="ops-badge ai-quota-btn" data-ec-guard="${esc(st.profile_id)}" data-enabled="0" title="点击开启防关联保护并锁定当前固定 IP"><svg class="i" style="width:10.5px;height:10.5px" aria-hidden="true"><use href="#i-lock"/></svg><span>锁固定 IP</span></button>`;
            }
            const dcWarn = lpf.ip_type === "datacenter"
              ? `<span class="ops-badge warn" title="上次检测识别为云服务器机房 IP (${esc(lpf.isp_org || "")})，高风控平台建议使用静态住宅宽带">机房IP</span>`
              : "";
            proxyCellHtml = `<div class="aiw-proxy-row">
              <button type="button" class="aiw-proxy-pill" data-ec-proxy="${esc(st.profile_id)}" data-seq="${seq}" ${isRunning ? "disabled" : ""} title="点击更换代理：${esc(proxyLabel)}"><span>${esc(proxyLabel)}</span><svg class="i" aria-hidden="true"><use href="#i-edit"/></svg></button>
              ${gatePill}${dcWarn}${probeBtn}
            </div>`;
          }

          return `<tr>
            <td>
              <div class="vault-site-cell">
                <span class="vault-brand-ico" style="background:${meta.color}">${brandIcon(meta.icon)}</span>
                <div class="vault-site-meta">
                  <div style="display:flex;align-items:center;gap:5px;min-width:0">
                    ${seq ? `<span class="home-seq">#${seq}</span>` : ""}
                    <span class="vault-site-title" title="${esc(st.store_name)}">${esc(st.store_name)}</span>
                    ${roleBadge}${runBadge}
                  </div>
                  <div class="vault-site-sub" title="${esc(subLine)}">${esc(subLine)}</div>
                </div>
              </div>
            </td>
            <td>${credHtml}</td>
            <td>${proxyCellHtml}</td>
            <td style="text-align:right"><div class="action-cell" style="justify-content:flex-end;gap:4px">
              ${isRunning
                ? `<button class="btn small" type="button" data-ec-stop="${esc(st.profile_id)}" ${isBusy ? "disabled" : ""}>关闭</button>`
                : `<button class="btn small primary" type="button" data-ec-open="${esc(st.profile_id)}" ${isBusy ? "disabled" : ""}>打开</button>`}
              <button class="icon-btn" type="button" data-ec-edit="${esc(st.profile_id)}" title="编辑店铺站点、主子账号与打开前测 IP 开关" aria-label="编辑店铺配置">${icon("sliders")}</button>
              <button class="icon-btn danger" type="button" data-ec-del="${esc(st.id)}" title="从店铺列表移出（保留原浏览器窗口）" aria-label="移出店铺">${icon("trash")}</button>
            </div></td>
          </tr>`;
        }).join("");
      }
    }
  }

  window.loadEcommerceHub = async function loadEcommerceHub() {
    try {
      if (!state.profiles?.length && typeof refresh === "function") {
        await refresh({ silent: true }).catch(() => {});
      }
      const plat = $("ecomPlatFilter")?.value || "all";
      ecomDash = await api(`/ecommerce-ops/dashboard?platform=${encodeURIComponent(plat)}`);
      renderEcommerceHub();
    } catch (err) {
      toast(err.message, true);
    }
  };

  // Store Hub Listeners
  $("ecomPlatFilter")?.addEventListener("change", () => window.loadEcommerceHub());
  $("ecomHealthFilter")?.addEventListener("change", renderEcommerceHub);
  $("ecomRefreshBtn")?.addEventListener("click", () => window.loadEcommerceHub());
  $("ecomPreflightAllBtn")?.addEventListener("click", async () => {
    const btn = $("ecomPreflightAllBtn");
    if (btn) btn.disabled = true;
    try {
      toast("正在逐个测试所有店铺的代理 IP 与防关联状态…");
      const res = await api("/ecommerce-ops/stores/preflight-all", { method: "POST", body: "{}" });
      await refresh({ silent: true });
      await window.loadEcommerceHub();
      toast(`已检测 ${res.checked_count} 家店铺 IP：${res.pass_count} 正常 · ${res.warn_count} 提示 · ${res.block_count} 未绑/异常`, res.block_count > 0);
    } catch (err) {
      toast(err.message, true);
    } finally {
      if (btn) btn.disabled = false;
    }
  });
  $("epfRecheckBtn")?.addEventListener("click", async () => {
    if (!activePreflightPid) return;
    const btn = $("epfRecheckBtn");
    btn.disabled = true;
    try {
      const rep = await api(`/ecommerce-ops/stores/${encodeURIComponent(activePreflightPid)}/preflight`, { method: "POST", body: "{}" });
      openEcomPreflightReport(rep);
      await refresh({ silent: true });
      await window.loadEcommerceHub();
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });
  $("epfOpenStoreBtn")?.addEventListener("click", async () => {
    if (!activePreflightPid) return;
    closeModal("ecomPreflightMask");
    await launchStoreWithRoleGuard(activePreflightPid);
  });
  $("ecomExportCsvBtn")?.addEventListener("click", () => {
    downloadAuthedFile("/api/v1/ecommerce-ops/stores/export.csv", `moltskin-ecommerce-stores-${new Date().toISOString().slice(0, 10)}.csv`, "已导出防关联店铺台账 CSV");
  });

  const ECOM_SELLER_URLS = {
    "Amazon": "https://sellercentral.amazon.com/",
    "TikTok Shop": "https://seller-us.tiktok.com/",
    "Shopify": "https://admin.shopify.com/",
    "Temu": "https://seller.temu.com/",
    "Shopee": "https://seller.shopee.com/",
    "Walmart": "https://seller.walmart.com/",
    "eBay": "https://www.ebay.com/sh/ovw",
    "Etsy": "https://www.etsy.com/your/shops/me/dashboard",
  };

  function openEcomStoreEditor(prefillPid = "", presetPlat = "Amazon") {
    $("esProfile").innerHTML = profileOptionsHtml("新建独立防关联店铺窗口（推荐）");
    $("esProfile").value = prefillPid || "";
    const curPid = $("esProfile").value;
    const existing = curPid ? (ecomDash?.stores || []).find((x) => x.profile_id === curPid) : null;
    const prof = curPid ? (state.profiles || []).find((x) => x.id === curPid) : null;
    const plat = existing?.platform || presetPlat || "Amazon";
    $("esPlatform").value = plat;
    $("esName").value = existing?.store_name || (prof ? prof.name : "");
    const reg = existing?.region || prof?.proxy?.country || "US";
    $("esRegion").value = Array.from($("esRegion").options).some((o) => o.value === reg) ? reg : "US";
    if ($("esAccountRole")) $("esAccountRole").value = existing?.account_role === "master" ? "master" : "sub";
    $("esSellerUrl").value = existing?.seller_url || "";
    $("esSellerUrl").placeholder = ECOM_SELLER_URLS[plat] || "https://sellercentral.amazon.com/";
    if ($("esProxy")) {
      const opts = [["", "暂不绑定（可在列表行内一键绑定独享代理）"], ...(state.proxies || []).map((px) => [
        px.id,
        `${px.name} · ${(px.protocol || "http").toUpperCase()}://${px.host}:${px.port}${px.exit_ip ? " (" + px.exit_ip + ")" : ""}`,
      ])];
      $("esProxy").innerHTML = opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("");
      $("esProxy").value = existing?.proxy_id || prof?.proxy_id || "";
    }
    if ($("esGuardEnabled")) $("esGuardEnabled").checked = existing ? Boolean(existing.store_guard_enabled) : true;
    if ($("esPreflightGate")) $("esPreflightGate").checked = existing ? Boolean(existing.preflight_gate !== false) : true;
    if ($("ecomStoreModalTitle")) $("ecomStoreModalTitle").textContent = existing ? "编辑跨境店铺配置" : "新建 / 绑定跨境店铺";
    if ($("esSaveBtn")) $("esSaveBtn").textContent = existing ? "保存店铺配置" : (curPid ? "绑定并开启防关联保护" : "创建店铺窗口");
    openModal("ecomStoreMask");
  }

  $("ecomUpsertStoreBtn")?.addEventListener("click", () => openEcomStoreEditor(""));
  $("esPlatform")?.addEventListener("change", () => {
    $("esSellerUrl").placeholder = ECOM_SELLER_URLS[$("esPlatform").value] || "https://sellercentral.amazon.com/";
  });
  $("esProfile")?.addEventListener("change", () => {
    const curPid = $("esProfile").value;
    const p = (state.profiles || []).find((x) => x.id === curPid);
    if (p && !$("esName").value) $("esName").value = p.name;
    if (p?.proxy_id && $("esProxy")) $("esProxy").value = p.proxy_id;
    if ($("esSaveBtn")) $("esSaveBtn").textContent = curPid ? "绑定并开启防关联保护" : "创建店铺窗口";
  });

  $("ecomStoreForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const saveBtn = $("esSaveBtn");
    if (saveBtn) saveBtn.disabled = true;
    try {
      const created = await api("/ecommerce-ops/stores", {
        method: "POST",
        body: JSON.stringify({
          profile_id: $("esProfile").value,
          platform: $("esPlatform").value,
          store_name: $("esName").value.trim(),
          region: $("esRegion").value || "US",
          account_role: $("esAccountRole")?.value || "sub",
          proxy_id: $("esProxy")?.value || "",
          seller_url: $("esSellerUrl").value.trim(),
          store_guard_enabled: Boolean($("esGuardEnabled")?.checked),
          preflight_gate: Boolean($("esPreflightGate")?.checked),
        }),
      });
      closeModal("ecomStoreMask");
      await refresh({ silent: true });
      await window.loadEcommerceHub();
      toast(`已就绪防关联跨境店铺：${created.store_name || $("esPlatform").value}`);
    } catch (err) {
      toast(err.message, true);
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  });

  $("page-ecommerce-hub")?.addEventListener("click", async (e) => {
    const quickBtn = e.target.closest("[data-ec-quick-create]");
    if (quickBtn) {
      const plat = quickBtn.dataset.ecQuickCreate;
      quickBtn.disabled = true;
      try {
        const created = await api("/ecommerce-ops/stores", {
          method: "POST",
          body: JSON.stringify({ platform: plat, region: "US", store_guard_enabled: true, preflight_gate: true }),
        });
        await refresh({ silent: true });
        await window.loadEcommerceHub();
        toast(`已创建防关联店铺窗口：${created.store_name || plat}`);
      } catch (err) {
        toast(err.message, true);
      } finally {
        quickBtn.disabled = false;
      }
      return;
    }

    const copyTotpBtn = e.target.closest("[data-ec-copy-totp]");
    if (copyTotpBtn) {
      const code = copyTotpBtn.dataset.code || "";
      if (code) {
        await navigator.clipboard.writeText(code).catch(() => {});
        toast(`已复制 6 位 2FA 验证码：${code}`);
      }
      return;
    }

    const autofillBtn = e.target.closest("[data-ec-autofill]");
    if (autofillBtn) {
      autofillBtn.disabled = true;
      try {
        const res = await api(`/profiles/${encodeURIComponent(autofillBtn.dataset.ecAutofill)}/autofill`, {
          method: "POST",
          body: JSON.stringify({ platform: autofillBtn.dataset.plat || "", submit: false }),
        });
        toast(`已自动填入卖家登录框（${(res.filled_fields || []).join(" / ") || "账密/2FA"}）`);
      } catch (err) {
        toast(err.message, true);
      } finally {
        autofillBtn.disabled = false;
      }
      return;
    }

    const pfBtn = e.target.closest("[data-ec-preflight]");
    if (pfBtn) {
      pfBtn.disabled = true;
      try {
        const rep = await api(`/ecommerce-ops/stores/${encodeURIComponent(pfBtn.dataset.ecPreflight)}/preflight`, {
          method: "POST",
          body: "{}",
        });
        openEcomPreflightReport(rep);
        await refresh({ silent: true });
        await window.loadEcommerceHub();
      } catch (err) {
        toast(err.message, true);
      } finally {
        pfBtn.disabled = false;
      }
      return;
    }

    const gotoBtn = e.target.closest("[data-ec-goto]");
    if (gotoBtn) {
      go(gotoBtn.dataset.ecGoto);
      return;
    }

    const prevGateBtn = e.target.closest("[data-ec-preview-gate]");
    if (prevGateBtn) {
      openGatePreviewModal();
      return;
    }

    const credBtn = e.target.closest("[data-ec-cred]");
    if (credBtn) {
      openEcomCredQuickModal(credBtn.dataset.ecCred, credBtn.dataset.plat || "");
      setTimeout(() => ($("ecCredUser")?.value ? $("ecCredTotp") : $("ecCredUser"))?.focus(), 60);
      return;
    }

    const proxyBtn = e.target.closest("[data-ec-proxy]");
    if (proxyBtn) {
      openQuickProxyModal(proxyBtn.dataset.ecProxy, proxyBtn.dataset.seq || "");
      return;
    }

    const guardBtn = e.target.closest("[data-ec-guard]");
    if (guardBtn) {
      const nextOn = guardBtn.dataset.enabled !== "1";
      try {
        const res = await api(`/ecommerce-ops/profiles/${guardBtn.dataset.ecGuard}/store-guard`, {
          method: "POST",
          body: JSON.stringify({ store_guard_enabled: nextOn, lock_current_ip: true }),
        });
        toast(nextOn
          ? `已开启防关联保护${res.bound_exit_ip ? `（已锁定固定 IP ${res.bound_exit_ip}）` : ""}`
          : "已关闭防关联保护");
        await refresh({ silent: true });
        await window.loadEcommerceHub();
      } catch (err) { toast(err.message, true); }
      return;
    }

    const openBtn = e.target.closest("[data-ec-open]");
    if (openBtn) {
      await launchStoreWithRoleGuard(openBtn.dataset.ecOpen);
      return;
    }

    const stopBtn = e.target.closest("[data-ec-stop]");
    if (stopBtn) {
      await stopProfile(stopBtn.dataset.ecStop);
      window.loadEcommerceHub();
      return;
    }

    const editBtn = e.target.closest("[data-ec-edit]");
    if (editBtn) {
      openEcomStoreEditor(editBtn.dataset.ecEdit);
      return;
    }

    const delBtn = e.target.closest("[data-ec-del]");
    if (delBtn) {
      try {
        await api(`/ecommerce-ops/stores/${delBtn.dataset.ecDel}`, { method: "DELETE" });
        await refresh({ silent: true });
        await window.loadEcommerceHub();
        toast("已从防关联店铺台账移出（原指纹窗口已保留）");
      } catch (err) { toast(err.message, true); }
    }
  });

  // Seller Credentials & Live 2FA Quick Modal Handlers
  $("ecCredTotp")?.addEventListener("input", async () => {
    const raw = $("ecCredTotp").value.trim();
    const box = $("ecCredTotpPreviewBox");
    if (!raw || !box) { if (box) box.hidden = true; return; }
    try {
      const gen = await api("/totp/generate", { method: "POST", body: JSON.stringify({ secret: raw }) });
      box.hidden = false;
      $("ecCredTotpLiveCode").textContent = `${formatTotpSpaced(gen.code)} · ${gen.remaining_seconds}s`;
    } catch {
      box.hidden = true;
    }
  });
  $("ecCredClearTotpBtn")?.addEventListener("click", async () => {
    if (!editingEcomCredPid) return;
    try {
      await api(`/profiles/${encodeURIComponent(editingEcomCredPid)}`, { method: "PATCH", body: JSON.stringify({ totp_secret: "" }) });
      $("ecCredTotp").value = "";
      $("ecCredTotp").placeholder = "粘贴 Base32 密钥或 otpauth:// 链接";
      $("ecCredClearTotpBtn").hidden = true;
      if ($("ecCredTotpPreviewBox")) $("ecCredTotpPreviewBox").hidden = true;
      await refresh({ silent: true });
      await window.loadEcommerceHub();
      toast("已解绑该店铺的 2FA 密钥");
    } catch (err) { toast(err.message, true); }
  });
  $("ecomCredForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (!editingEcomCredPid) return;
    const saveBtn = $("ecCredSaveBtn");
    if (saveBtn) saveBtn.disabled = true;
    try {
      const patchBody = { account_username: $("ecCredUser").value.trim() };
      const pw = $("ecCredPass").value;
      if (pw) patchBody.account_password = pw;
      const totp = $("ecCredTotp").value.trim();
      if (totp) patchBody.totp_secret = totp;
      await api(`/profiles/${encodeURIComponent(editingEcomCredPid)}`, {
        method: "PATCH",
        body: JSON.stringify(patchBody),
      });
      await api("/ecommerce-ops/stores", {
        method: "POST",
        body: JSON.stringify({
          profile_id: editingEcomCredPid,
          account_role: $("ecCredRole")?.value || "sub",
        }),
      });
      closeModal("ecomCredMask");
      await refresh({ silent: true });
      await window.loadEcommerceHub();
      toast("已保存卖家账密与 2FA 配置");
    } catch (err) {
      toast(err.message, true);
    } finally {
      if (saveBtn) saveBtn.disabled = false;
    }
  });

  // Security Gate Preview Modal Handlers
  $("egpStoreSelect")?.addEventListener("change", renderGatePreviewContent);
  $("egpGoBindProxyBtn")?.addEventListener("click", () => {
    closeModal("ecomGatePreviewMask");
    go("ecommerce-preflight");
  });

  // Page 2: Proxy Purity Probe & Pre-Flight Gate Matrix Handlers
  $("epPreviewGateTopBtn")?.addEventListener("click", () => openGatePreviewModal());
  $("epRunAllMatrixBtn")?.addEventListener("click", async () => {
    const btn = $("epRunAllMatrixBtn");
    if (btn) btn.disabled = true;
    try {
      toast("正在逐个测试所有店铺的代理 IP 与防关联状态…");
      const res = await api("/ecommerce-ops/stores/preflight-all", { method: "POST", body: "{}" });
      await refresh({ silent: true });
      await window.loadEcommerceHub();
      toast(`全部店铺 IP 检测完成：${res.pass_count} 正常 · ${res.warn_count} 提示 · ${res.block_count} 未绑/异常`, res.block_count > 0);
    } catch (err) { toast(err.message, true); }
    finally { if (btn) btn.disabled = false; }
  });

  let lastProbedProxyPayload = null;
  $("epRunProbeBtn")?.addEventListener("click", async () => {
    const btn = $("epRunProbeBtn");
    const proxyId = $("epPickExistingProxy")?.value || "";
    const text = $("epProbeInput")?.value.trim() || "";
    if (!proxyId && !text) return toast("请先选择代理池节点，或在输入框粘贴代理串", true);
    btn.disabled = true;
    try {
      const reqPayload = text ? { text } : { proxy_id: proxyId };
      const res = await api("/ecommerce-ops/proxy-probe", { method: "POST", body: JSON.stringify(reqPayload) });
      lastProbedProxyPayload = reqPayload;
      const pr = res.probe || {};
      const ok = pr.status === "ok" || pr.status === "slow";
      const stores = ecomDash?.stores || [];
      const storeOpts = stores.map((st) => `<option value="${esc(st.profile_id)}">#${profileSeq(st.profile_id)} ${esc(st.store_name)} (${esc(st.platform)})</option>`).join("");
      const ispCls = pr.ip_type === "datacenter" ? "warn" : (ok ? "ok" : "danger");
      const colBadge = res.has_collision
        ? `<span class="ops-badge danger">⛔ 与现有店铺撞 IP：${esc(res.colliding_stores.map((c) => c.store_name).join("、"))}</span>`
        : `<span class="ops-badge ok">✓ 未与现有店铺撞 IP</span>`;
      const wrap = $("epProbeResultWrap");
      if (wrap) {
        wrap.hidden = false;
        wrap.innerHTML = `<div class="ecom-probe-box">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">
            <strong style="font-size:13.5px;font-variant-numeric:tabular-nums">${ok ? `实测出口：${esc(pr.exit_ip)}` : `探测失败：${esc(pr.error || "连接超时")}`}</strong>
            <div style="display:flex;gap:5px;flex-wrap:wrap">
              ${ok ? `<span class="ops-badge ${ispCls}">${esc(pr.ip_type_label || "网络正常")}${pr.isp_org ? " · " + esc(pr.isp_org.slice(0, 26)) : ""}</span>` : `<span class="ops-badge danger">连接不可用</span>`}
              ${ok ? colBadge : ""}
            </div>
          </div>
          ${ok ? `<div class="muted" style="font-size:12px">地区：${esc([pr.country, pr.region, pr.city].filter(Boolean).join(" · ") || "未知")} · 时区：${esc(pr.timezone || "自动")} · 延迟：${pr.latency_ms ?? "—"} ms</div>` : ""}
          ${stores.length && ok ? `<div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding-top:6px;border-top:1px solid var(--border)">
            <select class="select" id="epBindTargetStore" style="flex:1;min-width:170px;height:31px;font-size:12px">${storeOpts}</select>
            <button class="btn small primary" type="button" id="epBindNowBtn" ${res.has_collision ? "disabled" : ""}>一键入库并绑定锁死 IP</button>
          </div>` : ""}
        </div>`;
      }
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  $("page-ecommerce-preflight")?.addEventListener("click", async (e) => {
    if (e.target.closest("#epBindNowBtn")) {
      const btn = e.target.closest("#epBindNowBtn");
      const targetPid = $("epBindTargetStore")?.value || "";
      if (!targetPid || !lastProbedProxyPayload) return;
      btn.disabled = true;
      try {
        const rep = await api(`/ecommerce-ops/stores/${encodeURIComponent(targetPid)}/bind-proxy`, {
          method: "POST",
          body: JSON.stringify(lastProbedProxyPayload),
        });
        await refresh({ silent: true });
        await window.loadEcommerceHub();
        toast(`已成功绑定独享代理并锁定白名单 IP：${rep.exit_ip || ""}`);
      } catch (err) { toast(err.message, true); }
      finally { btn.disabled = false; }
      return;
    }
    const singleBtn = e.target.closest("[data-ep-single-probe]");
    if (singleBtn) {
      singleBtn.disabled = true;
      try {
        const rep = await api(`/ecommerce-ops/stores/${encodeURIComponent(singleBtn.dataset.epSingleProbe)}/preflight`, { method: "POST", body: "{}" });
        openEcomPreflightReport(rep);
        await refresh({ silent: true });
        await window.loadEcommerceHub();
      } catch (err) { toast(err.message, true); }
      finally { singleBtn.disabled = false; }
    }
  });

  $("page-ecommerce-preflight")?.addEventListener("change", async (e) => {
    const sw = e.target.closest("[data-ep-toggle-gate]");
    if (!sw) return;
    try {
      await api("/ecommerce-ops/stores", {
        method: "POST",
        body: JSON.stringify({ profile_id: sw.dataset.epToggleGate, preflight_gate: Boolean(sw.checked) }),
      });
      await window.loadEcommerceHub();
      toast(sw.checked ? "已开启「打开前先测 IP」保护" : "已关闭「打开前先测 IP」（点打开将直达卖家后台）");
    } catch (err) { toast(err.message, true); }
  });

  // Page 3: Old Store Cookie Migration & Read-Only AI Patrol Handlers
  $("emBackHubBtn")?.addEventListener("click", () => go("ecommerce-hub"));
  $("emImportCookieBtn")?.addEventListener("click", async () => {
    const pid = $("emTargetStore")?.value || "";
    const text = $("emCookieText")?.value.trim() || "";
    const mode = $("emCookieMode")?.value || "merge";
    if (!pid) return toast("请先选择目标跨境店铺窗口", true);
    if (!text) return toast("请先粘贴 JSON 或 Netscape 格式的店铺 Cookie", true);
    const btn = $("emImportCookieBtn");
    btn.disabled = true;
    try {
      const res = await api(`/profiles/${encodeURIComponent(pid)}/cookies`, {
        method: "PUT",
        body: JSON.stringify({ text, mode }),
      });
      $("emCookieText").value = "";
      await refresh({ silent: true });
      await window.loadEcommerceHub();
      toast(`已成功免重登写入 ${res.applied ?? res.parsed ?? 0} 条卖家 Cookie`);
    } catch (err) { toast(err.message, true); }
    finally { btn.disabled = false; }
  });
  $("emExportJsonBtn")?.addEventListener("click", () => {
    const pid = $("emTargetStore")?.value || "";
    if (!pid) return toast("请先选择要导出备份的店铺", true);
    downloadAuthedFile(`/api/v1/profiles/${encodeURIComponent(pid)}/cookies/export?format=json`, `store-cookies-${pid}.json`, "已导出店铺登录态 Cookie JSON 备份");
  });
  $("emClearCookieBtn")?.addEventListener("click", async () => {
    const pid = $("emTargetStore")?.value || "";
    if (!pid) return toast("请先选择目标店铺", true);
    const ok = await askConfirm({ title: "清空店铺沙箱 Cookie", text: "确定清空该店铺窗口内的全部登录 Cookie 吗？清空后需重新登录或导入备份。", okText: "确认清空", danger: true });
    if (!ok) return;
    try {
      await api(`/profiles/${encodeURIComponent(pid)}/cookies`, { method: "DELETE" });
      await refresh({ silent: true });
      await window.loadEcommerceHub();
      toast("已清空该店铺沙箱 Cookie");
    } catch (err) { toast(err.message, true); }
  });

  $("page-ecommerce-migration")?.addEventListener("click", async (e) => {
    const pickBtn = e.target.closest("[data-em-pick-store]");
    if (pickBtn) {
      if ($("emTargetStore")) $("emTargetStore").value = pickBtn.dataset.emPickStore;
      $("emCookieText")?.focus();
      return;
    }
    const expBtn = e.target.closest("[data-em-export-one]");
    if (expBtn) {
      const pid = expBtn.dataset.emExportOne;
      downloadAuthedFile(`/api/v1/profiles/${encodeURIComponent(pid)}/cookies/export?format=json`, `store-cookies-${pid}.json`, "已导出店铺 Cookie JSON 备份");
      return;
    }
    const openBtn = e.target.closest("[data-em-open-store]");
    if (openBtn) {
      await launchStoreWithRoleGuard(openBtn.dataset.emOpenStore);
    }
  });

  // Listing Anti-Hijack & Warning Letter Listeners
  $("ecomAddListingBtn")?.addEventListener("click", () => {
    $("ecomListingForm").reset();
    const nonGuarded = [...(state.profiles || [])]
      .filter((p) => !p.store_guard_enabled)
      .sort((a, b) => profileSeq(a.id) - profileSeq(b.id));
    $("elScoutProfile").innerHTML = `<option value="">不指定（公用买家侦察）</option>` +
      nonGuarded.map((p) => `<option value="${esc(p.id)}">#${profileSeq(p.id)} ${esc(p.name)}</option>`).join("");
    openModal("ecomListingMask");
  });

  $("ecomListingForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/ecommerce-ops/listings", {
        method: "POST",
        body: JSON.stringify({
          platform: $("elPlatform").value,
          sku_or_asin: $("elAsin").value.trim(),
          product_title: $("elTitle").value.trim(),
          scout_profile_id: $("elScoutProfile").value || null,
          product_url: $("elUrl").value.trim(),
          our_price: Number($("elOurPrice").value) || 0,
          buybox_price: Number($("elBuyboxPrice").value) || 0,
          seller_count: Number($("elSellerCount").value) || 1,
          hijacker_names: $("elHijackers").value.trim(),
          bsr_rank: Number($("elBsr").value) || 0,
          rating: Number($("elRating").value) || 4.8,
        }),
      });
      closeModal("ecomListingMask");
      toast("已加入防跟卖与购物车监控");
      window.loadEcommerceHub();
    } catch (err) { toast(err.message, true); }
  });

  async function loadHijackLetterModal(itemId) {
    activeWarningListingId = itemId;
    try {
      const brand = $("elBrandInput")?.value.trim() || "PrimeGear";
      const res = await api(`/ecommerce-ops/listings/${encodeURIComponent(itemId)}/warning-letter`, {
        method: "POST",
        body: JSON.stringify({ brand_name: brand }),
      });
      $("elChecklistBox").innerHTML = (res.checklist || []).map((c) => `<div>${esc(c)}</div>`).join("");
      $("elLetterText").value = res.letter || "";
      openModal("ecomLetterMask");
    } catch (err) { toast(err.message, true); }
  }

  $("elRegenLetterBtn")?.addEventListener("click", () => {
    if (activeWarningListingId) loadHijackLetterModal(activeWarningListingId);
  });
  $("elCopyLetterBtn")?.addEventListener("click", async () => {
    await navigator.clipboard.writeText($("elLetterText").value || "");
    toast("已复制英文 Cease & Desist 警告信全文");
  });

  $("page-ecommerce-listings")?.addEventListener("click", async (e) => {
    const letterBtn = e.target.closest("[data-ec-letter]");
    if (letterBtn) {
      await loadHijackLetterModal(letterBtn.dataset.ecLetter);
      return;
    }
    const revBtn = e.target.closest("[data-ec-scrape-rev]");
    if (revBtn) {
      try {
        const job = await api(`/ecommerce-ops/listings/${revBtn.dataset.ecScrapeRev}/scrape-reviews`, { method: "POST" });
        toast(`已派发差评痛点采集任务「${job.name}」，可前往数据采集工作台执行`);
      } catch (err) { toast(err.message, true); }
      return;
    }
    const delLst = e.target.closest("[data-ec-del-listing]");
    if (delLst) {
      try {
        await api(`/ecommerce-ops/listings/${delLst.dataset.ecDelListing}`, { method: "DELETE" });
        toast("已移除防跟卖监控条目");
        window.loadEcommerceHub();
      } catch (err) { toast(err.message, true); }
    }
  });

  // Profit & Unit Economics Calculator Listeners
  $("pfPlatform")?.addEventListener("change", () => {
    const p = LOCAL_FEE_PRESETS[$("pfPlatform").value];
    if (p) {
      $("pfPlatFeePct").value = p.platform_fee_pct;
      $("pfFulfillment").value = p.fulfillment_fee;
      $("pfAdPct").value = p.affiliate_or_ad_pct;
      $("pfReturnPct").value = p.return_rate_pct;
      if ($("profitPresetHint")) $("profitPresetHint").textContent = p.note;
    }
    recomputeLiveProfitCard();
  });
  $("profitCalcInputs")?.addEventListener("input", recomputeLiveProfitCard);
  $("pfFilterStage")?.addEventListener("change", renderEcommerceHub);

  $("pfSaveModelBtn")?.addEventListener("click", async () => {
    const skuName = $("pfSkuName").value.trim() || `${$("pfPlatform").value} 选品测算`;
    try {
      await api("/ecommerce-ops/profit-models", {
        method: "POST",
        body: JSON.stringify({
          sku_name: skuName,
          platform: $("pfPlatform").value,
          fx_rate: Number($("pfFxRate").value) || 7.2,
          sale_price: Number($("pfSalePrice").value) || 0,
          cogs_cny: Number($("pfCogsCny").value) || 0,
          first_leg_cny: Number($("pfFirstLegCny").value) || 0,
          fulfillment_fee: Number($("pfFulfillment").value) || 0,
          platform_fee_pct: Number($("pfPlatFeePct").value) || 0,
          affiliate_or_ad_pct: Number($("pfAdPct").value) || 0,
          return_rate_pct: Number($("pfReturnPct").value) || 0,
          other_cost: Number($("pfOtherCost").value) || 0,
          stage: $("pfStage").value,
        }),
      });
      $("pfSkuName").value = "";
      toast(`已将「${skuName}」保存至选品测算立项表`);
      window.loadEcommerceHub();
    } catch (err) { toast(err.message, true); }
  });

  $("page-ecommerce-profit")?.addEventListener("click", async (e) => {
    const stgBtn = e.target.closest("[data-pf-stage]");
    if (stgBtn) {
      try {
        await api(`/ecommerce-ops/profit-models/${stgBtn.dataset.pfStage}`, {
          method: "PATCH",
          body: JSON.stringify({ stage: stgBtn.dataset.next }),
        });
        window.loadEcommerceHub();
      } catch (err) { toast(err.message, true); }
      return;
    }
    const delBtn = e.target.closest("[data-pf-del]");
    if (delBtn) {
      try {
        await api(`/ecommerce-ops/profit-models/${delBtn.dataset.pfDel}`, { method: "DELETE" });
        window.loadEcommerceHub();
      } catch (err) { toast(err.message, true); }
    }
  });

  // VOC & Affiliate Seeding Listeners
  $("ecomVocTabs")?.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-evoc-tab]");
    if (!btn) return;
    ecomVocTab = btn.dataset.evocTab;
    document.querySelectorAll("#ecomVocTabs button").forEach((b) => b.classList.toggle("active", b === btn));
    renderEcommerceHub();
  });
  $("ecomVocStatusFilter")?.addEventListener("change", renderEcommerceHub);
  $("ecomAffStageFilter")?.addEventListener("change", renderEcommerceHub);

  $("ecomAddVocBtn")?.addEventListener("click", () => {
    $("ecomVocForm").reset();
    $("evProfile").innerHTML = profileOptionsHtml("不指定特定店铺窗口");
    openModal("ecomVocMask");
  });
  $("ecomVocForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/ecommerce-ops/voc", {
        method: "POST",
        body: JSON.stringify({
          profile_id: $("evProfile").value || null,
          ticket_type: $("evType").value,
          order_or_asin: $("evOrderAsin").value.trim(),
          buyer_handle: $("evBuyer").value.trim(),
          rating: Number($("evRating").value) || 1,
          content: $("evContent").value.trim(),
        }),
      });
      closeModal("ecomVocMask");
      ecomVocTab = "voc";
      document.querySelectorAll("#ecomVocTabs button").forEach((b) => b.classList.toggle("active", b.dataset.evocTab === "voc"));
      toast("已生成平台合规售后回复草稿并入库");
      window.loadEcommerceHub();
    } catch (err) { toast(err.message, true); }
  });

  $("ecomAddAffBtn")?.addEventListener("click", () => {
    $("ecomAffForm").reset();
    openModal("ecomAffMask");
  });
  $("ecomAffForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      await api("/ecommerce-ops/affiliates", {
        method: "POST",
        body: JSON.stringify({
          platform: $("eaPlatform").value,
          creator_handle: $("eaCreator").value.trim(),
          product_sku: $("eaSku").value.trim(),
          commission_pct: Number($("eaCommission").value) || 15,
          sample_tracking_no: $("eaTracking").value.trim(),
          stage: $("eaStage").value,
          orders_driven: Number($("eaOrders").value) || 0,
          gmv_driven: Number($("eaGmv").value) || 0,
        }),
      });
      closeModal("ecomAffMask");
      ecomVocTab = "affiliates";
      document.querySelectorAll("#ecomVocTabs button").forEach((b) => b.classList.toggle("active", b.dataset.evocTab === "affiliates"));
      toast("已登记达人寄样履约记录");
      window.loadEcommerceHub();
    } catch (err) { toast(err.message, true); }
  });

  $("page-ecommerce-voc")?.addEventListener("click", async (e) => {
    const cp = e.target.closest("[data-voc-copy]");
    if (cp) {
      const item = (ecomDash?.voc_tickets || []).find((x) => x.id === cp.dataset.vocCopy);
      if (item?.compliant_reply) {
        await navigator.clipboard.writeText(item.compliant_reply);
        toast("已复制平台合规售后回复草稿");
      }
      return;
    }
    const op = e.target.closest("[data-voc-open]");
    if (op) {
      await startProfile(op.dataset.vocOpen);
      return;
    }
    const resBtn = e.target.closest("[data-voc-resolve]");
    if (resBtn) {
      try {
        await api(`/ecommerce-ops/voc/${resBtn.dataset.vocResolve}`, {
          method: "PATCH",
          body: JSON.stringify({ status: "resolved" }),
        });
        window.loadEcommerceHub();
      } catch (err) { toast(err.message, true); }
      return;
    }
    const delVoc = e.target.closest("[data-voc-del]");
    if (delVoc) {
      try {
        await api(`/ecommerce-ops/voc/${delVoc.dataset.vocDel}`, { method: "DELETE" });
        window.loadEcommerceHub();
      } catch (err) { toast(err.message, true); }
      return;
    }
    const affNext = e.target.closest("[data-aff-next]");
    if (affNext) {
      try {
        await api(`/ecommerce-ops/affiliates/${affNext.dataset.affNext}`, {
          method: "PATCH",
          body: JSON.stringify({ stage: affNext.dataset.stage }),
        });
        window.loadEcommerceHub();
      } catch (err) { toast(err.message, true); }
      return;
    }
    const affDel = e.target.closest("[data-aff-del]");
    if (affDel) {
      try {
        await api(`/ecommerce-ops/affiliates/${affDel.dataset.affDel}`, { method: "DELETE" });
        window.loadEcommerceHub();
      } catch (err) { toast(err.message, true); }
    }
  });

  /* ---------------- 7. 自动养号与预置模版 ---------------- */
  let warmupDash = null;

  function warmupMetaFor(iconKey, platform) {
    const k = String(iconKey || platform || "").toLowerCase();
    return SOCIAL_META[k] || SOCIAL_META.custom;
  }

  function renderWarmupPage() {
    if (!warmupDash) return;
    const s = warmupDash.summary || {};
    if ($("navSocialWarmup")) {
      $("navSocialWarmup").hidden = !(s.total_plans || 0);
      $("navSocialWarmup").textContent = String(s.total_plans || 0);
    }

    const playbooks = warmupDash.playbooks || [];
    if ($("wmpTemplatesGrid")) {
      const cardsHtml = playbooks.map((tpl) => {
        const m = warmupMetaFor(tpl.icon, tpl.platform);
        const isCustom = Boolean(tpl.custom);
        return `<div class="wmp-tpl-card">
          <div class="wmp-tpl-top">
            <span class="wmp-tpl-ico" style="background:${m.color}">${brandIcon(m.icon)}</span>
            <span class="wmp-tpl-name">${esc(tpl.label)}</span>
            ${isCustom ? `<span class="wmp-tpl-actions"><span class="ops-badge accent">自定义</span><button class="wmp-tpl-icon-btn" type="button" data-edit-tpl="${esc(tpl.key)}" title="编辑模版" aria-label="编辑模版">${icon("edit")}</button><button class="wmp-tpl-icon-btn danger" type="button" data-del-tpl="${esc(tpl.key)}" title="删除模版" aria-label="删除模版">${icon("trash")}</button></span>` : ""}
          </div>
          <div class="wmp-tpl-desc">${esc(tpl.summary || (tpl.phases && tpl.phases[0]) || "")}</div>
          <div class="wmp-tpl-foot">
            <span style="white-space:nowrap">${tpl.total_days} 天周期 · 每次 ${tpl.default_minutes} 分钟</span>
            <button class="btn small" type="button" data-use-tpl="${esc(tpl.key)}">使用模版</button>
          </div>
        </div>`;
      }).join("");
      const addCardHtml = `<button type="button" class="wmp-tpl-card is-add" data-open-custom-tpl="1">
        <div class="wmp-tpl-top">
          <span class="wmp-tpl-ico"><svg class="i" aria-hidden="true"><use href="#i-plus"/></svg></span>
          <span class="wmp-tpl-name">新建自定义养号模版</span>
        </div>
        <div class="wmp-tpl-desc">自定义所属平台、目标访问网址列表、养号周期天数、冷启动禁发帖与拟人滑动轮数</div>
      </button>`;
      $("wmpTemplatesGrid").innerHTML = cardsHtml + addCardHtml;
    }
    if ($("wmTemplate") && playbooks.length) {
      const prev = $("wmTemplate").value;
      $("wmTemplate").innerHTML = playbooks.map((tpl) =>
        `<option value="${esc(tpl.key)}">${esc(tpl.label)}（${tpl.total_days} 天${tpl.custom ? " · 自定义" : ""}）</option>`
      ).join("");
      if (playbooks.some((t) => t.key === prev)) $("wmTemplate").value = prev;
    }

    const plans = warmupDash.plans || [];
    if ($("wmpPlansCount")) $("wmpPlansCount").textContent = plans.length ? `· 共 ${plans.length} 个` : "";
    if ($("wmpPlansRows")) {
      $("wmpPlansRows").innerHTML = plans.length
        ? plans.map((w) => {
            const pct = Math.min(100, Math.round((w.current_day / Math.max(1, w.total_days)) * 100));
            const m = warmupMetaFor(w.template_icon, w.platform);
            return `<tr>
              <td style="width:22%">
                <div style="font-weight:580;color:var(--text)">#${profileSeq(w.profile_id)} ${esc(w.profile_name)}</div>
                <div class="muted" style="font-size:11.5px">${esc(w.platform)}${w.account_username ? ` · ${esc(w.account_username)}` : ""}${w.proxy_country ? ` · ${esc(w.proxy_country)}` : ""}</div>
              </td>
              <td style="width:27%">
                <div style="display:flex;align-items:center;gap:6px;font-weight:550">
                  <span class="social-opt-ico" style="background:${m.color}">${brandIcon(m.icon)}</span>
                  <span>${esc(w.template_label)}</span>
                </div>
                <div class="muted" style="font-size:11.5px;margin-top:2px">${esc(w.niche_keywords || "推荐流自然浏览")} · ${w.daily_minutes} 分钟/次</div>
              </td>
              <td>
                <div class="wmp-prog-row">
                  <strong>第 ${w.current_day} / ${w.total_days} 天</strong>
                  <span class="wmp-prog-bar" aria-hidden="true"><span style="width:${pct}%"></span></span>
                  ${w.post_lock ? '<span class="ops-badge">冷启动禁发帖</span>' : ""}
                </div>
                <div class="muted" style="font-size:11.5px;margin-top:3px">${esc(w.progress_note || "")}</div>
              </td>
              <td style="text-align:right;white-space:nowrap">
                <button class="btn small primary" type="button" data-wmp-advance="${esc(w.id)}">执行一次</button>
                ${w.post_lock ? `<button class="btn small" type="button" data-wmp-lock="${esc(w.id)}" data-locked="1">解锁发帖</button>` : ""}
                <button class="btn small" type="button" data-wmp-del="${esc(w.id)}">移除</button>
              </td>
            </tr>`;
          }).join("")
        : `<tr><td colspan="4" class="panel-empty">暂无养号中的窗口，点击上方预置模版的「使用模版」即可添加</td></tr>`;
    }
  }

  function syncWarmupModalPreview() {
    if (!warmupDash || !$("wmTemplate") || !$("wmPhasePreview")) return;
    const tpl = (warmupDash.playbooks || []).find((p) => p.key === $("wmTemplate").value) || (warmupDash.playbooks || [])[0];
    if (tpl) {
      $("wmDailyMin").value = tpl.default_minutes || 12;
      $("wmStartDay").max = String(tpl.total_days || 14);
      if (tpl.default_keywords && $("wmKeywords") && !$("wmKeywords").value) {
        $("wmKeywords").value = tpl.default_keywords;
      }
      $("wmPhasePreview").innerHTML = (tpl.phases || []).map((ph) => `<div>· ${esc(ph)}</div>`).join("");
    }
  }

  function openWarmupCustomTplModal(editTpl = null) {
    $("warmupCustomTplForm")?.reset();
    if ($("warmupCustomTplTitle")) {
      $("warmupCustomTplTitle").textContent = editTpl ? "编辑自定义养号模版" : "新建自定义养号模版";
    }
    $("wctEditKey").value = editTpl ? editTpl.key : "";
    $("wctLabel").value = editTpl ? (editTpl.label || "") : "";
    $("wctIcon").value = editTpl ? (editTpl.icon || "custom") : "facebook";
    $("wctUrls").value = editTpl && Array.isArray(editTpl.target_urls) ? editTpl.target_urls.join("\n") : "";
    $("wctTotalDays").value = editTpl ? (editTpl.total_days || 7) : 7;
    $("wctColdDays").value = editTpl ? (editTpl.cold_start_days ?? 3) : 3;
    $("wctMinutes").value = editTpl ? (editTpl.default_minutes || 10) : 10;
    $("wctKeywords").value = editTpl ? (editTpl.default_keywords || "") : "";
    $("wctScrolls").value = editTpl ? (editTpl.scroll_steps || 3) : 3;
    $("wctSummary").value = editTpl ? (editTpl.summary || "") : "";
    openModal("warmupCustomTplMask", $("wctLabel"));
  }

  async function openWarmupEnrollModal(presetKey = "") {
    if (!warmupDash) await window.loadSocialWarmup();
    $("warmupEnrollForm").reset();
    if (presetKey && $("wmTemplate")) $("wmTemplate").value = presetKey;
    syncWarmupModalPreview();
    const sorted = [...(state.profiles || [])].sort((a, b) => profileSeq(a.id) - profileSeq(b.id));
    const eligible = sorted.filter((p) => !p.store_guard_enabled);
    $("wmProfileGrid").innerHTML = sorted.length
      ? sorted.map((p) => {
          const guarded = Boolean(p.store_guard_enabled);
          const autoCheck = !guarded && eligible.length === 1;
          return `<label class="pool-check-item${guarded ? " guarded" : ""}">
            <input type="checkbox" name="wmProfId" value="${esc(p.id)}" ${guarded ? "disabled" : ""}${autoCheck ? " checked" : ""}>
            <span>#${profileSeq(p.id)} ${esc(p.name)}${guarded ? " · 店铺" : ""}</span>
          </label>`;
        }).join("")
      : `<div class="muted" style="font-size:12px">请先创建一个浏览器窗口</div>`;
    openModal("warmupEnrollMask");
  }

  window.loadSocialWarmup = async function loadSocialWarmup() {
    try {
      warmupDash = await api("/social-ops/warmup");
      renderWarmupPage();
    } catch (err) { toast(err.message, true); }
  };

  $("wmpRefreshBtn")?.addEventListener("click", () => window.loadSocialWarmup());
  $("wmpCustomTplOpenBtn")?.addEventListener("click", () => openWarmupCustomTplModal());
  $("wmTemplate")?.addEventListener("change", syncWarmupModalPreview);
  $("wmpEnrollOpenBtn")?.addEventListener("click", () => openWarmupEnrollModal());

  $("warmupCustomTplForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const editKey = $("wctEditKey").value.trim();
    const btn = $("wctSaveBtn");
    if (btn) btn.disabled = true;
    try {
      const saved = await api(editKey ? `/social-ops/warmup/templates/${encodeURIComponent(editKey)}` : "/social-ops/warmup/templates", {
        method: editKey ? "PUT" : "POST",
        body: JSON.stringify({
          label: $("wctLabel").value.trim(),
          icon: $("wctIcon").value,
          target_urls: $("wctUrls").value,
          total_days: Number($("wctTotalDays").value) || 7,
          cold_start_days: Number($("wctColdDays").value ?? 3),
          default_minutes: Number($("wctMinutes").value) || 10,
          default_keywords: $("wctKeywords").value.trim(),
          scroll_steps: Number($("wctScrolls").value) || 3,
          summary: $("wctSummary").value.trim(),
        }),
      });
      closeModal("warmupCustomTplMask");
      await window.loadSocialWarmup();
      toast(editKey ? `已更新自定义模版：${saved.label}` : `已创建自定义模版：${saved.label}`);
    } catch (err) {
      toast(err.message, true);
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  $("warmupEnrollForm")?.addEventListener("submit", async (e) => {
    e.preventDefault();
    const pids = [...document.querySelectorAll('input[name="wmProfId"]:checked')].map((el) => el.value);
    if (!pids.length) {
      toast("请至少勾选 1 个窗口", true);
      return;
    }
    try {
      const res = await api("/social-ops/warmup", {
        method: "POST",
        body: JSON.stringify({
          profile_ids: pids,
          template_key: $("wmTemplate").value,
          niche_keywords: $("wmKeywords").value.trim(),
          daily_minutes: Number($("wmDailyMin").value) || 12,
          current_day: Number($("wmStartDay").value) || 1,
        }),
      });
      closeModal("warmupEnrollMask");
      toast(`已添加 ${res.enrolled_count} 个养号任务`);
      window.loadSocialWarmup();
    } catch (err) { toast(err.message, true); }
  });

  $("page-social-warmup")?.addEventListener("click", async (e) => {
    const openCustomBtn = e.target.closest("[data-open-custom-tpl]");
    if (openCustomBtn) {
      openWarmupCustomTplModal();
      return;
    }
    const editTplBtn = e.target.closest("[data-edit-tpl]");
    if (editTplBtn) {
      const hit = (warmupDash?.playbooks || []).find((x) => x.key === editTplBtn.dataset.editTpl);
      if (hit) openWarmupCustomTplModal(hit);
      return;
    }
    const delTplBtn = e.target.closest("[data-del-tpl]");
    if (delTplBtn) {
      try {
        await api(`/social-ops/warmup/templates/${encodeURIComponent(delTplBtn.dataset.delTpl)}`, { method: "DELETE" });
        toast("已删除自定义养号模版");
        window.loadSocialWarmup();
      } catch (err) { toast(err.message, true); }
      return;
    }
    const tplBtn = e.target.closest("[data-use-tpl]");
    if (tplBtn) {
      openWarmupEnrollModal(tplBtn.dataset.useTpl);
      return;
    }
    const advBtn = e.target.closest("[data-wmp-advance]");
    if (advBtn) {
      const origText = advBtn.textContent;
      advBtn.disabled = true;
      advBtn.textContent = "执行中…";
      try {
        const res = await api(`/social-ops/warmup/${advBtn.dataset.wmpAdvance}/advance`, {
          method: "POST",
          body: JSON.stringify({ auto_launch_slice: true }),
        });
        toast(`已完成一次养号浏览（当前第 ${res.current_day}/${res.total_days} 天）`);
        window.loadSocialWarmup();
      } catch (err) {
        advBtn.disabled = false;
        advBtn.textContent = origText;
        toast(err.message, true);
      }
      return;
    }
    const lckBtn = e.target.closest("[data-wmp-lock]");
    if (lckBtn) {
      const nextLock = lckBtn.dataset.locked !== "1";
      try {
        await api(`/social-ops/warmup/${lckBtn.dataset.wmpLock}`, {
          method: "PATCH",
          body: JSON.stringify({ post_lock: nextLock }),
        });
        toast(nextLock ? "已开启冷启动禁发帖" : "已解锁正常发帖");
        window.loadSocialWarmup();
      } catch (err) { toast(err.message, true); }
      return;
    }
    const delBtn = e.target.closest("[data-wmp-del]");
    if (delBtn) {
      try {
        await api(`/social-ops/warmup/${delBtn.dataset.wmpDel}`, { method: "DELETE" });
        window.loadSocialWarmup();
      } catch (err) { toast(err.message, true); }
    }
  });

  /* ---- 8. AI 防封稳定窗口生成与稳态体检 (AI Anti-Ban Stable Windows) ---- */
  const aiWebCheckCache = new Map();
  let activeAiCheckPid = "";

  function cleanAiWinTitle(w, meta) {
    let raw = String(w.name || "").trim();
    raw = raw.replace(/\s*·\s*防封稳定窗(?=\s|$)/g, "").trim();
    return raw || meta.label || "AI 窗口";
  }

  function openAiWebCheckReport(report) {
    if (!report) return;
    activeAiCheckPid = report.profile_id || "";
    aiWebCheckCache.set(activeAiCheckPid, report);
    const seq = profileSeq(activeAiCheckPid);
    const titlePrefix = [seq ? `#${seq}` : "", report.name || report.platform_label].filter(Boolean).join(" ");
    if ($("aiWebCheckTitle")) $("aiWebCheckTitle").textContent = `${titlePrefix} · 环境检测报告`;
    if ($("awcSubMeta")) {
      const tStr = String(report.checked_at || "").slice(11, 19) || "刚刚";
      $("awcSubMeta").textContent = `${report.platform_label} · ${report.connection_mode || "独立环境"} · 检测时间 ${tStr}`;
    }
    const vBadge = $("awcVerdictBadge");
    if (vBadge) {
      if (report.verdict === "pass") { vBadge.className = "ops-badge ok"; vBadge.textContent = "五项检测全部通过"; }
      else if (report.verdict === "warn") { vBadge.className = "ops-badge warn"; vBadge.textContent = "可用（含优化建议）"; }
      else { vBadge.className = "ops-badge danger"; vBadge.textContent = "存在阻断项 · 已拦截启动"; }
    }
    if ($("awcExitIp")) $("awcExitIp").textContent = report.exit_ip || "未连通";
    if ($("awcIspType")) {
      $("awcIspType").textContent = report.isp_org ? `${report.ip_type_label} · ${report.isp_org}` : (report.ip_type_label || "待识别");
      $("awcIspType").title = $("awcIspType").textContent;
    }
    if ($("awcGeoLatency")) {
      const geoPart = [report.country, report.timezone].filter(Boolean).join(" · ") || "—";
      const msPart = report.latency_ms != null ? `${report.latency_ms}ms` : "";
      $("awcGeoLatency").textContent = [geoPart, msPart].filter(Boolean).join(" · ");
    }
    const listEl = $("awcChecksList");
    if (listEl) {
      listEl.innerHTML = (report.checks || []).map((c) => {
        const cls = c.status === "pass" ? "ok" : (c.status === "warn" ? "warn" : "danger");
        const txt = c.status === "pass" ? "通过" : (c.status === "warn" ? "建议" : "拦截");
        return `<div class="pf-check-row">
          <div style="min-width:0">
            <div class="pf-check-title">${esc(c.label)}</div>
            <div class="pf-check-sub">${esc(c.detail)}</div>
          </div>
          <span class="ops-badge ${cls}" style="flex:none">${txt}</span>
        </div>`;
      }).join("");
    }
    const fixBtn = $("awcQuickFixBtn");
    if (fixBtn) {
      if (report.needs_harden) {
        fixBtn.hidden = false;
        fixBtn.dataset.fixAction = "harden";
        fixBtn.textContent = "⚡ 一键加固指纹";
      } else if (!report.has_proxy) {
        fixBtn.hidden = false;
        fixBtn.dataset.fixAction = "proxy";
        fixBtn.textContent = "绑定独立代理";
      } else {
        fixBtn.hidden = true;
      }
    }
    const openBtn = $("awcOpenWinBtn");
    if (openBtn) {
      openBtn.disabled = !report.can_open;
      openBtn.textContent = report.can_open ? "打开窗口" : "请先修复拦截项";
    }
    openModal("aiWebCheckMask");
  }

  window.loadAiWebHub = async function loadAiWebHub() {
    if (!state.profiles?.length && typeof refresh === "function") {
      await refresh({ silent: true }).catch(() => {});
    }
    const plat = $("aiWebPlatFilter")?.value || "all";
    const grade = $("aiWebGradeFilter")?.value || "all";
    try {
      const qs = new URLSearchParams({ platform: plat, grade });
      const d = await api(`/ai-web?${qs.toString()}`);
      const catalog = d.catalog || [];
      const windows = d.windows || [];
      setNavBadge("navAiWebCount", d.total_count || 0);

      const gridEl = $("aiWebCatalogGrid");
      if (gridEl) {
        gridEl.innerHTML = catalog.map((c) => {
          const meta = SOCIAL_META[c.key] || { color: "#0f172a", icon: "web", label: c.label };
          return `<button class="aiw-plat-btn" type="button" data-ai-quick-create="${esc(c.key)}" title="一键新建 ${esc(c.label)} 防封窗口">
            <span class="aiw-plat-ico" style="background:${meta.color}">${brandIcon(meta.icon)}</span>
            <span>${esc(c.label)}</span>
            ${c.count > 0 ? `<span class="aiw-plat-cnt">${c.count}</span>` : ""}
            <svg class="i aiw-plat-plus" aria-hidden="true"><use href="#i-plus"/></svg>
          </button>`;
        }).join("");
      }

      if ($("aiWebCountLabel")) {
        $("aiWebCountLabel").textContent = `共 ${windows.length} 个窗口`;
      }

      const rowsEl = $("aiWebRows");
      if (!rowsEl) return;
      if (!windows.length) {
        rowsEl.innerHTML = `<tr><td colspan="4">
          <div class="panel-empty-clean" style="padding:36px 20px">
            <span class="empty-badge"><svg class="i"><use href="#i-shield"/></svg></span>
            <strong>暂无匹配的 AI 窗口</strong>
            <span>点击上方任意平台按钮一键新建，或点击右上角「自定义新建」绑定现有窗口</span>
          </div>
        </td></tr>`;
        return;
      }

      rowsEl.innerHTML = windows.map((w) => {
        const meta = SOCIAL_META[w.platform] || { color: "#0f172a", icon: "web", label: w.platform_label || w.platform };
        const seq = profileSeq(w.profile_id);
        const displayTitle = cleanAiWinTitle(w, meta);
        const isRunning = w.status === "running";
        const isBusy = state.busy.has(w.profile_id);
        const runBadge = isRunning
          ? '<span class="ops-badge ok">运行中</span>'
          : (w.hibernated ? '<span class="ops-badge">已休眠</span>' : "");

        const fpSelect = `<select class="select aiw-fp-select" data-ai-fpmode="${esc(w.profile_id)}" aria-label="指纹模式">
          <option value="pure_native"${w.fp_mode === "pure_native" ? " selected" : ""}>纯净真机 · 防降智</option>
          <option value="isolated_persona"${w.fp_mode === "isolated_persona" ? " selected" : ""}>微噪隔离 · 防关联</option>
        </select>`;
        const hardenChip = w.needs_harden
          ? `<button type="button" class="ops-badge warn ai-quota-btn" style="margin-top:4px" data-ai-harden="${esc(w.profile_id)}" title="${esc((w.issues || [])[0] || "点击修复真机画像与 WebRTC 锁代理")}">⚡ 一键加固</button>`
          : "";

        const cachedRep = aiWebCheckCache.get(w.profile_id);
        let checkBadgeHtml = "";
        if (cachedRep) {
          const bCls = cachedRep.verdict === "pass" ? "ok" : (cachedRep.verdict === "warn" ? "warn" : "danger");
          const bTxt = cachedRep.verdict === "pass" ? "检测通过" : (cachedRep.verdict === "warn" ? "有建议" : "检测拦截");
          checkBadgeHtml = `<button type="button" class="ops-badge ${bCls} ai-quota-btn" data-ai-view-report="${esc(w.profile_id)}" title="点击查看最近一次环境检测报告">${bTxt}</button>`;
        }

        const lockActive = Boolean(w.ip_lock);
        let proxyCellHtml = "";
        if (!w.proxy_id) {
          const bareLockChip = lockActive
            ? `<button type="button" class="ops-badge warn ai-quota-btn" data-ai-toggle-iplock="${esc(w.profile_id)}" data-locked="1" title="已开启禁直连保护（未绑代理将拦截启动），点击关闭">未绑代理禁开</button>`
            : "";
          proxyCellHtml = `<div class="aiw-proxy-row">
            <button type="button" class="aiw-bind-proxy" data-ai-proxy="${esc(w.profile_id)}" data-seq="${seq}" ${isRunning ? "disabled" : ""} title="绑定独立住宅或 ISP 代理"><svg class="i" style="width:12px;height:12px" aria-hidden="true"><use href="#i-plus"/></svg><span>绑定独立代理</span></button>
            ${bareLockChip}${checkBadgeHtml}
          </div>`;
        } else {
          const fl = flagOf(w.proxy_country);
          const cn = countryNameZh(w.proxy_country);
          const ipPart = w.proxy_exit_ip || (w.proxy_host ? `${w.proxy_host}:${w.proxy_port}` : w.proxy_name);
          const proxyLabel = [fl, cn, ipPart].filter(Boolean).join(" · ") || w.proxy_name || "独立代理";
          const lockPill = w.ip_drifted
            ? `<button type="button" class="ops-badge danger ai-quota-btn" data-ai-toggle-iplock="${esc(w.profile_id)}" data-locked="1" title="出口 IP 已偏离锁定值 ${esc(w.locked_exit_ip)}，点击解除锁定">IP 漂移已锁</button>`
            : `<button type="button" class="ops-badge ${lockActive ? "ok" : ""} ai-quota-btn" data-ai-toggle-iplock="${esc(w.profile_id)}" data-locked="${lockActive ? "1" : "0"}" title="${lockActive ? "出口 IP 漂移时自动拦截启动，点击解锁" : "锁定当前出口 IP，漂移时阻止启动"}"><svg class="i" style="width:10.5px;height:10.5px" aria-hidden="true"><use href="#i-lock"/></svg><span>${lockActive ? "已锁 IP" : "锁定 IP"}</span></button>`;
          const conflictPill = w.shared_ip_conflict
            ? `<span class="ops-badge warn" title="同平台其他窗口共用此出口 IP">共用 IP</span>`
            : "";
          proxyCellHtml = `<div class="aiw-proxy-row">
            <button type="button" class="aiw-proxy-pill" data-ai-proxy="${esc(w.profile_id)}" data-seq="${seq}" ${isRunning ? "disabled" : ""} title="点击更换代理：${esc(proxyLabel)}"><span>${esc(proxyLabel)}</span><svg class="i" aria-hidden="true"><use href="#i-edit"/></svg></button>
            ${lockPill}${conflictPill}${checkBadgeHtml}
          </div>`;
        }

        return `<tr>
          <td>
            <div class="vault-site-cell">
              <span class="vault-brand-ico" style="background:${meta.color}">${brandIcon(meta.icon)}</span>
              <div class="vault-site-meta">
                <div style="display:flex;align-items:center;gap:5px;min-width:0">
                  ${seq ? `<span class="home-seq">#${seq}</span>` : ""}
                  <span class="vault-site-title" title="${esc(w.name)}">${esc(displayTitle)}</span>
                  ${runBadge}
                </div>
                <div class="vault-site-sub" title="${esc(w.hardware_short + " · " + w.browser_language + " · " + w.browser_timezone)}">${esc(w.hardware_short)} · ${esc(w.browser_language)} · ${esc(w.browser_timezone)}</div>
              </div>
            </div>
          </td>
          <td>
            <div>${fpSelect}</div>
            ${hardenChip ? `<div>${hardenChip}</div>` : ""}
          </td>
          <td>${proxyCellHtml}</td>
          <td style="text-align:right"><div class="action-cell" style="justify-content:flex-end;gap:4px">
            <button class="btn small" type="button" data-ai-check="${esc(w.profile_id)}" title="检测代理连通、IP 类型与防降智指纹">检测</button>
            ${isRunning
              ? `<button class="btn small" type="button" data-ai-stop="${esc(w.profile_id)}" ${isBusy ? "disabled" : ""}>关闭</button>`
              : `<button class="btn small primary" type="button" data-ai-open="${esc(w.profile_id)}" ${isBusy ? "disabled" : ""}>打开</button>`}
            <button class="icon-btn" type="button" data-ai-fp="${esc(w.profile_id)}" title="编辑窗口与指纹参数" aria-label="编辑窗口与指纹参数">${icon("sliders")}</button>
            <button class="icon-btn danger" type="button" data-ai-remove="${esc(w.profile_id)}" title="从列表移出（保留原窗口）" aria-label="移出列表">${icon("trash")}</button>
          </div></td>
        </tr>`;
      }).join("");
    } catch (err) {
      toast("加载 AI 防封窗口失败：" + err.message, true);
    }
  };

  function openAiWebAddModal(presetPlatform = "claude") {
    if ($("awPlatform")) {
      $("awPlatform").value = SOCIAL_META[presetPlatform] ? presetPlatform : "claude";
    }
    if ($("awFpMode")) $("awFpMode").value = "pure_native";
    if ($("awBindProfile")) {
      $("awBindProfile").innerHTML = profileOptionsHtml("新建独立防封稳定窗口（推荐）");
      $("awBindProfile").value = "";
    }
    if ($("awNameWrap")) $("awNameWrap").hidden = false;
    if ($("awName")) $("awName").value = "";
    if ($("awProxy")) {
      const opts = [['', '暂不绑定（稍后在行内绑定纯净住宅 IP）'], ...(state.proxies || []).map((px) => [
        px.id,
        `${px.name} · ${(px.protocol || "http").toUpperCase()}://${px.host}:${px.port}${px.exit_ip ? " (" + px.exit_ip + ")" : ""}`,
      ])];
      $("awProxy").innerHTML = opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join("");
    }
    if ($("awIpLock")) $("awIpLock").checked = false;
    openModal("aiWebAddMask");
  }

  $("awProxy")?.addEventListener("change", () => {
    if ($("awIpLock") && $("awProxy").value) $("awIpLock").checked = true;
  });

  $("awBindProfile")?.addEventListener("change", () => {
    const bindExisting = Boolean($("awBindProfile").value);
    if ($("awNameWrap")) $("awNameWrap").hidden = bindExisting;
    if ($("awSaveBtn")) $("awSaveBtn").textContent = bindExisting ? "一键加固该窗口" : "生成防封窗口";
  });

  $("aiWebRefreshBtn")?.addEventListener("click", () => window.loadAiWebHub());
  $("aiWebCheckAllBtn")?.addEventListener("click", async () => {
    const btn = $("aiWebCheckAllBtn");
    const span = btn?.querySelector("span");
    if (btn) btn.disabled = true;
    if (span) span.textContent = "检测中…";
    try {
      const plat = $("aiWebPlatFilter")?.value || "all";
      const res = await api("/ai-web/check-all", {
        method: "POST",
        body: JSON.stringify({ platform: plat }),
      });
      for (const r of (res.reports || [])) {
        aiWebCheckCache.set(r.profile_id, r);
      }
      await window.loadAiWebHub();
      toast(`已检测 ${res.checked_count} 个窗口：${res.pass_count} 通过 · ${res.warn_count} 有建议 · ${res.block_count} 拦截`);
    } catch (err) {
      toast("检测失败：" + err.message, true);
    } finally {
      if (btn) btn.disabled = false;
      if (span) span.textContent = "全部检测";
    }
  });
  $("awcRecheckBtn")?.addEventListener("click", async () => {
    if (!activeAiCheckPid) return;
    const btn = $("awcRecheckBtn");
    btn.disabled = true;
    try {
      const rep = await api(`/ai-web/${encodeURIComponent(activeAiCheckPid)}/check`, { method: "POST", body: "{}" });
      openAiWebCheckReport(rep);
      window.loadAiWebHub();
      toast("已更新检测结果");
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });
  $("awcQuickFixBtn")?.addEventListener("click", async () => {
    if (!activeAiCheckPid) return;
    const act = $("awcQuickFixBtn").dataset.fixAction;
    if (act === "harden") {
      try {
        await api(`/ai-web/${encodeURIComponent(activeAiCheckPid)}/harden`, { method: "POST", body: "{}" });
        const rep = await api(`/ai-web/${encodeURIComponent(activeAiCheckPid)}/check`, { method: "POST", body: "{}" });
        openAiWebCheckReport(rep);
        await refresh({ silent: true });
        window.loadAiWebHub();
        toast("已完成指纹与 WebRTC 防泄露加固");
      } catch (err) { toast(err.message, true); }
    } else {
      closeModal("aiWebCheckMask");
      openQuickProxyModal(activeAiCheckPid, profileSeq(activeAiCheckPid));
    }
  });
  $("awcOpenWinBtn")?.addEventListener("click", async () => {
    if (!activeAiCheckPid) return;
    closeModal("aiWebCheckMask");
    await startProfile(activeAiCheckPid);
    window.loadAiWebHub();
  });
  $("aiWebAddOpenBtn")?.addEventListener("click", () => openAiWebAddModal("claude"));
  $("aiWebPlatFilter")?.addEventListener("change", () => window.loadAiWebHub());
  $("aiWebGradeFilter")?.addEventListener("change", () => window.loadAiWebHub());

  $("awSaveBtn")?.addEventListener("click", async () => {
    const btn = $("awSaveBtn");
    btn.disabled = true;
    try {
      const created = await api("/ai-web", {
        method: "POST",
        body: JSON.stringify({
          platform: $("awPlatform").value,
          fp_mode: $("awFpMode").value,
          profile_id: $("awBindProfile").value,
          name: $("awName").value.trim(),
          proxy_id: $("awProxy").value,
          ip_lock: Boolean($("awIpLock")?.checked),
        }),
      });
      closeModal("aiWebAddMask");
      await refresh({ silent: true });
      await window.loadAiWebHub();
      toast(`已生成防封稳定环境：${created.name || created.platform}`);
    } catch (err) {
      toast(err.message, true);
    } finally {
      btn.disabled = false;
    }
  });

  $("page-ai-web-hub")?.addEventListener("change", async (e) => {
    const fpSel = e.target.closest("[data-ai-fpmode]");
    if (!fpSel) return;
    try {
      await api(`/ai-web/${fpSel.dataset.aiFpmode}`, {
        method: "PATCH",
        body: JSON.stringify({ fp_mode: fpSel.value }),
      });
      toast(fpSel.value === "pure_native" ? "已切换为纯净真机稳态（零噪点防降智）" : "已切换为多号微噪防关联模式");
      window.loadAiWebHub();
    } catch (err) {
      toast(err.message, true);
      window.loadAiWebHub();
    }
  });

  $("page-ai-web-hub")?.addEventListener("click", async (e) => {
    const viewRepBtn = e.target.closest("[data-ai-view-report]");
    if (viewRepBtn) {
      const cached = aiWebCheckCache.get(viewRepBtn.dataset.aiViewReport);
      if (cached) openAiWebCheckReport(cached);
      return;
    }
    const checkBtn = e.target.closest("[data-ai-check]");
    if (checkBtn) {
      const pid = checkBtn.dataset.aiCheck;
      const orig = checkBtn.textContent;
      checkBtn.disabled = true;
      checkBtn.textContent = "检测中…";
      try {
        const rep = await api(`/ai-web/${encodeURIComponent(pid)}/check`, { method: "POST", body: "{}" });
        openAiWebCheckReport(rep);
        window.loadAiWebHub();
      } catch (err) {
        toast("检测失败：" + err.message, true);
      } finally {
        checkBtn.disabled = false;
        checkBtn.textContent = orig;
      }
      return;
    }
    const quickBtn = e.target.closest("[data-ai-quick-create]");
    if (quickBtn) {
      const plat = quickBtn.dataset.aiQuickCreate;
      quickBtn.disabled = true;
      try {
        const created = await api("/ai-web", {
          method: "POST",
          body: JSON.stringify({ platform: plat, fp_mode: "pure_native" }),
        });
        await refresh({ silent: true });
        await window.loadAiWebHub();
        toast(`已生成防封稳定窗口：${created.name || plat}`);
      } catch (err) {
        toast(err.message, true);
      } finally {
        quickBtn.disabled = false;
      }
      return;
    }

    const lockBtn = e.target.closest("[data-ai-toggle-iplock]");
    if (lockBtn) {
      const nextLock = lockBtn.dataset.locked !== "1";
      try {
        await api(`/ai-web/${lockBtn.dataset.aiToggleIplock}`, {
          method: "PATCH",
          body: JSON.stringify({ ip_lock: nextLock }),
        });
        toast(nextLock ? "已开启固定 IP 防跳锁（未绑代理或跳 IP 时阻止启动）" : "已关闭固定 IP 锁");
        window.loadAiWebHub();
      } catch (err) { toast(err.message, true); }
      return;
    }

    const hardenBtn = e.target.closest("[data-ai-harden]");
    if (hardenBtn) {
      hardenBtn.disabled = true;
      try {
        await api(`/ai-web/${hardenBtn.dataset.aiHarden}/harden`, { method: "POST", body: "{}" });
        await refresh({ silent: true });
        await window.loadAiWebHub();
        toast("已完成同宿主真机指纹、WebRTC 防泄露与时区对齐加固");
      } catch (err) {
        toast(err.message, true);
      } finally {
        hardenBtn.disabled = false;
      }
      return;
    }

    const fpBtn = e.target.closest("[data-ai-fp]");
    if (fpBtn) {
      openProfileModal(fpBtn.dataset.aiFp, { section: "profileFingerprint" });
      return;
    }

    const openBtn = e.target.closest("[data-ai-open]");
    if (openBtn) {
      await startProfile(openBtn.dataset.aiOpen);
      window.loadAiWebHub();
      return;
    }

    const stopBtn = e.target.closest("[data-ai-stop]");
    if (stopBtn) {
      await stopProfile(stopBtn.dataset.aiStop);
      window.loadAiWebHub();
      return;
    }

    const proxyBtn = e.target.closest("[data-ai-proxy]");
    if (proxyBtn) {
      openQuickProxyModal(proxyBtn.dataset.aiProxy, proxyBtn.dataset.seq || "");
      return;
    }

    const rmBtn = e.target.closest("[data-ai-remove]");
    if (rmBtn) {
      try {
        await api(`/ai-web/${rmBtn.dataset.aiRemove}`, { method: "DELETE" });
        await refresh({ silent: true });
        await window.loadAiWebHub();
        toast("已从防封列表移出");
      } catch (err) { toast(err.message, true); }
    }
  });

  setTimeout(refreshSideMemSummary, 800);
  if (state.page && state.page !== "windows" && state.page !== "home") {
    go(state.page);
  }
  setInterval(refreshSideMemSummary, 15000);
})();
