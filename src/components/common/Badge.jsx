// src/components/common/Badge.jsx
import React from 'react';
import {
  CheckCircle,
  Clock,
  AlertTriangle,
  XCircle,
  RefreshCw,
  Package,
  Archive,
  HelpCircle,
  ShieldCheck,
  Tag,
  Wrench,
  ArrowLeftRight,
  User
} from 'lucide-react';
import { cleanText, removeVietnameseDiacritics, canonicalAssetCategory, UNCLASSIFIED_CATEGORY_LABEL } from '../../utils/normalize';

const CONDITION_PRESETS = {
  'Không sử dụng được': {
    badgeClass: 'badge-danger',
    Icon: XCircle,
    label: 'Không sử dụng được',
    style: { background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5', fontWeight: 600, whiteSpace: 'nowrap' }
  },
  'Hỏng nặng': {
    badgeClass: 'badge-danger',
    Icon: AlertTriangle,
    label: 'Hỏng nặng',
    style: { background: '#fee2e2', color: '#b91c1c', border: '1px solid #fca5a5', fontWeight: 600, whiteSpace: 'nowrap' }
  },
  'Hỏng nhẹ': {
    badgeClass: 'badge-warning',
    Icon: AlertTriangle,
    label: 'Hỏng nhẹ',
    style: { background: '#fef3c7', color: '#b45309', border: '1px solid #fcd34d', fontWeight: 600, whiteSpace: 'nowrap' }
  },
  'Khá': {
    badgeClass: 'badge-info',
    Icon: CheckCircle,
    label: 'Khá',
    style: { background: '#e0f2fe', color: '#0369a1', border: '1px solid #7dd3fc', fontWeight: 600, whiteSpace: 'nowrap' }
  },
  'Tốt': {
    badgeClass: 'badge-success',
    Icon: ShieldCheck,
    label: 'Tốt',
    style: { background: '#dcfce7', color: '#15803d', border: '1px solid #86efac', fontWeight: 600, whiteSpace: 'nowrap' }
  }
};

const STATUS_PRESETS = {
  'Đang sử dụng': {
    badgeClass: 'badge-success',
    Icon: CheckCircle,
    label: 'Đang sử dụng',
    style: {
      background: '#dcfce7',
      color: '#15803d',
      border: '1px solid #86efac',
      fontWeight: 600,
      whiteSpace: 'nowrap'
    }
  },
  'Trong kho': {
    badgeClass: 'badge-info',
    Icon: Package,
    label: 'Trong kho',
    style: {
      background: '#e0f2fe',
      color: '#0369a1',
      border: '1px solid #7dd3fc',
      fontWeight: 600,
      whiteSpace: 'nowrap'
    }
  },
  'Điều chuyển': {
    badgeClass: 'badge-warning',
    Icon: RefreshCw,
    label: 'Điều chuyển',
    style: {
      background: '#ede9fe',
      color: '#6d28d9',
      border: '1px solid #c4b5fd',
      fontWeight: 600,
      whiteSpace: 'nowrap'
    }
  },
  'Chờ thanh lý': {
    badgeClass: 'badge-warning',
    Icon: Clock,
    label: 'Chờ thanh lý',
    style: {
      background: '#fef3c7',
      color: '#b45309',
      border: '1px solid #fcd34d',
      fontWeight: 600,
      whiteSpace: 'nowrap'
    }
  },
  'Đã thanh lý': {
    badgeClass: 'badge-secondary',
    Icon: Archive,
    label: 'Đã thanh lý',
    style: {
      background: '#f3e8ff',
      color: '#7e22ce',
      border: '1px solid #d8b4fe',
      fontWeight: 600,
      whiteSpace: 'nowrap'
    }
  },
  'Đã thu hồi': {
    badgeClass: 'badge-info',
    Icon: Package,
    label: 'Đã thu hồi',
    style: {
      background: '#ccfbf1',
      color: '#0f766e',
      border: '1px solid #5eead4',
      fontWeight: 600,
      whiteSpace: 'nowrap'
    }
  },
  'Mất': {
    badgeClass: 'badge-danger',
    Icon: XCircle,
    label: 'Mất',
    style: {
      background: '#fee2e2',
      color: '#b91c1c',
      border: '1px solid #fca5a5',
      fontWeight: 600,
      whiteSpace: 'nowrap'
    }
  }
};

export function resolveConditionStyle(condition) {
  if (typeof condition === 'string' && CONDITION_PRESETS[condition]) {
    return CONDITION_PRESETS[condition];
  }

  const cleaned = cleanText(condition);
  if (CONDITION_PRESETS[cleaned]) {
    return CONDITION_PRESETS[cleaned];
  }

  const lower = cleaned.toLowerCase();
  const noDau = removeVietnameseDiacritics(lower);

  if (lower.includes('không sử dụng được') || noDau.includes('khong su dung duoc')) {
    return CONDITION_PRESETS['Không sử dụng được'];
  }
  if (lower.includes('hỏng nặng') || noDau.includes('hong nang')) {
    return CONDITION_PRESETS['Hỏng nặng'];
  }
  if (lower.includes('hỏng nhẹ') || noDau.includes('hong nhe')) {
    return CONDITION_PRESETS['Hỏng nhẹ'];
  }
  if (lower.includes('khá') || noDau.includes('kha')) {
    return CONDITION_PRESETS['Khá'];
  }
  if (lower.includes('tốt') || noDau.includes('tot')) {
    return CONDITION_PRESETS['Tốt'];
  }

  return {
    badgeClass: 'badge-info',
    Icon: HelpCircle,
    label: cleaned || 'Chưa rõ',
    style: { background: '#e0f2fe', color: '#0369a1', border: '1px solid #bae6fd', fontWeight: 600, whiteSpace: 'nowrap' }
  };
}

export function resolveStatusStyle(status) {
  if (typeof status === 'string' && STATUS_PRESETS[status]) {
    return STATUS_PRESETS[status];
  }

  const cleaned = cleanText(status);
  if (STATUS_PRESETS[cleaned]) {
    return STATUS_PRESETS[cleaned];
  }

  const lower = cleaned.toLowerCase();
  const noDau = removeVietnameseDiacritics(lower);

  // 1. Đang sử dụng / Sử dụng / Hoạt động / Sẵn sàng -> XANH LÁ (badge-success)
  if (
    lower.includes('đang sử dụng') ||
    lower.includes('su dung') ||
    noDau.includes('su dung') ||
    noDau.includes('dang dung') ||
    noDau.includes('hoat dong') ||
    noDau.includes('san sang') ||
    noDau.includes('binh thuong') ||
    noDau.includes('cap phat')
  ) {
    return STATUS_PRESETS['Đang sử dụng'];
  }

  // 2. Trong kho / Lưu kho / Dự trữ -> XANH DƯƠNG (badge-info)
  if (lower.includes('kho') || noDau.includes('kho') || noDau.includes('du tru') || noDau.includes('moi')) {
    return STATUS_PRESETS['Trong kho'];
  }

  // 3. Điều chuyển / Luân chuyển -> TÍM / VÀNG (badge-warning)
  if (lower.includes('chuyển') || noDau.includes('chuyen')) {
    return STATUS_PRESETS['Điều chuyển'];
  }

  // 4. Chờ thanh lý / Đề nghị thanh lý -> VÀNG CAM (badge-warning)
  if (
    lower.includes('chờ') ||
    noDau.includes('cho thanh ly') ||
    noDau.includes('de nghi thanh ly') ||
    noDau.includes('cho duyet')
  ) {
    return STATUS_PRESETS['Chờ thanh lý'];
  }

  // 5. Đã thanh lý / Thanh lý -> TÍM SLATE CAO CẤP (KHÔNG ĐỂ XÁM MẤT MÀU)
  if (lower.includes('thanh lý') || noDau.includes('thanh ly')) {
    return STATUS_PRESETS['Đã thanh lý'];
  }

  // 6. Đã thu hồi / Thu hồi -> XANH TEAL
  if (lower.includes('thu hồi') || noDau.includes('thu hoi')) {
    return STATUS_PRESETS['Đã thu hồi'];
  }

  // 7. Mất / Hỏng / Sự cố -> ĐỎ (badge-danger)
  if (
    lower.includes('mất') ||
    noDau.includes('mat') ||
    lower.includes('hỏng') ||
    noDau.includes('hong') ||
    noDau.includes('su co') ||
    noDau.includes('that lac')
  ) {
    return STATUS_PRESETS['Mất'];
  }

  // 8. Bất kỳ trạng thái tùy chỉnh khác -> DÙNG MÀU XANH INDIGO RỰC RỠ
  return {
    badgeClass: 'badge-info',
    Icon: Tag,
    label: cleaned || 'Khác',
    style: {
      background: '#eff6ff',
      color: '#1d4ed8',
      border: '1px solid #bfdbfe',
      fontWeight: 600,
      whiteSpace: 'nowrap'
    }
  };
}

export const ConditionBadge = React.memo(function ConditionBadge({ condition }) {
  const { badgeClass, Icon, label, style } = resolveConditionStyle(condition);

  return (
    <span className={`badge ${badgeClass}`} style={style}>
      <Icon size={13} />
      {label}
    </span>
  );
});

export const StatusBadge = React.memo(function StatusBadge({ status }) {
  const { badgeClass, Icon, label, style } = resolveStatusStyle(status);

  return (
    <span className={`badge ${badgeClass}`} style={style}>
      <Icon size={13} />
      {label}
    </span>
  );
});

const ASSET_CATEGORY_PRESETS = {
  'Công cụ dụng cụ': {
    Icon: Wrench,
    label: 'Công cụ dụng cụ',
    style: {
      background: '#ecfeff',
      color: '#0e7490',
      border: '1px solid #67e8f9',
      fontWeight: 600,
      whiteSpace: 'nowrap'
    }
  },
  'Tài sản hay điều chuyển': {
    Icon: ArrowLeftRight,
    label: 'Tài sản hay điều chuyển',
    style: {
      background: '#f5f3ff',
      color: '#6d28d9',
      border: '1px solid #c4b5fd',
      fontWeight: 600,
      whiteSpace: 'nowrap'
    }
  },
  'Tài sản cá nhân': {
    Icon: User,
    label: 'Tài sản cá nhân',
    style: {
      background: '#fdf2f8',
      color: '#be185d',
      border: '1px solid #f9a8d4',
      fontWeight: 600,
      whiteSpace: 'nowrap'
    }
  }
};

export function resolveAssetCategoryStyle(category) {
  const canonical = canonicalAssetCategory(category);
  if (canonical && ASSET_CATEGORY_PRESETS[canonical]) {
    return ASSET_CATEGORY_PRESETS[canonical];
  }
  return {
    Icon: Tag,
    label: UNCLASSIFIED_CATEGORY_LABEL,
    style: {
      background: '#f8fafc',
      color: '#64748b',
      border: '1px dashed #cbd5e1',
      fontWeight: 600,
      whiteSpace: 'nowrap'
    }
  };
}

export const AssetCategoryBadge = React.memo(function AssetCategoryBadge({ category }) {
  const { Icon, label, style } = resolveAssetCategoryStyle(category);

  return (
    <span className="badge" style={style}>
      <Icon size={13} />
      {label}
    </span>
  );
});
