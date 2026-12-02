// src/pages/AssetInbound.jsx
import React, { useState } from 'react';
import { useAssets } from '../context/AssetContext';
import { useAuth } from '../context/AuthContext';
import { generateAssetCode, formatVND } from '../utils/formatters';
import { exportMultiSheetExcel, parseExcelFile } from '../utils/exportExcel';
import ManageOptionsModal from '../components/common/ManageOptionsModal';
import LocationTreeSelector from '../components/common/LocationTreeSelector';
import {
  PlusCircle,
  Upload,
  Download,
  CheckCircle,
  Sliders,
  Shield
} from 'lucide-react';
import { cleanText, canonicalStatus, canonicalCondition, sortDepartments, resolveValidYear } from '../utils/normalize';
import { buildEffectiveLocationTree } from '../utils/locationTreeHelper';
import { getTodayISO } from '../utils/c53LedgerHelper';


export default function AssetInbound({ setActiveTab }) {
  const {
    assets,
    departments,
    locations,
    addAsset,
    importAssetsBatch,
    assetTypeOptions,
    conditionOptions,
    statusOptions
  } = useAssets();
  const { currentUser, permissions } = useAuth();

  const assignedUserDept = React.useMemo(() => {
    if (permissions?.isSuperAdmin) return null;
    const uDeptId = cleanText(currentUser?.departmentId).toLowerCase();
    const uDeptName = cleanText(currentUser?.departmentName || currentUser?.department).toLowerCase();
    return (
      departments.find(
        d =>
          (uDeptId && cleanText(d.id).toLowerCase() === uDeptId) ||
          (uDeptName && cleanText(d.name).toLowerCase() === uDeptName)
      ) || null
    );
  }, [permissions?.isSuperAdmin, currentUser, departments]);

  const effectiveLocationTree = React.useMemo(
    () => buildEffectiveLocationTree(locations, assets),
    [locations, assets]
  );

  const [isOptionsModalOpen, setIsOptionsModalOpen] = useState(false);
  const [optionsModalTab, setOptionsModalTab] = useState('types');

  const openOptions = (tab) => {
    setOptionsModalTab(tab);
    setIsOptionsModalOpen(true);
  };

  // Form State
  const initialDept = !permissions?.isSuperAdmin
    ? (assignedUserDept || {
        id: currentUser?.departmentId || '',
        name: currentUser?.departmentName || '',
        manager: currentUser?.name || ''
      })
    : departments[0];

  const [formData, setFormData] = useState({
    name: '',
    type: assetTypeOptions[0] || 'Thiết bị CNTT',
    brand: '',
    quantity: 1,
    unit: 'Cái',
    updateDate: getTodayISO(),
    importYear: '',
    exportYear: '',
    cost: '',
    lifespanYears: '', // để trống = vô hạn
    departmentId: initialDept?.id || '',
    departmentName: initialDept?.name || '',
    locationPath: '',
    responsiblePerson: initialDept?.manager || '',
    currentUser: '',
    condition: conditionOptions[0] || 'Tốt',
    status: statusOptions[0] || 'Đang sử dụng',
    notes: '',
    fundingSource: 'Ngân sách Nhà nước cấp',
    trainingSuitability: 'Phù hợp đào tạo',
    technicalSpecs: '',
    obsoleteReason: '',
    maintenanceStatus: 'Bình thường'
  });

  // Giữ cố định phòng ban theo quyền được phân công đối với tài khoản quản lý phòng ban
  React.useEffect(() => {
    if (!permissions?.isSuperAdmin) {
      const targetId = assignedUserDept?.id || currentUser?.departmentId || '';
      const targetName = assignedUserDept?.name || currentUser?.departmentName || '';
      if (targetId || targetName) {
        setFormData(prev => {
          if (prev.departmentId === targetId && prev.departmentName === targetName) return prev;
          return {
            ...prev,
            departmentId: targetId,
            departmentName: targetName,
            responsiblePerson: prev.responsiblePerson || assignedUserDept?.manager || ''
          };
        });
      }
    }
  }, [permissions?.isSuperAdmin, assignedUserDept, currentUser]);

  const [notification, setNotification] = useState(null);
  const [isImporting, setIsImporting] = useState(false);

  // Auto generated code preview
  const previewCode = generateAssetCode('TS', assets);

  const handleDeptChange = (e) => {
    const deptId = e.target.value;
    const dept = departments.find(d => d.id === deptId);
    setFormData({
      ...formData,
      departmentId: deptId,
      departmentName: dept ? dept.name : '',
      responsiblePerson: dept ? dept.manager : ''
    });
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    if (
      !formData.name.trim() ||
      !formData.locationPath.trim() ||
      !formData.responsiblePerson.trim() ||
      !formData.currentUser.trim()
    ) {
      return;
    }

    const newCode = generateAssetCode('TS', assets);
    const impYear = resolveValidYear(formData.importYear);
    const expYear = resolveValidYear(formData.exportYear) || impYear || null;
    const c53UseYear = expYear ? String(expYear) : '';
    const lifespanVal = formData.lifespanYears === '' ? null : (Number(formData.lifespanYears) || null);

    const newAsset = {
      ...formData,
      code: newCode,
      quantity: Math.max(1, Number(formData.quantity) || 1),
      unit: formData.unit?.trim() || 'Cái',
      cost: Number(formData.cost) || 0,
      lifespanYears: lifespanVal,
      importYear: impYear,
      purchaseYear: impYear,
      exportYear: expYear,
      c53UseYear,
      purchaseDate: impYear ? `${impYear}-01-01` : '',
      importDate: impYear ? `${impYear}-01-01` : '',
      updateDate: formData.updateDate || getTodayISO(),
      qrValue: newCode,
      locationPath: formData.locationPath.trim(),
      responsiblePerson: formData.responsiblePerson.trim() || currentUser?.name || '',
      currentUser: formData.currentUser.trim() || formData.responsiblePerson.trim() || currentUser?.name || ''
    };

    addAsset(newAsset);
    setNotification(`Đã nhập thành công tài sản mới: "${newAsset.name}" với mã: [${newCode}] (SL: ${newAsset.quantity} ${newAsset.unit})`);

    // Reset Form
    setFormData(prev => ({
      ...prev,
      name: '',
      brand: '',
      quantity: 1,
      unit: 'Cái',
      cost: '',
      lifespanYears: '',
      importYear: '',
      exportYear: '',
      notes: ''
    }));

    setTimeout(() => {
      setNotification(null);
    }, 4000);
  };

  // Download Comprehensive Multi-sheet Excel Template (No pre-filled sample rows, synced with latest software)
  const handleDownloadSample = () => {
    // Sheet 1: DanhSach_NhapTaiSan — Chỉ giữ dòng tiêu đề cột, không để sẵn dữ liệu ví dụ mẫu
    const templateHeaders = [
      'Mã tài sản',
      'Tên tài sản (*)',
      'Loại tài sản (*)',
      'Nhãn hiệu / Hãng SX',
      'Số lượng (*)',
      'Đơn vị tính (*)',
      'Đơn giá (VNĐ) (*)',
      'Thành tiền (VNĐ)',
      'Năm nhập kho',
      'Năm xuất kho / Năm sử dụng',
      'Thời gian SD (Năm)',
      'Nguồn kinh phí (*)',
      'Phòng ban tiếp nhận (*)',
      'Vị trí cụ thể (*)',
      'Người chịu trách nhiệm (*)',
      'Người sử dụng trực tiếp (*)',
      'Tình trạng ban đầu (*)',
      'Trạng thái ban đầu (*)',
      'Mức độ phù hợp đào tạo',
      'Tình trạng bảo trì ban đầu',
      'Thông số kỹ thuật / Cấu hình',
      'Lý do không phù hợp đào tạo',
      'Ghi chú thêm'
    ];

    // Sheet 2: HuongDan_NhapLieu — Hướng dẫn nhập chuẩn theo phiên bản phần mềm mới nhất
    const instructionsRows = [
      {
        'STT': 1,
        'Tên cột trên mẫu nhập': 'Mã tài sản',
        'Bắt buộc nhập': 'Tùy chọn',
        'Kiểu / Cú pháp dữ liệu': 'Văn bản (Chuỗi)',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Để trống để phần mềm TỰ ĐỘNG sinh mã định danh duy nhất theo chuẩn TS-YYYY-XXXX (gắn trực tiếp với Mã QR trên Tem Kiểm Kê Tài Sản). Nếu đơn vị đã có mã tài sản riêng thì nhập tại cột này.'
      },
      {
        'STT': 2,
        'Tên cột trên mẫu nhập': 'Tên tài sản (*)',
        'Bắt buộc nhập': 'BẮT BUỘC (*)',
        'Kiểu / Cú pháp dữ liệu': 'Văn bản',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Nhập tên đầy đủ, chính xác của tài sản, máy móc hoặc trang thiết bị. Phần mềm tự động chuẩn hóa tiếng Việt Unicode dựng sẵn (NFC) và hiển thị trực tiếp trên Danh mục tài sản & Tem Kiểm Kê.'
      },
      {
        'STT': 3,
        'Tên cột trên mẫu nhập': 'Loại tài sản (*)',
        'Bắt buộc nhập': 'BẮT BUỘC (*)',
        'Kiểu / Cú pháp dữ liệu': 'Theo DanhMuc_ThamChieu',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Nhập đúng một trong các Loại tài sản hợp lệ tại sheet DanhMuc_ThamChieu (có thể thêm/sửa loại mới tại nút "Tùy chỉnh danh mục" trên màn hình Nhập tài sản mới).'
      },
      {
        'STT': 4,
        'Tên cột trên mẫu nhập': 'Nhãn hiệu / Hãng SX',
        'Bắt buộc nhập': 'Tùy chọn',
        'Kiểu / Cú pháp dữ liệu': 'Văn bản',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Nhập tên thương hiệu, hãng sản xuất hoặc nước sản xuất của tài sản (nếu có).'
      },
      {
        'STT': 5,
        'Tên cột trên mẫu nhập': 'Số lượng (*)',
        'Bắt buộc nhập': 'BẮT BUỘC (*)',
        'Kiểu / Cú pháp dữ liệu': 'Số nguyên dương (>= 1)',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Số lượng thực tế bàn giao / nhập kho. Dùng để tính tổng giá trị tài sản, kiểm soát số lượng khi Điều chuyển / Thu hồi / Thanh lý theo lô và in đúng số lượng Tem Kiểm Kê.'
      },
      {
        'STT': 6,
        'Tên cột trên mẫu nhập': 'Đơn vị tính (*)',
        'Bắt buộc nhập': 'BẮT BUỘC (*)',
        'Kiểu / Cú pháp dữ liệu': 'Văn bản (Theo DanhMuc_ThamChieu)',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Đơn vị đo lường của tài sản (tham khảo cột "Đơn vị tính thông dụng (*)" tại sheet DanhMuc_ThamChieu).'
      },
      {
        'STT': 7,
        'Tên cột trên mẫu nhập': 'Đơn giá (VNĐ) (*)',
        'Bắt buộc nhập': 'BẮT BUỘC (*)',
        'Kiểu / Cú pháp dữ liệu': 'Số không âm (VNĐ)',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Nguyên giá mua vào của 01 đơn vị tài sản bằng VNĐ. Chỉ nhập chữ số, không ghi kèm ký hiệu tiền tệ (nhập 0 đối với tài sản viện trợ/tiếp nhận chưa xác định nguyên giá).'
      },
      {
        'STT': 8,
        'Tên cột trên mẫu nhập': 'Thành tiền (VNĐ)',
        'Bắt buộc nhập': 'Tùy chọn (Tự tính)',
        'Kiểu / Cú pháp dữ liệu': 'Số (VNĐ)',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Tổng giá trị = Số lượng × Đơn giá. Có thể để trống, phần mềm sẽ tự động tính toán chính xác khi lưu và lên báo cáo.'
      },
      {
        'STT': 9,
        'Tên cột trên mẫu nhập': 'Năm nhập kho',
        'Bắt buộc nhập': 'Tùy chọn',
        'Kiểu / Cú pháp dữ liệu': 'Năm 4 chữ số (1990 - 2100) hoặc để trống',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Năm mua sắm / tiếp nhận đưa tài sản vào quản lý. Để trống nếu không ghi năm (cột Năm sử dụng trên Biên bản kiểm kê C53-HD sẽ để trống); chỉ khi điền năm thì mới hiển thị ở cột Năm sử dụng.'
      },
      {
        'STT': 10,
        'Tên cột trên mẫu nhập': 'Năm xuất kho / Năm sử dụng',
        'Bắt buộc nhập': 'Tùy chọn',
        'Kiểu / Cú pháp dữ liệu': 'Năm 4 chữ số (hoặc để trống)',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Năm đưa tài sản vào sử dụng (hiển thị tại cột Năm sử dụng trên Biên bản kiểm kê C53-HD). Nếu để trống sẽ lấy theo Năm nhập kho (nếu có) hoặc để trống hoàn toàn.'
      },
      {
        'STT': 11,
        'Tên cột trên mẫu nhập': 'Thời gian SD (Năm)',
        'Bắt buộc nhập': 'Tùy chọn',
        'Kiểu / Cú pháp dữ liệu': 'Số nguyên dương (hoặc để trống)',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Số năm sử dụng dự kiến của tài sản. ĐỂ TRỐNG = Hạn sử dụng vô hạn (hiển thị "Vô hạn (Không giới hạn)" trên hồ sơ chi tiết và bộ lọc Hạn SD vô hạn).'
      },
      {
        'STT': 12,
        'Tên cột trên mẫu nhập': 'Nguồn kinh phí (*)',
        'Bắt buộc nhập': 'BẮT BUỘC (*)',
        'Kiểu / Cú pháp dữ liệu': 'Theo DanhMuc_ThamChieu',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Nguồn vốn hình thành tài sản theo quy định tài chính (chọn theo cột "Nguồn kinh phí hợp lệ (*)" tại sheet DanhMuc_ThamChieu hoặc ghi rõ tên nguồn dự án).'
      },
      {
        'STT': 13,
        'Tên cột trên mẫu nhập': 'Phòng ban tiếp nhận (*)',
        'Bắt buộc nhập': 'BẮT BUỘC (*)',
        'Kiểu / Cú pháp dữ liệu': 'Theo DanhMuc_ThamChieu',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Tên Phòng / Ban / Khoa / Trung tâm quản lý tài sản (tham khảo sheet DanhMuc_ThamChieu). Nếu nhập đơn vị chưa có sẵn, phần mềm TỰ ĐỘNG tạo đơn vị mới vào Cây Phòng/Ban, phân quyền theo đơn vị và tự viết tắt mã bộ phận trên Tem Kiểm Kê.'
      },
      {
        'STT': 14,
        'Tên cột trên mẫu nhập': 'Vị trí cụ thể (*)',
        'Bắt buộc nhập': 'BẮT BUỘC (*)',
        'Kiểu / Cú pháp dữ liệu': 'Cơ sở > Khu/Tòa > Tầng > Phòng',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Nhập đường dẫn vị trí phân cấp 4 cấp ngăn cách bởi dấu ">" (tham khảo cột "Vị trí hiện có - Chuẩn 4 cấp (*)" tại sheet DanhMuc_ThamChieu). Phần mềm TỰ ĐỘNG đồng bộ vào Cây Vị Trí (4 Cấp) và tự động tách Cơ sở (cấp 1) cùng Mã phòng (cấp cuối) để in lên Tem Kiểm Kê Tài Sản.'
      },
      {
        'STT': 15,
        'Tên cột trên mẫu nhập': 'Người chịu trách nhiệm (*)',
        'Bắt buộc nhập': 'BẮT BUỘC (*)',
        'Kiểu / Cú pháp dữ liệu': 'Họ và tên',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Họ và tên Trưởng đơn vị / Cán bộ chịu trách nhiệm quản lý tài sản tại Phòng/Khoa tiếp nhận (tham khảo cột "Người chịu trách nhiệm (Theo ĐV)" tại sheet DanhMuc_ThamChieu).'
      },
      {
        'STT': 16,
        'Tên cột trên mẫu nhập': 'Người sử dụng trực tiếp (*)',
        'Bắt buộc nhập': 'BẮT BUỘC (*)',
        'Kiểu / Cú pháp dữ liệu': 'Họ và tên (hoặc bộ phận vận hành)',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Họ và tên cán bộ, giảng viên, kỹ thuật viên trực tiếp quản lý / sử dụng hàng ngày (trường hợp tài sản nhập lưu kho chưa giao cá nhân cụ thể thì ghi "Kho Quản lý" hoặc "Chưa bàn giao").'
      },
      {
        'STT': 17,
        'Tên cột trên mẫu nhập': 'Tình trạng ban đầu (*)',
        'Bắt buộc nhập': 'BẮT BUỘC (*)',
        'Kiểu / Cú pháp dữ liệu': 'Theo DanhMuc_ThamChieu',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Hiện trạng kỹ thuật thực tế của tài sản (chọn theo cột "Tình trạng hợp lệ (*)" tại sheet DanhMuc_ThamChieu; phần mềm tự chuẩn hóa và đồng bộ màu nhãn).'
      },
      {
        'STT': 18,
        'Tên cột trên mẫu nhập': 'Trạng thái ban đầu (*)',
        'Bắt buộc nhập': 'BẮT BUỘC (*)',
        'Kiểu / Cú pháp dữ liệu': 'Theo DanhMuc_ThamChieu',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Trạng thái quản lý vòng đời tài sản (chọn theo cột "Trạng thái hợp lệ (*)" tại sheet DanhMuc_ThamChieu).'
      },
      {
        'STT': 19,
        'Tên cột trên mẫu nhập': 'Mức độ phù hợp đào tạo',
        'Bắt buộc nhập': 'Tùy chọn',
        'Kiểu / Cú pháp dữ liệu': 'Theo DanhMuc_ThamChieu',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Đánh giá mức độ đáp ứng giảng dạy / thực hành (xem sheet DanhMuc_ThamChieu). Nếu để trống, phần mềm mặc định gán "Phù hợp đào tạo".'
      },
      {
        'STT': 20,
        'Tên cột trên mẫu nhập': 'Tình trạng bảo trì ban đầu',
        'Bắt buộc nhập': 'Tùy chọn',
        'Kiểu / Cú pháp dữ liệu': 'Theo DanhMuc_ThamChieu',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Trạng thái bảo dưỡng / sửa chữa kỹ thuật (xem sheet DanhMuc_ThamChieu). Nếu để trống, phần mềm mặc định gán "Bình thường".'
      },
      {
        'STT': 21,
        'Tên cột trên mẫu nhập': 'Thông số kỹ thuật / Cấu hình',
        'Bắt buộc nhập': 'Tùy chọn',
        'Kiểu / Cú pháp dữ liệu': 'Văn bản',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Mô tả chi tiết cấu hình máy, công suất, thông số kỹ thuật phục vụ tra cứu Hồ sơ tài sản khi quét QR và tổng hợp Báo cáo thiết bị đào tạo.'
      },
      {
        'STT': 22,
        'Tên cột trên mẫu nhập': 'Lý do không phù hợp đào tạo',
        'Bắt buộc nhập': 'Tùy chọn',
        'Kiểu / Cú pháp dữ liệu': 'Văn bản',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Chỉ nhập khi cột "Mức độ phù hợp đào tạo" chọn "Lạc hậu / Không phù hợp đào tạo" để thuyết minh lý do trên Báo cáo đề xuất nâng cấp / thanh lý.'
      },
      {
        'STT': 23,
        'Tên cột trên mẫu nhập': 'Ghi chú thêm',
        'Bắt buộc nhập': 'Tùy chọn',
        'Kiểu / Cú pháp dữ liệu': 'Văn bản',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Ghi chú phụ kiện đi kèm, số hóa đơn/hợp đồng, thời hạn bảo hành hoặc các lưu ý quản lý khác.'
      },
      {
        'STT': 'LƯU Ý 1',
        'Tên cột trên mẫu nhập': 'Quy tắc nhập dữ liệu',
        'Bắt buộc nhập': 'QUAN TRỌNG',
        'Kiểu / Cú pháp dữ liệu': 'Nhập từ Dòng 2',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Sheet DanhSach_NhapTaiSan đã được để trống sẵn hoàn toàn (không có dòng dữ liệu mẫu). Vui lòng giữ nguyên tiêu đề Dòng 1 và nhập danh sách tài sản thực tế bắt đầu từ Dòng 2.'
      },
      {
        'STT': 'LƯU Ý 2',
        'Tên cột trên mẫu nhập': 'Kiểm tra cột bắt buộc (*)',
        'Bắt buộc nhập': 'QUAN TRỌNG',
        'Kiểu / Cú pháp dữ liệu': '13 cột có dấu (*)',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Tất cả 13 cột có ký hiệu (*) — bao gồm cả Vị trí cụ thể (*), Người chịu trách nhiệm (*), Người sử dụng trực tiếp (*) — bắt buộc phải điền đầy đủ. Nếu thiếu, phần mềm sẽ thông báo chính xác số dòng và tên cột cần bổ sung.'
      },
      {
        'STT': 'LƯU Ý 3',
        'Tên cột trên mẫu nhập': 'Đồng bộ Cây Vị Trí & Tem QR',
        'Bắt buộc nhập': 'TỰ ĐỘNG',
        'Kiểu / Cú pháp dữ liệu': '4 cấp địa lý & QR',
        'Hướng dẫn nhập & Cơ chế xử lý trên phần mềm mới nhất': 'Khi import thành công, hệ thống tự động cập nhật Cây Phòng/Ban, Cây Vị Trí (4 Cấp), đồng bộ dữ liệu thời gian thực và sẵn sàng in Tem Kiểm Kê Tài Sản chuẩn A4 (24 tem/trang kèm Mã QR).'
      }
    ];

    // Sheet 3: DanhMuc_ThamChieu — Tổng hợp trực tiếp từ danh mục thực tế đang cấu hình trên phần mềm mới nhất
    const defaultFundingSources = [
      'Ngân sách Nhà nước cấp',
      'Nguồn thu sự nghiệp',
      'Kinh phí chi thường xuyên',
      'Tài trợ / Viện trợ dự án',
      'Khác'
    ];
    const fundingSources = Array.from(
      new Set([
        ...defaultFundingSources,
        ...assets.map(a => cleanText(a.fundingSource)).filter(Boolean)
      ])
    );

    const defaultUnits = ['Cái', 'Bộ', 'Chiếc', 'Máy', 'Thiết bị', 'Hệ thống', 'Quyển', 'm2'];
    const unitOptions = Array.from(
      new Set([
        ...defaultUnits,
        ...assets.map(a => cleanText(a.unit)).filter(Boolean)
      ])
    );

    const trainingSuitabilityOptions = [
      'Phù hợp đào tạo',
      'Cần nâng cấp',
      'Lạc hậu / Không phù hợp đào tạo'
    ];

    const maintenanceStatusOptions = [
      'Bình thường',
      'Cần bảo dưỡng định kỳ',
      'Hỏng chờ sửa chữa',
      'Hỏng không thể sửa'
    ];

    const sortedDepts = sortDepartments(departments, assets);

    const leafLocationPaths = [];
    const collectLeafLocations = (nodes, parentPath = '') => {
      (nodes || []).forEach(node => {
        const fullPath = parentPath ? `${parentPath} > ${node.name}` : node.name;
        if (!node.children || node.children.length === 0) {
          leafLocationPaths.push(fullPath);
        } else {
          collectLeafLocations(node.children, fullPath);
        }
      });
    };
    collectLeafLocations(effectiveLocationTree);

    const maxLen = Math.max(
      1,
      assetTypeOptions.length,
      unitOptions.length,
      fundingSources.length,
      sortedDepts.length,
      leafLocationPaths.length,
      conditionOptions.length,
      statusOptions.length,
      trainingSuitabilityOptions.length,
      maintenanceStatusOptions.length
    );

    const referenceRows = [];
    for (let i = 0; i < maxLen; i++) {
      const dept = sortedDepts[i];
      referenceRows.push({
        'STT': i + 1,
        'Loại tài sản hợp lệ (*)': assetTypeOptions[i] || '',
        'Đơn vị tính thông dụng (*)': unitOptions[i] || '',
        'Nguồn kinh phí hợp lệ (*)': fundingSources[i] || '',
        'Phòng ban / Đơn vị hiện có (*)': dept?.name || '',
        'Người chịu trách nhiệm (Theo ĐV)': dept ? (cleanText(dept.manager) || cleanText(dept.assetManager) || '') : '',
        'Vị trí hiện có - Chuẩn 4 cấp (*)': leafLocationPaths[i] || '',
        'Tình trạng hợp lệ (*)': conditionOptions[i] || '',
        'Trạng thái hợp lệ (*)': statusOptions[i] || '',
        'Mức độ phù hợp đào tạo': trainingSuitabilityOptions[i] || '',
        'Tình trạng bảo trì ban đầu': maintenanceStatusOptions[i] || ''
      });
    }

    exportMultiSheetExcel([
      {
        name: 'DanhSach_NhapTaiSan',
        headers: templateHeaders,
        data: [],
        colWidths: [
          { wch: 18 }, // Mã tài sản
          { wch: 38 }, // Tên tài sản (*)
          { wch: 24 }, // Loại tài sản (*)
          { wch: 22 }, // Nhãn hiệu / Hãng SX
          { wch: 15 }, // Số lượng (*)
          { wch: 18 }, // Đơn vị tính (*)
          { wch: 20 }, // Đơn giá (VNĐ) (*)
          { wch: 20 }, // Thành tiền (VNĐ)
          { wch: 18 }, // Năm nhập kho (*)
          { wch: 16 }, // Năm xuất kho
          { wch: 20 }, // Thời gian SD (Năm)
          { wch: 26 }, // Nguồn kinh phí (*)
          { wch: 32 }, // Phòng ban tiếp nhận (*)
          { wch: 44 }, // Vị trí cụ thể (*)
          { wch: 28 }, // Người chịu trách nhiệm (*)
          { wch: 28 }, // Người sử dụng trực tiếp (*)
          { wch: 24 }, // Tình trạng ban đầu (*)
          { wch: 24 }, // Trạng thái ban đầu (*)
          { wch: 28 }, // Mức độ phù hợp đào tạo
          { wch: 26 }, // Tình trạng bảo trì ban đầu
          { wch: 36 }, // Thông số kỹ thuật / Cấu hình
          { wch: 34 }, // Lý do không phù hợp đào tạo
          { wch: 42 }  // Ghi chú thêm
        ]
      },
      {
        name: 'HuongDan_NhapLieu',
        data: instructionsRows,
        colWidths: [
          { wch: 10 },
          { wch: 32 },
          { wch: 20 },
          { wch: 34 },
          { wch: 95 }
        ]
      },
      {
        name: 'DanhMuc_ThamChieu',
        data: referenceRows,
        colWidths: [
          { wch: 6 },
          { wch: 26 },
          { wch: 24 },
          { wch: 28 },
          { wch: 34 },
          { wch: 28 },
          { wch: 48 },
          { wch: 24 },
          { wch: 24 },
          { wch: 30 },
          { wch: 26 }
        ]
      }
    ], 'Mau_Nhap_Tai_San_Chuan.xlsx');
  };

  // Helper: Smart extract value across multiple aliases and normalize special characters
  const extractVal = (row, candidateKeys) => {
    // Direct match
    for (const key of candidateKeys) {
      if (row[key] !== undefined && row[key] !== null && String(row[key]).trim() !== '') {
        return String(row[key]).trim();
      }
    }
    // Normalized match
    const rowKeys = Object.keys(row);
    for (const cand of candidateKeys) {
      const normCand = cand.toLowerCase().replace(/[^a-z0-9àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệđìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/gi, '');
      const foundKey = rowKeys.find(k => {
        const normK = k.toLowerCase().replace(/[^a-z0-9àáảãạăắằẳẵặâấầẩẫậèéẻẽẹêếềểễệđìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/gi, '');
        return normK === normCand;
      });
      if (foundKey && row[foundKey] !== undefined && row[foundKey] !== null && String(row[foundKey]).trim() !== '') {
        return String(row[foundKey]).trim();
      }
    }
    return '';
  };

  // Upload and parse Excel
  const handleFileUpload = async (e) => {
    const file = e.target.files[0];
    if (!file) return;

    try {
      setIsImporting(true);
      const jsonList = await parseExcelFile(file);

      if (!jsonList || jsonList.length === 0) {
        alert('Tập tin Excel chưa có dòng dữ liệu nào. Vui lòng nhập thông tin tài sản từ dòng 2 tại sheet DanhSach_NhapTaiSan!');
        setIsImporting(false);
        return;
      }

      // Lọc bỏ các dòng trống hoàn toàn (giữ nguyên số thứ tự dòng thực tế trên Excel = index + 2)
      const nonEmptyRows = jsonList
        .map((row, idx) => ({ row, excelRow: idx + 2 }))
        .filter(({ row }) =>
          Object.values(row).some(val => val !== undefined && val !== null && String(val).trim() !== '')
        );

      if (nonEmptyRows.length === 0) {
        alert('Tập tin Excel không có dòng dữ liệu tài sản nào để nhập. Vui lòng nhập dữ liệu bắt đầu từ dòng 2!');
        setIsImporting(false);
        return;
      }

      const parseValidYear = (raw) => {
        if (!raw) return null;
        const match = String(raw).match(/\b(19\d{2}|20\d{2})\b/);
        if (match) return Number(match[1]);
        const n = Number(raw);
        if (!isNaN(n) && n >= 1990 && n <= 2100) return Math.floor(n);
        return null;
      };

      // Kiểm tra đầy đủ 13 trường thông tin bắt buộc (*) trên từng dòng
      const rowErrors = [];
      const parsedRows = nonEmptyRows.map(({ row, excelRow }) => {
        const missingFields = [];

        const rawName = cleanText(extractVal(row, ['Tên tài sản (*)', 'Tên tài sản', 'Tên TS', 'Tên', 'name']));
        if (!rawName) missingFields.push('Tên tài sản (*)');

        const rawType = cleanText(extractVal(row, ['Loại tài sản (*)', 'Loại tài sản', 'Loại TS', 'Nhóm tài sản', 'type']));
        if (!rawType) missingFields.push('Loại tài sản (*)');

        const rawQty = extractVal(row, ['Số lượng (*)', 'Số lượng', 'SL', 'quantity']);
        const parsedQty = Number(rawQty);
        if (!rawQty || isNaN(parsedQty) || parsedQty <= 0) {
          missingFields.push('Số lượng (*)');
        }

        const rawUnit = cleanText(extractVal(row, ['Đơn vị tính (*)', 'Đơn vị tính', 'ĐVT', 'Đơn vị', 'unit']));
        if (!rawUnit) missingFields.push('Đơn vị tính (*)');

        const rawCost = extractVal(row, ['Đơn giá (VNĐ) (*)', 'Đơn giá (VNĐ)', 'Đơn giá', 'Nguyên giá (VNĐ) (*)', 'Nguyên giá (VNĐ)', 'Nguyên giá', 'Giá mua', 'cost']);
        const cleanCostStr = rawCost !== '' ? String(rawCost).replace(/[.,\sđ₫VNĐvnd]/gi, '') : '';
        const parsedCost = cleanCostStr !== '' ? Number(cleanCostStr) : NaN;
        if (rawCost === '' || cleanCostStr === '' || isNaN(parsedCost) || parsedCost < 0) {
          missingFields.push('Đơn giá (VNĐ) (*)');
        }

        const rawYear = extractVal(row, ['Năm nhập kho (*)', 'Năm nhập (*)', 'Năm nhập kho', 'Năm nhập', 'Năm sử dụng', 'Năm mua', 'Ngày nhập', 'importYear', 'useYear']);
        const parsedImpYear = parseValidYear(rawYear);
        if (rawYear && !parsedImpYear) {
          missingFields.push('Năm nhập kho (năm 4 chữ số hợp lệ)');
        }

        const rawFunding = cleanText(extractVal(row, ['Nguồn kinh phí (*)', 'Nguồn kinh phí', 'Nguồn vốn', 'fundingSource']));
        if (!rawFunding) missingFields.push('Nguồn kinh phí (*)');

        const rawDept = cleanText(extractVal(row, ['Phòng ban tiếp nhận (*)', 'Phòng ban (*)', 'Phòng ban tiếp nhận', 'Phòng ban', 'Phòng/Ban tiếp nhận', 'Phòng/Ban', 'Đơn vị quản lý', 'Đơn vị', 'department']));
        if (!rawDept) missingFields.push('Phòng ban tiếp nhận (*)');

        const rawLocation = cleanText(extractVal(row, ['Vị trí cụ thể (*)', 'Vị trí cụ thể', 'Vị trí lắp đặt (*)', 'Vị trí lắp đặt', 'Vị trí (*)', 'Vị trí', 'Địa điểm', 'location']));
        if (!rawLocation) missingFields.push('Vị trí cụ thể (*)');

        const rawResponsible = cleanText(extractVal(row, ['Người chịu trách nhiệm (*)', 'Người chịu trách nhiệm', 'Người chịu trách nhiệm chính (*)', 'Người chịu trách nhiệm chính', 'Người quản lý', 'responsiblePerson']));
        if (!rawResponsible) missingFields.push('Người chịu trách nhiệm (*)');

        const rawCurrentUser = cleanText(extractVal(row, ['Người sử dụng trực tiếp (*)', 'Người sử dụng trực tiếp', 'Người sử dụng (*)', 'Người sử dụng', 'currentUser']));
        if (!rawCurrentUser) missingFields.push('Người sử dụng trực tiếp (*)');

        const rawCondition = cleanText(extractVal(row, ['Tình trạng ban đầu (*)', 'Tình trạng (*)', 'Tình trạng ban đầu', 'Tình trạng', 'condition']));
        if (!rawCondition) missingFields.push('Tình trạng ban đầu (*)');

        const rawStatus = cleanText(extractVal(row, ['Trạng thái ban đầu (*)', 'Trạng thái (*)', 'Trạng thái ban đầu', 'Trạng thái', 'status']));
        if (!rawStatus) missingFields.push('Trạng thái ban đầu (*)');

        if (missingFields.length > 0) {
          rowErrors.push(`- Dòng ${excelRow}: Thiếu/chưa hợp lệ [${missingFields.join(', ')}]`);
        }

        return {
          row,
          rawName,
          rawType,
          quantity: Math.max(1, Math.floor(parsedQty) || 1),
          rawUnit,
          cost: parsedCost || 0,
          impYear: parsedImpYear || null,
          rawFunding,
          rawDept,
          rawLocation,
          rawResponsible,
          rawCurrentUser,
          rawCondition,
          rawStatus
        };
      });

      if (rowErrors.length > 0) {
        const previewErrors = rowErrors.slice(0, 10).join('\n');
        const moreText = rowErrors.length > 10 ? `\n... và ${rowErrors.length - 10} dòng khác.` : '';
        alert(
          `Không thể nhập file Excel do thiếu thông tin bắt buộc (*):\n\n${previewErrors}${moreText}\n\nVui lòng điền đầy đủ tất cả các cột có dấu (*) rồi tải lên lại!`
        );
        setIsImporting(false);
        return;
      }

      const currentYear = new Date().getFullYear();
      const yearPrefix = `TS-${currentYear}-`;
      const usedCodes = new Set(assets.map(a => cleanText(a.code).toUpperCase()).filter(Boolean));
      let nextSeq = 1;
      assets.forEach(a => {
        if (a.code && a.code.startsWith(yearPrefix)) {
          const n = parseInt(a.code.replace(yearPrefix, ''), 10);
          if (!isNaN(n) && n >= nextSeq) nextSeq = n + 1;
        }
      });

      const formatted = parsedRows.map((item) => {
        const { row } = item;
        const userCode = cleanText(extractVal(row, ['Mã tài sản', 'Mã tài sản (*)', 'Mã TS', 'Mã', 'code']));
        let generatedCode = userCode;
        if (!generatedCode) {
          let candidate = `${yearPrefix}${String(nextSeq).padStart(4, '0')}`;
          while (usedCodes.has(candidate.toUpperCase())) {
            nextSeq += 1;
            candidate = `${yearPrefix}${String(nextSeq).padStart(4, '0')}`;
          }
          generatedCode = candidate;
          nextSeq += 1;
        }
        usedCodes.add(generatedCode.toUpperCase());

        const rawExp = extractVal(row, ['Năm xuất kho / Năm sử dụng', 'Năm xuất kho', 'Năm xuất', 'Năm sử dụng', 'exportYear', 'useYear', 'c53UseYear']);
        const expYear = parseValidYear(rawExp) || item.impYear || null;
        const c53UseYear = expYear ? String(expYear) : '';

        const lifespanRaw = extractVal(row, ['Thời gian SD (Năm)', 'Thời gian sử dụng (Năm)', 'Hạn SD (Năm)', 'Thời gian sử dụng', 'Khấu hao (năm)', 'lifespanYears']);
        const lifespanVal = (lifespanRaw !== '' && !isNaN(Number(lifespanRaw)) && Number(lifespanRaw) > 0)
          ? Number(lifespanRaw)
          : null;

        const matchedDept = departments.find(d =>
          cleanText(d.name).toLowerCase() === item.rawDept.toLowerCase() ||
          cleanText(d.id).toLowerCase() === item.rawDept.toLowerCase()
        );
        const departmentId = matchedDept ? matchedDept.id : '';
        const finalDeptName = matchedDept ? matchedDept.name : item.rawDept;

        const brand = cleanText(extractVal(row, ['Nhãn hiệu / Hãng SX', 'Nhãn hiệu', 'Hãng sản xuất', 'Hãng SX', 'Thương hiệu', 'brand']));
        const condition = canonicalCondition(item.rawCondition) || item.rawCondition;
        const status = canonicalStatus(item.rawStatus) || item.rawStatus;

        const rawSuitability = cleanText(extractVal(row, ['Mức độ phù hợp đào tạo', 'Đánh giá đào tạo', 'Phù hợp đào tạo', 'trainingSuitability']));
        let trainingSuitability = 'Phù hợp đào tạo';
        if (rawSuitability) {
          const sLower = rawSuitability.toLowerCase();
          if (sLower.includes('lạc hậu') || sLower.includes('không phù hợp')) {
            trainingSuitability = 'Lạc hậu / Không phù hợp đào tạo';
          } else if (sLower.includes('nâng cấp')) {
            trainingSuitability = 'Cần nâng cấp';
          } else if (sLower.includes('phù hợp')) {
            trainingSuitability = 'Phù hợp đào tạo';
          } else {
            trainingSuitability = rawSuitability;
          }
        }

        const rawMaintenance = cleanText(extractVal(row, ['Tình trạng bảo trì ban đầu', 'Tình trạng bảo trì', 'Bảo trì', 'maintenanceStatus']));
        let maintenanceStatus = 'Bình thường';
        if (rawMaintenance) {
          const mLower = rawMaintenance.toLowerCase();
          if (mLower.includes('không thể sửa')) {
            maintenanceStatus = 'Hỏng không thể sửa';
          } else if (mLower.includes('chờ sửa')) {
            maintenanceStatus = 'Hỏng chờ sửa chữa';
          } else if (mLower.includes('bảo dưỡng')) {
            maintenanceStatus = 'Cần bảo dưỡng định kỳ';
          } else if (mLower.includes('bình thường')) {
            maintenanceStatus = 'Bình thường';
          } else {
            maintenanceStatus = rawMaintenance;
          }
        }

        const technicalSpecs = cleanText(extractVal(row, ['Thông số kỹ thuật / Cấu hình', 'Thông số kỹ thuật', 'Cấu hình kỹ thuật', 'Cấu hình', 'technicalSpecs']));
        const obsoleteReason = cleanText(extractVal(row, ['Lý do không phù hợp đào tạo', 'Lý do lạc hậu', 'Lý do không phù hợp', 'obsoleteReason']));
        const notes = cleanText(extractVal(row, ['Ghi chú thêm', 'Ghi chú', 'notes']));

        return {
          code: generatedCode,
          name: item.rawName,
          type: item.rawType,
          brand,
          quantity: item.quantity,
          unit: item.rawUnit,
          importYear: item.impYear,
          purchaseYear: item.impYear,
          exportYear: expYear,
          c53UseYear,
          purchaseDate: item.impYear ? `${item.impYear}-01-01` : '',
          importDate: item.impYear ? `${item.impYear}-01-01` : '',
          cost: item.cost,
          lifespanYears: lifespanVal,
          fundingSource: item.rawFunding,
          departmentId: cleanText(departmentId),
          departmentName: cleanText(finalDeptName),
          locationPath: item.rawLocation,
          responsiblePerson: item.rawResponsible,
          currentUser: item.rawCurrentUser,
          condition,
          status,
          trainingSuitability,
          maintenanceStatus,
          technicalSpecs,
          obsoleteReason,
          notes,
          qrValue: generatedCode
        };
      });

      importAssetsBatch(formatted, formData.updateDate || getTodayISO());
      setNotification(`Đã nhập thành công ${formatted.length} tài sản từ file Excel vào hệ thống!`);
      alert(`Đã nhập thành công ${formatted.length} tài sản từ file Excel!`);
      setActiveTab('assets');
    } catch (err) {
      console.error(err);
      alert('Đã xảy ra lỗi khi đọc file Excel. Vui lòng kiểm tra lại định dạng tệp!');
    } finally {
      setIsImporting(false);
      // Reset input value to allow re-importing the same file if needed
      e.target.value = '';
    }
  };


  if (!permissions?.canCreateAsset) {
    return (
      <div className="page-body" style={{ textAlign: 'center', padding: '60px 20px' }}>
        <div style={{
          width: 64, height: 64, borderRadius: '50%', background: '#fee2e2',
          color: '#dc2626', display: 'flex', alignItems: 'center', justifyContent: 'center',
          margin: '0 auto 16px'
        }}>
          <Shield size={32} />
        </div>
        <h2 style={{ fontSize: '1.4rem', fontWeight: 800, color: '#0f172a' }}>Chưa Được Cấp Quyền Nhập Tài Sản</h2>
        <p style={{ color: '#64748b', maxWidth: 460, margin: '8px auto 0' }}>
          Tài khoản của bạn chưa được bật quyền <strong>Thêm tài sản mới / Nhập Excel</strong> trong Ma trận phân quyền.
        </p>
      </div>
    );
  }

  return (
    <div className="page-body">
      <div className="page-header">
        <div>
          <h2 className="page-title">
            <PlusCircle size={26} color="#1e3a8a" />
            Nhập Tài Sản Mới Vào Hệ Thống
          </h2>
          <p className="page-subtitle">
            Hỗ trợ lập phiếu nhập kho đơn chiếc tự sinh mã và nhập hàng loạt bằng tập tin Excel
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => setIsOptionsModalOpen(true)}
            style={{ color: '#1e40af' }}
          >
            <Sliders size={16} />
            Tùy chỉnh danh mục
          </button>
          <button className="btn btn-secondary" onClick={handleDownloadSample}>
            <Download size={16} />
            Tải mẫu Excel chuẩn
          </button>
          <label className="btn btn-secondary" style={{ cursor: 'pointer' }}>
            <Upload size={16} />
            <span>{isImporting ? 'Đang nhập...' : 'Import từ file Excel'}</span>
            <input
              type="file"
              accept=".xlsx, .xls"
              style={{ display: 'none' }}
              onChange={handleFileUpload}
              disabled={isImporting}
            />
          </label>
        </div>
      </div>

      {notification && (
        <div style={{
          background: '#dcfce7',
          color: '#15803d',
          padding: '12px 18px',
          borderRadius: '10px',
          marginBottom: '20px',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          boxShadow: 'var(--shadow-sm)'
        }}>
          <CheckCircle size={20} />
          <span style={{ fontWeight: 600 }}>{notification}</span>
        </div>
      )}

      {/* Main Entry Form */}
      <div className="card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginBottom: 20 }}>
          <h3 className="card-title" style={{ margin: 0 }}>
            Phiếu Nhập Kho Tài Sản Mới
          </h3>
          <span style={{
            background: '#eff6ff',
            color: '#1e40af',
            fontWeight: 700,
            padding: '6px 14px',
            borderRadius: '20px',
            fontSize: '0.82rem'
          }}>
            Mã dự kiến sinh tự động: {previewCode}
          </span>
        </div>

        <form onSubmit={handleSubmit}>
          {/* Section 1: Thông tin phân loại & Định danh */}
          <div style={{ marginBottom: 24 }}>
            <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#1e3a8a', marginBottom: 12 }}>
              1. THÔNG TIN ĐỊNH DANH & PHÂN LOẠI
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(100%, 240px), 1fr))', gap: 16 }}>
              <div className="form-group col-span-2">
                <label className="form-label">Tên tài sản (*)</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="VD: Máy chiếu Laser Panasonic, Bàn làm việc gỗ..."
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  required
                />
              </div>

              <div className="form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label className="form-label">Loại tài sản</label>
                  <button
                    type="button"
                    onClick={() => openOptions('types')}
                    style={{
                      border: 'none',
                      background: 'none',
                      color: '#2563eb',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      padding: 0
                    }}
                  >
                    + Tùy biến
                  </button>
                </div>
                <select
                  className="form-select"
                  value={formData.type}
                  onChange={(e) => setFormData({ ...formData, type: e.target.value })}
                >
                  {assetTypeOptions.map(t => (
                    <option key={t} value={t}>{t}</option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <label className="form-label">Nhãn hiệu / Hãng SX</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="VD: Dell, HP, Canon, Hòa Phát..."
                  value={formData.brand}
                  onChange={(e) => setFormData({ ...formData, brand: e.target.value })}
                />
              </div>
            </div>
          </div>

          {/* Section 2: Tài chính & Năm nhập */}
          <div style={{ marginBottom: 24 }}>
            <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#1e3a8a', marginBottom: 12 }}>
              2. NGUỒN GỐC & TÀI CHÍNH
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
              <div className="form-group">
                <label className="form-label">Số lượng nhập (*)</label>
                <input
                  type="number"
                  className="form-input"
                  min="1"
                  value={formData.quantity}
                  onChange={(e) => setFormData({ ...formData, quantity: e.target.value })}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">Đơn vị tính</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="VD: Cái, Chiếc, Bộ, Thiết bị..."
                  value={formData.unit}
                  onChange={(e) => setFormData({ ...formData, unit: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Đơn giá mua vào (VNĐ)</label>
                <input
                  type="number"
                  className="form-input"
                  placeholder="VD: 25000000 (tùy chọn)"
                  value={formData.cost}
                  onChange={(e) => setFormData({ ...formData, cost: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Thành tiền (Tổng kinh phí)</label>
                <div style={{
                  height: 38,
                  padding: '8px 12px',
                  borderRadius: 6,
                  background: '#f8fafc',
                  border: '1px solid #cbd5e1',
                  fontWeight: 700,
                  color: '#059669',
                  display: 'flex',
                  alignItems: 'center'
                }}>
                  {formatVND((Number(formData.cost) || 0) * Math.max(1, Number(formData.quantity) || 1))}
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Ngày cập nhật vào sổ (*)</label>
                <input
                  type="date"
                  className="form-input"
                  value={formData.updateDate}
                  onChange={(e) => setFormData({ ...formData, updateDate: e.target.value })}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">Năm nhập kho</label>
                <input
                  type="number"
                  className="form-input"
                  min="1990"
                  max="2100"
                  placeholder="Để trống nếu không ghi năm (VD: 2026)"
                  value={formData.importYear}
                  onChange={(e) => setFormData({ ...formData, importYear: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Năm xuất kho / Năm sử dụng (C53-HD)</label>
                <input
                  type="number"
                  className="form-input"
                  min="1990"
                  max="2100"
                  placeholder="Nhập năm nếu muốn hiện ở cột Năm sử dụng"
                  value={formData.exportYear}
                  onChange={(e) => setFormData({ ...formData, exportYear: e.target.value })}
                />
              </div>

              <div className="form-group">
                <label className="form-label" style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  Thời gian sử dụng dự kiến (Năm)
                  <span style={{ fontSize: '0.725rem', color: '#64748b', fontWeight: 400 }}>— để trống = vô hạn</span>
                </label>
                <input
                  type="number"
                  className="form-input"
                  placeholder="Để trống = Sử dụng vô hạn (không cảnh báo)"
                  value={formData.lifespanYears}
                  onChange={(e) => setFormData({ ...formData, lifespanYears: e.target.value })}
                  min="1"
                  max="100"
                />
              </div>

              <div className="form-group">
                <label className="form-label">Nguồn kinh phí</label>
                <select
                  className="form-select"
                  value={formData.fundingSource}
                  onChange={(e) => setFormData({ ...formData, fundingSource: e.target.value })}
                >
                  <option value="">-- Tùy chọn --</option>
                  <option value="Ngân sách Nhà nước cấp">Ngân sách Nhà nước cấp</option>
                  <option value="Nguồn thu sự nghiệp">Nguồn thu sự nghiệp</option>
                  <option value="Tài trợ / Viện trợ dự án">Tài trợ / Viện trợ dự án</option>
                  <option value="Khác">Khác</option>
                </select>
              </div>
            </div>
          </div>

          {/* Section 3: Bàn giao & Vị trí ban đầu */}
          <div style={{ marginBottom: 24 }}>
            <div style={{ fontSize: '0.9rem', fontWeight: 700, color: '#1e3a8a', marginBottom: 12 }}>
              3. PHÂN BỔ ĐƠN VỊ & VỊ TRÍ BAN ĐẦU
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 16 }}>
              <div className="form-group">
                <label className="form-label">Phòng/Ban tiếp nhận</label>
                <select
                  className="form-select"
                  value={formData.departmentId}
                  onChange={handleDeptChange}
                  disabled={!permissions?.isSuperAdmin}
                  title={!permissions?.isSuperAdmin ? `Cố định theo phòng/ban được phân quyền: ${formData.departmentName}` : ''}
                >
                  {!permissions?.isSuperAdmin && !departments.some(d => d.id === formData.departmentId) && formData.departmentName && (
                    <option value={formData.departmentId}>{formData.departmentName}</option>
                  )}
                  {departments.map(d => (
                    <option key={d.id} value={d.id}>{d.name}</option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <LocationTreeSelector
                  label="Vị trí cụ thể (*)"
                  value={formData.locationPath}
                  onChange={(val) => setFormData({ ...formData, locationPath: val })}
                  placeholder="VD: Cơ sở 1 > Khu C > Tầng 4 > Lab C4.02"
                  required
                  marginBottom={0}
                />
              </div>

              <div className="form-group">
                <label className="form-label">Người chịu trách nhiệm (*)</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="VD: ThS. Lê Hoàng Long..."
                  value={formData.responsiblePerson}
                  onChange={(e) => setFormData({ ...formData, responsiblePerson: e.target.value })}
                  required
                />
              </div>

              <div className="form-group">
                <label className="form-label">Người sử dụng trực tiếp (*)</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="VD: Nguyễn Thị Hoa..."
                  value={formData.currentUser}
                  onChange={(e) => setFormData({ ...formData, currentUser: e.target.value })}
                  required
                />
              </div>

              <div className="form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label className="form-label">Tình trạng ban đầu</label>
                  <button
                    type="button"
                    onClick={() => openOptions('conditions')}
                    style={{
                      border: 'none',
                      background: 'none',
                      color: '#2563eb',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      padding: 0
                    }}
                  >
                    + Tùy biến
                  </button>
                </div>
                <select
                  className="form-select"
                  value={formData.condition}
                  onChange={(e) => setFormData({ ...formData, condition: e.target.value })}
                >
                  {conditionOptions.map(c => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </div>

              <div className="form-group">
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <label className="form-label">Trạng thái ban đầu</label>
                  <button
                    type="button"
                    onClick={() => openOptions('statuses')}
                    style={{
                      border: 'none',
                      background: 'none',
                      color: '#2563eb',
                      fontSize: '0.75rem',
                      fontWeight: 600,
                      cursor: 'pointer',
                      padding: 0
                    }}
                  >
                    + Tùy biến
                  </button>
                </div>
                <select
                  className="form-select"
                  value={formData.status}
                  onChange={(e) => setFormData({ ...formData, status: e.target.value })}
                >
                  {statusOptions.map(s => (
                    <option key={s} value={s}>{s}</option>
                  ))}
                </select>
              </div>
              <div className="form-group">
                <label className="form-label" style={{ color: '#1e3a8a', fontWeight: 700 }}>Mức độ phù hợp đào tạo</label>
                <select
                  className="form-select"
                  value={formData.trainingSuitability}
                  onChange={(e) => setFormData({ ...formData, trainingSuitability: e.target.value })}
                >
                  <option value="Phù hợp đào tạo">✓ Phù hợp cho chương trình đào tạo</option>
                  <option value="Cần nâng cấp">⚠ Cần nâng cấp cấu hình / phụ kiện</option>
                  <option value="Lạc hậu / Không phù hợp đào tạo">⛔ Lạc hậu / Không phù hợp đào tạo</option>
                </select>
              </div>

              <div className="form-group">
                <label className="form-label" style={{ color: '#1e3a8a', fontWeight: 700 }}>Tình trạng bảo trì ban đầu</label>
                <select
                  className="form-select"
                  value={formData.maintenanceStatus}
                  onChange={(e) => setFormData({ ...formData, maintenanceStatus: e.target.value })}
                >
                  <option value="Bình thường">Bình thường (Sẵn sàng hoạt động)</option>
                  <option value="Cần bảo dưỡng định kỳ">Cần bảo dưỡng định kỳ</option>
                  <option value="Hỏng chờ sửa chữa">Hỏng chờ sửa chữa</option>
                  <option value="Hỏng không thể sửa">Hỏng không thể sửa</option>
                </select>
              </div>

              <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                <label className="form-label">Thông số kỹ thuật / Cấu hình</label>
                <input
                  type="text"
                  className="form-input"
                  placeholder="VD: Core 2 Duo, RAM 2GB / Máy đo tương tự 20MHz..."
                  value={formData.technicalSpecs}
                  onChange={(e) => setFormData({ ...formData, technicalSpecs: e.target.value })}
                />
              </div>

              {formData.trainingSuitability === 'Lạc hậu / Không phù hợp đào tạo' && (
                <div className="form-group" style={{ gridColumn: '1 / -1' }}>
                  <label className="form-label" style={{ color: '#dc2626' }}>Lý do không phù hợp cho đào tạo</label>
                  <input
                    type="text"
                    className="form-input"
                    style={{ borderColor: '#fca5a5', background: '#fff5f5' }}
                    placeholder="VD: Cấu hình yếu, không cài được phần mềm thực hành chuyên ngành mới..."
                    value={formData.obsoleteReason}
                    onChange={(e) => setFormData({ ...formData, obsoleteReason: e.target.value })}
                  />
                </div>
              )}
            </div>

            <div className="form-group">
              <label className="form-label">Ghi chú thêm</label>
              <textarea
                className="form-textarea"
                placeholder="Ghi chú chi tiết về phụ kiện, thông số hoặc hướng dẫn..."
                value={formData.notes}
                onChange={(e) => setFormData({ ...formData, notes: e.target.value })}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12 }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setActiveTab('assets')}
            >
              Hủy bỏ
            </button>
            <button type="submit" className="btn btn-primary">
              <PlusCircle size={16} />
              Xác nhận Nhập kho & Sinh mã QR
            </button>
          </div>
        </form>
      </div>

      <ManageOptionsModal
        isOpen={isOptionsModalOpen}
        onClose={() => setIsOptionsModalOpen(false)}
        initialTab={optionsModalTab}
      />

    </div>
  );
}
