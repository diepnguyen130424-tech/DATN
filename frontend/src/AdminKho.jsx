import { useEffect, useMemo, useState } from "react";
import "./AdminKho.css";
import { CompactPager } from "./HoaDonShared.jsx";

const API = "http://localhost:8080/api";
const PAGE_SIZE = 10;
const API_ORIGIN = "http://localhost:8080";

function anhUrl(path) {
    if (!path) return "";
    const value = String(path).trim();
    if (/^(https?:|data:|blob:)/i.test(value)) return value;
    if (value.startsWith("/images/")) return value;
    return `${API_ORIGIN}${value.startsWith("/") ? "" : "/"}${value}`;
}

const emptyPhieu = {
    loaiPhieu: "NHAP",
    khoId: "",
    nhaCungCapId: "",
    lyDo: "",
    ghiChu: "",
    chiTiet: [{ sanPhamChiTietId: "", soLuong: 1, donGia: "" }],
};

const emptyNcc = {
    maNcc: "",
    tenNcc: "",
    soDienThoai: "",
    email: "",
    diaChi: "",
};


function dateTime(value) {
    if (!value) return "-";
    return new Date(value).toLocaleString("vi-VN");
}

function statusText(status) {
    if (status === "HET_HANG") return "Hết hàng";
    if (status === "SAP_HET") return "Sắp hết";
    return "Còn hàng";
}

export default function AdminKho() {
    const [tab, setTab] = useState("overview");
    const [overview, setOverview] = useState({
        tongTon: 0,
        soSapHet: 0,
        soHetHang: 0,
        soSanPhamDangCo: 0,
        canNhapThem: [],
    });
    const [tonKho, setTonKho] = useState([]);
    const [phieuKho, setPhieuKho] = useState([]);
    const [bienDong, setBienDong] = useState([]);
    const [khos, setKhos] = useState([]);
    const [nccs, setNccs] = useState([]);
    const [spcts, setSpcts] = useState([]);

    // Phân trang độc lập cho từng danh sách trong màn hình kho.
    const [overviewPage, setOverviewPage] = useState(1);
    const [stockPage, setStockPage] = useState(1);
    const [phieuPage, setPhieuPage] = useState(1);
    const [movementPage, setMovementPage] = useState(1);
    const [supplierPage, setSupplierPage] = useState(1);

    const [keyword, setKeyword] = useState("");
    const [stockStatus, setStockStatus] = useState("");
    const [phieuKeyword, setPhieuKeyword] = useState("");
    const [phieuType, setPhieuType] = useState("");
    const [selectedPhieu, setSelectedPhieu] = useState(null);

    const [showPhieuModal, setShowPhieuModal] = useState(false);
    const [showNccModal, setShowNccModal] = useState(false);
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const [phieuForm, setPhieuForm] = useState(emptyPhieu);
    const [productSearch, setProductSearch] = useState("");
    const [selectedProductId, setSelectedProductId] = useState("");
    const [selectedImportProducts, setSelectedImportProducts] = useState([]);
    const [nccForm, setNccForm] = useState(emptyNcc);

    const loadData = async (targetTab = tab, force = false) => {
        const cacheKey = (key) => `fshop:kho:${key}`;
        const cacheRead = (key) => { try { const raw = sessionStorage.getItem(cacheKey(key)); return raw ? JSON.parse(raw).data : null; } catch { return null; } };
        const cacheWrite = (key, value) => { try { sessionStorage.setItem(cacheKey(key), JSON.stringify({ time: Date.now(), data: value })); } catch { /* optional */ } };
        const endpoints = {
            overview: [["overview", "/kho/overview", setOverview]],
            ton: [["ton", "/kho/ton-kho", setTonKho]],
            phieu: [["phieu", "/kho/phieu", setPhieuKho], ["khos", "/kho/danh-sach", setKhos], ["ncc", "/kho/nha-cung-cap", setNccs], ["spct", "/san-pham-chi-tiet", setSpcts]],
            "lich-su": [["bien-dong", "/kho/bien-dong", setBienDong]],
            ncc: [["ncc", "/kho/nha-cung-cap", setNccs]],
            all: [["overview", "/kho/overview", setOverview], ["ton", "/kho/ton-kho", setTonKho], ["phieu", "/kho/phieu", setPhieuKho], ["bien-dong", "/kho/bien-dong", setBienDong], ["khos", "/kho/danh-sach", setKhos], ["ncc", "/kho/nha-cung-cap", setNccs], ["spct", "/san-pham-chi-tiet", setSpcts]],
        };
        const tasks = endpoints[targetTab] || endpoints.overview;
        if (!force) tasks.forEach(([key, , setter]) => { const cached = cacheRead(key); if (cached !== null) setter(cached); });
        try {
            setError("");
            await Promise.all(tasks.map(async ([key, path, setter]) => {
                const response = await fetch(`${API}${path}`, { cache: "no-store" });
                if (!response.ok) { if (["bien-dong", "khos", "ncc", "spct"].includes(key)) return; throw new Error(`Không thể tải dữ liệu ${key}`); }
                const data = await response.json();
                let normalized = key === "overview" ? (data || {}) : (Array.isArray(data) ? data : []);
                if (key === "spct") {
                    normalized = normalized.filter((spct) => {
                        const variantStatus = String(spct?.trangThai || "HOAT_DONG").toUpperCase();
                        const productStatus = String(spct?.sanPham?.trangThai || "HOAT_DONG").toUpperCase();
                        return ["HOAT_DONG", "ACTIVE"].includes(variantStatus)
                            && !["DA_XOA", "INACTIVE"].includes(productStatus);
                    });
                }
                setter(normalized); cacheWrite(key, normalized);
            }));
        } catch (e) { setError(e.message || "Không thể tải dữ liệu kho"); }
    };

    useEffect(() => {
        // Chỉ tải dữ liệu của tab đang mở, không gọi 7 API ngay khi vào trang.
        void loadData(tab, false);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [tab]);

    const filteredStock = useMemo(() => {
        const text = keyword.trim().toLowerCase();

        return tonKho.filter((item) => {
            const matchText =
                !text ||
                item.maSku?.toLowerCase().includes(text) ||
                item.tenSanPham?.toLowerCase().includes(text) ||
                item.kichCo?.toLowerCase().includes(text) ||
                item.mauSac?.toLowerCase().includes(text);

            const matchStatus =
                !stockStatus || item.trangThai === stockStatus;

            return matchText && matchStatus;
        });
    }, [tonKho, keyword, stockStatus]);

    const filteredPhieu = useMemo(() => {
        const key = phieuKeyword.trim().toLowerCase();
        return phieuKho.filter((item) => {
            const matchType = !phieuType || item.loaiPhieu === phieuType;
            const matchKey = !key || [item.maPhieu, item.kho, item.nhaCungCap, item.lyDo]
                .some((value) => String(value || "").toLowerCase().includes(key));
            return matchType && matchKey;
        });
    }, [phieuKho, phieuKeyword, phieuType]);

    const importProducts = useMemo(() => {
        const map = new Map();
        spcts.forEach((variant) => {
            const product = variant?.sanPham;
            if (!product?.id) return;
            const id = String(product.id);
            if (!map.has(id)) map.set(id, { ...product, id, variants: [] });
            map.get(id).variants.push(variant);
        });
        const key = productSearch.trim().toLowerCase();
        return [...map.values()]
            .filter((product) => !key || [product.tenSanPham, product.maSanPham, product.thuongHieu?.tenThuongHieu]
                .some((value) => String(value || "").toLowerCase().includes(key)))
            .sort((a, b) => String(a.tenSanPham || "").localeCompare(String(b.tenSanPham || ""), "vi"));
    }, [spcts, productSearch]);

    const importSummary = useMemo(() => {
        const rows = phieuForm.chiTiet.filter((item) => Number(item.soLuong) > 0);
        return {
            variants: rows.length,
            quantity: rows.reduce((sum, item) => sum + (Number(item.soLuong) || 0), 0),
            total: rows.reduce((sum, item) => sum + (Number(item.soLuong) || 0) * (Number(item.donGia) || 0), 0),
        };
    }, [phieuForm.chiTiet]);

    const addSelectedProduct = () => {
        if (!selectedProductId) {
            alert("Vui lòng chọn mẫu giày trước");
            return;
        }
        const product = importProducts.find((item) => String(item.id) === String(selectedProductId))
            || [...new Map(spcts.filter((v) => v?.sanPham?.id).map((v) => [String(v.sanPham.id), v.sanPham])).values()]
                .find((item) => String(item.id) === String(selectedProductId));
        if (!product) return;
        const variants = spcts.filter((variant) => String(variant?.sanPham?.id) === String(selectedProductId));
        const existing = new Set(phieuForm.chiTiet.map((item) => String(item.sanPhamChiTietId)));
        const missing = variants.filter((variant) => !existing.has(String(variant.id)));
        if (!missing.length) {
            alert("Tất cả biến thể của mẫu giày này đã có trong phiếu");
            return;
        }
        setPhieuForm((old) => ({
            ...old,
            chiTiet: [...old.chiTiet, ...missing.map((variant) => ({
                sanPhamChiTietId: String(variant.id), soLuong: 0, donGia: ""
            }))],
        }));
        setSelectedImportProducts((old) => old.includes(String(selectedProductId)) ? old : [...old, String(selectedProductId)]);
        setSelectedProductId("");
    };

    const removeImportProduct = (productId) => {
        const ids = new Set(spcts.filter((variant) => String(variant?.sanPham?.id) === String(productId)).map((variant) => String(variant.id)));
        setPhieuForm((old) => ({ ...old, chiTiet: old.chiTiet.filter((item) => !ids.has(String(item.sanPhamChiTietId))) }));
        setSelectedImportProducts((old) => old.filter((id) => id !== String(productId)));
    };

    const overviewRows = overview.canNhapThem || [];
    const overviewTotalPages = Math.max(1, Math.ceil(overviewRows.length / PAGE_SIZE));
    const safeOverviewPage = Math.min(overviewPage, overviewTotalPages);
    const pagedOverview = overviewRows.slice((safeOverviewPage - 1) * PAGE_SIZE, safeOverviewPage * PAGE_SIZE);

    const stockTotalPages = Math.max(1, Math.ceil(filteredStock.length / PAGE_SIZE));
    const safeStockPage = Math.min(stockPage, stockTotalPages);
    const pagedStock = filteredStock.slice((safeStockPage - 1) * PAGE_SIZE, safeStockPage * PAGE_SIZE);

    const phieuTotalPages = Math.max(1, Math.ceil(filteredPhieu.length / PAGE_SIZE));
    const safePhieuPage = Math.min(phieuPage, phieuTotalPages);
    const pagedPhieu = filteredPhieu.slice((safePhieuPage - 1) * PAGE_SIZE, safePhieuPage * PAGE_SIZE);

    const movementTotalPages = Math.max(1, Math.ceil(bienDong.length / PAGE_SIZE));
    const safeMovementPage = Math.min(movementPage, movementTotalPages);
    const pagedMovements = bienDong.slice((safeMovementPage - 1) * PAGE_SIZE, safeMovementPage * PAGE_SIZE);

    const supplierTotalPages = Math.max(1, Math.ceil(nccs.length / PAGE_SIZE));
    const safeSupplierPage = Math.min(supplierPage, supplierTotalPages);
    const pagedSuppliers = nccs.slice((safeSupplierPage - 1) * PAGE_SIZE, safeSupplierPage * PAGE_SIZE);

    const pageSummary = (page, total, count) => {
        if (count === 0) return "Không có dữ liệu";
        const from = (page - 1) * PAGE_SIZE + 1;
        const to = Math.min(page * PAGE_SIZE, count);
        return `Hiển thị ${from}–${to} / ${count}`;
    };

    const viewPhieu = async (id) => {
        try {
            const response = await fetch(`${API}/kho/phieu/${id}`);
            const data = await response.json().catch(() => null);
            if (!response.ok) throw new Error(data?.message || "Không tải được chi tiết phiếu");
            setSelectedPhieu(data);
        } catch (e) {
            alert(e.message || "Không tải được chi tiết phiếu");
        }
    };

    const openPhieu = (type) => {
        let khoMacDinh = khos[0]?.id || "";
        try {
            const cached = JSON.parse(sessionStorage.getItem("fshop:kho:khos") || "null");
            khoMacDinh = khoMacDinh || cached?.data?.[0]?.id || "";
        } catch { /* optional */ }
        setPhieuForm((old) => ({
            ...old,
            ...emptyPhieu,
            loaiPhieu: type,
            khoId: khoMacDinh || old.khoId || "",
            chiTiet: type === "NHAP" ? [] : [{ sanPhamChiTietId: "", soLuong: 0, donGia: "" }],
        }));
        setProductSearch("");
        setSelectedProductId("");
        setSelectedImportProducts([]);
        setShowPhieuModal(true);
        // Hiển thị form ngay, dữ liệu kho/SKU cập nhật nền nếu chưa có cache.
        void loadData("phieu", false);
    };

    const changeDetail = (index, field, value) => {
        setPhieuForm((old) => ({
            ...old,
            chiTiet: old.chiTiet.map((item, i) =>
                i === index ? { ...item, [field]: value } : item
            ),
        }));
    };

    const addDetail = () => {
        setPhieuForm((old) => ({
            ...old,
            chiTiet: [
                ...old.chiTiet,
                { sanPhamChiTietId: "", soLuong: old.loaiPhieu === "DIEU_CHINH" ? 0 : 1, donGia: "" },
            ],
        }));
    };

    const removeDetail = (index) => {
        setPhieuForm((old) => ({
            ...old,
            chiTiet:
                old.chiTiet.length === 1
                    ? old.chiTiet
                    : old.chiTiet.filter((_, i) => i !== index),
        }));
    };

    const submitPhieu = async (e) => {
        e.preventDefault();

        const khoIdMacDinh = phieuForm.khoId || khos[0]?.id;
        if (!khoIdMacDinh) {
            alert("Chưa có kho mặc định để ghi nhận phiếu");
            return;
        }

        const detailsToSave = phieuForm.loaiPhieu === "NHAP"
            ? phieuForm.chiTiet.filter((item) => Number(item.soLuong) > 0)
            : phieuForm.chiTiet;
        if (!detailsToSave.length) {
            alert("Vui lòng nhập số lượng cho ít nhất một biến thể");
            return;
        }
        if (detailsToSave.some((x) => !x.sanPhamChiTietId || !Number.isInteger(Number(x.soLuong)) || Number(x.soLuong) === 0)) {
            alert("Số lượng phải là số nguyên khác 0");
            return;
        }
        const skuIds = detailsToSave.map((x) => String(x.sanPhamChiTietId));
        if (new Set(skuIds).size !== skuIds.length) {
            alert("Một SKU chỉ được xuất hiện một lần trong mỗi phiếu.");
            return;
        }
        if (phieuForm.loaiPhieu !== "DIEU_CHINH" && detailsToSave.some((x) => Number(x.soLuong) < 1)) {
            alert("Phiếu nhập phải có số lượng lớn hơn 0");
            return;
        }
        if (detailsToSave.some((x) => x.donGia !== "" && x.donGia != null && Number(x.donGia) < 0)) {
            alert("Giá nhập không được âm");
            return;
        }

        try {
            setSaving(true);

            const response = await fetch(`${API}/kho/phieu`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    maPhieu: "",
                    loaiPhieu: phieuForm.loaiPhieu,
                    khoId: Number(khoIdMacDinh),
                    nhaCungCapId: phieuForm.nhaCungCapId
                        ? Number(phieuForm.nhaCungCapId)
                        : null,
                    nhanVienId: null,
                    lyDo: phieuForm.lyDo,
                    ghiChu: phieuForm.ghiChu,
                    chiTiet: detailsToSave.map((x) => ({
                        sanPhamChiTietId: Number(x.sanPhamChiTietId),
                        soLuong: Number(x.soLuong),
                        donGia: x.donGia ? Number(x.donGia) : null,
                    })),
                }),
            });

            const data = await response.json().catch(() => null);

            if (!response.ok) {
                throw new Error(data?.message || data?.error || "Tạo phiếu kho thất bại");
            }

            setShowPhieuModal(false);
            await loadData("all", true);
            alert("Đã tạo phiếu kho thành công");
        } catch (e) {
            alert(e.message || "Có lỗi xảy ra");
        } finally {
            setSaving(false);
        }
    };

    const submitNcc = async (e) => {
        e.preventDefault();

        if (!nccForm.tenNcc.trim()) {
            alert("Vui lòng nhập tên nhà cung cấp");
            return;
        }

        try {
            setSaving(true);

            const response = await fetch(`${API}/kho/nha-cung-cap`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    ...nccForm,
                    maNcc: nccForm.maNcc || undefined,
                    trangThai: "HOAT_DONG",
                }),
            });

            if (!response.ok) {
                throw new Error("Thêm nhà cung cấp thất bại");
            }

            setShowNccModal(false);
            setNccForm(emptyNcc);
            await loadData("all", true);
            alert("Đã thêm nhà cung cấp");
        } catch (e) {
            alert(e.message || "Có lỗi xảy ra");
        } finally {
            setSaving(false);
        }
    };

    return (
        <div className="admin-kho">
            <div className="kho-heading">
                <div>
                    <div className="kho-eyebrow">FSHOP ADMIN</div>
                    <h1>Quản lý kho</h1>
                    <p>Quản lý nhập hàng từ nhà cung cấp, tồn theo size/màu và lịch sử giao dịch kho.</p>
                </div>

                <div className="kho-heading-actions">
                    <button className="kho-btn kho-btn-light" onClick={() => setShowNccModal(true)}>
                        + Nhà cung cấp
                    </button>
                    <button className="kho-btn kho-btn-primary" onClick={() => openPhieu("NHAP")}>
                        + Nhập hàng
                    </button>
                </div>
            </div>

            {error && <div className="kho-error">{error}</div>}

            <div className="kho-stats">
                <div className="kho-stat">
                    <span className="kho-stat-icon">▣</span>
                    <strong>{overview.tongTon}</strong>
                    <span>Tổng số lượng tồn</span>
                </div>
                <div className="kho-stat">
                    <span className="kho-stat-icon">!</span>
                    <strong>{overview.soSapHet}</strong>
                    <span>Sản phẩm sắp hết</span>
                </div>
                <div className="kho-stat">
                    <span className="kho-stat-icon">×</span>
                    <strong>{overview.soHetHang}</strong>
                    <span>Sản phẩm hết hàng</span>
                </div>
                <div className="kho-stat">
                    <span className="kho-stat-icon">✓</span>
                    <strong>{overview.soSanPhamDangCo}</strong>
                    <span>SKU đang có hàng</span>
                </div>
            </div>

            <div className="kho-tabs">
                <button className={tab === "overview" ? "active" : ""} onClick={() => setTab("overview")}>
                    Tổng quan
                </button>
                <button className={tab === "ton" ? "active" : ""} onClick={() => setTab("ton")}>
                    Tồn hiện tại
                </button>
                <button className={tab === "phieu" ? "active" : ""} onClick={() => setTab("phieu")}>
                    Phiếu kho
                </button>
                <button className={tab === "lich-su" ? "active" : ""} onClick={() => setTab("lich-su")}>
                    Lịch sử biến động
                </button>
                <button className={tab === "ncc" ? "active" : ""} onClick={() => setTab("ncc")}>
                    Nhà cung cấp
                </button>
            </div>

            {tab === "overview" && (
                <div className="kho-grid">
                    <section className="kho-card">
                        <div className="kho-card-title">
                            <div>
                                <h2>Sản phẩm cần nhập thêm</h2>
                                <p>Các SKU đang ở mức tồn tối thiểu.</p>
                            </div>
                            <button onClick={() => setTab("ton")}>Xem tồn hàng →</button>
                        </div>

                        <div className="kho-table-wrap">
                            <table className="kho-table">
                                <thead>
                                <tr>
                                    <th>SKU</th>
                                    <th>Sản phẩm</th>
                                    <th>Size</th>
                                    <th>Màu</th>
                                    <th>Tồn</th>
                                    <th>Trạng thái</th>
                                </tr>
                                </thead>
                                <tbody>
                                {overview.canNhapThem.length === 0 ? (
                                    <tr><td colSpan="6" className="kho-empty">Kho đang đủ hàng.</td></tr>
                                ) : pagedOverview.map((item) => (
                                    <tr key={item.sanPhamChiTietId || item.id}>
                                        <td><strong>{item.maSku}</strong></td>
                                        <td>{item.tenSanPham}</td>
                                        <td>{item.kichCo}</td>
                                        <td>{item.mauSac}</td>
                                        <td><strong>{item.soLuongTon}</strong></td>
                                        <td><span className={`kho-badge ${item.trangThai.toLowerCase()}`}>{statusText(item.trangThai)}</span></td>
                                    </tr>
                                ))}
                                </tbody>
                            </table>
                        </div>
                        <div className="kho-pagination">
                            <span>{pageSummary(safeOverviewPage, overviewTotalPages, overviewRows.length)}</span>
                            <CompactPager page={safeOverviewPage} totalPages={overviewTotalPages} onPageChange={setOverviewPage} />
                        </div>
                    </section>

                    <section className="kho-card kho-actions-card">
                        <div className="kho-card-title">
                            <div>
                                <h2>Thao tác nhanh</h2>
                                <p>Cập nhật kho ngay từ đây.</p>
                            </div>
                        </div>
                        <button onClick={() => openPhieu("NHAP")} className="quick-action">
                            <span>↓</span>
                            <div><strong>Nhập hàng</strong><small>Nhập hàng từ nhà cung cấp</small></div>
                        </button>
                        <button onClick={() => openPhieu("DIEU_CHINH")} className="quick-action">
                            <span>±</span>
                            <div><strong>Điều chỉnh tồn</strong><small>Cộng hoặc trừ sau khi kiểm kê</small></div>
                        </button>
                    </section>
                </div>
            )}

            {tab === "ton" && (
                <section className="kho-card">
                    <div className="kho-card-title">
                        <div>
                            <h2>Tồn hiện tại theo SKU</h2>
                            <p>Số lượng thực tế được theo dõi riêng theo từng mẫu, size và màu.</p>
                        </div>
                        <button className="kho-btn kho-btn-primary" onClick={() => openPhieu("NHAP")}>+ Tạo phiếu nhập</button>
                    </div>

                    <div className="kho-filter">
                        <input
                            value={keyword}
                            onChange={(e) => { setKeyword(e.target.value); setStockPage(1); }}
                            placeholder="Tìm kiếm sản phẩm, size, màu..."
                        />
                        <select value={stockStatus} onChange={(e) => { setStockStatus(e.target.value); setStockPage(1); }}>
                            <option value="">Tất cả trạng thái</option>
                            <option value="CON_HANG">Còn hàng</option>
                            <option value="SAP_HET">Sắp hết</option>
                            <option value="HET_HANG">Hết hàng</option>
                        </select>
                        <button onClick={() => { setKeyword(""); setStockStatus(""); setStockPage(1); }}>Đặt lại</button>
                    </div>

                    <div className="kho-table-wrap">
                        <table className="kho-table">
                            <thead>
                            <tr>
                                <th>SKU</th>
                                <th>Sản phẩm</th>
                                <th>Size</th>
                                <th>Màu</th>
                                <th>Tồn</th>
                                <th>Khả dụng</th>
                                <th>Mức tối thiểu</th>
                                <th>Trạng thái</th>
                            </tr>
                            </thead>
                            <tbody>
                            {filteredStock.length === 0 ? (
                                <tr><td colSpan="8" className="kho-empty">Không có dữ liệu tồn kho.</td></tr>
                            ) : pagedStock.map((item) => (
                                <tr key={item.sanPhamChiTietId || item.id}>
                                    <td><strong>{item.maSku}</strong></td>
                                    <td>{item.tenSanPham}</td>
                                    <td>{item.kichCo}</td>
                                    <td>{item.mauSac}</td>
                                    <td className="stock-number">{item.soLuongTon}</td>
                                    <td>{item.soLuongKhaDung}</td>
                                    <td>{item.mucTonToiThieu}</td>
                                    <td><span className={`kho-badge ${item.trangThai.toLowerCase()}`}>{statusText(item.trangThai)}</span></td>
                                </tr>
                            ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="kho-pagination">
                        <span>{pageSummary(safeStockPage, stockTotalPages, filteredStock.length)}</span>
                        <CompactPager page={safeStockPage} totalPages={stockTotalPages} onPageChange={setStockPage} />
                    </div>
                </section>
            )}

            {tab === "phieu" && (
                <section className="kho-card">
                    <div className="kho-card-title">
                        <div>
                            <h2>Danh sách phiếu xuất – nhập</h2>
                            <p>Mỗi phiếu được lưu cùng người lập, lý do và chi tiết số lượng thay đổi.</p>
                        </div>
                        <div className="kho-heading-actions">
                            <button className="kho-btn kho-btn-light" onClick={() => openPhieu("DIEU_CHINH")}>Kiểm kê / điều chỉnh</button>
                            <button className="kho-btn kho-btn-primary" onClick={() => openPhieu("NHAP")}>+ Nhập hàng</button>
                        </div>
                    </div>

                    <div className="kho-filter">
                        <input value={phieuKeyword} onChange={(e) => { setPhieuKeyword(e.target.value); setPhieuPage(1); }} placeholder="Tìm mã phiếu, nhà cung cấp, lý do..." />
                        <select value={phieuType} onChange={(e) => { setPhieuType(e.target.value); setPhieuPage(1); }}>
                            <option value="">Tất cả loại phiếu</option>
                            <option value="NHAP">Phiếu nhập</option>
                            <option value="DIEU_CHINH">Điều chỉnh</option>
                        </select>
                        <button onClick={() => { setPhieuKeyword(""); setPhieuType(""); setPhieuPage(1); }}>Đặt lại</button>
                    </div>
                    <div className="kho-table-wrap">
                        <table className="kho-table">
                            <thead>
                            <tr>
                                <th>Mã phiếu</th>
                                <th>Loại</th>
                                <th>Kho</th>
                                <th>Nhà cung cấp</th>
                                <th>Lý do</th>
                                <th>Trạng thái</th>
                                <th>Ngày tạo</th>
                                <th>Thao tác</th>
                            </tr>
                            </thead>
                            <tbody>
                            {filteredPhieu.length === 0 ? (
                                <tr><td colSpan="8" className="kho-empty">Không tìm thấy phiếu phù hợp.</td></tr>
                            ) : pagedPhieu.map((item) => (
                                <tr key={item.id}>
                                    <td><strong>{item.maPhieu}</strong></td>
                                    <td><span className={`type-badge ${item.loaiPhieu.toLowerCase()}`}>{item.loaiPhieu}</span></td>
                                    <td>{item.kho}</td>
                                    <td>{item.nhaCungCap || "-"}</td>
                                    <td>{item.lyDo || "-"}</td>
                                    <td><span className="kho-badge con_hang">{item.trangThai}</span></td>
                                    <td>{dateTime(item.ngayTao)}</td>
                                    <td><button className="kho-view-btn" onClick={() => viewPhieu(item.id)}>Chi tiết</button></td>
                                </tr>
                            ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="kho-pagination">
                        <span>{pageSummary(safePhieuPage, phieuTotalPages, filteredPhieu.length)}</span>
                        <CompactPager page={safePhieuPage} totalPages={phieuTotalPages} onPageChange={setPhieuPage} />
                    </div>
                </section>
            )}

            {tab === "lich-su" && (
                <section className="kho-card">
                    <div className="kho-card-title">
                        <div>
                            <h2>Lịch sử biến động kho</h2>
                            <p>200 biến động gần nhất.</p>
                        </div>
                    </div>

                    <div className="kho-table-wrap">
                        <table className="kho-table">
                            <thead>
                            <tr>
                                <th>Thời gian</th>
                                <th>Loại</th>
                                <th>Mã phiếu</th>
                                <th>SKU</th>
                                <th>Sản phẩm</th>
                                <th>Thay đổi</th>
                                <th>Tồn trước</th>
                                <th>Tồn sau</th>
                            </tr>
                            </thead>
                            <tbody>
                            {bienDong.length === 0 ? (
                                <tr><td colSpan="8" className="kho-empty">Chưa có biến động.</td></tr>
                            ) : pagedMovements.map((item) => (
                                <tr key={item.id}>
                                    <td>{dateTime(item.ngayTao)}</td>
                                    <td><span className={`type-badge ${item.loaiBienDong.toLowerCase()}`}>{item.loaiBienDong}</span></td>
                                    <td>{item.maPhieu || "-"}</td>
                                    <td><strong>{item.maSku}</strong></td>
                                    <td>{item.tenSanPham} / {item.kichCo} / {item.mauSac}</td>
                                    <td className={item.soLuongThayDoi > 0 ? "stock-plus" : "stock-minus"}>
                                        {item.soLuongThayDoi > 0 ? "+" : ""}{item.soLuongThayDoi}
                                    </td>
                                    <td>{item.tonTruoc}</td>
                                    <td><strong>{item.tonSau}</strong></td>
                                </tr>
                            ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="kho-pagination">
                        <span>{pageSummary(safeMovementPage, movementTotalPages, bienDong.length)}</span>
                        <CompactPager page={safeMovementPage} totalPages={movementTotalPages} onPageChange={setMovementPage} />
                    </div>
                </section>
            )}

            {tab === "ncc" && (
                <section className="kho-card">
                    <div className="kho-card-title">
                        <div>
                            <h2>Nhà cung cấp</h2>
                            <p>Danh sách đối tác cung cấp giày.</p>
                        </div>
                        <button className="kho-btn kho-btn-primary" onClick={() => setShowNccModal(true)}>+ Thêm nhà cung cấp</button>
                    </div>

                    <div className="kho-table-wrap">
                        <table className="kho-table">
                            <thead>
                            <tr>
                                <th>Mã NCC</th>
                                <th>Tên nhà cung cấp</th>
                                <th>Số điện thoại</th>
                                <th>Email</th>
                                <th>Địa chỉ</th>
                                <th>Trạng thái</th>
                            </tr>
                            </thead>
                            <tbody>
                            {nccs.length === 0 ? (
                                <tr><td colSpan="6" className="kho-empty">Chưa có nhà cung cấp.</td></tr>
                            ) : pagedSuppliers.map((ncc) => (
                                <tr key={ncc.id}>
                                    <td><strong>{ncc.maNcc}</strong></td>
                                    <td>{ncc.tenNcc}</td>
                                    <td>{ncc.soDienThoai || "-"}</td>
                                    <td>{ncc.email || "-"}</td>
                                    <td>{ncc.diaChi || "-"}</td>
                                    <td><span className="kho-badge con_hang">{ncc.trangThai}</span></td>
                                </tr>
                            ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="kho-pagination">
                        <span>{pageSummary(safeSupplierPage, supplierTotalPages, nccs.length)}</span>
                        <CompactPager page={safeSupplierPage} totalPages={supplierTotalPages} onPageChange={setSupplierPage} />
                    </div>
                </section>
            )}

            {showPhieuModal && (
                <div className="kho-modal-overlay" onMouseDown={() => !saving && setShowPhieuModal(false)}>
                    <div className="kho-modal" onMouseDown={(e) => e.stopPropagation()}>
                        <div className="kho-modal-header">
                            <div>
                                <h2>
                                    {phieuForm.loaiPhieu === "NHAP" ? "Tạo phiếu nhập hàng" : "Kiểm kê / điều chỉnh tồn"}
                                </h2>
                                <p>Thay đổi tồn kho sẽ được ghi vào lịch sử.</p>
                            </div>
                            <button onClick={() => setShowPhieuModal(false)}>×</button>
                        </div>

                        <form onSubmit={submitPhieu}>
                            <div className="kho-form-grid">
                                <label>
                                    Loại phiếu
                                    <select value={phieuForm.loaiPhieu} onChange={(e) => setPhieuForm({ ...phieuForm, loaiPhieu: e.target.value })}>
                                        <option value="NHAP">Nhập hàng</option>
                                        <option value="DIEU_CHINH">Điều chỉnh</option>
                                    </select>
                                </label>
                                <label>
                                    Kho nhập
                                    <select value={phieuForm.khoId} onChange={(e) => setPhieuForm({ ...phieuForm, khoId: e.target.value })} required>
                                        <option value="">-- Chọn kho --</option>
                                        {khos.map((kho) => <option key={kho.id} value={kho.id}>{kho.maKho ? `${kho.maKho} - ` : ""}{kho.tenKho || kho.ten || `Kho ${kho.id}`}</option>)}
                                    </select>
                                </label>
                                {phieuForm.loaiPhieu === "NHAP" && (
                                    <label>
                                        Nhà cung cấp
                                        <select value={phieuForm.nhaCungCapId} onChange={(e) => setPhieuForm({ ...phieuForm, nhaCungCapId: e.target.value })}>
                                            <option value="">Không chọn</option>
                                            {nccs.map((ncc) => <option key={ncc.id} value={ncc.id}>{ncc.tenNcc}</option>)}
                                        </select>
                                    </label>
                                )}
                                <label>
                                    Lý do
                                    <input value={phieuForm.lyDo} onChange={(e) => setPhieuForm({ ...phieuForm, lyDo: e.target.value })} placeholder="VD: Nhập hàng đợt tháng 9" />
                                </label>
                                <label className="full">
                                    Ghi chú
                                    <textarea value={phieuForm.ghiChu} onChange={(e) => setPhieuForm({ ...phieuForm, ghiChu: e.target.value })} rows="2" />
                                </label>
                            </div>

                            {phieuForm.loaiPhieu === "NHAP" ? (
                                <section className="kho-import-builder">
                                    <div className="detail-heading">
                                        <div>
                                            <strong>Chọn mẫu giày để nhập</strong>
                                            <p>Chọn một mẫu giày, hệ thống sẽ hiển thị tất cả size và màu đang có.</p>
                                        </div>
                                    </div>
                                    <div className="kho-product-picker">
                                        <input
                                            value={productSearch}
                                            onChange={(e) => setProductSearch(e.target.value)}
                                            placeholder="Tìm tên giày, mã sản phẩm hoặc thương hiệu..."
                                        />
                                        <select value={selectedProductId} onChange={(e) => setSelectedProductId(e.target.value)}>
                                            <option value="">-- Chọn mẫu giày --</option>
                                            {importProducts.map((product) => (
                                                <option key={product.id} value={product.id}>
                                                    {product.maSanPham ? `${product.maSanPham} - ` : ""}{product.tenSanPham} ({product.variants.length} biến thể)
                                                </option>
                                            ))}
                                        </select>
                                        <button type="button" className="kho-btn kho-btn-primary" onClick={addSelectedProduct} disabled={!selectedProductId}>+ Thêm mẫu giày</button>
                                    </div>

                                    {selectedImportProducts.length === 0 ? (
                                        <div className="kho-import-empty">
                                            <strong>Chưa có mẫu giày nào được chọn</strong>
                                            <span>Chọn mẫu giày ở phía trên để tải toàn bộ biến thể size/màu.</span>
                                        </div>
                                    ) : selectedImportProducts.map((productId) => {
                                        const variants = spcts.filter((variant) => String(variant?.sanPham?.id) === String(productId));
                                        const product = variants[0]?.sanPham;
                                        if (!product) return null;
                                        return (
                                            <div className="kho-import-product" key={productId}>
                                                <div className="kho-import-product-head">
                                                    {product.hinhAnh ? <img src={anhUrl(product.hinhAnh)} alt={product.tenSanPham} onError={(e) => { e.currentTarget.style.visibility = "hidden"; }} /> : <div className="kho-import-product-placeholder">FS</div>}
                                                    <div className="kho-import-product-name">
                                                        <strong>{product.tenSanPham}</strong>
                                                        <span>{product.maSanPham || ""} · {variants.length} biến thể</span>
                                                    </div>
                                                    <button type="button" className="kho-import-remove-product" onClick={() => removeImportProduct(productId)}>Bỏ mẫu giày</button>
                                                </div>
                                                <div className="kho-import-table-wrap">
                                                    <table className="kho-import-table">
                                                        <thead><tr><th>SKU</th><th>Size</th><th>Màu</th><th>Tồn hiện tại</th><th>Số lượng nhập</th><th>Giá nhập</th></tr></thead>
                                                        <tbody>
                                                        {variants.map((variant) => {
                                                            const detailIndex = phieuForm.chiTiet.findIndex((item) => String(item.sanPhamChiTietId) === String(variant.id));
                                                            const detail = detailIndex >= 0 ? phieuForm.chiTiet[detailIndex] : null;
                                                            return (
                                                                <tr key={variant.id} className={Number(detail?.soLuong) > 0 ? "is-selected" : ""}>
                                                                    <td><strong>{variant.maSku}</strong></td>
                                                                    <td>{variant.kichCo?.tenKichCo || "-"}</td>
                                                                    <td><span className="kho-import-color">{variant.mauSac?.tenMau || "-"}</span></td>
                                                                    <td>{variant.soLuongTon ?? 0}</td>
                                                                    <td><input type="number" min="0" step="1" value={detail?.soLuong ?? 0} onChange={(e) => detailIndex >= 0 && changeDetail(detailIndex, "soLuong", e.target.value)} placeholder="0" /></td>
                                                                    <td><input type="number" min="0" step="1000" value={detail?.donGia ?? ""} onChange={(e) => detailIndex >= 0 && changeDetail(detailIndex, "donGia", e.target.value)} placeholder="Giá nhập" /></td>
                                                                </tr>
                                                            );
                                                        })}
                                                        </tbody>
                                                    </table>
                                                </div>
                                            </div>
                                        );
                                    })}
                                    <div className="kho-import-summary">
                                        <div><span>Biến thể có số lượng</span><strong>{importSummary.variants}</strong></div>
                                        <div><span>Tổng số lượng</span><strong>{importSummary.quantity.toLocaleString("vi-VN")}</strong></div>
                                        <div><span>Tạm tính</span><strong>{importSummary.total.toLocaleString("vi-VN")} đ</strong></div>
                                    </div>
                                </section>
                            ) : (
                                <>
                                    <div className="detail-heading">
                                        <strong>Chi tiết sản phẩm điều chỉnh</strong>
                                        <button type="button" onClick={addDetail}>+ Thêm dòng</button>
                                    </div>
                                    <div className="detail-list">
                                        {phieuForm.chiTiet.map((item, index) => (
                                            <div className="detail-row" key={index}>
                                                <select value={item.sanPhamChiTietId} onChange={(e) => changeDetail(index, "sanPhamChiTietId", e.target.value)} required>
                                                    <option value="">Chọn SKU</option>
                                                    {spcts.map((spct) => <option key={spct.id} value={spct.id}>{spct.maSku} - {spct.sanPham?.tenSanPham || "Sản phẩm"} - Size {spct.kichCo?.tenKichCo || "-"} - {spct.mauSac?.tenMau || "-"} (tồn: {spct.soLuongTon ?? 0})</option>)}
                                                </select>
                                                <input type="number" value={item.soLuong} onChange={(e) => changeDetail(index, "soLuong", e.target.value)} placeholder="± Số lượng" required />
                                                <button type="button" className="remove-detail" onClick={() => removeDetail(index)}>×</button>
                                            </div>
                                        ))}
                                    </div>
                                </>
                            )}

                            {phieuForm.loaiPhieu === "DIEU_CHINH" && (
                                <div className="kho-note">
                                    Điều chỉnh: nhập <strong>+10</strong> để cộng 10 đôi hoặc <strong>-10</strong> để trừ 10 đôi.
                                </div>
                            )}

                            <div className="kho-modal-actions">
                                <button type="button" className="kho-btn kho-btn-light" onClick={() => setShowPhieuModal(false)}>Hủy</button>
                                <button type="submit" className="kho-btn kho-btn-primary" disabled={saving}>
                                    {saving ? "Đang lưu..." : "Lưu phiếu"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {selectedPhieu && (
                <div className="kho-modal-overlay" onMouseDown={() => setSelectedPhieu(null)}>
                    <div className="kho-modal" onMouseDown={(e) => e.stopPropagation()}>
                        <div className="kho-modal-header">
                            <div><h2>Chi tiết phiếu {selectedPhieu.maPhieu}</h2><p>{selectedPhieu.loaiPhieu === "NHAP" ? "Phiếu nhập hàng" : selectedPhieu.loaiPhieu === "XUAT" ? "Phiếu xuất hàng" : "Phiếu điều chỉnh tồn"} · {dateTime(selectedPhieu.ngayTao)}</p></div>
                            <button onClick={() => setSelectedPhieu(null)}>×</button>
                        </div>
                        <div className="kho-detail-summary">
                            <div><small>Kho</small><strong>{selectedPhieu.kho || "-"}</strong></div>
                            <div><small>Nhà cung cấp</small><strong>{selectedPhieu.nhaCungCap || "-"}</strong></div>
                            <div><small>Trạng thái</small><strong>{selectedPhieu.trangThai || "-"}</strong></div>
                            <div><small>Lý do</small><strong>{selectedPhieu.lyDo || "-"}</strong></div>
                        </div>
                        <div className="kho-table-wrap">
                            <table className="kho-table"><thead><tr><th>SKU</th><th>Sản phẩm</th><th>Size</th><th>Màu</th><th>Số lượng</th></tr></thead>
                                <tbody>{(selectedPhieu.chiTiet || []).map((ct) => <tr key={ct.id}><td><strong>{ct.maSku}</strong></td><td>{ct.tenSanPham}</td><td>{ct.kichCo}</td><td>{ct.mauSac}</td><td className="stock-number">{ct.soLuong}</td></tr>)}</tbody>
                            </table>
                        </div>
                        {selectedPhieu.ghiChu && <p className="kho-detail-note">Ghi chú: {selectedPhieu.ghiChu}</p>}
                        <div className="kho-modal-actions"><button className="kho-btn kho-btn-light" onClick={() => setSelectedPhieu(null)}>Đóng</button></div>
                    </div>
                </div>
            )}

            {showNccModal && (
                <div className="kho-modal-overlay" onMouseDown={() => !saving && setShowNccModal(false)}>
                    <div className="kho-modal small" onMouseDown={(e) => e.stopPropagation()}>
                        <div className="kho-modal-header">
                            <div>
                                <h2>Thêm nhà cung cấp</h2>
                                <p>Thông tin dùng cho phiếu nhập kho.</p>
                            </div>
                            <button onClick={() => setShowNccModal(false)}>×</button>
                        </div>

                        <form onSubmit={submitNcc}>
                            <div className="kho-form-grid">
                                <label>
                                    Mã NCC
                                    <input value={nccForm.maNcc} onChange={(e) => setNccForm({ ...nccForm, maNcc: e.target.value })} placeholder="NCC003" />
                                </label>
                                <label>
                                    Tên nhà cung cấp
                                    <input value={nccForm.tenNcc} onChange={(e) => setNccForm({ ...nccForm, tenNcc: e.target.value })} required />
                                </label>
                                <label>
                                    Số điện thoại
                                    <input value={nccForm.soDienThoai} onChange={(e) => setNccForm({ ...nccForm, soDienThoai: e.target.value })} />
                                </label>
                                <label>
                                    Email
                                    <input value={nccForm.email} onChange={(e) => setNccForm({ ...nccForm, email: e.target.value })} type="email" />
                                </label>
                                <label className="full">
                                    Địa chỉ
                                    <input value={nccForm.diaChi} onChange={(e) => setNccForm({ ...nccForm, diaChi: e.target.value })} />
                                </label>
                            </div>

                            <div className="kho-modal-actions">
                                <button type="button" className="kho-btn kho-btn-light" onClick={() => setShowNccModal(false)}>Hủy</button>
                                <button type="submit" className="kho-btn kho-btn-primary" disabled={saving}>
                                    {saving ? "Đang lưu..." : "Lưu nhà cung cấp"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
}
