package com.example.bangiay.service;

import com.example.bangiay.entity.ChuongTrinhGiamGia;
import com.example.bangiay.entity.HoaDon;
import com.example.bangiay.entity.MaGiamGia;
import com.example.bangiay.entity.SanPham;
import com.example.bangiay.entity.SanPhamChiTiet;
import com.example.bangiay.repository.ChuongTrinhGiamGiaRepository;
import com.example.bangiay.repository.HoaDonRepository;
import com.example.bangiay.repository.MaGiamGiaRepository;
import com.example.bangiay.repository.SanPhamChiTietRepository;
import com.example.bangiay.repository.SanPhamRepository;
import com.example.bangiay.service.AiChatService.AiYeuCau;
import com.example.bangiay.service.ChatBotEngine.BienThe;
import com.example.bangiay.service.ChatBotEngine.DonHangIdx;
import com.example.bangiay.service.ChatBotEngine.KetQuaBot;
import com.example.bangiay.service.ChatBotEngine.LichSu;
import com.example.bangiay.service.ChatBotEngine.SanPhamIdx;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;

import java.time.LocalDateTime;
import java.util.*;

/**
 * Bot "AI-first": {@link AiChatService} (Gemini) trả lời mọi câu hỏi dựa trên dữ liệu thật của shop
 * (sản phẩm, tồn kho, khuyến mãi, đơn hàng của chính khách, chính sách) nên đúng với điều khách hỏi.
 *
 * <p>{@link ChatBotEngine} (rule-based) vẫn chạy trước để:
 * <ul>
 *   <li>nhận ra yêu cầu gặp nhân viên;</li>
 *   <li>cung cấp "kết quả tra cứu nhanh" (tra đơn, gợi ý size theo cm, lọc theo giá/màu...) làm dữ kiện cho AI;</li>
 *   <li>làm phương án dự phòng khi AI chưa cấu hình, hết quota, timeout hoặc lỗi — khách vẫn luôn có câu trả lời.</li>
 * </ul>
 */
@Service
public class ChatBotService {

    private static final Logger log = LoggerFactory.getLogger(ChatBotService.class);

    public static final String TIN_CHUYEN_NHAN_VIEN = ChatBotEngine.TIN_CHUYEN_NHAN_VIEN;
    public static final String LOI_CHAO = ChatBotEngine.LOI_CHAO;

    private static final long CACHE_MS = 60_000L;
    private static final int MAX_KHUYEN_MAI = 8;

    private final SanPhamRepository sanPhamRepository;
    private final SanPhamChiTietRepository sanPhamChiTietRepository;
    private final HoaDonRepository hoaDonRepository;
    private final MaGiamGiaRepository maGiamGiaRepository;
    private final ChuongTrinhGiamGiaRepository chuongTrinhGiamGiaRepository;
    private final AiChatService aiChatService;
    private final ChatBotEngine engine;
    private final int maxSanPhamContext;

    private volatile List<SanPhamIdx> chiMuc = List.of();
    private volatile long chiMucLuc = 0L;
    private volatile String khuyenMai = "";
    private volatile long khuyenMaiLuc = 0L;

    public ChatBotService(SanPhamRepository sanPhamRepository,
                          SanPhamChiTietRepository sanPhamChiTietRepository,
                          HoaDonRepository hoaDonRepository,
                          MaGiamGiaRepository maGiamGiaRepository,
                          ChuongTrinhGiamGiaRepository chuongTrinhGiamGiaRepository,
                          AiChatService aiChatService,
                          @Value("${chat.ai.max-products:12}") int maxSanPhamContext) {
        this.sanPhamRepository = sanPhamRepository;
        this.sanPhamChiTietRepository = sanPhamChiTietRepository;
        this.hoaDonRepository = hoaDonRepository;
        this.maGiamGiaRepository = maGiamGiaRepository;
        this.chuongTrinhGiamGiaRepository = chuongTrinhGiamGiaRepository;
        this.aiChatService = aiChatService;
        this.maxSanPhamContext = Math.max(4, Math.min(30, maxSanPhamContext));
        this.engine = new ChatBotEngine(new ChatBotEngine.Nguon() {
            @Override
            public List<SanPhamIdx> sanPhams() {
                return layChiMuc();
            }

            @Override
            public List<DonHangIdx> donCuaKhach(Long khachHangId, int gioiHan) {
                return layDonCuaKhach(khachHangId, gioiHan);
            }

            @Override
            public Optional<DonHangIdx> donTheoMa(Long khachHangId, String maDon) {
                return hoaDonRepository.findByMaHoaDon(maDon)
                        .filter(h -> h.getKhachHang() != null && khachHangId != null
                                && khachHangId.equals(h.getKhachHang().getId()))
                        .map(ChatBotService::toDon);
            }
        });
    }

    public boolean canNhanVien(String noiDung) {
        return engine.canNhanVien(noiDung);
    }

    public String traLoi(String noiDung) {
        return traLoiDayDu(noiDung, null, null, List.of()).noiDung();
    }

    public String traLoi(String noiDung, Long khachHangId, String tenKhach, List<LichSu> lichSu) {
        return traLoiDayDu(noiDung, khachHangId, tenKhach, lichSu).noiDung();
    }

    public KetQuaBot traLoiDayDu(String noiDung, Long khachHangId, String tenKhach, List<LichSu> lichSu) {
        KetQuaBot kqRule = engine.traLoiDayDu(noiDung, khachHangId, tenKhach, lichSu);

        // Gặp nhân viên: luôn do rule quyết định (kèm đổi chế độ ở ChatService)
        if (TIN_CHUYEN_NHAN_VIEN.equals(kqRule.noiDung())) {
            return kqRule;
        }
        if (!aiChatService.isAvailable()) {
            return kqRule;
        }

        try {
            List<SanPhamIdx> contextSp = ChatContextBuilder.chonSanPham(
                    noiDung, lichSu, kqRule.sanPhams(), layChiMuc(), maxSanPhamContext);

            List<DonHangIdx> don = List.of();
            if (khachHangId != null && lienQuanDonHang(noiDung)) {
                don = layDonCuaKhach(khachHangId, 5);
            }

            String goiY = ChatContextBuilder.goiYHuuIch(kqRule.noiDung()) ? kqRule.noiDung() : null;
            String nguCanh = ChatContextBuilder.nguCanh(khachHangId != null, don, contextSp, goiY);
            String kienThuc = ChatContextBuilder.kienThuc(layKhuyenMai());

            return aiChatService.traLoi(new AiYeuCau(
                    noiDung, tenKhach, lichSu, contextSp, kienThuc, nguCanh));
        } catch (AiChatService.AiChatException e) {
            log.warn("[ChatBot] AI không dùng được → rule-based: {}", e.getMessage());
            return kqRule;
        } catch (Exception e) {
            log.warn("[ChatBot] AI lỗi bất ngờ → rule-based", e);
            return kqRule;
        }
    }

    /** Tra các sản phẩm theo id (giữ thứ tự id truyền vào) — dùng để dựng lại thẻ sản phẩm của tin đã lưu. */
    public List<SanPhamIdx> sanPhamTheoIds(Collection<Long> ids) {
        if (ids == null || ids.isEmpty()) return List.of();
        Map<Long, SanPhamIdx> theoId = new HashMap<>();
        for (SanPhamIdx sp : layChiMuc()) theoId.put(sp.id, sp);
        List<SanPhamIdx> kq = new ArrayList<>();
        for (Long id : ids) {
            SanPhamIdx sp = theoId.get(id);
            if (sp != null) kq.add(sp);
        }
        return kq;
    }

    private static boolean lienQuanDonHang(String noiDung) {
        String s = ChatBotEngine.chuanHoa(noiDung);
        return ChatBotEngine.coCum(s, "don hang", "don cua", "ma don", "trang thai", "da dat", "da mua",
                "toi dau", "huy don", "hoan hang", "hoan tra", "doi tra", "van don", "giao chua")
                || s.matches(".*\\bhd.*");
    }

    public void lamMoiChiMuc() {
        chiMucLuc = 0L;
        khuyenMaiLuc = 0L;
    }

    /* ====================================================================== */
    /*                               KHUYẾN MÃI                               */
    /* ====================================================================== */

    private String layKhuyenMai() {
        long now = System.currentTimeMillis();
        if (khuyenMaiLuc != 0L && now - khuyenMaiLuc < CACHE_MS) return khuyenMai;
        synchronized (this) {
            if (khuyenMaiLuc != 0L && System.currentTimeMillis() - khuyenMaiLuc < CACHE_MS) return khuyenMai;
            try {
                khuyenMai = dungKhuyenMai();
            } catch (Exception e) {
                // không có khuyến mãi không được làm hỏng cuộc chat
                log.warn("[ChatBot] Không đọc được khuyến mãi: {}", e.getMessage());
                khuyenMai = "";
            }
            khuyenMaiLuc = System.currentTimeMillis();
            return khuyenMai;
        }
    }

    private String dungKhuyenMai() {
        LocalDateTime now = LocalDateTime.now();

        List<ChatContextBuilder.Voucher> vouchers = new ArrayList<>();
        for (MaGiamGia v : maGiamGiaRepository.findAll()) {
            if (!"HOAT_DONG".equalsIgnoreCase(v.getTrangThai())) continue;
            if (v.getNgayBatDau() != null && v.getNgayBatDau().isAfter(now)) continue;
            if (v.getNgayKetThuc() != null && v.getNgayKetThuc().isBefore(now)) continue;
            int conLai = (v.getSoLuong() == null ? 0 : v.getSoLuong())
                    - (v.getSoLuongDaDung() == null ? 0 : v.getSoLuongDaDung());
            if (conLai <= 0) continue;
            vouchers.add(new ChatContextBuilder.Voucher(
                    v.getMaVoucher(), v.getTenVoucher(), v.getLoaiGiam(), v.getGiaTriGiam(),
                    v.getGiamToiDa(), v.getDonToiThieu(), v.getNgayKetThuc(), v.getHangToiThieu(), conLai));
            if (vouchers.size() >= MAX_KHUYEN_MAI) break;
        }

        List<ChatContextBuilder.ChuongTrinh> chuongTrinhs = new ArrayList<>();
        for (ChuongTrinhGiamGia c : chuongTrinhGiamGiaRepository.findByTrangThai("HOAT_DONG")) {
            if (c.getNgayBatDau() != null && c.getNgayBatDau().isAfter(now)) continue;
            if (c.getNgayKetThuc() != null && c.getNgayKetThuc().isBefore(now)) continue;
            chuongTrinhs.add(new ChatContextBuilder.ChuongTrinh(
                    c.getTenChuongTrinh(), c.getLoaiGiam(), c.getGiaTriGiam(), c.getPhamViApDung(),
                    c.getThuongHieu() != null ? c.getThuongHieu().getTenThuongHieu() : null,
                    c.getNgayKetThuc()));
            if (chuongTrinhs.size() >= MAX_KHUYEN_MAI) break;
        }
        return ChatContextBuilder.moTaKhuyenMai(vouchers, chuongTrinhs);
    }

    /* ====================================================================== */
    /*                         CHỈ MỤC SẢN PHẨM / ĐƠN HÀNG                    */
    /* ====================================================================== */

    private List<SanPhamIdx> layChiMuc() {
        long now = System.currentTimeMillis();
        List<SanPhamIdx> hienTai = chiMuc;
        if (!hienTai.isEmpty() && now - chiMucLuc < CACHE_MS) return hienTai;
        synchronized (this) {
            if (!chiMuc.isEmpty() && System.currentTimeMillis() - chiMucLuc < CACHE_MS) return chiMuc;
            chiMuc = dungChiMuc();
            chiMucLuc = System.currentTimeMillis();
            return chiMuc;
        }
    }

    private List<SanPhamIdx> dungChiMuc() {
        List<SanPham> sanPhams = sanPhamRepository.findAllWithRelations();
        List<SanPhamChiTiet> bienThe = sanPhamChiTietRepository.findAllLite();

        Map<Long, List<BienThe>> theoSp = new HashMap<>();
        for (SanPhamChiTiet v : bienThe) {
            if (v.getSanPham() == null || !hoatDong(v.getTrangThai())) continue;
            theoSp.computeIfAbsent(v.getSanPham().getId(), k -> new ArrayList<>()).add(new BienThe(
                    v.getKichCo() != null ? v.getKichCo().getTenKichCo() : "",
                    v.getMauSac() != null ? v.getMauSac().getTenMau() : "",
                    v.getGiaBan(),
                    v.getSoLuongTon() == null ? 0 : v.getSoLuongTon()));
        }

        List<SanPhamIdx> kq = new ArrayList<>();
        for (SanPham sp : sanPhams) {
            if (!hoatDong(sp.getTrangThai())) continue;
            kq.add(new SanPhamIdx(
                    sp.getId(),
                    sp.getMaSanPham(),
                    sp.getTenSanPham(),
                    sp.getThuongHieu() != null ? sp.getThuongHieu().getTenThuongHieu() : "",
                    sp.getDanhMuc() != null ? sp.getDanhMuc().getTenDanhMuc() : "",
                    sp.getChatLieu(),
                    sp.getXuatXu(),
                    sp.getNgayTao(),
                    theoSp.getOrDefault(sp.getId(), List.of()),
                    sp.getHinhAnh()
            ));
        }
        return List.copyOf(kq);
    }

    private static boolean hoatDong(String trangThai) {
        if (trangThai == null) return true;
        String t = trangThai.trim().toUpperCase(Locale.ROOT);
        return t.equals("HOAT_DONG") || t.equals("ACTIVE");
    }

    private List<DonHangIdx> layDonCuaKhach(Long khachHangId, int gioiHan) {
        if (khachHangId == null) return List.of();
        List<HoaDon> ds = new ArrayList<>(hoaDonRepository.findByKhachHang_Id(khachHangId));
        ds.sort(Comparator.comparing(HoaDon::getNgayLap, Comparator.nullsLast(Comparator.reverseOrder())));
        List<DonHangIdx> kq = new ArrayList<>();
        for (HoaDon h : ds) {
            if (kq.size() >= gioiHan) break;
            kq.add(toDon(h));
        }
        return kq;
    }

    private static DonHangIdx toDon(HoaDon h) {
        return new DonHangIdx(h.getMaHoaDon(), h.getTrangThai(), h.getTongThanhToan(), h.getNgayLap());
    }
}
