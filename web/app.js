/* 邻拾 · 邻里闲置免费领用 —— 前端体验 Demo（本地存储模拟数据） */
(function () {
  "use strict";

  const CATS = ["全部", "数码", "家居", "服饰", "母婴", "图书", "运动", "厨电", "其他"];
  const LS_KEY = "linshi.state.v1";

  /* ---------- seed data ---------- */
  const seedItems = [
    { id: "i1", name: "九成新蓝牙音箱 · JBL Go3", cat: "数码", emoji: "🔊", dist: 0.4, owner: "小夏", ago: "12分钟前", cond: "几乎全新", note: "搬家多出，充电线齐全，音质很顶。仅限自取，小区南门。", picks: 2 },
    { id: "i2", name: "宜家小边桌 白色", cat: "家居", emoji: "🪑", dist: 0.8, owner: "阿哲", ago: "30分钟前", cond: "轻微使用痕迹", note: "床头柜尺寸，稳固无晃动。可放绿植或书。", picks: 1 },
    { id: "i3", name: "儿童绘本一批（20本）", cat: "母婴", emoji: "📚", dist: 1.2, owner: "豆妈", ago: "1小时前", cond: "八成新", note: "娃长大看不了了，适合2-5岁，无涂画。", picks: 4 },
    { id: "i4", name: "小米电热水壶 1.7L", cat: "厨电", emoji: "🫖", dist: 0.6, owner: "老周", ago: "2小时前", cond: "功能完好", note: "换新了，这个还能用，烧水快。自取优先。", picks: 1 },
    { id: "i5", name: "瑜伽垫 + 砖 套装", cat: "运动", emoji: "🧘", dist: 1.5, owner: "Lynn", ago: "3小时前", cond: "九成新", note: "办了健身卡用不上了，防滑垫+两块砖。", picks: 3 },
    { id: "i6", name: "优衣库男款羽绒服 M码", cat: "服饰", emoji: "🧥", dist: 2.1, owner: "Ken", ago: "4小时前", cond: "无破损", note: "买大了一码，洗净晾干，冬天很暖。", picks: 5 },
    { id: "i7", name: "Kindle 电子书阅读器", cat: "数码", emoji: "📱", dist: 0.9, owner: "木木", ago: "5小时前", cond: "屏幕无划痕", note: "吃灰半年，电量正常，带原装保护套。", picks: 8 },
    { id: "i8", name: "多肉绿植 3盆", cat: "家居", emoji: "🪴", dist: 0.3, owner: "青子", ago: "昨天", cond: "健康", note: "阳台太挤分几盆，好养活，带陶盆。", picks: 2 },
    { id: "i9", name: "《三体》全集 三册", cat: "图书", emoji: "📖", dist: 1.7, owner: "阿哲", ago: "昨天", cond: "九成新", note: "重读完毕，无笔记无折角，科幻入门必备。", picks: 6 },
    { id: "i10", name: "婴儿手推车轮换件", cat: "母婴", emoji: "🍼", dist: 2.4, owner: "豆妈", ago: "2天前", cond: "完好", note: "备用轮组，通用款，需要的邻居自取。", picks: 0 }
  ];

  /* ---------- state ---------- */
  let state = load();
  function load() {
    try {
      const raw = localStorage.getItem(LS_KEY);
      if (raw) return Object.assign(defaults(), JSON.parse(raw));
    } catch (e) {}
    return defaults();
  }
  function defaults() {
    return {
      user: { name: "邻友" + Math.floor(Math.random() * 900 + 100), phone: "", subscribed: false },
      items: seedItems.slice(),
      claims: [],       // ids claimed
      posted: [],       // ids posted by me
      wishlist: [
        { kw: "Kindle 电子书", cat: "数码", on: true },
        { kw: "儿童玩具", cat: "母婴", on: false }
      ]
    };
  }
  function save() {
    try { localStorage.setItem(LS_KEY, JSON.stringify(state)); } catch (e) {}
  }

  /* ---------- 双模式：live=自托管后端共享数据，demo=本地演示 ---------- */
  let MODE = "demo";
  let TOKEN = "";
  try { TOKEN = localStorage.getItem("linshi.token") || ""; } catch (e) {}
  async function api(path, opts) {
    opts = opts || {};
    const headers = { "Content-Type": "application/json" };
    if (TOKEN) headers["Authorization"] = "Bearer " + TOKEN;
    const r = await fetch(path, { method: opts.method || "GET", headers, body: opts.body ? JSON.stringify(opts.body) : undefined });
    const data = await r.json().catch(() => ({}));
    return { status: r.status, data };
  }
  async function boot() {
    try {
      let r = await fetch("/api/healthz", { method: "GET" });
      if (!r.ok) r = await fetch("/healthz", { method: "GET" });
      if (r.ok) MODE = "live";
    } catch (e) { MODE = "demo"; }
    if (MODE === "live") await loadLive();
    render();
  }
  async function loadLive() {
    // 当前登录态
    try {
      const m = await api("/api/me");
      if (m.status === 200) { state.user = Object.assign(state.user, m.data.user, { logged: true }); state.user.subscribed = m.data.user.plan === "plus"; }
      else { state.user.logged = false; }
    } catch (e) { state.user.logged = false; }
    // 附近物品
    try { const d = await api("/api/items"); if (d.data.items) state.items = d.data.items; } catch (e) {}
    // 想要清单
    if (state.user.logged) { try { const w = await api("/api/wishlist"); if (w.data.items) state.wishlist = w.data.items; } catch (e) {} }
  }
  async function reloadFeed() { await loadLive(); render(); }

  /* ---------- router ---------- */
  function parseHash() {
    const h = (location.hash || "").replace(/^#\/?/, "");
    if (!h) return null;
    const [name, id] = h.split("/");
    if (["feed", "wish", "post", "profile"].includes(name)) return { name, params: id ? { id } : {} };
    if (name === "detail" && id) return { name: "detail", params: { id } };
    return null;
  }
  let view = parseHash() || { name: "feed", params: {} };
  let filterCat = "全部";
  let query = "";

  window.addEventListener("hashchange", () => { const v = parseHash(); if (v) { view = v; render(); $app.scrollTop = 0; } });

  const $app = document.getElementById("app");
  const $top = document.getElementById("topbar");
  const $tab = document.getElementById("tabbar");

  function go(name, params) {
    view = { name, params: params || {} };
    const target = name === "detail" && params && params.id ? "#/detail/" + params.id : "#/" + name;
    if (location.hash !== target) { location.hash = target; }
    render();
    $app.scrollTop = 0;
  }

  /* ---------- helpers ---------- */
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const byId = (id) => state.items.find((x) => x.id === id);
  const isClaimed = (id) => state.claims.includes(id) || !!(byId(id) && byId(id).claimedByMe);
  const mine = (id) => state.posted.includes(id);

  function toast(msg) {
    const r = document.getElementById("toastRoot");
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    r.appendChild(el);
    setTimeout(() => { el.style.opacity = "0"; el.style.transition = "opacity .3s"; }, 1800);
    setTimeout(() => el.remove(), 2200);
  }

  /* ---------- topbar ---------- */
  function renderTopbar() {
    if (view.name === "feed") {
      $top.innerHTML = `
        <div class="toprow">
          <div class="brand">
            <div class="logo">邻</div>
            <div><h1>邻拾</h1><div class="sub">身边闲置 · 免费流转</div></div>
          </div>
          <span class="loc">📍 阳光花园 <span class="chev">▾</span></span>
        </div>
        <div class="search">🔍 <input id="q" placeholder="搜搜附近有没有你想要的闲置" value="${esc(query)}" /></div>`;
      const q = document.getElementById("q");
      q.addEventListener("input", (e) => { query = e.target.value; renderFeedBody(); });
    } else if (view.name === "detail") {
      $top.innerHTML = `<button class="back" id="back">‹ 返回</button>`;
      document.getElementById("back").onclick = () => go("feed");
    } else {
      const titles = { post: "发布闲置", wish: "我的想要清单", profile: "我的" };
      $top.innerHTML = `<div class="brand"><div class="logo">邻</div><div><h1>${titles[view.name] || "邻拾"}</h1><div class="sub">${subTitle(view.name)}</div></div></div>`;
    }
  }
  function subTitle(n) {
    if (n === "wish") return state.user.subscribed ? "已解锁实时推送" : "订阅后第一时间收到匹配";
    if (n === "profile") return state.user.subscribed ? "黄金会员 · 畅享推送" : "免费发布 · 免费领用";
    if (n === "post") return "把闲置挂出来，让需要的人免费领走";
    return "";
  }

  /* ---------- tabbar ---------- */
  function renderTabbar() {
    const tabs = [
      { n: "feed", ico: "🏘️", label: "附近" },
      { n: "wish", ico: "❤️", label: "想要" },
      { n: "post", ico: "＋", label: "发布", post: true },
      { n: "profile", ico: "👤", label: "我的" }
    ];
    const active = view.name === "detail" ? "feed" : view.name;
    $tab.innerHTML = tabs.map((t) => `
      <div class="tab ${t.post ? "post" : ""} ${active === t.n ? "on" : ""}" data-go="${t.n}">
        <div class="ico">${t.ico}</div>${t.post ? "" : `<div>${t.label}</div>`}
      </div>`).join("");
    $tab.querySelectorAll("[data-go]").forEach((el) => (el.onclick = () => go(el.dataset.go)));
  }

  /* ================= VIEWS ================= */

  function render() {
    renderTopbar();
    renderTabbar();
    if (view.name === "feed") renderFeed();
    else if (view.name === "detail") renderDetail(view.params.id);
    else if (view.name === "post") renderPost();
    else if (view.name === "wish") renderWish();
    else if (view.name === "profile") renderProfile();
  }

  /* ---------- feed ---------- */
  function renderFeed() {
    $app.innerHTML = `
      <div class="chips" id="chips"></div>
      <div id="feedBody"></div>`;
    renderChips();
    renderFeedBody();
  }
  function renderChips() {
    const c = document.getElementById("chips");
    c.innerHTML = CATS.map((x) => `<div class="chip ${x === filterCat ? "on" : ""}" data-c="${x}">${x}</div>`).join("");
    c.querySelectorAll("[data-c]").forEach((el) => (el.onclick = () => { filterCat = el.dataset.c; renderChips(); renderFeedBody(); }));
  }
  function feedItems() {
    return state.items.filter((it) => {
      if (filterCat !== "全部" && it.cat !== filterCat) return false;
      if (query && !(it.name + it.cat + it.note).toLowerCase().includes(query.toLowerCase())) return false;
      return true;
    });
  }
  function renderFeedBody() {
    const body = document.getElementById("feedBody");
    if (!body) return;
    const list = feedItems();
    const banner = !state.user.subscribed ? `
      <div class="banner" id="upBanner">
        <div>⭐</div>
        <div><div class="bt">订阅想要清单 · ¥9.9/月</div><div class="bs">上新第一时间推送，别再错过心头好</div></div>
        <div class="go">立即开通</div>
      </div>` : "";

    let html = banner + steps();
    if (!list.length) {
      html += emptyBlock("🔍", "这个分类暂时没有闲置", "换个分类看看，或发布你的第一件闲置");
    } else {
      html += `<div class="grid">` + list.map(card).join("") + `</div>`;
    }
    body.innerHTML = html;
    body.querySelectorAll(".card").forEach((el) => (el.onclick = () => go("detail", { id: el.dataset.id })));
    const ub = document.getElementById("upBanner");
    if (ub) ub.onclick = openSubscribe;
  }
  function card(it) {
    const claimed = isClaimed(it.id);
    return `<div class="card" data-id="${it.id}">
      <div class="thumb" style="background:${tint(it.cat)}">
        ${it.emoji}
        <span class="free-tag">免费领</span>
        ${it.picks === 0 && it.cat ? "" : ""}
        ${!claimed ? `<span class="new-tag">${it.ago}</span>` : ""}
      </div>
      <div class="meta">
        <div class="name">${esc(it.name)}</div>
        <div class="foot">
          <span class="dot">📍 ${it.dist}km</span>
          <span class="dot">${claimed ? "✅ 已领取" : "👀 想要 " + it.picks}</span>
        </div>
      </div>
    </div>`;
  }
  function steps() {
    return `<div class="sec" style="padding-top:0"><div class="sec-title">怎么玩？</div>
      <div class="steps">
        <div class="step"><div class="n">1</div><small>看到喜欢的<br/>点进去</small></div>
        <div class="step"><div class="n">2</div><small>免费申请<br/>联系邻居</small></div>
        <div class="step"><div class="n">3</div><small>约自取点<br/>把闲置带走</small></div>
        <div class="step"><div class="n">4</div><small>订阅想要<br/>上新秒推送</small></div>
      </div></div>`;
  }

  /* ---------- detail ---------- */
  function renderDetail(id) {
    const it = byId(id);
    if (!it) { go("feed"); return; }
    const claimed = isClaimed(it.id);
    $app.innerHTML = `
      <div style="position:relative;min-height:100%">
        <div class="hero" style="background:${tint(it.cat)}">${it.emoji}</div>
        <div class="sec">
          <span class="free-tag" style="position:static;display:inline-block">🎁 免费领取 · ¥0</span>
          <h2 style="margin:10px 0 4px;font-size:calc(21px * var(--site-type));line-height:1.3">${esc(it.name)}</h2>
          <div class="pillrow">
            <span class="pill">${it.cat}</span>
            <span class="pill">📍 ${it.dist}km</span>
            <span class="pill">🕑 ${it.ago}</span>
            <span class="pill">成色：${it.cond}</span>
          </div>
          <p style="margin:14px 0;color:var(--site-fg);line-height:1.7;font-size:calc(14.5px * var(--site-type))">${esc(it.note)}</p>

          <div class="owner">
            <div class="avatar">${esc(it.owner[0])}</div>
            <div style="flex:1"><b>${esc(it.owner)}</b><div style="font-size:12px;color:var(--site-muted)">阳光花园 · 邻里信用良好 · 常免费分享</div></div>
            <span class="pill">自取优先</span>
          </div>

          <div style="margin-top:14px;background:var(--accent-soft);border-radius:var(--site-radius);padding:12px 14px;font-size:13px;color:var(--accent-ink);line-height:1.6">
            ♻️ 邻拾承诺：物品流转全程 <b>0 费用</b>。我们只为你想要的那件事，提供订阅推送服务。
          </div>
        </div>
        <div style="height:96px"></div>
        <div class="actions">
          ${claimed
            ? `<button class="btn primary" disabled style="opacity:.75">✅ 已申请领取 · 等待邻居确认</button>`
            : `<button class="btn ghost" style="flex:0 0 auto;width:auto;padding-left:18px;padding-right:18px" id="chat">💬 联系</button>
               <button class="btn primary" style="flex:1" id="claim">免费领取</button>`}
        </div>
      </div>`;
    const c = document.getElementById("claim");
    if (c) c.onclick = async () => {
      if (MODE === "live") {
        if (!state.user.logged) { toast("请先在「我的」登录再领取"); go("profile"); return; }
        const r = await api("/api/items/" + (it.rawId || it.id) + "/claim", { method: "POST" });
        if (r.status >= 400) { toast((r.data && r.data.error) || "领取失败"); return; }
        toast(r.data.msg || "领取申请已发送 🎉"); await reloadFeed(); return;
      }
      state.claims.push(it.id);
      it.picks += 1; save();
      toast("已提交领取申请，去「我的」查看 🎉");
      render();
    };
    const ch = document.getElementById("chat");
    if (ch) ch.onclick = () => toast("站内消息即将上线，先用「免费领取」联系邻居");
  }

  /* ---------- post ---------- */
  let postEmoji = "📦";
  function renderPost() {
    const emojis = ["📦", "🔊", "🪑", "👕", "🧸", "📚", "🫖", "🧘", "🪴", "📱", "🧥", "🍼"];
    $app.innerHTML = `
      <div class="sec">
        <div class="field">
          <label>选一个代表它的图标（示意）</label>
          <div class="emoji-picker" id="picker">${emojis.map((e) => `<div class="e ${e === postEmoji ? "on" : ""}" data-e="${e}">${e}</div>`).join("")}</div>
        </div>
        <div class="field">
          <label>物品标题</label>
          <input id="pname" placeholder="例：九成新蓝牙音箱 · JBL Go3" maxlength="30" />
        </div>
        <div class="field">
          <label>分类</label>
          <select id="pcat">${CATS.filter((c) => c !== "全部").map((c) => `<option>${c}</option>`).join("")}</select>
        </div>
        <div class="field">
          <label>成色</label>
          <select id="pcond"><option>几乎全新</option><option>九成新</option><option>八成新</option><option>功能完好</option><option>有使用痕迹</option></select>
        </div>
        <div class="field">
          <label>描述（为什么免费送、注意事项）</label>
          <textarea id="pnote" placeholder="搬家多出、充电线齐全，仅限自取…" maxlength="160"></textarea>
        </div>
        <div class="field">
          <label>取物地点</label>
          <input id="ploc" value="📍 阳光花园" />
        </div>
        <button class="btn primary block" id="publish">🎁 免费发布</button>
        <p class="fine">发布即表示物品可免费被邻里领走，邻拾不收取任何交易费用。</p>
      </div>`;
    document.getElementById("picker").querySelectorAll("[data-e]").forEach((el) => {
      el.onclick = () => { postEmoji = el.dataset.e; document.querySelectorAll("#picker .e").forEach((x) => x.classList.remove("on")); el.classList.add("on"); };
    });
    document.getElementById("publish").onclick = async () => {
      const name = document.getElementById("pname").value.trim();
      if (!name) { toast("先写个标题吧 ✍️"); return; }
      if (MODE === "live") {
        if (!state.user.logged) { toast("请先在「我的」登录后再发布"); go("profile"); return; }
        const payload = { name, cat: document.getElementById("pcat").value, cond: document.getElementById("pcond").value, emoji: postEmoji, note: document.getElementById("pnote").value.trim(), loc: document.getElementById("ploc").value.trim() };
        const r = await api("/api/items", { method: "POST", body: payload });
        if (r.status >= 400) { toast((r.data && r.data.error) || "发布失败"); return; }
        toast("发布成功！已挂上附近 🎉"); await reloadFeed(); go("detail", { id: r.data.item.id }); return;
      }
      const it = {
        id: "u" + Date.now(), name, cat: document.getElementById("pcat").value,
        emoji: postEmoji, dist: 0.1, owner: state.user.name, ago: "刚刚",
        cond: document.getElementById("pcond").value, note: document.getElementById("pnote").value.trim() || "待领取",
        picks: 0
      };
      state.items.unshift(it); state.posted.push(it.id); save();
      toast("发布成功！你的闲置已挂上附近 🎉");
      go("detail", { id: it.id });
    };
  }

  /* ---------- wish / wishlist ---------- */
  function renderWish() {
    const subscribed = state.user.subscribed;
    const top = subscribed ? subscribedHeader() : lockedHeader();
    const rows = state.wishlist.map((w, i) => `
      <div class="wish">
        <div style="flex:1"><div class="kw">${esc(w.kw)}</div><small style="color:var(--site-muted);font-size:12px">分类：${w.cat}</small></div>
        <span class="cnt">${subscribed ? (w.on ? "🔔 已推送 " + (w.on ? 2 : 0) : "已暂停") : "🔒"}</span>
        <div class="switch ${w.on ? "on" : ""}" data-i="${i}" style="${subscribed ? "" : "opacity:.5"}"></div>
      </div>`).join("");

    $app.innerHTML = `
      ${top}
      <div class="sec" style="padding-top:0">
        <div class="sec-title">我的想要清单 <button class="btn sm ghost" id="addw">＋ 添加想要</button></div>
        <div class="sec-sub">挂上你一直在找的东西，${subscribed ? "有人免费送时，第一时间通知你。" : "订阅后可开启实时推送。"}</div>
        <div style="height:12px"></div>
        ${rows || emptyBlock("🧾", "还没有想要的东西", "添加关键词，让闲置主动来找你")}
      </div>`;

    document.getElementById("addw").onclick = addWish;
    if (subscribed) {
      $app.querySelectorAll(".switch[data-i]").forEach((el) => {
        el.onclick = () => { const i = +el.dataset.i; state.wishlist[i].on = !state.wishlist[i].on; save(); render(); };
      });
    } else {
      $app.querySelectorAll(".switch[data-i]").forEach((el) => (el.onclick = openSubscribe));
    }
  }
  function lockedHeader() {
    return `<div class="sec" style="padding-top:6px;padding-bottom:6px">
      <div class="lock-card">
        <div class="lock">🔒</div>
        <h3>解锁想要清单的实时推送</h3>
        <p>免费浏览、发布、领取永久 ¥0。<br/>订阅后，匹配到你想要的闲置上新，会第一时间推送给你，不再错过。</p>
        <button class="btn gold block" id="openSub">开通订阅 · ¥9.9 / 月</button>
      </div>
    </div>`;
  }
  function subscribedHeader() {
    return `<div class="sec" style="padding-top:6px;padding-bottom:6px">
      <div class="banner" style="margin:0;background:linear-gradient(120deg,#e9c15a,var(--gold));color:#3a2a05">
        <div>⭐</div><div><div class="bt">订阅已生效</div><div class="bs">到 2027-01-17 · 匹配闲置将实时推送</div></div>
      </div>
    </div>`;
  }
  async function addWish() {
    if (!state.user.subscribed && MODE === "demo") { openSubscribe(); return; }
    if (MODE === "live" && !state.user.logged) { toast("请先登录"); go("profile"); return; }
    const kw = prompt("你想要什么？例：Kindle / 婴儿床 / 台灯");
    if (!kw || !kw.trim()) return;
    if (MODE === "live") {
      const r = await api("/api/wishlist", { method: "POST", body: { kw: kw.trim(), cat: "全部" } });
      if (r.status >= 400) { toast((r.data && r.data.error) || "添加失败"); return; }
      toast("已加入想要清单 🔔"); await reloadFeed(); return;
    }
    state.wishlist.unshift({ kw: kw.trim(), cat: "全部", on: true }); save();
    toast("已加入想要清单，匹配到就推送 🔔");
    render();
  }

  /* ---------- profile ---------- */
  function renderProfile() {
    const u = state.user;
    // 自托管且未登录 → 显示登录/注册
    if (MODE === "live" && !u.logged) {
      $app.innerHTML = `
        <div class="sec">
          <div class="lock-card" style="background:linear-gradient(160deg,var(--accent-soft),var(--site-surface));border-color:var(--site-border)">
            <div class="lock">👋</div>
            <h3>登录 / 注册 邻拾</h3>
            <p>用手机号注册，即可发布闲置、免费领取、管理想要清单。<br/>物品流转全程免费。</p>
          </div>
          <div style="height:14px"></div>
          <div class="field"><label>手机号</label><input id="lgPhone" placeholder="11 位手机号" inputmode="numeric" maxlength="11" /></div>
          <div class="field"><label>密码（至少 6 位）</label><input id="lgPw" type="password" placeholder="设置一个密码" /></div>
          <div class="field" id="nameField" hidden><label>昵称（可选）</label><input id="lgName" placeholder="怎么称呼你" maxlength="20" /></div>
          <button class="btn primary block" id="btnLogin">登录</button>
          <div style="height:10px"></div>
          <button class="btn ghost block" id="btnReg">注册新账号</button>
          <p class="fine">首次使用点「注册新账号」。演示环境可用手机号+密码直接注册。</p>
        </div>`;
      const doAuth = async (mode) => {
        const phone = document.getElementById("lgPhone").value.trim();
        const password = document.getElementById("lgPw").value;
        const name = document.getElementById("lgName") ? document.getElementById("lgName").value.trim() : "";
        const r = await api("/api/" + mode, { method: "POST", body: { phone, password, name } });
        if (r.status >= 400) { toast((r.data && r.data.error) || "操作失败"); return; }
        TOKEN = r.data.token; try { localStorage.setItem("linshi.token", TOKEN); } catch (e) {}
        toast(mode === "login" ? "欢迎回来 👋" : "注册成功 🎉");
        await reloadFeed(); go("profile");
      };
      document.getElementById("btnLogin").onclick = () => doAuth("login");
      document.getElementById("btnReg").onclick = () => {
        const nf = document.getElementById("nameField");
        if (nf.hidden) { nf.hidden = false; document.getElementById("btnReg").textContent = "确认注册"; return; }
        doAuth("register");
      };
      return;
    }
    const isLive = MODE === "live";
    $app.innerHTML = `
      <div class="sec">
        <div class="pf-head">
          <div class="avatar" style="width:56px;height:56px;font-size:22px">${esc(u.name[0])}</div>
          <div style="flex:1">
            <div style="font-size:calc(18px * var(--site-type));font-weight:800">${esc(u.name)}</div>
            <div style="margin-top:4px"><span class="sub-badge ${u.subscribed ? "on" : "off"}">${u.subscribed ? "⭐ 黄金会员" : (isLive ? "已登录 · 免费版" : "普通用户")}</span></div>
          </div>
          ${!u.subscribed ? `<button class="btn sm gold" id="pSub">¥9.9 订阅</button>` : ""}
        </div>
      </div>
      <div class="sec" style="padding-top:0">
        <div class="list-row" id="rPosts"><div class="li-ico">📦</div><div class="li-txt"><b>我发布的闲置</b><small>${isLive ? "在附近列表中" : state.posted.length + " 件"}</small></div><span class="chev">›</span></div>
        <div class="list-row" id="rClaims"><div class="li-ico">🎁</div><div class="li-txt"><b>我领取的</b><small>${isLive ? "已申请的领取" : state.claims.length + " 件"}</small></div><span class="chev">›</span></div>
        <div class="list-row" id="rWish"><div class="li-ico">❤️</div><div class="li-txt"><b>我的想要清单</b><small>${state.wishlist.length} 个关键词</small></div><span class="chev">›</span></div>
        <div class="list-row" id="rSub"><div class="li-ico">⭐</div><div class="li-txt"><b>${u.subscribed ? "订阅管理" : "开通想要推送订阅"}</b><small>${u.subscribed ? "到期前自动提醒，可随时取消" : "¥9.9/月 · 匹配闲置实时推送"}</small></div><span class="chev">›</span></div>
        <div class="list-row" id="rRule"><div class="li-ico">♻️</div><div class="li-txt"><b>邻拾规则</b><small>为什么领东西是免费的？</small></div><span class="chev">›</span></div>
        ${isLive
          ? `<div class="list-row" id="rLogout"><div class="li-ico">🚪</div><div class="li-txt"><b>退出登录</b><small>切换账号</small></div><span class="chev">›</span></div>`
          : `<div class="list-row" id="rLogout"><div class="li-ico">🔄</div><div class="li-txt"><b>重置演示数据</b><small>清空本机体验记录，恢复初始</small></div><span class="chev">›</span></div>`}
      </div>`;
    const ps = document.getElementById("pSub"); if (ps) ps.onclick = openSubscribe;
    document.getElementById("rPosts").onclick = () => toast(isLive ? "你发布的闲置见附近列表" : "你已发布 " + state.posted.length + " 件（Demo）");
    document.getElementById("rClaims").onclick = () => toast(isLive ? "你已提交领取申请，等待邻居确认" : "你领取了 " + state.claims.length + " 件（Demo）");
    document.getElementById("rWish").onclick = () => go("wish");
    document.getElementById("rSub").onclick = () => { if (!u.subscribed) openSubscribe(); else toast("到期：2027-01-17 · 可随时取消"); };
    document.getElementById("rRule").onclick = () => showRules();
    document.getElementById("rLogout").onclick = async () => {
      if (isLive) { TOKEN = ""; try { localStorage.removeItem("linshi.token"); } catch (e) {} state.user.logged = false; toast("已退出"); await reloadFeed(); go("profile"); return; }
      localStorage.removeItem(LS_KEY); state = defaults(); toast("已重置"); go("feed");
    };
  }

  /* ---------- subscribe modal ---------- */
  function openSubscribe() {
    const m = document.getElementById("modalRoot");
    m.hidden = false;
    m.innerHTML = `<div class="scrim" id="scrim"></div>
      <div class="sheet" role="dialog" aria-modal="true">
        <div class="x" id="closeSub">✕</div>
        <h2>订阅「想要清单」实时推送</h2>
        <div style="color:var(--site-muted);font-size:13px">物品流转永远免费，你只为「第一时间知道」付费。</div>
        <div class="price-row"><span class="cur">¥</span><span class="amt">9.9</span><span class="per">/ 月</span></div>
        <div class="benefits">
          <div class="benefit"><div class="b">✓</div><div>想要的闲置<b>上新秒推送</b>，抢占领取先机，不再刷到才发现</div></div>
          <div class="benefit"><div class="b">✓</div><div>按你的关键词<b>智能匹配</b>附近小区，过滤无关内容</div></div>
          <div class="benefit"><div class="b">✓</div><div>订阅用户<b>优先联系</b>发布者，领取成功率更高</div></div>
          <div class="benefit"><div class="b">✓</div><div>随时取消，取消后仍可免费发布与领取</div></div>
        </div>
        <button class="btn gold block" id="payNow">立即订阅 · ¥9.9 / 月</button>
        <div class="trust"><span>🔒 安全支付</span><span>🚫 无隐藏费用</span><span>↩️ 随时取消</span></div>
        <p class="fine">本 Demo 不产生真实扣款。上线时接入微信支付/支付宝商户完成真实订阅与到期管理。</p>
      </div>`;
    document.getElementById("scrim").onclick = closeSubscribe;
    document.getElementById("closeSub").onclick = closeSubscribe;
    document.getElementById("payNow").onclick = async () => {
      if (MODE === "live") {
        if (!state.user.logged) { closeSubscribe(); toast("请先登录"); go("profile"); return; }
        const r = await api("/api/subscribe", { method: "POST" });
        if (r.status === 402) { toast("当前为免费阶段：需办理经营资质+支付商户后开启订阅"); return; }
        if (r.status >= 400) { toast((r.data && r.data.error) || "订阅失败"); return; }
        state.user.subscribed = true; save(); closeSubscribe();
        toast("🎉 订阅成功，实时推送已开启"); await reloadFeed(); go("wish"); return;
      }
      state.user.subscribed = true;
      state.wishlist.forEach((w) => (w.on = true));
      save(); closeSubscribe();
      toast("🎉 订阅成功，想要清单已开启实时推送");
      go("wish");
    };
  }
  function closeSubscribe() { document.getElementById("modalRoot").hidden = true; document.getElementById("modalRoot").innerHTML = ""; }

  function showRules() {
    const m = document.getElementById("modalRoot");
    m.hidden = false;
    m.innerHTML = `<div class="scrim" id="scrim"></div>
      <div class="sheet" role="dialog" aria-modal="true">
        <div class="x" id="c2">✕</div>
        <h2>为什么领东西是免费的？</h2>
        <div style="font-size:14px;line-height:1.8;color:var(--site-fg);margin-top:8px">
          <p>邻拾想让闲置在邻里之间自由流转，减少浪费。<b>发布、浏览、领取物品全程 ¥0</b>，我们不抽佣、不收费。</p>
          <p>我们唯一的收费点是「想要清单订阅」（¥9.9/月）—— 它买的是<b>及时与匹配</b>：别人免费送了你正好想要的东西，第一时间通知你。</p>
          <p style="color:var(--site-muted);font-size:13px">安全提示：请当面自取、确认物品状况；平台不介入物品质量纠纷。</p>
        </div>
        <button class="btn ghost block" id="c3">我知道了</button>
      </div>`;
    document.getElementById("scrim").onclick = () => { m.hidden = true; m.innerHTML = ""; };
    document.getElementById("c2").onclick = document.getElementById("scrim").onclick;
    document.getElementById("c3").onclick = document.getElementById("scrim").onclick;
  }

  /* ---------- shared bits ---------- */
  function tint(cat) {
    const map = { "数码": "#e7f0ff", "家居": "#efe7ff", "服饰": "#ffe9f0", "母婴": "#fff2df", "图书": "#e3f6ea", "运动": "#dff4ff", "厨电": "#ffefe6", "其他": "#f0f0ea" };
    return map[cat] || "#f0f0ea";
  }
  function emptyBlock(icon, title, sub) {
    return `<div class="empty"><div class="e">${icon}</div><p><b>${title}</b><br/><span style="font-size:12.5px">${sub}</span></p></div>`;
  }

  /* ---------- boot ---------- */
  boot();
})();
