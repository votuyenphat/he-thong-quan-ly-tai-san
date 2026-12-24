// src/pages/Dashboard.jsx
import React, { useState, useMemo } from 'react';
import { useAssets } from '../context/AssetContext';
import { useAuth } from '../context/AuthContext';
import { useCountUp } from '../hooks/useCountUp';
import { formatVND } from '../utils/formatters';
import { SpotlightCard, SlidingSegmentedControl } from '../components/common/MotionPrimitives';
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

  // 3. Biểu đồ 1: Dữ liệu Tài sản theo phòng (Muji Sumi & Cedar palette)
  const chartDeptData = useMemo(() => {
    return {
      labels: filteredDeptStats.map(d => d.name || d.code || 'Chưa đặt tên'),
      datasets: [
        {
          label: 'Số lượng tài sản',
          data: filteredDeptStats.map(d => d.count),
          backgroundColor: '#28567a',
          hoverBackgroundColor: '#7f0019',
          borderRadius: 6,
          maxBarThickness: 26,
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
          backgroundColor: '#1d1b18',
          titleFont: { size: 12, weight: 'bold' },
          bodyFont: { size: 11 },
          padding: 10,
          cornerRadius: 10,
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
          grid: { color: '#efece4' },
          ticks: {
            precision: 0,
            color: '#6c665d',
            font: { size: 11 }
          }
        },
        y: {
          grid: { display: false },
          ticks: {
            font: { size: 11, weight: 500 },
            color: '#1d1b18',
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
            color: '#6c665d',
            callback: function(val, index) {
              const d = filteredDeptStats[index];
              const name = d ? (d.name || d.code) : this.getLabelForValue(val);
              return name.length > 14 ? name.substring(0, 12) + '…' : name;
            }
          }
        },
        y: {
          beginAtZero: true,
          grid: { color: '#efece4' },
          ticks: {
            precision: 0,
            color: '#6c665d',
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

  // 4. Biểu đồ 2: Tài sản theo loại (Muji Earth & Slate Tones)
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
          '#1d1b18', '#7f0019', '#28567a', '#25603b', '#8c6d46',
          '#4e7c6a', '#c27829', '#6c665d', '#a62626', '#4a5568'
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
        backgroundColor: ['#25603b', '#28567a', '#c27829', '#b8532a', '#a62626'],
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
        borderColor: '#25603b',
        backgroundColor: 'rgba(37, 96, 59, 0.12)',
        tension: 0.35,
        fill: true,
        pointBackgroundColor: '#25603b'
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
        backgroundColor: ['#25603b', '#28567a', '#c27829', '#a62626'],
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
        backgroundColor: ['#25603b', '#c27829', '#a62626'],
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
            <LayoutDashboard size={24} color="var(--muji-crimson)" strokeWidth={2.1} />
            Bảng Điều Khiển Tổng Quan
          </h2>
          <p className="page-subtitle">
            Theo dõi thời gian thực tình hình tài sản, hiện trạng sử dụng và phân bổ {permissions?.isSuperAdmin ? 'toàn đơn vị' : (currentUser?.departmentName || currentUser?.department || 'phòng ban')}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          <div style={{
            background: '#ffffff',
            padding: '9px 16px',
            borderRadius: '12px',
            border: '1px solid var(--border-light)',
            fontSize: '0.84rem',
            fontWeight: 600,
            color: 'var(--text-muted)',
            boxShadow: 'var(--shadow-sm)'
          }}>
            Tổng nguyên giá:{' '}
            <span className="kpi-value-number" style={{ color: 'var(--text-main)', fontSize: '1rem', fontWeight: 800 }}>
              {formatVND(animatedTotalValue)}
            </span>
          </div>
        </div>
      </div>

      {/* Thanh hiển thị bộ lọc đồng bộ */}
      <SharedFilterBar />

      {/* 1. TỔNG QUAN TÀI SẢN (5 Chỉ số KPI với Framer Spotlight & Tilt) */}
      <div className="dashboard-grid-kpi">
        {/* Tổng số */}
        <SpotlightCard
          tilt
          className="card kpi-card stagger-item"
          style={{ '--stagger': 0, '--kpi-accent': '#1d1b18', '--kpi-accent-soft': '#efece4' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>Tổng số thiết bị</span>
            <span className="kpi-icon-badge" style={{ '--kpi-accent-soft': '#efece4' }}>
              <Boxes size={17} color="#1d1b18" />
            </span>
          </div>
          <div className="kpi-value-number" style={{ fontSize: '1.8rem', fontWeight: 800, color: 'var(--text-main)', marginTop: 10 }}>
            {animatedTotalAssets.toLocaleString('vi-VN')}
          </div>
          <div style={{ fontSize: '0.74rem', color: 'var(--success)', marginTop: 5, fontWeight: 600 }}>
            ● Gồm {animatedTotalCodes.toLocaleString('vi-VN')} danh mục mã TS
          </div>
        </SpotlightCard>

        {/* Đang sử dụng */}
        <SpotlightCard
          tilt
          className="card kpi-card stagger-item"
          style={{ '--stagger': 1, '--kpi-accent': '#25603b', '--kpi-accent-soft': '#eaf4ec' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>Đang sử dụng</span>
            <span className="kpi-icon-badge" style={{ '--kpi-accent-soft': '#eaf4ec' }}>
              <CheckCircle2 size={17} color="#25603b" />
            </span>
          </div>
          <div className="kpi-value-number" style={{ fontSize: '1.8rem', fontWeight: 800, color: '#25603b', marginTop: 10 }}>
            {animatedInUse.toLocaleString('vi-VN')}
          </div>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 5 }}>
            Tỉ lệ: {((inUseCount / (totalAssets || 1)) * 100).toFixed(0)}%
          </div>
        </SpotlightCard>

        {/* Trong kho */}
        <SpotlightCard
          tilt
          className="card kpi-card stagger-item"
          style={{ '--stagger': 2, '--kpi-accent': '#28567a', '--kpi-accent-soft': '#ebf2f7' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>Trong kho</span>
            <span className="kpi-icon-badge" style={{ '--kpi-accent-soft': '#ebf2f7' }}>
              <Package size={17} color="#28567a" />
            </span>
          </div>
          <div className="kpi-value-number" style={{ fontSize: '1.8rem', fontWeight: 800, color: '#28567a', marginTop: 10 }}>
            {animatedInStock.toLocaleString('vi-VN')}
          </div>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 5 }}>
            Sẵn sàng cấp phát
          </div>
        </SpotlightCard>

        {/* Chờ thanh lý */}
        <SpotlightCard
          tilt
          className="card kpi-card stagger-item"
          style={{ '--stagger': 3, '--kpi-accent': '#9a5b13', '--kpi-accent-soft': '#fcf3e4' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>Chờ thanh lý</span>
            <span className="kpi-icon-badge" style={{ '--kpi-accent-soft': '#fcf3e4' }}>
              <Clock size={17} color="#9a5b13" />
            </span>
          </div>
          <div className="kpi-value-number" style={{ fontSize: '1.8rem', fontWeight: 800, color: '#9a5b13', marginTop: 10 }}>
            {animatedPendingLiq.toLocaleString('vi-VN')}
          </div>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 5 }}>
            Đã có biên bản đề nghị
          </div>
        </SpotlightCard>

        {/* Đã thanh lý */}
        <SpotlightCard
          tilt
          className="card kpi-card stagger-item"
          style={{ '--stagger': 4, '--kpi-accent': '#6c665d', '--kpi-accent-soft': '#efece4' }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: '0.8rem', color: 'var(--text-muted)', fontWeight: 600 }}>Đã thanh lý</span>
            <span className="kpi-icon-badge" style={{ '--kpi-accent-soft': '#efece4' }}>
              <Archive size={17} color="#6c665d" />
            </span>
          </div>
          <div className="kpi-value-number" style={{ fontSize: '1.8rem', fontWeight: 800, color: '#6c665d', marginTop: 10 }}>
            {animatedLiquidated.toLocaleString('vi-VN')}
          </div>
          <div style={{ fontSize: '0.74rem', color: 'var(--text-muted)', marginTop: 5 }}>
            Đã thu hồi nộp quỹ
          </div>
        </SpotlightCard>
      </div>

      {/* 2. BIỂU ĐỒ 1 & 2 */}
      <div className="dashboard-grid-2">
        {/* Biểu đồ theo phòng */}
        <SpotlightCard className="card stagger-item" style={{ '--stagger': 5 }}>
          <div style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 8,
            marginBottom: 14
          }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Building size={18} color="var(--muji-crimson)" />
              <span style={{ fontWeight: 700, fontSize: '0.96rem', color: 'var(--text-main)' }}>
                Tài sản theo Phòng/Ban & Khoa
              </span>
              <span style={{
                fontSize: '0.72rem',
                padding: '2px 9px',
                borderRadius: '999px',
                background: 'var(--bg-muted)',
                color: 'var(--text-main)',
                fontWeight: 600
              }}>
                {filteredDeptStats.length}/{deptStats.length} phòng
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <SlidingSegmentedControl
                ariaLabel="Lọc phòng ban"
                value={deptFilter}
                onChange={setDeptFilter}
                options={[
                  { value: 'hasAssets', label: 'Có tài sản' },
                  { value: 'top10', label: 'Top 10' },
                  { value: 'all', label: 'Tất cả' }
                ]}
              />

              <SlidingSegmentedControl
                ariaLabel="Kiểu biểu đồ"
                value={deptChartType}
                onChange={setDeptChartType}
                options={[
                  { value: 'horizontal', label: 'Ngang', title: 'Biểu đồ thanh ngang (dễ đọc tên phòng dài)' },
                  { value: 'vertical', label: 'Dọc', title: 'Biểu đồ cột đứng' }
                ]}
              />
            </div>
          </div>

          {deptStats.length === 0 ? (
            <div style={{
              height: '270px',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              color: 'var(--text-muted)',
              textAlign: 'center',
              background: 'var(--bg-elevated)',
              borderRadius: '12px',
              padding: '20px'
            }}>
              <Building size={36} color="var(--text-light)" style={{ marginBottom: 10 }} />
              <p style={{ fontWeight: 600, color: 'var(--text-main)', margin: '0 0 4px 0', fontSize: '0.9rem' }}>
                Chưa có dữ liệu phòng ban trong Cây phòng/ban
              </p>
              <p style={{ fontSize: '0.8rem', margin: '0 0 12px 0', maxWidth: 300, color: 'var(--text-muted)' }}>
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
        </SpotlightCard>

        {/* Biểu đồ theo loại */}
        <SpotlightCard className="card stagger-item" style={{ '--stagger': 6 }}>
          <h3 className="card-title">
            <span>Cơ cấu Tài sản theo Loại</span>
            <Boxes size={18} color="var(--text-muted)" />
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
        </SpotlightCard>
      </div>

      {/* 4. BIỂU ĐỒ 3, 4 & 5 */}
      <div className="dashboard-grid-3">
        {/* Biểu đồ theo tình trạng */}
        <SpotlightCard className="card stagger-item" style={{ '--stagger': 7 }}>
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
        </SpotlightCard>

        {/* Biểu đồ tăng/giảm theo năm */}
        <SpotlightCard className="card stagger-item" style={{ '--stagger': 8 }}>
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
        </SpotlightCard>

        {/* Biểu đồ sắp hết thời gian sử dụng */}
        <SpotlightCard className="card stagger-item" style={{ '--stagger': 9 }}>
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
        </SpotlightCard>

        {/* Biểu đồ Mức độ Đáp ứng Đào tạo */}
        <SpotlightCard className="card stagger-item" style={{ '--stagger': 10 }}>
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
        </SpotlightCard>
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
                  <td colSpan="6" style={{ textAlign: 'center', padding: '36px 20px', color: 'var(--text-muted)' }}>
                    Chưa có phòng/ban nào trong cây tổ chức. Hãy vào mục <strong>"Quản lý cây phòng ban"</strong> để thiết lập cơ cấu.
                  </td>
                </tr>
              ) : (
                deptStats.map(dept => (
                  <tr key={dept.id}>
                    <td>
                      <span style={{ fontWeight: 700, color: 'var(--muji-crimson)' }}>{dept.code}</span>
                    </td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{dept.name}</div>
                      <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{dept.location}</div>
                    </td>
                    <td>{dept.manager}</td>
                    <td>{dept.assetManager}</td>
                    <td style={{ textAlign: 'center' }}>
                      <span className="badge badge-info">
                        {dept.count} tài sản
                      </span>
                    </td>
                    <td style={{ textAlign: 'right', fontWeight: 700, color: 'var(--text-main)' }}>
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
