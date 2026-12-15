(() => {
  "use strict";

  const C = window.KW_CONFIG;
  const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, {
    auth: { persistSession: true, autoRefreshToken: true }
  });

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));
  const fmtPrice = (p) => (p === null || p === undefined ? "—" : Number(p).toLocaleString("ar-EG") + " ج.م");
  const fmtDate = (d) => new Date(d).toLocaleDateString("ar-EG", { year: "numeric", month: "short", day: "numeric" });
  const ageFrom = (d) => {
    if (!d) return null;
    const b = new Date(d), n = new Date();
    let a = n.getFullYear() - b.getFullYear();
    if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) a--;
    return a;
  };
  const distKm = (a, b) => {
    const R = 6371, toRad = (x) => (x * Math.PI) / 180;
    const dLat = toRad(b.lat - a.lat), dLng = toRad(b.lng - a.lng);
    const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(h));
  };
  const waLink = (phone) => {
    let p = String(phone).replace(/\D/g, "");
    if (p.startsWith("0")) p = "20" + p.slice(1);
    return "https://wa.me/" + p;
  };

  const state = {
    user: null,
    profile: null,
    listings: [],
    myPos: null,
    category: "",
    sort: "newest",
    search: "",
    currentRequest: null,
    chatSub: null
  };

  // ===== سجل النشاط =====
  async function logActivity(action, details = {}) {
    if (!state.user) return;
    try {
      await sb.from("activity_log").insert({ user_id: state.user.id, action, details });
    } catch (e) { /* السجل مش بيوقف الموقع */ }
  }

  // ===== تنقل الصفحات =====
  const PAGES = ["home", "new", "mine", "requests", "profile", "admin", "detail", "terms"];
  function visitorId() {
    try {
      let v = localStorage.getItem("kw_vid");
      if (!v) { v = crypto.randomUUID(); localStorage.setItem("kw_vid", v); }
      return v;
    } catch (e) { return "anon"; }
  }
  function trackVisit(path) {
    sb.from("site_visits").insert({
      visitor_id: visitorId(), path, user_id: state.user?.id || null
    }).then(() => {}, () => {});
  }

  function showPage(name) {
    if (name === "new" && !state.user) return openLogin();
    if (["new", "mine", "requests", "profile"].includes(name) && !state.user) return openLogin();
    if (name === "admin" && !state.profile?.is_admin) return;
    PAGES.forEach((p) => $("#page-" + p)?.classList.toggle("hidden", p !== name));
    $$(".nav-item").forEach((b) => b.classList.toggle("active", b.dataset.page === name));
    closeSidebar();
    trackVisit(name);
    window.scrollTo({ top: 0, behavior: "smooth" });
    if (name === "home") loadListings();
    if (name === "mine") loadMine();
    if (name === "requests") loadRequests();
    if (name === "profile") fillProfile();
    if (name === "admin") loadAdmin();
    if (name === "terms") renderTerms($("#termsBody"));
  }

  function openSidebar() { $("#sidebar").classList.add("open"); $("#backdrop").classList.add("show"); }
  function closeSidebar() { $("#sidebar").classList.remove("open"); $("#backdrop").classList.remove("show"); }

  // ===== شروط الاستخدام =====
  function renderTerms(el) {
    el.innerHTML = `
      <p><strong>آخر تحديث:</strong> ${esc(C.TERMS_VERSION)}</p>
      <ol>
        <li>روبابيكيا منصة وسيطة بتتيح للأعضاء نشر إعلانات بيع وشراء وتبادل. الموقع مش طرف في أي صفقة بين الأعضاء.</li>
        <li>لازم يكون عمرك 18 سنة أو أكتر، وتدخل بيانات صحيحة (الاسم ورقم الموبايل وتاريخ الميلاد).</li>
        <li>كل إعلان بيتراجع من إدارة الموقع قبل ما يظهر للناس. ممنوع نشر أي حاجة مخالفة للقانون المصري أو مزيفة أو مسروقة.</li>
        <li>التواصل بيبدأ برسايل داخل الموقع. رقم الواتس بيظهر بعد ما الإدارة توافق على الطلب.</li>
        <li>الموقع بيسجل نشاط الأعضاء (تسجيل الدخول، الإعلانات، الطلبات، الرسايل) والإدارة بتشوف السجل ده.</li>
        <li>الإدارة ليها حق تحذف أي إعلان أو توقف أي حساب بيخالف الشروط، من غير إشعار مسبق في الحالات دي.</li>
        <li>المعاملات والدفع وتسليم الحاجة بتتم بين الطرفين على مسؤوليتهم. اتفق على التفاصيل وافحص الحاجة قبل ما تدفع.</li>
        <li>بياناتك بتتستخدم بس للتشغيل والتواصل، ومش بتتباع لطرف تالت.</li>
        <li>أي استخدام مخالف للشروط ممكن يوقف الحساب.</li>
      </ol>
      <p class="hint">لو عايز تعدّل الشروط دي، غيّر نص الشروط ورقم النسخة في ملف config.js.</p>`;
  }

  function openTermsModal() {
    renderTerms($("#termsModalBody"));
    $("#termsModal").classList.add("show");
  }
  function closeTermsModal() { $("#termsModal").classList.remove("show"); }

  // ===== تسجيل الدخول =====
  async function openLogin() {
    const { error } = await sb.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: window.location.origin + window.location.pathname }
    });
    if (error) alert("تعذّر تسجيل الدخول: " + error.message);
  }
  async function logout() {
    await logActivity("logout");
    await sb.auth.signOut();
    location.reload();
  }

  async function loadProfile() {
    const { data, error } = await sb.from("profiles").select("*").eq("id", state.user.id).maybeSingle();
    if (error) throw error;
    state.profile = data;
  }

  function refreshAuthUI() {
    const signedIn = !!state.user;
    $("#btnLogin").classList.toggle("hidden", signedIn);
    $("#btnLogout").classList.toggle("hidden", !signedIn);
    $("#btnNew").classList.toggle("hidden", !signedIn);
    $("#navAdmin").classList.toggle("hidden", !state.profile?.is_admin);
  }

  function profileIncomplete() {
    const p = state.profile;
    return !p || !p.phone || !p.birth_date || !p.full_name;
  }

  async function afterLogin() {
    await loadProfile();
    if (state.profile?.is_banned) {
      alert("الحساب ده موقوف من إدارة الموقع.");
      await sb.auth.signOut();
      location.reload();
      return;
    }
    refreshAuthUI();
    logActivity("login", { email: state.user.email });

    if (!state.profile?.terms_version || state.profile.terms_version !== C.TERMS_VERSION) {
      openTermsModal();
      return;
    }
    if (profileIncomplete()) openOnboard();
  }

  function openOnboard() {
    const f = $("#onboardForm");
    f.full_name.value = state.profile?.full_name || "";
    $("#onboardModal").classList.add("show");
  }

  // ===== الموافقة على الشروط =====
  $("#termsAccept").addEventListener("click", async () => {
    const { error } = await sb.from("profiles").update({
      terms_version: C.TERMS_VERSION,
      terms_accepted_at: new Date().toISOString()
    }).eq("id", state.user.id);
    if (error) return alert(error.message);
    await logActivity("accepted_terms", { version: C.TERMS_VERSION });
    await loadProfile();
    closeTermsModal();
    if (profileIncomplete()) openOnboard();
  });
  $("#termsDecline").addEventListener("click", async () => {
    closeTermsModal();
    await logActivity("declined_terms");
    await sb.auth.signOut();
    location.reload();
  });

  // ===== بيانات العضو (أول مرة وفي البروفايل) =====
  function validPhone(v) { return /^(\+20|0)?1[0125][0-9]{8}$/.test(v.replace(/\s|-/g, "")); }
  function normPhone(v) { return v.replace(/\s|-/g, ""); }
  function validBirth(v) {
    if (!v) return false;
    const a = ageFrom(v);
    return a !== null && a >= 18 && a <= 100;
  }

  $("#onboardForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const err = $("#onboardError");
    err.textContent = "";
    if (!validPhone(f.phone.value)) return (err.textContent = "رقم الموبايل مش صحيح.");
    if (!validBirth(f.birth_date.value)) return (err.textContent = "لازم يكون عمرك 18 سنة أو أكتر، وتاريخ الميلاد يكون صحيح.");
    const { error } = await sb.from("profiles").update({
      full_name: f.full_name.value.trim(),
      phone: normPhone(f.phone.value),
      birth_date: f.birth_date.value
    }).eq("id", state.user.id);
    if (error) return (err.textContent = error.message);
    await logActivity("profile_completed");
    await loadProfile();
    $("#onboardModal").classList.remove("show");
    showPage("home");
  });

  function fillProfile() {
    const p = state.profile || {};
    const f = $("#profileForm");
    f.full_name.value = p.full_name || "";
    f.email.value = p.email || state.user?.email || "";
    f.phone.value = p.phone || "";
    f.birth_date.value = p.birth_date || "";
    const a = ageFrom(p.birth_date);
    $("#ageHint").textContent = a !== null ? "عمرك: " + a + " سنة" : "";
  }

  $("#profileForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    $("#profileError").textContent = ""; $("#profileOk").textContent = "";
    if (!validPhone(f.phone.value)) return ($("#profileError").textContent = "رقم الموبايل مش صحيح.");
    if (!validBirth(f.birth_date.value)) return ($("#profileError").textContent = "لازم يكون عمرك 18 سنة أو أكتر.");
    const { error } = await sb.from("profiles").update({
      full_name: f.full_name.value.trim(),
      phone: normPhone(f.phone.value),
      birth_date: f.birth_date.value
    }).eq("id", state.user.id);
    if (error) return ($("#profileError").textContent = error.message);
    await logActivity("profile_updated");
    await loadProfile();
    fillProfile();
    $("#profileOk").textContent = "اتحفظت البيانات.";
  });

  // ===== الفئات والفرز =====
  function buildCategories() {
    const list = $("#catList");
    const sel = $("#categorySelect");
    list.innerHTML = `<button class="nav-item ${state.category === "" ? "active" : ""}" data-cat="">كل الفئات</button>` +
      C.CATEGORIES.map((c) => `<button class="nav-item ${state.category === c ? "active" : ""}" data-cat="${esc(c)}">${esc(c)}</button>`).join("");
    sel.innerHTML = C.CATEGORIES.map((c) => `<option value="${esc(c)}">${esc(c)}</option>`).join("");
    $("#maxImgs").textContent = C.MAX_IMAGES;
  }
  $("#catList").addEventListener("click", (e) => {
    const b = e.target.closest("[data-cat]");
    if (!b) return;
    state.category = b.dataset.cat;
    buildCategories();
    renderListings();
    closeSidebar();
  });

  $("#sortSelect").addEventListener("change", (e) => {
    state.sort = e.target.value;
    if (state.sort === "distance" && !state.myPos) askLocation();
    renderListings();
  });

  function askLocation() {
    if (!navigator.geolocation) { $("#geoHint").textContent = "المتصفح ده مش بيدعم الموقع."; return; }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        state.myPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        $("#geoHint").textContent = "تم تحديد موقعك.";
        renderListings();
      },
      () => { $("#geoHint").textContent = "مش قادر أحدد موقعك. اسمح بالموقع من المتصفح."; },
      { enableHighAccuracy: false, timeout: 10000 }
    );
  }

  $("#searchInput").addEventListener("input", (e) => {
    state.search = e.target.value.trim();
    renderListings();
  });

  // ===== الإعلانات =====
  async function loadListings() {
    const { data, error } = await sb.from("listings")
      .select("*")
      .eq("status", "approved")
      .order("created_at", { ascending: false })
      .limit(300);
    if (error) { $("#emptyMsg").textContent = "تعذّر تحميل الإعلانات: " + error.message; return; }
    state.listings = data || [];
    renderListings();
  }

  function sortedFiltered() {
    let arr = state.listings.slice();
    if (state.category) arr = arr.filter((l) => l.category === state.category);
    if (state.search) {
      const q = state.search.toLowerCase();
      arr = arr.filter((l) => (l.title + " " + (l.description || "") + " " + (l.area || "")).toLowerCase().includes(q));
    }
    switch (state.sort) {
      case "oldest": arr.sort((a, b) => new Date(a.created_at) - new Date(b.created_at)); break;
      case "price_asc": arr.sort((a, b) => (a.price ?? 0) - (b.price ?? 0)); break;
      case "price_desc": arr.sort((a, b) => (b.price ?? 0) - (a.price ?? 0)); break;
      case "distance":
        if (state.myPos) {
          arr = arr
            .map((l) => ({ l, d: l.lat != null ? distKm(state.myPos, { lat: l.lat, lng: l.lng }) : Infinity }))
            .sort((a, b) => a.d - b.d)
            .map((x) => ({ ...x.l, _d: x.d }));
        }
        break;
      default: arr.sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    }
    return arr;
  }

  function renderListings() {
    const arr = sortedFiltered();
    $("#emptyMsg").textContent = arr.length ? "" : "مفيش إعلانات مطابقة دلوقتي.";
    $("#listingGrid").innerHTML = arr.map((l) => {
      const img = l.images?.[0]
        ? `<img src="${esc(l.images[0])}" alt="${esc(l.title)}" loading="lazy" />`
        : `<div class="noimg">بدون صورة</div>`;
      const dist = l._d !== undefined && isFinite(l._d) ? `<span>${l._d.toFixed(1)} كم</span>` : "";
      return `
        <article class="card" data-id="${esc(l.id)}">
          ${img}
          <div class="body">
            <div class="price">${fmtPrice(l.price)}</div>
            <h4 class="title">${esc(l.title)}</h4>
            <div class="meta">
              <span class="tag ${l.condition === "used" ? "used" : ""}">${l.condition === "used" ? "مستعمل" : "جديد"}</span>
              <span>${esc(l.category)}</span>
              ${l.area ? `<span>${esc(l.area)}</span>` : ""}
              ${dist}
            </div>
          </div>
        </article>`;
    }).join("");
  }

  $("#listingGrid").addEventListener("click", (e) => {
    const card = e.target.closest("[data-id]");
    if (card) openDetail(card.dataset.id);
  });

  async function openDetail(id) {
    const { data: l, error } = await sb.from("listings").select("*").eq("id", id).maybeSingle();
    if (error || !l) return alert("الإعلان ده مش متاح.");
    PAGES.forEach((p) => $("#page-" + p)?.classList.toggle("hidden", p !== "detail"));
    $$(".nav-item").forEach((b) => b.classList.remove("active"));
    const { data: seller } = await sb.from("profiles").select("full_name").eq("id", l.user_id).maybeSingle();
    const mapLink = l.lat != null
      ? `<a class="btn ghost" target="_blank" rel="noopener" href="https://www.google.com/maps?q=${l.lat},${l.lng}">افتح في خرائط جوجل</a>`
      : "";
    const shareBtn = `<a class="btn ghost" target="_blank" rel="noopener" href="${esc(waShare)}">شارك على واتساب</a>`;
    const gallery = (l.images || []).map((u) => `<img src="${esc(u)}" alt="" />`).join("");
    const isMine = state.user && state.user.id === l.user_id;
    const shareUrl = location.origin + location.pathname + "#listing=" + l.id;
    const waShare = "https://wa.me/?text=" + encodeURIComponent(l.title + " - " + fmtPrice(l.price) + "\n" + shareUrl);
    document.title = l.title + " | روبابيكيا";
    sb.rpc("increment_listing_view", { lid: l.id }).then(() => {}, () => {});

    let contactBtn = "";
    if (!state.user) contactBtn = `<button class="btn" id="needLogin">سجل دخول عشان تتواصل</button>`;
    else if (isMine) contactBtn = `<p class="hint">ده إعلانك.</p>`;
    else contactBtn = `<button class="btn orange" id="askContact">طلب التواصل مع البائع</button>`;

    $("#detailBox").innerHTML = `
      ${gallery ? `<div class="gallery">${gallery}</div>` : ""}
      <div class="price">${fmtPrice(l.price)}</div>
      <h2>${esc(l.title)}</h2>
      <div class="meta">
        <span class="tag ${l.condition === "used" ? "used" : ""}">${l.condition === "used" ? "مستعمل" : "جديد"}</span>
        <span>${esc(l.category)}</span>
        ${l.area ? `<span>📍 ${esc(l.area)}</span>` : ""}
        <span>${fmtDate(l.created_at)}</span>
      </div>
      <p style="white-space:pre-wrap">${esc(l.description || "")}</p>
      <p class="hint">البايع: ${esc(seller?.full_name || "عضو")} · المشاهدات: ${(l.views || 0) + 1}</p>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px">${contactBtn}${mapLink}${shareBtn}
        <button class="btn ghost" data-back>رجوع</button>
      </div>
      <p class="ok" id="contactOk"></p>
      <p class="error" id="contactErr"></p>`;

    $("#detailBox").querySelector("[data-back]").onclick = () => showPage("home");
    const needLogin = $("#needLogin");
    if (needLogin) needLogin.onclick = openLogin;
    const askBtn = $("#askContact");
    if (askBtn) askBtn.onclick = () => requestContact(l);
    logActivity("viewed_listing", { listing_id: l.id });
  }

  async function requestContact(l) {
    if (profileIncomplete()) return openOnboard();
    const { error } = await sb.from("contact_requests").insert({
      listing_id: l.id, buyer_id: state.user.id, seller_id: l.user_id
    });
    if (error) {
      $("#contactErr").textContent = error.code === "23505"
        ? "إنت طلبت التواصل على الإعلان ده قبل كده."
        : "تعذّر إرسال الطلب: " + error.message;
      return;
    }
    $("#contactOk").textContent = "الطلب اتبعت. الإدارة هتراجعه وهتفتح المحادثة لما توافق.";
    $("#askContact").disabled = true;
    logActivity("contact_requested", { listing_id: l.id });
  }

  // ===== إضافة إعلان =====
  let pickedLoc = null;
  $("#useLocation").addEventListener("click", () => {
    if (!navigator.geolocation) return ($("#locStatus").textContent = "المتصفح مش بيدعم الموقع.");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        pickedLoc = { lat: pos.coords.latitude, lng: pos.coords.longitude };
        $("#locStatus").textContent = "تم تسجيل الموقع.";
      },
      () => ($("#locStatus").textContent = "اسمح بالموقع من المتصفح."),
      { timeout: 10000 }
    );
  });

  $("#listingForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = e.target;
    const err = $("#listingError"), ok = $("#listingOk"), btn = $("#listingSubmit");
    err.textContent = ""; ok.textContent = "";
    if (!state.user) return openLogin();
    if (profileIncomplete() || state.profile.terms_version !== C.TERMS_VERSION) {
      return (err.textContent = "كمّل بياناتك ووافق على الشروط الأول.");
    }
    const files = Array.from($("#imagesInput").files || []);
    if (files.length > C.MAX_IMAGES) return (err.textContent = `أقصى عدد صور ${C.MAX_IMAGES}.`);
    if (files.some((x) => x.size > C.MAX_IMAGE_MB * 1024 * 1024)) return (err.textContent = `كل صورة لازم تكون أقل من ${C.MAX_IMAGE_MB} ميجا.`);

    btn.disabled = true; btn.textContent = "جاري الإرسال...";
    try {
      const urls = [];
      for (const file of files) {
        const ext = (file.name.split(".").pop() || "jpg").toLowerCase().replace(/[^a-z0-9]/g, "");
        const path = `${state.user.id}/${crypto.randomUUID()}.${ext}`;
        const { error: upErr } = await sb.storage.from("listings").upload(path, file, { contentType: file.type });
        if (upErr) throw upErr;
        urls.push(sb.storage.from("listings").getPublicUrl(path).data.publicUrl);
      }
      const { data, error } = await sb.from("listings").insert({
        user_id: state.user.id,
        title: f.title.value.trim(),
        category: f.category.value,
        condition: f.condition.value,
        price: Number(f.price.value),
        area: f.area.value.trim(),
        description: f.description.value.trim(),
        lat: pickedLoc?.lat ?? null,
        lng: pickedLoc?.lng ?? null,
        images: urls,
        status: "pending"
      }).select("id").single();
      if (error) throw error;
      logActivity("listing_created", { listing_id: data.id, category: f.category.value });
      ok.textContent = "الإعلان اتبعت للمراجعة. هيظهر بعد موافقة الإدارة.";
      f.reset(); pickedLoc = null; $("#locStatus").textContent = "";
      $("#imagesInput").value = "";
    } catch (ex) {
      err.textContent = "حصلت مشكلة: " + (ex.message || ex);
    } finally {
      btn.disabled = false; btn.textContent = "إرسال للمراجعة";
    }
  });

  // ===== إعلاناتي =====
  const badge = (s) => {
    const map = { pending: ["b-pending", "قيد المراجعة"], approved: ["b-approved", "منشور"],
      rejected: ["b-rejected", "مرفوض"], removed: ["b-removed", "محذوف"] };
    const [c, t] = map[s] || ["", s];
    return `<span class="badge ${c}">${t}</span>`;
  };

  async function loadMine() {
    const { data, error } = await sb.from("listings").select("*")
      .eq("user_id", state.user.id).order("created_at", { ascending: false });
    if (error) return ($("#myListings").textContent = error.message);
    $("#myListings").innerHTML = (data || []).length ? `
      <table><thead><tr><th>الإعلان</th><th>السعر</th><th>الحالة</th><th>التاريخ</th></tr></thead><tbody>
      ${data.map((l) => `<tr>
        <td><a href="#" data-open="${esc(l.id)}">${esc(l.title)}</a>
          ${l.reject_reason ? `<div class="hint">سبب الرفض: ${esc(l.reject_reason)}</div>` : ""}</td>
        <td>${fmtPrice(l.price)}</td><td>${badge(l.status)}</td><td>${fmtDate(l.created_at)}</td></tr>`).join("")}
      </tbody></table>` : `<p class="hint">لسه ماتعملش إعلانات.</p>`;
  }
  $("#myListings").addEventListener("click", (e) => {
    const a = e.target.closest("[data-open]");
    if (a) { e.preventDefault(); openDetail(a.dataset.open); }
  });

  // ===== الطلبات والرسايل =====
  async function loadRequests() {
    const { data, error } = await sb.from("contact_requests")
      .select("id, status, created_at, buyer_id, seller_id, listing_id, listings(title)")
      .or(`buyer_id.eq.${state.user.id},seller_id.eq.${state.user.id}`)
      .order("created_at", { ascending: false });
    if (error) return ($("#requestList").textContent = error.message);
    if (!data?.length) { $("#requestList").innerHTML = `<p class="hint">مفيش طلبات تواصل لسه.</p>`; return; }
    $("#requestList").innerHTML = `<table><thead><tr><th>الإعلان</th><th>دوري</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${data.map((r) => {
        const role = r.buyer_id === state.user.id ? "مشتري" : "بايع";
        const openBtn = r.status === "approved" ? `<button class="btn" data-chat="${esc(r.id)}" data-title="${esc(r.listings?.title || "")}">فتح المحادثة</button>` : "";
        return `<tr><td>${esc(r.listings?.title || "إعلان محذوف")}</td><td>${role}</td><td>${badge(r.status === "approved" ? "approved" : r.status === "rejected" ? "rejected" : "pending")}</td><td>${openBtn}</td></tr>`;
      }).join("")}
      </tbody></table>`;
  }

  $("#requestList").addEventListener("click", (e) => {
    const b = e.target.closest("[data-chat]");
    if (b) openChat(b.dataset.chat, b.dataset.title);
  });

  async function openChat(requestId, title) {
    state.currentRequest = requestId;
    $("#chatPanel").classList.remove("hidden");
    $("#chatTitle").textContent = "محادثة: " + title;

    const { data: r } = await sb.from("contact_requests").select("buyer_id, seller_id").eq("id", requestId).maybeSingle();
    const otherId = r.buyer_id === state.user.id ? r.seller_id : r.buyer_id;
    const { data: other } = await sb.from("profiles").select("full_name, phone").eq("id", otherId).maybeSingle();
    const waBtn = other?.phone
      ? `<a class="btn orange" target="_blank" rel="noopener" href="${waLink(other.phone)}">واتس ${esc(other.full_name || "")}</a>`
      : "";
    document.getElementById("waRow")?.remove();
    $("#chatTitle").insertAdjacentHTML("afterend", `<div id="waRow" style="margin:6px 0">${waBtn}</div>`);

    await renderMessages();
    if (state.chatSub) sb.removeChannel(state.chatSub);
    state.chatSub = sb.channel("msgs-" + requestId)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "messages", filter: `request_id=eq.${requestId}` },
        () => renderMessages())
      .subscribe();
  }

  async function renderMessages() {
    const { data } = await sb.from("messages").select("*")
      .eq("request_id", state.currentRequest).order("created_at", { ascending: true });
    $("#chatBox").innerHTML = (data || []).map((m) => `
      <div class="bubble ${m.sender_id === state.user.id ? "mine" : "theirs"}">
        ${esc(m.body)}<small>${new Date(m.created_at).toLocaleString("ar-EG")}</small>
      </div>`).join("") || `<p class="hint">ابدأ المحادثة.</p>`;
    $("#chatBox").scrollTop = $("#chatBox").scrollHeight;
  }

  $("#chatForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const input = $("#chatInput");
    const body = input.value.trim();
    if (!body || !state.currentRequest) return;
    const { error } = await sb.from("messages").insert({
      request_id: state.currentRequest, sender_id: state.user.id, body
    });
    if (error) return alert("الرسالة ماتبعتش: " + error.message);
    input.value = "";
    logActivity("message_sent", { request_id: state.currentRequest });
    renderMessages();
  });

  // ===== الإدارة =====
  async function loadAdmin() {
    if (!state.profile?.is_admin) return;

    const { data: st, error: stErr } = await sb.rpc("admin_stats");
    if (stErr) {
      $("#adminStats").textContent = "تعذّر تحميل الإحصائيات: " + stErr.message;
    } else {
      const card = (t, v) => `<div class="stat"><div class="stat-v">${v}</div><div class="stat-t">${t}</div></div>`;
      const maxV = Math.max(1, ...(st.daily || []).map((d) => d.visitors));
      $("#adminStats").innerHTML = `
        <div class="stats-grid">
          ${card("أعضاء كلي", st.users_total)}
          ${card("أعضاء جدد (7 أيام)", st.users_7d)}
          ${card("زوار اليوم", st.visits_today)}
          ${card("زوار (7 أيام)", st.visits_7d)}
          ${card("إعلانات بانتظار", st.listings_pending)}
          ${card("إعلانات منشورة", st.listings_approved)}
          ${card("طلبات تواصل بانتظار", st.requests_pending)}
          ${card("مشاهدات الإعلانات", st.views_total)}
        </div>
        <h3>الزوار آخر 14 يوم</h3>
        <div class="bars">${(st.daily || []).map((d) => `
          <div class="bar-col" title="${esc(d.day)}: ${d.visitors}">
            <div class="bar" style="height:${Math.round((d.visitors / maxV) * 100)}%"></div>
            <small>${esc(d.day.slice(5))}</small>
          </div>`).join("")}</div>
        <h3>أكتر الإعلانات مشاهدة</h3>
        ${(st.top_listings || []).length ? `<table><tbody>${st.top_listings.map((t) =>
          `<tr><td>${esc(t.title)}</td><td>${t.views}</td></tr>`).join("")}</tbody></table>` : `<p class="hint">مفيش بيانات لسه.</p>`}
        <h3>الإعلانات حسب الفئة</h3>
        ${(st.categories || []).length ? `<table><tbody>${st.categories.map((c) =>
          `<tr><td>${esc(c.category)}</td><td>${c.n}</td></tr>`).join("")}</tbody></table>` : `<p class="hint">مفيش إعلانات منشورة لسه.</p>`}`;
    }

    const { data: pend } = await sb.from("listings").select("*").eq("status", "pending").order("created_at");
    $("#adminPending").innerHTML = (pend || []).length ? (pend || []).map((l) => `
      <div class="panel" style="box-shadow:none;border:1px solid var(--border)">
        <strong>${esc(l.title)}</strong> · ${fmtPrice(l.price)} · ${esc(l.category)} · ${l.condition === "used" ? "مستعمل" : "جديد"} · ${esc(l.area || "")}
        <p style="white-space:pre-wrap">${esc(l.description || "")}</p>
        <div class="gallery">${(l.images || []).map((u) => `<img src="${esc(u)}" alt="" />`).join("")}</div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn" data-approve="${esc(l.id)}">موافقة ونشر</button>
          <button class="btn danger" data-reject="${esc(l.id)}">رفض</button>
        </div>
      </div>`).join("") : `<p class="hint">مفيش إعلانات بانتظار المراجعة.</p>`;

    const { data: reqs } = await sb.from("contact_requests")
      .select("id, status, created_at, listing_id, buyer_id, seller_id, listings(title)")
      .eq("status", "pending").order("created_at");
    $("#adminRequests").innerHTML = (reqs || []).length ? `<table><thead><tr><th>الإعلان</th><th>المشتري</th><th>البايع</th><th></th></tr></thead><tbody>
      ${reqs.map((r) => `<tr><td>${esc(r.listings?.title || "")}</td><td>${esc(r.buyer_id.slice(0, 8))}</td><td>${esc(r.seller_id.slice(0, 8))}</td>
        <td><button class="btn" data-rq-ok="${esc(r.id)}">موافقة</button> <button class="btn danger" data-rq-no="${esc(r.id)}">رفض</button></td></tr>`).join("")}
      </tbody></table>` : `<p class="hint">مفيش طلبات تواصل بانتظار.</p>`;

    const { data: users } = await sb.from("profiles").select("*").order("created_at", { ascending: false }).limit(200);
    $("#adminUsers").innerHTML = `<table><thead><tr><th>الاسم</th><th>الإيميل</th><th>الموبايل</th><th>العمر</th><th>الحالة</th><th></th></tr></thead><tbody>
      ${(users || []).map((u) => `<tr><td>${esc(u.full_name || "")}</td><td>${esc(u.email || "")}</td><td>${esc(u.phone || "")}</td>
        <td>${ageFrom(u.birth_date) ?? ""}</td><td>${u.is_banned ? "موقوف" : "نشط"}</td>
        <td><button class="btn ghost" data-ban="${esc(u.id)}" data-val="${!u.is_banned}">${u.is_banned ? "رفع الإيقاف" : "إيقاف"}</button></td></tr>`).join("")}
      </tbody></table>`;

    const { data: logs } = await sb.from("activity_log").select("created_at, action, details, user_id")
      .order("created_at", { ascending: false }).limit(200);
    $("#adminLog").innerHTML = `<table><thead><tr><th>الوقت</th><th>العضو</th><th>الإجراء</th><th>تفاصيل</th></tr></thead><tbody>
      ${(logs || []).map((x) => `<tr><td>${new Date(x.created_at).toLocaleString("ar-EG")}</td><td>${esc((x.user_id || "").slice(0, 8))}</td>
        <td>${esc(x.action)}</td><td><code>${esc(JSON.stringify(x.details || {}))}</code></td></tr>`).join("")}
      </tbody></table>`;
  }

  $("#page-admin").addEventListener("click", async (e) => {
    const t = e.target.closest("button");
    if (!t) return;
    const d = t.dataset;
    if (d.approve) await sb.from("listings").update({ status: "approved" }).eq("id", d.approve);
    if (d.reject) {
      const reason = prompt("سبب الرفض (هيظهر للعضو):") || "";
      await sb.from("listings").update({ status: "rejected", reject_reason: reason }).eq("id", d.reject);
    }
    if (d.rqOk) await sb.from("contact_requests").update({ status: "approved" }).eq("id", d.rqOk);
    if (d.rqNo) await sb.from("contact_requests").update({ status: "rejected" }).eq("id", d.rqNo);
    if (d.ban) await sb.from("profiles").update({ is_banned: d.val === "true" }).eq("id", d.ban);
    if (d.approve || d.reject || d.rqOk || d.rqNo || d.ban) {
      logActivity("admin_action", { ...d });
      loadAdmin();
    }
  });

  // ===== الأحداث العامة =====
  $("#btnLogin").addEventListener("click", openLogin);
  $("#btnLogout").addEventListener("click", logout);
  $("#btnNew").addEventListener("click", () => showPage("new"));
  $("#menuToggle").addEventListener("click", openSidebar);
  $("#closeSidebar").addEventListener("click", closeSidebar);
  $("#backdrop").addEventListener("click", closeSidebar);
  $(".sidebar").addEventListener("click", (e) => {
    const b = e.target.closest("[data-page]");
    if (b) showPage(b.dataset.page);
  });
  document.addEventListener("click", (e) => {
    const a = e.target.closest("a[data-page]");
    if (a) { e.preventDefault(); showPage(a.dataset.page); }
  });

  // ===== البداية =====
  async function init() {
    $("#year").textContent = new Date().getFullYear();
    buildCategories();
    refreshAuthUI();
    const { data } = await sb.auth.getSession();
    state.user = data.session?.user || null;
    if (state.user) await afterLogin();
    sb.auth.onAuthStateChange(async (event, session) => {
      const was = state.user;
      state.user = session?.user || null;
      if (event === "SIGNED_IN" && state.user && !was) await afterLogin();
    });
    showPage("home");
    const m = location.hash.match(/#listing=([0-9a-f-]{36})/i);
    if (m) openDetail(m[1]);
  }

  init();
})();
