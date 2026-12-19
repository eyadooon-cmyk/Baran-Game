(() => {
  "use strict";
  const SUPABASE_URL = "https://tjvuqgcyvbowyfenrpau.supabase.co";
  const PUBLISHABLE_KEY = "sb_publishable_XIiPW1f__6kJJ03dUyinBg_Fn4iUao-";
  const FUNCTION_URL = SUPABASE_URL + "/functions/v1/baran-owner-evidence-read-test";
  const RECOVERY_REDIRECT_URL = "https://baran-club-refund-evidence-v.baran-game.pages.dev/prototypes/baran-club/owner-evidence-gateway/manual-smoke.html";
  let accessToken = null;
  let recoveryToken = null;

  const $ = (id) => document.getElementById(id);
  const show = (value) => { $("result").textContent = typeof value === "string" ? value : JSON.stringify(value, null, 2); };
  const setSession = (message) => { $("session").textContent = message; };
  const setAuthenticated = (value) => {
    $("ownerTest").disabled = !value;
    $("logout").disabled = !value;
  };

  async function invoke(token) {
    const orderId = crypto.randomUUID();
    const response = await fetch(FUNCTION_URL, {
      method: "POST",
      headers: {
        "apikey": PUBLISHABLE_KEY,
        "Authorization": "Bearer " + token,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        case_reference: "OWNER-SMOKE-" + crypto.randomUUID(),
        order_id: orderId
      }),
      cache: "no-store",
      credentials: "omit"
    });
    let body;
    try { body = await response.json(); } catch { body = { error: "Non-JSON response" }; }
    return { http_status: response.status, response: body };
  }


  // Supabase recovery links return the short-lived recovery access token in the URL fragment.
  // Never persist it; remove the fragment immediately after reading it.
  const hash = new URLSearchParams(location.hash.replace(/^#/, ""));
  if (hash.get("type") === "recovery" && hash.get("access_token")) {
    recoveryToken = hash.get("access_token");
    history.replaceState(null, "", location.pathname + location.search);
    $("setPassword").hidden = false;
    $("login").disabled = true;
    $("recover").disabled = true;
    setSession("تم فتح رابط الاستعادة. أدخل كلمة مرور جديدة لحساب الاختبار فقط.");
    $("recoveryStatus").textContent = "الرابط صالح لجلسة الاستعادة الحالية. احفظ كلمة المرور الجديدة هنا.";
  } else if (hash.get("error")) {
    const message = hash.get("error_description") || hash.get("error");
    history.replaceState(null, "", location.pathname + location.search);
    $("recoveryStatus").textContent = "تعذر فتح رابط الاستعادة: " + message;
  }

  $("recover").addEventListener("click", async () => {
    const email = $("email").value.trim();
    if (!email) {
      show("أدخل بريد حساب الاختبار أولاً.");
      return;
    }
    $("recover").disabled = true;
    setSession("جارٍ طلب رابط استعادة لحساب الاختبار…");
    try {
      const redirectTo = RECOVERY_REDIRECT_URL;
      const response = await fetch(SUPABASE_URL + "/auth/v1/recover?redirect_to=" + encodeURIComponent(redirectTo), {
        method: "POST",
        headers: { "apikey": PUBLISHABLE_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
        cache: "no-store",
        credentials: "omit"
      });
      const data = response.status === 200 ? null : await response.json().catch(() => ({}));
      if (response.ok) {
        setSession("إذا كان البريد تابعاً لحساب الاختبار، سيصل رابط الاستعادة إلى صندوقه. افتح الرابط من نفس الجهاز.");
        $("recoveryStatus").textContent = "تم إرسال طلب الاستعادة. افحص البريد والرسائل غير المرغوبة.";
        show({ http_status: response.status, message: "Recovery request accepted. No password was changed yet." });
      } else {
        setSession("لم يقبل Supabase طلب الاستعادة. راجع سبب الرفض أدناه.");
        show({ http_status: response.status, error: data?.msg || data?.message || data?.error_description || data?.error || "Recovery request failed" });
      }
    } catch {
      setSession("تعذر الاتصال بخدمة الاستعادة.");
      show("Network error");
    } finally {
      $("recover").disabled = false;
    }
  });

  $("setPassword").addEventListener("click", async () => {
    const password = $("password").value;
    if (!recoveryToken) {
      show("انتهت جلسة الاستعادة. اطلب رابطاً جديداً.");
      return;
    }
    if (password.length < 8) {
      show("استخدم كلمة مرور من 8 محارف على الأقل.");
      return;
    }
    $("setPassword").disabled = true;
    try {
      const response = await fetch(SUPABASE_URL + "/auth/v1/user", {
        method: "PUT",
        headers: {
          "apikey": PUBLISHABLE_KEY,
          "Authorization": "Bearer " + recoveryToken,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({ password }),
        cache: "no-store",
        credentials: "omit"
      });
      const data = await response.json().catch(() => ({}));
      $("password").value = "";
      if (response.ok) {
        recoveryToken = null;
        $("setPassword").hidden = true;
        $("login").disabled = false;
        $("recover").disabled = false;
        setSession("تم تعيين كلمة مرور حساب الاختبار. سجّل الدخول الآن بالبريد وكلمة المرور الجديدة.");
        $("recoveryStatus").textContent = "تم تغيير كلمة مرور حساب الاختبار فقط. لم يتم تغيير حساب BARAN الإنتاجي.";
        show({ http_status: response.status, message: "Test-project password updated. Sign in again." });
      } else {
        show({ http_status: response.status, error: data?.msg || data?.message || data?.error_description || data?.error || "Password update failed" });
        setSession("لم يتم تغيير كلمة المرور. قد يكون رابط الاستعادة منتهياً أو غير صالح.");
      }
    } catch {
      $("password").value = "";
      show("Network error");
    } finally {
      $("setPassword").disabled = false;
    }
  });

  $("login").addEventListener("click", async () => {
    const email = $("email").value.trim();
    const password = $("password").value;
    $("password").value = "";
    if (!email || !password) {
      show("أدخل بيانات حساب اختبار المالك.");
      return;
    }
    $("login").disabled = true;
    setSession("جارٍ التحقق من الحساب عبر Supabase Auth…");
    try {
      const response = await fetch(SUPABASE_URL + "/auth/v1/token?grant_type=password", {
        method: "POST",
        headers: { "apikey": PUBLISHABLE_KEY, "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
        cache: "no-store",
        credentials: "omit"
      });
      const data = await response.json();
      if (!response.ok || typeof data.access_token !== "string") {
        accessToken = null;
        setAuthenticated(false);
        setSession("فشل تسجيل الدخول. تحقق من حساب الاختبار أو استخدم طريقة دخول متاحة في مشروع الاختبار.");
        show({ http_status: response.status, error: data.msg || data.message || data.error_description || data.error || "Authentication failed" });
        return;
      }
      accessToken = data.access_token;
      setAuthenticated(true);
      setSession("تم تسجيل الدخول. لم يتم بعد إثبات صلاحية المالك؛ شغّل الاختبار التالي.");
      show("تم التحقق من جلسة Supabase Auth. لم تُعرض بيانات الجلسة.");
    } catch {
      accessToken = null;
      setAuthenticated(false);
      setSession("تعذر الاتصال ببيئة الاختبار.");
      show("Network error");
    } finally {
      $("login").disabled = false;
      $("password").value = "";
    }
  });

  $("ownerTest").addEventListener("click", async () => {
    if (!accessToken) return;
    $("ownerTest").disabled = true;
    show("جارٍ تنفيذ طلب قراءة محدود…");
    try {
      const result = await invoke(accessToken);
      show(result);
      if (result.http_status === 200 && result.response?.data?.events?.length === 0) {
        setSession("نجاح: الحساب اجتاز تحقق المالك، والقراءة الفارغة سُجلت.");
      } else if (result.http_status === 403) {
        setSession("مرفوض: الحساب مسجل لكنه ليس حساب المالك المحدد.");
      } else {
        setSession("اكتمل الطلب؛ راجع رمز HTTP والنتيجة الظاهرة.");
      }
    } catch {
      show("Network error");
      setSession("تعذر الوصول إلى بوابة الاختبار.");
    } finally {
      $("ownerTest").disabled = !accessToken;
    }
  });

  $("invalidTest").addEventListener("click", async () => {
    $("invalidTest").disabled = true;
    try {
      const result = await invoke("invalid.test.token");
      show(result);
      setSession(result.http_status === 401 ? "نجاح: رفضت المنصة رمز الجلسة غير الصالح." : "راجع نتيجة اختبار الرمز غير الصالح.");
    } catch {
      show("Network error");
    } finally {
      $("invalidTest").disabled = false;
    }
  });

  $("logout").addEventListener("click", async () => {
    const token = accessToken;
    accessToken = null;
    setAuthenticated(false);
    setSession("تم مسح رمز الوصول من ذاكرة الصفحة.");
    if (token) {
      try {
        await fetch(SUPABASE_URL + "/auth/v1/logout", {
          method: "POST",
          headers: { "apikey": PUBLISHABLE_KEY, "Authorization": "Bearer " + token },
          cache: "no-store",
          credentials: "omit"
        });
      } catch { /* Local token is already cleared. */ }
    }
    show("تم إنهاء الجلسة ومسح الرمز من الذاكرة.");
  });
})();
