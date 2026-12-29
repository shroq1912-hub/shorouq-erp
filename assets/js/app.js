(function () {
  const cfg = window.SHOROUQ_CONFIG || {};
  const fallbackStore = window.SHOROUQ_STORE || {
    projects: [],
    ledger: [],
    chvs: [],
    budgets: [],
    auditLogs: []
  };

  const state = {
    role: "موظف إدخال البيانات",
    projects: [...(fallbackStore.projects || [])],
    ledger: [...(fallbackStore.ledger || [])],
    chvs: [...(fallbackStore.chvs || [])],
    budgets: [...(fallbackStore.budgets || [])],
    auditLogs: [...(fallbackStore.auditLogs || [])],
    syncStatus: "محلي"
  };

  function hasGasUrl() {
    return typeof cfg.gasWebAppUrl === "string" && cfg.gasWebAppUrl.startsWith("https://script.google.com/");
  }

  function nowStamp() {
    return new Date().toISOString().slice(0, 16).replace("T", " ");
  }

  async function apiGetBootstrap() {
    if (!hasGasUrl()) return null;
    const url = `${cfg.gasWebAppUrl}?action=bootstrap&_t=${Date.now()}`;
    const res = await fetch(url, { method: "GET" });
    const data = await res.json();
    if (!data || !data.ok) throw new Error((data && data.error) || "فشل جلب البيانات");
    return data;
  }

  async function apiPost(payload) {
    if (!hasGasUrl()) return { ok: false, offline: true };
    const res = await fetch(cfg.gasWebAppUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain;charset=utf-8" },
      body: JSON.stringify(payload)
    });
    const data = await res.json();
    if (!data || !data.ok) throw new Error((data && data.error) || "فشل تنفيذ العملية");
    return data;
  }

  async function refreshFromSheet() {
    if (!hasGasUrl()) {
      state.syncStatus = "وضع محلي (بدون رابط GAS)";
      renderAll();
      return;
    }
    try {
      state.syncStatus = "جاري المزامنة...";
      renderSyncBadge();
      const data = await apiGetBootstrap();
      if (Array.isArray(data.projects)) state.projects = data.projects;
      if (Array.isArray(data.ledger)) state.ledger = data.ledger;
      if (Array.isArray(data.chvs)) state.chvs = data.chvs;
      if (Array.isArray(data.budgets)) state.budgets = data.budgets;
      if (Array.isArray(data.auditLogs)) state.auditLogs = data.auditLogs;
      state.syncStatus = "متصل بـ Google Sheets";
    } catch (err) {
      console.error(err);
      state.syncStatus = "تعذر الاتصال — عرض النسخة المحلية";
    }
    renderAll();
  }

  window.addLedgerEntry = async function (tx) {
    const currency = tx.currency === "USD" ? "USD" : "SDG";
    const amountOrig = Number(tx.amountOrig || 0);
    const fxRate = currency === "USD" ? 1 : Math.max(1, Number(tx.fxRate || cfg.defaultFxRate || 600));
    const amountUsd = Number((currency === "USD" ? amountOrig : amountOrig / fxRate).toFixed(2));
    const record = {
      id: tx.id || ("TX-" + Date.now().toString().slice(-6)),
      date: tx.date || new Date().toISOString().slice(0, 10),
      type: tx.type === "income" ? "income" : "expense",
      project_code: tx.projectCode || "SHARE-MTM",
      category: tx.category || "تشغيل",
      amount_orig: amountOrig,
      currency,
      fx_rate: fxRate,
      amount_usd: amountUsd,
      status: "draft",
      created_by: state.role,
      approved_by: ""
    };

    state.ledger.unshift(record);
    state.auditLogs.unshift({
      timestamp: nowStamp(),
      role: state.role,
      action: `إضافة قيد ${record.id} (${amountOrig} ${currency})`
    });
    renderAll();

    if (hasGasUrl()) {
      try {
        await apiPost({ action: "add_ledger", role: state.role, tx: record });
        await refreshFromSheet();
      } catch (err) {
        alert("تم حفظ القيد محلياً لكن تعذر إرساله للشيت: " + err.message);
      }
    }
  };

  window.approveLedgerEntry = async function (id) {
    const approvers = cfg.approverRoles || ["مدير النظام", "المدير التنفيذي", "المدير المالي"];
    if (!approvers.includes(state.role)) {
      alert("الدور الحالي لا يملك صلاحية الاعتماد.");
      return;
    }

    const item = state.ledger.find(r => String(r.id) === String(id));
    if (item) {
      item.status = "approved";
      item.approved_by = state.role;
    }
    renderAll();

    if (hasGasUrl()) {
      try {
        await apiPost({ action: "approve_ledger", role: state.role, id });
        await refreshFromSheet();
      } catch (err) {
        alert("تعذر تحديث الاعتماد في الشيت: " + err.message);
      }
    }
  };

  window.addProjectEntry = async function (proj) {
    const record = {
      code: (proj.code || "").trim(),
      name: (proj.name || "").trim(),
      donor: (proj.donor || "").trim(),
      location: (proj.location || "").trim(),
      status: proj.status || "نشط"
    };
    state.projects.unshift(record);
    state.auditLogs.unshift({
      timestamp: nowStamp(),
      role: state.role,
      action: `إضافة مشروع ${record.code} — ${record.name}`
    });
    renderAll();

    if (hasGasUrl()) {
      try {
        await apiPost({ action: "add_project", role: state.role, project: record });
        await refreshFromSheet();
      } catch (err) {
        alert("تم حفظ المشروع محلياً لكن تعذر إرساله للشيت: " + err.message);
      }
    }
  };

  window.addChvEntry = async function (chv) {
    const record = {
      id: (chv.id || ("CHV-" + Date.now().toString().slice(-5))).trim(),
      name: (chv.name || "").trim(),
      role: (chv.role || "متطوع").trim(),
      location: (chv.location || "").trim(),
      project_code: (chv.project_code || "SHARE-MTM").trim()
    };
    state.chvs.unshift(record);
    state.auditLogs.unshift({
      timestamp: nowStamp(),
      role: state.role,
      action: `إضافة كادر/متطوع ${record.id} — ${record.name}`
    });
    renderAll();

    if (hasGasUrl()) {
      try {
        await apiPost({ action: "add_chv", role: state.role, chv: record });
        await refreshFromSheet();
      } catch (err) {
        alert("تم حفظ الكادر محلياً لكن تعذر إرساله للشيت: " + err.message);
      }
    }
  };

  window.addBudgetEntry = async function (budget) {
    const record = {
      project_code: (budget.project_code || "SHARE-MTM").trim(),
      activity_name: (budget.activity_name || "").trim(),
      budget_usd: Number(budget.budget_usd || 0),
      status: budget.status || "قيد التنفيذ"
    };
    state.budgets.unshift(record);
    state.auditLogs.unshift({
      timestamp: nowStamp(),
      role: state.role,
      action: `إضافة ميزانية/نشاط ${record.activity_name} (${record.budget_usd} USD)`
    });
    renderAll();

    if (hasGasUrl()) {
      try {
        await apiPost({ action: "add_budget", role: state.role, budget: record });
        await refreshFromSheet();
      } catch (err) {
        alert("تم حفظ الميزانية محلياً لكن تعذر إرسالها للشيت: " + err.message);
      }
    }
  };

  window.setUserRole = function (role) {
    state.role = role;
    renderAll();
  };

  window.refreshShorouqERP = refreshFromSheet;

  function renderSyncBadge() {
    const el = document.getElementById("sync-status");
    if (el) el.textContent = state.syncStatus;
  }

  function renderAll() {
    renderSyncBadge();
    if (typeof window.renderShorouqERP === "function") {
      window.renderShorouqERP(state);
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    renderAll();
    refreshFromSheet();
  });
})();
