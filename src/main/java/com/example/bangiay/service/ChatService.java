package com.example.bangiay.service;

import com.example.bangiay.dto.ChatDtos.*;
import com.example.bangiay.entity.ChatHoiThoai;
import com.example.bangiay.entity.ChatTinNhan;
import com.example.bangiay.entity.KhachHang;
import com.example.bangiay.repository.ChatHoiThoaiRepository;
import com.example.bangiay.repository.ChatTinNhanRepository;
import com.example.bangiay.repository.KhachHangRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.transaction.support.TransactionTemplate;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDateTime;
import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class ChatService {

    public static final String BOT = "BOT";
    public static final String NHAN_VIEN = "NHAN_VIEN";
    private static final int MAX_LEN = 1000;

    private final ChatHoiThoaiRepository hoiThoaiRepo;
    private final ChatTinNhanRepository tinNhanRepo;
    private final KhachHangRepository khachHangRepo;
    private final ChatBotService chatBot;
    private final PlatformTransactionManager txManager;

    /* ===================== KHÁCH HÀNG ===================== */

    @Transactional
    public HoiThoaiKhachDto layHoiThoaiKhach(Long khachHangId, boolean danhDauDaDoc) {
        ChatHoiThoai ht = layHoacTao(khachHangId);
        if (danhDauDaDoc) {
            tinNhanRepo.danhDauKhachDaDoc(ht.getId());
        }
        return toKhachDto(ht, !danhDauDaDoc);
    }

    /**
     * Khách gửi tin. Tách 3 pha để KHÔNG giữ kết nối DB trong lúc chờ AI trả lời
     * (pool Hikari chỉ có vài kết nối; AI có thể mất vài giây):
     *   1) giao dịch ngắn: lưu tin khách, lấy ngữ cảnh;
     *   2) gọi bot/AI — không nằm trong giao dịch;
     *   3) giao dịch ngắn: lưu câu trả lời của bot.
     */
    public HoiThoaiKhachDto khachGui(Long khachHangId, String noiDung) {
        String nd = kiemTra(noiDung);

        Pha1 p1 = giaoDich().execute(st -> {
            ChatHoiThoai ht = layHoacTao(khachHangId);

            // Ngữ cảnh cho bot: các tin trước đó (cũ → mới), lấy trước khi lưu tin hiện tại
            List<ChatBotEngine.LichSu> lichSu = new ArrayList<>();
            if (BOT.equals(ht.getCheDo())) {
                List<ChatTinNhan> gan = new ArrayList<>(tinNhanRepo.findTop8ByHoiThoaiIdOrderByIdDesc(ht.getId()));
                Collections.reverse(gan);
                for (ChatTinNhan t : gan) {
                    lichSu.add(new ChatBotEngine.LichSu(t.getNguoiGui(), t.getNoiDung()));
                }
            }

            luuTin(ht, "KHACH", nd, true, true);

            boolean botTraLoi = false;
            String tenKhach = null;
            if (BOT.equals(ht.getCheDo())) {
                if (chatBot.canNhanVien(nd)) {
                    ht.setCheDo(NHAN_VIEN);
                    luuTin(ht, "BOT", ChatBotService.TIN_CHUYEN_NHAN_VIEN, true, true);
                } else {
                    botTraLoi = true;
                    tenKhach = khachHangRepo.findById(khachHangId).map(KhachHang::getHoTen).orElse(null);
                }
            }
            // chế độ NHAN_VIEN: bot im lặng, chờ nhân viên
            hoiThoaiRepo.save(ht);
            return new Pha1(ht.getId(), botTraLoi, tenKhach, lichSu);
        });

        ChatBotEngine.KetQuaBot kq = null;
        if (p1.botTraLoi()) {
            kq = chatBot.traLoiDayDu(nd, khachHangId, p1.tenKhach(), p1.lichSu());
        }

        final ChatBotEngine.KetQuaBot ketQua = kq;
        return giaoDich().execute(st -> {
            ChatHoiThoai ht = timHoiThoai(p1.hoiThoaiId());
            // nhân viên có thể đã vào cuộc trong lúc AI đang soạn → bot không chen ngang
            if (ketQua != null && BOT.equals(ht.getCheDo())) {
                luuTin(ht, "BOT", ketQua.noiDung(), true, true, idsSanPham(ketQua.sanPhams()));
            }
            hoiThoaiRepo.save(ht);
            tinNhanRepo.danhDauKhachDaDoc(ht.getId());
            return toKhachDto(ht, false);
        });
    }

    private record Pha1(Long hoiThoaiId, boolean botTraLoi, String tenKhach,
                        List<ChatBotEngine.LichSu> lichSu) {}

    private TransactionTemplate giaoDich() {
        return new TransactionTemplate(txManager);
    }

    @Transactional
    public HoiThoaiKhachDto khachDoiCheDo(Long khachHangId, String cheDo) {
        ChatHoiThoai ht = layHoacTao(khachHangId);
        String moi = chuanCheDo(cheDo);
        if (!moi.equals(ht.getCheDo())) {
            ht.setCheDo(moi);
            if (NHAN_VIEN.equals(moi)) {
                luuTin(ht, "BOT", ChatBotService.TIN_CHUYEN_NHAN_VIEN, true, true);
            } else {
                luuTin(ht, "BOT",
                        "Mình là trợ lý ảo FShop, đã quay lại hỗ trợ bạn đây! Bạn cần hỏi gì nào? 😊",
                        true, true);
            }
            hoiThoaiRepo.save(ht);
        }
        return toKhachDto(ht, false);
    }

    /* ===================== NHÂN VIÊN ===================== */

    @Transactional(readOnly = true)
    public List<HoiThoaiNhanVienDto> danhSach() {
        List<ChatHoiThoai> ds = hoiThoaiRepo.findAllByOrderByNgayCapNhatDesc();
        if (ds.isEmpty()) return List.of();

        // 2 truy vấn gộp thay vì 2 truy vấn cho MỖI hội thoại
        Map<Long, KhachHang> khachTheoId = khachHangRepo
                .findAllById(ds.stream().map(ChatHoiThoai::getKhachHangId).collect(Collectors.toSet()))
                .stream()
                .collect(Collectors.toMap(KhachHang::getId, k -> k));

        Map<Long, Long> chuaDoc = new HashMap<>();
        for (Object[] row : tinNhanRepo.demChuaDocTheoHoiThoai()) {
            chuaDoc.put((Long) row[0], ((Number) row[1]).longValue());
        }

        return ds.stream()
                .map(h -> toNhanVienDto(
                        h,
                        khachTheoId.get(h.getKhachHangId()),
                        chuaDoc.getOrDefault(h.getId(), 0L)))
                .toList();
    }

    @Transactional
    public ChiTietHoiThoaiDto chiTiet(Long hoiThoaiId, boolean danhDauDaDoc) {
        ChatHoiThoai ht = timHoiThoai(hoiThoaiId);
        if (danhDauDaDoc) {
            tinNhanRepo.danhDauNhanVienDaDoc(ht.getId());
        }
        return new ChiTietHoiThoaiDto(toNhanVienDto(ht), tinNhanDtos(ht.getId()));
    }

    @Transactional
    public ChiTietHoiThoaiDto nhanVienGui(Long hoiThoaiId, String noiDung, Long nhanVienId) {
        String nd = kiemTra(noiDung);
        ChatHoiThoai ht = timHoiThoai(hoiThoaiId);

        ht.setCheDo(NHAN_VIEN); // nhân viên đã vào cuộc -> bot không chen ngang
        if (nhanVienId != null) ht.setNhanVienId(nhanVienId);

        luuTin(ht, "NHAN_VIEN", nd, true, false);
        hoiThoaiRepo.save(ht);
        tinNhanRepo.danhDauNhanVienDaDoc(ht.getId());
        return new ChiTietHoiThoaiDto(toNhanVienDto(ht), tinNhanDtos(ht.getId()));
    }

    @Transactional
    public ChiTietHoiThoaiDto nhanVienDoiCheDo(Long hoiThoaiId, String cheDo) {
        ChatHoiThoai ht = timHoiThoai(hoiThoaiId);
        String moi = chuanCheDo(cheDo);
        if (!moi.equals(ht.getCheDo())) {
            ht.setCheDo(moi);
            if (BOT.equals(moi)) {
                luuTin(ht, "BOT",
                        "Nhân viên đã hoàn tất hỗ trợ. Mình là trợ lý ảo FShop, bạn cần gì cứ nhắn mình nhé! 😊",
                        true, false);
            }
            hoiThoaiRepo.save(ht);
        }
        return new ChiTietHoiThoaiDto(toNhanVienDto(ht), tinNhanDtos(ht.getId()));
    }

    @Transactional(readOnly = true)
    public long tongChuaDocChoNhanVien() {
        return tinNhanRepo.demTinKhachChuaDoc();
    }

    /* ===================== BOT (khách chưa đăng nhập) ===================== */

    public BotHoiResponse botHoi(String noiDung, List<String> lichSuKhach, List<LuotChat> hoiThoai) {
        String nd = noiDung == null ? "" : noiDung.trim();
        if (nd.length() > MAX_LEN) nd = nd.substring(0, MAX_LEN);

        List<ChatBotEngine.LichSu> ls = new ArrayList<>();
        if (hoiThoai != null && !hoiThoai.isEmpty()) {
            // cả hai phía (khách + bot) để AI hiểu câu hỏi nối tiếp; tối đa 8 lượt, mỗi lượt cắt 400 ký tự
            int tu = Math.max(0, hoiThoai.size() - 8);
            for (LuotChat l : hoiThoai.subList(tu, hoiThoai.size())) {
                if (l == null || l.noiDung() == null || l.noiDung().isBlank()) continue;
                String ai = "KHACH".equalsIgnoreCase(l.nguoiGui()) ? "KHACH" : "BOT";
                String t = l.noiDung().trim();
                ls.add(new ChatBotEngine.LichSu(ai, t.length() > 400 ? t.substring(0, 400) : t));
            }
        } else if (lichSuKhach != null) {
            // tương thích bản cũ: chỉ nhận tối đa 6 tin, mỗi tin cắt 300 ký tự
            int tu = Math.max(0, lichSuKhach.size() - 6);
            for (String m : lichSuKhach.subList(tu, lichSuKhach.size())) {
                if (m != null) {
                    ls.add(new ChatBotEngine.LichSu("KHACH", m.length() > 300 ? m.substring(0, 300) : m));
                }
            }
        }

        ChatBotEngine.KetQuaBot kq = chatBot.traLoiDayDu(nd, null, null, ls);
        return new BotHoiResponse(kq.noiDung(), kq.sanPhams().stream().map(ChatService::toGoiYDto).toList());
    }

    @Transactional(readOnly = true)
    public ChuaDocResponse chuaDocKhach(Long khachHangId) {
        return hoiThoaiRepo.findByKhachHangId(khachHangId)
                .map(h -> new ChuaDocResponse(
                        tinNhanRepo.countByHoiThoaiIdAndNguoiGuiInAndDaDocBoiKhFalse(
                                h.getId(), List.of("BOT", "NHAN_VIEN"))))
                .orElse(new ChuaDocResponse(0));
    }

    /* ===================== helper ===================== */

    private static List<String> sizeConHang(ChatBotEngine.SanPhamIdx sp) {
        LinkedHashSet<String> kq = new LinkedHashSet<>();
        for (ChatBotEngine.BienThe b : sp.bienThe) {
            if (b.ton > 0 && b.size != null && !b.size.isBlank()) {
                kq.add(b.size);
            }
        }
        return new ArrayList<>(kq);
    }

    private static SanPhamGoiYDto toGoiYDto(ChatBotEngine.SanPhamIdx sp) {
        return new SanPhamGoiYDto(sp.id, sp.ten, sp.ma, sp.giaMin, sp.giaMax, sp.hinhAnh, sizeConHang(sp), sp.tonTong);
    }

    private static String idsSanPham(List<ChatBotEngine.SanPhamIdx> sps) {
        if (sps == null || sps.isEmpty()) return null;
        return sps.stream().limit(4).map(sp -> String.valueOf(sp.id)).collect(Collectors.joining(","));
    }

    private static List<Long> docIds(String ids) {
        if (ids == null || ids.isBlank()) return List.of();
        List<Long> kq = new ArrayList<>();
        for (String p : ids.split(",")) {
            try {
                kq.add(Long.parseLong(p.trim()));
            } catch (NumberFormatException ignored) {
                // bỏ qua giá trị hỏng
            }
        }
        return kq;
    }

    private ChatHoiThoai layHoacTao(Long khachHangId) {
        return hoiThoaiRepo.findByKhachHangId(khachHangId).orElseGet(() -> {
            KhachHang kh = khachHangRepo.findById(khachHangId)
                    .orElseThrow(() -> new ResponseStatusException(
                            HttpStatus.NOT_FOUND, "Không tìm thấy khách hàng"));
            LocalDateTime now = LocalDateTime.now();
            ChatHoiThoai ht = hoiThoaiRepo.save(ChatHoiThoai.builder()
                    .khachHangId(kh.getId())
                    .cheDo(BOT)
                    .ngayTao(now)
                    .ngayCapNhat(now)
                    .build());
            luuTin(ht, "BOT", ChatBotService.LOI_CHAO, true, false);
            return hoiThoaiRepo.save(ht);
        });
    }

    private ChatHoiThoai timHoiThoai(Long id) {
        return hoiThoaiRepo.findById(id)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Không tìm thấy hội thoại"));
    }

    private void luuTin(ChatHoiThoai ht, String nguoiGui, String noiDung,
                        boolean daDocNv, boolean daDocKh) {
        luuTin(ht, nguoiGui, noiDung, daDocNv, daDocKh, null);
    }

    private void luuTin(ChatHoiThoai ht, String nguoiGui, String noiDung,
                        boolean daDocNv, boolean daDocKh, String sanPhamIds) {
        LocalDateTime now = LocalDateTime.now();
        tinNhanRepo.save(ChatTinNhan.builder()
                .hoiThoaiId(ht.getId())
                .nguoiGui(nguoiGui)
                .noiDung(noiDung)
                // cờ "nhân viên đã đọc" chỉ có nghĩa với tin của khách -> tin khách mới luôn chưa đọc
                .daDocBoiNv(!"KHACH".equals(nguoiGui) && daDocNv)
                // tin của khách mặc định khách đã đọc; tin của bot/nhân viên theo tham số
                .daDocBoiKh("KHACH".equals(nguoiGui) || daDocKh)
                .ngayGui(now)
                .sanPhamIds(sanPhamIds)
                .build());
        ht.setTinCuoi(noiDung.length() > 200 ? noiDung.substring(0, 200) + "…" : noiDung);
        ht.setNgayCapNhat(now);
    }

    private String kiemTra(String noiDung) {
        String nd = noiDung == null ? "" : noiDung.trim();
        if (nd.isEmpty()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "Nội dung tin nhắn không được để trống");
        }
        if (nd.length() > MAX_LEN) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "Tin nhắn tối đa " + MAX_LEN + " ký tự");
        }
        return nd;
    }

    private String chuanCheDo(String cheDo) {
        return NHAN_VIEN.equalsIgnoreCase(cheDo) ? NHAN_VIEN : BOT;
    }

    private List<TinNhanDto> tinNhanDtos(Long hoiThoaiId) {
        List<ChatTinNhan> ds = tinNhanRepo.findByHoiThoaiIdOrderByIdAsc(hoiThoaiId);

        Set<Long> canTra = new LinkedHashSet<>();
        for (ChatTinNhan t : ds) canTra.addAll(docIds(t.getSanPhamIds()));
        Map<Long, SanPhamGoiYDto> theoId = new HashMap<>();
        if (!canTra.isEmpty()) {
            for (ChatBotEngine.SanPhamIdx sp : chatBot.sanPhamTheoIds(canTra)) {
                theoId.put(sp.id, toGoiYDto(sp));
            }
        }

        return ds.stream()
                .map(t -> new TinNhanDto(t.getId(), t.getNguoiGui(), t.getNoiDung(), t.getNgayGui(),
                        docIds(t.getSanPhamIds()).stream()
                                .map(theoId::get)
                                .filter(Objects::nonNull)
                                .toList()))
                .toList();
    }

    private HoiThoaiKhachDto toKhachDto(ChatHoiThoai ht, boolean tinhChuaDoc) {
        long chuaDoc = tinhChuaDoc
                ? tinNhanRepo.countByHoiThoaiIdAndNguoiGuiInAndDaDocBoiKhFalse(
                ht.getId(), List.of("BOT", "NHAN_VIEN"))
                : 0;
        return new HoiThoaiKhachDto(ht.getId(), ht.getCheDo(), tinNhanDtos(ht.getId()), chuaDoc);
    }

    private HoiThoaiNhanVienDto toNhanVienDto(ChatHoiThoai ht) {
        KhachHang kh = khachHangRepo.findById(ht.getKhachHangId()).orElse(null);
        return toNhanVienDto(ht, kh,
                tinNhanRepo.countByHoiThoaiIdAndNguoiGuiAndDaDocBoiNvFalse(ht.getId(), "KHACH"));
    }

    private HoiThoaiNhanVienDto toNhanVienDto(ChatHoiThoai ht, KhachHang kh, long chuaDocNv) {
        return new HoiThoaiNhanVienDto(
                ht.getId(),
                ht.getKhachHangId(),
                kh != null ? kh.getHoTen() : "Khách #" + ht.getKhachHangId(),
                kh != null ? kh.getSoDienThoai() : null,
                ht.getCheDo(),
                ht.getTinCuoi(),
                ht.getNgayCapNhat(),
                chuaDocNv
        );
    }
}