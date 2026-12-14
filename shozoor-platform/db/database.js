import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hashPassword } from '../lib/auth.js';

export function initDatabase(rootDir) {
  const dataDir = path.join(rootDir, 'data');
  const uploadsDir = path.join(rootDir, 'uploads');
  const libraryDir = path.join(uploadsDir, 'library');
  const receiptsDir = path.join(uploadsDir, 'receipts');

  fs.mkdirSync(dataDir, { recursive: true });
  fs.mkdirSync(libraryDir, { recursive: true });
  fs.mkdirSync(receiptsDir, { recursive: true });

  const dbPath = path.join(dataDir, 'shozoor.sqlite');
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      country_code TEXT NOT NULL,
      country_name TEXT NOT NULL,
      phone_number TEXT NOT NULL,
      full_phone TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'student',
      status TEXT NOT NULL DEFAULT 'pending',
      admin_note TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      approved_at TEXT
    );

    CREATE TABLE IF NOT EXISTS courses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      track TEXT NOT NULL,
      summary TEXT NOT NULL,
      target_audience TEXT NOT NULL,
      syllabus_json TEXT NOT NULL,
      price_egp REAL NOT NULL DEFAULT 0,
      price_usd REAL NOT NULL DEFAULT 0,
      intro_video_url TEXT DEFAULT '',
      duration_label TEXT DEFAULT '',
      is_published INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS course_lessons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      course_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      description TEXT DEFAULT '',
      video_url TEXT DEFAULT '',
      attachment_url TEXT DEFAULT '',
      sort_order INTEGER NOT NULL DEFAULT 1,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS enrollments_payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      course_id INTEGER,
      payment_method TEXT NOT NULL,
      amount REAL NOT NULL,
      currency TEXT NOT NULL,
      transaction_ref TEXT DEFAULT '',
      card_last4 TEXT DEFAULT '',
      receipt_url TEXT DEFAULT '',
      payer_note TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'pending',
      admin_note TEXT DEFAULT '',
      created_at TEXT NOT NULL,
      reviewed_at TEXT,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (course_id) REFERENCES courses(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS articles (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      category TEXT NOT NULL,
      excerpt TEXT NOT NULL,
      content TEXT NOT NULL,
      reading_time TEXT DEFAULT '5 دقائق',
      is_published INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS literary_works (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      kind TEXT NOT NULL,
      content TEXT NOT NULL,
      mood_tag TEXT DEFAULT '',
      is_published INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS books (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      genre TEXT NOT NULL,
      description TEXT NOT NULL,
      excerpt TEXT NOT NULL,
      cover_color TEXT DEFAULT '#0B3B2E',
      cover_url TEXT DEFAULT '',
      order_url TEXT DEFAULT '',
      publish_year TEXT DEFAULT '2026',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS library_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      item_type TEXT NOT NULL,
      category TEXT NOT NULL,
      description TEXT NOT NULL,
      file_url TEXT DEFAULT '',
      youtube_url TEXT DEFAULT '',
      download_count INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS contact_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      sender_name TEXT NOT NULL,
      sender_phone TEXT DEFAULT '',
      sender_email TEXT DEFAULT '',
      subject TEXT NOT NULL,
      message TEXT NOT NULL,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS newsletter_subscribers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      email TEXT NOT NULL UNIQUE,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS site_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  ensureSamplePdfs(libraryDir);
  seedInitialData(db);

  return db;
}

function createSimplePdfBuffer(titleText, bodyLines) {
  const safeAscii = (str) => String(str).replace(/[^\x20-\x7E]/g, ' ').trim();
  const lines = [safeAscii(titleText), ...bodyLines.map(safeAscii)].filter(Boolean);
  let textOps = 'BT\n/F1 16 Tf\n50 750 Td\n';
  lines.forEach((line, i) => {
    const escaped = line.replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
    if (i === 0) {
      textOps += `(${escaped}) Tj\n/F1 12 Tf\n0 -28 Td\n`;
    } else {
      textOps += `(${escaped}) Tj\n0 -18 Td\n`;
    }
  });
  textOps += 'ET';

  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(textOps, 'utf8')} >>\nstream\n${textOps}\nendstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n'
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'utf8'));
    pdf += obj;
  }
  const xrefPos = Buffer.byteLength(pdf, 'utf8');
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (let i = 1; i < offsets.length; i++) {
    pdf += `${String(offsets[i]).padStart(10, '0')} 00000 n \n`;
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(pdf, 'utf8');
}

function ensureSamplePdfs(libraryDir) {
  const files = [
    {
      name: 'shozoor-research-template.pdf',
      title: 'Shozoor Platform - Historical Research Template',
      lines: [
        'Shozoor Academy & Knowledge Hub',
        '1. Research Title & Historical Scope',
        '2. Primary & Secondary Sources Checklist',
        '3. Critical Analysis Matrix & Citation Guide',
        'Visit Shozoor Platform for the full Arabic course.'
      ]
    },
    {
      name: 'shozoor-creative-writing-worksheet.pdf',
      title: 'Shozoor Literary Oasis - Writing Worksheet',
      lines: [
        'Shozoor Literary Oasis & Creative Writing',
        'Exercise 1: Crafting concise literary fragments (Shazarat)',
        'Exercise 2: Sensory imagery & rhythm in Arabic prose',
        'Exercise 3: Transforming historical memory into narrative'
      ]
    }
  ];

  for (const f of files) {
    const p = path.join(libraryDir, f.name);
    if (!fs.existsSync(p)) {
      fs.writeFileSync(p, createSimplePdfBuffer(f.title, f.lines));
    }
  }
}

function seedInitialData(db) {
  const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM users').get().cnt;
  const now = new Date().toISOString();

  if (userCount === 0) {
    const insertUser = db.prepare(`
      INSERT INTO users (full_name, country_code, country_name, phone_number, full_phone, password_hash, role, status, admin_note, created_at, approved_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    // Default Admin account (Phone: +20 1000000000, Password: Admin@1234)
    insertUser.run(
      'إدارة منصة شذور (المعلمة)',
      '+20',
      'مصر',
      '1000000000',
      '+201000000000',
      hashPassword('Admin@1234'),
      'admin',
      'approved',
      'حساب الإدارة الرئيسي',
      now,
      now
    );

    // Sample approved student
    insertUser.run(
      'سارة محمد العتيبي',
      '+966',
      'السعودية',
      '501234567',
      '+966501234567',
      hashPassword('Student@1234'),
      'student',
      'approved',
      'تم تأكيد التحويل البنكي',
      now,
      now
    );

    // Sample pending student awaiting admin approval
    insertUser.run(
      'يوسف أحمد حسن',
      '+20',
      'مصر',
      '1098765432',
      '+201098765432',
      hashPassword('Student@1234'),
      'student',
      'pending',
      'بانتظار مراجعة إيصال إنستا باي',
      now,
      null
    );
  }

  const courseCount = db.prepare('SELECT COUNT(*) AS cnt FROM courses').get().cnt;
  if (courseCount === 0) {
    const insertCourse = db.prepare(`
      INSERT INTO courses (title, track, summary, target_audience, syllabus_json, price_egp, price_usd, intro_video_url, duration_label, is_published, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);

    const c1 = insertCourse.run(
      'منهجية البحث التاريخي وتحقيق النصوص',
      'البحث العلمي والتاريخي',
      'برنامج تطبيقي متكامل يأخذك من صياغة الإشكالية البحثية وفحص المصادر الأولية، وصولاً إلى كتابة بحث تاريخي رصين وفق المعايير الأكاديمية المعتمدة.',
      'الباحثون في التاريخ والعلوم الإنسانية، طلاب الدراسات العليا، والمهتمون بقراءة التراث قراءة نقدية.',
      JSON.stringify([
        'اختيار الموضوع وصياغة السؤال البحثي الأصيل',
        'تصنيف المصادر الأولية والمراجع الثانوية ونقد الوثائق',
        'بناء الخطة البحثية والمنهج التاريخي المقارن',
        'قواعد التوثيق الأكاديمي وصياغة الهوامش والخاتمة'
      ]),
      950,
      29,
      'https://www.youtube.com/embed/dQw4w9WgXcQ',
      '6 أسابيع • 12 درساً',
      now
    );

    const c2 = insertCourse.run(
      'فن صناعة المحتوى التربوي والتدريب الفعّال',
      'التطوير التربوي والمهني',
      'دورة عملية لتصميم الحقائب التدريبية وإدارة الحلقات التعليمية بأسلوب تفاعلي يجمع بين العمق المعرفي والجاذبية التربوية.',
      'المعلمون، المدربون التربويون، وصنّاع المحتوى التعليمي الرقمي.',
      JSON.stringify([
        'هندسة الأهداف التعليمية ومخرجات التعلم',
        'بناء الحقيبة التدريبية والأنشطة التفاعلية',
        'مهارات الإلقاء المؤثر وإدارة النقاش الصفي والافتراضي',
        'قياس الأثر التعليمي وتطوير الأداء المستمر'
      ]),
      800,
      25,
      '',
      '4 أسابيع • 8 دروس',
      now
    );

    const c3 = insertCourse.run(
      'ورشة الشذرات والنثر الأدبي: من الفكرة إلى النص',
      'الكتابة الإبداعية',
      'مساحة إبداعية لصقل الحسّ اللغوي، وبناء الجملة الأدبية المكثفة، واكتشاف صوتك الخاص في كتابة الخاطرة والنص الأدبي.',
      'الكتّاب الناشئون، محبو النثر الأدبي، وكل من يسعى للتعبير الأدبي الأنيق.',
      JSON.stringify([
        'جماليات التكثيف في الشذرة الأدبية',
        'بناء الصورة البلاغية دون تكلّف',
        'الإيقاع الداخلي في النص النثري العربي',
        'تحرير النصوص وتهذيب المسودات للنشر'
      ]),
      700,
      22,
      '',
      '4 أسابيع • 10 دروس',
      now
    );

    const insertLesson = db.prepare(`
      INSERT INTO course_lessons (course_id, title, description, video_url, attachment_url, sort_order)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    insertLesson.run(c1.lastInsertRowid, 'الدرس الأول: مدخل إلى فلسفة البحث التاريخي', 'مفهوم الإشكالية البحثية وكيف ننتقل من السرد إلى التحليل التاريخي.', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', '/uploads/library/shozoor-research-template.pdf', 1);
    insertLesson.run(c1.lastInsertRowid, 'الدرس الثاني: نقد الوثيقة والمصدر الأولي', 'أدوات الفحص الداخلي والخارجي للوثائق والمخطوطات التاريخية.', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', '', 2);
    insertLesson.run(c2.lastInsertRowid, 'الدرس الأول: تصميم رحلة المتعلم', 'كيف تبني تجربة تعليمية متدرجة وممتعة.', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', '', 1);
    insertLesson.run(c3.lastInsertRowid, 'الدرس الأول: روح الشذرة ولغة الإيجاز', 'كيف تصنع جملة تبقى في ذاكرة القارئ.', 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', '/uploads/library/shozoor-creative-writing-worksheet.pdf', 1);

    // Seed enrollment payment records
    const approvedStudent = db.prepare('SELECT id FROM users WHERE full_phone = ?').get('+966501234567');
    const pendingStudent = db.prepare('SELECT id FROM users WHERE full_phone = ?').get('+201098765432');
    const insertPayment = db.prepare(`
      INSERT INTO enrollments_payments (user_id, course_id, payment_method, amount, currency, transaction_ref, card_last4, receipt_url, payer_note, status, admin_note, created_at, reviewed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    if (approvedStudent) {
      insertPayment.run(
        approvedStudent.id,
        c1.lastInsertRowid,
        'visa',
        29,
        'USD',
        'VISA-984120',
        '4242',
        '',
        'اشتراك في دورة منهجية البحث التاريخي',
        'approved',
        'تم التحقق والموافقة',
        now,
        now
      );
    }

    if (pendingStudent) {
      insertPayment.run(
        pendingStudent.id,
        c3.lastInsertRowid,
        'instapay',
        700,
        'EGP',
        'IPN-77451209',
        '',
        '',
        'تم التحويل من حساب يوسف أحمد عبر إنستا باي',
        'pending',
        '',
        now,
        null
      );
    }
  }

  const articleCount = db.prepare('SELECT COUNT(*) AS cnt FROM articles').get().cnt;
  if (articleCount === 0) {
    const insertArticle = db.prepare(`
      INSERT INTO articles (title, category, excerpt, content, reading_time, is_published, created_at)
      VALUES (?, ?, ?, ?, ?, 1, ?)
    `);

    insertArticle.run(
      'كيف نقرأ الوثيقة التاريخية بعين الباحث المدقق؟',
      'مقالات تاريخية',
      'لا تتكلم الوثيقة التاريخية من تلقاء نفسها إلا لمن يحسن مساءلتها؛ فبين سطور السجلات القديمة تكمن سياقات اجتماعية وثقافية تستحق التوقف.',
      'إن التعامل مع المصادر الأولية في البحث التاريخي يتجاوز مجرد النقل والاقتباس؛ إنه حوار منهجي مع زمن مضى. يبدأ الباحث بالتحقق من أصالة الوثيقة وزمن تدوينها وموضع كاتبها من الحدث، ثم ينتقل إلى النقد الباطني الذي يفحص الدوافع واللغة والمصطلحات السائدة في تلك الحقبة.\n\nوفي تجربة القراءة الفاحصة، نكتشف أن الصمت في الوثيقة قد يكون أبلغ من الكلام، وأن مقارنة الروايات المتعددة تحمي الباحث من الانحياز وتفتح أمامه أفقاً لفهم التاريخ بوصفه حركة إنسانية حية.',
      '6 دقائق',
      now
    );

    insertArticle.run(
      'التعلم القائم على التساؤل في البيئة الرقمية',
      'مقالات تربوية',
      'الانتقال من التلقين إلى إثارة الدهشة المعرفية هو حجر الزاوية في بناء متعلم مستقل وقادر على التفكير النقدي.',
      'لم تعد المنصات التعليمية المعاصرة مجرد مستودعات للملفات أو تسجيلات مصورة، بل هي بيئات حوارية إذا أُحسن تصميمها. عندما نبدأ الدرس بسؤال مفتوح يمسّ فضول المتعلم، يتحول التلقي السلبي إلى رحلة استكشاف.\n\nيعتمد التطوير التربوي الحديث على ثلاث ركائز: وضوح الهدف المعرفي، تدرج التحدي، وإتاحة مساحة آمنة للتجربة والخطأ والتأمل.',
      '5 دقائق',
      now
    );

    insertArticle.run(
      'ملخص بحثي: أثر الوقف العلمي في استدامة المكتبات الأهلية',
      'ملخصات أبحاث',
      'قراءة مركزة في الدور الحضاري لمؤسسة الوقف في رعاية حلقات العلم وحفظ المخطوطات وإتاحتها لعموم القرّاء.',
      'يتناول هذا الملخص البحثي البنية التمويلية والإدارية للمكتبات الوقفية في الحواضر الإسلامية، وكيف أسهمت شروط الواقفين في ضمان استقلالية المعرفة واستمراريتها عبر القرون دون انقطاع.\n\nوتشير النتائج إلى أن مرونة نظام الوقف سمحت بإنشاء منظومة متكاملة تشمل النسخ، والترميم، وإعارة الكتب، وكفالة الباحثين المقيمين.',
      '7 دقائق',
      now
    );
  }

  const literaryCount = db.prepare('SELECT COUNT(*) AS cnt FROM literary_works').get().cnt;
  if (literaryCount === 0) {
    const insertLiterary = db.prepare(`
      INSERT INTO literary_works (title, kind, content, mood_tag, is_published, created_at)
      VALUES (?, ?, ?, ?, 1, ?)
    `);

    insertLiterary.run(
      'شذرة في معنى الأثر',
      'شذرة أدبية',
      'لا يُقاسُ عُمرُ المرءِ بعددِ ما عبرَ من أيّام، بل بما تركهُ من ضوءٍ هادئٍ في قلبِ مَن جلسوا إليهِ يوماً، أو في سطرٍ صادقٍ نجا من النسيان.',
      'تأمل',
      now
    );

    insertLiterary.run(
      'دفاترُ الغيمِ والورق',
      'نثرية',
      'في المساءاتِ التي يغمرُها المطرُ الخفيف، تستعيدُ الكلماتُ هيبتَها الأولى. نجلسُ أمامَ الصفحةِ البيضاء كما يجلسُ المسافرُ أمامَ مرفأٍ قديم؛ لا نبحثُ عن الزخرف، بل عن الجملةِ التي تشبهُنا تماماً حين نصمت.',
      'أدب ووجدان',
      now
    );

    insertLiterary.run(
      'عن القراءة التي تُرمّم الروح',
      'خاطرة',
      'بعضُ الكتبِ لا نقرؤها لنعرفَ أكثر، بل لنستعيدَ توازنَنا الداخلي وسطَ صخبِ العالم. هناك صفحاتٌ تشبهُ فنجانَ قهوةٍ دافئٍ في شتاءٍ طويل، تهمسُ لك بأنَّ في اللغةِ متّسعاً للسكينة.',
      'سكينة',
      now
    );
  }

  const bookCount = db.prepare('SELECT COUNT(*) AS cnt FROM books').get().cnt;
  if (bookCount === 0) {
    const insertBook = db.prepare(`
      INSERT INTO books (title, genre, description, excerpt, cover_color, cover_url, order_url, publish_year, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertBook.run(
      'شذور الذاكرة: قراءات في الهامش والتاريخ',
      'كتاب تاريخي',
      'مجموعة دراسات ومقالات تاريخية تضيء الجوانب الثقافية والاجتماعية المسكوت عنها في السرديات الكبرى، بلغة تجمع بين دقة التوثيق وعذوبة الأسلوب.',
      '«إنَّ التاريخَ لا يسكنُ قصورَ السلاطينِ وحدَها؛ بل يتنفسُ في رسائلِ المسافرين، وحواشي المخطوطات، ودفاترِ القرّاءِ المجهولين.»',
      '#0B3B2E',
      '',
      '#contact',
      '2025',
      now
    );

    insertBook.run(
      'مرافئ السكينة: نثريات وشذرات',
      'عمل أدبي',
      'ديوان نثري يضمّ مختارات من الخواطر والشذرات الأدبية حول الإنسان والزمان واللغة، مطبوع في طبعة أنيقة موجّهة لعشاق الأدب الهادئ.',
      '«أجملُ المعاني تلكَ التي تُقالُ همساً، وتبقى صداها يتردّدُ في الروحِ طويلاً بعدَ إغلاقِ الكتاب.»',
      '#0F2439',
      '',
      '#contact',
      '2026',
      now
    );
  }

  const libraryCount = db.prepare('SELECT COUNT(*) AS cnt FROM library_items').get().cnt;
  if (libraryCount === 0) {
    const insertLib = db.prepare(`
      INSERT INTO library_items (title, item_type, category, description, file_url, youtube_url, download_count, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `);

    insertLib.run(
      'قالب خطة البحث التاريخي الشامل (PDF)',
      'pdf',
      'قوالب بحثية',
      'نموذج عملي منظم لصياغة عنوان البحث، الإشكالية، الفرضيات، وتقسيم الفصول والمصادر.',
      '/uploads/library/shozoor-research-template.pdf',
      '',
      48,
      now
    );

    insertLib.run(
      'أوراق عمل: تمارين الكتابة الإبداعية والشذرات',
      'pdf',
      'أوراق عمل',
      'مجموعة تطبيقات عملية تساعدك على كتابة الشذرات الأدبية وتكثيف الصورة البلاغية.',
      '/uploads/library/shozoor-creative-writing-worksheet.pdf',
      '',
      35,
      now
    );

    insertLib.run(
      'محاضرة مرئية: كيف تبدأ مشروعك البحثي الأول؟',
      'video',
      'محاضرات مرئية',
      'لقاء معرفي مفتوح يشرح خطوات اختيار الموضوع البحثي وتجنب الأخطاء الشائعة لدى الباحثين الجدد.',
      '',
      'https://www.youtube.com/watch?v=aqz-KE-bpKQ',
      0,
      now
    );
  }

  const settingsCount = db.prepare('SELECT COUNT(*) AS cnt FROM site_settings').get().cnt;
  if (settingsCount === 0) {
    const insertSetting = db.prepare('INSERT INTO site_settings (key, value) VALUES (?, ?)');
    const defaults = {
      site_name: 'شذور',
      site_subtitle: 'منصة معرفية وأكاديمية وواحة أدبية',
      hero_title: 'منصة شذور: حيث يلتقي عمقُ البحثِ التاريخي برقيّ الكلمةِ الأدبية',
      hero_subtitle: 'فضاءٌ عربيٌّ هادئ يجمع بين التدريب التربوي والأكاديمي المتخصص، والأبحاث التاريخية الرصينة، والواحة الأدبية، ومكتبةٍ معرفية مفتوحة.',
      about_name: 'أ. مؤسسة منصة شذور',
      about_role: 'مدربة محترفة • باحثة في التاريخ • كاتبة وأديبة',
      about_bio: 'باحثة متخصصة في التاريخ ومدربة معتمدة في مهارات البحث العلمي والتطوير التربوي، وكاتبة تهتم بالأدب الإنساني والنثر الهادئ. أسست منصة «شذور» لتكون بيتاً رقمياً يجمع بين صرامة المنهج الأكاديمي وجمال الكلمة الأدبية.',
      about_qualifications: '• ماجستير في التاريخ الحديث والمعاصر\n• مدربة معتمدة في تصميم الحقائب التدريبية والتعليم التفاعلي\n• باحثة ومشاركة في عدد من المؤتمرات والندوات العلمية\n• مؤلفة لعدد من الكتب والأعمال النثرية والتاريخية',
      instapay_handle: 'shozoor@instapay',
      instapay_phone: '+20 100 000 0000',
      instapay_name: 'منصة شذور للتدريب والمعرفة',
      visa_note: 'أدخل بيانات البطاقة لإرسال طلب الدفع الفوري؛ يتم التفعيل فور تأكيد المعلمة/الإدارة.',
      telegram_url: 'https://t.me/shozoor_platform',
      youtube_url: 'https://www.youtube.com/@shozoor',
      linkedin_url: 'https://www.linkedin.com/',
      whatsapp_number: '+201000000000',
      contact_email: 'hello@shozoor.academy'
    };
    for (const [k, v] of Object.entries(defaults)) {
      insertSetting.run(k, v);
    }
  }
}
