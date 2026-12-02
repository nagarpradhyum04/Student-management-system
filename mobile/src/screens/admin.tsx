import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRoute } from '@react-navigation/native';
import React, { useState } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import type { Role, User, UserStatus } from '../api/types';
import { BarChart, LineChart, ProgressRing } from '../components/charts';
import {
  Avatar, Badge, Button, Card, Chip, confirm, EmptyState, ErrorState, fmtDate, Header, IconButton, InfoNote, Input,
  ListRow, Loading, Screen, SectionTitle, Segmented, StatCard, timeAgo,
} from '../components/ui';
import { useApp } from '../context/AppContext';
import { useToast } from '../context/Toast';
import { useAsync } from '../hooks/useAsync';
import { colors, font, methodLabel, pctColor, spacing, statusColor } from '../theme';
import { validate } from '../utils/validation';
import { CourseCard } from './teacher';

const ROLE_COLOR: Record<Role, string> = { admin: colors.warning, teacher: colors.purple, student: colors.primary, parent: colors.success };

// ---------------------------------------------------------------- Parent home
export function ParentHomeScreen() {
  const nav = useNavigation<any>();
  const { api, user, unread } = useApp();
  const { data, loading, error, reload, refresh, refreshing } = useAsync(() => api.children(), [api]);
  return (
    <Screen onRefresh={refresh} refreshing={refreshing} testID="parent-home">
      <View style={styles.topRow}>
        <View style={{ flex: 1 }}>
          <Text style={font.small}>Hello,</Text>
          <Text style={font.h1} numberOfLines={1}>{user?.full_name}</Text>
        </View>
        <IconButton icon="notifications-outline" badge={unread} label="Notifications" onPress={() => nav.navigate('Notifications')} testID="bell" />
      </View>
      <SectionTitle title="My children" />
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : !data?.length ? (
        <EmptyState icon="people-outline" title="No linked students" message="Ask the administrator to link your child's account." />
      ) : data.map((c) => (
        <Card key={c.student_id} style={{ marginBottom: spacing.md }} onPress={c.approved ? () => nav.navigate('StudentDetail', { studentId: c.student_id }) : undefined} testID={`child-${c.roll_no}`}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md }}>
            <Avatar name={c.full_name} size={48} />
            <View style={{ flex: 1 }}>
              <Text style={font.h3}>{c.full_name}</Text>
              <Text style={font.small}>{c.roll_no} · {c.department} · {c.relation}</Text>
            </View>
            {c.approved ? <ProgressRing pct={c.overall_pct ?? null} size={58} stroke={6} /> : <Badge status="pending" label="Awaiting approval" />}
          </View>
          {c.approved && (
            <View style={styles.childFoot}>
              <Badge status={c.eligible ? 'present' : 'absent'} label={c.eligible ? 'Eligible' : 'Below 75%'} />
              {c.risk_level && <Badge status={c.risk_level} />}
              <Text style={[font.small, { marginLeft: 'auto' }]}>{c.total_sessions} sessions</Text>
            </View>
          )}
        </Card>
      ))}
      <InfoNote text="You receive an alert whenever your child is marked absent or their attendance falls below the eligibility threshold." />
    </Screen>
  );
}

// ---------------------------------------------------------------- Admin home
export function AdminHomeScreen() {
  const nav = useNavigation<any>();
  const { api, user, unread } = useApp();
  const { data, loading, error, reload, refresh, refreshing } = useAsync(async () => {
    const [ov, pending] = await Promise.all([api.overview(), api.listUsers({ status: 'pending' })]);
    return { ov, pending };
  }, [api]);
  const methods = data ? Object.entries(data.ov.marking_methods) : [];
  const totalMarks = methods.reduce((a, [, v]) => a + v, 0) || 1;
  return (
    <Screen onRefresh={refresh} refreshing={refreshing} testID="admin-home">
      <View style={styles.topRow}>
        <View style={{ flex: 1 }}>
          <Text style={font.small}>Administrator</Text>
          <Text style={font.h1} numberOfLines={1}>Institution overview</Text>
        </View>
        <IconButton icon="notifications-outline" badge={unread} label="Notifications" onPress={() => nav.navigate('Notifications')} testID="bell" />
      </View>
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : data && (
        <>
          <View style={styles.grid}>
            <StatCard label="Students" value={data.ov.users.student} icon="school-outline" />
            <StatCard label="Teachers" value={data.ov.users.teacher} icon="easel-outline" tint={colors.purple} />
          </View>
          <View style={styles.grid}>
            <StatCard label="Courses" value={data.ov.courses} icon="book-outline" tint={colors.info} sub={`${data.ov.sessions_total} sessions`} />
            <StatCard label="Overall attendance" value={data.ov.attendance_pct_overall == null ? '—' : `${data.ov.attendance_pct_overall}%`} icon="pie-chart-outline" tint={pctColor(data.ov.attendance_pct_overall)}
              sub={data.ov.attendance_pct_last_24h == null ? 'No sessions today' : `Today ${data.ov.attendance_pct_last_24h}%`} />
          </View>
          {data.pending.length > 0 && (
            <>
              <SectionTitle title={`Pending approvals (${data.pending.length})`} action="Review" onAction={() => nav.navigate('Users', { status: 'pending' })} />
              <Card style={{ paddingVertical: spacing.xs }}>
                {data.pending.slice(0, 4).map((u) => (
                  <ListRow key={u.id} title={u.full_name} subtitle={`${u.role} · ${u.email}`} left={<Avatar name={u.full_name} size={36} color={ROLE_COLOR[u.role]} />}
                    onPress={() => nav.navigate('UserDetail', { userId: u.id })} testID={`pending-${u.id}`} />
                ))}
              </Card>
            </>
          )}
          <SectionTitle title="Weekly attendance" />
          <Card>
            {data.ov.weekly_trend.length ? <LineChart threshold={75} points={data.ov.weekly_trend.map((t) => ({ label: t.week.slice(5), value: t.attendance_pct }))} />
              : <Text style={font.small}>No attendance recorded in the last 8 weeks.</Text>}
          </Card>
          <SectionTitle title="How attendance is captured" />
          <Card>
            {methods.length === 0 ? <Text style={font.small}>No records yet.</Text> : methods.map(([m, v]) => (
              <View key={m} style={{ marginBottom: spacing.md }}>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 4 }}>
                  <Text style={font.label}>{methodLabel[m] ?? m}</Text>
                  <Text style={font.small}>{v} · {Math.round((100 * v) / totalMarks)}%</Text>
                </View>
                <View style={{ height: 8, backgroundColor: colors.border, borderRadius: 8 }}>
                  <View style={{ width: `${(100 * v) / totalMarks}%`, height: 8, borderRadius: 8, backgroundColor: m.startsWith('face') ? colors.primary : m === 'auto_absent' ? colors.danger : colors.textFaint }} />
                </View>
              </View>
            ))}
          </Card>
          <SectionTitle title="Quick actions" />
          <View style={styles.grid}>
            <Button title="Add user" icon="person-add-outline" variant="secondary" style={{ flex: 1 }} onPress={() => nav.navigate('UserCreate')} testID="qa-add-user" />
            <Button title="Add course" icon="add-circle-outline" variant="secondary" style={{ flex: 1 }} onPress={() => nav.navigate('CourseEdit', {})} testID="qa-add-course" />
          </View>
          <Button title="AI model status" icon="hardware-chip-outline" variant="ghost" onPress={() => nav.navigate('MlStatus')} testID="qa-ml" />
        </>
      )}
    </Screen>
  );
}

// ---------------------------------------------------------------- Users
export function AdminUsersScreen() {
  const nav = useNavigation<any>();
  const route = useRoute<any>();
  const { api } = useApp();
  const [role, setRole] = useState<Role | 'all'>('all');
  const [status, setStatus] = useState<UserStatus | 'all'>(route.params?.status ?? 'all');
  React.useEffect(() => { if (route.params?.status) setStatus(route.params.status); }, [route.params?.status]);
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const { data, loading, error, reload, refresh, refreshing } = useAsync(
    () => api.listUsers({ role: role === 'all' ? undefined : role, status: status === 'all' ? undefined : status, q: query || undefined }),
    [api, role, status, query]);
  return (
    <Screen onRefresh={refresh} refreshing={refreshing} testID="admin-users">
      <Header title="Users" right={<IconButton icon="person-add-outline" label="Add user" onPress={() => nav.navigate('UserCreate')} testID="add-user" />} />
      <Input icon="search" placeholder="Search name, email or roll no." value={q} onChangeText={setQ} onSubmitEditing={() => setQuery(q.trim())} returnKeyType="search" testID="user-search"
        onBlur={() => setQuery(q.trim())} />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {(['all', 'student', 'teacher', 'parent', 'admin'] as const).map((r) => <Chip key={r} label={r === 'all' ? 'All roles' : r[0].toUpperCase() + r.slice(1)} active={role === r} onPress={() => setRole(r)} testID={`role-filter-${r}`} />)}
      </View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {(['all', 'pending', 'active', 'disabled'] as const).map((st) => <Chip key={st} label={st === 'all' ? 'Any status' : st[0].toUpperCase() + st.slice(1)} active={status === st} onPress={() => setStatus(st)} testID={`status-filter-${st}`} />)}
      </View>
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : !data?.length ? (
        <EmptyState icon="people-outline" title="No users found" message="Try different filters." />
      ) : (
        <Card style={{ paddingVertical: spacing.xs }}>
          {data.map((u) => (
            <ListRow key={u.id} title={u.full_name} subtitle={`${u.role}${u.student_profile ? ` · ${u.student_profile.roll_no}` : ''} · ${u.email}`}
              left={<Avatar name={u.full_name} size={36} color={ROLE_COLOR[u.role]} />} right={<Badge status={u.status} />}
              onPress={() => nav.navigate('UserDetail', { userId: u.id })} testID={`user-${u.email}`} />
          ))}
        </Card>
      )}
    </Screen>
  );
}

export function UserDetailScreen() {
  const { params } = useRoute<any>();
  const { api, user: me } = useApp();
  const toast = useToast();
  const { data, setData, loading, error, reload } = useAsync(async () => {
    const u = await api.getUser(params.userId);
    const links = u.role === 'parent' ? (await api.parentLinks()).filter((l) => l.parent_id === u.id) : [];
    return { u, links };
  }, [api, params.userId]);
  const [busy, setBusy] = useState(false);
  const setStatus = async (status: UserStatus, msg: string) => {
    if (!(await confirm('Confirm', msg, 'Confirm', status === 'disabled'))) return;
    setBusy(true);
    try {
      const u = await api.updateUser(params.userId, { status });
      setData((d) => (d ? { ...d, u } : d));
      toast(`User ${status === 'active' ? 'activated' : status}`, 'success');
      void reload();
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const u = data?.u;
  return (
    <Screen testID="user-detail">
      <Header title="User details" back />
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : u && (
        <>
          <Card style={{ alignItems: 'center' }}>
            <Avatar name={u.full_name} size={68} color={ROLE_COLOR[u.role]} />
            <Text style={[font.h2, { marginTop: spacing.md }]}>{u.full_name}</Text>
            <Text style={font.small}>{u.email}</Text>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: spacing.sm }}>
              <Badge status="active" label={u.role} />
              <Badge status={u.status} />
            </View>
          </Card>
          <Card style={{ marginTop: spacing.md, paddingVertical: spacing.xs }}>
            <ListRow title="Phone" right={<Text style={font.small}>{u.phone ?? '—'}</Text>} />
            {u.student_profile && <ListRow title="Roll no / Dept" right={<Text style={font.small}>{u.student_profile.roll_no} · {u.student_profile.department}</Text>} />}
            {u.student_profile && <ListRow title="Face enrolled" right={<Text style={font.small}>{u.student_profile.face_consent ? 'Yes' : 'No'}</Text>} />}
            {u.teacher_profile && <ListRow title="Employee ID / Dept" right={<Text style={font.small}>{u.teacher_profile.employee_id} · {u.teacher_profile.department}</Text>} />}
            <ListRow title="Created" right={<Text style={font.small}>{fmtDate(u.created_at)}</Text>} />
            <ListRow title="Last login" right={<Text style={font.small}>{u.last_login_at ? timeAgo(u.last_login_at) : 'Never'}</Text>} />
          </Card>
          {data.links.length > 0 && (
            <>
              <SectionTitle title="Linked students" />
              <Card style={{ paddingVertical: spacing.xs }}>
                {data.links.map((l) => (
                  <ListRow key={l.id} title={l.student_name ?? ''} subtitle={`${l.student_roll_no} · ${l.relation}`}
                    right={l.approved ? <Badge status="approved" /> : <Button title="Approve" small onPress={async () => {
                      try { await api.approveParentLink(l.id); toast('Link approved', 'success'); void reload(); } catch (e: any) { toast(e.message, 'error'); }
                    }} />} />
                ))}
              </Card>
            </>
          )}
          <View style={{ marginTop: spacing.lg, gap: spacing.md }}>
            {u.status === 'pending' && <Button title="Approve account" icon="checkmark-circle" variant="success" loading={busy} onPress={() => setStatus('active', `Approve ${u.full_name} as ${u.role}?`)} testID="approve-user" />}
            {u.status === 'active' && u.id !== me?.id && <Button title="Disable account" icon="ban" variant="danger" loading={busy} onPress={() => setStatus('disabled', `Disable ${u.full_name}? They will be signed out and unable to log in.`)} testID="disable-user" />}
            {u.status === 'disabled' && <Button title="Re-enable account" icon="refresh" variant="secondary" loading={busy} onPress={() => setStatus('active', `Re-enable ${u.full_name}?`)} testID="enable-user" />}
            {u.status === 'pending' && <Button title="Reject (disable)" variant="ghost" onPress={() => setStatus('disabled', `Reject ${u.full_name}'s registration?`)} />}
          </View>
        </>
      )}
    </Screen>
  );
}

export function UserCreateScreen() {
  const nav = useNavigation<any>();
  const { api } = useApp();
  const toast = useToast();
  const [role, setRole] = useState<Role>('student');
  const [f, setF] = useState({ full_name: '', email: '', phone: '', password: '', roll_no: '', department: '', year: '', employee_id: '', child_roll_no: '' });
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const save = async () => {
    const e: Record<string, string | null> = { full_name: validate.name(f.full_name), email: validate.email(f.email), phone: validate.phone(f.phone), password: validate.password(f.password) };
    if (role === 'student') { e.roll_no = validate.required(f.roll_no, 'Roll number'); e.department = validate.required(f.department, 'Department'); }
    if (role === 'teacher') { e.employee_id = validate.required(f.employee_id, 'Employee ID'); e.department = validate.required(f.department, 'Department'); }
    if (role === 'parent') e.child_roll_no = validate.required(f.child_roll_no, "Child's roll number");
    setErrors(e);
    setErr(null);
    if (Object.values(e).some(Boolean)) return;
    setBusy(true);
    try {
      const u = await api.createUser({
        role, full_name: f.full_name.trim(), email: f.email.trim(), password: f.password, phone: f.phone || undefined,
        ...(role === 'student' && { roll_no: f.roll_no, department: f.department, year: f.year ? Number(f.year) : undefined }),
        ...(role === 'teacher' && { employee_id: f.employee_id, department: f.department }),
        ...(role === 'parent' && { child_roll_no: f.child_roll_no }),
      });
      toast(`${u.full_name} created`, 'success');
      nav.goBack();
    } catch (ex: any) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <Screen testID="user-create">
      <Header title="Add user" subtitle="Created accounts are active immediately" back />
      <Segmented value={role} onChange={setRole} testID="new-role"
        options={[{ value: 'student', label: 'Student' }, { value: 'teacher', label: 'Teacher' }, { value: 'parent', label: 'Parent' }, { value: 'admin', label: 'Admin' }]} />
      {err && <InfoNote tone="danger" text={err} />}
      <Card>
        <Input label="Full name" value={f.full_name} onChangeText={set('full_name')} error={errors.full_name} testID="new-name" />
        <Input label="Email" value={f.email} onChangeText={set('email')} error={errors.email} autoCapitalize="none" keyboardType="email-address" testID="new-email" />
        <Input label="Phone (optional)" value={f.phone} onChangeText={set('phone')} error={errors.phone} keyboardType="phone-pad" />
        {role === 'student' && <>
          <Input label="Roll number" value={f.roll_no} onChangeText={set('roll_no')} error={errors.roll_no} autoCapitalize="characters" testID="new-roll" />
          <Input label="Department" value={f.department} onChangeText={set('department')} error={errors.department} testID="new-dept" />
          <Input label="Year" value={f.year} onChangeText={set('year')} keyboardType="number-pad" />
        </>}
        {role === 'teacher' && <>
          <Input label="Employee ID" value={f.employee_id} onChangeText={set('employee_id')} error={errors.employee_id} testID="new-emp" />
          <Input label="Department" value={f.department} onChangeText={set('department')} error={errors.department} testID="new-dept" />
        </>}
        {role === 'parent' && <Input label="Child's roll number" value={f.child_roll_no} onChangeText={set('child_roll_no')} error={errors.child_roll_no} autoCapitalize="characters" testID="new-child" />}
        <Input label="Initial password" value={f.password} onChangeText={set('password')} error={errors.password} secure testID="new-password" hint="Share securely; the user can change it after login" />
      </Card>
      <Button title="Create user" onPress={save} loading={busy} style={{ marginTop: spacing.lg }} testID="new-save" />
    </Screen>
  );
}

// ---------------------------------------------------------------- Courses
export function AdminCoursesScreen() {
  const nav = useNavigation<any>();
  const { api } = useApp();
  const { data, loading, error, reload, refresh, refreshing } = useAsync(() => api.listCourses(), [api]);
  return (
    <Screen onRefresh={refresh} refreshing={refreshing} testID="admin-courses">
      <Header title="Courses" right={<IconButton icon="add" label="Add course" onPress={() => nav.navigate('CourseEdit', {})} testID="add-course" />} />
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : !data?.length ? (
        <EmptyState icon="book-outline" title="No courses yet" action="Add course" onAction={() => nav.navigate('CourseEdit', {})} />
      ) : data.map((c) => <CourseCard key={c.id} c={c} onPress={() => nav.navigate('CourseEdit', { courseId: c.id })} />)}
    </Screen>
  );
}

export function CourseEditScreen() {
  const nav = useNavigation<any>();
  const { params } = useRoute<any>();
  const { api } = useApp();
  const toast = useToast();
  const editing = !!params?.courseId;
  const [f, setF] = useState({ code: '', name: '', department: '', semester: '1', schedule: '', room: '' });
  const [teacherId, setTeacherId] = useState<number | null>(null);
  const [rolls, setRolls] = useState('');
  const [errors, setErrors] = useState<Record<string, string | null>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));
  const formLoaded = React.useRef(false);
  const { data, loading, error, reload } = useAsync(async () => {
    const teachers = await api.listUsers({ role: 'teacher', status: 'active' });
    if (!editing) return { teachers, students: [] as Awaited<ReturnType<typeof api.courseStudents>> };
    const [c, students] = await Promise.all([api.getCourse(params.courseId), api.courseStudents(params.courseId)]);
    if (!formLoaded.current) {
      formLoaded.current = true;
      setF({ code: c.code, name: c.name, department: c.department, semester: String(c.semester), schedule: c.schedule ?? '', room: c.room ?? '' });
      setTeacherId(c.teacher_id);
    }
    return { teachers, students };
  }, [api, params?.courseId]);

  const save = async () => {
    const e = {
      code: /^[A-Za-z0-9\-_ ]{2,20}$/.test(f.code.trim()) ? null : '2–20 letters/numbers',
      name: validate.required(f.name, 'Name'), department: validate.required(f.department, 'Department'),
      semester: /^([1-9]|1[0-2])$/.test(f.semester) ? null : 'Semester 1–12',
    };
    setErrors(e);
    setErr(null);
    if (Object.values(e).some(Boolean)) return;
    setBusy(true);
    try {
      const body = { name: f.name.trim(), department: f.department.trim(), semester: Number(f.semester), schedule: f.schedule.trim() || null, room: f.room.trim() || null, teacher_id: teacherId };
      if (editing) await api.updateCourse(params.courseId, body);
      else await api.createCourse({ ...body, code: f.code.trim() });
      toast(editing ? 'Course updated' : 'Course created', 'success');
      if (!editing) nav.goBack();
      else void reload();
    } catch (ex: any) {
      setErr(ex.message);
    } finally {
      setBusy(false);
    }
  };
  const enroll = async () => {
    const list = rolls.split(/[\s,;]+/).map((r) => r.trim()).filter(Boolean);
    if (!list.length) return toast('Enter one or more roll numbers', 'info');
    try {
      const r = await api.enroll(params.courseId, list);
      toast(`${r.added} enrolled${r.not_found.length ? ` · not found: ${r.not_found.join(', ')}` : ''}`, r.not_found.length ? 'info' : 'success');
      setRolls('');
      void reload();
    } catch (ex: any) {
      toast(ex.message, 'error');
    }
  };
  const remove = async () => {
    if (!(await confirm('Delete course', `Delete ${f.code}? All sessions and attendance records for this course will be permanently removed.`, 'Delete', true))) return;
    try {
      await api.deleteCourse(params.courseId);
      toast('Course deleted', 'success');
      nav.goBack();
    } catch (ex: any) {
      toast(ex.message, 'error');
    }
  };
  const unenroll = async (sid: number, name: string) => {
    if (!(await confirm('Remove student', `Remove ${name} from ${f.code}?`, 'Remove', true))) return;
    try {
      await api.unenroll(params.courseId, sid);
      void reload();
    } catch (ex: any) {
      toast(ex.message, 'error');
    }
  };
  return (
    <Screen testID="course-edit">
      <Header title={editing ? `Edit ${f.code}` : 'New course'} back />
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : (
        <>
          {err && <InfoNote tone="danger" text={err} />}
          <Card>
            <Input label="Course code" value={f.code} onChangeText={set('code')} error={errors.code} autoCapitalize="characters" editable={!editing} testID="course-code" />
            <Input label="Course name" value={f.name} onChangeText={set('name')} error={errors.name} testID="course-name" />
            <Input label="Department" value={f.department} onChangeText={set('department')} error={errors.department} testID="course-dept" />
            <View style={{ flexDirection: 'row', gap: spacing.md }}>
              <Input style={{ flex: 1 }} label="Semester" value={f.semester} onChangeText={set('semester')} error={errors.semester} keyboardType="number-pad" testID="course-sem" />
              <Input style={{ flex: 1 }} label="Room" value={f.room} onChangeText={set('room')} testID="course-room" />
            </View>
            <Input label="Schedule" value={f.schedule} onChangeText={set('schedule')} placeholder="e.g. Mon, Wed 10:00" testID="course-schedule" />
            <Text style={[font.label, { marginBottom: 6 }]}>Teacher</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
              <Chip label="Unassigned" active={teacherId == null} onPress={() => setTeacherId(null)} />
              {(data?.teachers ?? []).map((t) => <Chip key={t.id} label={t.full_name} active={teacherId === t.id} onPress={() => setTeacherId(t.id)} testID={`teacher-${t.id}`} />)}
            </View>
          </Card>
          <Button title={editing ? 'Save changes' : 'Create course'} onPress={save} loading={busy} style={{ marginTop: spacing.lg }} testID="course-save" />
          {editing && (
            <>
              <SectionTitle title={`Enrolled students (${data?.students.length ?? 0})`} />
              <Card>
                <Input label="Enrol by roll numbers" value={rolls} onChangeText={setRolls} placeholder="CS22001, CS22002 …" autoCapitalize="characters" testID="enroll-rolls" />
                <Button title="Enrol" icon="person-add-outline" small variant="secondary" onPress={enroll} testID="enroll-submit" />
              </Card>
              {(data?.students.length ?? 0) > 0 && (
                <Card style={{ marginTop: spacing.md, paddingVertical: spacing.xs }}>
                  {data!.students.map((s) => (
                    <ListRow key={s.student_id} title={s.full_name} subtitle={`${s.roll_no} · ${s.attendance_pct ?? '—'}%`}
                      right={<Pressable onPress={() => unenroll(s.student_id, s.full_name)} hitSlop={8} accessibilityLabel={`Remove ${s.full_name}`}><Ionicons name="remove-circle-outline" size={22} color={colors.danger} /></Pressable>} />
                  ))}
                </Card>
              )}
              <Button title="Delete course" icon="trash-outline" variant="danger" onPress={remove} style={{ marginTop: spacing.xl }} testID="course-delete" />
            </>
          )}
        </>
      )}
    </Screen>
  );
}

// ---------------------------------------------------------------- Audit logs
export function AuditLogsScreen() {
  const { api } = useApp();
  const [q, setQ] = useState('');
  const [action, setAction] = useState('');
  const { data, loading, error, reload, refresh, refreshing } = useAsync(() => api.auditLogs(action || undefined), [api, action]);
  const icon = (a: string): keyof typeof Ionicons.glyphMap =>
    a.startsWith('auth') ? 'log-in-outline' : a.startsWith('attendance') ? 'checkmark-done-outline' : a.startsWith('session') ? 'radio-outline'
      : a.startsWith('face') || a.startsWith('ml') ? 'scan-outline' : a.startsWith('leave') ? 'calendar-outline' : 'construct-outline';
  return (
    <Screen onRefresh={refresh} refreshing={refreshing} testID="audit-logs">
      <Header title="Audit log" subtitle="Security & data-change events" />
      <Input icon="search" placeholder="Filter by action, e.g. login, checkin" value={q} onChangeText={setQ} onSubmitEditing={() => setAction(q.trim())} onBlur={() => setAction(q.trim())} autoCapitalize="none" testID="audit-search" />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {['', 'auth', 'attendance', 'face', 'session', 'admin'].map((a) => <Chip key={a} label={a || 'All'} active={action === a} onPress={() => { setAction(a); setQ(a); }} />)}
      </View>
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : !data?.length ? (
        <EmptyState icon="document-text-outline" title="No events" />
      ) : (
        <Card style={{ paddingVertical: spacing.xs }}>
          {data.map((l) => (
            <ListRow key={l.id} title={l.action} subtitle={`${l.actor_name ?? 'System'} · ${timeAgo(l.created_at)}${l.details ? ` · ${JSON.stringify(l.details).slice(0, 80)}` : ''}`}
              left={<View style={[styles.logIcon, l.action.includes('fail') && { backgroundColor: colors.dangerSoft }]}><Ionicons name={icon(l.action)} size={16} color={l.action.includes('fail') ? colors.danger : colors.primary} /></View>} />
          ))}
        </Card>
      )}
    </Screen>
  );
}

// ---------------------------------------------------------------- ML status
export function MlStatusScreen() {
  const { api, user } = useApp();
  const toast = useToast();
  const { data, loading, error, reload, setData } = useAsync(() => api.mlStatus(), [api]);
  const [busy, setBusy] = useState(false);
  const retrain = async () => {
    if (!(await confirm('Retrain risk model', 'Retrain the attendance-risk model now? This takes a few seconds.', 'Retrain'))) return;
    setBusy(true);
    try {
      const risk = await api.retrainRisk();
      setData((d) => (d ? { ...d, risk: { ...risk, available: true } } : d));
      toast(`Model ${risk.version} trained`, 'success');
    } catch (e: any) {
      toast(e.message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const imp = Object.entries(data?.risk.feature_importance ?? {}).sort((a, b) => b[1] - a[1]);
  return (
    <Screen testID="ml-status">
      <Header title="AI model status" back />
      {loading ? <Loading /> : error ? <ErrorState message={error} onRetry={reload} /> : data && (
        <>
          {data.is_mock && <InfoNote tone="warning" text="Mock mode — no AI models are loaded. Switch to a live server to use real models." />}
          <Card>
            <View style={styles.mlHead}>
              <Ionicons name="scan-circle" size={28} color={colors.primary} />
              <View style={{ flex: 1 }}>
                <Text style={font.h3}>Face recognition</Text>
                <Text style={font.small}>{data.face.model_version}</Text>
              </View>
              <Badge status={data.face.available ? 'active' : 'disabled'} label={data.face.available ? 'Loaded' : 'Unavailable'} />
            </View>
            <Text style={[font.small, { marginTop: spacing.md }]}>Detector: {data.face.detector}</Text>
            <Text style={font.small}>Recognizer: {data.face.recognizer}</Text>
            {data.face.error && <InfoNote tone="danger" text={data.face.error} />}
          </Card>
          <Card style={{ marginTop: spacing.md }}>
            <View style={styles.mlHead}>
              <Ionicons name="analytics" size={26} color={colors.purple} />
              <View style={{ flex: 1 }}>
                <Text style={font.h3}>Attendance-risk model</Text>
                <Text style={font.small}>{data.risk.version}</Text>
              </View>
              <Badge status={data.risk.available ? 'active' : 'disabled'} label={data.risk.available ? 'Loaded' : 'Unavailable'} />
            </View>
            {data.risk.algorithm && <Text style={[font.small, { marginTop: spacing.md }]}>{data.risk.algorithm}</Text>}
            {data.risk.target && <Text style={font.small}>Target: {data.risk.target}</Text>}
            {data.risk.training_data && <InfoNote tone={data.risk.training_data.includes('synthetic') ? 'warning' : 'info'} text={`Training data: ${data.risk.training_data}`} />}
            {data.risk.metrics && (
              <View style={styles.grid}>
                <StatCard label="ROC-AUC" value={data.risk.metrics.roc_auc} icon="trending-up" />
                <StatCard label="Accuracy" value={data.risk.metrics.accuracy} icon="checkmark" tint={colors.success} />
                <StatCard label="F1" value={data.risk.metrics.f1} icon="git-merge-outline" tint={colors.purple} />
              </View>
            )}
            {imp.length > 0 && (
              <>
                <Text style={[font.label, { marginBottom: 6 }]}>Feature importance</Text>
                <BarChart max={Math.max(...imp.map(([, v]) => v)) * 100} height={140}
                  data={imp.slice(0, 6).map(([k, v]) => ({ label: k.split('_').map((w) => w[0]).join('').toUpperCase(), value: v * 100, color: colors.purple }))} />
                <Text style={font.small}>{imp.slice(0, 6).map(([k]) => `${k.split('_').map((w) => w[0]).join('').toUpperCase()} = ${k}`).join(' · ')}</Text>
              </>
            )}
            {data.risk.trained_at && <Text style={[font.small, { marginTop: spacing.sm }]}>Trained {fmtDate(data.risk.trained_at, true)}</Text>}
          </Card>
          {user?.role === 'admin' && !data.is_mock && <Button title="Retrain risk model" icon="refresh" onPress={retrain} loading={busy} style={{ marginTop: spacing.lg }} testID="retrain" />}
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  topRow: { flexDirection: 'row', alignItems: 'center', marginBottom: spacing.lg },
  grid: { flexDirection: 'row', gap: spacing.md, marginBottom: spacing.md, flexWrap: 'wrap' },
  childFoot: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: spacing.md, paddingTop: spacing.md, borderTopWidth: 1, borderTopColor: colors.border },
  logIcon: { width: 32, height: 32, borderRadius: 8, backgroundColor: colors.primarySoft, alignItems: 'center', justifyContent: 'center' },
  mlHead: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
});

