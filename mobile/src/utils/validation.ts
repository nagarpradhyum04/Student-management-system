// Client-side validation mirrors the backend rules (backend/app/schemas.py).
// The server remains the source of truth; these give instant feedback.
export const validate = {
  required: (v: string, label: string) => (v.trim() ? null : `${label} is required`),
  email: (v: string) => (!v.trim() ? 'Email is required' : /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim()) ? null : 'Enter a valid email address'),
  password: (v: string) =>
    !v ? 'Password is required' : v.length < 8 || !/[A-Za-z]/.test(v) || !/\d/.test(v) ? 'At least 8 characters with letters and numbers' : null,
  name: (v: string) => (v.trim().length < 2 ? 'Enter your full name' : null),
  phone: (v: string) => (!v.trim() ? null : /^\+?[0-9]{7,15}$/.test(v.replace(/\s/g, '')) ? null : 'Enter a valid phone number'),
  date: (v: string) => (/^\d{4}-\d{2}-\d{2}$/.test(v) && !isNaN(Date.parse(v)) ? null : 'Use format YYYY-MM-DD'),
};
