package com.example.bangiay.service;

import com.example.bangiay.entity.HoaDon;
import com.example.bangiay.entity.SanPham;
import com.example.bangiay.entity.SanPhamChiTiet;
import com.example.bangiay.repository.HoaDonRepository;
import com.example.bangiay.repository.SanPhamChiTietRepository;
import com.example.bangiay.repository.SanPhamRepository;
import com.example.bangiay.service.ChatBotEngine.BienThe;
import com.example.bangiay.service.ChatBotEngine.DonHangIdx;
import com.example.bangiay.service.ChatBotEngine.KetQuaBot;
import com.example.bangiay.service.ChatBotEngine.LichSu;
import com.example.bangiay.service.ChatBotEngine.SanPhamIdx;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Service;

import java.text.Normalizer;
import java.util.*;

/**
 * Bot hybrid: rule-based {@link ChatBotEngine} chạy trước,
 * chỉ gọi {@link AiChatService} khi Engine "không hiểu" hoặc câu hỏi tư vấn mở.
 * LLM lỗi / timeout → fallback rule-based.
 */
@Service
public class ChatBotService {

    private static final Logger log = LoggerFactory.getLogger(ChatBotService.class);

    public static final String TIN_CHUYEN_NHAN_VIEN = ChatBotEngine.TIN_CHUYEN_NHAN_VIEN;
    public static final String LOI_CHAO = ChatBotEngine.LOI_CHAO;

    private static final String MO_DAU_KHONG_HIEU = "Xin lỗi, mình chưa hiểu rõ câu hỏi này";
    private static final long CACHE_MS = 60_000L;

    private final SanPhamRepository sanPhamRepository;
    private final SanPhamChiTietRepository sanPhamChiTietRepository;
    private final HoaDonRepository hoaDonRepository;
    private final AiChatService aiChatService;
    private final ChatBotEngine engine;

    private volatile List<SanPhamIdx> chiMuc = List.of();
    private volatile long chiMucLuc = 0L;

    public ChatBotService(SanPhamRepository sanPhamRepository,
                          SanPhamChiTietRepository sanPhamChiTietRepository,
                          HoaDonRepository hoaDonRepository,
                          AiChatService aiChatService) {
        this.sanPhamRepository = sanPhamRepository;
        this.sanPhamChiTietRepository = sanPhamChiTietRepository;
        this.hoaDonRepository = hoaDonRepository;
        this.aiChatService = aiChatService;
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

        if (kqRule.noiDung() != null && kqRule.noiDung().equals(TIN_CHUYEN_NHAN_VIEN)) {
            return kqRule;
        }

        if (!canDungAi(kqRule, noiDung)) {
            return kqRule;
        }

        if (!aiChatService.isAvailable()) {
            return kqRule;
        }

        try {
            List<SanPhamIdx> contextSp = chonSanPhamContext(noiDung, kqRule);
            KetQuaBot kqAi = aiChatService.tuVan(noiDung, tenKhach, lichSu, contextSp);
            if (kqAi.sanPhams().isEmpty() && !kqRule.sanPhams().isEmpty()) {
                return KetQuaBot.of(kqAi.noiDung(), kqRule.sanPhams());
            }
            return kqAi;
        } catch (AiChatService.AiChatException e) {
            log.warn("[ChatBot] AI fallback → rule-based: {}", e.getMessage());
            return kqRule;
        } catch (Exception e) {
            log.warn("[ChatBot] AI lỗi bất ngờ → rule-based: {}", e.getMessage());
            return kqRule;
        }
    }

    private boolean canDungAi(KetQuaBot kq, String noiDung) {
        String nd = kq.noiDung() == null ? "" : kq.noiDung().trim();
        if (nd.startsWith(MO_DAU_KHONG_HIEU)) return true;

        if (nd.startsWith("Bạn muốn tìm loại giày nào")
                || nd.startsWith("Bạn cho mình biết tên hoặc thương hiệu")
                || nd.startsWith("Mình thấy bạn đang quan tâm tới")) {
            return true;
        }

        String s = chuanHoa(noiDung);
        boolean tuVanMo = coCum(s,
                "tu van", "nen mua", "goi y", "phu hop", "hop voi",
                "nen chon", "nen lay", "so sanh", "khac gi", "the nao",
                "cho nguoi", "di hoc", "di lam", "chay bo", "da bong",
                "phoi do", "mac gi", "style");
        return tuVanMo && kq.sanPhams().isEmpty();
    }

    private List<SanPhamIdx> chonSanPhamContext(String noiDung, KetQuaBot kqRule) {
        String s = chuanHoa(noiDung);
        boolean datNhat = coCum(s, "dat nhat", "gia cao nhat", "cao nhat", "mac nhat",
                "dat tien", "cao cap nhat", "loai nao dat", "giay dat");
        boolean reNhat = coCum(s, "re nhat", "gia re nhat", "thap nhat", "gia thap",
                "loai nao re", "giay re");

        List<SanPhamIdx> all = layChiMuc();
        if (datNhat && !all.isEmpty()) {
            return all.stream()
                    .sorted(Comparator
                            .comparing((SanPhamIdx sp) -> sp.tonTong > 0 ? 0 : 1)
                            .thenComparing((SanPhamIdx sp) -> sp.giaMax == null
                                    ? java.math.BigDecimal.ZERO : sp.giaMax).reversed())
                    .limit(8)
                    .toList();
        }
        if (reNhat && !all.isEmpty()) {
            return all.stream()
                    .sorted(Comparator
                            .comparing((SanPhamIdx sp) -> sp.tonTong > 0 ? 0 : 1)
                            .thenComparing(sp -> sp.giaMin == null
                                    ? java.math.BigDecimal.valueOf(Long.MAX_VALUE) : sp.giaMin))
                    .limit(8)
                    .toList();
        }

        if (kqRule.sanPhams() != null && !kqRule.sanPhams().isEmpty()) {
            return kqRule.sanPhams().stream().limit(8).toList();
        }
        if (all.isEmpty()) return List.of();

        List<SanPhamIdx> scored = new ArrayList<>();
        for (SanPhamIdx sp : all) {
            String ten = chuanHoa(sp.ten + " " + sp.hang + " " + sp.danhMuc);
            int hit = 0;
            for (String t : s.split("\\s+")) {
                if (t.length() >= 3 && ten.contains(t)) hit++;
            }
            if (hit > 0) scored.add(sp);
        }
        if (!scored.isEmpty()) {
            return scored.stream().limit(8).toList();
        }
        return all.stream()
                .filter(sp -> sp.tonTong > 0)
                .limit(8)
                .toList();
    }

    private static String chuanHoa(String s) {
        if (s == null) return "";
        String n = Normalizer.normalize(s, Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "")
                .toLowerCase(Locale.ROOT);
        return n.replaceAll("[^a-z0-9\\s]", " ").replaceAll("\\s+", " ").trim();
    }

    private static boolean coCum(String s, String... cum) {
        for (String c : cum) {
            if (s.contains(c)) return true;
        }
        return false;
    }

    public void lamMoiChiMuc() {
        chiMucLuc = 0L;
    }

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