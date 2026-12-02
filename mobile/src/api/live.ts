import { ML_REQUEST_TIMEOUT_MS } from '../config';
import type { Api } from './contract';
import { HttpClient } from './http';
import type * as T from './types';

export class LiveApi implements Api {
  readonly mode = 'live' as const;
  constructor(public http: HttpClient) {}

  private get = <R>(p: string, query?: Record<string, unknown>) => this.http.request<R>(p, { query });
  private post = <R>(p: string, body?: unknown, timeout?: number) =>
    this.http.request<R>(p, { method: 'POST', body: body ?? {}, timeout });
  private patch = <R>(p: string, body: unknown) => this.http.request<R>(p, { method: 'PATCH', body });
  private del = <R>(p: string) => this.http.request<R>(p, { method: 'DELETE' });

  health = () => this.http.request<T.Health>('/api/health', { auth: false, timeout: 8000 });

  async login(email: string, password: string, role?: T.Role) {
    const t = await this.http.request<T.Tokens>('/api/auth/login', {
      method: 'POST', body: { email, password, role }, auth: false,
    });
    await this.http.setTokens(t.access_token, t.refresh_token);
    return t;
  }
  register = (input: T.RegisterInput) =>
    this.http.request<T.User>('/api/auth/register', { method: 'POST', body: input, auth: false });
  forgotPassword = (email: string) =>
    this.http.request<{ message: string; dev_otp?: string }>('/api/auth/forgot-password', { method: 'POST', body: { email }, auth: false });
  resetPassword = (email: string, otp: string, new_password: string) =>
    this.http.request<{ message: string }>('/api/auth/reset-password', { method: 'POST', body: { email, otp, new_password }, auth: false });
  me = () => this.get<T.User>('/api/auth/me');
  updateMe = (data: { full_name?: string; phone?: string | null }) => this.patch<T.User>('/api/auth/me', data);
  changePassword = (current_password: string, new_password: string) =>
    this.post<{ message: string }>('/api/auth/change-password', { current_password, new_password });
  async logout() {
    const rt = this.http.refreshToken;
    if (rt) {
      try {
        await this.http.request('/api/auth/logout', { method: 'POST', body: { refresh_token: rt }, auth: false, timeout: 5000 });
      } catch {
        /* best effort */
      }
    }
    await this.http.setTokens(null, null);
  }

  listUsers = (q?: { role?: T.Role; status?: T.UserStatus; q?: string }) => this.get<T.User[]>('/api/admin/users', q);
  getUser = (id: number) => this.get<T.User>(`/api/admin/users/${id}`);
  createUser = (input: T.AdminCreateInput) => this.post<T.User>('/api/admin/users', input);
  updateUser = (id: number, data: { status?: T.UserStatus; full_name?: string; phone?: string | null }) =>
    this.patch<T.User>(`/api/admin/users/${id}`, data);
  parentLinks = (approved?: boolean) => this.get<T.ParentLink[]>('/api/admin/parent-links', { approved });
  approveParentLink = (id: number) => this.post<T.ParentLink>(`/api/admin/parent-links/${id}/approve`);
  auditLogs = (action?: string) => this.get<T.AuditLog[]>('/api/admin/audit-logs', { action });
  overview = () => this.get<T.Overview>('/api/admin/overview');

  listCourses = () => this.get<T.Course[]>('/api/courses');
  getCourse = (id: number) => this.get<T.Course>(`/api/courses/${id}`);
  createCourse = (data: T.CourseInput) => this.post<T.Course>('/api/courses', data);
  updateCourse = (id: number, data: Partial<T.CourseInput>) => this.patch<T.Course>(`/api/courses/${id}`, data);
  deleteCourse = (id: number) => this.del<void>(`/api/courses/${id}`);
  enroll = (courseId: number, roll_nos: string[]) =>
    this.post<{ added: number; not_found: string[] }>(`/api/courses/${courseId}/enroll`, { roll_nos });
  unenroll = (courseId: number, studentId: number) => this.del<void>(`/api/courses/${courseId}/students/${studentId}`);
  courseStudents = (courseId: number) => this.get<T.CourseStudent[]>(`/api/courses/${courseId}/students`);
  courseAnalytics = (courseId: number) => this.get<T.CourseAnalytics>(`/api/courses/${courseId}/analytics`);

  startSession = (data: { course_id: number; topic?: string; latitude?: number; longitude?: number; radius_m?: number }) =>
    this.post<T.SessionDetail>('/api/sessions/start', data);
  listSessions = (q?: { course_id?: number; status?: 'open' | 'closed' }) => this.get<T.ClassSession[]>('/api/sessions', q);
  getSession = (id: number) => this.get<T.SessionDetail>(`/api/sessions/${id}`);
  regenerateCode = (id: number) => this.post<T.ClassSession>(`/api/sessions/${id}/regenerate-code`);
  mark = (id: number, marks: { student_id: number; status: T.AttendanceStatus; note?: string }[]) =>
    this.post<T.SessionDetail>(`/api/sessions/${id}/mark`, { marks });
  recognize = (id: number, image_base64: string) =>
    this.post<T.RecognitionResult>(`/api/sessions/${id}/recognize`, { image_base64 }, ML_REQUEST_TIMEOUT_MS);
  confirmRecognition = (id: number, matches: { student_id: number; confidence: number }[]) =>
    this.post<T.SessionDetail>(`/api/sessions/${id}/confirm-recognition`, { matches });
  closeSession = (id: number) => this.post<T.SessionDetail>(`/api/sessions/${id}/close`);

  checkIn = (data: { code: string; image_base64: string; latitude?: number; longitude?: number }) =>
    this.post<T.CheckInResult>('/api/attendance/check-in', data, ML_REQUEST_TIMEOUT_MS);
  mySummary = () => this.get<T.StudentSummary>('/api/me/attendance/summary');
  myHistory = (courseId?: number) => this.get<T.HistoryItem[]>('/api/me/attendance/history', { course_id: courseId });
  myTrend = () => this.get<T.TrendPoint[]>('/api/me/attendance/trend');
  myRisk = () => this.get<T.RiskPrediction>('/api/me/risk');
  studentDetail = (id: number) => this.get<T.StudentDetail>(`/api/students/${id}/summary`);
  studentRisk = (id: number) => this.get<T.RiskPrediction>(`/api/students/${id}/risk`);
  faceStatus = () => this.get<T.FaceStatus>('/api/face/status');
  enrollFace = (images_base64: string[]) =>
    this.post<{ enrolled: boolean; samples: number; model_version: string }>('/api/face/enroll', { images_base64, consent: true }, ML_REQUEST_TIMEOUT_MS);
  deleteFace = () => this.del<{ deleted: number }>('/api/face');

  children = () => this.get<T.Child[]>('/api/parent/children');
  atRisk = (courseId?: number) => this.get<T.RiskPrediction[]>('/api/teacher/at-risk', { course_id: courseId });

  createLeave = (data: { course_id?: number | null; from_date: string; to_date: string; reason: string }) =>
    this.post<T.Leave>('/api/leave', data);
  listLeave = (status?: 'pending' | 'approved' | 'rejected') => this.get<T.Leave[]>('/api/leave', { status });
  reviewLeave = (id: number, status: 'approved' | 'rejected', note?: string) =>
    this.post<T.Leave>(`/api/leave/${id}/review`, { status, note });

  notifications = () => this.get<T.Notification[]>('/api/notifications');
  unreadCount = async () => (await this.get<{ count: number }>('/api/notifications/unread-count')).count;
  markRead = async (id: number) => void (await this.post(`/api/notifications/${id}/read`));
  markAllRead = async () => void (await this.post('/api/notifications/read-all'));
  sendNotice = (data: { course_id: number; title: string; body: string; include_parents: boolean }) =>
    this.post<{ recipients: number }>('/api/notices', data);

  mlStatus = () => this.get<T.MlStatus>('/api/ml/status');
  retrainRisk = () => this.post<NonNullable<T.MlStatus['risk']>>('/api/ml/risk/retrain', {}, ML_REQUEST_TIMEOUT_MS);
}
