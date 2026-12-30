// src/context/AuthContext.jsx
import React, { createContext, useContext, useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { getSupabaseClient } from '../services/supabaseClient';
import { 
  fetchUserAccountsFromSupabase, 
  pushUserAccountsToSupabase, 
  subscribeToUserAccountsRealtime 
} from '../services/supabaseSync';
import { cleanText } from '../utils/normalize';
import { safeLocalStorageSetJSON } from '../utils/storageHelper';

const AuthContext = createContext();

export const SUPER_ADMIN_EMAIL = 'vphat772@gmail.com';
export const INACTIVITY_TIMEOUT_MINUTES = 30;
export const INACTIVITY_TIMEOUT_MS = INACTIVITY_TIMEOUT_MINUTES * 60 * 1000; // 30 phút

const AUTH_SESSION_STORAGE_KEY = 'qlts_auth_session_v2';
const LAST_ACTIVITY_STORAGE_KEY = 'qlts_last_activity_at';
const INACTIVITY_LOGOUT_AT_KEY = 'qlts_inactivity_logout_at';
const LOGOUT_REASON_SESSION_KEY = 'qlts_logout_reason';
const ACTIVITY_WRITE_THROTTLE_MS = 5000;
const INACTIVITY_CHECK_INTERVAL_MS = 15000;
const USER_ACTIVITY_EVENTS = ['mousedown', 'mousemove', 'keydown', 'scroll', 'touchstart', 'click', 'wheel'];

function loadInitialAuthSession() {
  try {
    // Xóa các khóa phiên cũ từng tự động gán quyền Super Admin mà không cần đăng nhập
    localStorage.removeItem('qlts_is_logged_in');
    localStorage.removeItem('qlts_auth_user');

    const savedReason = sessionStorage.getItem(LOGOUT_REASON_SESSION_KEY) || null;
    const raw = localStorage.getItem(AUTH_SESSION_STORAGE_KEY);
    if (!raw) {
      return { isLoggedIn: false, user: null, logoutReason: savedReason };
    }

    const parsed = JSON.parse(raw);
    if (
      parsed?.isLoggedIn === true &&
      parsed?.user &&
      typeof parsed.user.email === 'string' &&
      parsed.user.email.trim().length > 0
    ) {
      const now = Date.now();
      const lastActRaw = localStorage.getItem(LAST_ACTIVITY_STORAGE_KEY);
      const lastAct = lastActRaw ? Number(lastActRaw) : NaN;

      // Nếu đã quá 30 phút không thao tác (kể cả khi tắt trình duyệt hoặc máy ngủ rồi mở lại) -> hủy phiên
      if (Number.isFinite(lastAct) && lastAct > 0 && now - lastAct >= INACTIVITY_TIMEOUT_MS) {
        localStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
        localStorage.removeItem(LAST_ACTIVITY_STORAGE_KEY);
        sessionStorage.setItem(LOGOUT_REASON_SESSION_KEY, 'inactivity');
        return { isLoggedIn: false, user: null, logoutReason: 'inactivity' };
      }

      if (!Number.isFinite(lastAct) || lastAct <= 0) {
        localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(now));
      }
      sessionStorage.removeItem(LOGOUT_REASON_SESSION_KEY);
      return { isLoggedIn: true, user: parsed.user, logoutReason: null };
    }
  } catch (e) {
    console.error('Lỗi đọc phiên đăng nhập:', e);
  }
  return { isLoggedIn: false, user: null, logoutReason: null };
}

export const DEFAULT_PERMISSIONS = {
  asset_create: true,
  asset_edit: true,
  asset_delete: false,
  asset_print_qr: true,
  inventory_slip_create: true,
  asset_export: true,
  transfer_propose: true,
  recall_propose: true,
  liquidation_propose: false,
  inventory_scan: true,
  warehouse_view: false,
  warehouse_manage_items: false,
  warehouse_inbound: false,
  warehouse_outbound: false,
  warehouse_report: false
};

export const WAREHOUSE_KEEPER_PERMISSIONS = {
  asset_create: false,
  asset_edit: false,
  asset_delete: false,
  asset_print_qr: false,
  inventory_slip_create: false,
  asset_export: false,
  transfer_propose: false,
  recall_propose: false,
  liquidation_propose: false,
  inventory_scan: false,
  warehouse_view: true,
  warehouse_manage_items: true,
  warehouse_inbound: true,
  warehouse_outbound: true,
  warehouse_report: true
};

export const SUPER_ADMIN_PERMISSIONS = {
  asset_create: true,
  asset_edit: true,
  asset_delete: true,
  asset_print_qr: true,
  inventory_slip_create: true,
  asset_export: true,
  transfer_propose: true,
  transfer_approve: true,
  recall_propose: true,
  recall_approve: true,
  liquidation_propose: true,
  liquidation_approve: true,
  inventory_scan: true,
  manage_users: true,
  manage_departments: true,
  manage_locations: true,
  warehouse_view: true,
  warehouse_manage_items: true,
  warehouse_inbound: true,
  warehouse_outbound: true,
  warehouse_report: true
};

export const DEFAULT_SUPER_ADMIN = {
  id: 'usr-super-admin',
  email: SUPER_ADMIN_EMAIL,
  name: 'Võ Tuyền Phát (Super Admin)',
  avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=150&auto=format&fit=crop&q=80',
  role: 'SUPER_ADMIN',
  isSuperAdmin: true,
  departmentId: 'ALL',
  departmentName: 'Toàn trường',
  permissions: { ...SUPER_ADMIN_PERMISSIONS },
  status: 'active',
  forcePasswordChange: false,
  lastLogin: new Date().toISOString()
};

export function AuthProvider({ children }) {
  // Danh sách tài khoản người dùng (Super Admin + Quản lý phòng ban)
  const [userAccounts, setUserAccounts] = useState(() => {
    const saved = localStorage.getItem('qlts_user_accounts');
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (Array.isArray(parsed) && parsed.length > 0) {
          // Luôn đảm bảo có tài khoản Super Admin vphat772@gmail.com
          const hasAdmin = parsed.some(u => u.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase());
          if (!hasAdmin) return [DEFAULT_SUPER_ADMIN, ...parsed];
          return parsed;
        }
      } catch (e) {
        console.error('Lỗi đọc qlts_user_accounts:', e);
      }
    }
    return [DEFAULT_SUPER_ADMIN];
  });

  // Trạng thái đồng bộ đám mây
  const [isSyncingUsers, setIsSyncingUsers] = useState(false);
  const [lastUserSyncTime, setLastUserSyncTime] = useState(null);

  // Khởi tạo phiên đăng nhập: mặc định BẮT BUỘC chưa đăng nhập trên mọi thiết bị mới
  const [initialSession] = useState(() => loadInitialAuthSession());
  const [currentUser, setCurrentUser] = useState(initialSession.user);
  const [isLoggedIn, setIsLoggedIn] = useState(initialSession.isLoggedIn);
  const [logoutReason, setLogoutReason] = useState(initialSession.logoutReason || null);
  const isCreatingAccountRef = useRef(false);
  const isLoggingInRef = useRef(false);
  const lastActivityRef = useRef(0);
  const lastStorageWriteRef = useRef(0);

  const markUserActive = useCallback(() => {
    const now = Date.now();
    lastActivityRef.current = now;
    lastStorageWriteRef.current = now;
    localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(now));
    localStorage.removeItem(INACTIVITY_LOGOUT_AT_KEY);
    sessionStorage.removeItem(LOGOUT_REASON_SESSION_KEY);
    setLogoutReason(null);
  }, []);

  const clearLogoutReason = useCallback(() => {
    sessionStorage.removeItem(LOGOUT_REASON_SESSION_KEY);
    setLogoutReason(null);
  }, []);

  // Đồng bộ lưu localStorage khi state thay đổi
  useEffect(() => {
    safeLocalStorageSetJSON('qlts_user_accounts', userAccounts);
  }, [userAccounts]);

  useEffect(() => {
    if (isLoggedIn && currentUser?.email) {
      safeLocalStorageSetJSON(AUTH_SESSION_STORAGE_KEY, {
        isLoggedIn: true,
        user: currentUser,
        updatedAt: new Date().toISOString()
      });
    } else {
      localStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
    }
  }, [isLoggedIn, currentUser]);

  // Đồng bộ tài khoản người dùng và phân quyền từ Supabase Cloud (app_database: id='user_accounts')
  const syncUserAccountsWithCloud = useCallback(async () => {
    setIsSyncingUsers(true);
    try {
      const remote = await fetchUserAccountsFromSupabase();
      
      // Đọc tài khoản hiện có trong localStorage để hợp nhất (tránh mất tài khoản vừa tạo ở máy này)
      let localAccounts = [];
      const savedLocal = localStorage.getItem('qlts_user_accounts');
      if (savedLocal) {
        try {
          const parsed = JSON.parse(savedLocal);
          if (Array.isArray(parsed)) localAccounts = parsed;
        } catch (e) {}
      }

      if (remote && Array.isArray(remote.accounts) && remote.accounts.length > 0) {
        const cloudAccounts = remote.accounts;
        
        // Kiểm tra xem có tài khoản cục bộ nào chưa có trên đám mây không (ví dụ tài khoản mới tạo trên máy này)
        const missingOnCloud = localAccounts.filter(localAcc => 
          localAcc.email && !cloudAccounts.some(ca => ca.email?.toLowerCase() === localAcc.email?.toLowerCase())
        );

        let mergedAccounts = [...cloudAccounts];
        let needsPushToCloud = false;

        if (missingOnCloud.length > 0) {
          console.log('[Cloud Sync] Phát hiện tài khoản cục bộ chưa có trên mây, đang tải lên:', missingOnCloud.map(u => u.email));
          mergedAccounts = [...cloudAccounts, ...missingOnCloud];
          needsPushToCloud = true;
        }

        // Đảm bảo Super Admin luôn có mặt
        const hasAdmin = mergedAccounts.some(u => u.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase());
        if (!hasAdmin) {
          mergedAccounts = [DEFAULT_SUPER_ADMIN, ...mergedAccounts];
          needsPushToCloud = true;
        }

        setUserAccounts(mergedAccounts);
        localStorage.setItem('qlts_user_accounts', JSON.stringify(mergedAccounts));

        // Kiểm tra lại phiên đăng nhập hiện tại đối chiếu với dữ liệu mới nhất trên đám mây
        setCurrentUser(curr => {
          if (!curr) return null;
          const isCurrSA = curr.isSuperAdmin || curr.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
          const updated = mergedAccounts.find(u => u.email?.toLowerCase() === curr.email?.toLowerCase());
          if (!isCurrSA && (!updated || updated.status === 'locked')) {
            setIsLoggedIn(false);
            return null;
          }
          if (updated) {
            return {
              ...curr,
              ...updated,
              lastLogin: curr.lastLogin
            };
          }
          return curr;
        });

        if (needsPushToCloud) {
          await pushUserAccountsToSupabase(mergedAccounts);
        }
      } else {
        // Chưa có dữ liệu trên cloud: nếu local đã có tài khoản, đẩy toàn bộ local lên cloud
        if (localAccounts.length > 0) {
          const hasAdmin = localAccounts.some(u => u.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase());
          const toUpload = hasAdmin ? localAccounts : [DEFAULT_SUPER_ADMIN, ...localAccounts];
          await pushUserAccountsToSupabase(toUpload);
          setUserAccounts(toUpload);
        }
      }

      setLastUserSyncTime(Date.now());
    } catch (err) {
      console.warn('[Cloud Sync] Lỗi đồng bộ tài khoản từ Supabase:', err);
    } finally {
      setIsSyncingUsers(false);
    }
  }, []);

  // Lắng nghe Supabase Realtime & tải dữ liệu đám mây khi khởi động
  useEffect(() => {
    // 1. Tải dữ liệu ban đầu
    syncUserAccountsWithCloud();

    // 2. Lắng nghe thay đổi tức thì từ Supabase Realtime (khi máy khác thêm/sửa/xóa tài khoản)
    const unsubscribeRealtime = subscribeToUserAccountsRealtime((remoteAccounts) => {
      if (Array.isArray(remoteAccounts) && remoteAccounts.length > 0) {
        console.log('[Realtime] Nhận cập nhật danh sách tài khoản từ máy khác:', remoteAccounts.length, 'người dùng');
        const hasAdmin = remoteAccounts.some(u => u.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase());
        const finalized = hasAdmin ? remoteAccounts : [DEFAULT_SUPER_ADMIN, ...remoteAccounts];
        
        setUserAccounts(finalized);
        localStorage.setItem('qlts_user_accounts', JSON.stringify(finalized));
        setLastUserSyncTime(Date.now());

        // Cập nhật người dùng hiện tại nếu thông tin hoặc quyền hạn bị thay đổi từ máy khác
        setCurrentUser(curr => {
          if (!curr) return null;
          const isCurrSA = curr.isSuperAdmin || curr.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
          const updated = finalized.find(u => u.email?.toLowerCase() === curr.email?.toLowerCase());
          if (!isCurrSA && (!updated || updated.status === 'locked')) {
            setIsLoggedIn(false);
            return null;
          }
          if (updated) {
            return {
              ...curr,
              ...updated,
              // Giữ lại session hiện tại
              lastLogin: curr.lastLogin
            };
          }
          return curr;
        });
      }
    });

    // 3. Lắng nghe session Supabase Auth nếu đã có phiên đăng nhập hợp lệ trên máy này
    const supabase = getSupabaseClient();
    let authListener = null;
    if (supabase) {
      if (initialSession.logoutReason === 'inactivity') {
        supabase.auth.signOut().catch(() => {});
      }

      const { data } = supabase.auth.onAuthStateChange(async (event, session) => {
        if (isCreatingAccountRef.current) return;
        // Không tự động đăng nhập từ INITIAL_SESSION / SIGNED_IN cũ nếu chưa có phiên hợp lệ hoặc đã hết hạn 30 phút
        if (
          (event === 'INITIAL_SESSION' || event === 'SIGNED_IN') &&
          !isLoggingInRef.current &&
          !localStorage.getItem(AUTH_SESSION_STORAGE_KEY)
        ) {
          return;
        }
        if (event === 'SIGNED_IN' && session?.user) {
          const email = session.user.email?.toLowerCase();
          const isSA = email === SUPER_ADMIN_EMAIL.toLowerCase();

          setUserAccounts(currentList => {
            const existing = currentList.find(u => u.email?.toLowerCase() === email);
            if (!isSA && (!existing || existing.status === 'locked')) {
              return currentList;
            }
            const profile = existing || {
              ...DEFAULT_SUPER_ADMIN,
              id: session.user.id || DEFAULT_SUPER_ADMIN.id,
              email: session.user.email,
              lastLogin: new Date().toISOString()
            };

            markUserActive();
            setCurrentUser(profile);
            setIsLoggedIn(true);
            return currentList;
          });
        }
      });
      authListener = data;
    }

    return () => {
      unsubscribeRealtime();
      authListener?.subscription?.unsubscribe();
    };
  }, [syncUserAccountsWithCloud, initialSession.logoutReason, markUserActive]);


  const withTimeout = (promise, ms = 3000) => {
    let timer;
    return Promise.race([
      promise,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('TIMEOUT')), ms);
      })
    ]).finally(() => clearTimeout(timer));
  };

  // ================= ĐĂNG NHẬP BẰNG EMAIL & MẬT KHẨU =================
  const loginWithPassword = async (email, password) => {
    const cleanEmail = cleanText(email).toLowerCase();
    const cleanPass = password.trim();

    if (!cleanEmail || !cleanPass) {
      throw new Error('Vui lòng nhập đầy đủ Email và Mật khẩu.');
    }

    isLoggingInRef.current = true;
    try {
      const supabase = getSupabaseClient();
      let supabaseLoggedIn = false;

      // 1. Thử đăng nhập qua Supabase Auth nếu có client (giới hạn chờ tối đa 3 giây để không bị treo)
      if (supabase) {
        try {
          const { data, error } = await withTimeout(
            supabase.auth.signInWithPassword({
              email: cleanEmail,
              password: cleanPass
            }),
            3000
          );

          if (!error && data?.user) {
            supabaseLoggedIn = true;
          }
        } catch (e) {
          console.warn('[Supabase Auth] Đăng nhập online chậm/không thành công, chuyển sang kiểm tra cục bộ:', e?.message || e);
        }
      }

      // 2. Tìm tài khoản trong danh mục người dùng hệ thống (Hoạt động cả khi offline)
      const isSA = cleanEmail === SUPER_ADMIN_EMAIL.toLowerCase();
      let currentAccounts = userAccounts;
      let matchedAccount = currentAccounts.find(u => u.email?.toLowerCase() === cleanEmail);

      // Nếu không tìm thấy cục bộ và không phải Super Admin, thử kéo dữ liệu mới nhất từ Supabase Cloud (tối đa 3 giây)
      if (!matchedAccount && !isSA) {
        try {
          const remote = await withTimeout(fetchUserAccountsFromSupabase(), 3000);
          if (remote?.accounts && Array.isArray(remote.accounts) && remote.accounts.length > 0) {
            currentAccounts = remote.accounts;
            setUserAccounts(currentAccounts);
            localStorage.setItem('qlts_user_accounts', JSON.stringify(currentAccounts));
            matchedAccount = currentAccounts.find(u => u.email?.toLowerCase() === cleanEmail);
          }
        } catch (err) {
          console.warn('[Auth] Lỗi/timeout fetch tài khoản từ cloud khi login:', err?.message || err);
        }
      }

      // Xác thực tài khoản Super Admin mặc định
      if (isSA) {
        const storedPass = localStorage.getItem('qlts_admin_password');
        let cloudAdminPass = matchedAccount?.password;

        if (!supabaseLoggedIn && cleanPass !== 'Admin@123456' && cleanPass !== storedPass && cleanPass !== cloudAdminPass) {
          try {
            const remote = await withTimeout(fetchUserAccountsFromSupabase(), 3000);
            if (remote?.accounts && Array.isArray(remote.accounts) && remote.accounts.length > 0) {
              setUserAccounts(remote.accounts);
              localStorage.setItem('qlts_user_accounts', JSON.stringify(remote.accounts));
              const remoteSA = remote.accounts.find(u => u.email?.toLowerCase() === cleanEmail);
              cloudAdminPass = remoteSA?.password;
              if (remoteSA) matchedAccount = remoteSA;
            }
          } catch (err) {
            console.warn('[Auth] Lỗi/timeout tải mật khẩu Super Admin từ cloud:', err?.message || err);
          }
        }

        const isValidAdminPass =
          supabaseLoggedIn ||
          cleanPass === 'Admin@123456' ||
          (Boolean(storedPass) && cleanPass === storedPass) ||
          (Boolean(cloudAdminPass) && cleanPass === cloudAdminPass);

        if (!isValidAdminPass) {
          throw new Error('Mật khẩu không chính xác. Vui lòng kiểm tra lại!');
        }

        const adminUser = {
          ...(matchedAccount || DEFAULT_SUPER_ADMIN),
          isSuperAdmin: true,
          role: 'SUPER_ADMIN',
          departmentId: 'ALL',
          departmentName: 'Toàn trường',
          permissions: { ...SUPER_ADMIN_PERMISSIONS },
          lastLogin: new Date().toISOString()
        };

        markUserActive();
        setCurrentUser(adminUser);
        setIsLoggedIn(true);
        return adminUser;
      }

      // Xác thực tài khoản Quản lý phòng ban
      if (!matchedAccount) {
        if (!supabaseLoggedIn) {
          throw new Error('Tài khoản chưa được Super Admin cấp phép vào hệ thống.');
        }
      }

      // Kiểm tra trạng thái khóa tài khoản
      if (matchedAccount && matchedAccount.status === 'locked') {
        throw new Error('Tài khoản này đã bị Super Admin tạm khóa. Vui lòng liên hệ quản trị viên!');
      }

      // Kiểm tra mật khẩu tài khoản Quản lý phòng nếu chưa qua Supabase
      if (!supabaseLoggedIn && matchedAccount) {
        const validPass = matchedAccount.password || matchedAccount.initialPassword || '123456';
        if (cleanPass !== validPass) {
          throw new Error('Mật khẩu không chính xác. Vui lòng kiểm tra lại!');
        }
      }

      const loggedUser = {
        ...matchedAccount,
        lastLogin: new Date().toISOString()
      };

      markUserActive();
      setCurrentUser(loggedUser);
      setIsLoggedIn(true);
      return loggedUser;
    } finally {
      isLoggingInRef.current = false;
    }
  };

  // ================= ĐỔI MẬT KHẨU (BẮT BUỘC HOẶC TÙY CHỌN) =================
  const changePassword = async (newPassword) => {
    if (!newPassword || newPassword.length < 6) {
      throw new Error('Mật khẩu mới phải có tối thiểu 6 ký tự.');
    }

    // 1. Nếu có Supabase Auth, cập nhật lên server
    const supabase = getSupabaseClient();
    if (supabase) {
      try {
        await supabase.auth.updateUser({ password: newPassword });
      } catch (e) {
        console.warn('[Supabase Auth] Lỗi cập nhật mật khẩu online:', e);
      }
    }

    // 2. Cập nhật mật khẩu trong local state
    if (currentUser?.isSuperAdmin) {
      localStorage.setItem('qlts_admin_password', newPassword);
    }

    const updatedUser = {
      ...currentUser,
      password: newPassword,
      forcePasswordChange: false
    };

    setCurrentUser(updatedUser);

    const updatedAccounts = userAccounts.map(u => 
      u.email?.toLowerCase() === currentUser?.email?.toLowerCase()
        ? { ...u, password: newPassword, forcePasswordChange: false, updatedAt: new Date().toISOString() }
        : u
    );

    setUserAccounts(updatedAccounts);
    localStorage.setItem('qlts_user_accounts', JSON.stringify(updatedAccounts));

    // Đẩy đồng bộ lên Supabase Cloud
    try {
      await pushUserAccountsToSupabase(updatedAccounts);
    } catch (e) {
      console.warn('[Supabase] Lỗi đồng bộ mật khẩu lên cloud:', e);
    }

    // Cập nhật bảng user_profiles trên Supabase nếu có
    if (supabase && currentUser?.id) {
      try {
        await supabase
          .from('user_profiles')
          .update({ force_password_change: false, updated_at: new Date().toISOString() })
          .eq('email', currentUser.email);
      } catch (e) {
        console.warn('[Supabase] Không thể update user_profiles force_password_change:', e);
      }
    }

    return true;
  };

  // ================= ĐĂNG XUẤT =================
  const logout = useCallback(async (options) => {
    const reason =
      options && typeof options === 'object' && typeof options.reason === 'string'
        ? options.reason
        : null;

    lastActivityRef.current = 0;
    lastStorageWriteRef.current = 0;
    localStorage.removeItem(AUTH_SESSION_STORAGE_KEY);
    localStorage.removeItem(LAST_ACTIVITY_STORAGE_KEY);
    localStorage.removeItem('qlts_is_logged_in');
    localStorage.removeItem('qlts_auth_user');

    if (reason === 'inactivity') {
      localStorage.setItem(INACTIVITY_LOGOUT_AT_KEY, String(Date.now()));
      sessionStorage.setItem(LOGOUT_REASON_SESSION_KEY, 'inactivity');
      setLogoutReason('inactivity');
    } else {
      localStorage.removeItem(INACTIVITY_LOGOUT_AT_KEY);
      sessionStorage.removeItem(LOGOUT_REASON_SESSION_KEY);
      setLogoutReason(null);
    }

    setIsLoggedIn(false);
    setCurrentUser(null);

    const supabase = getSupabaseClient();
    if (supabase) {
      try {
        await supabase.auth.signOut();
      } catch (e) {
        console.warn('Lỗi đăng xuất Supabase:', e);
      }
    }
  }, []);

  // ================= TỰ ĐỘNG ĐĂNG XUẤT SAU 30 PHÚT KHÔNG THAO TÁC =================
  const hasActiveSession = Boolean(isLoggedIn && currentUser?.email);

  useEffect(() => {
    if (!hasActiveSession) return undefined;

    let timeoutId = null;

    const getLatestActivity = () => {
      const stored = Number(localStorage.getItem(LAST_ACTIVITY_STORAGE_KEY));
      if (Number.isFinite(stored) && stored > 0) {
        return Math.max(lastActivityRef.current, stored);
      }
      return lastActivityRef.current;
    };

    const initialStored = Number(localStorage.getItem(LAST_ACTIVITY_STORAGE_KEY));
    const nowInit = Date.now();
    if (Number.isFinite(initialStored) && initialStored > 0) {
      lastActivityRef.current = initialStored;
    } else {
      lastActivityRef.current = nowInit;
      lastStorageWriteRef.current = nowInit;
      localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(nowInit));
    }

    const scheduleExactTimeout = () => {
      if (timeoutId) {
        clearTimeout(timeoutId);
        timeoutId = null;
      }
      const elapsed = Date.now() - getLatestActivity();
      const delayMs = elapsed >= INACTIVITY_TIMEOUT_MS ? 0 : (INACTIVITY_TIMEOUT_MS - elapsed + 50);
      timeoutId = setTimeout(() => {
        if (!localStorage.getItem(AUTH_SESSION_STORAGE_KEY)) return;
        if (Date.now() - getLatestActivity() >= INACTIVITY_TIMEOUT_MS) {
          logout({ reason: 'inactivity' });
        } else {
          scheduleExactTimeout();
        }
      }, delayMs);
    };

    const checkInactivityNow = () => {
      if (!localStorage.getItem(AUTH_SESSION_STORAGE_KEY)) return;
      if (Date.now() - getLatestActivity() >= INACTIVITY_TIMEOUT_MS) {
        logout({ reason: 'inactivity' });
      } else {
        scheduleExactTimeout();
      }
    };

    const handleUserActivity = () => {
      const now = Date.now();
      const latest = getLatestActivity();
      // Nếu máy ngủ (sleep) hoặc treo quá 30 phút rồi mới thao tác lại -> đăng xuất ngay
      if (now - latest >= INACTIVITY_TIMEOUT_MS) {
        logout({ reason: 'inactivity' });
        return;
      }

      lastActivityRef.current = now;
      if (now - lastStorageWriteRef.current >= ACTIVITY_WRITE_THROTTLE_MS) {
        lastStorageWriteRef.current = now;
        localStorage.setItem(LAST_ACTIVITY_STORAGE_KEY, String(now));
        scheduleExactTimeout();
      }
    };

    const handleVisibilityOrFocus = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        checkInactivityNow();
      }
    };

    const handleStorageChange = (e) => {
      if (e.key === AUTH_SESSION_STORAGE_KEY && !e.newValue) {
        lastActivityRef.current = 0;
        lastStorageWriteRef.current = 0;
        const inactivityLogoutAt = Number(localStorage.getItem(INACTIVITY_LOGOUT_AT_KEY) || 0);
        if (inactivityLogoutAt > 0 && Date.now() - inactivityLogoutAt < 15000) {
          sessionStorage.setItem(LOGOUT_REASON_SESSION_KEY, 'inactivity');
          setLogoutReason('inactivity');
        }
        setIsLoggedIn(false);
        setCurrentUser(null);
      } else if (e.key === LAST_ACTIVITY_STORAGE_KEY && e.newValue) {
        const updated = Number(e.newValue);
        if (Number.isFinite(updated) && updated > lastActivityRef.current) {
          lastActivityRef.current = updated;
          scheduleExactTimeout();
        }
      }
    };

    scheduleExactTimeout();
    const intervalId = setInterval(checkInactivityNow, INACTIVITY_CHECK_INTERVAL_MS);

    const listenerOptions = { capture: true, passive: true };
    USER_ACTIVITY_EVENTS.forEach((evt) => {
      window.addEventListener(evt, handleUserActivity, listenerOptions);
    });
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    window.addEventListener('focus', handleVisibilityOrFocus);
    window.addEventListener('storage', handleStorageChange);

    return () => {
      if (timeoutId) clearTimeout(timeoutId);
      clearInterval(intervalId);
      USER_ACTIVITY_EVENTS.forEach((evt) => {
        window.removeEventListener(evt, handleUserActivity, listenerOptions);
      });
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      window.removeEventListener('storage', handleStorageChange);
    };
  }, [hasActiveSession, logout]);

  // ================= DÀNH CHO SUPER ADMIN: QUẢN LÝ TÀI KHOẢN PHÒNG BAN =================
  
  // 1. Tạo tài khoản mới cho Quản lý phòng ban
  const createUserAccount = async ({
    email,
    name,
    phone,
    departmentId,
    departmentName,
    initialPassword = 'Truong@2026',
    permissions = DEFAULT_PERMISSIONS
  }) => {
    const cleanEmail = cleanText(email).toLowerCase();
    if (!cleanEmail) throw new Error('Vui lòng nhập địa chỉ Email.');
    if (!departmentId || !departmentName) throw new Error('Vui lòng chọn Phòng / Ban phụ trách.');

    // Kiểm tra email trùng
    if (userAccounts.some(u => u.email?.toLowerCase() === cleanEmail)) {
      throw new Error(`Email "${cleanEmail}" đã tồn tại trong danh sách người dùng.`);
    }

    const newAccount = {
      id: `usr-${Date.now()}`,
      email: cleanEmail,
      name: cleanText(name) || `Quản lý ${departmentName}`,
      phone: cleanText(phone),
      departmentId,
      departmentName,
      role: 'QUAN_LY_PHONG',
      isSuperAdmin: false,
      permissions: { ...permissions },
      password: initialPassword,
      initialPassword,
      status: 'active',
      forcePasswordChange: true, // Bắt buộc đổi mật khẩu lần đầu
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };

    const nextAccounts = [newAccount, ...userAccounts];
    setUserAccounts(nextAccounts);
    localStorage.setItem('qlts_user_accounts', JSON.stringify(nextAccounts));

    // Đẩy ngay lập tức lên Supabase Cloud app_database (id='user_accounts')
    try {
      await pushUserAccountsToSupabase(nextAccounts);
      console.log('[Supabase Cloud] Đã đồng bộ tài khoản mới lên đám mây thành công:', cleanEmail);
    } catch (cloudErr) {
      console.error('[Supabase Cloud] Lỗi đồng bộ tài khoản mới lên đám mây:', cloudErr);
    }

    // Đăng ký tài khoản trên Supabase Auth và user_profiles nếu online
    const supabase = getSupabaseClient();
    if (supabase) {
      isCreatingAccountRef.current = true;
      try {
        const { data: authData } = await supabase.auth.signUp({
          email: cleanEmail,
          password: initialPassword,
          options: {
            data: { full_name: newAccount.name, department_id: departmentId }
          }
        });

        const authId = authData?.user?.id;

        // Lưu vào bảng public.user_profiles nếu bảng này tồn tại
        await supabase.from('user_profiles').upsert({
          auth_id: authId,
          email: cleanEmail,
          full_name: newAccount.name,
          phone: newAccount.phone,
          department_id: departmentId,
          department_name: departmentName,
          role: 'QUAN_LY_PHONG',
          is_super_admin: false,
          permissions: newAccount.permissions,
          is_active: true,
          force_password_change: true
        });
      } catch (err) {
        console.warn('[Supabase] Dự phòng user_profiles (tiếp tục qua app_database):', err.message);
      } finally {
        isCreatingAccountRef.current = false;
      }
    }

    return newAccount;
  };

  // 2. Cập nhật quyền hạn cho tài khoản
  const updateUserPermissions = async (userId, newPermissions) => {
    let affectedEmail = null;
    const nextAccounts = userAccounts.map(u => {
      if (u.id === userId || u.email === userId) {
        affectedEmail = u.email;
        return { 
          ...u, 
          permissions: { ...newPermissions },
          updatedAt: new Date().toISOString()
        };
      }
      return u;
    });

    setUserAccounts(nextAccounts);
    localStorage.setItem('qlts_user_accounts', JSON.stringify(nextAccounts));

    // Nếu là tài khoản đang đăng nhập, cập nhật ngay lập tức
    if (currentUser && (currentUser.id === userId || currentUser.email === userId || currentUser.email === affectedEmail)) {
      setCurrentUser(curr => ({ ...curr, permissions: { ...newPermissions } }));
    }

    // Đồng bộ tức thì lên Supabase Cloud
    try {
      await pushUserAccountsToSupabase(nextAccounts);
    } catch (e) {
      console.warn('[Supabase Cloud] Lỗi cập nhật quyền lên cloud:', e);
    }

    const supabase = getSupabaseClient();
    if (supabase) {
      try {
        await supabase
          .from('user_profiles')
          .update({ permissions: newPermissions, updated_at: new Date().toISOString() })
          .or(`id.eq.${userId},email.eq.${userId}`);
      } catch (e) {
        console.warn('[Supabase] Không thể cập nhật quyền user_profiles online:', e.message);
      }
    }
  };

  // 3. Đặt lại mật khẩu tài khoản
  const resetUserPassword = async (userId, newPassword = 'Truong@2026') => {
    const nextAccounts = userAccounts.map(u => {
      if (u.id === userId || u.email === userId) {
        return {
          ...u,
          password: newPassword,
          initialPassword: newPassword,
          forcePasswordChange: true,
          updatedAt: new Date().toISOString()
        };
      }
      return u;
    });

    setUserAccounts(nextAccounts);
    localStorage.setItem('qlts_user_accounts', JSON.stringify(nextAccounts));

    // Đồng bộ tức thì lên Supabase Cloud
    try {
      await pushUserAccountsToSupabase(nextAccounts);
    } catch (e) {
      console.warn('[Supabase Cloud] Lỗi reset mật khẩu lên cloud:', e);
    }

    const supabase = getSupabaseClient();
    if (supabase) {
      try {
        await supabase
          .from('user_profiles')
          .update({ force_password_change: true, updated_at: new Date().toISOString() })
          .or(`id.eq.${userId},email.eq.${userId}`);
      } catch (e) {
        console.warn('[Supabase] Không thể reset mật khẩu user_profiles online:', e.message);
      }
    }
  };

  // 4. Khóa / Mở khóa tài khoản
  const toggleUserStatus = async (userId) => {
    let newStatus = 'active';
    const nextAccounts = userAccounts.map(u => {
      if (u.id === userId || u.email === userId) {
        if (u.isSuperAdmin || u.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()) {
          throw new Error('Không thể khóa tài khoản Super Admin tối cao!');
        }
        newStatus = u.status === 'active' ? 'locked' : 'active';
        return { ...u, status: newStatus, updatedAt: new Date().toISOString() };
      }
      return u;
    });

    setUserAccounts(nextAccounts);
    localStorage.setItem('qlts_user_accounts', JSON.stringify(nextAccounts));

    // Đồng bộ tức thì lên Supabase Cloud
    try {
      await pushUserAccountsToSupabase(nextAccounts);
    } catch (e) {
      console.warn('[Supabase Cloud] Lỗi cập nhật trạng thái user lên cloud:', e);
    }

    const supabase = getSupabaseClient();
    if (supabase) {
      try {
        await supabase
          .from('user_profiles')
          .update({ is_active: newStatus === 'active', updated_at: new Date().toISOString() })
          .or(`id.eq.${userId},email.eq.${userId}`);
      } catch (e) {
        console.warn('[Supabase] Không thể cập nhật trạng thái user_profiles online:', e.message);
      }
    }
  };

  // 5. Xóa tài khoản
  const deleteUserAccount = async (userId) => {
    const target = userAccounts.find(u => u.id === userId || u.email === userId);
    if (target?.isSuperAdmin || target?.email?.toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase()) {
      throw new Error('Không thể xóa tài khoản Super Admin tối cao!');
    }

    const nextAccounts = userAccounts.filter(u => u.id !== userId && u.email !== userId);
    setUserAccounts(nextAccounts);
    localStorage.setItem('qlts_user_accounts', JSON.stringify(nextAccounts));

    // Đồng bộ tức thì lên Supabase Cloud
    try {
      await pushUserAccountsToSupabase(nextAccounts);
    } catch (e) {
      console.warn('[Supabase Cloud] Lỗi xóa user khỏi cloud:', e);
    }

    const supabase = getSupabaseClient();
    if (supabase) {
      try {
        await supabase
          .from('user_profiles')
          .delete()
          .or(`id.eq.${userId},email.eq.${userId}`);
      } catch (e) {
        console.warn('[Supabase] Không thể xóa user_profiles online:', e.message);
      }
    }
  };

  // 6. Đồng bộ ID & Tên phòng/ban trên tài khoản khi đổi tên hoặc gộp phòng ban
  const syncDepartmentInUserAccounts = async (absorbedDeptIds = [], targetDeptId = '', targetDeptName = '') => {
    const idSet = new Set((Array.isArray(absorbedDeptIds) ? absorbedDeptIds : [absorbedDeptIds]).map(x => cleanText(x).toLowerCase()).filter(Boolean));
    const cleanTargetId = cleanText(targetDeptId);
    const cleanTargetName = cleanText(targetDeptName);
    if (idSet.size === 0 || !cleanTargetId || !cleanTargetName) return;

    const affectedEmails = [];
    let changed = false;
    const nextAccounts = userAccounts.map(u => {
      if (!u || u.isSuperAdmin || u.departmentId === 'ALL') return u;
      const uDeptIdLow = cleanText(u.departmentId).toLowerCase();
      if (!uDeptIdLow || !idSet.has(uDeptIdLow)) return u;
      if (cleanText(u.departmentId) === cleanTargetId && cleanText(u.departmentName) === cleanTargetName) return u;
      changed = true;
      if (u.email) affectedEmails.push(u.email);
      return {
        ...u,
        departmentId: cleanTargetId,
        departmentName: cleanTargetName,
        updatedAt: new Date().toISOString()
      };
    });

    if (!changed) return;

    setUserAccounts(nextAccounts);
    localStorage.setItem('qlts_user_accounts', JSON.stringify(nextAccounts));

    try {
      await pushUserAccountsToSupabase(nextAccounts);
    } catch (e) {
      console.warn('[Supabase Cloud] Lỗi đồng bộ phòng ban tài khoản lên cloud:', e);
    }

    const supabase = getSupabaseClient();
    if (supabase && affectedEmails.length > 0) {
      try {
        await supabase
          .from('user_profiles')
          .update({
            department_id: cleanTargetId,
            department_name: cleanTargetName,
            updated_at: new Date().toISOString()
          })
          .in('email', affectedEmails);
      } catch (e) {
        console.warn('[Supabase] Không thể đồng bộ phòng ban user_profiles online:', e.message);
      }
    }
  };

  // ================= TÍNH TOÁN BỘ QUYỀN HẠN THỐNG NHẤT =================
  const isSuperAdmin = useMemo(() => {
    if (!isLoggedIn || !currentUser) return false;
    const emailLower = currentUser?.email?.toLowerCase() || '';
    return Boolean(
      currentUser?.isSuperAdmin || 
      emailLower === SUPER_ADMIN_EMAIL.toLowerCase() ||
      emailLower === 'admin@truong.edu.vn' ||
      emailLower === 'admin@donvi.vn' ||
      currentUser?.role === 'SUPER_ADMIN' ||
      currentUser?.role === 'ADMIN' ||
      currentUser?.department === 'ALL' ||
      currentUser?.departmentId === 'ALL'
    );
  }, [isLoggedIn, currentUser]);

  const permissions = useMemo(() => {
    if (!isLoggedIn || !currentUser) {
      return {
        isAdmin: false,
        isSuperAdmin: false,
        isDepartmentManager: false,
        departmentId: '',
        departmentName: '',
        canManageAssets: false,
        canCreateAsset: false,
        canEditAsset: false,
        canDeleteAsset: false,
        canPrintQR: false,
        canCreateInventorySlip: false,
        canExportExcel: false,
        canApproveTransfer: false,
        canApproveLiquidation: false,
        canApproveRecall: false,
        canProposeTransfer: false,
        canProposeLiquidation: false,
        canProposeRecall: false,
        canAudit: false,
        canManageUsers: false,
        canManageDepartments: false,
        canManageLocations: false,
        canAccessWarehouse: false,
        canViewWarehouse: false,
        canManageWarehouseItems: false,
        canInboundWarehouse: false,
        canOutboundWarehouse: false,
        canReportWarehouse: false
      };
    }

    const userPerms = currentUser?.permissions || {};
    const canViewWarehouse = isSuperAdmin || Boolean(userPerms.warehouse_view);
    const canManageWarehouseItems = isSuperAdmin || Boolean(userPerms.warehouse_manage_items);
    const canInboundWarehouse = isSuperAdmin || Boolean(userPerms.warehouse_inbound);
    const canOutboundWarehouse = isSuperAdmin || Boolean(userPerms.warehouse_outbound);
    const canReportWarehouse = isSuperAdmin || Boolean(userPerms.warehouse_report);

    return {
      isAdmin: isSuperAdmin,
      isSuperAdmin,
      isDepartmentManager: !isSuperAdmin,
      departmentId: isSuperAdmin ? 'ALL' : (currentUser?.departmentId || ''),
      departmentName: isSuperAdmin ? 'Toàn trường' : (currentUser?.departmentName || ''),

      // Thao tác với tài sản phòng ban
      canManageAssets: isSuperAdmin || Boolean(userPerms.asset_create || userPerms.asset_edit),
      canCreateAsset: isSuperAdmin || Boolean(userPerms.asset_create),
      canEditAsset: isSuperAdmin || Boolean(userPerms.asset_edit),
      canDeleteAsset: isSuperAdmin || Boolean(userPerms.asset_delete),
      canPrintQR: isSuperAdmin || Boolean(userPerms.asset_print_qr !== false),
      canCreateInventorySlip: isSuperAdmin || Boolean(userPerms.inventory_slip_create !== false),
      canExportExcel: isSuperAdmin || Boolean(userPerms.asset_export !== false),

      // DUYỆT BIẾN ĐỘNG: DUY NHẤT SUPER ADMIN MỚI ĐƯỢC PHÊ DUYỆT
      canApproveTransfer: isSuperAdmin,
      canApproveLiquidation: isSuperAdmin,
      canApproveRecall: isSuperAdmin,

      // ĐỀ XUẤT BIẾN ĐỘNG TỪ CÁC PHÒNG BAN
      canProposeTransfer: isSuperAdmin || Boolean(userPerms.transfer_propose !== false),
      canProposeLiquidation: isSuperAdmin || Boolean(userPerms.liquidation_propose),
      canProposeRecall: isSuperAdmin || Boolean(userPerms.recall_propose),

      // KIỂM KÊ
      canAudit: isSuperAdmin || Boolean(userPerms.inventory_scan !== false),

      // CÂY PHÒNG BAN & VỊ TRÍ (4 CẤP): TÀI KHOẢN PHÒNG BAN CHỈ ĐƯỢC XEM, KHÔNG ĐƯỢC CHỈNH SỬA
      canManageUsers: isSuperAdmin,
      canManageDepartments: isSuperAdmin,
      canManageLocations: isSuperAdmin,

      // PHÂN HỆ KHO VẬT TƯ (ĐỘC LẬP)
      canAccessWarehouse: isSuperAdmin || canViewWarehouse || canManageWarehouseItems || canInboundWarehouse || canOutboundWarehouse || canReportWarehouse,
      canViewWarehouse,
      canManageWarehouseItems,
      canInboundWarehouse,
      canOutboundWarehouse,
      canReportWarehouse
    };
  }, [isLoggedIn, isSuperAdmin, currentUser]);

  return (
    <AuthContext.Provider value={{
      currentUser,
      isLoggedIn,
      isSuperAdmin,
      permissions,
      userAccounts,
      isSyncingUsers,
      lastUserSyncTime,
      logoutReason,
      clearLogoutReason,
      // Synchronization Actions
      syncUserAccountsNow: syncUserAccountsWithCloud,
      // Authentication Actions
      loginWithPassword,
      changePassword,
      logout,
      // Super Admin User Management Actions
      createUserAccount,
      updateUserPermissions,
      resetUserPassword,
      toggleUserStatus,
      deleteUserAccount,
      syncDepartmentInUserAccounts
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
