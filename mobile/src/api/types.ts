// DTOs mirroring the FastAPI schemas (backend/app/schemas.py).
export type Role = 'admin' | 'teacher' | 'student' | 'parent';
export type UserStatus = 'pending' | 'active' | 'disabled';
export type AttendanceStatus = 'present' | 'late' | 'absent' | 'excused';
export type RiskLevel = 'low' | 'medium' | 'high' | 'insufficient_data';

export interface User {
  id: number;
  email: string;
  full_name: string;
  phone: string | null;
  role: Role;
  status: UserStatus;
  created_at: string;
  last_login_at?: string | null;
  student_profile?: { roll_no: string; department: string; year: number; section: string | null; face_consent: boolean } | null;
  teacher_profile?: { employee_id: string; department: string } | null;
}

export interface Tokens {
  access_token: string;
  refresh_token: string;
  user: User;
}

export interface RegisterInput {
  role: 'student' | 'teacher' | 'parent';
  full_name: string;
  email: string;
  password: string;
  phone?: string;
  roll_no?: string;
  department?: string;
  year?: number;
  section?: string;
  employee_id?: string;
  child_roll_no?: string;
  relation?: string;
}

export interface AdminCreateInput extends Omit<RegisterInput, 'role'> {
  role: Role;
}

export interface Course {
  id: number;
  code: string;
  name: string;
  department: string;
  semester: number;
  teacher_id: number | null;
  teacher_name: string | null;
  schedule: string | null;
  room: string | null;
  student_count: number;
  attendance_pct: number | null;
  sessions_held: number;
  open_session_id: number | null;
}

export interface CourseInput {
  code: string;
  name: string;
  department: string;
  semester?: number;
  teacher_id?: number | null;
  schedule?: string | null;
  room?: string | null;
}

export interface CourseStudent {
  student_id: number;
  full_name: string;
  roll_no: string | null;
  attended: number;
  total: number;
  attendance_pct: number | null;
  below_threshold: boolean;
  has_face: boolean;
}

export interface TrendPoint {
  week: string;
  attendance_pct: number | null;
  sessions: number;
}

export interface CourseAnalytics {
  course: Course;
  weekly_trend: TrendPoint[];
  defaulters: CourseStudent[];
  threshold: number;
}

export interface SessionRecord {
  student_id: number;
  full_name: string;
  roll_no: string | null;
  status: AttendanceStatus | null;
  method: string | null;
  confidence: number | null;
  marked_at: string | null;
  has_face: boolean;
}

export interface ClassSession {
  id: number;
  course_id: number;
  course_code: string;
  course_name: string;
  topic: string | null;
  status: 'open' | 'closed';
  started_at: string;
  ended_at: string | null;
  checkin_code: string | null;
  code_expires_at: string | null;
  geofenced: boolean;
  present: number;
  late: number;
  absent: number;
  excused: number;
  total: number;
}

export interface SessionDetail extends ClassSession {
  records: SessionRecord[];
}

export interface RecognitionMatch {
  student_id: number;
  full_name: string;
  roll_no: string | null;
  confidence: number;
  box: [number, number, number, number];
}

export interface RecognitionResult {
  faces_detected: number;
  matches: RecognitionMatch[];
  unknown_faces: { box: number[]; score: number }[];
  threshold: number;
  model_version: string;
  enrolled_with_face: number;
  enrolled_total: number;
  is_mock: boolean;
}

export interface CheckInResult {
  message: string;
  status: AttendanceStatus;
  course_code: string;
  course_name: string;
  similarity: number;
  threshold: number;
  model_version: string;
}

export interface CourseStat {
  course_id: number;
  code: string;
  name: string;
  teacher_name: string | null;
  total: number;
  present: number;
  late: number;
  absent: number;
  excused: number;
  attendance_pct: number | null;
  eligible: boolean;
  can_miss: number;
}

export interface StudentSummary {
  overall_pct: number | null;
  total_sessions: number;
  attended: number;
  threshold: number;
  eligible: boolean;
  courses: CourseStat[];
}

export interface HistoryItem {
  session_id: number;
  course_id: number;
  course_code: string;
  course_name: string;
  date: string;
  topic: string | null;
  status: AttendanceStatus;
  method: string;
  confidence: number | null;
}

export interface StudentDetail extends StudentSummary {
  student: { id: number; full_name: string; roll_no: string | null; department: string | null };
  trend: TrendPoint[];
  recent: HistoryItem[];
}

export interface RiskFactor {
  feature: string;
  label: string;
  value: number;
  impact: number;
  message: string;
}

export interface RiskPrediction {
  student_id: number;
  full_name: string;
  roll_no: string | null;
  risk_score: number | null;
  risk_level: RiskLevel;
  factors: RiskFactor[];
  features: Record<string, number>;
  model_version: string;
  training_data: string;
  is_mock: boolean;
}

export interface Child {
  student_id: number;
  full_name: string;
  relation: string;
  approved: boolean;
  roll_no: string | null;
  department: string | null;
  overall_pct?: number | null;
  eligible?: boolean;
  total_sessions?: number;
  risk_level?: RiskLevel;
  risk_score?: number | null;
}

export interface Leave {
  id: number;
  student_id: number;
  student_name: string;
  roll_no: string | null;
  course_id: number | null;
  course_code: string | null;
  from_date: string;
  to_date: string;
  reason: string;
  status: 'pending' | 'approved' | 'rejected';
  review_note: string | null;
  created_at: string;
  reviewed_at: string | null;
}

export interface Notification {
  id: number;
  type: string;
  title: string;
  body: string;
  data: Record<string, unknown> | null;
  is_read: boolean;
  created_at: string;
}

export interface AuditLog {
  id: number;
  actor_id: number | null;
  actor_name: string | null;
  action: string;
  entity: string | null;
  entity_id: number | null;
  details: Record<string, unknown> | null;
  ip: string | null;
  created_at: string;
}

export interface ParentLink {
  id: number;
  parent_id: number;
  student_id: number;
  relation: string;
  approved: boolean;
  student_name: string | null;
  student_roll_no: string | null;
  parent_name: string | null;
}

export interface Overview {
  users: Record<Role, number>;
  pending_approvals: number;
  courses: number;
  sessions_total: number;
  sessions_last_24h: number;
  attendance_pct_last_24h: number | null;
  attendance_pct_overall: number | null;
  marking_methods: Record<string, number>;
  weekly_trend: TrendPoint[];
}

export interface FaceStatus {
  enrolled: boolean;
  samples: number;
  max_samples: number;
  consent: boolean;
  engine: { available: boolean; model_version: string; error: string | null };
}

export interface MlStatus {
  face: { available: boolean; model_version: string; detector: string; recognizer: string; error: string | null };
  risk: {
    available: boolean;
    version?: string;
    algorithm?: string;
    training_data?: string;
    trained_at?: string;
    metrics?: Record<string, number>;
    feature_importance?: Record<string, number>;
    target?: string;
  };
  is_mock?: boolean;
}

export interface Health {
  status: string;
  version: string;
  face_model: boolean;
  risk_model: boolean;
}
