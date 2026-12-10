import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import "./EmployeeDashboard.css";

// Dùng chung đúng Dashboard tổng quan của Admin để số liệu và giao diện luôn đồng bộ.
const AdminDashboardModule = () => import("./AdminDashboard");
const AdminOverview = lazy(() =>
    AdminDashboardModule().then((module) => ({ default: module.DashboardContent }))
);
const SharedInvoicePage = lazy(() =>
    AdminDashboardModule().then((module) => ({ default: module.HoaDonContent }))
);
const EmployeeCounterSale = lazy(() => import("./EmployeeCounterSale"));
const SharedCustomerPage = lazy(() =>
    AdminDashboardModule().then((module) => ({ default: module.CustomerContent }))
);
const EmployeeReviews = lazy(() => import("./AdminDanhGia"));
const EmployeeProducts = lazy(() => import("./AdminProducts"));

// Chỉ tải phần chat khi nhân viên mở trang phản hồi.
const EmployeeChat = lazy(() => import("./EmployeeChat"));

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

const MENU = [
    {id: "dashboard", icon: "▦", label: "Tổng quan"},
    {id: "ban-hang", icon: "🛒", label: "Bán hàng tại quầy"},
    {id: "hoa-don", icon: "▧", label: "Hóa đơn"},
    {id: "khach-hang", icon: "◎", label: "Khách hàng"},
    {id: "danh-gia", icon: "★", label: "Đánh giá"},
    {id: "phan-hoi", icon: "✉", label: "Phản hồi khách hàng"},
    {id: "san-pham", icon: "□", label: "Sản phẩm"},
];

const STATUS_LABEL = {
    CHO_XAC_NHAN: "Chờ xác nhận",
    DA_XAC_NHAN: "Đã xác nhận",
    DANG_CHUAN_BI: "Đang chuẩn bị",
    DANG_GIAO: "Đang giao",
    DA_GIAO: "Đã giao",
    DA_THANH_TOAN: "Đã thanh toán",
    DA_HUY: "Đã hủy",
};

const STATUS_CLASS = {
    CHO_XAC_NHAN: "pending",
    DA_XAC_NHAN: "confirmed",
    DANG_CHUAN_BI: "processing",
    DANG_GIAO: "shipping",
    DA_GIAO: "done",
    DA_THANH_TOAN: "paid",
    DA_HUY: "cancelled",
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
    let data = null;

    try {
        data = text ? JSON.parse(text) : null;
    } catch {
        data = null;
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

    const onlineOrders = orders.filter((item) => item.loaiHoaDon === "ONLINE");

    const filters = [
        ["Tất cả", null],
        ["Chờ xác nhận", "CHO_XAC_NHAN"],
        ["Đã xác nhận", "DA_XAC_NHAN"],
        ["Đang chuẩn bị", "DANG_CHUAN_BI"],
        ["Đang giao", "DANG_GIAO"],
        ["Đã giao", "DA_GIAO"],
        ["Đã hủy", "DA_HUY"],
    ];

    const filtered = onlineOrders.filter((item) => {
        const keyword = search.trim().toLowerCase();
        const customer = item.khachHang?.hoTen || item.diaChi?.tenNguoiNhan || "";
        const matchSearch =
            !keyword ||
            String(item.maHoaDon || "").toLowerCase().includes(keyword) ||
            customer.toLowerCase().includes(keyword);

        const selected = filters.find((row) => row[0] === filter)?.[1];
        return matchSearch && (!selected || item.trangThai === selected);
    });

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
                            onClick={() => setFilter(label)}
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

                <div className="employee-search-row">
                    <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="⌕ Tìm mã đơn, tên khách hàng..."
                    />
                    <button type="button" className="employee-refresh" onClick={() => window.location.reload()}>
                        ↻ Làm mới
                    </button>
                </div>

                <div className="employee-table-wrapper">
                    <table className="employee-table">
                        <thead>
                        <tr>
                            <th>ID KH</th>
                            <th>Mã đơn</th>
                            <th>Khách hàng</th>
                            <th>SĐT</th>
                            <th>Tổng tiền</th>
                            <th>Thanh toán</th>
                            <th>Trạng thái</th>
                            <th>Ngày đặt</th>
                            <th>Thao tác</th>
                        </tr>
                        </thead>
                        <tbody>
                        {filtered.length ? (
                            filtered.map((order) => (
                                <tr key={order.id}>
                                    <td>
                                        <strong>
                                            {order.khachHang?.id
                                                ? `#${order.khachHang.id}`
                                                : "-"}
                                        </strong>
                                    </td>
                                    <td><strong>{order.maHoaDon}</strong></td>
                                    <td>{order.khachHang?.hoTen || order.diaChi?.tenNguoiNhan || "Khách lẻ"}</td>
                                    <td>{order.khachHang?.soDienThoai || order.diaChi?.soDienThoai || "-"}</td>
                                    <td><strong>{formatMoney(order.tongThanhToan)}</strong></td>
                                    <td>{order.thanhToan?.trangThai === "DA_THANH_TOAN" ? "Đã thanh toán" : "Chờ thanh toán"}</td>
                                    <td><StatusBadge value={order.trangThai}/></td>
                                    <td>{formatDate(order.ngayLap)}</td>
                                    <td className="employee-actions">
                                        <button type="button" onClick={() => onOpenDetail(order)}>Xem</button>
                                        {order.trangThai === "CHO_XAC_NHAN" && (
                                            <button type="button" className="primary"
                                                    onClick={() => onUpdateOrder(order, "DA_XAC_NHAN")}>
                                                Xác nhận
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
                                    </td>
                                </tr>
                            ))
                        ) : (
                            <tr>
                                <td colSpan="9" className="employee-empty">Không có đơn online phù hợp.</td>
                            </tr>
                        )}
                        </tbody>
                    </table>
                </div>
            </section>
        </div>
    );
}

function HoaDonPage({orders, onOpenDetail}) {
    const [search, setSearch] = useState("");
    const [filterLoai, setFilterLoai] = useState("Tất cả");

    const hoaDonsTheoLoai = orders.filter((item) => {
        if (filterLoai === "Tại quầy") {
            return item.loaiHoaDon === "TAI_QUAY";
        }

        if (filterLoai === "Online") {
            return item.loaiHoaDon === "ONLINE";
        }

        return true;
    });

    const filtered = hoaDonsTheoLoai.filter((item) => {
        const keyword = search.trim().toLowerCase();

        const maHoaDon = String(
            item?.maHoaDon || ""
        ).toLowerCase();

        const idKhachHang = String(
            item?.khachHang?.id || ""
        ).toLowerCase();

        const hoTen = String(
            item?.khachHang?.hoTen ||
            item?.diaChi?.tenNguoiNhan ||
            ""
        ).toLowerCase();

        const soDienThoai = String(
            item?.khachHang?.soDienThoai ||
            item?.diaChi?.soDienThoai ||
            ""
        ).toLowerCase();

        return (
            !keyword ||
            maHoaDon.includes(keyword) ||
            idKhachHang.includes(keyword) ||
            hoTen.includes(keyword) ||
            soDienThoai.includes(keyword)
        );
    });

    const tongSo = orders.length;
    const soTaiQuay = orders.filter(
        (item) => item.loaiHoaDon === "TAI_QUAY"
    ).length;
    const soOnline = orders.filter(
        (item) => item.loaiHoaDon === "ONLINE"
    ).length;

    const getLoaiTabStyle = (label) => {
        const active = filterLoai === label;

        if (label === "Tất cả") {
            return {
                background: active ? "#c95f4f" : "#fff7f4",
                color: active ? "#fff" : "#c95f4f",
                border: "1px solid #e7b0a7",
            };
        }

        if (label === "Tại quầy") {
            return {
                background: active ? "#f2a04a" : "#fff8ed",
                color: active ? "#fff" : "#b56a00",
                border: "1px solid #f1c98f",
            };
        }

        return {
            background: active ? "#5da56f" : "#f1f9f3",
            color: active ? "#fff" : "#2f7f46",
            border: "1px solid #cde6d2",
        };
    };

    return (
        <div className="employee-content">
            <PageHeading
                title="Hóa đơn"
                description="Tra cứu hóa đơn online và tại quầy."
            />

            <section className="employee-card">
                <div className="employee-order-tabs">
                    {[
                        ["Tất cả", tongSo],
                        ["Tại quầy", soTaiQuay],
                        ["Online", soOnline],
                    ].map(([label, count]) => (
                        <button
                            key={label}
                            type="button"
                            className={`order-status-tab ${
                                filterLoai === label ? "active" : ""
                            }`}
                            onClick={() => setFilterLoai(label)}
                            style={{
                                ...getLoaiTabStyle(label),
                                fontWeight: filterLoai === label ? 700 : 600,
                                transition: "all 0.2s ease",
                            }}
                        >
                            {label}
                            <span
                                style={{
                                    color: filterLoai === label ? "inherit" : "#888",
                                }}
                            >
                                {count}
                            </span>
                        </button>
                    ))}
                </div>

                <div className="employee-search-row">
                    <input
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="⌕ Tìm ID khách hàng, mã hóa đơn, tên khách hàng, SĐT..."
                    />
                </div>

                <div className="employee-table-wrapper">
                    <table
                        className="employee-table"
                        style={{ minWidth: "1180px" }}
                    >
                        <thead>
                        <tr>
                            <th>ID KH</th>
                            <th>Mã hóa đơn</th>
                            <th>Khách hàng</th>
                            <th>SĐT</th>
                            <th>Loại</th>
                            <th>Tổng tiền</th>
                            <th>Trạng thái</th>
                            <th>Ngày lập</th>
                            <th>Thao tác</th>
                        </tr>
                        </thead>

                        <tbody>
                        {filtered.length > 0 ? (
                            filtered.map((item) => (
                                <tr key={item.id}>
                                    <td>
                                        <strong>
                                            {item?.khachHang?.id
                                                ? `#${item.khachHang.id}`
                                                : "-"}
                                        </strong>
                                    </td>

                                    <td>
                                        <strong>
                                            {item?.maHoaDon ||
                                                `HD${item?.id || ""}`}
                                        </strong>
                                    </td>

                                    <td>
                                        {item?.khachHang?.hoTen ||
                                            item?.diaChi?.tenNguoiNhan ||
                                            "Khách lẻ"}
                                    </td>

                                    <td>
                                        {item?.khachHang?.soDienThoai ||
                                            item?.diaChi?.soDienThoai ||
                                            "-"}
                                    </td>

                                    <td>
                                            <span className="employee-type">
                                                {item?.loaiHoaDon === "TAI_QUAY"
                                                    ? "Tại quầy"
                                                    : "Online"}
                                            </span>
                                    </td>

                                    <td>
                                        <strong>
                                            {formatMoney(
                                                item?.tongThanhToan || 0
                                            )}
                                        </strong>
                                    </td>

                                    <td>
                                        <StatusBadge
                                            value={item?.trangThai}
                                        />
                                    </td>

                                    <td>
                                        {formatDate(item?.ngayLap)}
                                    </td>

                                    <td>
                                        <button
                                            className="table-view"
                                            type="button"
                                            onClick={() =>
                                                onOpenDetail(item)
                                            }
                                        >
                                            Chi tiết
                                        </button>
                                    </td>
                                </tr>
                            ))
                        ) : (
                            <tr>
                                <td
                                    colSpan="9"
                                    className="employee-empty"
                                >
                                    Không có hóa đơn phù hợp.
                                </td>
                            </tr>
                        )}
                        </tbody>
                    </table>
                </div>
            </section>
        </div>
    );
}

function OrderDetailModal({order, onClose}) {
    const [detail, setDetail] = useState([]);
    const [payment, setPayment] = useState(null);
    const [loading, setLoading] = useState(true);

    useEffect(() => {
        if (!order?.id) return;

        let mounted = true;
        setLoading(true);

        Promise.all([
            readJson(`${API}/hoa-don/${order.id}/chi-tiet`).catch(() => []),
            readJson(`${API}/hoa-don/${order.id}/thanh-toan`).catch(() => null),
        ])
            .then(([details, paymentData]) => {
                if (!mounted) return;
                setDetail(Array.isArray(details) ? details : []);
                setPayment(paymentData);
            })
            .finally(() => {
                if (mounted) setLoading(false);
            });

        return () => {
            mounted = false;
        };
    }, [order]);

    if (!order) return null;

    return (
        <div className="employee-modal-backdrop" onClick={onClose}>
            <div className="employee-modal" onClick={(e) => e.stopPropagation()}>
                <div className="employee-modal-head">
                    <div>
                        <span className="employee-eyebrow">CHI TIẾT ĐƠN</span>
                        <h2>{order.maHoaDon}</h2>
                    </div>
                    <button type="button" onClick={onClose}>×</button>
                </div>

                <div className="order-detail-grid">
                    <div>
                        <span>Khách hàng</span><strong>{order.khachHang?.hoTen || order.diaChi?.tenNguoiNhan || "Khách lẻ"}</strong>
                    </div>
                    <div>
                        <span>Số điện thoại</span><strong>{order.khachHang?.soDienThoai || order.diaChi?.soDienThoai || "-"}</strong>
                    </div>
                    <div><span>Loại đơn</span><strong>{order.loaiHoaDon === "TAI_QUAY" ? "Tại quầy" : "Online"}</strong>
                    </div>
                    <div><span>Trạng thái</span><StatusBadge value={order.trangThai}/></div>
                </div>

                <h3>Sản phẩm</h3>
                {loading ? (
                    <div className="employee-empty">Đang tải chi tiết...</div>
                ) : (
                    <div className="employee-detail-list">
                        {detail.map((item) => (
                            <div key={item.id} className="employee-detail-item">
                                <div>
                                    <strong>
                                        {item.sanPhamChiTiet?.sanPham?.tenSanPham ||
                                            item.sanPham?.tenSanPham ||
                                            "Sản phẩm"}
                                    </strong>
                                    <small>
                                        SKU: {item.sanPhamChiTiet?.maSku || "-"} · SL: {item.soLuong}
                                    </small>
                                </div>
                                <strong>{formatMoney(item.thanhTien || Number(item.donGia || 0) * Number(item.soLuong || 0))}</strong>
                            </div>
                        ))}
                    </div>
                )}

                <div className="order-detail-total">
                    <span>Thanh toán</span>
                    <strong>{formatMoney(payment?.soTien || order.tongThanhToan)}</strong>
                </div>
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
    const [employees, setEmployees] = useState([]);
    const [orders, setOrders] = useState([]);
    const [customers, setCustomers] = useState([]);
    const [customersLoaded, setCustomersLoaded] = useState(false);
    const [customersLoading, setCustomersLoading] = useState(false);
    const [products, setProducts] = useState([]);
    const [variants, setVariants] = useState([]);
    const [productPreset, setProductPreset] = useState(null);
    const [loading, setLoading] = useState(false);
    const [dataRequested, setDataRequested] = useState(false);
    const [selectedOrder, setSelectedOrder] = useState(null);
    const [error, setError] = useState("");
    const [chatUnread, setChatUnread] = useState(0);

    const currentEmployee = useMemo(() => {
        const accountId = taiKhoan?.id;
        return (
            employees.find(
                (item) =>
                    Number(item?.taiKhoan?.id) === Number(accountId)
            ) || null
        );
    }, [employees, taiKhoan]);

    const loadData = async (silent = false) => {
        try {
            if (!silent) setLoading(true);
            setError("");

            // Chỉ tải đơn hàng và sản phẩm khi nhân viên mở chức năng cần dùng.
            // Dashboard tổng quan dùng trực tiếp component thống kê chung với Admin.
            const [orderData, productBundle] = await Promise.all([
                readJson(`${API}/hoa-don/admin/danh-sach`),
                readJson(`${API}/san-pham/kem-bien-the`).catch(async () => {
                    const [productRows, variantRows] = await Promise.all([
                        readJson(`${API}/san-pham`),
                        readJson(`${API}/san-pham-chi-tiet`).catch(() => []),
                    ]);
                    const byProduct = {};
                    (Array.isArray(productRows) ? productRows : []).forEach((p) => {
                        byProduct[String(p.id)] = [];
                    });
                    (Array.isArray(variantRows) ? variantRows : []).forEach((v) => {
                        const id = v?.sanPham?.id;
                        if (id != null && Object.prototype.hasOwnProperty.call(byProduct, String(id))) {
                            byProduct[String(id)].push(v);
                        }
                    });
                    return (Array.isArray(productRows) ? productRows : []).map((p) => ({
                        ...p,
                        chiTiets: byProduct[String(p.id)] || [],
                    }));
                }),
            ]);
            const productData = Array.isArray(productBundle) ? productBundle : [];
            const variantData = productData.flatMap((product) =>
                Array.isArray(product?.chiTiets) ? product.chiTiets : []
            );

            setOrders(
                (Array.isArray(orderData) ? orderData : []).sort(
                    (a, b) =>
                        new Date(b.ngayLap || b.ngayCapNhat || 0) -
                        new Date(a.ngayLap || a.ngayCapNhat || 0)
                )
            );
            setProducts(productData.map((p) => ({
                ...p,
                chiTiets: Array.isArray(p.chiTiets) ? p.chiTiets : [],
            })));
            setVariants(Array.isArray(variantData) ? variantData : []);
        } catch (err) {
            console.error(err);
            setError(err.message || "Không thể tải dữ liệu nhân viên.");
        } finally {
            setLoading(false);
        }
    };

    // Tải thông tin nhân viên riêng để thanh tài khoản hiển thị đúng tên,
    // không chặn Dashboard tổng quan trong lúc tải đơn hàng và sản phẩm.
    useEffect(() => {
        let cancelled = false;
        readJson(`${API}/nhan-vien`)
            .then((data) => {
                if (!cancelled) setEmployees(Array.isArray(data) ? data : []);
            })
            .catch((err) => console.warn("Không thể tải thông tin nhân viên:", err));
        return () => { cancelled = true; };
    }, []);

    // Chỉ tải dữ liệu đơn hàng/sản phẩm khi nhân viên mở chức năng cần dùng.
    useEffect(() => {
        const needsOperationalData = ["ban-hang", "san-pham"].includes(activeMenu);
        if (!needsOperationalData || dataRequested) return;
        setDataRequested(true);
        loadData();
    }, [activeMenu, dataRequested]);

    // Chỉ tải danh sách khách hàng khi mở đúng chức năng này.
    useEffect(() => {
        if (activeMenu !== "khach-hang" || customersLoaded) return;
        let cancelled = false;
        setCustomersLoading(true);
        readJson(`${API}/khach-hang`)
            .then((data) => {
                if (cancelled) return;
                setCustomers(Array.isArray(data) ? data : []);
                setCustomersLoaded(true);
            })
            .catch((err) => {
                if (!cancelled) setError(err.message || "Không thể tải danh sách khách hàng.");
            })
            .finally(() => {
                if (!cancelled) setCustomersLoading(false);
            });
        return () => { cancelled = true; };
    }, [activeMenu, customersLoaded]);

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

    const updateOrderStatus = async (order, status) => {
        try {
            const params = new URLSearchParams({
                trangThai: status,
                ghiChu: `Nhân viên cập nhật: ${STATUS_LABEL[status] || status}`,
            });

            const updated = await readJson(
                `${API}/hoa-don/${order.id}/trang-thai?${params.toString()}`,
                {method: "PUT"}
            );

            setOrders((old) =>
                old.map((item) => (item.id === order.id ? updated : item))
            );
        } catch (err) {
            alert(err.message || "Không thể cập nhật đơn hàng.");
        }
    };

    const goTo = (menu, preset = null) => {
        setProductPreset(preset);
        setActiveMenu(menu);
    };

    const activeLabel =
        MENU.find((item) => item.id === activeMenu)?.label || "Tổng quan";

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
                            <button type="button" onClick={() => loadData()}>Thử lại</button>
                        </div>
                    )}

                    {loading ? (
                        <div className="employee-loading">Đang tải dữ liệu...</div>
                    ) : (
                        <>
                            {activeMenu === "dashboard" && (
                                <Suspense fallback={<div className="employee-loading">Đang mở tổng quan...</div>}>
                                    <AdminOverview eyebrow="FSHOP NHÂN VIÊN" />
                                </Suspense>
                            )}

                            {activeMenu === "ban-hang" && (
                                <Suspense fallback={<div className="employee-loading">Đang mở bán hàng tại quầy...</div>}>
                                    <EmployeeCounterSale
                                        products={products}
                                        variants={variants}
                                        onRefresh={() => loadData(true)}
                                    />
                                </Suspense>
                            )}

                            {activeMenu === "hoa-don" && (
                                <Suspense fallback={<div className="employee-loading">Đang mở danh sách hóa đơn...</div>}>
                                    <SharedInvoicePage taiKhoan={taiKhoan} vaiTro="NHAN_VIEN" />
                                </Suspense>
                            )}

                            {activeMenu === "khach-hang" && (
                                customersLoading && !customersLoaded
                                    ? <div className="employee-loading">Đang tải khách hàng...</div>
                                    : <Suspense fallback={<div className="employee-loading">Đang mở danh sách khách hàng...</div>}>
                                        <SharedCustomerPage />
                                    </Suspense>
                            )}

                            {activeMenu === "danh-gia" && (
                                <Suspense fallback={<div className="employee-loading">Đang mở đánh giá...</div>}>
                                    <EmployeeReviews vaiTro="NHAN_VIEN" />
                                </Suspense>
                            )}

                            {activeMenu === "phan-hoi" && (
                                <Suspense fallback={<div className="employee-loading">Đang tải phản hồi...</div>}>
                                    <EmployeeChat
                                        nhanVienId={currentEmployee?.id}
                                        onUnreadChange={setChatUnread}
                                    />
                                </Suspense>
                            )}

                            {activeMenu === "san-pham" && (
                                <Suspense fallback={<div className="employee-loading">Đang mở danh sách sản phẩm...</div>}>
                                    <EmployeeProducts readOnly />
                                </Suspense>
                            )}
                        </>
                    )}
                </div>
            </main>

            {selectedOrder && (
                <OrderDetailModal
                    order={selectedOrder}
                    onClose={() => setSelectedOrder(null)}
                />
            )}
        </div>
    );
}
