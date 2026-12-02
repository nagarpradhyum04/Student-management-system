/* End-to-end UI test: drives the AIRA web build (react-native-web) against the
 * live FastAPI backend seeded with `python seed.py --reset`.
 *
 *   APP_URL=http://localhost:8081 API_URL=http://localhost:8000 node e2e/run-e2e.cjs
 *
 * Uses real face photos (backend/tests/fixtures) for face enrolment, AI class
 * photo recognition and selfie check-in. Writes screenshots to docs/screenshots
 * and a JSON result file to e2e/results.json.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');

const APP = process.env.APP_URL || 'http://localhost:8081';
const API = process.env.API_URL || 'http://localhost:8000';
const ROOT = path.resolve(__dirname, '..', '..');
const SHOTS = path.join(ROOT, 'docs', 'screenshots');
const FIX = path.join(ROOT, 'backend', 'tests', 'fixtures');
fs.mkdirSync(SHOTS, { recursive: true });

const results = [];
const consoleErrors = [];
let page, ctx, browser;

const T = (id) => page.locator(`[data-testid="${id}"]:visible`).first();
const text = (s) => page.getByText(s, { exact: false }).locator('visible=true').first();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function shot(name) {
  await page.locator('[data-testid="toast"]').waitFor({ state: 'detached', timeout: 6000 }).catch(() => {});
  await sleep(500);
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`) });
}
async function step(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    results.push({ step: name, status: 'PASS', ms: Date.now() - t0 });
    console.log(`PASS  ${name}`);
  } catch (e) {
    results.push({ step: name, status: 'FAIL', ms: Date.now() - t0, error: String(e.message || e).split('\n')[0] });
    console.log(`FAIL  ${name}\n      ${String(e.message || e).split('\n').slice(0, 3).join('\n      ')}`);
    await page.screenshot({ path: path.join(SHOTS, `_fail_${name.replace(/\W+/g, '_')}.png`) }).catch(() => {});
  }
}
async function fill(id, value) {
  const el = T(id);
  await el.click();
  await el.fill(value);
}
async function expectText(s, timeout = 10000) {
  await text(s).waitFor({ state: 'visible', timeout });
}
async function upload(triggerId, file) {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser', { timeout: 10000 }), T(triggerId).click()]);
  await chooser.setFiles(path.join(FIX, file));
}
async function freshContext() {
  if (ctx) await ctx.close();
  ctx = await browser.newContext({
    viewport: { width: 400, height: 860 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    geolocation: { latitude: 23.2599, longitude: 77.4126 }, permissions: ['geolocation'],
  });
  page = await ctx.newPage();
  page.on('dialog', (d) => d.accept());
  page.on('pageerror', (e) => consoleErrors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/favicon|DevTools|Failed to load resource/.test(m.text())) consoleErrors.push(m.text().slice(0, 300));
  });
  await page.goto(APP);
  // point the app at the API (persisted by Settings) and skip onboarding for non-first-run flows
  await page.evaluate((api) => {
    localStorage.setItem('aira.api_url', JSON.stringify(api));
    localStorage.setItem('aira.api_mode', JSON.stringify('live'));
  }, API);
}
async function login(role, email, password) {
  await freshContext();
  await page.evaluate(() => localStorage.setItem('aira.onboarded', 'true'));
  await page.reload();
  await T(`role-${role}`).click();
  await T('role-continue').click();
  await fill('login-email', email);
  await fill('login-password', password);
  await T('login-submit').click();
}
async function logout() {
  await T('tab-Profile').click();
  await T('logout').click();
  await T('role-select').waitFor({ timeout: 10000 });
}

(async () => {
  browser = await chromium.launch();
  const stamp = Date.now() % 100000;

  // ------------------------------------------------------------------ first run
  await step('splash screen renders', async () => {
    await freshContext();
    await page.evaluate(() => localStorage.removeItem('aira.onboarded'));
    await page.reload();
    await T('splash').waitFor({ timeout: 10000 });
    await page.screenshot({ path: path.join(SHOTS, '01_splash.png') });
  });
  await step('onboarding 3 slides then role selection', async () => {
    await T('onboarding').waitFor({ timeout: 15000 });
    await shot('02_onboarding');
    for (let i = 0; i < 3; i++) await T('onboarding-next').click();
    await T('role-select').waitFor();
    await T('role-student').click();
    await shot('03_role_selection');
  });
  await step('login form validation', async () => {
    await T('role-continue').click();
    await T('login-submit').click();
    await expectText('Email is required');
    await expectText('Password is required');
    await fill('login-email', 'not-an-email');
    await T('login-submit').click();
    await expectText('Enter a valid email address');
    await shot('04_login_validation');
  });
  await step('wrong password shows server error', async () => {
    await fill('login-email', 'aarav.cs22001@aira.edu');
    await fill('login-password', 'WrongPass1');
    await T('login-submit').click();
    await expectText('Invalid email or password');
  });
  await step('registration: client validation + create student', async () => {
    await T('register-link').click();
    await T('register').waitFor();
    await T('reg-submit').click();
    await expectText('Enter your full name');
    await expectText('Roll number is required');
    await shot('05_registration');
    await fill('reg-name', 'Test Student');
    await fill('reg-email', `e2e${stamp}@aira.edu`);
    await fill('reg-roll', `E2E${stamp}`);
    await fill('reg-dept', 'Computer Science');
    await fill('reg-year', '2');
    await fill('reg-password', 'weak');
    await fill('reg-confirm', 'weak');
    await T('reg-submit').click();
    await expectText('At least 8 characters with letters and numbers');
    await fill('reg-password', 'Strong123');
    await fill('reg-confirm', 'Strong123');
    await T('reg-submit').click();
    await T('login').waitFor({ timeout: 10000 });
    await expectText('Account created');
  });
  await step('duplicate registration rejected by server', async () => {
    await T('register-link').click();
    await fill('reg-name', 'Dup Student');
    await fill('reg-email', `e2e${stamp}@aira.edu`);
    await fill('reg-roll', `X${stamp}`);
    await fill('reg-dept', 'CSE');
    await fill('reg-password', 'Strong123');
    await fill('reg-confirm', 'Strong123');
    await T('reg-submit').click();
    await expectText('already exists');
    await T('back-button').click();
  });
  await step('forgot password: OTP reset then login with new password', async () => {
    await T('forgot-link').click();
    await fill('forgot-email', `e2e${stamp}@aira.edu`);
    await T('forgot-send').click();
    await expectText('Development mode');
    const note = await text('Development mode').innerText();
    const otp = note.match(/(\d{6})/)[1];
    await shot('06_forgot_password');
    await fill('forgot-otp', otp);
    await fill('forgot-pw', 'NewPass123');
    await fill('forgot-pw2', 'NewPass123');
    await T('forgot-reset').click();
    await T('login').waitFor();
    await fill('login-email', `e2e${stamp}@aira.edu`);
    await fill('login-password', 'NewPass123');
    await T('login-submit').click();
    await T('student-home').waitFor({ timeout: 15000 });
    await expectText('Enrol your face');
    await expectText('No courses yet');
    await shot('07_student_home_new_user');
  });
  await step('role mismatch is rejected (student logging in as teacher)', async () => {
    await login('teacher', 'aarav.cs22001@aira.edu', 'Demo@1234');
    await expectText('registered as student');
  });
  await step('pending teacher cannot log in', async () => {
    await login('teacher', 'anil.kumar@aira.edu', 'Demo@1234');
    await expectText('awaiting administrator approval');
  });

  // ------------------------------------------------------------------ student
  await step('student dashboard with real data + AI risk', async () => {
    await login('student', 'aarav.cs22001@aira.edu', 'Demo@1234');
    await T('student-home').waitFor({ timeout: 15000 });
    await T('overall-pct').waitFor();
    await T('risk-card').waitFor();
    const prov = await T('risk-provenance').innerText();
    if (!/synthetic/.test(prov)) throw new Error(`risk provenance missing: ${prov}`);
    await shot('08_student_dashboard');
  });
  await step('student attendance + course history', async () => {
    await T('tab-Attendance').click();
    await T('course-CS301').click();
    await T('course-history').waitFor();
    await shot('09_student_course_history');
    await T('back-button').click();
    await shot('10_student_attendance');
  });
  await step('face enrolment rejects group photo, accepts real face', async () => {
    await T('tab-Home').click();
    await T('face-cta').click();
    await T('face-enroll').waitFor();
    await upload('face-add-gallery', 'people.jpg');
    await T('face-consent').click();
    await T('face-submit').click();
    await expectText('More than one face detected', 30000);
    await page.locator('[aria-label="Remove photo"]:visible').first().click();
    await upload('face-add-gallery', 'obama.jpg');
    await shot('11_face_enrolment');
    await T('face-submit').click();
    await expectText('Face enrolled', 30000);
  });
  await step('leave request with validation', async () => {
    await T('back-button').click();
    await T('qa-leave').click();
    await T('leave-add').click();
    await T('leave-submit').click();
    await expectText('describe the reason');
    await T('leave-to-next').click();
    await T('leave-course-CS301').click();
    await fill('leave-reason', 'Attending inter-college hackathon');
    await shot('12_leave_request');
    await T('leave-submit').click();
    await T('leave-list').waitFor();
    await expectText('inter-college hackathon');
  });
  await step('second student enrols face (Diya)', async () => {
    await login('student', 'diya.cs22002@aira.edu', 'Demo@1234');
    await T('student-home').waitFor({ timeout: 15000 });
    await T('qa-face').click();
    await upload('face-add-gallery', 'biden2.jpg');
    await T('face-consent').click();
    await T('face-submit').click();
    await expectText('Face enrolled', 30000);
  });

  // ------------------------------------------------------------------ teacher
  let code = null;
  await step('teacher dashboard', async () => {
    await login('teacher', 'priya.sharma@aira.edu', 'Demo@1234');
    await T('teacher-home').waitFor({ timeout: 15000 });
    await T('stat-courses').waitFor();
    await shot('13_teacher_dashboard');
  });
  await step('course detail: students / analytics / sessions tabs', async () => {
    await T('tab-Courses').click();
    await T('course-card-CS301').click();
    await T('course-detail').waitFor();
    await shot('14_course_students');
    await T('course-tab-analytics').click();
    await expectText('Weekly attendance');
    await shot('15_course_analytics');
    await T('course-tab-sessions').click();
    await expectText('Week');
  });
  await step('start session (CS301) and see check-in code', async () => {
    await T('start-session').click();
    await T('start-session-screen').waitFor();
    await T('session-topic').fill('Decision Trees');
    await T('session-start-submit').click();
    await T('session-live').waitFor({ timeout: 10000 });
    code = (await T('session-code').innerText()).replace(/\s/g, '');
    if (!/^\d{6}$/.test(code)) throw new Error(`bad code ${code}`);
    await shot('16_live_session');
  });
  await step('AI class photo recognises enrolled students (real model)', async () => {
    await T('scan-class').click();
    await T('class-scan').waitFor();
    await upload('scan-gallery', 'people.jpg');
    await T('match-CS22001').waitFor({ timeout: 40000 });
    await T('match-CS22002').waitFor();
    const body = await page.locator('[data-testid="class-scan"]:visible').innerText();
    if (/MOCK/.test(body)) throw new Error('mock result in live mode');
    await shot('17_ai_class_scan');
    await T('scan-confirm').click();
    await T('session-live').waitFor();
    await expectText('2 student(s) marked present');
  });
  await step('manual marking + filters', async () => {
    await T('mark-CS22003-late').click();
    await sleep(800);
    await T('filter-unmarked').click();
    await sleep(400);
    await shot('18_manual_marking');
    await T('filter-all').click();
  });
  await step('end session → auto-absent + notifications', async () => {
    await T('end-session').click();
    await expectText('Session closed', 15000);
    await T('session-live').waitFor();
    await shot('19_session_closed');
  });
  await step('start CS302 session for student self check-in', async () => {
    await T('back-button').click();
    await T('back-button').click().catch(() => {});
    await T('tab-Home').click();
    await T('start-CS302').click();
    await T('session-start-submit').click();
    await T('session-live').waitFor({ timeout: 10000 });
    code = (await T('session-code').innerText()).replace(/\s/g, '');
  });
  await step('at-risk (ML) list', async () => {
    await T('back-button').click();
    await T('tab-AtRisk').click();
    await T('at-risk').waitFor();
    await T('risk-filter-high').click();
    await sleep(600);
    await shot('20_at_risk');
  });
  await step('leave approval', async () => {
    await T('tab-Profile').click();
    await T('menu-leave').click();
    await T('leave-approvals').waitFor();
    await expectText('hackathon');
    await shot('21_leave_approvals');
    const card = page.locator('[data-testid^="leave-card-"]:visible', { hasText: 'hackathon' }).first();
    await card.locator('[data-testid^="approve-"]').click();
    await expectText('Leave approved');
  });
  await step('send notice to course', async () => {
    await T('back-button').click();
    await T('tab-Courses').click();
    await T('course-card-CS302').click();
    await T('send-notice').click();
    await fill('notice-title', 'Lab moved');
    await fill('notice-body', 'Thursday lab is moved to LH-105.');
    await T('notice-send').click();
    await expectText('Notice sent to');
  });

  // ------------------------------------------------------------------ student self check-in
  await step('proxy attempt: wrong face is rejected', async () => {
    await login('student', 'diya.cs22002@aira.edu', 'Demo@1234');
    await T('tab-CheckIn').click();
    await fill('checkin-code', code);
    await upload('checkin-gallery', 'obama2.jpg');
    await T('checkin-submit').click();
    await expectText('Face verification failed', 40000);
    await shot('22_checkin_proxy_rejected');
  });
  await step('genuine selfie check-in succeeds', async () => {
    await login('student', 'aarav.cs22001@aira.edu', 'Demo@1234');
    await T('tab-CheckIn').click();
    await fill('checkin-code', code);
    await upload('checkin-gallery', 'obama2.jpg');
    await shot('23_checkin_form');
    await T('checkin-submit').click();
    await T('checkin-success').waitFor({ timeout: 40000 });
    await expectText('Similarity');
    await shot('24_checkin_success');
    await T('checkin-done').click();
  });
  await step('student notifications (notice, leave approved)', async () => {
    await T('tab-Alerts').click();
    await expectText('Lab moved');
    await expectText('Leave request approved');
    await shot('25_notifications');
    await T('mark-all-read').click();
    await expectText('marked as read');
  });
  await step('profile, edit profile, settings', async () => {
    await T('tab-Profile').click();
    await shot('26_profile');
    await T('menu-edit').click();
    await fill('edit-phone', '12ab');
    await T('edit-save').click();
    await expectText('valid phone number');
    await fill('edit-phone', '+919876543210');
    await T('edit-save').click();
    await expectText('Profile updated');
    await T('menu-settings').click();
    await T('server-test').click();
    await expectText('Connected', 10000);
    await shot('27_settings');
    await T('back-button').click();
  });
  await step('change password validation', async () => {
    await T('menu-password').click();
    await fill('cp-current', 'wrong-pass');
    await fill('cp-new', 'Another123');
    await fill('cp-confirm', 'Another123');
    await T('cp-save').click();
    await expectText('Current password is incorrect');
    await T('back-button').click();
  });
  await step('logout returns to role selection', async () => {
    await T('logout').click();
    await T('role-select').waitFor({ timeout: 10000 });
  });

  // ------------------------------------------------------------------ parent
  await step('parent dashboard + child detail + alerts', async () => {
    await login('parent', 'rajesh.patel@aira.edu', 'Demo@1234');
    await T('parent-home').waitFor({ timeout: 15000 });
    await T('child-CS22001').waitFor();
    await shot('28_parent_dashboard');
    await T('child-CS22014').click();
    await T('student-detail').waitFor();
    await T('risk-card').waitFor();
    await shot('29_parent_child_detail');
    await T('back-button').click();
    await T('tab-Alerts').click();
    await T('notifications').waitFor();
  });

  // ------------------------------------------------------------------ admin
  await step('admin overview', async () => {
    await login('admin', 'admin@aira.edu', 'Admin@1234');
    await T('admin-home').waitFor({ timeout: 15000 });
    await expectText('Pending approvals');
    await shot('30_admin_overview');
  });
  await step('admin approves pending teacher', async () => {
    await T('tab-Users').click();
    await T('status-filter-pending').click();
    await T('user-anil.kumar@aira.edu').click();
    await T('user-detail').waitFor();
    await shot('31_admin_user_detail');
    await T('approve-user').click();
    await expectText('User activated');
    await T('back-button').click();
    await T('status-filter-all').click();
    await shot('32_admin_users');
  });
  await step('admin creates course, assigns teacher, enrols students', async () => {
    await T('tab-Courses').click();
    await T('add-course').click();
    await fill('course-code', `AI${stamp % 1000}`);
    await fill('course-name', 'Applied AI Lab');
    await fill('course-dept', 'Computer Science');
    await T('course-save').click();
    await expectText('Course created');
    await page.locator('[data-testid^="course-card-AI"]:visible').first().click();
    await fill('enroll-rolls', 'CS22001, CS22002, NOPE1');
    await T('enroll-submit').click();
    await expectText('2 enrolled');
    await shot('33_admin_course_edit');
    await T('back-button').click();
  });
  await step('admin audit log shows security events', async () => {
    await T('tab-Logs').click();
    await T('audit-logs').waitFor();
    await expectText('attendance.checkin_face_fail');
    await shot('34_audit_log');
  });
  await step('admin AI model status', async () => {
    await T('tab-Home').click();
    await T('qa-ml').click();
    await T('ml-status').waitFor();
    await expectText('Loaded');
    await expectText('synthetic');
    await shot('35_ml_status');
  });
  await step('teacher just approved can now log in', async () => {
    await login('teacher', 'anil.kumar@aira.edu', 'Demo@1234');
    await T('teacher-home').waitFor({ timeout: 15000 });
  });

  // ------------------------------------------------------------------ mock mode + error handling
  await step('server unreachable shows friendly error', async () => {
    await freshContext();
    await page.evaluate(() => {
      localStorage.setItem('aira.onboarded', 'true');
      localStorage.setItem('aira.api_url', JSON.stringify('http://localhost:9'));
    });
    await page.reload();
    await T('role-student').click();
    await T('role-continue').click();
    await fill('login-email', 'aarav.cs22001@aira.edu');
    await fill('login-password', 'Demo@1234');
    await T('login-submit').click();
    await expectText('Cannot reach the server', 25000);
    await shot('36_offline_error');
  });
  await step('mock mode is clearly labelled', async () => {
    await T('server-settings').click();
    await T('mode-mock').click();
    await T('settings-save').click();
    await T('back-button').click();
    await fill('login-email', 'aarav.cs22001@aira.edu');
    await fill('login-password', 'Demo@1234');
    await T('login-submit').click();
    await T('student-home').waitFor({ timeout: 15000 });
    await T('mock-banner').waitFor();
    const prov = await T('risk-provenance').innerText();
    if (!/no ML model/.test(prov)) throw new Error('mock risk not labelled');
    await shot('37_mock_mode');
  });

  await browser.close();
  const passed = results.filter((r) => r.status === 'PASS').length;
  const out = { app: APP, api: API, finished: new Date().toISOString(), passed, failed: results.length - passed, results, consoleErrors };
  fs.writeFileSync(path.join(__dirname, 'results.json'), JSON.stringify(out, null, 2));
  console.log(`\n${passed}/${results.length} steps passed; ${consoleErrors.length} console errors`);
  consoleErrors.slice(0, 15).forEach((e) => console.log('  console:', e));
  process.exit(passed === results.length ? 0 : 1);
})();
