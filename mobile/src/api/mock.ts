/**
 * MOCK MODE — in-memory implementation of the Api contract.
 *
 * Purpose: UI demos and development without a running backend.
 * - All data lives in memory and resets when the app restarts.
 * - NO AI model runs in mock mode. Face recognition / verification / risk
 *   results are SIMULATED and flagged with `is_mock: true` and
 *   model_version 'MOCK — no AI model'; the UI shows a banner.
 * Replace by switching Settings → Data source → Live server. No screen changes needed.
 */
import type { Api } from './contract';
import { ApiError } from './http';
import type * as T from './types';

const MOCK_MODEL = 'MOCK — no AI model';
const PW = 'Demo@1234';
const now = () => new Date().toISOString();
const delay = <X>(v: X, ms = 250) => new Promise<X>((r) => setTimeout(() => r(v), ms));
const fail = (msg: string, status = 400): never => {
  throw new ApiError(msg, status);
};

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

type MUser = T.User & { password: string };
type MRecord = { session_id: number; student_id: number; status: T.AttendanceStatus; method: string; confidence: number | null; marked_at: string };
type MSession = { id: number; course_id: number; topic: string | null; status: 'open' | 'closed'; started_at: string; ended_at: string | null; code: string | null; expires: string | null };

export class MockApi implements Api {
  readonly mode = 'mock' as const;
  private me_: MUser | null = null;
  private users: MUser[] = [];
  private courses: (Omit<T.Course, 'student_count' | 'attendance_pct' | 'sessions_held' | 'open_session_id' | 'teacher_name'> & { students: number[] })[] = [];
  private sessions: MSession[] = [];
  private records: MRecord[] = [];
  private faces = new Set<number>();
  private links: T.ParentLink[] = [];
  private leaves: T.Leave[] = [];
  private notes: (T.Notification & { user_id: number })[] = [];
  private logs: T.AuditLog[] = [];
  private ids = 1000;

  constructor() {
    const mk = (id: number, role: T.Role, name: string, email: string, extra: Partial<T.User> = {}): MUser => ({
      id, role, full_name: name, email, phone: null, status: 'active', created_at: now(), password: PW,
      student_profile: null, teacher_profile: null, ...extra,
    });
    this.users.push(mk(1, 'admin', 'Mock Admin', 'admin@aira.edu'));
    this.users.push(mk(2, 'teacher', 'Prof. Priya Sharma', 'priya.sharma@aira.edu', { teacher_profile: { employee_id: 'FAC1001', department: 'Computer Science' } }));
    const names = ['Aarav Patel', 'Diya Sharma', 'Vivaan Gupta', 'Ananya Iyer', 'Arjun Reddy', 'Kabir Singh', 'Meera Joshi', 'Rohan Das'];
    names.forEach((n, i) =>
      this.users.push(mk(10 + i, 'student', n, `${n.split(' ')[0].toLowerCase()}.cs22${String(i + 1).padStart(3, '0')}@aira.edu`, {
        student_profile: { roll_no: `CS22${String(i + 1).padStart(3, '0')}`, department: 'Computer Science', year: 3, section: 'A', face_consent: i < 5 },
      })),
    );
    for (let i = 0; i < 5; i++) this.faces.add(10 + i);
    this.users.push(mk(30, 'parent', 'Rajesh Patel', 'rajesh.patel@aira.edu'));
    this.users.push(mk(31, 'teacher', 'Prof. Anil Kumar', 'anil.kumar@aira.edu', { status: 'pending', teacher_profile: { employee_id: 'FAC1003', department: 'Electronics' } }));
    this.links.push({ id: 1, parent_id: 30, student_id: 10, relation: 'father', approved: true, student_name: 'Aarav Patel', student_roll_no: 'CS22001', parent_name: 'Rajesh Patel' });
    const studs = names.map((_, i) => 10 + i);
    this.courses.push({ id: 1, code: 'CS301', name: 'Machine Learning', department: 'Computer Science', semester: 5, teacher_id: 2, schedule: 'Mon, Wed 10:00', room: 'LH-201', students: studs });
    this.courses.push({ id: 2, code: 'CS302', name: 'Database Management Systems', department: 'Computer Science', semester: 5, teacher_id: 2, schedule: 'Tue, Thu 11:30', room: 'LH-105', students: studs });
    const eng = [0.96, 0.93, 0.88, 0.97, 0.6, 0.45, 0.9, 0.75];
    let sid = 1;
    for (let d = 40; d > 0; d -= 3) {
      for (const c of this.courses) {
        const t = new Date(Date.now() - d * 86400000).toISOString();
        this.sessions.push({ id: sid, course_id: c.id, topic: 'Lecture', status: 'closed', started_at: t, ended_at: t, code: null, expires: null });
        studs.forEach((s, i) =>
          this.records.push({ session_id: sid, student_id: s, status: rand() < eng[i] ? (rand() < 0.08 ? 'late' : 'present') : 'absent', method: rand() < 0.5 ? 'face_group' : 'manual', confidence: null, marked_at: t }),
        );
        sid++;
      }
    }
    this.notes.push({ id: 1, user_id: 1, type: 'system', title: 'New account awaiting approval', body: 'Prof. Anil Kumar registered as teacher.', data: null, is_read: false, created_at: now() });
    this.notes.push({ id: 2, user_id: 10, type: 'notice', title: '[CS301] Quiz on Friday', body: 'Unit 2 quiz in LH-201.', data: null, is_read: false, created_at: now() });
    this.notes.push({ id: 3, user_id: 30, type: 'absence', title: 'Aarav Patel was absent', body: 'Absent in Machine Learning.', data: null, is_read: false, created_at: now() });
  }

  // ----------------------------------------------------------------- helpers
  private user() {
    return this.me_ ?? fail('Not authenticated', 401);
  }
  private need(...roles: T.Role[]) {
    const u = this.user();
    if (!roles.includes(u.role)) fail('You do not have permission for this action', 403);
    return u;
  }
  private pub(u: MUser): T.User {
    const { password: _pw, ...rest } = u;
    return { ...rest };
  }
  private log(action: string) {
    this.logs.unshift({ id: this.ids++, actor_id: this.me_?.id ?? null, actor_name: this.me_?.full_name ?? null, action, entity: null, entity_id: null, details: null, ip: 'mock', created_at: now() });
  }
  private pct(a: number, t: number) {
    return t ? Math.round((1000 * a) / t) / 10 : null;
  }
  private attended = (s: T.AttendanceStatus) => s !== 'absent';
  private courseOut(c: (typeof this.courses)[number]): T.Course {
    const ss = this.sessions.filter((s) => s.course_id === c.id);
    const recs = this.records.filter((r) => ss.some((s) => s.id === r.session_id));
    return {
      id: c.id, code: c.code, name: c.name, department: c.department, semester: c.semester, teacher_id: c.teacher_id,
      teacher_name: this.users.find((u) => u.id === c.teacher_id)?.full_name ?? null, schedule: c.schedule, room: c.room,
      student_count: c.students.length, attendance_pct: this.pct(recs.filter((r) => this.attended(r.status)).length, recs.length),
      sessions_held: ss.filter((s) => s.status === 'closed').length, open_session_id: ss.find((s) => s.status === 'open')?.id ?? null,
    };
  }
  private sessionOut(s: MSession): T.SessionDetail {
    const c = this.courses.find((x) => x.id === s.course_id)!;
    const recs = this.records.filter((r) => r.session_id === s.id);
    const count = (st: T.AttendanceStatus) => recs.filter((r) => r.status === st).length;
    return {
      id: s.id, course_id: c.id, course_code: c.code, course_name: c.name, topic: s.topic, status: s.status,
      started_at: s.started_at, ended_at: s.ended_at, checkin_code: s.status === 'open' ? s.code : null, code_expires_at: s.expires,
      geofenced: false, present: count('present'), late: count('late'), absent: count('absent'), excused: count('excused'), total: c.students.length,
      records: c.students.map((sid) => {
        const u = this.users.find((x) => x.id === sid)!;
        const r = recs.find((x) => x.student_id === sid);
        return { student_id: sid, full_name: u.full_name, roll_no: u.student_profile?.roll_no ?? null, status: r?.status ?? null, method: r?.method ?? null, confidence: r?.confidence ?? null, marked_at: r?.marked_at ?? null, has_face: this.faces.has(sid) };
      }),
    };
  }
  private summary(studentId: number): T.StudentSummary {
    const courses = this.courses.filter((c) => c.students.includes(studentId)).map((c) => {
      const recs = this.records.filter((r) => r.student_id === studentId && this.sessions.find((s) => s.id === r.session_id)?.course_id === c.id);
      const n = (st: T.AttendanceStatus) => recs.filter((r) => r.status === st).length;
      const att = recs.filter((r) => this.attended(r.status)).length;
      const p = this.pct(att, recs.length);
      return { course_id: c.id, code: c.code, name: c.name, teacher_name: this.courseOut(c).teacher_name, total: recs.length, present: n('present'), late: n('late'), absent: n('absent'), excused: n('excused'), attendance_pct: p, eligible: p == null || p >= 75, can_miss: Math.max(0, Math.floor(att / 0.75 - recs.length)) };
    });
    const tot = courses.reduce((a, c) => a + c.total, 0);
    const att = courses.reduce((a, c) => a + c.present + c.late + c.excused, 0);
    const o = this.pct(att, tot);
    return { overall_pct: o, total_sessions: tot, attended: att, threshold: 75, eligible: o == null || o >= 75, courses };
  }
  private history(studentId: number, courseId?: number): T.HistoryItem[] {
    return this.records
      .filter((r) => r.student_id === studentId)
      .map((r) => ({ r, s: this.sessions.find((s) => s.id === r.session_id)! }))
      .filter(({ s }) => !courseId || s.course_id === courseId)
      .sort((a, b) => b.s.started_at.localeCompare(a.s.started_at))
      .map(({ r, s }) => {
        const c = this.courses.find((x) => x.id === s.course_id)!;
        return { session_id: s.id, course_id: c.id, course_code: c.code, course_name: c.name, date: s.started_at, topic: s.topic, status: r.status, method: r.method, confidence: r.confidence };
      });
  }
  private trend(studentId?: number): T.TrendPoint[] {
    const b = new Map<string, [number, number]>();
    for (const r of this.records) {
      if (studentId && r.student_id !== studentId) continue;
      const s = this.sessions.find((x) => x.id === r.session_id)!;
      const d = new Date(s.started_at);
      d.setDate(d.getDate() - ((d.getDay() + 6) % 7));
      const k = d.toISOString().slice(0, 10);
      const v = b.get(k) ?? [0, 0];
      v[1]++;
      if (this.attended(r.status)) v[0]++;
      b.set(k, v);
    }
    return [...b.entries()].sort().slice(-8).map(([week, [a, t]]) => ({ week, attendance_pct: this.pct(a, t), sessions: t }));
  }
  private risk(studentId: number): T.RiskPrediction {
    const u = this.users.find((x) => x.id === studentId)!;
    const s = this.summary(studentId);
    const p = s.overall_pct ?? 0;
    // SIMULATED heuristic — NOT a model. Live mode uses the trained scikit-learn model.
    const score = s.total_sessions < 3 ? null : Math.max(0.01, Math.min(0.99, (85 - p) / 25));
    const level: T.RiskLevel = score == null ? 'insufficient_data' : score >= 0.65 ? 'high' : score >= 0.35 ? 'medium' : 'low';
    return {
      student_id: u.id, full_name: u.full_name, roll_no: u.student_profile?.roll_no ?? null, risk_score: score == null ? null : Math.round(score * 100) / 100,
      risk_level: level, factors: level === 'low' || score == null ? [] : [{ feature: 'overall_pct', label: 'Overall attendance', value: p, impact: score, message: `Overall attendance is ${p.toFixed(0)}%` }],
      features: { overall_pct: p, sessions_so_far: s.total_sessions }, model_version: MOCK_MODEL, training_data: 'none (mock heuristic)', is_mock: true,
    };
  }
  private notify(user_id: number, type: string, title: string, body: string) {
    this.notes.unshift({ id: this.ids++, user_id, type, title, body, data: null, is_read: false, created_at: now() });
  }

  // ----------------------------------------------------------------- Api
  health = () => delay<T.Health>({ status: 'ok', version: 'mock', face_model: false, risk_model: false });

  async login(email: string, password: string, role?: T.Role) {
    const u = this.users.find((x) => x.email === email.trim().toLowerCase());
    if (!u || u.password !== password) fail('Invalid email or password', 401);
    if (role && role !== u!.role) fail(`This account is registered as ${u!.role}. Please select the correct role.`, 403);
    if (u!.status === 'pending') fail('Your account is awaiting administrator approval.', 403);
    if (u!.status === 'disabled') fail('Your account has been disabled. Contact the administrator.', 403);
    this.me_ = u!;
    return delay({ access_token: 'mock', refresh_token: 'mock', user: this.pub(u!) });
  }
  async register(i: T.RegisterInput) {
    if (this.users.some((u) => u.email === i.email.toLowerCase())) fail('An account with this email already exists', 409);
    const u: MUser = {
      id: this.ids++, email: i.email.toLowerCase(), full_name: i.full_name, phone: i.phone ?? null, role: i.role, status: i.role === 'student' ? 'active' : 'pending',
      created_at: now(), password: i.password,
      student_profile: i.role === 'student' ? { roll_no: (i.roll_no ?? '').toUpperCase(), department: i.department ?? '', year: i.year ?? 1, section: i.section ?? null, face_consent: false } : null,
      teacher_profile: i.role === 'teacher' ? { employee_id: i.employee_id ?? '', department: i.department ?? '' } : null,
    };
    this.users.push(u);
    return delay(this.pub(u));
  }
  forgotPassword = (_email: string) => delay({ message: 'If the email is registered, a 6-digit reset code has been sent.', dev_otp: '123456' });
  async resetPassword(email: string, otp: string, pw: string) {
    const u = this.users.find((x) => x.email === email.toLowerCase());
    if (!u || otp !== '123456') fail('Invalid or expired reset code');
    u!.password = pw;
    return delay({ message: 'Password updated. You can now log in.' });
  }
  me = async () => delay(this.pub(this.user()));
  async updateMe(d: { full_name?: string; phone?: string | null }) {
    const u = this.user();
    if (d.full_name) u.full_name = d.full_name;
    if (d.phone !== undefined) u.phone = d.phone;
    return delay(this.pub(u));
  }
  async changePassword(cur: string, pw: string) {
    const u = this.user();
    if (u.password !== cur) fail('Current password is incorrect');
    u.password = pw;
    return delay({ message: 'Password changed' });
  }
  async logout() {
    this.me_ = null;
  }

  async listUsers(q?: { role?: T.Role; status?: T.UserStatus; q?: string }) {
    this.need('admin');
    const s = q?.q?.toLowerCase();
    return delay(this.users.filter((u) => (!q?.role || u.role === q.role) && (!q?.status || u.status === q.status) &&
      (!s || u.full_name.toLowerCase().includes(s) || u.email.includes(s) || (u.student_profile?.roll_no ?? '').toLowerCase().includes(s))).map((u) => this.pub(u)));
  }
  async getUser(id: number) {
    this.need('admin');
    return delay(this.pub(this.users.find((u) => u.id === id) ?? fail('User not found', 404)));
  }
  async createUser(i: T.AdminCreateInput) {
    this.need('admin');
    const u = await this.register({ ...i, role: i.role === 'admin' ? 'student' : i.role } as T.RegisterInput);
    const m = this.users.find((x) => x.id === u.id)!;
    m.role = i.role;
    m.status = 'active';
    this.log('admin.create_user');
    return this.pub(m);
  }
  async updateUser(id: number, d: { status?: T.UserStatus; full_name?: string; phone?: string | null }) {
    const me = this.need('admin');
    const u = this.users.find((x) => x.id === id) ?? fail('User not found', 404);
    if (u.id === me.id && d.status && d.status !== 'active') fail('You cannot disable your own account');
    Object.assign(u, Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined)));
    this.log('admin.update_user');
    return delay(this.pub(u));
  }
  parentLinks = async (approved?: boolean) => (this.need('admin'), delay(this.links.filter((l) => approved == null || l.approved === approved)));
  async approveParentLink(id: number) {
    this.need('admin');
    const l = this.links.find((x) => x.id === id) ?? fail('Link not found', 404);
    l.approved = true;
    return delay(l);
  }
  auditLogs = async (action?: string) => (this.need('admin'), delay(this.logs.filter((l) => !action || l.action.includes(action))));
  async overview(): Promise<T.Overview> {
    this.need('admin');
    const count = (r: T.Role) => this.users.filter((u) => u.role === r && u.status === 'active').length;
    const att = this.records.filter((r) => this.attended(r.status)).length;
    const methods: Record<string, number> = {};
    this.records.forEach((r) => (methods[r.method] = (methods[r.method] ?? 0) + 1));
    return delay({
      users: { admin: count('admin'), teacher: count('teacher'), student: count('student'), parent: count('parent') },
      pending_approvals: this.users.filter((u) => u.status === 'pending').length, courses: this.courses.length,
      sessions_total: this.sessions.length, sessions_last_24h: this.sessions.filter((s) => Date.now() - Date.parse(s.started_at) < 86400000).length,
      attendance_pct_last_24h: null, attendance_pct_overall: this.pct(att, this.records.length), marking_methods: methods, weekly_trend: this.trend(),
    });
  }

  async listCourses() {
    const u = this.user();
    if (u.role === 'parent') fail("Parents view courses through their child's dashboard", 403);
    return delay(this.courses.filter((c) => u.role === 'admin' || (u.role === 'teacher' && c.teacher_id === u.id) || (u.role === 'student' && c.students.includes(u.id))).map((c) => this.courseOut(c)));
  }
  private course(id: number) {
    return this.courses.find((c) => c.id === id) ?? fail('Course not found', 404);
  }
  getCourse = async (id: number) => delay(this.courseOut(this.course(id)));
  async createCourse(d: T.CourseInput) {
    this.need('admin');
    if (this.courses.some((c) => c.code === d.code.toUpperCase())) fail('A course with this code already exists', 409);
    const c = { id: this.ids++, code: d.code.toUpperCase(), name: d.name, department: d.department, semester: d.semester ?? 1, teacher_id: d.teacher_id ?? null, schedule: d.schedule ?? null, room: d.room ?? null, students: [] as number[] };
    this.courses.push(c);
    this.log('course.create');
    return delay(this.courseOut(c));
  }
  async updateCourse(id: number, d: Partial<T.CourseInput>) {
    this.need('admin');
    const c = this.course(id);
    Object.assign(c, Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined)));
    return delay(this.courseOut(c));
  }
  async deleteCourse(id: number) {
    this.need('admin');
    this.courses = this.courses.filter((c) => c.id !== id);
  }
  async enroll(courseId: number, rolls: string[]) {
    this.need('admin');
    const c = this.course(courseId);
    let added = 0;
    const not_found: string[] = [];
    for (const r of rolls) {
      const u = this.users.find((x) => x.student_profile?.roll_no === r.trim().toUpperCase());
      if (!u) not_found.push(r);
      else if (!c.students.includes(u.id)) (c.students.push(u.id), added++);
    }
    return delay({ added, not_found });
  }
  async unenroll(courseId: number, studentId: number) {
    this.need('admin');
    const c = this.course(courseId);
    c.students = c.students.filter((s) => s !== studentId);
  }
  async courseStudents(courseId: number) {
    this.need('teacher', 'admin');
    const c = this.course(courseId);
    return delay(c.students.map((sid) => {
      const u = this.users.find((x) => x.id === sid)!;
      const cs = this.summary(sid).courses.find((x) => x.course_id === c.id)!;
      const att = cs.present + cs.late + cs.excused;
      return { student_id: sid, full_name: u.full_name, roll_no: u.student_profile?.roll_no ?? null, attended: att, total: cs.total, attendance_pct: cs.attendance_pct, below_threshold: cs.attendance_pct != null && cs.attendance_pct < 75, has_face: this.faces.has(sid) };
    }));
  }
  async courseAnalytics(courseId: number) {
    const students = await this.courseStudents(courseId);
    return delay({ course: this.courseOut(this.course(courseId)), weekly_trend: this.trend(), defaulters: students.filter((s) => s.below_threshold), threshold: 75 });
  }

  async startSession(d: { course_id: number; topic?: string }) {
    this.need('teacher');
    if (this.sessions.some((s) => s.course_id === d.course_id && s.status === 'open')) fail('A session is already open for this course', 409);
    const s: MSession = { id: this.ids++, course_id: d.course_id, topic: d.topic ?? null, status: 'open', started_at: now(), ended_at: null, code: String(100000 + Math.floor(rand() * 899999)), expires: new Date(Date.now() + 600000).toISOString() };
    this.sessions.push(s);
    return delay(this.sessionOut(s));
  }
  async listSessions(q?: { course_id?: number; status?: 'open' | 'closed' }) {
    this.need('teacher', 'admin');
    return delay(this.sessions.filter((s) => (!q?.course_id || s.course_id === q.course_id) && (!q?.status || s.status === q.status)).sort((a, b) => b.started_at.localeCompare(a.started_at)).slice(0, 50).map((s) => this.sessionOut(s)));
  }
  private sess(id: number) {
    return this.sessions.find((s) => s.id === id) ?? fail('Session not found', 404);
  }
  getSession = async (id: number) => delay(this.sessionOut(this.sess(id)));
  async regenerateCode(id: number) {
    const s = this.sess(id);
    s.code = String(100000 + Math.floor(rand() * 899999));
    s.expires = new Date(Date.now() + 600000).toISOString();
    return delay(this.sessionOut(s));
  }
  private upsert(sessionId: number, studentId: number, status: T.AttendanceStatus, method: string, confidence: number | null) {
    const r = this.records.find((x) => x.session_id === sessionId && x.student_id === studentId);
    if (r) Object.assign(r, { status, method, confidence, marked_at: now() });
    else this.records.push({ session_id: sessionId, student_id: studentId, status, method, confidence, marked_at: now() });
  }
  async mark(id: number, marks: { student_id: number; status: T.AttendanceStatus }[]) {
    marks.forEach((m) => this.upsert(id, m.student_id, m.status, 'manual', null));
    return delay(this.sessionOut(this.sess(id)));
  }
  async recognize(id: number, _img: string): Promise<T.RecognitionResult> {
    const s = this.sess(id);
    const c = this.course(s.course_id);
    // SIMULATED: picks enrolled students who have a face on file. No image analysis happens.
    const withFace = c.students.filter((x) => this.faces.has(x));
    const matches = withFace.filter(() => rand() < 0.8).map((sid) => {
      const u = this.users.find((x) => x.id === sid)!;
      return { student_id: sid, full_name: u.full_name, roll_no: u.student_profile?.roll_no ?? null, confidence: 0, box: [0, 0, 0, 0] as [number, number, number, number] };
    });
    return delay({ faces_detected: matches.length, matches, unknown_faces: [], threshold: 0, model_version: MOCK_MODEL, enrolled_with_face: withFace.length, enrolled_total: c.students.length, is_mock: true }, 800);
  }
  async confirmRecognition(id: number, matches: { student_id: number; confidence: number }[]) {
    matches.forEach((m) => this.upsert(id, m.student_id, 'present', 'face_group', m.confidence));
    return delay(this.sessionOut(this.sess(id)));
  }
  async closeSession(id: number) {
    const s = this.sess(id);
    const c = this.course(s.course_id);
    for (const sid of c.students) {
      if (!this.records.some((r) => r.session_id === id && r.student_id === sid)) {
        this.upsert(id, sid, 'absent', 'auto_absent', null);
        this.notify(sid, 'absence', `Marked absent in ${c.code}`, `You were marked absent in ${c.name}.`);
      }
    }
    Object.assign(s, { status: 'closed', ended_at: now(), code: null });
    return delay(this.sessionOut(s));
  }

  async checkIn(d: { code: string; image_base64: string }) {
    const u = this.need('student');
    const s = this.sessions.find((x) => x.code === d.code && x.status === 'open') ?? fail('Invalid code or the session has ended', 404);
    const c = this.course(s.course_id);
    if (!c.students.includes(u.id)) fail('You are not enrolled in this course', 403);
    if (!this.faces.has(u.id)) fail('Enrol your face first (Profile → Face enrolment)', 412);
    this.upsert(s.id, u.id, 'present', 'face_self', null);
    return delay({ message: `Checked in to ${c.code} as present (MOCK — face not verified)`, status: 'present' as const, course_code: c.code, course_name: c.name, similarity: 0, threshold: 0, model_version: MOCK_MODEL }, 800);
  }
  mySummary = async () => delay(this.summary(this.need('student').id));
  myHistory = async (courseId?: number) => delay(this.history(this.need('student').id, courseId));
  myTrend = async () => delay(this.trend(this.need('student').id));
  myRisk = async () => delay(this.risk(this.need('student').id));
  async studentDetail(id: number) {
    const u = this.users.find((x) => x.id === id) ?? fail('Student not found', 404);
    return delay({ student: { id, full_name: u.full_name, roll_no: u.student_profile?.roll_no ?? null, department: u.student_profile?.department ?? null }, ...this.summary(id), trend: this.trend(id), recent: this.history(id).slice(0, 15) });
  }
  studentRisk = async (id: number) => delay(this.risk(id));
  async faceStatus() {
    const u = this.need('student');
    return delay({ enrolled: this.faces.has(u.id), samples: this.faces.has(u.id) ? 3 : 0, max_samples: 5, consent: this.faces.has(u.id), engine: { available: false, model_version: MOCK_MODEL, error: 'Mock mode: no face model' } });
  }
  async enrollFace(imgs: string[]) {
    const u = this.need('student');
    this.faces.add(u.id);
    return delay({ enrolled: true, samples: imgs.length, model_version: MOCK_MODEL }, 800);
  }
  async deleteFace() {
    const u = this.need('student');
    this.faces.delete(u.id);
    return delay({ deleted: 1 });
  }

  async children() {
    const u = this.need('parent');
    return delay(this.links.filter((l) => l.parent_id === u.id).map((l) => {
      const s = this.summary(l.student_id);
      const r = this.risk(l.student_id);
      return { student_id: l.student_id, full_name: l.student_name ?? '', relation: l.relation, approved: l.approved, roll_no: l.student_roll_no, department: 'Computer Science', overall_pct: s.overall_pct, eligible: s.eligible, total_sessions: s.total_sessions, risk_level: r.risk_level, risk_score: r.risk_score };
    }));
  }
  async atRisk(courseId?: number) {
    const u = this.need('teacher', 'admin');
    const ids = new Set(this.courses.filter((c) => (u.role === 'admin' || c.teacher_id === u.id) && (!courseId || c.id === courseId)).flatMap((c) => c.students));
    const order = { high: 0, medium: 1, low: 2, insufficient_data: 3 };
    return delay([...ids].map((id) => this.risk(id)).sort((a, b) => order[a.risk_level] - order[b.risk_level] || (b.risk_score ?? 0) - (a.risk_score ?? 0)));
  }

  async createLeave(d: { course_id?: number | null; from_date: string; to_date: string; reason: string }) {
    const u = this.need('student');
    if (d.to_date < d.from_date) fail('End date must be on or after start date', 422);
    const l: T.Leave = { id: this.ids++, student_id: u.id, student_name: u.full_name, roll_no: u.student_profile?.roll_no ?? null, course_id: d.course_id ?? null, course_code: d.course_id ? this.course(d.course_id).code : null, from_date: d.from_date, to_date: d.to_date, reason: d.reason, status: 'pending', review_note: null, created_at: now(), reviewed_at: null };
    this.leaves.unshift(l);
    return delay(l);
  }
  async listLeave(status?: 'pending' | 'approved' | 'rejected') {
    const u = this.user();
    return delay(this.leaves.filter((l) => (u.role !== 'student' || l.student_id === u.id) && (!status || l.status === status)));
  }
  async reviewLeave(id: number, status: 'approved' | 'rejected', note?: string) {
    this.need('teacher', 'admin');
    const l = this.leaves.find((x) => x.id === id) ?? fail('Leave request not found', 404);
    if (l.status !== 'pending') fail('This request has already been reviewed', 409);
    Object.assign(l, { status, review_note: note ?? null, reviewed_at: now() });
    this.notify(l.student_id, 'leave', `Leave request ${status}`, `Your leave was ${status}.`);
    return delay(l);
  }

  notifications = async () => delay(this.notes.filter((n) => n.user_id === this.user().id));
  unreadCount = async () => this.notes.filter((n) => n.user_id === this.me_?.id && !n.is_read).length;
  async markRead(id: number) {
    const n = this.notes.find((x) => x.id === id && x.user_id === this.user().id);
    if (n) n.is_read = true;
  }
  async markAllRead() {
    this.notes.filter((n) => n.user_id === this.user().id).forEach((n) => (n.is_read = true));
  }
  async sendNotice(d: { course_id: number; title: string; body: string }) {
    this.need('teacher', 'admin');
    const c = this.course(d.course_id);
    c.students.forEach((s) => this.notify(s, 'notice', `[${c.code}] ${d.title}`, d.body));
    return delay({ recipients: c.students.length });
  }

  mlStatus = async (): Promise<T.MlStatus> =>
    delay({ face: { available: false, model_version: MOCK_MODEL, detector: 'none', recognizer: 'none', error: 'Mock mode — no model loaded' }, risk: { available: false, version: MOCK_MODEL, training_data: 'none' }, is_mock: true });
  retrainRisk = async () => fail('Retraining is not available in mock mode', 400);
}
