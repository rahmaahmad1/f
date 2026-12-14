import { COUNTRIES } from './countries.js';
import { renderAdminDashboard } from './dashboard.js';

const state = {
  user: null,
  enrolledCourseIds: [],
  hasFullAccess: false,
  payments: [],
  siteData: {
    settings: {},
    courses: [],
    articles: [],
    literaryWorks: [],
    books: [],
    libraryItems: []
  },
  route: 'home',
  courseTrackFilter: 'الكل',
  articleCatFilter: 'الكل',
  articleSearch: '',
  libraryTypeFilter: 'الكل'
};

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function toast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = `toast ${type}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => el.remove(), 4500);
}

async function api(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    },
    ...options
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    toast(data.error || 'حدث خطأ أثناء الاتصال بالخادم.', 'error');
    throw new Error(data.error || 'API Error');
  }
  return data;
}

function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

function toYoutubeEmbed(url) {
  if (!url) return '';
  if (url.includes('/embed/')) return url;
  const vMatch = url.match(/[?&]v=([^&]+)/) || url.match(/youtu\.be\/([^?]+)/);
  if (vMatch) return `https://www.youtube.com/embed/${vMatch[1]}`;
  return '';
}

function openModal(html) {
  const backdrop = document.getElementById('modalBackdrop');
  const body = document.getElementById('modalBody');
  body.innerHTML = html;
  backdrop.classList.remove('hidden');
}

function closeModal() {
  document.getElementById('modalBackdrop').classList.add('hidden');
  document.getElementById('modalBody').innerHTML = '';
}

document.getElementById('modalCloseBtn').addEventListener('click', closeModal);
document.getElementById('modalBackdrop').addEventListener('click', (e) => {
  if (e.target.id === 'modalBackdrop') closeModal();
});

// ==================== NAVIGATION & MOBILE MENU ====================
const mobileMenuBtn = document.getElementById('mobileMenuBtn');
const mainNav = document.getElementById('mainNav');

mobileMenuBtn.addEventListener('click', () => {
  const isOpen = mainNav.classList.toggle('open');
  mobileMenuBtn.setAttribute('aria-expanded', String(isOpen));
});

function navigate(route) {
  state.route = route || 'home';
  if (window.location.hash !== `#${state.route}`) {
    window.location.hash = `#${state.route}`;
  }
  mainNav.classList.remove('open');
  mobileMenuBtn.setAttribute('aria-expanded', 'false');
  document.querySelectorAll('.nav-link').forEach((a) => {
    a.classList.toggle('active', a.dataset.nav === state.route);
  });
  renderCurrentView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

document.body.addEventListener('click', (e) => {
  const navTarget = e.target.closest('[data-nav]');
  if (navTarget) {
    e.preventDefault();
    navigate(navTarget.dataset.nav);
  }
});

window.addEventListener('hashchange', () => {
  const h = window.location.hash.replace('#', '') || 'home';
  if (h !== state.route) {
    state.route = h;
    renderCurrentView();
  }
});

// ==================== DATA LOADERS ====================
async function refreshSiteData() {
  state.siteData = await api('/api/site-data');
  const s = state.siteData.settings || {};
  if (s.site_name) document.getElementById('brandTitle').textContent = s.site_name;
  if (s.site_subtitle) document.getElementById('brandSubtitle').textContent = s.site_subtitle;
  renderFooterLinks();
}

async function refreshAuth() {
  const data = await api('/api/auth/me');
  state.user = data.user;
  state.enrolledCourseIds = data.enrolledCourseIds || [];
  state.hasFullAccess = Boolean(data.hasFullAccess);
  state.payments = data.payments || [];
  renderHeaderActions();
  renderStatusBanner();
}

function renderFooterLinks() {
  const s = state.siteData.settings || {};
  const list = document.getElementById('footerSocialLinks');
  list.innerHTML = `
    <li><a href="#contact" data-nav="contact">نموذج المراسلة المباشر</a></li>
    ${s.telegram_url ? `<li><a href="${escapeHtml(s.telegram_url)}" target="_blank" rel="noopener">قناة التلغرام الرسمية</a></li>` : ''}
    ${s.youtube_url ? `<li><a href="${escapeHtml(s.youtube_url)}" target="_blank" rel="noopener">قناة اليوتيوب</a></li>` : ''}
    <li><span>إنستا باي (مصر): <strong style="color:var(--gold-soft)">${escapeHtml(s.instapay_handle || 'shozoor@instapay')}</strong></span></li>
    <li><span>البطاقات البنكية (دولي): Visa / Mastercard</span></li>
  `;
}

function renderHeaderActions() {
  const container = document.getElementById('headerActions');
  if (!state.user) {
    container.innerHTML = `
      <button class="btn btn-outline btn-sm" id="openLoginBtn">دخول</button>
      <button class="btn btn-primary btn-sm" id="openRegisterBtn">تسجيل جديد</button>
    `;
    document.getElementById('openLoginBtn').addEventListener('click', () => openAuthModal('login'));
    document.getElementById('openRegisterBtn').addEventListener('click', () => openAuthModal('register'));
    return;
  }

  const isAdmin = state.user.role === 'admin';
  container.innerHTML = `
    ${isAdmin ? `<button class="btn btn-gold btn-sm" data-nav="dashboard">لوحة التحكم</button>` : `<button class="btn btn-outline btn-sm" data-nav="portal">حسابي ودوراتي</button>`}
    <button class="btn btn-ghost btn-sm" id="logoutBtn">خروج</button>
  `;
  document.getElementById('logoutBtn').addEventListener('click', async () => {
    await api('/api/auth/logout', { method: 'POST' });
    await refreshAuth();
    toast('تم تسجيل الخروج بنجاح.', 'info');
    if (state.route === 'dashboard' || state.route === 'portal') {
      navigate('home');
    } else {
      renderCurrentView();
    }
  });
}

function renderStatusBanner() {
  const banner = document.getElementById('statusBanner');
  if (!state.user || state.user.role === 'admin') {
    banner.classList.add('hidden');
    return;
  }
  if (state.user.status === 'pending') {
    banner.classList.remove('hidden');
    banner.innerHTML = `
      <div class="container status-banner-inner">
        <span><strong>أهلاً ${escapeHtml(state.user.full_name)}:</strong> حسابك مسجل بنجاح وهو الآن <strong>بانتظار موافقة الإدارة</strong> بعد تأكيد الدفع لتفعيل دخولك للدورات المدفوعة.</span>
        <button class="btn btn-gold btn-sm" id="bannerPayBtn">تقديم طلب دفع / اشتراك</button>
      </div>
    `;
    document.getElementById('bannerPayBtn').addEventListener('click', () => openPaymentModal(null));
  } else {
    banner.classList.add('hidden');
  }
}

// ==================== AUTH MODAL (ALL COUNTRIES PHONE + PASSWORD) ====================
function renderCountryOptions() {
  return COUNTRIES.map((c) => `<option value="${c.code}" data-name="${escapeHtml(c.name)}">${c.flag} ${escapeHtml(c.name)} (${c.code === 'custom' ? '+' : c.code})</option>`).join('');
}

function openAuthModal(initialMode = 'login') {
  let mode = initialMode;

  function draw() {
    openModal(`
      <div class="tabs-inline">
        <button class="pill ${mode === 'login' ? 'active' : ''}" id="tabLogin">تسجيل الدخول</button>
        <button class="pill ${mode === 'register' ? 'active' : ''}" id="tabRegister">إنشاء حساب جديد (جميع الدول)</button>
      </div>

      ${mode === 'login' ? `
        <h3 style="margin:0 0 6px;color:var(--navy)">تسجيل الدخول إلى منصة شذور</h3>
        <p style="margin:0 0 16px;color:var(--muted);font-size:0.9rem">أدخل رمز دولتك ورقم الهاتف وكلمة المرور.</p>
        <form id="loginForm">
          <div class="form-group">
            <label>الدولة ورقم الهاتف</label>
            <div class="phone-input-row">
              <select class="form-control" name="country_select" id="loginCountrySelect">${renderCountryOptions()}</select>
              <input class="form-control" name="phone_number" type="tel" dir="ltr" placeholder="1000000000" required />
            </div>
          </div>
          <div class="form-group hidden" id="loginCustomCodeWrap">
            <label>رمز الدولة الدولي (مثال: +48)</label>
            <input class="form-control" name="custom_code" dir="ltr" placeholder="+48" />
          </div>
          <div class="form-group">
            <label>كلمة المرور</label>
            <input class="form-control" name="password" type="password" required placeholder="••••••••" />
          </div>
          <button type="submit" class="btn btn-primary" style="width:100%">دخول إلى المنصة</button>
        </form>
      ` : `
        <h3 style="margin:0 0 6px;color:var(--navy)">إنشاء حساب طالب جديد</h3>
        <p style="margin:0 0 14px;color:var(--muted);font-size:0.88rem">
          التسجيل متاح من <strong>جميع دول العالم</strong> برقم الهاتف. يتم تفعيل الدخول للدورات المدفوعة بموافقة الإدارة بعد سداد الرسوم.
        </p>
        <form id="registerForm">
          <div class="form-group">
            <label>الاسم الكامل</label>
            <input class="form-control" name="full_name" required placeholder="الاسم الثلاثي" />
          </div>
          <div class="form-group">
            <label>الدولة ورقم الهاتف (واتساب / تواصل)</label>
            <div class="phone-input-row">
              <select class="form-control" name="country_select" id="regCountrySelect">${renderCountryOptions()}</select>
              <input class="form-control" name="phone_number" type="tel" dir="ltr" placeholder="501234567" required />
            </div>
          </div>
          <div class="form-row-2 hidden" id="regCustomWrap">
            <div class="form-group">
              <label>اسم الدولة</label>
              <input class="form-control" name="custom_country_name" placeholder="اسم دولتك" />
            </div>
            <div class="form-group">
              <label>رمز الدولة الدولي</label>
              <input class="form-control" name="custom_code" dir="ltr" placeholder="+..." />
            </div>
          </div>
          <div class="form-group">
            <label>كلمة المرور (6 أحرف على الأقل)</label>
            <input class="form-control" name="password" type="password" minlength="6" required placeholder="اختر كلمة مرور قوية" />
          </div>
          <button type="submit" class="btn btn-primary" style="width:100%">إرسال طلب التسجيل</button>
        </form>
      `}
    `);

    document.getElementById('tabLogin').addEventListener('click', () => { mode = 'login'; draw(); });
    document.getElementById('tabRegister').addEventListener('click', () => { mode = 'register'; draw(); });

    const loginSel = document.getElementById('loginCountrySelect');
    if (loginSel) {
      loginSel.addEventListener('change', () => {
        document.getElementById('loginCustomCodeWrap').classList.toggle('hidden', loginSel.value !== 'custom');
      });
      document.getElementById('loginForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const selVal = fd.get('country_select');
        const countryCode = selVal === 'custom' ? fd.get('custom_code') : selVal;
        const data = await api('/api/auth/login', {
          method: 'POST',
          body: JSON.stringify({
            country_code: countryCode,
            phone_number: fd.get('phone_number'),
            password: fd.get('password')
          })
        });
        closeModal();
        await refreshAuth();
        toast(data.message, 'success');
        if (data.user.role === 'admin') navigate('dashboard');
        else renderCurrentView();
      });
    }

    const regSel = document.getElementById('regCountrySelect');
    if (regSel) {
      regSel.addEventListener('change', () => {
        document.getElementById('regCustomWrap').classList.toggle('hidden', regSel.value !== 'custom');
      });
      document.getElementById('registerForm').addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const selVal = fd.get('country_select');
        const opt = regSel.options[regSel.selectedIndex];
        const countryCode = selVal === 'custom' ? fd.get('custom_code') : selVal;
        const countryName = selVal === 'custom' ? (fd.get('custom_country_name') || 'دولي') : (opt.dataset.name || 'دولي');

        const data = await api('/api/auth/register', {
          method: 'POST',
          body: JSON.stringify({
            full_name: fd.get('full_name'),
            country_code: countryCode,
            country_name: countryName,
            phone_number: fd.get('phone_number'),
            password: fd.get('password')
          })
        });
        closeModal();
        await refreshAuth();
        toast(data.message, 'success');
        navigate('portal');
      });
    }
  }

  draw();
}

// ==================== PAYMENT & ENROLLMENT MODAL ====================
function openPaymentModal(course) {
  if (!state.user) {
    toast('يرجى تسجيل الدخول أو إنشاء حساب أولاً قبل إتمام الدفع.', 'info');
    openAuthModal('register');
    return;
  }

  const s = state.siteData.settings || {};
  const courses = state.siteData.courses || [];
  let selectedCourse = course;
  let method = 'instapay';

  function draw() {
    const defaultEgp = selectedCourse ? selectedCourse.price_egp : 1200;
    const defaultUsd = selectedCourse ? selectedCourse.price_usd : 35;

    openModal(`
      <h3 style="margin:0 0 6px;color:var(--navy)">طلب اشتراك ودفع إلكتروني</h3>
      <p style="margin:0 0 14px;color:var(--muted);font-size:0.88rem">
        اختر وسيلة الدفع المناسبة لك؛ فور إرسال الطلب يراجعه الأدمن/المعلم ويوافق على فتح المحتوى لك مباشرة.
      </p>

      <form id="paymentForm">
        <div class="form-group">
          <label>الدورة أو الاشتراك المطلوب</label>
          <select class="form-control" id="payCourseSelect" name="course_id">
            <option value="">اشتراك شامل في المنصة</option>
            ${courses.map((c) => `<option value="${c.id}" ${selectedCourse && selectedCourse.id === c.id ? 'selected' : ''}>${escapeHtml(c.title)} (${c.price_egp} ج.م / $${c.price_usd})</option>`).join('')}
          </select>
        </div>

        <div class="tabs-inline" style="margin-top:10px">
          <button type="button" class="pill ${method === 'instapay' ? 'active' : ''}" data-pm="instapay">إنستا باي (مصر)</button>
          <button type="button" class="pill ${method === 'visa' ? 'active' : ''}" data-pm="visa">فيزا / ماستركارد (دولي)</button>
          <button type="button" class="pill ${method === 'bank_transfer' ? 'active' : ''}" data-pm="bank_transfer">تحويل بنكي / محفظة</button>
        </div>

        ${method === 'instapay' ? `
          <div class="payment-box">
            <strong>بيانات التحويل عبر إنستا باي (InstaPay):</strong>
            <div>عنوان الدفع: <code dir="ltr">${escapeHtml(s.instapay_handle || 'shozoor@instapay')}</code></div>
            <div>رقم الهاتف المربوط: <strong dir="ltr">${escapeHtml(s.instapay_phone || '+20 100 000 0000')}</strong></div>
            <div>الاسم الظاهر: <strong>${escapeHtml(s.instapay_name || 'منصة شذور')}</strong></div>
          </div>
          <div class="form-row-2">
            <div class="form-group">
              <label>المبلغ المحوّل (بالجنيه المصري EGP)</label>
              <input class="form-control" name="amount" type="number" step="1" value="${defaultEgp}" required />
              <input type="hidden" name="currency" value="EGP" />
            </div>
            <div class="form-group">
              <label>رقم مرجع العملية (IPN / Reference)</label>
              <input class="form-control" name="transaction_ref" placeholder="مثال: IPN-884120" />
            </div>
          </div>
          <div class="form-group">
            <label>صورة إيصال التحويل (سكرين شوت)</label>
            <input class="form-control" type="file" name="receipt_file" accept="image/*,.pdf" />
          </div>
        ` : method === 'visa' ? `
          <div class="payment-box">
            <strong>الدفع ببطاقة Visa / Mastercard لجميع الدول:</strong>
            <div>${escapeHtml(s.visa_note || 'يُحفظ آخر 4 أرقام للتحقق الآمن، ويتم التفعيل فور مراجعة الإدارة.')}</div>
          </div>
          <div class="form-row-2">
            <div class="form-group">
              <label>العملة</label>
              <select class="form-control" name="currency" id="visaCurrency">
                <option value="USD">دولار أمريكي (USD) — $${defaultUsd}</option>
                <option value="EGP">جنيه مصري (EGP) — ${defaultEgp} ج.م</option>
              </select>
            </div>
            <div class="form-group">
              <label>المبلغ</label>
              <input class="form-control" name="amount" id="visaAmount" type="number" value="${defaultUsd}" required />
            </div>
          </div>
          <div class="form-group">
            <label>الاسم على البطاقة</label>
            <input class="form-control" name="card_holder" required placeholder="AHMED MOHAMED" />
          </div>
          <div class="form-group">
            <label>رقم البطاقة (Visa / Mastercard)</label>
            <input class="form-control" name="card_number" dir="ltr" maxlength="19" placeholder="4532 •••• •••• 1234" required />
          </div>
          <div class="form-row-2">
            <div class="form-group">
              <label>تاريخ الانتهاء</label>
              <input class="form-control" name="card_exp" dir="ltr" placeholder="MM/YY" required />
            </div>
            <div class="form-group">
              <label>رمز الأمان (CVV)</label>
              <input class="form-control" name="card_cvv" dir="ltr" maxlength="4" type="password" placeholder="•••" required />
            </div>
          </div>
        ` : `
          <div class="payment-box">
            <strong>التحويل البنكي الدولي أو المحفظة الإلكترونية:</strong>
            <div>للتنسيق قبل التحويل يمكنك مراسلتنا عبر واتساب: <strong dir="ltr">${escapeHtml(s.whatsapp_number || '+201000000000')}</strong></div>
          </div>
          <div class="form-row-2">
            <div class="form-group">
              <label>العملة</label>
              <select class="form-control" name="currency">
                <option value="USD">USD ($)</option>
                <option value="EGP">EGP (ج.م)</option>
              </select>
            </div>
            <div class="form-group">
              <label>المبلغ المحوّل</label>
              <input class="form-control" name="amount" type="number" value="${defaultUsd}" required />
            </div>
          </div>
          <div class="form-group">
            <label>رقم الحوالة / المرجع</label>
            <input class="form-control" name="transaction_ref" required />
          </div>
          <div class="form-group">
            <label>إرفاق صورة الإيصال</label>
            <input class="form-control" type="file" name="receipt_file" accept="image/*,.pdf" />
          </div>
        `}

        <div class="form-group">
          <label>ملاحظة للإدارة (اختياري)</label>
          <input class="form-control" name="payer_note" placeholder="اسم المحوِّل أو أي توضيح إضافي" />
        </div>
        <button type="submit" class="btn btn-primary" style="width:100%">إرسال طلب الدفع للمراجعة والموافقة</button>
      </form>
    `);

    document.querySelectorAll('[data-pm]').forEach((btn) => {
      btn.addEventListener('click', () => {
        method = btn.dataset.pm;
        draw();
      });
    });

    const courseSel = document.getElementById('payCourseSelect');
    courseSel.addEventListener('change', () => {
      const cid = Number(courseSel.value);
      selectedCourse = courses.find((c) => c.id === cid) || null;
      draw();
    });

    const visaCur = document.getElementById('visaCurrency');
    if (visaCur) {
      visaCur.addEventListener('change', () => {
        document.getElementById('visaAmount').value = visaCur.value === 'USD' ? defaultUsd : defaultEgp;
      });
    }

    document.getElementById('paymentForm').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.target);
      const payload = {
        course_id: fd.get('course_id') ? Number(fd.get('course_id')) : null,
        payment_method: method,
        currency: fd.get('currency') || 'EGP',
        amount: Number(fd.get('amount')),
        transaction_ref: fd.get('transaction_ref') || '',
        card_number: fd.get('card_number') || '',
        payer_note: fd.get('payer_note') || ''
      };

      const fileInput = e.target.querySelector('[name="receipt_file"]');
      if (fileInput && fileInput.files[0]) {
        payload.receipt_data_url = await fileToDataUrl(fileInput.files[0]);
        payload.receipt_filename = fileInput.files[0].name;
      }

      const resp = await api('/api/payments', {
        method: 'POST',
        body: JSON.stringify(payload)
      });
      closeModal();
      await refreshAuth();
      toast(resp.message, 'success');
      navigate('portal');
    });
  }

  draw();
}

// ==================== COURSE DETAIL & PROTECTED LESSONS MODAL ====================
async function openCourseDetail(courseId) {
  const data = await api(`/api/courses/${courseId}`);
  const { course, unlocked, lessons } = data;
  const s = state.siteData.settings || {};
  const embed = toYoutubeEmbed(course.intro_video_url);
  const waNum = (s.whatsapp_number || '').replace(/[^\d]/g, '');
  const waHref = `https://wa.me/${waNum}?text=${encodeURIComponent(`مرحباً، أرغب في الاستفسار والاشتراك في دورة: ${course.title}`)}`;

  openModal(`
    <span class="badge badge-emerald">${escapeHtml(course.track)}</span>
    <h2 style="margin:10px 0 6px;color:var(--navy);font-family:var(--font-literary)">${escapeHtml(course.title)}</h2>
    <div style="display:flex;gap:14px;flex-wrap:wrap;color:var(--muted);font-size:0.9rem;margin-bottom:14px">
      <span>${escapeHtml(course.duration_label || '')}</span>
      <strong style="color:var(--emerald)">${course.price_egp} ج.م / $${course.price_usd}</strong>
    </div>

    ${embed ? `
      <div style="position:relative;padding-bottom:56.25%;height:0;overflow:hidden;border-radius:12px;margin-bottom:16px">
        <iframe src="${escapeHtml(embed)}" style="position:absolute;top:0;left:0;width:100%;height:100%;border:0" allowfullscreen></iframe>
      </div>
    ` : ''}

    <p>${escapeHtml(course.summary)}</p>
    <div class="payment-box" style="background:var(--cream);border-color:var(--border)">
      <strong>الفئة المستهدفة:</strong> ${escapeHtml(course.target_audience)}
    </div>

    <h4>محاور الدورة:</h4>
    <ul style="padding-right:20px;margin-top:6px">
      ${(course.syllabus || []).map((item) => `<li>${escapeHtml(item)}</li>`).join('')}
    </ul>

    <hr style="border:none;border-top:1px solid var(--border);margin:18px 0" />

    <h4>محتوى الدروس (${lessons.length} دروس)</h4>
    ${unlocked ? `
      <div style="display:flex;flex-direction:column;gap:10px">
        ${lessons.length === 0 ? '<p style="color:var(--muted)">سيتم رفع الدروس قريباً.</p>' : lessons.map((l, i) => `
          <div style="border:1px solid var(--emerald);background:#F3FAF7;border-radius:10px;padding:12px">
            <strong>${i + 1}. ${escapeHtml(l.title)}</strong>
            ${l.description ? `<p style="margin:4px 0;font-size:0.88rem;color:var(--muted)">${escapeHtml(l.description)}</p>` : ''}
            <div style="display:flex;gap:8px;margin-top:8px;flex-wrap:wrap">
              ${l.video_url ? `<a href="${escapeHtml(l.video_url)}" target="_blank" rel="noopener" class="btn btn-primary btn-sm">مشاهدة الدرس</a>` : ''}
              ${l.attachment_url ? `<a href="${escapeHtml(l.attachment_url)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm">تحميل المرفق</a>` : ''}
            </div>
          </div>
        `).join('')}
      </div>
    ` : `
      <div class="payment-box">
        <strong>محتوى الدروس محمي:</strong> هذه الدروس متاحة فقط للطلاب المسجلين بعد إتمام الدفع وموافقة الإدارة.
        <ul style="padding-right:18px;margin:8px 0 0;color:var(--muted)">
          ${lessons.map((l, i) => `<li>🔒 ${i + 1}. ${escapeHtml(l.title)}</li>`).join('')}
        </ul>
      </div>
      <div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:14px">
        <button class="btn btn-primary" id="modalEnrollBtn">اشترك الآن (إنستا باي / فيزا)</button>
        <a href="${escapeHtml(waHref)}" target="_blank" rel="noopener" class="btn btn-outline">حجز مباشر عبر واتساب</a>
      </div>
    `}
  `);

  const enrollBtn = document.getElementById('modalEnrollBtn');
  if (enrollBtn) {
    enrollBtn.addEventListener('click', () => openPaymentModal(course));
  }
}

function openArticleModal(article) {
  openModal(`
    <span class="badge badge-navy">${escapeHtml(article.category)}</span>
    <h2 style="margin:10px 0 6px;color:var(--navy);font-family:var(--font-literary);font-size:1.9rem">${escapeHtml(article.title)}</h2>
    <small style="color:var(--muted)">مدة القراءة: ${escapeHtml(article.reading_time)}</small>
    <hr style="border:none;border-top:1px solid var(--border);margin:14px 0" />
    <div style="white-space:pre-line;line-height:1.95;font-size:1.03rem">${escapeHtml(article.content)}</div>
  `);
}

// ==================== VIEW RENDERERS ====================
function renderCurrentView() {
  const main = document.getElementById('appMain');
  const route = state.route;

  if (route === 'dashboard') {
    if (!state.user || state.user.role !== 'admin') {
      main.innerHTML = `
        <div class="container section">
          <div class="card" style="max-width:520px;margin:auto;text-align:center">
            <h2>لوحة التحكم مخصصة للإدارة</h2>
            <p class="card-desc">يرجى تسجيل الدخول بحساب الإدارة/المعلمة للوصول إلى لوحة التحكم والموافقات.</p>
            <button class="btn btn-primary" id="dashLoginPrompt">تسجيل الدخول</button>
          </div>
        </div>
      `;
      document.getElementById('dashLoginPrompt').addEventListener('click', () => openAuthModal('login'));
      return;
    }
    renderAdminDashboard(main, { api, toast, openModal, closeModal, refreshSiteData });
    return;
  }

  if (route === 'portal') {
    renderStudentPortal(main);
    return;
  }
  if (route === 'about') {
    renderAboutPage(main);
    return;
  }
  if (route === 'courses') {
    renderCoursesPage(main);
    return;
  }
  if (route === 'research') {
    renderResearchPage(main);
    return;
  }
  if (route === 'oasis') {
    renderOasisPage(main);
    return;
  }
  if (route === 'library') {
    renderLibraryPage(main);
    return;
  }
  if (route === 'contact') {
    renderContactPage(main);
    return;
  }

  renderHomePage(main);
}

function renderHomePage(main) {
  const { settings, courses, articles, literaryWorks } = state.siteData;
  const latestCourses = courses.slice(0, 3);
  const latestArticles = articles.slice(0, 2);
  const latestLiterary = literaryWorks.slice(0, 2);

  main.innerHTML = `
    <section class="hero">
      <div class="container hero-grid">
        <div>
          <span class="hero-kicker">منصة شذور المعرفية والأدبية</span>
          <h1>${escapeHtml(settings.hero_title || 'منصة شذور')}</h1>
          <p>${escapeHtml(settings.hero_subtitle || '')}</p>
          <div class="hero-cta">
            <button class="btn btn-gold" data-nav="courses">استكشف الدورات</button>
            <button class="btn btn-ghost" data-nav="library">تصفح المكتبة المجانية</button>
            <button class="btn btn-outline" style="color:#fff;border-color:rgba(255,255,255,0.5)" data-nav="oasis">الواحة الأدبية</button>
          </div>
        </div>
        <div class="hero-card">
          <p class="hero-quote">«الكلمةُ الصادقةُ والمعرفةُ المنهجيةُ جناحانِ يحملانِ الإنسانَ إلى أفقٍ أرحب.»</p>
          <div class="hero-stats">
            <div><strong>${courses.length}+</strong><span>دورات متخصصة</span></div>
            <div><strong>${articles.length}+</strong><span>أبحاث ومقالات</span></div>
            <div><strong>${literaryWorks.length}+</strong><span>شذرات ونثريات</span></div>
          </div>
        </div>
      </div>
    </section>

    <section class="pillars-bar">
      <div class="container pillars-grid">
        <div class="pillar-card">
          <div class="pillar-icon">🎓</div>
          <div>
            <h3>التدريب والتطوير</h3>
            <p>برامج تدريبية عملية في البحث التربوي والمهني مع متابعة وبوابة دروس محمية.</p>
          </div>
        </div>
        <div class="pillar-card">
          <div class="pillar-icon">📜</div>
          <div>
            <h3>البحث التاريخي</h3>
            <p>دراسات تاريخية، نقد للوثائق، وملخصات أبحاث موثّقة بأسلوب أكاديمي رصين.</p>
          </div>
        </div>
        <div class="pillar-card">
          <div class="pillar-icon">✒️</div>
          <div>
            <h3>الكتابة والأدب</h3>
            <p>واحة أدبية هادئة للخواطر والشذرات النثرية إلى جانب ركن المؤلفات والكتب.</p>
          </div>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <div class="section-header">
          <div>
            <h2>أحدث الدورات التدريبية</h2>
            <p>انضم من أي دولة في العالم عبر رقم هاتفك، وادفع بسهولة عبر إنستا باي أو الفيزا لتفعيل دخولك بإذن الإدارة.</p>
          </div>
          <button class="btn btn-outline btn-sm" data-nav="courses">جميع الدورات</button>
        </div>
        <div class="grid-3">
          ${latestCourses.map(courseCardHtml).join('')}
        </div>
      </div>
    </section>

    <section class="section section-alt">
      <div class="container">
        <div class="grid-2">
          <div>
            <div class="section-header">
              <div>
                <h2>أحدث الأبحاث والمقالات</h2>
                <p>مقالات تاريخية وتربوية وملخصات بحثية.</p>
              </div>
              <button class="btn btn-outline btn-sm" data-nav="research">المزيد</button>
            </div>
            <div style="display:flex;flex-direction:column;gap:16px">
              ${latestArticles.map((a) => `
                <article class="card">
                  <div class="card-meta">
                    <span class="badge badge-navy">${escapeHtml(a.category)}</span>
                    <span>${escapeHtml(a.reading_time)}</span>
                  </div>
                  <h3 class="card-title">${escapeHtml(a.title)}</h3>
                  <p class="card-desc">${escapeHtml(a.excerpt)}</p>
                  <button class="btn btn-ghost btn-sm" data-read-article="${a.id}" style="align-self:flex-start">قراءة المقال كاملاً</button>
                </article>
              `).join('')}
            </div>
          </div>

          <div>
            <div class="section-header">
              <div>
                <h2>مختارات من الواحة الأدبية</h2>
                <p>شذرات ونثريات وخواطر إنسانية هادئة.</p>
              </div>
              <button class="btn btn-gold btn-sm" data-nav="oasis">دخول الواحة</button>
            </div>
            <div style="display:flex;flex-direction:column;gap:16px">
              ${latestLiterary.map((w) => `
                <article class="oasis-card">
                  <span class="badge badge-gold">${escapeHtml(w.kind)}</span>
                  <h3>${escapeHtml(w.title)}</h3>
                  <p class="oasis-prose">${escapeHtml(w.content)}</p>
                </article>
              `).join('')}
            </div>
          </div>
        </div>
      </div>
    </section>

    <section class="section">
      <div class="container">
        <div class="newsletter-box">
          <div>
            <h2 style="margin:0 0 8px;font-family:var(--font-literary);font-size:2rem;color:var(--gold-soft)">اشترك في رسالة شذور البريدية</h2>
            <p style="margin:0;color:rgba(255,255,255,0.85)">توصلك أحدث المقالات البحثية، الشذرات الأدبية، ومواعيد الدورات الجديدة فور إطلاقها.</p>
            ${settings.telegram_url ? `<a href="${escapeHtml(settings.telegram_url)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm" style="margin-top:14px;color:#fff;border-color:var(--gold-soft)">انضم لقناة التلغرام</a>` : ''}
          </div>
          <form id="newsletterForm" class="newsletter-form">
            <input type="email" name="email" required placeholder="أدخل بريدك الإلكتروني..." />
            <button type="submit" class="btn btn-gold">اشترك الآن</button>
          </form>
        </div>
      </div>
    </section>
  `;

  bindCourseAndArticleButtons(main);
  document.getElementById('newsletterForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const email = new FormData(e.target).get('email');
    const resp = await api('/api/newsletter', { method: 'POST', body: JSON.stringify({ email }) });
    toast(resp.message, 'success');
    e.target.reset();
  });
}

function renderAboutPage(main) {
  const s = state.siteData.settings || {};
  const quals = (s.about_qualifications || '').split('\n').filter(Boolean);
  main.innerHTML = `
    <section class="section">
      <div class="container">
        <div class="about-hero">
          <div class="about-portrait">
            <div class="monogram">ش</div>
            <strong style="font-size:1.15rem;color:#fff">${escapeHtml(s.about_name || 'مؤسسة منصة شذور')}</strong>
            <small style="color:var(--gold-soft);margin-top:6px">${escapeHtml(s.about_role || '')}</small>
          </div>
          <div>
            <span class="badge badge-gold">من أنا</span>
            <h1 style="font-family:var(--font-literary);color:var(--navy);margin:10px 0">${escapeHtml(s.about_name || '')}</h1>
            <p style="font-size:1.05rem;line-height:1.9">${escapeHtml(s.about_bio || '')}</p>
            <h3 style="color:var(--emerald);margin-top:20px">المؤهلات والإنجازات العلمية والأدبية</h3>
            <div style="display:flex;flex-direction:column;gap:8px">
              ${quals.map((q) => `<div style="padding:10px 14px;background:var(--cream);border-right:3px solid var(--gold);border-radius:6px">${escapeHtml(q.replace(/^•\s*/, ''))}</div>`).join('')}
            </div>
            <div style="margin-top:22px;display:flex;gap:10px;flex-wrap:wrap">
              <button class="btn btn-primary" data-nav="courses">استكشف دوراتي</button>
              <button class="btn btn-outline" data-nav="contact">تواصل معي</button>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;
}

function courseCardHtml(c) {
  const isUnlocked = state.user && (state.user.role === 'admin' || (state.user.status === 'approved' && (state.hasFullAccess || state.enrolledCourseIds.includes(c.id))));
  return `
    <article class="card">
      <div class="card-meta">
        <span class="badge badge-emerald">${escapeHtml(c.track)}</span>
        <span>${escapeHtml(c.duration_label || `${c.lesson_count || 0} دروس`)}</span>
      </div>
      <h3 class="card-title">${escapeHtml(c.title)}</h3>
      <p class="card-desc">${escapeHtml(c.summary)}</p>
      <div class="card-meta" style="padding-top:10px;border-top:1px solid var(--border)">
        <span class="price-tag">${c.price_egp} ج.م / $${c.price_usd}</span>
        ${isUnlocked ? '<span class="badge badge-success">مفتوحة لك ✓</span>' : ''}
      </div>
      <div style="display:flex;gap:8px;flex-wrap:wrap">
        <button class="btn btn-primary btn-sm" data-open-course="${c.id}" style="flex:1">${isUnlocked ? 'دخول الدروس' : 'التفاصيل والاشتراك'}</button>
      </div>
    </article>
  `;
}

function renderCoursesPage(main) {
  const courses = state.siteData.courses || [];
  const tracks = ['الكل', 'البحث العلمي والتاريخي', 'التطوير التربوي والمهني', 'الكتابة الإبداعية'];
  const filtered = state.courseTrackFilter === 'الكل' ? courses : courses.filter((c) => c.track === state.courseTrackFilter);

  main.innerHTML = `
    <section class="section">
      <div class="container">
        <div class="section-header">
          <div>
            <h2>أكاديمية شذور والدورات التدريبية</h2>
            <p>برامج تدريبية مصنفة حسب المسار؛ سجل برقم هاتفك من أي دولة وادفع عبر إنستا باي أو الفيزا لتفعيل دخولك بإذن المعلمة.</p>
          </div>
        </div>
        <div class="toolbar">
          <div class="filter-pills">
            ${tracks.map((t) => `<button class="pill ${state.courseTrackFilter === t ? 'active' : ''}" data-track="${escapeHtml(t)}">${escapeHtml(t)}</button>`).join('')}
          </div>
        </div>
        <div class="grid-3">
          ${filtered.length === 0 ? '<p>لا توجد دورات في هذا المسار حالياً.</p>' : filtered.map(courseCardHtml).join('')}
        </div>
      </div>
    </section>
  `;

  main.querySelectorAll('[data-track]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.courseTrackFilter = btn.dataset.track;
      renderCoursesPage(main);
    });
  });
  bindCourseAndArticleButtons(main);
}

function renderResearchPage(main) {
  const articles = state.siteData.articles || [];
  const cats = ['الكل', 'مقالات تاريخية', 'ملخصات أبحاث', 'مقالات تربوية'];
  const filtered = articles.filter((a) => {
    const matchCat = state.articleCatFilter === 'الكل' || a.category === state.articleCatFilter;
    const q = state.articleSearch.trim();
    const matchQ = !q || a.title.includes(q) || a.excerpt.includes(q) || a.content.includes(q);
    return matchCat && matchQ;
  });

  main.innerHTML = `
    <section class="section">
      <div class="container">
        <div class="section-header">
          <div>
            <h2>الأبحاث والمقالات</h2>
            <p>مدونة معرفية متخصصة في المقالات التاريخية، ملخصات الأبحاث، والدراسات التربوية.</p>
          </div>
        </div>
        <div class="toolbar">
          <div class="filter-pills">
            ${cats.map((c) => `<button class="pill ${state.articleCatFilter === c ? 'active' : ''}" data-acat="${escapeHtml(c)}">${escapeHtml(c)}</button>`).join('')}
          </div>
          <input class="search-input" id="articleSearchInput" type="search" value="${escapeHtml(state.articleSearch)}" placeholder="ابحث في الأبحاث والمقالات..." />
        </div>
        <div class="grid-2">
          ${filtered.length === 0 ? '<p>لا توجد نتائج مطابقة لبحثك.</p>' : filtered.map((a) => `
            <article class="card">
              <div class="card-meta">
                <span class="badge badge-navy">${escapeHtml(a.category)}</span>
                <span>${escapeHtml(a.reading_time)}</span>
              </div>
              <h3 class="card-title">${escapeHtml(a.title)}</h3>
              <p class="card-desc">${escapeHtml(a.excerpt)}</p>
              <button class="btn btn-outline btn-sm" data-read-article="${a.id}" style="align-self:flex-start">قراءة البحث كاملاً</button>
            </article>
          `).join('')}
        </div>
      </div>
    </section>
  `;

  main.querySelectorAll('[data-acat]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.articleCatFilter = btn.dataset.acat;
      renderResearchPage(main);
    });
  });
  const searchInput = document.getElementById('articleSearchInput');
  searchInput.addEventListener('input', () => {
    state.articleSearch = searchInput.value;
    renderResearchPage(main);
    const next = document.getElementById('articleSearchInput');
    next.focus();
    next.setSelectionRange(next.value.length, next.value.length);
  });
  bindCourseAndArticleButtons(main);
}

function renderOasisPage(main) {
  const { literaryWorks, books } = state.siteData;
  main.innerHTML = `
    <section class="section oasis-section">
      <div class="container">
        <div class="section-header">
          <div>
            <span class="badge badge-gold">ركن الإبداع والكتابة الأدبية</span>
            <h2 style="margin-top:8px">الواحة الأدبية والمؤلفات</h2>
            <p>مساحة وجدانية هادئة مفصولة بصرياً عن المقالات الأكاديمية، تجمع بين النثريات والخواطر والشذرات وبين الكتب المنشورة.</p>
          </div>
        </div>

        <h3 style="font-family:var(--font-literary);font-size:1.7rem;color:var(--emerald-dark);margin-bottom:16px">أولاً: النثريات والخواطر والشذرات الأدبية</h3>
        <div class="grid-2" style="margin-bottom:46px">
          ${literaryWorks.map((w) => `
            <article class="oasis-card">
              <div style="display:flex;gap:8px;align-items:center">
                <span class="badge badge-gold">${escapeHtml(w.kind)}</span>
                ${w.mood_tag ? `<small style="color:var(--muted)">#${escapeHtml(w.mood_tag)}</small>` : ''}
              </div>
              <h3>${escapeHtml(w.title)}</h3>
              <p class="oasis-prose">${escapeHtml(w.content)}</p>
            </article>
          `).join('')}
        </div>

        <h3 style="font-family:var(--font-literary);font-size:1.7rem;color:var(--emerald-dark);margin-bottom:16px">ثانياً: ركن المؤلفات والكتب</h3>
        <div class="grid-2">
          ${books.map((b) => `
            <article class="book-card">
              <div class="book-cover" style="background:${escapeHtml(b.cover_color || '#0B3B2E')}">
                ${b.cover_url ? `<img src="${escapeHtml(b.cover_url)}" alt="${escapeHtml(b.title)}" />` : `
                  <small>${escapeHtml(b.genre)}</small>
                  <div class="book-cover-title">${escapeHtml(b.title)}</div>
                  <small>${escapeHtml(b.publish_year)}</small>
                `}
              </div>
              <div>
                <span class="badge badge-emerald">${escapeHtml(b.genre)} • ${escapeHtml(b.publish_year)}</span>
                <h3 style="font-family:var(--font-literary);font-size:1.45rem;margin:8px 0;color:var(--navy)">${escapeHtml(b.title)}</h3>
                <p style="font-size:0.92rem;color:var(--muted);margin:0 0 8px">${escapeHtml(b.description)}</p>
                ${b.excerpt ? `<div class="book-excerpt">${escapeHtml(b.excerpt)}</div>` : ''}
                <div style="margin-top:12px">
                  ${b.order_url && b.order_url.startsWith('#')
                    ? `<button class="btn btn-primary btn-sm" data-nav="contact">اطلب الكتاب الآن</button>`
                    : `<a href="${escapeHtml(b.order_url || '#contact')}" target="_blank" rel="noopener" class="btn btn-primary btn-sm">طلب أو تحميل الكتاب</a>`
                  }
                </div>
              </div>
            </article>
          `).join('')}
        </div>
      </div>
    </section>
  `;
}

function renderLibraryPage(main) {
  const items = state.siteData.libraryItems || [];
  const filters = [
    { key: 'الكل', label: 'الكل' },
    { key: 'pdf', label: 'ملفات PDF للتحميل' },
    { key: 'video', label: 'محاضرات اليوتيوب المجانية' }
  ];
  const filtered = state.libraryTypeFilter === 'الكل' ? items : items.filter((i) => i.item_type === state.libraryTypeFilter);

  main.innerHTML = `
    <section class="section">
      <div class="container">
        <div class="section-header">
          <div>
            <h2>المكتبة المجانية</h2>
            <p>ملخصات، أوراق عمل، قوالب بحثية بصيغة PDF، إلى جانب المحاضرات المرئية المجانية.</p>
          </div>
        </div>
        <div class="toolbar">
          <div class="filter-pills">
            ${filters.map((f) => `<button class="pill ${state.libraryTypeFilter === f.key ? 'active' : ''}" data-lfilter="${f.key}">${f.label}</button>`).join('')}
          </div>
        </div>
        <div class="grid-3">
          ${filtered.map((item) => `
            <article class="card">
              <div class="card-meta">
                <span class="badge ${item.item_type === 'pdf' ? 'badge-gold' : 'badge-navy'}">${escapeHtml(item.category)}</span>
                <span>${item.item_type === 'pdf' ? `${item.download_count} تحميل` : 'فيديو مجاني'}</span>
              </div>
              <h3 class="card-title">${escapeHtml(item.title)}</h3>
              <p class="card-desc">${escapeHtml(item.description)}</p>
              ${item.item_type === 'pdf'
                ? `<button class="btn btn-primary btn-sm" data-download-lib="${item.id}">تحميل الملف (PDF)</button>`
                : `<button class="btn btn-outline btn-sm" data-watch-lib="${escapeHtml(item.youtube_url)}">مشاهدة المحاضرة</button>`
              }
            </article>
          `).join('')}
        </div>
      </div>
    </section>
  `;

  main.querySelectorAll('[data-lfilter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.libraryTypeFilter = btn.dataset.lfilter;
      renderLibraryPage(main);
    });
  });

  main.querySelectorAll('[data-download-lib]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const resp = await api(`/api/library/${btn.dataset.downloadLib}/download`, { method: 'POST' });
      await refreshSiteData();
      renderLibraryPage(main);
      if (resp.file_url) window.open(resp.file_url, '_blank');
    });
  });

  main.querySelectorAll('[data-watch-lib]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const url = btn.dataset.watchLib;
      const embed = toYoutubeEmbed(url);
      if (embed) {
        openModal(`
          <h3 style="margin-top:0">مشاهدة المحاضرة المجانية</h3>
          <div style="position:relative;padding-bottom:56.25%;height:0;overflow:hidden;border-radius:12px">
            <iframe src="${escapeHtml(embed)}" style="position:absolute;top:0;left:0;width:100%;height:100%;border:0" allowfullscreen></iframe>
          </div>
          <div style="margin-top:12px"><a href="${escapeHtml(url)}" target="_blank" rel="noopener" class="btn btn-outline btn-sm">فتح على يوتيوب</a></div>
        `);
      } else {
        window.open(url, '_blank');
      }
    });
  });
}

function renderContactPage(main) {
  const s = state.siteData.settings || {};
  const waNum = (s.whatsapp_number || '').replace(/[^\d]/g, '');
  main.innerHTML = `
    <section class="section">
      <div class="container">
        <div class="grid-2">
          <div class="card">
            <h2 style="margin:0 0 6px;color:var(--navy);font-family:var(--font-literary)">تواصل معي مباشرة</h2>
            <p style="color:var(--muted);margin:0 0 16px">للاستفسار عن الدورات، الحجز الجماعي، طلب المؤلفات، أو التعاون البحثي.</p>
            <form id="contactForm">
              <div class="form-group"><label>الاسم</label><input class="form-control" name="sender_name" required /></div>
              <div class="form-row-2">
                <div class="form-group"><label>رقم الهاتف (مع رمز الدولة)</label><input class="form-control" name="sender_phone" dir="ltr" placeholder="+20..." /></div>
                <div class="form-group"><label>البريد الإلكتروني</label><input class="form-control" name="sender_email" type="email" /></div>
              </div>
              <div class="form-group"><label>الموضوع</label><input class="form-control" name="subject" required /></div>
              <div class="form-group"><label>نص الرسالة</label><textarea class="form-control" name="message" rows="4" required></textarea></div>
              <button type="submit" class="btn btn-primary">إرسال الرسالة</button>
            </form>
          </div>

          <div class="card" style="background:linear-gradient(150deg,var(--navy),var(--emerald-dark));color:#fff">
            <h3 style="color:var(--gold-soft);margin-top:0">قنوات التواصل الرسمية</h3>
            <p style="color:rgba(255,255,255,0.85)">يسعدنا استقبال رسائلكم والرد على استفسارات الطلاب من جميع الدول.</p>
            <div style="display:flex;flex-direction:column;gap:12px;margin-top:10px">
              ${s.telegram_url ? `<a href="${escapeHtml(s.telegram_url)}" target="_blank" rel="noopener" class="btn btn-gold">قناة التلغرام الرسمية</a>` : ''}
              ${s.youtube_url ? `<a href="${escapeHtml(s.youtube_url)}" target="_blank" rel="noopener" class="btn btn-ghost">قناة اليوتيوب</a>` : ''}
              ${waNum ? `<a href="https://wa.me/${waNum}" target="_blank" rel="noopener" class="btn btn-outline" style="color:#fff;border-color:var(--gold-soft)">واتساب مباشر</a>` : ''}
              ${s.linkedin_url ? `<a href="${escapeHtml(s.linkedin_url)}" target="_blank" rel="noopener" class="btn btn-outline" style="color:#fff;border-color:rgba(255,255,255,0.35)">LinkedIn</a>` : ''}
            </div>
            <div style="margin-top:auto;padding-top:20px;border-top:1px solid rgba(255,255,255,0.16);font-size:0.9rem">
              <div>البريد: ${escapeHtml(s.contact_email || 'hello@shozoor.academy')}</div>
              <div>إنستا باي: ${escapeHtml(s.instapay_handle || 'shozoor@instapay')}</div>
            </div>
          </div>
        </div>
      </div>
    </section>
  `;

  document.getElementById('contactForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const resp = await api('/api/contact', {
      method: 'POST',
      body: JSON.stringify(Object.fromEntries(fd.entries()))
    });
    toast(resp.message, 'success');
    e.target.reset();
  });
}

function renderStudentPortal(main) {
  if (!state.user) {
    openAuthModal('login');
    navigate('home');
    return;
  }

  const u = state.user;
  const courses = state.siteData.courses || [];
  const unlockedCourses = courses.filter((c) => u.status === 'approved' && (state.hasFullAccess || state.enrolledCourseIds.includes(c.id)));

  main.innerHTML = `
    <section class="section">
      <div class="container">
        <div class="card" style="margin-bottom:24px">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:14px">
            <div>
              <h2 style="margin:0;color:var(--navy)">مرحباً، ${escapeHtml(u.full_name)}</h2>
              <small style="color:var(--muted)" dir="ltr">${escapeHtml(u.full_phone)}</small> &bull; <small>${escapeHtml(u.country_name)}</small>
            </div>
            <div style="display:flex;gap:10px;align-items:center;flex-wrap:wrap">
              ${u.status === 'approved'
                ? '<span class="badge badge-success">حسابك مُفعّل ومقبول من الإدارة ✓</span>'
                : '<span class="badge badge-warning">بانتظار موافقة الإدارة</span>'
              }
              <button class="btn btn-primary btn-sm" id="portalPayBtn">تقديم طلب دفع / اشتراك جديد</button>
            </div>
          </div>
        </div>

        <h3>دوراتي المفتوحة (${unlockedCourses.length})</h3>
        <div class="grid-3" style="margin-bottom:28px">
          ${unlockedCourses.length === 0
            ? '<div class="card"><p class="card-desc">لا توجد دورات مفتوحة لك بعد. قدّم طلب اشتراك عبر إنستا باي أو الفيزا، وسيتم تفعيلها فور موافقة الإدارة.</p></div>'
            : unlockedCourses.map(courseCardHtml).join('')
          }
        </div>

        <h3>سجل طلبات الدفع والاشتراكات</h3>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>الدورة</th>
                <th>وسيلة الدفع</th>
                <th>المبلغ</th>
                <th>المرجع</th>
                <th>الحالة</th>
                <th>ملاحظة الإدارة</th>
              </tr>
            </thead>
            <tbody>
              ${state.payments.length === 0
                ? '<tr><td colspan="6">لم تقم بتقديم أي طلب دفع حتى الآن.</td></tr>'
                : state.payments.map((p) => `
                  <tr>
                    <td>${escapeHtml(p.course_title || 'اشتراك شامل')}</td>
                    <td>${escapeHtml(p.payment_method)}</td>
                    <td>${p.amount} ${escapeHtml(p.currency)}</td>
                    <td><code>${escapeHtml(p.transaction_ref || '-')}</code></td>
                    <td>${p.status === 'approved' ? '<span class="badge badge-success">مقبول</span>' : p.status === 'rejected' ? '<span class="badge badge-danger">مرفوض</span>' : '<span class="badge badge-warning">قيد المراجعة</span>'}</td>
                    <td>${escapeHtml(p.admin_note || '-')}</td>
                  </tr>
                `).join('')
              }
            </tbody>
          </table>
        </div>
      </div>
    </section>
  `;

  document.getElementById('portalPayBtn').addEventListener('click', () => openPaymentModal(null));
  bindCourseAndArticleButtons(main);
}

function bindCourseAndArticleButtons(root) {
  root.querySelectorAll('[data-open-course]').forEach((btn) => {
    btn.addEventListener('click', () => openCourseDetail(Number(btn.dataset.openCourse)));
  });
  root.querySelectorAll('[data-read-article]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = Number(btn.dataset.readArticle);
      const article = state.siteData.articles.find((a) => a.id === id);
      if (article) openArticleModal(article);
    });
  });
}

// ==================== BOOTSTRAP ====================
async function init() {
  try {
    await Promise.all([refreshSiteData(), refreshAuth()]);
    const initialHash = window.location.hash.replace('#', '') || 'home';
    state.route = initialHash;
    document.querySelectorAll('.nav-link').forEach((a) => {
      a.classList.toggle('active', a.dataset.nav === state.route);
    });
    renderCurrentView();
  } catch (err) {
    console.error(err);
    document.getElementById('appMain').innerHTML = '<div class="container section"><p>تعذر تحميل بيانات المنصة، يرجى التأكد من تشغيل الخادم.</p></div>';
  }
}

init();
