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
import org.springframework.stereotype.Service;

import java.util.*;

/**
 * Bot trả lời tự động (luật + tra cứu DB). Không cần API key bên ngoài.
 * Logic hiểu câu hỏi nằm ở {@link ChatBotEngine}; lớp này chỉ cấp dữ liệu từ database.
 *
 * Tối ưu tốc độ: chỉ mục sản phẩm được dựng bằng đúng 2 truy vấn và cache 60 giây.
 */
@Service
public class ChatBotService {

    public static final String TIN_CHUYEN_NHAN_VIEN = ChatBotEngine.TIN_CHUYEN_NHAN_VIEN;
    public static final String LOI_CHAO = ChatBotEngine.LOI_CHAO;

    private static final long CACHE_MS = 60_000L;

    private final SanPhamRepository sanPhamRepository;
    private final SanPhamChiTietRepository sanPhamChiTietRepository;
    private final HoaDonRepository hoaDonRepository;
    private final ChatBotEngine engine;

    private volatile List<SanPhamIdx> chiMuc = List.of();
    private volatile long chiMucLuc = 0L;

    public ChatBotService(SanPhamRepository sanPhamRepository,
                          SanPhamChiTietRepository sanPhamChiTietRepository,
                          HoaDonRepository hoaDonRepository) {
        this.sanPhamRepository = sanPhamRepository;
        this.sanPhamChiTietRepository = sanPhamChiTietRepository;
        this.hoaDonRepository = hoaDonRepository;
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

    /** Có phải yêu cầu gặp nhân viên không? */
    public boolean canNhanVien(String noiDung) {
        return engine.canNhanVien(noiDung);
    }

    /** Khách chưa đăng nhập / dùng text thuần. */
    public String traLoi(String noiDung) {
        return engine.traLoi(noiDung, null, null, List.of());
    }

    public String traLoi(String noiDung, Long khachHangId, String tenKhach, List<LichSu> lichSu) {
        return engine.traLoi(noiDung, khachHangId, tenKhach, lichSu);
    }

    /** API mới: trả về nội dung + danh sách sản phẩm gợi ý. */
    public KetQuaBot traLoiDayDu(String noiDung, Long khachHangId, String tenKhach, List<LichSu> lichSu) {
        return engine.traLoiDayDu(noiDung, khachHangId, tenKhach, lichSu);
    }

    /** Gọi khi sản phẩm / kho thay đổi nếu muốn bot thấy dữ liệu mới ngay (không bắt buộc). */
    public void lamMoiChiMuc() {
        chiMucLuc = 0L;
    }

    /* ------------------------------------------------------------------ */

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
        List<SanPham> sanPhams = sanPhamRepository.findAllWithRelations();      // 1 truy vấn
        List<SanPhamChiTiet> bienThe = sanPhamChiTietRepository.findAllLite();  // 1 truy vấn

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
                    sp.getHinhAnh()          // ảnh để frontend hiện card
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