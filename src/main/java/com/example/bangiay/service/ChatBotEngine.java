package com.example.bangiay.service;

import java.math.BigDecimal;
import java.text.Normalizer;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.util.*;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Bộ não chatbot FShop — thuần Java, không phụ thuộc Spring/JPA.
 *
 * Cải tiến so với bản cũ:
 *  - Trả về KetQuaBot (nội dung + danh sách sản phẩm) để frontend hiện product card.
 *  - Synonym / mục đích sử dụng (chạy bộ, đá banh, đi học...).
 *  - Scoring & ranking tốt hơn (ưu tiên còn hàng, fuzzy + synonym).
 *  - Hỏi làm rõ (clarification) khi thiếu thông tin.
 *  - Vẫn hỗ trợ: giá / size / màu / ngữ cảnh / đo size theo cm / tra đơn / chuyển nhân viên.
 */
public final class ChatBotEngine {

    public static final String TIN_CHUYEN_NHAN_VIEN =
            "Mình đã chuyển cuộc trò chuyện cho nhân viên FShop. "
                    + "Bạn vui lòng chờ trong giây lát, nhân viên sẽ phản hồi sớm nhất có thể nhé! 🙌";

    public static final String LOI_CHAO =
            "Xin chào! Mình là trợ lý ảo của FShop 👟\n"
                    + "Mình có thể giúp bạn: tìm giày theo tên/giá/size/màu, kiểm tra đơn hàng, "
                    + "phí vận chuyển, hoàn hàng, thanh toán, chọn size...\n"
                    + "Cần gặp nhân viên, hãy gõ \"gặp nhân viên\" nhé!";

    private static final String MO_DAU_KHONG_HIEU = "Xin lỗi, mình chưa hiểu rõ câu hỏi này";

    /* ====================================================================== */
    /*                              DỮ LIỆU ĐẦU VÀO                           */
    /* ====================================================================== */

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
        public final String hinhAnh;          // NEW

        final String tenN;
        final String maN;
        final String hangN;
        final String danhMucN;
        final Set<String> tenTokens;
        final Set<String> hangTokens;
        final Set<String> danhMucTokens;

        public SanPhamIdx(long id, String ma, String ten, String hang, String danhMuc, String chatLieu,
                          String xuatXu, LocalDateTime ngayTao, List<BienThe> bienThe, String hinhAnh) {
            this.id = id;
            this.ma = ma == null ? "" : ma;
            this.ten = ten == null ? "" : ten;
            this.hang = hang == null ? "" : hang;
            this.danhMuc = danhMuc == null ? "" : danhMuc;
            this.chatLieu = chatLieu == null ? "" : chatLieu;
            this.xuatXu = xuatXu == null ? "" : xuatXu;
            this.ngayTao = ngayTao;
            this.bienThe = bienThe == null ? List.of() : List.copyOf(bienThe);
            this.hinhAnh = hinhAnh == null ? "" : hinhAnh;

            BigDecimal min = null;
            BigDecimal max = null;
            int tong = 0;
            boolean coHang = this.bienThe.stream().anyMatch(b -> b.ton > 0);
            for (BienThe b : this.bienThe) {
                tong += b.ton;
                if (b.gia == null) continue;
                if (coHang && b.ton <= 0) continue;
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

    public interface Nguon {
        List<SanPhamIdx> sanPhams();
        List<DonHangIdx> donCuaKhach(Long khachHangId, int gioiHan);
        Optional<DonHangIdx> donTheoMa(Long khachHangId, String maDon);
    }

    public record LichSu(String nguoiGui, String noiDung) {}

    /** Kết quả trả lời có kèm danh sách sản phẩm để frontend render card. */
    public record KetQuaBot(String noiDung, List<SanPhamIdx> sanPhams) {
        public static KetQuaBot text(String s) {
            return new KetQuaBot(s == null ? "" : s, List.of());
        }
        public static KetQuaBot of(String s, List<SanPhamIdx> sps) {
            return new KetQuaBot(s == null ? "" : s, sps == null ? List.of() : List.copyOf(sps));
        }
    }

    private final Nguon nguon;

    public ChatBotEngine(Nguon nguon) {
        this.nguon = nguon;
    }

    /* ====================================================================== */
    /*                                CÔNG KHAI                               */
    /* ====================================================================== */

    public boolean canNhanVien(String noiDung) {
        String s = chuanHoa(noiDung);
        return coCum(s, "nhan vien", "tu van vien", "gap nguoi", "nguoi that", "tong dai",
                "khieu nai", "hotline", "gap admin", "ho tro truc tiep");
    }

    /** Giữ tương thích ngược với code cũ. */
    public String traLoi(String noiDung, Long khachHangId, String tenKhach, List<LichSu> lichSu) {
        return traLoiDayDu(noiDung, khachHangId, tenKhach, lichSu).noiDung();
    }

    /** API mới: trả về nội dung + danh sách sản phẩm gợi ý. */
    public KetQuaBot traLoiDayDu(String noiDung, Long khachHangId, String tenKhach, List<LichSu> lichSu) {
        String raw = noiDung == null ? "" : noiDung.trim();
        String s = chuanHoa(raw);
        List<LichSu> ls = lichSu == null ? List.of() : lichSu;

        if (s.isBlank()) return KetQuaBot.text("Bạn muốn hỏi gì về FShop nhỉ? 😊");
        if (canNhanVien(raw)) return KetQuaBot.text(TIN_CHUYEN_NHAN_VIEN);

        List<String> tokens = tach(s);
        List<SanPhamIdx> sps = nguon.sanPhams();
        if (sps == null) sps = List.of();

        Rang rang = phanTichRang(raw, s, tokens, sps);
        Double chanCm = timChieuDaiChan(raw);
        List<Diem> khop = timSanPham(s, tokens, sps);
        boolean sanPhamManh = !khop.isEmpty() && (khop.get(0).diem >= 100 || khop.get(0).soTuTrungTen >= 2);

        // 1. Xã giao ngắn
        if (tokens.size() <= 5 && khop.isEmpty() && !rang.coRang()) {
            if (coCum(s, "cam on", "thanks", "thank you", "thank", "tks", "cam on nhieu")) {
                return KetQuaBot.text("Rất vui được hỗ trợ bạn! Cần gì cứ nhắn mình nhé 😊");
            }
            if (coCum(s, "tam biet", "bye", "goodbye", "hen gap lai")) {
                return KetQuaBot.text("Cảm ơn bạn đã ghé FShop! Hẹn gặp lại bạn nhé 👋");
            }
            if (coCum(s, "xin chao", "chao", "hello", "hi", "alo", "shop oi", "hey", "chao shop")) {
                return KetQuaBot.text(loiChao(tenKhach));
            }
        }
        if (coCum(s, "ban la ai", "la ai", "ten gi", "ban la bot", "tro ly")
                && tokens.size() <= 6 && khop.isEmpty()) {
            return KetQuaBot.text("Mình là trợ lý ảo của FShop 🤖 — luôn trực 24/7 để tra giá, kiểm tra size/màu còn hàng, "
                    + "tra đơn hàng và giải đáp chính sách. Cần người thật, hãy gõ \"gặp nhân viên\" nhé!");
        }

        // 2. Chính sách / nghiệp vụ
        Y y = doanYDinh(s);
        if (y != null && y.chinhSach && y.diem >= 3) {
            switch (y.loai) {
                case DON_HANG:
                    return KetQuaBot.text(traLoiDonHang(raw, khachHangId));
                case VAN_CHUYEN:
                    return KetQuaBot.text("🚚 Vận chuyển FShop:\n"
                            + "• Phí ship được tính theo địa chỉ nhận hàng và hiển thị ở bước Thanh toán.\n"
                            + "• Mã Freeship (mục Khuyến mãi) sẽ miễn phí vận chuyển.\n"
                            + "• Thời gian giao phụ thuộc khu vực: nội thành thường nhanh hơn tỉnh xa.");
                case DOI_TRA:
                    return KetQuaBot.text("🔁 Chính sách hoàn hàng: FShop hỗ trợ hoàn hàng trong 7 ngày nếu sản phẩm có lỗi.\n"
                            + "Cách làm: vào mục \"Đơn hàng\" → chọn đơn đã giao → \"Hoàn hàng\". "
                            + "Cần hỗ trợ nhanh, gõ \"gặp nhân viên\" kèm mã đơn nhé.");
                case THANH_TOAN:
                    return KetQuaBot.text("💳 FShop hỗ trợ 2 cách thanh toán:\n"
                            + "• Tiền mặt khi nhận hàng (COD).\n"
                            + "• Chuyển khoản qua SePay (quét mã QR).\n"
                            + "Bạn chọn phương thức ở bước Thanh toán khi đặt hàng nhé.");
                case HUY_DON:
                    return KetQuaBot.text("Để hủy đơn, bạn gõ \"gặp nhân viên\" kèm mã đơn (dạng HD...) — "
                            + "đơn chưa được xác nhận thường hủy được ngay. "
                            + "Đơn chuyển khoản chưa thanh toán sẽ tự hủy khi hết thời gian chờ.");
                case CHINH_HANG:
                    return KetQuaBot.text("✅ FShop cam kết bán giày chính hãng, chất lượng đảm bảo. "
                            + "Nếu có lỗi sản phẩm, bạn được hoàn hàng trong 7 ngày.");
                case KHUYEN_MAI:
                    return KetQuaBot.text("🎁 Bạn xem mục \"Khuyến mãi\" trên thanh menu để cập nhật chương trình và mã giảm giá đang chạy. "
                            + "Mã giảm giá nhập ở bước Thanh toán nhé!");
                case DIA_CHI:
                    return KetQuaBot.text("🏬 Bạn xem địa chỉ và giờ làm việc ở mục \"Liên hệ\". "
                            + "Cần hỗ trợ ngay, gõ \"gặp nhân viên\" nhé.");
                case BAO_QUAN:
                    return KetQuaBot.text("🧼 Mẹo giữ giày bền đẹp:\n"
                            + "• Vệ sinh bằng bàn chải mềm + nước xà phòng loãng, không ngâm lâu.\n"
                            + "• Không phơi nắng gắt, để nơi khô thoáng.\n"
                            + "• Dùng túi hút ẩm hoặc giấy báo nhét trong giày khi không dùng.");
                case TAI_KHOAN:
                    return KetQuaBot.text("👤 Bạn có thể đăng ký / đăng nhập ở góc phải thanh menu. "
                            + "Quên mật khẩu thì dùng chức năng \"Quên mật khẩu\" trên form đăng nhập nhé.");
                default:
                    break;
            }
        }

        // 3. Gợi ý size theo chiều dài bàn chân
        if (chanCm != null) {
            return goiYSizeTheoChan(chanCm, khop, rang, sps);
        }

        // 4. Hỏi nối tiếp (ngữ cảnh)
        // Không gộp ngữ cảnh cũ khi khách hỏi xếp hạng toàn shop (đắt/rẻ/mới nhất)
        // để tránh "dính" size/màu từ tin trước → trả lời lệch.
        if (khop.isEmpty() && !ls.isEmpty() && !rang.datNhat && !rang.reNhat && !rang.moiNhat
                && laHoiNoiTiep(s, tokens, rang)) {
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

        // 5. Clarification khi thiếu thông tin
        boolean goiY = y != null && y.loai == Loai.TU_VAN && y.diem >= 3;
        boolean coYDinhTimSp = !khop.isEmpty() || rang.coRang() || goiY
                || coCum(s, "gia", "bao nhieu", "san pham", "giay", "mua", "con hang", "het hang",
                "tim", "mau", "dep", "goi y", "tu van", "nen mua", "hop");

        if (coYDinhTimSp && khop.isEmpty() && !rang.coRang()) {
            return KetQuaBot.text("Bạn muốn tìm loại giày nào ạ? 👟\n"
                    + "Ví dụ:\n"
                    + "• Giày chạy bộ dưới 2 triệu\n"
                    + "• Nike size 42 màu đen\n"
                    + "• Giày đá banh giá sinh viên\n"
                    + "Hoặc cho mình biết: thương hiệu / ngân sách / size / mục đích dùng nhé!");
        }

        if (coYDinhTimSp && !khop.isEmpty() && !rang.coRang() && khop.get(0).diem < 80 && !sanPhamManh) {
            SanPhamIdx top = khop.get(0).sp;
            String goiYTen = !top.hang.isBlank() ? top.hang : top.ten;
            return KetQuaBot.text("Mình thấy bạn đang quan tâm tới \"" + goiYTen + "\".\n"
                    + "Bạn cho mình thêm thông tin để lọc chính xác hơn nhé:\n"
                    + "• Ngân sách khoảng bao nhiêu?\n"
                    + "• Size chân bạn?\n"
                    + "• Màu yêu thích?\n"
                    + "Ví dụ: \"" + goiYTen + " dưới 2 triệu size 42\"");
        }

        // 6. Tìm / gợi ý sản phẩm
        if (!khop.isEmpty() || rang.coRang() || goiY) {
            return traLoiSanPham(s, khop, rang, sps, sanPhamManh, goiY, ls, tokens);
        }

        // 7. Ý định yếu còn lại
        if (y != null && y.diem >= 1) {
            if (y.loai == Loai.SIZE) {
                return KetQuaBot.text("📏 Để chọn size, bạn có thể dùng tính năng \"AI đo size\" ở trang chi tiết sản phẩm, "
                        + "hoặc cho mình biết chiều dài bàn chân (ví dụ \"chân dài 26cm\") để mình gợi ý ngay. "
                        + "Mẹo: chân bè nên chọn lớn hơn nửa size.");
            }
            if (y.loai == Loai.DON_HANG) return KetQuaBot.text(traLoiDonHang(raw, khachHangId));
            if (y.loai == Loai.VAN_CHUYEN) {
                return KetQuaBot.text("🚚 Phí ship được tính theo địa chỉ nhận hàng và hiển thị ở bước Thanh toán. "
                        + "Dùng mã Freeship ở mục Khuyến mãi để được miễn phí vận chuyển nhé.");
            }
            if (y.loai == Loai.DOI_TRA) {
                return KetQuaBot.text("🔁 FShop hỗ trợ hoàn hàng trong 7 ngày nếu sản phẩm có lỗi. Gõ \"gặp nhân viên\" để được hỗ trợ nhanh nhé.");
            }
            if (y.loai == Loai.THANH_TOAN) {
                return KetQuaBot.text("💳 Bạn có thể thanh toán khi nhận hàng (COD) hoặc chuyển khoản qua SePay ở bước Thanh toán nhé.");
            }
        }

        if (coYDinhTimSp) {
            return KetQuaBot.text("Bạn cho mình biết tên hoặc thương hiệu giày (ví dụ: Nike, Adidas, Puma, Converse), "
                    + "kèm ngân sách / size / màu nếu có (ví dụ \"giày Nike dưới 2 triệu size 42\") "
                    + "để mình tra giá và tình trạng hàng nhé 👟");
        }

        if (coCum(s, "xin chao", "chao", "hello", "hi", "alo", "shop oi", "hey")) {
            return KetQuaBot.text(loiChao(tenKhach));
        }

        // 8. Không hiểu → sau 2 lần mời gặp nhân viên
        int soLanKhongHieu = 0;
        for (int i = ls.size() - 1; i >= 0 && soLanKhongHieu < 2; i--) {
            LichSu m = ls.get(i);
            if ("BOT".equals(m.nguoiGui())) {
                if (m.noiDung() != null && m.noiDung().startsWith(MO_DAU_KHONG_HIEU)) soLanKhongHieu++;
                else break;
            }
        }
        if (soLanKhongHieu >= 1) {
            return KetQuaBot.text(MO_DAU_KHONG_HIEU + " 😅 — để được hỗ trợ chính xác nhất, "
                    + "bạn gõ \"gặp nhân viên\" để mình chuyển cho nhân viên FShop nhé!");
        }
        return KetQuaBot.text(MO_DAU_KHONG_HIEU + " 😅\n"
                + "Bạn có thể hỏi về: giá/size/màu sản phẩm, đơn hàng của bạn, vận chuyển, hoàn hàng, thanh toán, khuyến mãi.\n"
                + "Hoặc gõ \"gặp nhân viên\" để được hỗ trợ trực tiếp.");
    }

    /* ====================================================================== */
    /*                              TRẢ LỜI SẢN PHẨM                          */
    /* ====================================================================== */

    private KetQuaBot traLoiSanPham(String s, List<Diem> khop, Rang rang, List<SanPhamIdx> tatCa,
                                    boolean sanPhamManh, boolean goiY, List<LichSu> ls, List<String> tokens) {
        List<SanPhamIdx> coSo = new ArrayList<>();
        Map<Long, Integer> diemTheoId = new LinkedHashMap<>();
        for (Diem d : khop) {
            coSo.add(d.sp);
            diemTheoId.put(d.sp.id, d.diem);
        }
        boolean khongNeuTen = coSo.isEmpty();
        if (khongNeuTen) coSo.addAll(tatCa);

        List<SanPhamIdx> loc = new ArrayList<>();
        for (SanPhamIdx sp : coSo) {
            if (rang.phuHop(sp)) loc.add(sp);
        }

        Comparator<SanPhamIdx> theoLienQuan = Comparator
                .comparingInt((SanPhamIdx sp) -> -diemTheoId.getOrDefault(sp.id, 0))
                .thenComparing(sp -> sp.tonTong > 0 ? 0 : 1)
                .thenComparing(sp -> sp.giaMin == null ? BigDecimal.valueOf(Long.MAX_VALUE) : sp.giaMin);

        if (rang.reNhat) {
            // Rẻ nhất: ưu tiên giá min thấp, còn hàng trước
            loc.sort(Comparator
                    .comparing((SanPhamIdx sp) -> sp.tonTong > 0 ? 0 : 1)
                    .thenComparing(sp -> sp.giaMin == null ? BigDecimal.valueOf(Long.MAX_VALUE) : sp.giaMin));
        } else if (rang.datNhat) {
            // Đắt nhất: ưu tiên giá max cao, còn hàng trước — không phụ thuộc size/lịch sử
            loc.sort(Comparator
                    .comparing((SanPhamIdx sp) -> sp.tonTong > 0 ? 0 : 1)
                    .thenComparing((SanPhamIdx sp) -> sp.giaMax == null ? BigDecimal.ZERO : sp.giaMax).reversed());
        } else if (rang.moiNhat) {
            loc.sort(Comparator.comparing((SanPhamIdx sp) -> sp.ngayTao == null ? LocalDateTime.MIN : sp.ngayTao).reversed());
        } else {
            loc.sort(theoLienQuan);
        }

        if (loc.isEmpty()) {
            return KetQuaBot.text(khongCoKetQua(coSo, rang, khongNeuTen));
        }

        // Chi tiết 1 sản phẩm khi match mạnh
        boolean chiTiet = !khongNeuTen && (sanPhamManh && !khop.isEmpty() && khop.get(0).diem >= 100
                && (khop.size() == 1 || khop.get(1).diem < 100));
        if (chiTiet) {
            SanPhamIdx sp = loc.get(0);
            return KetQuaBot.of(chiTietSanPham(sp, rang, s), List.of(sp));
        }

        StringBuilder sb = new StringBuilder();
        String moTa = rang.moTa();
        // Ưu tiên tiêu đề xếp hạng giá — tránh hiện nhầm "size XX" khi khách hỏi đắt/rẻ nhất
        if (rang.datNhat) {
            sb.append("Những mẫu đắt / cao cấp nhất tại FShop hiện tại ✨\n");
        } else if (rang.reNhat) {
            sb.append("Những mẫu giá tốt / rẻ nhất tại FShop hiện tại 💸\n");
        } else if (khongNeuTen && goiY && !rang.coRang()) {
            sb.append("Mình gợi ý vài mẫu đang còn hàng tại FShop 👟\n");
        } else if (rang.moiNhat && (moTa == null || moTa.isEmpty())) {
            sb.append("Những mẫu mới nhất tại FShop 🆕\n");
        } else if (moTa != null && !moTa.isEmpty()) {
            sb.append("Mình tìm được ").append(Math.min(loc.size(), 4)).append(" mẫu ").append(moTa).append(" 👟\n");
        } else {
            sb.append("Mình tìm được các sản phẩm phù hợp 👟\n");
        }

        List<SanPhamIdx> top = new ArrayList<>();
        int dem = 0;
        for (SanPhamIdx sp : loc) {
            if (dem++ >= 4) break;
            top.add(sp);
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
        return KetQuaBot.of(sb.toString(), top);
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
        if (!sp.chatLieu.isBlank()) sb.append("\n🧵 Chất liệu: ").append(sp.chatLieu);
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

    private KetQuaBot goiYSizeTheoChan(double cm, List<Diem> khop, Rang rang, List<SanPhamIdx> tatCa) {
        // Công thức gần đúng phổ biến: size ≈ cm * 1.5 (EUR)
        int sizeGoiY = (int) Math.round(cm * 1.5);
        if (sizeGoiY < 35) sizeGoiY = 35;
        if (sizeGoiY > 47) sizeGoiY = 47;

        StringBuilder sb = new StringBuilder();
        sb.append("📏 Với chiều dài bàn chân khoảng ").append(chuoiSo(cm)).append(" cm, "
                + "mình gợi ý size khoảng ").append(sizeGoiY).append(" (tham khảo).\n");
        sb.append("• Chân bè / rộng: nên +0.5 size.\n");
        sb.append("• Chân thon: có thể giữ nguyên hoặc −0.5 size.\n");

        Rang r2 = rang.copy();
        r2.size = String.valueOf(sizeGoiY);

        List<SanPhamIdx> ungVien = new ArrayList<>();
        if (!khop.isEmpty() && khop.get(0).diem >= 60) {
            for (Diem d : khop) if (r2.phuHop(d.sp) && d.sp.tonTong > 0) ungVien.add(d.sp);
        }
        if (ungVien.isEmpty()) {
            for (SanPhamIdx sp : tatCa) {
                if (r2.phuHop(sp) && sp.tonTong > 0) ungVien.add(sp);
                if (ungVien.size() >= 4) break;
            }
        }
        if (!ungVien.isEmpty()) {
            sb.append("\nMột số mẫu còn size ").append(sizeGoiY).append(":");
            List<SanPhamIdx> top = ungVien.stream().limit(4).toList();
            for (SanPhamIdx sp : top) sb.append('\n').append(dongSanPham(sp, r2));
            return KetQuaBot.of(sb.toString(), top);
        }
        sb.append("\nHiện chưa thấy mẫu nào còn đúng size này. Bạn thử hỏi \"giày size ")
                .append(sizeGoiY).append("\" hoặc gõ \"gặp nhân viên\" nhé.");
        return KetQuaBot.text(sb.toString());
    }

    /* ====================================================================== */
    /*                              ĐƠN HÀNG                                  */
    /* ====================================================================== */

    private static final Pattern MA_DON = Pattern.compile("(?i)\\b[a-z]{0,3}\\d{5,}\\b");
    private static final DateTimeFormatter NGAY = DateTimeFormatter.ofPattern("dd/MM/yyyy");

    private String traLoiDonHang(String raw, Long khachHangId) {
        if (khachHangId == null) {
            return "Để tra cứu đơn hàng, bạn vui lòng đăng nhập trước nhé. "
                    + "Sau khi đăng nhập, gõ \"đơn hàng của tôi\" hoặc gửi mã đơn (HD...) để mình kiểm tra.";
        }
        Matcher m = MA_DON.matcher(raw);
        if (m.find()) {
            String ma = m.group().toUpperCase(Locale.ROOT);
            return nguon.donTheoMa(khachHangId, ma)
                    .map(this::chiTietDon)
                    .orElse("Không tìm thấy đơn " + ma + " thuộc tài khoản của bạn. "
                            + "Kiểm tra lại mã hoặc gõ \"đơn hàng của tôi\" để xem danh sách nhé.");
        }
        List<DonHangIdx> ds = nguon.donCuaKhach(khachHangId, 5);
        if (ds.isEmpty()) {
            return "Bạn chưa có đơn hàng nào trên hệ thống. "
                    + "Khi đặt hàng xong, gõ \"đơn hàng của tôi\" để theo dõi nhé!";
        }
        StringBuilder sb = new StringBuilder("📦 Các đơn gần đây của bạn:\n");
        for (DonHangIdx d : ds) {
            sb.append("\n• ").append(d.ma)
                    .append(" — ").append(d.trangThai == null ? "—" : d.trangThai)
                    .append(" — ").append(d.tong == null ? "—" : tien(d.tong));
            if (d.ngayLap != null) sb.append(" (").append(NGAY.format(d.ngayLap)).append(')');
        }
        sb.append("\n\nGửi mã đơn cụ thể (ví dụ HD12345) để xem chi tiết hơn nhé.");
        return sb.toString();
    }

    private String chiTietDon(DonHangIdx d) {
        StringBuilder sb = new StringBuilder();
        sb.append("📦 Đơn ").append(d.ma).append('\n');
        sb.append("Trạng thái: ").append(d.trangThai == null ? "—" : d.trangThai).append('\n');
        if (d.tong != null) sb.append("Tổng: ").append(tien(d.tong)).append('\n');
        if (d.ngayLap != null) sb.append("Ngày lập: ").append(NGAY.format(d.ngayLap)).append('\n');
        sb.append("\nCần hỗ trợ thêm về đơn này, gõ \"gặp nhân viên\" kèm mã đơn nhé.");
        return sb.toString();
    }

    /* ====================================================================== */
    /*                              Ý ĐỊNH                                    */
    /* ====================================================================== */

    private enum Loai {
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
        final String[] manh;
        final String[] yeu;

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
    /*                              TÌM SẢN PHẨM + SYNONYM                    */
    /* ====================================================================== */

    private static final class Diem {
        final SanPhamIdx sp;
        final int diem;
        final int soTuTrungTen;
        final boolean tenHoacHang;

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

    /** Đồng nghĩa / mục đích sử dụng. */
    private static final Map<String, List<String>> SYNONYM = Map.ofEntries(
            Map.entry("chay bo", List.of("running", "chay", "run", "jogging", "the thao")),
            Map.entry("da banh", List.of("football", "soccer", "futsal", "bong da", "san co", "da bong")),
            Map.entry("bong ro", List.of("basketball", "bongro")),
            Map.entry("di hoc", List.of("hoc sinh", "sinh vien", "daily", "hang ngay")),
            Map.entry("di lam", List.of("cong so", "office", "lich su")),
            Map.entry("the thao", List.of("sport", "training", "tap luyen")),
            Map.entry("cao cap", List.of("premium", "hang hieu", "xin", "dat")),
            Map.entry("re", List.of("gia re", "sinh vien", "hoc sinh", "tiet kiem", "binh dan")),
            Map.entry("nike", List.of("nik", "nai ki", "nai")),
            Map.entry("adidas", List.of("adi", "adiddas", "addidas")),
            Map.entry("puma", List.of("pum")),
            Map.entry("converse", List.of("conve", "cvs", "all star")),
            Map.entry("vans", List.of("van"))
    );

    private static List<String> moRongToken(List<String> tokens) {
        Set<String> kq = new LinkedHashSet<>(tokens);
        String joined = String.join(" ", tokens);
        for (var e : SYNONYM.entrySet()) {
            if (joined.contains(e.getKey()) || tokens.contains(e.getKey())) {
                kq.addAll(e.getValue());
            }
            for (String v : e.getValue()) {
                if (tokens.contains(v)) {
                    kq.add(e.getKey());
                    kq.addAll(e.getValue());
                }
            }
        }
        return new ArrayList<>(kq);
    }

    private List<Diem> timSanPham(String s, List<String> tokens, List<SanPhamIdx> sps) {
        List<String> tuKhoa = new ArrayList<>();
        for (String t : tokens) {
            if (t.length() >= 2 && !TU_BO_QUA.contains(t) && !t.matches("\\d+")) tuKhoa.add(t);
        }
        tuKhoa = moRongToken(tuKhoa);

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
                    diem += 18;
                }
            }

            // Ưu tiên còn hàng & nhiều biến thể
            if (sp.tonTong > 0) diem += 8;
            else diem -= 15;
            if (sp.bienThe.size() >= 3) diem += 3;

            if (diem >= 20) {
                kq.add(new Diem(sp, diem, trungTen, tenHoacHang));
            }
        }
        kq.sort(Comparator
                .comparingInt((Diem d) -> -d.diem)
                .thenComparing(d -> d.sp.tonTong > 0 ? 0 : 1)
                .thenComparing(d -> d.sp.giaMin == null ? BigDecimal.valueOf(Long.MAX_VALUE) : d.sp.giaMin));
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
        return true;
    }

    /* ====================================================================== */
    /*                              RÀNG BUỘC (GIÁ / SIZE / MÀU)              */
    /* ====================================================================== */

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
                if ((size != null || mauN != null) && b.ton <= 0) continue;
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
        phanTichGia(nhe, r);

        Matcher ms = Pattern.compile("\\b(?:size|sz|co|so)\\s*(\\d{2}(?:[.,]5)?)\\b").matcher(nhe);
        if (ms.find()) {
            r.size = chuanHoaSize(ms.group(1));
        } else {
            Matcher m2 = Pattern.compile("\\b(\\d{2}(?:[.,]5)?)\\s*(?:size|sz)\\b").matcher(nhe);
            if (m2.find()) {
                r.size = chuanHoaSize(m2.group(1));
            } else {
                Matcher m3 = Pattern.compile("(?<![\\d.,])(\\d{2}(?:[.,]5)?)(?![\\d.,])(?!\\s*(?:cm|mm|k\\b|tr\\b|trieu|nghin|ngan|%|d\\b|dong|vnd|ngay))")
                        .matcher(nhe);
                while (m3.find()) {
                    double v = Double.parseDouble(m3.group(1).replace(',', '.'));
                    if (v >= 35 && v <= 47) {
                        r.size = chuanHoaSize(m3.group(1));
                        break;
                    }
                }
            }
        }

        Set<String> tuDoiTuong = new HashSet<>(Arrays.asList("mau", "giay", "sneaker", "doi"));
        for (SanPhamIdx sp : sps) {
            tuDoiTuong.addAll(sp.hangTokens);
            tuDoiTuong.addAll(sp.tenTokens);
        }
        for (int i = 0; i < tokens.size(); i++) {
            String t = tokens.get(i);
            if (!TU_MAU.contains(t)) continue;
            String truoc = i > 0 ? tokens.get(i - 1) : "";
            if (tuDoiTuong.contains(truoc)) {
                String day = t;
                if (t.equals("xanh") && i + 1 < tokens.size()
                        && Set.of("duong", "la", "navy", "reu").contains(tokens.get(i + 1))) {
                    day = t + " " + tokens.get(i + 1);
                }
                r.mauN = day;
                r.mauHienThi = tenMauHienThi(day, sps);
                break;
            }
        }

        // Xếp hạng giá: nhận diện rộng hơn (đắt nhất / rẻ nhất / giá cao nhất…)
        r.reNhat = coCum(s,
                "re nhat", "gia re nhat", "re nhat", "gia thap nhat", "thap nhat",
                "gia re", "tiet kiem", "re re", "gia mem", "binh dan",
                "re nhat shop", "loai nao re", "giay re nhat");
        r.datNhat = coCum(s,
                "dat nhat", "gia dat nhat", "gia cao nhat", "cao nhat", "mac nhat",
                "dat tien nhat", "cao cap nhat", "hang sang", "flagship", "cao cap",
                "dat nhat shop", "loai nao dat", "giay dat nhat", "dat cua shop");
        r.moiNhat = coCum(s, "moi nhat", "moi ve", "hang moi", "new arrival", "vua ve");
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

    private static String phanTichGia(String nhe, Rang r) {
        List<GiaTim> ds = new ArrayList<>();
        Matcher m1 = GIA_TRIEU.matcher(nhe);
        while (m1.find()) {
            double v = Double.parseDouble(m1.group(1).replace(',', '.'));
            if (m1.group(3) != null) v += Double.parseDouble(m1.group(3)) / 1000.0;
            ds.add(new GiaTim(BigDecimal.valueOf(v * 1_000_000L), m1.start(), m1.end()));
        }
        Matcher m2 = GIA_NGHIN.matcher(nhe);
        while (m2.find()) {
            if (trungVung(ds, m2.start(), m2.end())) continue;
            double v = Double.parseDouble(m2.group(1).replace(',', '.'));
            ds.add(new GiaTim(BigDecimal.valueOf(v * 1_000L), m2.start(), m2.end()));
        }
        Matcher m3 = GIA_SO_DAY.matcher(nhe);
        while (m3.find()) {
            if (trungVung(ds, m3.start(), m3.end())) continue;
            String so = m3.group(1).replace(".", "").replace(",", "");
            try {
                ds.add(new GiaTim(new BigDecimal(so), m3.start(), m3.end()));
            } catch (Exception ignored) {}
        }
        ds.sort(Comparator.comparingInt(g -> g.bat));

        String khung = " " + nhe + " ";
        if (ds.isEmpty()) return nhe;

        if (ds.size() >= 2 && (khung.contains(" tu ") || khung.contains(" den ") || khung.contains(" - "))) {
            r.giaMin = ds.get(0).gia.min(ds.get(1).gia);
            r.giaMax = ds.get(0).gia.max(ds.get(1).gia);
        } else {
            GiaTim g = ds.get(0);
            String truoc = nhe.substring(Math.max(0, g.bat - 12), g.bat);
            if (truoc.contains("duoi") || truoc.contains("max") || truoc.contains("<") || truoc.contains("re hon")) {
                r.giaMax = g.gia;
            } else if (truoc.contains("tren") || truoc.contains("tu ") || truoc.contains(">") || truoc.contains("dat hon")) {
                r.giaMin = g.gia;
            } else if (truoc.contains("khoang") || truoc.contains("tam") || truoc.contains("vao khoang")) {
                r.giaMin = g.gia.multiply(BigDecimal.valueOf(0.85));
                r.giaMax = g.gia.multiply(BigDecimal.valueOf(1.15));
            } else {
                r.giaMax = g.gia; // mặc định hiểu là "dưới X"
            }
        }
        return nhe;
    }

    private static boolean trungVung(List<GiaTim> ds, int bat, int ket) {
        for (GiaTim g : ds) if (!(ket <= g.bat || bat >= g.ket)) return true;
        return false;
    }

    private static String nhe(String input) {
        return chuanHoa(input);
    }

    /* ====================================================================== */
    /*                              TIỆN ÍCH                                  */
    /* ====================================================================== */

    private static final Pattern CHAN_CM = Pattern.compile(
            "(?i)(?:chan\\s*(?:dai|dai\\s*khoang)?|dai\\s*chan|ban\\s*chan)\\s*(?:khoang|tam)?\\s*(\\d{2}(?:[.,]\\d+)?)\\s*cm");

    private static Double timChieuDaiChan(String raw) {
        Matcher m = CHAN_CM.matcher(chuanHoa(raw));
        if (m.find()) {
            try {
                return Double.parseDouble(m.group(1).replace(',', '.'));
            } catch (Exception ignored) {}
        }
        Matcher m2 = Pattern.compile("(\\d{2}(?:[.,]\\d+)?)\\s*cm").matcher(chuanHoa(raw));
        if (m2.find() && coCum(chuanHoa(raw), "chan", "dai chan", "ban chan", "do size")) {
            try {
                double v = Double.parseDouble(m2.group(1).replace(',', '.'));
                if (v >= 20 && v <= 35) return v;
            } catch (Exception ignored) {}
        }
        return null;
    }

    private static boolean laHoiNoiTiep(String s, List<String> tokens, Rang rang) {
        if (rang.coRang()) return true;
        if (tokens.size() <= 6 && (coCum(s, "con", "con khong", "con size", "con mau", "con hang",
                "size nao", "mau nao", "gia bao nhieu", "bao nhieu", "the nao"))) return true;
        return tokens.size() <= 4;
    }

    private String timNguCanhSanPham(List<LichSu> ls, List<SanPhamIdx> sps) {
        for (int i = ls.size() - 1; i >= 0; i--) {
            LichSu m = ls.get(i);
            if (!"KHACH".equals(m.nguoiGui()) && !"BOT".equals(m.nguoiGui())) continue;
            String c = chuanHoa(m.noiDung());
            List<Diem> d = timSanPham(c, tach(c), sps);
            if (!d.isEmpty() && d.get(0).diem >= 40) {
                return m.noiDung();
            }
        }
        return null;
    }

    private String loiChao(String tenKhach) {
        if (tenKhach != null && !tenKhach.isBlank()) {
            return "Xin chào " + tenKhach + "! 👟 Mình là trợ lý ảo FShop. "
                    + "Bạn cần tìm giày, tra đơn hàng hay hỏi chính sách gì cứ nói mình nhé!";
        }
        return LOI_CHAO;
    }

    private static List<String> sizeConHang(SanPhamIdx sp, String mauN) {
        LinkedHashSet<String> kq = new LinkedHashSet<>();
        for (BienThe b : sp.bienThe) {
            if (b.ton <= 0) continue;
            if (mauN != null && !b.mauN.contains(mauN)) continue;
            if (!b.size.isBlank()) kq.add(b.size);
        }
        return new ArrayList<>(kq);
    }

    private static List<String> mauConHang(SanPhamIdx sp) {
        LinkedHashSet<String> kq = new LinkedHashSet<>();
        for (BienThe b : sp.bienThe) {
            if (b.ton > 0 && !b.mau.isBlank()) kq.add(b.mau);
        }
        return new ArrayList<>(kq);
    }

    private static String noiGon(List<String> ds, int toiDa) {
        if (ds.size() <= toiDa) return String.join(", ", ds);
        return String.join(", ", ds.subList(0, toiDa)) + "...";
    }

    private static String khoangGia(BigDecimal min, BigDecimal max) {
        if (min == null && max == null) return "Liên hệ";
        if (min != null && max != null && min.compareTo(max) == 0) return tien(min);
        if (min != null && max != null) return tien(min) + " – " + tien(max);
        if (min != null) return "từ " + tien(min);
        return "dưới " + tien(max);
    }

    private static String tien(BigDecimal v) {
        return String.format(Locale.GERMANY, "%,.0f", v) + "đ";
    }

    private static String chuoiSo(double v) {
        return v == Math.rint(v) ? String.valueOf((long) v) : String.valueOf(v).replace('.', ',');
    }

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