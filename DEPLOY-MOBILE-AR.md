# النشر من الهاتف
هذه الحزمة تحتوي على الواجهة الأصلية الجاهزة داخل dist. لا ترفع الملفات بشكل مسطح. ارفع المجلدات بمساراتها الأصلية إلى مستودع GitHub (يمكن استخدام Codex لفك الحزمة وإيداعها). لا ترفع APK أو ZIP الخاص بويندوز ضمن dist.

1. من Cloudflare > D1 أنشئ أو اختر frame-licenses. انسخ Database ID الحقيقي وضعه مكان SET_D1_ID في wrangler.jsonc على GitHub. طبّق migrations/0001.sql من D1 Console على قاعدة جديدة فقط؛ إذا كانت موجودة افحص الجداول قبل الترحيل.
2. أنشئ أو اختر R2 bucket باسم frame-releases-7lm. ارفع APK باسم FRAME-Orbit.apk وإصدار ويندوز باسم FRAME-Orbit-Windows.zip عند توفره. لا تجعل الحاوية عامة.
3. في Workers & Pages اربط المستودع بمشروع frame-studio-7lm. Root directory: / ، Build command: npm run build ، Deploy command: npx wrangler deploy. استخدم Node 24 (NODE_VERSION=24 إذا احتجت).
4. النطاق 7lm.online مضبوط في الملف. تأكد من أن النطاق في الحساب نفسه ومن عدم ارتباطه بمشروع آخر قبل النشر. لا تحذف المشروع القديم. الرابط workers.dev معطل عمداً والخادم يقبل النطاق الرسمي فقط.
5. أضف Secrets من Settings > Variables and Secrets: AUTH_SECRET (عشوائي قوي لا يقل عن 32 حرفاً)، RESEND_API_KEY، GOOGLE_CLIENT_ID، GOOGLE_CLIENT_SECRET. وثّق نطاق البريد في Resend واضبط Google callback: https://7lm.online/api/google/callback.
6. اختبر الموقع ثم /owner و /activate والتنزيل. راجع README-AR.md للتفاصيل.

التحقق المحلي: npm run build واختبارات audio وservice وفحص صياغة worker وsetup نجحت. لم يُنفذ اختبار Miniflare أو نشر Wrangler أو تدقيق npm audit في هذه البيئة. معرّف D1 لا يزال مؤقتاً ويجب استبداله. بصمة APK المرسل تطابق RELEASES.sha256؛ إصدار ويندوز لم يُرسل.
