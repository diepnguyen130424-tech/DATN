/* eslint-disable react-hooks/set-state-in-effect, no-empty */
import { useEffect, useMemo, useRef, useState } from "react";
import { anhUrl } from "./CatalogCrud";
import "./AdminKhuyenMai.css";

const API = "http://localhost:8080/api";
const CACHE_KEY = "admin_khuyen_mai_cache";

// Dùng chung cache sản phẩm với App.jsx ("fshop:products-v2") để luôn là dữ liệu mới.
const PRODUCTS_CACHE_KEY = "fshop:products-v2";
// Cache cũ của trang khuyến mãi (dữ liệu sản phẩm cũ) -> xóa đi.
const OLD_PROMO_CACHE_KEYS = ["fshop:promo:products", "fshop:promo:variants"];

const isHoatDong = (t) => t === "HOAT_DONG" || t === "ACTIVE";
const isVariantHoatDong = (v) =>
    isHoatDong(v?.trangThai) && isHoatDong(v?.mauSac?.trangThai) && isHoatDong(v?.kichCo?.trangThai);

// Chỉ giữ sản phẩm + biến thể đang hoạt động (giống App.jsx), bỏ hết dữ liệu cũ/ngừng.
function cleanProducts(list) {
    return (Array.isArray(list) ? list : [])
        .filter((p) => isHoatDong(p?.trangThai))
        .map((p) => ({ ...p, chiTiets: (Array.isArray(p.chiTiets) ? p.chiTiets : []).filter(isVariantHoatDong) }));
}

function readSharedProducts() {
    try {
        const raw = localStorage.getItem(PRODUCTS_CACHE_KEY) ?? sessionStorage.getItem(PRODUCTS_CACHE_KEY);
        if (!raw) return [];
        const entry = JSON.parse(raw);
        return cleanProducts(entry?.data);
    } catch { return []; }
}

function writeSharedProducts(list) {
    try { localStorage.setItem(PRODUCTS_CACHE_KEY, JSON.stringify({ time: Date.now(), data: list })); } catch { /* optional */ }
}

function buildVariantMap(products) {
    const map = {};
    products.forEach((p) => { map[String(p.id)] = Array.isArray(p.chiTiets) ? p.chiTiets : []; });
    return map;
}

function layAnhSp(sp) {
    const variants = Array.isArray(sp?.chiTiets) ? sp.chiTiets : [];
    const raw = sp?.hinhAnh || sp?.anh || sp?.urlAnh || sp?.hinhAnhSanPham
        || variants.map((v) => v?.hinhAnh || v?.anh || v?.urlAnh || v?.hinhAnhSanPham).find(Boolean);
    const text = String(raw || "").trim();
    return text ? anhUrl(text) : "";
}

const EMPTY_FORM = {
    tenChuongTrinh: "",
    loaiGiam: "PHAN_TRAM",
    giaTriGiam: "",
    ngayBatDau: "",
    ngayKetThuc: "",
    trangThai: "HOAT_DONG",
};

function formatGia(gia) {
    if (!gia && gia !== 0) return "—";
    return Number(gia).toLocaleString("vi-VN") + "đ";
}

function formatDate(str) {
    if (!str) return "—";
    try { return new Date(str).toLocaleDateString("vi-VN"); } catch { return str; }
}

// Cờ bật / tắt thủ công (cột "Hoạt động" + công tắc)
const TT_BAT = "HOAT_DONG";
const TT_TAT = "NGUNG_HOAT_DONG";

function isBat(item) {
    return item?.trangThai !== TT_TAT && item?.trangThai !== "HET_HAN";
}

// Trạng thái theo thời gian (cột "Trạng thái"): sắp diễn ra / đang diễn ra / đã kết thúc
function getTrangThaiThoiGian(item) {
    const now = new Date();
    if (item?.ngayBatDau) {
        const bd = new Date(item.ngayBatDau);
        if (!Number.isNaN(bd.getTime()) && now < bd) return "SAP_DIEN_RA";
    }
    if (item?.ngayKetThuc) {
        const kt = new Date(item.ngayKetThuc);
        if (!Number.isNaN(kt.getTime())) {
            const hetHan = new Date(kt);
            hetHan.setHours(23, 59, 59, 999);
            if (now > hetHan) return "DA_KET_THUC";
        }
    }
    return "DANG_DIEN_RA";
}

const THOI_GIAN_LABEL = {
    SAP_DIEN_RA: "Sắp diễn ra",
    DANG_DIEN_RA: "Đang diễn ra",
    DA_KET_THUC: "Đã kết thúc",
};

function getPageNumbers(current, total) {
    if (total <= 7) return Array.from({ length: total }, (_, i) => i + 1);
    const pages = [1];
    const from = Math.max(2, current - 1);
    const to = Math.min(total - 1, current + 1);
    if (from > 2) pages.push("...");
    for (let i = from; i <= to; i++) pages.push(i);
    if (to < total - 1) pages.push("...");
    pages.push(total);
    return pages;
}

// Bỏ dấu tiếng Việt để tìm kiếm "giay" vẫn ra "Giày"
function boDau(str) {
    return String(str || "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d");
}

function readCache() {
    try {
        const raw = sessionStorage.getItem(CACHE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw);
        return parsed.data;
    } catch { return null; }
}

function writeCache(data) {
    try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ data, time: Date.now() })); } catch {}
}

function SortIcon({ active, direction }) {
    if (!active) {
        return <span style={{ opacity: 0.3, marginLeft: 4 }}>↕</span>;
    }
    return <span style={{ marginLeft: 4 }}>{direction === "asc" ? "↑" : "↓"}</span>;
}

export default function AdminKhuyenMai() {
    const [danhSach, setDanhSach] = useState(() => readCache() || []);
    const [loading, setLoading] = useState(() => !readCache());
    const [error, setError] = useState("");

    const [view, setView] = useState("list"); // "list" | "form"
    const [editing, setEditing] = useState(null);
    const [form, setForm] = useState(EMPTY_FORM);
    const [saving, setSaving] = useState(false);
    const [formError, setFormError] = useState("");
    const [showConfirm, setShowConfirm] = useState(false);

    const [sanPhamList, setSanPhamList] = useState(() => readSharedProducts());
    const [activeSanPhamIds, setActiveSanPhamIds] = useState([]);
    const [bienTheTheoSanPham, setBienTheTheoSanPham] = useState(() => buildVariantMap(readSharedProducts()));
    const [selectedBienTheIds, setSelectedBienTheIds] = useState([]);

    // Tìm kiếm / lọc sản phẩm trong trang thêm - sửa
    const [spSearch, setSpSearch] = useState("");
    const [spBrand, setSpBrand] = useState("TAT_CA");
    const [onlySelected, setOnlySelected] = useState(false);

    const [search, setSearch] = useState("");
    const [filterTrangThai, setFilterTrangThai] = useState("TAT_CA");
    const [filterHoatDong, setFilterHoatDong] = useState("TAT_CA");
    const [togglingId, setTogglingId] = useState(null);
    const [filterStartDate, setFilterStartDate] = useState("");
    const [filterEndDate, setFilterEndDate] = useState("");

    // ⭐ STATE CHO SẮP XẾP
    const [sortConfig, setSortConfig] = useState({ key: 'id', direction: 'desc' });

    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 5;

    const abortRef = useRef(null);
    const isMountedRef = useRef(true);

    useEffect(() => {
        isMountedRef.current = true;
        return () => { isMountedRef.current = false; if (abortRef.current) abortRef.current.abort(); };
    }, []);

    const loadDanhSach = async (background = false) => {
        if (abortRef.current) abortRef.current.abort();
        const controller = new AbortController();
        abortRef.current = controller;

        try {
            if (!background) {
                const cached = readCache();
                if (!cached || cached.length === 0) setLoading(true);
                setError("");
            }
            const timeoutId = setTimeout(() => controller.abort(), 12000);
            const res = await fetch(`${API}/chuong-trinh-giam-gia`, { signal: controller.signal });
            clearTimeout(timeoutId);

            if (!isMountedRef.current) return;
            if (!res.ok) throw new Error(`Lỗi ${res.status}`);

            const data = await res.json();
            if (!isMountedRef.current) return;

            const list = Array.isArray(data) ? data : [];
            setDanhSach(list);
            writeCache(list);
            setError("");
        } catch (err) {
            if (err.name === "AbortError") return;
            if (!isMountedRef.current) return;
            if (!background) {
                const cached = readCache();
                if (cached && cached.length > 0) setDanhSach(cached);
                else setError(err.message);
            }
        } finally {
            if (isMountedRef.current) setLoading(false);
        }
    };

    useEffect(() => {
        // Xóa dữ liệu sản phẩm cũ của trang khuyến mãi
        try { OLD_PROMO_CACHE_KEYS.forEach((k) => { sessionStorage.removeItem(k); localStorage.removeItem(k); }); } catch { /* optional */ }

        let cancelled = false;
        const apply = (raw) => {
            if (cancelled) return;
            const products = cleanProducts(raw);
            setSanPhamList(products);
            setBienTheTheoSanPham(buildVariantMap(products));
            const validIds = new Set(products.flatMap((p) => p.chiTiets.map((v) => v.id)));
            setSelectedBienTheIds((old) => old.filter((id) => validIds.has(id)));
            setActiveSanPhamIds((old) => old.filter((id) => products.some((p) => String(p.id) === id)));
            writeSharedProducts(raw);
        };
        const loadProductsAndVariants = async () => {
            try {
                // Giống App.jsx: ưu tiên 1 request trả sản phẩm + biến thể
                const fast = await fetch(`${API}/san-pham/kem-bien-the`, { cache: "no-store" });
                if (fast.ok) {
                    const data = await fast.json();
                    if (Array.isArray(data)) {
                        apply(data.map((p) => ({ ...p, chiTiets: Array.isArray(p.chiTiets) ? p.chiTiets : [] })));
                        return;
                    }
                }
            } catch (e) { console.warn("Đường tải nhanh lỗi, dùng đường cũ:", e); }
            try {
                // Dự phòng: 2 request rồi ghép
                const [pRes, vRes] = await Promise.all([
                    fetch(`${API}/san-pham`, { cache: "no-store" }),
                    fetch(`${API}/san-pham-chi-tiet`, { cache: "no-store" }),
                ]);
                if (!pRes.ok) throw new Error("Không tải được sản phẩm áp dụng khuyến mãi");
                const products = await pRes.json();
                const variants = vRes.ok ? await vRes.json() : [];
                const byProduct = new Map();
                (Array.isArray(variants) ? variants : []).forEach((v) => {
                    const id = v?.sanPham?.id;
                    if (id == null) return;
                    const key = String(id);
                    if (!byProduct.has(key)) byProduct.set(key, []);
                    byProduct.get(key).push(v);
                });
                apply((Array.isArray(products) ? products : []).map((p) => ({ ...p, chiTiets: byProduct.get(String(p.id)) || [] })));
            } catch (error) { console.warn("Không thể đồng bộ danh sách sản phẩm khuyến mãi:", error); }
        };
        void loadProductsAndVariants();
        return () => { cancelled = true; };
    }, []);

    useEffect(() => { void loadDanhSach(); }, []);

    const openCreate = () => {
        setEditing(null);
        setForm(EMPTY_FORM);
        setActiveSanPhamIds([]);
        setSelectedBienTheIds([]);
        setFormError("");
        resetProductFilters();
        setView("form");
        window.scrollTo({ top: 0 });
    };

    const openEdit = (v) => {
        setEditing(v);
        setForm({
            tenChuongTrinh: v.tenChuongTrinh || "",
            loaiGiam: v.loaiGiam || "PHAN_TRAM",
            giaTriGiam: v.giaTriGiam ?? "",
            ngayBatDau: v.ngayBatDau ? v.ngayBatDau.slice(0, 16) : "",
            ngayKetThuc: v.ngayKetThuc ? v.ngayKetThuc.slice(0, 16) : "",
            trangThai: isBat(v) ? TT_BAT : TT_TAT,
        });

        const btIds = (v.bienThes || []).map((x) => x.sanPhamChiTietId);
        setSelectedBienTheIds(btIds);

        const uniqueSpIds = [...new Set((v.bienThes || []).map(x => String(x.sanPhamId)))];
        setActiveSanPhamIds(uniqueSpIds);

        setFormError("");
        resetProductFilters();
        setView("form");
        window.scrollTo({ top: 0 });
    };

    const resetProductFilters = () => {
        setSpSearch("");
        setSpBrand("TAT_CA");
        setOnlySelected(false);
    };

    const closeModal = () => {
        if (saving) return;
        setView("list");
        setEditing(null);
        setForm(EMPTY_FORM);
        setActiveSanPhamIds([]);
        setSelectedBienTheIds([]);
        setFormError("");
    };

    const handleChange = (field, value) => {
        setForm((old) => ({ ...old, [field]: value }));
    };

    const validate = () => {
        if (!form.tenChuongTrinh.trim()) return "Vui lòng nhập tên chương trình";
        if (!form.giaTriGiam || Number(form.giaTriGiam) <= 0) return "Giá trị giảm phải lớn hơn 0";
        if (form.loaiGiam === "PHAN_TRAM" && Number(form.giaTriGiam) > 60)
            return "Giảm % không được vượt quá 60%";
        if (!form.ngayBatDau) return "Vui lòng chọn ngày bắt đầu";
        if (!form.ngayKetThuc) return "Vui lòng chọn ngày kết thúc";
        if (new Date(form.ngayBatDau) >= new Date(form.ngayKetThuc))
            return "Ngày kết thúc phải sau ngày bắt đầu";
        if (selectedBienTheIds.length === 0)
            return "Vui lòng chọn ít nhất 1 biến thể sản phẩm";
        return "";
    };

    // Bấm "Tạo mới / Cập nhật": kiểm tra hợp lệ rồi mở hộp thoại xác nhận
    const handleAskSave = () => {
        const err = validate();
        if (err) { setFormError(err); return; }
        setFormError("");
        setShowConfirm(true);
    };

    const handleSave = async () => {
        setShowConfirm(false);
        const err = validate();
        if (err) { setFormError(err); return; }

        setSaving(true);
        setFormError("");

        try {
            const body = {
                tenChuongTrinh: form.tenChuongTrinh.trim(),
                loaiGiam: form.loaiGiam,
                giaTriGiam: Number(form.giaTriGiam),
                giamToiDa: null,
                ngayBatDau: form.ngayBatDau + ":00",
                ngayKetThuc: form.ngayKetThuc + ":00",
                trangThai: form.trangThai,
                phamViApDung: "BIEN_THE",
                bienTheIds: selectedBienTheIds,
                thuongHieuId: null,
                sanPhamIds: null,
            };

            const url = editing ? `${API}/chuong-trinh-giam-gia/${editing.id}` : `${API}/chuong-trinh-giam-gia`;
            const method = editing ? "PUT" : "POST";

            const res = await fetch(url, {
                method,
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });

            if (!res.ok) {
                const text = await res.text();
                let msg = "Lưu thất bại";
                try { const j = JSON.parse(text); msg = j.message || msg; } catch { msg = text || msg; }
                throw new Error(msg);
            }

            const savedData = await res.json();
            let newList;
            if (editing) {
                newList = danhSach.map((item) => item.id === savedData.id ? savedData : item);
            } else {
                newList = [savedData, ...danhSach];
            }

            setDanhSach(newList);
            writeCache(newList);
            closeModal();
            setTimeout(() => loadDanhSach(true), 500);
        } catch (err) {
            setFormError(err.message);
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (v) => {
        if (!window.confirm(`Xóa chương trình "${v.tenChuongTrinh}"?`)) return;
        const oldList = danhSach;
        const newList = danhSach.filter((item) => item.id !== v.id);
        setDanhSach(newList);
        writeCache(newList);
        try {
            const res = await fetch(`${API}/chuong-trinh-giam-gia/${v.id}`, { method: "DELETE" });
            if (!res.ok) throw new Error("Xóa thất bại");
            setTimeout(() => loadDanhSach(true), 400);
        } catch (err) {
            setDanhSach(oldList);
            writeCache(oldList);
            alert(err.message);
        }
    };

    // ===== Chọn sản phẩm / biến thể =====
    const toggleSanPham = (id) => {
        const key = String(id);
        const dangChon = activeSanPhamIds.includes(key);
        if (dangChon) {
            // Bỏ chọn sản phẩm => bỏ luôn các biến thể của nó để không bị "chọn ngầm"
            const ids = (bienTheTheoSanPham[key] || []).map((b) => b.id);
            if (ids.length) setSelectedBienTheIds((p) => p.filter((x) => !ids.includes(x)));
            setActiveSanPhamIds((p) => p.filter((x) => x !== key));
        } else {
            setActiveSanPhamIds((p) => [...p, key]);
        }
    };

    const selectAllVisible = () => {
        const ids = filteredSanPham.map((s) => String(s.id));
        setActiveSanPhamIds((p) => [...new Set([...p, ...ids])]);
    };

    const clearAllSelected = () => {
        setActiveSanPhamIds([]);
        setSelectedBienTheIds([]);
    };

    const toggleBienThe = (id) => {
        setSelectedBienTheIds((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));
    };

    const setAllVariantsOf = (variants, checked) => {
        const ids = variants.map((v) => v.id);
        setSelectedBienTheIds((p) =>
            checked ? [...new Set([...p, ...ids])] : p.filter((x) => !ids.includes(x))
        );
    };

    // ===== Bật / tắt chương trình bằng công tắc =====
    const handleToggle = async (v) => {
        if (togglingId === v.id) return;
        const trangThaiMoi = isBat(v) ? TT_TAT : TT_BAT;
        const oldList = danhSach;
        const optimistic = danhSach.map((i) => (i.id === v.id ? { ...i, trangThai: trangThaiMoi } : i));
        setDanhSach(optimistic);
        writeCache(optimistic);
        setTogglingId(v.id);

        try {
            const body = {
                tenChuongTrinh: v.tenChuongTrinh,
                loaiGiam: v.loaiGiam,
                giaTriGiam: Number(v.giaTriGiam),
                giamToiDa: null,
                ngayBatDau: String(v.ngayBatDau).slice(0, 16) + ":00",
                ngayKetThuc: String(v.ngayKetThuc).slice(0, 16) + ":00",
                trangThai: trangThaiMoi,
                phamViApDung: "BIEN_THE",
                bienTheIds: (v.bienThes || []).map((x) => x.sanPhamChiTietId),
                thuongHieuId: null,
                sanPhamIds: null,
            };
            const res = await fetch(`${API}/chuong-trinh-giam-gia/${v.id}`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            if (!res.ok) {
                const text = await res.text();
                let msg = "Cập nhật trạng thái thất bại";
                try { const j = JSON.parse(text); msg = j.message || msg; } catch { msg = text || msg; }
                throw new Error(msg);
            }
            try {
                const saved = await res.json();
                if (saved && saved.id === v.id) {
                    const merged = optimistic.map((i) => (i.id === v.id ? saved : i));
                    setDanhSach(merged);
                    writeCache(merged);
                }
            } catch {}
            setTimeout(() => loadDanhSach(true), 400);
        } catch (err) {
            setDanhSach(oldList);
            writeCache(oldList);
            alert(err.message);
        } finally {
            setTogglingId(null);
        }
    };

    // ⭐ HÀM XỬ LÝ CLICK SẮP XẾP
    const requestSort = (key) => {
        let direction = 'asc';
        if (sortConfig.key === key && sortConfig.direction === 'asc') {
            direction = 'desc';
        }
        setSortConfig({ key, direction });
    };

    // ⭐ LOGIC FILTER VÀ SẮP XẾP
    const filtered = danhSach
        .filter((v) => {
            const kw = search.trim().toLowerCase();
            const matchKw = !kw || v.tenChuongTrinh?.toLowerCase().includes(kw);
            const matchTT = filterTrangThai === "TAT_CA" || getTrangThaiThoiGian(v) === filterTrangThai;
            const matchHD = filterHoatDong === "TAT_CA" || (filterHoatDong === "BAT" ? isBat(v) : !isBat(v));
            let matchTime = true;
            if (v.ngayBatDau) {
                const vDate = new Date(v.ngayBatDau).setHours(0, 0, 0, 0);
                if (filterStartDate) {
                    const fStart = new Date(filterStartDate).setHours(0, 0, 0, 0);
                    if (vDate < fStart) matchTime = false;
                }
                if (filterEndDate) {
                    const fEnd = new Date(filterEndDate).setHours(23, 59, 59, 999);
                    if (vDate > fEnd) matchTime = false;
                }
            } else if (filterStartDate || filterEndDate) {
                matchTime = false;
            }
            return matchKw && matchTT && matchHD && matchTime;
        })
        // ⭐ SẮP XẾP THEO CẤU HÌNH (MẶC ĐỊNH ID GIẢM DẦN)
        .sort((a, b) => {
            if (sortConfig.key === 'id') {
                return sortConfig.direction === 'asc' ? a.id - b.id : b.id - a.id;
            }
            if (sortConfig.key === 'tenChuongTrinh') {
                const valA = a.tenChuongTrinh || "";
                const valB = b.tenChuongTrinh || "";
                if (valA < valB) return sortConfig.direction === 'asc' ? -1 : 1;
                if (valA > valB) return sortConfig.direction === 'asc' ? 1 : -1;
                return 0;
            }
            return 0;
        });

    const totalPages = Math.max(1, Math.ceil(filtered.length / itemsPerPage));

    useEffect(() => { setCurrentPage(1); }, [search, filterTrangThai, filterHoatDong, filterStartDate, filterEndDate, sortConfig]);
    useEffect(() => { setCurrentPage((page) => Math.min(page, totalPages)); }, [totalPages]);

    const currentItems = filtered.slice((currentPage - 1) * itemsPerPage, currentPage * itemsPerPage);
    const showSkeleton = loading && danhSach.length === 0;

    // ===== Danh sách sản phẩm sau khi tìm kiếm / lọc =====
    const brandOptions = useMemo(
        () => [...new Set(sanPhamList.map((sp) => sp.thuongHieu?.tenThuongHieu).filter(Boolean))].sort(),
        [sanPhamList]
    );

    const filteredSanPham = useMemo(() => {
        const kw = boDau(spSearch.trim());
        return sanPhamList.filter((sp) => {
            const brand = sp.thuongHieu?.tenThuongHieu || "";
            if (spBrand !== "TAT_CA" && brand !== spBrand) return false;
            if (onlySelected && !activeSanPhamIds.includes(String(sp.id))) return false;
            if (!kw) return true;
            return boDau(`${sp.tenSanPham || ""} ${brand} ${sp.maSanPham || ""}`).includes(kw);
        });
    }, [sanPhamList, spSearch, spBrand, onlySelected, activeSanPhamIds]);

    // ===== TRANG THÊM / SỬA (thay cho modal) =====
    if (view === "form") {
        return (
            <div className="km-container km-form-page">
                <div className="km-page-top">
                    <button className="km-btn-back" onClick={closeModal} disabled={saving}>
                        ← Quay lại danh sách
                    </button>
                    <div className="km-eyebrow">
                        Quản lý / Khuyến mãi / {editing ? "Sửa" : "Thêm mới"}
                    </div>
                    <h1 className="km-title">
                        {editing ? `Sửa chương trình #${editing.id}` : "Thêm chương trình khuyến mãi"}
                    </h1>
                </div>

                <div className="km-form-layout">
                    {/* ----- CỘT TRÁI: THÔNG TIN CHƯƠNG TRÌNH ----- */}
                    <section className="km-panel km-panel-info">
                        <h2 className="km-panel-title">Thông tin chương trình</h2>

                        <div className="km-form-stack">
                            <div className="km-form-group">
                                <label className="km-label">Tên chương trình *</label>
                                <input className="km-input-base" value={form.tenChuongTrinh} onChange={(e) => handleChange("tenChuongTrinh", e.target.value)} placeholder="VD: Giảm 50% giày Nike" />
                            </div>

                            <div className="km-form-row">
                                <div className="km-form-group">
                                    <label className="km-label">Loại giảm</label>
                                    <select className="km-input-base" value={form.loaiGiam} onChange={(e) => handleChange("loaiGiam", e.target.value)}>
                                        <option value="PHAN_TRAM">Phần trăm (%)</option>
                                        <option value="SO_TIEN">Số tiền (đ)</option>
                                    </select>
                                </div>
                                <div className="km-form-group">
                                    <label className="km-label">Giá trị giảm *</label>
                                    <input className="km-input-base" type="number" value={form.giaTriGiam} onChange={(e) => handleChange("giaTriGiam", e.target.value)} placeholder={form.loaiGiam === "PHAN_TRAM" ? "VD: 50 (Tối đa 60)" : "VD: 100000"} max={form.loaiGiam === "PHAN_TRAM" ? 60 : undefined} />
                                </div>
                            </div>


                            <div className="km-form-group">
                                <label className="km-label">Ngày bắt đầu *</label>
                                <input className="km-input-base" type="datetime-local" value={form.ngayBatDau} onChange={(e) => handleChange("ngayBatDau", e.target.value)} style={{ colorScheme: "light dark" }} />
                            </div>

                            <div className="km-form-group">
                                <label className="km-label">Ngày kết thúc *</label>
                                <input className="km-input-base" type="datetime-local" value={form.ngayKetThuc} onChange={(e) => handleChange("ngayKetThuc", e.target.value)} style={{ colorScheme: "light dark" }} />
                            </div>

                            <div className="km-form-group">
                                <label className="km-label">Trạng thái</label>
                                <select className="km-input-base" value={form.trangThai} onChange={(e) => handleChange("trangThai", e.target.value)}>
                                    <option value="HOAT_DONG">Hoạt động</option>
                                    <option value="NGUNG_HOAT_DONG">Không hoạt động</option>
                                </select>
                            </div>
                        </div>
                    </section>

                    {/* ----- CỘT PHẢI: SẢN PHẨM & BIẾN THỂ ----- */}
                    <section className="km-panel km-panel-products">
                        <div className="km-panel-head">
                            <div>
                                <h2 className="km-panel-title">Sản phẩm & biến thể *</h2>
                                <p className="km-hint">Bấm vào sản phẩm để mở danh sách biến thể, sau đó chọn biến thể được giảm giá.</p>
                            </div>
                            <div className="km-selected-summary">
                                <strong>{activeSanPhamIds.length}</strong> sản phẩm ·{" "}
                                <strong>{selectedBienTheIds.length}</strong> biến thể
                            </div>
                        </div>

                        {/* THANH TÌM KIẾM */}
                        <div className="km-product-toolbar">
                            <div className="km-search-wrap">
                                <input
                                    className="km-input-base km-search-input"
                                    type="search"
                                    placeholder="Tìm sản phẩm theo tên, thương hiệu, mã..."
                                    value={spSearch}
                                    onChange={(e) => setSpSearch(e.target.value)}
                                />
                                {spSearch && (
                                    <button className="km-search-clear" onClick={() => setSpSearch("")} aria-label="Xóa tìm kiếm">✕</button>
                                )}
                            </div>
                            <select className="km-input-base km-toolbar-select" value={spBrand} onChange={(e) => setSpBrand(e.target.value)}>
                                <option value="TAT_CA">Tất cả thương hiệu</option>
                                {brandOptions.map((b) => <option key={b} value={b}>{b}</option>)}
                            </select>
                            <label className="km-check-inline">
                                <input type="checkbox" checked={onlySelected} onChange={(e) => setOnlySelected(e.target.checked)} />
                                Chỉ hiện đã chọn
                            </label>
                        </div>

                        <div className="km-product-actions">
                            <span className="km-hint">Hiển thị {filteredSanPham.length} / {sanPhamList.length} sản phẩm</span>
                            <div>
                                <button type="button" className="km-link-btn" onClick={selectAllVisible} disabled={filteredSanPham.length === 0}>
                                    Chọn tất cả đang hiển thị
                                </button>
                                <button type="button" className="km-link-btn km-link-danger" onClick={clearAllSelected} disabled={activeSanPhamIds.length === 0}>
                                    Bỏ chọn tất cả
                                </button>
                            </div>
                        </div>

                        {/* LƯỚI SẢN PHẨM */}
                        <div className="km-product-grid">
                            {filteredSanPham.map((sp) => {
                                const key = String(sp.id);
                                const isActive = activeSanPhamIds.includes(key);
                                const variants = bienTheTheoSanPham[key] || [];
                                const soChon = variants.filter((b) => selectedBienTheIds.includes(b.id)).length;
                                const img = layAnhSp(sp);

                                return (
                                    <div
                                        key={sp.id}
                                        className={`km-product-card ${isActive ? "active" : ""}`}
                                        onClick={() => toggleSanPham(sp.id)}
                                    >
                                        <div className="km-product-img-wrapper">
                                            {img ? (
                                                <img
                                                    src={img}
                                                    alt={sp.tenSanPham}
                                                    className="km-product-img"
                                                    loading="lazy"
                                                    onError={(e) => { e.currentTarget.style.display = "none"; }}
                                                />
                                            ) : (
                                                <div className="km-product-noimg">Chưa có ảnh</div>
                                            )}
                                            {soChon > 0 && <div className="km-product-check">{soChon}</div>}
                                        </div>
                                        <div className="km-product-info">
                                            <div className="km-product-name" title={sp.tenSanPham}>{sp.tenSanPham}</div>
                                            <div className="km-product-brand">{sp.thuongHieu?.tenThuongHieu || "N/A"}</div>
                                        </div>
                                    </div>
                                );
                            })}

                            {filteredSanPham.length === 0 && (
                                <div className="km-empty-products">
                                    {sanPhamList.length === 0
                                        ? "Chưa có sản phẩm nào."
                                        : "Không tìm thấy sản phẩm phù hợp. Thử đổi từ khóa hoặc bỏ lọc thương hiệu."}
                                </div>
                            )}
                        </div>

                        {/* BIẾN THỂ THEO TỪNG SẢN PHẨM */}
                        {activeSanPhamIds.length > 0 && (
                            <div className="km-variant-wrapper">
                                <h3 className="km-subsection-title">Chọn biến thể</h3>
                                {activeSanPhamIds.map((spId) => {
                                    const sp = sanPhamList.find((s) => String(s.id) === spId);
                                    const variants = bienTheTheoSanPham[spId];
                                    if (!sp) return null;

                                    const soLuongDaChon = variants
                                        ? variants.filter((v) => selectedBienTheIds.includes(v.id)).length
                                        : 0;
                                    const tatCaDaChon = !!variants && variants.length > 0 && soLuongDaChon === variants.length;

                                    return (
                                        <div key={spId} className="km-variant-group">
                                            <div className="km-variant-group-header">
                                                <span className="km-variant-group-title">{sp.tenSanPham}</span>
                                                <div className="km-variant-group-tools">
                                                    {variants && variants.length > 0 && (
                                                        <button type="button" className="km-link-btn" onClick={() => setAllVariantsOf(variants, !tatCaDaChon)}>
                                                            {tatCaDaChon ? "Bỏ chọn hết" : "Chọn hết"}
                                                        </button>
                                                    )}
                                                    <span className="km-variant-group-count">{soLuongDaChon} đã chọn</span>
                                                </div>
                                            </div>

                                            <div className="km-variant-container">
                                                {!variants ? (
                                                    <span className="km-hint">Đang tải biến thể...</span>
                                                ) : variants.length === 0 ? (
                                                    <span className="km-hint">Sản phẩm này chưa có biến thể.</span>
                                                ) : (
                                                    variants.map((bt) => {
                                                        const checked = selectedBienTheIds.includes(bt.id);
                                                        return (
                                                            <div
                                                                key={bt.id}
                                                                className={`km-variant-pill ${checked ? "active" : ""}`}
                                                                onClick={() => toggleBienThe(bt.id)}
                                                            >
                                                                <span className="km-variant-color">{bt.mauSac?.tenMau || "?"}</span>
                                                                <span className="km-variant-size">Size {bt.kichCo?.tenKichCo || "?"}</span>
                                                                {bt.maSku && <span className="km-variant-sku">({bt.maSku})</span>}
                                                            </div>
                                                        );
                                                    })
                                                )}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </section>
                </div>

                {/* THANH THAO TÁC DÍNH Ở CUỐI TRANG */}
                <div className="km-action-bar">
                    <div className="km-action-bar-inner">
                        <div className="km-action-error">{formError}</div>
                        <button className="km-btn-cancel" onClick={closeModal} disabled={saving}>Hủy</button>
                        <button className="km-btn-save" onClick={handleAskSave} disabled={saving}>
                            {saving ? "Đang lưu..." : editing ? "Cập nhật" : "Tạo mới"}
                        </button>
                    </div>
                </div>

                {showConfirm && (
                    <div className="km-confirm-overlay" onClick={() => setShowConfirm(false)}>
                        <div className="km-confirm-box" role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}>
                            <h3 className="km-confirm-title">{editing ? "Xác nhận cập nhật" : "Xác nhận tạo mới"}</h3>
                            <p className="km-confirm-text">
                                Bạn có chắc muốn {editing ? "cập nhật" : "tạo"} chương trình <strong>{form.tenChuongTrinh.trim()}</strong>
                                {" "}áp dụng cho <strong>{selectedBienTheIds.length}</strong> biến thể?
                            </p>
                            <div className="km-confirm-actions">
                                <button className="km-btn-cancel" onClick={() => setShowConfirm(false)}>Kiểm tra lại</button>
                                <button className="km-btn-save" onClick={handleSave} autoFocus>
                                    {editing ? "Xác nhận cập nhật" : "Xác nhận tạo"}
                                </button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        );
    }

    return (
        <div className="km-container">
            {/* HEADER */}
            <div className="km-header">
                <div>
                    <div className="km-eyebrow">Quản lý / Khuyến mãi</div>
                    <h1 className="km-title">Quản lý Khuyến mãi</h1>
                    <p className="km-subtitle">Quản lý các chương trình giảm giá của cửa hàng.</p>
                </div>
                <button className="km-btn-add" onClick={openCreate}>
                    + Thêm chương trình
                </button>
            </div>

            {/* BỘ LỌC */}
            <div className="km-filters">
                <input className="km-input-base km-filter-search" placeholder="Tìm theo tên chương trình..." value={search} onChange={(e) => setSearch(e.target.value)} />
                <select className="km-input-base km-filter-select" value={filterTrangThai} onChange={(e) => setFilterTrangThai(e.target.value)}>
                    <option value="TAT_CA">Tất cả trạng thái</option>
                    <option value="SAP_DIEN_RA">Sắp diễn ra</option>
                    <option value="DANG_DIEN_RA">Đang diễn ra</option>
                    <option value="DA_KET_THUC">Đã kết thúc</option>
                </select>
                <select className="km-input-base km-filter-select" value={filterHoatDong} onChange={(e) => setFilterHoatDong(e.target.value)}>
                    <option value="TAT_CA">Tất cả hoạt động</option>
                    <option value="BAT">Hoạt động</option>
                    <option value="TAT">Không hoạt động</option>
                </select>
                <div className="km-date-group">
                    <span>Từ:</span>
                    <input type="date" className="km-date-input" value={filterStartDate} onChange={(e) => setFilterStartDate(e.target.value)} />
                    <span>|</span>
                    <span>Đến:</span>
                    <input type="date" className="km-date-input" value={filterEndDate} onChange={(e) => setFilterEndDate(e.target.value)} />
                </div>
            </div>

            {/* BẢNG DỮ LIỆU */}
            {showSkeleton && <div className="km-table-wrapper" style={{ padding: 20 }}><p style={{ color: "var(--text-muted)" }}>Đang tải dữ liệu...</p></div>}

            {!showSkeleton && error && danhSach.length === 0 && (
                <div className="km-table-wrapper" style={{ color: "var(--badge-danger-text)", padding: 20 }}><h3>Lỗi</h3><p>{error}</p></div>
            )}

            {!showSkeleton && danhSach.length > 0 && (
                <div className="km-table-wrapper">
                    <div className="km-table-head">
                        <h2>Danh sách chương trình</h2>
                        <span>{filtered.length} chương trình</span>
                    </div>
                    <div className="km-table-scroll">
                        <table className="km-table">
                            <thead>
                            <tr>
                                <th onClick={() => requestSort('id')} style={{ cursor: 'pointer', userSelect: 'none' }} title="Click để sắp xếp theo ID">
                                    ID <SortIcon active={sortConfig.key === "id"} direction={sortConfig.direction} />
                                </th>
                                <th onClick={() => requestSort('tenChuongTrinh')} style={{ cursor: 'pointer', userSelect: 'none' }} title="Click để sắp xếp theo Tên">
                                    Tên chương trình <SortIcon active={sortConfig.key === "tenChuongTrinh"} direction={sortConfig.direction} />
                                </th>
                                <th>Mức giảm</th>
                                <th>Áp dụng cho</th>
                                <th>Thời gian</th>
                                <th>Trạng thái</th>
                                <th>Hoạt động</th>
                                <th>Thao tác</th>
                            </tr>
                            </thead>
                            <tbody>
                            {currentItems.map((v) => {
                                const tg = getTrangThaiThoiGian(v);
                                const bat = isBat(v);
                                return (
                                    <tr key={v.id}>
                                        <td><strong>#{v.id}</strong></td>
                                        <td><strong>{v.tenChuongTrinh}</strong></td>
                                        <td>
                                            <div className="km-cell-stack">
                                                <span>{v.loaiGiam === "PHAN_TRAM" ? `${v.giaTriGiam}%` : formatGia(v.giaTriGiam)}</span>
                                                <small>{v.loaiGiam === "PHAN_TRAM" ? "Giảm theo phần trăm" : "Giảm theo số tiền"}</small>
                                            </div>
                                        </td>
                                        <td><span className="km-chip km-chip-info">{(v.bienThes || []).length} biến thể</span></td>
                                        <td>
                                            <div className="km-cell-stack km-time">
                                                <span>BĐ: {formatDate(v.ngayBatDau)}</span>
                                                <span className="km-time-end">KT: {formatDate(v.ngayKetThuc)}</span>
                                            </div>
                                        </td>
                                        <td><span className={`km-chip km-tt-${tg}`}>{THOI_GIAN_LABEL[tg]}</span></td>
                                        <td><span className={`km-pill ${bat ? "km-pill-on" : "km-pill-off"}`}>{bat ? "Hoạt động" : "Không hoạt động"}</span></td>
                                        <td>
                                            <div className="km-actions">
                                                <button className="km-btn-action km-btn-edit" onClick={() => openEdit(v)}>Sửa</button>
                                                <button className="km-btn-action km-btn-delete" onClick={() => handleDelete(v)}>Xóa</button>
                                                <label className="km-switch" title={bat ? "Bấm để tắt chương trình" : "Bấm để bật chương trình"}>
                                                    <input type="checkbox" checked={bat} disabled={togglingId === v.id} onChange={() => handleToggle(v)} />
                                                    <span className="km-switch-slider" />
                                                </label>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                            {filtered.length === 0 && <tr><td colSpan={8} style={{ textAlign: "center", padding: 30, color: "var(--text-muted)" }}>Không có chương trình nào</td></tr>}
                            </tbody>
                        </table>
                    </div>

                    {filtered.length > 0 && (
                        <div className="km-pagination">
                            <button className="km-page-btn" onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} disabled={currentPage === 1}>←</button>
                            {getPageNumbers(currentPage, totalPages).map((n, i) =>
                                n === "..." ? (
                                    <span key={`dots-${i}`} className="km-page-dots">…</span>
                                ) : (
                                    <button key={n} className={`km-page-btn ${n === currentPage ? "active" : ""}`} onClick={() => setCurrentPage(n)}>{n}</button>
                                )
                            )}
                            <button className="km-page-btn" onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages}>→</button>
                        </div>
                    )}
                </div>
            )}
        </div>
    );
}