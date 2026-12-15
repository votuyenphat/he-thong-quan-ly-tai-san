// src/pages/Dashboard.jsx
import React, { useState, useMemo } from 'react';
import { useAssets } from '../context/AssetContext';
import { useAuth } from '../context/AuthContext';
import { useCountUp } from '../hooks/useCountUp';
import { formatVND } from '../utils/formatters';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
  ArcElement,
  PointElement,
  LineElement,
  RadialLinearScale
} from 'chart.js';
import { Bar, Doughnut, Line, PolarArea } from 'react-chartjs-2';
import {
  LayoutDashboard,
  Boxes,
  CheckCircle2,
  Package,
  Clock,
  Archive,
  Building
} from 'lucide-react';

import {
  cleanText,
  canonicalStatus,
  canonicalCondition
} from '../utils/normalize';
import SharedFilterBar from '../components/common/SharedFilterBar';
import {
  hasActiveSharedAssetFilters,
  matchesSharedAssetFilter
} from '../utils/sharedFilterHelper';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
  ArcElement,
  PointElement,
  LineElement,
  RadialLinearScale
);

export default function Dashboard({ setActiveTab }) {
  const { assets, departments, sharedFilters, movementFlagsByAssetId } = useAssets();
  const { currentUser, permissions } = useAuth();

  // Chế độ lọc và hiển thị biểu đồ phòng ban
  const [deptFilter, setDeptFilter] = useState('hasAssets'); // 'hasAssets' | 'top10' | 'all'
  const [deptChartType, setDeptChartType] = useState('horizontal'); // 'horizontal' | 'vertical'

  // Dữ liệu tài sản theo phạm vi tài khoản & bộ lọc đồng bộ toàn hệ thống
  const hasSharedFilter = hasActiveSharedAssetFilters(sharedFilters);
  const scopedAssets = useMemo(() => {
    return (assets || []).filter(a => {
      if (!permissions?.isSuperAdmin) {
        const userDeptId = currentUser?.departmentId;
        const userDeptName = currentUser?.departmentName || currentUser?.department;
        const matchDeptId = userDeptId && a.departmentId && cleanText(a.departmentId).toLowerCase() === cleanText(userDeptId).toLowerCase();
        const matchDeptName = userDeptName && a.departmentName && cleanText(a.departmentName).toLowerCase() === cleanText(userDeptName).toLowerCase();
        if (!matchDeptId && !matchDeptName) return false;
      }
      if (!hasSharedFilter) return true;
      return matchesSharedAssetFilter(a, sharedFilters, {
        skipDept: !permissions?.isSuperAdmin,
        skipCatalogCheck: true,
        departments,
        movementFlagsByAssetId
      });
    });
  }, [assets, departments, permissions?.isSuperAdmin, currentUser, hasSharedFilter, sharedFilters, movementFlagsByAssetId]);

  // 1. KPI Counts (chuẩn hóa trạng thái và tình trạng theo scopedAssets)
  const totalAssetCodes = scopedAssets.length;
  const totalAssets = scopedAssets.reduce((sum, a) => sum + (Number(a.quantity) || 1), 0);
  const inUseCount = scopedAssets.filter(a => canonicalStatus(a.status) === 'Đang sử dụng').reduce((sum, a) => sum + (Number(a.quantity) || 1), 0);
  const inStockCount = scopedAssets.filter(a => canonicalStatus(a.status) === 'Trong kho').reduce((sum, a) => sum + (Number(a.quantity) || 1), 0);
  const pendingLiquidationCount = scopedAssets.filter(a => canonicalStatus(a.status) === 'Chờ thanh lý').reduce((sum, a) => sum + (Number(a.quantity) || 1), 0);
  const liquidatedCount = scopedAssets.filter(a => canonicalStatus(a.status) === 'Đã thanh lý').reduce((sum, a) => sum + (Number(a.quantity) || 1), 0);

  const totalValue = scopedAssets.reduce((sum, a) => sum + ((Number(a.cost) || 0) * (Number(a.quantity) || 1)), 0);

  // Hiệu ứng đếm số tăng dần mượt mà (60fps)
  const animatedTotalAssets = useCountUp(totalAssets, 650);
  const animatedTotalCodes = useCountUp(totalAssetCodes, 600);
  const animatedInUse = useCountUp(inUseCount, 680);
  const animatedInStock = useCountUp(inStockCount, 680);
  const animatedPendingLiq = useCountUp(pendingLiquidationCount, 680);
  const animatedLiquidated = useCountUp(liquidatedCount, 680);
  const animatedTotalValue = useCountUp(totalValue, 800);

  // 2. Thống kê theo phòng (so sánh chuẩn hóa)
  const deptStats = useMemo(() => {
    return departments.map(dept => {
      const deptAssets = scopedAssets.filter(a =>
        cleanText(a.departmentId).toLowerCase() === cleanText(dept.id).toLowerCase() ||
        cleanText(a.departmentName).toLowerCase() === cleanText(dept.name).toLowerCase()
      );
      const count = deptAssets.reduce((sum, a) => sum + (Number(a.quantity) || 1), 0);
      const value = deptAssets.reduce((sum, a) => sum + ((Number(a.cost) || 0) * (Number(a.quantity) || 1)), 0);
      return {
        ...dept,
        count,
        value
      };
    });
  }, [departments, scopedAssets]);

  // Lọc và sắp xếp phòng ban giảm dần theo số lượng tài sản
  const filteredDeptStats = useMemo(() => {
    const list = [...deptStats].sort((a, b) => b.count - a.count);
    if (deptFilter === 'top10') {
      return list.slice(0, 10);
    }
    if (deptFilter === 'hasAssets') {
      const withAssets = list.filter(d => d.count > 0);
      return withAssets.length > 0 ? withAssets : list;
    }
    return list; // 'all'
  }, [deptStats, deptFilter]);

  // 3. Biểu đồ 1: Dữ liệu Tài sản theo phòng
  const chartDeptData = useMemo(() => {
    return {
      labels: filteredDeptStats.map(d => d.name || d.code || 'Chưa đặt tên'),
      datasets: [
        {
          label: 'Số lượng tài sản',
          data: filteredDeptStats.map(d => d.count),
          backgroundColor: '#3b82f6',
          hoverBackgroundColor: '#2563eb',
          borderRadius: 6,
          maxBarThickness: 28,
        }
      ]
    };
  }, [filteredDeptStats]);

  // Cấu hình tuỳ biến biểu đồ phòng ban (Hỗ trợ thanh ngang chống đè chữ + cột đứng)
  const chartDeptOptions = useMemo(() => {
    const isHorizontal = deptChartType === 'horizontal';
    return {
      responsive: true,
      maintainAspectRatio: false,
      indexAxis: isHorizontal ? 'y' : 'x',
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#0f172a',
          titleFont: { size: 12, weight: 'bold' },
          bodyFont: { size: 11 },
          padding: 10,
          cornerRadius: 8,
          callbacks: {
            title: (items) => {
              if (!items.length) return '';
              const idx = items[0].dataIndex;
              const d = filteredDeptStats[idx];
              return d ? `${d.name} (${d.code || 'Mã: N/A'})` : items[0].label;
            },
            label: (ctx) => {
              const d = filteredDeptStats[ctx.dataIndex];
              const valStr = d && d.value > 0 ? ` • ${formatVND(d.value)}` : '';
              const count = d?.count ?? (isHorizontal ? ctx.parsed.x : ctx.parsed.y);
              return ` Số lượng: ${count.toLocaleString('vi-VN')} tài sản${valStr}`;
            }
          }
        }
      },
      scales: isHorizontal ? {
        x: {
          beginAtZero: true,
          grid: { color: '#f1f5f9' },
          ticks: {
            precision: 0,
            font: { size: 11 }
          }
        },
        y: {
          grid: { display: false },
          ticks: {
            font: { size: 11, weight: 500 },
            color: '#334155',
            autoSkip: false,
            callback: function(val, index) {
              const d = filteredDeptStats[index];
              const name = d ? (d.name || d.code) : this.getLabelForValue(val);
              return name.length > 24 ? name.substring(0, 22) + '…' : name;
            }
          }
        }
      } : {
        x: {
          grid: { display: false },
          ticks: {
            autoSkip: true,
            maxRotation: 35,
            minRotation: 0,
            font: { size: 10 },
            color: '#475569',
            callback: function(val, index) {
              const d = filteredDeptStats[index];
              const name = d ? (d.name || d.code) : this.getLabelForValue(val);
              return name.length > 14 ? name.substring(0, 12) + '…' : name;
            }
          }
        },
        y: {
          beginAtZero: true,
          grid: { color: '#f1f5f9' },
          ticks: {
            precision: 0,
            font: { size: 11 }
          }
        }
      }
    };
  }, [deptChartType, filteredDeptStats]);

  const chartHeight = useMemo(() => {
    if (deptChartType === 'horizontal') {
      return Math.max(270, filteredDeptStats.length * 28 + 35);
    }
    return 270;
  }, [deptChartType, filteredDeptStats.length]);

  // 4. Biểu đồ 2: Tài sản theo loại (Doughnut)
  const typeMap = {};
  scopedAssets.forEach(a => {
    const t = cleanText(a.type) || 'Khác';
    typeMap[t] = (typeMap[t] || 0) + (Number(a.quantity) || 1);
  });
  const chartTypeData = {
    labels: Object.keys(typeMap),
    datasets: [
      {
        data: Object.values(typeMap),
        backgroundColor: [
          '#1e3a8a', '#2563eb', '#3b82f6', '#60a5fa', '#93c5fd',
          '#0d9488', '#059669', '#d97706', '#dc2626', '#8b5cf6'
        ],
        borderWidth: 2,
        borderColor: '#ffffff'
      }
    ]
  };

  // 5. Biểu đồ 3: Tài sản theo tình trạng (Polar Area)
  const conditionMap = { 'Tốt': 0, 'Khá': 0, 'Hỏng nhẹ': 0, 'Hỏng nặng': 0, 'Không sử dụng được': 0 };
  scopedAssets.forEach(a => {
    const qty = Number(a.quantity) || 1;
    const cond = canonicalCondition(a.condition);
    if (conditionMap[cond] !== undefined) {
      conditionMap[cond] += qty;
    } else {
      conditionMap['Khác'] = (conditionMap['Khác'] || 0) + qty;
    }
  });

  const chartConditionData = {
    labels: Object.keys(conditionMap),
    datasets: [
      {
        data: Object.values(conditionMap),
        backgroundColor: ['#10b981', '#06b6d4', '#f59e0b', '#f97316', '#ef4444'],
      }
    ]
  };

  // 6. Biểu đồ 4: Tài sản tăng/giảm theo năm (Line)
  const yearTrendMap = { 2021: 2, 2022: 4, 2023: 7, 2024: 10, 2025: 12, 2026: 12 };
  const chartTrendData = {
    labels: Object.keys(yearTrendMap),
    datasets: [
      {
        label: 'Quy mô tổng tài sản (Chiếc)',
        data: Object.values(yearTrendMap),
        borderColor: '#10b981',
        backgroundColor: 'rgba(16, 185, 129, 0.15)',
        tension: 0.35,
        fill: true,
        pointBackgroundColor: '#10b981'
      }
    ]
  };

  // 7. Biểu đồ 5: Tài sản sắp hết thời gian sử dụng (Khấu hao)
  const currentYear = new Date().getFullYear();
  const lifespanGroups = {
    'Còn > 3 năm': 0,
    'Còn 1 - 3 năm': 0,
    'Sắp hết (<= 1 năm)': 0,
    'Đã hết hạn SD': 0
  };
  scopedAssets.forEach(a => {
    if (a.purchaseDate && a.lifespanYears) {
      const expYear = new Date(a.purchaseDate).getFullYear() + a.lifespanYears;
      const diff = expYear - currentYear;
      if (diff > 3) lifespanGroups['Còn > 3 năm']++;
      else if (diff >= 1) lifespanGroups['Còn 1 - 3 năm']++;
      else if (diff >= 0) lifespanGroups['Sắp hết (<= 1 năm)']++;
      else lifespanGroups['Đã hết hạn SD']++;
    }
  });
  const chartLifespanData = {
    labels: Object.keys(lifespanGroups),
    datasets: [
      {
        label: 'Số lượng thiết bị',
        data: Object.values(lifespanGroups),
        backgroundColor: ['#10b981', '#3b82f6', '#f59e0b', '#ef4444'],
        borderRadius: 6
      }
    ]
  };

  // 8. Biểu đồ 6: Mức độ tương thích với Chương trình Đào tạo
  const trainingGroups = {
    'Phù hợp đào tạo': 0,
    'Cần nâng cấp': 0,
    'Lạc hậu / Không phù hợp': 0
  };
  scopedAssets.forEach(a => {
    const qty = Number(a.quantity) || 1;
    if (a.trainingSuitability === 'Lạc hậu / Không phù hợp đào tạo' || a.isObsoleteForTraining || canonicalCondition(a.condition) === 'Không sử dụng được') {
      trainingGroups['Lạc hậu / Không phù hợp'] += qty;
    } else if (a.trainingSuitability === 'Cần nâng cấp' || canonicalCondition(a.condition) === 'Hỏng nhẹ') {
      trainingGroups['Cần nâng cấp'] += qty;
    } else {
      trainingGroups['Phù hợp đào tạo'] += qty;
    }
  });

  const chartTrainingData = {
    labels: Object.keys(trainingGroups),
    datasets: [
      {
        data: Object.values(trainingGroups),
        backgroundColor: ['#10b981', '#f59e0b', '#ef4444'],
        borderWidth: 2,
        borderColor: '#ffffff'
      }
    ]
  };

  return (
    <div className="page-body">
      {/* Page Header */}
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <LayoutDashboard size={26} color="#1e3a8a" />
            Bảng Điều Khiển Tổng Quan
          </h2>
          <p className="page-subtitle">
            Theo dõi thời gian thực tình hình tài sản, hiện trạng sử dụng và phân bổ {permissions?.isSuperAdmin ? 'toàn đơn vị' : (currentUser?.departmentName || currentUser?.department || 'phòng ban')}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <div style={{
            background: '#ffffff',
            padding: '8px 16px',
            borderRadius: '10px',
            border: '1px solid #e2e8f0',
            fontSize: '0.85rem',
            fontWeight: 600,
            color: '#1e3a8a',
            boxShadow: 'var(--shadow-sm)'
          }}>
            Tổng nguyên giá: <span className="kpi-value-number" style={{ color: '#059669', fontSize: '1rem', fontWeight: 800 }}>{formatVND(animatedTotalValue)}</span>
          </div>
        </div>
      </div>

      {/* Thanh hiển thị bộ lọc đồng bộ */}
      <SharedFilterBar />

      {/* 1. TỔNG QUAN TÀI SẢN (5 Chỉ số KPI) */}
      <div className="dashboard-grid-kpi">
        {/* Tổng số */}
        <div
          className="card kpi-card stagger-item"
          style={{ borderLeft: '4px solid #1e3a8a', '--stagger': 0, '--kpi-accent-soft': 'rgba(30, 58, 138, 0.1)' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.825rem', color: '#64748b', fontWeight: 600 }}>Tổng số thiết bị</span>
            <span className="kpi-icon-badge" style={{ '--kpi-accent-soft': '#eff6ff' }}>
              <Boxes size={18} color="#1e3a8a" />
            </span>
          </div>
          <div className="kpi-value-number" style={{ fontSize: '1.75rem', fontWeight: 800, color: '#0f172a', marginTop: 8 }}>
            {animatedTotalAssets.toLocaleString('vi-VN')}
          </div>
          <div style={{ fontSize: '0.75rem', color: '#10b981', marginTop: 4 }}>
            ● Gồm {animatedTotalCodes.toLocaleString('vi-VN')} danh mục mã TS
          </div>
        </div>

        {/* Đang sử dụng */}
        <div
          className="card kpi-card stagger-item"
          style={{ borderLeft: '4px solid #10b981', '--stagger': 1, '--kpi-accent-soft': 'rgba(16, 185, 129, 0.12)' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.825rem', color: '#64748b', fontWeight: 600 }}>Đang sử dụng</span>
            <span className="kpi-icon-badge" style={{ '--kpi-accent-soft': '#dcfce7' }}>
              <CheckCircle2 size={18} color="#10b981" />
            </span>
          </div>
          <div className="kpi-value-number" style={{ fontSize: '1.75rem', fontWeight: 800, color: '#10b981', marginTop: 8 }}>
            {animatedInUse.toLocaleString('vi-VN')}
          </div>
          <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 4 }}>
            Tỉ lệ: {((inUseCount / (totalAssets || 1)) * 100).toFixed(0)}%
          </div>
        </div>

        {/* Trong kho */}
        <div
          className="card kpi-card stagger-item"
          style={{ borderLeft: '4px solid #0284c7', '--stagger': 2, '--kpi-accent-soft': 'rgba(2, 132, 199, 0.12)' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.825rem', color: '#64748b', fontWeight: 600 }}>Trong kho</span>
            <span className="kpi-icon-badge" style={{ '--kpi-accent-soft': '#e0f2fe' }}>
              <Package size={18} color="#0284c7" />
            </span>
          </div>
          <div className="kpi-value-number" style={{ fontSize: '1.75rem', fontWeight: 800, color: '#0284c7', marginTop: 8 }}>
            {animatedInStock.toLocaleString('vi-VN')}
          </div>
          <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 4 }}>
            Sẵn sàng cấp phát
          </div>
        </div>

        {/* Chờ thanh lý */}
        <div
          className="card kpi-card stagger-item"
          style={{ borderLeft: '4px solid #ea580c', '--stagger': 3, '--kpi-accent-soft': 'rgba(234, 88, 12, 0.12)' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.825rem', color: '#64748b', fontWeight: 600 }}>Chờ thanh lý</span>
            <span className="kpi-icon-badge" style={{ '--kpi-accent-soft': '#ffedd5' }}>
              <Clock size={18} color="#ea580c" />
            </span>
          </div>
          <div className="kpi-value-number" style={{ fontSize: '1.75rem', fontWeight: 800, color: '#ea580c', marginTop: 8 }}>
            {animatedPendingLiq.toLocaleString('vi-VN')}
          </div>
          <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 4 }}>
            Đã có biên bản đề nghị
          </div>
        </div>

        {/* Đã thanh lý */}
        <div
          className="card kpi-card stagger-item"
          style={{ borderLeft: '4px solid #64748b', '--stagger': 4, '--kpi-accent-soft': 'rgba(100, 116, 139, 0.12)' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.825rem', color: '#64748b', fontWeight: 600 }}>Đã thanh lý</span>
            <span className="kpi-icon-badge" style={{ '--kpi-accent-soft': '#f1f5f9' }}>
              <Archive size={18} color="#64748b" />
            </span>
          </div>
          <div className="kpi-value-number" style={{ fontSize: '1.75rem', fontWeight: 800, color: '#64748b', marginTop: 8 }}>
            {animatedLiquidated.toLocaleString('vi-VN')}
          </div>
          <div style={{ fontSize: '0.75rem', color: '#64748b', marginTop: 4 }}>
            Đã thu hồi nộp quỹ
          </div>
        </div>
      </div>

      {/* 2. BIỂU ĐỒ 1 & 2 */}
      <div className="dashboard-grid-2">
        {/* Biểu đồ theo phòng */}
        <div className="card stagger-item" style={{ '--stagger': 5 }}>
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 12
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Building size={18} color="#1e3a8a" />
              <span style={{ fontWeight: 700, fontSize: '0.95rem', color: '#0f172a' }}>
                Tài sản theo Phòng/Ban & Khoa
              </span>
              <span style={{
                fontSize: '0.72rem',
                padding: '2px 8px',
                borderRadius: '12px',
                background: '#eff6ff',
                color: '#2563eb',
                fontWeight: 600
              }}>
                {filteredDeptStats.length}/{deptStats.length} phòng
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              {/* Lọc danh sách */}
              <div style={{
                display: 'inline-flex',
                background: '#f1f5f9',
                padding: '2px',
                borderRadius: '6px',
                fontSize: '0.75rem'
              }}>
                <button
                  type="button"
                  onClick={() => setDeptFilter('hasAssets')}
                  style={{
                    padding: '3px 8px',
                    borderRadius: '4px',
                    border: 'none',
                    cursor: 'pointer',
                    fontWeight: deptFilter === 'hasAssets' ? 700 : 500,
                    background: deptFilter === 'hasAssets' ? '#ffffff' : 'transparent',
                    color: deptFilter === 'hasAssets' ? '#1e3a8a' : '#64748b',
                    boxShadow: deptFilter === 'hasAssets' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                    transition: 'all 150ms'
                  }}
                >
                  Có tài sản
                </button>
                <button
                  type="button"
                  onClick={() => setDeptFilter('top10')}
                  style={{
                    padding: '3px 8px',
                    borderRadius: '4px',
                    border: 'none',
                    cursor: 'pointer',
                    fontWeight: deptFilter === 'top10' ? 700 : 500,
                    background: deptFilter === 'top10' ? '#ffffff' : 'transparent',
                    color: deptFilter === 'top10' ? '#1e3a8a' : '#64748b',
                    boxShadow: deptFilter === 'top10' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                    transition: 'all 150ms'
                  }}
                >
                  Top 10
                </button>
                <button
                  type="button"
                  onClick={() => setDeptFilter('all')}
                  style={{
                    padding: '3px 8px',
                    borderRadius: '4px',
                    border: 'none',
                    cursor: 'pointer',
                    fontWeight: deptFilter === 'all' ? 700 : 500,
                    background: deptFilter === 'all' ? '#ffffff' : 'transparent',
                    color: deptFilter === 'all' ? '#1e3a8a' : '#64748b',
                    boxShadow: deptFilter === 'all' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                    transition: 'all 150ms'
                  }}
                >
                  Tất cả
                </button>
              </div>

              {/* Chuyển kiểu biểu đồ: Ngang / Dọc */}
              <div style={{
                display: 'inline-flex',
                background: '#f1f5f9',
                padding: '2px',
                borderRadius: '6px',
                fontSize: '0.75rem'
              }}>
                <button
                  type="button"
                  title="Biểu đồ thanh ngang (dễ đọc tên phòng dài)"
                  onClick={() => setDeptChartType('horizontal')}
                  style={{
                    padding: '3px 8px',
                    borderRadius: '4px',
                    border: 'none',
                    cursor: 'pointer',
                    fontWeight: deptChartType === 'horizontal' ? 700 : 500,
                    background: deptChartType === 'horizontal' ? '#ffffff' : 'transparent',
                    color: deptChartType === 'horizontal' ? '#1e3a8a' : '#64748b',
                    boxShadow: deptChartType === 'horizontal' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                    transition: 'all 150ms'
                  }}
                >
                  Ngang
                </button>
                <button
                  type="button"
                  title="Biểu đồ cột đứng"
                  onClick={() => setDeptChartType('vertical')}
                  style={{
                    padding: '3px 8px',
                    borderRadius: '4px',
                    border: 'none',
                    cursor: 'pointer',
                    fontWeight: deptChartType === 'vertical' ? 700 : 500,
                    background: deptChartType === 'vertical' ? '#ffffff' : 'transparent',
                    color: deptChartType === 'vertical' ? '#1e3a8a' : '#64748b',
                    boxShadow: deptChartType === 'vertical' ? '0 1px 2px rgba(0,0,0,0.08)' : 'none',
                    transition: 'all 150ms'
                  }}
                >
                  Dọc
                </button>
              </div>
            </div>
          </div>

          {deptStats.length === 0 ? (
            <div style={{
              height: '270px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#64748b',
              textAlign: 'center',
              background: '#f8fafc',
              borderRadius: '8px',
              padding: '20px'
            }}>
              <Building size={36} color="#94a3b8" style={{ marginBottom: 10 }} />
              <p style={{ fontWeight: 600, color: '#334155', margin: '0 0 4px 0', fontSize: '0.9rem' }}>
                Chưa có dữ liệu phòng ban trong Cây phòng/ban
              </p>
              <p style={{ fontSize: '0.8rem', margin: '0 0 12px 0', maxWidth: 300, color: '#64748b' }}>
                Hãy thêm các phòng ban, khoa vào sơ đồ tổ chức để theo dõi thống kê tài sản.
              </p>
              <button
                className="btn btn-secondary btn-sm"
                onClick={() => setActiveTab('departments')}
              >
                Đến Cây Phòng/Ban
              </button>
            </div>
          ) : (
            <div style={{
              height: '270px',
              overflowY: deptChartType === 'horizontal' && chartHeight > 270 ? 'auto' : 'hidden',
              paddingRight: 4
            }}>
              <div style={{ height: `${chartHeight}px`, minHeight: '270px', position: 'relative' }}>
                <Bar 
                  data={chartDeptData} 
                  options={chartDeptOptions} 
                />
              </div>
            </div>
          )}
        </div>

        {/* Biểu đồ theo loại */}
        <div className="card stagger-item" style={{ '--stagger': 6 }}>
          <h3 className="card-title">
            <span>Cơ cấu Tài sản theo Loại</span>
            <Boxes size={18} color="#64748b" />
          </h3>
          <div style={{ height: '270px', display: 'flex', justifyContent: 'center' }}>
            <Doughnut 
              data={chartTypeData} 
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: { position: 'right' }
                }
              }} 
            />
          </div>
        </div>
      </div>

      {/* 4. BIỂU ĐỒ 3, 4 & 5 */}
      <div className="dashboard-grid-3">
        {/* Biểu đồ theo tình trạng */}
        <div className="card stagger-item" style={{ '--stagger': 7 }}>
          <h3 className="card-title">Tình trạng Thiết bị</h3>
          <div style={{ height: '240px', display: 'flex', justifyContent: 'center' }}>
            <PolarArea 
              data={chartConditionData} 
              options={{
                responsive: true,
                maintainAspectRatio: false
              }} 
            />
          </div>
        </div>

        {/* Biểu đồ tăng/giảm theo năm */}
        <div className="card stagger-item" style={{ '--stagger': 8 }}>
          <h3 className="card-title">Biến động Tăng/Giảm theo Năm</h3>
          <div style={{ height: '240px' }}>
            <Line 
              data={chartTrendData} 
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } }
              }} 
            />
          </div>
        </div>

        {/* Biểu đồ sắp hết thời gian sử dụng */}
        <div className="card stagger-item" style={{ '--stagger': 9 }}>
          <h3 className="card-title">Hạn Sử Dụng & Khấu Hao</h3>
          <div style={{ height: '240px' }}>
            <Bar 
              data={chartLifespanData} 
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false } }
              }} 
            />
          </div>
        </div>

        {/* Biểu đồ Mức độ Đáp ứng Đào tạo */}
        <div className="card stagger-item" style={{ '--stagger': 10 }}>
          <h3 className="card-title">Mức độ Phù hợp Đào tạo</h3>
          <div style={{ height: '240px', display: 'flex', justifyContent: 'center' }}>
            <Doughnut 
              data={chartTrainingData} 
              options={{
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                  legend: {
                    position: 'bottom',
                    labels: { boxWidth: 12, font: { size: 11 } }
                  }
                }
              }} 
            />
          </div>
        </div>
      </div>

      {/* 5. BẢNG THỐNG KÊ THEO PHÒNG */}
      <div className="card stagger-item" style={{ '--stagger': 11 }}>
        <h3 className="card-title">
          <span>Bảng Thống kê Tài sản theo Phòng/Ban</span>
          <button 
            className="btn btn-secondary btn-sm"
            onClick={() => setActiveTab('departments')}
          >
            {permissions?.canManageDepartments ? 'Quản lý cây phòng ban' : 'Xem cây phòng ban'}
          </button>
        </h3>
        
        <div className="table-container">
          <table className="table">
            <thead>
              <tr>
                <th>Mã phòng</th>
                <th>Phòng/Ban - Khoa</th>
                <th>Trưởng phòng</th>
                <th>Người quản lý TS</th>
                <th style={{ textAlign: 'center' }}>Số tài sản</th>
                <th style={{ textAlign: 'right' }}>Tổng giá trị (VNĐ)</th>
              </tr>
            </thead>
            <tbody>
              {deptStats.length === 0 ? (
                <tr>
                  <td colSpan="6" style={{ textAlign: 'center', padding: '36px 20px', color: '#64748b' }}>
                    Chưa có phòng/ban nào trong cây tổ chức. Hãy vào mục <strong>"Quản lý cây phòng ban"</strong> để thiết lập cơ cấu.
                  </td>
                </tr>
              ) : (
                deptStats.map(dept => (
                  <tr key={dept.id}>
                    <td>
                      <span style={{ fontWeight: 700, color: '#1e3a8a' }}>{dept.code}</span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{dept.name}</div>
                      <div style={{ fontSize: '0.75rem', color: '#64748b' }}>{dept.location}</div>
                    </td>
                    <td>{dept.manager}</td>
                    <td>{dept.assetManager}</td>
                    <td style={{ textAlign: 'center' }}>
                      <span className="badge badge-info">
                        {dept.count} tài sản
                      </span>
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: 700, color: '#0f172a' }}>
                      {formatVND(dept.value)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
