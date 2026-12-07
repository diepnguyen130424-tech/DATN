import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import "./EmployeeDashboard.css";

// Chỉ tải mã của trang khi nhân viên mở trang đó.
const EmployeeChat = lazy(() => import("./EmployeeChat"));
const Returns = lazy(() => import("./Returns"));
const AdminProducts = lazy(() => import("./AdminProducts"));
const AdminKho = lazy(() => import("./AdminKho"));
const AdminVoucher = lazy(() => import("./AdminVoucher"));
const AdminKhuyenMai = lazy(() => import("./AdminKhuyenMai"));
const AdminDanhMuc = lazy(() => import("./AdminDanhMuc"));
const AdminDanhGia = lazy(() => import("./AdminDanhGia"));
const AdminThuongHieu = lazy(() => import("./AdminThuongHieu"));
const AdminKichCo = lazy(() => import("./AdminKichCo"));
const AdminMauSac = lazy(() => import("./AdminMauSac"));
const AdminSettings = lazy(() => import("./AdminSettings"));

const DashboardContent = lazy(() => import("./AdminDashboard").then((m) => ({ default: m.DashboardContent })));
const ThanhToanContent = lazy(() => import("./AdminDashboard").then((m) => ({ default: m.ThanhToanContent })));
const CustomerContent = lazy(() => import("./AdminDashboard").then((m) => ({ default: m.CustomerContent })));
const EmployeeContent = lazy(() => import("./AdminDashboard").then((m) => ({ default: m.EmployeeContent })));
const BanHangTaiQuayContent = lazy(() => import("./AdminDashboard").then((m) => ({ default: m.BanHangTaiQuayContent })));

import {
    CompactPager,
    DateRangeFilter,
    LichSuHoaDonList,
    NguoiTaoHoaDon,
    ThongTinGiaoHang,
    TongKetTienHoaDon,
    VoucherApDungHoaDon,
    XuLyHoaDon,
    layThongTinKhach,
    trongKhoangNgay,
} from "./HoaDonShared.jsx";

const API = "http://localhost:8080/api";
const EMPLOYEE_CACHE_TTL = 30 * 60 * 1000;

function readEmployeeCache(key) {
    try {
        const raw = localStorage.getItem(`fshop:employee:${key}`);
        if (!raw) return null;
        const entry = JSON.parse(raw);
        if (!entry || (entry.time && Date.now() - entry.time > EMPLOYEE_CACHE_TTL)) return null;
        return entry.data ?? null;
    } catch {
        return null;
    }
}

function writeEmployeeCache(key, data) {
    try {
        localStorage.setItem(
            `fshop:employee:${key}`,
            JSON.stringify({ time: Date.now(), data })
        );
    } catch (error) {
        console.warn("Không thể lưu cache nhân viên:", error);
    }
}

function sortEmployeeOrders(data) {
    return (Array.isArray(data) ? [...data] : []).sort(
        (a, b) =>
            new Date(b.ngayLap || b.ngayCapNhat || 0) -
            new Date(a.ngayLap || a.ngayCapNhat || 0)
    );
}
const PAGINATION_PAGE_SIZE = 5;
const MENU = [
    {id: "dashboard", icon: "▦", label: "Tổng quan"},
    {id: "ban-hang", icon: "🛒", label: "Bán hàng tại quầy"},
    {id: "san-pham", icon: "□", label: "Sản phẩm"},
    {id: "kho", icon: "▣", label: "Xuất nhập hàng"},
    {id: "danh-muc", icon: "▤", label: "Danh mục"},
    //{id: "thuong-hieu", icon: "◇", label: "Thương hiệu"},
    // {id: "kich-co", icon: "↔", label: "Kích cỡ"},
    // {id: "mau-sac", icon: "●", label: "Màu sắc"},
    // {id: "voucher", icon: "◇", label: "Voucher"},
    // {id: "khuyen-mai", icon: "✦", label: "Khuyến mãi"},
    // {id: "don-online", icon: "▤", label: "Đơn online"},
    {id: "hoa-don", icon: "▧", label: "Hóa đơn"},
    {id: "tra-hang", icon: "↩", label: "Đổi trả hàng"},
    {id: "khach-hang", icon: "◎", label: "Khách hàng"},
    {id: "danh-gia", icon: "★", label: "Đánh giá"},
    {id: "phan-hoi", icon: "✉", label: "Phản hồi khách hàng"},
    // {id: "nhan-vien", icon: "♙", label: "Quản lý nhân viên"},
];

const STATUS_LABEL = {
    CHO_XAC_NHAN: "Chờ xác nhận",
    DA_XAC_NHAN: "Đã xác nhận",
    DANG_CHUAN_BI: "Đang chuẩn bị",
    DANG_GIAO: "Đang giao",
    DA_GIAO: "Đã giao",
    DA_THANH_TOAN: "Đã thanh toán",
    DA_HUY: "Đã hủy",
    HOAN_HANG: "Hoàn hàng",
};

const STATUS_CLASS = {
    CHO_XAC_NHAN: "pending",
    DA_XAC_NHAN: "confirmed",
    DANG_CHUAN_BI: "processing",
    DANG_GIAO: "shipping",
    DA_GIAO: "done",
    DA_THANH_TOAN: "paid",
    DA_HUY: "cancelled",
    HOAN_HANG: "cancelled",
};

function formatMoney(value) {
    return `${Number(value || 0).toLocaleString("vi-VN")}đ`;
}

function formatDate(value) {
    if (!value) return "-";
    return new Date(value).toLocaleString("vi-VN");
}

async function readJson(url, options) {
    const response = await fetch(url, options);
    const text = await response.text();
    let data;
    try {
        data = text ? JSON.parse(text) : null;
    } catch {
        // Phản hồi không phải JSON: giữ data là undefined.
    }

    if (!response.ok) {
        throw new Error(
            data?.message ||
            data?.error ||
            text ||
            "Không thể kết nối máy chủ"
        );
    }

    return data;
}

function StatusBadge({value}) {
    return (
        <span className={`employee-status ${STATUS_CLASS[value] || ""}`}>
            {STATUS_LABEL[value] || value || "-"}
        </span>
    );
}

function PageHeading({eyebrow = "FSHOP NHÂN VIÊN", title, description, action}) {
    return (
        <div className="employee-heading">
            <div>
                <span className="employee-eyebrow">{eyebrow}</span>
                <h1>{title}</h1>
                {description && <p>{description}</p>}
            </div>
            {action}
        </div>
    );
}

function OnlineOrders({orders, onUpdateOrder, onOpenDetail}) {
    const [search, setSearch] = useState("");
    const [filter, setFilter] = useState("Tất cả");
    const [khoang, setKhoang] = useState({from: "", to: ""});
    const [page, setPage] = useState(1);
    const onlineOrders = orders.filter((item) => item.loaiHoaDon === "ONLINE");
    const filters = [
        ["Tất cả", null],
        ["Chờ xác nhận", "CHO_XAC_NHAN"],
        ["Đã xác nhận", "DA_XAC_NHAN"],
        ["Đang chuẩn bị", "DANG_CHUAN_BI"],
        ["Đang giao", "DANG_GIAO"],
        ["Đã giao", "DA_GIAO"],
        ["Đã hủy", "DA_HUY"],
        ["Hoàn hàng", "HOAN_HANG"],
    ];
    const filtered = onlineOrders.filter((item) => {
        const keyword = search.trim().toLowerCase();
        const kh = layThongTinKhach(item);
        const matchSearch =
            !keyword ||
            String(item.maHoaDon || "").toLowerCase().includes(keyword) ||
            kh.ten.toLowerCase().includes(keyword) ||
            kh.sdt.toLowerCase().includes(keyword);
        const selected = filters.find((row) => row[0] === filter)?.[1];
        return (
            matchSearch &&
            (!selected || item.trangThai === selected) &&
            trongKhoangNgay(item.ngayLap, khoang.from, khoang.to)
        );
    });
    const totalPages = Math.max(1, Math.ceil(filtered.length / PAGINATION_PAGE_SIZE));
    const safePage = Math.min(page, totalPages);
    const pageItems = filtered.slice(
        (safePage - 1) * PAGINATION_PAGE_SIZE,
        safePage * PAGINATION_PAGE_SIZE
    );
    return (
        <div className="employee-content">
            <PageHeading
                title="Đơn online"
                description="Theo dõi và xử lý các đơn hàng từ website."
            />
            <section className="employee-card">
                <div className="employee-order-tabs">
                    {filters.map(([label, value]) => (
                        <button
                            type="button"
                            key={label}
                            className={`order-status-tab ${filter === label ? "active" : ""} ${
                                value ? `status-${String(value).toLowerCase()}` : "status-all"
                            }`}
                            onClick={() => { setFilter(label); setPage(1); }}
                        >
                            {label}
                            <span>
                                {value
                                    ? onlineOrders.filter((item) => item.trangThai === value).length
                                    : onlineOrders.length}
                            </span>
                        </button>
                    ))}
                </div>
                <div className="hd-toolbar">
                    <input
                        className="hd-search"
                        value={search}
                        onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                        placeholder="⌕ Tìm mã đơn, tên, SĐT..."
                    />
                    <DateRangeFilter from={khoang.from} to={khoang.to} onChange={(value) => { setKhoang(value); setPage(1); }}/>
                    <button type="button" className="hd-btn ghost" onClick={() => window.location.reload()}>
                        ↻ Làm mới
                    </button>
                </div>
                <div className="employee-table-wrapper">
                    <table className="employee-table hd-table">
                        <thead>
                        <tr>
                            <th>Mã đơn</th>
                            <th>Khách hàng</th>
                            <th>Tổng tiền</th>
                            <th>Thanh toán</th>
                            <th>Trạng thái</th>
                            <th>Ngày đặt</th>
                            <th>Thao tác</th>
                        </tr>
                        </thead>
                        <tbody>
                        {filtered.length ? (
                            pageItems.map((order) => {
                                const kh = layThongTinKhach(order);
                                return (
                                    <tr key={order.id}>
                                        <td className="hd-code">{order.maHoaDon}</td>
                                        <td className="hd-cell-customer">
                                            {kh.ten}{kh.id ? <span style={{color: "#98a2b3"}}> #{kh.id}</span> : null}
                                            {kh.sdt && <small>{kh.sdt}</small>}
                                        </td>
                                        <td className="hd-nowrap"><strong>{formatMoney(order.tongThanhToan)}</strong></td>
                                        <td className="hd-nowrap">{order.thanhToan?.trangThai === "DA_THANH_TOAN" ? "Đã thanh toán" : "Chờ thanh toán"}</td>
                                        <td><StatusBadge value={order.trangThai}/></td>
                                        <td className="hd-nowrap">{formatDate(order.ngayLap)}</td>
                                        <td className="employee-actions">
                                            <button type="button" onClick={() => onOpenDetail(order)}>Xem</button>
                                            {order.trangThai === "CHO_XAC_NHAN" && (
                                                <button type="button" className="primary"
                                                        onClick={() => onUpdateOrder(order, "DA_XAC_NHAN")}>
                                                    Xác nhận
                                                </button>
                                            )}
                                            {order.trangThai === "CHO_XAC_NHAN" && (
                                                <button type="button"
                                                        onClick={() => {
                                                            if (window.confirm("Hủy đơn này? Sau khi hủy sẽ không thể khôi phục.")) {
                                                                onUpdateOrder(order, "DA_HUY");
                                                            }
                                                        }}>
                                                    Hủy
                                                </button>
                                            )}
                                            {order.trangThai === "DA_XAC_NHAN" && (
                                                <button type="button" className="primary"
                                                        onClick={() => onUpdateOrder(order, "DANG_CHUAN_BI")}>
                                                    Chuẩn bị
                                                </button>
                                            )}
                                            {order.trangThai === "DANG_CHUAN_BI" && (
                                                <button type="button" className="primary"
                                                        onClick={() => onUpdateOrder(order, "DANG_GIAO")}>
                                                    Giao hàng
                                                </button>
                                            )}
                                            {order.trangThai === "DANG_GIAO" && (
                                                <button type="button" className="primary"
                                                        onClick={() => onUpdateOrder(order, "DA_GIAO")}>
                                                    Đã giao
                                                </button>
                                            )}
                                            {order.trangThai === "DANG_GIAO" && (
                                                <button type="button"
                                                        onClick={() => {
                                                            if (window.confirm("Khách không nhận hàng? Đơn chuyển sang Hoàn hàng và số lượng được cộng lại vào kho.")) {
                                                                onUpdateOrder(order, "HOAN_HANG");
                                                            }
                                                        }}>
                                                    Không nhận
                                                </button>
                                            )}
                                        </td>
                                    </tr>
                                );
                            })
                        ) : (
                            <tr>
                                <td colSpan="7" className="employee-empty">Không có đơn online phù hợp.</td>
                            </tr>
                        )}
                        </tbody>
                    </table>
                    <CompactPager page={safePage} totalPages={totalPages} onPageChange={setPage}/>
                </div>
            </section>
        </div>
    );
}

const HD_PAGE_SIZE = 10;

const HD_BADGE_STYLE = {
    CHO_XAC_NHAN: {background: "#fff3e0", color: "#ef6c00"},
    DA_XAC_NHAN: {background: "#e8f5e9", color: "#2e7d32"},
    DANG_CHUAN_BI: {background: "#ffebee", color: "#e53935"},
    DANG_GIAO: {background: "#f3e5f5", color: "#7e57c2"},
    DA_GIAO: {background: "#e8f5e9", color: "#2e9d5b"},
    DA_THANH_TOAN: {background: "#e8f5e9", color: "#2e7d32"},
    DA_HUY: {background: "#ffebee", color: "#c62828"},
    HOAN_HANG: {background: "#fff3e0", color: "#bf360c"},
};

const HD_LOAI_LABEL = {ONLINE: "Online", TAI_QUAY: "Tại quầy"};

const HD_PHUONG_THUC_LABEL = {
    COD: "Thanh toán khi nhận hàng",
    TIEN_MAT: "Tiền mặt",
    CHUYEN_KHOAN: "Chuyển khoản",
    VNPAY: "VNPay",
    MOMO: "MoMo",
};

const HD_TT_THANH_TOAN_LABEL = {
    CHO_THANH_TOAN: "Chờ thanh toán",
    DA_THANH_TOAN: "Đã thanh toán",
    THAT_BAI: "Thanh toán thất bại",
};

function HdBadge({value, style}) {
    return (
        <span
            className="hd-badge"
            style={{
                ...(HD_BADGE_STYLE[value] || {background: "#f5f5f5", color: "#666"}),
                ...style,
            }}
        >
            {STATUS_LABEL[value] || value || "-"}
        </span>
    );
}

function HoaDonPage({orders, onOpenDetail, onRefresh, refreshing}) {
    const [search, setSearch] = useState("");
    const [filterLoai, setFilterLoai] = useState("");
    const [filterTrangThai, setFilterTrangThai] = useState("");
    const [khoang, setKhoang] = useState({from: "", to: ""});
    const [page, setPage] = useState(1);
    const filtered = orders.filter((item) => {
        if (filterLoai && item.loaiHoaDon !== filterLoai) return false;
        if (filterTrangThai && item.trangThai !== filterTrangThai) return false;
        if (!trongKhoangNgay(item.ngayLap, khoang.from, khoang.to)) return false;
        const keyword = search.trim().toLowerCase();
        if (!keyword) return true;
        const kh = layThongTinKhach(item);
        return (
            String(item?.maHoaDon || "").toLowerCase().includes(keyword) ||
            String(kh.id || "").includes(keyword) ||
            kh.ten.toLowerCase().includes(keyword) ||
            kh.sdt.toLowerCase().includes(keyword)
        );
    });
    const tongTien = filtered.reduce(
        (sum, item) => (item.trangThai === "DA_HUY" || item.trangThai === "HOAN_HANG" ? sum : sum + Number(item.tongThanhToan || 0)),
        0
    );
    const totalPages = Math.max(1, Math.ceil(filtered.length / HD_PAGE_SIZE));
    const safePage = Math.min(page, totalPages);
    const pageItems = filtered.slice((safePage - 1) * HD_PAGE_SIZE, safePage * HD_PAGE_SIZE);
    return (
        <div className="employee-content hd-staff">
            <div className="hd-page-head">
                <div>
                    <div className="hd-eyebrow">FSHOP NHÂN VIÊN</div>
                    <h1>Hóa đơn</h1>
                </div>
                {onRefresh && (
                    <button type="button" className="hd-btn ghost" onClick={onRefresh} disabled={refreshing}>
                        {refreshing ? "Đang tải..." : "↻ Làm mới"}
                    </button>
                )}
            </div>

            <section className="hd-card hd-card-filter">
                <div className="hd-toolbar">
                    <input
                        className="hd-search"
                        value={search}
                        onChange={(e) => { setSearch(e.target.value); setPage(1); }}
                        placeholder="Tìm mã hóa đơn, tên, SĐT, ID khách..."
                    />
                    <select value={filterTrangThai} onChange={(e) => { setFilterTrangThai(e.target.value); setPage(1); }}>
                        <option value="">Tất cả trạng thái</option>
                        {Object.entries(STATUS_LABEL).map(([value, label]) => (
                            <option key={value} value={value}>{label}</option>
                        ))}
                    </select>
                    <select value={filterLoai} onChange={(e) => { setFilterLoai(e.target.value); setPage(1); }}>
                        <option value="">Tất cả loại</option>
                        <option value="ONLINE">Online</option>
                        <option value="TAI_QUAY">Tại quầy</option>
                    </select>
                </div>
                <div className="hd-toolbar" style={{marginBottom: 0}}>
                    <DateRangeFilter from={khoang.from} to={khoang.to} onChange={(value) => { setKhoang(value); setPage(1); }}/>
                </div>
            </section>

            <section className="hd-card">
                <p className="hd-summary">
                    <strong>{filtered.length}</strong> hóa đơn
                    {" · "}tổng giá trị (không tính đơn hủy): <strong>{formatMoney(tongTien)}</strong>
                </p>
                {filtered.length === 0 ? (
                    <div className="hd-empty">Không có hóa đơn phù hợp.</div>
                ) : (
                    <div style={{overflowX: "auto"}}>
                        <table className="hd-table">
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
                            {pageItems.map((item) => {
                                const kh = layThongTinKhach(item);
                                return (
                                    <tr key={item.id}>
                                        <td className="hd-code">{item?.maHoaDon || `HD${item?.id || ""}`}</td>
                                        <td className="hd-cell-customer">
                                            {kh.ten}
                                            {kh.id ? <span style={{color: "#98a2b3"}}> #{kh.id}</span> : null}
                                            {kh.sdt && <small>{kh.sdt}</small>}
                                        </td>
                                        <td className="hd-nowrap">{formatDate(item?.ngayLap)}</td>
                                        <td className="hd-nowrap">
                                            {HD_LOAI_LABEL[item?.loaiHoaDon] || item?.loaiHoaDon || "-"}
                                        </td>
                                        <td className="hd-nowrap">
                                            <strong>{formatMoney(item?.tongThanhToan || 0)}</strong>
                                        </td>
                                        <td><HdBadge value={item?.trangThai}/></td>
                                        <td style={{textAlign: "right"}}>
                                            <button
                                                type="button"
                                                className="hd-btn ghost"
                                                onClick={() => onOpenDetail(item)}
                                            >
                                                Xem
                                            </button>
                                        </td>
                                    </tr>
                                );
                            })}
                            </tbody>
                        </table>
                        <CompactPager page={safePage} totalPages={totalPages} onPageChange={setPage}/>
                    </div>
                )}
            </section>
        </div>
    );
}

function OrderDetailModal({order, actor, onClose, onOrderChanged, onUpdateStatus}) {
    const [detail, setDetail] = useState([]);
    const [payment, setPayment] = useState(null);
    const [history, setHistory] = useState([]);
    const [loading, setLoading] = useState(true);
    const orderId = order?.id;
    const loadHistory = async () => {
        const data = await readJson(`${API}/hoa-don/${orderId}/lich-su`).catch(() => []);
        setHistory(Array.isArray(data) ? data : []);
    };
    useEffect(() => {
        if (!orderId) return;
        let mounted = true;
        Promise.all([
            readJson(`${API}/hoa-don/${orderId}/chi-tiet`).catch(() => []),
            readJson(`${API}/hoa-don/${orderId}/thanh-toan`).catch(() => null),
            readJson(`${API}/hoa-don/${orderId}/lich-su`).catch(() => []),
        ])
            .then(([details, paymentData, historyData]) => {
                if (!mounted) return;
                setDetail(Array.isArray(details) ? details : []);
                setPayment(paymentData);
                setHistory(Array.isArray(historyData) ? historyData : []);
            })
            .finally(() => {
                if (mounted) setLoading(false);
            });
        return () => {
            mounted = false;
        };
    }, [orderId]);
    if (!order) return null;
    const kh = layThongTinKhach(order);
    return (
        <div className="hd-modal-backdrop" onClick={onClose}>
            <div className="hd-modal" onClick={(e) => e.stopPropagation()}>
                <div className="hd-modal-head">
                    <div>
                        <div className="hd-modal-eyebrow">CHI TIẾT HÓA ĐƠN</div>
                        <h2>
                            {order.maHoaDon}
                            <HdBadge
                                value={order.trangThai}
                                style={{marginLeft: 10, fontSize: 12, verticalAlign: "middle"}}
                            />
                        </h2>
                    </div>
                    <button
                        type="button"
                        aria-label="Đóng chi tiết hóa đơn"
                        title="Đóng"
                        onClick={onClose}
                        className="hd-btn ghost hd-modal-close"
                    >
                        ×
                    </button>
                </div>

                <div className="hd-info hd-info-4" style={{marginBottom: 16}}>
                    <div><span>Khách hàng</span><strong>{kh.ten}</strong></div>
                    <div><span>Ngày lập</span><strong>{formatDate(order.ngayLap)}</strong></div>
                    <div><span>Loại</span><strong>{HD_LOAI_LABEL[order.loaiHoaDon] || order.loaiHoaDon || "-"}</strong></div>
                    <div><span>Tổng tiền</span><strong style={{color: "#e53935"}}>{formatMoney(order.tongThanhToan)}</strong></div>
                </div>

                <TongKetTienHoaDon order={order} formatMoney={formatMoney} />

                <ThongTinGiaoHang
                    order={order}
                    api={API}
                    actor={actor}
                    onSaved={(updated) => {
                        onOrderChanged?.(updated);
                        loadHistory();
                    }}
                />

                {/* Đơn ONLINE: xử lý đơn. Đơn tại quầy: hiện tài khoản đã tạo hóa đơn */}
                <XuLyHoaDon
                    order={order}
                    onChange={async (trangThaiMoi) => {
                        await onUpdateStatus?.(order, trangThaiMoi);
                        await loadHistory();
                    }}
                />
                <NguoiTaoHoaDon order={order} history={history} formatNgay={formatDate} />

                <section className="hd-section">
                    <div className="hd-section-head"><h3>Chi tiết sản phẩm</h3></div>
                    {loading ? (
                        <div className="hd-muted">Đang tải...</div>
                    ) : detail.length === 0 ? (
                        <div className="hd-muted">Không có sản phẩm.</div>
                    ) : (
                        <div style={{overflowX: "auto"}}>
                            <table className="hd-table">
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
                                {detail.map((item) => (
                                    <tr key={item.id}>
                                        <td>
                                            {item.sanPhamChiTiet?.sanPham?.tenSanPham ||
                                                item.sanPham?.tenSanPham ||
                                                "Sản phẩm"}
                                        </td>
                                        <td>{item.sanPhamChiTiet?.maSku || "-"}</td>
                                        <td>{item.soLuong}</td>
                                        <td className="hd-nowrap">{formatMoney(item.donGia)}</td>
                                        <td className="hd-nowrap">
                                            <strong>
                                                {formatMoney(
                                                    item.thanhTien ||
                                                    Number(item.donGia || 0) * Number(item.soLuong || 0)
                                                )}
                                            </strong>
                                        </td>
                                    </tr>
                                ))}
                                </tbody>
                            </table>
                        </div>
                    )}
                </section>

                <section className="hd-section">
                    <div className="hd-section-head"><h3>Thanh toán</h3></div>
                    {payment ? (
                        <div className="hd-info hd-info-4">
                            <div><span>Phương thức</span><strong>{HD_PHUONG_THUC_LABEL[payment.phuongThuc] || payment.phuongThuc || "-"}</strong></div>
                            <div><span>Số tiền</span><strong>{formatMoney(payment.soTien)}</strong></div>
                            <div><span>Trạng thái</span><strong>{HD_TT_THANH_TOAN_LABEL[payment.trangThai] || payment.trangThai || "-"}</strong></div>
                            <div><span>Ngày thanh toán</span><strong>{formatDate(payment.ngayThanhToan)}</strong></div>
                        </div>
                    ) : (
                        <div className="hd-muted">Chưa có thông tin thanh toán.</div>
                    )}
                </section>

                <VoucherApDungHoaDon order={order} formatMoney={formatMoney} />

                <section className="hd-section" style={{marginBottom: 0}}>
                    <div className="hd-section-head"><h3>Lịch sử hóa đơn</h3></div>
                    <LichSuHoaDonList
                        items={history}
                        tenTrangThai={(value) => STATUS_LABEL[value] || value || "-"}
                        formatNgay={formatDate}
                    />
                </section>
            </div>
        </div>
    );
}

export default function EmployeeDashboard({
                                              taiKhoan,
                                              dangXuat,
                                              onBackToShop,
                                          }) {
    const [activeMenu, setActiveMenu] = useState("dashboard");
    const [currentEmployee, setCurrentEmployee] = useState(() =>
        taiKhoan?.id ? readEmployeeCache(`account:${taiKhoan.id}`) : null
    );
    const [orders, setOrders] = useState(() => readEmployeeCache("orders") || []);
    const [ordersLoading, setOrdersLoading] = useState(false);
    const [ordersLoaded, setOrdersLoaded] = useState(() => Array.isArray(readEmployeeCache("orders")));
    const [selectedOrder, setSelectedOrder] = useState(null);
    const [error, setError] = useState("");
    const [chatUnread, setChatUnread] = useState(0);

    // Lấy đúng hồ sơ của tài khoản đang đăng nhập, không tải toàn bộ danh sách nhân viên.
    useEffect(() => {
        if (!taiKhoan?.id) return undefined;
        let cancelled = false;
        const cacheKey = `account:${taiKhoan.id}`;

        readJson(`${API}/nhan-vien/tai-khoan/${taiKhoan.id}`)
            .then((data) => {
                if (cancelled) return;
                setCurrentEmployee(data || null);
                writeEmployeeCache(cacheKey, data || null);
            })
            .catch((err) => {
                console.warn("Không thể đồng bộ hồ sơ nhân viên:", err);
                if (!cancelled && !readEmployeeCache(cacheKey)) {
                    setError(err.message || "Không thể tải thông tin nhân viên.");
                }
            });

        return () => {
            cancelled = true;
        };
    }, [taiKhoan?.id]);

    // Hóa đơn chỉ được tải khi mở trang Hóa đơn/Đơn online, không chặn màn hình đăng nhập.
    const loadOrders = async (showLoading = false) => {
        try {
            if (showLoading) setOrdersLoading(true);
            setError("");
            const data = await readJson(`${API}/hoa-don`);
            const sorted = sortEmployeeOrders(data);
            setOrders(sorted);
            setOrdersLoaded(true);
            writeEmployeeCache("orders", sorted);
        } catch (err) {
            console.error("Lỗi tải hóa đơn nhân viên:", err);
            if (!ordersLoaded) setError(err.message || "Không thể tải danh sách hóa đơn.");
        } finally {
            if (showLoading) setOrdersLoading(false);
        }
    };

    useEffect(() => {
        if (activeMenu !== "hoa-don" && activeMenu !== "don-online") return undefined;
        let cancelled = false;

        const syncOrders = async () => {
            try {
                const data = await readJson(`${API}/hoa-don`);
                if (cancelled) return;
                const sorted = sortEmployeeOrders(data);
                setOrders(sorted);
                setOrdersLoaded(true);
                writeEmployeeCache("orders", sorted);
                setError("");
            } catch (err) {
                if (!cancelled) {
                    console.warn("Không thể đồng bộ danh sách hóa đơn:", err);
                    setError(err.message || "Không thể tải danh sách hóa đơn.");
                }
            }
        };

        // Có cache thì render ngay; API chạy nền để lấy dữ liệu mới.
        void syncOrders();
        return () => {
            cancelled = true;
        };
    }, [activeMenu]);

    // Đếm tin nhắn khách chưa đọc để hiện huy hiệu ở menu (khi không ở trang Phản hồi)
    useEffect(() => {
        if (activeMenu === "phan-hoi") return undefined;
        let stop = false;
        const fetchUnread = async () => {
            try {
                const data = await readJson(`${API}/chat/hoi-thoai/chua-doc`);
                if (!stop) setChatUnread(Number(data?.tong || 0));
            } catch {
                /* bỏ qua lỗi mạng tạm thời */
            }
        };
        fetchUnread();
        const timer = setInterval(fetchUnread, 8000);
        return () => {
            stop = true;
            clearInterval(timer);
        };
    }, [activeMenu]);

    // Người đang thao tác → ghi vào lịch sử đơn
    const actor = useMemo(
        () => ({
            nhanVienId: currentEmployee?.id || null,
            taiKhoanId: taiKhoan?.id || null,
            nguoiThucHien: currentEmployee?.hoTen || taiKhoan?.tenDangNhap || "Nhân viên",
            vaiTro: "NHAN_VIEN",
        }),
        [currentEmployee, taiKhoan]
    );
    const updateOrderStatus = async (order, status) => {
        try {
            const params = new URLSearchParams({
                trangThai: status,
                ghiChu: `Nhân viên cập nhật: ${STATUS_LABEL[status] || status}`,
                vaiTro: actor.vaiTro,
                nguoiThucHien: actor.nguoiThucHien,
            });
            if (actor.nhanVienId) params.set("nhanVienId", String(actor.nhanVienId));
            if (actor.taiKhoanId) params.set("taiKhoanId", String(actor.taiKhoanId));
            const updated = await readJson(
                `${API}/hoa-don/${order.id}/trang-thai?${params.toString()}`,
                {method: "PUT"}
            );
            setOrders((old) => {
                const next = old.map((item) => (item.id === order.id ? updated : item));
                writeEmployeeCache("orders", next);
                return next;
            });
            setSelectedOrder((current) =>
                current && current.id === order.id ? updated : current
            );
        } catch (err) {
            alert(err.message || "Không thể cập nhật đơn hàng.");
        }
    };
    const onOrderChanged = (updated) => {
        setOrders((old) => {
            const next = old.map((item) => (item.id === updated.id ? updated : item));
            writeEmployeeCache("orders", next);
            return next;
        });
        setSelectedOrder(updated);
    };
    const goTo = (menu) => {
        setActiveMenu(menu);
    };

    const activeLabel = activeMenu === "cai-dat"
        ? "Cài đặt"
        : MENU.find((item) => item.id === activeMenu)?.label || "Tổng quan";

    return (
        <div className="employee-layout">
            <aside className="employee-sidebar">
                <div className="employee-brand">
                    <div className="employee-brand-mark">F</div>
                    <div>
                        <strong>FShop</strong>
                        <span>NHÂN VIÊN</span>
                    </div>
                </div>

                <div className="employee-menu-title">LÀM VIỆC</div>

                <nav className="employee-nav">
                    {MENU.map((item) => (
                        <button
                            type="button"
                            key={item.id}
                            className={activeMenu === item.id ? "active" : ""}
                            onClick={() => goTo(item.id)}
                        >
                            <span className="employee-nav-icon">{item.icon}</span>
                            <span>{item.label}</span>
                            {item.id === "phan-hoi" && chatUnread > 0 && (
                                <span className="employee-nav-badge">{chatUnread > 99 ? "99+" : chatUnread}</span>
                            )}
                        </button>
                    ))}
                </nav>

                <div className="employee-sidebar-footer">
                    <button
                        type="button"
                        onClick={onBackToShop}
                        disabled={!onBackToShop}
                    >
                        <span>←</span>
                        Cửa hàng
                    </button>
                    <button type="button" onClick={dangXuat}>
                        <span>↪</span>
                        Đăng xuất
                    </button>
                </div>
            </aside>

            <main className="employee-main">
                <header className="employee-topbar">
                    <div className="employee-breadcrumb">
                        FShop <span>/</span> Nhân viên <span>/</span>
                        <strong>{activeLabel}</strong>
                    </div>

                    <div className="employee-account">
                        <button className="employee-notification" type="button">♢</button>
                        <div className="employee-avatar">
                            {(currentEmployee?.hoTen || "NV").slice(0, 2).toUpperCase()}
                        </div>
                        <div className="employee-account-info">
                            <strong>{currentEmployee?.hoTen || "Nhân viên bán hàng"}</strong>
                            <span>{currentEmployee?.chucVu === "NHAN_VIEN_BAN_HANG" ? "NHÂN VIÊN BÁN HÀNG" : currentEmployee?.chucVu || "NHÂN VIÊN"}</span>
                        </div>
                    </div>
                </header>

                <div className="employee-main-body">
                    {error && (
                        <div className="employee-error">
                            {error}
                            <button type="button" onClick={() => loadOrders(true)}>Thử lại</button>
                        </div>
                    )}

                    <Suspense fallback={<div className="employee-loading">Đang mở trang...</div>}>
                        {activeMenu === "dashboard" && (
                            <DashboardContent
                                eyebrow="FSHOP NHÂN VIÊN"
                                onViewAll={() => goTo("hoa-don")}
                            />
                        )}

                        {activeMenu === "ban-hang" && (
                            <BanHangTaiQuayContent
                                taiKhoan={taiKhoan}
                                nhanVienId={currentEmployee?.id || null}
                            />
                        )}

                        {activeMenu === "don-online" && (
                            ordersLoaded || orders.length > 0 ? (
                                <OnlineOrders
                                    orders={orders}
                                    onUpdateOrder={updateOrderStatus}
                                    onOpenDetail={setSelectedOrder}
                                />
                            ) : (
                                <div className="employee-loading">
                                    {ordersLoading ? "Đang tải đơn online..." : "Đang tải đơn online..."}
                                </div>
                            )
                        )}

                        {activeMenu === "hoa-don" && (
                            ordersLoaded || orders.length > 0 ? (
                                <HoaDonPage
                                    orders={orders}
                                    onOpenDetail={setSelectedOrder}
                                    onRefresh={() => loadOrders(true)}
                                    refreshing={ordersLoading}
                                />
                            ) : (
                                <div className="employee-loading">Đang tải hóa đơn...</div>
                            )
                        )}

                        {activeMenu === "tra-hang" && (
                            <Returns
                                mode="counter"
                                taiKhoan={taiKhoan}
                                onBack={() => goTo("hoa-don")}
                            />
                        )}

                        {activeMenu === "khach-hang" && <CustomerContent />}

                        {activeMenu === "phan-hoi" && (
                            <EmployeeChat
                                nhanVienId={currentEmployee?.id}
                                onUnreadChange={setChatUnread}
                            />
                        )}

                        {activeMenu === "san-pham" && <AdminProducts />}
                        {activeMenu === "kho" && <AdminKho />}
                        {activeMenu === "danh-muc" && <AdminDanhMuc />}
                        {activeMenu === "danh-gia" && <AdminDanhGia vaiTro="NHAN_VIEN" />}
                        {activeMenu === "thuong-hieu" && <AdminThuongHieu />}
                        {activeMenu === "kich-co" && <AdminKichCo />}
                        {activeMenu === "mau-sac" && <AdminMauSac />}
                        {activeMenu === "voucher" && <AdminVoucher />}
                        {activeMenu === "khuyen-mai" && <AdminKhuyenMai />}
                        {activeMenu === "thanh-toan" && <ThanhToanContent taiKhoan={taiKhoan} />}
                        {activeMenu === "nhan-vien" && <EmployeeContent />}
                        {activeMenu === "cai-dat" && <AdminSettings />}
                    </Suspense>
                </div>
            </main>

            {selectedOrder && (
                <OrderDetailModal
                    order={selectedOrder}
                    actor={actor}
                    onClose={() => setSelectedOrder(null)}
                    onOrderChanged={onOrderChanged}
                    onUpdateStatus={updateOrderStatus}
                />
            )}
        </div>
    );
}
