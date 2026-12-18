// يولّد صفحة HTML لكل إعلان معتمد + sitemap.xml + robots.txt
// بيتشغّل من GitHub Actions (انظر .github/workflows/build-listings.yml)
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_KEY;
const SITE_URL = (process.env.SITE_URL || "").replace(/\/$/, "");
const ROOT = process.cwd();
const SITE_NAME = "روبابيكيا";

if (!SUPABASE_URL || !SUPABASE_KEY || !SITE_URL) {
  console.error("لازم تحدد SUPABASE_URL و SUPABASE_KEY و SITE_URL");
  process.exit(1);
}

const esc = (v) =>
  String(v ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));

const clip = (s, n) => {
  const t = String(s ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
};

const priceText = (p) =>
  p === null || p === undefined ? "السعر بالتفاوض" : `${Number(p).toLocaleString("ar-EG")} ج.م`;

const condText = (c) => (c === "used" ? "مستعمل" : "جديد");

// 1) جلب الإعلانات المعتمدة (نفس صلاحية الزوار على الموقع، RLS بيسمح بيها)
const fields = "id,title,description,price,category,condition,area,images,created_at,updated_at";
const res = await fetch(
  `${SUPABASE_URL}/rest/v1/listings?select=${fields}&status=eq.approved&order=created_at.desc&limit=1000`,
  { headers: { apikey: SUPABASE_KEY, Authorization: `Bearer ${SUPABASE_KEY}` } }
);
if (!res.ok) {
  console.error("فشل تحميل الإعلانات:", res.status, await res.text());
  process.exit(1); // مش هنمسح الصفحات القديمة لو الطلب فشل
}
const rows = await res.json();
console.log(`إعلانات معتمدة: ${rows.length}`);

// 2) إعادة بناء مجلد l/ من الصفر
const outDir = path.join(ROOT, "l");
await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

const today = new Date().toISOString().slice(0, 10);

for (const r of rows) {
  const url = `${SITE_URL}/l/${r.id}.html`;
  const img = Array.isArray(r.images) && r.images[0] ? r.images[0] : "";
  const title = clip(r.title, 110);
  const desc = clip(
    `${r.title} - ${priceText(r.price)} - ${condText(r.condition)} - ${r.category}` +
      (r.area ? ` - ${r.area}` : "") + " في الإسكندرية. " + (r.description || ""),
    300
  );
  const metaDesc = clip(desc, 155);
  const body = esc(r.description || "").replace(/\n/g, "<br>");

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${esc(title)} | ${SITE_NAME}</title>
  <meta name="description" content="${esc(metaDesc)}" />
  <meta name="robots" content="index, follow" />
  <link rel="canonical" href="${esc(url)}" />
  <meta property="og:type" content="website" />
  <meta property="og:site_name" content="${SITE_NAME}" />
  <meta property="og:title" content="${esc(title)}" />
  <meta property="og:description" content="${esc(metaDesc)}" />
  <meta property="og:url" content="${esc(url)}" />
  ${img ? `<meta property="og:image" content="${esc(img)}" />` : ""}
  <link rel="icon" href="../assets/icon-192.png" />
  <link rel="stylesheet" href="../css/style.css" />
</head>
<body>
  <header class="topbar">
    <a class="brand" href="../index.html">${SITE_NAME}</a>
  </header>
  <main>
    <article class="panel">
      <div class="price">${esc(priceText(r.price))}</div>
      <h1>${esc(title)}</h1>
      <div class="meta">
        <span class="tag ${r.condition === "used" ? "used" : ""}">${condText(r.condition)}</span>
        <span>${esc(r.category)}</span>
        ${r.area ? `<span>📍 ${esc(r.area)}</span>` : ""}
      </div>
      ${img ? `<img class="detail-img" src="${esc(img)}" alt="${esc(title)}" />` : ""}
      <p style="white-space:pre-wrap">${body}</p>
      <p><a class="btn orange" href="../index.html#listing=${esc(r.id)}">افتح الإعلان وتواصل مع البايع</a></p>
    </article>
  </main>
</body>
</html>
`;
  await writeFile(path.join(outDir, `${r.id}.html`), html, "utf8");
}

// 3) خريطة الموقع
const urls = [
  `<url><loc>${SITE_URL}/</loc><lastmod>${today}</lastmod><changefreq>daily</changefreq></url>`,
  ...rows.map(
    (r) =>
      `<url><loc>${SITE_URL}/l/${r.id}.html</loc><lastmod>${String(r.updated_at || r.created_at).slice(0, 10)}</lastmod></url>`
  )
];
await writeFile(
  path.join(ROOT, "sitemap.xml"),
  `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`,
  "utf8"
);

// 4) robots.txt يشير للـ sitemap
await writeFile(
  path.join(ROOT, "robots.txt"),
  `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`,
  "utf8"
);

console.log("تم: صفحات الإعلانات + sitemap.xml + robots.txt");
