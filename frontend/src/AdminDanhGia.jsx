import { useCallback, useEffect, useRef, useState } from "react";
import { anhUrl } from "./CatalogCrud";
import { CompactPager } from "./HoaDonShared";
import { TOI_DA_TU, TOI_DA_KY_TU, catTu, demTu, vuotGioiHan } from "./textLimit";
import "./AdminDanhGia.css";

const API = "http://localhost:8080/api";
const SO_DONG_MOI_TRANG = 10;

const TRANG_THAI_LOC = [
    { value: "ALL", label: "Tất cả trạng thái" },
    { value: "HIEN", label: "Đang hiển thị" },
    { value: "AN", label: "Đang ẩn" },
];

function formatNgay(value) {
    if (!value) return "";
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return String(value);
    return d.toLocaleString("vi-VN", {
        day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
    });
}

async function docLoi(res, macDinh) {
    try {
        const data = await res.json();
        return data?.message || macDinh;
    } catch {
        return macDinh;
    }
}

function Sao({ value, size = 16 }) {
    return (
        <span className="adg-stars" style={{ fontSize: size }} role="img" aria-label={`${value} trên 5 sao`}>
            {[1, 2, 3, 4, 5].map((i) => (
                <span key={i} className={i <= Math.round(value) ? "on" : ""}>★</span>
            ))}
        </span>
    );
}

function TheDanhGia({ item, onDoiTrangThai, onPhanHoi, onSaoChep, choPhepAn }) {
    const [moPhanHoi, setMoPhanHoi] = useState(false);
    const [noiDungPH, setNoiDungPH] = useState(item.phanHoi || "");
    const [dangLuu, setDangLuu] = useState(false);
    const [anhLon, setAnhLon] = useState("");

    const an = item.trangThai === "AN";
    const sdt = item.soDienThoai || "";
    const sdtDon = item.soDienThoaiDonHang || "";

    const soTu = demTu(noiDungPH);
    const quaGioiHan = vuotGioiHan(noiDungPH);

    const guiPhanHoi = async () => {
        if (!noiDungPH.trim() || quaGioiHan) return;
        setDangLuu(true);
        const ok = await onPhanHoi(item.id, noiDungPH.trim());
        setDangLuu(false);
        if (ok) setMoPhanHoi(false);
    };

    return (
        <article className={`adg-card ${an ? "is-hidden" : ""}`}>
            <div className="adg-main">
                <header className="adg-product">
                    <div className="adg-thumb">
                        {item.hinhAnhSanPham ? <img src={anhUrl(item.hinhAnhSanPham)} alt={item.tenSanPham} /> : <span>👟</span>}
                    </div>
                    <div className="adg-product-info">
                        <strong title={item.tenSanPham}>{item.tenSanPham}</strong>
                        <small>
                            Mã SP: {item.maSanPham}
                            {item.phanLoai ? ` · ${item.phanLoai}` : ""}
                        </small>
                    </div>
                    {an && <span className="adg-badge hidden">Đang ẩn</span>}
                </header>

                <div className="adg-rating-row">
                    <Sao value={item.soSao} />
                    <b>{item.soSao}/5</b>
                    <span className="adg-date">{formatNgay(item.ngayTao)}</span>
                </div>

                <p className={`adg-content ${item.noiDung ? "" : "empty"}`}>
                    {item.noiDung || "Khách chỉ chấm sao, không để lại nội dung."}
                </p>

                {item.hinhAnh?.length > 0 && (
                    <div className="adg-photos">
                        {item.hinhAnh.map((url) => (
                            <button type="button" key={url} onClick={() => setAnhLon(anhUrl(url))} aria-label="Xem ảnh lớn">
                                <img src={anhUrl(url)} alt="Ảnh đánh giá" />
                            </button>
                        ))}
                    </div>
                )}

                {item.phanHoi && !moPhanHoi && (
                    <div className="adg-reply">
                        <b>Phản hồi của shop</b>
                        <p>{item.phanHoi}</p>
                        <small>{formatNgay(item.ngayPhanHoi)}</small>
                    </div>
                )}

                {moPhanHoi && (
                    <div className="adg-reply-form">
                        <textarea
                            value={noiDungPH}
                            onChange={(e) => {
                                const v = e.target.value;
                                // Gõ/dán quá 150 ký tự thì tự cắt, không cho vượt giới hạn
                                setNoiDungPH(vuotGioiHan(v) ? catTu(v, TOI_DA_TU) : v);
                            }}
                            placeholder="Nhập nội dung phản hồi khách hàng..."
                            rows={3}
                            autoFocus
                        />
                        <div className={`adg-word-count ${soTu >= TOI_DA_KY_TU ? "full" : ""}`}>
                            {noiDungPH.length}/{TOI_DA_KY_TU} ký tự
                        </div>
                        <div className="adg-reply-actions">
                            <button type="button" className="adg-btn" onClick={() => setMoPhanHoi(false)} disabled={dangLuu}>Hủy</button>
                            <button type="button" className="adg-btn primary" onClick={guiPhanHoi} disabled={dangLuu || !noiDungPH.trim() || quaGioiHan}>
                                {dangLuu ? "Đang lưu..." : "Gửi phản hồi"}
                            </button>
                        </div>
                    </div>
                )}

                <footer className="adg-actions">
                    {!moPhanHoi && (
                        <button type="button" className="adg-btn" onClick={() => setMoPhanHoi(true)}>
                            {item.phanHoi ? "Sửa phản hồi" : "Phản hồi"}
                        </button>
                    )}
                    {choPhepAn && (
                        <button type="button" className="adg-btn" onClick={() => onDoiTrangThai(item.id, an)}>
                            {an ? "Hiện đánh giá" : "Ẩn đánh giá"}
                        </button>
                    )}
                </footer>
            </div>

            {/* Thông tin tài khoản để liên hệ lại khách */}
            <aside className="adg-contact" aria-label="Thông tin liên hệ khách hàng">
                <h4>Liên hệ khách hàng</h4>
                <dl>
                    <div>
                        <dt>Họ tên</dt>
                        <dd>{item.tenKhachHang || "—"}</dd>
                    </div>
                    <div>
                        <dt>Số điện thoại</dt>
                        <dd>
                            {sdt ? <a href={`tel:${sdt}`}>{sdt}</a> : <span className="muted">Chưa có SĐT</span>}
                        </dd>
                    </div>
                    {sdtDon && sdtDon !== sdt && (
                        <div>
                            <dt>SĐT trên đơn{item.tenNguoiNhan ? ` (${item.tenNguoiNhan})` : ""}</dt>
                            <dd><a href={`tel:${sdtDon}`}>{sdtDon}</a></dd>
                        </div>
                    )}
                    <div>
                        <dt>Tài khoản</dt>
                        <dd>
                            {item.tenDangNhap || "—"}
                            {item.trangThaiTaiKhoan && item.trangThaiTaiKhoan !== "HOAT_DONG" && (
                                <span className="adg-badge warn">{item.trangThaiTaiKhoan}</span>
                            )}
                        </dd>
                    </div>
                    <div>
                        <dt>ID khách hàng / tài khoản</dt>
                        <dd>#{item.khachHangId ?? "—"} / #{item.taiKhoanId ?? "—"}</dd>
                    </div>
                    <div>
                        <dt>Đơn hàng đã mua</dt>
                        <dd>{item.maHoaDon}</dd>
                    </div>
                </dl>
                <div className="adg-contact-actions">
                    {sdt && <a className="adg-btn primary" href={`tel:${sdt}`}>Gọi</a>}
                    {sdt && (
                        <button type="button" className="adg-btn" onClick={() => onSaoChep(sdt)}>
                            Sao chép SĐT
                        </button>
                    )}
                </div>
            </aside>

            {anhLon && (
                <div className="adg-lightbox" role="dialog" aria-modal="true" onClick={() => setAnhLon("")}>
                    <img src={anhLon} alt="Ảnh đánh giá phóng to" />
                    <button type="button" aria-label="Đóng" onClick={() => setAnhLon("")}>✕</button>
                </div>
            )}
        </article>
    );
}

// vaiTro = "NHAN_VIEN": nhân viên xem + phản hồi khách; chỉ admin mới được ẩn/hiện đánh giá.
export default function AdminDanhGia({ vaiTro = "ADMIN" }) {
    const choPhepAn = vaiTro !== "NHAN_VIEN";
    const [data, setData] = useState(null);
    const [dangTai, setDangTai] = useState(true);
    const [loi, setLoi] = useState("");
    const [thongBao, setThongBao] = useState("");

    const [soSao, setSoSao] = useState(0); // 0 = tất cả
    const [trangThai, setTrangThai] = useState("ALL");
    const [tuKhoa, setTuKhoa] = useState("");
    const [tuKhoaDaGo, setTuKhoaDaGo] = useState("");
    const [trang, setTrang] = useState(1);

    const reqId = useRef(0);
    const timerTb = useRef(null);

    const hienThongBao = useCallback((msg) => {
        setThongBao(msg);
        clearTimeout(timerTb.current);
        timerTb.current = setTimeout(() => setThongBao(""), 2800);
    }, []);

    useEffect(() => () => clearTimeout(timerTb.current), []);

    // Chờ người dùng gõ xong mới tìm
    useEffect(() => {
        const t = setTimeout(() => setTuKhoaDaGo(tuKhoa.trim()), 300);
        return () => clearTimeout(t);
    }, [tuKhoa]);

    const tai = useCallback(async (yen = false) => {
        const id = ++reqId.current;
        if (!yen) setDangTai(true);
        try {
            const params = new URLSearchParams();
            if (soSao) params.set("soSao", String(soSao));
            if (trangThai !== "ALL") params.set("trangThai", trangThai);
            if (tuKhoaDaGo) params.set("keyword", tuKhoaDaGo);
            params.set("trang", String(trang));
            params.set("kichThuoc", String(SO_DONG_MOI_TRANG));
            const res = await fetch(`${API}/danh-gia/admin?${params.toString()}`);
            if (!res.ok) throw new Error(await docLoi(res, "Không tải được danh sách đánh giá"));
            const json = await res.json();
            if (id !== reqId.current) return; // đã có yêu cầu mới hơn
            setData(json);
            // Trang hiện tại không còn dữ liệu (vd. vừa ẩn mục cuối của trang) -> máy chủ trả về trang gần nhất
            if (json.trang && json.trang !== trang) setTrang(json.trang);
            setLoi("");
        } catch (e) {
            if (id !== reqId.current) return;
            setLoi(e.message || "Không kết nối được máy chủ");
        } finally {
            if (id === reqId.current) setDangTai(false);
        }
    }, [soSao, trangThai, tuKhoaDaGo, trang]);

    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect
        tai();
    }, [tai]);

    const doiTrangThai = async (id, dangAn) => {
        try {
            const res = await fetch(`${API}/danh-gia/${id}/hien-thi?hien=${dangAn ? "true" : "false"}`, { method: "PUT" });
            if (!res.ok) throw new Error(await docLoi(res, "Không đổi được trạng thái"));
            hienThongBao(dangAn ? "Đã hiện đánh giá" : "Đã ẩn đánh giá");
            tai(true);
        } catch (e) {
            hienThongBao(e.message);
        }
    };

    const guiPhanHoi = async (id, noiDung) => {
        try {
            const res = await fetch(`${API}/danh-gia/${id}/phan-hoi`, {
                method: "PUT",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ noiDung }),
            });
            if (!res.ok) throw new Error(await docLoi(res, "Không gửi được phản hồi"));
            hienThongBao("Đã lưu phản hồi");
            await tai(true);
            return true;
        } catch (e) {
            hienThongBao(e.message);
            return false;
        }
    };

    const saoChepSdt = async (sdt) => {
        try {
            await navigator.clipboard.writeText(sdt);
            hienThongBao(`Đã sao chép ${sdt}`);
        } catch {
            hienThongBao("Trình duyệt không cho sao chép, hãy chọn và copy thủ công");
        }
    };

    const phanBo = data?.phanBo || {};
    const danhGias = data?.danhGias || [];
    const locSao = [
        { value: 0, label: "Tất cả", count: data?.tongSo ?? 0 },
        ...[5, 4, 3, 2, 1].map((n) => ({ value: n, label: `${n} sao`, count: phanBo[n] ?? 0, sao: true })),
    ];
    const tongTrang = data?.tongTrang ?? 1;
    const tongKetQua = data?.tongKetQua ?? 0;
    const tuMuc = tongKetQua === 0 ? 0 : (trang - 1) * SO_DONG_MOI_TRANG + 1;
    const denMuc = (trang - 1) * SO_DONG_MOI_TRANG + danhGias.length;
    const doiTrang = (p) => {
        setTrang(p);
        window.scrollTo({ top: 0, behavior: "smooth" });
    };
    const dangLoc = soSao !== 0 || trangThai !== "ALL" || tuKhoaDaGo !== "";

    return (
        <div className="adg-page">
            <div className="adg-head">
                <div>
                    <h2>Đánh giá sản phẩm</h2>
                    <p>Xem đánh giá của khách, lọc theo số sao và liên hệ lại khách hàng.</p>
                </div>
                <button type="button" className="adg-btn" onClick={() => tai()} disabled={dangTai}>
                    {dangTai ? "Đang tải..." : "↻ Tải lại"}
                </button>
            </div>

            <section className="adg-kpis">
                <div className="adg-kpi">
                    <span>Điểm trung bình</span>
                    <strong>{data && data.tongSo ? data.trungBinh.toFixed(1) : "—"}</strong>
                    {data && data.tongSo > 0 && <Sao value={data.trungBinh} size={15} />}
                </div>
                <div className="adg-kpi">
                    <span>Tổng đánh giá</span>
                    <strong>{data?.tongSo ?? 0}</strong>
                </div>
                <div className="adg-kpi">
                    <span>Chưa phản hồi</span>
                    <strong className={data?.soChuaPhanHoi ? "warn" : ""}>{data?.soChuaPhanHoi ?? 0}</strong>
                </div>
                <div className="adg-kpi">
                    <span>Đang ẩn</span>
                    <strong>{data?.soDangAn ?? 0}</strong>
                </div>
            </section>

            <section className="adg-toolbar">
                <div className="adg-chips" role="tablist" aria-label="Lọc theo số sao">
                    {locSao.map((c) => (
                        <button
                            type="button"
                            role="tab"
                            aria-selected={soSao === c.value}
                            key={c.value}
                            className={`adg-chip ${soSao === c.value ? "active" : ""}`}
                            onClick={() => { setSoSao(c.value); setTrang(1); }}
                        >
                            {c.sao && <span className="adg-chip-star">★</span>}
                            {c.label}
                            <em>{c.count}</em>
                        </button>
                    ))}
                </div>
                <div className="adg-filters">
                    <input
                        type="search"
                        value={tuKhoa}
                        onChange={(e) => { setTuKhoa(e.target.value); setTrang(1); }}
                        placeholder="Tìm sản phẩm, tên khách, SĐT, tài khoản, mã đơn..."
                        aria-label="Tìm kiếm đánh giá"
                    />
                    <select value={trangThai} onChange={(e) => { setTrangThai(e.target.value); setTrang(1); }} aria-label="Lọc theo trạng thái">
                        {TRANG_THAI_LOC.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                    </select>
                    {dangLoc && (
                        <button
                            type="button"
                            className="adg-btn"
                            onClick={() => { setSoSao(0); setTrangThai("ALL"); setTuKhoa(""); setTrang(1); }}
                        >
                            Xóa lọc
                        </button>
                    )}
                </div>
            </section>

            {loi && (
                <div className="adg-error" role="alert">
                    {loi} <button type="button" onClick={() => tai()}>Thử lại</button>
                </div>
            )}

            <div className="adg-result-count">
                {data ? `Hiển thị ${tuMuc}–${denMuc} / ${tongKetQua} đánh giá${soSao ? ` · ${soSao} sao` : ""}` : ""}
            </div>

            {dangTai && !data && <div className="adg-empty">Đang tải đánh giá...</div>}

            {data && danhGias.length === 0 && !loi && (
                <div className="adg-empty">
                    {dangLoc ? "Không có đánh giá nào khớp bộ lọc." : "Chưa có đánh giá nào từ khách hàng."}
                </div>
            )}

            <div className={`adg-list ${dangTai && data ? "is-loading" : ""}`}>
                {danhGias.map((item) => (
                    <TheDanhGia
                        key={item.id}
                        item={item}
                        onDoiTrangThai={doiTrangThai}
                        onPhanHoi={guiPhanHoi}
                        onSaoChep={saoChepSdt}
                        choPhepAn={choPhepAn}
                    />
                ))}
            </div>

            <CompactPager page={trang} totalPages={tongTrang} onPageChange={doiTrang} />

            {thongBao && <div className="adg-toast" role="status">{thongBao}</div>}
        </div>
    );
}
