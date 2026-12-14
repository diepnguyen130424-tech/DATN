import { useEffect, useRef, useState } from "react";
import "./AdminDashboard.css";
import AdminProducts from "./AdminProducts";
import AdminKho from "./AdminKho";
import AdminVoucher from "./AdminVoucher";
import AdminKhuyenMai from "./AdminKhuyenMai";
import AdminDanhMuc from "./AdminDanhMuc";
import AdminThuongHieu from "./AdminThuongHieu";
import AdminKichCo from "./AdminKichCo";
import AdminMauSac from "./AdminMauSac";
import AdminSettings from "./AdminSettings";
import AdminDanhGia from "./AdminDanhGia";
import Returns from "./Returns";
import {
    CompactPager,
    DateRangeFilter,
    LichSuHoaDonList,
    ThongTinGiaoHang,
    TongKetTienHoaDon,
    layThongTinKhach,
    trongKhoangNgay,
} from "./HoaDonShared.jsx";
const API = "http://localhost:8080/api";
const POS_IMAGE_FALLBACK = "/images/products/01_Nike_trang.jpg";

function normalizePOSImageText(value) {
    return String(value || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/gi, "d")
        .toLowerCase()
        .trim();
}

// Bán hàng tại quầy dùng ảnh local đã có sẵn trong frontend/public/images/products.
// Không phụ thuộc URL ảnh cũ trong DB (có thể là URL tương đối/sai host).
function getPOSProductImage(product) {
    const brand = normalizePOSImageText(
        product?.thuongHieu?.tenThuongHieu || product?.thuongHieu?.ten ||
        product?.tenThuongHieu || product?.brand || product?.tenSanPham
    );
    const variants = Array.isArray(product?.chiTiet) ? product.chiTiet :
        Array.isArray(product?.chiTiets) ? product.chiTiets : [];
    const variant = variants.find(v => Number(v?.soLuongTon || 0) > 0) || variants[0];
    const color = normalizePOSImageText(
        variant?.mauSac?.tenMau || variant?.mauSac?.ten || product?.tenMau
    );
    const isBlack = color.includes("den") || color.includes("black");
    const fileByBrand = [
        { key: "nike", white: "01_Nike_trang.jpg", black: "02_Nike_den.jpg" },
        { key: "puma", white: "03_Puma_trang.jpg", black: "04_Puma_den.jpg" },
        { key: "adidas", white: "05_Adidas_trang.jpg", black: "06_Adidas_den.jpg" },
        { key: "converse", white: "07_Converse_trang.jpg", black: "08_Converse_den.jpg" },
    ];
    // Ưu tiên ảnh đã upload/lưu trong DB; ảnh local theo thương hiệu + màu chỉ là dự phòng.
    const raw = product?.hinhAnh || product?.anhDaiDien || product?.urlAnh ||
        product?.hinhAnhSanPham || variant?.hinhAnh || variant?.urlAnh || variant?.anh;
    if (raw && String(raw).trim()) {
        const value = String(raw).trim();
        if (/^(https?:|data:|blob:)/i.test(value)) return value;
        if (value.startsWith("/images/")) return value;
        return `http://localhost:8080${value.startsWith("/") ? "" : "/"}${value}`;
    }
    const match = fileByBrand.find(item => brand.includes(item.key));
    if (match) return `/images/products/${isBlack ? match.black : match.white}`;
    return POS_IMAGE_FALLBACK;
}
const POS_PRODUCTS_CACHE_KEY = "fshop:pos:products:v2";
const isPOSActiveStatus = (status) =>
    ["HOAT_DONG", "ACTIVE"].includes(String(status || "").trim().toUpperCase());

// Chỉ giữ sản phẩm đang kinh doanh và còn ít nhất một biến thể hoạt động, còn hàng.
// Áp dụng cho cả cache cũ để dữ liệu ngừng bán/hết hàng không xuất hiện lại khi F5.
function filterPOSSellableProducts(list) {
    if (!Array.isArray(list)) return [];
    return list.map((product) => {
        const productStatus = product?.trangThai ?? product?.trangThaiHoatDong;
        if (!isPOSActiveStatus(productStatus) || product?.hoatDong === false || product?.isActive === false) return null;
        const details = Array.isArray(product?.chiTiet) ? product.chiTiet
            : Array.isArray(product?.chiTiets) ? product.chiTiets : [];
        const sellableVariants = details.filter((variant) =>
            isPOSActiveStatus(variant?.trangThai) && Number(variant?.soLuongTon) > 0
        );
        if (!sellableVariants.length) return null;
        const prices = sellableVariants
            .map((variant) => Number(variant.giaBan ?? variant.gia ?? variant.donGia ?? 0))
            .filter((price) => Number.isFinite(price) && price > 0);
        return {
            ...product,
            chiTiet: sellableVariants,
            tonKhoPOS: sellableVariants.reduce((sum, variant) => sum + Number(variant.soLuongTon || 0), 0),
            giaBan: prices.length ? Math.min(...prices) : (product.giaBan ?? product.gia ?? null),
        };
    }).filter(Boolean);
}
function readPOSProductsCache() {
    try {
        const raw = sessionStorage.getItem(POS_PRODUCTS_CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed?.data) ? filterPOSSellableProducts(parsed.data) : null;
    } catch { return null; }
}
function writePOSProductsCache(data) {
    try {
        sessionStorage.setItem(POS_PRODUCTS_CACHE_KEY, JSON.stringify({
            time: Date.now(),
            data,
        }));
    } catch (error) {
        console.warn("Không thể lưu cache sản phẩm bán hàng:", error);
    }
}
function readDashboardCache(key = "last") {
    try {
        const raw = sessionStorage.getItem(`fshop:dashboard:${key}`);
        if (!raw) return null;
        const entry = JSON.parse(raw);
        return entry ? entry.data : null; // Ưu tiên hiển thị cache ngay; request bên dưới luôn lấy số liệu mới.
    } catch { return null; }
}
function writeDashboardCache(key, data) {
    try { sessionStorage.setItem(`fshop:dashboard:${key}`, JSON.stringify({ time: Date.now(), data })); }
    catch (error) { console.warn("Không thể lưu cache dashboard:", error); }
}
// Cache danh sách để sau F5 có thể hiển thị ngay, đồng thời vẫn đồng bộ dữ liệu mới từ API.
function readAdminSessionCache(key) {
    try {
        const raw = sessionStorage.getItem(`fshop:admin:${key}`);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed && Object.prototype.hasOwnProperty.call(parsed, "data") ? parsed.data : null;
    } catch { return null; }
}
function writeAdminSessionCache(key, data) {
    try {
        sessionStorage.setItem(`fshop:admin:${key}`, JSON.stringify({ time: Date.now(), data }));
    } catch (error) {
        console.warn(`Không thể lưu cache ${key}:`, error);
    }
}
const adminDataCache = {
    hoaDons: null,
    hoaDonsPromise: null,
    khachHangs: null,
    khachHangsPromise: null,
    thanhToans: {},
    thanhToanPromises: {}
};
async function getHoaDons(force = false) {
    if (!force && adminDataCache.hoaDons) {
        return adminDataCache.hoaDons;
    }
    if (!force && adminDataCache.hoaDonsPromise) {
        return adminDataCache.hoaDonsPromise;
    }
    const promise = fetch(`${API}/hoa-don/admin/danh-sach`)
        .then(async (response) => {
            const text = await response.text();
            let data;
            try {
                data = text ? JSON.parse(text) : null;
            }
            catch {
                data = null;
            }
            if (!response.ok) {
                throw new Error(data?.message ||
                    data?.error ||
                    text ||
                    "Không thể tải danh sách hóa đơn");
            }
            const danhSach = Array.isArray(data) ? data : [];
            danhSach.sort((a, b) => {
                const ngayA = new Date(a?.ngayLap || a?.ngayTao || 0).getTime();
                const ngayB = new Date(b?.ngayLap || b?.ngayTao || 0).getTime();
                return ngayB - ngayA;
            });
            adminDataCache.hoaDons = danhSach;
            writeAdminSessionCache("hoa-dons", danhSach);
            return danhSach;
        })
        .finally(() => {
            adminDataCache.hoaDonsPromise = null;
        });
    adminDataCache.hoaDonsPromise = promise;
    return promise;
}
async function getKhachHangs(force = false) {
    if (!force && !adminDataCache.khachHangs) {
        adminDataCache.khachHangs = readAdminSessionCache("khach-hangs");
    }
    if (!force && adminDataCache.khachHangs) {
        return adminDataCache.khachHangs;
    }
    if (!force && adminDataCache.khachHangsPromise) {
        return adminDataCache.khachHangsPromise;
    }
    const promise = fetch(`${API}/khach-hang`)
        .then(async (response) => {
            const data = await response.json().catch(() => []);
            if (!response.ok) {
                throw new Error(data?.message ||
                    data?.error ||
                    "Không thể tải danh sách khách hàng");
            }
            const danhSach = Array.isArray(data) ? data : [];
            adminDataCache.khachHangs = danhSach;
            writeAdminSessionCache("khach-hangs", danhSach);
            return danhSach;
        })
        .finally(() => {
            adminDataCache.khachHangsPromise = null;
        });
    adminDataCache.khachHangsPromise = promise;
    return promise;
}
/* Đồng bộ cache khi 1 hóa đơn vừa được sửa (để trang Thanh toán không bị cũ) */
function capNhatCacheHoaDon(hoaDon) {
    if (!hoaDon || !adminDataCache.hoaDons) {
        return;
    }
    adminDataCache.hoaDons = adminDataCache.hoaDons.map((item) => item.id === hoaDon.id ? hoaDon : item);
}
async function getThanhToanByHoaDonId(id, force = false) {
    if (!force && adminDataCache.thanhToans[id]) {
        return adminDataCache.thanhToans[id];
    }
    if (!force && adminDataCache.thanhToanPromises[id]) {
        return adminDataCache.thanhToanPromises[id];
    }
    const promise = fetch(`${API}/hoa-don/${id}/thanh-toan`)
        .then(async (response) => {
            if (!response.ok) {
                return null;
            }
            const data = await response.json().catch(() => null);
            if (data) {
                adminDataCache.thanhToans[id] = data;
            }
            return data;
        })
        .finally(() => {
            delete adminDataCache.thanhToanPromises[id];
        });
    adminDataCache.thanhToanPromises[id] = promise;
    return promise;
}

const menuItems = [
    { id: "dashboard", icon: "▦", label: "Tổng quan" },
    { id: "ban-hang", icon: "🛒", label: "Bán hàng tại quầy" },
    {
        id: "san-pham",
        icon: "□",
        label: "Sản phẩm",
        children: [
            {id: "san-pham", label: "Danh sách sản phẩm"},
            {id: "thuong-hieu", label: "Thương hiệu"},
            {id: "kich-co", label: "Kích cỡ"},
            {id: "mau-sac", label: "Màu sắc"},
        ]
    },
    { id: "kho", icon: "▣", label: "Xuất nhập hàng" },
    { id: "danh-muc", icon: "▤", label: "Danh mục" },
    { id: "voucher", icon: "◇", label: "Voucher" },
    { id: "khuyen-mai", icon: "✦", label: "Khuyến mãi" },
    { id: "hoa-don", icon: "▧", label: "Hóa đơn" },
    { id: "doi-tra", icon: "↩", label: "Hoàn Hàng" },
    { id: "danh-gia", icon: "★", label: "Đánh giá" },
    { id: "khach-hang", icon: "◎", label: "Khách hàng" },
    { id: "nhan-vien", icon: "♙", label: "Nhân viên" },
];

// Đọc chức năng quản trị từ URL để giữ đúng trang khi nhấn F5 / mở link trực tiếp.
const ADMIN_MENU_IDS = new Set([
    ...menuItems.flatMap((item) => item.children
        ? item.children.map((child) => child.id)
        : [item.id]),
    "cai-dat",
]);

function layMenuTuUrl() {
    if (typeof window === "undefined") return "dashboard";
    const path = window.location.pathname.replace(/\/+$/, "");
    const prefix = "/admin/";
    if (!path.startsWith(prefix)) return "dashboard";
    const menuId = decodeURIComponent(path.slice(prefix.length).split("/")[0] || "");
    return ADMIN_MENU_IDS.has(menuId) ? menuId : "dashboard";
}

/* ⭐ DANH SÁCH TẤT CẢ TRẠNG THÁI HÓA ĐƠN (dùng cho dropdown filter) */
const TRANG_THAI_HOA_DON = [
    "CHO_XAC_NHAN",
    "DA_XAC_NHAN",
    "DANG_CHUAN_BI",
    "DANG_GIAO",
    "DA_GIAO",
    "DA_THANH_TOAN",
    "DA_HUY",
    "HOAN_HANG",
];

/* ⭐ BẢNG CHUYỂN TRẠNG THÁI — BẮT BUỘC tuần tự, không nhảy cóc */
const TRANSITION_HOA_DON = {
    CHO_XAC_NHAN:  ["DA_XAC_NHAN", "DA_HUY"],   // chỉ hủy được khi CHƯA xác nhận
    DA_XAC_NHAN:   ["DANG_CHUAN_BI"],           // đã xác nhận → không được hủy nữa
    DANG_CHUAN_BI: ["DANG_GIAO"],
    DANG_GIAO:     ["DA_GIAO", "HOAN_HANG"],   // HOAN_HANG: khách không nhận → hoàn lại tồn kho
    DA_GIAO:       ["DA_THANH_TOAN"],
    DA_THANH_TOAN: [],
    DA_HUY:        [],
    HOAN_HANG:     [],
};
/* ⭐ Lấy danh sách trạng thái được phép chuyển từ trạng thái hiện tại */
function layTrangThaiChoPhep(trangThaiHienTai, loaiHoaDon) {
    const key = String(trangThaiHienTai || "").trim().toUpperCase();
    const loai = String(loaiHoaDon || "").trim().toUpperCase();
    // Đơn online kết thúc quy trình xử lý khi đã giao hàng.
    if (loai === "ONLINE" && key === "DA_GIAO") return [];
    return TRANSITION_HOA_DON[key] || [];
}

/* ⭐ Đang ở trạng thái kết thúc (không đổi được nữa)? */
function laTrangThaiKetThuc(trangThai, loaiHoaDon) {
    const key = String(trangThai || "").trim().toUpperCase();
    const loai = String(loaiHoaDon || "").trim().toUpperCase();
    return key === "DA_THANH_TOAN" || key === "DA_HUY" || key === "HOAN_HANG"
        || (loai === "ONLINE" && key === "DA_GIAO");
}
const TRANG_THAI_THANH_TOAN = [
    "CHO_THANH_TOAN",
    "DA_THANH_TOAN",
    "THAT_BAI",
];
function formatTien(value) {
    const number = Number(value || 0);
    return (number.toLocaleString("vi-VN") +
        "đ");
}
function formatNgay(value) {
    if (!value) {
        return "-";
    }
    try {
        return new Date(value).toLocaleString("vi-VN");
    }
    catch {
        return String(value);
    }
}
function tenTrangThaiHoaDon(trangThai) {
    const map = {
        CHO_XAC_NHAN: "Chờ xác nhận",
        DA_XAC_NHAN: "Đã xác nhận",
        DANG_CHUAN_BI: "Đang chuẩn bị",
        DANG_GIAO: "Đang giao",
        DA_GIAO: "Đã giao",
        DA_THANH_TOAN: "Đã thanh toán",
        DA_HUY: "Đã hủy",
        HOAN_HANG: "Hoàn hàng",
    };
    return (map[trangThai] ||
        trangThai ||
        "-");
}
function getTrangThaiDonHangStyle(trangThai) {
    const styles = {
        CHO_XAC_NHAN: {
            background: "#fff3e0",
            color: "#ef6c00",
        },
        DA_XAC_NHAN: {
            background: "#e8f5e9",
            color: "#2e7d32",
        },
        DANG_CHUAN_BI: {
            background: "#ffebee",
            color: "#e53935",
        },
        DANG_GIAO: {
            background: "#f3e5f5",
            color: "#7e57c2",
        },
        DA_GIAO: {
            background: "#e8f5e9",
            color: "#2e9d5b",
        },
        DA_THANH_TOAN: {
            background: "#e8f5e9",
            color: "#2e7d32",
        },
        DA_HUY: {
            background: "#ffebee",
            color: "#c62828",
        },
        HOAN_HANG: {
            background: "#fff3e0",
            color: "#bf360c",
        },
    };

    return styles[trangThai] || {
        background: "#f5f5f5",
        color: "#666",
    };
}

function tenTrangThaiThanhToan(trangThai) {
    const map = {
        CHO_THANH_TOAN: "Chờ thanh toán",
        DA_THANH_TOAN: "Đã thanh toán",
        THAT_BAI: "Thanh toán thất bại",
    };
    return (map[trangThai] ||
        trangThai ||
        "-");
}
function tenLoaiHoaDon(loaiHoaDon) {
    const map = {
        ONLINE: "Online",
        TAI_QUAY: "Tại quầy",
    };
    return (map[loaiHoaDon] ||
        loaiHoaDon ||
        "-");
}
function tenPhuongThuc(phuongThuc) {
    const map = {
        COD: "Thanh toán khi nhận hàng",
        TIEN_MAT: "Tiền mặt",
        CHUYEN_KHOAN: "Chuyển khoản",
        VNPAY: "VNPay",
        MOMO: "MoMo",
    };
    return (map[phuongThuc] ||
        phuongThuc ||
        "-");
}
function hienThiChucVu(chucVu) {
    if (chucVu === "NHAN_VIEN_BAN_HANG") {
        return "Nhân viên bán hàng";
    }
    return chucVu || "-";
}
function hienThiTrangThaiNhanVien(trangThai) {
    if (trangThai === "HOAT_DONG" ||
        trangThai === "ACTIVE") {
        return "Hoạt động";
    }
    if (trangThai === "NGUNG_HOAT_DONG") {
        return "Ngừng hoạt động";
    }
    return trangThai || "-";
}
function layTenSanPham(chiTiet) {
    return (chiTiet?.sanPhamChiTiet?.sanPham
            ?.tenSanPham ||
        chiTiet?.sanPhamChiTiet?.sanPham
            ?.ten ||
        chiTiet?.sanPham?.tenSanPham ||
        "Sản phẩm");
}
function formatChartMoney(value) {
    const number = Number(value || 0);

    if (number >= 1000000) {
        const million = number / 1000000;
        return `${Number.isInteger(million) ? million : million.toFixed(1)}tr`;
    }

    if (number >= 1000) {
        const thousand = number / 1000;
        return `${Number.isInteger(thousand) ? thousand : thousand.toFixed(1)}k`;
    }

    return `${number.toLocaleString("vi-VN")}`;
}

function getHoaDonDate(hoaDon) {
    const value =
        hoaDon?.ngayLap ||
        hoaDon?.ngayTao ||
        hoaDon?.ngayCapNhat;

    if (!value) return null;

    const date = new Date(value);

    return Number.isNaN(date.getTime())
        ? null
        : date;
}

function toDateInputValue(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function DashboardContent({ eyebrow = "FSHOP ADMIN" }) {
    const [dashboardError, setDashboardError] = useState("");
    const [dateFrom, setDateFrom] = useState(() => {
        const now = new Date();
        return toDateInputValue(new Date(now.getFullYear(), now.getMonth(), 1));
    });
    const [dateTo, setDateTo] = useState(() => toDateInputValue(new Date()));
    const [exportingExcel, setExportingExcel] = useState(false);
    const [filterStatus, setFilterStatus] = useState("");
    const [filterOrderType, setFilterOrderType] = useState("");
    const [filterPaymentMethod, setFilterPaymentMethod] = useState("");
    // Chỉ lấy cache đúng khoảng ngày mặc định, tránh hiển thị nhầm số liệu của lần lọc trước.
    const initialDashboardParams = new URLSearchParams();
    if (dateFrom) initialDashboardParams.set("tuNgay", dateFrom);
    if (dateTo) initialDashboardParams.set("denNgay", dateTo);
    const initialDashboardCacheKey = initialDashboardParams.toString() || "default";
    const [dashboardStats, setDashboardStats] = useState(() => readDashboardCache(initialDashboardCacheKey));
    const [loadingDashboardStats, setLoadingDashboardStats] = useState(() => !readDashboardCache(initialDashboardCacheKey));

    // Một API backend trả số liệu đã tổng hợp, tránh gọi chi tiết từng hóa đơn/SP.
    useEffect(() => {
        let mounted = true;
        const params = new URLSearchParams();
        if (dateFrom) params.set("tuNgay", dateFrom);
        if (dateTo) params.set("denNgay", dateTo);
        if (filterStatus) params.set("trangThai", filterStatus);
        if (filterOrderType) params.set("loaiHoaDon", filterOrderType);
        if (filterPaymentMethod) params.set("phuongThucThanhToan", filterPaymentMethod);
        const cacheKey = params.toString() || "default";
        // Dữ liệu cache đã được nạp ở lazy initializer của useState.
        // Effect chỉ gọi API để đồng bộ dữ liệu mới, tránh setState đồng bộ trong effect.

        fetch(`${API}/admin/dashboard/thong-ke?${params.toString()}`, { cache: "no-store" })
            .then(async (response) => {
                const data = await response.json().catch(() => ({}));
                if (!response.ok) throw new Error(data?.message || "Không thể tải thống kê tổng quan");
                return data;
            })
            .then((data) => {
                if (mounted) {
                    setDashboardError("");
                    setDashboardStats(data);
                    writeDashboardCache(cacheKey, data);
                    writeDashboardCache("last", data);
                }
            })
            .catch((err) => {
                console.error("Lỗi tải thống kê tổng quan:", err);
                if (mounted) setDashboardError(err.message || "Không thể tải thống kê.");
            })
            .finally(() => {
                if (mounted) setLoadingDashboardStats(false);
            });

        return () => { mounted = false; };
    }, [dateFrom, dateTo, filterStatus, filterOrderType, filterPaymentMethod]);

    const productCount = Number(dashboardStats?.productCount || 0);
    const customerCount = Number(dashboardStats?.customerCount || 0);

    const totalRevenue = Number(dashboardStats?.totalRevenue || 0);
    const statusCounts = dashboardStats?.statusCounts || {};
    const revenueMap = new Map(
        (dashboardStats?.revenueByDate || []).map((item) => [item.date, Number(item.revenue || 0)])
    );
    // Biểu đồ sử dụng toàn bộ khoảng ngày đang lọc, không cố định 7 ngày cuối.
    // Tạo đủ từng ngày, kể cả ngày không phát sinh đơn, để người dùng đối chiếu dữ liệu.
    const chartEndDate = dateTo ? new Date(`${dateTo}T00:00:00`) : new Date();
    const chartStartDate = dateFrom
        ? new Date(`${dateFrom}T00:00:00`)
        : new Date(chartEndDate.getFullYear(), chartEndDate.getMonth(), chartEndDate.getDate() - 6);
    const validChartRange = !Number.isNaN(chartStartDate.getTime())
        && !Number.isNaN(chartEndDate.getTime())
        && chartStartDate <= chartEndDate;
    const chartDayCount = validChartRange
        ? Math.floor((chartEndDate - chartStartDate) / 86400000) + 1
        : 0;
    const revenueByDay = Array.from({ length: chartDayCount }, (_, index) => {
        const date = new Date(chartStartDate);
        date.setDate(chartStartDate.getDate() + index);
        return {
            date,
            revenue: revenueMap.get(toDateInputValue(date)) || 0,
            label: date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" })
        };
    });
    const maxRevenue = Math.max(...revenueByDay.map((item) => item.revenue), 1);
    const productPerformance = (dashboardStats?.products || []).map((product) => ({
        id: product.id,
        code: product.code || `SP${product.id}`,
        name: product.name || "Sản phẩm",
        stock: Number(product.stock || 0),
        sold: Number(product.sold || 0),
        revenue: Number(product.revenue || 0)
    }));
    const bestSellingProducts = [...productPerformance]
        .filter((product) => product.sold > 0)
        .sort((a, b) => b.sold - a.sold || b.revenue - a.revenue)
        .slice(0, 5);
    const slowMovingProducts = productPerformance
        .filter((product) => product.sold === 0 && product.stock > 0)
        .sort((a, b) => b.stock - a.stock)
        .slice(0, 5);
    const lowStockProducts = productPerformance
        .filter((product) => product.stock > 0 && product.stock <= 10)
        .sort((a, b) => a.stock - b.stock)
        .slice(0, 5);
    const topCustomers = dashboardStats?.topCustomers || [];
    const topBrands = dashboardStats?.topBrands || [];
    const totalBrandSold = topBrands.reduce((sum, brand) => sum + Number(brand.sold || 0), 0);
    const brandColors = ["#e53935", "#2563eb", "#16a34a", "#f59e0b", "#8b5cf6", "#0891b2", "#64748b"];
    let brandOffset = 0;
    const brandGradient = topBrands.length
        ? `conic-gradient(${topBrands.map((brand, index) => {
            const value = totalBrandSold > 0 ? Number(brand.sold || 0) / totalBrandSold * 100 : 0;
            const start = brandOffset;
            brandOffset += value;
            return `${brandColors[index % brandColors.length]} ${start}% ${brandOffset}%`;
        }).join(", ")})`
        : "conic-gradient(#e9edf2 0% 100%)";

    const handleExportExcel = async () => {
        if (exportingExcel) return;
        setExportingExcel(true);
        try {
            const params = new URLSearchParams();
            if (dateFrom) params.set("tuNgay", dateFrom);
            if (dateTo) params.set("denNgay", dateTo);
            if (filterStatus) params.set("trangThai", filterStatus);
            if (filterOrderType) params.set("loaiHoaDon", filterOrderType);
            if (filterPaymentMethod) params.set("phuongThucThanhToan", filterPaymentMethod);
            const response = await fetch(`${API}/admin/dashboard/xuat-excel?${params.toString()}`);
            if (!response.ok) {
                const message = await response.text();
                throw new Error(message || "Không thể xuất báo cáo Excel");
            }
            const blob = await response.blob();
            const url = URL.createObjectURL(blob);
            const link = document.createElement("a");
            link.href = url;
            link.download = `FShop_TongQuan_${dateFrom || "tat-ca"}_${dateTo || "tat-ca"}.xlsx`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (error) {
            alert(error.message || "Xuất Excel thất bại");
        } finally {
            setExportingExcel(false);
        }
    };

    return (
        <div className="admin-dashboard-content">
            <div className="admin-page-heading">
                <div>
                    <div className="admin-eyebrow">
                        {eyebrow}
                    </div>

                    <h1>Tổng quan</h1>

                    <p>
                        Theo dõi hoạt động kinh doanh
                        thực tế của cửa hàng.
                    </p>
                </div>

                <div className="admin-dashboard-date-filter">
                    <label>
                        <span>Từ ngày</span>
                        <input type="date" value={dateFrom} max={dateTo || undefined}
                               onChange={(event) => setDateFrom(event.target.value)} />
                    </label>
                    <label>
                        <span>Đến ngày</span>
                        <input type="date" value={dateTo} min={dateFrom || undefined}
                               onChange={(event) => setDateTo(event.target.value)} />
                    </label>
                    <button type="button" onClick={() => {
                        const now = new Date();
                        setDateFrom(toDateInputValue(new Date(now.getFullYear(), now.getMonth(), 1)));
                        setDateTo(toDateInputValue(now));
                    }}>Tháng này</button>
                    <button type="button" onClick={() => {
                        const now = new Date();
                        const start = new Date(now);
                        start.setDate(now.getDate() - 6);
                        setDateFrom(toDateInputValue(start));
                        setDateTo(toDateInputValue(now));
                    }}>7 ngày</button>
                    <select value={filterStatus} onChange={(event) => setFilterStatus(event.target.value)} aria-label="Lọc trạng thái đơn hàng">
                        <option value="">Tất cả trạng thái</option>
                        <option value="CHO_XAC_NHAN">Chờ xác nhận</option>
                        <option value="DA_XAC_NHAN">Đã xác nhận</option>
                        <option value="DANG_CHUAN_BI">Đang chuẩn bị</option>
                        <option value="DANG_GIAO">Đang giao</option>
                        <option value="DA_GIAO">Đã giao</option>
                        <option value="DA_THANH_TOAN">Đã thanh toán</option>
                        <option value="DA_HUY">Đã hủy</option>
                        <option value="HOAN_HANG">Hoàn hàng</option>
                    </select>
                    <select value={filterOrderType} onChange={(event) => setFilterOrderType(event.target.value)} aria-label="Lọc loại đơn hàng">
                        <option value="">Tất cả loại đơn</option>
                        <option value="ONLINE">Online</option>
                        <option value="TAI_QUAY">Tại quầy</option>
                    </select>
                    <select value={filterPaymentMethod} onChange={(event) => setFilterPaymentMethod(event.target.value)} aria-label="Lọc phương thức thanh toán">
                        <option value="">Tất cả thanh toán</option>
                        <option value="COD">COD</option>
                        <option value="TIEN_MAT">Tiền mặt</option>
                        <option value="CHUYEN_KHOAN">Chuyển khoản</option>
                    </select>
                    <button type="button" onClick={() => {
                        setFilterStatus("");
                        setFilterOrderType("");
                        setFilterPaymentMethod("");
                        const now = new Date();
                        setDateFrom(toDateInputValue(new Date(now.getFullYear(), now.getMonth(), 1)));
                        setDateTo(toDateInputValue(now));
                    }}>Đặt lại lọc</button>
                    <button
                        type="button"
                        className="dashboard-export-button"
                        onClick={handleExportExcel}
                        disabled={exportingExcel}
                        aria-busy={exportingExcel}
                    >
                        {exportingExcel ? "Đang tạo Excel..." : "↓ Xuất Excel"}
                    </button>
                </div>
            </div>

            {dashboardError ? (
                <div
                    className="admin-card"
                    style={{
                        marginBottom: "20px",
                        color: "#c62828",
                    }}
                >
                    {dashboardError}
                </div>
            ) : null}

            <div className="admin-stats dashboard-stats-expanded">
                <div className="admin-stat-card">
                    <div className="admin-stat-top"><div className="admin-stat-icon">₫</div></div>
                    <div className="admin-stat-value">{loadingDashboardStats ? "..." : formatTien(totalRevenue)}</div>
                    <div className="admin-stat-label">Tổng doanh thu đã ghi nhận</div>
                </div>
                <div className="admin-stat-card">
                    <div className="admin-stat-top"><div className="admin-stat-icon">▣</div></div>
                    <div className="admin-stat-value">{loadingDashboardStats ? "..." : formatTien(dashboardStats?.cashRevenue || 0)}</div>
                    <div className="admin-stat-label">Doanh thu tiền mặt</div>
                </div>
                <div className="admin-stat-card">
                    <div className="admin-stat-top"><div className="admin-stat-icon">⇄</div></div>
                    <div className="admin-stat-value">{loadingDashboardStats ? "..." : formatTien(dashboardStats?.transferRevenue || 0)}</div>
                    <div className="admin-stat-label">Doanh thu chuyển khoản</div>
                </div>
                <div className="admin-stat-card">
                    <div className="admin-stat-top"><div className="admin-stat-icon">⌂</div></div>
                    <div className="admin-stat-value">{loadingDashboardStats ? "..." : Number(dashboardStats?.counterOrderCount || 0).toLocaleString("vi-VN")}</div>
                    <div className="admin-stat-label">Tổng đơn tại quầy</div>
                </div>
                <div className="admin-stat-card">
                    <div className="admin-stat-top"><div className="admin-stat-icon">▤</div></div>
                    <div className="admin-stat-value">{loadingDashboardStats ? "..." : Number(dashboardStats?.onlineOrderCount || 0).toLocaleString("vi-VN")}</div>
                    <div className="admin-stat-label">Tổng đơn online</div>
                </div>
                <div className="admin-stat-card">
                    <div className="admin-stat-top"><div className="admin-stat-icon">◎</div></div>
                    <div className="admin-stat-value">{loadingDashboardStats ? "..." : customerCount.toLocaleString("vi-VN")}</div>
                    <div className="admin-stat-label">Tổng khách hàng</div>
                </div>
                <div className="admin-stat-card">
                    <div className="admin-stat-top"><div className="admin-stat-icon">□</div></div>
                    <div className="admin-stat-value">{loadingDashboardStats ? "..." : productCount.toLocaleString("vi-VN")}</div>
                    <div className="admin-stat-label">Tổng sản phẩm</div>
                </div>
            </div>

            <section className="admin-card dashboard-payment-breakdown">
                <div className="admin-card-heading">
                    <div>
                        <h2>Doanh thu theo kênh bán</h2>
                        <p>Phân chia theo hình thức thanh toán trong khoảng thời gian và bộ lọc đã chọn</p>
                    </div>
                </div>
                <div className="dashboard-payment-table-wrap">
                    <table className="dashboard-payment-table">
                        <thead>
                        <tr><th>Kênh bán</th><th>Tiền mặt</th><th>Chuyển khoản / Ví điện tử</th><th>Tổng</th></tr>
                        </thead>
                        <tbody>
                        <tr>
                            <th>Tại quầy</th>
                            <td>{loadingDashboardStats ? "..." : formatTien(dashboardStats?.counterCashRevenue || 0)}</td>
                            <td>{loadingDashboardStats ? "..." : formatTien(dashboardStats?.counterTransferRevenue || 0)}</td>
                            <td>{loadingDashboardStats ? "..." : formatTien(Number(dashboardStats?.counterCashRevenue || 0) + Number(dashboardStats?.counterTransferRevenue || 0))}</td>
                        </tr>
                        <tr>
                            <th>Online</th>
                            <td>{loadingDashboardStats ? "..." : formatTien(dashboardStats?.onlineCashRevenue || 0)}</td>
                            <td>{loadingDashboardStats ? "..." : formatTien(dashboardStats?.onlineTransferRevenue || 0)}</td>
                            <td>{loadingDashboardStats ? "..." : formatTien(Number(dashboardStats?.onlineCashRevenue || 0) + Number(dashboardStats?.onlineTransferRevenue || 0))}</td>
                        </tr>
                        </tbody>
                    </table>
                </div>
                <p className="dashboard-payment-note">Đơn COD online được tính vào tiền mặt; VNPay, MoMo và chuyển khoản được tính vào thanh toán điện tử.</p>
            </section>

            <div className="admin-dashboard-grid">
                <section className="admin-card revenue-card">
                    <div className="admin-card-heading">
                        <div>
                            <h2>Doanh thu</h2>

                            <p>
                                Doanh thu trong toàn bộ khoảng thời gian đã chọn
                            </p>
                        </div>

                        <strong>
                            {loadingDashboardStats ? "Đang tải..." : formatTien(totalRevenue)}
                        </strong>
                    </div>

                    <div className="revenue-chart">
                        <div className="chart-labels">
                            {[
                                5,
                                4,
                                3,
                                2,
                                1,
                                0,
                            ].map((level) => (
                                <span key={level}>
                                    {formatChartMoney(
                                        (maxRevenue /
                                            5) *
                                        level
                                    )}
                                </span>
                            ))}
                        </div>

                        <div className="chart-main" style={{ overflowX: "auto" }}>
                            <div className="chart-grid-lines">
                                <i />
                                <i />
                                <i />
                                <i />
                                <i />
                            </div>

                            <div
                                className="chart-bars"
                                style={{
                                    width: `${Math.max(100, revenueByDay.length * 48)}px`,
                                    right: "auto"
                                }}
                            >
                                {revenueByDay.map(
                                    (item) => (
                                        <div
                                            className="chart-bar-wrap"
                                            key={item.date.toISOString()}
                                            title={`${item.date.toLocaleDateString(
                                                "vi-VN"
                                            )}: ${formatTien(
                                                item.revenue
                                            )}`}
                                        >
                                            <div
                                                className="chart-bar"
                                                style={{
                                                    height:
                                                        item.revenue >
                                                        0
                                                            ? `${Math.max(
                                                                4,
                                                                (item.revenue /
                                                                    maxRevenue) *
                                                                100
                                                            )}%`
                                                            : "0%",
                                                }}
                                            />

                                            <span>
                                                {item.label}
                                            </span>
                                        </div>
                                    )
                                )}
                            </div>
                        </div>
                    </div>
                </section>

                <section className="admin-card">
                    <div className="admin-card-heading">
                        <div>
                            <h2>
                                Trạng thái đơn hàng
                            </h2>

                        </div>
                    </div>

                    <div className="order-status-list">
                        <div>
                            <span className="status-dot pending" />
                            <span>
                                Chờ xác nhận
                            </span>
                            <strong>
                                {loadingDashboardStats
                                    ? "..."
                                    : statusCounts.CHO_XAC_NHAN || 0}
                            </strong>
                        </div>

                        <div>
                            <span className="status-dot processing" />
                            <span>
                                Đang xử lý
                            </span>
                            <strong>
                                {loadingDashboardStats
                                    ? "..."
                                    : ((statusCounts.DA_XAC_NHAN || 0) + (statusCounts.DANG_CHUAN_BI || 0))}
                            </strong>
                        </div>

                        <div>
                            <span className="status-dot shipping" />
                            <span>
                                Đang giao
                            </span>
                            <strong>
                                {loadingDashboardStats
                                    ? "..."
                                    : statusCounts.DANG_GIAO || 0}
                            </strong>
                        </div>

                        <div>
                            <span className="status-dot done" />
                            <span>
                                Đã giao
                            </span>
                            <strong>
                                {loadingDashboardStats
                                    ? "..."
                                    : ((statusCounts.DA_GIAO || 0) + (statusCounts.DA_THANH_TOAN || 0))}
                            </strong>
                        </div>
                    </div>
                </section>
            </div>

            <section className="admin-card dashboard-brand-card">
                <div className="admin-card-heading">
                    <div>
                        <h2>Thương hiệu bán chạy</h2>
                        <p>Tỷ trọng theo tổng số đôi đã bán trong khoảng thời gian chọn</p>
                    </div>
                    <strong>{loadingDashboardStats ? "Đang tải..." : `${totalBrandSold.toLocaleString("vi-VN")} đôi`}</strong>
                </div>
                {loadingDashboardStats ? (
                    <div className="admin-product-stat-empty">Đang tổng hợp dữ liệu thương hiệu...</div>
                ) : topBrands.length === 0 ? (
                    <div className="admin-product-stat-empty">Chưa có dữ liệu bán hàng theo thương hiệu trong khoảng thời gian này.</div>
                ) : (
                    <div className="dashboard-brand-layout">
                        <div className="dashboard-brand-donut" style={{ background: brandGradient }}>
                            <div className="dashboard-brand-donut-hole">
                                <strong>{totalBrandSold.toLocaleString("vi-VN")}</strong>
                                <span>đôi đã bán</span>
                            </div>
                        </div>
                        <div className="dashboard-brand-legend">
                            {topBrands.map((brand, index) => {
                                const sold = Number(brand.sold || 0);
                                const percent = totalBrandSold ? sold / totalBrandSold * 100 : 0;
                                return (
                                    <div className="dashboard-brand-legend-row" key={brand.id}>
                                        <span className="dashboard-brand-color" style={{ background: brandColors[index % brandColors.length] }} />
                                        <span className="dashboard-brand-name">{brand.name}</span>
                                        <strong>{sold.toLocaleString("vi-VN")} đôi</strong>
                                        <small>{percent.toFixed(1)}%</small>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                )}
            </section>

            <div className="admin-dashboard-products-grid">
                <section className="admin-card">
                    <div className="admin-card-heading">
                        <div>
                            <h2>Sản phẩm bán chạy</h2>
                            <p>Top sản phẩm theo số lượng đã bán trong khoảng thời gian chọn</p>
                        </div>
                    </div>
                    {loadingDashboardStats ? (
                        <div className="admin-product-stat-empty">Đang tổng hợp dữ liệu...</div>
                    ) : bestSellingProducts.length === 0 ? (
                        <div className="admin-product-stat-empty">Chưa có sản phẩm phát sinh bán trong khoảng thời gian này.</div>
                    ) : (
                        <div className="admin-product-stat-list">
                            {bestSellingProducts.map((product, index) => (
                                <div className="admin-product-stat-row" key={product.id}>
                                    <span className="admin-product-stat-rank">{index + 1}</span>
                                    <div className="admin-product-stat-info">
                                        <strong>{product.name}</strong>
                                        <small>{product.code} · Tồn kho: {product.stock}</small>
                                    </div>
                                    <strong className="admin-product-stat-value">{product.sold.toLocaleString("vi-VN")} đôi</strong>
                                </div>
                            ))}
                        </div>
                    )}
                </section>

                <section className="admin-card">
                    <div className="admin-card-heading">
                        <div>
                            <h2>Sản phẩm bán chậm</h2>
                            <p>Các mẫu vẫn còn tồn kho</p>
                        </div>
                    </div>
                    {loadingDashboardStats ? (
                        <div className="admin-product-stat-empty">Đang tổng hợp dữ liệu...</div>
                    ) : slowMovingProducts.length === 0 ? (
                        <div className="admin-product-stat-empty">Không có sản phẩm tồn kho chưa bán trong khoảng thời gian này.</div>
                    ) : (
                        <div className="admin-product-stat-list">
                            {slowMovingProducts.map((product) => (
                                <div className="admin-product-stat-row" key={product.id}>
                                    <div className="admin-product-stat-info">
                                        <strong>{product.name}</strong>
                                        <small>{product.code}</small>
                                    </div>
                                    <strong className="admin-product-stock-value">Còn {product.stock} đôi</strong>
                                </div>
                            ))}
                        </div>
                    )}
                </section>
            </div>

            <div className="admin-dashboard-products-grid admin-dashboard-insights-grid">
                <section className="admin-card">
                    <div className="admin-card-heading">
                        <div>
                            <h2>Khách hàng mua nhiều</h2>
                            <p>Xếp hạng theo số đơn hàng; doanh thu dùng để phân hạng khi bằng số đơn, trong khoảng thời gian và bộ lọc đã chọn</p>
                        </div>
                    </div>
                    {loadingDashboardStats ? (
                        <div className="admin-product-stat-empty">Đang tổng hợp dữ liệu...</div>
                    ) : topCustomers.length === 0 ? (
                        <div className="admin-product-stat-empty">Chưa có dữ liệu khách hàng trong khoảng đã chọn.</div>
                    ) : (
                        <div className="admin-product-stat-list">
                            {topCustomers.map((customer, index) => (
                                <div className="admin-product-stat-row" key={customer.id}>
                                    <span className="admin-product-stat-rank">{index + 1}</span>
                                    <div className="admin-product-stat-info">
                                        <strong>{customer.name || `Khách hàng #${customer.id}`}</strong>
                                        <small>{Number(customer.orderCount || 0).toLocaleString("vi-VN")} đơn hàng</small>
                                    </div>
                                    <strong className="admin-product-stat-value">{formatTien(customer.revenue)}</strong>
                                </div>
                            ))}
                        </div>
                    )}
                </section>
                <section className="admin-card">
                    <div className="admin-card-heading">
                        <div>
                            <h2>Sản phẩm sắp hết hàng</h2>
                            <p>Các sản phẩm có tồn kho từ 1 đến 10 đôi</p>
                        </div>
                    </div>
                    {loadingDashboardStats ? (
                        <div className="admin-product-stat-empty">Đang kiểm tra tồn kho...</div>
                    ) : lowStockProducts.length === 0 ? (
                        <div className="admin-product-stat-empty">Không có sản phẩm nào sắp hết hàng.</div>
                    ) : (
                        <div className="admin-product-stat-list">
                            {lowStockProducts.map((product) => (
                                <div className="admin-product-stat-row" key={product.id}>
                                    <div className="admin-product-stat-info">
                                        <strong>{product.name}</strong>
                                        <small>{product.code}</small>
                                    </div>
                                    <strong className="admin-product-stock-warning">Còn {product.stock} đôi</strong>
                                </div>
                            ))}
                        </div>
                    )}
                </section>
            </div>
        </div>
    );
}

export function HoaDonContent({ taiKhoan, vaiTro = "ADMIN" }) {
    const cachedHoaDons = readAdminSessionCache("hoa-dons");
    const [hoaDons, setHoaDons] = useState(() => Array.isArray(cachedHoaDons) ? cachedHoaDons : []);
    const [loading, setLoading] = useState(() => !Array.isArray(cachedHoaDons));
    const [error, setError] = useState("");
    const [search, setSearch] = useState("");
    const [filterTrangThai, setFilterTrangThai] = useState("");
    const [filterLoai, setFilterLoai] = useState("");
    const [khoang, setKhoang] = useState({ from: "", to: "" });
    const [selectedHoaDon, setSelectedHoaDon] = useState(null);
    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 10;
    const [chiTiet, setChiTiet] = useState([]);
    const [thanhToan, setThanhToan] = useState(null);
    const [lichSu, setLichSu] = useState([]);
    const [loadingDetail, setLoadingDetail] = useState(false);
    const [detailError, setDetailError] = useState("");
    const [updatingStatus, setUpdatingStatus] = useState(false);
    // Người đang thao tác → ghi vào lịch sử đơn
    const actor = {
        vaiTro,
        nguoiThucHien: taiKhoan?.tenDangNhap || taiKhoan?.hoTen || (vaiTro === "ADMIN" ? "Admin" : "Nhân viên"),
        taiKhoanId: taiKhoan?.id || null,
    };
    const taiHoaDon = async (force = false) => {
        try {
            // Hien cache ngay sau F5; dong thoi tai ngam danh sach moi tu backend.
            const cached = readAdminSessionCache("hoa-dons");
            if (Array.isArray(cached)) {
                setHoaDons(cached);
                setLoading(false);
            } else if (force) {
                setLoading(true);
            }
            setError("");
            const danhSach = await getHoaDons(true);
            setHoaDons(danhSach);
        }
        catch (err) {
            console.error("Lỗi tải hóa đơn:", err);
            setError(err.message ||
                "Không thể kết nối tới máy chủ");
            setHoaDons([]);
        }
        finally {
            setLoading(false);
        }
    };
    useEffect(() => {
        // Luôn tải danh sách mới nhất khi mở mục Hóa đơn, bỏ qua cache cũ.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        taiHoaDon(false);
    }, []);
    const taiLichSu = async (id) => {
        const response = await fetch(`${API}/hoa-don/${id}/lich-su`);
        if (response.ok) {
            const data = await response.json();
            setLichSu(Array.isArray(data) ? data : []);
        }
    };
    const xemChiTiet = async (hoaDon) => {
        try {
            setSelectedHoaDon(hoaDon);
            setLoadingDetail(true);
            setDetailError("");
            setChiTiet([]);
            setThanhToan(null);
            setLichSu([]);
            const [chiTietResponse, thanhToanResponse, lichSuResponse,] = await Promise.all([
                fetch(`${API}/hoa-don/${hoaDon.id}/chi-tiet`),
                fetch(`${API}/hoa-don/${hoaDon.id}/thanh-toan`),
                fetch(`${API}/hoa-don/${hoaDon.id}/lich-su`),
            ]);
            if (chiTietResponse.ok) {
                const data = await chiTietResponse.json();
                setChiTiet(Array.isArray(data)
                    ? data
                    : []);
            }
            if (thanhToanResponse.ok) {
                const data = await thanhToanResponse.json();
                setThanhToan(data);
            }
            if (lichSuResponse.ok) {
                const data = await lichSuResponse.json();
                setLichSu(Array.isArray(data)
                    ? data
                    : []);
            }
        }
        catch (err) {
            console.error("Lỗi tải chi tiết:", err);
            setDetailError(err.message ||
                "Không thể tải chi tiết hóa đơn");
        }
        finally {
            setLoadingDetail(false);
        }
    };
    const capNhatTrangThai = async (trangThai) => {
        if (!selectedHoaDon) {
            return;
        }
        if (trangThai === "DA_HUY" &&
            !window.confirm("Hủy đơn này? Sau khi hủy sẽ không thể khôi phục.")) {
            return;
        }
        if (trangThai === "HOAN_HANG" &&
            !window.confirm("Khách không nhận hàng? Đơn sẽ chuyển sang Hoàn hàng và số lượng sản phẩm được cộng lại vào kho.")) {
            return;
        }
        try {
            setUpdatingStatus(true);
            const params = new URLSearchParams();
            params.append("trangThai", trangThai);
            params.append("vaiTro", actor.vaiTro);
            params.append("nguoiThucHien", actor.nguoiThucHien);
            if (actor.taiKhoanId) params.append("taiKhoanId", String(actor.taiKhoanId));
            const response = await fetch(`${API}/hoa-don/${selectedHoaDon.id}/trang-thai?${params.toString()}`, {
                method: "PUT",
            });
            const text = await response.text();
            let data = null;
            try {
                data = text
                    ? JSON.parse(text)
                    : null;
            }
            catch {
                data = null;
            }
            if (!response.ok) {
                throw new Error(data?.message ||
                    data?.error ||
                    text ||
                    "Không thể cập nhật trạng thái");
            }
            setSelectedHoaDon(data);
            setHoaDons((old) => old.map((item) => item.id ===
            data.id
                ? data
                : item));
            capNhatCacheHoaDon(data);
            await taiLichSu(data.id);
        }
        catch (err) {
            console.error(err);
            alert(err.message ||
                "Không thể cập nhật trạng thái");
        }
        finally {
            setUpdatingStatus(false);
        }
    };
    // Sau khi sửa thông tin giao hàng
    const sauKhiSuaThongTin = async (data) => {
        setSelectedHoaDon(data);
        setHoaDons((old) => old.map((item) => item.id === data.id ? data : item));
        capNhatCacheHoaDon(data);
        await taiLichSu(data.id);
    };
    const danhSachLoc = hoaDons.filter((hoaDon) => {
        const keyword = search
            .trim()
            .toLowerCase();
        const kh = layThongTinKhach(hoaDon);
        const maHoaDon = String(hoaDon.maHoaDon ||
            "").toLowerCase();
        const matchSearch = !keyword ||
            maHoaDon.includes(keyword) ||
            kh.ten.toLowerCase().includes(keyword) ||
            kh.sdt.toLowerCase().includes(keyword) ||
            String(kh.id || "").includes(keyword);
        const matchTrangThai = !filterTrangThai ||
            hoaDon.trangThai ===
            filterTrangThai;
        const matchLoai = !filterLoai ||
            hoaDon.loaiHoaDon ===
            filterLoai;
        const matchNgay = trongKhoangNgay(getHoaDonDate(hoaDon), khoang.from, khoang.to);
        return (matchSearch &&
            matchTrangThai &&
            matchLoai &&
            matchNgay);
    }).sort((a, b) => new Date(getHoaDonDate(b) || 0) - new Date(getHoaDonDate(a) || 0));

    const totalPages = Math.max(
        1,
        Math.ceil(danhSachLoc.length / itemsPerPage)
    );

    const currentItems = danhSachLoc.slice(
        (currentPage - 1) * itemsPerPage,
        currentPage * itemsPerPage
    );

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setCurrentPage(1);
    }, [search, filterTrangThai, filterLoai, khoang.from, khoang.to]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setCurrentPage((page) =>
            Math.min(page, totalPages)
        );
    }, [totalPages]);

    const tongTienLoc = danhSachLoc.reduce((sum, item) => item.trangThai === "DA_HUY" || item.trangThai === "HOAN_HANG" ? sum : sum + Number(item.tongThanhToan || 0), 0);

    return (<div style={{
        padding: "4px",
    }}>

        <div style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: "12px",
            marginBottom: "12px",
            flexWrap: "wrap",
        }}>

            <div>
                <div className="admin-eyebrow">
                    {vaiTro === "ADMIN" ? "FSHOP ADMIN" : "FSHOP NHÂN VIÊN"}
                </div>
                <h1 style={{ margin: "2px 0 0", fontSize: "24px" }}>
                    Hóa đơn
                </h1>
            </div>

            <button type="button" className="hd-btn ghost" onClick={() => taiHoaDon(true)} disabled={loading}>
                {loading ? "Đang tải..." : "↻ Làm mới"}
            </button>

        </div>

        <section className="admin-card" style={{ marginBottom: "12px", padding: "12px 14px" }}>

            <div className="hd-toolbar">

                <input className="hd-search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm mã hóa đơn, tên, SĐT, ID khách..." />

                <select value={filterTrangThai} onChange={(e) => setFilterTrangThai(e.target.value)}>
                    <option value="">Tất cả trạng thái</option>
                    {TRANG_THAI_HOA_DON.map((item) => (<option key={item} value={item}>
                        {tenTrangThaiHoaDon(item)}
                    </option>))}
                </select>

                <select value={filterLoai} onChange={(e) => setFilterLoai(e.target.value)}>
                    <option value="">Tất cả loại</option>
                    <option value="ONLINE">Online</option>
                    <option value="TAI_QUAY">Tại quầy</option>
                </select>

            </div>

            <div className="hd-toolbar" style={{ marginBottom: 0 }}>
                <DateRangeFilter from={khoang.from} to={khoang.to} onChange={setKhoang} />
            </div>

        </section>

        <section className="admin-card" style={{ padding: "12px 14px" }}>

            <p className="hd-summary">
                <strong>{danhSachLoc.length}</strong> hóa đơn
                {" · "}tổng giá trị (không tính đơn hủy): <strong>{formatTien(tongTienLoc)}</strong>
            </p>

            {loading ? (<div style={{
                padding: "40px",
                textAlign: "center",
                color: "#777",
            }}>
                Đang tải hóa đơn...
            </div>) : error ? (<div style={{
                padding: "24px",
                textAlign: "center",
                color: "#c62828",
            }}>

                <div style={{
                    marginBottom: "12px",
                }}>
                    {error}
                </div>

                <button type="button" className="hd-btn ghost" onClick={() => taiHoaDon(true)}>
                    Thử lại
                </button>

            </div>) : danhSachLoc.length ===
            0 ? (<div style={{
                padding: "40px",
                textAlign: "center",
                color: "#777",
            }}>
                Không có hóa đơn.
            </div>) : (<div style={{
                overflowX: "auto",
            }}>

                <table className="admin-table hd-table">

                    <thead>

                    <tr>
                        <th>Mã hóa đơn</th>
                        <th>Khách hàng</th>
                        <th>Ngày lập</th>
                        <th>Loại</th>
                        <th>Tổng tiền</th>
                        <th>Trạng thái</th>
                        <th></th>
                    </tr>

                    </thead>

                    <tbody>

                    {currentItems.map((hoaDon) => {
                        const kh = layThongTinKhach(hoaDon);
                        const tt = getTrangThaiDonHangStyle(hoaDon.trangThai);
                        return (<tr key={hoaDon.id}>

                            <td className="hd-code">
                                {hoaDon.maHoaDon}
                            </td>

                            <td className="hd-cell-customer">
                                {kh.ten}{kh.id ? <span style={{ color: "#98a2b3" }}> #{kh.id}</span> : null}
                                {kh.sdt && <small>{kh.sdt}</small>}
                            </td>

                            <td className="hd-nowrap">
                                {formatNgay(hoaDon.ngayLap)}
                            </td>

                            <td className="hd-nowrap">
                                {tenLoaiHoaDon(hoaDon.loaiHoaDon)}
                            </td>

                            <td className="hd-nowrap">
                                <strong>
                                    {formatTien(hoaDon.tongThanhToan)}
                                </strong>
                            </td>

                            <td>
                                <span className="hd-badge" style={tt}>
                                    {tenTrangThaiHoaDon(hoaDon.trangThai)}
                                </span>
                            </td>

                            <td style={{ textAlign: "right" }}>
                                <button type="button" className="hd-btn ghost" onClick={() => xemChiTiet(hoaDon)}>
                                    Xem
                                </button>
                            </td>

                        </tr>);
                    })}

                    </tbody>

                </table>

                <CompactPager page={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} />

            </div>)}

        </section>

        {selectedHoaDon && (<div onClick={() => setSelectedHoaDon(null)} style={{
            position: "fixed",
            inset: 0,
            background: "rgba(15, 18, 25, .58)",
            backdropFilter: "blur(4px)",
            WebkitBackdropFilter: "blur(4px)",
            zIndex: 9999,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "20px",
        }}>

            <div onClick={(e) => e.stopPropagation()} style={{
                width: "min(900px, 100%)",
                maxHeight: "92vh",
                overflowY: "auto",
                background: "#fff",
                border: "1px solid rgba(255,255,255,.8)",
                borderRadius: "16px",
                padding: "18px 22px",
                boxShadow: "0 28px 90px rgba(15, 23, 42, .28)",
                position: "relative",
            }}>

                <div style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: "14px",
                    marginBottom: "14px",
                }}>

                    <div>
                        <div style={{ color: "#8791a2", fontSize: "11px", fontWeight: 700, letterSpacing: ".08em" }}>
                            CHI TIẾT HÓA ĐƠN
                        </div>
                        <h2 style={{ margin: "2px 0 0", color: "#111827", fontSize: "20px", fontWeight: 800 }}>
                            {selectedHoaDon.maHoaDon}
                            <span className="hd-badge" style={{ ...getTrangThaiDonHangStyle(selectedHoaDon.trangThai), marginLeft: 10, fontSize: 12, verticalAlign: "middle" }}>
                                {tenTrangThaiHoaDon(selectedHoaDon.trangThai)}
                            </span>
                        </h2>
                    </div>

                    <button
                        type="button"
                        aria-label="Đóng chi tiết hóa đơn"
                        title="Đóng"
                        onClick={() => setSelectedHoaDon(null)}
                        className="hd-btn ghost"
                        style={{ width: 34, padding: 0, fontSize: 20, lineHeight: 1 }}
                    >
                        ×
                    </button>

                </div>

                {detailError && (<div className="hd-error" style={{ marginBottom: 12 }}>
                    {detailError}
                </div>)}

                <div className="hd-info" style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))", marginBottom: 16 }}>
                    <div><span>Khách hàng</span><strong>{layThongTinKhach(selectedHoaDon).ten}</strong></div>
                    <div><span>Ngày lập</span><strong>{formatNgay(selectedHoaDon.ngayLap)}</strong></div>
                    <div><span>Loại</span><strong>{tenLoaiHoaDon(selectedHoaDon.loaiHoaDon)}</strong></div>
                    <div><span>Tổng tiền</span><strong style={{ color: "#e53935" }}>{formatTien(selectedHoaDon.tongThanhToan)}</strong></div>
                </div>

                <TongKetTienHoaDon order={selectedHoaDon} formatMoney={formatTien} />

                <ThongTinGiaoHang
                    order={selectedHoaDon}
                    api={API}
                    actor={actor}
                    onSaved={sauKhiSuaThongTin}
                />

                <section className="hd-section">
                    <div className="hd-section-head"><h3>Xử lý hóa đơn</h3></div>
                    {(() => {
                        const ttHienTai = String(selectedHoaDon.trangThai || "").toUpperCase();
                        const loaiHoaDon = String(selectedHoaDon.loaiHoaDon || "").trim().toUpperCase();
                        const cacTrangThaiDuocPhep = layTrangThaiChoPhep(ttHienTai, loaiHoaDon);
                        // Nhân viên xử lý quy trình vận hành; các thao tác hủy/hoàn và xác nhận thanh toán dành cho Admin.
                        const dsChoPhep = vaiTro === "ADMIN"
                            ? cacTrangThaiDuocPhep
                            : cacTrangThaiDuocPhep.filter((status) => !["DA_HUY", "HOAN_HANG", "DA_THANH_TOAN"].includes(status));
                        const ketThuc = laTrangThaiKetThuc(ttHienTai, loaiHoaDon);
                        // 🔒 Trạng thái kết thúc → không cho đổi
                        if (ketThuc) {
                            const laHuy = ttHienTai === "DA_HUY" || ttHienTai === "HOAN_HANG";
                            return (
                                <div style={{
                                    padding: "10px 14px",
                                    background: laHuy ? "#fdecea" : "#eaf7ed",
                                    color: laHuy ? "#c0392b" : "#24833b",
                                    borderRadius: 8,
                                    fontWeight: 700,
                                    fontSize: 13,
                                    display: "inline-block",
                                }}>
                                    {ttHienTai === "HOAN_HANG"
                                        ? "↩️ Khách không nhận hàng — đã hoàn kho, không thể thay đổi"
                                        : laHuy
                                            ? "❌ Hóa đơn đã bị hủy — không thể thay đổi"
                                            : loaiHoaDon === "ONLINE" && ttHienTai === "DA_GIAO"
                                                ? "✅ Đơn online đã giao hàng — hoàn tất xử lý, không cần cập nhật thêm"
                                                : "✅ Hóa đơn đã hoàn tất — không thể thay đổi"}
                                </div>
                            );
                        }
                        const btnLabels = {
                            DA_XAC_NHAN: "Xác nhận đơn hàng",
                            DANG_CHUAN_BI: "Chuẩn bị hàng",
                            DANG_GIAO: "Bắt đầu giao hàng",
                            DA_GIAO: "Đã giao hàng",
                            DA_THANH_TOAN: "Xác nhận thanh toán",
                            DA_HUY: "Hủy đơn",
                            HOAN_HANG: "Khách không nhận – hoàn hàng",
                        };
                        return (
                            <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
                                <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                                    {dsChoPhep.map((trangThaiMoi) => (
                                        <button
                                            key={trangThaiMoi}
                                            type="button"
                                            className={`hd-btn ${trangThaiMoi === "DA_HUY" || trangThaiMoi === "HOAN_HANG" ? "danger" : "primary"}`}
                                            onClick={() => capNhatTrangThai(trangThaiMoi)}
                                            disabled={updatingStatus}
                                        >
                                            {updatingStatus ? "Đang xử lý..." : (btnLabels[trangThaiMoi] || tenTrangThaiHoaDon(trangThaiMoi))}
                                        </button>
                                    ))}
                                </div>
                                {ttHienTai !== "CHO_XAC_NHAN" && (
                                    <div className="hd-hint">
                                        🔒 Đơn đã được xác nhận nên không thể hủy.
                                    </div>
                                )}
                            </div>
                        );
                    })()}
                </section>

                <section className="hd-section">
                    <div className="hd-section-head"><h3>Chi tiết sản phẩm</h3></div>
                    {loadingDetail ? (<div className="hd-muted">
                        Đang tải...
                    </div>) : chiTiet.length ===
                    0 ? (<div className="hd-muted">
                        Không có sản phẩm.
                    </div>) : (<div style={{
                        overflowX: "auto",
                    }}>
                        <table className="admin-table hd-table">
                            <thead>
                            <tr>
                                <th>Sản phẩm</th>
                                <th>SKU</th>
                                <th>SL</th>
                                <th>Đơn giá</th>
                                <th>Thành tiền</th>
                            </tr>
                            </thead>
                            <tbody>
                            {chiTiet.map((item) => {
                                const spct = item.sanPhamChiTiet;
                                return (<tr key={item.id}>
                                    <td>{layTenSanPham(item)}</td>
                                    <td>{spct?.maSku || "-"}</td>
                                    <td>{item.soLuong}</td>
                                    <td className="hd-nowrap">{formatTien(item.donGia)}</td>
                                    <td className="hd-nowrap"><strong>{formatTien(item.thanhTien)}</strong></td>
                                </tr>);
                            })}
                            </tbody>
                        </table>
                    </div>)}
                </section>

                <section className="hd-section">
                    <div className="hd-section-head"><h3>Thanh toán</h3></div>
                    {(() => {
                        const ds = Array.isArray(thanhToan)
                            ? thanhToan
                            : (thanhToan ? [thanhToan] : []);
                        if (!ds.length) {
                            return <div className="hd-muted">Chưa có thông tin thanh toán.</div>;
                        }
                        if (ds.length === 1) {
                            const tt = ds[0];
                            return (
                                <div className="hd-info" style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))" }}>
                                    <div><span>Phương thức</span><strong>{tenPhuongThuc(tt.phuongThuc)}</strong></div>
                                    <div><span>Số tiền</span><strong>{formatTien(tt.soTien)}</strong></div>
                                    <div><span>Trạng thái</span><strong>{tenTrangThaiThanhToan(tt.trangThai)}</strong></div>
                                    <div><span>Ngày thanh toán</span><strong>{formatNgay(tt.ngayThanhToan)}</strong></div>
                                </div>
                            );
                        }
                        return (
                            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                                <div className="hd-info" style={{ gridTemplateColumns: "repeat(2, minmax(0, 1fr))" }}>
                                    <div><span>Phương thức</span><strong>Kết hợp</strong></div>
                                    <div><span>Tổng</span><strong>{formatTien(ds.reduce((s, x) => s + Number(x.soTien || 0), 0))}</strong></div>
                                </div>
                                {ds.map((tt) => (
                                    <div key={tt.id || tt.phuongThuc} className="hd-info" style={{ gridTemplateColumns: "repeat(4, minmax(0, 1fr))", background: "#fafbfc", borderRadius: 8, padding: "8px 12px" }}>
                                        <div><span>Phương thức</span><strong>{tenPhuongThuc(tt.phuongThuc)}</strong></div>
                                        <div><span>Số tiền</span><strong>{formatTien(tt.soTien)}</strong></div>
                                        <div><span>Trạng thái</span><strong>{tenTrangThaiThanhToan(tt.trangThai)}</strong></div>
                                        <div><span>Ngày thanh toán</span><strong>{formatNgay(tt.ngayThanhToan)}</strong></div>
                                    </div>
                                ))}
                            </div>
                        );
                    })()}
                </section>

                <details className="hd-section">
                    <summary style={{ cursor: "pointer", fontWeight: 700, fontSize: 15, color: "#1f2937", marginBottom: 8 }}>
                        Voucher áp dụng cho đơn hàng
                    </summary>
                    {(() => {
                        const voucher = selectedHoaDon.voucher;
                        const voucherShip = selectedHoaDon.voucherFreeship;
                        const coVoucherGiam = Boolean(voucher);
                        const coFreeship = Boolean(voucherShip);
                        const loaiGiam = String(voucher?.loaiGiam || "").toUpperCase();
                        const giaTriGiam = Number(voucher?.giaTriGiam || 0);
                        const giamToiDa = voucher?.giamToiDa;
                        const tienGiamThucTe = Number(selectedHoaDon.tienGiam || 0);
                        const labelLoaiGiam = loaiGiam === "PHAN_TRAM"
                            ? `${giaTriGiam}%`
                            : loaiGiam === "SO_TIEN"
                                ? formatTien(giaTriGiam)
                                : (loaiGiam || "Không rõ");

                        if (!coVoucherGiam && !coFreeship) {
                            return <div style={{ color: "#777" }}>Đơn hàng này không có thông tin voucher được lưu.</div>;
                        }

                        return <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))", gap: "14px" }}>
                            {coVoucherGiam && <div style={{ padding: "17px", borderRadius: "14px", background: "#fff", border: "1px solid #f0e5e7", boxShadow: "0 4px 14px rgba(31,41,55,.035)" }}>
                                <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "13px" }}>
                                    <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "44px", height: "44px", borderRadius: "12px", background: "#ffe7eb", color: "#e11d48", fontSize: "22px" }}>◆</span>
                                    <div>
                                        <div style={{ fontSize: "12px", color: "#667085", fontWeight: 700, marginBottom: "5px" }}>VOUCHER GIẢM GIÁ</div>
                                        <strong style={{ display: "inline-block", fontSize: "18px", color: "#c81e1e", marginRight: "8px" }}>
                                            {voucher.maVoucher || voucher.maGiamGia || "Voucher giảm giá"}
                                        </strong>
                                        {loaiGiam === "PHAN_TRAM" && <span style={{ display: "inline-block", padding: "5px 9px", borderRadius: "7px", background: "#fff0f2", color: "#c81e1e", fontSize: "12px", fontWeight: 800 }}>↓ Giảm {giaTriGiam}%</span>}
                                    </div>
                                </div>
                                {voucher.tenVoucher && <div style={{ marginBottom: "11px", color: "#667085", fontSize: "13px" }}>{voucher.tenVoucher}</div>}
                                <div style={{ display: "grid", gap: "0", fontSize: "14px" }}>
                                    <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", padding: "9px 0", borderBottom: "1px solid #f0f1f3" }}><span>Loại giảm</span><strong>{labelLoaiGiam}</strong></div>
                                    {loaiGiam === "PHAN_TRAM" && <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", padding: "9px 0", borderBottom: "1px solid #f0f1f3" }}><span>Giảm tối đa</span><strong>{giamToiDa != null ? formatTien(giamToiDa) : "Không giới hạn"}</strong></div>}
                                    {loaiGiam === "SO_TIEN" && <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", padding: "9px 0", borderBottom: "1px solid #f0f1f3" }}><span>Mức giảm</span><strong>{formatTien(giaTriGiam)}</strong></div>}
                                    <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", padding: "9px 0 2px" }}><span>Số tiền đã giảm</span><strong style={{ color: "#159447" }}>{formatTien(tienGiamThucTe)}</strong></div>
                                </div>
                            </div>}

                            {coFreeship && <div style={{ padding: "17px", borderRadius: "14px", background: "#fff", border: "1px solid #e1edf9", boxShadow: "0 4px 14px rgba(31,41,55,.035)" }}>
                                <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "13px" }}>
                                    <span style={{ display: "inline-flex", alignItems: "center", justifyContent: "center", width: "44px", height: "44px", borderRadius: "12px", background: "#e6f2ff", color: "#1680d6", fontSize: "22px" }}>➜</span>
                                    <div>
                                        <div style={{ fontSize: "12px", color: "#667085", fontWeight: 700, marginBottom: "5px" }}>VOUCHER FREESHIP</div>
                                        <strong style={{ display: "inline-block", fontSize: "18px", color: "#c81e1e", marginRight: "8px" }}>
                                            {voucherShip.maVoucher || voucherShip.maGiamGia || "FREESHIP"}
                                        </strong>
                                        <span style={{ display: "inline-block", padding: "5px 9px", borderRadius: "7px", background: "#eaf4ff", color: "#1670b9", fontSize: "12px", fontWeight: 800 }}>Miễn phí vận chuyển</span>
                                    </div>
                                </div>
                                {voucherShip.tenVoucher && <div style={{ marginBottom: "11px", color: "#667085", fontSize: "13px" }}>{voucherShip.tenVoucher}</div>}
                                <div style={{ display: "grid", gap: "0", fontSize: "14px" }}>
                                    <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", padding: "9px 0", borderBottom: "1px solid #f0f1f3" }}><span>Loại giảm</span><strong>Miễn phí vận chuyển</strong></div>
                                    <div style={{ display: "flex", justifyContent: "space-between", gap: "12px", padding: "9px 0 2px" }}><span>Phí vận chuyển sau giảm</span><strong style={{ color: "#159447" }}>{formatTien(selectedHoaDon.phiVanChuyen || 0)}</strong></div>
                                </div>
                            </div>}
                        </div>;
                    })()}

                </details>

                <section className="hd-section" style={{ marginBottom: 0 }}>
                    <div className="hd-section-head"><h3>Lịch sử hóa đơn</h3></div>
                    <LichSuHoaDonList items={lichSu} tenTrangThai={tenTrangThaiHoaDon} formatNgay={formatNgay} />
                </section>
            </div>
        </div>)}
    </div>);
}
function ThanhToanContent({ taiKhoan }) {
    const cachedHoaDons = readAdminSessionCache("hoa-dons");
    const cachedThanhToans = readAdminSessionCache("thanh-toans");
    const [hoaDons, setHoaDons] = useState(() => Array.isArray(cachedHoaDons) ? cachedHoaDons : []);
    const [thanhToans, setThanhToans] = useState(() => cachedThanhToans && typeof cachedThanhToans === "object" ? cachedThanhToans : {});
    const [loading, setLoading] = useState(() => !Array.isArray(cachedHoaDons));
    const [error, setError] = useState("");
    const [search, setSearch] = useState("");
    const [filterTrangThai, setFilterTrangThai] = useState("");
    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 5;

    // Lay tat ca thanh toan bang mot truy van DTO gon, khong tai ca entity HoaDon.
    const taiThanhToanNen = async () => {
        const response = await fetch(`${API}/hoa-don/thanh-toan/danh-sach`);
        if (!response.ok) throw new Error("Không thể tải danh sách thanh toán");
        const data = await response.json();
        const map = {};
        (Array.isArray(data) ? data : []).forEach((payment) => {
            const hoaDonId = payment?.hoaDonId;
            if (hoaDonId != null && !map[hoaDonId]) {
                map[hoaDonId] = { ...payment, hoaDon: { id: hoaDonId } };
            }
        });
        setThanhToans(map);
        writeAdminSessionCache("thanh-toans", map);
        adminDataCache.thanhToans = map;
    };

    const taiThanhToan = async () => {
        try {
            const cachedInvoices = readAdminSessionCache("hoa-dons");
            const cachedPayments = readAdminSessionCache("thanh-toans");
            if (Array.isArray(cachedInvoices)) {
                setHoaDons(cachedInvoices);
                setLoading(false);
            }
            if (cachedPayments && typeof cachedPayments === "object") {
                setThanhToans(cachedPayments);
            }
            setError("");
            // Tai hoa don va thanh toan song song; cache van hien ngay trong luc cho.
            const [danhSach] = await Promise.all([
                getHoaDons(true),
                taiThanhToanNen(),
            ]);
            setHoaDons(danhSach);
            setLoading(false);
        }
        catch (err) {
            console.error("Lỗi tải thanh toán:", err);
            if (!Array.isArray(readAdminSessionCache("hoa-dons"))) {
                setError(err.message || "Không thể kết nối tới máy chủ");
                setHoaDons([]);
            }
            setLoading(false);
        }
    };
    useEffect(() => {
        taiThanhToan();
    }, []);
    const xacNhanThanhToan = async (hoaDon, thanhToan) => {
        if (!thanhToan) {
            alert("Hóa đơn chưa có bản ghi thanh toán.");
            return;
        }
        if (thanhToan.trangThai ===
            "DA_THANH_TOAN") {
            alert("Khoản thanh toán này đã được xác nhận.");
            return;
        }
        try {
            const paymentResponse = await fetch(`${API}/hoa-don/thanh-toan`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    id: thanhToan.id,
                    hoaDon: {
                        id: hoaDon.id,
                    },
                    phuongThuc: thanhToan.phuongThuc,
                    trangThai: "DA_THANH_TOAN",
                    maGiaoDich: thanhToan.maGiaoDich,
                }),
            });
            const paymentText = await paymentResponse.text();
            let paymentData = null;
            try {
                paymentData =
                    paymentText
                        ? JSON.parse(paymentText)
                        : null;
            }
            catch {
                paymentData =
                    null;
            }
            if (!paymentResponse.ok) {
                throw new Error(paymentData?.message ||
                    paymentData?.error ||
                    paymentText ||
                    "Không thể cập nhật thanh toán");
            }
            const params = new URLSearchParams();
            params.append("trangThai", "DA_THANH_TOAN");
            params.append("ghiChu", "Admin xác nhận đã thanh toán");
            params.append("vaiTro", "ADMIN");
            params.append("nguoiThucHien", taiKhoan?.tenDangNhap || "Admin");
            if (taiKhoan?.id) params.append("taiKhoanId", String(taiKhoan.id));
            const invoiceResponse = await fetch(`${API}/hoa-don/${hoaDon.id}/trang-thai?${params.toString()}`, {
                method: "PUT",
            });
            if (!invoiceResponse.ok) {
                const invoiceText = await invoiceResponse.text();
                throw new Error(invoiceText ||
                    "Không thể cập nhật trạng thái hóa đơn");
            }
            // Cập nhật ngay trên giao diện, không tải lại toàn bộ danh sách.
            setThanhToans((prev) => {
                const next = {
                    ...prev,
                    [hoaDon.id]: {
                        ...prev[hoaDon.id],
                        ...thanhToan,
                        trangThai: "DA_THANH_TOAN",
                    },
                };
                writeAdminSessionCache("thanh-toans", next);
                return next;
            });
            setHoaDons((prev) => {
                const next = prev.map((item) => item.id === hoaDon.id
                    ? { ...item, trangThai: "DA_THANH_TOAN" }
                    : item);
                writeAdminSessionCache("hoa-dons", next);
                adminDataCache.hoaDons = next;
                return next;
            });
            alert("Đã xác nhận thanh toán thành công.");
        }
        catch (err) {
            console.error("Lỗi xác nhận thanh toán:", err);
            alert(err.message ||
                "Không thể xác nhận thanh toán");
        }
    };
    const danhSachLoc = hoaDons.filter((hoaDon) => {
        const payment = thanhToans[hoaDon.id];
        const keyword = search
            .trim()
            .toLowerCase();
        const maHoaDon = String(hoaDon.maHoaDon ||
            "").toLowerCase();
        const tenKhachHang = String(hoaDon
                .khachHang
                ?.hoTen ||
            hoaDon
                .diaChi
                ?.tenNguoiNhan ||
            "").toLowerCase();
        const matchSearch = !keyword ||
            maHoaDon.includes(keyword) ||
            tenKhachHang.includes(keyword);
        const matchTrangThai = !filterTrangThai ||
            payment?.trangThai ===
            filterTrangThai;
        return (matchSearch &&
            matchTrangThai);
    });

    const totalPages = Math.max(
        1,
        Math.ceil(danhSachLoc.length / itemsPerPage)
    );

    const currentItems = danhSachLoc.slice(
        (currentPage - 1) * itemsPerPage,
        currentPage * itemsPerPage
    );

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setCurrentPage(1);
    }, [search, filterTrangThai]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setCurrentPage((page) =>
            Math.min(page, totalPages)
        );
    }, [totalPages]);

    return (<div style={{
        padding: "4px",
    }}>

        <div style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-start",
            gap: "20px",
            marginBottom: "24px",
            flexWrap: "wrap",
        }}>

            <div>

                <div className="admin-eyebrow">
                    FSHOP ADMIN
                </div>

                <h1 style={{
                    margin: "5px 0 8px",
                }}>
                    Thanh toán
                </h1>

                <p style={{
                    margin: 0,
                    color: "#777",
                }}>
                    Quản lý trạng thái
                    thanh toán của
                    các hóa đơn.
                </p>

            </div>

            <button type="button" onClick={taiThanhToan} style={{
                border: "1px solid #ddd",
                background: "#fff",
                padding: "10px 16px",
                borderRadius: "8px",
                cursor: "pointer",
                fontWeight: 600,
            }}>
                ↻ Làm mới
            </button>

        </div>

        <section className="admin-card" style={{
            marginBottom: "20px",
        }}>

            <div style={{
                display: "grid",
                gridTemplateColumns: "1fr 220px",
                gap: "12px",
            }}>

                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm mã hóa đơn hoặc tên khách hàng..." style={{
                    width: "100%",
                    boxSizing: "border-box",
                    padding: "12px 14px",
                    border: "1px solid #ddd",
                    borderRadius: "8px",
                }}/>

                <select value={filterTrangThai} onChange={(e) => setFilterTrangThai(e.target
                    .value)} style={{
                    padding: "12px 14px",
                    border: "1px solid #ddd",
                    borderRadius: "8px",
                    background: "#fff",
                }}>

                    <option value="">
                        Tất cả thanh toán
                    </option>

                    {TRANG_THAI_THANH_TOAN.map((item) => (<option key={item} value={item}>
                        {tenTrangThaiThanhToan(item)}
                    </option>))}

                </select>

            </div>

        </section>

        <section className="admin-card">

            <div className="admin-card-heading">

                <div>

                    <h2>
                        Danh sách thanh toán
                    </h2>

                    <p>
                        {danhSachLoc.length} hóa đơn
                    </p>

                </div>

            </div>

            {loading ? (<div style={{
                padding: "50px",
                textAlign: "center",
                color: "#777",
            }}>
                Đang tải thanh toán...
            </div>) : error ? (<div style={{
                padding: "30px",
                textAlign: "center",
                color: "#c62828",
            }}>
                {error}
            </div>) : danhSachLoc.length ===
            0 ? (<div style={{
                padding: "50px",
                textAlign: "center",
                color: "#777",
            }}>
                Không có thanh toán.
            </div>) : (<div style={{
                overflowX: "auto",
            }}>

                <table className="admin-table payment-compact-table">
                    <thead>

                    <tr>

                        <th style={{ width: "8%" }}>
                            ID thanh toán
                        </th>

                        <th style={{ width: "16%" }}>
                            Mã hóa đơn
                        </th>

                        <th style={{ width: "12%" }}>
                            Khách hàng
                        </th>

                        <th style={{ width: "9%" }}>
                            Phương thức
                        </th>

                        <th style={{ width: "10%" }}>
                            Số tiền
                        </th>

                        <th style={{ width: "10%" }}>
                            Mã giao dịch
                        </th>

                        <th style={{ width: "12%" }}>
                            Trạng thái
                        </th>

                        <th style={{ width: "12%" }}>
                            Ngày thanh toán
                        </th>

                        <th style={{ width: "11%" }}>
                            Thao tác
                        </th>

                    </tr>

                    </thead>

                    <tbody>

                    {currentItems.map((hoaDon) => {
                        const payment = thanhToans[hoaDon.id];
                        return (<tr key={hoaDon.id}>

                            <td>
                                #{payment?.id || "-"}
                            </td>

                            <td>
                                <strong>
                                    {hoaDon.maHoaDon}
                                </strong>
                            </td>

                            <td>
                                {hoaDon
                                        .khachHang
                                        ?.hoTen ||
                                    hoaDon
                                        .diaChi
                                        ?.tenNguoiNhan ||
                                    "Khách lẻ"}
                            </td>

                            <td>
                                {tenPhuongThuc(payment
                                    ?.phuongThuc)}
                            </td>

                            <td>
                                <strong>
                                    {formatTien(payment
                                            ?.soTien ??
                                        hoaDon.tongThanhToan)}
                                </strong>
                            </td>

                            <td>
                                {payment
                                        ?.maGiaoDich ||
                                    "-"}
                            </td>

                            <td>

                                                <span style={{
                                                    display: "inline-block",
                                                    padding: "5px 10px",
                                                    borderRadius: "20px",
                                                    background: payment
                                                        ?.trangThai ===
                                                    "DA_THANH_TOAN"
                                                        ? "#e8f5e9"
                                                        : payment
                                                            ?.trangThai ===
                                                        "THAT_BAI"
                                                            ? "#ffebee"
                                                            : "#fff3e0",
                                                    color: payment
                                                        ?.trangThai ===
                                                    "DA_THANH_TOAN"
                                                        ? "#2e7d32"
                                                        : payment
                                                            ?.trangThai ===
                                                        "THAT_BAI"
                                                            ? "#c62828"
                                                            : "#ef6c00",
                                                    fontSize: "12px",
                                                    fontWeight: 600,
                                                }}>
                                                    {tenTrangThaiThanhToan(payment
                                                        ?.trangThai)}
                                                </span>

                            </td>

                            <td>
                                {formatNgay(payment
                                    ?.ngayThanhToan)}
                            </td>

                            <td style={{ textAlign: "center", whiteSpace: "nowrap" }}>

                                {payment &&
                                payment.trangThai !==
                                "DA_THANH_TOAN" ? (<button type="button" onClick={() => xacNhanThanhToan(hoaDon, payment)} style={{
                                    border: "none",
                                    background: "#2e7d32",
                                    color: "#fff",
                                    padding: "8px 12px",
                                    minWidth: "92px",
                                    borderRadius: "7px",
                                    cursor: "pointer",
                                    fontWeight: 700,
                                    whiteSpace: "nowrap",
                                }}>
                                    ✓ Xác nhận
                                </button>) : (<span style={{
                                    color: "#2e7d32",
                                    fontWeight: 700,
                                    whiteSpace: "nowrap",
                                }}>
                                                        ✓ Hoàn tất
                                                    </span>)}

                            </td>

                        </tr>);
                    })}

                    <tr>
                        <td colSpan={9}>
                            <div
                                style={{
                                    display: "flex",
                                    justifyContent: "center",
                                    alignItems: "center",
                                    gap: "8px",
                                    padding: "12px"
                                }}
                            >
                                <button
                                    type="button"
                                    onClick={() =>
                                        setCurrentPage((page) =>
                                            Math.max(1, page - 1)
                                        )
                                    }
                                    disabled={currentPage === 1}
                                    style={{
                                        border: "none",
                                        background: "none",
                                        fontSize: "24px",
                                        color:
                                            currentPage === 1
                                                ? "#ccc"
                                                : "#999"
                                    }}
                                >
                                    ←
                                </button>

                                {Array.from(
                                    { length: totalPages },
                                    (_, index) => index + 1
                                ).map((page) => (
                                    <button
                                        key={page}
                                        type="button"
                                        onClick={() =>
                                            setCurrentPage(page)
                                        }
                                        style={{
                                            width: "46px",
                                            height: "46px",
                                            border: "none",
                                            borderRadius: "10px",
                                            background:
                                                currentPage === page
                                                    ? "#c94f3f"
                                                    : "transparent",
                                            color:
                                                currentPage === page
                                                    ? "#fff"
                                                    : "#999",
                                            fontWeight: 600,
                                            cursor: "pointer"
                                        }}
                                    >
                                        {page}
                                    </button>
                                ))}

                                <button
                                    type="button"
                                    onClick={() =>
                                        setCurrentPage((page) =>
                                            Math.min(
                                                totalPages,
                                                page + 1
                                            )
                                        )
                                    }
                                    disabled={
                                        currentPage === totalPages
                                    }
                                    style={{
                                        border: "none",
                                        background: "none",
                                        fontSize: "24px",
                                        color:
                                            currentPage === totalPages
                                                ? "#ccc"
                                                : "#999"
                                    }}
                                >
                                    →
                                </button>
                            </div>
                        </td>
                    </tr>

                    </tbody>

                </table>

            </div>)}

        </section>

    </div>);
}
const searchInputStyle = {
    width: "400px",
    maxWidth: "100%",
    height: "58px",
    boxSizing: "border-box",
    padding: "0 18px",
    border: "1px solid #d9d9d9",
    borderRadius: "10px",
    fontSize: "18px",
    color: "#222",
    outline: "none",
    background: "#fff"
};
function CustomerContent() {
    const [customers, setCustomers] = useState(() => readAdminSessionCache("khach-hangs") || adminDataCache.khachHangs || []);
    const [search, setSearch] = useState("");
    const [loading, setLoading] = useState(() => !readAdminSessionCache("khach-hangs"));
    const [refreshing, setRefreshing] = useState(false);
    const [selected, setSelected] = useState(null);
    const [addresses, setAddresses] = useState([]);
    const [currentPage, setCurrentPage] = useState(1);

    const itemsPerPage = 5;

    const taiKhachHang = async (force = false) => {
        try {
            if (force) {
                setRefreshing(true);
            } else {
                setLoading(true);
            }

            const danhSach = await getKhachHangs(force);

            // Khách đăng ký mới có ID lớn hơn.
            // Ưu tiên ID giảm dần để khách mới luôn nằm đầu danh sách.
            const danhSachDaSapXep = [...danhSach].sort((a, b) => {
                return Number(b?.id || 0) - Number(a?.id || 0);
            });

            setCustomers(danhSachDaSapXep);
        }
        catch (err) {
            console.error("Lỗi tải khách hàng:", err);
        }
        finally {
            setLoading(false);
            setRefreshing(false);
        }
    };

    useEffect(() => {
        // Lần đầu vào trang Khách hàng luôn lấy dữ liệu mới nhất từ backend.
        // Không phụ thuộc cache cũ.
        // eslint-disable-next-line react-hooks/set-state-in-effect
        taiKhachHang(true);
    }, []);

    useEffect(() => {
        const taiLaiNgay = () => {
            // Xóa cache cũ để chắc chắn lấy khách vừa đăng ký.
            adminDataCache.khachHangs = null;
            adminDataCache.khachHangsPromise = null;
            taiKhachHang(true);
        };

        // Register và Admin cùng chạy trong một tab/app.
        const xuLyKhachHangMoi = (event) => {
            if (event?.detail?.type === "KHACH_HANG_MOI") {
                taiLaiNgay();
            }
        };

        window.addEventListener(
            "fshop-khach-hang-moi",
            xuLyKhachHangMoi
        );

        // Register và Admin mở ở hai tab khác nhau.
        let channel = null;

        try {
            if ("BroadcastChannel" in window) {
                channel = new BroadcastChannel("fshop-khach-hang");

                channel.onmessage = (event) => {
                    if (event?.data?.type === "KHACH_HANG_MOI") {
                        taiLaiNgay();
                    }
                };
            }
        } catch (error) {
            console.error(
                "Không thể tạo BroadcastChannel:",
                error
            );
        }

        // Fallback cho trình duyệt không hỗ trợ BroadcastChannel.
        const xuLyStorage = (event) => {
            if (
                event.key === "fshop-khach-hang-moi" &&
                event.newValue
            ) {
                taiLaiNgay();
            }
        };

        window.addEventListener("storage", xuLyStorage);

        return () => {
            window.removeEventListener(
                "fshop-khach-hang-moi",
                xuLyKhachHangMoi
            );
            window.removeEventListener(
                "storage",
                xuLyStorage
            );

            if (channel) {
                channel.close();
            }
        };

    }, []);

    const filtered = customers.filter((item) => {
        const keyword = search.trim().toLowerCase();

        const hoTen = String(
            item?.hoTen ||
            item?.tenNguoiNhan ||
            ""
        ).toLowerCase();

        const tenDangNhap = String(
            item?.taiKhoan?.tenDangNhap ||
            item?.tenDangNhap ||
            ""
        ).toLowerCase();

        const soDienThoai = String(
            item?.soDienThoai ||
            item?.taiKhoan?.soDienThoai ||
            ""
        ).toLowerCase();

        const id = String(item?.id || "").toLowerCase();

        return (
            !keyword ||
            hoTen.includes(keyword) ||
            tenDangNhap.includes(keyword) ||
            soDienThoai.includes(keyword) ||
            id.includes(keyword)
        );
    });

    const totalPages = Math.max(
        1,
        Math.ceil(filtered.length / itemsPerPage)
    );

    const currentItems = filtered.slice(
        (currentPage - 1) * itemsPerPage,
        currentPage * itemsPerPage
    );

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setCurrentPage(1);
    }, [search]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setCurrentPage((page) => Math.min(page, totalPages));
    }, [totalPages]);

    const formatGioiTinh = (value) => {
        const v = String(value || "").trim().toUpperCase();

        if (v === "NAM") return "Nam";
        if (v === "NU" || v === "NỮ") return "Nữ";
        if (v === "KHAC" || v === "KHÁC") return "Khác";

        return value || "-";
    };

    const formatNgaySinh = (value) => {
        if (!value) return "-";

        const parts = String(value).split("-");

        if (parts.length !== 3) {
            return String(value);
        }

        const [year, month, day] = parts;

        return `${day}/${month}/${year}`;
    };

    const xemChiTiet = async (customer) => {
        setSelected(customer);
        setAddresses([]);

        try {
            const response = await fetch(
                `${API}/dia-chi/khach-hang/${customer.id}`
            );

            if (!response.ok) {
                return;
            }

            const data = await response.json();
            setAddresses(Array.isArray(data) ? data : []);
        }
        catch (err) {
            console.error("Lỗi tải địa chỉ khách hàng:", err);
        }
    };

    const dongChiTiet = () => {
        setSelected(null);
        setAddresses([]);
    };

    const diaChiMacDinh = addresses.find(
        (item) =>
            item?.macDinh === true ||
            item?.macDinh === 1 ||
            item?.macDinh === "true"
    );

    return (
        <div className="admin-dashboard-content">
            <div className="admin-page-heading">
                <div>
                    <div className="admin-eyebrow">
                        FSHOP ADMIN
                    </div>

                    <h1>Khách hàng</h1>

                    <p>
                        Quản lý thông tin khách hàng.
                    </p>
                </div>
            </div>

            <section className="admin-card">
                <div
                    className="customer-toolbar"
                    style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        gap: "12px",
                        flexWrap: "wrap"
                    }}
                >
                    <input
                        className="customer-search-input"
                        style={{
                            width: "400px",
                            maxWidth: "100%",
                            height: "58px",
                            boxSizing: "border-box",
                            padding: "0 18px",
                            border: "1px solid #ddd",
                            borderRadius: "10px",
                            fontSize: "16px",
                            color: "#222",
                            outline: "none",
                            background: "#fff"
                        }}
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Tìm ID, tên, tên đăng nhập hoặc số điện thoại..."
                    />

                    <button
                        type="button"
                        onClick={() => taiKhachHang(true)}
                        disabled={refreshing}
                        style={{
                            height: "58px",
                            padding: "0 18px",
                            border: "1px solid #ddd",
                            borderRadius: "10px",
                            background: "#fff",
                            cursor: refreshing
                                ? "not-allowed"
                                : "pointer",
                            fontWeight: 600,
                            opacity: refreshing ? 0.6 : 1,
                            whiteSpace: "nowrap"
                        }}
                    >
                        {refreshing
                            ? "Đang cập nhật..."
                            : "↻ Làm mới"}
                    </button>
                </div>
            </section>

            <section className="admin-card">
                <div className="admin-card-heading">
                    <div>
                        <h2>Danh sách khách hàng</h2>
                        <p>
                            Tổng: {filtered.length} khách hàng
                        </p>
                    </div>
                </div>

                <div className="admin-table-scroll">
                    <table className="admin-table">
                        <thead>
                        <tr>
                            <th>ID</th>
                            <th>Họ tên</th>
                            <th>Tên đăng nhập</th>
                            <th>Số điện thoại</th>
                            <th>Giới tính</th>
                            <th>Thao tác</th>
                        </tr>
                        </thead>

                        <tbody>
                        {loading ? (
                            <tr>
                                <td
                                    colSpan="6"
                                    className="customer-empty"
                                >
                                    Đang tải khách hàng...
                                </td>
                            </tr>
                        ) : currentItems.length > 0 ? (
                            currentItems.map((item) => (
                                <tr key={item.id}>
                                    <td>
                                        #{item.id}
                                    </td>

                                    <td>
                                        <strong>
                                            {item?.hoTen ||
                                                item?.tenNguoiNhan ||
                                                item?.taiKhoan?.hoTen ||
                                                "Khách hàng mới"}
                                        </strong>
                                    </td>

                                    <td>
                                        {item?.taiKhoan?.tenDangNhap ||
                                            item?.tenDangNhap ||
                                            "-"}
                                    </td>

                                    <td>
                                        {item?.soDienThoai ||
                                            item?.taiKhoan?.soDienThoai ||
                                            "-"}
                                    </td>

                                    <td>
                                        {formatGioiTinh(
                                            item?.gioiTinh
                                        )}
                                    </td>

                                    <td>
                                        <button
                                            type="button"
                                            onClick={() =>
                                                xemChiTiet(item)
                                            }
                                            style={{
                                                border: "1px solid #ddd",
                                                background: "#fff",
                                                color: "#222",
                                                padding: "8px 16px",
                                                borderRadius: "9px",
                                                cursor: "pointer",
                                                fontSize: "14px",
                                                fontWeight: 600
                                            }}
                                        >
                                            Xem
                                        </button>
                                    </td>
                                </tr>
                            ))
                        ) : (
                            <tr>
                                <td
                                    colSpan="6"
                                    className="customer-empty"
                                >
                                    Không tìm thấy khách hàng.
                                </td>
                            </tr>
                        )}
                        </tbody>
                    </table>
                </div>

                {filtered.length > 0 && (
                    <div
                        style={{
                            display: "flex",
                            justifyContent: "center",
                            alignItems: "center",
                            gap: "8px",
                            padding: "20px 0 5px",
                            flexWrap: "wrap"
                        }}
                    >
                        <button
                            type="button"
                            onClick={() =>
                                setCurrentPage((page) =>
                                    Math.max(1, page - 1)
                                )
                            }
                            disabled={currentPage === 1}
                            style={{
                                width: "56px",
                                height: "46px",
                                border: "1px solid #ddd",
                                borderRadius: "10px",
                                background: "#fff",
                                fontSize: "20px",
                                color:
                                    currentPage === 1
                                        ? "#ccc"
                                        : "#222",
                                cursor:
                                    currentPage === 1
                                        ? "default"
                                        : "pointer"
                            }}
                        >
                            ←
                        </button>

                        {Array.from(
                            { length: totalPages },
                            (_, index) => index + 1
                        ).map((page) => (
                            <button
                                key={page}
                                type="button"
                                onClick={() =>
                                    setCurrentPage(page)
                                }
                                style={{
                                    width: "46px",
                                    height: "46px",
                                    border: "none",
                                    borderRadius: "10px",
                                    background:
                                        currentPage === page
                                            ? "#c94f3f"
                                            : "transparent",
                                    color:
                                        currentPage === page
                                            ? "#fff"
                                            : "#777",
                                    fontWeight: 600,
                                    cursor: "pointer"
                                }}
                            >
                                {page}
                            </button>
                        ))}

                        <button
                            type="button"
                            onClick={() =>
                                setCurrentPage((page) =>
                                    Math.min(
                                        totalPages,
                                        page + 1
                                    )
                                )
                            }
                            disabled={
                                currentPage === totalPages
                            }
                            style={{
                                width: "56px",
                                height: "46px",
                                border: "1px solid #ddd",
                                borderRadius: "10px",
                                background: "#fff",
                                fontSize: "20px",
                                color:
                                    currentPage === totalPages
                                        ? "#ccc"
                                        : "#222",
                                cursor:
                                    currentPage === totalPages
                                        ? "default"
                                        : "pointer"
                            }}
                        >
                            →
                        </button>
                    </div>
                )}
            </section>

            {selected && (
                <div
                    onClick={dongChiTiet}
                    style={{
                        position: "fixed",
                        inset: 0,
                        background: "rgba(0,0,0,.45)",
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "center",
                        zIndex: 9999,
                        padding: "20px"
                    }}
                >
                    <div
                        onClick={(e) => e.stopPropagation()}
                        style={{
                            width: "min(650px,100%)",
                            maxHeight: "90vh",
                            overflowY: "auto",
                            background: "#fff",
                            borderRadius: "14px",
                            padding: "25px",
                            boxShadow:
                                "0 20px 60px rgba(0,0,0,.18)"
                        }}
                    >
                        <div
                            style={{
                                display: "flex",
                                justifyContent: "space-between",
                                alignItems: "center",
                                marginBottom: "20px"
                            }}
                        >
                            <h2 style={{ margin: 0 }}>
                                Chi tiết khách hàng
                            </h2>

                            <button
                                type="button"
                                onClick={dongChiTiet}
                                style={{
                                    border: "none",
                                    background: "transparent",
                                    fontSize: "30px",
                                    cursor: "pointer",
                                    lineHeight: 1
                                }}
                            >
                                ×
                            </button>
                        </div>

                        <div
                            style={{
                                display: "grid",
                                gridTemplateColumns:
                                    "1fr 1fr",
                                gap: "14px",
                                marginBottom: "25px"
                            }}
                        >
                            <div>
                                <strong>ID</strong>
                                <p>#{selected.id}</p>
                            </div>

                            <div>
                                <strong>Họ tên</strong>
                                <p>
                                    {selected?.hoTen ||
                                        selected?.tenNguoiNhan ||
                                        "Khách hàng mới"}
                                </p>
                            </div>

                            <div>
                                <strong>Tên đăng nhập</strong>
                                <p>
                                    {selected?.taiKhoan
                                            ?.tenDangNhap ||
                                        selected?.tenDangNhap ||
                                        "-"}
                                </p>
                            </div>

                            <div>
                                <strong>Số điện thoại</strong>
                                <p>
                                    {selected?.soDienThoai ||
                                        selected?.taiKhoan
                                            ?.soDienThoai ||
                                        "-"}
                                </p>
                            </div>

                            <div>
                                <strong>Ngày sinh</strong>
                                <p>
                                    {formatNgaySinh(
                                        selected?.ngaySinh
                                    )}
                                </p>
                            </div>

                            <div>
                                <strong>Giới tính</strong>
                                <p>
                                    {formatGioiTinh(
                                        selected?.gioiTinh
                                    )}
                                </p>
                            </div>
                        </div>

                        <h3>Địa chỉ mặc định</h3>

                        {diaChiMacDinh ? (
                            <div
                                style={{
                                    padding: "14px",
                                    border: "1px solid #eee",
                                    borderRadius: "10px",
                                    background: "#fafafa"
                                }}
                            >
                                <strong>
                                    {diaChiMacDinh?.tenNguoiNhan ||
                                        "Chưa cập nhật"}
                                </strong>

                                <div
                                    style={{
                                        marginTop: "7px"
                                    }}
                                >
                                    SĐT:{" "}
                                    {diaChiMacDinh?.soDienThoai ||
                                        "-"}
                                </div>

                                <div
                                    style={{
                                        marginTop: "7px"
                                    }}
                                >
                                    Địa chỉ:{" "}
                                    {diaChiMacDinh?.diaChi ||
                                        diaChiMacDinh?.diaChiChiTiet ||
                                        diaChiMacDinh?.chiTiet ||
                                        "-"}
                                </div>
                            </div>
                        ) : (
                            <p style={{ color: "#777" }}>
                                Khách hàng chưa có địa chỉ mặc định.
                            </p>
                        )}
                    </div>
                </div>
            )}
        </div>
    );
}
function EmployeeContent() {
    const [employees, setEmployees] = useState(() => readAdminSessionCache("nhan-viens") || []);
    const [search, setSearch] = useState("");
    const [loading, setLoading] = useState(() => !readAdminSessionCache("nhan-viens"));
    const [selected, setSelected] = useState(null);
    const [selectedEdit, setSelectedEdit] = useState(null);
    const [showAdd, setShowAdd] = useState(false);
    const [showEdit, setShowEdit] = useState(false);
    const [saving, setSaving] = useState(false);
    const [deleting, setDeleting] = useState(false);
    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 5;
    const [form, setForm] = useState({
        tenDangNhap: "",
        matKhau: "",
        hoTen: "",
        soDienThoai: "",
        chucVu: "",
        trangThai: "HOAT_DONG",
        ngayVaoLam: ""
    });
    const taiNhanVien = async () => {
        try {
            const res = await fetch(`${API}/nhan-vien`, { cache: "no-store" });
            if (res.ok) {
                const data = await res.json();
                const list = Array.isArray(data) ? data : [];
                setEmployees(list);
                writeAdminSessionCache("nhan-viens", list);
            }
        }
        catch (err) {
            console.error(err);
        }
        finally {
            setLoading(false);
        }
    };
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        taiNhanVien();
    }, []);
    const filtered = employees.filter((item) => `${item.hoTen} ${item.taiKhoan?.tenDangNhap || ""} ${item.soDienThoai || ""} ${item.chucVu || ""}`
        .toLowerCase()
        .includes(search.toLowerCase()));

    const totalPages = Math.max(
        1,
        Math.ceil(filtered.length / itemsPerPage)
    );

    const currentItems = filtered.slice(
        (currentPage - 1) * itemsPerPage,
        currentPage * itemsPerPage
    );

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setCurrentPage(1);
    }, [search]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setCurrentPage((page) =>
            Math.min(page, totalPages)
        );
    }, [totalPages]);

    const formatNgay = (value) => {
        if (!value)
            return "-";
        const [year, month, day] = value.split("-");
        return `${day}/${month}/${year}`;
    };
    const handleChange = (e) => {
        setForm({
            ...form,
            [e.target.name]: e.target.value
        });
    };
    const xemChiTiet = (item) => {
        setSelected(item);
    };
    const moSua = (item) => {
        setSelected(null);
        setSelectedEdit(item);
        setForm({
            tenDangNhap: item.taiKhoan?.tenDangNhap || "",
            matKhau: "",
            hoTen: item.hoTen || "",
            soDienThoai: item.soDienThoai || "",
            chucVu: item.chucVu || "",
            trangThai: item.trangThai || "HOAT_DONG",
            ngayVaoLam: item.ngayVaoLam || ""
        });
        setShowEdit(true);
    };
    const suaNhanVien = async (e) => {
        e.preventDefault();
        if (!form.hoTen || !form.chucVu) {
            alert("Vui lòng nhập đầy đủ thông tin bắt buộc.");
            return;
        }
        try {
            setSaving(true);
            const response = await fetch(`${API}/nhan-vien/${selectedEdit.id}`, {
                method: "PUT",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    hoTen: form.hoTen,
                    soDienThoai: form.soDienThoai,
                    chucVu: form.chucVu,
                    trangThai: form.trangThai,
                    ngayVaoLam: form.ngayVaoLam || null
                })
            });
            if (!response.ok) {
                const text = await response.text();
                throw new Error(text || "Không thể sửa nhân viên");
            }
            alert("Sửa nhân viên thành công.");
            setShowEdit(false);
            setSelectedEdit(null);
            await taiNhanVien();
        }
        catch (err) {
            alert(err.message || "Không thể sửa nhân viên");
        }
        finally {
            setSaving(false);
        }
    };
    const xoaNhanVien = async (item) => {
        if (!window.confirm(`Bạn có chắc muốn xóa nhân viên ${item.hoTen}?`)) {
            return;
        }
        try {
            setDeleting(true);
            const response = await fetch(`${API}/nhan-vien/${item.id}`, {
                method: "DELETE"
            });
            if (!response.ok) {
                const text = await response.text();
                throw new Error(text || "Không thể xóa nhân viên");
            }
            alert("Xóa nhân viên thành công.");
            setSelected(null);
            setSelectedEdit(null);
            await taiNhanVien();
        }
        catch (err) {
            alert(err.message || "Không thể xóa nhân viên");
        }
        finally {
            setDeleting(false);
        }
    };
    const themNhanVien = async (e) => {
        e.preventDefault();
        if (!form.tenDangNhap ||
            !form.matKhau ||
            !form.hoTen ||
            !form.chucVu) {
            alert("Vui lòng nhập đầy đủ thông tin bắt buộc.");
            return;
        }
        try {
            setSaving(true);
            const response = await fetch(`${API}/nhan-vien`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json"
                },
                body: JSON.stringify({
                    hoTen: form.hoTen,
                    soDienThoai: form.soDienThoai,
                    chucVu: form.chucVu,
                    trangThai: form.trangThai,
                    ngayVaoLam: form.ngayVaoLam || null,
                    taiKhoan: {
                        tenDangNhap: form.tenDangNhap,
                        matKhau: form.matKhau
                    }
                })
            });
            const text = await response.text();
            let data = null;
            try {
                data = text ? JSON.parse(text) : null;
            }
            catch {
                data = null;
            }
            if (!response.ok) {
                throw new Error(data?.message ||
                    data?.error ||
                    text ||
                    "Không thể thêm nhân viên");
            }
            alert("Thêm nhân viên thành công.");
            setForm({
                tenDangNhap: "",
                matKhau: "",
                hoTen: "",
                soDienThoai: "",
                chucVu: "",
                trangThai: "HOAT_DONG",
                ngayVaoLam: ""
            });
            setShowAdd(false);
            await taiNhanVien();
        }
        catch (err) {
            alert(err.message || "Không thể thêm nhân viên");
        }
        finally {
            setSaving(false);
        }
    };
    return (<div className="admin-dashboard-content">
        <div className="admin-page-heading">
            <div>
                <div className="admin-eyebrow">FSHOP ADMIN</div>
                <h1>Nhân viên</h1>
                <p>Quản lý thông tin nhân viên.</p>
            </div>

            <button type="button" className="customer-add-button" onClick={() => setShowAdd(true)} style={{
                border: "none",
                background: "#111",
                color: "#fff",
                padding: "16px 24px",
                borderRadius: "14px",
                cursor: "pointer",
                fontSize: "18px",
                fontWeight: 500,
                minWidth: "174px"
            }}>
                + Thêm nhân viên
            </button>
        </div>

        <section className="admin-card">
            <div className="customer-toolbar">
                <input className="customer-search-input" style={searchInputStyle} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm tên, tên đăng nhập, số điện thoại hoặc chức vụ..."/>
            </div>
        </section>

        <section className="admin-card">
            <div className="admin-table-scroll">
                <table className="admin-table">
                    <thead>
                    <tr>
                        <th>ID</th>
                        <th>Họ tên</th>
                        <th>Tên đăng nhập</th>
                        <th>Số điện thoại</th>
                        <th>Chức vụ</th>
                        <th>Ngày vào làm</th>
                        <th>Thao tác</th>
                    </tr>
                    </thead>

                    <tbody>
                    {loading ? (<tr>
                        <td colSpan="7" className="customer-empty">
                            Đang tải nhân viên...
                        </td>
                    </tr>) : filtered.length ? (currentItems.map((item) => (<tr key={item.id}>
                        <td>#{item.id}</td>
                        <td><strong>{item.hoTen}</strong></td>
                        <td>{item.taiKhoan?.tenDangNhap || "-"}</td>
                        <td>{item.soDienThoai || "-"}</td>
                        <td>
                            {hienThiChucVu(item.chucVu)}
                        </td>
                        <td>{formatNgay(item.ngayVaoLam)}</td>
                        <td>
                            <div style={{ display: "flex", gap: "6px" }}>
                                <button type="button" onClick={() => xemChiTiet(item)} style={{
                                    border: "1px solid #ddd",
                                    background: "#fff",
                                    color: "#222",
                                    padding: "8px 16px",
                                    borderRadius: "9px",
                                    cursor: "pointer",
                                    fontSize: "16px",
                                    fontWeight: 400
                                }}>
                                    Xem
                                </button>
                                <button type="button" onClick={() => moSua(item)} style={{
                                    border: "1px solid #ddd",
                                    background: "#fff",
                                    color: "#222",
                                    padding: "8px 16px",
                                    borderRadius: "9px",
                                    cursor: "pointer",
                                    fontSize: "16px",
                                    fontWeight: 400
                                }}>
                                    Sửa
                                </button>
                                <button type="button" onClick={() => xoaNhanVien(item)} disabled={deleting} style={{
                                    border: "1px solid #f3d6d1",
                                    background: "#fff3f1",
                                    color: "#c84b3c",
                                    padding: "8px 16px",
                                    borderRadius: "9px",
                                    cursor: deleting ? "not-allowed" : "pointer",
                                    fontSize: "16px",
                                    fontWeight: 400
                                }}>
                                    Xóa
                                </button>
                            </div>
                        </td>
                    </tr>))) : (<tr>
                        <td colSpan="7" className="customer-empty">
                            Không có nhân viên.
                        </td>
                    </tr>)}

                    {!loading && filtered.length > 0 && (
                        <tr>
                            <td colSpan={7}>
                                <div
                                    style={{
                                        display: "flex",
                                        justifyContent: "center",
                                        alignItems: "center",
                                        gap: "8px",
                                        padding: "12px"
                                    }}
                                >
                                    <button
                                        type="button"
                                        onClick={() =>
                                            setCurrentPage((page) =>
                                                Math.max(1, page - 1)
                                            )
                                        }
                                        disabled={currentPage === 1}
                                        style={{
                                            width: "56px",
                                            height: "56px",
                                            border: "1px solid #ddd",
                                            borderRadius: "10px",
                                            background: "#fff",
                                            fontSize: "22px",
                                            color:
                                                currentPage === 1
                                                    ? "#ccc"
                                                    : "#222",
                                            cursor:
                                                currentPage === 1
                                                    ? "default"
                                                    : "pointer"
                                        }}
                                    >
                                        ←
                                    </button>

                                    {Array.from(
                                        { length: totalPages },
                                        (_, index) => index + 1
                                    ).map((page) => (
                                        <button
                                            key={page}
                                            type="button"
                                            onClick={() =>
                                                setCurrentPage(page)
                                            }
                                            style={{
                                                width: "46px",
                                                height: "46px",
                                                border: "none",
                                                borderRadius: "10px",
                                                background:
                                                    currentPage === page
                                                        ? "#c94f3f"
                                                        : "transparent",
                                                color:
                                                    currentPage === page
                                                        ? "#fff"
                                                        : "#999",
                                                fontWeight: 600,
                                                cursor: "pointer"
                                            }}
                                        >
                                            {page}
                                        </button>
                                    ))}

                                    <button
                                        type="button"
                                        onClick={() =>
                                            setCurrentPage((page) =>
                                                Math.min(
                                                    totalPages,
                                                    page + 1
                                                )
                                            )
                                        }
                                        disabled={
                                            currentPage === totalPages
                                        }
                                        style={{
                                            width: "56px",
                                            height: "56px",
                                            border: "1px solid #ddd",
                                            borderRadius: "10px",
                                            background: "#fff",
                                            fontSize: "22px",
                                            color:
                                                currentPage === totalPages
                                                    ? "#ccc"
                                                    : "#222",
                                            cursor:
                                                currentPage === totalPages
                                                    ? "default"
                                                    : "pointer"
                                        }}
                                    >
                                        →
                                    </button>
                                </div>
                            </td>
                        </tr>
                    )}
                    </tbody>
                </table>
            </div>
        </section>

        {showAdd && (<div onClick={() => setShowAdd(false)} style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,.45)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: "20px"
        }}>
            <div onClick={(e) => e.stopPropagation()} style={{
                width: "min(700px,100%)",
                maxHeight: "90vh",
                overflowY: "auto",
                background: "#fff",
                borderRadius: "14px",
                padding: "25px"
            }}>
                <div style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: "20px"
                }}>
                    <h2>Thêm nhân viên</h2>

                    <button type="button" onClick={() => setShowAdd(false)}>
                        ×
                    </button>
                </div>

                <form onSubmit={themNhanVien}>
                    <div style={{
                        display: "grid",
                        gridTemplateColumns: "1fr 1fr",
                        gap: "14px"
                    }}>
                        <div>
                            <label>Tên đăng nhập *</label>
                            <input name="tenDangNhap" value={form.tenDangNhap} onChange={handleChange} style={{
                                width: "100%",
                                boxSizing: "border-box",
                                padding: "10px",
                                marginTop: "6px"
                            }}/>
                        </div>

                        <div>
                            <label>Mật khẩu *</label>
                            <input type="password" name="matKhau" value={form.matKhau} onChange={handleChange} style={{
                                width: "100%",
                                boxSizing: "border-box",
                                padding: "10px",
                                marginTop: "6px"
                            }}/>
                        </div>

                        <div>
                            <label>Họ tên *</label>
                            <input name="hoTen" value={form.hoTen} onChange={handleChange} style={{
                                width: "100%",
                                boxSizing: "border-box",
                                padding: "10px",
                                marginTop: "6px"
                            }}/>
                        </div>

                        <div>
                            <label>Số điện thoại</label>
                            <input name="soDienThoai" value={form.soDienThoai} onChange={handleChange} style={{
                                width: "100%",
                                boxSizing: "border-box",
                                padding: "10px",
                                marginTop: "6px"
                            }}/>
                        </div>

                        <div>
                            <label>Chức vụ *</label>
                            <input name="chucVu" value={form.chucVu} onChange={handleChange} placeholder="Ví dụ: Nhân viên bán hàng" style={{
                                width: "100%",
                                boxSizing: "border-box",
                                padding: "10px",
                                marginTop: "6px"
                            }}/>
                        </div>

                        <div>
                            <label>Ngày vào làm</label>
                            <input type="date" name="ngayVaoLam" value={form.ngayVaoLam} onChange={handleChange} style={{
                                width: "100%",
                                boxSizing: "border-box",
                                padding: "10px",
                                marginTop: "6px"
                            }}/>
                        </div>

                        <div>
                            <label>Trạng thái</label>
                            <select name="trangThai" value={form.trangThai} onChange={handleChange} style={{
                                width: "100%",
                                boxSizing: "border-box",
                                padding: "10px",
                                marginTop: "6px"
                            }}>
                                <option value="HOAT_DONG">Hoạt động</option>
                                <option value="NGUNG_HOAT_DONG">Ngừng hoạt động</option>
                            </select>
                        </div>
                    </div>

                    <div style={{
                        display: "flex",
                        justifyContent: "flex-end",
                        gap: "10px",
                        marginTop: "25px"
                    }}>
                        <button type="button" onClick={() => setShowAdd(false)} style={{
                            padding: "10px 18px",
                            border: "1px solid #ddd",
                            background: "#fff",
                            borderRadius: "8px",
                            cursor: "pointer"
                        }}>
                            Hủy
                        </button>

                        <button type="submit" disabled={saving} style={{
                            padding: "10px 18px",
                            border: "none",
                            background: "#222",
                            color: "#fff",
                            borderRadius: "8px",
                            cursor: "pointer"
                        }}>
                            {saving ? "Đang lưu..." : "Thêm nhân viên"}
                        </button>
                    </div>
                </form>
            </div>
        </div>)}

        {showEdit && selectedEdit && (<div onClick={() => setShowEdit(false)} style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,.45)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: "20px"
        }}>
            <div onClick={(e) => e.stopPropagation()} style={{
                width: "min(700px,100%)",
                background: "#fff",
                borderRadius: "14px",
                padding: "25px"
            }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <h2>Sửa nhân viên</h2>
                    <button type="button" onClick={() => setShowEdit(false)}>×</button>
                </div>

                <form onSubmit={suaNhanVien}>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "14px" }}>
                        <div>
                            <label>Tên đăng nhập</label>
                            <input value={form.tenDangNhap} disabled style={{ width: "100%", boxSizing: "border-box", padding: "10px", marginTop: "6px" }}/>
                        </div>
                        <div>
                            <label>Họ tên *</label>
                            <input name="hoTen" value={form.hoTen} onChange={handleChange} style={{ width: "100%", boxSizing: "border-box", padding: "10px", marginTop: "6px" }}/>
                        </div>
                        <div>
                            <label>Số điện thoại</label>
                            <input name="soDienThoai" value={form.soDienThoai} onChange={handleChange} style={{ width: "100%", boxSizing: "border-box", padding: "10px", marginTop: "6px" }}/>
                        </div>
                        <div>
                            <label>Chức vụ *</label>
                            <input name="chucVu" value={form.chucVu} onChange={handleChange} style={{ width: "100%", boxSizing: "border-box", padding: "10px", marginTop: "6px" }}/>
                        </div>
                        <div>
                            <label>Ngày vào làm</label>
                            <input type="date" name="ngayVaoLam" value={form.ngayVaoLam} onChange={handleChange} style={{ width: "100%", boxSizing: "border-box", padding: "10px", marginTop: "6px" }}/>
                        </div>
                        <div>
                            <label>Trạng thái</label>
                            <select name="trangThai" value={form.trangThai} onChange={handleChange} style={{ width: "100%", boxSizing: "border-box", padding: "10px", marginTop: "6px" }}>
                                <option value="HOAT_DONG">Hoạt động</option>
                                <option value="NGUNG_HOAT_DONG">Ngừng hoạt động</option>
                            </select>
                        </div>
                    </div>

                    <div style={{ display: "flex", justifyContent: "flex-end", gap: "10px", marginTop: "25px" }}>
                        <button type="button" onClick={() => setShowEdit(false)}>Hủy</button>
                        <button type="submit" disabled={saving}>
                            {saving ? "Đang lưu..." : "Lưu thay đổi"}
                        </button>
                    </div>
                </form>
            </div>
        </div>)}

        {selected && (<div onClick={() => setSelected(null)} style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,.45)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 9999,
            padding: "20px"
        }}>
            <div onClick={(e) => e.stopPropagation()} style={{
                width: "min(650px,100%)",
                maxHeight: "90vh",
                overflowY: "auto",
                background: "#fff",
                borderRadius: "14px",
                padding: "25px"
            }}>
                <div style={{
                    display: "flex",
                    justifyContent: "space-between"
                }}>
                    <h2>Chi tiết nhân viên</h2>

                    <button type="button" onClick={() => setSelected(null)}>
                        ×
                    </button>
                </div>

                <div style={{
                    display: "grid",
                    gridTemplateColumns: "1fr 1fr",
                    gap: "14px"
                }}>
                    <div>
                        <strong>ID</strong>
                        <p>#{selected.id}</p>
                    </div>

                    <div>
                        <strong>Họ tên</strong>
                        <p>{selected.hoTen}</p>
                    </div>

                    <div>
                        <strong>Tên đăng nhập</strong>
                        <p>{selected.taiKhoan?.tenDangNhap || "-"}</p>
                    </div>

                    <div>
                        <strong>Số điện thoại</strong>
                        <p>{selected.soDienThoai || "-"}</p>
                    </div>

                    <div>
                        <strong>Chức vụ</strong>
                        <p>{hienThiChucVu(selected.chucVu)}</p>
                    </div>

                    <div>
                        <strong>Trạng thái</strong>
                        <p>{hienThiTrangThaiNhanVien(selected.trangThai)}</p>
                    </div>

                    <div>
                        <strong>Ngày vào làm</strong>
                        <p>{formatNgay(selected.ngayVaoLam)}</p>
                    </div>
                </div>
            </div>
        </div>)}
    </div>);
}
function printAdminPosInvoice() {
    const invoice = document.querySelector(".admin-pos-invoice");

    if (!invoice) {
        console.error("Không tìm thấy nội dung hóa đơn để in.");
        alert("Không tìm thấy nội dung hóa đơn để in.");
        return;
    }

    // Sao chép riêng phần hóa đơn, không lấy giao diện quản trị.
    const invoiceHTML = invoice.cloneNode(true);

    // Loại bỏ các nút Đóng / In khỏi bản in.
    invoiceHTML
        .querySelectorAll(".admin-pos-print-hide")
        .forEach((element) => element.remove());

    const iframe = document.createElement("iframe");

    iframe.setAttribute("title", "Bản in hóa đơn FShop");
    iframe.setAttribute("aria-hidden", "true");

    Object.assign(iframe.style, {
        position: "fixed",
        right: "0",
        bottom: "0",
        width: "0",
        height: "0",
        border: "0",
        visibility: "hidden",
    });

    const printDocument = `
        <!DOCTYPE html>
        <html lang="vi">
        <head>
            <meta charset="UTF-8" />
            <meta name="viewport" content="width=device-width, initial-scale=1.0" />
            <title>Hóa đơn FShop</title>

            <style>
                /*noinspection CssInvalidPropertyValue*/
                @page {
                    size: 80mm auto;
                    margin: 3mm;
                }

                * {
                    box-sizing: border-box !important;
                    -webkit-print-color-adjust: exact !important;
                    print-color-adjust: exact !important;
                }

                html,
                body {
                    width: 74mm !important;
                    min-width: 74mm !important;
                    margin: 0 !important;
                    padding: 0 !important;
                    background: #fff !important;
                    color: #111 !important;
                    font-family: Arial, Helvetica, sans-serif !important;
                }

                body {
                    font-size: 10px;
                }

                .admin-pos-invoice {
                    display: block !important;
                    position: static !important;
                    width: 74mm !important;
                    min-width: 0 !important;
                    max-width: 74mm !important;
                    height: auto !important;
                    min-height: 0 !important;
                    max-height: none !important;
                    margin: 0 auto !important;
                    padding: 3mm !important;
                    overflow: visible !important;
                    border: 0 !important;
                    border-radius: 0 !important;
                    box-shadow: none !important;
                    background: #fff !important;
                    color: #111 !important;
                    font-family: Arial, Helvetica, sans-serif !important;
                    font-size: 10px !important;
                }

                .admin-pos-print-hide {
                    display: none !important;
                }

                .admin-pos-bill-meta {
                    display: flex !important;
                    justify-content: space-between !important;
                    gap: 3mm !important;
                }

                .admin-pos-customer-info {
                    display: grid !important;
                    grid-template-columns: 1fr 1fr !important;
                    gap: 3mm !important;
                }

                .admin-pos-items {
                    width: 100% !important;
                    overflow: visible !important;
                }

                .admin-pos-items-head,
                .admin-pos-items-row {
                    display: grid !important;
                    grid-template-columns: minmax(0, 1fr) 8mm 22mm !important;
                    gap: 2mm !important;
                    align-items: start !important;
                    padding: 2mm !important;
                    font-size: 9px !important;
                }

                .admin-pos-items-head span,
                .admin-pos-items-row span,
                .admin-pos-items-row strong {
                    min-width: 0 !important;
                }

                .admin-pos-items-row > div {
                    min-width: 0 !important;
                    overflow-wrap: anywhere !important;
                    word-break: break-word !important;
                }

                h2 {
                    font-size: 16px !important;
                }

                img {
                    max-width: 100% !important;
                }

                @media print {
                    html,
                    body {
                        width: 74mm !important;
                        height: auto !important;
                    }

                    .admin-pos-invoice {
                        break-inside: auto;
                    }

                    .admin-pos-items-row {
                        break-inside: avoid;
                    }
                }
            </style>
        </head>

        <body>
            ${invoiceHTML.outerHTML}
        </body>
        </html>
    `;

    iframe.onload = () => {
        const printWindow = iframe.contentWindow;

        if (!printWindow) {
            iframe.remove();
            alert("Không thể mở cửa sổ in hóa đơn.");
            return;
        }

        const removePrintFrame = () => {
            if (iframe.parentNode) {
                iframe.parentNode.removeChild(iframe);
            }
        };

        printWindow.addEventListener(
            "afterprint",
            removePrintFrame,
            { once: true }
        );

        printWindow.focus();

        // Chờ trình duyệt dựng xong nội dung trước khi mở hộp thoại in.
        printWindow.requestAnimationFrame(() => {
            printWindow.requestAnimationFrame(() => {
                printWindow.print();
            });
        });
    };

    iframe.onerror = () => {
        iframe.remove();
        alert("Không thể tạo bản in hóa đơn.");
    };

    iframe.srcdoc = printDocument;
    document.body.appendChild(iframe);
}

export function BanHangTaiQuayContent({ taiKhoan = null, nhanVienId = null } = {}) {
    // Tài khoản nhận tiền cố định của FShop; VietQR tự điền số tiền và nội dung theo đơn.
    const BANK_ID = "MB";
    const BANK_ACCOUNT_NO = "0867596002";
    const BANK_ACCOUNT_NAME = "FBShop";
    const [successBill, setSuccessBill] = useState(null);
    // Hiển thị danh sách đã cache ngay khi vào trang/F5, sau đó đồng bộ nền từ API.
    const [products, setProducts] = useState(() => readPOSProductsCache() || []);
    const [search, setSearch] = useState("");
    const [loading, setLoading] = useState(() => !(readPOSProductsCache()?.length));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [selectedProduct, setSelectedProduct] = useState(null);
    const [variants, setVariants] = useState([]);
    const [selectedVariantId, setSelectedVariantId] = useState("");
    const [loadingVariants, setLoadingVariants] = useState(false);
    const [cart, setCart] = useState([]);
    const [tenKhach, setTenKhach] = useState("");
    const [soDienThoaiKhach, setSoDienThoaiKhach] = useState("");
    const [phuongThucThanhToan, setPhuongThucThanhToan] = useState("TIEN_MAT");
    const [paymentModalOpen, setPaymentModalOpen] = useState(false);
    const [cashGiven, setCashGiven] = useState("");
    const [customers, setCustomers] = useState(() => readAdminSessionCache("khach-hangs") || adminDataCache.khachHangs || []);
    const [showNewCustomer, setShowNewCustomer] = useState(false);
    const [newCustomerName, setNewCustomerName] = useState("");
    const [newCustomerPhone, setNewCustomerPhone] = useState("");
    const [customerSearch, setCustomerSearch] = useState("");
    const [parkedBills, setParkedBills] = useState([]);
    const [activeBillId, setActiveBillId] = useState("HD-1");
    const [billCounter, setBillCounter] = useState(1);

    // Chặn các thao tác giữ/trả kho chạy đồng thời trên cùng một biến thể.
    const stockOperationLocks = useRef(new Set());

    // Cập nhật tồn kho sản phẩm trên giao diện
    const capNhatTonKhoSanPham = (variantId, delta) => {
        setProducts(old => old.map(product => {
            const hasVariant = (product.chiTiet || []).some(
                v => String(v.id) === String(variantId)
            );

            if (!hasVariant) return product;

            return {
                ...product,
                chiTiet: (product.chiTiet || []).map(v =>
                    String(v.id) === String(variantId)
                        ? {
                            ...v,
                            soLuongTon: Number(v.soLuongTon || 0) + delta
                        }
                        : v
                ),
                tonKhoPOS: Number(product.tonKhoPOS || 0) + delta
            };
        }));
    };
    const loadProducts = async () => {
        const hasVisibleProducts = products.length > 0;
        try {
            // Không che danh sách đang hiển thị khi refresh; chỉ hiện loading ở lần tải đầu.
            if (!hasVisibleProducts) setLoading(true);
            setError("");

            // Một request lấy sản phẩm kèm biến thể lite, không tải toàn bộ biến thể lần hai.
            const response = await fetch(`${API}/san-pham/kem-bien-the`);
            const raw = await response.text();
            let data;
            try { data = raw ? JSON.parse(raw) : []; } catch { data = []; }
            if (!response.ok) {
                throw new Error(data?.message || data?.error || raw || "Không tải được sản phẩm");
            }

            const danhSach = Array.isArray(data) ? data : [];
            const productsWithDetails = filterPOSSellableProducts(danhSach).map((product) => ({
                ...product,
                loiTaiBienThe: false,
            }));

            setProducts(productsWithDetails);
            // Ghi đè cache cũ bằng đúng danh sách sản phẩm đang bán được.
            writePOSProductsCache(productsWithDetails);
        } catch (e) {
            // Nếu có cache, giữ nguyên danh sách cũ thay vì làm trống màn hình.
            setError(e.message || "Không thể tải sản phẩm từ máy chủ.");
        } finally {
            setLoading(false);
        }
    };
    useEffect(() => { Promise.resolve().then(loadProducts); }, []);
    useEffect(() => {
        if (products.length) writePOSProductsCache(products);
    }, [products]);
    useEffect(() => {
        getKhachHangs(true)
            .then(data => setCustomers(Array.isArray(data) ? data : []))
            .catch(err => console.error("Không tải được khách hàng:", err));
    }, []);

    const brandName = (p) => p?.thuongHieu?.tenThuongHieu || p?.thuongHieu?.ten || p?.tenThuongHieu || "Khác";

    // Sản phẩm ngừng hoạt động không được phép bán tại quầy.
    const isProductInactive = (product) => {
        const status = product?.trangThai ?? product?.trangThaiHoatDong;
        return !isPOSActiveStatus(status) || product?.hoatDong === false || product?.isActive === false;
    };

    const filteredProducts = filterPOSSellableProducts(products).filter((p) => {
        const key = search.trim().toLowerCase();
        const matchSearch = !key || [p.tenSanPham, p.maSanPham, brandName(p)].some(v => String(v || "").toLowerCase().includes(key));
        return matchSearch;
    });
    const currentBillSnapshot = () => ({
        id: activeBillId,
        name: `Hóa đơn ${activeBillId.replace("HD-", "")}`,
        cart: [...cart],
        tenKhach,
        soDienThoaiKhach,
        phuongThucThanhToan,
    });

    const createNewBill = () => {
        // Tối đa 5 hóa đơn treo
        const currentHasData =
            cart.length > 0 ||
            tenKhach.trim() ||
            soDienThoaiKhach.trim();

        const billsToPark = currentHasData
            ? [...parkedBills.filter(b => b.id !== activeBillId), currentBillSnapshot()]
            : parkedBills;

        if (billsToPark.length > 5) {
            setError("Chỉ được tạo tối đa 5 hóa đơn treo!");
            return;
        }

        if (currentHasData) {
            setParkedBills(billsToPark);
        }

        const next = billCounter + 1;
        setBillCounter(next);
        setActiveBillId(`HD-${next}`);
        setCart([]);
        setTenKhach("");
        setSoDienThoaiKhach("");
        setPhuongThucThanhToan("TIEN_MAT");
        setCashGiven("");
        setError("");
    };

    const switchBill = (bill) => {
        if (!bill || bill.id === activeBillId) return;
        const current = currentBillSnapshot();
        setParkedBills(old => [
            ...old.filter(b => b.id !== current.id && b.id !== bill.id),
            current,
        ].filter(b => b.cart.length || b.tenKhach || b.soDienThoaiKhach));
        setActiveBillId(bill.id);
        setCart(bill.cart || []);
        setTenKhach(bill.tenKhach || "");
        setSoDienThoaiKhach(bill.soDienThoaiKhach || "");
        setPhuongThucThanhToan(bill.phuongThucThanhToan || "TIEN_MAT");
        setCashGiven("");
        setError("");
    };
    const saveNewCustomer = async () => {
        const name = newCustomerName.trim();
        const phone = newCustomerPhone.trim();
        if (!name || !phone) {
            setError("Vui lòng nhập tên và số điện thoại khách hàng.");
            return;
        }
        if (!/^[0-9+\s().-]{9,15}$/.test(phone)) {
            setError("Số điện thoại khách hàng chưa hợp lệ.");
            return;
        }
        try {
            setBusy(true);
            const response = await fetch(`${API}/khach-hang`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ hoTen: name, soDienThoai: phone }),
            });
            const raw = await response.text();
            let data = null;
            try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
            if (!response.ok) throw new Error(data?.message || data?.error || raw || "Không thể thêm khách hàng mới.");
            adminDataCache.khachHangs = null;
            adminDataCache.khachHangsPromise = null;
            const refreshed = await getKhachHangs(true);
            setCustomers(Array.isArray(refreshed) ? refreshed : []);
            setTenKhach(data?.hoTen || name);
            setSoDienThoaiKhach(data?.soDienThoai || phone);
            setCustomerSearch(phone);
            setNewCustomerName("");
            setNewCustomerPhone("");
            setShowNewCustomer(false);
            setError("");
        } catch (e) {
            setError(e.message || "Không thể thêm khách hàng mới. Kiểm tra API /khach-hang.");
        } finally {
            setBusy(false);
        }
    };
    const openVariants = async (product) => {
        if (isProductInactive(product)) {
            setError("Sản phẩm đã ngừng hoạt động, không thể thêm vào hóa đơn.");
            return;
        }
        try {
            setSelectedProduct(product); setVariants([]); setSelectedVariantId(""); setLoadingVariants(true); setError("");
            let data = Array.isArray(product?.chiTiet) ? product.chiTiet : [];

            // API tổng hợp đã có sẵn size/màu; chỉ gọi riêng nếu cache/dữ liệu cũ không có.
            if (!data.length) {
                const response = await fetch(`${API}/san-pham/${product.id}/chi-tiet`);
                const raw = await response.text();
                try { data = raw ? JSON.parse(raw) : []; } catch { data = []; }
                if (!response.ok) throw new Error(data?.message || data?.error || raw || "Không tải được size/màu sản phẩm");
            }
            const available = (Array.isArray(data) ? data : [])
                .filter(v => isPOSActiveStatus(v?.trangThai) && Number(v.soLuongTon) > 0);

            setVariants(available); if (available.length) setSelectedVariantId(String(available[0].id));
            else setError("Sản phẩm này hiện không có biến thể còn hàng.");
        } catch (e) { setError(e.message || "Không tải được biến thể sản phẩm."); }
        finally { setLoadingVariants(false); }
    };

    const addSelectedVariant = async () => {
        if (isProductInactive(selectedProduct)) {
            setError("Sản phẩm đã ngừng hoạt động.");
            setSelectedProduct(null);
            return;
        }

        // Lấy dữ liệu MỚI NHẤT từ state variants
        const currentVariant = variants.find(
            v => String(v.id) === String(selectedVariantId)
        );

        if (!currentVariant || Number(currentVariant.soLuongTon) <= 0) {
            setError("Size/màu này đã hết hàng.");
            return;
        }

        const lockKey = String(currentVariant.id);
        // Nếu lần nhấn trước vẫn đang xử lý thì không gửi thêm request trùng.
        if (stockOperationLocks.current.has(lockKey)) return;
        stockOperationLocks.current.add(lockKey);

        try {
            // 1. Gọi API trừ kho Database
            const res = await fetch(`${API}/hoa-don/giu-hang?sanPhamChiTietId=${currentVariant.id}&soLuong=1`, {
                method: "POST"
            });
            if (!res.ok) {
                throw new Error(await res.text() || "Không thể giữ hàng");
            }

            // 2. Cập nhật giỏ hàng
            const tonKhoMoi = Number(currentVariant.soLuongTon) - 1;

            setCart(old => {
                const existing = old.find(
                    item => Number(item.variant.id) === Number(currentVariant.id)
                );

                if (existing) {
                    return old.map(item =>
                        Number(item.variant.id) === Number(currentVariant.id)
                            ? {
                                ...item,
                                quantity: item.quantity + 1,
                                variant: {
                                    ...item.variant,
                                    soLuongTon: tonKhoMoi
                                }
                            }
                            : item
                    );
                }

                return [
                    ...old,
                    {
                        product: selectedProduct,
                        variant: {
                            ...currentVariant,
                            soLuongTon: tonKhoMoi
                        },
                        quantity: 1
                    }
                ];
            });

            capNhatTonKhoSanPham(currentVariant.id, -1);

            // 3. Cập nhật giao diện (trừ kho hiển thị)
            setVariants(old =>
                old.map(v =>
                    String(v.id) === String(currentVariant.id)
                        ? { ...v, soLuongTon: Math.max(0, Number(v.soLuongTon || 0) - 1) }
                        : v
                )
            );

            setError("");
            setSelectedProduct(null);
        } catch (err) {
            setError(err.message || "Không thể giữ hàng");
        } finally {
            stockOperationLocks.current.delete(lockKey);
        }
    };

    const changeQuantity = async (variantId, delta) => {
        const lockKey = String(variantId);
        // Không cho phép hai request tăng/giảm cùng một size-màu chạy chồng nhau.
        if (stockOperationLocks.current.has(lockKey)) return;
        stockOperationLocks.current.add(lockKey);

        const item = cart.find((i) => String(i.variant.id) === String(variantId));
        if (!item) { stockOperationLocks.current.delete(lockKey); return; }

        const currentVariant = variants.find(v => String(v.id) === String(variantId));
        if (!currentVariant) { stockOperationLocks.current.delete(lockKey); return; }

        const newQty = item.quantity + delta;
        if (newQty < 1) { stockOperationLocks.current.delete(lockKey); return; }

        // Khi tăng số lượng, chỉ so sánh phần tăng thêm với tồn kho còn lại,
        // không so sánh tổng số lượng trong giỏ với tồn kho còn lại.
        if (delta > Number(currentVariant.soLuongTon || 0)) {
            setError(`Chỉ còn ${currentVariant.soLuongTon} sản phẩm có thể thêm.`);
            stockOperationLocks.current.delete(lockKey);
            return;
        }

        try {
            const endpoint = delta > 0 ? "giu-hang" : "nha-hang";
            const soLuongThayDoi = Math.abs(delta);

            const res = await fetch(`${API}/hoa-don/${endpoint}?sanPhamChiTietId=${variantId}&soLuong=${soLuongThayDoi}`, {
                method: "POST"
            });
            if (!res.ok) {
                const errorText = await res.text();
                throw new Error(errorText || "Lỗi cập nhật kho");
            }

            // Đồng bộ số lượng mua và tồn kho còn lại ngay trong giỏ hàng.
            setCart(old => old.map(i =>
                String(i.variant.id) === String(variantId)
                    ? {
                        ...i,
                        quantity: newQty,
                        variant: {
                            ...i.variant,
                            soLuongTon: Math.max(0, Number(i.variant.soLuongTon || 0) - delta)
                        }
                    }
                    : i
            ));

            // Đồng bộ danh sách biến thể để giới hạn số lượng và thẻ sản phẩm
            // cũng phản ánh đúng tồn kho mới.
            setVariants(old => old.map(v =>
                String(v.id) === String(variantId)
                    ? { ...v, soLuongTon: Math.max(0, Number(v.soLuongTon || 0) - delta) }
                    : v
            ));

            capNhatTonKhoSanPham(variantId, -delta);
            setError("");
        } catch (err) {
            setError(err.message || "Lỗi cập nhật kho");
        } finally {
            stockOperationLocks.current.delete(lockKey);
        }
    };

    // Hoàn số lượng đã giữ về DATABASE trước khi bỏ sản phẩm khỏi giỏ.
    // API này cũng đang được dùng trong changeQuantity() khi giảm số lượng.
    const removeCartItem = async (variantId) => {
        const item = cart.find(row => String(row.variant.id) === String(variantId));
        if (!item) return;

        try {
            setBusy(true);
            setError("");
            const response = await fetch(
                `${API}/hoa-don/nha-hang?sanPhamChiTietId=${item.variant.id}&soLuong=${item.quantity}`,
                { method: "POST" }
            );
            if (!response.ok) {
                const message = await response.text();
                throw new Error(message || "Không thể hoàn số lượng về kho.");
            }

            // Chỉ cập nhật giao diện sau khi server xác nhận hoàn kho thành công.
            setVariants(old => old.map(variant =>
                String(variant.id) === String(item.variant.id)
                    ? { ...variant, soLuongTon: Number(variant.soLuongTon || 0) + item.quantity }
                    : variant
            ));
            capNhatTonKhoSanPham(item.variant.id, item.quantity);
            setCart(old => old.filter(row => String(row.variant.id) !== String(item.variant.id)));
        } catch (err) {
            setError(err.message || "Không thể xóa sản phẩm và hoàn kho.");
        } finally {
            setBusy(false);
        }
    };

    // Xóa toàn bộ giỏ: hoàn kho từng dòng qua API; dòng nào hoàn thất bại vẫn giữ lại.
    const clearCartAndRestoreStock = async () => {
        if (!cart.length) return;

        try {
            setBusy(true);
            setError("");
            for (const item of [...cart]) {
                const response = await fetch(
                    `${API}/hoa-don/nha-hang?sanPhamChiTietId=${item.variant.id}&soLuong=${item.quantity}`,
                    { method: "POST" }
                );
                if (!response.ok) {
                    const message = await response.text();
                    throw new Error(message || `Không thể hoàn kho cho ${item.product?.tenSanPham || "sản phẩm"}.`);
                }

                setVariants(old => old.map(variant =>
                    String(variant.id) === String(item.variant.id)
                        ? { ...variant, soLuongTon: Number(variant.soLuongTon || 0) + item.quantity }
                        : variant
                ));
                capNhatTonKhoSanPham(item.variant.id, item.quantity);
                setCart(old => old.filter(row => String(row.variant.id) !== String(item.variant.id)));
            }
        } catch (err) {
            setError(err.message || "Có sản phẩm chưa thể hoàn kho. Các sản phẩm đó vẫn được giữ trong giỏ.");
        } finally {
            setBusy(false);
        }
    };

    const priceOf = (product, variant) => Number(variant?.giaBan ?? variant?.gia ?? variant?.donGia ?? product?.giaBan ?? product?.gia ?? 0);
    const total = cart.reduce((sum, item) => sum + priceOf(item.product, item.variant) * item.quantity, 0);
    const money = value => `${Number(value || 0).toLocaleString("vi-VN")}đ`;
    const checkout = () => {
        if (!cart.length) { setError("Vui lòng thêm ít nhất một sản phẩm vào giỏ."); return; }
        if (soDienThoaiKhach.trim() && !/^[0-9+\s().-]{9,15}$/.test(soDienThoaiKhach.trim())) { setError("Số điện thoại khách hàng chưa hợp lệ."); return; }
        setError("");
        setCashGiven(phuongThucThanhToan === "TIEN_MAT" ? String(total) : "");
        setPaymentModalOpen(true);
    };

    const confirmCheckout = async () => {
        if (!cart.length) {
            setError("Giỏ hàng đang trống.");
            return;
        }

        const cashAmount = Number(cashGiven || 0);
        const transferAmount = phuongThucThanhToan === "KET_HOP"
            ? Math.max(0, total - cashAmount)
            : phuongThucThanhToan === "CHUYEN_KHOAN"
                ? total
                : 0;

        if (phuongThucThanhToan === "TIEN_MAT" && cashAmount < total) {
            setError("Số tiền khách đưa chưa đủ thanh toán.");
            return;
        }

        if (phuongThucThanhToan === "KET_HOP") {
            if (cashAmount <= 0) {
                setError("Vui lòng nhập số tiền mặt lớn hơn 0.");
                return;
            }
            if (cashAmount >= total) {
                setError("Số tiền mặt phải nhỏ hơn tổng tiền đơn hàng khi thanh toán kết hợp.");
                return;
            }
        }


        const requestBody = {
            phuongThucThanhToan,

            tenKhach: tenKhach.trim() || null,
            soDienThoaiKhach: soDienThoaiKhach.trim() || null,

            // Ghi nhận tài khoản / nhân viên thao tác tại quầy
            taiKhoanId: taiKhoan?.id || null,
            nhanVienId: nhanVienId || null,

            // Tiền mặt thực tế dùng để thanh toán hóa đơn
            soTienMat:
                phuongThucThanhToan === "TIEN_MAT"
                    ? total
                    : phuongThucThanhToan === "KET_HOP"
                        ? cashAmount
                        : 0,

            // Tiền chuyển khoản thực tế dùng để thanh toán hóa đơn
            soTienChuyenKhoan:
                phuongThucThanhToan === "CHUYEN_KHOAN"
                    ? total
                    : phuongThucThanhToan === "KET_HOP"
                        ? transferAmount
                        : 0,

            chiTiet: cart.map((item) => ({
                sanPhamChiTietId: Number(item.variant.id),
                soLuong: item.quantity,
            })),
        };

        console.log("===== KIỂM TRA THANH TOÁN =====");
        console.log("Phương thức:", phuongThucThanhToan);
        console.log("Tổng tiền:", total);
        console.log("Tiền mặt:", cashAmount);
        console.log("Tiền chuyển khoản:", transferAmount);
        console.log("Request Body:", requestBody);

        try {
            setBusy(true);
            setError("");
            const response = await fetch(`${API}/hoa-don/tao-tai-quay`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(requestBody),
            });
            const raw = await response.text();
            let data;
            try {
                data = raw ? JSON.parse(raw) : null;
            } catch {
                data = null;
            }
            if (!response.ok) {
                throw new Error(data?.message || data?.error || raw || "Không thể tạo hóa đơn tại quầy.");
            }

            const ma = data?.maHoaDon || (data?.id ? `HD${data.id}` : "");
            setPaymentModalOpen(false);
            setSuccessBill({
                maHoaDon: ma || "Đã tạo hóa đơn",
                tongTien: Number(data?.tongThanhToan ?? total),
                tenKhach: tenKhach.trim() || "Khách lẻ",
                soDienThoai: soDienThoaiKhach.trim() || "—",
                phuongThuc: phuongThucThanhToan === "TIEN_MAT"
                    ? "Tiền mặt"
                    : phuongThucThanhToan === "CHUYEN_KHOAN"
                        ? "Chuyển khoản"
                        : `Kết hợp (Tiền mặt: ${money(cashAmount)} · CK: ${money(transferAmount)})`,
                tienThua: phuongThucThanhToan === "TIEN_MAT" ? Math.max(0, cashAmount - total) : 0,
                items: cart.map((item) => ({
                    ten: item.product?.tenSanPham || "Sản phẩm",
                    ma: item.product?.maSanPham || `SP${item.product?.id ?? ""}`,
                    size: item.variant?.kichCo?.tenKichCo || item.variant?.kichCo?.kichCo || "—",
                    mau: item.variant?.mauSac?.tenMau || "—",
                    soLuong: item.quantity,
                    donGia: priceOf(item.product, item.variant),
                })),
                ngay: new Date().toLocaleString("vi-VN"),

            });
            ngay: new Date().toLocaleString("vi-VN"),
                setCart([]);
            setTenKhach("");
            setSoDienThoaiKhach("");
            setPhuongThucThanhToan("TIEN_MAT");
            setCashGiven("");

// Tải lại sản phẩm và tồn kho mới nhất
            await loadProducts();
        } catch (err) {
            setError(err?.message || "Đã xảy ra lỗi khi thanh toán.");
        } finally {
            setBusy(false);
        }
    };
    const changeDue = Math.max(0, Number(cashGiven || 0) - total);
    const cashPresets = [...new Set([total, Math.ceil(total / 50000) * 50000, Math.ceil(total / 100000) * 100000, Math.ceil(total / 500000) * 500000].filter(n => n >= total))];
    const [transferContent] = useState(() => `FSHOP${Date.now().toString().slice(-8)}`);
    const bankConfigured = Boolean(BANK_ID.trim() && BANK_ACCOUNT_NO.trim() && BANK_ACCOUNT_NAME.trim());
    const qrTransferAmount = phuongThucThanhToan === "KET_HOP"
        ? Math.max(0, total - Number(cashGiven || 0))
        : total;

    const vietQrUrl = bankConfigured
        ? `https://img.vietqr.io/image/${encodeURIComponent(BANK_ID)}-${encodeURIComponent(BANK_ACCOUNT_NO)}-compact2.png?amount=${Math.round(qrTransferAmount)}&addInfo=${encodeURIComponent(transferContent)}&accountName=${encodeURIComponent(BANK_ACCOUNT_NAME)}`
        : "";
    const panel = { background: "#fff", border: "1px solid #ececec", borderRadius: 16, padding: 18, boxShadow: "0 8px 24px rgba(16,24,40,.035)", minWidth: 0 };
    const field = { width: "100%", boxSizing: "border-box", border: "1px solid #ddd", borderRadius: 9, padding: "12px", background: "#fff", outlineColor: "#f04b2f" };
    const buttonBase = { border: 0, borderRadius: 8, background: "#ed4b2e", color: "#fff", padding: "9px 11px", fontWeight: 700, cursor: "pointer" };
    return <div style={{ padding: 4, color: "#252525" }}>
        <div className="admin-page-heading" style={{ marginBottom: 20 }}><div><div className="admin-eyebrow">FSHOP ADMIN</div><h1>Bán hàng tại quầy</h1><p>Chọn sản phẩm, size/màu, khách hàng và thanh toán tại quầy.</p></div><button type="button" onClick={loadProducts} disabled={loading} style={{ padding: "10px 14px", border: "1px solid #ddd", borderRadius: 9, background: "#fff", cursor: "pointer" }}>↻ Làm mới</button></div>
        {error && <div role="alert" style={{ padding: 12, marginBottom: 16, color: "#b42318", background: "#fff1f0", borderRadius: 9 }}>{error}<button type="button" onClick={() => setError("")} style={{ float: "right", border: 0, background: "transparent", cursor: "pointer" }}>×</button></div>}
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 14, padding: 10, background: "#fff", border: "1px solid #ececec", borderRadius: 12 }}>
            <button type="button" onClick={createNewBill} style={{ width: 38, height: 38, border: 0, borderRadius: 9, background: "#ed4b2e", color: "#fff", fontSize: 24, cursor: "pointer", fontWeight: 700 }} aria-label="Tạo hóa đơn mới">+</button>
            <button type="button" onClick={() => {}} style={{ border: `1px solid #ed4b2e`, borderRadius: 9, padding: "10px 14px", background: "#fff3ef", color: "#ed4b2e", fontWeight: 700, cursor: "default" }}>Hóa đơn {activeBillId.replace("HD-", "")} · Đang bán</button>
            {parkedBills.map(bill => <button key={bill.id} type="button" onClick={() => switchBill(bill)} style={{ border: "1px solid #e5e7eb", borderRadius: 9, padding: "10px 14px", background: "#fff", color: "#344054", fontWeight: 600, cursor: "pointer" }}>{bill.name} <span style={{ color: "#8a8a8a", fontSize: 11 }}>({bill.cart?.length || 0})</span></button>)}
            <span style={{ marginLeft: "auto", color: "#8a8a8a", fontSize: 12 }}>Hóa đơn treo: {parkedBills.length}</span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1.8fr) minmax(300px, 1fr)", gap: 16, alignItems: "stretch" }}>

            <section style={{ ...panel, padding: 16 }}><div style={{ display: "flex", alignItems: "start", justifyContent: "space-between", gap: 10, marginBottom: 14 }}><div><h2 style={{ margin: "2px 0 3px", fontSize: 24 }}>Sản phẩm</h2><p style={{ margin: 0, color: "#858585", fontSize: 13 }}>Chọn sản phẩm rồi chọn size/màu để thêm vào hóa đơn.</p></div><span style={{ whiteSpace: "nowrap", borderRadius: 20, padding: "8px 12px", background: "#f5f5f5", fontSize: 12, fontWeight: 700 }}>{filteredProducts.length} sản phẩm</span></div>
                <div style={{ position: "relative", marginBottom: 14 }}><span style={{ position: "absolute", left: 13, top: 12, color: "#888" }}>⌕</span><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Tìm tên, mã sản phẩm hoặc thương hiệu..." style={{ ...field, paddingLeft: 36 }}/></div>
                {loading ? <p style={{ padding: 30, textAlign: "center" }}>Đang tải sản phẩm...</p> : filteredProducts.length ? <div style={{ display: "grid", gridTemplateColumns: "repeat(3,minmax(0,1fr))", gap: 12 }}>{filteredProducts.map(product => {
                    const stock = product.tonKhoPOS ?? product.chiTiet?.reduce?.((sum, v) => sum + Math.max(0, Number(v.soLuongTon ?? 0)), 0) ?? product.soLuongTon;
                    const inactive = isProductInactive(product);
                    const image = getPOSProductImage(product);
                    return <article key={product.id} style={{ minWidth: 0, border: "1px solid #ececec", borderRadius: 12, padding: 9, display: "flex", flexDirection: "column", background: "#fff" }}>
                        <button type="button" onClick={() => openVariants(product)} aria-label={`Chọn size màu ${product.tenSanPham}`} style={{ position: "relative", border: 0, padding: 0, background: "#f7f7f7", borderRadius: 9, cursor: "pointer", overflow: "hidden" }}><img className="anh-san-pham" src={image} alt={product.tenSanPham || "Sản phẩm"} onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = POS_IMAGE_FALLBACK; }} style={{ width: "100%", height: 145, objectFit: "contain", display: "block" }}/><span style={{ position: "absolute", right: 8, bottom: 8, width: 32, height: 32, borderRadius: "50%", display: "grid", placeItems: "center", color: "#fff", background: "#ed4b2e", boxShadow: "0 2px 7px #0002", fontSize: 22 }}>+</span></button>
                        <small style={{ color: "#ed4b2e", fontSize: 10, fontWeight: 700, marginTop: 10, textTransform: "uppercase" }}>{brandName(product)}</small><strong style={{ display: "block", fontSize: 13, lineHeight: 1.4, minHeight: 38, marginTop: 6, overflowWrap: "anywhere" }}>{product.tenSanPham || "Sản phẩm"}</strong><small style={{ color: "#999", marginTop: 6 }}>{product.maSanPham || `SP${product.id}`}</small><strong style={{ color: "#ed4b2e", fontSize: 15, marginTop: 8, whiteSpace: "normal", overflowWrap: "anywhere" }}>{(product.giaBan ?? product.gia) != null && Number(product.giaBan ?? product.gia) > 0 ? money(product.giaBan ?? product.gia) : "Chưa có giá"}</strong><small style={{ color: "#777", fontSize: 11, margin: "7px 0 10px" }}><span style={{ color: stock > 0 ? "#20b66a" : "#d92d20" }}>●</span> {stock == null ? (product.loiTaiBienThe ? "Chưa tải được tồn kho" : "Chưa có dữ liệu tồn kho") : stock > 0 ? `Còn hàng (${stock})` : "Hết hàng"}</small><button type="button" disabled={inactive || stock === 0} onClick={() => openVariants(product)} style={{ ...buttonBase, marginTop: "auto", fontSize: 12, opacity: inactive || stock === 0 ? .55 : 1, cursor: inactive || stock === 0 ? "not-allowed" : "pointer", background: inactive ? "#98a2b3" : buttonBase.background }}>{inactive ? "Ngừng hoạt động" : stock === 0 ? "Hết hàng" : "Thêm vào giỏ ＋"}</button>
                    </article>;
                })}
                </div> : <p style={{ padding: 28, textAlign: "center", color: "#667085" }}>Không tìm thấy sản phẩm phù hợp.</p>}
            </section>
            <aside style={{ ...panel, display: "flex", flexDirection: "column" }}>
                <h2 style={{ margin: "2px 0 2px", fontSize: 24 }}>Giỏ hàng ({cart.length})</h2>
                <p style={{ color: "#999", fontSize: 13, margin: "0 0 12px" }}>Hóa đơn tại quầy</p>
                <div style={{ flex: 1, minHeight: 100, maxHeight: 320, overflowY: "auto" }}>{cart.length ? cart.map(item => <div key={item.variant.id} style={{ display: "grid", gridTemplateColumns: "1fr auto", gap: 8, padding: "12px 0", borderBottom: "1px solid #eee" }}><div><strong>{item.product.tenSanPham}</strong>
                    <div style={{ color: "#667085", fontSize: 12, marginTop: 4 }}>Size {item.variant.kichCo?.tenKichCo || item.variant.kichCo?.kichCo || "-"} · {item.variant.mauSac?.tenMau || "-"}</div>
                    <b style={{ display: "block", color: "#ed4b2e", marginTop: 5 }}>{money(priceOf(item.product, item.variant))}</b><div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 7 }}>
                        <div className="pos-quantity-control">
                            <button
                                type="button"
                                className="pos-quantity-btn"
                                onClick={() => changeQuantity(item.variant.id, -1)}
                            >
                                −
                            </button>

                            <input
                                className="pos-quantity-input"
                                type="number"
                                min="1"
                                max={item.quantity + Number(variants.find(v => String(v.id) === String(item.variant.id))?.soLuongTon ?? item.variant.soLuongTon ?? 0)}
                                key={item.quantity}
                                defaultValue={item.quantity}
                                onBlur={(e) => {
                                    const maxQuantity = item.quantity + Number(variants.find(v => String(v.id) === String(item.variant.id))?.soLuongTon ?? item.variant.soLuongTon ?? 0);
                                    const value = Math.max(
                                        1,
                                        Math.min(Number(e.target.value) || 1, maxQuantity)
                                    );
                                    changeQuantity(item.variant.id, value - item.quantity);
                                    e.target.value = value;
                                }}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") e.target.blur();
                                }}
                            />

                            <button
                                type="button"
                                className="pos-quantity-btn pos-quantity-plus"
                                onClick={() => changeQuantity(item.variant.id, 1)}
                            >
                                +
                            </button>

                            <small className="pos-quantity-stock">
                                Còn {Number(variants.find(v => String(v.id) === String(item.variant.id))?.soLuongTon ?? item.variant.soLuongTon ?? 0)}
                            </small>
                        </div>

                    </div></div>
                    <button type="button" aria-label="Xóa sản phẩm" disabled={busy} onClick={() => removeCartItem(item.variant.id)} style={{ border: 0, background: "transparent", color: "#b42318", fontSize: 22, cursor: busy ? "not-allowed" : "pointer", opacity: busy ? 0.5 : 1 }}>×</button></div>) : <div style={{ minHeight: 160, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", color: "#999", textAlign: "center" }}><span style={{ fontSize: 36 }}>🛒</span><strong style={{ color: "#666", marginTop: 8 }}>Chưa có sản phẩm</strong><small style={{ marginTop: 6 }}>Chọn sản phẩm bên trái để bắt đầu.</small></div>}</div>
                <div style={{ borderTop: "1px dashed #ddd", marginTop: 12, paddingTop: 14, display: "grid", gap: 10 }}><div style={{ display: "flex", justifyContent: "space-between", color: "#777", fontSize: 13 }}><span>Tạm tính</span><strong>{money(total)}</strong></div><div style={{ display: "flex", justifyContent: "space-between", color: "#777", fontSize: 13 }}><span>Giảm giá</span><strong>0đ</strong></div><div style={{ display: "flex", justifyContent: "space-between", fontSize: 19 }}><strong>Tổng tiền</strong><strong style={{ color: "#ed4b2e" }}>{money(total)}</strong></div></div>
                <div style={{ borderTop: "1px solid #eee", marginTop: 16, paddingTop: 14, display: "grid", gap: 11 }}><strong style={{ fontSize: 15 }}>PHƯƠNG THỨC THANH TOÁN</strong><div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
                    {[
                        ["TIEN_MAT", "💵", "Tiền mặt"],
                        ["CHUYEN_KHOAN", "🏦", "Chuyển khoản"],
                        ["KET_HOP", "💳", "Kết hợp"]
                    ].map(([value, icon, label]) =>
                        <button type="button" key={value} onClick={() => setPhuongThucThanhToan(value)} style={{ padding: "12px 6px", borderRadius: 9, border: `1px solid ${phuongThucThanhToan === value ? "#ed4b2e" : "#ddd"}`, background: phuongThucThanhToan === value ? "#fff3ef" : "#fff", color: phuongThucThanhToan === value ? "#ed4b2e" : "#555", cursor: "pointer" }}><span style={{ display: "block", fontSize: 20 }}>{icon}</span><small>{label}</small></button>)}</div><label style={{ fontSize: 13 }}>Chọn khách hàng đã lưu
                    <input list="fshop-pos-customers" value={customerSearch} onChange={e => {
                        const value = e.target.value;
                        setCustomerSearch(value);
                        const customer = customers.find(c => String(c.soDienThoai || "") === value || String(c.hoTen || "") === value);
                        if (customer) { setTenKhach(customer.hoTen || ""); setSoDienThoaiKhach(customer.soDienThoai || ""); }
                        else if (!value) { setTenKhach(""); setSoDienThoaiKhach(""); }
                    }} placeholder="Tìm theo tên hoặc số điện thoại" style={{ ...field, marginTop: 5 }}/>
                    <datalist id="fshop-pos-customers">{customers.map(c => <option key={c.id} value={c.soDienThoai || c.hoTen || ""}>{c.hoTen || "Khách hàng"} · {c.soDienThoai || "Chưa có SĐT"}</option>)}</datalist>
                </label>
                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}><input value={tenKhach} onChange={e => setTenKhach(e.target.value)} placeholder="Tên khách hàng" style={field}/><input value={soDienThoaiKhach} onChange={e => setSoDienThoaiKhach(e.target.value)} placeholder="Số điện thoại" style={field}/></div>
                    <button type="button" onClick={() => setShowNewCustomer(v => !v)} style={{ border: "1px solid #ed4b2e", borderRadius: 9, padding: 10, background: "#fff", color: "#ed4b2e", fontWeight: 700, cursor: "pointer" }}>{showNewCustomer ? "Đóng thêm khách hàng" : "+ Thêm khách hàng mới"}</button>
                    {showNewCustomer && <div style={{ display: "grid", gap: 8, padding: 10, background: "#fff8f5", borderRadius: 9 }}><input value={newCustomerName} onChange={e => setNewCustomerName(e.target.value)} placeholder="Họ tên khách hàng mới" style={field}/><input value={newCustomerPhone} onChange={e => setNewCustomerPhone(e.target.value)} placeholder="Số điện thoại khách hàng mới" style={field}/><button type="button" disabled={busy} onClick={saveNewCustomer} style={buttonBase}>{busy ? "Đang lưu..." : "Lưu khách hàng"}</button></div>}<button type="button" disabled={busy || !cart.length} onClick={checkout} style={{ ...buttonBase, padding: 14, opacity: busy || !cart.length ? .55 : 1, cursor: busy || !cart.length ? "not-allowed" : "pointer" }}>{busy ? "Đang tạo hóa đơn..." : `▣ Thanh toán ${money(total)}`}</button><button type="button" disabled={!cart.length || busy} onClick={clearCartAndRestoreStock} style={{ border: "1px solid #ddd", borderRadius: 9, padding: 11, background: "#fff", color: "#777", cursor: cart.length && !busy ? "pointer" : "not-allowed", opacity: busy ? 0.55 : 1 }}>Xóa giỏ hàng</button><small style={{ color: "#999", fontStyle: "italic" }}>* Hóa đơn tại quầy được ghi trực tiếp vào database.</small></div>
            </aside>
        </div>
        {successBill && <div className="admin-pos-success-backdrop" onClick={() => setSuccessBill(null)} style={{ position: "fixed", inset: 0, zIndex: 12000, background: "rgba(16,24,40,.55)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
            <section className="admin-pos-invoice" role="dialog" aria-modal="true" aria-labelledby="pos-bill-title" onClick={e => e.stopPropagation()} style={{ width: "min(560px,100%)", maxHeight: "90vh", overflowY: "auto", background: "#fff", borderRadius: 16, boxShadow: "0 24px 80px rgba(0,0,0,.25)", padding: 24, color: "#202124" }}>
                <div style={{ textAlign: "center", paddingBottom: 16, borderBottom: "1px dashed #d0d5dd" }}><div style={{ width: 52, height: 52, borderRadius: "50%", background: "#ecfdf3", color: "#039855", display: "grid", placeItems: "center", fontSize: 28, margin: "0 auto 10px" }}>✓</div><h2 id="pos-bill-title" style={{ margin: 0 }}>Thanh toán thành công</h2><p style={{ margin: "6px 0 0", color: "#667085" }}>Hóa đơn bán hàng tại quầy · FShop</p></div>
                <div className="admin-pos-bill-meta" style={{ display: "flex", justifyContent: "space-between", gap: 12, padding: "16px 0", borderBottom: "1px solid #eee" }}><div><small style={{ color: "#667085" }}>Mã hóa đơn</small><div style={{ fontWeight: 800 }}>{successBill.maHoaDon}</div><small style={{ color: "#667085" }}>{successBill.ngay}</small></div><div style={{ textAlign: "right" }}><small style={{ color: "#667085" }}>Tổng thanh toán</small><div style={{ fontSize: 22, fontWeight: 800, color: "#ed4b2e" }}>{money(successBill.tongTien)}</div><small>{successBill.phuongThuc}</small></div></div>
                <div className="admin-pos-customer-info" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, padding: "14px 0", fontSize: 13 }}><div><span style={{ color: "#667085" }}>Khách hàng</span><div style={{ fontWeight: 700 }}>{successBill.tenKhach}</div></div><div><span style={{ color: "#667085" }}>Số điện thoại</span><div style={{ fontWeight: 700 }}>{successBill.soDienThoai}</div></div></div>
                <div className="admin-pos-items" style={{ border: "1px solid #eaecf0", borderRadius: 10, overflow: "hidden" }}><div className="admin-pos-items-head" style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 48px 100px", gap: 8, padding: 10, background: "#f9fafb", fontSize: 12, fontWeight: 800 }}><span>Sản phẩm / size / màu</span><span style={{ textAlign: "center" }}>SL</span><span style={{ textAlign: "right" }}>Thành tiền</span></div>{successBill.items.map((item, index) => <div className="admin-pos-items-row" key={`${item.ma}-${index}`} style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) 48px 100px", gap: 8, padding: 10, borderTop: "1px solid #eaecf0", alignItems: "center", fontSize: 12 }}><div><strong>{item.ten}</strong><div style={{ color: "#667085" }}>{item.ma} · Size {item.size} · {item.mau}</div><div style={{ color: "#667085" }}>{money(item.donGia)}/đôi</div></div><span style={{ textAlign: "center" }}>{item.soLuong}</span><strong style={{ textAlign: "right" }}>{money(item.donGia * item.soLuong)}</strong></div>)}</div>
                {successBill.phuongThuc === "Tiền mặt" && <div style={{ display: "flex", justifyContent: "space-between", padding: "12px 0", color: "#667085", fontSize: 13 }}><span>Tiền thừa trả khách</span><strong style={{ color: "#039855" }}>{money(successBill.tienThua)}</strong></div>}
                <button className="admin-pos-print-hide" type="button" onClick={() => { setSuccessBill(null); }} style={{ ...buttonBase, width: "100%", padding: 13, marginTop: 18 }}>Hoàn tất · Đóng hóa đơn</button>
                <button className="admin-pos-print-hide" type="button" onClick={printAdminPosInvoice} style={{ width: "100%", padding: 12, marginTop: 8, border: "1px solid #e4e7ec", background: "#fff", borderRadius: 9, fontWeight: 700, cursor: "pointer" }}>In hóa đơn</button>
            </section>
        </div>}
        {paymentModalOpen && <div onClick={() => !busy && setPaymentModalOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 11000, background: "rgba(16,24,40,.48)", backdropFilter: "blur(3px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
            <section role="dialog" aria-modal="true" aria-labelledby="pos-payment-title" onClick={e => e.stopPropagation()} style={{ width: "min(560px, 100%)", maxHeight: "min(90vh, 820px)", overflowY: "auto", background: "#fff", borderRadius: 18, boxShadow: "0 24px 80px rgba(0,0,0,.25)", color: "#202124" }}>
                <header style={{ padding: "22px 24px 18px", display: "flex", alignItems: "flex-start", justifyContent: "space-between", borderBottom: "1px solid #eee", gap: 12 }}>
                    <div><small style={{ color: "#ed4b2e", fontWeight: 800, letterSpacing: 1.4 }}>XÁC NHẬN THANH TOÁN</small>


                        {phuongThucThanhToan === "KET_HOP" && (
                            <div style={{ display: "grid", gap: 12, border: "1px solid #eaecf0", borderRadius: 12, padding: 14, background: "#fafafa" }}>
                                <label style={{ fontSize: 13, fontWeight: 700 }}>
                                    💵 Số tiền mặt
                                    <div style={{ position: "relative", marginTop: 6 }}>
                                        <input
                                            inputMode="numeric"
                                            type="number"
                                            min={0}
                                            max={total}
                                            value={cashGiven}
                                            onChange={e => {
                                                const rawVal = e.target.value;
                                                if (rawVal === "") {
                                                    setCashGiven("");
                                                    return;
                                                }
                                                const num = Math.max(0, Math.min(total, Number(rawVal)));
                                                setCashGiven(String(num));
                                            }}
                                            placeholder="Nhập số tiền mặt"
                                            style={{ ...field, paddingRight: 36, background: "#fff" }}
                                        />
                                        <strong style={{ position: "absolute", right: 12, top: 11, color: "#888" }}>đ</strong>
                                    </div>
                                </label>

                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: "10px 12px", borderRadius: 9, background: "#fff", border: "1px solid #e4e7ec" }}>
                                    <span style={{ fontSize: 13, color: "#475467", fontWeight: 600 }}>🏦 Số tiền chuyển khoản</span>
                                    <strong style={{ color: "#175cd3", fontSize: 16 }}>
                                        {money(Math.max(0, total - Number(cashGiven || 0)))}
                                    </strong>
                                </div>
                            </div>
                        )}

                        {(phuongThucThanhToan === "CHUYEN_KHOAN" || phuongThucThanhToan === "KET_HOP") && (() => {
                            const transferAmount = phuongThucThanhToan === "KET_HOP"
                                ? Math.max(0, total - Number(cashGiven || 0))
                                : total;

                            return (
                                <div style={{ border: "1px solid #d1e9ff", background: "#f0f8ff", borderRadius: 12, padding: 14, color: "#175cd3", fontSize: 13, display: "grid", justifyItems: "center", gap: 10, textAlign: "center" }}>
                                    <strong style={{ fontSize: 15 }}>Quét mã QR để chuyển {money(transferAmount)}</strong>
                                    <img
                                        src={vietQrUrl}
                                        alt="Mã QR chuyển khoản FShop"
                                        style={{ width: 250, maxWidth: "100%", height: "auto", borderRadius: 10, border: "1px solid #e4e7ec", background: "white" }}
                                    />
                                    <div style={{ color: "#344054", textAlign: "left", width: "100%", background: "#fff", borderRadius: 9, padding: 12, boxSizing: "border-box" }}>
                                        <div><strong>Ngân hàng:</strong> MB Bank</div>
                                        <div><strong>Số tài khoản:</strong> {BANK_ACCOUNT_NO}</div>
                                        <div><strong>Chủ tài khoản:</strong> {BANK_ACCOUNT_NAME}</div>
                                        <div><strong>Số tiền:</strong> {money(transferAmount)}</div>
                                        <div><strong>Nội dung:</strong> {transferContent}</div>
                                    </div>
                                    <p style={{ margin: 0 }}>
                                        Quét mã để ứng dụng ngân hàng tự điền số tiền {money(transferAmount)} và nội dung chuyển khoản. Sau khi kiểm tra tài khoản đã nhận đúng tiền, nhấn xác nhận bên dưới; hệ thống chưa tự đối soát giao dịch ngân hàng.
                                    </p>
                                </div>
                            );
                        })()}
                    </div>
                    <button type="button" aria-label="Đóng cửa sổ thanh toán" onClick={() => setPaymentModalOpen(false)} disabled={busy} style={{ border: 0, background: "transparent", fontSize: 24, color: "#98a2b3", cursor: "pointer" }}>×</button>
                </header>
                <div style={{ padding: "18px 24px", background: "linear-gradient(110deg,#fff7f4,#fff)", borderBottom: "1px solid #f1e9e6", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}><span style={{ color: "#667085", fontSize: 14 }}>Số tiền cần thanh toán</span><strong style={{ color: "#ed4b2e", fontSize: "clamp(22px,4vw,29px)", whiteSpace: "nowrap" }}>{money(total)}</strong></div>
                <div style={{ padding: 24, display: "grid", gap: 14 }}>
                    <label style={{ fontSize: 13, fontWeight: 700 }}>♟ Tên khách hàng <span style={{ color: "#98a2b3", fontWeight: 400 }}>(Không bắt buộc)</span><input value={tenKhach} onChange={e => setTenKhach(e.target.value)} placeholder="Nhập tên khách (để trống = Khách lẻ)" style={{ ...field, marginTop: 7, padding: 13, fontWeight: 400 }}/></label>
                    <label style={{ fontSize: 13, fontWeight: 700 }}>📱 Số điện thoại người mua <span style={{ color: "#98a2b3", fontWeight: 400 }}>(Không bắt buộc)</span><input value={soDienThoaiKhach} onChange={e => setSoDienThoaiKhach(e.target.value)} placeholder="Nhập số điện thoại để gắn vào hóa đơn" style={{ ...field, marginTop: 7, padding: 13, fontWeight: 400 }}/></label>

                    {phuongThucThanhToan === "TIEN_MAT" && <>
                        <label style={{ fontSize: 13, fontWeight: 700 }}>
                            Tiền khách đưa
                            <div style={{ position: "relative", marginTop: 7 }}>
                                <input
                                    inputMode="numeric"
                                    type="number"
                                    min={0}
                                    value={cashGiven}
                                    onChange={e => setCashGiven(e.target.value)}
                                    placeholder="Nhập số tiền khách đưa"
                                    style={{
                                        ...field,
                                        padding: "15px 42px 15px 14px",
                                        border: "1.5px solid #ed4b2e",
                                        boxShadow: "0 0 0 3px rgba(237,75,46,.08)",
                                        fontSize: 17
                                    }}
                                />
                                <strong style={{
                                    position: "absolute",
                                    right: 14,
                                    top: 14,
                                    color: "#888"
                                }}>đ</strong>
                            </div>
                        </label>

                        <div style={{
                            display: "grid",
                            gridTemplateColumns: "repeat(auto-fit,minmax(105px,1fr))",
                            gap: 8
                        }}>
                            {cashPresets.map(amount => (
                                <button
                                    type="button"
                                    key={amount}
                                    onClick={() => setCashGiven(String(amount))}
                                    style={{
                                        border: `1px solid ${Number(cashGiven) === amount ? "#ed4b2e" : "#e4e7ec"}`,
                                        borderRadius: 9,
                                        background: Number(cashGiven) === amount ? "#fff3ef" : "#f9fafb",
                                        padding: "10px 6px",
                                        color: Number(cashGiven) === amount ? "#ed4b2e" : "#344054",
                                        fontWeight: 700,
                                        cursor: "pointer"
                                    }}
                                >
                                    {money(amount)}
                                </button>
                            ))}
                        </div>

                        <div style={{
                            border: "1px solid #ffd0c7",
                            background: "#fff5f3",
                            borderRadius: 11,
                            padding: "14px 16px",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "space-between",
                            gap: 12
                        }}>
        <span style={{ color: "#667085", fontSize: 14 }}>
            Tiền thừa trả khách
        </span>
                            <strong style={{
                                color: Number(cashGiven) >= total ? "#16834a" : "#b42318",
                                fontSize: 22
                            }}>
                                {cashGiven === "" || Number(cashGiven) < total ? "—" : money(changeDue)}
                            </strong>
                        </div>

                        {cashGiven !== "" && Number(cashGiven) < total && (
                            <small style={{ color: "#b42318" }}>
                                Còn thiếu {money(total - Number(cashGiven || 0))}.
                            </small>
                        )}
                    </>}

                    {error && <div role="alert" style={{ padding: 11, borderRadius: 9, color: "#b42318", background: "#fff1f0", fontSize: 13 }}>{error}</div>}
                </div>
                <footer style={{ padding: "14px 24px 22px", borderTop: "1px solid #eee", display: "grid", gridTemplateColumns: "minmax(100px,.7fr) minmax(180px,1.5fr)", gap: 10 }}><button type="button" disabled={busy} onClick={() => setPaymentModalOpen(false)} style={{ border: "1px solid #e4e7ec", background: "#f9fafb", color: "#475467", borderRadius: 10, padding: 13, fontWeight: 700, cursor: "pointer" }}>Hủy</button><button type="button" disabled={busy || (phuongThucThanhToan === "TIEN_MAT" && Number(cashGiven || 0) < total)} onClick={confirmCheckout} style={{ ...buttonBase, borderRadius: 10, padding: 13, fontSize: 14, opacity: busy || (phuongThucThanhToan === "TIEN_MAT" && Number(cashGiven || 0) < total) ? .55 : 1, cursor: busy || (phuongThucThanhToan === "TIEN_MAT" && Number(cashGiven || 0) < total) ? "not-allowed" : "pointer" }}>{busy ? "Đang xử lý..." : `✓ Xác nhận thanh toán · ${money(total)}`}</button></footer>
            </section>
        </div>}
        {selectedProduct && <div
            onClick={() => setSelectedProduct(null)}
            style={{ position: "fixed", inset: 0, zIndex: 10000, background: "rgba(20, 24, 32, .58)", backdropFilter: "blur(3px)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}
        >
            <div onClick={e => e.stopPropagation()} style={{ background: "#fff", borderRadius: 20, padding: 24, width: "min(560px, 100%)", maxHeight: "min(88vh, 760px)", overflowY: "auto", boxShadow: "0 24px 80px rgba(0,0,0,.24)" }}>
                <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 16, paddingBottom: 16, borderBottom: "1px solid #f0f0f0" }}>
                    <div style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0 }}>
                        <img className="anh-san-pham" src={getPOSProductImage(selectedProduct)} alt={selectedProduct.tenSanPham || "Sản phẩm"} onError={(event) => { event.currentTarget.onerror = null; event.currentTarget.src = POS_IMAGE_FALLBACK; }} style={{ width: 76, height: 76, objectFit: "contain", borderRadius: 12, background: "#f7f7f7", flexShrink: 0 }} />
                        <div style={{ minWidth: 0 }}>
                            <small style={{ color: "#ed4b2e", fontWeight: 800, textTransform: "uppercase" }}>{brandName(selectedProduct)}</small>
                            <h2 style={{ margin: "4px 0", fontSize: 21, lineHeight: 1.3, overflowWrap: "anywhere" }}>{selectedProduct.tenSanPham}</h2>
                            <small style={{ color: "#888" }}>{selectedProduct.maSanPham || `SP${selectedProduct.id}`} · Chỉ hiển thị biến thể còn hàng</small>
                        </div>
                    </div>
                    <button type="button" aria-label="Đóng chọn size màu" onClick={() => setSelectedProduct(null)} style={{ width: 36, height: 36, border: "1px solid #e5e7eb", borderRadius: 10, background: "#fff", color: "#555", fontSize: 22, cursor: "pointer", flexShrink: 0 }}>×</button>
                </div>
                {loadingVariants ? <div style={{ padding: 32, textAlign: "center", color: "#667085" }}>Đang tải size và màu...</div> : variants.length ? <>
                    <div style={{ marginTop: 18, marginBottom: 10 }}>
                        <strong style={{ display: "block", fontSize: 15 }}>1. Chọn size và màu</strong>
                        <small style={{ color: "#777", display: "block", marginTop: 4 }}>Nhấn vào một ô để chọn đúng biến thể muốn mua.</small>
                    </div>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(145px, 1fr))", gap: 9 }}>
                        {[...variants].sort((a, b) => Number(a.kichCo?.tenKichCo || a.kichCo?.kichCo || 0) - Number(b.kichCo?.tenKichCo || b.kichCo?.kichCo || 0) || String(a.mauSac?.tenMau || "").localeCompare(String(b.mauSac?.tenMau || ""), "vi")).map(v => {
                            const selected = String(v.id) === String(selectedVariantId);
                            return <button type="button" key={v.id} onClick={() => setSelectedVariantId(String(v.id))} aria-pressed={selected} style={{ textAlign: "left", border: `1.5px solid ${selected ? "#ed4b2e" : "#e5e7eb"}`, borderRadius: 12, padding: 12, background: selected ? "#fff3ef" : "#fff", cursor: "pointer", boxShadow: selected ? "0 0 0 2px rgba(237,75,46,.08)" : "none", minWidth: 0 }}>
                                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}><strong style={{ fontSize: 15 }}>Size {v.kichCo?.tenKichCo || v.kichCo?.kichCo || "-"}</strong><span style={{ width: 20, height: 20, borderRadius: "50%", border: `1px solid ${selected ? "#ed4b2e" : "#d0d5dd"}`, background: selected ? "#ed4b2e" : "#fff", color: "#fff", display: "grid", placeItems: "center", fontSize: 12, flexShrink: 0 }}>{selected ? "✓" : ""}</span></div>
                                <div style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 8, color: "#555", fontSize: 12 }}><span style={{ width: 10, height: 10, borderRadius: "50%", background: v.mauSac?.maMau && /^#[0-9a-f]{3,8}$/i.test(v.mauSac.maMau) ? v.mauSac.maMau : "#d0d5dd", border: "1px solid #ddd", flexShrink: 0 }} /><span>{v.mauSac?.tenMau || "Chưa rõ màu"}</span></div>
                                <strong style={{ display: "block", color: "#ed4b2e", fontSize: 14, marginTop: 9 }}>{money(priceOf(selectedProduct, v))}</strong>
                                <small style={{ display: "block", color: Number(v.soLuongTon) > 0 ? "#16834a" : "#b42318", marginTop: 5 }}>● Còn {Number(v.soLuongTon || 0)} đôi</small>
                            </button>;
                        })}
                    </div>
                    {(() => { const chosen = variants.find(v => String(v.id) === String(selectedVariantId)); return chosen ? <div style={{ marginTop: 16, padding: 14, borderRadius: 12, background: "#f8fafc", border: "1px solid #e9edf2", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}><div><small style={{ color: "#667085" }}>Bạn đang chọn</small><strong style={{ display: "block", marginTop: 4 }}>Size {chosen.kichCo?.tenKichCo || chosen.kichCo?.kichCo || "-"} · {chosen.mauSac?.tenMau || "-"}</strong></div><div style={{ textAlign: "right" }}><small style={{ color: "#667085" }}>Đơn giá</small><strong style={{ display: "block", color: "#ed4b2e", fontSize: 19, marginTop: 2 }}>{money(priceOf(selectedProduct, chosen))}</strong></div></div> : null; })()}
                    <div style={{ display: "flex", gap: 10, marginTop: 18 }}>
                        <button type="button" onClick={() => setSelectedProduct(null)} style={{ flex: 1, border: "1px solid #d0d5dd", borderRadius: 10, padding: 13, background: "#fff", color: "#344054", fontWeight: 700, cursor: "pointer" }}>Quay lại</button>
                        <button type="button" onClick={addSelectedVariant} disabled={!selectedVariantId || isProductInactive(selectedProduct)} style={{ ...buttonBase, flex: 1.5, borderRadius: 10, padding: 13, opacity: selectedVariantId && !isProductInactive(selectedProduct) ? 1 : .55 }}>＋ Thêm vào giỏ hàng</button>
                    </div>
                </> : <div style={{ padding: 24, textAlign: "center" }}><div style={{ fontSize: 32 }}>📦</div><strong style={{ display: "block", marginTop: 8 }}>Hiện không có size/màu còn hàng</strong><small style={{ display: "block", color: "#667085", marginTop: 5 }}>Vui lòng chọn sản phẩm khác hoặc kiểm tra tồn kho.</small><button type="button" onClick={() => setSelectedProduct(null)} style={{ ...buttonBase, marginTop: 16 }}>Đóng</button></div>}
            </div>
        </div>}
        <style>{`@media (max-width: 1450px) { .admin-main-body article img { height: 130px !important; } } @media (max-width: 1050px) { .admin-main-body article { min-width: 0; } } @media (max-width: 900px) { .admin-main-body > div > div[style*="minmax(0, 1.8fr)"] { grid-template-columns: 1fr !important; } }`}</style>
    </div>;
}

export default function AdminDashboard({ dangXuat, taiKhoan, }) {
    // Khôi phục đúng màn hình từ URL, thay vì luôn quay về Tổng quan khi F5.
    const [activeMenu, setActiveMenu] = useState(() => layMenuTuUrl());
    // ⭐ State quản lý đóng/mở menu con
    const [isProductMenuOpen, setIsProductMenuOpen] = useState(() =>
        ["san-pham", "thuong-hieu", "kich-co", "mau-sac"].includes(layMenuTuUrl())
    );
    // ⭐ Thu gọn / mở rộng sidebar (nhớ lựa chọn lần sau; màn hình hẹp mặc định thu gọn)
    const [sidebarThuGon, setSidebarThuGon] = useState(() => {
        try {
            const daLuu = localStorage.getItem("fshop:admin-sidebar-collapsed");
            if (daLuu !== null) return daLuu === "1";
        } catch { /* bỏ qua */ }
        return typeof window !== "undefined" && window.innerWidth < 1100;
    });
    const datSidebarThuGon = (giaTri) => {
        setSidebarThuGon(giaTri);
        try { localStorage.setItem("fshop:admin-sidebar-collapsed", giaTri ? "1" : "0"); } catch { /* bỏ qua */ }
    };
    const chonMenu = (menuId) => {
        if (!ADMIN_MENU_IDS.has(menuId)) return;
        setActiveMenu(menuId);
        if (["san-pham", "thuong-hieu", "kich-co", "mau-sac"].includes(menuId)) {
            setIsProductMenuOpen(true);
        }
        const nextUrl = `/admin/${encodeURIComponent(menuId)}`;
        if (window.location.pathname !== nextUrl) {
            window.history.pushState({ adminMenu: menuId }, "", nextUrl);
        }
    };

    // Đồng bộ khi người dùng dùng nút Back/Forward của trình duyệt.
    useEffect(() => {
        const dongBoMenuTheoUrl = () => {
            const menuId = layMenuTuUrl();
            setActiveMenu(menuId);
            if (["san-pham", "thuong-hieu", "kich-co", "mau-sac"].includes(menuId)) {
                setIsProductMenuOpen(true);
            }
        };

        // Chuẩn hóa URL cũ (/ hoặc /admin) thành URL Tổng quan.
        if (!window.location.pathname.startsWith("/admin/") || !ADMIN_MENU_IDS.has(layMenuTuUrl())) {
            window.history.replaceState({ adminMenu: "dashboard" }, "", "/admin/dashboard");
        }

        window.addEventListener("popstate", dongBoMenuTheoUrl);
        return () => window.removeEventListener("popstate", dongBoMenuTheoUrl);
    }, []);

    const activeLabel =
        activeMenu === "cai-dat"
            ? "Cài đặt"
            : menuItems.find((item) => item.id === activeMenu)?.label ||
            "Tổng quan";
    return (<div className={`admin-layout ${sidebarThuGon ? "is-collapsed" : ""}`}>

        {/* SIDEBAR */}

        <aside className="admin-sidebar" aria-label="Menu quản trị">

            <div className="admin-brand">

                <div className="admin-brand-mark">
                    F
                </div>

                <div>

                    <strong>
                        FShop
                    </strong>

                    <span>
                            ADMIN PANEL
                        </span>

                </div>

            </div>

            <div className="admin-section-title">
                QUẢN LÝ
            </div>

            <nav className="admin-nav">
                {menuItems.map((item) => {
                    // Nếu là menu "Sản phẩm" có chứa mục con
                    if (item.children) {
                        return (
                            <div key={item.id} style={{ marginBottom: 4 }}>
                                {/* Nút Menu Cha (Bấm vào để đóng/mở) */}
                                <button
                                    type="button"
                                    className={activeMenu === item.id || item.children.some(c => c.id === activeMenu) ? "active" : ""}
                                    onClick={() => setIsProductMenuOpen(!isProductMenuOpen)}
                                    title={item.label}
                                    style={{ display: "flex", justifyContent: "space-between", width: "100%" }}
                                >
                                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                                        <span className="admin-nav-icon">{item.icon}</span>
                                        <span className="admin-nav-label">{item.label}</span>
                                    </div>
                                    {/* Mũi tên xoay lên/xuống */}
                                    <span className="admin-nav-arrow" style={{ transform: isProductMenuOpen ? "rotate(180deg)" : "rotate(0)", transition: "0.2s" }}>
                                        ⌄
                                    </span>
                                </button>

                                {/* Danh sách Menu Con (Chỉ hiển thị khi isProductMenuOpen = true) */}
                                {isProductMenuOpen && (
                                    <div className="admin-submenu" style={{
                                        paddingLeft: 20,
                                        display: "flex",
                                        flexDirection: "column",
                                        gap: 4,
                                        marginTop: 4,
                                        marginBottom: 8
                                    }}>
                                        {item.children.map(child => (
                                            <button
                                                key={child.id}
                                                type="button"
                                                className={activeMenu === child.id ? "active" : ""}
                                                onClick={() => chonMenu(child.id)}
                                                style={{
                                                    minHeight: 32,
                                                    padding: "0 12px",
                                                    fontSize: 12,
                                                    justifyContent: "flex-start",
                                                    background: activeMenu === child.id ? "rgba(237, 75, 46, 0.1)" : "transparent",
                                                    color: activeMenu === child.id ? "#ed4b2e" : "#aaa",
                                                    borderRadius: 6
                                                }}
                                            >
                                                <span>{child.label}</span>
                                            </button>
                                        ))}
                                    </div>
                                )}
                            </div>
                        );
                    }

                    // Các menu bình thường khác (Tổng quan, Bán hàng, Hóa đơn...)
                    return (
                        <button type="button" key={item.id} className={activeMenu === item.id ? "active" : ""} onClick={() => chonMenu(item.id)} title={item.label}>
                            <span className="admin-nav-icon">{item.icon}</span>
                            <span className="admin-nav-label">{item.label}</span>
                        </button>
                    );
                })}
            </nav>

            <div className="admin-sidebar-footer">

                <button
                    type="button"
                    className={activeMenu === "cai-dat" ? "active" : ""}
                    onClick={() => chonMenu("cai-dat")}
                    title="Cài đặt"
                >
                    <span className="admin-nav-icon">⚙</span>
                    <span className="admin-nav-label">Cài đặt</span>
                </button>

                <button type="button" onClick={dangXuat} title="Đăng xuất">
                    <span className="admin-nav-icon">↪</span>
                    <span className="admin-nav-label">Đăng xuất</span>
                </button>

            </div>

        </aside>

        {/* MAIN */}

        <main className="admin-main">

            <header className="admin-topbar">

                <div className="admin-topbar-left">

                    <button
                        type="button"
                        className="admin-sidebar-toggle"
                        onClick={() => datSidebarThuGon(!sidebarThuGon)}
                        aria-label={sidebarThuGon ? "Mở rộng menu" : "Thu gọn menu"}
                        aria-expanded={!sidebarThuGon}
                        title={sidebarThuGon ? "Mở rộng menu" : "Thu gọn menu"}
                    >
                        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <line x1="4" y1="6" x2="20" y2="6" />
                            <line x1="4" y1="12" x2="20" y2="12" />
                            <line x1="4" y1="18" x2="20" y2="18" />
                        </svg>
                    </button>

                    <div className="admin-breadcrumb">

                        FShop

                        <span>
                                /
                            </span>

                        Admin

                        <span>
                                /
                            </span>

                        <strong>
                            {activeLabel}
                        </strong>

                    </div>

                </div>

                <div className="admin-account">

                    <button type="button" className="admin-notification">
                        ♢
                    </button>

                    <div className="admin-avatar">
                        A
                    </div>

                    <div className="admin-account-info">

                        <strong>
                            Quản trị viên
                        </strong>

                        <span>
                                ADMIN
                            </span>

                    </div>

                </div>

            </header>

            <div className="admin-main-body">
                {activeMenu === "dashboard" && <DashboardContent />}
                {activeMenu === "ban-hang" && <BanHangTaiQuayContent taiKhoan={taiKhoan} />}
                {activeMenu === "san-pham" && <AdminProducts onMenu={chonMenu} />}
                {activeMenu === "thuong-hieu" && <AdminThuongHieu />}
                {activeMenu === "kich-co" && <AdminKichCo />}
                {activeMenu === "mau-sac" && <AdminMauSac />}
                {activeMenu === "kho" && <AdminKho />}
                {activeMenu === "danh-muc" && <AdminDanhMuc />}
                {activeMenu === "voucher" && <AdminVoucher />}
                {activeMenu === "khuyen-mai" && <AdminKhuyenMai />}
                {activeMenu === "hoa-don" && <HoaDonContent taiKhoan={taiKhoan} />}
                {activeMenu === "doi-tra" && <Returns mode="admin" />}
                {activeMenu === "danh-gia" && <AdminDanhGia vaiTro="ADMIN" />}
                {activeMenu === "thanh-toan" && <ThanhToanContent taiKhoan={taiKhoan} />}
                {activeMenu === "khach-hang" && <CustomerContent />}
                {activeMenu === "nhan-vien" && <EmployeeContent />}
                {activeMenu === "cai-dat" && <AdminSettings onLogout={dangXuat} />}
            </div>

        </main>

    </div>);
}

export { DashboardContent, ThanhToanContent, CustomerContent, EmployeeContent };