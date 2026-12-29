# الياسمين — موقع الطلبات

إعادة بناء كاملة لموقع الطلبات: واجهة للعميل + لوحة تحكم للمطعم.
ستاتيك بالكامل (HTML/CSS/JS من غير build step)، عربي RTL، ومبني على موبايل الأول.

## التشغيل محليًا

```bash
python3 -m http.server 8080
# الموقع:   http://localhost:8080/
# اللوحة:   http://localhost:8080/admin.html
```

اللوحة في الوضع التجريبي: المستخدم `admin` وكلمة السر `rashet2026` (تتغيّر من تبويب الإعدادات).

## الملفات

```
index.html              واجهة العميل
admin.html              لوحة التحكم
assets/css/site.css     تنسيق الموقع
assets/css/admin.css    تنسيق اللوحة
assets/js/menu-data.js  المنيو الأساسي (155 صنف / 13 قسم)
assets/js/store.js      طبقة البيانات: Demo (متصفح) أو Firebase
assets/js/app.js        منطق الموقع
assets/js/admin.js      منطق اللوحة
assets/fonts/           خطوط عربية مستضافة محليًا (Noto، رخصة OFL)
assets/img/             اللوجو المؤقت (SVG) + صور المطعم + OG
manifest.webmanifest    PWA
sw.js                   كاش خفيف للواجهة
```

## الوضع التجريبي مقابل الحقيقي

الآن `FIREBASE_CONFIG = null` في `assets/js/store.js`، يعني:

- المنيو والطلبات والإعدادات بتتحفظ في `localStorage` على جهاز الزائر.
- الطلب بيظهر في لوحة التحكم على **نفس المتصفح** بس، ومش بيوصل للمطعم.
- الدخول للوحة بيتحقق محليًا (SHA-256 لكلمة السر) — مفيش أي تجاوز للدخول في أي نسخة.

عشان الطلبات توصل فعلاً: اعمل مشروع Firebase وحط المفتاح في `FIREBASE_CONFIG`.
بعدها نفس الكود بيقرأ ويكتب على:

```
restaurants/{tenant}/menu/{itemId}
restaurants/{tenant}/orders/{orderId}
restaurants/{tenant}/settings/main
```

`tenant` حاليًا `rashet-melh` — نفس البنية تخدم أي مطعم تاني بعدين من غير ما نلمس الواجهة.

### قواعد Firestore المقترحة

```
rules_version = '2';
service cloud.firestore {
  match /databases/{db}/documents {
    match /restaurants/{tenant}/menu/{item} {
      allow read: if true;
      allow write: if request.auth != null;
    }
    match /restaurants/{tenant}/settings/{doc} {
      allow read: if true;
      allow write: if request.auth != null;
    }
    match /restaurants/{tenant}/orders/{order} {
      allow create: if request.resource.data.keys().hasAll(['customer','lines','total'])
                    && request.resource.data.total is number
                    && request.resource.data.status == 'new';
      allow read, update: if request.auth != null;
    }
  }
}
```

مع تفعيل Email/Password في Firebase Auth وإنشاء حساب أدمن واحد للمطعم.

## اللي شغال فعلاً

- منيو بالأقسام مع شريط أقسام ثابت وربط بالسكرول.
- صفحة صنف: أحجام + إضافات + كمية + ملاحظات.
- سلة محفوظة بين الزيارات، حد أدنى للطلب، توصيل مجاني فوق رقم معيّن.
- إتمام طلب بتحقق من رقم موبايل مصري، ورقم طلب حقيقي، وصفحة تأكيد.
- زرار واتساب بملخص الطلب كامل (رسالة واحدة جاهزة للمطبخ).
- مواعيد عمل تقفل الطلبات تلقائيًا برة الوقت + مفتاح «قفّل الطلبات» من اللوحة.
- لوحة تحكم: مؤشرات اليوم، طلبات لايف بحدّثها كل ثانيتين، تغيير حالة، اتصال/واتساب للعميل، تنبيه صوتي، تعديل المنيو (سعر/إيقاف/إضافة/حذف)، إعدادات المطعم والمواعيد.
- PWA: manifest + أيقونات + theme-color + كاش بسيط.
- OG/Twitter card بصورة 1200×630، favicon SVG.

## الناقص (محتاج من المطعم)

- **اللوجو**: اتحط اللوجو الحقيقي بتاع المطعم (`assets/img/logo.png`) من صورة البروفايل على فيسبوك.
- **صور الأصناف**: التصميم شغال من غيرها، وأول ما توصل بتظهر تلقائيًا كصور مصغّرة في الصفوف وفي صفحة الصنف (الحقل `photo` في المنيو).
- **المواعيد النهائية**: حاليًا 11:00 ص — 2:00 ص (الجمعة من 1:00 م)، من إعدادات اللوحة.
- **رقم التليفون/واتساب**: دلوقتي 01277269000 (نفس الرقم المكتوب في بايو صفحتهم وواتساب موقعهم) — للمطعم يأكد لو حابب يغيّره.
- **سعر التوصيل والحد الأدنى**: 20 ج.م و75 ج.م (تقديرات، تتغيّر من اللوحة).
- سياسة الدفع (كاش/محفظة) ومناطق التوصيل.

## عدّاد الزيارات

الموقع بيبعت وقت فتح الصفحة لخدمة صغيرة (Cloudflare Worker) اسمها `rashet-visits`:

- `POST https://rashet-visits.almadina-parts.workers.dev/hit` — بيتسجّل من `assets/js/app.js` عند فتح الموقع.
- `GET  https://rashet-visits.almadina-parts.workers.dev/stats?k=...` — بيقرأ منه سطر «آخر دخول» في لوحة التحكم.

من غير كوكيز ومن غير أي بيانات عن الزائر: بيتسجّل الوقت بس. مفتاح القراءة محفوظ في `assets/js/admin.js` (`VISITS_STATS`).

> ملاحظة كاش: لما تعدّل `app.js` أو `admin.js` غيّر رقم `?v=` في `index.html` / `admin.html` — GitHub Pages بيحفظ الملفات عند المتصفح 10 دقايق.
