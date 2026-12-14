import {
  buildSessionCookie,
  clearSessionCookie,
  createSessionToken,
  getSessionFromRequest,
  hashPassword,
  normalizePhone,
  verifyPassword
} from '../lib/auth.js';
import { parseJsonBody, saveBase64Upload } from '../lib/multipart.js';

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders
  });
  res.end(body);
}

function sanitizeUser(row) {
  if (!row) return null;
  const { password_hash, ...safe } = row;
  return safe;
}

function getCurrentUser(req, db) {
  const session = getSessionFromRequest(req);
  if (!session) return null;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(session.uid);
  return user || null;
}

function getSettingsMap(db) {
  const rows = db.prepare('SELECT key, value FROM site_settings').all();
  const map = {};
  for (const r of rows) map[r.key] = r.value;
  return map;
}

function getUserApprovedCourseIds(db, userId) {
  const rows = db.prepare(`
    SELECT DISTINCT course_id FROM enrollments_payments
    WHERE user_id = ? AND status = 'approved' AND course_id IS NOT NULL
  `).all(userId);
  return rows.map((r) => r.course_id);
}

function hasFullAccessPayment(db, userId) {
  const row = db.prepare(`
    SELECT id FROM enrollments_payments
    WHERE user_id = ? AND status = 'approved' AND course_id IS NULL
    LIMIT 1
  `).get(userId);
  return Boolean(row);
}

export async function handleApiRequest(req, res, pathname, { db, uploadDir }) {
  try {
    const method = req.method.toUpperCase();

    // ==================== AUTH ====================
    if (pathname === '/api/auth/register' && method === 'POST') {
      const body = await parseJsonBody(req);
      const fullName = String(body.full_name || '').trim();
      const countryCode = String(body.country_code || '').trim();
      const countryName = String(body.country_name || 'دولي').trim();
      const phoneNumber = String(body.phone_number || '').trim();
      const password = String(body.password || '');

      if (fullName.length < 3) {
        return sendJson(res, 400, { error: 'يرجى إدخال الاسم الكامل (3 أحرف على الأقل).' });
      }
      const fullPhone = normalizePhone(countryCode, phoneNumber);
      if (!fullPhone) {
        return sendJson(res, 400, { error: 'رقم الهاتف أو رمز الدولة غير صحيح.' });
      }
      if (password.length < 6) {
        return sendJson(res, 400, { error: 'كلمة المرور يجب أن تكون 6 أحرف على الأقل.' });
      }

      const existing = db.prepare('SELECT id FROM users WHERE full_phone = ?').get(fullPhone);
      if (existing) {
        return sendJson(res, 409, { error: 'رقم الهاتف مسجل بالفعل. يمكنك تسجيل الدخول مباشرة.' });
      }

      const now = new Date().toISOString();
      const cleanCode = `+${countryCode.replace(/[^\d]/g, '')}`;
      const cleanLocal = phoneNumber.replace(/[^\d]/g, '').replace(/^0+/, '');
      const result = db.prepare(`
        INSERT INTO users (full_name, country_code, country_name, phone_number, full_phone, password_hash, role, status, admin_note, created_at)
        VALUES (?, ?, ?, ?, ?, ?, 'student', 'pending', 'بانتظار مراجعة وموافقة الإدارة', ?)
      `).run(fullName, cleanCode, countryName, cleanLocal, fullPhone, hashPassword(password), now);

      const newUser = db.prepare('SELECT * FROM users WHERE id = ?').get(result.lastInsertRowid);
      const token = createSessionToken(newUser);
      return sendJson(
        res,
        201,
        {
          message: 'تم إنشاء الحساب بنجاح! حسابك الآن بانتظار موافقة الإدارة بعد تأكيد الدفع.',
          user: sanitizeUser(newUser),
          enrolledCourseIds: []
        },
        { 'Set-Cookie': buildSessionCookie(token) }
      );
    }

    if (pathname === '/api/auth/login' && method === 'POST') {
      const body = await parseJsonBody(req);
      const countryCode = String(body.country_code || '').trim();
      const phoneNumber = String(body.phone_number || '').trim();
      const password = String(body.password || '');

      let fullPhone = normalizePhone(countryCode, phoneNumber);
      if (!fullPhone && phoneNumber.startsWith('+')) {
        fullPhone = `+${phoneNumber.replace(/[^\d]/g, '')}`;
      }
      if (!fullPhone || !password) {
        return sendJson(res, 400, { error: 'يرجى إدخال رقم الهاتف وكلمة المرور.' });
      }

      const user = db.prepare('SELECT * FROM users WHERE full_phone = ?').get(fullPhone);
      if (!user || !verifyPassword(password, user.password_hash)) {
        return sendJson(res, 401, { error: 'رقم الهاتف أو كلمة المرور غير صحيحة.' });
      }
      if (user.status === 'suspended' || user.status === 'rejected') {
        return sendJson(res, 403, {
          error: user.status === 'rejected'
            ? `تم رفض طلب الحساب: ${user.admin_note || 'تواصل مع الإدارة للتفاصيل.'}`
            : `تم إيقاف هذا الحساب مؤقتاً: ${user.admin_note || 'تواصل مع الإدارة.'}`
        });
      }

      const token = createSessionToken(user);
      const enrolledCourseIds = getUserApprovedCourseIds(db, user.id);
      return sendJson(
        res,
        200,
        {
          message: 'تم تسجيل الدخول بنجاح.',
          user: sanitizeUser(user),
          enrolledCourseIds
        },
        { 'Set-Cookie': buildSessionCookie(token) }
      );
    }

    if (pathname === '/api/auth/logout' && method === 'POST') {
      return sendJson(res, 200, { message: 'تم تسجيل الخروج.' }, { 'Set-Cookie': clearSessionCookie() });
    }

    if (pathname === '/api/auth/me' && method === 'GET') {
      const user = getCurrentUser(req, db);
      if (!user) {
        return sendJson(res, 200, { user: null, enrolledCourseIds: [], payments: [] });
      }
      const enrolledCourseIds = getUserApprovedCourseIds(db, user.id);
      const payments = db.prepare(`
        SELECT p.*, c.title AS course_title
        FROM enrollments_payments p
        LEFT JOIN courses c ON c.id = p.course_id
        WHERE p.user_id = ?
        ORDER BY p.id DESC
      `).all(user.id);
      return sendJson(res, 200, {
        user: sanitizeUser(user),
        enrolledCourseIds,
        hasFullAccess: hasFullAccessPayment(db, user.id),
        payments
      });
    }

    // ==================== PUBLIC SITE DATA ====================
    if (pathname === '/api/site-data' && method === 'GET') {
      const settings = getSettingsMap(db);
      const courses = db.prepare('SELECT * FROM courses WHERE is_published = 1 ORDER BY id DESC').all().map((c) => ({
        ...c,
        syllabus: JSON.parse(c.syllabus_json || '[]'),
        lesson_count: db.prepare('SELECT COUNT(*) AS cnt FROM course_lessons WHERE course_id = ?').get(c.id).cnt
      }));
      const articles = db.prepare('SELECT * FROM articles WHERE is_published = 1 ORDER BY id DESC').all();
      const literaryWorks = db.prepare('SELECT * FROM literary_works WHERE is_published = 1 ORDER BY id DESC').all();
      const books = db.prepare('SELECT * FROM books ORDER BY id DESC').all();
      const libraryItems = db.prepare('SELECT * FROM library_items ORDER BY id DESC').all();

      return sendJson(res, 200, {
        settings,
        courses,
        articles,
        literaryWorks,
        books,
        libraryItems
      });
    }

    // ==================== COURSE DETAILS & PROTECTED LESSONS ====================
    const courseMatch = pathname.match(/^\/api\/courses\/(\d+)$/);
    if (courseMatch && method === 'GET') {
      const courseId = Number(courseMatch[1]);
      const course = db.prepare('SELECT * FROM courses WHERE id = ?').get(courseId);
      if (!course) return sendJson(res, 404, { error: 'الدورة غير موجودة.' });

      const user = getCurrentUser(req, db);
      const allLessons = db.prepare('SELECT * FROM course_lessons WHERE course_id = ? ORDER BY sort_order ASC, id ASC').all(courseId);

      let unlocked = false;
      if (user) {
        if (user.role === 'admin') {
          unlocked = true;
        } else if (user.status === 'approved') {
          const enrolled = db.prepare(`
            SELECT id FROM enrollments_payments
            WHERE user_id = ? AND status = 'approved' AND (course_id = ? OR course_id IS NULL)
            LIMIT 1
          `).get(user.id, courseId);
          unlocked = Boolean(enrolled) || (course.price_egp === 0 && course.price_usd === 0);
        }
      }

      return sendJson(res, 200, {
        course: {
          ...course,
          syllabus: JSON.parse(course.syllabus_json || '[]')
        },
        unlocked,
        lesson_count: allLessons.length,
        lessons: unlocked
          ? allLessons
          : allLessons.map((l) => ({ id: l.id, title: l.title, sort_order: l.sort_order, locked: true }))
      });
    }

    // ==================== STUDENT PAYMENT & ENROLLMENT REQUEST ====================
    if (pathname === '/api/payments' && method === 'POST') {
      const user = getCurrentUser(req, db);
      if (!user) {
        return sendJson(res, 401, { error: 'يرجى تسجيل الدخول أو إنشاء حساب أولاً لتقديم طلب الدفع.' });
      }
      const body = await parseJsonBody(req);
      const courseId = body.course_id ? Number(body.course_id) : null;
      const paymentMethod = String(body.payment_method || '').trim();
      const currency = String(body.currency || 'EGP').toUpperCase();
      const amount = Number(body.amount || 0);
      const transactionRef = String(body.transaction_ref || '').trim();
      const payerNote = String(body.payer_note || '').trim();
      let cardLast4 = '';

      if (!['instapay', 'visa', 'vodafone_cash', 'bank_transfer'].includes(paymentMethod)) {
        return sendJson(res, 400, { error: 'طريقة الدفع المختارة غير مدعومة.' });
      }
      if (!Number.isFinite(amount) || amount <= 0) {
        return sendJson(res, 400, { error: 'قيمة المبلغ غير صالحة.' });
      }

      if (paymentMethod === 'visa') {
        const rawDigits = String(body.card_number || '').replace(/[^\d]/g, '');
        if (rawDigits.length < 12 || rawDigits.length > 19) {
          return sendJson(res, 400, { error: 'يرجى إدخال رقم بطاقة فيزا/ماستركارد صحيح.' });
        }
        cardLast4 = rawDigits.slice(-4);
      }

      let receiptUrl = '';
      if (body.receipt_data_url) {
        receiptUrl = saveBase64Upload({
          dataUrl: body.receipt_data_url,
          originalName: body.receipt_filename || 'receipt.png',
          uploadDir,
          subFolder: 'receipts',
          allowedExts: ['.jpg', '.png', '.webp', '.pdf']
        });
      }

      if (paymentMethod !== 'visa' && !transactionRef && !receiptUrl) {
        return sendJson(res, 400, { error: 'يرجى إدخال رقم العملية المرجعي أو إرفاق صورة إيصال التحويل.' });
      }

      const now = new Date().toISOString();
      const finalRef = transactionRef || (paymentMethod === 'visa' ? `CARD-${Date.now().toString().slice(-6)}` : '');
      const result = db.prepare(`
        INSERT INTO enrollments_payments
        (user_id, course_id, payment_method, amount, currency, transaction_ref, card_last4, receipt_url, payer_note, status, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', ?)
      `).run(user.id, courseId, paymentMethod, amount, currency, finalRef, cardLast4, receiptUrl, payerNote, now);

      const created = db.prepare('SELECT * FROM enrollments_payments WHERE id = ?').get(result.lastInsertRowid);
      return sendJson(res, 201, {
        message: 'تم إرسال طلب الدفع بنجاح! سيقوم الأدمن/المعلم بمراجعة الدفع وتفعيل دخولك فوراً.',
        payment: created
      });
    }

    // ==================== LIBRARY DOWNLOAD COUNTER ====================
    const libDlMatch = pathname.match(/^\/api\/library\/(\d+)\/download$/);
    if (libDlMatch && method === 'POST') {
      const id = Number(libDlMatch[1]);
      const item = db.prepare('SELECT * FROM library_items WHERE id = ?').get(id);
      if (!item) return sendJson(res, 404, { error: 'العنصر غير موجود.' });
      db.prepare('UPDATE library_items SET download_count = download_count + 1 WHERE id = ?').run(id);
      return sendJson(res, 200, { file_url: item.file_url, download_count: item.download_count + 1 });
    }

    // ==================== CONTACT & NEWSLETTER ====================
    if (pathname === '/api/contact' && method === 'POST') {
      const body = await parseJsonBody(req);
      const senderName = String(body.sender_name || '').trim();
      const senderPhone = String(body.sender_phone || '').trim();
      const senderEmail = String(body.sender_email || '').trim();
      const subject = String(body.subject || '').trim();
      const message = String(body.message || '').trim();

      if (!senderName || !subject || !message) {
        return sendJson(res, 400, { error: 'يرجى تعبئة الاسم والموضوع والرسالة.' });
      }

      const now = new Date().toISOString();
      db.prepare(`
        INSERT INTO contact_messages (sender_name, sender_phone, sender_email, subject, message, is_read, created_at)
        VALUES (?, ?, ?, ?, ?, 0, ?)
      `).run(senderName, senderPhone, senderEmail, subject, message, now);

      return sendJson(res, 201, { message: 'تم استلام رسالتك بنجاح، سيجري الرد عليك قريباً.' });
    }

    if (pathname === '/api/newsletter' && method === 'POST') {
      const body = await parseJsonBody(req);
      const email = String(body.email || '').trim().toLowerCase();
      if (!email || !email.includes('@')) {
        return sendJson(res, 400, { error: 'يرجى إدخال بريد إلكتروني صحيح.' });
      }
      const existing = db.prepare('SELECT id FROM newsletter_subscribers WHERE email = ?').get(email);
      if (existing) {
        return sendJson(res, 200, { message: 'أنت مشترك بالفعل في القائمة البريدية لمنصة شذور.' });
      }
      db.prepare('INSERT INTO newsletter_subscribers (email, created_at) VALUES (?, ?)').run(email, new Date().toISOString());
      return sendJson(res, 201, { message: 'شكراً لاشتراكك في القائمة البريدية لمنصة شذور!' });
    }

    // ==================== ADMIN ENDPOINTS ====================
    if (pathname.startsWith('/api/admin/')) {
      const admin = getCurrentUser(req, db);
      if (!admin) return sendJson(res, 401, { error: 'يرجى تسجيل الدخول أولاً.' });
      if (admin.role !== 'admin') return sendJson(res, 403, { error: 'هذه الصلاحية مخصصة لإدارة المنصة فقط.' });

      if (pathname === '/api/admin/overview' && method === 'GET') {
        const users = db.prepare('SELECT id, full_name, country_code, country_name, phone_number, full_phone, role, status, admin_note, created_at, approved_at FROM users ORDER BY id DESC').all();
        const payments = db.prepare(`
          SELECT p.*, u.full_name AS user_name, u.full_phone AS user_phone, u.country_name AS user_country, u.status AS user_status,
                 c.title AS course_title
          FROM enrollments_payments p
          JOIN users u ON u.id = p.user_id
          LEFT JOIN courses c ON c.id = p.course_id
          ORDER BY p.id DESC
        `).all();
        const courses = db.prepare('SELECT * FROM courses ORDER BY id DESC').all().map((c) => ({
          ...c,
          syllabus: JSON.parse(c.syllabus_json || '[]'),
          lessons: db.prepare('SELECT * FROM course_lessons WHERE course_id = ? ORDER BY sort_order ASC, id ASC').all(c.id)
        }));
        const articles = db.prepare('SELECT * FROM articles ORDER BY id DESC').all();
        const literaryWorks = db.prepare('SELECT * FROM literary_works ORDER BY id DESC').all();
        const books = db.prepare('SELECT * FROM books ORDER BY id DESC').all();
        const libraryItems = db.prepare('SELECT * FROM library_items ORDER BY id DESC').all();
        const messages = db.prepare('SELECT * FROM contact_messages ORDER BY id DESC').all();
        const subscribers = db.prepare('SELECT * FROM newsletter_subscribers ORDER BY id DESC').all();
        const settings = getSettingsMap(db);

        const stats = {
          totalUsers: users.filter((u) => u.role !== 'admin').length,
          pendingUsers: users.filter((u) => u.role !== 'admin' && u.status === 'pending').length,
          approvedUsers: users.filter((u) => u.role !== 'admin' && u.status === 'approved').length,
          pendingPayments: payments.filter((p) => p.status === 'pending').length,
          revenueEgp: payments.filter((p) => p.status === 'approved' && p.currency === 'EGP').reduce((s, p) => s + p.amount, 0),
          revenueUsd: payments.filter((p) => p.status === 'approved' && p.currency === 'USD').reduce((s, p) => s + p.amount, 0),
          coursesCount: courses.length,
          articlesCount: articles.length,
          literaryCount: literaryWorks.length,
          booksCount: books.length,
          unreadMessages: messages.filter((m) => !m.is_read).length,
          subscribersCount: subscribers.length
        };

        return sendJson(res, 200, {
          stats,
          users,
          payments,
          courses,
          articles,
          literaryWorks,
          books,
          libraryItems,
          messages,
          subscribers,
          settings
        });
      }

      // User status update
      const userStatusMatch = pathname.match(/^\/api\/admin\/users\/(\d+)\/status$/);
      if (userStatusMatch && method === 'PATCH') {
        const targetId = Number(userStatusMatch[1]);
        const body = await parseJsonBody(req);
        const status = String(body.status || '');
        const adminNote = String(body.admin_note || '');
        if (!['pending', 'approved', 'rejected', 'suspended'].includes(status)) {
          return sendJson(res, 400, { error: 'حالة المستخدم غير صالحة.' });
        }
        if (targetId === admin.id && status !== 'approved') {
          return sendJson(res, 400, { error: 'لا يمكن تعطيل حساب الإدارة الحالي.' });
        }
        const approvedAt = status === 'approved' ? new Date().toISOString() : null;
        db.prepare('UPDATE users SET status = ?, admin_note = ?, approved_at = COALESCE(?, approved_at) WHERE id = ?')
          .run(status, adminNote, approvedAt, targetId);
        return sendJson(res, 200, { message: 'تم تحديث حالة المستخدم بنجاح.' });
      }

      const userDelMatch = pathname.match(/^\/api\/admin\/users\/(\d+)$/);
      if (userDelMatch && method === 'DELETE') {
        const targetId = Number(userDelMatch[1]);
        if (targetId === admin.id) return sendJson(res, 400, { error: 'لا يمكن حذف حساب الإدارة الحالي.' });
        db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
        return sendJson(res, 200, { message: 'تم حذف المستخدم.' });
      }

      // Payment review (Approve or Reject)
      const paymentMatch = pathname.match(/^\/api\/admin\/payments\/(\d+)$/);
      if (paymentMatch && method === 'PATCH') {
        const paymentId = Number(paymentMatch[1]);
        const payment = db.prepare('SELECT * FROM enrollments_payments WHERE id = ?').get(paymentId);
        if (!payment) return sendJson(res, 404, { error: 'طلب الدفع غير موجود.' });

        const body = await parseJsonBody(req);
        const status = String(body.status || '');
        const adminNote = String(body.admin_note || '');
        if (!['approved', 'rejected', 'pending'].includes(status)) {
          return sendJson(res, 400, { error: 'حالة الدفع غير صالحة.' });
        }
        const now = new Date().toISOString();
        db.prepare('UPDATE enrollments_payments SET status = ?, admin_note = ?, reviewed_at = ? WHERE id = ?')
          .run(status, adminNote, now, paymentId);

        // Automatically approve the student's account when their payment is approved
        if (status === 'approved') {
          db.prepare(`
            UPDATE users SET status = 'approved', approved_at = COALESCE(approved_at, ?), admin_note = ?
            WHERE id = ? AND role = 'student'
          `).run(now, adminNote || 'تمت الموافقة وتأكيد الدفع', payment.user_id);
        }

        return sendJson(res, 200, {
          message: status === 'approved'
            ? 'تم تأكيد الدفع والموافقة على دخول الطالب للبرنامج بنجاح.'
            : 'تم تحديث حالة طلب الدفع.'
        });
      }

      // Courses CRUD
      if (pathname === '/api/admin/courses' && method === 'POST') {
        const body = await parseJsonBody(req);
        const title = String(body.title || '').trim();
        const track = String(body.track || 'البحث العلمي والتاريخي').trim();
        const summary = String(body.summary || '').trim();
        const targetAudience = String(body.target_audience || '').trim();
        const syllabus = Array.isArray(body.syllabus) ? body.syllabus : String(body.syllabus || '').split('\n').map((s) => s.trim()).filter(Boolean);
        const priceEgp = Number(body.price_egp || 0);
        const priceUsd = Number(body.price_usd || 0);
        const introVideoUrl = String(body.intro_video_url || '').trim();
        const durationLabel = String(body.duration_label || '').trim();

        if (!title || !summary) return sendJson(res, 400, { error: 'يرجى إدخال عنوان الدورة والنبذة.' });
        const result = db.prepare(`
          INSERT INTO courses (title, track, summary, target_audience, syllabus_json, price_egp, price_usd, intro_video_url, duration_label, is_published, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
        `).run(title, track, summary, targetAudience, JSON.stringify(syllabus), priceEgp, priceUsd, introVideoUrl, durationLabel, new Date().toISOString());

        return sendJson(res, 201, { message: 'تمت إضافة الدورة بنجاح.', id: result.lastInsertRowid });
      }

      const courseAdminMatch = pathname.match(/^\/api\/admin\/courses\/(\d+)$/);
      if (courseAdminMatch && method === 'PUT') {
        const id = Number(courseAdminMatch[1]);
        const body = await parseJsonBody(req);
        const syllabus = Array.isArray(body.syllabus) ? body.syllabus : String(body.syllabus || '').split('\n').map((s) => s.trim()).filter(Boolean);
        db.prepare(`
          UPDATE courses SET title = ?, track = ?, summary = ?, target_audience = ?, syllabus_json = ?,
          price_egp = ?, price_usd = ?, intro_video_url = ?, duration_label = ?, is_published = ?
          WHERE id = ?
        `).run(
          String(body.title || '').trim(),
          String(body.track || '').trim(),
          String(body.summary || '').trim(),
          String(body.target_audience || '').trim(),
          JSON.stringify(syllabus),
          Number(body.price_egp || 0),
          Number(body.price_usd || 0),
          String(body.intro_video_url || '').trim(),
          String(body.duration_label || '').trim(),
          body.is_published === 0 ? 0 : 1,
          id
        );
        return sendJson(res, 200, { message: 'تم تحديث الدورة بنجاح.' });
      }
      if (courseAdminMatch && method === 'DELETE') {
        db.prepare('DELETE FROM courses WHERE id = ?').run(Number(courseAdminMatch[1]));
        return sendJson(res, 200, { message: 'تم حذف الدورة.' });
      }

      // Course lessons CRUD
      const lessonAddMatch = pathname.match(/^\/api\/admin\/courses\/(\d+)\/lessons$/);
      if (lessonAddMatch && method === 'POST') {
        const courseId = Number(lessonAddMatch[1]);
        const body = await parseJsonBody(req);
        const title = String(body.title || '').trim();
        if (!title) return sendJson(res, 400, { error: 'يرجى إدخال عنوان الدرس.' });
        const maxOrder = db.prepare('SELECT COALESCE(MAX(sort_order), 0) AS m FROM course_lessons WHERE course_id = ?').get(courseId).m;
        db.prepare(`
          INSERT INTO course_lessons (course_id, title, description, video_url, attachment_url, sort_order)
          VALUES (?, ?, ?, ?, ?, ?)
        `).run(courseId, title, String(body.description || ''), String(body.video_url || ''), String(body.attachment_url || ''), maxOrder + 1);
        return sendJson(res, 201, { message: 'تمت إضافة الدرس للدورة.' });
      }

      const lessonDelMatch = pathname.match(/^\/api\/admin\/lessons\/(\d+)$/);
      if (lessonDelMatch && method === 'DELETE') {
        db.prepare('DELETE FROM course_lessons WHERE id = ?').run(Number(lessonDelMatch[1]));
        return sendJson(res, 200, { message: 'تم حذف الدرس.' });
      }

      // Articles CRUD
      if (pathname === '/api/admin/articles' && method === 'POST') {
        const body = await parseJsonBody(req);
        if (!body.title || !body.content) return sendJson(res, 400, { error: 'يرجى إدخال عنوان ومحتوى المقال.' });
        db.prepare(`
          INSERT INTO articles (title, category, excerpt, content, reading_time, is_published, created_at)
          VALUES (?, ?, ?, ?, ?, 1, ?)
        `).run(
          String(body.title).trim(),
          String(body.category || 'مقالات تاريخية').trim(),
          String(body.excerpt || String(body.content).slice(0, 140)).trim(),
          String(body.content).trim(),
          String(body.reading_time || '5 دقائق').trim(),
          new Date().toISOString()
        );
        return sendJson(res, 201, { message: 'تم نشر المقال البحثي بنجاح.' });
      }
      const articleMatch = pathname.match(/^\/api\/admin\/articles\/(\d+)$/);
      if (articleMatch && method === 'DELETE') {
        db.prepare('DELETE FROM articles WHERE id = ?').run(Number(articleMatch[1]));
        return sendJson(res, 200, { message: 'تم حذف المقال.' });
      }

      // Literary Works CRUD
      if (pathname === '/api/admin/literary' && method === 'POST') {
        const body = await parseJsonBody(req);
        if (!body.title || !body.content) return sendJson(res, 400, { error: 'يرجى إدخال العنوان والنص الأدبي.' });
        db.prepare(`
          INSERT INTO literary_works (title, kind, content, mood_tag, is_published, created_at)
          VALUES (?, ?, ?, ?, 1, ?)
        `).run(
          String(body.title).trim(),
          String(body.kind || 'شذرة أدبية').trim(),
          String(body.content).trim(),
          String(body.mood_tag || 'أدب').trim(),
          new Date().toISOString()
        );
        return sendJson(res, 201, { message: 'تمت إضافة النص للواحة الأدبية بنجاح.' });
      }
      const litMatch = pathname.match(/^\/api\/admin\/literary\/(\d+)$/);
      if (litMatch && method === 'DELETE') {
        db.prepare('DELETE FROM literary_works WHERE id = ?').run(Number(litMatch[1]));
        return sendJson(res, 200, { message: 'تم حذف النص الأدبي.' });
      }

      // Books CRUD
      if (pathname === '/api/admin/books' && method === 'POST') {
        const body = await parseJsonBody(req);
        if (!body.title || !body.description) return sendJson(res, 400, { error: 'يرجى إدخال اسم الكتاب والنبذة.' });
        let coverUrl = String(body.cover_url || '').trim();
        if (body.cover_data_url) {
          coverUrl = saveBase64Upload({
            dataUrl: body.cover_data_url,
            originalName: body.cover_filename || 'cover.jpg',
            uploadDir,
            subFolder: 'covers',
            allowedExts: ['.jpg', '.png', '.webp']
          });
        }
        db.prepare(`
          INSERT INTO books (title, genre, description, excerpt, cover_color, cover_url, order_url, publish_year, created_at)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          String(body.title).trim(),
          String(body.genre || 'عمل أدبي').trim(),
          String(body.description).trim(),
          String(body.excerpt || '').trim(),
          String(body.cover_color || '#0B3B2E').trim(),
          coverUrl,
          String(body.order_url || '#contact').trim(),
          String(body.publish_year || '2026').trim(),
          new Date().toISOString()
        );
        return sendJson(res, 201, { message: 'تمت إضافة الكتاب بنجاح.' });
      }
      const bookMatch = pathname.match(/^\/api\/admin\/books\/(\d+)$/);
      if (bookMatch && method === 'DELETE') {
        db.prepare('DELETE FROM books WHERE id = ?').run(Number(bookMatch[1]));
        return sendJson(res, 200, { message: 'تم حذف الكتاب.' });
      }

      // Library Items CRUD
      if (pathname === '/api/admin/library' && method === 'POST') {
        const body = await parseJsonBody(req);
        if (!body.title || !body.item_type) return sendJson(res, 400, { error: 'يرجى إدخال العنوان والنوع.' });
        let fileUrl = String(body.file_url || '').trim();
        if (body.file_data_url) {
          fileUrl = saveBase64Upload({
            dataUrl: body.file_data_url,
            originalName: body.file_name || 'resource.pdf',
            uploadDir,
            subFolder: 'library',
            allowedExts: ['.pdf']
          });
        }
        db.prepare(`
          INSERT INTO library_items (title, item_type, category, description, file_url, youtube_url, download_count, created_at)
          VALUES (?, ?, ?, ?, ?, ?, 0, ?)
        `).run(
          String(body.title).trim(),
          String(body.item_type).trim(),
          String(body.category || 'ملخصات').trim(),
          String(body.description || '').trim(),
          fileUrl,
          String(body.youtube_url || '').trim(),
          new Date().toISOString()
        );
        return sendJson(res, 201, { message: 'تمت إضافة المورد للمكتبة المجانية.' });
      }
      const libMatch = pathname.match(/^\/api\/admin\/library\/(\d+)$/);
      if (libMatch && method === 'DELETE') {
        db.prepare('DELETE FROM library_items WHERE id = ?').run(Number(libMatch[1]));
        return sendJson(res, 200, { message: 'تم حذف المورد من المكتبة.' });
      }

      // Messages
      const msgReadMatch = pathname.match(/^\/api\/admin\/messages\/(\d+)\/read$/);
      if (msgReadMatch && method === 'PATCH') {
        db.prepare('UPDATE contact_messages SET is_read = 1 WHERE id = ?').run(Number(msgReadMatch[1]));
        return sendJson(res, 200, { message: 'تم تحديد الرسالة كمقروءة.' });
      }
      const msgDelMatch = pathname.match(/^\/api\/admin\/messages\/(\d+)$/);
      if (msgDelMatch && method === 'DELETE') {
        db.prepare('DELETE FROM contact_messages WHERE id = ?').run(Number(msgDelMatch[1]));
        return sendJson(res, 200, { message: 'تم حذف الرسالة.' });
      }

      // Site Settings update
      if (pathname === '/api/admin/settings' && method === 'PUT') {
        const body = await parseJsonBody(req);
        const upsert = db.prepare(`
          INSERT INTO site_settings (key, value) VALUES (?, ?)
          ON CONFLICT(key) DO UPDATE SET value = excluded.value
        `);
        for (const [k, v] of Object.entries(body)) {
          if (typeof v === 'string' || typeof v === 'number') {
            upsert.run(k, String(v));
          }
        }
        return sendJson(res, 200, { message: 'تم حفظ إعدادات المنصة ومحتوى صفحة من أنا بنجاح.' });
      }
    }

    return sendJson(res, 404, { error: 'المسار غير موجود.' });
  } catch (err) {
    console.error('[API Error]', err);
    return sendJson(res, 500, { error: err.message || 'حدث خطأ داخلي في الخادم.' });
  }
}
