function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function statusBadge(status) {
  const map = {
    approved: '<span class="badge badge-success">مُفعّل / مقبول</span>',
    pending: '<span class="badge badge-warning">قيد المراجعة</span>',
    rejected: '<span class="badge badge-danger">مرفوض</span>',
    suspended: '<span class="badge badge-danger">موقوف</span>'
  };
  return map[status] || `<span class="badge badge-navy">${escapeHtml(status)}</span>`;
}

function paymentMethodLabel(method) {
  const map = {
    instapay: 'إنستا باي (InstaPay)',
    visa: 'فيزا / ماستركارد',
    vodafone_cash: 'محفظة إلكترونية',
    bank_transfer: 'تحويل بنكي دولي'
  };
  return map[method] || method;
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

export async function renderAdminDashboard(container, { api, toast, openModal, closeModal, refreshSiteData }) {
  let activeTab = window.__shozoorDashTab || 'overview';
  let adminData = null;
  let userFilter = 'all';

  async function loadOverview() {
    adminData = await api('/api/admin/overview');
    render();
  }

  function setTab(tab) {
    activeTab = tab;
    window.__shozoorDashTab = tab;
    render();
  }

  function render() {
    if (!adminData) {
      container.innerHTML = '<div class="container section"><p>جاري تحميل لوحة التحكم...</p></div>';
      return;
    }

    const { stats, users, payments, courses, articles, literaryWorks, books, libraryItems, messages, subscribers, settings } = adminData;

    container.innerHTML = `
      <div class="container dashboard-shell">
        <aside class="dash-sidebar">
          <h3>لوحة تحكم شذور</h3>
          <div class="dash-nav">
            <button class="dash-tab ${activeTab === 'overview' ? 'active' : ''}" data-tab="overview">
              <span>نظرة عامة</span>
            </button>
            <button class="dash-tab ${activeTab === 'payments' ? 'active' : ''}" data-tab="payments">
              <span>طلبات الدفع والاشتراكات</span>
              ${stats.pendingPayments ? `<span class="badge badge-warning">${stats.pendingPayments}</span>` : ''}
            </button>
            <button class="dash-tab ${activeTab === 'users' ? 'active' : ''}" data-tab="users">
              <span>الطلاب والموافقات</span>
              ${stats.pendingUsers ? `<span class="badge badge-warning">${stats.pendingUsers}</span>` : ''}
            </button>
            <button class="dash-tab ${activeTab === 'courses' ? 'active' : ''}" data-tab="courses">
              <span>الدورات والدروس</span>
            </button>
            <button class="dash-tab ${activeTab === 'articles' ? 'active' : ''}" data-tab="articles">
              <span>الأبحاث والمقالات</span>
            </button>
            <button class="dash-tab ${activeTab === 'oasis' ? 'active' : ''}" data-tab="oasis">
              <span>الواحة الأدبية والكتب</span>
            </button>
            <button class="dash-tab ${activeTab === 'library' ? 'active' : ''}" data-tab="library">
              <span>المكتبة المجانية</span>
            </button>
            <button class="dash-tab ${activeTab === 'messages' ? 'active' : ''}" data-tab="messages">
              <span>الرسائل والبريد</span>
              ${stats.unreadMessages ? `<span class="badge badge-gold">${stats.unreadMessages}</span>` : ''}
            </button>
            <button class="dash-tab ${activeTab === 'settings' ? 'active' : ''}" data-tab="settings">
              <span>إعدادات الموقع ومن أنا</span>
            </button>
          </div>
        </aside>

        <section class="dash-content" id="dashTabBody">
          ${renderTabBody({ stats, users, payments, courses, articles, literaryWorks, books, libraryItems, messages, subscribers, settings })}
        </section>
      </div>
    `;

    container.querySelectorAll('[data-tab]').forEach((btn) => {
      btn.addEventListener('click', () => setTab(btn.dataset.tab));
    });

    bindTabEvents();
  }

  function renderTabBody(data) {
    const { stats, users, payments, courses, articles, literaryWorks, books, libraryItems, messages, subscribers, settings } = data;

    if (activeTab === 'overview') {
      const pendingPayments = payments.filter((p) => p.status === 'pending').slice(0, 5);
      const pendingUsers = users.filter((u) => u.role !== 'admin' && u.status === 'pending').slice(0, 5);
      return `
        <h2 style="margin-top:0;color:var(--navy)">مرحباً بكِ في لوحة إدارة منصة شذور</h2>
        <p style="color:var(--muted);margin-top:-6px">ملخص مباشر لطلبات القبول والمدفوعات والمحتوى المنشور على المنصة.</p>

        <div class="stats-grid">
          <div class="stat-card"><small>إجمالي الطلاب المسجلين</small><strong>${stats.totalUsers}</strong></div>
          <div class="stat-card"><small>حسابات بانتظار الموافقة</small><strong style="color:var(--warning)">${stats.pendingUsers}</strong></div>
          <div class="stat-card"><small>مدفوعات بانتظار المراجعة</small><strong style="color:var(--warning)">${stats.pendingPayments}</strong></div>
          <div class="stat-card"><small>الإيرادات المعتمدة</small><strong style="color:var(--emerald)">${stats.revenueEgp} ج.م / $${stats.revenueUsd}</strong></div>
          <div class="stat-card"><small>الدورات التدريبية</small><strong>${stats.coursesCount}</strong></div>
          <div class="stat-card"><small>الأبحاث والمقالات</small><strong>${stats.articlesCount}</strong></div>
          <div class="stat-card"><small>الواحة الأدبية والكتب</small><strong>${stats.literaryCount + stats.booksCount}</strong></div>
          <div class="stat-card"><small>مشتركو القائمة البريدية</small><strong>${stats.subscribersCount}</strong></div>
        </div>

        <div class="grid-2">
          <div class="card">
            <h3 class="card-title">أحدث طلبات الدفع المعلقة</h3>
            ${pendingPayments.length === 0 ? '<p class="card-desc">لا توجد طلبات دفع معلقة حالياً.</p>' : pendingPayments.map((p) => `
              <div style="padding:10px;border:1px solid var(--border);border-radius:8px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                <div>
                  <strong>${escapeHtml(p.user_name)}</strong> (${escapeHtml(p.user_phone)})<br/>
                  <small>${escapeHtml(p.course_title || 'عضوية شاملة')} — ${p.amount} ${p.currency} (${paymentMethodLabel(p.payment_method)})</small>
                </div>
                <div style="display:flex;gap:6px">
                  <button class="btn btn-success btn-sm" data-approve-payment="${p.id}">موافقة وتفعيل</button>
                </div>
              </div>
            `).join('')}
          </div>

          <div class="card">
            <h3 class="card-title">مسجلون جدد بانتظار الإذن</h3>
            ${pendingUsers.length === 0 ? '<p class="card-desc">جميع الحسابات تم البتّ فيها.</p>' : pendingUsers.map((u) => `
              <div style="padding:10px;border:1px solid var(--border);border-radius:8px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap">
                <div>
                  <strong>${escapeHtml(u.full_name)}</strong><br/>
                  <small dir="ltr">${escapeHtml(u.full_phone)}</small> &bull; <small>${escapeHtml(u.country_name)}</small>
                </div>
                <div style="display:flex;gap:6px">
                  <button class="btn btn-success btn-sm" data-user-status="approved" data-user-id="${u.id}">تفعيل الدخول</button>
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      `;
    }

    if (activeTab === 'payments') {
      return `
        <h2 style="margin-top:0;color:var(--navy)">مراجعة طلبات الدفع والاشتراكات</h2>
        <p style="color:var(--muted)">عند الموافقة على أي طلب دفع، يتم تفعيل حساب الطالب وفتح الدورة له تلقائياً.</p>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>الطالب والهاتف</th>
                <th>الدورة المطلوبة</th>
                <th>الوسيلة والمبلغ</th>
                <th>المرجع / الإيصال</th>
                <th>الحالة</th>
                <th>إجراء الأدمن</th>
              </tr>
            </thead>
            <tbody>
              ${payments.map((p) => `
                <tr>
                  <td>
                    <strong>${escapeHtml(p.user_name)}</strong><br/>
                    <small dir="ltr">${escapeHtml(p.user_phone)}</small><br/>
                    <small style="color:var(--muted)">${escapeHtml(p.user_country)}</small>
                  </td>
                  <td>${escapeHtml(p.course_title || 'اشتراك عام بالمنصة')}</td>
                  <td>
                    <strong>${p.amount} ${escapeHtml(p.currency)}</strong><br/>
                    <small>${paymentMethodLabel(p.payment_method)}</small>
                    ${p.card_last4 ? `<br/><small>بطاقة تنتهي بـ ${escapeHtml(p.card_last4)}</small>` : ''}
                  </td>
                  <td>
                    ${p.transaction_ref ? `<div><code>${escapeHtml(p.transaction_ref)}</code></div>` : ''}
                    ${p.receipt_url ? `<button class="btn btn-ghost btn-sm" data-view-receipt="${escapeHtml(p.receipt_url)}">عرض الإيصال</button>` : ''}
                    ${p.payer_note ? `<div style="font-size:0.78rem;color:var(--muted);margin-top:4px">${escapeHtml(p.payer_note)}</div>` : ''}
                  </td>
                  <td>${statusBadge(p.status)}</td>
                  <td>
                    <div style="display:flex;gap:6px;flex-wrap:wrap">
                      ${p.status !== 'approved' ? `<button class="btn btn-success btn-sm" data-approve-payment="${p.id}">موافقة وفتح</button>` : ''}
                      ${p.status !== 'rejected' ? `<button class="btn btn-danger btn-sm" data-reject-payment="${p.id}">رفض</button>` : ''}
                    </div>
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    if (activeTab === 'users') {
      const students = users.filter((u) => userFilter === 'all' || u.status === userFilter);
      return `
        <div class="toolbar">
          <div>
            <h2 style="margin:0;color:var(--navy)">إدارة الطلاب وأذونات الدخول</h2>
            <small style="color:var(--muted)">يمكن لأي شخص من أي دولة التسجيل، ولا يدخل المحتوى المدفوع إلا بإذنك.</small>
          </div>
          <div class="filter-pills">
            <button class="pill ${userFilter === 'all' ? 'active' : ''}" data-ufilter="all">الكل (${users.length})</button>
            <button class="pill ${userFilter === 'pending' ? 'active' : ''}" data-ufilter="pending">بانتظار الموافقة</button>
            <button class="pill ${userFilter === 'approved' ? 'active' : ''}" data-ufilter="approved">مُفعّل</button>
            <button class="pill ${userFilter === 'suspended' ? 'active' : ''}" data-ufilter="suspended">موقوف/مرفوض</button>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>الاسم</th>
                <th>الدولة</th>
                <th>رقم الهاتف الدولي</th>
                <th>الصلاحية</th>
                <th>الحالة</th>
                <th>التحكم</th>
              </tr>
            </thead>
            <tbody>
              ${students.map((u) => `
                <tr>
                  <td><strong>${escapeHtml(u.full_name)}</strong><br/><small style="color:var(--muted)">${escapeHtml(u.admin_note || '')}</small></td>
                  <td>${escapeHtml(u.country_name)} (${escapeHtml(u.country_code)})</td>
                  <td dir="ltr">${escapeHtml(u.full_phone)}</td>
                  <td>${u.role === 'admin' ? '<span class="badge badge-gold">إدارة / معلمة</span>' : '<span class="badge badge-navy">طالب</span>'}</td>
                  <td>${statusBadge(u.status)}</td>
                  <td>
                    ${u.role === 'admin' ? '<small style="color:var(--muted)">الحساب الرئيسي</small>' : `
                      <div style="display:flex;gap:6px;flex-wrap:wrap">
                        ${u.status !== 'approved' ? `<button class="btn btn-success btn-sm" data-user-status="approved" data-user-id="${u.id}">موافقة</button>` : ''}
                        ${u.status !== 'suspended' ? `<button class="btn btn-ghost btn-sm" data-user-status="suspended" data-user-id="${u.id}">إيقاف</button>` : ''}
                        <button class="btn btn-danger btn-sm" data-delete-user="${u.id}">حذف</button>
                      </div>
                    `}
                  </td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `;
    }

    if (activeTab === 'courses') {
      return `
        <h2 style="margin-top:0;color:var(--navy)">إدارة أكاديمية شذور والدورات</h2>
        <form id="addCourseForm" class="card" style="margin-bottom:22px;background:var(--cream)">
          <h3 class="card-title">إضافة دورة تدريبية جديدة</h3>
          <div class="form-row-2">
            <div class="form-group">
              <label>عنوان الدورة</label>
              <input class="form-control" name="title" required placeholder="مثال: مهارات التحقيق التاريخي" />
            </div>
            <div class="form-group">
              <label>المسار التدريبي</label>
              <select class="form-control" name="track">
                <option>البحث العلمي والتاريخي</option>
                <option>التطوير التربوي والمهني</option>
                <option>الكتابة الإبداعية</option>
              </select>
            </div>
          </div>
          <div class="form-row-2">
            <div class="form-group">
              <label>السعر بالجنيه المصري (EGP)</label>
              <input class="form-control" name="price_egp" type="number" min="0" value="850" required />
            </div>
            <div class="form-group">
              <label>السعر بالدولار الدولي (USD)</label>
              <input class="form-control" name="price_usd" type="number" min="0" value="25" required />
            </div>
          </div>
          <div class="form-row-2">
            <div class="form-group">
              <label>المدة وعدد الدروس</label>
              <input class="form-control" name="duration_label" placeholder="4 أسابيع • 10 دروس" />
            </div>
            <div class="form-group">
              <label>رابط فيديو تعريفي (يوتيوب - اختياري)</label>
              <input class="form-control" name="intro_video_url" placeholder="https://www.youtube.com/watch?v=..." />
            </div>
          </div>
          <div class="form-group">
            <label>نبذة تعريفية</label>
            <textarea class="form-control" name="summary" rows="2" required></textarea>
          </div>
          <div class="form-row-2">
            <div class="form-group">
              <label>الفئة المستهدفة</label>
              <input class="form-control" name="target_audience" placeholder="الباحثون، المعلمون، والمهتمون بالأدب" />
            </div>
            <div class="form-group">
              <label>محاور الدورة (كل محور في سطر مستقل)</label>
              <textarea class="form-control" name="syllabus" rows="3" placeholder="المحور الأول&#10;المحور الثاني"></textarea>
            </div>
          </div>
          <button type="submit" class="btn btn-primary">حفظ ونشر الدورة</button>
        </form>

        <div style="display:flex;flex-direction:column;gap:14px">
          ${courses.map((c) => `
            <div class="card">
              <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;flex-wrap:wrap">
                <div>
                  <span class="badge badge-emerald">${escapeHtml(c.track)}</span>
                  <h3 class="card-title" style="margin-top:6px">${escapeHtml(c.title)}</h3>
                  <small style="color:var(--muted)">${c.price_egp} ج.م / $${c.price_usd} &bull; عدد الدروس: ${c.lessons.length}</small>
                </div>
                <div style="display:flex;gap:8px">
                  <button class="btn btn-outline btn-sm" data-add-lesson-modal="${c.id}" data-course-title="${escapeHtml(c.title)}">+ إضافة درس محمي</button>
                  <button class="btn btn-danger btn-sm" data-delete-course="${c.id}">حذف الدورة</button>
                </div>
              </div>
              ${c.lessons.length ? `
                <div style="margin-top:8px;padding-top:10px;border-top:1px solid var(--border);display:flex;flex-direction:column;gap:6px">
                  ${c.lessons.map((l, idx) => `
                    <div style="display:flex;justify-content:space-between;align-items:center;font-size:0.86rem;background:var(--cream);padding:6px 10px;border-radius:6px">
                      <span>${idx + 1}. ${escapeHtml(l.title)}</span>
                      <button class="btn btn-ghost btn-sm" data-delete-lesson="${l.id}">حذف</button>
                    </div>
                  `).join('')}
                </div>
              ` : ''}
            </div>
          `).join('')}
        </div>
      `;
    }

    if (activeTab === 'articles') {
      return `
        <h2 style="margin-top:0;color:var(--navy)">إدارة الأبحاث والمقالات</h2>
        <form id="addArticleForm" class="card" style="margin-bottom:20px;background:var(--cream)">
          <h3 class="card-title">نشر مقال أو ملخص بحثي جديد</h3>
          <div class="form-row-2">
            <div class="form-group">
              <label>عنوان المقال</label>
              <input class="form-control" name="title" required />
            </div>
            <div class="form-group">
              <label>التصنيف</label>
              <select class="form-control" name="category">
                <option>مقالات تاريخية</option>
                <option>ملخصات أبحاث</option>
                <option>مقالات تربوية</option>
              </select>
            </div>
          </div>
          <div class="form-row-2">
            <div class="form-group">
              <label>مقتطف تعريفي قصير</label>
              <input class="form-control" name="excerpt" required />
            </div>
            <div class="form-group">
              <label>مدة القراءة</label>
              <input class="form-control" name="reading_time" value="5 دقائق" />
            </div>
          </div>
          <div class="form-group">
            <label>نص المقال الكامل</label>
            <textarea class="form-control" name="content" rows="4" required></textarea>
          </div>
          <button type="submit" class="btn btn-primary">نشر المقال</button>
        </form>

        <div style="display:flex;flex-direction:column;gap:10px">
          ${articles.map((a) => `
            <div class="card" style="flex-direction:row;justify-content:space-between;align-items:center">
              <div>
                <span class="badge badge-navy">${escapeHtml(a.category)}</span>
                <strong style="display:block;margin-top:4px">${escapeHtml(a.title)}</strong>
              </div>
              <button class="btn btn-danger btn-sm" data-delete-article="${a.id}">حذف</button>
            </div>
          `).join('')}
        </div>
      `;
    }

    if (activeTab === 'oasis') {
      return `
        <h2 style="margin-top:0;color:var(--navy)">إدارة الواحة الأدبية والمؤلفات</h2>
        <div class="grid-2" style="margin-bottom:22px">
          <form id="addLiteraryForm" class="card" style="background:#FFFDF8;border-color:var(--gold-soft)">
            <h3 class="card-title">إضافة خاطرة / نثرية / شذرة أدبية</h3>
            <div class="form-group">
              <label>العنوان</label>
              <input class="form-control" name="title" required />
            </div>
            <div class="form-row-2">
              <div class="form-group">
                <label>النوع</label>
                <select class="form-control" name="kind">
                  <option>شذرة أدبية</option>
                  <option>نثرية</option>
                  <option>خاطرة</option>
                  <option>تأمل إنساني</option>
                </select>
              </div>
              <div class="form-group">
                <label>الوسم الشعوري</label>
                <input class="form-control" name="mood_tag" placeholder="تأمل / سكينة / وجدان" />
              </div>
            </div>
            <div class="form-group">
              <label>النص الأدبي</label>
              <textarea class="form-control" name="content" rows="4" required></textarea>
            </div>
            <button type="submit" class="btn btn-gold">نشر في الواحة الأدبية</button>
          </form>

          <form id="addBookForm" class="card" style="background:var(--cream)">
            <h3 class="card-title">إضافة كتاب أو مؤلّف منشور</h3>
            <div class="form-row-2">
              <div class="form-group">
                <label>عنوان الكتاب</label>
                <input class="form-control" name="title" required />
              </div>
              <div class="form-group">
                <label>النوع</label>
                <select class="form-control" name="genre">
                  <option>كتاب تاريخي</option>
                  <option>عمل أدبي</option>
                  <option>رواية</option>
                  <option>دراسة بحثية</option>
                </select>
              </div>
            </div>
            <div class="form-row-2">
              <div class="form-group">
                <label>سنة الإصدار</label>
                <input class="form-control" name="publish_year" value="2026" />
              </div>
              <div class="form-group">
                <label>صورة الغلاف (اختياري)</label>
                <input class="form-control" type="file" name="cover_file" accept="image/*" />
              </div>
            </div>
            <div class="form-group">
              <label>نبذة تعريفية</label>
              <textarea class="form-control" name="description" rows="2" required></textarea>
            </div>
            <div class="form-group">
              <label>مقتطف من الكتاب</label>
              <input class="form-control" name="excerpt" />
            </div>
            <div class="form-group">
              <label>رابط الطلب أو التحميل</label>
              <input class="form-control" name="order_url" value="#contact" />
            </div>
            <button type="submit" class="btn btn-primary">إضافة الكتاب</button>
          </form>
        </div>

        <h3>النصوص المنشورة في الواحة</h3>
        <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:20px">
          ${literaryWorks.map((w) => `
            <div class="card" style="flex-direction:row;justify-content:space-between;align-items:center">
              <div><span class="badge badge-gold">${escapeHtml(w.kind)}</span> <strong>${escapeHtml(w.title)}</strong></div>
              <button class="btn btn-danger btn-sm" data-delete-literary="${w.id}">حذف</button>
            </div>
          `).join('')}
        </div>

        <h3>المؤلفات والكتب</h3>
        <div style="display:flex;flex-direction:column;gap:8px">
          ${books.map((b) => `
            <div class="card" style="flex-direction:row;justify-content:space-between;align-items:center">
              <div><span class="badge badge-emerald">${escapeHtml(b.genre)}</span> <strong>${escapeHtml(b.title)}</strong></div>
              <button class="btn btn-danger btn-sm" data-delete-book="${b.id}">حذف</button>
            </div>
          `).join('')}
        </div>
      `;
    }

    if (activeTab === 'library') {
      return `
        <h2 style="margin-top:0;color:var(--navy)">إدارة المكتبة المجانية (PDF & يوتيوب)</h2>
        <form id="addLibraryForm" class="card" style="margin-bottom:20px;background:var(--cream)">
          <h3 class="card-title">إضافة ملف PDF أو محاضرة مرئية مجانية</h3>
          <div class="form-row-2">
            <div class="form-group">
              <label>العنوان</label>
              <input class="form-control" name="title" required />
            </div>
            <div class="form-group">
              <label>النوع</label>
              <select class="form-control" name="item_type" id="libItemType">
                <option value="pdf">ملف PDF للتحميل</option>
                <option value="video">فيديو / محاضرة يوتيوب</option>
              </select>
            </div>
          </div>
          <div class="form-row-2">
            <div class="form-group">
              <label>التصنيف</label>
              <select class="form-control" name="category">
                <option>قوالب بحثية</option>
                <option>ملخصات</option>
                <option>أوراق عمل</option>
                <option>محاضرات مرئية</option>
              </select>
            </div>
            <div class="form-group">
              <label>رفع ملف PDF (أو رابط يوتيوب)</label>
              <input class="form-control" type="file" name="pdf_file" accept=".pdf,application/pdf" />
            </div>
          </div>
          <div class="form-group">
            <label>رابط يوتيوب (إن كان النوع فيديو) أو رابط مباشر للملف</label>
            <input class="form-control" name="youtube_url" placeholder="https://www.youtube.com/watch?v=..." />
          </div>
          <div class="form-group">
            <label>وصف مختصر</label>
            <textarea class="form-control" name="description" rows="2" required></textarea>
          </div>
          <button type="submit" class="btn btn-primary">إضافة للمكتبة المجانية</button>
        </form>

        <div style="display:flex;flex-direction:column;gap:8px">
          ${libraryItems.map((item) => `
            <div class="card" style="flex-direction:row;justify-content:space-between;align-items:center">
              <div>
                <span class="badge badge-navy">${item.item_type === 'pdf' ? 'PDF' : 'فيديو'}</span>
                <strong>${escapeHtml(item.title)}</strong>
                <small style="color:var(--muted);margin-right:8px">${item.item_type === 'pdf' ? `(${item.download_count} تحميل)` : ''}</small>
              </div>
              <button class="btn btn-danger btn-sm" data-delete-lib="${item.id}">حذف</button>
            </div>
          `).join('')}
        </div>
      `;
    }

    if (activeTab === 'messages') {
      return `
        <h2 style="margin-top:0;color:var(--navy)">رسائل الزوار والقائمة البريدية</h2>
        <h3>الرسائل الواردة (${messages.length})</h3>
        <div style="display:flex;flex-direction:column;gap:10px;margin-bottom:24px">
          ${messages.length === 0 ? '<p style="color:var(--muted)">لا توجد رسائل بعد.</p>' : messages.map((m) => `
            <div class="card" style="border-right:4px solid ${m.is_read ? 'var(--border)' : 'var(--gold)'}">
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px">
                <div>
                  <strong>${escapeHtml(m.sender_name)}</strong>
                  ${m.sender_phone ? `<small dir="ltr">(${escapeHtml(m.sender_phone)})</small>` : ''}
                  ${m.sender_email ? `<small>&bull; ${escapeHtml(m.sender_email)}</small>` : ''}
                  <div style="color:var(--emerald);font-weight:700">${escapeHtml(m.subject)}</div>
                </div>
                <div style="display:flex;gap:6px">
                  ${!m.is_read ? `<button class="btn btn-ghost btn-sm" data-read-msg="${m.id}">تحديد كمقروءة</button>` : ''}
                  <button class="btn btn-danger btn-sm" data-delete-msg="${m.id}">حذف</button>
                </div>
              </div>
              <p style="margin:6px 0 0">${escapeHtml(m.message)}</p>
            </div>
          `).join('')}
        </div>

        <h3>مشتركو القائمة البريدية (${subscribers.length})</h3>
        <div class="card">
          ${subscribers.length === 0 ? '<p style="color:var(--muted)">لا يوجد مشتركون بعد.</p>' : subscribers.map((s) => `<span class="badge badge-gold" style="margin:4px">${escapeHtml(s.email)}</span>`).join('')}
        </div>
      `;
    }

    if (activeTab === 'settings') {
      return `
        <h2 style="margin-top:0;color:var(--navy)">إعدادات المنصة وبيانات الدفع وصفحة "من أنا"</h2>
        <form id="settingsForm">
          <div class="form-row-2">
            <div class="form-group">
              <label>عنوان الترحيب الرئيسي (Hero Title)</label>
              <input class="form-control" name="hero_title" value="${escapeHtml(settings.hero_title)}" />
            </div>
            <div class="form-group">
              <label>وصف المنصة الفرعي</label>
              <input class="form-control" name="site_subtitle" value="${escapeHtml(settings.site_subtitle)}" />
            </div>
          </div>
          <div class="form-group">
            <label>الفقرة الترحيبية (Hero Subtitle)</label>
            <textarea class="form-control" name="hero_subtitle" rows="2">${escapeHtml(settings.hero_subtitle)}</textarea>
          </div>

          <hr style="border:none;border-top:1px solid var(--border);margin:18px 0" />
          <h3>صفحة "من أنا"</h3>
          <div class="form-row-2">
            <div class="form-group">
              <label>الاسم التعريفي</label>
              <input class="form-control" name="about_name" value="${escapeHtml(settings.about_name)}" />
            </div>
            <div class="form-group">
              <label>الصفة المهنية والأدبية</label>
              <input class="form-control" name="about_role" value="${escapeHtml(settings.about_role)}" />
            </div>
          </div>
          <div class="form-group">
            <label>السيرة الذاتية</label>
            <textarea class="form-control" name="about_bio" rows="3">${escapeHtml(settings.about_bio)}</textarea>
          </div>
          <div class="form-group">
            <label>المؤهلات والإنجازات (كل بند في سطر)</label>
            <textarea class="form-control" name="about_qualifications" rows="4">${escapeHtml(settings.about_qualifications)}</textarea>
          </div>

          <hr style="border:none;border-top:1px solid var(--border);margin:18px 0" />
          <h3>إعدادات الدفع (إنستا باي & فيزا) والتواصل</h3>
          <div class="form-row-2">
            <div class="form-group">
              <label>عنوان إنستا باي (InstaPay Address)</label>
              <input class="form-control" name="instapay_handle" value="${escapeHtml(settings.instapay_handle)}" />
            </div>
            <div class="form-group">
              <label>رقم هاتف إنستا باي</label>
              <input class="form-control" name="instapay_phone" value="${escapeHtml(settings.instapay_phone)}" />
            </div>
          </div>
          <div class="form-row-2">
            <div class="form-group">
              <label>الاسم الظاهر في التحويل</label>
              <input class="form-control" name="instapay_name" value="${escapeHtml(settings.instapay_name)}" />
            </div>
            <div class="form-group">
              <label>رقم الواتساب للحجز المباشر</label>
              <input class="form-control" name="whatsapp_number" value="${escapeHtml(settings.whatsapp_number)}" />
            </div>
          </div>
          <div class="form-row-2">
            <div class="form-group">
              <label>رابط قناة التلغرام</label>
              <input class="form-control" name="telegram_url" value="${escapeHtml(settings.telegram_url)}" />
            </div>
            <div class="form-group">
              <label>رابط قناة اليوتيوب</label>
              <input class="form-control" name="youtube_url" value="${escapeHtml(settings.youtube_url)}" />
            </div>
          </div>
          <button type="submit" class="btn btn-primary">حفظ كافة الإعدادات</button>
        </form>
      `;
    }

    return '';
  }

  function bindTabEvents() {
    const body = container.querySelector('#dashTabBody');
    if (!body) return;

    body.querySelectorAll('[data-ufilter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        userFilter = btn.dataset.ufilter;
        render();
      });
    });

    body.querySelectorAll('[data-user-status]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.userId;
        const status = btn.dataset.userStatus;
        await api(`/api/admin/users/${id}/status`, {
          method: 'PATCH',
          body: JSON.stringify({ status, admin_note: status === 'approved' ? 'تمت الموافقة من الإدارة' : 'تم الإيقاف بواسطة الإدارة' })
        });
        toast('تم تحديث حالة المستخدم بنجاح', 'success');
        await loadOverview();
      });
    });

    body.querySelectorAll('[data-delete-user]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('هل تريدين حذف هذا المستخدم نهائياً؟')) return;
        await api(`/api/admin/users/${btn.dataset.deleteUser}`, { method: 'DELETE' });
        toast('تم حذف المستخدم', 'success');
        await loadOverview();
      });
    });

    body.querySelectorAll('[data-approve-payment]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/admin/payments/${btn.dataset.approvePayment}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'approved', admin_note: 'تم التحقق من الدفع وتفعيل الدخول' })
        });
        toast('تم تأكيد الدفع وفتح الدورة للطالب!', 'success');
        await loadOverview();
      });
    });

    body.querySelectorAll('[data-reject-payment]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const reason = prompt('سبب الرفض (اختياري):', 'يرجى مراجعة بيانات الإيصال وإعادة الإرسال');
        if (reason === null) return;
        await api(`/api/admin/payments/${btn.dataset.rejectPayment}`, {
          method: 'PATCH',
          body: JSON.stringify({ status: 'rejected', admin_note: reason })
        });
        toast('تم رفض طلب الدفع', 'success');
        await loadOverview();
      });
    });

    body.querySelectorAll('[data-view-receipt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const url = btn.dataset.viewReceipt;
        if (url.endsWith('.pdf')) {
          window.open(url, '_blank');
        } else {
          openModal(`
            <h3 style="margin-top:0">إيصال التحويل المرفق</h3>
            <img src="${escapeHtml(url)}" alt="إيصال التحويل" style="border-radius:10px;max-height:70vh;margin:auto" />
          `);
        }
      });
    });

    const addCourseForm = body.querySelector('#addCourseForm');
    if (addCourseForm) {
      addCourseForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(addCourseForm);
        await api('/api/admin/courses', {
          method: 'POST',
          body: JSON.stringify(Object.fromEntries(fd.entries()))
        });
        toast('تمت إضافة الدورة بنجاح', 'success');
        await refreshSiteData();
        await loadOverview();
      });
    }

    body.querySelectorAll('[data-delete-course]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        if (!confirm('حذف الدورة مع دروسها؟')) return;
        await api(`/api/admin/courses/${btn.dataset.deleteCourse}`, { method: 'DELETE' });
        toast('تم حذف الدورة', 'success');
        await refreshSiteData();
        await loadOverview();
      });
    });

    body.querySelectorAll('[data-add-lesson-modal]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cid = btn.dataset.addLessonModal;
        openModal(`
          <h3 style="margin-top:0">إضافة درس جديد — ${escapeHtml(btn.dataset.courseTitle)}</h3>
          <form id="modalLessonForm">
            <div class="form-group"><label>عنوان الدرس</label><input class="form-control" name="title" required /></div>
            <div class="form-group"><label>وصف الدرس</label><textarea class="form-control" name="description" rows="2"></textarea></div>
            <div class="form-group"><label>رابط فيديو الدرس (يوتيوب أو فيديو)</label><input class="form-control" name="video_url" placeholder="https://www.youtube.com/watch?v=..." /></div>
            <div class="form-group"><label>رابط مرفق PDF (اختياري)</label><input class="form-control" name="attachment_url" /></div>
            <button type="submit" class="btn btn-primary">حفظ الدرس</button>
          </form>
        `);
        document.getElementById('modalLessonForm').addEventListener('submit', async (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          await api(`/api/admin/courses/${cid}/lessons`, {
            method: 'POST',
            body: JSON.stringify(Object.fromEntries(fd.entries()))
          });
          closeModal();
          toast('تمت إضافة الدرس بنجاح', 'success');
          await loadOverview();
        });
      });
    });

    body.querySelectorAll('[data-delete-lesson]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/admin/lessons/${btn.dataset.deleteLesson}`, { method: 'DELETE' });
        toast('تم حذف الدرس', 'success');
        await loadOverview();
      });
    });

    const addArticleForm = body.querySelector('#addArticleForm');
    if (addArticleForm) {
      addArticleForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(addArticleForm);
        await api('/api/admin/articles', { method: 'POST', body: JSON.stringify(Object.fromEntries(fd.entries())) });
        toast('تم نشر المقال بنجاح', 'success');
        await refreshSiteData();
        await loadOverview();
      });
    }

    body.querySelectorAll('[data-delete-article]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/admin/articles/${btn.dataset.deleteArticle}`, { method: 'DELETE' });
        toast('تم حذف المقال', 'success');
        await refreshSiteData();
        await loadOverview();
      });
    });

    const addLiteraryForm = body.querySelector('#addLiteraryForm');
    if (addLiteraryForm) {
      addLiteraryForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(addLiteraryForm);
        await api('/api/admin/literary', { method: 'POST', body: JSON.stringify(Object.fromEntries(fd.entries())) });
        toast('تم النشر في الواحة الأدبية', 'success');
        await refreshSiteData();
        await loadOverview();
      });
    }

    body.querySelectorAll('[data-delete-literary]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/admin/literary/${btn.dataset.deleteLiterary}`, { method: 'DELETE' });
        toast('تم حذف النص الأدبي', 'success');
        await refreshSiteData();
        await loadOverview();
      });
    });

    const addBookForm = body.querySelector('#addBookForm');
    if (addBookForm) {
      addBookForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(addBookForm);
        const payload = Object.fromEntries(fd.entries());
        const file = addBookForm.querySelector('[name="cover_file"]').files[0];
        if (file) {
          payload.cover_data_url = await fileToDataUrl(file);
          payload.cover_filename = file.name;
        }
        delete payload.cover_file;
        await api('/api/admin/books', { method: 'POST', body: JSON.stringify(payload) });
        toast('تمت إضافة الكتاب بنجاح', 'success');
        await refreshSiteData();
        await loadOverview();
      });
    }

    body.querySelectorAll('[data-delete-book]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/admin/books/${btn.dataset.deleteBook}`, { method: 'DELETE' });
        toast('تم حذف الكتاب', 'success');
        await refreshSiteData();
        await loadOverview();
      });
    });

    const addLibraryForm = body.querySelector('#addLibraryForm');
    if (addLibraryForm) {
      addLibraryForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(addLibraryForm);
        const payload = Object.fromEntries(fd.entries());
        const file = addLibraryForm.querySelector('[name="pdf_file"]').files[0];
        if (file) {
          payload.file_data_url = await fileToDataUrl(file);
          payload.file_name = file.name;
        }
        delete payload.pdf_file;
        await api('/api/admin/library', { method: 'POST', body: JSON.stringify(payload) });
        toast('تمت إضافة المورد للمكتبة المجانية', 'success');
        await refreshSiteData();
        await loadOverview();
      });
    }

    body.querySelectorAll('[data-delete-lib]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/admin/library/${btn.dataset.deleteLib}`, { method: 'DELETE' });
        toast('تم حذف المورد', 'success');
        await refreshSiteData();
        await loadOverview();
      });
    });

    body.querySelectorAll('[data-read-msg]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/admin/messages/${btn.dataset.readMsg}/read`, { method: 'PATCH' });
        await loadOverview();
      });
    });

    body.querySelectorAll('[data-delete-msg]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await api(`/api/admin/messages/${btn.dataset.deleteMsg}`, { method: 'DELETE' });
        toast('تم حذف الرسالة', 'success');
        await loadOverview();
      });
    });

    const settingsForm = body.querySelector('#settingsForm');
    if (settingsForm) {
      settingsForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(settingsForm);
        await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify(Object.fromEntries(fd.entries())) });
        toast('تم حفظ إعدادات المنصة بنجاح', 'success');
        await refreshSiteData();
        await loadOverview();
      });
    }
  }

  await loadOverview();
}
