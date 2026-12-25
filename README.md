# گیف‌لَب | GifLab Persian

استودیوی تحت وب رایگان برای ساخت و ویرایش گیف با متن فارسی و انگلیسی، رابط فارسی و راست‌به‌چپ با تم مشکی AMOLED.

A free, bilingual-friendly Persian-first web studio for creating and editing GIFs with rich Persian and English text, wrapped in a modern RTL AMOLED interface.

**نسخه آنلاین روی GitHub Pages:** https://aayjayzee.github.io/giflabs/  
**Live on GitHub Pages:** https://aayjayzee.github.io/giflabs/

---

## نسخه فارسی

### معرفی
«گیف‌لَب» ابزاری یک‌صفحه‌ای برای تبدیل، ویرایش و خروجی گرفتن از گیف است که دو حالت اجرا دارد:

1. **حالت کامل با سرور محلی Node.js:** دانلود رسانه از لینک شبکه‌های اجتماعی با `yt-dlp`، تبدیل و فشرده‌سازی پیشرفته با `FFmpeg` و `Gifsicle` و خروجی دقیق متناسب با حجم هدف.
2. **حالت کاملاً مرورگری (نسخه GitHub Pages):** تمام مراحل ویرایش، تایپ متن فارسی، فیلتر، برش، سانسور، ویرایش فریم‌به‌فریم و ساخت فایل خروجی مستقیماً داخل مرورگر کاربر و بدون نیاز به سرور انجام می‌شود.

> **توضیح شفاف درباره محدودیت GitHub Pages**
> GitHub Pages فقط فایل‌های استاتیک سرو می‌کند و اجرای `yt-dlp` یا `FFmpeg` نیتیو روی آن ممکن نیست؛ همچنین مرورگر درخواست‌های Cross-Origin به صفحه‌های X/اینستاگرام را محدود (CORS) می‌کند. به همین دلیل روی دامنه `github.io`:
> - ویرایش و خروجی **۱۰۰٪ در مرورگر** کار می‌کند (رمزگذاری GIF با `gifenc` و ویدئو با `MediaRecorder`).
> - لینک‌های مستقیم فایل GIF/MP4 که اجازه CORS بدهند (و خواندن JSON عمومی ردیت تا حد مجاز مرورگر) مستقیم دریافت می‌شوند.
> - برای **دانلود کامل و بدون واسطه پیج‌های X، اینستاگرام و شبکه‌های دیگر** می‌توانید در همان صفحه از بخش «اتصال سرور کمکی» آدرس سرور پروژه (مثلاً `http://localhost:4173` که با `npm start` روی سیستم خودتان روشن کرده‌اید) را وارد کنید. سرور پروژه سربرگ CORS لازم را دارد و صفحه `github.io` به آن وصل می‌شود.

### امکانات اصلی

- **ورود رسانه**
  - دریافت از لینک شبکه‌های اجتماعی در حالت سرور کامل (`X/Twitter`، ردیت، اینستاگرام، تیک‌تاک، یوتیوب شورتس، Giphy، Tenor، Imgur و لینک مستقیم GIF/MP4) با مسیرهای جایگزین JSON ردیت و تگ‌های OpenGraph.
  - آپلود فایل با کشیدن و رها کردن (GIF، MP4، WebM، MOV و...).
  - تبدیل ویدئو به فریم‌های قابل ویرایش با انتخاب زمان شروع، طول بازه، FPS و عرض خروجی.

- **متن حرفه‌ای فارسی و انگلیسی**
  - پشتیبانی کامل راست‌به‌چپ، چپ‌به‌راست و تشخیص خودکار جهت.
  - ۹ فونت فارسی رایگان (وزیرمتن، لاله‌زار، مرکزی، امیری، میرزا، نوتو نسخ، ریم کوفی، چانگا، تجول) و ۸ فونت انگلیسی (Anton، Bebas Neue، Bangers، Lobster، Playfair Display، Space Mono، Oswald، Montserrat) که همگی به‌صورت محلی در پروژه قرار دارند.
  - امکان آپلود فونت شخصی (TTF/OTF/WOFF2) و ذخیره آن در پروژه‌های تاریخچه.
  - استایل‌های آماده (مِم سفید/حاشیه، زیرنویس سینمایی، نئون بنفش، تیتر لاله‌زار)، انتخاب رنگ، حاشیه، پس‌زمینه کادردار، سایه، شفافیت، چرخش، فاصله خطوط و حروف، تراز و جابه‌جایی مستقیم روی تصویر.
  - زمان‌بندی نمایش هر لایه متن برای همه فریم‌ها، فریم فعلی یا بازه دلخواه.

- **ویرایش تصویر، فیلتر، برش و سانسور**
  - فیلترهای آماده (اصلی، پُررنگ، سیاه‌سفید، وینتیج، سرد، گرم، نوآر، سایبری) و تنظیم دستی روشنایی، کنتراست، اشباع، چرخش طیف رنگ و Blur.
  - برش تعاملی روی تصویر با نسبت‌های آماده (۱:۱، ۴:۵، ۱۶:۹، ۹:۱۶)، چرخش و آینه افقی.
  - سانسور با سه حالت محو نرم (Blur)، موزاییکی (Pixelate) و کادر مشکی، با قابلیت جابه‌جایی و تغییر اندازه روی بوم و تنظیم بازه فریم‌ها.

- **ویرایش فریم‌به‌فریم و فشرده‌سازی هوشمند**
  - تغییر FPS، حذف، تکرار و جابه‌جایی فریم، معکوس‌سازی کل گیف، ساخت Boomerang، حذف بازه و نقاشی دستی مستقل روی فریم انتخابی.
  - کنترل Undo/Redo و تایم‌لاین تصویری.
  - **حالت فوق‌سبک GIF** با موتور `Gifsicle` در حالت سرور (`-O3` و فشرده‌سازی تفاضلی Lossy-LZW پیش از افت ابعاد) برای رسیدن به حجم بسیار کم با افت کیفیت ظاهری ناچیز.
  - **تعیین حجم خروجی توسط کاربر** با واحد مگابایت یا کیلوبایت و دکمه‌های سریع (`۵۰۰KB` تا `۱۶MB`):
    - GIF: جستجوی دودویی برای یافتن بالاترین کیفیت زیر سقف حجم درخواستی.
    - ویدئو MP4 و WebM در حالت سرور: رمزگذاری دو مرحله‌ای نرخ بیت (Two-pass) برای رسیدن دقیق به حجم هدف.

- **خروجی، استخراج فریم، کپی و اشتراک**
  - خروجی استاندارد `GIF89a` (سازگار با تلگرام، واتساپ و وب)، `MP4 (H.264)`، `WebM (VP9)` و `WebP متحرک` در حالت سرور.
  - استخراج فریم فعلی به PNG/JPG/WebP و استخراج تکی یا گروهی فریم‌های تیک‌خورده به‌صورت ZIP.
  - کپی تصویر فریم فعلی (یا خروجی متحرک در مرورگرهای پشتیبان) در کلیپ‌برد با `ClipboardItem`.
  - اشتراک با منوی اشتراک نیتیو سیستم‌عامل (ویندوز، اندروید، iOS، macOS) با `Web Share API` و مسیر جایگزین باز کردن فایل در Explorer ویندوز یا تب مستقل مرورگر.

- **تاریخچه محلی در مرورگر و ویرایش مجدد**
  - ذخیره خودکار ۱۲ خروجی آخر در `IndexedDB` همراه با تصویر پیش‌نمایش، زمان ساخت و فایل نهایی.
  - امکان **باز کردن مجدد پروژه برای ویرایش** با حفظ تمام لایه‌های متن، فونت‌ها (حتی فونت‌های آپلودشده)، فیلترها، برش، سانسور، ترتیب فریم‌ها و ترسیم‌های تک‌فریم.
  - ذخیره کاملاً خصوصی و آفلاین در مرورگر همان دستگاه است و به هیچ سروری ارسال نمی‌شود.

### اجرای نسخه کامل روی سیستم خود (Local / Self-hosted)

پیش‌نیازها:
- Node.js نسخه ۲۰ یا بالاتر
- Python 3 (برای `yt-dlp`)
- `FFmpeg` و `ffprobe` نصب و در مسیر `PATH` سیستم

```bash
# 1) نصب وابستگی‌های Node
npm install

# 2) ساخت محیط پایتون و نصب yt-dlp
python -m venv .venv
# ویندوز:
.venv\Scripts\python.exe -m pip install yt-dlp
# لینوکس / مک:
# ./.venv/bin/python -m pip install yt-dlp

# 3) ساخت باندل کلاینت و اجرای سرور
npm run build
npm start
```

سپس آدرس زیر را باز کنید:

```text
http://localhost:4173
```

> برای استفاده از نسخه `https://aayjayzee.github.io/giflabs/` همراه با دانلود کامل شبکه‌های اجتماعی، کافی است سرور محلی را با دستور بالا روشن کنید و در بخش «اتصال سرور کمکی» صفحه `github.io` آدرس `http://localhost:4173` را وارد نمایید.

### ساخت و انتشار نسخه GitHub Pages

```bash
npm run build:pages   # ساخت خروجی استاتیک در پوشه docs/
npm run deploy:pages  # ارسال خروجی به شاخه gh-pages
```

فایل‌های سورس در پوشه `src/` و رابط کاربری در `public/` قرار دارند و مسیر دارایی‌ها نسبی (`./`) هستند تا هم در ریشه دامنه و هم در زیرمسیرها کار کنند.

---

## English Version

### Overview
**GifLab Persian** is a single-page GIF studio focused on Persian typography, social media downloads, and ultra-small, messenger-compatible GIF output. It ships with two complementary runtimes:

1. **Full-stack Node mode:** Server-side social extraction (`yt-dlp`), FFmpeg palette-optimized encoding, Gifsicle lossy/delta compression, and two-pass video bitrate targeting.
2. **100% client-side mode (GitHub Pages):** All editing and encoding run locally in the browser—GIF encoding via `gifenc` and video capture via `MediaRecorder`—with no backend required.

### Live Demo and Static Hosting Notes
Live site: **https://aayjayzee.github.io/giflabs/**

GitHub Pages only serves static files and cannot execute `yt-dlp` or native `FFmpeg` binaries. Browser CORS rules also block reading HTML post pages from sites like X. On the hosted `github.io` build:

- Editing, Persian/English text layers, crop, filters, censors, frame-level tools, local history, clipboard copy, and native file sharing all run **entirely in the browser**.
- Direct CORS-enabled GIF/MP4 URLs and public Reddit JSON endpoints (where permitted by Reddit/browser CORS) can be imported directly.
- To use **full social link extraction** while browsing `https://aayjayzee.github.io/giflabs/`, run the included Node server locally (`npm start`) and enter `http://localhost:4173` under the optional "Custom backend server" section in the page. The server includes permissive API CORS headers for this exact setup.

### Feature Highlights

- **Social & local input:** Download public media links via `yt-dlp` with Reddit JSON and OpenGraph fallbacks in server mode; drag-and-drop upload; convert video segments to editable frame sequences with custom FPS, width, and duration.
- **Professional Persian & English text:** Native RTL/LTR/auto shaping, 17 bundled free fonts (Vazirmatn, Lalezar, Markazi Text, Amiri, Mirza, Noto Naskh Arabic, Reem Kufi, Changa, Tajawal, Anton, Bebas Neue, Bangers, Lobster, Playfair Display, Space Mono, Oswald, Montserrat), custom font upload, meme/subtitle/neon presets, stroke, shadow, rounded background boxes, letter/line spacing, rotation, opacity, drag-to-move, resize handles, and per-frame visibility timing.
- **Visual & censorship tools:** Filter presets and manual adjustments (brightness, contrast, saturation, hue, blur), interactive crop with aspect presets, rotation/flip, and draggable censor regions (blur, pixelate, solid black) with frame ranges.
- **Frame-by-frame editor & smart compression:** FPS control, duplicate/delete/move/reverse/boomerang/trim, per-frame freehand brush strokes, undo/redo, and an interactive timeline.
  - **Ultra-light GIF mode (server):** Gifsicle `-O3` plus perceptual `--lossy` LZW tuning before aggressive resolution reduction, delivering dramatic file-size savings while keeping text sharp.
  - **User-defined target output size:** Choose an exact size in MB or KB (`500 KB` up to custom values). GIFs use binary search for the highest quality under the target budget; server MP4/WebM videos use two-pass bitrate encoding to hit the requested file size.
- **Export, extract, copy & native share:** Standard `GIF89a`, `MP4 (H.264 yuv420p)`, `WebM (VP9)`, and animated `WebP` (server mode). Extract the current frame as PNG/JPG/WebP or selected/all frames as a ZIP archive. Copy images to clipboard via `ClipboardItem` and share directly to OS share sheets via Web Share Level 2 (`navigator.share` with files), with Explorer reveal and top-level-tab fallbacks.
- **Browser-local creation history:** The last 12 exports are stored automatically in IndexedDB with thumbnails, timestamps, output blobs, and full editable project data (frame bitmaps, layers, filters, crops, censors, per-frame strokes, and custom font binaries). Reopen any item with **Edit again**, download it, share it natively, or delete it. Everything stays private on your device.

### Local Installation

Requirements:
- Node.js 20+
- Python 3
- `FFmpeg` and `ffprobe` available on `PATH`

```bash
npm install
python -m venv .venv
# Windows:
.venv\Scripts\python.exe -m pip install yt-dlp
# macOS / Linux:
# ./.venv/bin/python -m pip install yt-dlp

npm run build
npm start
```

Open **http://localhost:4173**.

### Deploying to GitHub Pages

The Pages build script bundles the client with esbuild and copies relative-path HTML, CSS, and font assets into `docs/`. The deploy script publishes that folder to the `gh-pages` branch:

```bash
npm run build:pages
npm run deploy:pages
```

### Tech Stack
Node.js, Express, Multer, `yt-dlp`, FFmpeg/ffprobe, Gifsicle, gifuct-js, gifenc, JSZip, Canvas 2D, IndexedDB, Web Share API, Clipboard API, MediaRecorder, and esbuild.
