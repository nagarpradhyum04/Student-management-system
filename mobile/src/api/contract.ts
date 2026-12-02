import type * as T from './types';

/**
 * The single interface every screen talks to. Two implementations exist:
 *   - LiveApi  (src/api/live.ts) → FastAPI backend over HTTP
 *   - MockApi  (src/api/mock.ts) → in-memory demo data, no backend, no AI
 * Swapping backends never requires touching screens.
 */
export interface Api {
  readonly mode: 'live' | 'mock';
  health(): Promise<T.Health>;

  // auth
  login(email: string, password: string, role?: T.Role): Promise<T.Tokens>;
  register(input: T.RegisterInput): Promise<T.User>;
  forgotPassword(email: string): Promise<{ message: string; dev_otp?: string }>;
  resetPassword(email: string, otp: string, new_password: string): Promise<{ message: string }>;
  me(): Promise<T.User>;
  updateMe(data: { full_name?: string; phone?: string | null }): Promise<T.User>;
  changePassword(current_password: string, new_password: string): Promise<{ message: string }>;
  logout(): Promise<void>;

  // admin
  listUsers(q?: { role?: T.Role; status?: T.UserStatus; q?: string }): Promise<T.User[]>;
  getUser(id: number): Promise<T.User>;
  createUser(input: T.AdminCreateInput): Promise<T.User>;
  updateUser(id: number, data: { status?: T.UserStatus; full_name?: string; phone?: string | null }): Promise<T.User>;
  parentLinks(approved?: boolean): Promise<T.ParentLink[]>;
  approveParentLink(id: number): Promise<T.ParentLink>;
  auditLogs(action?: string): Promise<T.AuditLog[]>;
  overview(): Promise<T.Overview>;

  // courses
  listCourses(): Promise<T.Course[]>;
  getCourse(id: number): Promise<T.Course>;
  createCourse(data: T.CourseInput): Promise<T.Course>;
  updateCourse(id: number, data: Partial<T.CourseInput>): Promise<T.Course>;
  deleteCourse(id: number): Promise<void>;
  enroll(courseId: number, roll_nos: string[]): Promise<{ added: number; not_found: string[] }>;
  unenroll(courseId: number, studentId: number): Promise<void>;
  courseStudents(courseId: number): Promise<T.CourseStudent[]>;
  courseAnalytics(courseId: number): Promise<T.CourseAnalytics>;

  // sessions
  startSession(data: { course_id: number; topic?: string; latitude?: number; longitude?: number; radius_m?: number }): Promise<T.SessionDetail>;
  listSessions(q?: { course_id?: number; status?: 'open' | 'closed' }): Promise<T.ClassSession[]>;
  getSession(id: number): Promise<T.SessionDetail>;
  regenerateCode(id: number): Promise<T.ClassSession>;
  mark(id: number, marks: { student_id: number; status: T.AttendanceStatus; note?: string }[]): Promise<T.SessionDetail>;
  recognize(id: number, image_base64: string): Promise<T.RecognitionResult>;
  confirmRecognition(id: number, matches: { student_id: number; confidence: number }[]): Promise<T.SessionDetail>;
  closeSession(id: number): Promise<T.SessionDetail>;

  // student
  checkIn(data: { code: string; image_base64: string; latitude?: number; longitude?: number }): Promise<T.CheckInResult>;
  mySummary(): Promise<T.StudentSummary>;
  myHistory(courseId?: number): Promise<T.HistoryItem[]>;
  myTrend(): Promise<T.TrendPoint[]>;
  myRisk(): Promise<T.RiskPrediction>;
  studentDetail(id: number): Promise<T.StudentDetail>;
  studentRisk(id: number): Promise<T.RiskPrediction>;
  faceStatus(): Promise<T.FaceStatus>;
  enrollFace(images_base64: string[]): Promise<{ enrolled: boolean; samples: number; model_version: string }>;
  deleteFace(): Promise<{ deleted: number }>;

  // parent / teacher
  children(): Promise<T.Child[]>;
  atRisk(courseId?: number): Promise<T.RiskPrediction[]>;

  // leave
  createLeave(data: { course_id?: number | null; from_date: string; to_date: string; reason: string }): Promise<T.Leave>;
  listLeave(status?: 'pending' | 'approved' | 'rejected'): Promise<T.Leave[]>;
  reviewLeave(id: number, status: 'approved' | 'rejected', note?: string): Promise<T.Leave>;

  // notifications
  notifications(): Promise<T.Notification[]>;
  unreadCount(): Promise<number>;
  markRead(id: number): Promise<void>;
  markAllRead(): Promise<void>;
  sendNotice(data: { course_id: number; title: string; body: string; include_parents: boolean }): Promise<{ recipients: number }>;

  // ML
  mlStatus(): Promise<T.MlStatus>;
  retrainRisk(): Promise<NonNullable<T.MlStatus['risk']>>;
}
