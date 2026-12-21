(() => {
  const $ = (id) => document.getElementById(id),
    modal = $("account"),
    panel = $("panel");
  const deployed = location.origin === "https://7lm.online";
  let current = null,
    page = 0,
    search = "",
    active = false;
  const notice = (t) => ($("message").textContent = t);
  const show = (title, wide = false) => {
    $("title").textContent = title;
    panel.replaceChildren();
    notice("");
    modal.classList.toggle("wide", wide);
    if (!modal.open) modal.showModal();
  };
  function add(tag, text = "", cls = "", parent = panel) {
    const item = document.createElement(tag);
    item.className = cls;
    item.textContent = text;
    parent.appendChild(item);
    return item;
  }
  async function api(path, data) {
    const req =
      data === undefined
        ? {}
        : {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          };
    const response = await fetch("/api/" + path, {
      ...req,
      cache: "no-store",
      credentials: "same-origin",
    });
    const body = await response.json();
    if (!response.ok)
      throw Object.assign(new Error(body.error || "تعذّر إتمام الطلب"), {
        status: response.status,
      });
    return body;
  }
  async function run(fn) {
    if (active) return;
    active = true;
    notice("لحظة…");
    try {
      await fn();
      if ($("message").textContent === "لحظة…") notice("");
    } catch (e) {
      if (e.status === 401 && current) {
        current = null;
        login();
      }
      notice(e.status ? e.message : "تعذّر الوصول إلى الخدمة. حاول لاحقًا.");
    } finally {
      active = false;
    }
  }
  function button(text, fn, cls = "btn outline", parent = panel) {
    const btn = add("button", text, cls, parent);
    btn.type = "button";
    btn.onclick = () => run(fn);
    return btn;
  }
  function form(
    label,
    submit,
    fn,
    {
      type = "text",
      placeholder = "",
      value = "",
      maxLength = 254,
      autocomplete = "off",
      required = true,
    } = {},
  ) {
    const f = add("form"),
      id = "field" + panel.children.length;
    add("label", label, "", f).htmlFor = id;
    const input = add("input", "", "", f);
    Object.assign(input, {
      id,
      placeholder,
      type,
      value,
      required,
      maxLength,
      autocomplete,
    });
    if (autocomplete === "one-time-code") input.inputMode = "numeric";
    add("button", submit, "btn primary", f).type = "submit";
    f.onsubmit = (e) => {
      e.preventDefault();
      run(() => fn(input.value.trim()));
    };
    return input;
  }
  function login() {
    show("تسجيل الدخول");
    $("loginText").textContent = "تسجيل الدخول";
    if (!deployed) {
      notice(
        "هذه معاينة للصفحة. تتاح الحسابات والتنزيلات بعد نشر خدمة 7lm.online.",
      );
      return;
    }
    const google = add("a", "الدخول باستخدام Google", "btn outline");
    google.href = "/api/google";
    add("p", "أو استخدم بريدك لاستلام رمز دخول.");
    form(
      "البريد الإلكتروني",
      "أرسل رمز الدخول",
      async (email) => {
        await api("email", { email });
        show("تأكيد البريد");
        add("p", "أرسلنا رمزًا إلى " + email + " صالحًا لعشر دقائق.");
        form(
          "رمز الدخول المكوّن من 8 أرقام",
          "تأكيد الدخول",
          async (code) => {
            await api("verify", { email, code });
            await account();
          },
          { maxLength: 8, autocomplete: "one-time-code" },
        ).focus();
        button("تغيير البريد أو إعادة الإرسال", login, "plain");
      },
      { type: "email", placeholder: "you@example.com", autocomplete: "email" },
    );
    add(
      "p",
      "يُحفظ بريدك وحالة التفعيل وسجل استخدام الحساب. تظل ملفات الفيديو على جهازك.",
    );
    const why = new URLSearchParams(location.search).get("verify");
    if (why === "mail") notice("لأمان حسابك، أكّد ملكية البريد برمز الدخول.");
    if (why === "google") notice("دخول Google غير متاح حاليًا. استخدم بريدك.");
  }
  function ticket(code, caption) {
    panel.querySelector(".ticket")?.remove();
    const box = add("div", "", "ticket");
    panel.prepend(box);
    add("p", caption, "", box);
    add("code", code, "", box);
    button(
      "نسخ الرمز",
      async () => {
        try {
          await navigator.clipboard.writeText(code);
          notice("تم النسخ");
        } catch {
          notice("حدّد الرمز وانسخه يدويًا");
        }
      },
      "plain",
      box,
    );
    box.scrollIntoView({ block: "nearest" });
  }
  async function account() {
    if (!deployed) return login();
    try {
      current = await api("me");
    } catch (e) {
      if (e.status === 401) {
        current = null;
        return login();
      }
      throw e;
    }
    const u = current;
    $("loginText").textContent = "حسابي";
    show(u.owner ? "حساب المالك" : "حسابي");
    add("p", u.email);
    add(
      "p",
      u.paid
        ? "التفعيل ساري"
        : u.used
          ? "استخدمت التصدير المجاني"
          : "لديك تصدير كامل واحد مجانًا",
      "kicker",
    );
    if (u.owner) button("إدارة المستخدمين", () => users(0), "btn primary");
    button("إنشاء رمز ربط الجهاز", async () =>
      ticket(
        (await api("link", {})).code,
        "أدخله في «ربط الجهاز» داخل التطبيق خلال 5 دقائق. يُستخدم مرة واحدة.",
      ),
    );
    if (!u.paid) {
      add(
        "p",
        u.payment ||
          "بعد الدفع المباشر للمالك أدخل كود التفعيل الخاص بهذا البريد.",
      );
      form(
        "كود التفعيل",
        "تفعيل الحساب",
        async (code) => {
          await api("activate", { code });
          await account();
          notice("تم التفعيل");
        },
        { maxLength: 50 },
      );
    }
    button("فصل كل الأجهزة", async () => {
      if (
        confirm(
          "سيتم إلغاء أي تصدير جارٍ وستحتاج إلى إعادة الربط. هل تريد المتابعة؟",
        )
      ) {
        await api("unlink", {});
        notice("فُصلت الأجهزة");
      }
    });
    button(
      "تسجيل الخروج",
      async () => {
        await api("logout", {});
        current = null;
        modal.close();
        $("loginText").textContent = "تسجيل الدخول";
      },
      "plain",
    );
  }
  async function users(n) {
    const data = await api("users", { search, page: n });
    page = n;
    show("لوحة المالك", true);
    button("العودة لحسابي", account, "plain");
    const payment = form(
      "تعليمات الدفع ووسيلة التواصل للمستخدمين",
      "حفظ التعليمات",
      async (text) => {
        await api("payment", { text });
        current.payment = text;
        notice("تم حفظ تعليمات الدفع");
      },
      { value: current.payment, maxLength: 500, required: false },
    );
    payment.dir = "auto";
    payment.style.direction = "rtl";
    form(
      "البحث بالبريد",
      "بحث",
      (v) => {
        search = v;
        return users(0);
      },
      { value: search, required: false },
    );
    if (!data.rows.length) add("p", "لا توجد حسابات مطابقة");
    for (const u of data.rows) {
      const row = add("div", "", "userrow");
      add("b", u.email, "", row).dir = "ltr";
      add(
        "p",
        u.blocked
          ? "موقوف"
          : u.paid
            ? "مفعّل"
            : u.used
              ? "استخدم فرصته المجانية"
              : "لديه استخدام مجاني",
        "",
        row,
      );
      function action(label, action) {
        button(
          label,
          async () => {
            const confirmText =
              action === "issue"
                ? "تأكدت من استلام المبلغ وأريد إصدار كود جديد وإلغاء السابق"
                : label;
            if (!confirm(confirmText + "\n" + u.email + "؟")) return;
            const response = await api("manage", { id: u.id, action });
            if (response.code) {
              ticket(
                response.code,
                "كود مخصص لـ " +
                  u.email +
                  " يظهر مرة واحدة وصالح لسبعة أيام. أرسله للمستخدم.",
              );
              return;
            }
            await users(page);
            notice("تم حفظ التغيير");
          },
          "",
          row,
        );
      }
      if (!u.blocked && !u.paid) {
        action("إصدار كود بعد الدفع", "issue");
        action("إلغاء الكود", "void");
      }
      action(
        u.blocked ? "إعادة الحساب" : "إيقاف الحساب",
        u.blocked ? "resume" : "block",
      );
      if (u.paid) action("سحب التفعيل", "revoke");
      if (u.used && !u.paid) action("إرجاع الاستخدام المجاني", "reset");
      action("فصل الجلسات", "disconnect");
    }
    if (page) button("السابق", () => users(page - 1));
    if (data.more) button("التالي", () => users(page + 1));
    modal.scrollTop = 0;
  }
  const open = () => {
    show("حساب FRAME");
    run(async () => {
      await account();
      if (current?.owner && location.pathname === "/owner") await users(0);
    });
  };
  $("close").onclick = () => modal.close();
  modal.addEventListener("close", () => {
    panel.replaceChildren();
    if (["/owner", "/account", "/activate"].includes(location.pathname))
      history.replaceState({}, "", "/");
  });
  document
    .querySelectorAll("[data-account]")
    .forEach((b) => (b.onclick = open));
  if (!deployed)
    document.querySelectorAll(".platform").forEach(
      (a) =>
        (a.onclick = (e) => {
          e.preventDefault();
          show("تنزيل FRAME");
          notice(
            "هذه معاينة للموقع. يتطلب التنزيل نشر ملفات التطبيق على 7lm.online.",
          );
        }),
    );
  if (["/owner", "/account", "/activate"].includes(location.pathname)) open();
  if (location.pathname === "/download") $("download").scrollIntoView();
})();
