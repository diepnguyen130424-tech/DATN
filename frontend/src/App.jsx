/* eslint-disable react-hooks/set-state-in-effect */
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import "./App.css";
import "./Auth.css";
import "./Cart.css";
import "./CartV2.css";
import "./CategoryNav.css";
import AITryOn from "./ai/AITryOn";
// Tách code: trang quản trị / nhân viên / hoàn hàng / đăng nhập... chỉ tải khi người dùng thật sự vào.
// (Trước đây toàn bộ ~28.000 dòng code nằm trong 1 file JS duy nhất, khách xem hàng cũng phải tải cả phần admin.)
const AdminDashboard = lazy(() => import("./AdminDashboard"));
const Returns = lazy(() => import("./Returns"));
const EmployeeDashboard = lazy(() => import("./EmployeeDashboard"));
const Login = lazy(() => import("./Login"));
const Register = lazy(() => import("./Register"));
const KhuyenMai = lazy(() => import("./KhuyenMai"));
const AIDoSize = lazy(() => import("./ai/AIDoSize"));
const ChatWidget = lazy(() => import("./chat/ChatWidget"));
const Contact = lazy(() => import("./Contact"));
import { anhUrl, isActive } from "./CatalogCrud";
import { RatingBadge, ProductReviews, ReviewModal } from "./Reviews";

const API = "http://localhost:8080/api";

// Sản phẩm mới tạo luôn đứng đầu; id là tiêu chí phụ khi ngày tạo trùng nhau.
const sapXepSanPhamMoiNhat = (products) => [...(Array.isArray(products) ? products : [])].sort((a, b) => {
    const timeA = a?.ngayTao ? new Date(a.ngayTao).getTime() : 0;
    const timeB = b?.ngayTao ? new Date(b.ngayTao).getTime() : 0;
    if (timeA !== timeB) return timeB - timeA;
    return Number(b?.id || 0) - Number(a?.id || 0);
});

// Cache "hiện ngay – tải mới ngầm" (stale-while-revalidate). Dùng localStorage để lần mở web sau
// (kể cả mở tab mới) vẫn có dữ liệu hiện tức thì; quá hạn thì bỏ để không hiện số liệu quá cũ.
const APP_CACHE_TTL_MS = 30 * 60 * 1000; // Cache các dữ liệu phụ; danh sách sản phẩm được làm mới khi quay lại tab.
function readAppCache(key) {
    try {
        const raw = localStorage.getItem(`fshop:${key}`) ?? sessionStorage.getItem(`fshop:${key}`);
        if (!raw) return null;
        const entry = JSON.parse(raw);
        if (!entry) return null;
        if (entry.time && Date.now() - entry.time > APP_CACHE_TTL_MS) return null;
        return entry.data ?? null;
    } catch { return null; }
}
function writeAppCache(key, data) {
    try { localStorage.setItem(`fshop:${key}`, JSON.stringify({ time: Date.now(), data })); }
    catch (error) { console.warn("Không thể lưu cache:", error); }
}
const PHI_SHIP_MAC_DINH = 30000;
const VOUCHER_POLL_MS = 1000;   // dự phòng: 10 giây kiểm tra voucher 1 lần (chính là SSE, gần như tức thì)
const VOUCHER_NOTI_MAX = 30;     // giữ tối đa 30 thông báo
// Các mốc nhắc "sắp hết hạn", xếp từ XA đến GẦN hạn (mỗi mốc báo 1 lần). Thêm / bớt / đổi số tùy ý.
const MOC_SAP_HET_HAN_MS = [24 * 60 * 60 * 1000, 30 * 60 * 1000]; // còn 24 giờ, rồi còn 30 phút
const SO_GOI_Y_TOI_DA = 1; // chỉ gợi ý tối đa 3 voucher giảm nhiều nhất; phần còn lại nằm trong "Voucher của tôi"
const nhanMoc = (ms) => (ms >= 3600000 ? `${Math.round(ms / 3600000)} giờ` : `${Math.round(ms / 60000)} phút`);
const HETHAN_LAM_MOI_MS = 15000;            // 15 giây lấy lại danh sách voucher / khuyến mãi đang chạy để theo dõi hạn
// Các mốc nhắc "SẮP DIỄN RA" (trước giờ bắt đầu), xếp từ XA đến GẦN (mỗi mốc báo 1 lần). Thêm / bớt / đổi số tùy ý.
const MOC_SAP_DIEN_RA_MS = [24 * 60 * 60 * 1000, 30 * 60 * 1000]; // còn 24 giờ, rồi còn 30 phút
const THONGBAO_TRUNG_MS = 30000;            // cùng 1 voucher/khuyến mãi + cùng trạng thái trong 30 giây = trùng, chỉ giữ 1 thông báo
const nhanConLai = (ms) => (ms >= 3600000 ? `${Math.round(ms / 3600000)} giờ` : ms >= 60000 ? `${Math.round(ms / 60000)} phút` : "dưới 1 phút");
// Ngày chỉ có "YYYY-MM-DD" thì tính từ 00:00 giờ địa phương (new Date("YYYY-MM-DD") mặc định là 00:00 UTC -> lệch 7 tiếng)
function layMocThoiGian(s) {
    if (!s) return NaN;
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s).trim());
    if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 0, 0, 0, 0).getTime();
    return new Date(s).getTime();
}
function dinhDangMocThoiGian(s) {
    const t = layMocThoiGian(s);
    if (Number.isNaN(t)) return "";
    return /^\d{4}-\d{2}-\d{2}$/.test(String(s).trim()) ? new Date(t).toLocaleDateString("vi-VN") : new Date(t).toLocaleString("vi-VN");
}
/* Thêm thông báo mới vào kho (localStorage) và state, BỎ TRÙNG.
   Trả về danh sách thông báo thật sự được thêm (để hiện toast đúng số lượng).
   Trùng = thông báo gần nhất của cùng đối tượng (doiTuong) có cùng kind và mới tạo < THONGBAO_TRUNG_MS. */
function themThongBaoKhongTrung(notiKey, moi, setDanhSach) {
    let hienCo = [];
    try { const raw = localStorage.getItem(notiKey); hienCo = raw ? JSON.parse(raw) : []; } catch { hienCo = []; }
    if (!Array.isArray(hienCo)) hienCo = [];
    const bay = Date.now();
    const that = [];
    moi.forEach((n) => {
        const gan = [...that, ...hienCo].find((o) => n.doiTuong && o.doiTuong === n.doiTuong);
        const trung = gan && gan.kind === n.kind && Math.abs(bay - new Date(gan.thoiGian).getTime()) < THONGBAO_TRUNG_MS;
        if (!trung) that.push(n);
    });
    if (that.length === 0) return [];
    const next = [...that, ...hienCo].slice(0, VOUCHER_NOTI_MAX);
    try { localStorage.setItem(notiKey, JSON.stringify(next)); } catch { /* bỏ qua */ }
    setDanhSach(next);
    return that;
}

/* ====== CẬP NHẬT VOUCHER GẦN NHƯ TỨC THÌ ======
   Backend đẩy sự kiện SSE (/ma-giam-gia/stream) mỗi khi admin thêm / sửa / bật / tắt / xóa voucher
   (hoặc có người dùng hết lượt) -> mọi nơi đăng ký bên dưới được gọi lại ngay.
   Phương án dự phòng: polling VOUCHER_POLL_MS + khi quay lại tab / focus cửa sổ. */
const voucherListeners = new Set();
let voucherEventSource = null;
function batDauNgheVoucher() {
    if (voucherEventSource || typeof EventSource === "undefined") return;
    try {
        const bao = () => voucherListeners.forEach((fn) => fn());
        let daTungMo = false;
        const es = new EventSource(`${API}/ma-giam-gia/stream`);
        es.addEventListener("voucher-changed", bao);
        // Mất kết nối rồi nối lại -> đồng bộ lại ngay vì có thể đã bỏ lỡ sự kiện
        es.onopen = () => { if (daTungMo) bao(); daTungMo = true; };
        voucherEventSource = es;
    } catch (e) { console.warn("Không mở được kênh SSE voucher:", e); }
}
function dungNgheVoucher() {
    if (voucherListeners.size === 0 && voucherEventSource) {
        voucherEventSource.close();
        voucherEventSource = null;
    }
}
function dangKyNgheVoucher(callback) {
    const goi = () => { try { callback(); } catch { /* bỏ qua */ } };
    const khiHienLai = () => { if (document.visibilityState === "visible") goi(); };
    voucherListeners.add(goi);
    batDauNgheVoucher();
    const timer = setInterval(() => { if (document.visibilityState === "visible") goi(); }, VOUCHER_POLL_MS);
    document.addEventListener("visibilitychange", khiHienLai);
    window.addEventListener("focus", goi);
    return () => {
        voucherListeners.delete(goi);
        clearInterval(timer);
        document.removeEventListener("visibilitychange", khiHienLai);
        window.removeEventListener("focus", goi);
        dungNgheVoucher();
    };
}
// Trả về lý do voucher không dùng được nữa ("" = vẫn dùng được). Phải khớp điều kiện ở backend.
function lyDoVoucherKhongDung(v) {
    if (!v) return "Mã giảm giá không còn tồn tại.";
    if (String(v.trangThai || "").toUpperCase() !== "HOAT_DONG") return "Mã giảm giá đã bị ngưng sử dụng.";
    const now = Date.now();
    if (v.ngayBatDau && now < new Date(v.ngayBatDau).getTime()) return "Mã giảm giá chưa đến thời gian sử dụng.";
    if (v.ngayKetThuc && now > new Date(v.ngayKetThuc).getTime()) return "Mã giảm giá đã hết hạn.";
    if (v.soLuong != null && Number(v.soLuongDaDung || 0) >= Number(v.soLuong)) return "Mã giảm giá đã hết lượt sử dụng.";
    return "";
}
const isHoatDong = (t) => t === "HOAT_DONG" || t === "ACTIVE";
const laMauDuocPhep = (value) => {
    const normalized = String(value || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d")
        .replace(/Đ/g, "d")
        .trim()
        .toLowerCase();
    return ["den", "black", "trang", "white"].includes(normalized);
};
// Ảnh dự phòng khi URL ảnh sản phẩm lỗi / file đã mất (thẻ sản phẩm đã dùng sẵn, giỏ hàng trước đây thì không)
const ANH_DU_PHONG = "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=1000&q=90";
const anhLoi = (e) => { e.currentTarget.onerror = null; e.currentTarget.src = ANH_DU_PHONG; };
const layAnhMacDinhTheoThuongHieu = (sp) => {
    const brand = String(sp?.thuongHieu?.tenThuongHieu || sp?.tenThuongHieu || sp?.brand || sp?.tenSanPham || "")
        .normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    if (brand.includes("puma")) return "/images/products/03_Puma_trang.jpg";
    if (brand.includes("adidas")) return "/images/products/05_Adidas_trang.jpg";
    if (brand.includes("converse")) return "/images/products/07_Converse_trang.jpg";
    if (brand.includes("nike")) return "/images/products/01_Nike_trang.jpg";
    return ANH_DU_PHONG;
};
const anhSanPhamLoi = (e, sp) => {
    e.currentTarget.onerror = null;
    e.currentTarget.src = layAnhMacDinhTheoThuongHieu(sp);
};
const isVariantHoatDong = (i) =>
    isHoatDong(i?.trangThai) &&
    isHoatDong(i?.mauSac?.trangThai) &&
    isHoatDong(i?.kichCo?.trangThai);

const chuanHoaTen = (v) => String(v || "").trim().toLowerCase();

// Ảnh danh mục lưu trực tiếp trong public để luôn hiển thị ổn định khi tải lại trang.
const danhMuc = [
    { ten: "Giày chạy bộ", moTa: "Giày thể thao nam dành cho chạy bộ", anh: "/images/categories/giay-chay-bo.jpg" },
    { ten: "Giày bóng đá", moTa: "Giày thể thao nam dành cho bóng đá", anh: "/images/categories/giay-bong-da.jpg" },
    { ten: "Giày tennis nam", moTa: "Giày thể thao nam dành cho tennis", anh: "/images/categories/giay-tennis-nam.jpg" },
    { ten: "Giày thể thao", moTa: "Giày sneaker cực chất, thời trang", anh: "/images/categories/giay-the-thao.jpg" },
];

const thuongHieu = ["Nike", "adidas", "Puma Sport", "Converse"];

function layAnhTheoMau(sp, mau) {
    // Ảnh local trong frontend/public/images/products.
    // Tên file khớp chính xác với 8 ảnh hiện có trong thư mục.
    const normalize = (value) => String(value || "")
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/đ/g, "d")
        .replace(/Đ/g, "d")
        .toLowerCase()
        .trim();

    const thuongHieu = normalize(
        sp?.thuongHieu?.tenThuongHieu || sp?.tenThuongHieu || sp?.brand || ""
    );
    const tenSanPham = normalize(sp?.tenSanPham || sp?.ten || "");
    const mauKey = normalize(mau);
    const laDen = mauKey.includes("den") || mauKey.includes("black");
    const laTrang = mauKey.includes("trang") || mauKey.includes("white");

    const danhSachAnh = {
        nike: {
            den: ["/images/products/02_Nike_den.jpg"],
            trang: ["/images/products/01_Nike_trang.jpg"],
        },
        puma: {
            den: ["/images/products/04_Puma_den.jpg"],
            trang: ["/images/products/03_Puma_trang.jpg"],
        },
        adidas: {
            den: ["/images/products/06_Adidas_den.jpg"],
            trang: ["/images/products/05_Adidas_trang.jpg"],
        },
        converse: {
            den: ["/images/products/08_Converse_den.jpg"],
            trang: ["/images/products/07_Converse_trang.jpg"],
        },
    };

    let brandKey = "";
    if (thuongHieu.includes("nike") || tenSanPham.includes("nike")) brandKey = "nike";
    else if (thuongHieu.includes("puma") || tenSanPham.includes("puma")) brandKey = "puma";
    else if (thuongHieu.includes("adidas") || thuongHieu === "post" || tenSanPham.includes("adidas")) brandKey = "adidas";
    else if (thuongHieu.includes("converse") || tenSanPham.includes("converse")) brandKey = "converse";

    // ƯU TIÊN ẢNH LOCAL ĐÚNG THƯƠNG HIỆU + MÀU ĐANG CHỌN.
    // Ảnh cấp sản phẩm trong DB có thể chỉ là ảnh đại diện (ví dụ màu trắng),
    // không được dùng đè lên màu đen khi khách đổi lựa chọn màu.
    if (brandKey && (laDen || laTrang)) {
        const mauCanLay = laDen ? "den" : "trang";
        const candidates = danhSachAnh[brandKey][mauCanLay];

        if (candidates.length > 0) {
            let index;

            // Converse: ưu tiên đúng kiểu cổ cao / cổ thấp theo tên sản phẩm.
            if (brandKey === "converse" && mauCanLay === "den") {
                index = (tenSanPham.includes("thap") || tenSanPham.includes("low")) ? 1 : 0;
            } else {
                // Phân bổ ổn định ảnh giữa các mẫu cùng thương hiệu.
                const stableKey = String(sp?.maSanPham || sp?.maSP || sp?.id || sp?.tenSanPham || "fshop");
                let hash = 0;
                for (let i = 0; i < stableKey.length; i++) {
                    hash = (hash * 31 + stableKey.charCodeAt(i)) >>> 0;
                }
                index = hash % candidates.length;
            }

            return candidates[Math.min(index, candidates.length - 1)];
        }
    }

    // Sản phẩm chưa có ảnh local tương ứng thì dùng ảnh theo biến thể / ảnh gốc trong DB.
    const variant = Array.isArray(sp?.chiTiets)
        ? sp.chiTiets.find((item) => {
            const itemColor = normalize(item?.mauSac?.tenMau || "");
            const sameColor = laDen
                ? (itemColor.includes("den") || itemColor.includes("black"))
                : laTrang
                    ? (itemColor.includes("trang") || itemColor.includes("white"))
                    : itemColor === mauKey;
            return sameColor && (item?.hinhAnh || item?.anh || item?.urlAnh || item?.hinhAnhSanPham);
        })
        : null;

    // Nếu chưa có ảnh local theo thương hiệu/màu, ưu tiên ảnh của đúng biến thể màu.
    const variantImage = variant?.hinhAnh || variant?.anh || variant?.urlAnh || variant?.hinhAnhSanPham;
    if (variantImage) return anhUrl(variantImage);

    // Cuối cùng mới dùng ảnh đại diện sản phẩm trong DB.
    const originalImage = sp?.hinhAnh || sp?.anh || sp?.urlAnh || sp?.hinhAnhSanPham;
    const originalText = String(originalImage || "").trim();
    const isSharedFallback = originalText.includes("photo-1542291026-7eec264c27ff");
    return originalText && !isSharedFallback ? anhUrl(originalText) : layAnhMacDinhTheoThuongHieu(sp);
}

function layAnhSanPham(sp) {
    const variants = Array.isArray(sp?.chiTiets) ? sp.chiTiets : [];
    // Không phụ thuộc trạng thái biến thể khi chỉ chọn ảnh đại diện.
    const v = variants.find(isVariantHoatDong)
        || variants.find((item) => item?.mauSac?.tenMau)
        || variants[0];
    const color = v?.mauSac?.tenMau || "";
    if (color) return layAnhTheoMau(sp, color);

    const storedImage = sp?.hinhAnh || sp?.anh || sp?.urlAnh || sp?.hinhAnhSanPham;
    const isSharedFallback = String(storedImage || "").includes("photo-1542291026-7eec264c27ff");
    if (!storedImage || isSharedFallback) return layAnhMacDinhTheoThuongHieu(sp);
    return anhUrl(String(storedImage).trim());
}

const dichVu = [
    { icon: "🚚", title: "Miễn phí vận chuyển", desc: "Cho đơn hàng từ 500.000đ" },
    { icon: "✓", title: "Hàng chính hãng", desc: "Cam kết chất lượng sản phẩm" },
    { icon: "↻", title: "Hoàn hàng 7 ngày", desc: "Nếu sản phẩm có lỗi" },
    { icon: "🔒", title: "Thanh toán an toàn", desc: "Bảo mật thông tin khách hàng" },
];

const heroSlides = [
    { image: "https://images.unsplash.com/photo-1542291026-7eec264c27ff?auto=format&fit=crop&w=1600&q=75", label: "BỘ SƯU TẬP GIÀY NAM 2026", title1: "Phong cách", title2: "cho mọi bước đi", description: "Những mẫu giày nam hiện đại, năng động dành cho mọi hành trình của bạn." },
    { image: "https://images.unsplash.com/photo-1549298916-b41d501d3772?auto=format&fit=crop&w=1600&q=75", label: "SNEAKER MỚI VỀ", title1: "Cá tính", title2: "trong từng bước chân", description: "Khám phá những mẫu sneaker trẻ trung, dễ phối đồ và phù hợp mỗi ngày." },
    { image: "https://images.unsplash.com/photo-1460353581641-37baddab0fa2?auto=format&fit=crop&w=1600&q=75", label: "RUNNING COLLECTION", title1: "Êm nhẹ", title2: "chạy xa hơn", description: "Thiết kế năng động, thoải mái cho luyện tập, chạy bộ và hoạt động hàng ngày." },
    { image: "https://images.unsplash.com/photo-1511886929837-354d827aae26?auto=format&fit=crop&w=1600&q=75", label: "SPORT COLLECTION", title1: "Sẵn sàng", title2: "cho mọi cuộc chơi", description: "Những mẫu giày thể thao nổi bật dành cho phong cách năng động của bạn." },
    { image: "https://images.unsplash.com/photo-1552346154-21d32810aba3?auto=format&fit=crop&w=1600&q=75", label: "NEW ARRIVAL", title1: "Mẫu mới", title2: "đã có tại FShop", description: "Cập nhật những mẫu giày mới nhất và chọn phong cách phù hợp với bạn." },
];

function formatGia(g) {
    if (g === null || g === undefined || g === "") return "0đ";
    return Number(g).toLocaleString("vi-VN") + "đ";
}

function layTrangTheoVaiTro(tk) {
    const v = String(tk?.vaiTro || "").toUpperCase();
    if (v === "QUAN_TRI") return "admin";
    if (v === "NHAN_VIEN" || v === "NHÂN_VIÊN") return "employee";
    return "home";
}

// Backend chỉ miễn ship khi voucher có loaiGiam = FREESHIP → FE phải xét giống hệt,
// nếu không (vd mã "FREE50K" là voucher giảm giá) FE hiện ship 0đ nhưng hóa đơn vẫn tính ship.
function laVoucherFreeshipThat(v) {
    if (!v) return false;
    if (v.loaiGiam != null && String(v.loaiGiam).trim() !== "") {
        return String(v.loaiGiam).trim().toUpperCase() === "FREESHIP";
    }
    return isVoucherFreeship(v);
}

function isVoucherFreeship(v) {
    if (!v) return false;
    if (v.mienPhiVanChuyen === true) return true;
    if (v.freeShip === true || v.freeship === true) return true;
    const loai = String(v.loaiVoucher || v.loai || v.type || v.loaiGiamGia || v.loaiGiam || "").toUpperCase().replace(/[\s_-]+/g, "");
    if (loai.includes("FREESHIP") || loai.includes("MIENPHI")) return true;
    const ma = String(v.maVoucher || v.ma || v.code || "").toUpperCase().trim().replace(/[\s_-]+/g, "");
    if (!ma) return false;
    if (ma === "FREE") return true;
    if (ma.startsWith("FREE")) return true;
    if (ma.endsWith("FREE")) return true;
    if (ma.includes("FREESHIP")) return true;
    if (ma.includes("MIENPHI")) return true;
    const tg = Number(v.tienGiam || v.giaTriGiam || 0);
    if (tg === 0 && ma.includes("FREE")) return true;
    return false;
}

/* ⭐ Tính KM cho 1 SP/biến thể — hỗ trợ cả 4 phạm vi */
function tinhKhuyenMai({ giaGoc, sanPhamId, sanPhamChiTietId, thuongHieuId, kmList }) {
    if (!Array.isArray(kmList) || kmList.length === 0) return null;
    if (!giaGoc || giaGoc <= 0) return null;

    const uuTien = { BIEN_THE: 4, SAN_PHAM: 3, THUONG_HIEU: 2, TAT_CA: 1 };
    let best = null;

    for (const km of kmList) {
        const pv = km.phamViApDung || "TAT_CA";
        let match = false;

        if (pv === "BIEN_THE" && sanPhamChiTietId) {
            match = (km.bienThes || []).some(
                (x) => String(x.sanPhamChiTietId) === String(sanPhamChiTietId)
            );
        } else if (pv === "SAN_PHAM" && sanPhamId) {
            match = (km.sanPhams || []).some(
                (x) => String(x.sanPhamId) === String(sanPhamId)
            );
        } else if (pv === "THUONG_HIEU" && thuongHieuId) {
            match = String(km.thuongHieuId) === String(thuongHieuId);
        } else if (pv === "TAT_CA") {
            match = true;
        }

        if (!match) continue;

        let soTienGiam =
            String(km.loaiGiam).toUpperCase() === "PHAN_TRAM"
                ? (giaGoc * Number(km.giaTriGiam)) / 100
                : Number(km.giaTriGiam);
        if (soTienGiam > giaGoc) soTienGiam = giaGoc;
        soTienGiam = Math.round(soTienGiam);

        const cand = {
            km,
            giaGoc,
            soTienGiam,
            giaSauGiam: giaGoc - soTienGiam,
            doUuTien: uuTien[pv] || 0,
        };

        if (
            !best ||
            cand.doUuTien > best.doUuTien ||
            (cand.doUuTien === best.doUuTien && cand.soTienGiam > best.soTienGiam)
        ) {
            best = cand;
        }
    }
    return best;
}

/* ⭐ Tính giá sale cho 1 item trong giỏ */
function tinhGiaItem(item, khuyenMaiActive) {
    const giaGoc = Number(item.chiTiet?.giaBan || item.sanPham?.giaBan || 0);
    const kmInfo = tinhKhuyenMai({
        giaGoc,
        sanPhamId: item.sanPham?.id,
        sanPhamChiTietId: item.chiTiet?.id,
        thuongHieuId: item.sanPham?.thuongHieu?.id,
        kmList: khuyenMaiActive,
    });
    if (!kmInfo) return { giaGoc, gia: giaGoc, km: null, kmInfo: null };
    return { giaGoc, gia: kmInfo.giaSauGiam, km: kmInfo.km, kmInfo };
}

/* =========================================================
   APP
========================================================= */

function FavoriteProducts({ sanPhams, yeuThichIds = [], loading, xemSanPham, themVaoGio,
                              toggleYeuThich, xoaTatCaYeuThich, setPage, khuyenMaiActive = null }) {
    const favProducts = sanPhams.filter((item) => yeuThichIds.includes(Number(item.id)));
    const handleDeleteAll = async () => {
        if (favProducts.length === 0) return;
        const ok = window.confirm("Bạn có chắc muốn xóa tất cả sản phẩm yêu thích không?");
        if (!ok) return;
        await xoaTatCaYeuThich();
    };

    return (
        <main className="favorite-page">
            <section className="favorite-hero">
                <div className="container">
                    <div className="favorite-hero-inner">
                        <div className="favorite-hero-left">
                            <div className="favorite-hero-icon">♥</div>
                            <div className="favorite-hero-content">
                                <h1>Sản phẩm <span>yêu thích</span></h1>
                                <p>Những sản phẩm bạn đã lưu để xem lại nhanh hơn.</p>
                                <div className="favorite-hero-lines"><span /><span /><span /></div>
                            </div>
                        </div>
                        <div className="favorite-hero-decoration">
                            <div className="favorite-outline-heart">♡</div>
                            <div className="favorite-floating-heart">♥</div>
                            <div className="favorite-shopping-bag">F</div>
                            <div className="favorite-bag-handle" />
                            <div className="favorite-decoration-leaf leaf-1" />
                            <div className="favorite-decoration-leaf leaf-2" />
                        </div>
                    </div>
                </div>
            </section>
            <section className="favorite-content">
                <div className="container">
                    {!loading && favProducts.length > 0 && (
                        <div className="favorite-toolbar">
                            <div className="favorite-total">
                                <span className="favorite-total-icon">♥</span>
                                <span>Tất cả sản phẩm yêu thích</span>
                                <strong>({favProducts.length})</strong>
                            </div>
                            <button type="button" className="favorite-delete-all" onClick={handleDeleteAll}>
                                <span>♙</span>Xóa tất cả
                            </button>
                        </div>
                    )}
                    {loading ? (
                        <div className="favorite-loading">
                            <div className="favorite-loading-spinner" />
                            <p>Đang tải sản phẩm yêu thích...</p>
                        </div>
                    ) : favProducts.length === 0 ? (
                        <div className="favorite-empty">
                            <div className="favorite-empty-icon">♡</div>
                            <h2>Chưa có sản phẩm yêu thích</h2>
                            <p>Hãy bấm biểu tượng ♡ trên sản phẩm để lưu lại những sản phẩm bạn thích.</p>
                            <button type="button" onClick={() => setPage("products")}>Khám phá sản phẩm →</button>
                        </div>
                    ) : (
                        <div className="product-grid favorite-product-grid">
                            {favProducts.map((sp, index) => (
                                <ProductCard key={sp.id} sanPham={sp} index={index}
                                             xemSanPham={xemSanPham} themVaoGio={themVaoGio}
                                             isFavorite={true} toggleYeuThich={toggleYeuThich}
                                             khuyenMaiActive={khuyenMaiActive} />
                            ))}
                        </div>
                    )}
                </div>
            </section>
        </main>
    );
}

function AppInner() {
    const tkDaLuu = (() => {
        try { const d = localStorage.getItem("taiKhoan"); return d ? JSON.parse(d) : null; }
        catch { return null; }
    })();

    const [taiKhoan, setTaiKhoan] = useState(tkDaLuu);
    const [page, setPageState] = useState(() => {
        const vaiTro = String(tkDaLuu?.vaiTro || "").toUpperCase();
        if (vaiTro === "QUAN_TRI") return "admin";
        if (vaiTro === "NHAN_VIEN" || vaiTro === "NHÂN_VIÊN") return "employee";
        const cacTrangKhachHang = new Set([
            "home", "products", "detail", "cart", "checkout", "orders",
            "favorites", "khuyen-mai", "contact", "login", "register", "returns"
        ]);
        try {
            const trangDaLuu = sessionStorage.getItem("fshop:current-page");
            return cacTrangKhachHang.has(trangDaLuu) ? trangDaLuu : "home";
        } catch { return "home"; }
    });
    // Giữ trang hiện tại trong phiên trình duyệt để F5 không tự quay về Trang chủ.
    const setPage = (nextPage) => {
        const next = typeof nextPage === "function" ? nextPage(page) : nextPage;
        try { sessionStorage.setItem("fshop:current-page", String(next)); } catch { /* storage có thể bị chặn */ }
        setPageState(next);
    };
    const [sepayReturn] = useState(() => {
        const params = new URLSearchParams(window.location.search);
        const ketQua = String(params.get("sepay") || "").toLowerCase();
        const hoaDonId = Number(params.get("hoaDonId"));
        if (!["success", "error", "cancel"].includes(ketQua) ||
            !Number.isInteger(hoaDonId) || hoaDonId <= 0) return null;
        return { ketQua, hoaDonId };
    });
    const [hoaDonCanTra, setHoaDonCanTra] = useState(null);
    const [sanPhams, setSanPhams] = useState(() => readAppCache("products-v2") || []);
    const [loading, setLoading] = useState(() => !readAppCache("products-v2"));
    const [search, setSearch] = useState("");
    const [selectedProduct, setSelectedProduct] = useState(() => {
        try {
            const raw = sessionStorage.getItem("fshop:current-product");
            return raw ? JSON.parse(raw) : null;
        } catch { return null; }
    });
    const [gioHang, setGioHang] = useState([]);
    const [gioHangId, setGioHangId] = useState(null);
    const [selectedVariantIds, setSelectedVariantIds] = useState([]);
    const [yeuThichIds, setYeuThichIds] = useState([]);
    const [toast, setToast] = useState("");
    const [thuongHieuList, setThuongHieuList] = useState(() => readAppCache("brands") || []);
    const [danhMucList, setDanhMucList] = useState(() => readAppCache("categories") || []);
    const [khuyenMaiActive, setKhuyenMaiActive] = useState(() => readAppCache("promotions"));
    const [locBrand, setLocBrand] = useState("Tất cả");
    const [locDanhMuc, setLocDanhMuc] = useState("Tất cả");
    const trangTruoc = useRef(page);
    const [thongBaoVoucher, setThongBaoVoucher] = useState([]);

    const taiDanhMucThuongHieu = async () => {
        try {
            const [thRes, dmRes] = await Promise.all([fetch(`${API}/thuong-hieu`, { cache: "no-store" }), fetch(`${API}/danh-muc`, { cache: "no-store" })]);
            if (thRes.ok) { const d = await thRes.json(); const list = Array.isArray(d) ? d.filter((x) => isActive(x.trangThai)) : []; setThuongHieuList(list); writeAppCache("brands", list); }
            if (dmRes.ok) { const d = await dmRes.json(); const list = Array.isArray(d) ? d.filter((x) => isActive(x.trangThai)) : []; setDanhMucList(list); writeAppCache("categories", list); }
        } catch (e) { console.error("Lỗi tải DM/TH:", e); }
    };

    const taiKhuyenMaiActive = async () => {
        try {
            const res = await fetch(`${API}/chuong-trinh-giam-gia/dang-hoat-dong`);
            if (!res.ok) { setKhuyenMaiActive(null); return; }
            const data = await res.json();
            const raw = Array.isArray(data) ? data : [];

            // Backend đã lọc HOAT_DONG + trong khoảng thời gian → giữ nguyên
            const list = raw.filter((km) => {
                if (String(km?.trangThai || "").toUpperCase() === "NGUNG_HOAT_DONG") return false;
                const gt = Number(km.giaTriGiam);
                if (!gt || gt <= 0) return false;
                if (String(km.loaiGiam).toUpperCase() === "PHAN_TRAM" && gt > 100) return false;
                return true;
            });

            setKhuyenMaiActive(list.length > 0 ? list : null);
            writeAppCache("promotions", list.length > 0 ? list : null);
        } catch (e) {
            console.error("Lỗi KM:", e);
            setKhuyenMaiActive(null);
        }
    };

    const chonThuongHieu = (ten) => {
        setLocBrand(ten || "Tất cả");
        setLocDanhMuc("Tất cả");
        setSearch("");
        setPage("products");
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const chonDanhMuc = (ten) => {
        setLocDanhMuc(ten || "Tất cả");
        setLocBrand("Tất cả");
        setSearch("");
        setPage("products");
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const taiGioHang = async (tk, dssp = sanPhams) => {
        try {
            const khId = tk?.khachHangId;
            if (!khId) { setGioHangId(null); setGioHang([]); return null; }
            let gh = null;
            let details = null;
            try {
                const rn = await fetch(`${API}/gio-hang/khach-hang/${khId}/tong-hop`);
                if (rn.ok) { const d = await rn.json(); gh = { id: d.id }; details = d.chiTiets; }
            } catch { /* dùng đường cũ bên dưới */ }
            if (!gh) {
                const r1 = await fetch(`${API}/gio-hang/khach-hang/${khId}/lay-hoac-tao`);
                if (!r1.ok) throw new Error("Không lấy được giỏ hàng");
                gh = await r1.json();
                const r2 = await fetch(`${API}/gio-hang/${gh.id}/chi-tiet`);
                if (!r2.ok) throw new Error("Không lấy chi tiết giỏ");
                details = await r2.json();
            }
            setGioHangId(gh.id);
            if (!Array.isArray(details)) { setGioHang([]); return gh.id; }
            const cartFE = details.map((d) => {
                const spct = d?.sanPhamChiTiet;
                const sp = dssp.find((x) => x.id === spct?.sanPham?.id) || spct?.sanPham || null;
                return { id: d.id, variantId: spct?.id, sanPham: sp, chiTiet: spct, soLuong: d.soLuong };
            }).filter((i) => i.variantId && i.sanPham);
            setGioHang(cartFE);
            return gh.id;
        } catch (e) { console.error(e); setGioHang([]); setGioHangId(null); return null; }
    };

    const layKhachHangId = async (tk = taiKhoan) => {
        const idc = Number(tk?.khachHangId || 0);
        if (idc > 0) return idc;
        const tkId = Number(tk?.id || 0);
        if (!tkId) return null;
        try {
            const r = await fetch(`${API}/khach-hang/tai-khoan/${tkId}/id`);
            if (!r.ok) return null;
            const khId = await r.json();
            return Number(khId || 0) || null;
        } catch (e) { console.error(e); return null; }
    };

    const taiYeuThich = async (tk = taiKhoan) => {
        const v = String(tk?.vaiTro || "").toUpperCase();
        if (!tk || v !== "KHACH_HANG") { setYeuThichIds([]); return; }
        const khId = await layKhachHangId(tk);
        if (!khId) { setYeuThichIds([]); return; }
        try {
            const r = await fetch(`${API}/yeu-thich/khach-hang/${khId}`);
            if (!r.ok) throw new Error("Lỗi");
            const d = await r.json();
            setYeuThichIds(Array.isArray(d) ? d.map((id) => Number(id)) : []);
        } catch (e) { console.error(e); setYeuThichIds([]); }
    };

    const moTrangYeuThich = () => {
        if (!taiKhoan) { setPage("login"); return; }
        if (String(taiKhoan.vaiTro || "").toUpperCase() !== "KHACH_HANG") { alert("Chỉ khách hàng mới có danh sách yêu thích."); return; }
        setPage("favorites");
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const toggleYeuThich = async (spId) => {
        if (!taiKhoan) { setPage("login"); return false; }
        if (String(taiKhoan.vaiTro || "").toUpperCase() !== "KHACH_HANG") { alert("Chỉ KH mới lưu yêu thích."); return false; }
        const khId = await layKhachHangId(taiKhoan);
        if (!khId) { alert("Không xác định KH."); return false; }
        const dyt = yeuThichIds.includes(Number(spId));
        try {
            const r = await fetch(`${API}/yeu-thich/khach-hang/${khId}/san-pham/${spId}`, { method: dyt ? "DELETE" : "POST" });
            const t = await r.text();
            let d = null;
            try { d = t ? JSON.parse(t) : null; } catch { d = null; }
            if (!r.ok) throw new Error(d?.message || d?.error || t || "Lỗi");
            const ids = Array.isArray(d) ? d.map((id) => Number(id)) : [];
            setYeuThichIds(ids);
            showToast(dyt ? "Đã bỏ khỏi yêu thích" : "Đã thêm vào yêu thích");
            return true;
        } catch (e) { console.error(e); alert(e.message || "Lỗi"); return false; }
    };

    const xoaTatCaYeuThich = async () => {
        if (!taiKhoan) { setPage("login"); return false; }
        if (String(taiKhoan.vaiTro || "").toUpperCase() !== "KHACH_HANG") { alert("Chỉ KH mới có yêu thích."); return false; }
        if (yeuThichIds.length === 0) return true;
        const khId = await layKhachHangId(taiKhoan);
        if (!khId) { alert("Không xác định KH."); return false; }
        try {
            const ids = [...yeuThichIds];
            await Promise.all(ids.map(async (spId) => {
                const r = await fetch(`${API}/yeu-thich/khach-hang/${khId}/san-pham/${spId}`, { method: "DELETE" });
                if (!r.ok) throw new Error(`Lỗi xóa SP ${spId}`);
                return true;
            }));
            setYeuThichIds([]);
            showToast("Đã xóa tất cả yêu thích");
            return true;
        } catch (e) { console.error(e); alert(e.message || "Lỗi"); return false; }
    };

    const xuLyDangNhapThanhCong = async (data) => {
        const v = String(data?.vaiTro || "").toUpperCase();
        setTaiKhoan(data);
        localStorage.setItem("taiKhoan", JSON.stringify(data));
        if (v === "QUAN_TRI") { setPage("admin"); return; }
        if (v === "NHAN_VIEN" || v === "NHÂN_VIÊN") { setPage("employee"); return; }
        setPage("home");
    };

    useEffect(() => {
        if (taiKhoan && String(taiKhoan.vaiTro || "").toUpperCase() === "KHACH_HANG" && sanPhams.length > 0) taiGioHang(taiKhoan, sanPhams);
    }, [taiKhoan, sanPhams]);

    useEffect(() => { taiYeuThich(taiKhoan); }, [taiKhoan]);

    const dangXuat = () => {
        localStorage.removeItem("taiKhoan");
        try {
            sessionStorage.removeItem("fshop:current-page");
            sessionStorage.removeItem("fshop:current-product");
        } catch { /* bỏ qua */ }
        setTaiKhoan(null);
        setGioHang([]);
        setYeuThichIds([]);
        setPage("home");
    };

    const taiSanPham = async () => {
        const cached = readAppCache("products-v2");
        if (cached) {
            setSanPhams(sapXepSanPhamMoiNhat(cached));
            setLoading(false);
        } else {
            setLoading(true);
        }
        try {
            // Đường nhanh: 1 request trả sản phẩm + biến thể (JSON gọn, không lặp sản phẩm cha trong từng biến thể).
            try {
                const nhanh = await fetch(`${API}/san-pham/kem-bien-the`, { cache: "no-store" });
                if (nhanh.ok) {
                    const dsNhanh = await nhanh.json();
                    if (Array.isArray(dsNhanh)) {
                        const listNhanh = sapXepSanPhamMoiNhat(dsNhanh).map((product) => {
                            const chiTiets = Array.isArray(product.chiTiets) ? product.chiTiets : [];
                            const variantsForSale = chiTiets.filter(isVariantHoatDong);
                            const prices = variantsForSale
                                .map((variant) => Number(variant.giaBan))
                                .filter((price) => Number.isFinite(price) && price > 0);
                            return {
                                ...product,
                                chiTiets,
                                giaBan: prices.length ? Math.min(...prices) : (product.giaBan ?? null),
                            };
                        });
                        setSanPhams(listNhanh);
                        writeAppCache("products-v2", listNhanh);
                        return;
                    }
                }
            } catch (e) { console.warn("Đường tải nhanh lỗi, dùng đường cũ:", e); }
            // Dự phòng (backend cũ): 2 request rồi ghép.
            const [productResponse, variantResponse] = await Promise.all([
                fetch(`${API}/san-pham`, { cache: "no-store" }),
                fetch(`${API}/san-pham-chi-tiet`, { cache: "no-store" }),
            ]);
            if (!productResponse.ok) throw new Error("Không thể tải danh sách sản phẩm");
            const products = await productResponse.json();
            const variants = variantResponse.ok ? await variantResponse.json() : [];
            const variantsByProduct = new Map();
            (Array.isArray(variants) ? variants : []).forEach((variant) => {
                const productId = variant?.sanPham?.id;
                if (productId == null) return;
                const key = String(productId);
                if (!variantsByProduct.has(key)) variantsByProduct.set(key, []);
                variantsByProduct.get(key).push(variant);
            });
            const list = sapXepSanPhamMoiNhat(products).map((product) => {
                const chiTiets = variantsByProduct.get(String(product.id)) || [];
                const variantsForSale = chiTiets.filter(isVariantHoatDong);
                const prices = variantsForSale
                    .map((variant) => Number(variant.giaBan))
                    .filter((price) => Number.isFinite(price) && price > 0);
                return {
                    ...product,
                    chiTiets,
                    giaBan: prices.length ? Math.min(...prices) : (product.giaBan ?? null),
                };
            });
            setSanPhams(list);
            writeAppCache("products-v2", list);
        } catch (error) {
            console.error("Lỗi tải sản phẩm:", error);
            // Không xóa dữ liệu đã cache nếu server tạm thời không phản hồi.
            if (!cached) setSanPhams([]);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        taiSanPham();
        taiDanhMucThuongHieu();
        taiKhuyenMaiActive();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Đồng bộ sản phẩm khi quay lại tab khách hàng hoặc khi Admin lưu ở tab khác.
    // Giới hạn 5 giây để tránh gọi API liên tục khi trình duyệt phát nhiều sự kiện focus.
    useEffect(() => {
        let lastRefreshAt = 0;
        const refreshProducts = () => {
            if (document.visibilityState !== "visible" || page === "admin" || page === "employee") return;
            const now = Date.now();
            if (now - lastRefreshAt < 5000) return;
            lastRefreshAt = now;
            taiSanPham();
        };
        const handleStorage = (event) => {
            if (event.key === "fshop:products-updated") refreshProducts();
        };
        window.addEventListener("focus", refreshProducts);
        document.addEventListener("visibilitychange", refreshProducts);
        window.addEventListener("storage", handleStorage);
        return () => {
            window.removeEventListener("focus", refreshProducts);
            document.removeEventListener("visibilitychange", refreshProducts);
            window.removeEventListener("storage", handleStorage);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [page]);


    useEffect(() => {
        const previous = trangTruoc.current;
        const leavingAdmin = (previous === "admin" || previous === "employee") && page !== "admin" && page !== "employee";
        trangTruoc.current = page;
        if (leavingAdmin) {
            // Hiện cache trước, cập nhật dữ liệu nền sau khi quản trị viên thay đổi dữ liệu.
            taiSanPham();
            taiDanhMucThuongHieu();
            taiKhuyenMaiActive();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [page]);

    const showToast = (m) => { setToast(m); setTimeout(() => setToast(""), 2000); };

    /* ====== THÔNG BÁO VOUCHER CHO KHÁCH HÀNG ======
       - Voucher mới xuất hiện trong danh sách đang hoạt động  -> "đang hoạt động"
       - Voucher biến mất do admin tắt (NGUNG_HOAT_DONG) / xóa -> "ngưng hoạt động"
       Lần đầu đăng nhập chỉ lưu "ảnh chụp" danh sách, không báo dồn. */
    const laKhachHang = String(taiKhoan?.vaiTro || "").toUpperCase() === "KHACH_HANG";
    const uidThongBao = taiKhoan?.khachHangId || taiKhoan?.id || null;

    useEffect(() => {
        if (!laKhachHang || !uidThongBao) { setThongBaoVoucher([]); return undefined; }
        const snapKey = `fshop:voucher-snap:${uidThongBao}`;
        const notiKey = `fshop:voucher-noti:${uidThongBao}`;
        const docJson = (key, macDinh) => {
            try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : macDinh; }
            catch { return macDinh; }
        };
        const ghiJson = (key, value) => {
            try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* bỏ qua */ }
        };
        const tao = (kind, id, v) => ({
            id: `${kind}-${id}-${Date.now()}`,
            doiTuong: `VC|${id}`,
            kind,
            ma: v?.ma || "",
            ten: v?.ten || "",
            thoiGian: new Date().toISOString(),
            daDoc: false,
        });

        setThongBaoVoucher(docJson(notiKey, []));
        let huy = false;
        // Chống chạy chồng: SSE + polling + focus có thể gọi cùng lúc -> cùng đọc "ảnh chụp cũ" rồi cùng báo => thông báo 2 lần.
        let dangChay = false;
        let canChayLai = false;

        const kiemTraMotLan = async () => {
            try {
                const res = await fetch(`${API}/ma-giam-gia/dang-hoat-dong`, { cache: "no-store" });
                if (!res.ok || huy) return;
                const data = await res.json();
                if (!Array.isArray(data) || huy) return;

                const snapMoi = {};
                data.forEach((v) => { snapMoi[String(v.id)] = { ma: v.maVoucher, ten: v.tenVoucher }; });

                const truoc = docJson(snapKey, null);
                if (!truoc) { ghiJson(snapKey, snapMoi); return; }

                const moi = [];
                Object.keys(snapMoi).forEach((id) => { if (!truoc[id]) moi.push(tao("ON", id, snapMoi[id])); });

                // Voucher vừa biến mất: chỉ báo "ngưng hoạt động" khi admin tắt hoặc xóa (không báo khi hết hạn / hết lượt)
                const bienMat = Object.keys(truoc).filter((id) => !snapMoi[id]);
                if (bienMat.length > 0) {
                    const r2 = await fetch(`${API}/ma-giam-gia`, { cache: "no-store" });
                    if (!r2.ok || huy) return; // chưa xác định được lý do -> giữ nguyên ảnh chụp, thử lại lần sau
                    const tatCa = await r2.json();
                    const map = new Map((Array.isArray(tatCa) ? tatCa : []).map((v) => [String(v.id), v]));
                    bienMat.forEach((id) => {
                        const v = map.get(id);
                        if (!v || v.trangThai === "NGUNG_HOAT_DONG") moi.push(tao("OFF", id, truoc[id]));
                    });
                }

                ghiJson(snapKey, snapMoi);
                if (moi.length === 0 || huy) return;

                const moiThat = themThongBaoKhongTrung(notiKey, moi, setThongBaoVoucher);
                if (moiThat.length === 0) return;

                const dau = moiThat[0];
                const noiDung = dau.kind === "ON"
                    ? `🎁 Voucher ${dau.ma} đang hoạt động`
                    : `⛔ Voucher ${dau.ma} đã ngưng hoạt động`;
                showToast(moiThat.length > 1 ? `${noiDung} (+${moiThat.length - 1} thông báo khác)` : noiDung);
            } catch (e) {
                console.warn("Không kiểm tra được voucher:", e);
            }
        };

        // Mỗi lúc chỉ 1 lượt kiểm tra; nếu có yêu cầu mới trong lúc đang chạy thì chạy lại 1 lần sau khi xong
        const kiemTra = async () => {
            if (dangChay) { canChayLai = true; return; }
            dangChay = true;
            try { await kiemTraMotLan(); }
            finally {
                dangChay = false;
                if (canChayLai && !huy) { canChayLai = false; kiemTra(); }
            }
        };

        kiemTra();
        const huyNghe = dangKyNgheVoucher(kiemTra);
        return () => { huy = true; huyNghe(); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [laKhachHang, uidThongBao]);

    /* ====== THÔNG BÁO KHUYẾN MÃI CHO KHÁCH HÀNG ======
       Dùng chung chuông thông báo với voucher.
       - Chương trình mới xuất hiện trong danh sách đang hoạt động -> "đang diễn ra"
       - Chương trình biến mất do admin tắt (NGUNG_HOAT_DONG) / xóa -> "đã ngưng"
       (hết hạn theo thời gian thì KHÔNG báo). Khuyến mãi chưa có SSE nên kiểm tra định kỳ. */
    useEffect(() => {
        if (!laKhachHang || !uidThongBao) return undefined;
        const snapKey = `fshop:km-snap:${uidThongBao}`;
        const notiKey = `fshop:voucher-noti:${uidThongBao}`;
        const docJson = (key, macDinh) => {
            try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : macDinh; }
            catch { return macDinh; }
        };
        const ghiJson = (key, value) => {
            try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* bỏ qua */ }
        };
        const tenMuc = (km) => (String(km?.loaiGiam).toUpperCase() === "PHAN_TRAM"
            ? `${km.giaTriGiam}%` : formatGia(km?.giaTriGiam));
        const daKetThuc = (km) => {
            if (!km?.ngayKetThuc) return false;
            const kt = new Date(km.ngayKetThuc);
            if (Number.isNaN(kt.getTime())) return false;
            kt.setHours(23, 59, 59, 999);
            return Date.now() > kt.getTime();
        };
        const tao = (kind, id, km) => ({
            id: `KM-${kind}-${id}-${Date.now()}`,
            doiTuong: `KM|${id}`,
            loai: "KM",
            kind,
            ma: "",
            ten: km?.ten || "",
            muc: km?.muc || "",
            thoiGian: new Date().toISOString(),
            daDoc: false,
        });

        let huy = false;
        let dangChay = false;   // chống chạy chồng (xem giải thích ở phần voucher)
        let canChayLai = false;
        const kiemTraMotLan = async () => {
            try {
                const res = await fetch(`${API}/chuong-trinh-giam-gia/dang-hoat-dong`, { cache: "no-store" });
                if (!res.ok || huy) return;
                const data = await res.json();
                if (!Array.isArray(data) || huy) return;

                const snapMoi = {};
                data.forEach((km) => {
                    if (String(km?.trangThai || "").toUpperCase() === "NGUNG_HOAT_DONG") return;
                    snapMoi[String(km.id)] = { ten: km.tenChuongTrinh, muc: tenMuc(km) };
                });

                const truoc = docJson(snapKey, null);
                if (!truoc) { ghiJson(snapKey, snapMoi); return; }

                const moi = [];
                Object.keys(snapMoi).forEach((id) => { if (!truoc[id]) moi.push(tao("ON", id, snapMoi[id])); });

                const bienMat = Object.keys(truoc).filter((id) => !snapMoi[id]);
                if (bienMat.length > 0) {
                    const r2 = await fetch(`${API}/chuong-trinh-giam-gia`, { cache: "no-store" });
                    if (!r2.ok || huy) return; // chưa xác định được lý do -> giữ nguyên ảnh chụp, thử lại lần sau
                    const tatCa = await r2.json();
                    const map = new Map((Array.isArray(tatCa) ? tatCa : []).map((km) => [String(km.id), km]));
                    bienMat.forEach((id) => {
                        const km = map.get(id);
                        const biTat = !km || (["NGUNG_HOAT_DONG", "HET_HAN"].includes(String(km.trangThai || "").toUpperCase()) && !daKetThuc(km));
                        if (biTat) moi.push(tao("OFF", id, truoc[id]));
                    });
                }

                const coThayDoi = moi.length > 0 || bienMat.length > 0;
                ghiJson(snapKey, snapMoi);
                if (coThayDoi) taiKhuyenMaiActive(); // cập nhật giá hiển thị ngay
                if (moi.length === 0 || huy) return;

                const moiThat = themThongBaoKhongTrung(notiKey, moi, setThongBaoVoucher);
                if (moiThat.length === 0) return;

                const dau = moiThat[0];
                const noiDung = dau.kind === "ON"
                    ? `🔥 Khuyến mãi "${dau.ten}" đang diễn ra`
                    : `⛔ Khuyến mãi "${dau.ten}" đã ngưng`;
                showToast(moiThat.length > 1 ? `${noiDung} (+${moiThat.length - 1} thông báo khác)` : noiDung);
            } catch (e) {
                console.warn("Không kiểm tra được khuyến mãi:", e);
            }
        };

        const kiemTra = async () => {
            if (dangChay) { canChayLai = true; return; }
            dangChay = true;
            try { await kiemTraMotLan(); }
            finally {
                dangChay = false;
                if (canChayLai && !huy) { canChayLai = false; kiemTra(); }
            }
        };

        kiemTra();
        const khiHienLai = () => { if (document.visibilityState === "visible") kiemTra(); };
        const timer = setInterval(khiHienLai, VOUCHER_POLL_MS);
        document.addEventListener("visibilitychange", khiHienLai);
        window.addEventListener("focus", kiemTra);
        return () => {
            huy = true;
            clearInterval(timer);
            document.removeEventListener("visibilitychange", khiHienLai);
            window.removeEventListener("focus", kiemTra);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [laKhachHang, uidThongBao]);

    /* ====== THÔNG BÁO SẮP HẾT HẠN / ĐÃ HẾT HẠN (VOUCHER + KHUYẾN MÃI) ======
       - Theo dõi các voucher / khuyến mãi khách đã thấy là "đang hoạt động" cùng ngày kết thúc của chúng.
       - Chạm từng mốc trong MOC_SAP_HET_HAN_MS (24 giờ, 30 phút) -> báo "sắp hết hạn" (mỗi mốc 1 lần cho mỗi ngày kết thúc)
       - Qua ngày kết thúc                         -> báo "đã hết hạn"
       - Mục biến mất TRƯỚC hạn (admin tắt / hết lượt) thì bỏ theo dõi, không báo hết hạn (đã có thông báo "ngưng" riêng).
       Việc đếm giờ làm tại máy khách (không gọi server); chỉ lấy lại danh sách mỗi HETHAN_LAM_MOI_MS. */
    useEffect(() => {
        if (!laKhachHang || !uidThongBao) return undefined;
        const trackKey = `fshop:hethan-theodoi:${uidThongBao}`;
        const baoKey = `fshop:hethan-dabao:${uidThongBao}`;
        const notiKey = `fshop:voucher-noti:${uidThongBao}`;
        const docJson = (key, macDinh) => {
            try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : macDinh; }
            catch { return macDinh; }
        };
        const ghiJson = (key, value) => {
            try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* bỏ qua */ }
        };
        const tenMuc = (km) => (String(km?.loaiGiam).toUpperCase() === "PHAN_TRAM"
            ? `${km.giaTriGiam}%` : formatGia(km?.giaTriGiam));
        const tao = (kind, it) => ({
            id: `HH-${kind}-${it.key}-${Date.now()}`,
            loai: it.loai,
            kind,
            ma: it.ma || "",
            ten: it.ten || "",
            muc: it.muc || "",
            hetHan: it.ngayKetThuc,
            mocLabel: it.moc ? nhanMoc(it.moc) : "",
            thoiGian: new Date().toISOString(),
            daDoc: false,
        });

        let huy = false;

        // Đối chiếu danh sách đang theo dõi với thời gian hiện tại -> sinh thông báo
        const danhGia = () => {
            if (huy) return;
            const theoDoi = docJson(trackKey, {});
            const daBao = docJson(baoKey, {});
            const nowMs = Date.now();
            const moi = [];
            let doiTheoDoi = false;
            let doiDaBao = false;

            Object.keys(theoDoi).forEach((k) => {
                const it = theoDoi[k];
                const end = new Date(it?.ngayKetThuc).getTime();
                if (Number.isNaN(end)) { delete theoDoi[k]; doiTheoDoi = true; return; }
                const conLai = end - nowMs;
                if (conLai <= 0) {
                    const mk = `HET|${k}|${it.ngayKetThuc}`;
                    if (!daBao[mk]) { daBao[mk] = nowMs; doiDaBao = true; moi.push(tao("HET", { ...it, key: k })); }
                    delete theoDoi[k]; doiTheoDoi = true;
                } else {
                    // Các mốc đã chạm tới (còn <= mốc). Mốc đầu tiên dùng khóa cũ (không kèm số) để không báo lại thông báo đã có.
                    const daChamMoc = MOC_SAP_HET_HAN_MS.filter((t) => conLai <= t);
                    if (daChamMoc.length > 0) {
                        const khoaMoc = (t) => (t === MOC_SAP_HET_HAN_MS[0]
                            ? `SAP|${k}|${it.ngayKetThuc}`
                            : `SAP|${k}|${it.ngayKetThuc}|${t}`);
                        const gapNhat = Math.min(...daChamMoc); // mốc gần hạn nhất đã chạm
                        const chuaBao = !daBao[khoaMoc(gapNhat)];
                        // Đánh dấu mọi mốc đã chạm; chỉ báo 1 thông báo (mốc gần nhất) để không báo dồn
                        daChamMoc.forEach((t) => {
                            if (!daBao[khoaMoc(t)]) { daBao[khoaMoc(t)] = nowMs; doiDaBao = true; }
                        });
                        if (chuaBao) moi.push(tao("SAP", { ...it, key: k, moc: gapNhat }));
                    }
                }
            });

            if (doiTheoDoi) ghiJson(trackKey, theoDoi);
            if (doiDaBao) {
                const keys = Object.keys(daBao);
                if (keys.length > 300) keys.sort((a, b) => daBao[a] - daBao[b]).slice(0, keys.length - 300).forEach((k) => delete daBao[k]);
                ghiJson(baoKey, daBao);
            }
            if (moi.length === 0) return;

            setThongBaoVoucher((prev) => {
                const next = [...moi, ...prev].slice(0, VOUCHER_NOTI_MAX);
                ghiJson(notiKey, next);
                return next;
            });

            const dau = moi[0];
            const ten = dau.loai === "KM" ? `Khuyến mãi "${dau.ten}"` : `Voucher ${dau.ma}`;
            const noiDung = dau.kind === "SAP" ? `⏳ ${ten} sắp hết hạn${dau.mocLabel ? ` (còn khoảng ${dau.mocLabel})` : ""}` : `⌛ ${ten} đã hết hạn`;
            showToast(moi.length > 1 ? `${noiDung} (+${moi.length - 1} thông báo khác)` : noiDung);
        };

        // Lấy danh sách đang chạy để cập nhật danh sách theo dõi (thêm mới / cập nhật ngày kết thúc / bỏ mục bị tắt trước hạn)
        const lamMoi = async () => {
            try {
                const [rv, rk] = await Promise.all([
                    fetch(`${API}/ma-giam-gia/dang-hoat-dong`, { cache: "no-store" }).catch(() => null),
                    fetch(`${API}/chuong-trinh-giam-gia/dang-hoat-dong`, { cache: "no-store" }).catch(() => null),
                ]);
                const dsVoucher = rv && rv.ok ? await rv.json().catch(() => null) : null;
                const dsKm = rk && rk.ok ? await rk.json().catch(() => null) : null;
                if (huy) return;

                // Từ đây đến hết hàm là đồng bộ: đọc - sửa - ghi danh sách theo dõi liền một mạch
                const theoDoi = docJson(trackKey, {});
                const nowMs = Date.now();
                const capNhat = (loai, ds, lay) => {
                    if (!Array.isArray(ds)) return; // lỗi mạng: giữ nguyên, lần sau thử lại
                    const dangCo = new Set();
                    ds.forEach((x) => {
                        if (!x?.ngayKetThuc) return;
                        const k = `${loai}-${x.id}`;
                        dangCo.add(k);
                        theoDoi[k] = { loai, ngayKetThuc: x.ngayKetThuc, ...lay(x) };
                    });
                    Object.keys(theoDoi).forEach((k) => {
                        if (!k.startsWith(`${loai}-`) || dangCo.has(k)) return;
                        const end = new Date(theoDoi[k].ngayKetThuc).getTime();
                        // Biến mất khi chưa tới hạn = bị tắt / hết lượt -> không theo dõi nữa
                        if (!Number.isNaN(end) && nowMs <= end) delete theoDoi[k];
                    });
                };
                capNhat("VC", dsVoucher, (v) => ({ ma: v.maVoucher, ten: v.tenVoucher }));
                // Khuyến mãi bị tắt thủ công (NGUNG_HOAT_DONG) thì không theo dõi
                capNhat("KM",
                    Array.isArray(dsKm) ? dsKm.filter((km) => String(km?.trangThai || "").toUpperCase() !== "NGUNG_HOAT_DONG") : dsKm,
                    (km) => ({ ten: km.tenChuongTrinh, muc: tenMuc(km) }));
                ghiJson(trackKey, theoDoi);
                danhGia();
            } catch (e) {
                console.warn("Không cập nhật được danh sách theo dõi hạn:", e);
            }
        };

        danhGia();
        lamMoi();
        const timerDem = setInterval(danhGia, 1000);
        const timerLamMoi = setInterval(() => { if (document.visibilityState === "visible") lamMoi(); }, HETHAN_LAM_MOI_MS);
        const khiHienLai = () => { if (document.visibilityState === "visible") lamMoi(); };
        document.addEventListener("visibilitychange", khiHienLai);
        window.addEventListener("focus", lamMoi);
        return () => {
            huy = true;
            clearInterval(timerDem);
            clearInterval(timerLamMoi);
            document.removeEventListener("visibilitychange", khiHienLai);
            window.removeEventListener("focus", lamMoi);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [laKhachHang, uidThongBao]);

    /* ====== THÔNG BÁO SẮP DIỄN RA (VOUCHER + KHUYẾN MÃI) ======
       - Lấy danh sách voucher / khuyến mãi CHƯA tới ngày bắt đầu (còn bật, chưa hết hạn / hết lượt).
       - Chạm từng mốc trong MOC_SAP_DIEN_RA_MS (24 giờ, 30 phút) trước giờ bắt đầu -> báo "sắp diễn ra"
         (mỗi mốc 1 lần cho mỗi ngày bắt đầu; vào muộn thì chỉ báo mốc gần nhất, không báo dồn).
       - Đến giờ bắt đầu thì thông báo "đang hoạt động / đang diễn ra" có sẵn ở trên sẽ tự báo tiếp.
       - Admin tắt hoặc đổi ngày bắt đầu -> mục đó bị bỏ / tính lại theo ngày mới.
       Việc đếm giờ làm tại máy khách; chỉ lấy lại danh sách mỗi HETHAN_LAM_MOI_MS. */
    useEffect(() => {
        if (!laKhachHang || !uidThongBao) return undefined;
        const baoKey = `fshop:sapdienra-dabao:${uidThongBao}`;
        const notiKey = `fshop:voucher-noti:${uidThongBao}`;
        const docJson = (key, macDinh) => {
            try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : macDinh; }
            catch { return macDinh; }
        };
        const ghiJson = (key, value) => {
            try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* bỏ qua */ }
        };
        const tenMuc = (km) => (String(km?.loaiGiam).toUpperCase() === "PHAN_TRAM"
            ? `${km.giaTriGiam}%` : formatGia(km?.giaTriGiam));
        const tao = (k, it, conLai) => ({
            id: `SOON-${k}-${Date.now()}`,
            doiTuong: it.loai === "KM" ? `KM|${k.split("-")[1]}` : `VC|${k.split("-")[1]}`,
            loai: it.loai,
            kind: "SOON",
            ma: it.ma || "",
            ten: it.ten || "",
            muc: it.muc || "",
            batDau: it.ngayBatDau,
            mocLabel: nhanConLai(conLai),
            thoiGian: new Date().toISOString(),
            daDoc: false,
        });

        let huy = false;
        let theoDoi = {}; // { "VC-3": { loai, ngayBatDau, ma, ten } , "KM-5": {...} }

        const danhGia = () => {
            if (huy) return;
            const nowMs = Date.now();
            const daBao = docJson(baoKey, {});
            const moi = [];
            let doiDaBao = false;

            Object.keys(theoDoi).forEach((k) => {
                const it = theoDoi[k];
                const batDau = layMocThoiGian(it?.ngayBatDau);
                if (Number.isNaN(batDau)) { delete theoDoi[k]; return; }
                const conLai = batDau - nowMs;
                if (conLai <= 0) { delete theoDoi[k]; return; } // đã bắt đầu -> thông báo "đang hoạt động" lo phần còn lại

                const daChamMoc = MOC_SAP_DIEN_RA_MS.filter((t) => conLai <= t);
                if (daChamMoc.length === 0) return;
                const khoaMoc = (t) => `SOON|${k}|${it.ngayBatDau}|${t}`;
                const gapNhat = Math.min(...daChamMoc);
                const chuaBao = !daBao[khoaMoc(gapNhat)];
                daChamMoc.forEach((t) => {
                    if (!daBao[khoaMoc(t)]) { daBao[khoaMoc(t)] = nowMs; doiDaBao = true; }
                });
                if (chuaBao) moi.push(tao(k, it, conLai));
            });

            if (doiDaBao) {
                const keys = Object.keys(daBao);
                if (keys.length > 300) keys.sort((a, b) => daBao[a] - daBao[b]).slice(0, keys.length - 300).forEach((k) => delete daBao[k]);
                ghiJson(baoKey, daBao);
            }
            if (moi.length === 0) return;

            const moiThat = themThongBaoKhongTrung(notiKey, moi, setThongBaoVoucher);
            if (moiThat.length === 0) return;

            const dau = moiThat[0];
            const ten = dau.loai === "KM" ? `Khuyến mãi "${dau.ten}"` : `Voucher ${dau.ma}`;
            const noiDung = `📅 ${ten} sắp diễn ra (còn ${dau.mocLabel})`;
            showToast(moiThat.length > 1 ? `${noiDung} (+${moiThat.length - 1} thông báo khác)` : noiDung);
        };

        // Lấy toàn bộ danh sách rồi lọc ra những mục "chưa bắt đầu" nhưng vẫn hợp lệ
        const lamMoi = async () => {
            try {
                const [rv, rk] = await Promise.all([
                    fetch(`${API}/ma-giam-gia`, { cache: "no-store" }).catch(() => null),
                    fetch(`${API}/chuong-trinh-giam-gia`, { cache: "no-store" }).catch(() => null),
                ]);
                const dsVoucher = rv && rv.ok ? await rv.json().catch(() => null) : null;
                const dsKm = rk && rk.ok ? await rk.json().catch(() => null) : null;
                if (huy) return;

                const nowMs = Date.now();
                const moiTheoDoi = {};
                const gom = (loai, ds, hopLe, lay) => {
                    if (!Array.isArray(ds)) { // lỗi mạng: giữ nguyên các mục cũ của loại này, lần sau thử lại
                        Object.keys(theoDoi).forEach((k) => { if (k.startsWith(`${loai}-`)) moiTheoDoi[k] = theoDoi[k]; });
                        return;
                    }
                    ds.forEach((x) => {
                        if (!x?.ngayBatDau || !hopLe(x)) return;
                        const batDau = layMocThoiGian(x.ngayBatDau);
                        if (Number.isNaN(batDau) || batDau <= nowMs) return; // đã bắt đầu rồi -> không phải "sắp diễn ra"
                        moiTheoDoi[`${loai}-${x.id}`] = { loai, ngayBatDau: x.ngayBatDau, ...lay(x) };
                    });
                };
                const chuaHetHan = (x) => {
                    if (!x.ngayKetThuc) return true;
                    const kt = layMocThoiGian(x.ngayKetThuc);
                    return Number.isNaN(kt) || nowMs <= kt;
                };
                gom("VC", dsVoucher,
                    (v) => String(v.trangThai || "").toUpperCase() === "HOAT_DONG"
                        && chuaHetHan(v)
                        && !(v.soLuong != null && Number(v.soLuongDaDung || 0) >= Number(v.soLuong)),
                    (v) => ({ ma: v.maVoucher, ten: v.tenVoucher }));
                gom("KM", dsKm,
                    (km) => !["NGUNG_HOAT_DONG", "HET_HAN"].includes(String(km.trangThai || "").toUpperCase())
                        && chuaHetHan(km)
                        && Number(km.giaTriGiam) > 0,
                    (km) => ({ ten: km.tenChuongTrinh, muc: tenMuc(km) }));
                theoDoi = moiTheoDoi;
                danhGia();
            } catch (e) {
                console.warn("Không cập nhật được danh sách sắp diễn ra:", e);
            }
        };

        lamMoi();
        const timerDem = setInterval(danhGia, 1000);
        const timerLamMoi = setInterval(() => { if (document.visibilityState === "visible") lamMoi(); }, HETHAN_LAM_MOI_MS);
        const khiHienLai = () => { if (document.visibilityState === "visible") lamMoi(); };
        document.addEventListener("visibilitychange", khiHienLai);
        window.addEventListener("focus", lamMoi);
        return () => {
            huy = true;
            clearInterval(timerDem);
            clearInterval(timerLamMoi);
            document.removeEventListener("visibilitychange", khiHienLai);
            window.removeEventListener("focus", lamMoi);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [laKhachHang, uidThongBao]);

    const capNhatThongBao = (fn) => {
        setThongBaoVoucher((prev) => {
            const next = fn(prev);
            try { localStorage.setItem(`fshop:voucher-noti:${uidThongBao}`, JSON.stringify(next)); } catch { /* bỏ qua */ }
            return next;
        });
    };
    const docThongBao = () => capNhatThongBao((list) => list.map((n) => ({ ...n, daDoc: true })));
    const xoaThongBao = () => capNhatThongBao(() => []);

    const xemSanPham = async (sp) => {
        // Luôn đọc lại sản phẩm + biến thể từ backend khi mở chi tiết.
        // Danh sách ngoài chỉ dùng để hiển thị nhanh; không dùng làm nguồn dữ liệu chi tiết cuối cùng.
        const productId = sp?.id;
        let productMoi = { ...sp, chiTiets: Array.isArray(sp?.chiTiets) ? sp.chiTiets : [] };
        if (productId != null) {
            try {
                const [productResponse, variantResponse] = await Promise.all([
                    fetch(`${API}/san-pham/${productId}`, { cache: "no-store" }),
                    fetch(`${API}/san-pham/${productId}/chi-tiet`, { cache: "no-store" }),
                ]);
                const [productFresh, variantsFresh] = await Promise.all([
                    productResponse.ok ? productResponse.json() : Promise.resolve(null),
                    variantResponse.ok ? variantResponse.json() : Promise.resolve(null),
                ]);
                if (productFresh && typeof productFresh === "object") {
                    productMoi = { ...productMoi, ...productFresh };
                }
                if (Array.isArray(variantsFresh)) {
                    productMoi.chiTiets = variantsFresh;
                }
            } catch (error) {
                console.warn("Không tải được dữ liệu chi tiết mới nhất, tạm dùng dữ liệu danh sách:", error);
            }
        }
        setSelectedProduct(productMoi);
        try { sessionStorage.setItem("fshop:current-product", JSON.stringify(productMoi)); } catch { /* bỏ qua nếu storage đầy */ }
        setPage("detail");
        window.scrollTo({ top: 0, behavior: "smooth" });
    };

    const themVaoGio = async (sp, ct = null, sl = 1, opts = {}) => {
        if (!taiKhoan) { setPage("login"); return false; }
        if (String(taiKhoan.vaiTro || "").toUpperCase() !== "KHACH_HANG") { alert("Chỉ KH mới thêm giỏ"); return false; }
        // ⭐ CHẶN THÊM VÀO GIỎ NẾU SẢN PHẨM NGỪNG HOẠT ĐỘNG
        if (!isHoatDong(sp.trangThai)) {
            alert("Sản phẩm này hiện đã ngừng kinh doanh.");
            return false;
        }
        if (!ct?.id) { alert("SP chưa có biến thể"); return false; }
        const vId = ct.id;
        const ton = Number(ct.soLuongTon ?? 0);
        if (ton <= 0) { alert("SP đã hết hàng"); return false; }

        // Xác nhận trước khi thực hiện thêm sản phẩm vào giỏ hàng.
        // "Mua ngay" đi thẳng tới thanh toán nên không hỏi xác nhận thêm giỏ.
        if (!opts.skipConfirm) {
            const xacNhanThem = window.confirm("Bạn xác nhận thêm vào giỏ hàng không?");
            if (!xacNhanThem) return false;
        }

        let ghId = gioHangId;
        if (!ghId) ghId = await taiGioHang(taiKhoan, sanPhams);
        if (!ghId) { alert("Không khởi tạo được giỏ"); return false; }
        const slThem = Math.max(1, Number(sl) || 1);
        const ex = gioHang.find((i) => i.variantId === vId);
        try {
            if (ex) {
                const slMoi = opts.replaceQty ? slThem : ex.soLuong + slThem;
                if (slMoi > ton) { alert(`Chỉ còn ${ton} SP`); return false; }
                const r = await fetch(`${API}/gio-hang/chi-tiet/${ex.id}`, {
                    method: "PUT", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ gioHang: { id: ghId }, sanPhamChiTiet: { id: vId }, soLuong: slMoi }),
                });
                if (!r.ok) { const t = await r.text(); throw new Error(t || "Lỗi"); }
                setGioHang((o) => o.map((i) => i.variantId === vId ? { ...i, soLuong: slMoi } : i));
                if (!opts.skipConfirm) showToast("Đã cập nhật số lượng");
                return true;
            }
            const slMoi = Math.min(slThem, ton);
            const r = await fetch(`${API}/gio-hang/chi-tiet`, {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ gioHang: { id: ghId }, sanPhamChiTiet: { id: vId }, soLuong: slMoi }),
            });
            const t = await r.text();
            let d = null;
            try { d = t ? JSON.parse(t) : null; } catch { d = null; }
            if (!r.ok) throw new Error(d?.message || d?.error || t || "Lỗi");
            setGioHang((o) => [...o, { id: d.id, variantId: vId, sanPham: sp, chiTiet: d.sanPhamChiTiet || ct, soLuong: d.soLuong }]);
            if (!opts.skipConfirm) showToast("Đã thêm vào giỏ");
            return true;
        } catch (e) { console.error(e); alert(e.message || "Lỗi"); return false; }
    };

    const tangSoLuong = async (vId) => {
        const it = gioHang.find((i) => i.variantId === vId);
        if (!it) return;
        // ⭐ CHẶN TĂNG SỐ LƯỢNG NẾU SẢN PHẨM NGỪNG HOẠT ĐỘNG
        if (!isHoatDong(it.sanPham?.trangThai)) {
            alert("Sản phẩm này hiện đã ngừng kinh doanh.");
            return;
        }
        const ton = Number(it.chiTiet?.soLuongTon ?? 0);
        const slMoi = it.soLuong + 1;
        if (ton > 0 && slMoi > ton) { alert(`Chỉ còn ${ton}`); return; }
        try {
            const r = await fetch(`${API}/gio-hang/chi-tiet/${it.id}`, {
                method: "PUT", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ gioHang: { id: gioHangId }, sanPhamChiTiet: { id: vId }, soLuong: slMoi }),
            });
            if (!r.ok) { const t = await r.text(); throw new Error(t || "Lỗi"); }
            setGioHang((o) => o.map((i) => i.variantId === vId ? { ...i, soLuong: slMoi } : i));
        } catch (e) { console.error(e); alert(e.message || "Lỗi"); }
    };

    const giamSoLuong = async (vId) => {
        const it = gioHang.find((i) => i.variantId === vId);
        if (!it) return;
        if (it.soLuong <= 1) { await xoaKhoiGio(vId); return; }
        const slMoi = it.soLuong - 1;
        try {
            const r = await fetch(`${API}/gio-hang/chi-tiet/${it.id}`, {
                method: "PUT", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ gioHang: { id: gioHangId }, sanPhamChiTiet: { id: vId }, soLuong: slMoi }),
            });
            if (!r.ok) { const t = await r.text(); throw new Error(t || "Lỗi"); }
            setGioHang((o) => o.map((i) => i.variantId === vId ? { ...i, soLuong: slMoi } : i));
        } catch (e) { console.error(e); alert(e.message || "Lỗi"); }
    };

    const xoaKhoiGio = async (vId) => {
        const it = gioHang.find((i) => i.variantId === vId);
        if (!it) return;
        try {
            const r = await fetch(`${API}/gio-hang/chi-tiet/${it.id}`, { method: "DELETE" });
            if (!r.ok) { const t = await r.text(); throw new Error(t || "Lỗi"); }
            setGioHang((o) => o.filter((i) => i.variantId !== vId));
            setSelectedVariantIds((p) => p.filter((id) => id !== vId));
            showToast("Đã xóa khỏi giỏ");
        } catch (e) { console.error(e); alert(e.message || "Lỗi"); }
    };

    const capNhatSoLuong = async (itemId, vId, slMoi) => {
        const sl = Math.max(1, Number(slMoi) || 1);
        try {
            const r = await fetch(`${API}/gio-hang/chi-tiet/${itemId}`, {
                method: "PUT", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ gioHang: { id: gioHangId }, sanPhamChiTiet: { id: vId }, soLuong: sl }),
            });
            if (!r.ok) { const t = await r.text(); throw new Error(t || "Lỗi"); }
            setGioHang((o) => o.map((i) => i.variantId === vId ? { ...i, soLuong: sl } : i));
            return true;
        } catch (e) { console.error(e); alert(e.message || "Lỗi"); return false; }
    };

    const dangDoiBienTheRef = useRef(false);
    const capNhatBienThe = async (vIdCu, ctMoi, slMoi) => {
        // Bấm "Lưu thay đổi" 2 lần liên tiếp làm 2 request cùng thêm 1 biến thể → trùng khóa DB
        if (dangDoiBienTheRef.current) return false;
        dangDoiBienTheRef.current = true;
        try {
            return await capNhatBienTheCore(vIdCu, ctMoi, slMoi);
        } finally {
            dangDoiBienTheRef.current = false;
        }
    };

    const capNhatBienTheCore = async (vIdCu, ctMoi, slMoi) => {
        const itCu = gioHang.find((i) => i.variantId === vIdCu);
        if (!itCu) return false;
        // ⭐ CHẶN CẬP NHẬT BIẾN THỂ NẾU SẢN PHẨM NGỪNG HOẠT ĐỘNG
        if (!isHoatDong(itCu.sanPham?.trangThai)) {
            alert("Sản phẩm này hiện đã ngừng kinh doanh, không thể thay đổi.");
            return false;
        }
        if (!ctMoi?.id) { alert("Biến thể không hợp lệ"); return false; }
        const sl = Math.max(1, Number(slMoi) || 1);
        const tonMoi = Number(ctMoi.soLuongTon ?? 0);
        if (tonMoi > 0 && sl > tonMoi) { alert(`Chỉ còn ${tonMoi}`); return false; }
        if (ctMoi.id === vIdCu) {
            if (sl === itCu.soLuong) return true;
            return await capNhatSoLuong(itCu.id, vIdCu, sl);
        }
        const itTrung = gioHang.find((i) => i.variantId === ctMoi.id);
        try {
            if (itTrung) {
                const slGop = itTrung.soLuong + sl;
                if (tonMoi > 0 && slGop > tonMoi) { alert(`Chỉ còn ${tonMoi}`); return false; }
                const r1 = await fetch(`${API}/gio-hang/chi-tiet/${itTrung.id}`, {
                    method: "PUT", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ gioHang: { id: gioHangId }, sanPhamChiTiet: { id: ctMoi.id }, soLuong: slGop }),
                });
                if (!r1.ok) throw new Error("Lỗi 1");
                const r2 = await fetch(`${API}/gio-hang/chi-tiet/${itCu.id}`, { method: "DELETE" });
                if (!r2.ok) throw new Error("Lỗi 2");
                setGioHang((o) => o.filter((i) => i.variantId !== vIdCu).map((i) => i.variantId === ctMoi.id ? { ...i, soLuong: slGop } : i));
                setSelectedVariantIds((p) => { const n = p.filter((id) => id !== vIdCu); if (!n.includes(ctMoi.id)) n.push(ctMoi.id); return n; });
            } else {
                const r1 = await fetch(`${API}/gio-hang/chi-tiet/${itCu.id}`, { method: "DELETE" });
                if (!r1.ok) throw new Error("Lỗi 1");
                const r2 = await fetch(`${API}/gio-hang/chi-tiet`, {
                    method: "POST", headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ gioHang: { id: gioHangId }, sanPhamChiTiet: { id: ctMoi.id }, soLuong: sl }),
                });
                const t = await r2.text();
                let d = null;
                try { d = t ? JSON.parse(t) : null; } catch { d = null; }
                if (!r2.ok) throw new Error(d?.message || d?.error || t || "Lỗi");
                setGioHang((o) => o.map((i) => i.variantId === vIdCu ? { ...i, id: d?.id ?? i.id, variantId: ctMoi.id, chiTiet: d?.sanPhamChiTiet || ctMoi, soLuong: d?.soLuong || sl } : i));
                setSelectedVariantIds((p) => p.map((id) => id === vIdCu ? ctMoi.id : id));
            }
            showToast("Đã cập nhật SP");
            return true;
        } catch (e) {
            console.error(e);
            alert(e.message || "Lỗi");
            // Có thể dòng cũ đã bị xóa trên server → tải lại giỏ để giao diện khớp dữ liệu thật
            await taiGioHang(taiKhoan, sanPhams);
            return false;
        }
    };

    const tongSoLuong = gioHang.reduce((t, i) => t + i.soLuong, 0);
    // Sản phẩm ngừng kinh doanh không hiển thị ở trang chủ / danh sách / yêu thích.
    // Vẫn giữ `sanPhams` đầy đủ để giỏ hàng cũ còn map được thông tin sản phẩm.
    const sanPhamsHienThi = sanPhams.filter((sp) => isHoatDong(sp.trangThai));
    if (sepayReturn) {
        return <SePayPaymentReturn
            hoaDonId={sepayReturn.hoaDonId}
            ketQua={sepayReturn.ketQua}
        />;
    }

    if (page === "returns") {
        if (!taiKhoan) return <Login setPage={setPage} onLoginSuccess={xuLyDangNhapThanhCong} />;
        return <><Header page={page} setPage={setPage} search={search} setSearch={setSearch} tongSoLuong={tongSoLuong} taiKhoan={taiKhoan} dangXuat={dangXuat} thuongHieuList={thuongHieuList} danhMucList={danhMucList} chonThuongHieu={chonThuongHieu} chonDanhMuc={chonDanhMuc} yeuThichCount={yeuThichIds.length} moTrangYeuThich={moTrangYeuThich} thongBaoVoucher={thongBaoVoucher} docThongBao={docThongBao} xoaThongBao={xoaThongBao} /><Returns mode="customer" taiKhoan={taiKhoan} hoaDon={hoaDonCanTra} onBack={() => { setPage("orders"); setHoaDonCanTra(null); }} /></>;
    }

    if (page === "admin") {
        const v = String(taiKhoan?.vaiTro || "").toUpperCase();
        if (v === "QUAN_TRI") return <AdminDashboard dangXuat={dangXuat} taiKhoan={taiKhoan} />;
        if (v === "NHAN_VIEN" || v === "NHÂN_VIÊN") return <EmployeeDashboard taiKhoan={taiKhoan} dangXuat={dangXuat} onBackToShop={() => setPage("home")} />;
        return <Login setPage={setPage} onLoginSuccess={xuLyDangNhapThanhCong} />;
    }
    if (page === "employee") {
        const v = String(taiKhoan?.vaiTro || "").toUpperCase();
        if (v !== "NHAN_VIEN" && v !== "NHÂN_VIÊN") return <Login setPage={setPage} onLoginSuccess={xuLyDangNhapThanhCong} />;
        return <EmployeeDashboard taiKhoan={taiKhoan} dangXuat={dangXuat} onBackToShop={() => setPage("home")} />;
    }
    if (page === "login") return <Login setPage={setPage} onLoginSuccess={xuLyDangNhapThanhCong} />;
    if (page === "register") return <Register setPage={setPage} />;

    const demDanhMuc = {};
    sanPhamsHienThi.forEach((sp) => {
        const k = chuanHoaTen(sp?.danhMuc?.tenDanhMuc);
        if (k) demDanhMuc[k] = (demDanhMuc[k] || 0) + 1;
    });
    const gioHangDuocChon = gioHang.filter((i) => selectedVariantIds.includes(i.variantId));
    const tongTienDuocChon = gioHangDuocChon.reduce((t, i) => {
        const g = i.chiTiet?.giaBan || i.sanPham?.giaBan || 0;
        return t + Number(g) * i.soLuong;
    }, 0);

    return (
        <div className="fshop">
            <Header page={page} setPage={setPage} search={search} setSearch={setSearch}
                    demDanhMuc={demDanhMuc} tongSanPham={sanPhamsHienThi.length}
                    tongSoLuong={tongSoLuong} taiKhoan={taiKhoan} dangXuat={dangXuat}
                    thuongHieuList={thuongHieuList} danhMucList={danhMucList}
                    chonThuongHieu={chonThuongHieu} chonDanhMuc={chonDanhMuc}
                    yeuThichCount={yeuThichIds.length} moTrangYeuThich={moTrangYeuThich} thongBaoVoucher={thongBaoVoucher} docThongBao={docThongBao} xoaThongBao={xoaThongBao} />

            {page === "home" && <Home sanPhams={sanPhamsHienThi} loading={loading} xemSanPham={xemSanPham}
                                      themVaoGio={themVaoGio} setPage={setPage} thuongHieuList={thuongHieuList}
                                      danhMucList={danhMucList} chonThuongHieu={chonThuongHieu} chonDanhMuc={chonDanhMuc}
                                      yeuThichIds={yeuThichIds} toggleYeuThich={toggleYeuThich} khuyenMaiActive={khuyenMaiActive} />}

            {page === "products" && <ProductList sanPhams={sanPhamsHienThi} loading={loading} search={search}
                                                 setSearch={setSearch} xemSanPham={xemSanPham} themVaoGio={themVaoGio}
                                                 thuongHieuList={thuongHieuList} danhMucList={danhMucList}
                                                 brand={locBrand} setBrand={setLocBrand} danhMucLoc={locDanhMuc} setDanhMucLoc={setLocDanhMuc}
                                                 yeuThichIds={yeuThichIds} toggleYeuThich={toggleYeuThich} khuyenMaiActive={khuyenMaiActive} />}

            {page === "detail" && selectedProduct && (
                <ProductDetail
                    key={selectedProduct.id}
                    sanPham={selectedProduct}
                    themVaoGio={themVaoGio}
                    setSelectedVariantIds={setSelectedVariantIds}
                    setPage={setPage}
                    khuyenMaiActive={khuyenMaiActive}
                />
            )}

            {page === "cart" && <Cart gioHang={gioHang} tangSoLuong={tangSoLuong}
                                      giamSoLuong={giamSoLuong} xoaKhoiGio={xoaKhoiGio} setPage={setPage} taiKhoan={taiKhoan}
                                      selectedVariantIds={selectedVariantIds} setSelectedVariantIds={setSelectedVariantIds}
                                      capNhatSoLuong={capNhatSoLuong} capNhatBienThe={capNhatBienThe}
                                      khuyenMaiActive={khuyenMaiActive} />}

            {page === "orders" && (
                <OrderHistory
                    taiKhoan={taiKhoan}
                    setPage={setPage}
                    onRequestReturn={(hoaDon) => {
                        setHoaDonCanTra(hoaDon);
                        setPage("returns");
                    }}
                />
            )}

            {page === "favorites" && <FavoriteProducts sanPhams={sanPhamsHienThi} yeuThichIds={yeuThichIds}
                                                       loading={loading} xemSanPham={xemSanPham} themVaoGio={themVaoGio}
                                                       toggleYeuThich={toggleYeuThich} xoaTatCaYeuThich={xoaTatCaYeuThich}
                                                       setPage={setPage} khuyenMaiActive={khuyenMaiActive} />}

            {page === "khuyen-mai" && <Suspense fallback={<div className="page-loading">Đang tải…</div>}><KhuyenMai setPage={setPage} /></Suspense>}
            {page === "contact" && (
                <Suspense fallback={<div className="page-loading">Đang tải…</div>}><Contact setPage={setPage} /></Suspense>
            )}
            {page === "checkout" && <Checkout gioHang={gioHangDuocChon} tatCaGioHang={gioHang}
                                              gioHangId={gioHangId} tongTien={tongTienDuocChon} setPage={setPage}
                                              setGioHang={setGioHang} setSelectedVariantIds={setSelectedVariantIds}
                                              khuyenMaiActive={khuyenMaiActive} />}

            <Footer setPage={setPage} />

            {!["QUAN_TRI", "NHAN_VIEN", "NHÂN_VIÊN"].includes(String(taiKhoan?.vaiTro || "").toUpperCase()) && (
                <Suspense fallback={null}><ChatWidget taiKhoan={taiKhoan} setPage={setPage} /></Suspense>
            )}

            {toast && <div className="toast"><span>✓</span>{toast}</div>}
        </div>
    );
}

function ThongBaoVoucher({ list = [], onRead, onClear }) {
    const [mo, setMo] = useState(false);
    const [viTri, setViTri] = useState({ top: 70, right: 16 });
    const nutRef = useRef(null);
    const hopRef = useRef(null);
    const chuaDoc = list.filter((n) => !n.daDoc).length;

    const dong = () => { setMo(false); if (chuaDoc > 0) onRead?.(); };
    const bam = () => {
        if (mo) { dong(); return; }
        const r = nutRef.current?.getBoundingClientRect();
        if (r) setViTri({ top: r.bottom + 8, right: Math.max(8, window.innerWidth - r.right) });
        setMo(true);
    };

    useEffect(() => {
        if (!mo) return undefined;
        const ngoai = (e) => {
            if (hopRef.current?.contains(e.target) || nutRef.current?.contains(e.target)) return;
            setMo(false);
            onRead?.();
        };
        document.addEventListener("mousedown", ngoai);
        return () => document.removeEventListener("mousedown", ngoai);
    }, [mo, onRead]);

    return (
        <>
            <button ref={nutRef} type="button" className="site-action mini-action" onClick={bam} aria-label="Thông báo ưu đãi">
                <span className="mini-icon">🔔{chuaDoc > 0 && <b className="favorite-header-count">{chuaDoc}</b>}</span>
                <span><small>Thông báo</small><strong>{chuaDoc > 0 ? `${chuaDoc} mới` : "Ưu đãi"}</strong></span>
            </button>
            {mo && (
                <div ref={hopRef} style={{ position: "fixed", top: viTri.top, right: viTri.right, width: "min(360px, calc(100vw - 16px))", maxHeight: 440, overflowY: "auto", background: "#fff", border: "1px solid #eee", borderRadius: 12, boxShadow: "0 12px 40px rgba(0,0,0,.18)", zIndex: 10001 }}>
                    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "12px 14px", borderBottom: "1px solid #f0f0f0", position: "sticky", top: 0, background: "#fff" }}>
                        <strong style={{ fontSize: 14 }}>Thông báo ưu đãi</strong>
                        {list.length > 0 && (
                            <button type="button" onClick={() => onClear?.()} style={{ border: 0, background: "transparent", color: "#c0392b", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>Xóa tất cả</button>
                        )}
                    </div>
                    {list.length === 0 ? (
                        <div style={{ padding: "28px 16px", textAlign: "center", color: "#888", fontSize: 13 }}>Chưa có thông báo nào.</div>
                    ) : list.map((n) => {
                        const bat = n.kind === "ON";
                        const sap = n.kind === "SAP";
                        const het = n.kind === "HET";
                        const soon = n.kind === "SOON";
                        const laKM = n.loai === "KM";
                        const gioHetHan = n.hetHan ? new Date(n.hetHan).toLocaleString("vi-VN") : "";
                        const gioBatDau = n.batDau ? dinhDangMocThoiGian(n.batDau) : "";
                        return (
                            <div key={n.id} style={{ display: "flex", gap: 10, padding: "12px 14px", borderBottom: "1px solid #f6f6f6", background: n.daDoc ? "#fff" : (bat ? "#f3fbf5" : soon ? "#f2f8ff" : sap ? "#fffaf0" : "#fff6f5") }}>
                                <span style={{ flexShrink: 0, width: 32, height: 32, borderRadius: "50%", display: "grid", placeItems: "center", background: bat ? "#eaf7ed" : soon ? "#e3f0ff" : sap ? "#fff1cc" : "#fdecea", fontSize: 16 }}>{bat ? (laKM ? "🔥" : "🎁") : soon ? "📅" : sap ? "⏳" : het ? "⌛" : "⛔"}</span>
                                <div style={{ minWidth: 0, flex: 1 }}>
                                    <div style={{ fontSize: 13, fontWeight: 700, color: bat ? "#24833b" : soon ? "#1f6fbf" : sap ? "#b9770e" : "#c0392b" }}>
                                        {laKM ? (bat ? "Khuyến mãi đang diễn ra" : soon ? "Khuyến mãi sắp diễn ra" : sap ? "Khuyến mãi sắp hết hạn" : het ? "Khuyến mãi đã hết hạn" : "Khuyến mãi đã ngưng") : (bat ? "Voucher đang hoạt động" : soon ? "Voucher sắp diễn ra" : sap ? "Voucher sắp hết hạn" : het ? "Voucher đã hết hạn" : "Voucher đã ngưng hoạt động")}
                                    </div>
                                    <div style={{ fontSize: 13, color: "#333", marginTop: 2, overflowWrap: "anywhere" }}>
                                        {laKM ? (<><strong>{n.ten}</strong>{n.muc ? ` — giảm ${n.muc}` : ""}</>) : (<><strong>{n.ma}</strong>{n.ten ? ` — ${n.ten}` : ""}</>)}
                                    </div>
                                    <div style={{ fontSize: 12, color: "#777", marginTop: 3 }}>
                                        {soon ? (laKM ? `${n.mocLabel ? `Còn khoảng ${n.mocLabel}. ` : ""}Bắt đầu lúc ${gioBatDau}. Chuẩn bị mua sắm để hưởng giá giảm.` : `${n.mocLabel ? `Còn khoảng ${n.mocLabel}. ` : ""}Bắt đầu lúc ${gioBatDau}. Hãy chuẩn bị dùng khi thanh toán.`) : sap ? (laKM ? `${n.mocLabel ? `Còn khoảng ${n.mocLabel}. ` : ""}Kết thúc lúc ${gioHetHan}. Mua ngay để hưởng giá giảm.` : `${n.mocLabel ? `Còn khoảng ${n.mocLabel}. ` : ""}Hết hạn lúc ${gioHetHan}. Dùng ngay khi thanh toán.`) : het ? (laKM ? `Chương trình đã kết thúc lúc ${gioHetHan}.` : `Voucher đã hết hạn lúc ${gioHetHan}, không còn dùng được nữa.`) : laKM ? (bat ? "Giá đã được giảm sẵn trên sản phẩm áp dụng." : "Chương trình này không còn áp dụng nữa.") : (bat ? "Bạn có thể dùng ngay khi thanh toán." : "Voucher này không còn dùng được nữa.")}
                                    </div>
                                    <div style={{ fontSize: 11, color: "#aaa", marginTop: 3 }}>{new Date(n.thoiGian).toLocaleString("vi-VN")}</div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </>
    );
}

function Header({ page, setPage, search, setSearch, tongSoLuong, taiKhoan, dangXuat,
                    thuongHieuList = [], danhMucList = [], chonThuongHieu, chonDanhMuc,
                    yeuThichCount = 0, moTrangYeuThich, demDanhMuc = {}, tongSanPham = 0,
                    thongBaoVoucher = [], docThongBao = () => {}, xoaThongBao = () => {} }) {
    const [menuMo, setMenuMo] = useState(null);
    const [menuTaiKhoan, setMenuTaiKhoan] = useState(false);
    const taiKhoanWrapRef = useRef(null);
    const submitSearch = () => { setPage("products"); setMenuMo(null); };
    const vaiTro = String(taiKhoan?.vaiTro || "").toUpperCase();

    // Đóng dropdown tài khoản khi bấm ra ngoài
    useEffect(() => {
        if (!menuTaiKhoan) return undefined;
        const ngoai = (e) => {
            if (taiKhoanWrapRef.current?.contains(e.target)) return;
            setMenuTaiKhoan(false);
        };
        document.addEventListener("mousedown", ngoai);
        return () => document.removeEventListener("mousedown", ngoai);
    }, [menuTaiKhoan]);

    const handleDangXuat = () => {
        setMenuTaiKhoan(false);
        dangXuat();
    };

    // Style chung cho các nút Menu
    const navBtnStyle = (isActive) => ({
        color: isActive ? "#fff" : "#ccc",
        background: "transparent",
        border: "none",
        cursor: "pointer",
        fontWeight: "600",
        fontSize: "14px",
        whiteSpace: "nowrap",
        padding: "8px 0"
    });

    return (
        <header className="site-header" style={{ background: "#1a1a1a", width: "100%", position: "relative", zIndex: 100 }}>
            {/* Tăng padding 2 bên lên 24px, dùng nowrap để ép 1 dòng */}
            <div style={{ display: "flex", flexWrap: "nowrap", alignItems: "center", justifyContent: "space-between", gap: "10px", width: "100%", maxWidth: "1400px", padding: "12px 24px", boxSizing: "border-box", margin: "0 auto" }}>

                {/* BÊN TRÁI: Logo + Menu (Thu hẹp gap) */}
                <div style={{ display: "flex", alignItems: "center", gap: "16px", flexShrink: 0 }}>
                    <button type="button" onClick={() => setPage("home")} style={{ display: "flex", alignItems: "center", gap: "8px", background: "transparent", border: "none", cursor: "pointer", padding: 0 }}>
                        <span style={{ background: "#dc2626", color: "#fff", width: "36px", height: "36px", display: "flex", alignItems: "center", justifyContent: "center", borderRadius: "8px", fontWeight: "bold", fontSize: "20px" }}>F</span>
                        <span style={{ color: "#fff", fontSize: "22px", fontWeight: "bold" }}>FShop</span>
                    </button>

                    <nav style={{ display: "flex", alignItems: "center", gap: "16px" }}>
                        <button type="button" style={navBtnStyle(page === "home")} onClick={() => setPage("home")}>Trang chủ</button>
                        <button type="button" style={navBtnStyle(page === "products")} onClick={() => setPage("products")}>Sản phẩm</button>
                        <button type="button" style={navBtnStyle(menuMo === "danhmuc")} onClick={() => setMenuMo(menuMo === "danhmuc" ? null : "danhmuc")}>Danh mục </button>
                        <button type="button" style={navBtnStyle(menuMo === "thuonghieu")} onClick={() => setMenuMo(menuMo === "thuonghieu" ? null : "thuonghieu")}>Thương hiệu</button>
                        <button type="button" style={navBtnStyle(page === "khuyen-mai")} onClick={() => setPage("khuyen-mai")}>Khuyến mãi</button>
                        <button type="button" style={navBtnStyle(page === "contact")} onClick={() => { setMenuMo(null); setPage("contact"); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Liên hệ</button>
                    </nav>
                </div>

                {/* Ở GIỮA: Thanh tìm kiếm (Thu nhỏ maxWidth lại) */}
                <div style={{ flex: "1 1 auto", display: "flex", justifyContent: "center", maxWidth: "320px", margin: "0 12px" }}>
                    <form onSubmit={(e) => { e.preventDefault(); submitSearch(); }}
                          style={{
                              display: "flex", width: "100%", margin: 0, padding: "3px",
                              background: "#fff", borderRadius: "8px",
                              height: "38px", boxSizing: "border-box", alignItems: "center",
                              border: "1px solid #e5e7eb"
                          }}>
                        <input
                            type="text"
                            placeholder="Tìm kiếm sản phẩm..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                            style={{
                                flex: 1, minWidth: 0, border: "none", outline: "none",
                                background: "transparent", padding: "0 10px",
                                fontSize: "13px", color: "#333", height: "100%"
                            }}
                        />
                        <button
                            type="submit"
                            style={{
                                width: "44px", height: "100%", background: "#dc2626",
                                border: "none", borderRadius: "6px", color: "#fff",
                                cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", flexShrink: 0
                            }}
                        >
                            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                                <circle cx="11" cy="11" r="8"></circle>
                                <line x1="21" y1="21" x2="16.65" y2="16.65"></line>
                            </svg>
                        </button>
                    </form>
                </div>

                {/* BÊN PHẢI: Các Icon (Thu hẹp gap để không bị tràn) */}
                <div style={{ display: "flex", alignItems: "center", gap: "14px", flexShrink: 0 }}>
                    {vaiTro === "QUAN_TRI" && <button type="button" style={{ background: "#dc2626", color: "#fff", border: "none", padding: "6px 10px", borderRadius: "6px", cursor: "pointer", whiteSpace: "nowrap", fontSize: "13px", fontWeight: "600" }} onClick={() => setPage("admin")}>Admin</button>}
                    {(vaiTro === "NHAN_VIEN" || vaiTro === "NHÂN_VIÊN") && <button type="button" style={{ background: "#dc2626", color: "#fff", border: "none", padding: "6px 10px", borderRadius: "6px", cursor: "pointer", whiteSpace: "nowrap", fontSize: "13px", fontWeight: "600" }} onClick={() => setPage("employee")}>Nhân viên</button>}

                    {!taiKhoan && (<>
                        <button type="button" style={{ background: "transparent", color: "#fff", border: "1px solid #fff", padding: "6px 10px", borderRadius: "6px", cursor: "pointer", whiteSpace: "nowrap", fontSize: "13px" }} onClick={() => setPage("login")}>Đăng nhập</button>
                        <button type="button" style={{ background: "#fff", color: "#000", border: "1px solid #fff", padding: "6px 10px", borderRadius: "6px", cursor: "pointer", whiteSpace: "nowrap", fontSize: "13px", fontWeight: "600" }} onClick={() => setPage("register")}>Đăng ký</button>
                    </>)}

                    {taiKhoan && (
                        <>
                            {/* Yêu thích */}
                            <button type="button" onClick={moTrangYeuThich} style={{ background: "transparent", color: "#fff", border: "none", cursor: "pointer", display: "flex", alignItems: "center", gap: "5px", whiteSpace: "nowrap", padding: 0 }}>
                                <span style={{ fontSize: "18px", position: "relative", lineHeight: 1 }}>
                                    {yeuThichCount > 0 ? "♥" : "♡"}
                                    {yeuThichCount > 0 && <b style={{ position: "absolute", top: "-4px", right: "-6px", background: "#dc2626", color: "#fff", fontSize: "9px", padding: "1px 3px", borderRadius: "10px" }}>{yeuThichCount}</b>}
                                </span>
                                <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", lineHeight: "1.1" }}>
                                    <small style={{ fontSize: "10px", color: "#999" }}>Yêu thích</small>
                                    <strong style={{ fontSize: "12px" }}>{yeuThichCount} SP</strong>
                                </div>
                            </button>

                            {/* Đơn hàng */}
                            {vaiTro === "KHACH_HANG" && (
                                <button type="button" onClick={() => setPage("orders")} style={{ background: "transparent", color: "#fff", border: "none", cursor: "pointer", display: "flex", alignItems: "center", gap: "5px", whiteSpace: "nowrap", padding: 0 }}>
                                    <span style={{ fontSize: "18px", lineHeight: 1 }}>📦</span>
                                    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", lineHeight: "1.1" }}>
                                        <small style={{ fontSize: "10px", color: "#999" }}>Đơn hàng</small>
                                        <strong style={{ fontSize: "12px" }}>Trạng thái</strong>
                                    </div>
                                </button>
                            )}

                            {/* Thông báo voucher */}
                            {vaiTro === "KHACH_HANG" && (
                                <div style={{ color: "#fff" }}>
                                    <ThongBaoVoucher list={thongBaoVoucher} onRead={docThongBao} onClear={xoaThongBao} />
                                </div>
                            )}

                            {/* Tài khoản */}
                            <div ref={taiKhoanWrapRef} style={{ position: "relative", display: "inline-flex" }}>
                                <button
                                    type="button"
                                    onClick={() => setMenuTaiKhoan(v => !v)}
                                    style={{ background: "transparent", color: "#fff", border: "none", cursor: "pointer", display: "flex", alignItems: "center", gap: "5px", whiteSpace: "nowrap", padding: 0 }}
                                >
                                    <span style={{ fontSize: "18px", lineHeight: 1 }}>♙</span>
                                    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", lineHeight: "1.1" }}>
                                        <small style={{ fontSize: "10px", color: "#999" }}>Tài khoản</small>
                                        <strong style={{ fontSize: "12px", maxWidth: "60px", overflow: "hidden", textOverflow: "ellipsis" }}>{taiKhoan.tenDangNhap}</strong>
                                    </div>
                                </button>
                                {menuTaiKhoan && (
                                    <div style={{
                                        position: "absolute", top: "calc(100% + 8px)", right: 0,
                                        minWidth: 220, background: "#fff",
                                        border: "1px solid #eee", borderRadius: 12,
                                        boxShadow: "0 12px 40px rgba(0,0,0,.18)",
                                        zIndex: 10002, overflow: "hidden", color: "#333"
                                    }}>
                                        <div style={{ padding: "12px 14px", borderBottom: "1px solid #f0f0f0" }}>
                                            <div style={{ fontSize: 11, color: "#999", textTransform: "uppercase", letterSpacing: 0.5 }}>Đăng nhập với</div>
                                            <div style={{ fontSize: 14, fontWeight: 700, color: "#222", marginTop: 3, overflowWrap: "anywhere" }}>{taiKhoan.tenDangNhap}</div>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={handleDangXuat}
                                            style={{
                                                display: "flex", alignItems: "center", gap: 8,
                                                width: "100%", padding: "12px 14px",
                                                border: 0, background: "#fff", textAlign: "left", cursor: "pointer",
                                                color: "#c0392b", fontSize: 14, fontWeight: 600,
                                            }}
                                        >
                                            <span style={{ fontSize: 16 }}>⏻</span> Đăng xuất
                                        </button>
                                    </div>
                                )}
                            </div>

                            {/* Giỏ hàng */}
                            <button type="button" onClick={() => setPage("cart")} style={{ background: "transparent", color: "#fff", border: "none", cursor: "pointer", display: "flex", alignItems: "center", gap: "5px", whiteSpace: "nowrap", padding: 0 }}>
                                <span style={{ fontSize: "18px", position: "relative", lineHeight: 1 }}>
                                    🛒
                                    {tongSoLuong > 0 && <b style={{ position: "absolute", top: "-4px", right: "-6px", background: "#dc2626", color: "#fff", fontSize: "9px", padding: "1px 3px", borderRadius: "10px" }}>{tongSoLuong}</b>}
                                </span>
                                <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", lineHeight: "1.1" }}>
                                    <small style={{ fontSize: "10px", color: "#999" }}>Giỏ hàng</small>
                                    <strong style={{ fontSize: "12px" }}>{tongSoLuong} SP</strong>
                                </div>
                            </button>
                        </>
                    )}
                </div>
            </div>

            {menuMo && (
                <div className="site-mega-menu" style={{ position: "absolute", top: "100%", left: 0, right: 0, background: "#fff", zIndex: 999, boxShadow: "0 10px 20px rgba(0,0,0,0.1)" }}>
                    <div className="container" style={{ maxWidth: "1400px", margin: "0 auto", padding: "20px" }}>
                        {menuMo === "thuonghieu" && (thuongHieuList.length === 0 ? (
                            <p className="mega-empty">Chưa có thương hiệu nào.</p>
                        ) : (
                            <div className="mega-grid mega-brand-grid" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(120px, 1fr))", gap: "20px" }}>
                                {thuongHieuList.map((th) => {
                                    const tenHT = String(th.tenThuongHieu || "").trim().toLowerCase() === "post" ? "Adidas" : th.tenThuongHieu;
                                    return (
                                        <button type="button" key={th.id} className="mega-brand" title={tenHT}
                                                onClick={() => { setMenuMo(null); chonThuongHieu(String(th.tenThuongHieu || "").trim().toLowerCase() === "post" ? "adidas" : th.tenThuongHieu); }}>
                                            {th.hinhAnh ? <img src={anhUrl(th.hinhAnh)} alt={tenHT} style={{ width: "100%", objectFit: "contain" }} /> : <span className="mega-brand-text">{tenHT}</span>}
                                        </button>
                                    );
                                })}
                            </div>
                        ))}
                        {menuMo === "danhmuc" && (danhMucList.length === 0 ? (
                            <p className="mega-empty">Chưa có danh mục nào.</p>
                        ) : (
                            <div className="catmega">
                                <button type="button" className="catmega-card all" onClick={() => { setMenuMo(null); chonDanhMuc("Tất cả"); }}>
                                    <span className="catmega-img">▦</span>
                                    <span className="catmega-body"><strong>Tất cả giày</strong><small>{tongSanPham} sản phẩm</small></span>
                                </button>
                                {danhMucList.map((dm) => (
                                    <button type="button" key={dm.id} className="catmega-card" onClick={() => { setMenuMo(null); chonDanhMuc(dm.tenDanhMuc); }}>
                                        <span className="catmega-img">{dm.hinhAnh ? <img src={anhUrl(dm.hinhAnh)} alt="" onError={(e) => { e.currentTarget.style.display = "none"; }} /> : "▤"}</span>
                                        <span className="catmega-body">
                                            <strong>{dm.tenDanhMuc}</strong>
                                            <small>{demDanhMuc[chuanHoaTen(dm.tenDanhMuc)] || 0} sản phẩm</small>
                                            {dm.moTa && <em>{dm.moTa}</em>}
                                        </span>
                                    </button>
                                ))}
                            </div>
                        ))}
                    </div>
                </div>
            )}
        </header>
    );
}
function Home({ sanPhams, loading, xemSanPham, themVaoGio, setPage,
                  thuongHieuList = [], danhMucList = [], chonThuongHieu, chonDanhMuc,
                  yeuThichIds = [], toggleYeuThich = () => {}, khuyenMaiActive = null }) {
    const [heroIndex, setHeroIndex] = useState(0);
    useEffect(() => { const t = setInterval(() => setHeroIndex((c) => (c + 1) % heroSlides.length), 4500); return () => clearInterval(t); }, []);
    const hero = heroSlides[heroIndex];
    useEffect(() => { const img = new Image(); img.src = heroSlides[(heroIndex + 1) % heroSlides.length].image; }, [heroIndex]);
    const nextHero = () => setHeroIndex((c) => (c + 1) % heroSlides.length);
    const prevHero = () => setHeroIndex((c) => (c - 1 + heroSlides.length) % heroSlides.length);
    return (<>
        <section className="hero">
            <img key={heroIndex} src={hero.image} alt={hero.label} className="hero-image" style={{ animation: "heroFade 0.7s ease" }} />
            <div className="hero-overlay"></div>
            <div className="container hero-container">
                <div className="hero-content" key={`hc-${heroIndex}`} style={{ animation: "heroContentFade 0.7s ease" }}>
                    <div className="hero-label">{hero.label}</div>
                    <h1>{hero.title1}<br />{hero.title2}</h1>
                    <p>{hero.description}</p>
                    <button className="primary-button" onClick={() => setPage("products")}>Mua ngay →</button>
                </div>
                <div className="hero-services">
                    {dichVu.slice(0, 3).map((i) => (
                        <div className="hero-service" key={i.title}>
                            <div className="service-icon">{i.icon}</div>
                            <div><strong>{i.title}</strong><span>{i.desc}</span></div>
                        </div>
                    ))}
                </div>
            </div>
            <button type="button" aria-label="Ảnh trước" onClick={prevHero} style={{ position: "absolute", left: "28px", top: "50%", transform: "translateY(-50%)", width: "46px", height: "46px", borderRadius: "50%", border: "1px solid rgba(255,255,255,.5)", background: "rgba(0,0,0,.28)", color: "#fff", fontSize: "28px", cursor: "pointer", zIndex: 5 }}>‹</button>
            <button type="button" aria-label="Ảnh tiếp" onClick={nextHero} style={{ position: "absolute", right: "28px", top: "50%", transform: "translateY(-50%)", width: "46px", height: "46px", borderRadius: "50%", border: "1px solid rgba(255,255,255,.5)", background: "rgba(0,0,0,.28)", color: "#fff", fontSize: "28px", cursor: "pointer", zIndex: 5 }}>›</button>
            <div className="hero-dots">
                {heroSlides.map((_, i) => (
                    <button key={i} type="button" aria-label={`Banner ${i + 1}`} onClick={() => setHeroIndex(i)}
                            style={{ width: i === heroIndex ? "30px" : "9px", height: "9px", borderRadius: "999px", border: "none", padding: 0, margin: "0 4px", cursor: "pointer", background: i === heroIndex ? "#fff" : "rgba(255,255,255,.55)", transition: "all .25s ease" }} />
                ))}
            </div>
            <style>{`@keyframes heroFade{from{opacity:.55;transform:scale(1.015)}to{opacity:1;transform:scale(1)}}@keyframes heroContentFade{from{opacity:0;transform:translateY(14px)}to{opacity:1;transform:translateY(0)}}`}</style>
        </section>
        <section className="service-section">
            <div className="container service-grid">
                {dichVu.map((i) => (
                    <div className="service-card" key={i.title}>
                        <div className="service-card-icon">{i.icon}</div>
                        <div><strong>{i.title}</strong><p>{i.desc}</p></div>
                    </div>
                ))}
            </div>
        </section>
        <section className="section">
            <div className="container">
                <div className="section-header">
                    <div>
                        <span className="section-label">DANH MỤC NỔI BẬT</span>
                        <h2>Giày nam theo phong cách</h2>
                    </div>
                    <button className="view-all" onClick={() => setPage("products")}>Xem tất cả →</button>
                </div>
                <div className="category-grid">
                    {(danhMucList.length > 0
                            ? danhMucList.slice(0, 4).map((dm, i) => ({
                                ten: dm.tenDanhMuc,
                                moTa: dm.moTa || danhMuc[i % danhMuc.length].moTa,
                                // Ưu tiên ảnh local thay vì URL hinhAnh cũ đang bị lỗi.
                                anh: danhMuc[i % danhMuc.length].anh,
                            }))
                            : danhMuc
                    ).map((it) => (
                        <div className="category-card" key={it.ten} onClick={() => chonDanhMuc(it.ten)} style={{ cursor: "pointer" }}>
                            <img src={it.anh} alt={it.ten} />
                            <div className="category-overlay"></div>
                            <div className="category-info">
                                <h3>{it.ten}</h3>
                                <p>{it.moTa}</p>
                                <button onClick={(e) => { e.stopPropagation(); chonDanhMuc(it.ten); }}>→</button>
                            </div>
                        </div>
                    ))}
                </div>
            </div>
        </section>
        <section className="section products-section">
            <div className="container">
                <div className="section-header">
                    <div>
                        <span className="section-label">SẢN PHẨM NỔI BẬT</span>
                        <h2>Top sản phẩm bán chạy</h2>
                    </div>
                    <button className="view-all" onClick={() => setPage("products")}>Xem tất cả →</button>
                </div>
                {loading ? <Loading /> : (
                    <div className="product-grid">
                        {sanPhams.slice(0, 4).map((sp, index) => (
                            <ProductCard key={sp.id} sanPham={sp} index={index}
                                         xemSanPham={xemSanPham} themVaoGio={themVaoGio}
                                         isFavorite={yeuThichIds.includes(Number(sp.id))}
                                         toggleYeuThich={toggleYeuThich}
                                         khuyenMaiActive={khuyenMaiActive} />
                        ))}
                    </div>
                )}
            </div>
        </section>
        <section className="container promotion-section">
            <div className="promotion-main">
                <img src="https://images.unsplash.com/photo-1600185365483-26d7a4cc7519?auto=format&fit=crop&w=1400&q=85" alt="KM" />
                <div className="promotion-overlay"></div>
                <div className="promotion-content">
                    <span>KHUYẾN MÃI ĐẶC BIỆT</span>
                    <h2>Giảm đến <b>50%</b></h2>
                    <p>Săn ngay những mẫu giày hot nhất tại FShop.</p>
                    <button onClick={() => setPage("products")}>Xem ngay →</button>
                </div>
            </div>
            <div className="promotion-small">
                <img src="https://images.unsplash.com/photo-1608231387042-66d1773070a5?auto=format&fit=crop&w=900&q=85" alt="BST" />
                <div>
                    <span>BỘ SƯU TẬP MỚI</span>
                    <h3>Thiết kế hiện đại</h3>
                    <p>Phong cách trẻ trung</p>
                    <button onClick={() => setPage("products")}>Khám phá →</button>
                </div>
            </div>
            <div className="promotion-small">
                <img src="https://images.unsplash.com/photo-1552346154-21d32810aba3?auto=format&fit=crop&w=900&q=85" alt="FS" />
                <div>
                    <span>FREESHIP TOÀN QUỐC</span>
                    <h3>Đơn từ 500.000đ</h3>
                    <button onClick={() => setPage("products")}>Mua ngay →</button>
                </div>
            </div>
        </section>
        <section className="brand-section">
            <div className="container">
                <div className="brand-header"><span className="section-label">THƯƠNG HIỆU NỔI BẬT</span></div>
                <div className="brand-grid">
                    {(thuongHieuList.length > 0 ? thuongHieuList : thuongHieu.map((t) => ({ id: t, tenThuongHieu: t }))).map((b) => {
                        const t = String(b.tenThuongHieu || "").trim().toLowerCase() === "post" ? "Adidas" : b.tenThuongHieu;
                        return (
                            <div className="brand-card" key={b.id} onClick={() => chonThuongHieu(b.tenThuongHieu)} style={{ cursor: "pointer" }}>
                                {b.hinhAnh ? <img src={anhUrl(b.hinhAnh)} alt={t} style={{ maxWidth: "80%", maxHeight: "44px", objectFit: "contain" }} /> : t}
                            </div>
                        );
                    })}
                </div>
            </div>
        </section>
    </>);
}

function ProductCard({ sanPham, index, xemSanPham, selectedColor = "", selectedSize = "",
                         isFavorite = false, toggleYeuThich = () => {}, khuyenMaiActive = null }) {
    const chiTiets = Array.isArray(sanPham?.chiTiets) ? sanPham.chiTiets.filter(isVariantHoatDong) : [];
    const nz = (v) => String(v || "").trim().toLowerCase();

    // Lấy variant đại diện để hiển thị ảnh và giá (ưu tiên variant đầu tiên)
    const variant = chiTiets.find((i) => {
        const m = nz(i?.mauSac?.tenMau);
        const s = String(i?.kichCo?.tenKichCo || "");
        return ((!selectedColor || m === nz(selectedColor)) && (!selectedSize || s === String(selectedSize)));
    }) || chiTiets[0] || null;

    const mh = selectedColor || variant?.mauSac?.tenMau || "";
    const anh = mh ? layAnhTheoMau(sanPham, mh) : layAnhSanPham(sanPham);

    const giaGoc = Number(variant?.giaBan ?? sanPham.giaBan ?? 0);
    const kmInfo = tinhKhuyenMai({
        giaGoc,
        sanPhamId: sanPham.id,
        sanPhamChiTietId: variant?.id,
        thuongHieuId: sanPham?.thuongHieu?.id,
        kmList: khuyenMaiActive,
    });
    const coSale = !!kmInfo;
    const gia = coSale ? kmInfo.giaSauGiam : giaGoc;

    const sold = [1200, 856, 931, 1400, 640, 720, 1100, 950][index % 8];
    const sT = sold >= 1000 ? `${(sold / 1000).toFixed(1).replace(".0", "")}k` : sold;

    // ⭐ KIỂM TRA TRẠNG THÁI SẢN PHẨM
    const isNgungHoatDong = !isHoatDong(sanPham.trangThai);

    return (
        <article className={`product-card ${isNgungHoatDong ? "sold-out" : ""}`} style={{ opacity: isNgungHoatDong ? 0.6 : 1 }}>
            <div className="product-image" onClick={() => xemSanPham(sanPham)}>
                <img src={anh} alt={sanPham.tenSanPham} loading="lazy"
                     onError={(e) => anhSanPhamLoi(e, sanPham)} />

                {index === 0 && <span className="best-seller-badge">🔥 Bán chạy</span>}

                {/* ⭐ Hiển thị nhãn Ngừng kinh doanh nếu sản phẩm ngừng hoạt động */}
                {isNgungHoatDong && <div className="sold-out-overlay">NGỪNG KINH DOANH</div>}

                <button type="button" className={`favorite ${isFavorite ? "active" : ""}`}
                        onClick={(e) => { e.stopPropagation(); toggleYeuThich(sanPham.id); }}
                        aria-label={isFavorite ? "Bỏ" : "Thêm"} title={isFavorite ? "Bỏ yêu thích" : "Thêm yêu thích"}>
                    {isFavorite ? "♥" : "♡"}
                </button>
            </div>
            <div className="product-content">
                <div className="product-brand">{sanPham.thuongHieu?.tenThuongHieu || "FShop"}</div>
                <h3>{sanPham.tenSanPham}</h3>
                <div className="rating">
                    <RatingBadge sanPhamId={sanPham.id} /><i>|</i><small>Đã bán {sT}</small>
                </div>
                <div className="price-row">
                    <strong style={{ color: coSale ? "#e53935" : "" }}>{formatGia(gia)}</strong>
                    {coSale && <span style={{ textDecoration: "line-through", color: "#999", fontSize: "13px", marginLeft: "8px" }}>{formatGia(giaGoc)}</span>}
                    {coSale && (
                        <span style={{ background: "#e53935", color: "#fff", fontSize: "11px", padding: "2px 6px", borderRadius: "4px", marginLeft: "6px", fontWeight: "600" }}>
                            -{String(kmInfo.km.loaiGiam).toUpperCase() === "PHAN_TRAM"
                            ? `${kmInfo.km.giaTriGiam}%`
                            : formatGia(kmInfo.km.giaTriGiam)}
                        </span>
                    )}
                </div>
                <div className="product-buttons">
                    <button type="button" className="detail-button" onClick={() => xemSanPham(sanPham)}>◉&nbsp; Xem chi tiết</button>
                </div>
            </div>
        </article>
    );
}
function ProductList({ sanPhams, loading, search, setSearch, xemSanPham, themVaoGio,
                         thuongHieuList = [], yeuThichIds = [], toggleYeuThich = () => {},
                         danhMucList = [], brand = "Tất cả", setBrand = () => {},
                         danhMucLoc = "Tất cả", setDanhMucLoc = () => {},
                         khuyenMaiActive = null }) {
    const [sort, setSort] = useState("default");
    const [minPrice, setMinPrice] = useState("");
    const [maxPrice, setMaxPrice] = useState("");
    const [selectedColor, setSelectedColor] = useState("");
    const [selectedSize, setSelectedSize] = useState("");

    const normalizeText = (value) => String(value || "").trim().toLowerCase();
    const demTheoDm = (dm) => sanPhams.filter((sp) => normalizeText(sp?.danhMuc?.tenDanhMuc) === normalizeText(dm.tenDanhMuc)).length;
    const chiTietsHoatDong = sanPhams.flatMap((sp) => Array.isArray(sp?.chiTiets) ? sp.chiTiets.filter(isVariantHoatDong) : []);
    const colors = [...new Set(chiTietsHoatDong.map((item) => item?.mauSac?.tenMau).filter(laMauDuocPhep))];
    const sizes = [...new Set(chiTietsHoatDong.map((item) => item?.kichCo?.tenKichCo).filter(Boolean))].sort((a, b) => {
        const numberA = Number(String(a).replace(",", "."));
        const numberB = Number(String(b).replace(",", "."));
        if (!Number.isNaN(numberA) && !Number.isNaN(numberB)) return numberA - numberB;
        return String(a).localeCompare(String(b), "vi");
    });

    const getColorStyle = (color) => {
        const variant = chiTietsHoatDong.find((item) => normalizeText(item?.mauSac?.tenMau) === normalizeText(color));
        const maMau = variant?.mauSac?.maMau;
        if (/^#[0-9a-f]{6}$/i.test(maMau || "")) return { backgroundColor: maMau, border: `1px solid ${maMau}` };
        const mau = normalizeText(color);
        const map = [["đen", "#000"], ["den", "#000"], ["black", "#000"],
            ["trắng", "#fff"], ["trang", "#fff"], ["white", "#fff"],
            ["đỏ", "#d62828"], ["do", "#d62828"], ["red", "#d62828"],
            ["xanh dương", "#2563eb"], ["xanh lam", "#2563eb"], ["blue", "#2563eb"],
            ["xanh lá", "#4caf50"], ["xanh la", "#4caf50"], ["green", "#4caf50"],
            ["vàng", "#facc15"], ["vang", "#facc15"], ["yellow", "#facc15"],
            ["hồng", "#ec4899"], ["hong", "#ec4899"], ["pink", "#ec4899"],
            ["tím", "#a855f7"], ["tim", "#a855f7"], ["purple", "#a855f7"],
            ["xám", "#808080"], ["xam", "#808080"], ["gray", "#808080"], ["grey", "#808080"],
            ["nâu", "#795548"], ["nau", "#795548"], ["brown", "#795548"]];
        const mauCoBan = map.find(([key]) => mau.includes(key))?.[1];
        return mauCoBan ? { backgroundColor: mauCoBan, border: `1px solid ${mauCoBan}` } : { backgroundColor: "#eee", border: "1px solid #ccc" };
    };

    const productHasVariant = (sanPham) => {
        const chiTiets = Array.isArray(sanPham?.chiTiets) ? sanPham.chiTiets.filter(isVariantHoatDong) : [];
        return chiTiets.some((chiTiet) => {
            const mau = chiTiet?.mauSac?.tenMau || "";
            const size = chiTiet?.kichCo?.tenKichCo || "";
            const matchColor = !selectedColor || normalizeText(mau) === normalizeText(selectedColor);
            const matchSize = !selectedSize || String(size) === String(selectedSize);
            return matchColor && matchSize;
        });
    };

    let products = sanPhams.filter((sp) => {
        const keyword = normalizeText(search);
        const tenSanPham = normalizeText(sp?.tenSanPham);
        const keywordMatch = !keyword || tenSanPham.includes(keyword);
        const productBrand = sp?.thuongHieu?.tenThuongHieu || "";
        const brandMatch = brand === "Tất cả" || normalizeText(productBrand) === normalizeText(brand);
        const categoryMatch = danhMucLoc === "Tất cả" || normalizeText(sp?.danhMuc?.tenDanhMuc) === normalizeText(danhMucLoc);
        const price = Number(sp?.giaBan ?? sp?.chiTiets?.[0]?.giaBan ?? 0);
        const minMatch = !minPrice || price >= Number(minPrice);
        const maxMatch = !maxPrice || price <= Number(maxPrice);
        return keywordMatch && brandMatch && categoryMatch && minMatch && maxMatch && productHasVariant(sp);
    });

    if (sort === "priceAsc") products = [...products].sort((a, b) => Number(a?.giaBan ?? a?.chiTiets?.[0]?.giaBan ?? 0) - Number(b?.giaBan ?? b?.chiTiets?.[0]?.giaBan ?? 0));
    if (sort === "priceDesc") products = [...products].sort((a, b) => Number(b?.giaBan ?? b?.chiTiets?.[0]?.giaBan ?? 0) - Number(a?.giaBan ?? a?.chiTiets?.[0]?.giaBan ?? 0));

    const clearFilters = () => {
        setBrand("Tất cả");
        setDanhMucLoc("Tất cả");
        setMinPrice("");
        setMaxPrice("");
        setSelectedColor("");
        setSelectedSize("");
        setSearch("");
        setSort("default");
    };

    const sizeAvailableWithColor = (size) => {
        if (!selectedColor) return true;
        return sanPhams.some((sp) => {
            const chiTiets = Array.isArray(sp?.chiTiets) ? sp.chiTiets.filter(isVariantHoatDong) : [];
            return chiTiets.some((chiTiet) => {
                const mau = chiTiet?.mauSac?.tenMau || "";
                const sizeValue = chiTiet?.kichCo?.tenKichCo || "";
                return normalizeText(mau) === normalizeText(selectedColor) && String(sizeValue) === String(size);
            });
        });
    };

    return (
        <main className="product-list-page">
            <div className="container">
                <div className="breadcrumb">Trang chủ / Sản phẩm</div>
                <div className="product-list-heading">
                    <div>
                        <div className="product-list-breadcrumb-title">
                            <span>Trang chủ</span><b>›</b><span>Sản phẩm</span><b>›</b><strong>Giày nam</strong>
                        </div>
                        <h1>{brand !== "Tất cả" ? `Giày ${brand}` : danhMucLoc !== "Tất cả" ? danhMucLoc : "Giày nam"}</h1>
                        <p>Khám phá bộ sưu tập giày nam phong cách, chất lượng tại FShop.</p>
                    </div>
                    <strong className="product-list-count">{products.length} sản phẩm</strong>
                </div>
                {danhMucList.length > 0 && (
                    <nav className="catbar" aria-label="Danh mục sản phẩm">
                        <button type="button" className={`catbar-item ${danhMucLoc === "Tất cả" ? "active" : ""}`} onClick={() => setDanhMucLoc("Tất cả")}>
                            <span className="catbar-thumb">▦</span>
                            <span className="catbar-text"><strong>Tất cả</strong><small>{sanPhams.length} sản phẩm</small></span>
                        </button>
                        {danhMucList.map((dm) => (
                            <button type="button" key={dm.id} className={`catbar-item ${danhMucLoc === dm.tenDanhMuc ? "active" : ""}`} onClick={() => setDanhMucLoc(dm.tenDanhMuc)}>
                                <span className="catbar-thumb">{dm.hinhAnh ? <img src={anhUrl(dm.hinhAnh)} alt="" onError={(e) => { e.currentTarget.style.display = "none"; }} /> : "▤"}</span>
                                <span className="catbar-text"><strong>{dm.tenDanhMuc}</strong><small>{demTheoDm(dm)} sản phẩm</small></span>
                            </button>
                        ))}
                    </nav>
                )}
                <div className="product-layout">
                    <aside className="filter-sidebar">
                        <div className="filter-header">
                            <h3>Bộ lọc</h3>
                            {(brand !== "Tất cả" || danhMucLoc !== "Tất cả" || minPrice || maxPrice || selectedColor || selectedSize || search) && (
                                <button type="button" className="clear-filter-button" onClick={clearFilters}>Xóa lọc</button>
                            )}
                        </div>
                        <div className="filter-group">
                            <h4>Thương hiệu</h4>
                            <label>
                                <input type="radio" checked={brand === "Tất cả"} onChange={() => setBrand("Tất cả")} />
                                <span>Tất cả</span>
                            </label>
                            {(thuongHieuList.length > 0 ? thuongHieuList.map((x) => x.tenThuongHieu) : thuongHieu).map((item) => {
                                const tenHienThi = String(item).trim().toLowerCase() === "post" ? "Adidas" : item;
                                const giaTriLoc = String(item).trim().toLowerCase() === "post" ? "Adidas" : item;
                                return (
                                    <label key={item}>
                                        <input type="radio" checked={brand === giaTriLoc} onChange={() => setBrand(giaTriLoc)} />
                                        <span>{tenHienThi}</span>
                                    </label>
                                );
                            })}
                        </div>
                        {danhMucList.length > 0 && (
                            <div className="filter-group">
                                <h4>Danh mục</h4>
                                <label>
                                    <input type="radio" checked={danhMucLoc === "Tất cả"} onChange={() => setDanhMucLoc("Tất cả")} />
                                    <span>Tất cả</span>
                                </label>
                                {danhMucList.map((dm) => (
                                    <label key={dm.id}>
                                        <input type="radio" checked={danhMucLoc === dm.tenDanhMuc} onChange={() => setDanhMucLoc(dm.tenDanhMuc)} />
                                        <span>{dm.tenDanhMuc} <em className="filter-count">({demTheoDm(dm)})</em></span>
                                    </label>
                                ))}
                            </div>
                        )}
                        <div className="filter-group color-filter-group">
                            <h4>Màu sắc {selectedColor && <span className="selected-filter-text">{selectedColor}</span>}</h4>
                            <div className="filter-color-grid">
                                {colors.map((color) => {
                                    const active = normalizeText(selectedColor) === normalizeText(color);
                                    return (
                                        <button key={color} type="button"
                                                className={active ? "filter-color-button active" : "filter-color-button"}
                                                onClick={() => setSelectedColor(active ? "" : color)} title={color}>
                                            <span className="filter-color-dot" style={getColorStyle(color)} />
                                            <span className="filter-color-name">{color}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                        <div className="filter-group">
                            <h4>Kích thước {selectedSize && <span className="selected-filter-text">{selectedSize}</span>}</h4>
                            <div className="filter-size-grid">
                                {sizes.map((size) => {
                                    const active = String(selectedSize) === String(size);
                                    const available = sizeAvailableWithColor(size);
                                    return (
                                        <button key={size} type="button" disabled={!available}
                                                className={`filter-size-button ${active ? "active" : ""} ${!available ? "disabled" : ""}`}
                                                onClick={() => { if (!available) return; setSelectedSize(active ? "" : size); }}>
                                            {size}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                        <div className="filter-group">
                            <h4>Khoảng giá</h4>
                            <input className="price-input" type="number" min="0" placeholder="Giá từ" value={minPrice} onChange={(e) => setMinPrice(e.target.value)} />
                            <input className="price-input" type="number" min="0" placeholder="Giá đến" value={maxPrice} onChange={(e) => setMaxPrice(e.target.value)} />
                        </div>
                    </aside>
                    <section className="product-result">
                        <div className="product-toolbar">
                            <div className="search-result-box">
                                <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Tìm kiếm sản phẩm..." />
                                <span>🔍</span>
                            </div>
                            <select value={sort} onChange={(e) => setSort(e.target.value)}>
                                <option value="default">Sắp xếp</option>
                                <option value="priceAsc">Giá thấp → cao</option>
                                <option value="priceDesc">Giá cao → thấp</option>
                            </select>
                        </div>
                        {(selectedColor || selectedSize || brand !== "Tất cả" || danhMucLoc !== "Tất cả" || minPrice || maxPrice) && (
                            <div className="active-filter-bar">
                                <span className="active-filter-title">Đang lọc: </span>
                                {selectedColor && <button type="button" onClick={() => setSelectedColor("")}>Màu: <strong>{selectedColor}</strong><span>×</span></button>}
                                {selectedSize && <button type="button" onClick={() => setSelectedSize("")}>Size: <strong>{selectedSize}</strong><span>×</span></button>}
                                {brand !== "Tất cả" && <button type="button" onClick={() => setBrand("Tất cả")}>Hãng: <strong>{brand}</strong><span>×</span></button>}
                                {danhMucLoc !== "Tất cả" && <button type="button" onClick={() => setDanhMucLoc("Tất cả")}>Danh mục: <strong>{danhMucLoc}</strong><span>×</span></button>}
                                {(minPrice || maxPrice) && <button type="button" onClick={() => { setMinPrice(""); setMaxPrice(""); }}>Giá <span>×</span></button>}
                            </div>
                        )}
                        {loading ? <Loading /> : products.length === 0 ? (
                            <div className="no-result">
                                <div>🔍</div>
                                <h3>Không tìm thấy sản phẩm</h3>
                                <p>Không có sản phẩm phù hợp với bộ lọc hiện tại.</p>
                                <button type="button" className="reset-result-button" onClick={clearFilters}>Xóa bộ lọc</button>
                            </div>
                        ) : (
                            <div className="product-grid list-grid">
                                {products.map((sp, index) => (
                                    <ProductCard key={sp.id} sanPham={sp} index={index}
                                                 xemSanPham={xemSanPham} themVaoGio={themVaoGio}
                                                 selectedColor={selectedColor} selectedSize={selectedSize}
                                                 isFavorite={yeuThichIds.includes(Number(sp.id))}
                                                 toggleYeuThich={toggleYeuThich}
                                                 khuyenMaiActive={khuyenMaiActive} />
                                ))}
                            </div>
                        )}
                    </section>
                </div>
            </div>
        </main>
    );
}

function ProductDetail({ sanPham, themVaoGio, setPage, khuyenMaiActive = null, setSelectedVariantIds = () => {} }) {
    const chiTiets = sanPham.chiTiets || [];
    const chiTietsHoatDong = chiTiets.filter(isVariantHoatDong);
    const firstVariant = chiTietsHoatDong[0] || null;

    // State lưu size và màu đang chọn
    const [selectedSize, setSelectedSize] = useState(firstVariant?.kichCo?.tenKichCo || "");
    const [selectedColor, setSelectedColor] = useState(laMauDuocPhep(firstVariant?.mauSac?.tenMau) ? firstVariant.mauSac.tenMau : "");
    const [soLuong, setSoLuong] = useState(1);
    const [qtyError, setQtyError] = useState("");
    const [showAIDoSize, setShowAIDoSize] = useState(false);
    const [showSizeGuide, setShowSizeGuide] = useState(false);
    const [showAITryOn, setShowAITryOn] = useState(false);
    const [anh, setAnh] = useState(layAnhTheoMau(sanPham, laMauDuocPhep(firstVariant?.mauSac?.tenMau) ? firstVariant.mauSac.tenMau : ""));
    const [tabMoTa, setTabMoTa] = useState("mota"); // mota | thongtin | danhgia
    useEffect(() => {
        // Bấm "(n đánh giá)" cạnh số sao -> mở tab Đánh giá
        const moTab = () => setTabMoTa("danhgia");
        window.addEventListener("fshop:mo-tab-danh-gia", moTab);
        return () => window.removeEventListener("fshop:mo-tab-danh-gia", moTab);
    }, []);

    // Lấy danh sách size và màu duy nhất
    const sizes = [...new Set(chiTietsHoatDong.map((item) => item?.kichCo?.tenKichCo).filter(Boolean))].sort((a, b) => {
        const numberA = Number(String(a).replace(",", "."));
        const numberB = Number(String(b).replace(",", "."));
        if (!Number.isNaN(numberA) && !Number.isNaN(numberB)) return numberA - numberB;
        return String(a).localeCompare(String(b), "vi");
    });
    const colors = [...new Set(chiTietsHoatDong.map((item) => item.mauSac?.tenMau).filter(laMauDuocPhep))];

    // Tìm biến thể (variant) tương ứng với size và màu đang chọn
    const selectedVariant = chiTietsHoatDong.find((item) =>
        item.kichCo?.tenKichCo === selectedSize && item.mauSac?.tenMau === selectedColor) || null;

    const gia = selectedVariant?.giaBan || sanPham.giaBan || 0;

    // Lấy chính xác tồn kho của biến thể đang chọn
    const stock = Number(selectedVariant?.soLuongTon ?? 0);

    // ⭐ KIỂM TRA TRẠNG THÁI SẢN PHẨM
    const isNgungHoatDong = !isHoatDong(sanPham.trangThai);

    // Nếu không tìm thấy biến thể HOẶC tồn kho <= 0 HOẶC sản phẩm ngừng hoạt động
    const isSoldOut = !selectedVariant || stock <= 0 || isNgungHoatDong;

    const kmInfo = tinhKhuyenMai({
        giaGoc: Number(gia),
        sanPhamId: sanPham.id,
        sanPhamChiTietId: selectedVariant?.id,
        thuongHieuId: sanPham?.thuongHieu?.id,
        kmList: khuyenMaiActive,
    });
    const giaHienThi = kmInfo ? kmInfo.giaSauGiam : Number(gia);

    // Kiểm tra xem 1 size có còn hàng với màu đang chọn không
    const sizeCoTheChon = (size) => {
        if (isNgungHoatDong) return false;
        return chiTietsHoatDong.some((item) =>
            item.kichCo?.tenKichCo === size &&
            item.mauSac?.tenMau === selectedColor &&
            Number(item.soLuongTon || 0) > 0
        );
    };

    // Kiểm tra xem 1 màu có còn hàng với size đang chọn không
    const mauCoTheChon = (color) => {
        if (isNgungHoatDong) return false;
        return chiTietsHoatDong.some((item) =>
            item.mauSac?.tenMau === color &&
            item.kichCo?.tenKichCo === selectedSize &&
            Number(item.soLuongTon || 0) > 0
        );
    };

    const chonSize = (size) => {
        if (isNgungHoatDong) return;
        setSelectedSize(size);
        // Khi chọn size, cập nhật lại ảnh nếu có thể
        const variant = chiTietsHoatDong.find((item) => item.kichCo?.tenKichCo === size && item.mauSac?.tenMau === selectedColor);
        if (variant) {
            setAnh(layAnhTheoMau(sanPham, selectedColor));
        }
    };

    const chonMau = (color) => {
        if (isNgungHoatDong) return;
        setSelectedColor(color);
        setAnh(layAnhTheoMau(sanPham, color));
    };

    // Xử lý nhập số lượng
    const handleSoLuongChange = (val) => {
        if (isSoldOut) return;
        setQtyError("");
        const raw = String(val).replace(/[^\d]/g, "");
        if (raw === "") { setSoLuong(""); return; }
        const num = Number(raw);
        if (!Number.isFinite(num) || num < 1) { setSoLuong(1); return; }
        if (stock > 0 && num > stock) {
            setSoLuong(stock);
            setQtyError(`Chỉ còn ${stock} sản phẩm trong kho`);
            setTimeout(() => setQtyError(""), 2500);
            return;
        }
        setSoLuong(num);
    };

    const handleBlurSoLuong = () => {
        if (soLuong === "" || Number(soLuong) < 1) setSoLuong(1);
    };

    const giamSoLuong = () => {
        const cur = Number(soLuong) || 1;
        if (cur <= 1) return;
        setSoLuong(cur - 1);
        setQtyError("");
    };

    const tangSoLuong = () => {
        if (isSoldOut) return;
        const cur = Number(soLuong) || 1;
        if (stock > 0 && cur >= stock) {
            setQtyError(`Chỉ còn ${stock} sản phẩm trong kho`);
            setTimeout(() => setQtyError(""), 2500);
            return;
        }
        setSoLuong(cur + 1);
        setQtyError("");
    };

    const handleAddToCart = async (isBuyNow = false) => {
        if (isNgungHoatDong) {
            alert("Sản phẩm này hiện đã ngừng kinh doanh.");
            return;
        }
        if (!selectedVariant?.id) {
            alert("Vui lòng chọn đúng size và màu");
            return;
        }
        if (stock <= 0) {
            alert("Sản phẩm với size và màu này đã hết hàng. Vui lòng chọn size hoặc màu khác.");
            return;
        }
        const sl = Number(soLuong) || 1;
        if (sl > stock) {
            alert(`Chỉ còn ${stock} sản phẩm trong kho`);
            return;
        }

        const daThem = await themVaoGio(sanPham, selectedVariant, sl,
            isBuyNow ? { skipConfirm: true, replaceQty: true } : {});
        if (daThem && isBuyNow) {
            // Mua ngay: chỉ chọn đúng sản phẩm này rồi vào thẳng trang thanh toán
            setSelectedVariantIds([selectedVariant.id]);
            setPage("checkout");
            window.scrollTo({ top: 0, behavior: "smooth" });
        }
    };

    return (
        <>
            <main className="detail-page">
                <div className="container">
                    <div className="breadcrumb">Trang chủ / Sản phẩm / {sanPham.tenSanPham}</div>
                    <div className="detail-layout">
                        <div className="detail-gallery">
                            <div className="detail-main-image">
                                <img src={anh} alt={sanPham.tenSanPham} onError={(e) => anhSanPhamLoi(e, sanPham)} />
                                {isSoldOut && <div className="sold-out-overlay" style={{ fontSize: '20px', padding: '12px 24px' }}>{isNgungHoatDong ? "NGỪNG KINH DOANH" : "HẾT HÀNG"}</div>}
                            </div>
                            <div className="detail-thumbnails" style={{ display: "flex", gap: "8px", alignItems: "center", flexWrap: "nowrap" }}>
                                {colors.map((color) => (
                                    <button key={color} type="button"
                                            className={selectedColor === color ? "thumbnail active" : "thumbnail"}
                                            title={`Xem màu ${color}`}
                                            onClick={() => chonMau(color)}>
                                        <img src={layAnhTheoMau(sanPham, color)} alt={`${sanPham.tenSanPham} màu ${color}`} onError={(e) => anhSanPhamLoi(e, sanPham)} />
                                    </button>
                                ))}
                            </div>
                            <div className="detail-description">
                                <div className="description-tabs">
                                    <button type="button" className={tabMoTa === "mota" ? "active" : ""} onClick={() => setTabMoTa("mota")}>Mô tả sản phẩm</button>
                                    <button type="button" className={tabMoTa === "thongtin" ? "active" : ""} onClick={() => setTabMoTa("thongtin")}>Thông tin sản phẩm</button>
                                    <button type="button" className={tabMoTa === "danhgia" ? "active" : ""} onClick={() => setTabMoTa("danhgia")}>Đánh giá</button>
                                </div>
                                {tabMoTa === "mota" && (
                                    <div className="description-content">
                                        <h2>{sanPham.tenSanPham}</h2>
                                        <p>{sanPham.moTa || "Sản phẩm giày nam được thiết kế theo phong cách hiện đại, phù hợp sử dụng hàng ngày, đi làm, đi chơi và luyện tập."}</p>
                                    </div>
                                )}
                                {tabMoTa === "thongtin" && (
                                    <div className="description-content">
                                        <div className="specifications">
                                            <div><span>Thương hiệu</span><strong>{sanPham.thuongHieu?.tenThuongHieu || "FShop"}</strong></div>
                                            <div><span>Chất liệu</span><strong>{sanPham.chatLieu || "Đang cập nhật"}</strong></div>
                                            <div><span>Kiểu dáng</span><strong>{sanPham.kieuDang || "Đang cập nhật"}</strong></div>
                                            <div><span>Xuất xứ</span><strong>{sanPham.xuatXu || "Đang cập nhật"}</strong></div>
                                            <div><span>Màu sắc</span><strong>{colors.length ? colors.join(", ") : "Đang cập nhật"}</strong></div>
                                            <div><span>Kích thước</span><strong>{[...new Set(chiTietsHoatDong.map((item) => item?.kichCo?.tenKichCo).filter(Boolean))].join(", ") || "Đang cập nhật"}</strong></div>
                                        </div>
                                    </div>
                                )}
                                {tabMoTa === "danhgia" && (
                                    <div className="description-content">
                                        <ProductReviews sanPhamId={sanPham.id} />
                                    </div>
                                )}
                            </div>
                        </div>
                        <div className="detail-info">
                            <div className="detail-brand">{sanPham.thuongHieu?.tenThuongHieu || "FSHOP"}</div>
                            <h1>{sanPham.tenSanPham}</h1>
                            <div className="detail-rating">
                                <RatingBadge sanPhamId={sanPham.id} variant="detail" />
                            </div>
                            {kmInfo && !isSoldOut ? (
                                <>
                                    <div className="detail-price" style={{ color: "#e53935" }}>
                                        {formatGia(giaHienThi)}
                                    </div>
                                    <div className="detail-old-price" style={{ textDecoration: "line-through", color: "#999" }}>
                                        {formatGia(kmInfo.giaGoc)}
                                    </div>
                                    <div style={{
                                        display: "inline-flex", alignItems: "center", gap: 8,
                                        background: "#ffebee", color: "#e53935", padding: "5px 12px",
                                        borderRadius: 8, fontSize: 13, fontWeight: 700, marginTop: 6, marginBottom: 10,
                                    }}>
                                        🎁 {kmInfo.km.tenChuongTrinh}
                                        <span style={{ background: "#e53935", color: "#fff", padding: "2px 8px", borderRadius: 6, fontSize: 12 }}>
                                            -{String(kmInfo.km.loaiGiam).toUpperCase() === "PHAN_TRAM" ? `${kmInfo.km.giaTriGiam}%` : formatGia(kmInfo.km.giaTriGiam)}
                                        </span>
                                    </div>
                                </>
                            ) : (
                                <>
                                    <div className="detail-price" style={isSoldOut ? { color: "#999" } : {}}>{formatGia(gia)}</div>
                                    <div className="detail-old-price"></div>
                                </>
                            )}
                            <div className="detail-line"></div>

                            {sizes.length > 0 && (
                                <div className="option-group">
                                    <div className="option-title">Kích thước<span>{selectedSize || "Chọn size"}</span></div>
                                    <div className="size-list">
                                        {sizes.map((size) => {
                                            const active = selectedSize === size;
                                            const disabled = !sizeCoTheChon(size);
                                            return (
                                                <button key={size} type="button" disabled={disabled}
                                                        className={active ? "size-button selected" : "size-button"}
                                                        style={{
                                                            opacity: disabled ? 0.4 : 1,
                                                            cursor: disabled ? "not-allowed" : "pointer",
                                                            backgroundColor: disabled ? "#f5f5f5" : "",
                                                            // Thêm gạch chéo nếu hết hàng
                                                            textDecoration: disabled ? "line-through" : "none"
                                                        }}
                                                        onClick={() => chonSize(size)}>
                                                    {size}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            <div className="ai-size-box">
                                <div className="ai-size-box-content">
                                    <div className="ai-size-icon">📷</div>
                                    <div>
                                        <strong>Không biết chọn size?</strong>
                                        <p>Đặt chân lên giấy A4 và để AI đo chiều dài bàn chân.</p>
                                    </div>
                                </div>
                                <button type="button" className="ai-size-button" onClick={() => setShowAIDoSize(true)}>
                                    📏 Đo size giày bằng AI
                                </button>
                            </div>

                            {colors.length > 0 && (
                                <div className="option-group">
                                    <div className="option-title">Màu sắc<span>{selectedColor || "Chọn màu"}</span></div>
                                    <div className="color-list">
                                        {colors.map((color) => {
                                            const active = selectedColor === color;
                                            const disabled = !mauCoTheChon(color);
                                            return (
                                                <button key={color} type="button" disabled={disabled}
                                                        className={active ? "color-button selected" : "color-button"}
                                                        style={{
                                                            opacity: disabled ? 0.4 : 1,
                                                            cursor: disabled ? "not-allowed" : "pointer",
                                                            backgroundColor: disabled ? "#f5f5f5" : ""
                                                        }}
                                                        onClick={() => chonMau(color)}>
                                                    {color}
                                                </button>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}

                            <div className="stock" style={{ color: isSoldOut ? "#e53935" : "", fontWeight: isSoldOut ? "bold" : "" }}>
                                {isNgungHoatDong ? "Sản phẩm đã ngừng kinh doanh" : (isSoldOut ? "Sản phẩm đã hết hàng" : (selectedVariant ? `Còn ${stock} sản phẩm` : "Vui lòng chọn size và màu"))}
                            </div>

                            {!isSoldOut && (
                                <div className="quantity-row">
                                    <div className="quantity-control">
                                        <button type="button" onClick={giamSoLuong} disabled={Number(soLuong) <= 1}
                                                style={{ opacity: Number(soLuong) <= 1 ? 0.4 : 1, cursor: Number(soLuong) <= 1 ? "not-allowed" : "pointer" }}>−</button>
                                        <input type="text" inputMode="numeric" pattern="[0-9]*" value={soLuong}
                                               onChange={(e) => handleSoLuongChange(e.target.value)}
                                               onBlur={handleBlurSoLuong}
                                               style={{ width: 56, textAlign: "center", border: "none", outline: "none", background: "transparent", fontWeight: 700, fontSize: 16, color: "#111" }} />
                                        <button type="button" onClick={tangSoLuong} disabled={stock > 0 && Number(soLuong) >= stock}
                                                style={{ opacity: (stock > 0 && Number(soLuong) >= stock) ? 0.4 : 1, cursor: (stock > 0 && Number(soLuong) >= stock) ? "not-allowed" : "pointer" }}>+</button>
                                    </div>
                                    <span className="quantity-label">Số lượng</span>
                                </div>
                            )}

                            {qtyError && (
                                <div style={{ color: "#e53935", fontSize: 13, marginTop: 6, fontWeight: 600, display: "flex", alignItems: "center", gap: 6 }}>
                                    ⚠️ {qtyError}
                                </div>
                            )}

                            <div className="detail-buttons">
                                <button type="button" className="detail-add-cart"
                                        disabled={isSoldOut}
                                        style={isSoldOut ? { background: "#ccc", cursor: "not-allowed", color: "#666", border: "1px solid #ccc" } : {}}
                                        onClick={() => handleAddToCart(false)}>
                                    {isSoldOut ? (isNgungHoatDong ? "Ngừng bán" : "Hết hàng") : "🛒 Thêm vào giỏ"}
                                </button>
                                <button
                                    type="button"
                                    className="detail-tryon"
                                    onClick={() => setShowAITryOn(true)}
                                    style={{
                                        marginTop: 10,
                                        width: "100%",
                                        padding: "12px 16px",
                                        borderRadius: 10,
                                        border: "1px solid #ed1c24",
                                        background: "#fff5f5",
                                        color: "#ed1c24",
                                        fontWeight: 700,
                                        cursor: "pointer",
                                    }}
                                >
                                    ✨ Thử giày bằng AI
                                </button>
                                <button type="button" className="detail-buy"
                                        disabled={isSoldOut}
                                        style={isSoldOut ? { background: "#ccc", cursor: "not-allowed", color: "#666", border: "1px solid #ccc" } : {}}
                                        onClick={() => handleAddToCart(true)}>
                                    {isSoldOut ? (isNgungHoatDong ? "Ngừng bán" : "Tạm hết hàng") : "Mua ngay"}
                                </button>
                            </div>
                            <div className="detail-guarantees">
                                <div>🚚<span>Giao hàng toàn quốc</span></div>
                                <div>↻<span>Hoàn hàng trong 7 ngày</span></div>
                                <div>✓<span>Kiểm tra hàng trước khi nhận</span></div>
                            </div>
                        </div>
                    </div>
                </div>
            </main>
            {showAIDoSize && (
                <Suspense fallback={null}>
                    <AIDoSize
                        availableSizes={chiTietsHoatDong
                            .filter((item) => Number(item.soLuongTon || 0) > 0)
                            .map((item) => item?.kichCo?.tenKichCo)
                            .filter(Boolean)}
                        onSelectSize={(size) => {
                            const sizeText = String(size);
                            const variant = chiTietsHoatDong.find((item) => String(item?.kichCo?.tenKichCo) === sizeText && Number(item.soLuongTon || 0) > 0);
                            if (variant) {
                                setSelectedSize(variant.kichCo?.tenKichCo || sizeText);
                                const color = variant.mauSac?.tenMau || selectedColor;
                                if (color) { setSelectedColor(color); setAnh(layAnhTheoMau(sanPham, color)); }
                            } else {
                                alert("Size này hiện đã hết hàng, vui lòng chọn size khác.");
                            }
                            setShowAIDoSize(false);
                        }}
                        onClose={() => setShowAIDoSize(false)}
                    />
                </Suspense>
            )}
            {showAITryOn && (
                <AITryOn
                    productId={sanPham.id}
                    productName={sanPham.tenSanPham}
                    productImage={anh || sanPham.hinhAnh}
                    onClose={() => setShowAITryOn(false)}
                />
            )}
            {showSizeGuide && <SizeGuideModal onClose={() => setShowSizeGuide(false)} />}
        </>
    );
}

function Cart({ gioHang, tangSoLuong, giamSoLuong, xoaKhoiGio, setPage, taiKhoan,
                  selectedVariantIds = [], setSelectedVariantIds = () => {},
                  capNhatSoLuong = async () => false, capNhatBienThe = async () => false,
                  khuyenMaiActive = null }) {
    const [editingItem, setEditingItem] = useState(null);
    const [editColor, setEditColor] = useState("");
    const [editSize, setEditSize] = useState("");
    const [quantityDraft, setQuantityDraft] = useState({});

    const selectedItems = gioHang.filter((i) => selectedVariantIds.includes(i.variantId));
    const tongTienSelected = selectedItems.reduce((t, i) => {
        const { gia } = tinhGiaItem(i, khuyenMaiActive);
        return t + gia * i.soLuong;
    }, 0);
    const tongThanhToan = tongTienSelected; // phí vận chuyển được tính ở bước thanh toán
    const allSelected = gioHang.length > 0 && gioHang.every((i) => selectedVariantIds.includes(i.variantId));

    const toggleSelectAll = () => {
        if (allSelected) setSelectedVariantIds([]);
        else setSelectedVariantIds(gioHang.map((i) => i.variantId));
    };
    const toggleSelect = (vId) => {
        // Không cho chọn sản phẩm ngừng hoạt động
        const item = gioHang.find(i => i.variantId === vId);
        if (item && !isHoatDong(item.sanPham?.trangThai)) {
            alert("Sản phẩm này đã ngừng kinh doanh, không thể chọn thanh toán.");
            return;
        }
        setSelectedVariantIds((p) => p.includes(vId) ? p.filter((id) => id !== vId) : [...p, vId]);
    };
    const xoaDaChon = async () => {
        if (selectedItems.length === 0) return;
        if (!window.confirm(`Xóa ${selectedItems.length} sản phẩm đã chọn khỏi giỏ hàng?`)) return;
        for (const it of selectedItems) await xoaKhoiGio(it.variantId);
    };
    const handleCheckout = () => {
        if (selectedVariantIds.length === 0) { alert("Vui lòng chọn ít nhất 1 sản phẩm để đặt hàng"); return; }
        if (!taiKhoan) { setPage("login"); return; }
        // Kiểm tra lại lần cuối xem có sản phẩm nào bị ngừng hoạt động không
        const coSanPhamNgung = selectedItems.some(i => !isHoatDong(i.sanPham?.trangThai));
        if (coSanPhamNgung) {
            alert("Có sản phẩm trong giỏ đã ngừng kinh doanh. Vui lòng bỏ chọn hoặc xóa sản phẩm đó trước khi thanh toán.");
            return;
        }
        setPage("checkout");
    };
    const openEdit = (item) => {
        setEditingItem(item);
        setEditColor(laMauDuocPhep(item.chiTiet?.mauSac?.tenMau) ? item.chiTiet.mauSac.tenMau : "");
        setEditSize(item.chiTiet?.kichCo?.tenKichCo || "");
    };
    const closeEdit = () => { setEditingItem(null); setEditColor(""); setEditSize(""); };

    const cthd = editingItem?.sanPham?.chiTiets ? editingItem.sanPham.chiTiets.filter(isVariantHoatDong) : [];
    const editColors = [...new Set(cthd.map((x) => x?.mauSac?.tenMau).filter(laMauDuocPhep))];
    const editSizes = [...new Set(cthd.map((x) => x?.kichCo?.tenKichCo).filter(Boolean))].sort((a, b) => {
        const na = Number(String(a).replace(",", "."));
        const nb = Number(String(b).replace(",", "."));
        if (!Number.isNaN(na) && !Number.isNaN(nb)) return na - nb;
        return String(a).localeCompare(String(b), "vi");
    });

    // ⭐ Kiểm tra xem sản phẩm đang sửa có bị ngừng hoạt động không
    const isSanPhamNgung = editingItem && !isHoatDong(editingItem.sanPham?.trangThai);

    const sizeCoTheChon = (s) => {
        if (isSanPhamNgung) return false;
        return cthd.some((x) =>
            x?.kichCo?.tenKichCo === s &&
            x?.mauSac?.tenMau === editColor &&
            Number(x?.soLuongTon || 0) > 0
        );
    };
    const mauCoTheChon = (c) => {
        if (isSanPhamNgung) return false;
        return cthd.some((x) =>
            x?.mauSac?.tenMau === c &&
            x?.kichCo?.tenKichCo === editSize &&
            Number(x?.soLuongTon || 0) > 0
        );
    };

    const variantDangChon = cthd.find((x) => x?.kichCo?.tenKichCo === editSize && x?.mauSac?.tenMau === editColor);
    const isHetHang = !variantDangChon || Number(variantDangChon.soLuongTon || 0) <= 0;

    const luuChinhSua = async () => {
        if (!editingItem) return;
        if (isSanPhamNgung) { alert("Sản phẩm này đã ngừng kinh doanh."); return; }
        if (isHetHang) { alert("Biến thể này đã hết hàng, vui lòng chọn màu hoặc size khác."); return; }
        const ok = await capNhatBienThe(editingItem.variantId, variantDangChon, editingItem.soLuong);
        if (ok) closeEdit();
    };
    const setQtyDraft = (vId, val) => setQuantityDraft((p) => ({ ...p, [vId]: val }));
    const clearQtyDraft = (vId) => setQuantityDraft((p) => { const cp = { ...p }; delete cp[vId]; return cp; });
    const commitQty = async (item) => {
        if (!isHoatDong(item.sanPham?.trangThai)) {
            alert("Sản phẩm này đã ngừng kinh doanh, không thể thay đổi số lượng.");
            clearQtyDraft(item.variantId);
            return;
        }
        const raw = quantityDraft[item.variantId];
        if (raw === undefined) return;
        const num = Number(raw);
        const slIt = Number(item.soLuong) || 1;
        if (!Number.isFinite(num) || num < 1) { clearQtyDraft(item.variantId); return; }
        if (num === slIt) { clearQtyDraft(item.variantId); return; }
        const ton = Number(item.chiTiet?.soLuongTon ?? 0);
        const final = ton > 0 ? Math.min(num, ton) : num;
        if (ton > 0 && num > ton) alert(`Sản phẩm chỉ còn ${ton} trong kho`);
        await capNhatSoLuong(item.id, item.variantId, final);
        clearQtyDraft(item.variantId);
    };

    return (
        <main className="cart-page">
            <div className="container">
                <div className="breadcrumb">Trang chủ / Giỏ hàng</div>
                <div className="cart-title">
                    <span className="section-label">FSHOP</span>
                    <h1>Giỏ hàng</h1>
                    <p>{gioHang.length} sản phẩm</p>
                </div>
                {gioHang.length === 0 ? (
                    <div className="empty-cart">
                        <div className="empty-cart-icon">🛒</div>
                        <h2>Giỏ hàng đang trống</h2>
                        <p>Hãy khám phá những mẫu giày nam mới nhất của FShop.</p>
                        <button onClick={() => setPage("products")}>Tiếp tục mua hàng →</button>
                    </div>
                ) : (
                    <div className="cartx-layout">
                        <section className="cartx-list" aria-label="Sản phẩm trong giỏ hàng">
                            <div className="cartx-toolbar">
                                <label className="cartx-check">
                                    <input type="checkbox" checked={allSelected} onChange={toggleSelectAll} />
                                    <span className="cartx-box" aria-hidden="true"></span>
                                    <span>Chọn tất cả ({gioHang.length})</span>
                                </label>
                                {selectedItems.length > 0 && (
                                    <button type="button" className="cartx-clear" onClick={xoaDaChon}>
                                        Xóa {selectedItems.length} sản phẩm đã chọn
                                    </button>
                                )}
                            </div>

                            {gioHang.map((item) => {
                                const { giaGoc, gia, km } = tinhGiaItem(item, khuyenMaiActive);
                                const isChecked = selectedVariantIds.includes(item.variantId);
                                const draft = quantityDraft[item.variantId];
                                const isNgungHoatDong = !isHoatDong(item.sanPham?.trangThai);
                                const tenSize = item.chiTiet?.kichCo?.tenKichCo;
                                const tenMau = item.chiTiet?.mauSac?.tenMau;

                                return (
                                    <article key={item.variantId}
                                             className={`cartx-item ${isChecked ? "is-selected" : ""} ${isNgungHoatDong ? "is-disabled" : ""}`}
                                             onClick={(e) => { if (!e.target.closest("button, input, label, a")) toggleSelect(item.variantId); }}>
                                        <label className="cartx-check" aria-label={`Chọn ${item.sanPham.tenSanPham}`}>
                                            <input type="checkbox" checked={isChecked} disabled={isNgungHoatDong}
                                                   onChange={() => toggleSelect(item.variantId)} />
                                            <span className="cartx-box" aria-hidden="true"></span>
                                        </label>

                                        <img className="cartx-thumb" src={layAnhTheoMau(item.sanPham, tenMau)}
                                             alt={item.sanPham.tenSanPham} onError={anhLoi} />

                                        <div className="cartx-info">
                                            <h3 className="cartx-name">{item.sanPham.tenSanPham}</h3>
                                            {isNgungHoatDong && <span className="cartx-stop">Ngừng kinh doanh</span>}
                                            {(tenSize || tenMau) && (
                                                <button type="button" className="cartx-variant" onClick={() => openEdit(item)}
                                                        title="Đổi màu / size">
                                                    {[tenSize && `Size ${tenSize}`, tenMau].filter(Boolean).join(" · ")}
                                                    <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M2 4l4 4 4-4" /></svg>
                                                </button>
                                            )}
                                            <div className="cartx-price">
                                                <b>{formatGia(gia)}</b>
                                                {km && <s>{formatGia(giaGoc)}</s>}
                                                {km && (
                                                    <span className="cartx-off">
                                                        -{String(km.loaiGiam).toUpperCase() === "PHAN_TRAM" ? `${km.giaTriGiam}%` : formatGia(km.giaTriGiam)}
                                                    </span>
                                                )}
                                            </div>
                                        </div>

                                        <div className="cartx-side">
                                            <div className="cartx-qty">
                                                <button type="button" aria-label="Giảm số lượng" onClick={() => giamSoLuong(item.variantId)} disabled={isNgungHoatDong}>−</button>
                                                <input type="number" min="1" aria-label="Số lượng" disabled={isNgungHoatDong}
                                                       value={draft !== undefined ? draft : item.soLuong}
                                                       onChange={(e) => setQtyDraft(item.variantId, e.target.value)}
                                                       onBlur={() => commitQty(item)}
                                                       onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); e.currentTarget.blur(); } }} />
                                                <button type="button" aria-label="Tăng số lượng" onClick={() => tangSoLuong(item.variantId)} disabled={isNgungHoatDong}>+</button>
                                            </div>
                                            <strong className="cartx-line">{formatGia(gia * item.soLuong)}</strong>
                                            <button type="button" className="cartx-del" onClick={() => xoaKhoiGio(item.variantId)}>
                                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6" /><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>
                                                Xóa
                                            </button>
                                        </div>
                                    </article>
                                );
                            })}
                            <button className="continue-shopping" onClick={() => setPage("products")}>← Tiếp tục mua hàng</button>
                        </section>

                        <aside className="cartx-summary">
                            <h2>Tóm tắt đơn hàng</h2>
                            <div className="cartx-row"><span>Đã chọn</span><strong>{selectedItems.length}/{gioHang.length} sản phẩm</strong></div>
                            <div className="cartx-row"><span>Tạm tính</span><strong>{formatGia(tongTienSelected)}</strong></div>
                            <div className="cartx-row"><span>Phí vận chuyển</span><span className="muted">Tính ở bước thanh toán</span></div>
                            <div className="cartx-total"><span>Tổng thanh toán</span><strong>{formatGia(tongThanhToan)}</strong></div>
                            <button type="button" className="cartx-go" onClick={handleCheckout} disabled={selectedVariantIds.length === 0}>
                                {selectedVariantIds.length === 0 ? "Chọn sản phẩm để đặt hàng" : "Tiến hành đặt hàng"}
                            </button>
                            <div className="cartx-note">Thanh toán an toàn và bảo mật</div>
                        </aside>

                        <div className="cartx-mobilebar">
                            <div><span>{selectedItems.length} sản phẩm</span><strong>{formatGia(tongThanhToan)}</strong></div>
                            <button type="button" className="cartx-go" onClick={handleCheckout} disabled={selectedVariantIds.length === 0}>Đặt hàng</button>
                        </div>
                    </div>
                )}
            </div>
            {editingItem && (
                <div className="cart-edit-overlay" onClick={closeEdit}>
                    <div className="cart-edit-modal" onClick={(e) => e.stopPropagation()}>
                        <div className="cart-edit-header">
                            <h3>Chọn lại màu / size</h3>
                            <button type="button" className="cart-edit-close" onClick={closeEdit}>×</button>
                        </div>
                        <div className="cart-edit-product">
                            <img onError={anhLoi} src={layAnhTheoMau(editingItem.sanPham, editColor || editingItem.chiTiet?.mauSac?.tenMau)}
                                 alt={editingItem.sanPham.tenSanPham} />
                            <div>
                                <strong>{editingItem.sanPham.tenSanPham}</strong>
                                <span>Đang chọn: {editSize} · {editColor}</span>
                                {isSanPhamNgung && <span style={{ color: "#e53935", fontWeight: "bold", display: "block", marginTop: 5 }}>Sản phẩm đã ngừng kinh doanh!</span>}
                            </div>
                        </div>
                        <div className="cart-edit-section">
                            <label>Màu sắc</label>
                            <div className="cart-edit-options">
                                {editColors.map((c) => {
                                    const a = c === editColor;
                                    const d = !mauCoTheChon(c); // Sẽ bị disable nếu hết hàng hoặc ngừng bán
                                    return (
                                        <button key={c} type="button" disabled={d}
                                                className={`cart-edit-option ${a ? "active" : ""}`}
                                                style={{ opacity: d ? 0.4 : 1, cursor: d ? "not-allowed" : "pointer" }}
                                                onClick={() => !d && setEditColor(c)}>
                                            {c}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                        <div className="cart-edit-section">
                            <label>Kích thước</label>
                            <div className="cart-edit-options">
                                {editSizes.map((s) => {
                                    const a = s === editSize;
                                    const d = !sizeCoTheChon(s); // Sẽ bị disable nếu hết hàng hoặc ngừng bán
                                    return (
                                        <button key={s} type="button" disabled={d}
                                                className={`cart-edit-option ${a ? "active" : ""}`}
                                                style={{ opacity: d ? 0.4 : 1, cursor: d ? "not-allowed" : "pointer" }}
                                                onClick={() => !d && setEditSize(s)}>
                                            {s}
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                        <div className="cart-edit-info">
                            {variantDangChon ? (
                                <span style={{ color: isHetHang ? "#e53935" : "inherit", fontWeight: isHetHang ? "bold" : "normal" }}>
                                    {isHetHang ? "Đã hết hàng" : `Còn lại: ${Number(variantDangChon.soLuongTon || 0)} sản phẩm`}
                                </span>
                            ) : <span>Biến thể này chưa có</span>}

                            {variantDangChon && (
                                <span>Giá: <strong>{formatGia(variantDangChon.giaBan)}</strong></span>
                            )}
                        </div>
                        <div className="cart-edit-actions">
                            <button type="button" className="cart-edit-cancel" onClick={closeEdit}>Hủy</button>
                            <button
                                type="button"
                                className="cart-edit-save"
                                onClick={luuChinhSua}
                                disabled={isHetHang || isSanPhamNgung} // ⭐ Khóa nút Lưu nếu hết hàng hoặc ngừng bán
                                style={{ opacity: (isHetHang || isSanPhamNgung) ? 0.5 : 1, cursor: (isHetHang || isSanPhamNgung) ? "not-allowed" : "pointer" }}
                            >
                                Lưu thay đổi
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </main>
    );
}

function SePayPaymentReturn({ hoaDonId, ketQua }) {
    const [thanhToan, setThanhToan] = useState(null);
    const [dangKiemTra, setDangKiemTra] = useState(false);
    const [loiKiemTra, setLoiKiemTra] = useState("");
    const [thongBao, setThongBao] = useState("");
    const daThanhToan = String(thanhToan?.trangThai || "").trim().toUpperCase() === "DA_THANH_TOAN";

    // Đọc được cả response trả về trực tiếp ThanhToan hoặc bọc trong data/thanhToan.
    const docThanhToan = (value) => {
        let current = value;
        for (let i = 0; i < 4 && current; i += 1) {
            if (current?.trangThai || current?.phuongThuc || current?.soTien) return current;
            current = current?.thanhToan || current?.data || current?.result || current?.payload;
        }
        return current || value;
    };

    const kiemTraThanhToan = async (hienThongBao = false) => {
        if (!hoaDonId) {
            setLoiKiemTra("Không tìm thấy mã hóa đơn để kiểm tra.");
            return;
        }
        setDangKiemTra(true);
        setLoiKiemTra("");
        setThongBao("");
        try {
            const response = await fetch(
                `${API}/hoa-don/${encodeURIComponent(hoaDonId)}/thanh-toan`,
                {
                    method: "GET",
                    cache: "no-store",
                    headers: { Accept: "application/json" }
                }
            );
            const raw = await response.text();
            let data = null;
            try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }

            if (!response.ok) {
                throw new Error(
                    data?.message || data?.error ||
                    `Máy chủ trả về HTTP ${response.status}. ${raw || "Không có nội dung phản hồi."}`
                );
            }
            if (!data) {
                throw new Error("API chưa trả về dữ liệu thanh toán hợp lệ.");
            }

            const payment = docThanhToan(data);
            if (!payment || !payment.trangThai) {
                throw new Error("Không tìm thấy trường trạng thái thanh toán trong phản hồi API.");
            }
            setThanhToan(payment);

            const status = String(payment.trangThai).trim().toUpperCase();
            if (status === "DA_THANH_TOAN") {
                setThongBao("SePay đã được backend xác nhận thanh toán thành công.");
            } else if (hienThongBao) {
                setThongBao(`Đã kiểm tra: trạng thái hiện tại là ${payment.trangThai}. FShop chưa nhận được xác nhận thanh toán thành công.`);
            }
        } catch (error) {
            console.error("Lỗi kiểm tra trạng thái SePay:", error);
            setLoiKiemTra(error.message || "Không thể kiểm tra trạng thái thanh toán.");
        } finally {
            setDangKiemTra(false);
        }
    };

    // Tự động kiểm tra định kỳ; nút bên dưới vẫn gọi API trực tiếp khi khách bấm.
    useEffect(() => {
        if (!hoaDonId || daThanhToan) return undefined;
        let daHuy = false;
        let timer = null;
        let soLan = 0;

        const kiemTraNen = async () => {
            try {
                const response = await fetch(
                    `${API}/hoa-don/${encodeURIComponent(hoaDonId)}/thanh-toan`,
                    { cache: "no-store", headers: { Accept: "application/json" } }
                );
                if (response.ok) {
                    const data = await response.json();
                    const payment = docThanhToan(data);
                    if (payment?.trangThai && !daHuy) {
                        setThanhToan(payment);
                        if (String(payment.trangThai).trim().toUpperCase() === "DA_THANH_TOAN") {
                            setThongBao("SePay đã được backend xác nhận thanh toán thành công.");
                            return;
                        }
                    }
                }
            } catch (error) {
                console.warn("Chưa kiểm tra được trạng thái thanh toán:", error);
            }
            soLan += 1;
            if (!daHuy && soLan < 30) timer = window.setTimeout(kiemTraNen, 3000);
        };

        kiemTraNen();
        return () => {
            daHuy = true;
            if (timer) window.clearTimeout(timer);
        };
    }, [hoaDonId, daThanhToan]);

    const maDon = thanhToan?.hoaDon?.maHoaDon || thanhToan?.maHoaDon || `#${hoaDonId}`;
    const laHuy = ketQua === "cancel";
    const laLoi = ketQua === "error";
    const tieuDe = daThanhToan
        ? "Đơn hàng của bạn đã được tạo!"
        : (laHuy || laLoi)
            ? "Giao dịch chưa hoàn tất"
            : "Đơn hàng đang chờ xác nhận";
    const moTa = daThanhToan
        ? "FShop đã nhận được tiền và xác nhận thanh toán thành công. Cảm ơn bạn đã mua hàng tại FShop!"
        : "FShop chỉ xác nhận đơn hàng sau khi nhận được IPN hợp lệ từ SePay. Nếu bạn đã chuyển khoản, vui lòng chờ hệ thống cập nhật.";

    return (
        <main className="sepay-prepare-page">
            <style>{`
                .sepay-result-card{max-width:760px;margin:32px auto;padding:36px 42px;background:#fff;border:1px solid #e8eaf0;border-radius:18px;box-shadow:0 12px 38px rgba(20,30,55,.08);text-align:center}
                .sepay-result-icon{width:68px;height:68px;border-radius:50%;display:grid;place-items:center;margin:0 auto 18px;background:${daThanhToan ? "#e8f8ef" : "#fff5e8"};color:${daThanhToan ? "#159451" : "#d97706"};font-size:34px;font-weight:800}
                .sepay-result-card h1{font-size:28px;margin:8px 0 10px;color:#171923}
                .sepay-result-card>p{color:#687083;line-height:1.7;margin:0 auto 22px;max-width:570px}
                .sepay-result-meta{display:flex;justify-content:space-between;gap:16px;text-align:left;padding:16px 18px;border:1px solid #edf0f4;border-radius:12px;background:#fafbfc;margin:20px 0}
                .sepay-result-meta span{color:#778094;font-size:13px}.sepay-result-meta strong{color:#202638}
                .sepay-result-actions{display:flex;gap:12px;justify-content:center;flex-wrap:wrap;margin-top:24px}
                .sepay-result-actions button{border:0;border-radius:10px;padding:14px 22px;font-weight:700;cursor:pointer}
                .sepay-result-primary{background:#ed1c2e;color:#fff}.sepay-result-primary:disabled{opacity:.65;cursor:wait}.sepay-result-secondary{background:#f1f3f6;color:#303747}
                .sepay-result-note{font-size:13px;color:#778094;margin-top:18px}
                .sepay-result-error{color:#b42318;background:#fff1f0;border:1px solid #ffd1cc;padding:10px 12px;border-radius:9px;font-size:13px;text-align:left}
                .sepay-result-success{color:#087443;background:#ecfdf3;border:1px solid #abefc6;padding:10px 12px;border-radius:9px;font-size:13px}
                @media(max-width:600px){.sepay-result-card{margin:18px 12px;padding:26px 18px}.sepay-result-card h1{font-size:23px}.sepay-result-meta{flex-direction:column}}
            `}</style>
            <div className="sepay-prepare-shell">
                <div className="sepay-prepare-brand">
                    <span className="sepay-brand-mark">F</span><span>FShop</span>
                    <span className="sepay-brand-divider" />
                    <span className="sepay-brand-caption">Kết quả thanh toán</span>
                </div>
                <section className="sepay-result-card">
                    <div className="sepay-result-icon">{daThanhToan ? "✓" : "…"}</div>
                    <p className="sepay-eyebrow">{daThanhToan ? "ĐẶT HÀNG THÀNH CÔNG" : "TRẠNG THÁI THANH TOÁN"}</p>
                    <h1>{tieuDe}</h1>
                    <p>{moTa}</p>
                    <div className="sepay-result-meta">
                        <div><span>MÃ ĐƠN HÀNG</span><br /><strong>{maDon}</strong></div>
                        <div><span>TRẠNG THÁI</span><br /><strong>{daThanhToan ? "Đã thanh toán" : (thanhToan?.trangThai || "Chưa xác nhận thanh toán")}</strong></div>
                    </div>
                    {thongBao && <div className={daThanhToan ? "sepay-result-success" : "sepay-result-note"}>{thongBao}</div>}
                    {loiKiemTra && <div className="sepay-result-error">Không kiểm tra được: {loiKiemTra}</div>}
                    {!daThanhToan && (
                        <p className="sepay-result-note">
                            {laHuy ? "Bạn đã quay lại hoặc hủy giao dịch trên SePay. Nếu đã chuyển khoản, hãy kiểm tra lại trạng thái." :
                                laLoi ? "SePay đưa bạn quay lại do giao dịch chưa hoàn tất hoặc gặp lỗi." :
                                    "Chỉ trạng thái DA_THANH_TOAN do backend cập nhật mới được xem là thanh toán thành công."}
                        </p>
                    )}
                    <div className="sepay-result-actions">
                        {!daThanhToan && (
                            <button type="button" className="sepay-result-primary" disabled={dangKiemTra}
                                    onClick={() => kiemTraThanhToan(true)}>
                                {dangKiemTra ? "Đang kiểm tra..." : "Kiểm tra lại ngay"}
                            </button>
                        )}
                        <button type="button" className="sepay-result-secondary"
                                onClick={() => { window.location.href = "/"; }}>
                            Về trang chủ FShop
                        </button>
                    </div>
                    <div className="sepay-result-note">
                        {daThanhToan
                            ? "Cảm ơn bạn đã mua hàng tại FShop."
                            : "Nếu bạn đã chuyển khoản nhưng vẫn chưa cập nhật, hãy kiểm tra nhật ký IPN và trạng thái thanh toán ở backend."}
                    </div>
                </section>
            </div>
        </main>
    );
}

function Checkout({ gioHang, gioHangId, setPage, setGioHang, setSelectedVariantIds,
                      khuyenMaiActive = null }) {
    const [hoTen, setHoTen] = useState("");
    const [soDienThoai, setSoDienThoai] = useState("");
    const [diaChi, setDiaChi] = useState("");
    const [addresses, setAddresses] = useState([]);
    const [selectedAddressId, setSelectedAddressId] = useState("");
    const [saveAddress, setSaveAddress] = useState(false);
    const [phiShipMoi, setPhiShipMoi] = useState(PHI_SHIP_MAC_DINH);
    const setAsDefault = false;
    const [addressModalOpen, setAddressModalOpen] = useState(false);
    const [addingAddress, setAddingAddress] = useState(false);
    const [savingAddress, setSavingAddress] = useState(false);
    const [newAddress, setNewAddress] = useState({ tenNguoiNhan: "", soDienThoai: "", diaChi: "", macDinh: false, phiShip: PHI_SHIP_MAC_DINH });
    const [shipInfo, setShipInfo] = useState(null);
    const [shipLoading, setShipLoading] = useState(false);
    // Phí GHN phụ thuộc số lượng (khối lượng) → báo phí phải dùng đúng số lượng như lúc server tạo hóa đơn
    const tongSoLuongDat = gioHang.reduce((s, it) => s + Number(it.soLuong || 0), 0) || 1;
    const [newShip, setNewShip] = useState(null);
    const [newShipLoading, setNewShipLoading] = useState(false);
    const VN_API = "https://provinces.open-api.vn/api/v2";
    const [provinceList, setProvinceList] = useState([]);
    const [wardList, setWardList] = useState([]);
    const [provinceErr, setProvinceErr] = useState(false);
    const [addrProvince, setAddrProvince] = useState("");
    const [addrWard, setAddrWard] = useState("");
    const [addrDetail, setAddrDetail] = useState("");
    const [ghiChu, setGhiChu] = useState("");
    // ⭐ KIỂM TRA NGAY KHI VÀO TRANG CHECKOUT XEM CÓ SẢN PHẨM NÀO BỊ NGỪNG BÁN KHÔNG
    useEffect(() => {
        const coSanPhamNgung = gioHang.some(i => !isHoatDong(i.sanPham?.trangThai));
        if (coSanPhamNgung) {
            alert("Có sản phẩm trong đơn hàng đã ngừng kinh doanh. Vui lòng quay lại giỏ hàng để kiểm tra.");
            setPage("cart");
        }
    }, [gioHang, setPage]);

    useEffect(() => {
        if (!addingAddress || provinceList.length) return;
        let cancelled = false;
        (async () => {
            try {
                const r = await fetch(`${VN_API}/p/`);
                if (!r.ok) throw new Error("province");
                const d = await r.json();
                if (!Array.isArray(d) || !d.length) throw new Error("province");
                if (!cancelled) { setProvinceList(d); setProvinceErr(false); }
            } catch { if (!cancelled) setProvinceErr(true); }
        })();
        return () => { cancelled = true; };
    }, [addingAddress, provinceList.length]);

    const ghepDiaChi = (detail, ward, province) => [detail.trim(), ward, province].filter(Boolean).join(", ");
    const doiTinh = async (ten) => {
        setAddrProvince(ten); setAddrWard(""); setWardList([]);
        setNewAddress((a) => ({ ...a, diaChi: ghepDiaChi(addrDetail, "", ten) }));
        const p = provinceList.find((x) => x.name === ten);
        if (!p) return;
        try {
            const r = await fetch(`${VN_API}/p/${p.code}?depth=2`);
            if (!r.ok) throw new Error("ward");
            const d = await r.json();
            setWardList(Array.isArray(d.wards) ? d.wards : []);
            setProvinceErr(false);
        } catch { setProvinceErr(true); }
    };
    const doiXa = (ten) => { setAddrWard(ten); setNewAddress((a) => ({ ...a, diaChi: ghepDiaChi(addrDetail, ten, addrProvince) })); };
    const doiChiTiet = (v) => { setAddrDetail(v); setNewAddress((a) => ({ ...a, diaChi: ghepDiaChi(v, addrWard, addrProvince) })); };

    useEffect(() => {
        const addr = diaChi.trim();
        if (!addr) { setShipInfo(null); setShipLoading(false); return; }
        let cancelled = false;
        // Đổi địa chỉ → bỏ phí của địa chỉ cũ ngay, tránh hiện phí cũ/mặc định trong lúc tính lại
        setShipInfo(null);
        setShipLoading(true);
        const t = setTimeout(async () => {
            try {
                const res = await fetch(`${API}/ship/tinh-phi?diaChi=${encodeURIComponent(addr)}&soLuong=${tongSoLuongDat}`);
                if (!res.ok) throw new Error("ship");
                const data = await res.json();
                if (!cancelled) {
                    setShipInfo(data);
                    if (data?.phiShip != null) setPhiShipMoi(Number(data.phiShip) || 0);
                }
            } catch { if (!cancelled) setShipInfo(null); }
            finally { if (!cancelled) setShipLoading(false); }
        }, 150);
        return () => { cancelled = true; clearTimeout(t); };
    }, [diaChi, tongSoLuongDat]);

    useEffect(() => {
        const addr = newAddress.diaChi.trim();
        if (!addingAddress || addr.length < 8 || (!provinceErr && !addrWard)) { setNewShip(null); setNewShipLoading(false); return; }
        let cancelled = false;
        setNewShipLoading(true);
        const t = setTimeout(async () => {
            try {
                const res = await fetch(`${API}/ship/tinh-phi?diaChi=${encodeURIComponent(addr)}`);
                if (!res.ok) throw new Error("ship");
                const data = await res.json();
                if (!cancelled) {
                    setNewShip(data);
                    if (data?.phiShip != null) setNewAddress((a) => ({ ...a, phiShip: Number(data.phiShip) || 0 }));
                }
            } catch { if (!cancelled) setNewShip(null); }
            finally { if (!cancelled) setNewShipLoading(false); }
        }, 200);
        return () => { cancelled = true; clearTimeout(t); };
    }, [newAddress.diaChi, addingAddress, addrWard, provinceErr]);

    useEffect(() => {
        const loadCustomerInfo = async () => {
            try {
                const tk = JSON.parse(localStorage.getItem("taiKhoan") || "null");
                if (!tk) return;
                let khId = Number(tk.khachHangId || 0);
                if (!khId && tk.id) {
                    const idRes = await fetch(`${API}/khach-hang/tai-khoan/${tk.id}/id`);
                    if (idRes.ok) khId = Number(await idRes.json()) || 0;
                }
                if (!khId) return;
                const [addrRes, customerRes] = await Promise.all([
                    fetch(`${API}/dia-chi/khach-hang/${khId}`),
                    fetch(`${API}/khach-hang/${khId}`),
                ]);
                if (customerRes.ok) {
                    const customer = await customerRes.json();
                    setHoTen((v) => v || customer.hoTen || "");
                    setSoDienThoai((v) => v || customer.soDienThoai || "");
                }
                if (addrRes.ok) {
                    const list = await addrRes.json();
                    if (Array.isArray(list)) {
                        setAddresses(list);
                        const preferred = list.find((a) => a.macDinh) || list[0];
                        if (preferred) {
                            setSelectedAddressId(String(preferred.id));
                            setHoTen((v) => v || preferred.tenNguoiNhan || "");
                            setSoDienThoai((v) => v || preferred.soDienThoai || "");
                            setDiaChi((v) => v || preferred.diaChi || "");
                        }
                    }
                }
            } catch (e) { console.error("Không tải được thông tin nhận hàng:", e); }
        };
        loadCustomerInfo();
    }, []);

    const chonDiaChiVaDong = (address) => {
        if (!address) return;
        setSelectedAddressId(String(address.id));
        setHoTen(address.tenNguoiNhan || "");
        setSoDienThoai(address.soDienThoai || "");
        setDiaChi(address.diaChi || "");
        setPhiShipMoi(Number(address.phiShip ?? PHI_SHIP_MAC_DINH));
        setSaveAddress(false);
        setAddressModalOpen(false);
    };

    const xoaDiaChi = async (a) => {
        if (!window.confirm(`Xóa địa chỉ của ${a.tenNguoiNhan}?`)) return;
        try {
            const r = await fetch(`${API}/dia-chi/${a.id}`, { method: "DELETE" });
            if (!r.ok) { const t = await r.text(); throw new Error(t || "Không xóa được địa chỉ"); }
            setAddresses((prev) => {
                const conLai = prev.filter((x) => x.id !== a.id);
                // Server tự đặt địa chỉ mới nhất còn lại làm mặc định khi xóa địa chỉ mặc định
                if (a.macDinh && conLai.length && !conLai.some((x) => x.macDinh)) {
                    return conLai.map((x, i) => (i === 0 ? { ...x, macDinh: true } : x));
                }
                return conLai;
            });
            if (String(a.id) === String(selectedAddressId)) { setSelectedAddressId(""); setDiaChi(""); }
        } catch (e) { alert(e.message || "Không xóa được địa chỉ"); }
    };

    const moThemDiaChi = () => {
        setNewAddress({ tenNguoiNhan: hoTen || "", soDienThoai: soDienThoai || "", diaChi: "", macDinh: addresses.length === 0, phiShip: PHI_SHIP_MAC_DINH });
        setAddrProvince(""); setAddrWard(""); setAddrDetail(""); setWardList([]);
        setProvinceErr(false); setNewShip(null);
        setAddingAddress(true);
    };

    const luuDiaChiMoi = async () => {
        if (!newAddress.tenNguoiNhan.trim() || !newAddress.soDienThoai.trim() || !newAddress.diaChi.trim()) {
            alert("Vui lòng nhập đầy đủ tên người nhận, số điện thoại và địa chỉ."); return;
        }
        if (!/^0\d{9}$/.test(newAddress.soDienThoai.trim())) { alert("Số điện thoại phải gồm 10 số và bắt đầu bằng 0."); return; }
        if (!provinceErr) {
            if (!provinceList.some((p) => p.name === addrProvince)) { alert("Vui lòng chọn Tỉnh/Thành phố từ danh sách gợi ý."); return; }
            if (!wardList.some((w) => w.name === addrWard)) { alert("Vui lòng chọn Phường/Xã từ danh sách gợi ý."); return; }
            if (!addrDetail.trim()) { alert("Vui lòng nhập địa chỉ cụ thể (số nhà, tên đường...)."); return; }
        }
        try {
            setSavingAddress(true);
            const tk = JSON.parse(localStorage.getItem("taiKhoan") || "null");
            let khId = Number(tk?.khachHangId || 0);
            if (!khId && tk?.id) {
                const idRes = await fetch(`${API}/khach-hang/tai-khoan/${tk.id}/id`);
                if (idRes.ok) khId = Number(await idRes.json()) || 0;
            }
            if (!khId) throw new Error("Không xác định được tài khoản khách hàng. Vui lòng đăng nhập lại.");
            const res = await fetch(`${API}/dia-chi`, {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ khachHang: { id: khId }, tenNguoiNhan: newAddress.tenNguoiNhan.trim(), soDienThoai: newAddress.soDienThoai.trim(), diaChi: newAddress.diaChi.trim(), macDinh: newAddress.macDinh, phiShip: Number(newAddress.phiShip) || PHI_SHIP_MAC_DINH })
            });
            const text = await res.text();
            let saved = null; try { saved = text ? JSON.parse(text) : null; } catch { /* Phản hồi có thể không phải JSON. */ }
            if (!res.ok) throw new Error(saved?.message || "Không lưu được địa chỉ mới.");
            let list = addresses;
            if (newAddress.macDinh) list = list.map((a) => ({ ...a, macDinh: false }));
            const next = [...list, saved || { ...newAddress, id: `temp-${Date.now()}` }];
            setAddresses(next);
            chonDiaChiVaDong(next[next.length - 1]);
            setAddingAddress(false);
            alert("Đã lưu địa chỉ mới.");
        } catch (e) { alert(e.message || "Có lỗi khi lưu địa chỉ."); }
        finally { setSavingAddress(false); }
    };

    const [phuongThuc, setPhuongThuc] = useState("TIEN_MAT");
    const [dangDatHang, setDangDatHang] = useState(false);
    const [bill, setBill] = useState(null);
    const [demoPayment, setDemoPayment] = useState(null);
    const [vouchers, setVouchers] = useState([]);
    const [voucherLoi, setVoucherLoi] = useState({}); // { [voucherId]: lý do voucher không dùng được nữa }
    const [voucherError, setVoucherError] = useState("");
    const [, setCheckingVoucher] = useState(false);
    const [danhSachVoucherActive, setDanhSachVoucherActive] = useState([]);
    const [dangTaiVoucher, setDangTaiVoucher] = useState(false);
    const [loiTaiVoucher, setLoiTaiVoucher] = useState("");
    const [showVoucherList, setShowVoucherList] = useState(false);
    const MAX_VOUCHER = 1;
    const diaChiDangChon = addresses.find((a) => String(a.id) === String(selectedAddressId));
    const phiShipDiaChi = Number(shipInfo?.phiShip ?? phiShipMoi ?? diaChiDangChon?.phiShip ?? PHI_SHIP_MAC_DINH);
    const shipUocTinh = shipInfo && shipInfo.thanhCong === false;
    const phiVanChuyen = phiShipDiaChi; // luôn hiện đúng phí ship; voucher freeship sẽ hiện ở dòng "Giảm giá" bên dưới
    /* Voucher đã bị ngưng / hết hạn thì không tính giảm giá nữa.
       Mọi voucher freeship (loại FREESHIP, hoặc mã FREE... giảm tiền) đều chỉ được trừ TỐI ĐA bằng phí ship,
       trừ hết ship rồi thì không trừ lấn sang tiền sản phẩm -> hiển thị giống nhau: "Giảm giá (mã) -phí ship". */
    const coVoucherTruShip = vouchers.some((v) => !voucherLoi[v.id] && (laVoucherFreeshipThat(v) || isVoucherFreeship(v)));
    const { total: tienGiam } = vouchers.reduce((state, v) => {
        if (voucherLoi[v.id]) return state;
        if (laVoucherFreeshipThat(v)) {
            return { total: state.total + state.shipRemaining, shipRemaining: 0 };
        }
        if (isVoucherFreeship(v)) {
            const giamShip = Math.max(0, Math.min(Number(v.tienGiam || 0), state.shipRemaining));
            return { total: state.total + giamShip, shipRemaining: state.shipRemaining - giamShip };
        }
        return { ...state, total: state.total + Number(v.tienGiam || 0) };
    }, { total: 0, shipRemaining: phiShipDiaChi });

    const tongTienSale = gioHang.reduce((sum, it) => {
        const { gia } = tinhGiaItem(it, khuyenMaiActive);
        return sum + gia * Number(it.soLuong || 0);
    }, 0);

    const tongThanhToan = Math.max(0, tongTienSale + phiVanChuyen - tienGiam);

    useEffect(() => {
        const loadVoucherList = async (lanDau = true) => {
            try {
                if (lanDau) setDangTaiVoucher(true);
                const res = await fetch(`${API}/ma-giam-gia/dang-hoat-dong`, { cache: "no-store" });
                if (!res.ok) throw new Error("Không tải được voucher");
                const data = await res.json();
                const activeVouchers = Array.isArray(data) ? data : [];
                setDanhSachVoucherActive(activeVouchers);
                setLoiTaiVoucher("");
            } catch (e) {
                console.error(e);
                if (!lanDau) return; // làm mới nền bị lỗi: giữ nguyên danh sách cũ
                setDanhSachVoucherActive([]);
                setLoiTaiVoucher("Không tải được danh sách voucher.");
            } finally {
                setDangTaiVoucher(false);
            }
        };
        loadVoucherList();
        return dangKyNgheVoucher(() => loadVoucherList(false));
    }, []);

    // ⭐ Kiểm tra liên tục các voucher ĐANG ÁP: admin tắt / xóa / hết hạn / hết lượt thì đánh dấu ngay,
    // khách phải bỏ mã mới đặt được hàng (khi bỏ mã thì không còn được giảm).
    useEffect(() => {
        if (vouchers.length === 0) { setVoucherLoi((cu) => (Object.keys(cu).length ? {} : cu)); return undefined; }
        let huy = false;
        const kiemTraLai = async () => {
            try {
                const r = await fetch(`${API}/ma-giam-gia`, { cache: "no-store" });
                if (!r.ok || huy) return; // lỗi mạng / server: giữ nguyên, lần sau thử lại
                const ds = await r.json();
                if (!Array.isArray(ds) || huy) return;
                const map = new Map(ds.map((x) => [String(x.id), x]));
                const ketQua = {};
                vouchers.forEach((v) => {
                    const ly = lyDoVoucherKhongDung(map.get(String(v.id)));
                    if (ly) ketQua[v.id] = ly;
                });
                setVoucherLoi((cu) => (JSON.stringify(cu) === JSON.stringify(ketQua) ? cu : ketQua));
            } catch (e) { console.warn("Không kiểm tra lại được voucher:", e); }
        };
        kiemTraLai();
        const huyNghe = dangKyNgheVoucher(kiemTraLai);
        return () => { huy = true; huyNghe(); };
    }, [vouchers]);

    /* ====== GỢI Ý VOUCHER CHO ĐƠN HÀNG ======
       Mỗi voucher đang hoạt động được hỏi backend (/ma-giam-gia/kiem-tra) với tổng tiền + khách hàng hiện tại:
       - hợp lệ  -> lấy số tiền giảm thật, xếp giảm nhiều nhất lên đầu
       - không hợp lệ (chưa đủ đơn tối thiểu, hết lượt, chưa đủ hạng...) -> ẩn xuống mục "chưa đủ điều kiện" kèm lý do */
    const [danhGiaVoucher, setDanhGiaVoucher] = useState({}); // { [id]: { ok, giam, ly } }

    const moTaGiamVoucher = (v) => {
        const loai = String(v?.loaiGiam || "").toUpperCase();
        const gt = Number(v?.giaTriGiam || 0);
        if (loai === "FREESHIP") return "Miễn phí vận chuyển";
        if (loai === "PHAN_TRAM") return `Giảm ${gt}%${v?.giamToiDa != null ? ` · tối đa ${formatGia(v.giamToiDa)}` : ""}`;
        return `Giảm ${formatGia(gt)}`;
    };
    const tinhGiamDuKien = (v, tong) => {
        const loai = String(v?.loaiGiam || "").toUpperCase();
        const gt = Number(v?.giaTriGiam || 0);
        if (loai === "FREESHIP") return phiShipDiaChi;
        let g;
        if (loai === "PHAN_TRAM") {
            g = (tong * gt) / 100;
            if (Number(v?.giamToiDa) > 0) g = Math.min(g, Number(v.giamToiDa));
            g = Math.round(g);
        } else {
            g = Math.min(gt, tong);
        }
        // Voucher kiểu freeship chỉ giảm tối đa bằng phí ship
        if (isVoucherFreeship(v)) g = Math.min(g, Number(phiShipDiaChi) || 0);
        return g;
    };

    const khoaDanhGia = JSON.stringify([
        danhSachVoucherActive.map((v) => [v.id, v.maVoucher, v.loaiGiam, v.giaTriGiam, v.giamToiDa, v.donToiThieu, v.soLuong, v.soLuongDaDung]),
        Math.round(Number(tongTienSale) || 0),
        Math.round(Number(phiShipDiaChi) || 0),
    ]);

    useEffect(() => {
        const tong = Number(tongTienSale) || 0;
        if (danhSachVoucherActive.length === 0 || tong <= 0) { setDanhGiaVoucher({}); return undefined; }
        let huy = false;
        const khId = (() => {
            try { const raw = localStorage.getItem("taiKhoan"); return raw ? JSON.parse(raw).khachHangId : null; }
            catch { return null; }
        })();
        const chay = async () => {
            const kq = {};
            await Promise.all(danhSachVoucherActive.map(async (v) => {
                const donToiThieu = Number(v.donToiThieu || 0);
                if (donToiThieu > 0 && tong < donToiThieu) {
                    kq[v.id] = { ok: false, giam: 0, ly: `Mua thêm ${formatGia(donToiThieu - tong)} để dùng mã này` };
                    return;
                }
                if (v.soLuong != null && Number(v.soLuong) > 0 && Number(v.soLuongDaDung || 0) >= Number(v.soLuong)) {
                    kq[v.id] = { ok: false, giam: 0, ly: "Đã hết lượt sử dụng" };
                    return;
                }
                try {
                    const code = String(v.maVoucher || "").trim().toUpperCase();
                    const r = await fetch(`${API}/ma-giam-gia/kiem-tra`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            ma: code, maVoucher: code,
                            tongTien: tong, tongTienHang: tong,
                            khachHangId: (khId && !Number.isNaN(Number(khId))) ? Number(khId) : null,
                        }),
                    });
                    let d = null;
                    try { d = await r.json(); } catch { /* bỏ qua */ }
                    if (!r.ok) {
                        kq[v.id] = { ok: false, giam: 0, ly: d?.message || d?.error || "Bạn chưa đủ điều kiện dùng mã này" };
                        return;
                    }
                    const loai = String(v.loaiGiam || "").toUpperCase();
                    const tuServer = Number(d?.tienGiam);
                    const giamTho = loai === "FREESHIP"
                        ? Number(phiShipDiaChi) || 0
                        : (Number.isFinite(tuServer) && tuServer > 0 ? tuServer : tinhGiamDuKien(v, tong));
                    const giam = isVoucherFreeship(v) ? Math.min(giamTho, Number(phiShipDiaChi) || 0) : giamTho;
                    kq[v.id] = { ok: true, giam, ly: "" };
                } catch {
                    // Lỗi mạng: tạm tính phía client, đến lúc bấm chọn backend vẫn kiểm tra lại
                    kq[v.id] = { ok: true, giam: tinhGiamDuKien(v, tong), ly: "" };
                }
            }));
            if (!huy) setDanhGiaVoucher(kq);
        };
        const t = setTimeout(chay, 250); // gộp các lần đổi liên tiếp
        return () => { huy = true; clearTimeout(t); };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [khoaDanhGia]);

    const voucherDuDieuKien = danhSachVoucherActive
        .filter((v) => danhGiaVoucher[v.id]?.ok)
        .map((v) => ({ v, giam: danhGiaVoucher[v.id].giam }))
        .sort((a, b) => b.giam - a.giam);
    const voucherChuaDu = danhSachVoucherActive.filter((v) => danhGiaVoucher[v.id] && !danhGiaVoucher[v.id].ok);
    const voucherGoiY = voucherDuDieuKien.slice(0, SO_GOI_Y_TOI_DA);              // hiện ngay ở trên
    const voucherDungDuocConLai = voucherDuDieuKien.slice(SO_GOI_Y_TOI_DA);       // dùng được nhưng nằm trong "Voucher của tôi"
    const tongVoucherCuaToi = voucherDungDuocConLai.length + voucherChuaDu.length;
    const daDanhGiaXong = danhSachVoucherActive.length === 0 || Object.keys(danhGiaVoucher).length > 0;

    const renderVoucherCard = (v, { giam = 0, tot = false, ly = "" } = {}) => {
        const ma = String(v.maVoucher || "").toUpperCase();
        const daApDung = vouchers.some((x) => String(x.maVoucher || "").toUpperCase() === ma);
        const free = String(v.loaiGiam || "").toUpperCase() === "FREESHIP";
        const khongDung = !!ly;
        const khoaNut = daApDung || khongDung || vouchers.length >= MAX_VOUCHER;
        return (
            <div key={v.id ?? ma} style={{
                position: "relative", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12,
                padding: "11px 12px", borderRadius: 9,
                border: tot && !daApDung ? "1.5px solid #e65336" : "1px dashed #e7b6a9",
                background: daApDung ? "#f1faf2" : (khongDung ? "#f7f7f7" : "#fffaf8"),
                opacity: khongDung ? 0.75 : 1,
            }}>
                <div style={{ minWidth: 0 }}>
                    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 7 }}>
                        <strong style={{ color: khongDung ? "#888" : "#d94d32" }}>{ma || "VOUCHER"}</strong>
                        <span style={{ fontSize: 11, padding: "2px 6px", borderRadius: 4, background: free ? "#e8f5e9" : "#fff0e9", color: free ? "#287b38" : "#d94d32" }}>{moTaGiamVoucher(v)}</span>
                        {tot && !daApDung && <span style={{ fontSize: 11, padding: "2px 7px", borderRadius: 4, background: "#e65336", color: "#fff", fontWeight: 700 }}>🔥 Tốt nhất cho đơn này</span>}
                    </div>
                    <div style={{ color: "#555", fontSize: 12, marginTop: 4 }}>{v.tenVoucher || "Ưu đãi dành cho đơn hàng"}</div>
                    {!khongDung && giam > 0 && (
                        <div style={{ color: "#287b38", fontSize: 12, fontWeight: 700, marginTop: 3 }}>
                            {free ? `Tiết kiệm phí ship ${formatGia(giam)}` : `Tiết kiệm ${formatGia(giam)}`}
                        </div>
                    )}
                    {Number(v.donToiThieu || 0) > 0 && <div style={{ color: "#777", fontSize: 11, marginTop: 3 }}>Đơn tối thiểu {formatGia(v.donToiThieu)}</div>}
                    {v.ngayKetThuc && <div style={{ color: "#888", fontSize: 11, marginTop: 2 }}>Hạn dùng: {new Date(v.ngayKetThuc).toLocaleString("vi-VN")}</div>}
                    {khongDung && <div style={{ color: "#e53935", fontSize: 12, fontWeight: 600, marginTop: 4 }}>{ly}</div>}
                </div>
                <button type="button" onClick={() => chonVoucherCoSan(v)} disabled={khoaNut}
                        style={{ flexShrink: 0, border: "1px solid #e65336", borderRadius: 6, padding: "7px 10px", background: daApDung ? "#f1faf2" : "#fff", color: daApDung ? "#287b38" : "#e65336", fontWeight: 700, fontSize: 12, cursor: khoaNut ? "not-allowed" : "pointer", opacity: khoaNut && !daApDung ? .55 : 1 }}>
                    {daApDung ? "Đã chọn" : khongDung ? "Chưa đủ" : "Chọn mã"}
                </button>
            </div>
        );
    };

    const chonVoucherCoSan = async (voucher) => {
        if (!voucher?.maVoucher) {
            setVoucherError("Voucher không hợp lệ.");
            return;
        }
        if (vouchers.length >= MAX_VOUCHER) {
            setVoucherError(`Chỉ được áp dụng ${MAX_VOUCHER} mã.`);
            return;
        }

        const code = String(voucher.maVoucher).trim().toUpperCase();
        if (vouchers.some((item) => String(item.maVoucher || "").toUpperCase() === code)) {
            setVoucherError("Mã voucher này đã được áp dụng.");
            return;
        }

        setCheckingVoucher(true);
        setVoucherError("");
        try {
            const account = JSON.parse(localStorage.getItem("taiKhoan") || "null");
            const customerId = account?.khachHangId ?? null;
            const response = await fetch(`${API}/ma-giam-gia/kiem-tra`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    ma: code,
                    maVoucher: code,
                    tongTien: Number(tongTienSale) || 0,
                    tongTienHang: Number(tongTienSale) || 0,
                    khachHangId: customerId,
                }),
            });
            const result = await response.json();
            if (!response.ok) {
                throw new Error(result?.message || result?.error || "Voucher không hợp lệ hoặc không đủ điều kiện.");
            }

            setVouchers([{
                ...result,
                id: result.id ?? result.voucherId ?? voucher.id,
                maVoucher: result.maVoucher || code,
                tenVoucher: result.tenVoucher || voucher.tenVoucher || code,
                loaiGiam: voucher.loaiGiam || result.loaiGiam,
                giaTriGiam: result.giaTriGiam ?? voucher.giaTriGiam,
            }]);
            setShowVoucherList(false);
        } catch (error) {
            setVoucherError(error.message || "Không thể áp dụng voucher.");
        } finally {
            setCheckingVoucher(false);
        }
    };

    const xoaVoucher = (idx) => { setVouchers((p) => p.filter((_, i) => i !== idx)); setVoucherError(""); };

    const hienThiPT = (pt) => pt === "CHUYEN_KHOAN" ? "Chuyển khoản qua SePay" : "Tiền mặt khi nhận hàng";

    const datHang = async () => {
        if (!gioHang || gioHang.length === 0) { alert("Chưa có sản phẩm nào"); setPage("cart"); return; }
        // ⭐ KIỂM TRA LẦN CUỐI TRƯỚC KHI ĐẶT HÀNG XEM CÓ SP NÀO NGỪNG BÁN KHÔNG
        const coSanPhamNgung = gioHang.some(i => !isHoatDong(i.sanPham?.trangThai));
        if (coSanPhamNgung) {
            alert("Có sản phẩm trong đơn hàng đã ngừng kinh doanh. Không thể đặt hàng. Vui lòng quay lại giỏ hàng.");
            setPage("cart");
            return;
        }
        if (!hoTen.trim()) { alert("Nhập họ tên"); return; }
        if (!soDienThoai.trim()) { alert("Nhập SĐT"); return; }
        if (!/^0\d{9}$/.test(soDienThoai.trim())) { alert("SĐT phải 10 số và bắt đầu bằng 0"); return; }
        if (!diaChi.trim()) { alert("Nhập địa chỉ"); return; }
        if (!gioHangId) { alert("Không xác định giỏ hàng"); return; }
        if (dangDatHang) return;

        // ⭐ Kiểm tra lần cuối: voucher đã ngưng / hết hạn / hết lượt thì KHÔNG cho đặt, khách phải bỏ mã
        if (vouchers.length > 0) {
            let loiMoiNhat = voucherLoi;
            try {
                const r = await fetch(`${API}/ma-giam-gia`, { cache: "no-store" });
                if (r.ok) {
                    const ds = await r.json();
                    const map = new Map((Array.isArray(ds) ? ds : []).map((x) => [String(x.id), x]));
                    loiMoiNhat = {};
                    vouchers.forEach((v) => {
                        const ly = lyDoVoucherKhongDung(map.get(String(v.id)));
                        if (ly) loiMoiNhat[v.id] = ly;
                    });
                    setVoucherLoi(loiMoiNhat);
                }
            } catch { /* để backend kiểm tra */ }
            const vLoi = vouchers.find((v) => loiMoiNhat[v.id]);
            if (vLoi) {
                alert(`Mã ${vLoi.maVoucher}: ${loiMoiNhat[vLoi.id]}\nVui lòng bỏ mã này để tiếp tục đặt hàng.`);
                return;
            }
        }

        // Xác nhận trước khi tạo đơn hàng và chuyển sang thanh toán.
        const dongY = window.confirm(
            "Bạn có chắc chắn muốn xác nhận đặt hàng không?"
        );
        if (!dongY) return;

        const itemsForBill = gioHang.map((it) => {
            const { gia, km } = tinhGiaItem(it, khuyenMaiActive);
            return {
                ...it,
                sanPham: { ...it.sanPham },
                chiTiet: it.chiTiet ? { ...it.chiTiet } : null,
                giaSale: gia,
                khuyenMai: km ? { id: km.id, giaTri: km.giaTriGiam, loaiGiam: km.loaiGiam } : null,
            };
        });
        const variantIdsDat = itemsForBill.map((it) => it.variantId).filter(Boolean);

        try {
            setDangDatHang(true);
            // Đồng bộ các dòng được chọn mà không xóa rồi tạo lại từng dòng.
            // Cách cũ gọi DELETE/POST tuần tự cho từng sản phẩm, làm tăng nhiều
            // vòng gọi API trước khi tạo hóa đơn. Nay giữ ID dòng giỏ hàng,
            // chỉ PUT khi số lượng thay đổi và POST song song nếu thiếu dòng.
            const cdR = await fetch(`${API}/gio-hang/${gioHangId}/chi-tiet`);
            if (!cdR.ok) { const t = await cdR.text(); throw new Error(t || "Lỗi giỏ"); }
            const cartDetails = await cdR.json();
            const cartRows = Array.isArray(cartDetails) ? cartDetails : [];

            const dongBoPromises = itemsForBill.map(async (it) => {
                if (!it.chiTiet?.id) {
                    throw new Error(`SP "${it.sanPham?.tenSanPham || "?"}" chưa có biến thể`);
                }

                const variantId = Number(it.chiTiet.id);
                const existing = cartRows.find(
                    (row) => Number(row?.sanPhamChiTiet?.id) === variantId
                );

                let savedRow;
                if (existing?.id) {
                    if (Number(existing.soLuong) !== Number(it.soLuong)) {
                        const updateRes = await fetch(`${API}/gio-hang/chi-tiet/${existing.id}`, {
                            method: "PUT",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                                gioHang: { id: gioHangId },
                                sanPhamChiTiet: { id: variantId },
                                soLuong: Number(it.soLuong),
                            }),
                        });
                        const updateText = await updateRes.text();
                        let updateData = null;
                        try { updateData = updateText ? JSON.parse(updateText) : null; } catch { /* bỏ qua */ }
                        if (!updateRes.ok) {
                            throw new Error(updateData?.message || updateData?.error || updateText || "Không cập nhật được số lượng giỏ hàng");
                        }
                        savedRow = updateData || existing;
                    } else {
                        savedRow = existing;
                    }
                } else {
                    const createRes = await fetch(`${API}/gio-hang/chi-tiet`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({
                            gioHang: { id: gioHangId },
                            sanPhamChiTiet: { id: variantId },
                            soLuong: Number(it.soLuong),
                        }),
                    });
                    const createText = await createRes.text();
                    let createData = null;
                    try { createData = createText ? JSON.parse(createText) : null; } catch { /* bỏ qua */ }
                    if (!createRes.ok) {
                        throw new Error(createData?.message || createData?.error || createText || "Không thêm được sản phẩm vào giỏ hàng");
                    }
                    savedRow = createData;
                }

                const rowId = Number(savedRow?.id ?? savedRow?.chiTietGioHangId ?? savedRow?.chiTietGioHang?.id);
                if (!Number.isFinite(rowId) || rowId <= 0) {
                    throw new Error("Không lấy được ID chi tiết giỏ hàng để tạo hóa đơn.");
                }
                return rowId;
            });

            const chiTietGioHangIdsDat = await Promise.all(dongBoPromises);
            if (chiTietGioHangIdsDat.length === 0) {
                throw new Error("Không tìm thấy sản phẩm được chọn để tạo hóa đơn.");
            }

            if (saveAddress) {
                const tk = JSON.parse(localStorage.getItem("taiKhoan") || "null");
                let khId = Number(tk?.khachHangId || 0);
                if (!khId && tk?.id) {
                    const idRes = await fetch(`${API}/khach-hang/tai-khoan/${tk.id}/id`);
                    if (idRes.ok) khId = Number(await idRes.json()) || 0;
                }
                if (khId) {
                    const addressRes = await fetch(`${API}/dia-chi`, {
                        method: "POST", headers: { "Content-Type": "application/json" },
                        body: JSON.stringify({ khachHang: { id: khId }, tenNguoiNhan: hoTen.trim(), soDienThoai: soDienThoai.trim(), diaChi: diaChi.trim(), macDinh: setAsDefault, phiShip: Number(phiShipMoi) || PHI_SHIP_MAC_DINH }),
                    });
                    if (!addressRes.ok) throw new Error("Không lưu được địa chỉ nhận hàng");
                }
            }

            const res = await fetch(`${API}/hoa-don/dat-hang/${gioHangId}`, {
                method: "POST", headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    hoTen: hoTen.trim(), soDienThoai: soDienThoai.trim(), diaChi: diaChi.trim(),
                    ghiChu: ghiChu.trim(), phuongThuc,
                    voucherId: vouchers.find((v) => !laVoucherFreeshipThat(v))?.id || null,
                    maVoucher: vouchers.map((v) => v.maVoucher).filter(Boolean).join("+") || null,
                    tienGiam,
                    danhSachVoucherId: vouchers.map((v) => v.id).filter((x) => x != null),
                    tongTienHang: tongTienSale,
                    chiTietGioHangIds: chiTietGioHangIdsDat,
                    phiVanChuyen: Number(phiShipMoi) || PHI_SHIP_MAC_DINH,
                    voucherFreeshipId: vouchers.find(laVoucherFreeshipThat)?.id || null,
                }),
            });
            const rt = await res.text();
            let data = null;
            try { data = rt ? JSON.parse(rt) : null; } catch { data = null; }
            if (!res.ok) throw new Error(data?.message || data?.error || rt || "Không đặt được hàng");

            // API đặt hàng có thể trả về hóa đơn trực tiếp hoặc bọc trong thuộc tính hoaDon.
            const hoaDon = data?.hoaDon || data;
            const hoaDonId = Number(hoaDon?.id ?? data?.hoaDonId);
            const maHoaDon = hoaDon?.maHoaDon || data?.maHoaDon || (Number.isFinite(hoaDonId) ? `HD-${hoaDonId}` : null);

            if (!Number.isFinite(hoaDonId) || hoaDonId <= 0) {
                throw new Error(
                    `Đơn hàng đã được tạo${maHoaDon ? ` (${maHoaDon})` : ""}, nhưng API không trả về ID hóa đơn để tạo thanh toán. Không bấm đặt hàng lại; hãy kiểm tra hóa đơn trong quản trị.`
                );
            }

            // Chế độ demo: không chuyển sang cổng SePay thật, hiển thị QR minh họa.
            if (phuongThuc === "CHUYEN_KHOAN") {
                setGioHang((o) => o.filter((i) => !variantIdsDat.includes(i.variantId)));
                if (setSelectedVariantIds) {
                    setSelectedVariantIds((p) => p.filter((id) => !variantIdsDat.includes(id)));
                }
                // Lưu hạn thanh toán ngay khi API tạo đơn thành công.
                // Không dùng ngayLap từ API để khởi tạo đồng hồ ở component vì state
                // ban đầu có thể bằng 0 và effect tự hủy chạy trước khi đồng hồ cập nhật.
                const khoaHanThanhToan = `fshop_sepay_deadline_${hoaDonId}`;
                const hanThanhToan = Date.now() + 5 * 60 * 1000;
                try { localStorage.setItem(khoaHanThanhToan, String(hanThanhToan)); } catch { /* bỏ qua nếu trình duyệt chặn storage */ }
                setDemoPayment({
                    hoaDonId,
                    maHoaDon,
                    soTien: Number(hoaDon?.tongThanhToan ?? tongThanhToan),
                    hanThanhToan,
                });
                return;
            }

            // Tiền mặt khi nhận hàng: giữ nguyên màn hình hóa đơn hiện tại.
            setBill({
                maHoaDon, ngayDat: new Date().toLocaleString("vi-VN"),
                hoTen: hoTen.trim(), soDienThoai: soDienThoai.trim(),
                diaChi: diaChi.trim(), ghiChu: ghiChu.trim(), phuongThuc,
                items: itemsForBill,
                tamTinh: Number(tongTienSale),
                phiVanChuyen: hoaDon?.phiVanChuyen != null ? Number(hoaDon.phiVanChuyen) : phiVanChuyen,
                tienGiam: hoaDon?.tienGiam != null ? Number(hoaDon.tienGiam) : tienGiam,
                maVoucher: vouchers.map((v) => v.maVoucher).filter(Boolean).join(" + ") || null,
                tongThanhToan: hoaDon?.tongThanhToan != null ? Number(hoaDon.tongThanhToan) : tongThanhToan,
            });
            setGioHang((o) => o.filter((i) => !variantIdsDat.includes(i.variantId)));
            if (setSelectedVariantIds) setSelectedVariantIds((p) => p.filter((id) => !variantIdsDat.includes(id)));
        } catch (e) { console.error(e); alert(e.message || "Lỗi đặt hàng"); }
        finally { setDangDatHang(false); }
    };

    const handlePrintCustomerInvoice = () => {
        const invoice = document.getElementById("invoice-print-area");
        if (!invoice) {
            alert("Không tìm thấy nội dung hóa đơn để in. Vui lòng tải lại trang.");
            return;
        }

        const printFrame = document.createElement("iframe");
        printFrame.setAttribute("title", "Bản in hóa đơn khách hàng FShop");
        printFrame.style.position = "fixed";
        printFrame.style.right = "0";
        printFrame.style.bottom = "0";
        printFrame.style.width = "0";
        printFrame.style.height = "0";
        printFrame.style.border = "0";
        printFrame.style.visibility = "hidden";
        document.body.appendChild(printFrame);

        const printDocument = printFrame.contentDocument;
        const frameWindow = printFrame.contentWindow;
        if (!printDocument || !frameWindow) {
            printFrame.remove();
            alert("Trình duyệt không thể tạo bản in hóa đơn.");
            return;
        }

        const invoiceHtml = invoice.cloneNode(true);
        invoiceHtml.removeAttribute("id");
        const actionButtons = invoiceHtml.querySelector(".bill-actions");
        if (actionButtons) actionButtons.remove();

        printDocument.open();
        printDocument.write(`<!doctype html>
<html lang="vi">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>Hóa đơn FShop - Khổ giấy 80mm</title>
<style>
    @page {
    size: 80mm;
    margin: 3mm;
}

    * {
        box-sizing: border-box !important;
        -webkit-print-color-adjust: exact !important;
        print-color-adjust: exact !important;
    }

    html, body {
        display: block !important;
        width: 74mm !important;
        min-width: 74mm !important;
        max-width: 74mm !important;
        height: auto !important;
        min-height: 0 !important;
        margin: 0 !important;
        padding: 0 !important;
        overflow: visible !important;
        background: #fff !important;
        color: #111 !important;
        font-family: Arial, Helvetica, sans-serif !important;
        font-size: 10px !important;
        line-height: 1.4 !important;
    }

    .bill-card,
    #invoice-print-area {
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

    /* Header receipt giống hóa đơn bán hàng tại quầy */
    .bill-card > div:first-child {
        display: block !important;
        margin: 0 !important;
        padding: 0 0 3mm !important;
        border-bottom: 1px dashed #aab0b8 !important;
        text-align: center !important;
    }

    .bill-card > div:first-child > div:first-child {
        width: 10mm !important;
        height: 10mm !important;
        margin: 0 auto 2mm !important;
        border-radius: 50% !important;
        font-size: 19px !important;
    }

    .bill-card .section-label {
        display: block !important;
        margin: 0 0 1mm !important;
        color: #111 !important;
        font-size: 9px !important;
        font-weight: 800 !important;
        letter-spacing: 1.5px !important;
    }

    .bill-card h1 {
        margin: 1mm 0 !important;
        color: #111 !important;
        font-size: 16px !important;
        line-height: 1.25 !important;
    }

    .bill-card > div:first-child p {
        margin: 1mm 0 0 !important;
        color: #555 !important;
        font-size: 9px !important;
    }

    /* Mã hóa đơn / ngày đặt / phương thức */
    .bill-card .bill-meta {
        display: block !important;
        padding: 3mm 0 !important;
        margin: 0 !important;
        border-bottom: 1px solid #ddd !important;
        border-radius: 0 !important;
        background: #fff !important;
        font-size: 9px !important;
    }

    .bill-card .bill-meta > div {
        display: flex !important;
        justify-content: space-between !important;
        align-items: baseline !important;
        gap: 2mm !important;
        margin: 1mm 0 !important;
    }

    .bill-card .bill-meta span {
        display: inline !important;
        margin: 0 !important;
        color: #666 !important;
        font-size: 9px !important;
    }

    .bill-card .bill-meta strong {
        display: inline !important;
        text-align: right !important;
        font-size: 9px !important;
        overflow-wrap: anywhere !important;
    }

    .bill-card .bill-payment-note {
        margin: 2mm 0 !important;
        padding: 2mm !important;
        border: 1px solid #ddd !important;
        border-radius: 2mm !important;
        background: #fff !important;
        font-size: 9px !important;
    }

    .bill-card .bill-payment-note p {
        margin: 1mm 0 0 !important;
        font-size: 8px !important;
    }

    /* Người nhận */
    .bill-card .bill-section-title {
        margin: 3mm 0 1.5mm !important;
        padding: 0 0 1mm !important;
        border-bottom: 1px dashed #c7c7c7 !important;
        color: #111 !important;
        font-size: 11px !important;
        line-height: 1.3 !important;
        break-after: avoid !important;
        page-break-after: avoid !important;
    }

    .bill-card .bill-recipient {
        margin: 0 0 2mm !important;
        font-size: 9px !important;
        line-height: 1.55 !important;
        break-inside: avoid !important;
        page-break-inside: avoid !important;
    }

    .bill-card .bill-recipient > div {
        margin: .5mm 0 !important;
        overflow-wrap: anywhere !important;
    }

    /* Bảng hàng hóa dạng receipt 80mm */
    .bill-card .bill-table-wrap {
        width: 100% !important;
        margin: 0 !important;
        overflow: visible !important;
    }

    .bill-card table {
        width: 100% !important;
        table-layout: fixed !important;
        border-collapse: collapse !important;
        font-size: 8px !important;
    }

    .bill-card th,
    .bill-card td {
        min-width: 0 !important;
        padding: 1.7mm 1mm !important;
        border-bottom: 1px solid #ddd !important;
        color: #111 !important;
        vertical-align: top !important;
        white-space: normal !important;
        overflow-wrap: anywhere !important;
        word-break: normal !important;
        font-size: 8px !important;
    }

    .bill-card th {
        background: #f4f4f4 !important;
        font-weight: 800 !important;
        font-size: 7.5px !important;
    }

    .bill-card th:nth-child(1),
    .bill-card td:nth-child(1) { width: 42% !important; text-align: left !important; }

    .bill-card th:nth-child(2),
    .bill-card td:nth-child(2) { width: 20% !important; text-align: right !important; }

    .bill-card th:nth-child(3),
    .bill-card td:nth-child(3) { width: 8% !important; text-align: center !important; }

    .bill-card th:nth-child(4),
    .bill-card td:nth-child(4) { width: 30% !important; text-align: right !important; }

    .bill-card td strong {
        font-size: 8px !important;
    }

    .bill-card td div {
        margin-top: .5mm !important;
        color: #555 !important;
        font-size: 7px !important;
        line-height: 1.3 !important;
    }

    /* Tổng tiền căn phải, cùng nhịp với hóa đơn tại quầy */
    .bill-card .bill-summary {
        display: block !important;
        width: 100% !important;
        max-width: none !important;
        margin: 3mm 0 0 !important;
        padding: 2mm 0 0 !important;
        border-top: 1px dashed #999 !important;
        font-size: 9px !important;
    }

    .summary-line {
        display: flex !important;
        justify-content: space-between !important;
        gap: 2mm !important;
        padding: 1mm 0 !important;
        font-size: 9px !important;
    }

    .summary-line > span {
        color: #555 !important;
    }

    .summary-line > strong {
        text-align: right !important;
        color: #111 !important;
        white-space: nowrap !important;
    }

    .summary-total {
        display: flex !important;
        justify-content: space-between !important;
        gap: 2mm !important;
        margin-top: 1mm !important;
        padding: 2mm 0 0 !important;
        border-top: 1px solid #111 !important;
        font-size: 11px !important;
        font-weight: 800 !important;
    }

    .summary-total strong {
        color: #111 !important;
        font-size: 12px !important;
        white-space: nowrap !important;
    }

    .summary-divider {
        margin: 1mm 0 !important;
        border: 0 !important;
        border-top: 1px dashed #bbb !important;
    }

    .discount-line,
    .discount-line strong {
        color: #b42318 !important;
    }

    .ship-fee-tag {
        display: inline-block !important;
        margin-left: 1mm !important;
        font-size: 7px !important;
        font-weight: 800 !important;
    }

    .bill-actions,
    button {
        display: none !important;
    }

    tr {
        break-inside: avoid !important;
        page-break-inside: avoid !important;
    }

    @media print {
        html, body {
            width: 74mm !important;
            height: auto !important;
        }

        .bill-card {
            break-inside: auto !important;
        }
    }
</style>
</head>
<body>
${invoiceHtml.outerHTML}
</body>
</html>`);
        printDocument.close();

        let cleaned = false;
        const cleanup = () => {
            if (cleaned) return;
            cleaned = true;
            if (printFrame.parentNode) printFrame.parentNode.removeChild(printFrame);
        };
        frameWindow.onafterprint = () => window.setTimeout(cleanup, 500);

        // Chờ trình duyệt dựng nội dung iframe rồi mới mở hộp thoại in.
        window.setTimeout(() => {
            if (!printFrame.isConnected) return;
            try {
                frameWindow.focus();
                frameWindow.print();
            } catch (error) {
                console.error("Lỗi in hóa đơn:", error);
                cleanup();
                alert("Không thể in hóa đơn. Vui lòng thử lại.");
            }
        }, 500);
    };

    // QR demo phải được ưu tiên hiển thị trước hóa đơn và kiểm tra giỏ hàng rỗng.
    // Khi đặt hàng chuyển khoản, giỏ hàng đã được xóa sau khi backend tạo hóa đơn,
    // vì vậy nếu kiểm tra gioHang trước thì màn hình sẽ báo giỏ hàng trống thay vì hiện QR.
    if (demoPayment) {
        return (
            <SePayDemoPayment
                hoaDonId={demoPayment.hoaDonId}
                maHoaDon={demoPayment.maHoaDon}
                soTien={demoPayment.soTien}
                hanThanhToan={demoPayment.hanThanhToan}
                onHome={() => setPage("home")}
            />
        );
    }

    if (bill) {
        return (
            <main className="cart-page">
                <div className="container">
                    <div id="invoice-print-area" className="bill-card" style={{ maxWidth: "900px", margin: "20px auto", padding: "35px", background: "#fff", border: "1px solid #e5e5e5", borderRadius: "10px", boxShadow: "0 10px 35px rgba(0,0,0,.06)" }}>
                        <div style={{ textAlign: "center", marginBottom: "28px" }}>
                            <div style={{ width: "58px", height: "58px", margin: "0 auto 14px", borderRadius: "50%", background: "#eaf7ed", color: "#24833b", display: "flex", alignItems: "center", justifyContent: "center", fontSize: "30px", fontWeight: 700 }}>✓</div>
                            <span className="section-label">FSHOP</span>
                            <h1 style={{ margin: "8px 0", fontSize: "30px" }}>Đặt hàng thành công!</h1>
                            <p style={{ color: "#777", margin: 0 }}>Cảm ơn bạn đã mua hàng.</p>
                        </div>
                        <div className="bill-meta" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: "14px", padding: "18px", background: "#fafafa", borderRadius: "6px", marginBottom: "25px", fontSize: "13px" }}>
                            <div><span style={{ color: "#888", display: "block", marginBottom: "5px" }}>Mã hóa đơn</span><strong>{bill.maHoaDon}</strong></div>
                            <div><span style={{ color: "#888", display: "block", marginBottom: "5px" }}>Ngày đặt</span><strong>{bill.ngayDat}</strong></div>
                            <div><span style={{ color: "#888", display: "block", marginBottom: "5px" }}>Phương thức</span><strong>{hienThiPT(bill.phuongThuc)}</strong></div>
                        </div>
                        {bill.phuongThuc === "CHUYEN_KHOAN" && (
                            <div className="bill-payment-note" style={{ marginBottom: "28px", padding: "18px", border: "1px solid #e0e0e0", borderRadius: "12px", background: "#fffaf5" }}>
                                <strong>Thanh toán qua SePay</strong>
                                <p style={{ margin: "8px 0 0", color: "#666", fontSize: "13px" }}>
                                    Đơn hàng đang chờ xác nhận thanh toán. Trạng thái thanh toán sẽ được cập nhật khi hệ thống nhận được IPN hợp lệ từ SePay.
                                </p>
                            </div>
                        )}
                        <h2 className="bill-section-title">Thông tin nhận hàng</h2>
                        <div className="bill-recipient" style={{ lineHeight: 1.8, fontSize: "13px", marginBottom: "25px" }}>
                            <div><strong>Người nhận: </strong>{bill.hoTen}</div>
                            <div><strong>SĐT: </strong>{bill.soDienThoai}</div>
                            <div><strong>Địa chỉ: </strong>{bill.diaChi}</div>
                            {bill.ghiChu && <div><strong>Ghi chú: </strong>{bill.ghiChu}</div>}
                        </div>
                        <h2 className="bill-section-title">Chi tiết hóa đơn</h2>
                        <div className="bill-table-wrap" style={{ overflowX: "auto" }}>
                            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "13px" }}>
                                <thead>
                                <tr style={{ background: "#f7f7f7", textAlign: "left" }}>
                                    <th style={{ padding: "13px 10px" }}>Sản phẩm</th>
                                    <th style={{ padding: "13px 10px" }}>Đơn giá</th>
                                    <th style={{ padding: "13px 10px", textAlign: "center" }}>SL</th>
                                    <th style={{ padding: "13px 10px", textAlign: "right" }}>Thành tiền</th>
                                </tr>
                                </thead>
                                <tbody>
                                {bill.items.map((it, i) => {
                                    const dg = Number(it.giaSale ?? it.chiTiet?.giaBan ?? it.sanPham?.giaBan ?? 0);
                                    const tt = dg * Number(it.soLuong || 0);
                                    return (
                                        <tr key={`${it.variantId}-${i}`}>
                                            <td style={{ padding: "14px 10px", borderBottom: "1px solid #eee" }}>
                                                <strong>{it.sanPham?.tenSanPham || "SP"}</strong>
                                                <div style={{ color: "#888", fontSize: "11px", marginTop: "5px" }}>
                                                    {it.chiTiet?.kichCo?.tenKichCo ? `Size: ${it.chiTiet.kichCo.tenKichCo}` : ""}
                                                    {it.chiTiet?.mauSac?.tenMau ? ` · Màu: ${it.chiTiet.mauSac.tenMau}` : ""}
                                                </div>
                                            </td>
                                            <td style={{ padding: "14px 10px", borderBottom: "1px solid #eee", whiteSpace: "nowrap" }}>{formatGia(dg)}</td>
                                            <td style={{ padding: "14px 10px", borderBottom: "1px solid #eee", textAlign: "center" }}>{it.soLuong}</td>
                                            <td style={{ padding: "14px 10px", borderBottom: "1px solid #eee", textAlign: "right", color: "#e53935", fontWeight: 700 }}>{formatGia(tt)}</td>
                                        </tr>
                                    );
                                })}
                                </tbody>
                            </table>
                        </div>
                        <div className="bill-summary" style={{ maxWidth: "360px", margin: "22px 0 0 auto" }}>
                            <div className="summary-line"><span>Tạm tính</span><strong>{formatGia(bill.tamTinh)}</strong></div>
                            <div className="summary-line">
                                <span>Phí vận chuyển</span>
                                <strong className={`ship-fee ${bill.phiVanChuyen === 0 ? "free" : ""}`}>
                                    {bill.phiVanChuyen === 0 ? "Miễn phí" : formatGia(bill.phiVanChuyen)}
                                    {bill.phiVanChuyen === 0 && <span className="ship-fee-tag">FREE SHIP</span>}
                                </strong>
                            </div>
                            {bill.tienGiam > 0 && (
                                <div className="summary-line discount-line">
                                    <span>Giảm giá ({bill.maVoucher})</span>
                                    <strong>-{formatGia(bill.tienGiam)}</strong>
                                </div>
                            )}
                            <div className="summary-divider" />
                            <div className="summary-total"><span>Tổng thanh toán</span><strong>{formatGia(bill.tongThanhToan)}</strong></div>
                        </div>
                        <div className="bill-actions" style={{ display: "flex", gap: "12px", justifyContent: "center", flexWrap: "wrap", marginTop: "30px" }}>
                            <button className="checkout-button" style={{ width: "auto", minWidth: "180px", padding: "0 22px" }} onClick={handlePrintCustomerInvoice}>🖨 In hóa đơn / Lưu PDF</button>
                            <button className="continue-shopping" style={{ marginTop: 0, border: "1px solid #ddd", borderRadius: "4px", padding: "0 22px", minHeight: "48px" }} onClick={() => setPage("home")}>Tiếp tục mua hàng</button>
                        </div>
                    </div>
                </div>
            </main>
        );
    }

    if (!gioHang || gioHang.length === 0) {
        return (
            <main className="cart-page">
                <div className="container">
                    <div className="empty-cart">
                        <div className="empty-cart-icon">🛒</div>
                        <h2>Chưa chọn sản phẩm nào</h2>
                        <p>Hãy chọn ít nhất 1 sản phẩm trong giỏ hàng trước khi đặt hàng.</p>
                        <button onClick={() => setPage("cart")}>Quay lại giỏ hàng →</button>
                    </div>
                </div>
            </main>
        );
    }

    return (
        <main className="cart-page">
            <div className="container">
                <div className="breadcrumb">Trang chủ / Giỏ hàng / Đặt hàng</div>
                <div className="cart-title">
                    <span className="section-label">FSHOP</span>
                    <h1>Đặt hàng</h1>
                    <p>Nhập thông tin nhận hàng để hoàn tất đơn.</p>
                </div>
                <div className="cart-layout">
                    <div className="cart-items">
                        <h2 style={{ marginTop: 0 }}>Thông tin nhận hàng</h2>
                        <div style={{ display: "grid", gap: "16px", marginTop: "25px" }}>
                            <div>
                                <label style={{ display: "block", fontSize: "12px", fontWeight: 700, marginBottom: "8px" }}>
                                    Họ và tên <span style={{ color: "#e53935" }}>*</span>
                                </label>
                                <input className="price-input" type="text" value={hoTen} onChange={(e) => setHoTen(e.target.value)} placeholder="Nhập họ và tên" />
                            </div>
                            <div>
                                <label style={{ display: "block", fontSize: "12px", fontWeight: 700, marginBottom: "8px" }}>
                                    Số điện thoại <span style={{ color: "#e53935" }}>*</span>
                                </label>
                                <input className="price-input" type="tel" value={soDienThoai} onChange={(e) => setSoDienThoai(e.target.value)} placeholder="Nhập số điện thoại" />
                            </div>
                            <div>

                                <div style={{ marginTop: 14 }}>
                                    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 9 }}>
                                        <strong style={{ fontSize: 13 }}>Voucher</strong>
                                        {voucherDuDieuKien.length > 0 && <span style={{ fontSize: 11, color: "#777" }}>Gợi ý giảm nhiều nhất cho đơn này</span>}
                                    </div>
                                    {dangTaiVoucher ? (
                                        <p style={{ margin: 0, color: "#777", fontSize: 12 }}>Đang tải voucher...</p>
                                    ) : (danhSachVoucherActive.length === 0 && vouchers.length === 0) ? (
                                        <p style={{ margin: 0, color: "#777", fontSize: 12 }}>{loiTaiVoucher || "Hiện chưa có voucher khả dụng."}</p>
                                    ) : !daDanhGiaXong ? (
                                        <p style={{ margin: 0, color: "#777", fontSize: 12 }}>Đang tìm voucher phù hợp với đơn hàng...</p>
                                    ) : (
                                        <div style={{ display: "grid", gap: 8 }}>
                                            {voucherDuDieuKien.length === 0 && (
                                                <p style={{ margin: 0, color: "#777", fontSize: 12 }}>Hiện chưa có voucher nào đủ điều kiện cho đơn hàng này.</p>
                                            )}
                                            {voucherGoiY.map(({ v, giam }, idx) => renderVoucherCard(v, { giam, tot: idx === 0 }))}
                                        </div>
                                    )}
                                </div>

                                {tongVoucherCuaToi > 0 && (
                                    <>
                                        <button
                                            type="button"
                                            onClick={() => setShowVoucherList((x) => !x)}
                                            style={{
                                                marginTop: 10, width: "100%", padding: "10px 14px",
                                                border: "1px dashed #e65336", borderRadius: 8, background: "#fffaf8",
                                                color: "#e65336", fontWeight: 700, fontSize: 13, cursor: "pointer",
                                                display: "flex", alignItems: "center", justifyContent: "space-between",
                                            }}
                                        >
                                            <span>🎟️ Voucher của tôi ({tongVoucherCuaToi})</span>
                                            <span>{showVoucherList ? "▲" : "▼"}</span>
                                        </button>
                                        {showVoucherList && (
                                            <div style={{ marginTop: 10, padding: 10, border: "1px solid #eee", borderRadius: 8, background: "#fff", maxHeight: 460, overflowY: "auto", display: "grid", gap: 14 }}>
                                                <div>
                                                    <div style={{ fontSize: 13, fontWeight: 700, color: "#287b38", marginBottom: 8 }}>
                                                        ✅ Voucher dùng được ({voucherDungDuocConLai.length})
                                                    </div>
                                                    <div style={{ display: "grid", gap: 8 }}>
                                                        {voucherDungDuocConLai.length === 0
                                                            ? <p style={{ margin: 0, color: "#888", fontSize: 12 }}>Không còn voucher dùng được nào khác.</p>
                                                            : voucherDungDuocConLai.map(({ v, giam }) => renderVoucherCard(v, { giam }))}
                                                    </div>
                                                </div>
                                                <div>
                                                    <div style={{ fontSize: 13, fontWeight: 700, color: "#666", marginBottom: 8 }}>
                                                        🔒 Voucher chưa đủ điều kiện ({voucherChuaDu.length})
                                                    </div>
                                                    <div style={{ display: "grid", gap: 8 }}>
                                                        {voucherChuaDu.length === 0
                                                            ? <p style={{ margin: 0, color: "#888", fontSize: 12 }}>Không có voucher nào.</p>
                                                            : voucherChuaDu.map((v) => renderVoucherCard(v, { ly: danhGiaVoucher[v.id]?.ly || "Chưa đủ điều kiện" }))}
                                                    </div>
                                                </div>
                                            </div>
                                        )}
                                    </>
                                )}

                                {voucherError && <span style={{ color: "#e53935", fontSize: 12, marginTop: 6, display: "block" }}>{voucherError}</span>}
                                {vouchers.length > 0 && (
                                    <div className="voucher-list">
                                        {vouchers.map((v, i) => {
                                            const isFree = isVoucherFreeship(v);
                                            return (
                                                <div key={`${v.id || v.maVoucher}-${i}`} className={`voucher-item ${isFree ? "is-freeship" : ""}`}>
    <span style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: "4px" }}>
        {voucherLoi[v.id] ? (
            <>
                <span style={{ color: "#cf1322", fontWeight: "bold" }}>⚠</span>
                <strong style={{ textDecoration: "line-through" }}>{v.maVoucher}</strong>
                <> — <span style={{ color: "#cf1322" }}>{voucherLoi[v.id]} Bấm Xóa để bỏ mã rồi tiếp tục đặt hàng.</span></>
            </>
        ) : (
            <>
                <span style={{ color: "#24833b", fontWeight: "bold" }}>✓</span>
                <strong>{v.maVoucher}</strong>
                {isFree ? (
                    <> — <strong>Miễn phí vận chuyển</strong>{tienGiam > 0 && <> (trừ {formatGia(tienGiam)} vào phí ship)</>}</>
                ) : (
                    <> — giảm <strong>{formatGia(v.tienGiam)}</strong></>
                )}
            </>
        )}
    </span>
                                                    <button
                                                        type="button"
                                                        className="voucher-remove-btn"
                                                        onClick={() => xoaVoucher(i)}
                                                        style={{
                                                            display: "inline-flex",
                                                            alignItems: "center",
                                                            gap: "4px",
                                                            padding: "4px 10px",
                                                            backgroundColor: "#fff1f0", // Nền đỏ rất nhạt
                                                            color: "#cf1322",           // Chữ đỏ đô
                                                            border: "1px solid #ffa39e",// Viền đỏ nhạt
                                                            borderRadius: "16px",       // Bo tròn dạng viên thuốc (pill)
                                                            fontSize: "12px",
                                                            fontWeight: "600",
                                                            cursor: "pointer",
                                                            transition: "all 0.2s ease",
                                                            lineHeight: "1",
                                                            marginLeft: "10px"
                                                        }}
                                                        onMouseEnter={(e) => {
                                                            e.currentTarget.style.backgroundColor = "#ffccc7";
                                                            e.currentTarget.style.borderColor = "#ff7875";
                                                        }}
                                                        onMouseLeave={(e) => {
                                                            e.currentTarget.style.backgroundColor = "#fff1f0";
                                                            e.currentTarget.style.borderColor = "#ffa39e";
                                                        }}
                                                        title="Bỏ áp dụng voucher này"
                                                    >
                                                        {/* Icon thùng rác SVG nhỏ gọn */}
                                                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                                                            <polyline points="3 6 5 6 21 6"></polyline>
                                                            <path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path>
                                                            <line x1="10" y1="11" x2="10" y2="17"></line>
                                                            <line x1="14" y1="11" x2="14" y2="17"></line>
                                                        </svg>
                                                        Xóa
                                                    </button>
                                                </div>
                                            );
                                        })}
                                        {coVoucherTruShip && (
                                            <div className="freeship-notice">🚚 Đã áp dụng voucher FREESHIP — Miễn phí vận chuyển</div>
                                        )}
                                    </div>
                                )}
                            </div>
                            <div>
                                <label style={{ display: "block", fontSize: "12px", fontWeight: 700, marginBottom: "8px" }}>Địa chỉ nhận hàng <span style={{ color: "#e53935" }}>*</span></label>
                                <button type="button" onClick={() => { setAddingAddress(false); setAddressModalOpen(true); }} style={{ width: "100%", textAlign: "left", padding: "16px", border: "1px solid #eee", borderRadius: 12, background: "#fff", display: "flex", gap: 12, alignItems: "center" }}>
                                    <span style={{ color: "#e65336", fontSize: 24 }}>⌖</span>
                                    <span style={{ flex: 1, minWidth: 0 }}>
                                        <span style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", fontWeight: 700, marginBottom: 6 }}><span>{hoTen || "Chưa có người nhận"}</span><span style={{ color: "#777", fontWeight: 400 }}>{soDienThoai}</span>{diaChiDangChon?.macDinh && <span style={{ color: "#e65336", border: "1px solid #e65336", borderRadius: 3, padding: "1px 5px", fontSize: 11 }}>Mặc định</span>}</span>
                                        <span style={{ display: "block", color: diaChi ? "#555" : "#999", fontSize: 13, lineHeight: 1.5, overflowWrap: "anywhere" }}>{diaChi || "Chọn hoặc thêm địa chỉ giao hàng"}</span>
                                        <span style={{ display: "block", color: "#e65336", fontSize: 12, marginTop: 5 }}>{shipLoading ? "Đang tính phí vận chuyển..." : `Phí vận chuyển: ${formatGia(phiVanChuyen)}${coVoucherTruShip && tienGiam > 0 ? " (đã trừ bằng voucher)" : ""}${shipUocTinh ? " — chưa tính được theo khoảng cách, tạm tính mặc định" : ""}`}</span>
                                    </span>
                                    <span style={{ color: "#888", fontSize: 24 }}>›</span>
                                </button>
                            </div>
                            <div className="checkout-payment-section">
                                <div className="checkout-section-heading">
                                    <span className="checkout-section-icon">▣</span>
                                    <div>
                                        <strong>Phương thức thanh toán</strong>
                                        <small>Chọn cách thanh toán phù hợp với bạn</small>
                                    </div>
                                </div>
                                <div className="payment-method-grid">
                                    <button type="button" className={`payment-method-card ${phuongThuc === "TIEN_MAT" ? "active" : ""}`} onClick={() => setPhuongThuc("TIEN_MAT")} aria-pressed={phuongThuc === "TIEN_MAT"}>
                                        <span className="payment-method-icon cod-icon">▣</span>
                                        <span className="payment-method-copy">
                                            <strong>Thanh toán khi nhận hàng</strong>
                                            <small>Kiểm tra hàng và thanh toán cho shipper</small>
                                        </span>
                                        <span className="payment-method-radio" />
                                    </button>
                                    <button type="button" className={`payment-method-card ${phuongThuc === "CHUYEN_KHOAN" ? "active" : ""}`} onClick={() => setPhuongThuc("CHUYEN_KHOAN")} aria-pressed={phuongThuc === "CHUYEN_KHOAN"}>
                                        <span className="payment-method-icon bank-icon">⌁</span>
                                        <span className="payment-method-copy">
                                            <strong>Chuyển khoản ngân hàng</strong>
                                            <small>Thanh toán trực tuyến qua SePay</small>
                                        </span>
                                        <span className="payment-method-radio" />
                                    </button>
                                </div>
                                {phuongThuc === "CHUYEN_KHOAN" && (
                                    <div className="sepay-info-card">
                                        <div className="sepay-info-top">
                                            <span className="sepay-brand-icon">S</span>
                                            <div className="sepay-info-title">
                                                <strong>Thanh toán an toàn qua SePay</strong>
                                                <small>Cổng thanh toán trực tuyến của FShop</small>
                                            </div>
                                            <span className="sepay-secure-tag">⌑ Bảo mật</span>
                                        </div>
                                        <div className="sepay-steps">
                                            <div className="sepay-step"><span>1</span><p><strong>Xác nhận đặt hàng</strong><small>FShop tạo đơn hàng của bạn</small></p></div>
                                            <div className="sepay-step"><span>2</span><p><strong>Thanh toán trên SePay</strong><small>Quét mã QR hoặc chọn ngân hàng hỗ trợ</small></p></div>
                                            <div className="sepay-step"><span>3</span><p><strong>Hoàn tất tự động</strong><small>FShop cập nhật trạng thái khi nhận IPN hợp lệ</small></p></div>
                                        </div>

                                    </div>
                                )}
                            </div>
                            <div>
                                <label style={{ display: "block", fontSize: "12px", fontWeight: 700, marginBottom: "8px" }}>Ghi chú</label>
                                <textarea className="price-input" value={ghiChu} onChange={(e) => setGhiChu(e.target.value)}
                                          placeholder="Ví dụ: Giao giờ hành chính..."
                                          style={{ minHeight: "90px", paddingTop: "10px", resize: "vertical" }} />
                            </div>
                        </div>
                    </div>
                    <aside className="cart-summary">
                        <h2>Tóm tắt đơn hàng</h2>
                        <div className="checkout-summary-products" aria-label="Sản phẩm trong đơn hàng">
                            {gioHang.map((item) => {
                                const { gia, giaGoc, km } = tinhGiaItem(item, khuyenMaiActive);
                                const tenSanPham = item.sanPham?.tenSanPham || item.sanPham?.ten || "Sản phẩm";
                                const tenSize = item.chiTiet?.kichCo?.tenKichCo || item.chiTiet?.kichCo?.kichCo || "";
                                const tenMau = item.chiTiet?.mauSac?.tenMau || "";
                                const maSanPham = item.sanPham?.maSanPham || item.sanPham?.maSP || "";
                                return (
                                    <article className="checkout-summary-product" key={item.variantId || item.id}>
                                        <img
                                            className="checkout-summary-product-image"
                                            src={layAnhTheoMau(item.sanPham, tenMau)}
                                            alt={tenSanPham}
                                            onError={anhLoi}
                                        />
                                        <div className="checkout-summary-product-info">
                                            <strong className="checkout-summary-product-name" title={tenSanPham}>{tenSanPham}</strong>
                                            {maSanPham && <span className="checkout-summary-product-meta">Mã: {maSanPham}</span>}
                                            {(tenSize || tenMau) && (
                                                <span className="checkout-summary-product-meta">
                                                    {[tenSize && `Size ${tenSize}`, tenMau && `Màu ${tenMau}`].filter(Boolean).join(" · ")}
                                                </span>
                                            )}
                                            <span className="checkout-summary-product-meta">Số lượng: {Number(item.soLuong || 0)}</span>
                                            <div className="checkout-summary-product-price">
                                                <strong>{formatGia(gia)}</strong>
                                                {km && <del>{formatGia(giaGoc)}</del>}
                                            </div>
                                            <span className="checkout-summary-product-subtotal">
                                                Thành tiền: {formatGia(gia * Number(item.soLuong || 0))}
                                            </span>
                                        </div>
                                    </article>
                                );
                            })}
                        </div>
                        <div className="summary-line"><span>Số sản phẩm</span><strong>{gioHang.reduce((t, i) => t + i.soLuong, 0)}</strong></div>
                        <div className="summary-line"><span>Tạm tính</span><strong>{formatGia(tongTienSale)}</strong></div>
                        <div className="summary-line">
                            <span>Phí vận chuyển</span>
                            <strong className={`ship-fee ${phiVanChuyen === 0 ? "free" : ""}`}>
                                {phiVanChuyen === 0 ? "Miễn phí" : formatGia(phiVanChuyen)}
                                {phiVanChuyen === 0 && <span className="ship-fee-tag">FREE SHIP</span>}
                            </strong>
                        </div>
                        {tienGiam > 0 && (
                            <div className="summary-line discount-line">
                                <span>Giảm giá ({vouchers.map((v) => v.maVoucher).filter(Boolean).join(" + ")})</span>
                                <strong>-{formatGia(tienGiam)}</strong>
                            </div>
                        )}
                        <div className="summary-divider" />
                        <div className="summary-total"><span>Tổng thanh toán</span><strong>{formatGia(tongThanhToan)}</strong></div>
                        {phuongThuc === "CHUYEN_KHOAN" && (
                            <div style={{ marginTop: "15px", padding: "12px", background: "#fffaf5", border: "1px solid #eee", borderRadius: "8px", fontSize: "12px" }}>
                                <div style={{ color: "#777", marginBottom: "4px" }}>Phương thức</div>
                                <strong>🏦 Chuyển khoản</strong>
                            </div>
                        )}
                        <button className="checkout-button" onClick={datHang} disabled={dangDatHang || shipLoading}
                                style={{ opacity: dangDatHang ? 0.6 : 1, cursor: dangDatHang ? "not-allowed" : "pointer" }}>
                            {dangDatHang ? "Đang xử lý..." : "Xác nhận đặt hàng →"}
                        </button>
                        <button className="continue-shopping" onClick={() => setPage("cart")} disabled={dangDatHang} style={{ marginTop: "15px" }}>
                            ← Quay lại giỏ hàng
                        </button>
                        <div className="payment-note">🔒 Thanh toán an toàn và bảo mật</div>
                    </aside>
                </div>
            </div>
            {addressModalOpen && <div onClick={() => setAddressModalOpen(false)} style={{ position: "fixed", inset: 0, zIndex: 10000, background: "rgba(0,0,0,.48)", display: "flex", justifyContent: "center", alignItems: "center", padding: 16 }}>
                <section onClick={(e) => e.stopPropagation()} style={{ width: "min(680px, 100%)", maxHeight: "88vh", overflowY: "auto", background: "#fff", borderRadius: 14, boxShadow: "0 16px 60px rgba(0,0,0,.25)" }}>
                    <header style={{ padding: "18px 22px", borderBottom: "1px solid #eee", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}><h2 style={{ margin: 0, fontSize: 20 }}>Chọn địa chỉ nhận hàng</h2><button type="button" onClick={() => setAddressModalOpen(false)} aria-label="Đóng" style={{ border: 0, background: "transparent", fontSize: 26, color: "#777" }}>×</button></header>
                    {!addingAddress ? <><div style={{ padding: 16, display: "grid", gap: 10 }}>
                        {addresses.length === 0 && <div style={{ padding: 24, textAlign: "center", color: "#777" }}>Bạn chưa có địa chỉ nào. Hãy thêm địa chỉ mới.</div>}
                        {addresses.map((a) => <div key={a.id} style={{ display: "flex", gap: 12, alignItems: "flex-start", padding: 14, border: `1px solid ${String(a.id) === String(selectedAddressId) ? "#e65336" : "#e5e5e5"}`, borderRadius: 10, background: String(a.id) === String(selectedAddressId) ? "#fffaf8" : "#fff" }}>
                            <input type="radio" name="selectedAddress" checked={String(a.id) === String(selectedAddressId)} onChange={() => chonDiaChiVaDong(a)} style={{ marginTop: 5, accentColor: "#e65336" }} />
                            <div style={{ flex: 1, minWidth: 0 }}><div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", fontWeight: 700 }}><span>{a.tenNguoiNhan}</span><span style={{ color: "#777", fontWeight: 400 }}>{a.soDienThoai}</span>{a.macDinh && <span style={{ color: "#e65336", border: "1px solid #e65336", padding: "1px 5px", borderRadius: 3, fontSize: 11 }}>Mặc định</span>}</div><div style={{ marginTop: 6, color: "#555", lineHeight: 1.5, overflowWrap: "anywhere" }}>{a.diaChi}</div><div style={{ color: "#777", fontSize: 12, marginTop: 5 }}>Phí ship tính theo số lượng sản phẩm khi đặt hàng</div></div>
                            <div style={{ display: "grid", gap: 6 }}><button type="button" onClick={() => chonDiaChiVaDong(a)} style={{ border: "1px solid #e65336", color: "#e65336", background: "#fff", borderRadius: 6, padding: "7px 12px", whiteSpace: "nowrap" }}>Chọn</button><button type="button" onClick={() => xoaDiaChi(a)} style={{ border: "1px solid #ddd", color: "#c62828", background: "#fff", borderRadius: 6, padding: "7px 12px", whiteSpace: "nowrap" }}>Xóa</button></div>
                        </div>)}
                    </div><footer style={{ padding: 16, borderTop: "1px solid #eee", display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}><button type="button" onClick={moThemDiaChi} style={{ padding: "11px 16px", border: "1px solid #e65336", borderRadius: 7, color: "#e65336", background: "#fff", fontWeight: 700 }}>＋ Thêm địa chỉ mới</button><button type="button" onClick={() => setAddressModalOpen(false)} style={{ padding: "11px 20px", border: 0, borderRadius: 7, color: "#fff", background: "#e65336", fontWeight: 700 }}>Xong</button></footer></> : <div style={{ padding: 20, display: "grid", gap: 14 }}>
                        <h3 style={{ margin: 0 }}>Thêm địa chỉ mới</h3>
                        <label style={{ display: "grid", gap: 6, fontSize: 13 }}>Họ tên người nhận<input className="price-input" value={newAddress.tenNguoiNhan} onChange={(e) => setNewAddress({ ...newAddress, tenNguoiNhan: e.target.value })} placeholder="Nhập họ tên" /></label>
                        <label style={{ display: "grid", gap: 6, fontSize: 13 }}>Số điện thoại<input className="price-input" value={newAddress.soDienThoai} onChange={(e) => setNewAddress({ ...newAddress, soDienThoai: e.target.value })} placeholder="Số điện thoại 10 số" /></label>
                        {provinceErr ? (
                            <label style={{ display: "grid", gap: 6, fontSize: 13 }}>Địa chỉ chi tiết<textarea className="price-input" value={newAddress.diaChi} onChange={(e) => setNewAddress({ ...newAddress, diaChi: e.target.value })} placeholder="Số nhà, đường, phường/xã, tỉnh/thành phố" rows={3} style={{ resize: "vertical" }} /></label>
                        ) : <>
                            <label style={{ display: "grid", gap: 6, fontSize: 13 }}>Tỉnh/Thành phố
                                <input className="price-input" list="ds-tinh" value={addrProvince} onChange={(e) => doiTinh(e.target.value)} placeholder={provinceList.length ? "Gõ để tìm Tỉnh/Thành phố" : "Đang tải danh sách..."} />
                                <datalist id="ds-tinh">{provinceList.map((p) => <option key={p.code} value={p.name} />)}</datalist>
                            </label>
                            <label style={{ display: "grid", gap: 6, fontSize: 13 }}>Phường/Xã
                                <input className="price-input" list="ds-xa" value={addrWard} disabled={!wardList.length} onChange={(e) => doiXa(e.target.value)} placeholder={wardList.length ? "Gõ để tìm Phường/Xã" : "Chọn Tỉnh/Thành phố trước"} />
                                <datalist id="ds-xa">{wardList.map((w) => <option key={w.code} value={w.name} />)}</datalist>
                            </label>
                            <label style={{ display: "grid", gap: 6, fontSize: 13 }}>Địa chỉ cụ thể
                                <input className="price-input" value={addrDetail} onChange={(e) => doiChiTiet(e.target.value)} placeholder="Số nhà, tên đường, thôn/xóm..." />
                            </label>
                        </>}
                        <div style={{ padding: "10px 12px", background: "#fffaf5", border: "1px dashed #e65336", borderRadius: 8, fontSize: 13, color: "#555" }}>
                            🚚 Phí vận chuyển: {newShipLoading ? <em>đang tính theo khoảng cách...</em> : newShip ? <><strong style={{ color: "#e65336" }}>{formatGia(newShip.phiShip)}</strong>{newShip.khoangCachKm != null && <span> · ~{newShip.khoangCachKm} km từ cửa hàng</span>}{newShip.khoangCachKm == null && newShip.thongBao && <span> · {newShip.thongBao}</span>}</> : <span style={{ color: "#999" }}>Nhập địa chỉ để tự động tính</span>}
                        </div>
                        <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}><input type="checkbox" checked={newAddress.macDinh} onChange={(e) => setNewAddress({ ...newAddress, macDinh: e.target.checked })} /> Đặt làm địa chỉ mặc định</label>
                        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 4 }}><button type="button" onClick={() => setAddingAddress(false)} style={{ padding: "10px 16px", border: "1px solid #ddd", borderRadius: 7, background: "#fff" }}>Quay lại</button><button type="button" disabled={savingAddress} onClick={luuDiaChiMoi} style={{ padding: "10px 18px", border: 0, borderRadius: 7, color: "#fff", background: "#e65336", fontWeight: 700, opacity: savingAddress ? .6 : 1 }}>{savingAddress ? "Đang lưu..." : "Lưu địa chỉ"}</button></div>
                    </div>}
                </section>
            </div>}
        </main>
    );
}


function SePayDemoPayment({ hoaDonId, maHoaDon, soTien, hanThanhToan, onHome }) {
    const [dangXacNhan, setDangXacNhan] = useState(false);
    const [daThanhToan, setDaThanhToan] = useState(false);
    const [daHuy, setDaHuy] = useState(false);
    const [dangHuy, setDangHuy] = useState(false);
    const [loi, setLoi] = useState("");
    const hanThanhToanRef = useRef(null);
    // Không khởi tạo bằng 0: nếu không, effect tự hủy có thể chạy ngay ở lần render đầu.
    const [thoiGianConLai, setThoiGianConLai] = useState(300);
    const dongHoDaKhoiTaoRef = useRef(false);
    const daTuDongHuyRef = useRef(false);

    // Đồng hồ dùng deadline đã tạo cùng hóa đơn và lưu theo ID để F5 không làm mới 5 phút.
    useEffect(() => {
        const khoaHanThanhToan = `fshop_sepay_deadline_${hoaDonId}`;
        let mocHetHan = Number(hanThanhToan);
        if (!Number.isFinite(mocHetHan) || mocHetHan <= 0) {
            try { mocHetHan = Number(localStorage.getItem(khoaHanThanhToan)); } catch { mocHetHan = NaN; }
        }
        // Dự phòng cho trường hợp mở lại trang từ một nguồn không truyền deadline.
        if (!Number.isFinite(mocHetHan) || mocHetHan <= 0) {
            mocHetHan = Date.now() + 5 * 60 * 1000;
            try { localStorage.setItem(khoaHanThanhToan, String(mocHetHan)); } catch { /* bỏ qua nếu storage bị chặn */ }
        }
        hanThanhToanRef.current = mocHetHan;

        const capNhatDongHo = () => {
            if (hanThanhToanRef.current == null) return;
            setThoiGianConLai(Math.max(0, Math.ceil((hanThanhToanRef.current - Date.now()) / 1000)));
            dongHoDaKhoiTaoRef.current = true;
        };
        capNhatDongHo();
        const timer = window.setInterval(capNhatDongHo, 250);
        return () => window.clearInterval(timer);
    }, [hoaDonId, hanThanhToan]);

    const phutConLai = String(Math.floor(thoiGianConLai / 60)).padStart(2, "0");
    const giayConLai = String(thoiGianConLai % 60).padStart(2, "0");

    // Dùng đúng mã VietQR TPBank do chủ cửa hàng cung cấp.
    // Đây là QR tĩnh: khách cần nhập đúng số tiền và nội dung đơn hàng bên cạnh.
    const qrImageUrl = "/images/qr-tpbank-cua-hang.webp";

    // Theo dõi trạng thái thanh toán; khi webhook SePay xác nhận tiền vào,
    // giao diện tự chuyển sang trạng thái thành công mà khách không cần bấm.
    useEffect(() => {
        if (!hoaDonId || daThanhToan || daHuy) return;
        let active = true;
        const kiemTra = async () => {
            try {
                const response = await fetch(`${API}/sepay/payment-status/${hoaDonId}`, {
                    headers: { Accept: "application/json" }, cache: "no-store",
                });
                if (!response.ok) return;
                const data = await response.json();
                if (!active) return;
                if (String(data?.trangThaiThanhToan || "").toUpperCase() === "DA_THANH_TOAN") {
                    setDaThanhToan(true);
                } else if (String(data?.trangThaiDonHang || "").toUpperCase() === "DA_HUY") {
                    setDaHuy(true);
                }
            } catch (error) {
                console.warn("Không thể cập nhật trạng thái thanh toán:", error);
            }
        };
        kiemTra();
        const timer = window.setInterval(kiemTra, 5000);
        return () => { active = false; window.clearInterval(timer); };
    }, [hoaDonId, daThanhToan, daHuy]);

    const xacNhanThanhToanDemo = async () => {
        if (dangXacNhan || dangHuy || daThanhToan || daHuy || thoiGianConLai <= 0) return;
        setDangXacNhan(true);
        setLoi("");
        try {
            const response = await fetch(`${API}/sepay/demo-confirm/${hoaDonId}`, {
                method: "POST", headers: { Accept: "application/json" }, cache: "no-store",
            });
            const raw = await response.text();
            let data = null;
            try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
            if (!response.ok) throw new Error(data?.message || data?.error || raw || `Lỗi máy chủ HTTP ${response.status}`);
            if (data?.success === false) throw new Error(data?.message || "Không thể xác nhận thanh toán demo.");
            setDaThanhToan(true);
        } catch (error) {
            setLoi(error.message || "Không thể giả lập thanh toán. Vui lòng thử lại.");
        } finally {
            setDangXacNhan(false);
        }
    };

    const huyDonHangDemo = async (tuDong = false) => {
        if (dangHuy || dangXacNhan || daThanhToan || daHuy) return;
        if (!tuDong && !window.confirm("Bạn có chắc muốn hủy thanh toán và đơn hàng này không?")) return;
        setDangHuy(true);
        setLoi("");
        try {
            const response = await fetch(`${API}/sepay/demo-cancel/${hoaDonId}`, {
                method: "POST", headers: { Accept: "application/json" }, cache: "no-store",
            });
            const raw = await response.text();
            let data = null;
            try { data = raw ? JSON.parse(raw) : null; } catch { data = null; }
            if (!response.ok || data?.success === false) {
                throw new Error(data?.message || data?.error || raw || `Lỗi máy chủ HTTP ${response.status}`);
            }
            setDaHuy(true);
        } catch (error) {
            setLoi(error.message || "Không thể hủy đơn hàng. Vui lòng thử lại.");
        } finally {
            setDangHuy(false);
        }
    };

    // Khi hết 5 phút, tự gọi backend hủy đơn để hoàn kho; backend scheduler là lớp bảo vệ dự phòng.
    useEffect(() => {
        if (!dongHoDaKhoiTaoRef.current || thoiGianConLai > 0 || daThanhToan || daHuy || dangXacNhan || dangHuy || daTuDongHuyRef.current) return;
        daTuDongHuyRef.current = true;
        huyDonHangDemo(true);
    }, [thoiGianConLai, daThanhToan, daHuy, dangXacNhan, dangHuy]);

    const maHienThi = maHoaDon || `#${hoaDonId}`;
    const noiDung = `F SHOP ${maHoaDon || hoaDonId}`;

    return (
        <main className="sepay-page">
            <div className="sepay-deco sepay-deco-left" aria-hidden="true" />
            <div className="sepay-deco sepay-deco-right" aria-hidden="true" />
            <div className="sepay-watermark" aria-hidden="true">FShop</div>

            <div className="sepay-shell">
                <header className="sepay-heading">
                    <div className="sepay-heading-rule">
                        <span />
                        <b className="sepay-shield" aria-hidden="true">✓</b>
                        <span />
                    </div>
                    {(daThanhToan || daHuy) && (
                        <div className={`sepay-status ${daThanhToan ? "is-success" : "is-cancelled"}`}>
                            <i />
                            {daThanhToan ? "THANH TOÁN THÀNH CÔNG" : "ĐƠN HÀNG ĐÃ HỦY"}
                        </div>
                    )}
                    <h1>{daThanhToan ? "Thanh toán thành công!" : daHuy ? "Đã hủy đơn hàng" : <>Thanh toán <em>chuyển khoản</em></>}</h1>
                    <p>
                        {daThanhToan
                            ? "Đơn hàng của bạn đã được xác nhận. Cảm ơn bạn đã mua sắm tại FShop!"
                            : daHuy
                                ? "Đơn hàng đã được hủy và số lượng sản phẩm đã được hoàn lại kho."
                                : "Vui lòng quét mã QR bên dưới để hoàn tất đơn hàng"}
                    </p>
                </header>

                {!daThanhToan && !daHuy ? (
                    <>
                        <section className="sepay-main-card">
                            <div className="sepay-qr-panel">
                                <div className="sepay-panel-ribbon"><span className="sepay-ribbon-icon">▦</span>MÃ QR THANH TOÁN</div>
                                <div className="sepay-qr-frame">
                                    <span className="sepay-corner corner-tl" />
                                    <span className="sepay-corner corner-tr" />
                                    <span className="sepay-corner corner-bl" />
                                    <span className="sepay-corner corner-br" />
                                    <img src="/images/maqr.png" alt="QR TPBank" className="sepay-qr-svg" style={{ width: "100%", maxWidth: 320, height: "auto", display: "block", objectFit: "contain" }} />
                                </div>
                                <div className={`sepay-qr-expiry ${thoiGianConLai === 0 ? "is-expired" : ""}`}>
                                    <span>◷</span>
                                    {thoiGianConLai > 0
                                        ? <>Mã QR hết hạn sau <strong>{phutConLai}:{giayConLai}</strong></>
                                        : <strong>Mã QR đã hết hạn</strong>}
                                </div>
                                <div className="sepay-safe-note"><b>✓</b> An toàn <i>•</i> Nhanh chóng <i>•</i> Bảo mật</div>
                            </div>

                            <div className="sepay-detail-panel">
                                <div className="sepay-panel-ribbon"><span className="sepay-ribbon-icon">▤</span>THÔNG TIN THANH TOÁN</div>
                                <div className="sepay-detail-body">
                                    <div className="sepay-detail-row">
                                        <span><b>⌂</b> Ngân hàng</span>
                                        <strong>TPBank</strong>
                                    </div>
                                    <div className="sepay-detail-row">
                                        <span><b>▣</b> Mã đơn hàng</span>
                                        <strong>{maHienThi}</strong>
                                    </div>
                                    <div className="sepay-detail-row">
                                        <span><b>♙</b> Nội dung chuyển khoản</span>
                                        <strong>{noiDung}</strong>
                                    </div>
                                    <div className="sepay-safe-note" style={{ margin: "10px 0", lineHeight: 1.6 }}>Quét mã TPBank của cửa hàng, nhập đúng số tiền và nội dung chuyển khoản hiển thị ở trên để hệ thống tự đối soát.</div>
                                    <div className="sepay-amount-box">
                                        <span>💰 &nbsp;Tổng thanh toán</span>
                                        <strong>{formatGia(soTien)}</strong>
                                    </div>
                                    <div className="sepay-actions">
                                        <button type="button" onClick={xacNhanThanhToanDemo} disabled={dangXacNhan || dangHuy || thoiGianConLai <= 0} className="sepay-confirm-btn">
                                            {dangXacNhan ? <><span className="sepay-spinner" /> Đang xác nhận...</> : thoiGianConLai <= 0 ? "Đã hết thời gian thanh toán" : <>▣ &nbsp; Thanh Toán <span>→</span></>}
                                        </button>
                                        <button type="button" onClick={huyDonHangDemo} disabled={dangXacNhan || dangHuy} className="sepay-cancel-btn">
                                            {dangHuy ? "Đang hủy đơn..." : <>⊗ &nbsp; Hủy thanh toán</>}
                                        </button>
                                    </div>
                                    {loi && <div role="alert" className="sepay-error">{loi}</div>}
                                </div>
                            </div>
                        </section>
                    </>
                ) : (
                    <section className={`sepay-result ${daThanhToan ? "result-success" : "result-cancel"}`}>
                        <div className="sepay-result-icon">{daThanhToan ? "✓" : "×"}</div>
                        <h2>{daThanhToan ? "Đơn hàng đã được xác nhận" : "Đơn hàng đã được hủy"}</h2>
                        <p>{daThanhToan ? "Trạng thái thanh toán đã cập nhật thành công." : "Kho hàng đã được hoàn lại theo số lượng của đơn hàng."}</p>
                        <div className="sepay-result-summary">
                            <span>Mã đơn hàng</span><strong>{maHienThi}</strong>
                            <span>Số tiền</span><strong>{formatGia(soTien)}</strong>
                        </div>
                    </section>
                )}

                <footer className="sepay-footer">
                    <button type="button" onClick={onHome} className="sepay-home-btn">← &nbsp; Về trang chủ</button>
                    <span>FShop · Bước đi cùng phong cách của bạn</span>
                </footer>
            </div>

            <style>{`
                .sepay-page{position:relative;isolation:isolate;min-height:calc(100vh - 166px);overflow:hidden;padding:22px 22px 34px;background:radial-gradient(ellipse at 50% 42%,#fff 0%,#f8f8fb 55%,#ececf2 100%);color:#111827}
                .sepay-shell{position:relative;z-index:2;width:min(1120px,100%);margin:0 auto}
                .sepay-deco{position:absolute;z-index:-1;pointer-events:none}
                .sepay-deco-left{left:-105px;top:100px;width:310px;height:540px;border:34px solid #ed1c24;border-left:0;border-radius:0 55% 55% 0;transform:rotate(-13deg);opacity:.94;filter:drop-shadow(0 8px 10px #c8c8d0)}
                .sepay-deco-right{right:-145px;bottom:20px;width:380px;height:280px;border:28px solid #ed1c24;border-right:0;border-radius:60% 0 0 60%;transform:rotate(-22deg);opacity:.92}
                .sepay-watermark{position:absolute;z-index:-1;right:2.5%;top:35%;font-size:clamp(75px,12vw,170px);font-weight:1000;font-style:italic;letter-spacing:-9px;color:rgba(104,108,126,.10);transform:rotate(-10deg);pointer-events:none}
                .sepay-heading{text-align:center;padding:0 12px 22px}
                .sepay-heading-rule{display:flex;align-items:center;justify-content:center;gap:15px;width:min(600px,80%);margin:0 auto 8px}
                .sepay-heading-rule>span{height:2px;flex:1;background:linear-gradient(90deg,transparent,#ed1c24)}
                .sepay-heading-rule>span:last-child{background:linear-gradient(90deg,#ed1c24,transparent)}
                .sepay-shield{display:grid;place-items:center;width:52px;height:56px;background:linear-gradient(145deg,#ff4b54,#d90016);clip-path:polygon(50% 0,91% 15%,87% 67%,50% 100%,13% 67%,9% 15%);color:#fff;font-size:29px;text-shadow:0 2px 4px #a90012;filter:drop-shadow(0 5px 6px #e9a0a5)}
                .sepay-status{display:inline-flex;align-items:center;gap:8px;margin-top:0;padding:7px 13px;border-radius:999px;background:#fff2d9;color:#9b5700;font-size:10px;font-weight:950;letter-spacing:.55px}
                .sepay-status i{width:7px;height:7px;border-radius:50%;background:#e99a1b}
                .sepay-status.is-success{background:#e8f8ed;color:#167343}.sepay-status.is-success i{background:#16a05a}
                .sepay-status.is-cancelled{background:#fff0ef;color:#b42318}.sepay-status.is-cancelled i{background:#d92d20}
                .sepay-heading h1{margin:10px 0 5px;color:#101827;font-size:clamp(27px,3.1vw,39px);line-height:1.16;font-weight:950;letter-spacing:-1.1px}
                .sepay-heading h1 em{color:#ed1c24;font-style:normal}
                .sepay-heading p{max-width:760px;margin:0 auto;color:#4e596b;font-size:15px;line-height:1.55}
                .sepay-main-card{display:grid;grid-template-columns:minmax(0,.98fr) minmax(0,1.02fr);gap:0;overflow:hidden;border:1px solid rgba(255,255,255,.9);border-radius:28px;background:rgba(255,255,255,.86);box-shadow:0 18px 48px rgba(35,38,56,.16);backdrop-filter:blur(12px)}
                .sepay-qr-panel,.sepay-detail-panel{min-width:0;padding:20px 24px 22px}
                .sepay-qr-panel{display:flex;flex-direction:column;align-items:center;border-right:1px solid #ececf1}
                .sepay-panel-ribbon{position:relative;display:flex;align-items:center;gap:12px;align-self:stretch;min-height:52px;padding:0 18px;border-radius:13px 13px 22px 13px;background:linear-gradient(105deg,#ed1c24,#c90017);box-shadow:0 6px 15px rgba(237,28,36,.2);color:#fff;font-size:16px;font-weight:950;letter-spacing:.1px}
                .sepay-ribbon-icon{display:grid;place-items:center;width:37px;height:37px;border-radius:10px;background:rgba(120,0,10,.2);font-size:25px}
                .sepay-qr-frame{position:relative;width:min(300px,100%);margin:17px auto 12px;padding:13px;border:1px solid #f2dfe1;border-radius:18px;background:#fff;box-shadow:0 8px 25px rgba(226,25,39,.12)}
                .sepay-qr-svg{display:block;width:100%;height:auto}
                .sepay-corner{position:absolute;width:25px;height:25px;border-color:#ed1c24;border-style:solid}
                .corner-tl{top:-4px;left:-4px;border-width:4px 0 0 4px;border-radius:9px 0 0}
                .corner-tr{top:-4px;right:-4px;border-width:4px 4px 0 0;border-radius:0 9px 0 0}
                .corner-bl{bottom:-4px;left:-4px;border-width:0 0 4px 4px;border-radius:0 0 0 9px}
                .corner-br{bottom:-4px;right:-4px;border-width:0 4px 4px 0;border-radius:0 0 9px}
                .sepay-qr-expiry{display:flex;align-items:center;gap:7px;color:#ed1c24;font-size:13px;font-weight:950}
                .sepay-qr-expiry span{font-size:20px}
                .sepay-qr-expiry strong{font-variant-numeric:tabular-nums;color:#ed1c24;font-size:16px;font-weight:1000}
                .sepay-qr-expiry.is-expired{color:#b42318}
                .sepay-qr-expiry.is-expired strong{color:#b42318}
                .sepay-safe-note{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;margin-top:auto;padding:12px 8px;border-radius:12px;background:linear-gradient(90deg,#fff0f2,#ffe6e9);color:#d71920;font-size:13px;font-weight:900}
                .sepay-safe-note b{display:grid;place-items:center;width:22px;height:22px;border-radius:50%;background:#ed1c24;color:white}
                .sepay-safe-note i{font-style:normal;color:#f15a61}
                .sepay-detail-panel{display:flex;flex-direction:column}
                .sepay-detail-body{padding:11px 8px 0}
                .sepay-detail-row{display:flex;align-items:flex-start;justify-content:space-between;gap:14px;padding:14px 4px;border-bottom:1px solid #e8e9ee;font-size:14px}
                .sepay-detail-row span{display:flex;align-items:center;gap:10px;color:#263143;line-height:1.45}
                .sepay-detail-row span b{display:inline-grid;place-items:center;width:22px;color:#111827;font-size:21px}
                .sepay-detail-row strong{max-width:58%;color:#111827;text-align:right;font-size:14px;line-height:1.45;overflow-wrap:anywhere}
                .sepay-amount-box{display:flex;flex-direction:column;gap:5px;margin:15px 0 3px}
                .sepay-amount-box span{align-self:flex-start;padding:5px 12px;border-radius:9px;background:#f1f1f5;color:#293345;font-size:13px;font-weight:800}
                .sepay-amount-box strong{color:#ed1c24;font-size:clamp(34px,4vw,49px);font-weight:1000;line-height:1.1;letter-spacing:-1.5px}
                .sepay-actions{display:grid;gap:9px;margin-top:16px}
                .sepay-confirm-btn,.sepay-cancel-btn,.sepay-home-btn{min-height:49px;border-radius:13px;font-weight:900;cursor:pointer;transition:transform .16s ease,box-shadow .16s ease,background .16s ease}
                .sepay-confirm-btn{display:flex;align-items:center;justify-content:center;gap:10px;border:1px solid #df0018;background:linear-gradient(100deg,#ed1c24,#c90017);color:#fff;font-size:17px;box-shadow:0 7px 17px rgba(237,28,36,.23)}
                .sepay-confirm-btn>span:last-child{margin-left:5px;font-size:24px}
                .sepay-confirm-btn:hover:not(:disabled){transform:translateY(-2px);box-shadow:0 11px 22px rgba(237,28,36,.28)}
                .sepay-cancel-btn{border:1.5px solid #ed1c24;background:#fff;color:#e01822;font-size:14px}
                .sepay-cancel-btn:hover:not(:disabled){background:#fff1f2}
                .sepay-confirm-btn:disabled,.sepay-cancel-btn:disabled{opacity:.58;cursor:wait}
                .sepay-spinner{display:inline-block;width:15px;height:15px;border:2px solid rgba(255,255,255,.45);border-top-color:#fff;border-radius:50%;animation:sepay-spin .7s linear infinite}
                @keyframes sepay-spin{to{transform:rotate(360deg)}}
                .sepay-error{margin-top:12px;padding:11px 12px;border:1px solid #f3c5c2;border-radius:9px;background:#fff2f1;color:#b42318;font-size:12px;line-height:1.5}
                .sepay-footer{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 3px 0}
                .sepay-home-btn{padding:0 18px;border:1px solid #d8dce5;background:#fff;color:#263143;font-size:13px}
                .sepay-home-btn:hover{background:#f7f7f8}
                .sepay-footer>span{color:#8b91a0;font-size:11px;font-style:italic}
                .sepay-result{max-width:650px;margin:20px auto;padding:38px 28px;text-align:center;border:1px solid;border-radius:22px;background:#fff;box-shadow:0 15px 40px rgba(20,24,35,.08)}
                .result-success{border-color:#b7e4c7;color:#176b3b}.result-cancel{border-color:#f0c6c3;color:#a52a22}
                .sepay-result-icon{display:grid;place-items:center;width:66px;height:66px;margin:0 auto 15px;border-radius:50%;background:#f0fff4;font-size:36px;font-weight:950}
                .result-cancel .sepay-result-icon{background:#fff1f0}
                .sepay-result h2{margin:0 0 8px;font-size:23px;font-weight:950}
                .sepay-result p{margin:0;color:#687080;font-size:14px;line-height:1.6}
                .sepay-result-summary{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:22px;padding:16px;border-radius:12px;background:#f7f8fa;text-align:left;font-size:13px}
                .sepay-result-summary span{color:#7a8290}.sepay-result-summary strong{text-align:right;color:#252a34}
            `}</style>
        </main>
    );
}

function Loading() {
    return (
        <div className="loading">
            <div className="loading-spinner"></div>
            <p>Đang tải sản phẩm...</p>
        </div>
    );
}

function OrderHistory({ taiKhoan, setPage, onRequestReturn }) {
    const [orders, setOrders] = useState([]);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    const [selectedOrder, setSelectedOrder] = useState(null);
    const [showOrderDetail, setShowOrderDetail] = useState(false);
    const [detailLoading, setDetailLoading] = useState(false);
    const [detailError, setDetailError] = useState("");
    const [statusFilter, setStatusFilter] = useState("ALL");
    const [searchOrder, setSearchOrder] = useState("");
    const [currentPage, setCurrentPage] = useState(1);
    const itemsPerPage = 6; // Số đơn hàng trên 1 trang
    const [reviewItem, setReviewItem] = useState(null); // dòng sản phẩm đang được đánh giá
    const [dangXacNhanNhan, setDangXacNhanNhan] = useState(false);
    const [thongBaoNhan, setThongBaoNhan] = useState("");

    const khachHangId = taiKhoan?.khachHangId;

    const statusMap = {
        DA_HOAN: { label: "Đã hoàn", step: 0, className: "returned" },
        CHO_XAC_NHAN: { label: "Chờ xác nhận", step: 1, className: "waiting" },
        DA_XAC_NHAN: { label: "Đã xác nhận", step: 2, className: "confirmed" },
        DANG_CHUAN_BI: { label: "Đang chuẩn bị", step: 3, className: "preparing" },
        DANG_GIAO: { label: "Đang giao", step: 4, className: "shipping" },
        DA_GIAO: { label: "Đã giao", step: 5, className: "delivered" },
        DA_THANH_TOAN: { label: "Hoàn tất - Đã thanh toán", step: 6, className: "paid" },
        DA_HUY: { label: "Đã hủy", step: 0, className: "cancelled" },
    };

    const normalizeStatus = (value) =>
        String(value || "").trim().toUpperCase().normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "").replace(/[\s-]+/g, "_");

    // Trạng thái "Đã hoàn" lấy từ yêu cầu hoàn hàng đã hoàn tất,
    // không thay đổi trạng thái gốc của hóa đơn.
    const getStatusKey = (order) => order?.__daHoanHang
        ? "DA_HOAN"
        : normalizeStatus(order?.trangThai || order?.trangThaiDonHang || order?.trangThaiHoaDon);

    const getStatus = (order) => {
        const raw = order?.trangThai || order?.trangThaiDonHang || order?.trangThaiHoaDon;
        const key = getStatusKey(order);
        return statusMap[key] || { label: raw || "Chưa cập nhật", step: 1, className: "unknown" };
    };

    const getOrderId = (order) => order?.id ?? order?.hoaDonId ?? order?.maHoaDon;
    const getOrderCode = (order) => order?.maHoaDon || `#${order?.id ?? ""}`;

    // Chỉ lấy mã voucher đã được lưu trên hóa đơn để HIỂN THỊ.
    // Không can thiệp vào tiền giảm, phí vận chuyển hay tổng thanh toán.
    const getVoucherCode = (order) => {
        const codes = [
            order?.voucherMa, // Trường snapshot voucher từ entity HoaDon ở Backend
            order?.voucher?.maVoucher,
            order?.voucher?.maGiamGia,
            order?.maVoucher,
            order?.maGiamGia,
            order?.voucherFreeship?.maVoucher,
            order?.voucherFreeship?.maGiamGia,
        ]
            .map((code) => String(code ?? "").trim())
            .filter(Boolean);

        return [...new Set(codes)].join(" + ") || "Không sử dụng";
    };

    const getTotal = (order) => Number(order?.tongThanhToan ?? order?.tongTienSauGiam ?? order?.tongTienHang ?? 0);

    const formatDate = (value) => {
        if (!value) return "Chưa cập nhật";
        const date = new Date(value);
        if (Number.isNaN(date.getTime())) return String(value);
        return date.toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
    };

    const statusFilters = [
        ["ALL", "Tất cả"],
        ["CHO_XAC_NHAN", "Chờ xác nhận"],
        ["DA_XAC_NHAN", "Đã xác nhận"],
        ["DANG_CHUAN_BI", "Đang chuẩn bị"],
        ["DANG_GIAO", "Đang giao"],
        ["DA_GIAO", "Đã giao"],
        ["DA_HOAN", "Đã hoàn"],
        ["DA_HUY", "Đã hủy"],
    ];

    const filteredOrders = orders.filter((order) => {
        const keyword = searchOrder.trim().toLocaleLowerCase("vi-VN");
        const searchableValues = [
            order?.maHoaDon,
            order?.id,
            order?.hoaDonId,
            order?.tenKhachHang,
            order?.khachHang?.hoTen,
            order?.khachHang?.tenKhachHang,
            order?.hoTen,
            order?.soDienThoai,
            order?.diaChi,
            order?.ghiChu,
            order?.trangThai,
            order?.trangThaiDonHang,
            order?.trangThaiHoaDon,
        ];
        const matchesSearch = !keyword || searchableValues.some((value) =>
            String(value ?? "").toLocaleLowerCase("vi-VN").includes(keyword)
        );
        const status = getStatusKey(order);
        const matchesStatus = statusFilter === "ALL" || status === statusFilter;
        return matchesSearch && matchesStatus;
    });

    const openOrder = async (order) => {
        setShowOrderDetail(true);
        setSelectedOrder({
            ...order,
            __chiTiet: order.__chiTiet || [],
            __lichSu: order.__lichSu || [],
            __thanhToan: order.__thanhToan || null,
            __danhGia: order.__danhGia || [],
        });
        setDetailLoading(true);
        setDetailError("");

        const id = getOrderId(order);
        if (!id) {
            setDetailLoading(false);
            return;
        }

        try {
            const [detailResponse, historyResponse, paymentResponse, reviewResponse] = await Promise.all([
                fetch(`${API}/hoa-don/${id}/chi-tiet`),
                fetch(`${API}/hoa-don/${id}/lich-su`),
                fetch(`${API}/hoa-don/${id}/thanh-toan`),
                fetch(`${API}/danh-gia/hoa-don/${id}`).catch(() => null),
            ]);

            const detailData = detailResponse.ok ? await detailResponse.json() : [];
            const historyData = historyResponse.ok ? await historyResponse.json() : [];
            const paymentData = paymentResponse.ok ? await paymentResponse.json() : null;
            const reviewData = reviewResponse && reviewResponse.ok ? await reviewResponse.json() : [];

            setSelectedOrder({
                ...order,
                __chiTiet: Array.isArray(detailData) ? detailData : [],
                __lichSu: Array.isArray(historyData) ? historyData : [],
                __thanhToan: paymentData,
                __danhGia: Array.isArray(reviewData) ? reviewData : [],
            });
        } catch (err) {
            console.error("Lỗi tải chi tiết đơn hàng:", err);
            setDetailError("Không tải được chi tiết đơn hàng. Bạn vẫn có thể xem trạng thái hiện tại.");
        } finally {
            setDetailLoading(false);
        }
    };

    // Tự cập nhật trạng thái thanh toán khi khách đang xem đơn chuyển khoản.
    // Chỉ polling đơn còn CHO_THANH_TOAN; dừng ngay khi đã thanh toán hoặc trạng thái khác.
    const selectedOrderId = selectedOrder ? getOrderId(selectedOrder) : null;

    useEffect(() => {
        if (!showOrderDetail || !selectedOrderId) return undefined;

        const payment = selectedOrder?.__thanhToan;
        const paymentStatus = normalizeStatus(payment?.trangThai);
        const paymentMethod = normalizeStatus(
            payment?.phuongThuc ||
            payment?.phuongThucThanhToan ||
            selectedOrder?.phuongThucThanhToan ||
            ""
        );

        if (paymentMethod !== "CHUYEN_KHOAN" || paymentStatus !== "CHO_THANH_TOAN") {
            return undefined;
        }

        let dangXuLy = false;

        const capNhatThanhToan = async () => {
            if (dangXuLy) return;
            dangXuLy = true;

            try {
                const response = await fetch(`${API}/hoa-don/${selectedOrderId}/thanh-toan`);
                if (!response.ok) return;

                const data = await response.json();

                setSelectedOrder((previous) => {
                    if (
                        !previous ||
                        String(getOrderId(previous)) !== String(selectedOrderId)
                    ) {
                        return previous;
                    }
                    return { ...previous, __thanhToan: data };
                });
            } catch (err) {
                console.error("Lỗi cập nhật trạng thái thanh toán:", err);
            } finally {
                dangXuLy = false;
            }
        };

        const timer = setInterval(capNhatThanhToan, 5000);
        return () => clearInterval(timer);
    }, [
        showOrderDetail,
        selectedOrderId,
        selectedOrder?.__thanhToan?.trangThai,
        selectedOrder?.__thanhToan?.phuongThuc,
        selectedOrder?.phuongThucThanhToan,
    ]);

    const loadOrders = async (keepSelected = false) => {
        if (!khachHangId) { setOrders([]); setLoading(false); return; }

        const cacheKey = `fshop_orders_${khachHangId}`;
        let cachedOrders = [];
        let cachedSyncAt = null;
        try {
            const cached = JSON.parse(localStorage.getItem(cacheKey) || "null");
            if (Array.isArray(cached?.orders)) {
                cachedOrders = cached.orders;
                cachedSyncAt = cached.syncAt || null;
                setOrders(cachedOrders);
                setLoading(false); // Co du lieu cache thi hien thi ngay, khong doi API.
            } else {
                setLoading(true);
            }
        } catch { setLoading(true); }
        setError("");

        try {
            // Moc thoi gian truoc request, tru hao 1 giay de tranh bo sot cap nhat cung thoi diem.
            const requestStarted = new Date(Date.now() - 1000);
            const toLocalDateTime = (date) => {
                const pad = (n) => String(n).padStart(2, "0");
                return `${date.getFullYear()}-${pad(date.getMonth()+1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
            };
            const url = cachedSyncAt
                ? `${API}/hoa-don/khach-hang/${khachHangId}/dong-bo?since=${encodeURIComponent(cachedSyncAt)}`
                : `${API}/hoa-don/khach-hang/${khachHangId}`;
            const response = await fetch(url);
            if (!response.ok) throw new Error("Không thể tải danh sách đơn hàng");
            const data = await response.json();
            const updates = Array.isArray(data) ? data : Array.isArray(data?.content) ? data.content : [];
            const byId = new Map(cachedOrders.map((item) => [String(getOrderId(item)), item]));
            updates.forEach((item) => byId.set(String(getOrderId(item)), item));
            let list = Array.from(byId.values()).filter((item) => getOrderId(item));

            // Yêu cầu hoàn hàng được lưu riêng với hóa đơn. Chỉ gắn nhãn
            // "Đã hoàn" khi yêu cầu tương ứng đã đạt trạng thái HOAN_TAT.
            try {
                const returnResponse = await fetch(`${API}/doi-tra/khach-hang/${khachHangId}`);
                if (returnResponse.ok) {
                    const returnRequests = await returnResponse.json();
                    const completedInvoiceIds = new Set(
                        (Array.isArray(returnRequests) ? returnRequests : [])
                            .filter((request) => normalizeStatus(request?.trangThai) === "HOAN_TAT")
                            .map((request) => String(request?.hoaDonId ?? request?.hoaDon?.id ?? ""))
                            .filter(Boolean)
                    );
                    list = list.map((item) => ({
                        ...item,
                        __daHoanHang: completedInvoiceIds.has(String(getOrderId(item))),
                    }));
                }
            } catch (returnSyncError) {
                console.warn("Không thể đồng bộ trạng thái hoàn hàng:", returnSyncError);
            }

            list.sort((a, b) => {
                const da = new Date(a?.ngayLap || a?.ngayTao || 0).getTime();
                const db = new Date(b?.ngayLap || b?.ngayTao || 0).getTime();
                return db - da;
            });
            setOrders(list);
            try { localStorage.setItem(cacheKey, JSON.stringify({ orders: list, syncAt: toLocalDateTime(requestStarted) })); } catch (storageError) {
                console.warn("Không thể lưu cache đơn hàng:", storageError);
            }
            if (keepSelected && selectedOrder) {
                const selectedId = getOrderId(selectedOrder);
                const fresh = list.find((item) => String(getOrderId(item)) === String(selectedId));
                if (fresh && showOrderDetail) await openOrder(fresh);
                else if (!fresh) { setSelectedOrder(null); setShowOrderDetail(false); }
            }
        } catch (err) {
            console.error("Lỗi tải đơn hàng:", err);
            // Co cache thi tiep tuc hien thi du lieu cu va thong bao dong bo that bai nhe.
            if (!cachedOrders.length) setError(err.message || "Không thể tải đơn hàng");
        } finally { setLoading(false); }
    };

    useEffect(() => { loadOrders(); }, [khachHangId]); // eslint-disable-line

    // Khách xác nhận đã nhận hàng -> mở khóa đánh giá sản phẩm
    const xacNhanDaNhan = async () => {
        const id = getOrderId(selectedOrder);
        if (!id || !khachHangId || dangXacNhanNhan) return;
        setDangXacNhanNhan(true);
        setDetailError("");
        try {
            const response = await fetch(`${API}/hoa-don/${id}/xac-nhan-nhan-hang?khachHangId=${khachHangId}`, { method: "PUT" });
            if (!response.ok) {
                let msg = "Không xác nhận được, vui lòng thử lại";
                try { msg = (await response.json())?.message || msg; } catch { /* giữ thông báo mặc định */ }
                throw new Error(msg);
            }
            setThongBaoNhan("Cảm ơn bạn! Giờ bạn có thể đánh giá các sản phẩm trong đơn hàng này.");
            await loadOrders(true);
        } catch (err) {
            setDetailError(err.message);
        } finally {
            setDangXacNhanNhan(false);
        }
    };

    // Chỉ đánh giá được khi đã nhận hàng (đơn giao: khách/hệ thống đã xác nhận; đơn tại quầy: đã thanh toán)
    const coTheDanhGia = (order) => {
        const key = normalizeStatus(order?.trangThai || order?.trangThaiDonHang || order?.trangThaiHoaDon);
        return (key === "DA_GIAO" && !!order?.ngayNhanHang) || key === "DA_THANH_TOAN";
    };

    // ⭐ PHÂN TRANG
    const totalPages = Math.max(1, Math.ceil(filteredOrders.length / itemsPerPage));
    const indexOfLastItem = currentPage * itemsPerPage;
    const indexOfFirstItem = indexOfLastItem - itemsPerPage;
    const currentItems = filteredOrders.slice(indexOfFirstItem, indexOfLastItem);

    // Tự động về trang 1 khi đổi bộ lọc/tìm kiếm
    useEffect(() => {
        setCurrentPage(1);
    }, [statusFilter, searchOrder]);
    const steps = [
        ["CHO_XAC_NHAN", "Chờ xác nhận"],
        ["DA_XAC_NHAN", "Đã xác nhận"],
        ["DANG_CHUAN_BI", "Đang chuẩn bị"],
        ["DANG_GIAO", "Đang giao"],
        ["DA_GIAO", "Đã giao"],
    ];

// Lấy thời gian thực tế của từng mốc trạng thái
    const getThoiGianTrangThai = (order, statusKey) => {
        const lichSu = Array.isArray(order?.__lichSu)
            ? order.__lichSu
            : [];

        // Tìm lịch sử đúng trạng thái
        const item = lichSu
            .filter((item) =>
                normalizeStatus(item?.trangThai || item?.tenTrangThai) === statusKey
            )
            .sort((a, b) =>
                new Date(a?.thoiGian || 0) - new Date(b?.thoiGian || 0)
            )[0];

        // Nếu chưa có lịch sử CHỜ XÁC NHẬN,
        // lấy thời gian tạo đơn hàng làm mốc ban đầu
        if (statusKey === "CHO_XAC_NHAN") {
            return item?.thoiGian ||
                order?.ngayLap ||
                order?.ngayTao ||
                null;
        }

        return item?.thoiGian || null;
    };


    return (
        <main className="order-history-page">
            <div className="container">
                <div className="order-history-heading">
                    <div>
                        <span className="section-kicker">FShop</span>
                        <h1>Đơn hàng của tôi</h1>
                        <p>Theo dõi trạng thái và xem lại chi tiết các đơn hàng bạn đã đặt.</p>
                    </div>
                    <button type="button" className="order-refresh-btn" onClick={() => loadOrders(true)} disabled={loading}>
                        ↻ {loading ? "Đang tải..." : "Làm mới"}
                    </button>
                </div>

                {loading && orders.length === 0 ? (
                    <div className="order-state-card">
                        <div className="order-loading-spinner" />
                        <h3>Đang tải đơn hàng...</h3>
                        <p>Vui lòng chờ một chút.</p>
                    </div>
                ) : error ? (
                    <div className="order-state-card order-error-card">
                        <div className="order-state-icon">!</div>
                        <h3>Không tải được đơn hàng</h3>
                        <p>{error}</p>
                        <button type="button" onClick={() => loadOrders()}>Thử lại</button>
                    </div>
                ) : orders.length === 0 ? (
                    <div className="order-state-card">
                        <div className="order-state-icon">📦</div>
                        <h3>Bạn chưa có đơn hàng nào</h3>
                        <p>Hãy chọn sản phẩm và đặt hàng, đơn hàng của bạn sẽ xuất hiện tại đây.</p>
                        <button type="button" onClick={() => setPage("products")}>Mua sắm ngay</button>
                    </div>
                ) : (
                    <>
                        {!showOrderDetail && (
                            <div
                                className="order-search-bar"
                                style={{
                                    display: "flex",
                                    alignItems: "center",
                                    gap: 12,
                                    width: "100%",
                                    boxSizing: "border-box",
                                    marginBottom: 18,
                                    padding: "12px 16px",
                                    background: "#fff",
                                    border: "1px solid #e5e7eb",
                                    borderRadius: 12,
                                }}
                            >
                                <span aria-hidden="true" style={{ fontSize: 22, color: "#777" }}>⌕</span>
                                <input
                                    type="search"
                                    aria-label="Tìm kiếm đơn hàng"
                                    placeholder="Tìm theo mã đơn hàng, tên khách hàng, số điện thoại hoặc trạng thái..."
                                    value={searchOrder}
                                    onChange={(event) => setSearchOrder(event.target.value)}
                                    style={{
                                        flex: 1,
                                        minWidth: 0,
                                        border: 0,
                                        outline: "none",
                                        background: "transparent",
                                        fontSize: 14,
                                    }}
                                />
                                {searchOrder && (
                                    <button
                                        type="button"
                                        onClick={() => setSearchOrder("")}
                                        aria-label="Xóa nội dung tìm kiếm"
                                        style={{ border: 0, background: "transparent", color: "#dc2626", cursor: "pointer" }}
                                    >
                                        Xóa
                                    </button>
                                )}
                            </div>
                        )}

                        {!showOrderDetail && (
                            <div className="order-status-filters" role="group" aria-label="Lọc trạng thái đơn hàng">
                                {statusFilters.map(([key, label]) => {
                                    const count = key === "ALL"
                                        ? orders.length
                                        : orders.filter((order) =>
                                            getStatusKey(order) === key
                                        ).length;
                                    return (
                                        <button type="button" key={key}
                                                className={`order-filter-chip ${statusFilter === key ? "active" : ""}`}
                                                onClick={() => setStatusFilter(key)}>
                                            {label}<span>{count}</span>
                                        </button>
                                    );
                                })}
                            </div>
                        )}

                        <div className={`order-history-layout ${showOrderDetail ? "showing-detail" : "list-only"}`}>
                            {!showOrderDetail && (
                                <section className="order-list">
                                    {filteredOrders.length ? (
                                        currentItems.map((order) => {                                            const status = getStatus(order);
                                            const selected = String(getOrderId(selectedOrder)) === String(getOrderId(order));
                                            return (
                                                <button type="button" key={getOrderId(order) || getOrderCode(order)}
                                                        className={`order-card ${selected ? "selected" : ""}`}
                                                        onClick={() => openOrder(order)}>
                                                    <div className="order-card-top">
                                                        <div>
                                                            <span className="order-code">{getOrderCode(order)}</span>
                                                            <span className="order-date">{formatDate(order.ngayLap || order.ngayTao)}</span>
                                                        </div>
                                                        <span className={`order-status-badge ${status.className}`}>{status.label}</span>
                                                    </div>
                                                    <div className="order-card-bottom">
                                                        <strong>{formatGia(getTotal(order))}</strong>
                                                        <span>Xem chi tiết →</span>
                                                    </div>
                                                </button>
                                            );
                                        })
                                    ) : (
                                        <div className="order-filter-empty">Không có đơn hàng ở trạng thái này.</div>
                                    )}
                                </section>
                            )}

                            {showOrderDetail && selectedOrder && (
                                <section className="order-detail-card">
                                    <button type="button" className="order-back-btn"
                                            onClick={() => { setShowOrderDetail(false); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                                        ← Quay lại danh sách đơn hàng
                                    </button>
                                    {!selectedOrder ? (
                                        <div className="order-detail-empty">
                                            <div>📋</div>
                                            <h3>Chọn một đơn hàng</h3>
                                            <p>Chọn đơn hàng bên trái để xem tiến trình và chi tiết.</p>
                                        </div>
                                    ) : (
                                        <>
                                            <div className="order-detail-header">
                                                <div>
                                                    <span className="section-kicker">Chi tiết đơn hàng</span>
                                                    <h2>{getOrderCode(selectedOrder)}</h2>
                                                    <p>Đặt lúc {formatDate(selectedOrder.ngayLap || selectedOrder.ngayTao)}</p>
                                                </div>
                                                <span className={`order-status-badge ${getStatus(selectedOrder).className}`}>
                                                    {getStatus(selectedOrder).label}
                                                </span>
                                            </div>

                                            {detailError && <div className="order-inline-error">{detailError}</div>}


                                            <div className={`order-progress ${getStatus(selectedOrder).className}`}>
                                                {steps.map(([key, label], index) => {
                                                    const currentStep = getStatus(selectedOrder).step;
                                                    const done = currentStep > index + 1;
                                                    const current = currentStep === index + 1;

                                                    // Lấy ngày giờ từ lịch sử hóa đơn
                                                    const thoiGian = getThoiGianTrangThai(selectedOrder, key);

                                                    return (
                                                        <div
                                                            className={`order-step ${done ? "done" : ""} ${current ? "current" : ""}`}
                                                            key={key}
                                                        >
                <span className="order-step-dot">
                    {done ? "✓" : index + 1}
                </span>

                                                            <span>{label}</span>

                                                            {thoiGian && (
                                                                <small style={{
                                                                    display: "block",
                                                                    marginTop: 6,
                                                                    fontSize: 11,
                                                                    color: "#777",
                                                                    whiteSpace: "nowrap",
                                                                    fontWeight: 400
                                                                }}>
                                                                    {formatDate(thoiGian)}
                                                                </small>
                                                            )}
                                                        </div>
                                                    );
                                                })}
                                            </div>


                                            {getStatus(selectedOrder).className === "delivered" && (
                                                <div className="order-received-box" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap", margin: "18px 0 6px", padding: "12px 16px", borderRadius: 10, background: selectedOrder.ngayNhanHang ? "#ecfdf3" : "#fff7ed", border: `1px solid ${selectedOrder.ngayNhanHang ? "#abefc6" : "#fed7aa"}` }}>
                                                    {selectedOrder.ngayNhanHang ? (
                                                        <span>✓ Đã xác nhận nhận hàng lúc {formatDate(selectedOrder.ngayNhanHang)}. Bạn có thể đánh giá sản phẩm bên dưới.</span>
                                                    ) : (
                                                        <>
                                                            <span>Bạn đã nhận được hàng chưa? Xác nhận để đánh giá sản phẩm (đơn sẽ tự xác nhận sau 7 ngày).</span>
                                                            <button
                                                                type="button"
                                                                onClick={xacNhanDaNhan}
                                                                disabled={dangXacNhanNhan}
                                                                style={{ border: "none", borderRadius: 10, padding: "10px 18px", background: "#16a34a", color: "#fff", fontWeight: 700, cursor: dangXacNhanNhan ? "wait" : "pointer", opacity: dangXacNhanNhan ? 0.7 : 1 }}
                                                            >
                                                                {dangXacNhanNhan ? "Đang xác nhận..." : "✓ Đã nhận được hàng"}
                                                            </button>
                                                        </>
                                                    )}
                                                </div>
                                            )}
                                            {thongBaoNhan && <div className="order-inline-error" style={{ background: "#ecfdf3", color: "#067647", borderColor: "#abefc6" }}>{thongBaoNhan}</div>}

                                            {getStatus(selectedOrder).className === "delivered" && (
                                                <div style={{ display: "flex", justifyContent: "flex-end", margin: "18px 0 6px" }}>
                                                    <button
                                                        type="button"
                                                        onClick={() => onRequestReturn?.(selectedOrder)}
                                                        style={{
                                                            display: "inline-flex",
                                                            alignItems: "center",
                                                            gap: 8,
                                                            border: "1px solid #2563eb",
                                                            borderRadius: 10,
                                                            padding: "11px 18px",
                                                            background: "#2563eb",
                                                            color: "#fff",
                                                            fontWeight: 700,
                                                            cursor: "pointer",
                                                            boxShadow: "0 4px 12px rgba(37, 99, 235, 0.16)",
                                                        }}
                                                    >
                                                        ↩ Yêu cầu trả hàng
                                                    </button>
                                                </div>
                                            )}

                                            {getStatus(selectedOrder).className === "cancelled" && (
                                                <div className="order-cancel-note">
                                                    Đơn hàng đã được hủy. Nếu cần hỗ trợ, vui lòng liên hệ cửa hàng.
                                                </div>
                                            )}

                                            <div className="order-info-grid">
                                                <div><span>Người nhận</span><strong>{selectedOrder.khachHang?.hoTen || "Chưa cập nhật"}</strong></div>
                                                <div><span>Số điện thoại</span><strong>{selectedOrder.khachHang?.soDienThoai || "Chưa cập nhật"}</strong></div>
                                                <div>
                                                    <span>Địa chỉ</span>
                                                    <strong>
                                                        {selectedOrder.diaChi?.diaChi || selectedOrder.diaChi?.diaChiChiTiet ||
                                                            selectedOrder.diaChi?.chiTiet || selectedOrder.ghiChu || "Địa chỉ giao hàng đã lưu"}
                                                    </strong>
                                                </div>
                                                <div>
                                                    <span>Phương thức thanh toán</span>
                                                    <strong>
                                                        {selectedOrder.phuongThucThanhToan || selectedOrder.thanhToan?.phuongThucThanhToan ||
                                                            selectedOrder.thanhToan?.phuongThuc || selectedOrder.loaiHoaDon || "Chưa cập nhật"}
                                                    </strong>
                                                </div>
                                                <div>
                                                    <span>Voucher</span>
                                                    <strong>
                                                        {getVoucherCode(selectedOrder)}
                                                    </strong>
                                                </div>
                                            </div>

                                            {/* TRẠNG THÁI THANH TOÁN */}
                                            <div
                                                className="order-payment-box"
                                                style={{
                                                    marginTop: 18,
                                                    padding: "18px 20px",
                                                    borderRadius: 12,
                                                    border: "1px solid #e5e7eb",
                                                    background: "#fff",
                                                }}
                                            >
                                                {(() => {
                                                    const payment = selectedOrder.__thanhToan;
                                                    const paymentStatus = normalizeStatus(payment?.trangThai);
                                                    // Đơn đã hoàn tất (DA_THANH_TOAN) thì chắc chắn đã thu tiền, kể cả dữ liệu cũ chưa đồng bộ
                                                    const donHoanTat = normalizeStatus(selectedOrder?.trangThai) === "DA_THANH_TOAN";
                                                    const daThanhToan = paymentStatus === "DA_THANH_TOAN" || donHoanTat;
                                                    const daHuy = !daThanhToan && (paymentStatus === "DA_HUY" || paymentStatus === "THAT_BAI");
                                                    const laTienMat = normalizeStatus(payment?.phuongThuc) === "TIEN_MAT";

                                                    const badgeStyle = daThanhToan
                                                        ? { color: "#15803d", background: "#dcfce7", label: "✓ Đã thanh toán" }
                                                        : daHuy
                                                            ? { color: "#b91c1c", background: "#fee2e2", label: "Đã hủy / thất bại" }
                                                            : { color: "#b45309", background: "#fef3c7", label: payment ? (laTienMat ? "Thanh toán khi nhận hàng" : "Đang chờ thanh toán") : "Chưa có dữ liệu thanh toán" };

                                                    return (
                                                        <>
                                                            <div style={{
                                                                display: "flex",
                                                                justifyContent: "space-between",
                                                                alignItems: "center",
                                                                flexWrap: "wrap",
                                                                gap: 10,
                                                            }}>
                                                                <div>
                                                                    <strong style={{ fontSize: 15 }}>Trạng thái thanh toán</strong>
                                                                    <p style={{ margin: "6px 0 0", color: "#777", fontSize: 13 }}>
                                                                        {payment?.phuongThuc || payment?.phuongThucThanhToan ||
                                                                            selectedOrder.phuongThucThanhToan || "Chưa cập nhật"}
                                                                    </p>
                                                                </div>
                                                                <span style={{
                                                                    padding: "8px 14px",
                                                                    borderRadius: 20,
                                                                    fontSize: 13,
                                                                    fontWeight: 700,
                                                                    color: badgeStyle.color,
                                                                    background: badgeStyle.background,
                                                                }}>
                                                                    {badgeStyle.label}
                                                                </span>
                                                            </div>

                                                            {payment?.maGiaoDich && (
                                                                <div style={{ marginTop: 12, fontSize: 13, color: "#555" }}>
                                                                    Mã giao dịch: <strong>{payment.maGiaoDich}</strong>
                                                                </div>
                                                            )}

                                                            {payment?.ngayThanhToan && (
                                                                <div style={{ marginTop: 6, fontSize: 13, color: "#555" }}>
                                                                    Thời gian thanh toán: <strong>{formatDate(payment.ngayThanhToan)}</strong>
                                                                </div>
                                                            )}

                                                            {!daThanhToan && paymentStatus === "CHO_THANH_TOAN" && (
                                                                <p style={{ margin: "12px 0 0", fontSize: 12, color: "#888" }}>
                                                                    {laTienMat
                                                                        ? "Bạn thanh toán bằng tiền mặt cho nhân viên giao hàng khi nhận hàng. Trạng thái sẽ chuyển thành \"Đã thanh toán\" sau khi cửa hàng xác nhận đã thu tiền."
                                                                        : "Hệ thống đang chờ xác nhận từ SePay. Trạng thái sẽ tự động cập nhật khi nhận được xác nhận thanh toán."}
                                                                </p>
                                                            )}
                                                        </>
                                                    );
                                                })()}
                                            </div>

                                            <div className="order-section-block">
                                                <div className="order-section-title">
                                                    <h3>Sản phẩm</h3>
                                                    {detailLoading && <span>Đang tải...</span>}
                                                </div>
                                                {selectedOrder.__chiTiet?.length ? (
                                                    <div className="order-item-list">
                                                        {selectedOrder.__chiTiet.map((item, index) => {
                                                            const spct = item?.sanPhamChiTiet || {};
                                                            const sp = spct?.sanPham || {};
                                                            const size = spct?.kichCo?.tenKichCo || spct?.kichCo?.ten || spct?.kichCo?.size;
                                                            const color = spct?.mauSac?.tenMauSac || spct?.mauSac?.tenMau || spct?.mauSac?.ten;
                                                            const daDanhGia = (selectedOrder.__danhGia || []).find((r) => String(r.chiTietHoaDonId) === String(item?.id));
                                                            const duocDanhGia = coTheDanhGia(selectedOrder);
                                                            return (
                                                                <div className="order-item-row" key={item?.id || index}>
                                                                    <div className="order-item-image">
                                                                        {sp?.hinhAnh ? <img src={anhUrl(sp.hinhAnh)} alt={sp.tenSanPham || "Sản phẩm"} onError={anhLoi} /> : <span>👟</span>}
                                                                    </div>
                                                                    <div className="order-item-main">
                                                                        <strong>{sp?.tenSanPham || spct?.maSku || "Sản phẩm"}</strong>
                                                                        <span>
                                                                            {[size && `Size ${size}`, color && `Màu ${color}`].filter(Boolean).join(" · ") || "Chi tiết sản phẩm"}
                                                                        </span>
                                                                        <small>x{item?.soLuong || 0}</small>
                                                                        {daDanhGia ? (
                                                                            <span style={{ color: "#16a34a", fontWeight: 600, fontSize: 13 }}>
                                                                                ★ Đã đánh giá {daDanhGia.soSao}/5{daDanhGia.phanHoi ? " · FShop đã phản hồi" : ""}
                                                                            </span>
                                                                        ) : duocDanhGia ? (
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => setReviewItem(item)}
                                                                                style={{ alignSelf: "flex-start", marginTop: 6, border: "1px solid #c94f3f", borderRadius: 8, padding: "6px 14px", background: "#fff", color: "#c94f3f", fontWeight: 700, cursor: "pointer" }}
                                                                            >
                                                                                ★ Đánh giá
                                                                            </button>
                                                                        ) : null}
                                                                    </div>
                                                                    <strong>
                                                                        {formatGia(item?.thanhTien ?? Number(item?.donGia || 0) * Number(item?.soLuong || 0))}
                                                                    </strong>
                                                                </div>
                                                            );
                                                        })}
                                                    </div>
                                                ) : (
                                                    <p className="order-muted">Chưa có dữ liệu chi tiết sản phẩm.</p>
                                                )}
                                            </div>

                                            <div className="order-total-box">
                                                <div><span>Tiền hàng</span><strong>{formatGia(selectedOrder.tongTienHang || 0)}</strong></div>
                                                <div>
                                                    <span>Voucher áp dụng</span>
                                                    <strong>
                                                        {getVoucherCode(selectedOrder)}
                                                    </strong>
                                                </div>
                                                <div><span>Giảm giá</span><strong>-{formatGia(selectedOrder.tienGiam || 0)}</strong></div>
                                                <div><span>Phí vận chuyển</span><strong>{formatGia(selectedOrder.phiVanChuyen || 0)}</strong></div>
                                                <div className="grand">
                                                    <span>Tổng thanh toán</span>
                                                    <strong>{formatGia(getTotal(selectedOrder))}</strong>
                                                </div>
                                            </div>

                                            {selectedOrder.__lichSu?.length > 0 && (
                                                <div className="order-section-block order-history-log">
                                                    <div className="order-section-title">
                                                        <h3>Lịch sử trạng thái</h3>
                                                    </div>
                                                    <div className="order-log-list">
                                                        {[...selectedOrder.__lichSu]
                                                            .sort((a, b) => new Date(b?.thoiGian || 0) - new Date(a?.thoiGian || 0))
                                                            .map((item, index) => (
                                                                <div className="order-log-item" key={item?.id || index}>
                                                                    <strong>{item?.trangThai || item?.tenTrangThai || "Cập nhật trạng thái"}</strong>
                                                                    <span>{formatDate(item?.thoiGian || item?.ngayTao)}</span>
                                                                    {item?.ghiChu && <p>{item.ghiChu}</p>}
                                                                </div>
                                                            ))}
                                                    </div>
                                                </div>
                                            )}
                                        </>
                                    )}
                                </section>
                            )}
                        </div>
                        {/* ⭐ THANH PHÂN TRANG */}
                        {totalPages > 1 && (
                            <div style={{ display: "flex", justifyContent: "center", alignItems: "center", gap: "8px", marginTop: "30px", marginBottom: "20px" }}>
                                <button type="button" onClick={() => setCurrentPage((p) => Math.max(1, p - 1))} disabled={currentPage === 1} style={{ padding: "8px 16px", border: "1px solid #ddd", borderRadius: "8px", background: "#fff", cursor: currentPage === 1 ? "not-allowed" : "pointer", opacity: currentPage === 1 ? 0.5 : 1, fontWeight: 600 }}>← Trước</button>
                                {Array.from({ length: totalPages }, (_, i) => i + 1).map((page) => (
                                    <button key={page} type="button" onClick={() => setCurrentPage(page)} style={{ width: "40px", height: "40px", border: "none", borderRadius: "8px", background: currentPage === page ? "#c94f3f" : "transparent", color: currentPage === page ? "#fff" : "#555", fontWeight: 600, cursor: "pointer", transition: "all 0.2s" }}>{page}</button>
                                ))}
                                <button type="button" onClick={() => setCurrentPage((p) => Math.min(totalPages, p + 1))} disabled={currentPage === totalPages} style={{ padding: "8px 16px", border: "1px solid #ddd", borderRadius: "8px", background: "#fff", cursor: currentPage === totalPages ? "not-allowed" : "pointer", opacity: currentPage === totalPages ? 0.5 : 1, fontWeight: 600 }}>Sau →</button>
                            </div>
                        )}
                    </>
                )}
            </div>
            {reviewItem && selectedOrder && (
                <ReviewModal
                    item={reviewItem}
                    orderCode={getOrderCode(selectedOrder)}
                    khachHangId={khachHangId}
                    onClose={() => setReviewItem(null)}
                    onSubmitted={async () => {
                        setReviewItem(null);
                        await openOrder(selectedOrder);
                    }}
                />
            )}
        </main>
    );
}

function Footer({ setPage }) {
    return (
        <footer className="footer">
            <div className="container footer-grid">
                <div className="footer-company">
                    <div className="footer-logo">
                        <div className="logo-box">F</div>
                        <div>
                            <div className="logo-name">FShop</div>
                            <div className="logo-sub">Giày nam chính hãng</div>
                        </div>
                    </div>
                    <p>FShop - Shop giày nam uy tín, chất lượng, giá tốt. Đồng hành cùng phong cách của bạn.</p>
                    <div className="socials"><span>f</span><span>◎</span><span>▶</span><span>♪</span></div>
                </div>
                <div className="footer-column">
                    <h4>VỀ FSHOP</h4>
                    <a>Giới thiệu</a><a>Chính sách mua hàng</a><a>Chính sách hoàn hàng</a>
                    <a onClick={() => { setPage("contact"); window.scrollTo({ top: 0, behavior: "smooth" }); }} style={{ cursor: "pointer" }}>Liên hệ</a>
                </div>
                <div className="footer-column">
                    <h4>HỖ TRỢ</h4>
                    <a>Hướng dẫn mua hàng</a><a>Thanh toán</a><a>Vận chuyển</a><a>Bảo hành</a>
                </div>
                <div className="footer-column">
                    <h4>LIÊN HỆ</h4>
                    <p>☎ 0123 456 789</p><p>✉ support@fshop.vn</p><p>📍 Việt Nam</p>
                </div>
                <div className="footer-column newsletter">
                    <h4>ĐĂNG KÝ NHẬN TIN</h4>
                    <p>Nhận thông tin khuyến mãi mới nhất</p>
                    <div className="newsletter-box">
                        <input type="email" placeholder="Nhập email của bạn" />
                        <button>→</button>
                    </div>
                </div>
            </div>
            <div className="footer-bottom">
                <div className="container footer-bottom-inner">
                    <span>© 2026 FShop. All rights reserved.</span>
                    <span>Thanh toán: VISA · MASTER · NAPAS</span>
                </div>
            </div>
        </footer>
    );
}

function SizeGuideModal({ onClose }) {
    const sizeChart = [
        { vn: "35", us: "4.5", uk: "3.5", cm: "22.0" },
        { vn: "36", us: "5.5", uk: "4.0", cm: "22.5" },
        { vn: "37", us: "6.5", uk: "5.0", cm: "23.5" },
        { vn: "38", us: "7.5", uk: "6.0", cm: "24.0" },
        { vn: "39", us: "8.5", uk: "6.5", cm: "24.5" },
        { vn: "40", us: "9.0", uk: "7.0", cm: "25.0" },
        { vn: "41", us: "9.5", uk: "7.5", cm: "25.5" },
        { vn: "42", us: "10.0", uk: "8.0", cm: "26.5" },
        { vn: "43", us: "10.5", uk: "8.5", cm: "27.0" },
        { vn: "44", us: "11.5", uk: "9.5", cm: "27.5" },
        { vn: "45", us: "12.5", uk: "10.5", cm: "28.5" },
    ];
    return (
        <div className="size-guide-backdrop" onClick={onClose}>
            <div className="size-guide-modal" onClick={(e) => e.stopPropagation()}>
                <div className="size-guide-head">
                    <div>
                        <span className="section-label" style={{ color: "#e5502d" }}>HƯỚNG DẪN</span>
                        <h2>📏 Chọn size giày chính xác</h2>
                    </div>
                    <button type="button" className="size-guide-close" onClick={onClose}>×</button>
                </div>
                <div className="size-guide-steps">
                    <h3>Cách đo chiều dài bàn chân</h3>
                    <ol>
                        <li>Đặt chân lên tờ giấy A4, gót chân sát mép tường.</li>
                        <li>Dùng bút đánh dấu điểm đầu ngón chân dài nhất.</li>
                        <li>Đo khoảng cách từ gót đến điểm đánh dấu (cm).</li>
                        <li>Đối chiếu với bảng size bên dưới để chọn đúng.</li>
                    </ol>
                    <div className="size-guide-tip">
                        💡 <strong>Mẹo:</strong> Nên đo vào buổi chiều tối — lúc bàn chân to nhất để chọn size chính xác. Nếu chân dài giữa 2 size, nên chọn size lớn hơn.
                    </div>
                </div>
                <div className="size-guide-table-wrap">
                    <table className="size-guide-table">
                        <thead>
                        <tr>
                            <th>Size VN</th><th>US</th><th>UK</th><th>Dài chân (cm)</th>
                        </tr>
                        </thead>
                        <tbody>
                        {sizeChart.map((r) => (
                            <tr key={r.vn}>
                                <td><strong>{r.vn}</strong></td>
                                <td>{r.us}</td>
                                <td>{r.uk}</td>
                                <td><strong style={{ color: "#e5502d" }}>{r.cm}</strong></td>
                            </tr>
                        ))}
                        </tbody>
                    </table>
                </div>
                <div className="size-guide-footer">
                    <button type="button" className="size-guide-btn-close" onClick={onClose}>Đã hiểu</button>
                </div>
            </div>
        </div>
    );
}

// Cắt viền trống có sẵn trong file ảnh sản phẩm để giày vừa khít ô hiển thị.
const ANH_CAN_CAT = ".product-image img, .detail-main-image img, .thumbnail img, .order-item-image img, .cart-product img, img.cartx-thumb, img.checkout-summary-product-image, img.anh-san-pham";
const anhDaCat = new Map();

function catVienAnh(img) {
    const src = img.getAttribute("src");
    if (!src || src.startsWith("data:") || !img.matches(ANH_CAN_CAT) || !img.naturalWidth) return;
    if (anhDaCat.has(src)) { img.src = anhDaCat.get(src); return; }
    try {
        const tiLe = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.round(img.naturalWidth * tiLe), h = Math.round(img.naturalHeight * tiLe);
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        ctx.drawImage(img, 0, 0, w, h);
        const d = ctx.getImageData(0, 0, w, h).data;
        // Điểm khác màu góc trên trái (kể cả độ trong suốt) được coi là nội dung ảnh
        let x1 = w, y1 = h, x2 = -1, y2 = -1;
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const i = (y * w + x) * 4;
                if ([0, 1, 2, 3].some(k => Math.abs(d[i + k] - d[k]) > 8)) {
                    x1 = Math.min(x1, x); x2 = Math.max(x2, x);
                    y1 = Math.min(y1, y); y2 = Math.max(y2, y);
                }
            }
        }
        const cw = x2 - x1 + 1, ch = y2 - y1 + 1;
        if (x2 < 0 || (cw === w && ch === h)) return;
        const moi = document.createElement("canvas");
        moi.width = cw;
        moi.height = ch;
        moi.getContext("2d").drawImage(canvas, x1, y1, cw, ch, 0, 0, cw, ch);
        const url = moi.toDataURL("image/webp", 0.92);
        anhDaCat.set(src, url);
        img.src = url;
    } catch {
        // Ảnh khác domain không cho đọc điểm ảnh: giữ nguyên
    }
}

function App() {
    useEffect(() => {
        const khiTaiAnh = (e) => { if (e.target instanceof HTMLImageElement) catVienAnh(e.target); };
        document.addEventListener("load", khiTaiAnh, true);
        Array.from(document.images).filter(i => i.complete).forEach(catVienAnh);
        return () => document.removeEventListener("load", khiTaiAnh, true);
    }, []);

    return (
        <Suspense fallback={<div className="page-loading" style={{ padding: 40, textAlign: "center" }}>Đang tải…</div>}>
            <AppInner />
        </Suspense>
    );
}

export default App;