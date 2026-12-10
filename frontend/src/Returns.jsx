import { useEffect, useMemo, useRef, useState } from "react";
import "./Returns.css";

const API = "http://localhost:8080/api";
const ORDER_CACHE_KEY = "fshop_returns_counter_orders_v1";

let cachedOrders = (() => {
    try {
        const raw = localStorage.getItem(ORDER_CACHE_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        return Array.isArray(parsed) ? parsed : null;
    } catch {
        return null;
    }
})();

let ordersRequestPromise = null;

const money = (v) =>
    `${Number(v || 0).toLocaleString("vi-VN")}đ`;

const readImageFile = (file) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({ tenFile: file.name, dataUrl: String(reader.result || "") });
    reader.onerror = () => reject(new Error(`Không đọc được ảnh ${file.name}.`));
    reader.readAsDataURL(file);
});

const statusText = {
    CHO_DUYET: "Chờ duyệt",
    DA_DUYET: "Đã duyệt",
    CHO_GUI_HANG: "Chờ gửi hàng",
    DANG_KIEM_TRA: "Đang kiểm tra",
    CHO_HOAN_TIEN: "Chờ hoàn tiền",
    HOAN_TAT: "Đã hoàn tất",
    TU_CHOI: "Đã từ chối",
    DA_NHAN_HANG: "Đã nhận hàng",
};

const statusClass = (s) =>
    ["HOAN_TAT", "DA_NHAN_HANG"].includes(s)
        ? "green"
        : s === "TU_CHOI"
            ? "red"
            : ["DA_DUYET", "DANG_KIEM_TRA"].includes(s)
                ? "blue"
                : "";

const RETURN_STEPS = [
    { status: "CHO_DUYET", label: "Đã gửi yêu cầu" },
    { status: "DA_DUYET", label: "Đã duyệt" },
    { status: "CHO_GUI_HANG", label: "Chờ gửi hàng" },
    { status: "DA_NHAN_HANG", label: "Đã nhận hàng" },
    { status: "DANG_KIEM_TRA", label: "Đang kiểm tra" },
    { status: "CHO_HOAN_TIEN", label: "Chờ hoàn tiền" },
    { status: "HOAN_TAT", label: "Hoàn tất" },
];

const RETURN_TRANSITIONS = {
    CHO_DUYET: ["DA_DUYET", "TU_CHOI"],
    DA_DUYET: ["CHO_GUI_HANG", "TU_CHOI"],
    CHO_GUI_HANG: ["DA_NHAN_HANG", "TU_CHOI"],
    DA_NHAN_HANG: ["DANG_KIEM_TRA"],
    DANG_KIEM_TRA: ["CHO_HOAN_TIEN", "TU_CHOI"],
    CHO_HOAN_TIEN: ["HOAN_TAT"],
};

const availableNextStatuses = (status) =>
    (RETURN_TRANSITIONS[String(status || "").toUpperCase()] || []);


function ReturnProgress({ request }) {
    const status = String(
        request?.trangThai || "CHO_DUYET"
    ).toUpperCase();

    const rejected = status === "TU_CHOI";

    const currentIndex = RETURN_STEPS.findIndex(
        (item) => item.status === status
    );

    const progress =
        currentIndex < 0
            ? 0
            : (currentIndex / (RETURN_STEPS.length - 1)) * 100;

    return (
        <section className="return-progress-card">
            <div className="return-progress-heading">
                <div>
                    <h3>Tiến trình xử lý hoàn hàng</h3>
                    <p>
                        Mã yêu cầu: <b>{request?.maYeuCau || "—"}</b>
                    </p>
                </div>

                <span className={`returns-pill ${statusClass(status)}`}>
                    {statusText[status] || status}
                </span>
            </div>

            {rejected ? (
                <div className="return-rejected">
                    <b>Yêu cầu đã bị từ chối.</b>
                    <p>
                        Vui lòng liên hệ cửa hàng để biết thêm lý do và hướng xử lý.
                    </p>
                </div>
            ) : (
                <div className="return-progress-scroll">
                    <div
                        className="return-progress-track"
                        style={{ "--progress": `${progress}%` }}
                    >
                        {RETURN_STEPS.map((item, index) => {
                            const done =
                                currentIndex >= 0 && index < currentIndex;

                            const active = index === currentIndex;

                            return (
                                <div
                                    key={item.status}
                                    className={`return-progress-step ${
                                        done ? "done" : ""
                                    } ${active ? "active" : ""}`}
                                >
                                    <div className="return-progress-dot">
                                        {done ? "✓" : index + 1}
                                    </div>

                                    <span>{item.label}</span>
                                </div>
                            );
                        })}
                    </div>
                </div>
            )}

            <p className="return-progress-note">
                Tồn kho chỉ được cộng lại sau khi hàng đã được nhận và kiểm tra đạt điều kiện hoàn.
            </p>
        </section>
    );
}


const RETURNS_PAGE_SIZE = 10;

function ReturnsPager({ page, totalItems, pageSize = RETURNS_PAGE_SIZE, onChange }) {
    const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
    if (totalItems <= pageSize) return null;
    const go = (next) => onChange(Math.min(totalPages, Math.max(1, next)));
    return (
        <div style={{
            display: "flex", alignItems: "center", justifyContent: "space-between",
            gap: 12, flexWrap: "wrap", padding: "14px 2px 2px",
            color: "#667085", fontSize: 13
        }}>
            <span>
                Hiển thị {(page - 1) * pageSize + 1}–{Math.min(page * pageSize, totalItems)} / {totalItems}
            </span>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <button type="button" className="returns-btn"
                        disabled={page <= 1} onClick={() => go(page - 1)}
                        style={{ padding: "7px 11px", opacity: page <= 1 ? .45 : 1 }}>
                    Trước
                </button>
                <span style={{ minWidth: 76, textAlign: "center", fontWeight: 600, color: "#344054" }}>
                    Trang {page}/{totalPages}
                </span>
                <button type="button" className="returns-btn"
                        disabled={page >= totalPages} onClick={() => go(page + 1)}
                        style={{ padding: "7px 11px", opacity: page >= totalPages ? .45 : 1 }}>
                    Sau
                </button>
            </div>
        </div>
    );
}

export default function Returns({
                                    mode = "customer",
                                    taiKhoan,
                                    hoaDon = null,
                                    onBack,
                                }) {
    const [orders, setOrders] = useState(() => {
        if (mode !== "counter" || !Array.isArray(cachedOrders)) {
            return [];
        }

        return cachedOrders;
    });

    const [requests, setRequests] = useState(() => {
        try { return JSON.parse(sessionStorage.getItem("fshop:returns:requests") || "[]"); }
        catch { return []; }
    });
    const [query, setQuery] = useState("");
    const [filter, setFilter] = useState("ALL");
    const [ordersPage, setOrdersPage] = useState(1);
    const [requestsPage, setRequestsPage] = useState(1);
    const [step, setStep] = useState(1);
    const [selectedOrder, setSelectedOrder] = useState(null);
    const [selectedLines, setSelectedLines] = useState([]);
    const [reason, setReason] = useState("SAN_PHAM_LOI");
    const [description, setDescription] = useState("");
    const [refundMethod, setRefundMethod] = useState("CHUYEN_KHOAN");
    const [bank, setBank] = useState("");
    const [images, setImages] = useState([]);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const [notice, setNotice] = useState("");
    const [detailRequest, setDetailRequest] = useState(null);
    const [loadingOrders, setLoadingOrders] = useState(false);
    const [loadingDetail, setLoadingDetail] = useState(false);

    const selectedOrderFormRef = useRef(null);

    // Tải danh sách yêu cầu hoàn hàng
    const loadRequests = async () => {
        try {
            const khId = taiKhoan?.khachHangId || taiKhoan?.khachHang?.id;
            if (mode === "customer" && !khId) {
                setRequests([]);
                return;
            }
            const requestUrl = mode === "customer"
                ? `${API}/doi-tra/khach-hang/${encodeURIComponent(khId)}`
                : `${API}/doi-tra`;
            const r = await fetch(requestUrl);

            if (!r.ok) {
                throw new Error(
                    "API hoàn hàng chưa được cài đặt ở backend."
                );
            }

            const data = await r.json();

            setRequests(Array.isArray(data) ? data : []);
            setError("");
        } catch (e) {
            setError(
                e.message || "Không tải được yêu cầu hoàn hàng."
            );
        }
    };

// Tải danh sách hóa đơn
    const loadOrders = async (forceRefresh = false) => {
        const khId =
            taiKhoan?.khachHangId || taiKhoan?.khachHang?.id;
        const customerOrderCacheKey = `fshop:returns:orders:${khId || "guest"}`;

        if (mode === "customer" && khId && !forceRefresh) {
            try {
                const cached = JSON.parse(sessionStorage.getItem(customerOrderCacheKey) || "null");
                if (Array.isArray(cached)) setOrders(cached);
            } catch { /* optional */ }
        }

        if (mode === "customer" && !khId) {
            setOrders([]);
            return;
        }

        // Có cache thì hiển thị ngay
        if (
            mode === "counter" &&
            Array.isArray(cachedOrders) &&
            !forceRefresh
        ) {
            const q = query.trim().toLowerCase();

            const matched = q
                ? cachedOrders.filter((o) => {
                    const hay = `
                        ${o.maHoaDon || ""}
                        ${o.soDienThoaiKhach || o.soDienThoai || ""}
                        ${o.khachHang?.soDienThoai || ""}
                        ${o.khachHang?.hoTen || o.tenKhach || ""}
                    `.toLowerCase();

                    return hay.includes(q);
                })
                : cachedOrders;

            setOrders(matched);

            setError(
                matched.length || !q
                    ? ""
                    : "Không tìm thấy hóa đơn phù hợp. Hãy kiểm tra mã hóa đơn hoặc số điện thoại."
            );

            return;
        }

        setLoadingOrders(true);

        try {
            let url = `${API}/hoa-don`;

            if (mode === "customer" && khId) {
                url = `${API}/hoa-don/khach-hang/${khId}`;
            }

            if (
                mode === "counter" &&
                ordersRequestPromise &&
                !forceRefresh
            ) {
                await ordersRequestPromise;
            } else {
                const request = (async () => {
                    const r = await fetch(url);

                    if (!r.ok) {
                        throw new Error(
                            "Không tải được danh sách hóa đơn."
                        );
                    }

                    const data = await r.json();

                    return (
                        Array.isArray(data) ? data : []
                    ).filter(
                        (o) =>
                            !["DA_HUY", "HUY"].includes(
                                String(o.trangThai || "").toUpperCase()
                            )
                    );
                })();

                if (mode === "counter") {
                    ordersRequestPromise = request;
                }

                try {
                    const validOrders = await request;
                    if (mode === "customer" && khId) {
                        try { sessionStorage.setItem(customerOrderCacheKey, JSON.stringify(validOrders)); } catch { /* optional */ }
                    }

                    if (mode === "counter") {
                        cachedOrders = validOrders;

                        try {
                            localStorage.setItem(
                                ORDER_CACHE_KEY,
                                JSON.stringify(validOrders)
                            );
                        } catch {
                            // Cache is optional.
                        }
                    }

                    const q =
                        mode === "counter"
                            ? query.trim().toLowerCase()
                            : "";

                    const matched = q
                        ? validOrders.filter((o) => {
                            const hay = `
                                ${o.maHoaDon || ""}
                                ${o.soDienThoaiKhach || o.soDienThoai || ""}
                                ${o.khachHang?.soDienThoai || ""}
                                ${o.khachHang?.hoTen || o.tenKhach || ""}
                            `.toLowerCase();

                            return hay.includes(q);
                        })
                        : validOrders;

                    setOrders(matched);

                    setError(
                        matched.length || !q
                            ? ""
                            : "Không tìm thấy hóa đơn phù hợp. Hãy kiểm tra mã hóa đơn hoặc số điện thoại."
                    );
                } finally {
                    if (mode === "counter") {
                        ordersRequestPromise = null;
                    }
                }
            }

            // Đọc dữ liệu đã cache sau khi request hoàn tất
            if (
                mode === "counter" &&
                Array.isArray(cachedOrders)
            ) {
                const q = query.trim().toLowerCase();

                const matched = q
                    ? cachedOrders.filter((o) =>
                        `
                            ${o.maHoaDon || ""}
                            ${o.soDienThoaiKhach || o.soDienThoai || ""}
                            ${o.khachHang?.soDienThoai || ""}
                            ${o.khachHang?.hoTen || o.tenKhach || ""}
                        `
                            .toLowerCase()
                            .includes(q)
                    )
                    : cachedOrders;

                setOrders(matched);

                setError(
                    matched.length || !q
                        ? ""
                        : "Không tìm thấy hóa đơn phù hợp. Hãy kiểm tra mã hóa đơn hoặc số điện thoại."
                );
            }
        } catch (e) {
            setOrders([]);
            setError(
                e.message || "Không tải được danh sách hóa đơn."
            );
        } finally {
            setLoadingOrders(false);
        }
    };

// Bắt đầu lập yêu cầu hoàn hàng
// Đặt hàm trước useEffect để tránh lỗi truy cập trước khi khai báo
    const startRequest = async (order) => {
        setSelectedOrder(order);
        setSelectedLines([]);
        setStep(1);
        setNotice("");
        setError("");

        try {
            const r = await fetch(
                `${API}/hoa-don/${order.id}/chi-tiet`
            );

            if (!r.ok) {
                throw new Error(
                    "Không lấy được sản phẩm trong hóa đơn."
                );
            }

            const data = await r.json();

            setSelectedOrder({
                ...order,
                chiTiet: Array.isArray(data) ? data : [],
            });
        } catch (e) {
            setError(e.message);

            setSelectedOrder({
                ...order,
                chiTiet: [],
            });
        }
    };

// Khởi tạo dữ liệu
    useEffect(() => {
        const timer = setTimeout(() => {
            loadRequests();

            if (mode === "counter") {
                if (Array.isArray(cachedOrders)) {
                    setOrders(cachedOrders);
                    setLoadingOrders(false);
                    loadOrders(true);
                } else {
                    loadOrders();
                }
            } else if (mode !== "customer") {
                loadOrders();
            }
        }, 0);

        return () => clearTimeout(timer);
    }, [mode, taiKhoan?.khachHangId, taiKhoan?.khachHang?.id]);

// Cuộn tới form sau khi chọn hóa đơn tại quầy
    useEffect(() => {
        if (selectedOrder && mode === "counter") {
            const frame = requestAnimationFrame(() => {
                selectedOrderFormRef.current?.scrollIntoView({
                    behavior: "smooth",
                    block: "start",
                });
            });

            return () => cancelAnimationFrame(frame);
        }
    }, [selectedOrder?.id, mode]);

// Tự động chọn hóa đơn khi khách hàng yêu cầu hoàn hàng
    useEffect(() => {
        if (mode !== "customer") return;

        const timer = setTimeout(() => {
            if (hoaDon?.id) {
                startRequest(hoaDon);
            } else {
                setSelectedOrder(null);
                setSelectedLines([]);
                setStep(1);
            }
        }, 0);

        return () => clearTimeout(timer);
    }, [mode, hoaDon?.id]);

// Lọc danh sách yêu cầu hoàn hàng
    const filteredRequests = useMemo(
        () =>
            requests.filter((r) => {
                const q = query.trim().toLowerCase();

                const hay = `
                    ${r.maYeuCau || ""}
                    ${r.maHoaDon || r.hoaDon?.maHoaDon || ""}
                    ${r.tenKhach || r.khachHang?.hoTen || ""}
                `.toLowerCase();

                return (
                    (!q || hay.includes(q)) &&
                    (filter === "ALL" || r.trangThai === filter)
                );
            }),
        [requests, query, filter]
    );

    const paginatedOrders = useMemo(() => {
        const start = (ordersPage - 1) * RETURNS_PAGE_SIZE;
        return orders.slice(start, start + RETURNS_PAGE_SIZE);
    }, [orders, ordersPage]);

    const paginatedRequests = useMemo(() => {
        const start = (requestsPage - 1) * RETURNS_PAGE_SIZE;
        return filteredRequests.slice(start, start + RETURNS_PAGE_SIZE);
    }, [filteredRequests, requestsPage]);

    useEffect(() => {
        const maxPage = Math.max(1, Math.ceil(orders.length / RETURNS_PAGE_SIZE));
        if (ordersPage > maxPage) setOrdersPage(maxPage);
    }, [orders.length, ordersPage]);

    useEffect(() => {
        const maxPage = Math.max(1, Math.ceil(filteredRequests.length / RETURNS_PAGE_SIZE));
        if (requestsPage > maxPage) setRequestsPage(maxPage);
    }, [filteredRequests.length, requestsPage]);

    const orderLines = selectedOrder?.chiTiet || [];

// Các yêu cầu hoàn hàng thuộc hóa đơn đang chọn
    const currentOrderRequests = useMemo(() => {
        const orderId = selectedOrder?.id ?? hoaDon?.id;

        if (orderId == null) return [];

        return requests.filter(
            (item) =>
                Number(item.hoaDonId ?? item.hoaDon?.id) ===
                Number(orderId)
        );
    }, [requests, selectedOrder?.id, hoaDon?.id]);

    const getLineName = (line) =>
        line.sanPhamChiTiet?.sanPham?.tenSanPham ||
        line.sanPham?.tenSanPham ||
        line.tenSanPham ||
        "Sản phẩm giày";

    const getLineVariant = (line) =>
        `Size ${
            line.sanPhamChiTiet?.kichCo?.tenKichCo ||
            line.kichCo ||
            "—"
        } | ${
            line.sanPhamChiTiet?.mauSac?.tenMau ||
            line.mauSac ||
            "—"
        }`;

// Gửi yêu cầu hoàn hàng
    const submitRequest = async () => {
        if (!selectedOrder || selectedLines.length === 0) {
            setError(
                "Vui lòng chọn ít nhất một sản phẩm cần trả."
            );
            return;
        }

        const activeRequests = requests.filter(
            (request) =>
                Number(
                    request.hoaDonId ?? request.hoaDon?.id
                ) === Number(selectedOrder.id) &&
                String(request.trangThai || "").toUpperCase() !== "TU_CHOI"
        );

        const alreadyRequestedQty = new Map();
        activeRequests.forEach((request) => {
            (request.sanPhamTra || []).forEach((line) => {
                const lineId = Number(line.chiTietHoaDonId);
                alreadyRequestedQty.set(
                    lineId,
                    (alreadyRequestedQty.get(lineId) || 0) + Number(line.soLuong || 0)
                );
            });
        });

        const exceedsRemaining = selectedLines.some((selected) => {
            const invoiceLine = orderLines.find((line) =>
                Number(line.id || line.sanPhamChiTiet?.id) === Number(selected.chiTietHoaDonId)
            );
            const remaining = Math.max(
                0,
                Number(invoiceLine?.soLuong || 0) -
                (alreadyRequestedQty.get(Number(selected.chiTietHoaDonId)) || 0)
            );
            return Number(selected.soLuong || 0) > remaining;
        });

        if (exceedsRemaining) {
            setError("Số lượng bạn chọn vượt quá số lượng còn được phép hoàn của hóa đơn.");
            return;
        }

        setBusy(true);
        setError("");

        try {
            const payload = {
                hoaDonId: selectedOrder.id,
                khachHangId: mode === "customer"
                    ? (taiKhoan?.khachHangId || taiKhoan?.khachHang?.id)
                    : (selectedOrder?.khachHang?.id || selectedOrder?.khachHangId || null),
                loaiYeuCau:
                    mode === "counter" ? "TAI_QUAY" : "ONLINE",
                lyDo: reason,
                moTa: description,
                phuongThucHoanTien: refundMethod,
                thongTinHoanTien: bank,
                sanPhamTra: selectedLines,
                anhMinhChung: images,
            };

            const r = await fetch(`${API}/doi-tra`, {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify(payload),
            });

            const body = await r.json().catch(() => ({}));

            if (!r.ok) {
                throw new Error(
                    body.message ||
                    body.error ||
                    "Không gửi được yêu cầu."
                );
            }

            setNotice(
                `Đã tạo yêu cầu ${body.maYeuCau || "hoàn hàng"}.`
            );

            setSelectedOrder(null);
            setStep(1);

            await loadRequests();
        } catch (e) {
            setError(
                `${e.message} Nếu lỗi vẫn tiếp diễn, hãy kiểm tra kết nối máy chủ và thử lại.`
            );
        } finally {
            setBusy(false);
        }
    };

// Cập nhật trạng thái yêu cầu
    const changeStatus = async (item, status) => {
        if (status === "CHO_HOAN_TIEN" && !window.confirm(
            "Xác nhận sản phẩm đã được nhận lại và kiểm tra đạt điều kiện nhập kho? Hệ thống sẽ cộng số lượng vào kho đúng một lần."
        )) return;
        if (status === "HOAN_TAT" && !window.confirm(
            "Bạn đã thực hiện hoàn tiền cho khách theo phương thức đã đăng ký chưa? Chỉ xác nhận hoàn tất sau khi tiền đã được hoàn thực tế."
        )) return;
        try {
            const r = await fetch(
                `${API}/doi-tra/${item.id}/trang-thai`,
                {
                    method: "PATCH",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        trangThai: status,
                    }),
                }
            );

            const body = await r.json().catch(() => ({}));

            if (!r.ok) {
                throw new Error(
                    body.message || "Không cập nhật được trạng thái."
                );
            }

            await loadRequests();
            setNotice("Đã cập nhật trạng thái yêu cầu.");
            return body;
        } catch (e) {
            setError(
                `${e.message} Kiểm tra trạng thái và kết quả xử lý trước khi thao tác lại.`
            );
            return null;
        }
    };

    const title =
        mode === "admin"
            ? "Quản lý yêu cầu hoàn hàng"
            : mode === "counter"
                ? "Lập phiếu trả hàng tại quầy"
                : "Hoàn hàng của tôi";

    return (
        <main className="returns-page">
            <div className="returns-title">
                <div>
                    <h1>{title}</h1>
                    <p>
                        {mode === "customer"
                            ? "Gửi yêu cầu hoàn hàng và theo dõi quá trình hoàn tiền."
                            : "Tra cứu hóa đơn, quản lý yêu cầu và cập nhật trạng thái xử lý."}
                    </p>
                </div>

                <div
                    style={{
                        display: "flex",
                        gap: 8,
                        flexWrap: "wrap",
                    }}
                >
                    {onBack && (
                        <button
                            className="returns-btn"
                            onClick={onBack}
                        >
                            ← Quay lại
                        </button>
                    )}

                    <button
                        className="returns-btn"
                        onClick={() => {
                            loadRequests();

                            if (mode !== "customer") {
                                loadOrders(true);
                            }
                        }}
                    >
                        ↻ Làm mới
                    </button>
                </div>
            </div>

            {notice && (
                <div className="returns-notice">
                    {notice}
                </div>
            )}

            {error && (
                <div
                    className="returns-notice"
                    style={{
                        background: "#fef3f2",
                        color: "#b42318",
                    }}
                >
                    {error}
                </div>
            )}

            {mode === "customer" &&
                selectedOrder &&
                currentOrderRequests.length > 0 && (
                    <section className="returns-card">
                        <h2 style={{ marginTop: 0 }}>
                            Yêu cầu hoàn hàng của hóa đơn này
                        </h2>

                        {currentOrderRequests.map((request) => (
                            <ReturnProgress
                                key={request.id || request.maYeuCau}
                                request={request}
                            />
                        ))}

                        <p className="returns-notice">
                            Bạn đã gửi yêu cầu hoàn hàng cho hóa đơn này.
                            Hãy theo dõi tiến trình ở trên; không gửi lại
                            cùng sản phẩm nếu yêu cầu đang được xử lý.
                        </p>
                    </section>
                )}

            {mode === "customer" && !selectedOrder && (
                <section className="returns-card">
                    <h2 style={{ marginTop: 0 }}>Lịch sử yêu cầu hoàn hàng</h2>
                    {requests.length > 0 ? (
                        <div style={{ display: "grid", gap: 14 }}>
                            {requests.map((request) => (
                                <article
                                    key={request.id || request.maYeuCau}
                                    style={{ border: "1px solid #eaecf0", borderRadius: 12, padding: 16 }}
                                >
                                    <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                                        <div>
                                            <b>{request.maYeuCau || "Yêu cầu hoàn hàng"}</b>
                                            <div style={{ color: "#667085", fontSize: 13, marginTop: 4 }}>
                                                Hóa đơn: {request.maHoaDon || request.hoaDonId || "—"}
                                                {" · "}
                                                {request.ngayTao ? new Date(request.ngayTao).toLocaleDateString("vi-VN") : "—"}
                                            </div>
                                        </div>
                                        <span className={`returns-pill ${statusClass(request.trangThai)}`}>
                                            {statusText[request.trangThai] || request.trangThai}
                                        </span>
                                    </div>
                                    <div style={{ marginTop: 8, fontWeight: 700 }}>
                                        Tiền hoàn dự kiến: {money(request.soTienHoanDuKien)}
                                    </div>
                                    <ReturnProgress request={request} />
                                </article>
                            ))}
                        </div>
                    ) : (
                        <div className="returns-empty-state">
                            <p>Bạn chưa có yêu cầu hoàn hàng nào.</p>
                            <p>Để gửi yêu cầu, hãy mở chi tiết đơn hàng đã giao và chọn “Yêu cầu trả hàng”.</p>
                        </div>
                    )}
                    {onBack && (
                        <div style={{ marginTop: 16 }}>
                            <button className="returns-btn blue" onClick={onBack}>
                                ← Quay lại đơn hàng
                            </button>
                        </div>
                    )}
                </section>
            )}

            {(mode === "counter" || mode === "admin") && (
                <>
                    <div className="returns-grid">
                        <div className="returns-stat">
                            <span>Chờ duyệt</span>
                            <strong>
                                {
                                    requests.filter(
                                        (r) => r.trangThai === "CHO_DUYET"
                                    ).length
                                }
                            </strong>
                        </div>

                        <div className="returns-stat">
                            <span>Đang xử lý</span>
                            <strong>
                                {
                                    requests.filter((r) =>
                                        [
                                            "DA_DUYET",
                                            "CHO_GUI_HANG",
                                            "DA_NHAN_HANG",
                                            "DANG_KIEM_TRA",
                                        ].includes(r.trangThai)
                                    ).length
                                }
                            </strong>
                        </div>

                        <div className="returns-stat">
                            <span>Chờ hoàn tiền</span>
                            <strong>
                                {
                                    requests.filter(
                                        (r) =>
                                            r.trangThai === "CHO_HOAN_TIEN"
                                    ).length
                                }
                            </strong>
                        </div>

                        <div className="returns-stat">
                            <span>Đã hoàn tất</span>
                            <strong>
                                {
                                    requests.filter(
                                        (r) => r.trangThai === "HOAN_TAT"
                                    ).length
                                }
                            </strong>
                        </div>
                    </div>

                    {mode === "counter" && (
                        <section className="returns-card">
                            <h2 style={{ marginTop: 0 }}>
                                Tìm hóa đơn để lập phiếu trả
                            </h2>

                            <div
                                style={{
                                    display: "flex",
                                    gap: 10,
                                }}
                            >
                                <input
                                    value={query}
                                    onChange={(e) => {
                                        setQuery(e.target.value);
                                        setOrdersPage(1);
                                        setRequestsPage(1);
                                    }}
                                    placeholder="Nhập mã hóa đơn hoặc số điện thoại khách hàng..."
                                    style={{
                                        flex: 1,
                                        minWidth: 0,
                                        padding: 12,
                                        border: "1px solid #d0d5dd",
                                        borderRadius: 9,
                                    }}
                                />

                                <button
                                    className="returns-btn blue"
                                    onClick={() => loadOrders(false)}
                                >
                                    Tìm kiếm
                                </button>
                            </div>

                            <div className="returns-table-wrap">
                                <table className="returns-table">
                                    <thead>
                                    <tr>
                                        <th>Mã hóa đơn</th>
                                        <th>Ngày mua</th>
                                        <th>Khách hàng</th>
                                        <th>Tổng tiền</th>
                                        <th></th>
                                    </tr>
                                    </thead>

                                    <tbody>
                                    {paginatedOrders.map((o) => (
                                        <tr key={o.id}>
                                            <td>{o.maHoaDon}</td>
                                            <td>
                                                {o.ngayLap
                                                    ? new Date(
                                                        o.ngayLap
                                                    ).toLocaleDateString(
                                                        "vi-VN"
                                                    )
                                                    : "—"}
                                            </td>
                                            <td>
                                                {o.khachHang?.hoTen ||
                                                    o.tenKhach ||
                                                    "Khách tại quầy"}
                                            </td>
                                            <td>
                                                {money(o.tongThanhToan)}
                                            </td>
                                            <td>
                                                <button
                                                    type="button"
                                                    className="returns-btn blue"
                                                    onClick={() => {
                                                        setError("");
                                                        setNotice("");
                                                        startRequest(o);
                                                    }}
                                                >
                                                    Chọn hóa đơn
                                                </button>
                                            </td>
                                        </tr>
                                    ))}

                                    {loadingOrders &&
                                        orders.length === 0 && (
                                            <tr>
                                                <td
                                                    colSpan="5"
                                                    style={{
                                                        textAlign: "center",
                                                        padding: 22,
                                                        color: "#667085",
                                                    }}
                                                >
                                                    Đang tải hóa đơn lần đầu...
                                                </td>
                                            </tr>
                                        )}

                                    {!loadingOrders &&
                                        orders.length === 0 && (
                                            <tr>
                                                <td
                                                    colSpan="5"
                                                    style={{
                                                        textAlign: "center",
                                                        padding: 22,
                                                        color: "#667085",
                                                    }}
                                                >
                                                    {query.trim()
                                                        ? "Chưa tìm thấy hóa đơn phù hợp. Hãy kiểm tra từ khóa rồi bấm Tìm kiếm."
                                                        : "Không có hóa đơn để hiển thị."}
                                                </td>
                                            </tr>
                                        )}
                                    </tbody>
                                </table>
                            </div>
                            <ReturnsPager
                                page={ordersPage}
                                totalItems={orders.length}
                                onChange={setOrdersPage}
                            />
                        </section>
                    )}

                    <section className="returns-card">
                        <div
                            style={{
                                display: "flex",
                                gap: 12,
                                justifyContent: "space-between",
                                flexWrap: "wrap",
                                alignItems: "center",
                            }}
                        >
                            <h2
                                style={{
                                    margin: 0,
                                    fontSize: 19,
                                }}
                            >
                                Danh sách yêu cầu hoàn hàng
                            </h2>

                            <div
                                style={{
                                    display: "flex",
                                    gap: 8,
                                }}
                            >
                                <input
                                    value={query}
                                    onChange={(e) => {
                                        setQuery(e.target.value);
                                        setOrdersPage(1);
                                        setRequestsPage(1);
                                    }}
                                    placeholder="Tìm mã yêu cầu / hóa đơn..."
                                    style={{
                                        padding: 10,
                                        border: "1px solid #d0d5dd",
                                        borderRadius: 8,
                                    }}
                                />

                                <select
                                    value={filter}
                                    onChange={(e) => {
                                        setFilter(e.target.value);
                                        setRequestsPage(1);
                                    }}
                                    style={{
                                        padding: 10,
                                        border: "1px solid #d0d5dd",
                                        borderRadius: 8,
                                    }}
                                >
                                    <option value="ALL">
                                        Tất cả trạng thái
                                    </option>

                                    {Object.entries(statusText).map(
                                        ([k, v]) => (
                                            <option key={k} value={k}>
                                                {v}
                                            </option>
                                        )
                                    )}
                                </select>
                            </div>
                        </div>

                        <div className="returns-table-wrap">
                            <table className="returns-table">
                                <thead>
                                <tr>
                                    <th>Mã yêu cầu</th>
                                    <th>Mã hóa đơn</th>
                                    <th>Khách hàng</th>
                                    <th>Nguồn</th>
                                    <th>Ngày tạo</th>
                                    <th>Tiền hoàn dự kiến</th>
                                    <th>Trạng thái</th>
                                    <th>Thao tác</th>
                                </tr>
                                </thead>

                                <tbody>
                                {paginatedRequests.map((r) => (
                                    <tr key={r.id}>
                                        <td>
                                            <b>{r.maYeuCau}</b>
                                        </td>

                                        <td>
                                            {r.maHoaDon ||
                                                r.hoaDon?.maHoaDon ||
                                                r.hoaDonId}
                                        </td>

                                        <td>
                                            {r.tenKhach ||
                                                r.khachHang?.hoTen ||
                                                "—"}
                                        </td>

                                        <td>
                                            {r.loaiYeuCau === "TAI_QUAY"
                                                ? "Tại quầy"
                                                : "Online"}
                                        </td>

                                        <td>
                                            {r.ngayTao
                                                ? new Date(
                                                    r.ngayTao
                                                ).toLocaleDateString(
                                                    "vi-VN"
                                                )
                                                : "—"}
                                        </td>

                                        <td><b>{money(r.soTienHoanDuKien)}</b></td>
                                        <td>
                                                <span
                                                    className={`returns-pill ${statusClass(
                                                        r.trangThai
                                                    )}`}
                                                >
                                                    {statusText[r.trangThai] ||
                                                        r.trangThai}
                                                </span>
                                        </td>

                                        <td>
                                            <div className="returns-admin-actions">
                                                <button
                                                    type="button"
                                                    className="returns-btn"
                                                    onClick={async () => {
                                                        setDetailRequest(r);
                                                        setLoadingDetail(true);
                                                        try {
                                                            const response = await fetch(`${API}/doi-tra/${r.id}`);
                                                            if (!response.ok) throw new Error("Không tải được chi tiết yêu cầu.");
                                                            const detail = await response.json();
                                                            setDetailRequest(detail);
                                                        } catch (e) {
                                                            setError(e.message || "Không tải được chi tiết yêu cầu.");
                                                        } finally {
                                                            setLoadingDetail(false);
                                                        }
                                                    }}
                                                >
                                                    Xem chi tiết
                                                </button>

                                                <select
                                                    aria-label="Cập nhật trạng thái"
                                                    defaultValue=""
                                                    onChange={(e) => {
                                                        if (e.target.value) {
                                                            changeStatus(
                                                                r,
                                                                e.target.value
                                                            );
                                                        }
                                                    }}
                                                >
                                                    <option
                                                        value=""
                                                        disabled
                                                    >
                                                        Cập nhật
                                                    </option>

                                                    {availableNextStatuses(r.trangThai).map((k) => (
                                                        <option
                                                            key={k}
                                                            value={k}
                                                        >
                                                            {statusText[k]}
                                                        </option>
                                                    ))}
                                                </select>
                                            </div>
                                        </td>
                                    </tr>
                                ))}
                                </tbody>
                            </table>

                            <ReturnsPager
                                page={requestsPage}
                                totalItems={filteredRequests.length}
                                onChange={setRequestsPage}
                            />

                            {filteredRequests.length === 0 && (
                                <div className="returns-empty">
                                    Chưa có yêu cầu nào. Các yêu cầu sẽ
                                    xuất hiện sau khi API hoàn hàng được tích hợp.
                                </div>
                            )}
                        </div>
                    </section>
                </>
            )}

            {/* Chi tiết yêu cầu hoàn hàng dành cho Admin */}
            {mode === "admin" &&
                detailRequest &&
                (() => {
                    const d = detailRequest;

                    const proofImages = (() => {
                        try {
                            const parsed =
                                typeof d.anhMinhChung === "string"
                                    ? JSON.parse(d.anhMinhChung)
                                    : d.anhMinhChung;

                            return Array.isArray(parsed) ? parsed : [];
                        } catch {
                            return [];
                        }
                    })();

                    const returnedProducts = Array.isArray(d.sanPhamTra)
                        ? d.sanPhamTra
                        : [];

                    return (
                        <div
                            role="presentation"
                            onMouseDown={(e) => {
                                if (e.target === e.currentTarget) {
                                    setDetailRequest(null);
                                }
                            }}
                            style={{
                                position: "fixed",
                                inset: 0,
                                zIndex: 9999,
                                background: "rgba(16,24,40,.58)",
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "center",
                                padding: 18,
                            }}
                        >
                            <section
                                role="dialog"
                                aria-modal="true"
                                aria-labelledby="return-detail-title"
                                className="returns-card"
                                style={{
                                    width: "min(850px, 100%)",
                                    maxHeight: "90vh",
                                    overflowY: "auto",
                                    margin: 0,
                                    boxShadow:
                                        "0 24px 70px rgba(0,0,0,.25)",
                                }}
                            >
                                {loadingDetail && (
                                    <div style={{ padding: "12px 0", color: "#667085", fontSize: 14 }}>
                                        Đang tải chi tiết yêu cầu...
                                    </div>
                                )}
                                <div
                                    style={{
                                        display: "flex",
                                        alignItems: "flex-start",
                                        justifyContent: "space-between",
                                        gap: 16,
                                        borderBottom: "1px solid #eaecf0",
                                        paddingBottom: 16,
                                        marginBottom: 18,
                                    }}
                                >
                                    <div>
                                        <h2
                                            id="return-detail-title"
                                            style={{ margin: 0 }}
                                        >
                                            Chi tiết yêu cầu hoàn hàng
                                        </h2>

                                        <p
                                            style={{
                                                margin: "7px 0 0",
                                                color: "#667085",
                                            }}
                                        >
                                            Mã yêu cầu:{" "}
                                            <b>{d.maYeuCau || "—"}</b>
                                        </p>
                                    </div>

                                    <button
                                        type="button"
                                        className="returns-btn"
                                        onClick={() =>
                                            setDetailRequest(null)
                                        }
                                    >
                                        ✕ Đóng
                                    </button>
                                </div>

                                <div
                                    style={{
                                        display: "grid",
                                        gridTemplateColumns:
                                            "repeat(auto-fit, minmax(220px, 1fr))",
                                        gap: 12,
                                        marginBottom: 18,
                                    }}
                                >
                                    {[
                                        [
                                            "Mã hóa đơn",
                                            d.maHoaDon ||
                                            d.hoaDon?.maHoaDon ||
                                            d.hoaDonId ||
                                            "—",
                                        ],
                                        [
                                            "Khách hàng",
                                            d.tenKhach ||
                                            d.khachHang?.hoTen ||
                                            "—",
                                        ],
                                        [
                                            "Loại yêu cầu",
                                            d.loaiYeuCau === "TAI_QUAY"
                                                ? "Tại quầy"
                                                : "Online",
                                        ],
                                        [
                                            "Ngày tạo",
                                            d.ngayTao
                                                ? new Date(
                                                    d.ngayTao
                                                ).toLocaleString("vi-VN")
                                                : "—",
                                        ],
                                        ["Lý do", d.lyDo || "—"],
                                        [
                                            "Phương thức hoàn tiền",
                                            d.phuongThucHoanTien || "—",
                                        ],
                                    ].map(([label, value]) => (
                                        <div
                                            key={label}
                                            style={{
                                                padding: 13,
                                                border: "1px solid #eaecf0",
                                                borderRadius: 10,
                                                background: "#fcfcfd",
                                            }}
                                        >
                                            <div
                                                style={{
                                                    color: "#667085",
                                                    fontSize: 12,
                                                    marginBottom: 6,
                                                }}
                                            >
                                                {label}
                                            </div>

                                            <div
                                                style={{
                                                    fontWeight: 600,
                                                    overflowWrap: "anywhere",
                                                }}
                                            >
                                                {value}
                                            </div>
                                        </div>
                                    ))}
                                </div>

                                <div style={{ marginBottom: 18 }}>
                                    <h3
                                        style={{
                                            margin: "0 0 8px",
                                            fontSize: 16,
                                        }}
                                    >
                                        Mô tả tình trạng sản phẩm
                                    </h3>

                                    <div
                                        style={{
                                            padding: 14,
                                            background: "#f9fafb",
                                            borderRadius: 9,
                                            whiteSpace: "pre-wrap",
                                            overflowWrap: "anywhere",
                                        }}
                                    >
                                        {d.moTa ||
                                            "Khách hàng chưa cung cấp mô tả."}
                                    </div>
                                </div>

                                {d.thongTinHoanTien && (
                                    <div style={{ marginBottom: 18 }}>
                                        <h3
                                            style={{
                                                margin: "0 0 8px",
                                                fontSize: 16,
                                            }}
                                        >
                                            Thông tin hoàn tiền
                                        </h3>

                                        <div
                                            style={{
                                                padding: 14,
                                                background: "#f9fafb",
                                                borderRadius: 9,
                                                whiteSpace: "pre-wrap",
                                                overflowWrap: "anywhere",
                                            }}
                                        >
                                            {d.thongTinHoanTien}
                                        </div>
                                    </div>
                                )}

                                <div style={{ marginBottom: 18 }}>
                                    <h3
                                        style={{
                                            margin: "0 0 8px",
                                            fontSize: 16,
                                        }}
                                    >
                                        Sản phẩm được yêu cầu trả
                                    </h3>

                                    {returnedProducts.length ? (
                                        <div className="returns-table-wrap">
                                            <table className="returns-table">
                                                <thead>
                                                <tr>
                                                    <th>STT</th>
                                                    <th>
                                                        Mã chi tiết hóa đơn
                                                    </th>
                                                    <th>
                                                        Mã sản phẩm chi tiết
                                                    </th>
                                                    <th>Số lượng trả</th>
                                                </tr>
                                                </thead>

                                                <tbody>
                                                {returnedProducts.map(
                                                    (line, i) => (
                                                        <tr
                                                            key={`${line.chiTietHoaDonId}-${i}`}
                                                        >
                                                            <td>{i + 1}</td>
                                                            <td>
                                                                {line.chiTietHoaDonId ??
                                                                    "—"}
                                                            </td>
                                                            <td>
                                                                {line.sanPhamChiTietId ??
                                                                    "—"}
                                                            </td>
                                                            <td>
                                                                {line.soLuong ??
                                                                    "—"}
                                                            </td>
                                                        </tr>
                                                    )
                                                )}
                                                </tbody>
                                            </table>
                                        </div>
                                    ) : (
                                        <p style={{ color: "#667085" }}>
                                            Không có thông tin sản phẩm trả
                                            trong dữ liệu API.
                                        </p>
                                    )}
                                </div>

                                {proofImages.length > 0 && (
                                    <div style={{ marginBottom: 18 }}>
                                        <h3
                                            style={{
                                                margin: "0 0 8px",
                                                fontSize: 16,
                                            }}
                                        >
                                            Ảnh minh chứng
                                        </h3>

                                        <div
                                            style={{
                                                display: "flex",
                                                flexWrap: "wrap",
                                                gap: 10,
                                            }}
                                        >
                                            {proofImages.map((img, i) => {
                                                const src =
                                                    typeof img === "string"
                                                        ? img
                                                        : img?.dataUrl ||
                                                        img?.url;

                                                return src ? (
                                                    <a
                                                        key={i}
                                                        href={src}
                                                        target="_blank"
                                                        rel="noreferrer"
                                                    >
                                                        <img
                                                            src={src}
                                                            alt={`Ảnh minh chứng ${
                                                                i + 1
                                                            }`}
                                                            style={{
                                                                width: 110,
                                                                height: 110,
                                                                objectFit: "cover",
                                                                borderRadius: 8,
                                                                border:
                                                                    "1px solid #eaecf0",
                                                            }}
                                                        />
                                                    </a>
                                                ) : (
                                                    <span
                                                        key={i}
                                                        style={{
                                                            color: "#667085",
                                                        }}
                                                    >
                                                        {typeof img === "object"
                                                            ? img.tenFile ||
                                                            `Ảnh ${i + 1}`
                                                            : `Ảnh ${i + 1}`}{" "}
                                                        (chưa có đường dẫn ảnh)
                                                    </span>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}

                                <div style={{ display: "flex", gap: 12, flexWrap: "wrap", margin: "12px 0 18px" }}>
                                    <div style={{ background: "#f8fafc", border: "1px solid #eaecf0", borderRadius: 10, padding: "12px 16px" }}>
                                        <div style={{ color: "#667085", fontSize: 12 }}>Tiền hoàn dự kiến (không gồm phí vận chuyển)</div>
                                        <strong style={{ color: "#e64b3b", fontSize: 20 }}>{money(d.soTienHoanDuKien)}</strong>
                                    </div>
                                    {d.ngayXacNhanHoanTien && <div style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 10, padding: "12px 16px" }}>
                                        <div style={{ color: "#166534", fontSize: 12 }}>Đã xác nhận hoàn tiền</div>
                                        <strong>{new Date(d.ngayXacNhanHoanTien).toLocaleString("vi-VN")}</strong>
                                    </div>}
                                </div>

                                <div
                                    style={{
                                        display: "flex",
                                        justifyContent: "space-between",
                                        alignItems: "center",
                                        flexWrap: "wrap",
                                        gap: 12,
                                        borderTop: "1px solid #eaecf0",
                                        paddingTop: 16,
                                    }}
                                >
                                    <div>
                                        <div
                                            style={{
                                                color: "#667085",
                                                fontSize: 12,
                                                marginBottom: 5,
                                            }}
                                        >
                                            Trạng thái hiện tại
                                        </div>

                                        <span
                                            className={`returns-pill ${statusClass(
                                                d.trangThai
                                            )}`}
                                        >
                                            {statusText[d.trangThai] ||
                                                d.trangThai ||
                                                "—"}
                                        </span>
                                    </div>

                                    <div
                                        style={{
                                            display: "flex",
                                            gap: 8,
                                            flexWrap: "wrap",
                                        }}
                                    >
                                        <select
                                            aria-label="Cập nhật trạng thái yêu cầu đang xem"
                                            defaultValue=""
                                            onChange={async (e) => {
                                                const next = e.target.value;

                                                if (next) {
                                                    const updated = await changeStatus(d, next);
                                                    if (updated) setDetailRequest(updated);
                                                    e.target.value = "";
                                                }
                                            }}
                                            style={{
                                                padding: "10px 12px",
                                                border: "1px solid #d0d5dd",
                                                borderRadius: 8,
                                            }}
                                        >
                                            <option value="" disabled>
                                                Cập nhật trạng thái
                                            </option>

                                            {availableNextStatuses(d.trangThai).map((k) => (
                                                <option key={k} value={k}>
                                                    {statusText[k]}
                                                </option>
                                            ))}
                                        </select>

                                        <button
                                            type="button"
                                            className="returns-btn blue"
                                            onClick={() =>
                                                setDetailRequest(null)
                                            }
                                        >
                                            Hoàn tất
                                        </button>
                                    </div>
                                </div>
                            </section>
                        </div>
                    );
                })()}

            {/* Form lập yêu cầu hoàn hàng */}
            {selectedOrder && (
                <section
                    ref={selectedOrderFormRef}
                    className="returns-card"
                    style={{ scrollMarginTop: 24 }}
                >
                    <div className="returns-stepper">
                        {[
                            "Chọn sản phẩm",
                            "Thông tin trả hàng",
                            "Xác nhận",
                        ].map((s, i) => (
                            <div
                                key={s}
                                className={`returns-step ${
                                    step === i + 1
                                        ? "active"
                                        : step > i + 1
                                            ? "done"
                                            : ""
                                }`}
                            >
                                <b>
                                    {step > i + 1 ? "✓" : i + 1}
                                </b>
                                {s}
                            </div>
                        ))}
                    </div>

                    <div className="returns-order">
                        <div>
                            <b>
                                Mã hóa đơn:{" "}
                                {selectedOrder.maHoaDon ||
                                    `HD${selectedOrder.id}`}
                            </b>

                            <div
                                style={{
                                    color: "#667085",
                                    fontSize: 13,
                                    marginTop: 5,
                                }}
                            >
                                Ngày mua:{" "}
                                {selectedOrder.ngayLap
                                    ? new Date(
                                        selectedOrder.ngayLap
                                    ).toLocaleDateString("vi-VN")
                                    : "—"}
                            </div>
                        </div>

                        <span className="returns-pill green">
                            {selectedOrder.trangThai || "Hóa đơn"}
                        </span>
                    </div>

                    {step === 1 && (
                        <>
                            <h3>Chọn sản phẩm muốn trả</h3>

                            {orderLines.length === 0 && (
                                <p className="returns-notice">
                                    Chưa tải được chi tiết hóa đơn. Kiểm tra
                                    API GET /api/hoa-don/{selectedOrder.id}/chi-tiet.
                                </p>
                            )}

                            {orderLines.map((line) => {
                                const id =
                                    line.id ||
                                    line.sanPhamChiTiet?.id;

                                const checked = selectedLines.some(
                                    (x) => x.chiTietHoaDonId === id
                                );

                                const alreadyRequestedQty = currentOrderRequests
                                    .filter((request) =>
                                        String(request.trangThai || "").toUpperCase() !== "TU_CHOI"
                                    )
                                    .flatMap((request) => request.sanPhamTra || [])
                                    .filter((item) => Number(item.chiTietHoaDonId) === Number(id))
                                    .reduce((sum, item) => sum + Number(item.soLuong || 0), 0);
                                const remainingQty = Math.max(0, Number(line.soLuong || 0) - alreadyRequestedQty);
                                const alreadyRequested = remainingQty <= 0;

                                return (
                                    <label
                                        className="returns-checkline"
                                        key={id}
                                    >
                                        <input
                                            type="checkbox"
                                            checked={checked}
                                            disabled={alreadyRequested}
                                            onChange={(e) =>
                                                setSelectedLines((old) =>
                                                    e.target.checked
                                                        ? [
                                                            ...old,
                                                            {
                                                                chiTietHoaDonId:
                                                                id,
                                                                sanPhamChiTietId:
                                                                line
                                                                    .sanPhamChiTiet
                                                                    ?.id,
                                                                soLuong: 1,
                                                            },
                                                        ]
                                                        : old.filter(
                                                            (x) =>
                                                                x.chiTietHoaDonId !==
                                                                id
                                                        )
                                                )
                                            }
                                        />

                                        <div className="returns-product">
                                            <div className="returns-shoe">
                                                👟
                                            </div>

                                            <div>
                                                <b>{getLineName(line)}</b>

                                                {alreadyRequested && (
                                                    <small className="returns-already-requested">
                                                        Đã yêu cầu/hoàn {alreadyRequestedQty}/{line.soLuong || 0}
                                                    </small>
                                                )}

                                                <small>
                                                    {getLineVariant(line)}
                                                </small>
                                                <small>
                                                    Còn được phép hoàn: {remainingQty} / {line.soLuong || 0}
                                                </small>

                                                <small>
                                                    Đơn giá:{" "}
                                                    {money(
                                                        line.donGia ||
                                                        line.thanhTien
                                                    )}
                                                </small>
                                            </div>
                                        </div>

                                        <div
                                            style={{
                                                marginLeft: "auto",
                                            }}
                                        >
                                            <small>Số lượng trả</small>

                                            <input
                                                type="number"
                                                min="1"
                                                max={remainingQty || 1}
                                                value={
                                                    selectedLines.find(
                                                        (x) =>
                                                            x.chiTietHoaDonId ===
                                                            id
                                                    )?.soLuong || 1
                                                }
                                                disabled={!checked}
                                                onChange={(e) =>
                                                    setSelectedLines((old) =>
                                                        old.map((x) =>
                                                            x.chiTietHoaDonId ===
                                                            id
                                                                ? {
                                                                    ...x,
                                                                    soLuong: Math.max(
                                                                        1,
                                                                        Math.min(
                                                                            Number(
                                                                                e.target
                                                                                    .value
                                                                            ) || 1,
                                                                            line.soLuong ||
                                                                            1
                                                                        )
                                                                    ),
                                                                }
                                                                : x
                                                        )
                                                    )
                                                }
                                                style={{
                                                    width: 64,
                                                    padding: 7,
                                                    border: "1px solid #d0d5dd",
                                                    borderRadius: 7,
                                                    marginLeft: 8,
                                                }}
                                            />
                                        </div>
                                    </label>
                                );
                            })}

                            <div className="returns-notice">
                                Vui lòng kiểm tra điều kiện trả hàng theo
                                chính sách cửa hàng trước khi gửi yêu cầu.
                            </div>
                        </>
                    )}

                    {step === 2 && (
                        <>
                            <h3>Thông tin trả hàng</h3>

                            <div className="returns-form-grid">
                                <div className="returns-field">
                                    <label>Lý do trả hàng *</label>

                                    <select
                                        value={reason}
                                        onChange={(e) =>
                                            setReason(e.target.value)
                                        }
                                    >
                                        <option value="SAN_PHAM_LOI">
                                            Sản phẩm bị lỗi
                                        </option>
                                        <option value="SAI_SAN_PHAM">
                                            Giao sai sản phẩm
                                        </option>
                                        <option value="KHONG_VUA_SIZE">
                                            Không vừa size
                                        </option>
                                        <option value="KHONG_CON_NHU_CAU">
                                            Không còn nhu cầu
                                        </option>
                                        <option value="KHAC">
                                            Lý do khác
                                        </option>
                                    </select>
                                </div>

                                <div className="returns-field">
                                    <label>Phương thức hoàn tiền *</label>

                                    <select
                                        value={refundMethod}
                                        onChange={(e) =>
                                            setRefundMethod(e.target.value)
                                        }
                                    >
                                        <option value="CHUYEN_KHOAN">
                                            Chuyển khoản ngân hàng
                                        </option>
                                        <option value="VI_CUA_HANG">
                                            Ví cửa hàng
                                        </option>
                                        <option value="TIEN_MAT">
                                            Tiền mặt (tại quầy)
                                        </option>
                                    </select>
                                </div>

                                <div className="returns-field full">
                                    <label>Mô tả chi tiết *</label>

                                    <textarea
                                        value={description}
                                        onChange={(e) =>
                                            setDescription(e.target.value)
                                        }
                                        placeholder="Mô tả tình trạng sản phẩm và lý do trả..."
                                    />
                                </div>

                                <div className="returns-field full">
                                    <label>
                                        Ảnh minh chứng (tối đa 5 ảnh)
                                    </label>

                                    <input
                                        type="file"
                                        accept="image/jpeg,image/png,image/webp"
                                        multiple
                                        onChange={async (e) => {
                                            const files = Array.from(e.target.files || []).slice(0, 5);
                                            const invalidType = files.find((file) => !["image/jpeg", "image/png", "image/webp"].includes(file.type));
                                            if (invalidType) {
                                                setError(`Ảnh ${invalidType.name} không đúng định dạng. Chỉ hỗ trợ JPG, PNG hoặc WEBP.`);
                                                e.target.value = "";
                                                return;
                                            }
                                            const oversized = files.find((file) => file.size > 2 * 1024 * 1024);
                                            if (oversized) {
                                                setError(`Ảnh ${oversized.name} vượt quá 2MB. Vui lòng chọn ảnh nhỏ hơn.`);
                                                e.target.value = "";
                                                return;
                                            }
                                            try {
                                                const loaded = await Promise.all(files.map(readImageFile));
                                                setImages(loaded);
                                                setError("");
                                            } catch (err) {
                                                setError(err.message || "Không đọc được ảnh minh chứng.");
                                            }
                                        }}
                                    />

                                    <small style={{ color: "#667085" }}>
                                        {images.length} ảnh đã chọn (tối đa 2MB/ảnh). Ảnh sẽ được lưu kèm yêu cầu hoàn hàng.
                                    </small>
                                </div>

                                {refundMethod === "CHUYEN_KHOAN" && (
                                    <div className="returns-field full">
                                        <label>
                                            Thông tin ngân hàng nhận hoàn tiền *
                                        </label>

                                        <input
                                            value={bank}
                                            onChange={(e) =>
                                                setBank(e.target.value)
                                            }
                                            placeholder="Tên ngân hàng - số tài khoản - tên chủ tài khoản"
                                        />
                                    </div>
                                )}
                            </div>
                        </>
                    )}

                    {step === 3 && (
                        <>
                            <h3>Xác nhận thông tin</h3>

                            <div className="returns-order">
                                <div>
                                    <b>
                                        {selectedOrder.maHoaDon ||
                                            `HD${selectedOrder.id}`}
                                    </b>

                                    <div
                                        style={{
                                            color: "#667085",
                                            marginTop: 6,
                                        }}
                                    >
                                        Sản phẩm được chọn:{" "}
                                        {selectedLines.length}
                                    </div>

                                    <div
                                        style={{
                                            color: "#667085",
                                            marginTop: 6,
                                        }}
                                    >
                                        Lý do: {reason}
                                    </div>

                                    <div
                                        style={{
                                            color: "#667085",
                                            marginTop: 6,
                                        }}
                                    >
                                        Phương thức hoàn tiền: {refundMethod}
                                    </div>
                                </div>

                                <strong>
                                    {money(
                                        selectedLines.reduce(
                                            (sum, chosen) => {
                                                const line = orderLines.find(
                                                    (x) =>
                                                        (x.id ||
                                                            x.sanPhamChiTiet
                                                                ?.id) ===
                                                        chosen.chiTietHoaDonId
                                                );

                                                return (
                                                    sum +
                                                    Number(
                                                        line?.donGia || 0
                                                    ) *
                                                    chosen.soLuong
                                                );
                                            },
                                            0
                                        )
                                    )}
                                </strong>
                            </div>

                            <div className="returns-notice">
                                Yêu cầu sẽ ở trạng thái chờ duyệt. Hệ thống
                                không tự động hoàn tiền hoặc cộng tồn kho ở
                                bước gửi yêu cầu.
                            </div>
                        </>
                    )}

                    <div className="returns-actions">
                        <button
                            className="returns-btn"
                            onClick={() => {
                                if (step > 1) {
                                    setStep(step - 1);
                                } else if (
                                    mode === "customer" &&
                                    onBack
                                ) {
                                    onBack();
                                } else {
                                    setSelectedOrder(null);
                                }
                            }}
                        >
                            {step === 1
                                ? mode === "customer"
                                    ? "Hủy yêu cầu"
                                    : "Hủy"
                                : "Quay lại"}
                        </button>

                        {step < 3 ? (
                            <button
                                className="returns-btn blue"
                                onClick={() => {
                                    if (
                                        step === 1 &&
                                        !selectedLines.length
                                    ) {
                                        return setError(
                                            "Chọn sản phẩm muốn trả trước."
                                        );
                                    }

                                    if (
                                        step === 2 &&
                                        (!description.trim() ||
                                            (refundMethod ===
                                                "CHUYEN_KHOAN" &&
                                                !bank.trim()))
                                    ) {
                                        return setError(
                                            "Vui lòng điền mô tả và thông tin hoàn tiền bắt buộc."
                                        );
                                    }

                                    setError("");
                                    setStep(step + 1);
                                }}
                            >
                                Tiếp tục →
                            </button>
                        ) : (
                            <button
                                className="returns-btn primary"
                                disabled={busy}
                                onClick={submitRequest}
                            >
                                {busy
                                    ? "Đang gửi..."
                                    : mode === "counter"
                                        ? "Xác nhận trả hàng"
                                        : "Gửi yêu cầu"}
                            </button>
                        )}
                    </div>
                </section>
            )}
        </main>
    );
}