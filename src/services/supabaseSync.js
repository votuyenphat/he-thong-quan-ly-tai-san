// src/services/supabaseSync.js
import { getSupabaseClient, getSupabaseConfig } from './supabaseClient';

export class SyncConflictError extends Error {
  constructor(serverLastUpdated, message = 'Dữ liệu trên Cloud vừa được cập nhật từ thiết bị khác.') {
    super(message);
    this.name = 'SyncConflictError';
    this.code = 'SYNC_CONFLICT';
    this.serverLastUpdated = Number(serverLastUpdated) || 0;
  }
}

/**
 * Kiểm tra xem Supabase đã được cấu hình hay chưa
 */
export function isSupabaseEnabled() {
  return getSupabaseConfig().isConfigured;
}

/**
 * Tải toàn bộ dữ liệu từ bảng app_database trên Supabase
 */
export async function fetchDataFromSupabase() {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase chưa được cấu hình');
  }

  const { data, error } = await client
    .from('app_database')
    .select('data, last_updated')
    .eq('id', 'main')
    .maybeSingle();

  if (error) {
    throw new Error(error.message);
  }

  if (!data || !data.data) {
    return null;
  }

  return {
    ...data.data,
    lastUpdated: data.last_updated || data.data.lastUpdated || Date.now()
  };
}

/**
 * Đẩy toàn bộ dữ liệu lên Supabase với cơ chế khóa chống ghi đè (Optimistic Locking):
 * - Nếu truyền expectedLastUpdated (và force !== true): chỉ cập nhật nếu last_updated trên Server vẫn khớp.
 * - Nếu Server đã có bản mới hơn từ thiết bị khác -> ném SyncConflictError, KHÔNG ghi đè.
 */
export async function pushDataToSupabase(payload, options = {}) {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase chưa được cấu hình');
  }

  const { expectedLastUpdated = null, force = false } = options;
  const lastUpdated = payload.lastUpdated || Date.now();
  const dbRecord = {
    data: payload,
    last_updated: lastUpdated,
    updated_at: new Date().toISOString()
  };

  if (!force && expectedLastUpdated && Number(expectedLastUpdated) > 0) {
    const { data: updatedRows, error: updateErr } = await client
      .from('app_database')
      .update(dbRecord)
      .eq('id', 'main')
      .eq('last_updated', Number(expectedLastUpdated))
      .select('id, last_updated');

    if (updateErr) {
      throw new Error(`Lỗi cập nhật Supabase: ${updateErr.message}`);
    }

    if (Array.isArray(updatedRows) && updatedRows.length > 0) {
      return {
        status: 'ok',
        lastUpdated: Number(updatedRows[0].last_updated) || lastUpdated
      };
    }

    // Không có dòng nào khớp (id='main' chưa tồn tại hoặc đã bị thiết bị khác cập nhật trước)
    const { data: existing, error: checkErr } = await client
      .from('app_database')
      .select('id, last_updated')
      .eq('id', 'main')
      .maybeSingle();

    if (checkErr) {
      throw new Error(`Lỗi kiểm tra phiên bản Supabase: ${checkErr.message}`);
    }

    if (existing) {
      throw new SyncConflictError(existing.last_updated);
    }
  }

  // Fallback khi force=true hoặc bản ghi id='main' chưa tồn tại
  const { data: patchedRows, error: patchErr } = await client
    .from('app_database')
    .update(dbRecord)
    .eq('id', 'main')
    .select('id, last_updated');

  if (patchErr) {
    throw new Error(`Lỗi cập nhật Supabase: ${patchErr.message}`);
  }

  if (Array.isArray(patchedRows) && patchedRows.length > 0) {
    return {
      status: 'ok',
      lastUpdated: Number(patchedRows[0].last_updated) || lastUpdated
    };
  }

  const { error: upsertErr } = await client
    .from('app_database')
    .upsert({ id: 'main', ...dbRecord }, { onConflict: 'id' });

  if (upsertErr) {
    throw new Error(`Lỗi cập nhật Supabase: ${upsertErr.message}`);
  }

  return {
    status: 'ok',
    lastUpdated
  };
}

/**
 * Tự động tạo bản sao lưu dự phòng mỗi ngày 1 lần trên Supabase (backup_YYYY-MM-DD),
 * chỉ giữ tối đa maxKeepDays bản gần nhất, chạy nền không chặn thao tác người dùng.
 */
export async function ensureDailySupabaseBackup(serverData, maxKeepDays = 7) {
  const client = getSupabaseClient();
  if (!client || !serverData || !Array.isArray(serverData.assets) || serverData.assets.length === 0) {
    return;
  }

  try {
    const now = new Date();
    const vnParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Ho_Chi_Minh',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(now);
    const backupId = `backup_${vnParts}`;

    const { data: existing, error: checkErr } = await client
      .from('app_database')
      .select('id')
      .eq('id', backupId)
      .maybeSingle();

    if (checkErr || existing) return;

    const nowTs = Date.now();
    const { error: insertErr } = await client
      .from('app_database')
      .upsert(
        {
          id: backupId,
          data: serverData,
          last_updated: nowTs,
          updated_at: new Date(nowTs).toISOString()
        },
        { onConflict: 'id' }
      );

    if (insertErr) {
      console.warn('[Supabase Backup] Không thể tạo bản sao lưu ngày:', insertErr.message);
      return;
    }

    // Dọn bớt các bản backup cũ hơn maxKeepDays
    const { data: allBackups } = await client
      .from('app_database')
      .select('id')
      .like('id', 'backup_%');

    if (Array.isArray(allBackups) && allBackups.length > maxKeepDays) {
      const sortedIds = allBackups
        .map(b => b.id)
        .filter(id => /^backup_\d{4}-\d{2}-\d{2}$/.test(id))
        .sort()
        .reverse();
      const toDelete = sortedIds.slice(maxKeepDays);
      if (toDelete.length > 0) {
        await client.from('app_database').delete().in('id', toDelete);
      }
    }
  } catch (err) {
    console.warn('[Supabase Backup] Ngoại lệ khi sao lưu tự động:', err?.message || err);
  }
}

/**
 * Đăng ký lắng nghe sự kiện đồng bộ thời gian thực (Realtime WebSocket)
 * Khi có bất kỳ thiết bị nào (điện thoại, máy tính khác) cập nhật dữ liệu,
 * hàm callback onDataReceived sẽ được gọi ngay lập tức (< 200ms).
 */
export function subscribeToSupabaseRealtime(onDataReceived, onStatusChange) {
  const client = getSupabaseClient();
  if (!client) return () => {};

  const channelName = `realtime_db_${Date.now()}`;
  const channel = client.channel(channelName);

  channel
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'app_database',
        filter: 'id=eq.main'
      },
      async (payload) => {
        if (payload.new && payload.new.data) {
          const remoteData = {
            ...payload.new.data,
            lastUpdated: payload.new.last_updated || Date.now()
          };
          onDataReceived(remoteData);
        } else if (payload.new && payload.new.last_updated) {
          // Trường hợp payload Realtime không kèm JSONB lớn -> chủ động tải bản mới nhất
          try {
            const fresh = await fetchDataFromSupabase();
            if (fresh) onDataReceived(fresh);
          } catch (err) {
            console.warn('[Supabase Realtime] Lỗi tải dữ liệu sau thông báo:', err?.message || err);
          }
        }
      }
    )
    .subscribe((status) => {
      if (onStatusChange) {
        onStatusChange(status);
      }
    });

  return () => {
    try {
      client.removeChannel(channel);
    } catch (err) {
      console.warn('[Supabase Realtime] Lỗi khi hủy channel:', err);
    }
  };
}

/**
 * Tải danh sách user_accounts từ bảng app_database trên Supabase (id='user_accounts')
 */
export async function fetchUserAccountsFromSupabase() {
  const client = getSupabaseClient();
  if (!client) return null;

  try {
    const { data, error } = await client
      .from('app_database')
      .select('data, last_updated')
      .eq('id', 'user_accounts')
      .maybeSingle();

    if (error) {
      console.warn('[Supabase] Lỗi tải user_accounts:', error);
      return null;
    }

    if (!data || !data.data || !Array.isArray(data.data.accounts)) {
      return null;
    }

    return {
      accounts: data.data.accounts,
      lastUpdated: data.last_updated || data.data.lastUpdated || Date.now()
    };
  } catch (err) {
    console.warn('[Supabase] fetchUserAccountsFromSupabase ngoại lệ:', err);
    return null;
  }
}

/**
 * Đẩy danh sách user_accounts lên Supabase (Upsert vào bản ghi id='user_accounts')
 */
export async function pushUserAccountsToSupabase(accounts) {
  const client = getSupabaseClient();
  if (!client) return { status: 'skipped', reason: 'Supabase client not ready' };

  try {
    const now = Date.now();
    const dbRecord = {
      id: 'user_accounts',
      data: {
        accounts: accounts,
        lastUpdated: now
      },
      last_updated: now,
      updated_at: new Date().toISOString()
    };

    const { error } = await client
      .from('app_database')
      .upsert(dbRecord, { onConflict: 'id' });

    if (error) {
      console.error('[Supabase] Lỗi lưu user_accounts:', error);
      throw new Error(`Lỗi cập nhật user_accounts Supabase: ${error.message}`);
    }

    return { status: 'ok', lastUpdated: now };
  } catch (err) {
    console.error('[Supabase] pushUserAccountsToSupabase ngoại lệ:', err);
    throw err;
  }
}

/**
 * Đăng ký lắng nghe sự kiện Realtime thay đổi tài khoản người dùng
 */
export function subscribeToUserAccountsRealtime(onAccountsReceived, onStatusChange) {
  const client = getSupabaseClient();
  if (!client) return () => {};

  const channelName = `realtime_user_accounts_${Date.now()}`;
  const channel = client.channel(channelName);

  channel
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'app_database',
        filter: 'id=eq.user_accounts'
      },
      (payload) => {
        if (payload.new && payload.new.data && Array.isArray(payload.new.data.accounts)) {
          onAccountsReceived(payload.new.data.accounts);
        }
      }
    )
    .subscribe((status) => {
      if (onStatusChange) {
        onStatusChange(status);
      }
    });

  return () => {
    try {
      client.removeChannel(channel);
    } catch (err) {
      console.warn('[Supabase Realtime] Lỗi hủy channel user_accounts:', err);
    }
  };
}
