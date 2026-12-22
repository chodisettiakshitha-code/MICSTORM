const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/+$/, '');
const TOKEN_KEY = 'micstorm_admin_session_token';

export function getAdminToken() {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setAdminToken(token) {
  try {
    if (token) {
      sessionStorage.setItem(TOKEN_KEY, token);
    } else {
      sessionStorage.removeItem(TOKEN_KEY);
    }
  } catch {
    // ignore storage restriction
  }
}

async function request(path, options = {}) {
  const token = options.auth ? getAdminToken() : '';
  const headers = { ...(options.headers || {}) };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }
  if (!(options.body instanceof FormData) && options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const resp = await fetch(`${API_BASE}${path}`, {
    method: options.method || 'GET',
    headers,
    credentials: 'include',
    body:
      options.body instanceof FormData
        ? options.body
        : options.body
          ? JSON.stringify(options.body)
          : undefined,
  });

  if (options.rawResponse) {
    if (!resp.ok) {
      let msg = `Request failed (${resp.status})`;
      try {
        const data = await resp.json();
        msg = data.message || msg;
      } catch {
        // ignore
      }
      throw new Error(msg);
    }
    return resp;
  }

  const data = await resp.json().catch(() => ({
    success: false,
    message: `Unexpected server response (HTTP ${resp.status}).`,
  }));

  if (!resp.ok || data.success === false) {
    const err = new Error(data.message || `Request failed with status ${resp.status}`);
    err.status = resp.status;
    err.code = data.code;
    err.errors = data.errors;
    err.data = data;
    throw err;
  }

  return data;
}

export const api = {
  getConfig: () => request('/config'),
  submitRegistration: (formData) =>
    request('/registrations', {
      method: 'POST',
      body: formData,
    }),
  verifyByToken: (token) => request(`/verify/${encodeURIComponent(token)}`),

  // Admin auth
  adminLogin: (credentials) =>
    request('/admin/login', {
      method: 'POST',
      body: credentials,
    }),
  adminLogout: () =>
    request('/admin/logout', {
      method: 'POST',
      auth: true,
    }),
  adminMe: () => request('/admin/me', { auth: true }),

  // Admin dashboard
  getStats: () => request('/admin/stats', { auth: true }),
  getRegistrations: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v).trim() !== '') {
        qs.set(k, String(v));
      }
    });
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request(`/admin/registrations${suffix}`, { auth: true });
  },
  getRegistrationDetail: (id) =>
    request(`/admin/registrations/${encodeURIComponent(id)}`, { auth: true }),
  updatePaymentStatus: (id, payload) =>
    request(`/admin/registrations/${encodeURIComponent(id)}/payment`, {
      method: 'PATCH',
      body: payload,
      auth: true,
    }),
  resendEmail: (id) =>
    request(`/admin/registrations/${encodeURIComponent(id)}/resend-email`, {
      method: 'POST',
      auth: true,
    }),
  checkInAttendance: (payload) =>
    request('/admin/attendance/check-in', {
      method: 'POST',
      body: payload,
      auth: true,
    }),
  getSettings: () => request('/admin/settings', { auth: true }),
  updateSettings: (payload) =>
    request('/admin/settings', {
      method: 'PUT',
      body: payload,
      auth: true,
    }),
  getEmailLogs: () => request('/admin/email-logs', { auth: true }),
  fetchScreenshotBlob: async (docId) => {
    const resp = await request(`/admin/screenshots/${encodeURIComponent(docId)}`, {
      auth: true,
      rawResponse: true,
    });
    return resp.blob();
  },
  downloadExport: async (format, params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && String(v).trim() !== '') qs.set(k, String(v));
    });
    const resp = await request(`/admin/export/${format}?${qs.toString()}`, {
      auth: true,
      rawResponse: true,
    });
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `MIC-STORM-2027-Registrations.${format === 'excel' ? 'xlsx' : 'csv'}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
};
