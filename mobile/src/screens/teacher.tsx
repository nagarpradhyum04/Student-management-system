import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import React, { useCallback, useEffect, useState } from 'react';
import { Image, Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import type { AttendanceStatus, Course, RecognitionResult, SessionDetail } from '../api/types';
import { BarChart, LineChart, ProgressRing } from '../components/charts';
import { RiskCard } from '../components/RiskCard';
import {
  Avatar, Badge, Button, Card, Chip, confirm, EmptyState, ErrorState, fmtDate, Header, IconButton, InfoNote, Input,
  ListRow, Loading, Screen, SectionTitle, Segmented, StatCard,
} from '../components/ui';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/Toast';
import { useAsync } from '../hooks/useAsync';
import { colors, font, methodLabel, pctColor, radius, shadow, spacing, statusColor } from '../theme';
import { getLocation, pickImage, PickedImage } from '../utils/media';

// ---------------------------------------------------------------- Home
export function TeacherHomeScreen() {
  const nav = useNavigation<any>();
  const { api, user, unread } = useApp();
  const { data, loading, error, reload, refresh, refreshing } = useAsync(async () => {
    const [courses, open, risk, leaves] = await Promise.all([
      api.listCourses(), api.listSessions({ status: 'open' }), api.atRisk(), api.listLeave('pending'),
    ]);
    return { courses, open, risk, leaves };
  }, [api]);
  const high = data?.risk.filter((r) => r.risk_level === 'high') ?? [];
  const avg = data?.courses.length
    ? Math.round(data.courses.filter((c) => c.attendance_pct != null).reduce((a, c) => a + (c.attendance_pct ?? 0), 0) / Math.max(1, data.courses.filter((c) => c.attendance_pct != null).length))
    : null;
  return (
    <Screen onRefresh={refresh} refreshing={refreshing} testID="teacher-home">
      <View style={styles.topRow}>
        <View style={{ flex: 1 }}>
          <Text style={font.small}>Welcome back,</Text>
          <Text style={font.h1} numberOfLines={1}>{user?.full_name}</Text>
        </View>
        <IconButton icon="notifications-outline" badge={unread} label="Notifications" onPress={() => nav.navigate('Notifications')} testID="bell" />
      </View>
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : data && (
        <>
          {data.open.map((s) => (
            <Card key={s.id} onPress={() => nav.navigate('SessionLive', { sessionId: s.id })} style={styles.live} testID={`open-session-${s.id}`}>
              <View style={styles.liveDot} />
              <View style={{ flex: 1 }}>
                <Text style={[font.h3, { color: colors.white }]}>{s.course_code} session is live</Text>
                <Text style={{ color: '#DCE6FF', fontSize: 12 }}>Code {s.checkin_code} · {s.present + s.late}/{s.total} marked</Text>
              </View>
              <Ionicons name="chevron-forward" size={20} color={colors.white} />
            </Card>
          ))}
          <View style={styles.statGrid}>
            <StatCard label="My courses" value={data.courses.length} icon="book-outline" testID="stat-courses" />
            <StatCard label="Avg attendance" value={avg == null ? '—' : `${avg}%`} icon="pie-chart-outline" tint={pctColor(avg)} />
          </View>
          <View style={styles.statGrid}>
            <StatCard label="High-risk students" value={high.length} icon="warning-outline" tint={colors.danger} sub="AI prediction" />
            <StatCard label="Pending leave" value={data.leaves.length} icon="calendar-outline" tint={colors.warning} />
          </View>

          <SectionTitle title="Today's classes" action="All courses" onAction={() => nav.navigate('Courses')} />
          {data.courses.length === 0 ? (
            <EmptyState icon="book-outline" title="No courses assigned" message="The administrator assigns courses to teachers." />
          ) : data.courses.map((c) => (
            <Card key={c.id} style={{ marginBottom: spacing.md }} onPress={() => nav.navigate('CourseDetail', { courseId: c.id })} testID={`tcourse-${c.code}`}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <View style={styles.courseIcon}><Text style={styles.courseIconText}>{c.code.slice(0, 2)}</Text></View>
                <View style={{ flex: 1 }}>
                  <Text style={font.h3} numberOfLines={1}>{c.name}</Text>
                  <Text style={font.small}>{c.code} · {c.schedule ?? 'No schedule'} · {c.room ?? ''}</Text>
                </View>
                {c.open_session_id ? <Badge status="open" /> : (
                  <Button title="Start" small icon="play" onPress={() => nav.navigate('StartSession', { courseId: c.id })} testID={`start-${c.code}`} />
                )}
              </View>
            </Card>
          ))}

          {high.length > 0 && (
            <>
              <SectionTitle title="Needs attention" action="View all" onAction={() => nav.navigate('AtRisk')} />
              <Card style={{ paddingVertical: spacing.xs }}>
                {high.slice(0, 4).map((r) => (
                  <ListRow key={r.student_id} title={r.full_name} subtitle={`${r.roll_no} · ${r.factors[0]?.message ?? ''}`}
                    left={<Avatar name={r.full_name} size={36} color={colors.danger} />} right={<Badge status="high" label={`${Math.round((r.risk_score ?? 0) * 100)}%`} />}
                    onPress={() => nav.navigate('StudentDetail', { studentId: r.student_id })} />
                ))}
              </Card>
            </>
          )}
          {data.leaves.length > 0 && (
            <Card style={{ marginTop: spacing.lg }} onPress={() => nav.navigate('LeaveApprovals')} testID="leave-cta">
              <ListRow title={`${data.leaves.length} leave request(s) awaiting review`} left={<Ionicons name="calendar" size={22} color={colors.warning} />} onPress={() => nav.navigate('LeaveApprovals')} />
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}

// ---------------------------------------------------------------- Courses list
export function TeacherCoursesScreen() {
  const nav = useNavigation<any>();
  const { api } = useApp();
  const { data, loading, error, reload, refresh, refreshing } = useAsync(() => api.listCourses(), [api]);
  return (
    <Screen onRefresh={refresh} refreshing={refreshing} testID="teacher-courses">
      <Header title="My courses" subtitle="Sessions, students and analytics" />
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : !data?.length ? (
        <EmptyState icon="book-outline" title="No courses assigned" />
      ) : data.map((c) => <CourseCard key={c.id} c={c} onPress={() => nav.navigate('CourseDetail', { courseId: c.id })} />)}
    </Screen>
  );
}

export function CourseCard({ c, onPress }: { c: Course; onPress: () => void }) {
  return (
    <Card style={{ marginBottom: spacing.md }} onPress={onPress} testID={`course-card-${c.code}`}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
        <ProgressRing pct={c.attendance_pct} size={60} stroke={6} />
        <View style={{ flex: 1 }}>
          <Text style={font.h3} numberOfLines={1}>{c.name}</Text>
          <Text style={font.small}>{c.code} · Sem {c.semester} · {c.room ?? '—'}</Text>
          <Text style={[font.small, { marginTop: 4 }]}>{c.student_count} students · {c.sessions_held} sessions{c.teacher_name ? ` · ${c.teacher_name}` : ''}</Text>
        </View>
        {c.open_session_id ? <Badge status="open" /> : <Ionicons name="chevron-forward" size={18} color={colors.textFaint} />}
      </View>
    </Card>
  );
}

// ---------------------------------------------------------------- Course detail
export function CourseDetailScreen() {
  const nav = useNavigation<any>();
  const { params } = useRoute<any>();
  const { api, user } = useApp();
  const [tab, setTab] = useState<'students' | 'analytics' | 'sessions'>('students');
  const { data, loading, error, reload, refresh, refreshing } = useAsync(async () => {
    const [an, students, sessions] = await Promise.all([
      api.courseAnalytics(params.courseId), api.courseStudents(params.courseId), api.listSessions({ course_id: params.courseId }),
    ]);
    return { an, students, sessions };
  }, [api, params.courseId]);
  const c = data?.an.course;
  return (
    <Screen onRefresh={refresh} refreshing={refreshing} testID="course-detail">
      <Header title={c?.code ?? 'Course'} subtitle={c?.name} back />
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : data && c && (
        <>
          <View style={styles.statGrid}>
            <StatCard label="Attendance" value={c.attendance_pct == null ? '—' : `${c.attendance_pct}%`} icon="pie-chart-outline" tint={pctColor(c.attendance_pct)} />
            <StatCard label="Students" value={c.student_count} icon="people-outline" />
            <StatCard label="Defaulters" value={data.an.defaulters.length} icon="alert-circle-outline" tint={colors.danger} />
          </View>
          {user?.role === 'teacher' && (
            <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.md }}>
              {c.open_session_id ? (
                <Button title="Open live session" icon="radio" variant="success" style={{ flex: 1 }} onPress={() => nav.navigate('SessionLive', { sessionId: c.open_session_id })} testID="open-live" />
              ) : (
                <Button title="Start session" icon="play" style={{ flex: 1 }} onPress={() => nav.navigate('StartSession', { courseId: c.id })} testID="start-session" />
              )}
              <Button title="Notice" icon="megaphone-outline" variant="secondary" onPress={() => nav.navigate('SendNotice', { courseId: c.id, code: c.code })} testID="send-notice" />
            </View>
          )}
          <View style={{ marginTop: spacing.lg }}>
            <Segmented value={tab} onChange={setTab} testID="course-tab"
              options={[{ value: 'students', label: 'Students' }, { value: 'analytics', label: 'Analytics' }, { value: 'sessions', label: 'Sessions' }]} />
          </View>
          {tab === 'students' && (data.students.length === 0 ? <EmptyState icon="people-outline" title="No students enrolled" /> : (
            <Card style={{ paddingVertical: spacing.xs }}>
              {data.students.map((s) => (
                <ListRow key={s.student_id} title={s.full_name} subtitle={`${s.roll_no} · ${s.attended}/${s.total} attended${s.has_face ? ' · face ✓' : ' · no face'}`}
                  left={<Avatar name={s.full_name} size={36} />}
                  right={<Text style={[font.h3, { color: pctColor(s.attendance_pct, data.an.threshold) }]}>{s.attendance_pct == null ? '—' : `${s.attendance_pct}%`}</Text>}
                  onPress={() => nav.navigate('StudentDetail', { studentId: s.student_id })} testID={`stu-${s.roll_no}`} />
              ))}
            </Card>
          ))}
          {tab === 'analytics' && (
            <>
              <Card>
                <Text style={[font.h3, { marginBottom: spacing.sm }]}>Weekly attendance</Text>
                {data.an.weekly_trend.length ? (
                  <LineChart threshold={data.an.threshold} points={data.an.weekly_trend.map((t) => ({ label: t.week.slice(5), value: t.attendance_pct }))} />
                ) : <Text style={font.small}>No sessions in the last 8 weeks.</Text>}
              </Card>
              <Card style={{ marginTop: spacing.md }}>
                <Text style={[font.h3, { marginBottom: spacing.sm }]}>Attendance distribution</Text>
                <BarChart max={Math.max(1, data.students.length)} data={[
                  { label: '<50', value: data.students.filter((s) => (s.attendance_pct ?? 100) < 50).length, color: colors.danger },
                  { label: '50-65', value: data.students.filter((s) => s.attendance_pct != null && s.attendance_pct >= 50 && s.attendance_pct < 65).length, color: colors.warning },
                  { label: '65-75', value: data.students.filter((s) => s.attendance_pct != null && s.attendance_pct >= 65 && s.attendance_pct < 75).length, color: '#FDB022' },
                  { label: '75-90', value: data.students.filter((s) => s.attendance_pct != null && s.attendance_pct >= 75 && s.attendance_pct < 90).length, color: colors.info },
                  { label: '90+', value: data.students.filter((s) => (s.attendance_pct ?? 0) >= 90).length, color: colors.success },
                ]} />
                <Text style={font.small}>Number of students per attendance band</Text>
              </Card>
              <SectionTitle title={`Defaulters (< ${data.an.threshold}%)`} />
              {data.an.defaulters.length === 0 ? <InfoNote tone="success" text="No students below the threshold." /> : (
                <Card style={{ paddingVertical: spacing.xs }}>
                  {data.an.defaulters.map((s) => (
                    <ListRow key={s.student_id} title={s.full_name} subtitle={s.roll_no ?? ''} right={<Badge status="absent" label={`${s.attendance_pct}%`} />}
                      onPress={() => nav.navigate('StudentDetail', { studentId: s.student_id })} />
                  ))}
                </Card>
              )}
            </>
          )}
          {tab === 'sessions' && (data.sessions.length === 0 ? <EmptyState icon="time-outline" title="No sessions yet" /> : (
            <Card style={{ paddingVertical: spacing.xs }}>
              {data.sessions.map((s) => (
                <ListRow key={s.id} title={fmtDate(s.started_at, true)} subtitle={`${s.topic ?? 'Lecture'} · ${s.present + s.late}/${s.total} present · ${s.absent} absent`}
                  right={<Badge status={s.status} />} onPress={() => nav.navigate('SessionLive', { sessionId: s.id })} testID={`session-${s.id}`} />
              ))}
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}

// ---------------------------------------------------------------- Start session
export function StartSessionScreen() {
  const nav = useNavigation<any>();
  const { params } = useRoute<any>();
  const { api } = useApp();
  const toast = useToast();
  const courses = useAsync(() => api.listCourses(), [api]);
  const [courseId, setCourseId] = useState<number | null>(params?.courseId ?? null);
  const [topic, setTopic] = useState('');
  const [geo, setGeo] = useState(false);
  const [radius_, setRadius] = useState('100');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const start = async () => {
    setErr(null);
    if (!courseId) return setErr('Select a course.');
    const r = Number(radius_);
    if (geo && (!r || r < 20 || r > 2000)) return setErr('Radius must be between 20 and 2000 metres.');
    setBusy(true);
    try {
      let loc = {};
      if (geo) {
        const l = await getLocation();
        loc = { latitude: l.latitude, longitude: l.longitude, radius_m: r };
      }
      const s = await api.startSession({ course_id: courseId, topic: topic.trim() || undefined, ...loc });
      toast(`Session started · code ${s.checkin_code}`, 'success');
      nav.replace('SessionLive', { sessionId: s.id });
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen testID="start-session-screen">
      <Header title="Start a session" back />
      {err && <InfoNote tone="danger" text={err} />}
      <Card>
        <Text style={[font.label, { marginBottom: 8 }]}>Course</Text>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
          {(courses.data ?? []).map((c) => (
            <Chip key={c.id} label={`${c.code}${c.open_session_id ? ' (live)' : ''}`} active={courseId === c.id} onPress={() => setCourseId(c.id)} testID={`pick-${c.code}`} />
          ))}
        </View>
        <Input label="Topic (optional)" value={topic} onChangeText={setTopic} placeholder="e.g. Decision Trees" testID="session-topic" style={{ marginTop: spacing.sm }} />
        <View style={styles.toggleRow}>
          <View style={{ flex: 1 }}>
            <Text style={font.label}>Classroom geofence</Text>
            <Text style={font.small}>Students must be within the radius of your current location to self check-in.</Text>
          </View>
          <Switch value={geo} onValueChange={setGeo} trackColor={{ true: colors.primary, false: colors.border }} thumbColor={colors.white} testID="geo-toggle" />
        </View>
        {geo && <Input label="Radius (metres)" value={radius_} onChangeText={setRadius} keyboardType="number-pad" testID="geo-radius" />}
      </Card>
      <InfoNote text="A 6-digit check-in code valid for 10 minutes is generated. You can also take a class photo for AI recognition or mark students manually." />
      <Button title="Start session" icon="play" onPress={start} loading={busy} testID="session-start-submit" />
    </Screen>
  );
}

// ---------------------------------------------------------------- Live session / session detail
const STATUS_CYCLE: AttendanceStatus[] = ['present', 'late', 'absent', 'excused'];

export function SessionLiveScreen() {
  const nav = useNavigation<any>();
  const { params } = useRoute<any>();
  const { api } = useApp();
  const toast = useToast();
  const { data, setData, loading, error, reload, refresh, refreshing } = useAsync(() => api.getSession(params.sessionId), [api, params.sessionId]);
  const [busy, setBusy] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'unmarked' | 'present' | 'absent'>('all');
  const open = data?.status === 'open';

  // poll for student self check-ins while live
  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => void api.getSession(params.sessionId).then(setData).catch(() => {}), 8000);
    return () => clearInterval(t);
  }, [open, api, params.sessionId, setData]);

  const mark = async (studentId: number, status: AttendanceStatus) => {
    setBusy(`m${studentId}`);
    try {
      setData(await api.mark(params.sessionId, [{ student_id: studentId, status }]));
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy(null);
    }
  };
  const markAllUnmarkedPresent = async () => {
    const ids = data?.records.filter((r) => !r.status).map((r) => r.student_id) ?? [];
    if (!ids.length) return toast('Everyone is already marked', 'info');
    if (!(await confirm('Mark all present', `Mark ${ids.length} unmarked student(s) as present?`, 'Mark present'))) return;
    setBusy('all');
    try {
      setData(await api.mark(params.sessionId, ids.map((id) => ({ student_id: id, status: 'present' as const }))));
      toast(`${ids.length} marked present`, 'success');
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy(null);
    }
  };
  const newCode = async () => {
    setBusy('code');
    try {
      const s = await api.regenerateCode(params.sessionId);
      setData((d) => (d ? { ...d, checkin_code: s.checkin_code, code_expires_at: s.code_expires_at } : d));
      toast('New code generated', 'success');
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy(null);
    }
  };
  const close = async () => {
    const unmarked = data?.records.filter((r) => !r.status).length ?? 0;
    if (!(await confirm('End session', `${unmarked} unmarked student(s) will be marked absent (or excused if on approved leave), and absence alerts will be sent to students and parents.`, 'End session', true))) return;
    setBusy('close');
    try {
      setData(await api.closeSession(params.sessionId));
      toast('Session closed and notifications sent', 'success');
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const recs = (data?.records ?? []).filter((r) =>
    filter === 'all' ? true : filter === 'unmarked' ? !r.status : filter === 'present' ? r.status === 'present' || r.status === 'late' : r.status === 'absent');
  const expires = data?.code_expires_at ? new Date(data.code_expires_at.endsWith('Z') ? data.code_expires_at : data.code_expires_at + 'Z') : null;
  const expired = expires ? expires.getTime() < Date.now() : false;

  return (
    <Screen onRefresh={refresh} refreshing={refreshing} testID="session-live">
      <Header title={data ? `${data.course_code} session` : 'Session'} subtitle={data ? `${fmtDate(data.started_at, true)}${data.topic ? ` · ${data.topic}` : ''}` : undefined} back
        right={data && <Badge status={data.status} />} />
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : data && (
        <>
          {open && (
            <Card style={styles.codeCard}>
              <Text style={{ color: '#DCE6FF', fontWeight: '600' }}>Student check-in code</Text>
              <Text style={styles.code} testID="session-code">{data.checkin_code?.split('').join(' ')}</Text>
              <Text style={{ color: expired ? '#FFD6D3' : '#DCE6FF', fontSize: 12 }}>
                {expired ? 'Code expired — generate a new one' : `Valid until ${expires?.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' })}`}{data.geofenced ? ' · geofenced' : ''}
              </Text>
              <Button title="New code" icon="refresh" small variant="secondary" onPress={newCode} loading={busy === 'code'} style={{ marginTop: spacing.md, alignSelf: 'center' }} testID="new-code" />
            </Card>
          )}
          <View style={[styles.statGrid, { marginTop: open ? spacing.md : 0 }]}>
            <MiniStat label="Present" value={data.present} color={colors.success} />
            <MiniStat label="Late" value={data.late} color={colors.warning} />
            <MiniStat label="Absent" value={data.absent} color={colors.danger} />
            <MiniStat label="Unmarked" value={data.records.filter((r) => !r.status).length} color={colors.textMuted} />
          </View>
          {open && (
            <>
              <Button title="Scan class photo (AI)" icon="scan" onPress={() => nav.navigate('ClassScan', { sessionId: data.id, code: data.course_code })} style={{ marginTop: spacing.md }} testID="scan-class" />
              <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.md }}>
                <Button title="All present" icon="checkmark-done" variant="secondary" onPress={markAllUnmarkedPresent} loading={busy === 'all'} style={{ flex: 1 }} testID="all-present" />
                <Button title="End session" icon="stop-circle-outline" variant="danger" onPress={close} loading={busy === 'close'} style={{ flex: 1 }} testID="end-session" />
              </View>
            </>
          )}
          <SectionTitle title={`Students (${data.total})`} />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
            {(['all', 'unmarked', 'present', 'absent'] as const).map((f) => <Chip key={f} label={f[0].toUpperCase() + f.slice(1)} active={filter === f} onPress={() => setFilter(f)} testID={`filter-${f}`} />)}
          </View>
          {recs.length === 0 ? <EmptyState icon="people-outline" title="No students in this view" /> : recs.map((r) => (
            <Card key={r.student_id} style={styles.recCard} testID={`rec-${r.roll_no}`}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <Avatar name={r.full_name} size={36} />
                <View style={{ flex: 1 }}>
                  <Text style={font.label} numberOfLines={1}>{r.full_name}</Text>
                  <Text style={font.small} numberOfLines={1}>
                    {r.roll_no}{r.method ? ` · ${methodLabel[r.method] ?? r.method}` : ''}{r.confidence ? ` · ${(r.confidence * 100).toFixed(0)}% match` : ''}{!r.has_face ? ' · no face enrolled' : ''}
                  </Text>
                </View>
                {!open && <Badge status={r.status ?? 'unmarked'} />}
              </View>
              {open && (
                <View style={styles.markRow}>
                  {STATUS_CYCLE.map((st) => {
                    const active = r.status === st;
                    const c = statusColor[st];
                    return (
                      <Pressable key={st} onPress={() => mark(r.student_id, st)} disabled={busy === `m${r.student_id}`}
                        style={[styles.markBtn, active && { backgroundColor: c.fg, borderColor: c.fg }]} testID={`mark-${r.roll_no}-${st}`}>
                        <Text style={[styles.markText, { color: active ? colors.white : c.fg }]}>{c.label}</Text>
                      </Pressable>
                    );
                  })}
                </View>
              )}
            </Card>
          ))}
        </>
      )}
    </Screen>
  );
}

const MiniStat = ({ label, value, color }: { label: string; value: number; color: string }) => (
  <View style={styles.mini}>
    <Text style={[styles.miniValue, { color }]}>{value}</Text>
    <Text style={font.small}>{label}</Text>
  </View>
);

// ---------------------------------------------------------------- AI class photo scan
export function ClassScanScreen() {
  const nav = useNavigation<any>();
  const { params } = useRoute<any>();
  const { api } = useApp();
  const toast = useToast();
  const [photo, setPhoto] = useState<PickedImage | null>(null);
  const [result, setResult] = useState<RecognitionResult | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const pick = async (src: 'camera' | 'library') => {
    try {
      setErr(null);
      const p = await pickImage(src);
      if (!p) return;
      setPhoto(p);
      setResult(null);
      setBusy(true);
      const r = await api.recognize(params.sessionId, p.base64);
      setResult(r);
      setSelected(new Set(r.matches.map((m) => m.student_id)));
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const confirmMarks = async () => {
    if (!result) return;
    const matches = result.matches.filter((m) => selected.has(m.student_id)).map((m) => ({ student_id: m.student_id, confidence: m.confidence }));
    if (!matches.length) return toast('Select at least one student to mark present', 'info');
    setBusy(true);
    try {
      await api.confirmRecognition(params.sessionId, matches);
      toast(`${matches.length} student(s) marked present`, 'success');
      nav.goBack();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  const toggle = useCallback((id: number) => setSelected((s) => {
    const n = new Set(s);
    if (n.has(id)) n.delete(id); else n.add(id);
    return n;
  }), []);

  return (
    <Screen testID="class-scan">
      <Header title="AI class attendance" subtitle={params.code} back />
      <InfoNote icon="sparkles" text="Take a photo of the class. Faces are detected (YuNet) and matched to enrolled students (SFace embeddings). Review the matches, then confirm — nothing is marked until you confirm." />
      {err && <InfoNote tone="danger" text={err} />}
      {photo && <Image source={{ uri: photo.uri }} style={styles.classPhoto} resizeMode="cover" testID="scan-preview" />}
      <View style={{ flexDirection: 'row', gap: spacing.md, marginTop: spacing.md }}>
        <Button title={photo ? 'Retake' : 'Take photo'} icon="camera-outline" onPress={() => pick('camera')} style={{ flex: 1 }} disabled={busy} testID="scan-camera" />
        <Button title="Gallery" icon="images-outline" variant="ghost" onPress={() => pick('library')} style={{ flex: 1 }} disabled={busy} testID="scan-gallery" />
      </View>
      {busy && !result && <Loading label="Detecting and recognising faces…" />}
      {result && (
        <>
          {result.is_mock && <View style={{ marginTop: spacing.md }}><InfoNote tone="warning" text="MOCK MODE: no image analysis was performed — these matches are simulated for UI demonstration only." /></View>}
          <View style={[styles.statGrid, { marginTop: spacing.md }]}>
            <MiniStat label="Faces found" value={result.faces_detected} color={colors.primary} />
            <MiniStat label="Recognised" value={result.matches.length} color={colors.success} />
            <MiniStat label="Unknown" value={result.unknown_faces.length} color={colors.warning} />
          </View>
          {result.enrolled_with_face < result.enrolled_total && (
            <InfoNote tone="warning" text={`${result.enrolled_total - result.enrolled_with_face} of ${result.enrolled_total} enrolled students have not enrolled their face and cannot be recognised. Mark them manually.`} />
          )}
          <SectionTitle title="Review matches" />
          {result.matches.length === 0 ? (
            <EmptyState icon="scan-outline" title="No enrolled students recognised" message="Try a closer, well-lit photo, or mark attendance manually." />
          ) : (
            <Card style={{ paddingVertical: spacing.xs }}>
              {result.matches.map((m) => (
                <ListRow key={m.student_id} title={m.full_name} onPress={() => toggle(m.student_id)} testID={`match-${m.roll_no}`}
                  subtitle={`${m.roll_no}${result.is_mock ? ' · simulated' : ` · similarity ${(m.confidence * 100).toFixed(1)}%`}`}
                  left={<Ionicons name={selected.has(m.student_id) ? 'checkbox' : 'square-outline'} size={22} color={colors.primary} />}
                  right={!result.is_mock ? <Badge status={m.confidence > 0.6 ? 'present' : 'late'} label={m.confidence > 0.6 ? 'High' : 'Medium'} /> : undefined} />
              ))}
            </Card>
          )}
          <Text style={[font.small, { marginTop: spacing.sm }]}>Model {result.model_version} · threshold {result.threshold}</Text>
          {result.matches.length > 0 && (
            <Button title={`Confirm ${selected.size} present`} icon="checkmark-circle" variant="success" onPress={confirmMarks} loading={busy} style={{ marginTop: spacing.lg }} testID="scan-confirm" />
          )}
        </>
      )}
    </Screen>
  );
}

// ---------------------------------------------------------------- At-risk (ML)
export function AtRiskScreen() {
  const nav = useNavigation<any>();
  const { api } = useApp();
  const [level, setLevel] = useState<'all' | 'high' | 'medium'>('all');
  const { data, loading, error, reload, refresh, refreshing } = useAsync(() => api.atRisk(), [api]);
  const list = (data ?? []).filter((r) => (level === 'all' ? r.risk_level !== 'insufficient_data' : r.risk_level === level));
  const mock = data?.[0]?.is_mock;
  return (
    <Screen onRefresh={refresh} refreshing={refreshing} testID="at-risk">
      <Header title="At-risk students" subtitle="AI early-warning predictions" />
      <Segmented value={level} onChange={setLevel} testID="risk-filter"
        options={[{ value: 'all', label: 'All' }, { value: 'high', label: 'High' }, { value: 'medium', label: 'Medium' }]} />
      {loading ? <Loading label="Running risk model…" /> : error ? <ErrorState message={error} onRetry={reload} /> : !list.length ? (
        <EmptyState icon="happy-outline" title="No students in this category" />
      ) : (
        <>
          {list.map((r) => (
            <Card key={r.student_id} style={{ marginBottom: spacing.md }} onPress={() => nav.navigate('StudentDetail', { studentId: r.student_id })} testID={`risk-${r.roll_no}`}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
                <Avatar name={r.full_name} size={40} color={statusColor[r.risk_level].fg} />
                <View style={{ flex: 1 }}>
                  <Text style={font.h3}>{r.full_name}</Text>
                  <Text style={font.small}>{r.roll_no} · attendance {r.features.overall_pct?.toFixed?.(0) ?? '—'}%</Text>
                </View>
                <View style={{ alignItems: 'flex-end' }}>
                  <Text style={[font.h2, { color: statusColor[r.risk_level].fg }]}>{r.risk_score == null ? '—' : `${Math.round(r.risk_score * 100)}%`}</Text>
                  <Badge status={r.risk_level} />
                </View>
              </View>
              {r.factors.slice(0, 2).map((f) => (
                <Text key={f.feature} style={[font.small, { marginTop: 6 }]}>• {f.message}</Text>
              ))}
            </Card>
          ))}
          <Text style={font.small}>{mock ? 'Mock mode — simulated heuristic, no model.' : `Model ${data?.[0]?.model_version} · ${data?.[0]?.training_data}`}</Text>
        </>
      )}
    </Screen>
  );
}

// ---------------------------------------------------------------- Student detail (teacher / parent / admin)
export function StudentDetailScreen() {
  const { params } = useRoute<any>();
  const { api } = useApp();
  const { data, loading, error, reload, refresh, refreshing } = useAsync(async () => {
    const [d, risk] = await Promise.all([api.studentDetail(params.studentId), api.studentRisk(params.studentId)]);
    return { d, risk };
  }, [api, params.studentId]);
  return (
    <Screen onRefresh={refresh} refreshing={refreshing} testID="student-detail">
      <Header title={data?.d.student.full_name ?? 'Student'} subtitle={data ? `${data.d.student.roll_no} · ${data.d.student.department}` : undefined} back />
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : data && (
        <>
          <Card style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.lg }}>
            <ProgressRing pct={data.d.overall_pct} size={96} label="overall" />
            <View style={{ flex: 1 }}>
              <Text style={font.h3}>{data.d.attended}/{data.d.total_sessions} sessions</Text>
              <Text style={[font.small, { marginTop: 4 }]}>Threshold {data.d.threshold}%</Text>
              <View style={{ marginTop: 8 }}><Badge status={data.d.eligible ? 'present' : 'absent'} label={data.d.eligible ? 'Eligible' : 'Not eligible'} /></View>
            </View>
          </Card>
          <SectionTitle title="AI insight" />
          <RiskCard risk={data.risk} />
          <SectionTitle title="By course" />
          <Card>
            {data.d.courses.length ? <BarChart threshold={data.d.threshold} data={data.d.courses.map((c) => ({ label: c.code, value: c.attendance_pct }))} /> : <Text style={font.small}>Not enrolled in any course.</Text>}
          </Card>
          {data.d.trend.length > 1 && (
            <>
              <SectionTitle title="Weekly trend" />
              <Card><LineChart threshold={data.d.threshold} points={data.d.trend.map((t) => ({ label: t.week.slice(5), value: t.attendance_pct }))} /></Card>
            </>
          )}
          <SectionTitle title="Recent sessions" />
          {data.d.recent.length === 0 ? <EmptyState icon="time-outline" title="No sessions yet" /> : (
            <Card style={{ paddingVertical: spacing.xs }}>
              {data.d.recent.map((h) => (
                <ListRow key={h.session_id} title={`${h.course_code} · ${fmtDate(h.date)}`} subtitle={methodLabel[h.method] ?? h.method} right={<Badge status={h.status} />} />
              ))}
            </Card>
          )}
        </>
      )}
    </Screen>
  );
}

// ---------------------------------------------------------------- Leave approvals
export function LeaveApprovalsScreen() {
  const { api } = useApp();
  const toast = useToast();
  const [tab, setTab] = useState<'pending' | 'approved' | 'rejected'>('pending');
  const { data, loading, error, reload, refresh, refreshing } = useAsync(() => api.listLeave(tab), [api, tab]);
  const [notes, setNotes] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState<number | null>(null);
  const review = async (id: number, status: 'approved' | 'rejected') => {
    setBusy(id);
    try {
      await api.reviewLeave(id, status, notes[id]?.trim() || undefined);
      toast(`Leave ${status}`, 'success');
      void reload();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy(null);
    }
  };
  return (
    <Screen onRefresh={refresh} refreshing={refreshing} testID="leave-approvals">
      <Header title="Leave requests" back />
      <Segmented value={tab} onChange={setTab} testID="leave-tab"
        options={[{ value: 'pending', label: 'Pending' }, { value: 'approved', label: 'Approved' }, { value: 'rejected', label: 'Rejected' }]} />
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : !data?.length ? (
        <EmptyState icon="calendar-outline" title={`No ${tab} requests`} />
      ) : data.map((l) => (
        <Card key={l.id} style={{ marginBottom: spacing.md }} testID={`leave-card-${l.id}`}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <Avatar name={l.student_name} size={38} />
            <View style={{ flex: 1 }}>
              <Text style={font.h3}>{l.student_name}</Text>
              <Text style={font.small}>{l.roll_no} · {l.course_code ?? 'All courses'}</Text>
            </View>
            <Badge status={l.status} />
          </View>
          <Text style={[font.label, { marginTop: spacing.md }]}>{fmtDate(l.from_date)}{l.to_date !== l.from_date ? ` → ${fmtDate(l.to_date)}` : ''}</Text>
          <Text style={[font.body, { marginTop: 4 }]}>{l.reason}</Text>
          {l.status === 'pending' ? (
            <>
              <Input placeholder="Note to student (optional)" value={notes[l.id] ?? ''} onChangeText={(v) => setNotes((n) => ({ ...n, [l.id]: v }))} style={{ marginTop: spacing.md, marginBottom: spacing.sm }} />
              <View style={{ flexDirection: 'row', gap: spacing.md }}>
                <Button title="Reject" variant="danger" small style={{ flex: 1 }} onPress={() => review(l.id, 'rejected')} disabled={busy === l.id} testID={`reject-${l.id}`} />
                <Button title="Approve" variant="success" small style={{ flex: 1 }} onPress={() => review(l.id, 'approved')} loading={busy === l.id} testID={`approve-${l.id}`} />
              </View>
            </>
          ) : l.review_note ? <Text style={[font.small, { marginTop: 6, fontStyle: 'italic' }]}>Note: {l.review_note}</Text> : null}
        </Card>
      ))}
    </Screen>
  );
}

// ---------------------------------------------------------------- Send notice
export function SendNoticeScreen() {
  const nav = useNavigation<any>();
  const { params } = useRoute<any>();
  const { api } = useApp();
  const toast = useToast();
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [parents, setParents] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const send = async () => {
    setErr(null);
    if (title.trim().length < 3) return setErr('Title must be at least 3 characters.');
    if (body.trim().length < 3) return setErr('Message must be at least 3 characters.');
    setBusy(true);
    try {
      const r = await api.sendNotice({ course_id: params.courseId, title: title.trim(), body: body.trim(), include_parents: parents });
      toast(`Notice sent to ${r.recipients} student(s)`, 'success');
      nav.goBack();
    } catch (e: any) {
      setErr(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen testID="send-notice-screen">
      <Header title="Send notice" subtitle={params.code} back />
      {err && <InfoNote tone="danger" text={err} />}
      <Card>
        <Input label="Title" value={title} onChangeText={setTitle} placeholder="e.g. Quiz on Friday" testID="notice-title" />
        <Input label="Message" value={body} onChangeText={setBody} multiline placeholder="Details for students" testID="notice-body" />
        <View style={styles.toggleRow}>
          <Text style={[font.label, { flex: 1 }]}>Also notify linked parents</Text>
          <Switch value={parents} onValueChange={setParents} trackColor={{ true: colors.primary, false: colors.border }} thumbColor={colors.white} />
        </View>
      </Card>
      <Button title="Send" icon="send" onPress={send} loading={busy} style={{ marginTop: spacing.lg }} testID="notice-send" />
    </Screen>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.lg },
  live: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, backgroundColor: colors.success, borderColor: colors.success, marginBottom: spacing.md },
  liveDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: colors.white },
  statGrid: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.md, flexWrap: 'wrap' },
  courseIcon: { width: 44, height: 44, borderRadius: 12, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  courseIconText: { color: colors.primary, fontWeight: '800' },
  toggleRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingVertical: spacing.sm, marginBottom: spacing.sm },
  codeCard: { backgroundColor: colors.primary, borderColor: colors.primary, alignItems: 'center' },
  code: { color: colors.white, fontSize: 40, fontWeight: '900', letterSpacing: 4, marginVertical: 6 },
  mini: { flex: 1, minWidth: 70, backgroundColor: colors.surface, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, padding: spacing.md, alignItems: 'center' },
  miniValue: { fontSize: 22, fontWeight: '800' },
  recCard: { marginBottom: spacing.sm, padding: spacing.md },
  markRow: { flexDirection: 'row', gap: 6, marginTop: spacing.md },
  markBtn: { flex: 1, paddingVertical: 7, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.border, alignItems: 'center' },
  markText: { fontSize: 12, fontWeight: '700' },
  classPhoto: { width: '100%', height: 220, borderRadius: radius.lg, backgroundColor: colors.bg, ...shadow.card },
});
