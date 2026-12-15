# روبابيكيا

موقع وتطبيق أندرويد لبيع وشراء وتبادل أي حاجة جديدة أو مستعملة في الإسكندرية.
كل الأدوات مجانية: Supabase للداتابيز والتسجيل والصور، وGitHub Pages للاستضافة.

## الملفات

| الملف | وظيفته |
|---|---|
| `index.html` | الواجهة كلها (صفحة واحدة) |
| `css/style.css` | الألوان والتصميم (أزرق #1f3a8a وبرتقالي #f97316) |
| `js/config.js` | مفاتيح Supabase والفئات وشروط الاستخدام (رقم النسخة) |
| `js/app.js` | كل المنطق: تسجيل الدخول، الإعلانات، الفرز، الرسايل، الإدارة، سجل النشاط |
| `schema.sql` | الجداول وسياسات الأمان (RLS) والـ Storage |
| `manifest.json` | بيانات التطبيق اللي بيتبني منه الأندرويد |

## خطوات التشغيل

### 1. Supabase
1. ادخل على supabase.com وأنشئ مشروع جديد (مجاني).
2. من **SQL Editor** شغّل محتوى `schema.sql` كله مرة واحدة.
3. من **Storage** تأكد إن bucket اسمه `listings` اتعمل (الـ SQL بيعمله، بس اتأكد إنه Public).
4. من **Project Settings ← API** خد:
   - **Project URL** → حطه في `SUPABASE_URL`
   - **anon public key** → حطه في `SUPABASE_ANON_KEY`
   - المفتاح `service_role` **ماتحطوش في أي ملف أبداً**.

### 2. Google Login
1. في Supabase: **Authentication ← Providers ← Google** → فعّله.
2. انسخ **Callback URL** اللي بيطلع في Supabase.
3. من Google Cloud Console: **Credentials ← Create OAuth client ID ← Web application**، وحط الـ Callback URL في **Authorized redirect URIs**.
4. حط الـ Client ID والـ Client Secret في Supabase.
5. في **Authentication ← URL Configuration** حط:
   - **Site URL**: رابط الموقع على GitHub Pages
   - **Redirect URLs**: نفس الرابط

### 3. أول أدمن
1. سجل دخول مرة واحدة بإيميل الإدارة.
2. من SQL Editor شغّل:
   ```sql
   update public.profiles set is_admin = true where email = 'eng.mohamed.elsify@gmail.com';
   ```

### 4. الاستضافة على GitHub Pages
1. أنشئ repository جديد اسمه `khod-wahat` (Public).
2. ارفع الملفات كلها (ماعدا `schema.sql` لو حابب).
3. **Settings ← Pages ← Deploy from branch ← main / root**.
4. الرابط هيبقى `https://<username>.github.io/khod-wahat/`.

### 5. الأندرويد (APK مباشر)
1. ضيف أيقونات `assets/icon-192.png` و`assets/icon-512.png`.
2. ثبّت Bubblewrap: `npm i -g @bubblewrap/cli`
3. `bubblewrap init --manifest=https://<username>.github.io/khod-wahat/manifest.json`
4. `bubblewrap build` ← هيطلع `app-release-signed.apk`.
5. ارفعه على GitHub Releases أو أي مكان مجاني، وشاركه مع المستخدمين.

## ملاحظات مهمة
- الإعلانات بتتنشر بعد موافقة الإدارة فقط (`status = pending` لحد ما الأدمن يوافق).
- رقم الواتس بيتشاف للطرفين بس بعد موافقة الإدارة على طلب التواصل (سياسة RLS).
- شروط الاستخدام بتظهر أول مرة، ولو اتعدلت غيّر `TERMS_VERSION` في `config.js` عشان الكل يوافق من جديد.
- سجل النشاط بيسجل الدخول والإعلانات والطلبات والرسايل، والأدمن بس بيشوفه. مذكور في الشروط.
