package com.example.bangiay.service;

import java.math.BigDecimal;
import java.text.Normalizer;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * "Bộ não" của chatbot FShop — thuần Java, không phụ thuộc Spring/JPA nên test được độc lập.
 *
 * Khác bản cũ (chỉ so khớp từ khóa rồi findAll() cả bảng sản phẩm mỗi tin nhắn):
 *  - Hiểu ý định bằng điểm số cụm từ (không dấu, sai chính tả nhẹ vẫn nhận: "adiddas", "nikee"...).
 *  - Tìm sản phẩm theo tên / mã / thương hiệu / danh mục + bộ lọc GIÁ ("dưới 2 triệu", "từ 1tr đến 2tr"),
 *    SIZE ("còn size 42 không"), MÀU ("nike màu đen"), sắp xếp ("rẻ nhất", "mới nhất").
 *  - Nhớ ngữ cảnh: hỏi "Nike" rồi hỏi tiếp "còn size 42 không?" vẫn hiểu là Nike.
 *  - Gợi ý size theo chiều dài bàn chân ("chân dài 26cm").
 *  - Tra cứu đơn hàng của chính khách (khi đã đăng nhập).
 *  - Nói sai nhiều lần thì chủ động mời gặp nhân viên.
 */
public final class ChatBotEngine {

    public static final String TIN_CHUYEN_NHAN_VIEN =
            "Mình đã chuyển cuộc trò chuyện cho nhân viên FShop. "
                    + "Bạn vui lòng chờ trong giây lát, nhân viên sẽ phản hồi sớm nhất có thể nhé! 🙌";

    public static final String LOI_CHAO =
            "Xin chào! Mình là trợ lý ảo của FShop 👟\n"
                    + "Mình có thể giúp bạn: tìm giày theo tên/giá/size/màu, kiểm tra đơn hàng, "
                    + "phí vận chuyển, đổi trả, thanh toán, chọn size...\n"
                    + "Cần gặp nhân viên, hãy gõ \"gặp nhân viên\" nhé!";

    private static final String MO_DAU_KHONG_HIEU = "Xin lỗi, mình chưa hiểu rõ câu hỏi này";

    /* ====================================================================== */
    /*                              DỮ LIỆU ĐẦU VÀO                           */
    /* ====================================================================== */

    /** Một biến thể (size + màu) của sản phẩm. */
    public static final class BienThe {
        public final String size;
        public final String mau;
        public final BigDecimal gia;
        public final int ton;
        final String sizeN;
        final String mauN;

        public BienThe(String size, String mau, BigDecimal gia, int ton) {
            this.size = size == null ? "" : size.trim();
            this.mau = mau == null ? "" : mau.trim();
            this.gia = gia;
            this.ton = Math.max(0, ton);
            this.sizeN = chuanHoaSize(this.size);
            this.mauN = chuanHoa(this.mau);
        }
    }

    /** Sản phẩm đã được lập chỉ mục (chuẩn hóa sẵn để so khớp nhanh). */
    public static final class SanPhamIdx {
        public final long id;
        public final String ma;
        public final String ten;
        public final String hang;
        public final String danhMuc;
        public final String chatLieu;
        public final String xuatXu;
        public final LocalDateTime ngayTao;
        public final List<BienThe> bienThe;
        public final BigDecimal giaMin;
        public final BigDecimal giaMax;
        public final int tonTong;

        final String tenN;
        final String maN;
        final String hangN;
        final String danhMucN;
        final Set<String> tenTokens;
        final Set<String> hangTokens;
        final Set<String> danhMucTokens;

        public SanPhamIdx(long id, String ma, String ten, String hang, String danhMuc, String chatLieu,
                          String xuatXu, LocalDateTime ngayTao, List<BienThe> bienThe) {
            this.id = id;
            this.ma = ma == null ? "" : ma;
            this.ten = ten == null ? "" : ten;
            this.hang = hang == null ? "" : hang;
            this.danhMuc = danhMuc == null ? "" : danhMuc;
            this.chatLieu = chatLieu == null ? "" : chatLieu;
            this.xuatXu = xuatXu == null ? "" : xuatXu;
            this.ngayTao = ngayTao;
            this.bienThe = bienThe == null ? List.of() : List.copyOf(bienThe);

            BigDecimal min = null;
            BigDecimal max = null;
            int tong = 0;
            boolean coHang = this.bienThe.stream().anyMatch(b -> b.ton > 0);
            for (BienThe b : this.bienThe) {
                tong += b.ton;
                if (b.gia == null) continue;
                if (coHang && b.ton <= 0) continue; // khoảng giá ưu tiên các biến thể còn hàng
                if (min == null || b.gia.compareTo(min) < 0) min = b.gia;
                if (max == null || b.gia.compareTo(max) > 0) max = b.gia;
            }
            this.giaMin = min;
            this.giaMax = max;
            this.tonTong = tong;

            this.tenN = chuanHoa(this.ten);
            this.maN = chuanHoa(this.ma);
            this.hangN = chuanHoa(this.hang);
            this.danhMucN = chuanHoa(this.danhMuc);
            this.tenTokens = tokenSet(this.tenN);
            this.hangTokens = tokenSet(this.hangN);
            this.danhMucTokens = tokenSet(this.danhMucN);
        }
    }

    /** Đơn hàng rút gọn dùng để trả lời "đơn của tôi đâu rồi". */
    public static final class DonHangIdx {
        public final String ma;
        public final String trangThai;
        public final BigDecimal tong;
        public final LocalDateTime ngayLap;

        public DonHangIdx(String ma, String trangThai, BigDecimal tong, LocalDateTime ngayLap) {
            this.ma = ma;
            this.trangThai = trangThai;
            this.tong = tong;
            this.ngayLap = ngayLap;
        }
    }

    /** Nguồn dữ liệu (do ChatBotService cài đặt bằng repository). */
    public interface Nguon {
        List<SanPhamIdx> sanPhams();

        List<DonHangIdx> donCuaKhach(Long khachHangId, int gioiHan);

        Optional<DonHangIdx> donTheoMa(Long khachHangId, String maDon);
    }

    /** Một tin trong lịch sử hội thoại (nguoiGui = KHACH | BOT | NHAN_VIEN). */
    public record LichSu(String nguoiGui, String noiDung) {}

    private final Nguon nguon;

    public ChatBotEngine(Nguon nguon) {
        this.nguon = nguon;
    }

    /* ====================================================================== */
    /*                                CÔNG KHAI                               */
    /* ====================================================================== */

    /** Có phải yêu cầu gặp nhân viên không? */
    public boolean canNhanVien(String noiDung) {
        String s = chuanHoa(noiDung);
        return coCum(s, "nhan vien", "tu van vien", "gap nguoi", "nguoi that", "tong dai",
                "khieu nai", "hotline", "gap admin", "ho tro truc tiep");
    }

    public String traLoi(String noiDung, Long khachHangId, String tenKhach, List<LichSu> lichSu) {
        String raw = noiDung == null ? "" : noiDung.trim();
        String s = chuanHoa(raw);
        List<LichSu> ls = lichSu == null ? List.of() : lichSu;

        if (s.isBlank()) return "Bạn muốn hỏi gì về FShop nhỉ? 😊";
        if (canNhanVien(raw)) return TIN_CHUYEN_NHAN_VIEN;

        List<String> tokens = tach(s);
        List<SanPhamIdx> sps = nguon.sanPhams();
        if (sps == null) sps = List.of();

        Rang rang = phanTichRang(raw, s, tokens, sps);
        Double chanCm = timChieuDaiChan(raw);
        List<Diem> khop = timSanPham(s, tokens, sps);
        boolean sanPhamManh = !khop.isEmpty() && (khop.get(0).diem >= 100 || khop.get(0).soTuTrungTen >= 2);

        // ---- 1. Xã giao ngắn gọn
        if (tokens.size() <= 5 && khop.isEmpty() && !rang.coRang()) {
            if (coCum(s, "cam on", "thanks", "thank you", "thank", "tks", "cam on nhieu")) {
                return "Rất vui được hỗ trợ bạn! Cần gì cứ nhắn mình nhé 😊";
            }
            if (coCum(s, "tam biet", "bye", "goodbye", "hen gap lai")) {
                return "Cảm ơn bạn đã ghé FShop! Hẹn gặp lại bạn nhé 👋";
            }
            if (coCum(s, "xin chao", "chao", "hello", "hi", "alo", "shop oi", "hey", "chao shop")) {
                return loiChao(tenKhach);
            }
        }
        if (coCum(s, "ban la ai", "la ai", "ten gi", "ban la bot", "tro ly")
                && tokens.size() <= 6 && khop.isEmpty()) {
            return "Mình là trợ lý ảo của FShop 🤖 — luôn trực 24/7 để tra giá, kiểm tra size/màu còn hàng, "
                    + "tra đơn hàng và giải đáp chính sách. Cần người thật, hãy gõ \"gặp nhân viên\" nhé!";
        }

        // ---- 2. Chính sách / nghiệp vụ có ý định rõ ràng
        Y y = doanYDinh(s);
        if (y != null && y.chinhSach && y.diem >= 3) {
            switch (y.loai) {
                case DON_HANG:
                    return traLoiDonHang(raw, khachHangId);
                case VAN_CHUYEN:
                    return "🚚 Vận chuyển FShop:\n"
                            + "• Phí ship được tính theo địa chỉ nhận hàng và hiển thị ở bước Thanh toán, "
                            + "trước khi bạn bấm đặt hàng.\n"
                            + "• Mã giảm giá loại Freeship (mục Khuyến mãi) sẽ miễn phí vận chuyển cho đơn của bạn.\n"
                            + "• Thời gian giao phụ thuộc khu vực: nội thành thường nhanh hơn các tỉnh xa.";
                case DOI_TRA:
                    return "🔁 Chính sách đổi trả: FShop hỗ trợ đổi trả trong 7 ngày nếu sản phẩm có lỗi.\n"
                            + "Cách làm: vào mục \"Đơn hàng\" → chọn đơn đã giao → \"Đổi trả\". "
                            + "Cần hỗ trợ nhanh, gõ \"gặp nhân viên\" kèm mã đơn nhé.";
                case THANH_TOAN:
                    return "💳 FShop hỗ trợ 2 cách thanh toán:\n"
                            + "• Tiền mặt khi nhận hàng (COD).\n"
                            + "• Chuyển khoản qua SePay (quét mã QR).\n"
                            + "Bạn chọn phương thức ở bước Thanh toán khi đặt hàng nhé.";
                case HUY_DON:
                    return "Để hủy đơn, bạn gõ \"gặp nhân viên\" kèm mã đơn (dạng HD...) — "
                            + "đơn chưa được xác nhận thường hủy được ngay. "
                            + "Đơn chuyển khoản chưa thanh toán sẽ tự hủy khi hết thời gian chờ.";
                case CHINH_HANG:
                    return "✅ FShop cam kết bán giày chính hãng, chất lượng đảm bảo. "
                            + "Nếu có lỗi sản phẩm, bạn được đổi trả trong 7 ngày.";
                case KHUYEN_MAI:
                    return "🎁 Bạn xem mục \"Khuyến mãi\" trên thanh menu để cập nhật chương trình và mã giảm giá đang chạy. "
                            + "Mã giảm giá nhập ở bước Thanh toán nhé!";
                case DIA_CHI:
                    return "🏬 Bạn xem địa chỉ và giờ làm việc ở mục \"Liên hệ\". "
                            + "Cần hỗ trợ ngay, gõ \"gặp nhân viên\" nhé.";
                case BAO_QUAN:
                    return "🧼 Mẹo giữ giày bền đẹp:\n"
                            + "• Vệ sinh bằng bàn chải mềm + nước xà phòng loãng, không ngâm lâu.\n"
                            + "• Không phơi trực tiếp dưới nắng gắt, không dùng máy sấy nóng.\n"
                            + "• Nhét giấy vào giày khi cất để giữ form, để nơi thoáng.\n"
                            + "• Đổi đôi luân phiên để giày kịp khô.";
                case TAI_KHOAN:
                    if (coCum(s, "quen mat khau", "doi mat khau")) {
                        return "🔑 Bạn gõ \"gặp nhân viên\" để nhân viên FShop hỗ trợ khôi phục / đổi mật khẩu cho bạn nhé.";
                    }
                    return "👤 Bạn đăng ký / đăng nhập ở góc phải trên cùng của trang. "
                            + "Khi đăng nhập bạn có thể lưu giỏ hàng, yêu thích, xem đơn hàng và nhắn tin trực tiếp với nhân viên. "
                            + "Cần hỗ trợ tài khoản, gõ \"gặp nhân viên\" nhé.";
                default:
                    break;
            }
        }

        // ---- 3. Tư vấn size theo chiều dài bàn chân
        if (chanCm != null) {
            return goiYSizeTheoChan(chanCm, khop, rang, sps);
        }

        // ---- 4. Hỏi nối tiếp ("còn size 42 không?" sau khi vừa hỏi về Nike) → dùng ngữ cảnh các tin trước
        if (khop.isEmpty() && !ls.isEmpty() && laHoiNoiTiep(s, tokens, rang)) {
            String ngCanh = timNguCanhSanPham(ls, sps);
            if (ngCanh != null) {
                String gop = ngCanh + " " + s;
                List<String> tg = tach(gop);
                Rang rg = phanTichRang(ngCanh + " " + raw, gop, tg, sps);
                List<Diem> kg = timSanPham(gop, tg, sps);
                if (!kg.isEmpty()) {
                    return traLoiSanPham(gop, kg, rg, sps, kg.get(0).diem >= 100, false, ls, tg);
                }
            }
        }

        // ---- 5. Tìm sản phẩm
        boolean goiY = y != null && y.loai == Loai.TU_VAN && y.diem >= 3;
        boolean coGiongTimSp = !khop.isEmpty() || rang.coRang() || goiY
                || coCum(s, "gia", "bao nhieu", "san pham", "giay", "mua", "con hang", "het hang", "tim", "mau", "dep");
        if (!khop.isEmpty() || rang.coRang() || goiY) {
            return traLoiSanPham(s, khop, rang, sps, sanPhamManh, goiY, ls, tokens);
        }

        // ---- 6. Ý định yếu / còn lại
        if (y != null && y.diem >= 1) {
            if (y.loai == Loai.SIZE) {
                return "📏 Để chọn size, bạn có thể dùng tính năng \"AI đo size\" ở trang chi tiết sản phẩm, "
                        + "hoặc cho mình biết chiều dài bàn chân (ví dụ \"chân dài 26cm\") để mình gợi ý ngay. "
                        + "Mẹo: chân bè nên chọn lớn hơn nửa size.";
            }
            if (y.loai == Loai.DON_HANG) return traLoiDonHang(raw, khachHangId);
            if (y.loai == Loai.VAN_CHUYEN) {
                return "🚚 Phí ship được tính theo địa chỉ nhận hàng và hiển thị ở bước Thanh toán. "
                        + "Dùng mã Freeship ở mục Khuyến mãi để được miễn phí vận chuyển nhé.";
            }
            if (y.loai == Loai.DOI_TRA) {
                return "🔁 FShop hỗ trợ đổi trả trong 7 ngày nếu sản phẩm có lỗi. Gõ \"gặp nhân viên\" để được hỗ trợ nhanh nhé.";
            }
            if (y.loai == Loai.THANH_TOAN) {
                return "💳 Bạn có thể thanh toán khi nhận hàng (COD) hoặc chuyển khoản qua SePay ở bước Thanh toán nhé.";
            }
        }

        if (coGiongTimSp) {
            return "Bạn cho mình biết tên hoặc thương hiệu giày (ví dụ: Nike, Adidas, Puma, Converse), "
                    + "kèm ngân sách / size / màu nếu có (ví dụ \"giày Nike dưới 2 triệu size 42\") "
                    + "để mình tra giá và tình trạng hàng nhé 👟";
        }

        if (coCum(s, "xin chao", "chao", "hello", "hi", "alo", "shop oi", "hey")) return loiChao(tenKhach);

        // ---- 7. Không hiểu: lần 2 trở đi thì chủ động mời gặp nhân viên
        int soLanKhongHieu = 0;
        for (int i = ls.size() - 1; i >= 0 && soLanKhongHieu < 2; i--) {
            LichSu m = ls.get(i);
            if ("BOT".equals(m.nguoiGui())) {
                if (m.noiDung() != null && m.noiDung().startsWith(MO_DAU_KHONG_HIEU)) soLanKhongHieu++;
                else break;
            }
        }
        if (soLanKhongHieu >= 1) {
            return MO_DAU_KHONG_HIEU + " 😅 — để được hỗ trợ chính xác nhất, "
                    + "bạn gõ \"gặp nhân viên\" để mình chuyển cho nhân viên FShop nhé!";
        }
        return MO_DAU_KHONG_HIEU + " 😅\n"
                + "Bạn có thể hỏi về: giá/size/màu sản phẩm, đơn hàng của bạn, vận chuyển, đổi trả, thanh toán, khuyến mãi.\n"
                + "Hoặc gõ \"gặp nhân viên\" để được hỗ trợ trực tiếp.";
    }

    /* ====================================================================== */
    /*                              TRẢ LỜI SẢN PHẨM                          */
    /* ====================================================================== */

    private String traLoiSanPham(String s, List<Diem> khop, Rang rang, List<SanPhamIdx> tatCa,
                                 boolean sanPhamManh, boolean goiY, List<LichSu> ls, List<String> tokens) {
        // Tập ứng viên ban đầu: sản phẩm khớp tên/hãng/danh mục; nếu không nêu tên → toàn bộ shop.
        List<SanPhamIdx> coSo = new ArrayList<>();
        Map<Long, Integer> diemTheoId = new LinkedHashMap<>();
        for (Diem d : khop) {
            coSo.add(d.sp);
            diemTheoId.put(d.sp.id, d.diem);
        }
        boolean khongNeuTen = coSo.isEmpty();
        if (khongNeuTen) coSo.addAll(tatCa);

        // Áp bộ lọc giá / size / màu
        List<SanPhamIdx> loc = new ArrayList<>();
        for (SanPhamIdx sp : coSo) {
            if (rang.phuHop(sp)) loc.add(sp);
        }

        // Sắp xếp
        Comparator<SanPhamIdx> theoLienQuan = Comparator
                .comparingInt((SanPhamIdx sp) -> -diemTheoId.getOrDefault(sp.id, 0))
                .thenComparing(sp -> sp.tonTong > 0 ? 0 : 1)
                .thenComparing(sp -> sp.giaMin == null ? BigDecimal.valueOf(Long.MAX_VALUE) : sp.giaMin);
        Comparator<SanPhamIdx> cmp = theoLienQuan;
        if (rang.reNhat) {
            cmp = Comparator.comparing((SanPhamIdx sp) -> sp.tonTong > 0 ? 0 : 1)
                    .thenComparing(sp -> sp.giaMin == null ? BigDecimal.valueOf(Long.MAX_VALUE) : sp.giaMin);
        } else if (rang.datNhat) {
            cmp = Comparator.comparing((SanPhamIdx sp) -> sp.tonTong > 0 ? 0 : 1)
                    .thenComparing((SanPhamIdx sp) -> sp.giaMax == null ? BigDecimal.ZERO : sp.giaMax,
                            Comparator.reverseOrder());
        } else if (rang.moiNhat) {
            cmp = Comparator.comparing((SanPhamIdx sp) -> sp.ngayTao == null ? LocalDateTime.MIN : sp.ngayTao,
                    Comparator.reverseOrder());
        } else if (khongNeuTen) {
            // Hỏi chung chung (chỉ có giá/size/màu hoặc xin gợi ý): ưu tiên còn hàng rồi giá tăng dần
            cmp = Comparator.comparing((SanPhamIdx sp) -> sp.tonTong > 0 ? 0 : 1)
                    .thenComparing(sp -> sp.giaMin == null ? BigDecimal.valueOf(Long.MAX_VALUE) : sp.giaMin);
        }
        loc.sort(cmp);

        // Không có sản phẩm nào đúng bộ lọc → đưa phương án gần nhất
        if (loc.isEmpty()) {
            return khongCoKetQua(coSo, rang, khongNeuTen);
        }

        // Chỉ 1 sản phẩm rõ ràng → trả lời chi tiết
        boolean motSpTheoTen = loc.size() == 1 && !khop.isEmpty()
                && khop.stream().anyMatch(d -> d.sp.id == loc.get(0).id && d.tenHoacHang);
        boolean chiTiet = motSpTheoTen
                || (sanPhamManh && !khop.isEmpty() && khop.get(0).diem >= 100
                && khop.get(0).sp.tenTokens.size() >= 2
                && (khop.size() == 1 || khop.get(1).diem < 100));
        if (chiTiet && !khongNeuTen) {
            SanPhamIdx sp = loc.get(0);
            return chiTietSanPham(sp, rang, s);
        }

        StringBuilder sb = new StringBuilder();
        String moTa = rang.moTa();
        if (khongNeuTen && goiY && !rang.coRang()) {
            sb.append("Mình gợi ý vài mẫu đang còn hàng tại FShop 👟\n");
        } else if (rang.reNhat && moTa.isEmpty()) {
            sb.append("Những mẫu giá tốt nhất tại FShop 💸\n");
        } else if (rang.datNhat && moTa.isEmpty()) {
            sb.append("Những mẫu cao cấp nhất tại FShop ✨\n");
        } else if (rang.moiNhat && moTa.isEmpty()) {
            sb.append("Những mẫu mới nhất tại FShop 🆕\n");
        } else if (!moTa.isEmpty()) {
            sb.append("Mình tìm được ").append(Math.min(loc.size(), 4)).append(" mẫu ").append(moTa).append(" 👟\n");
        } else {
            sb.append("Mình tìm được các sản phẩm phù hợp 👟\n");
        }
        int dem = 0;
        for (SanPhamIdx sp : loc) {
            if (dem++ >= 4) break;
            sb.append('\n').append(dongSanPham(sp, rang));
        }
        if (loc.size() > 4) {
            sb.append("\n\n...và ").append(loc.size() - 4)
                    .append(" sản phẩm khác. Bạn xem thêm ở trang Sản phẩm nhé!");
        } else {
            sb.append("\n\nBạn xem chi tiết ở trang Sản phẩm để chọn size/màu nhé!");
        }
        sb.append("\n(Giá là giá niêm yết; giá khuyến mãi nếu có sẽ hiện trên trang sản phẩm.)");
        if (goiY && khongNeuTen && !rang.coRang()) {
            sb.append("\nBạn cho mình biết ngân sách, size hoặc màu yêu thích để mình lọc chính xác hơn nhé.");
        }
        return sb.toString();
    }

    private String dongSanPham(SanPhamIdx sp, Rang rang) {
        StringBuilder sb = new StringBuilder();
        sb.append("• ").append(sp.ten);
        if (!sp.ma.isBlank()) sb.append(" (mã ").append(sp.ma).append(')');
        sb.append("\n  💰 ").append(khoangGia(sp.giaMin, sp.giaMax));
        if (sp.tonTong <= 0) {
            sb.append(" — ❌ Tạm hết hàng");
            return sb.toString();
        }
        sb.append(" — ✅ Còn hàng");
        List<String> sizes = sizeConHang(sp, rang.mauN);
        if (!sizes.isEmpty()) sb.append("\n  📏 Size còn: ").append(noiGon(sizes, 10));
        return sb.toString();
    }

    private String chiTietSanPham(SanPhamIdx sp, Rang rang, String s) {
        StringBuilder sb = new StringBuilder();
        sb.append("👟 ").append(sp.ten);
        if (!sp.ma.isBlank()) sb.append(" (mã ").append(sp.ma).append(')');
        if (!sp.hang.isBlank()) sb.append("\nThương hiệu: ").append(sp.hang);
        if (!sp.danhMuc.isBlank()) sb.append(" · ").append(sp.danhMuc);
        sb.append("\n💰 Giá: ").append(khoangGia(sp.giaMin, sp.giaMax));

        if (sp.tonTong <= 0) {
            sb.append("\n❌ Hiện tạm hết hàng. Bạn có thể xem các mẫu tương tự ở trang Sản phẩm, "
                    + "hoặc gõ \"gặp nhân viên\" để hỏi lịch nhập hàng.");
            return sb.toString();
        }

        if (rang.size != null) {
            int ton = 0;
            for (BienThe b : sp.bienThe) {
                if (b.sizeN.equals(rang.size) && (rang.mauN == null || b.mauN.contains(rang.mauN))) ton += b.ton;
            }
            if (ton > 0) {
                sb.append("\n✅ Size ").append(rang.size);
                if (rang.mauN != null) sb.append(" màu ").append(rang.mauHienThi);
                sb.append(" còn ").append(ton).append(" đôi.");
            } else {
                sb.append("\n❌ Size ").append(rang.size);
                if (rang.mauN != null) sb.append(" màu ").append(rang.mauHienThi);
                sb.append(" hiện đã hết.");
                List<String> sizes = sizeConHang(sp, rang.mauN);
                if (!sizes.isEmpty()) sb.append(" Các size còn: ").append(noiGon(sizes, 12)).append('.');
            }
        } else {
            sb.append("\n✅ Còn hàng");
            List<String> sizes = sizeConHang(sp, rang.mauN);
            if (!sizes.isEmpty()) sb.append("\n📏 Size còn: ").append(noiGon(sizes, 12));
        }
        List<String> maus = mauConHang(sp);
        if (!maus.isEmpty()) sb.append("\n🎨 Màu: ").append(noiGon(maus, 8));
        if (!sp.chatLieu.isBlank() && coCum(s, "chat lieu", "lam bang", "da that", "vai")) {
            sb.append("\n🧵 Chất liệu: ").append(sp.chatLieu);
        } else if (!sp.chatLieu.isBlank()) {
            sb.append("\n🧵 Chất liệu: ").append(sp.chatLieu);
        }
        if (!sp.xuatXu.isBlank()) sb.append("\n🌏 Xuất xứ: ").append(sp.xuatXu);
        sb.append("\n\nBạn vào trang Sản phẩm để chọn size/màu và thêm vào giỏ nhé! "
                + "(Giá khuyến mãi nếu có sẽ hiện ở trang sản phẩm.)");
        return sb.toString();
    }

    private String khongCoKetQua(List<SanPhamIdx> coSo, Rang rang, boolean khongNeuTen) {
        StringBuilder sb = new StringBuilder();
        String moTa = rang.moTa();

        if (!khongNeuTen && coSo.size() <= 2 && (rang.size != null || rang.mauN != null) && !rang.coGia()) {
            for (SanPhamIdx sp : coSo) {
                sb.append("❌ ").append(sp.ten).append(" hiện hết ").append(moTa).append('.');
                List<String> sizes = sizeConHang(sp, null);
                if (sp.tonTong > 0 && !sizes.isEmpty()) {
                    sb.append(" Các size còn: ").append(noiGon(sizes, 12));
                    List<String> maus = mauConHang(sp);
                    if (!maus.isEmpty()) sb.append(" · Màu: ").append(noiGon(maus, 8));
                    sb.append('.');
                }
                sb.append('\n');
            }
            sb.append("\nBạn thử chọn size/màu khác hoặc gõ \"gặp nhân viên\" để hỏi lịch nhập hàng nhé.");
            return sb.toString();
        }
        sb.append("Hiện FShop chưa có mẫu nào ").append(moTa.isEmpty() ? "đúng yêu cầu của bạn" : moTa).append(" 😅");

        // Gần nhất: bỏ lần lượt ràng buộc cho đến khi có kết quả
        List<SanPhamIdx> gan = new ArrayList<>();
        String goiYBot = "";
        Rang b1 = rang.boSize();
        if (rang.size != null && !(gan = loc(coSo, b1)).isEmpty()) {
            goiYBot = "Có thể bạn quan tâm (không giới hạn size " + rang.size + ")";
        } else {
            Rang b2 = rang.boMau();
            if (rang.mauN != null && !(gan = loc(coSo, b2)).isEmpty()) {
                goiYBot = "Có thể bạn quan tâm (màu khác)";
            } else {
                Rang b3 = rang.boGia();
                if (rang.coGia() && !(gan = loc(coSo, b3)).isEmpty()) {
                    gan.sort(Comparator.comparing(sp -> sp.giaMin == null ? BigDecimal.valueOf(Long.MAX_VALUE) : sp.giaMin));
                    goiYBot = "Các mẫu gần mức giá bạn muốn";
                }
            }
        }
        if (!gan.isEmpty()) {
            sb.append("\n\n").append(goiYBot).append(":");
            int dem = 0;
            for (SanPhamIdx sp : gan) {
                if (sp.tonTong <= 0) continue;
                if (dem++ >= 3) break;
                sb.append('\n').append(dongSanPham(sp, rang.boSize()));
            }
        }
        sb.append("\n\nBạn thử đổi bộ lọc hoặc gõ \"gặp nhân viên\" để được tư vấn thêm nhé.");
        return sb.toString();
    }

    private static List<SanPhamIdx> loc(List<SanPhamIdx> ds, Rang r) {
        List<SanPhamIdx> kq = new ArrayList<>();
        for (SanPhamIdx sp : ds) if (r.phuHop(sp)) kq.add(sp);
        return kq;
    }

    private String goiYSizeTheoChan(double cm, List<Diem> khop, Rang rang, List<SanPhamIdx> tatCa) {
        int size = (int) Math.round((cm + 1.5) * 1.5);
        StringBuilder sb = new StringBuilder();
        sb.append("📏 Chân dài khoảng ").append(chuoiSo(cm)).append(" cm thường hợp size ").append(size)
                .append(" (đo từ gót đến ngón dài nhất).\n")
                .append("• Chân bè / thích đi rộng: chọn size ").append(size + 1).append(" cho thoải mái.\n")
                .append("• Size giữa các hãng có thể lệch ±0,5 nên bạn xem thêm bảng size ở trang sản phẩm nhé.");
        if (!khop.isEmpty() && khop.get(0).diem >= 100) {
            SanPhamIdx sp = khop.get(0).sp;
            int ton = 0;
            for (BienThe b : sp.bienThe) if (b.sizeN.equals(String.valueOf(size))) ton += b.ton;
            sb.append("\n\n").append(sp.ten).append(ton > 0
                    ? " hiện còn size " + size + " (" + ton + " đôi) ✅"
                    : " hiện hết size " + size + " ❌");
        }
        return sb.toString();
    }

    /* ====================================================================== */
    /*                                TRA ĐƠN HÀNG                            */
    /* ====================================================================== */

    private static final Pattern MA_DON = Pattern.compile("(?i)\\b[a-z]{0,3}\\d{5,}\\b");
    private static final DateTimeFormatter NGAY = DateTimeFormatter.ofPattern("dd/MM/yyyy");

    private String traLoiDonHang(String raw, Long khachHangId) {
        if (khachHangId == null) {
            return "📦 Bạn vui lòng đăng nhập để mình tra cứu đơn hàng giúp nhé. "
                    + "Sau khi đăng nhập, bạn cũng có thể xem toàn bộ đơn ở mục \"Đơn hàng\".";
        }
        Matcher m = MA_DON.matcher(raw);
        int thu = 0;
        while (m.find() && thu++ < 2) {
            Optional<DonHangIdx> d = nguon.donTheoMa(khachHangId, m.group().toUpperCase(Locale.ROOT));
            if (d.isPresent()) return chiTietDon(d.get());
        }
        List<DonHangIdx> ds = nguon.donCuaKhach(khachHangId, 3);
        if (ds == null || ds.isEmpty()) {
            return "📦 Mình chưa thấy đơn hàng nào của bạn. Bạn có thể chọn sản phẩm và đặt hàng ngay nhé!";
        }
        if (ds.size() == 1) return chiTietDon(ds.get(0));
        StringBuilder sb = new StringBuilder("📦 Các đơn gần đây của bạn:\n");
        for (DonHangIdx d : ds) {
            sb.append("\n• ").append(d.ma).append(" — ").append(nhanTrangThai(d.trangThai));
            if (d.tong != null) sb.append(" — ").append(tien(d.tong));
            if (d.ngayLap != null) sb.append(" (").append(d.ngayLap.format(NGAY)).append(')');
        }
        sb.append("\n\nGửi mã đơn (ví dụ ").append(ds.get(0).ma).append(") để mình báo chi tiết, "
                + "hoặc xem đầy đủ ở mục \"Đơn hàng\".");
        return sb.toString();
    }

    private String chiTietDon(DonHangIdx d) {
        StringBuilder sb = new StringBuilder("📦 Đơn ").append(d.ma).append(":\n");
        sb.append("• Trạng thái: ").append(nhanTrangThai(d.trangThai));
        if (d.tong != null) sb.append("\n• Tổng thanh toán: ").append(tien(d.tong));
        if (d.ngayLap != null) sb.append("\n• Ngày đặt: ").append(d.ngayLap.format(NGAY));
        String t = d.trangThai == null ? "" : d.trangThai.trim().toUpperCase(Locale.ROOT);
        switch (t) {
            case "CHO_XAC_NHAN":
                sb.append("\n\nĐơn đang chờ FShop xác nhận, bạn yên tâm nhé.");
                break;
            case "CHO_THANH_TOAN":
                sb.append("\n\nĐơn đang chờ thanh toán — bạn hoàn tất chuyển khoản để FShop xử lý đơn nhé.");
                break;
            case "DANG_GIAO":
                sb.append("\n\nĐơn đang trên đường giao, bạn chú ý điện thoại nhé 🚚");
                break;
            case "DA_GIAO":
                sb.append("\n\nNếu đã nhận hàng, bạn vào mục \"Đơn hàng\" bấm xác nhận đã nhận. "
                        + "Sản phẩm lỗi được đổi trả trong 7 ngày.");
                break;
            default:
                break;
        }
        sb.append("\nCần hỗ trợ thêm về đơn này, gõ \"gặp nhân viên\" nhé.");
        return sb.toString();
    }

    static String nhanTrangThai(String t) {
        if (t == null) return "Đang cập nhật";
        switch (t.trim().toUpperCase(Locale.ROOT)) {
            case "CHO_XAC_NHAN": return "Chờ xác nhận";
            case "CHO_THANH_TOAN": return "Chờ thanh toán";
            case "DA_XAC_NHAN": return "Đã xác nhận";
            case "DANG_CHUAN_BI": return "Đang chuẩn bị hàng";
            case "DANG_GIAO": return "Đang giao";
            case "DA_GIAO": return "Đã giao";
            case "DA_THANH_TOAN": return "Đã thanh toán";
            case "DA_HUY": return "Đã hủy";
            case "HOAN_THANH": return "Hoàn thành";
            default: return t.replace('_', ' ').toLowerCase(Locale.ROOT);
        }
    }

    /* ====================================================================== */
    /*                              HIỂU Ý ĐỊNH                               */
    /* ====================================================================== */

    enum Loai {
        VAN_CHUYEN, DOI_TRA, THANH_TOAN, HUY_DON, DON_HANG, CHINH_HANG, KHUYEN_MAI, DIA_CHI, SIZE,
        BAO_QUAN, TAI_KHOAN, TU_VAN
    }

    private static final class Y {
        final Loai loai;
        final int diem;
        final boolean chinhSach;

        Y(Loai loai, int diem, boolean chinhSach) {
            this.loai = loai;
            this.diem = diem;
            this.chinhSach = chinhSach;
        }
    }

    private static final class TuKhoa {
        final Loai loai;
        final boolean chinhSach;
        final String[] manh;   // mỗi lần khớp +3
        final String[] yeu;    // mỗi lần khớp +1

        TuKhoa(Loai loai, boolean chinhSach, String[] manh, String[] yeu) {
            this.loai = loai;
            this.chinhSach = chinhSach;
            this.manh = manh;
            this.yeu = yeu;
        }
    }

    private static String[] a(String... v) {
        return v;
    }

    private static final TuKhoa[] TU_KHOA = {
            new TuKhoa(Loai.HUY_DON, true,
                    a("huy don", "huy dat hang", "khong muon mua nua", "doi y", "huy thanh toan", "bo don", "huy don hang"),
                    a("huy")),
            new TuKhoa(Loai.DON_HANG, true,
                    a("don hang", "van don", "kiem tra don", "tra cuu don", "trang thai don", "don cua toi", "ma don",
                            "ma van don", "theo doi don", "theo doi van chuyen", "dat hang roi", "da dat", "don da dat",
                            "don toi", "kiem tra don hang", "tinh trang don", "don dang o dau", "bao gio nhan"),
                    a("don", "dat hang")),
            new TuKhoa(Loai.VAN_CHUYEN, true,
                    a("ship", "freeship", "van chuyen", "giao hang", "phi giao", "phi ship", "phi van chuyen",
                            "mien phi ship", "thoi gian giao", "bao lau nhan", "giao may ngay", "bao lau giao",
                            "giao nhanh", "noi tinh", "ngoai tinh", "mien phi van chuyen", "giao trong", "bao lau thi nhan",
                            "nhan duoc hang", "khi nao nhan", "may ngay nhan", "bao lau co hang"),
                    a("giao", "nhan hang")),
            new TuKhoa(Loai.DOI_TRA, true,
                    a("doi tra", "doi hang", "tra hang", "hoan tien", "bao hanh", "doi size", "doi mau", "hoan hang",
                            "doi san pham", "giay loi", "bi loi", "bi hong", "7 ngay", "hang loi", "san pham loi"),
                    a("loi", "hong", "doi")),
            new TuKhoa(Loai.THANH_TOAN, true,
                    a("thanh toan", "chuyen khoan", "cod", "tra tien", "momo", "visa", "sepay", "qr", "quet ma", "ma qr",
                            "tien mat", "the ngan hang", "atm", "vnpay", "zalopay", "tra sau", "tra gop"),
                    a("tra", "tien")),
            new TuKhoa(Loai.CHINH_HANG, true,
                    a("chinh hang", "hang that", "hang fake", "hang auth", "authentic", "real", "hang gia", "hang nhai",
                            "hang xach tay", "co that khong", "co phai hang that"),
                    a("fake", "auth")),
            new TuKhoa(Loai.KHUYEN_MAI, true,
                    a("khuyen mai", "giam gia", "voucher", "ma giam", "ma giam gia", "uu dai", "sale", "flash sale",
                            "coupon", "code giam", "khuyen mai gi"),
                    a("giam")),
            new TuKhoa(Loai.DIA_CHI, true,
                    a("dia chi", "cua hang o dau", "gio mo cua", "gio lam viec", "mo cua", "dong cua", "chi nhanh",
                            "showroom", "shop o dau", "den shop", "mua truc tiep", "mua tai cua hang", "lien he",
                            "so dien thoai", "sdt", "email", "fanpage", "zalo"),
                    a("cua hang")),
            new TuKhoa(Loai.BAO_QUAN, true,
                    a("ve sinh giay", "giat giay", "bao quan", "giu giay", "khu mui", "mui hoi", "lam sach giay",
                            "tay vet ban", "cach giat", "bao duong", "chong nuoc", "xit nano", "ve sinh"),
                    a()),
            new TuKhoa(Loai.TAI_KHOAN, true,
                    a("dang ky", "dang nhap", "quen mat khau", "tai khoan", "doi mat khau", "hang thanh vien",
                            "diem tich luy", "thanh vien"),
                    a()),
            new TuKhoa(Loai.SIZE, false,
                    a("chon size", "size nao", "co giay", "do chan", "tu van size", "do size", "so do", "bang size",
                            "size chuan", "vua chan", "chan beo", "chan be", "chan rong", "chan hep", "ai do size"),
                    a("size", "co", "so")),
            new TuKhoa(Loai.TU_VAN, false,
                    a("goi y", "tu van", "nen mua", "nen chon", "giay nao dep", "giay nao tot", "hop voi", "dang hot",
                            "ban chay", "pho bien", "giay di hoc", "giay di lam", "giay chay bo", "giay da bong",
                            "giay the thao", "qua tang", "tang ban trai", "tang bo", "mau nao", "loai nao",
                            "co mau nao", "co nhung mau nao", "co nhung loai nao"),
                    a("goi y")),
    };

    private Y doanYDinh(String s) {
        Y tot = null;
        for (TuKhoa tk : TU_KHOA) {
            int diem = 0;
            for (String k : tk.manh) if (coCum(s, k)) diem += 3;
            for (String k : tk.yeu) if (coCum(s, k)) diem += 1;
            if (diem > 0 && (tot == null || diem > tot.diem)) tot = new Y(tk.loai, diem, tk.chinhSach);
        }
        return tot;
    }

    /* ====================================================================== */
    /*                           TÌM SẢN PHẨM + BỘ LỌC                        */
    /* ====================================================================== */

    private static final class Diem {
        final SanPhamIdx sp;
        final int diem;
        final int soTuTrungTen;
        final boolean tenHoacHang; // khớp theo tên / mã / thương hiệu (không phải chỉ khớp danh mục)

        Diem(SanPhamIdx sp, int diem, int soTuTrungTen, boolean tenHoacHang) {
            this.sp = sp;
            this.diem = diem;
            this.soTuTrungTen = soTuTrungTen;
            this.tenHoacHang = tenHoacHang;
        }
    }

    private static final Set<String> TU_BO_QUA = new HashSet<>(Arrays.asList(
            "shop", "oi", "minh", "toi", "ban", "co", "khong", "la", "cho", "hoi", "xin", "vui", "long", "nhe", "nha",
            "a", "ah", "ak", "di", "voi", "cua", "va", "the", "nao", "gi", "nhi", "may", "o", "ma", "muon", "can",
            "tim", "mua", "xem", "cai", "con", "nay", "kia", "nhung", "giup", "giay", "gia", "bao", "nhieu", "size",
            "sz", "mau", "hang", "san", "pham", "mot", "doi", "duoi", "tren", "tu", "den", "khoang", "tam", "re",
            "nhat", "moi", "dat", "cao", "cap", "thi", "rat", "hon", "it", "nhieu", "con", "het", "chua", "roi",
            "ko", "k", "dc", "duoc", "vay", "ne", "nhe", "ha", "dau", "sao", "tr", "trieu", "k", "nghin", "ngan",
            "vnd", "dong", "d", "cm", "kg", "ve", "tai", "vao", "ra", "lam", "bi", "se", "dang", "nen", "hay", "or",
            "hoac", "cung", "luon", "them", "nua", "lai", "khac", "tot", "dep", "ok", "oke"));

    private List<Diem> timSanPham(String s, List<String> tokens, List<SanPhamIdx> sps) {
        List<String> tuKhoa = new ArrayList<>();
        for (String t : tokens) {
            if (t.length() >= 2 && !TU_BO_QUA.contains(t) && !t.matches("\\d+")) tuKhoa.add(t);
        }
        String khung = " " + s + " ";
        List<Diem> kq = new ArrayList<>();
        for (SanPhamIdx sp : sps) {
            if (!dangBan(sp)) continue;
            int diem = 0;
            int trungTen = 0;
            boolean tenHoacHang = false;

            if (!sp.tenN.isBlank() && khung.contains(" " + sp.tenN + " ")) {
                diem += 100;
                tenHoacHang = true;
            }
            if (sp.maN.length() >= 3 && khung.contains(" " + sp.maN + " ")) {
                diem += 100;
                tenHoacHang = true;
            }

            Set<String> daTinh = new HashSet<>();
            for (String t : tuKhoa) {
                if (!daTinh.add(t)) continue;
                if (khopTu(t, sp.tenTokens)) {
                    diem += 25;
                    trungTen++;
                    tenHoacHang = true;
                } else if (khopTu(t, sp.hangTokens)) {
                    diem += 30;
                    tenHoacHang = true;
                } else if (khopTu(t, sp.danhMucTokens)) {
                    diem += 15;
                }
            }
            if (diem >= 25) kq.add(new Diem(sp, diem, trungTen, tenHoacHang));
        }
        kq.sort(Comparator.comparingInt((Diem d) -> -d.diem));
        return kq;
    }

    private static boolean khopTu(String t, Set<String> tapTu) {
        for (String x : tapTu) {
            if (x.equals(t)) return true;
            if (t.length() >= 4 && x.length() >= 4 && Math.abs(t.length() - x.length()) <= 2
                    && !coChuSo(t) && !coChuSo(x)) {
                int nguong = Math.max(t.length(), x.length()) >= 7 ? 2 : 1;
                if (khoangCach(t, x, nguong) <= nguong) return true;
            }
        }
        return false;
    }

    private static boolean coChuSo(String s) {
        for (int i = 0; i < s.length(); i++) if (Character.isDigit(s.charAt(i))) return true;
        return false;
    }

    private static boolean dangBan(SanPhamIdx sp) {
        return true; // lọc trạng thái đã làm ở ChatBotService khi dựng chỉ mục
    }

    /** Ràng buộc giá / size / màu / sắp xếp rút ra từ câu hỏi. */
    static final class Rang {
        BigDecimal giaMin;
        BigDecimal giaMax;
        String size;
        String mauN;
        String mauHienThi;
        boolean reNhat;
        boolean datNhat;
        boolean moiNhat;

        boolean coGia() {
            return giaMin != null || giaMax != null;
        }

        boolean coRang() {
            return coGia() || size != null || mauN != null || reNhat || datNhat || moiNhat;
        }

        boolean phuHop(SanPhamIdx sp) {
            if (sp.bienThe.isEmpty()) {
                return !coRang() || (size == null && mauN == null && !coGia());
            }
            for (BienThe b : sp.bienThe) {
                if (size != null && !b.sizeN.equals(size)) continue;
                if (mauN != null && !b.mauN.contains(mauN)) continue;
                if (b.gia != null) {
                    if (giaMin != null && b.gia.compareTo(giaMin) < 0) continue;
                    if (giaMax != null && b.gia.compareTo(giaMax) > 0) continue;
                } else if (coGia()) {
                    continue;
                }
                if ((size != null || mauN != null) && b.ton <= 0) continue; // phải còn hàng đúng size/màu
                return true;
            }
            return false;
        }

        Rang boSize() {
            Rang r = copy();
            r.size = null;
            return r;
        }

        Rang boMau() {
            Rang r = copy();
            r.mauN = null;
            r.mauHienThi = null;
            return r;
        }

        Rang boGia() {
            Rang r = copy();
            r.giaMin = null;
            r.giaMax = null;
            return r;
        }

        Rang copy() {
            Rang r = new Rang();
            r.giaMin = giaMin;
            r.giaMax = giaMax;
            r.size = size;
            r.mauN = mauN;
            r.mauHienThi = mauHienThi;
            r.reNhat = reNhat;
            r.datNhat = datNhat;
            r.moiNhat = moiNhat;
            return r;
        }

        String moTa() {
            List<String> p = new ArrayList<>();
            if (giaMin != null && giaMax != null) p.add("giá từ " + tien(giaMin) + " đến " + tien(giaMax));
            else if (giaMax != null) p.add("giá dưới " + tien(giaMax));
            else if (giaMin != null) p.add("giá từ " + tien(giaMin) + " trở lên");
            if (size != null) p.add("size " + size);
            if (mauN != null) p.add("màu " + (mauHienThi == null ? mauN : mauHienThi));
            return String.join(", ", p);
        }
    }

    private static final Set<String> TU_MAU = new HashSet<>(Arrays.asList(
            "den", "trang", "do", "xanh", "vang", "nau", "xam", "hong", "tim", "cam", "kem", "be", "bac", "ghi"));

    private Rang phanTichRang(String raw, String s, List<String> tokens, List<SanPhamIdx> sps) {
        Rang r = new Rang();
        String nhe = nhe(raw);
        String conLai = nhe;

        // ----- GIÁ
        conLai = phanTichGia(nhe, r);

        // ----- SIZE: "size 42", "sz42", "cỡ 42", "số 42", hoặc số trần 35-47 không thuộc giá
        Matcher ms = Pattern.compile("\\b(?:size|sz|co|so)\\s*(\\d{2}(?:[.,]5)?)\\b").matcher(conLai);
        if (ms.find()) {
            r.size = chuanHoaSize(ms.group(1));
        } else {
            Matcher m2 = Pattern.compile("\\b(\\d{2}(?:[.,]5)?)\\s*(?:size|sz)\\b").matcher(conLai);
            if (m2.find()) {
                r.size = chuanHoaSize(m2.group(1));
            } else {
                Matcher m3 = Pattern.compile("(?<![\\d.,])(\\d{2}(?:[.,]5)?)(?![\\d.,])(?!\\s*(?:cm|mm|k\\b|tr\\b|trieu|nghin|ngan|%|d\\b|dong|vnd|ngay))")
                        .matcher(conLai);
                while (m3.find()) {
                    double v = Double.parseDouble(m3.group(1).replace(',', '.'));
                    if (v >= 35 && v <= 47) {
                        r.size = chuanHoaSize(m3.group(1));
                        break;
                    }
                }
            }
        }

        // ----- MÀU: chỉ coi là màu khi đứng sau "màu"/"giày"/tên hãng/tên sản phẩm, hoặc đứng cuối câu
        Set<String> tuDoiTuong = new HashSet<>(Arrays.asList("mau", "giay", "sneaker", "doi"));
        for (SanPhamIdx sp : sps) {
            tuDoiTuong.addAll(sp.hangTokens);
            tuDoiTuong.addAll(sp.tenTokens);
        }
        for (int i = 0; i < tokens.size(); i++) {
            String t = tokens.get(i);
            if (!TU_MAU.contains(t)) continue;
            String truoc = i > 0 ? tokens.get(i - 1) : "";
            boolean laMau;
            // "den"/"do" trùng với "đến"/"đo": chỉ nhận là màu khi đứng ngay sau "màu"/"giày"/tên hãng/tên sản phẩm.
            // Các màu khác cũng cần ngữ cảnh đó (tránh "cảm ơn" bị hiểu thành màu cam).
            laMau = tuDoiTuong.contains(truoc);
            if (laMau) {
                String day = t;
                if ((t.equals("xanh")) && i + 1 < tokens.size()
                        && Set.of("duong", "la", "navy", "reu").contains(tokens.get(i + 1))) {
                    day = t + " " + tokens.get(i + 1);
                }
                r.mauN = day;
                r.mauHienThi = tenMauHienThi(day, sps);
                break;
            }
        }

        // ----- SẮP XẾP
        String khung = " " + s + " ";
        r.reNhat = coCum(s, "re nhat", "gia re", "tiet kiem", "re re", "gia mem", "binh dan");
        r.datNhat = coCum(s, "dat nhat", "cao cap", "hang sang", "flagship", "mac nhat", "dat tien nhat");
        r.moiNhat = coCum(s, "moi nhat", "moi ve", "hang moi", "new arrival", "vua ve");
        if (khung.contains(" re hon ") || khung.contains(" thap hon ")) {
            // "rẻ hơn" là so sánh, không phải "rẻ nhất": giữ nguyên, để bộ lọc giá xử lý
        }
        return r;
    }

    private static String tenMauHienThi(String mauN, List<SanPhamIdx> sps) {
        for (SanPhamIdx sp : sps) {
            for (BienThe b : sp.bienThe) {
                if (b.mauN.contains(mauN) && !b.mau.isBlank()) return b.mau.toLowerCase(Locale.ROOT);
            }
        }
        return mauN;
    }

    private static final Pattern GIA_TRIEU = Pattern.compile(
            "(\\d+(?:[.,]\\d+)?)\\s*(trieu|tr|m)\\b(?:\\s*(\\d{1,3}))?");
    private static final Pattern GIA_NGHIN = Pattern.compile("(\\d+(?:[.,]\\d+)?)\\s*(k|nghin|ngan)\\b");
    private static final Pattern GIA_SO_DAY = Pattern.compile("(?<![\\d.,])(\\d{1,3}(?:[.,]\\d{3})+|\\d{6,9})(?![\\d])(?:\\s*(?:d|dong|vnd)\\b)?");

    private static final class GiaTim {
        final BigDecimal gia;
        final int bat;
        final int ket;

        GiaTim(BigDecimal gia, int bat, int ket) {
            this.gia = gia;
            this.bat = bat;
            this.ket = ket;
        }
    }

    /** Điền giá vào r; trả về chuỗi đã loại phần giá (để tìm size không nhầm). */
    private static String phanTichGia(String nhe, Rang r) {
        List<GiaTim> ds = new ArrayList<>();

        Matcher m = GIA_TRIEU.matcher(nhe);
        while (m.find()) {
            BigDecimal tr = new BigDecimal(m.group(1).replace(',', '.'));
            BigDecimal v = tr.multiply(BigDecimal.valueOf(1_000_000));
            if (m.group(3) != null) {
                String d = m.group(3);
                // "2tr5" = 2,5 triệu ; "2tr500" = 2,5 triệu ; "1 trieu 2" = 1,2 triệu
                BigDecimal them = d.length() == 1 ? BigDecimal.valueOf(Long.parseLong(d) * 100_000L)
                        : d.length() == 2 ? BigDecimal.valueOf(Long.parseLong(d) * 10_000L)
                        : BigDecimal.valueOf(Long.parseLong(d) * 1_000L);
                v = v.add(them);
            }
            ds.add(new GiaTim(v, m.start(), m.end()));
        }
        m = GIA_NGHIN.matcher(nhe);
        while (m.find()) {
            if (trungVung(ds, m.start(), m.end())) continue;
            BigDecimal v = new BigDecimal(m.group(1).replace(',', '.')).multiply(BigDecimal.valueOf(1000));
            ds.add(new GiaTim(v, m.start(), m.end()));
        }
        m = GIA_SO_DAY.matcher(nhe);
        while (m.find()) {
            if (trungVung(ds, m.start(), m.end())) continue;
            String so = m.group(1).replace(".", "").replace(",", "");
            long v = Long.parseLong(so);
            if (v >= 100_000L) ds.add(new GiaTim(BigDecimal.valueOf(v), m.start(), m.end()));
        }
        // "dưới 500", "trên 2000": số trần sau từ chỉ chiều → nghìn đồng
        Matcher mb = Pattern.compile("\\b(duoi|tren|toi da|khong qua|it nhat|toi thieu)\\s+(\\d{3,4})\\b(?!\\s*(?:k|tr|trieu))").matcher(nhe);
        while (mb.find()) {
            if (trungVung(ds, mb.start(2), mb.end(2))) continue;
            ds.add(new GiaTim(BigDecimal.valueOf(Long.parseLong(mb.group(2)) * 1000L), mb.start(2), mb.end(2)));
        }
        if (ds.isEmpty()) return nhe;
        ds.sort(Comparator.comparingInt(g -> g.bat));

        String truocDau = nhe.substring(0, ds.get(0).bat);
        boolean duoi = Pattern.compile("(duoi|toi da|khong qua|nho hon|re hon|thap hon|<|toi \\d|khong vuot)\\s*$")
                .matcher(truocDau.trim().isEmpty() ? "" : truocDau.stripTrailing()).find()
                || Pattern.compile("(duoi|toi da|khong qua|nho hon|re hon|thap hon|<|khong vuot)[^0-9]{0,12}$").matcher(truocDau).find();
        boolean tren = Pattern.compile("(tren|it nhat|toi thieu|lon hon|cao hon|tro len|>|tu)\\s*$")
                .matcher(truocDau.stripTrailing()).find()
                || Pattern.compile("(tren|it nhat|toi thieu|lon hon|cao hon|>)[^0-9]{0,12}$").matcher(truocDau).find();

        if (ds.size() >= 2) {
            BigDecimal a = ds.get(0).gia;
            BigDecimal b = ds.get(1).gia;
            r.giaMin = a.min(b);
            r.giaMax = a.max(b);
        } else {
            BigDecimal v = ds.get(0).gia;
            String sau = nhe.substring(ds.get(0).ket).stripLeading();
            if (sau.startsWith("tro len") || sau.startsWith("tro xuong")) {
                if (sau.startsWith("tro len")) r.giaMin = v;
                else r.giaMax = v;
            } else if (duoi) {
                r.giaMax = v;
            } else if (tren) {
                r.giaMin = v;
            } else {
                // "khoảng 2 triệu", "tầm 2tr", hoặc chỉ nêu một mức giá → ±25%
                r.giaMin = v.multiply(new BigDecimal("0.75")).setScale(0, java.math.RoundingMode.HALF_UP);
                r.giaMax = v.multiply(new BigDecimal("1.25")).setScale(0, java.math.RoundingMode.HALF_UP);
            }
        }
        // Cắt phần giá ra khỏi chuỗi dùng để tìm size
        StringBuilder sb = new StringBuilder(nhe);
        for (int i = ds.size() - 1; i >= 0; i--) {
            GiaTim g = ds.get(i);
            for (int k = g.bat; k < g.ket && k < sb.length(); k++) sb.setCharAt(k, ' ');
        }
        return sb.toString();
    }

    private static boolean trungVung(List<GiaTim> ds, int bat, int ket) {
        for (GiaTim g : ds) if (bat < g.ket && ket > g.bat) return true;
        return false;
    }

    /** Chuỗi chỉ bỏ dấu + thường (giữ số, dấu chấm, dấu phẩy) để phân tích giá. */
    private static String nhe(String input) {
        if (input == null) return "";
        String n = Normalizer.normalize(input.toLowerCase(Locale.ROOT), Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .replace('đ', 'd');
        return n.replaceAll("[^a-z0-9.,<>% ]", " ").replaceAll("\\s+", " ").trim();
    }

    private static final Pattern CHAN_CM = Pattern.compile(
            "(?:chan|ban chan|chieu dai chan|dai chan)[^0-9]{0,14}(\\d{2}(?:[.,]\\d)?)\\s*(cm|mm)?"
                    + "|(\\d{2}(?:[.,]\\d)?)\\s*cm");

    private Double timChieuDaiChan(String raw) {
        String n = nhe(raw);
        Matcher m = CHAN_CM.matcher(n);
        if (!m.find()) return null;
        String so = m.group(1) != null ? m.group(1) : m.group(3);
        String dv = m.group(1) != null ? m.group(2) : "cm";
        double v = Double.parseDouble(so.replace(',', '.'));
        if ("mm".equals(dv) || v > 100) v = v / 10.0;
        if (v < 18 || v > 33) return null;
        return v;
    }

    /** Câu ngắn, không nêu tên sản phẩm mà hỏi tiếp về size/màu/giá/tồn kho → nhiều khả năng nói về sản phẩm vừa nhắc. */
    private static boolean laHoiNoiTiep(String s, List<String> tokens, Rang rang) {
        if (tokens.size() > 8) return false;
        if (rang.reNhat || rang.datNhat || rang.moiNhat) return false;
        if (coCum(s, "giay", "sneaker")) return false; // đã nêu loại hàng mới → tìm chung
        return rang.size != null || rang.mauN != null || rang.coGia()
                || coCum(s, "nay", "thi sao", "the con", "gia", "bao nhieu", "con hang", "con khong", "con ko",
                "het hang", "chat lieu", "xuat xu", "cai do", "mau do nay");
    }

    /** Tìm trong lịch sử khách hàng tin gần nhất có nhắc đến sản phẩm/hãng → dùng làm ngữ cảnh. */
    private String timNguCanhSanPham(List<LichSu> ls, List<SanPhamIdx> sps) {
        for (int i = ls.size() - 1; i >= 0; i--) {
            LichSu m = ls.get(i);
            if (!"KHACH".equals(m.nguoiGui()) || m.noiDung() == null) continue;
            String s = chuanHoa(m.noiDung());
            if (s.isBlank()) continue;
            List<Diem> kq = timSanPham(s, tach(s), sps);
            if (!kq.isEmpty()) return m.noiDung();
        }
        return null;
    }

    /* ====================================================================== */
    /*                                TIỆN ÍCH                                */
    /* ====================================================================== */

    private String loiChao(String tenKhach) {
        if (tenKhach != null && !tenKhach.isBlank()) {
            String[] p = tenKhach.trim().split("\\s+");
            return "Xin chào " + p[p.length - 1] + "! " + LOI_CHAO.substring("Xin chào! ".length());
        }
        return LOI_CHAO;
    }

    private static List<String> sizeConHang(SanPhamIdx sp, String mauN) {
        TreeMap<Double, String> ds = new TreeMap<>();
        for (BienThe b : sp.bienThe) {
            if (b.ton <= 0 || b.sizeN.isBlank()) continue;
            if (mauN != null && !b.mauN.contains(mauN)) continue;
            try {
                ds.put(Double.parseDouble(b.sizeN), b.sizeN);
            } catch (NumberFormatException e) {
                ds.put(1000.0 + ds.size(), b.sizeN);
            }
        }
        return new ArrayList<>(ds.values());
    }

    private static List<String> mauConHang(SanPhamIdx sp) {
        LinkedHashSet<String> ds = new LinkedHashSet<>();
        for (BienThe b : sp.bienThe) if (b.ton > 0 && !b.mau.isBlank()) ds.add(b.mau);
        return new ArrayList<>(ds);
    }

    private static String noiGon(List<String> ds, int toiDa) {
        if (ds.size() <= toiDa) return String.join(", ", ds);
        return String.join(", ", ds.subList(0, toiDa)) + "…";
    }

    private static String khoangGia(BigDecimal min, BigDecimal max) {
        if (min == null) return "đang cập nhật";
        if (max == null || min.compareTo(max) == 0) return tien(min);
        return tien(min) + " - " + tien(max);
    }

    static String tien(BigDecimal v) {
        return String.format(Locale.GERMANY, "%,.0f", v) + "đ"; // 1.500.000đ
    }

    private static String chuoiSo(double v) {
        return v == Math.rint(v) ? String.valueOf((long) v) : String.valueOf(v).replace('.', ',');
    }

    /** Khớp cụm từ: cụm nhiều từ → chứa chuỗi; từ đơn → khớp nguyên từ (tránh "hi" nằm trong "nhieu"). */
    static boolean coCum(String s, String... cum) {
        String khung = " " + s + " ";
        for (String k : cum) {
            if (khung.contains(" " + k + " ")) return true;
        }
        return false;
    }

    static String chuanHoa(String input) {
        if (input == null) return "";
        String n = Normalizer.normalize(input.toLowerCase(Locale.ROOT), Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .replace('đ', 'd');
        return n.replaceAll("[^a-z0-9 ]", " ").replaceAll("\\s+", " ").trim();
    }

    static String chuanHoaSize(String s) {
        if (s == null) return "";
        String t = s.trim().replace(',', '.');
        if (t.endsWith(".0")) t = t.substring(0, t.length() - 2);
        return t;
    }

    private static List<String> tach(String s) {
        if (s == null || s.isBlank()) return Collections.emptyList();
        return Arrays.asList(s.split(" "));
    }

    private static Set<String> tokenSet(String s) {
        Set<String> kq = new LinkedHashSet<>();
        for (String t : tach(s)) {
            if (t.length() >= 2 && !t.equals("giay")) kq.add(t);
        }
        return kq;
    }

    /** Khoảng cách Levenshtein có cắt sớm khi vượt ngưỡng. */
    static int khoangCach(String a, String b, int nguong) {
        int n = a.length();
        int m = b.length();
        if (Math.abs(n - m) > nguong) return nguong + 1;
        int[] truoc = new int[m + 1];
        int[] hienTai = new int[m + 1];
        for (int j = 0; j <= m; j++) truoc[j] = j;
        for (int i = 1; i <= n; i++) {
            hienTai[0] = i;
            int minHang = hienTai[0];
            for (int j = 1; j <= m; j++) {
                int chiPhi = a.charAt(i - 1) == b.charAt(j - 1) ? 0 : 1;
                hienTai[j] = Math.min(Math.min(hienTai[j - 1] + 1, truoc[j] + 1), truoc[j - 1] + chiPhi);
                if (hienTai[j] < minHang) minHang = hienTai[j];
            }
            if (minHang > nguong) return nguong + 1;
            int[] tam = truoc;
            truoc = hienTai;
            hienTai = tam;
        }
        return truoc[m];
    }
}
