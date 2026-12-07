
package com.example.bangiay.service;

import com.example.bangiay.dto.AdminDanhGiaResponse;
import com.example.bangiay.dto.DanhGiaRequest;
import com.example.bangiay.dto.DanhGiaResponse;
import com.example.bangiay.dto.DanhGiaThongKeResponse;
import com.example.bangiay.dto.DanhGiaTongQuanResponse;
import com.example.bangiay.entity.ChiTietHoaDon;
import com.example.bangiay.entity.DanhGia;
import com.example.bangiay.entity.HoaDon;
import com.example.bangiay.entity.KhachHang;
import com.example.bangiay.entity.TaiKhoan;
import com.example.bangiay.entity.SanPhamChiTiet;
import com.example.bangiay.repository.ChiTietHoaDonRepository;
import com.example.bangiay.repository.DanhGiaRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.text.Normalizer;
import java.time.LocalDateTime;
import java.util.*;
import java.util.stream.Collectors;

@Service
@RequiredArgsConstructor
public class DanhGiaService {

    private static final int TOI_DA_ANH = 5;
    /** Nội dung đánh giá / phản hồi tối đa 150 từ */
    private static final int TOI_DA_TU = 150;
    private static final int TOI_DA_KY_TU = 150;
    private static final int TOI_DA_KY_TU_MOT_TU = 30;
    private static final int TRANG_MAC_DINH_KICH_THUOC = 5;
    private static final int TRANG_TOI_DA_KICH_THUOC = 50;

    private final DanhGiaRepository danhGiaRepository;
    private final ChiTietHoaDonRepository chiTietHoaDonRepository;

    // ---------------------------------------------------------
    // Tạo đánh giá - chỉ khi đã mua thành công (đơn đã giao)
    // ---------------------------------------------------------
    @Transactional
    public DanhGiaResponse taoDanhGia(DanhGiaRequest req) {
        if (req.getChiTietHoaDonId() == null || req.getKhachHangId() == null) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Thiếu thông tin đánh giá");
        }
        if (req.getSoSao() == null || req.getSoSao() < 1 || req.getSoSao() > 5) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Vui lòng chọn từ 1 đến 5 sao");
        }

        String noiDung = req.getNoiDung() == null ? "" : req.getNoiDung().trim();
        if (vuotGioiHan(noiDung)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Nội dung đánh giá tối đa " + TOI_DA_KY_TU + " ký tự");
        }

        List<String> anh = req.getHinhAnh() == null ? List.of() : req.getHinhAnh().stream()
                .filter(s -> s != null && !s.isBlank())
                .map(String::trim)
                .collect(Collectors.toList());
        if (anh.size() > TOI_DA_ANH) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Tối đa " + TOI_DA_ANH + " ảnh");
        }

        ChiTietHoaDon ct = chiTietHoaDonRepository.findById(req.getChiTietHoaDonId())
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Không tìm thấy sản phẩm trong đơn hàng"));

        HoaDon hd = ct.getHoaDon();
        if (hd.getKhachHang() == null || !hd.getKhachHang().getId().equals(req.getKhachHangId())) {
            throw new ResponseStatusException(HttpStatus.FORBIDDEN, "Bạn chỉ có thể đánh giá sản phẩm trong đơn hàng của mình");
        }
        // Mua thành công = đơn giao đã được khách (hoặc hệ thống) xác nhận nhận hàng, hoặc đơn tại quầy đã thanh toán
        boolean daNhanHang = "DA_GIAO".equalsIgnoreCase(hd.getTrangThai()) && hd.getNgayNhanHang() != null;
        boolean daThanhToanTaiQuay = "DA_THANH_TOAN".equalsIgnoreCase(hd.getTrangThai());
        if (!daNhanHang && !daThanhToanTaiQuay) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Chỉ có thể đánh giá sau khi bạn đã nhận hàng và xác nhận trong đơn hàng");
        }
        if (danhGiaRepository.existsByChiTietHoaDon_Id(ct.getId())) {
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Bạn đã đánh giá sản phẩm này rồi");
        }

        DanhGia dg = DanhGia.builder()
                .chiTietHoaDon(ct)
                .sanPham(ct.getSanPhamChiTiet().getSanPham())
                .khachHang(hd.getKhachHang())
                .soSao(req.getSoSao())
                .noiDung(noiDung.isEmpty() ? null : noiDung)
                .hinhAnh(anh.isEmpty() ? null : String.join(",", anh))
                .trangThai("HIEN")
                .ngayTao(LocalDateTime.now())
                .build();

        try {
            return toResponse(danhGiaRepository.saveAndFlush(dg));
        } catch (DataIntegrityViolationException e) {
            // Bấm gửi 2 lần cùng lúc: ràng buộc UNIQUE chặn bản thứ hai
            throw new ResponseStatusException(HttpStatus.CONFLICT, "Bạn đã đánh giá sản phẩm này rồi");
        }
    }

    // ---------------------------------------------------------
    // Thống kê sao của tất cả sản phẩm (hiện ở thẻ sản phẩm, chỉ 1 request)
    // ---------------------------------------------------------
    @Transactional(readOnly = true)
    public List<DanhGiaThongKeResponse> thongKeTatCa() {
        List<DanhGiaThongKeResponse> kq = new ArrayList<>();
        for (Object[] row : danhGiaRepository.thongKeTheoSanPham()) {
            double tb = Math.round(((Number) row[1]).doubleValue() * 10.0) / 10.0;
            kq.add(new DanhGiaThongKeResponse(
                    ((Number) row[0]).longValue(), tb, ((Number) row[2]).longValue()));
        }
        return kq;
    }

    // ---------------------------------------------------------
    // Đánh giá theo sản phẩm (hiển thị ở trang chi tiết)
    // ---------------------------------------------------------
    @Transactional(readOnly = true)
    public DanhGiaTongQuanResponse tongQuanTheoSanPham(Long sanPhamId) {
        List<DanhGia> list = danhGiaRepository
                .findBySanPham_IdAndTrangThaiOrderByNgayTaoDesc(sanPhamId, "HIEN");

        Map<Integer, Integer> phanBo = new LinkedHashMap<>();
        for (int i = 5; i >= 1; i--) phanBo.put(i, 0);
        double tong = 0;
        for (DanhGia d : list) {
            phanBo.merge(d.getSoSao(), 1, Integer::sum);
            tong += d.getSoSao();
        }
        double tb = list.isEmpty() ? 0 : Math.round(tong / list.size() * 10.0) / 10.0;

        return new DanhGiaTongQuanResponse(
                tb,
                list.size(),
                phanBo,
                list.stream().map(this::toResponse).collect(Collectors.toList())
        );
    }

    // ---------------------------------------------------------
    // Đánh giá của một đơn hàng (để biết dòng nào đã đánh giá)
    // ---------------------------------------------------------
    @Transactional(readOnly = true)
    public List<DanhGiaResponse> theoHoaDon(Long hoaDonId) {
        return danhGiaRepository.findByChiTietHoaDon_HoaDon_Id(hoaDonId)
                .stream().map(this::toResponse).collect(Collectors.toList());
    }

    // ---------------------------------------------------------
    // Shop phản hồi đánh giá
    // ---------------------------------------------------------
    @Transactional
    public DanhGiaResponse phanHoi(Long id, String noiDung) {
        DanhGia dg = danhGiaRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Không tìm thấy đánh giá"));
        String text = noiDung == null ? "" : noiDung.trim();
        if (text.isEmpty()) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Nội dung phản hồi không được để trống");
        }
        if (vuotGioiHan(text)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST,
                    "Nội dung phản hồi tối đa " + TOI_DA_KY_TU + " ký tự");
        }
        dg.setPhanHoi(text);
        dg.setNgayPhanHoi(LocalDateTime.now());
        return toResponse(danhGiaRepository.save(dg));
    }

    // ---------------------------------------------------------
    // Ẩn / hiện đánh giá (kiểm duyệt)
    // ---------------------------------------------------------
    @Transactional
    public DanhGiaResponse doiTrangThai(Long id, boolean hien) {
        DanhGia dg = danhGiaRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Không tìm thấy đánh giá"));
        dg.setTrangThai(hien ? "HIEN" : "AN");
        return toResponse(danhGiaRepository.save(dg));
    }

    // ---------------------------------------------------------
    // ADMIN: xem toàn bộ đánh giá, lọc theo sao / trạng thái / từ khóa,
    // kèm thông tin tài khoản khách để liên hệ lại
    // ---------------------------------------------------------
    @Transactional(readOnly = true)
    public AdminDanhGiaResponse danhSachAdmin(Integer soSao, String trangThai, String keyword,
                                              Integer trang, Integer kichThuoc) {
        if (soSao != null && (soSao < 1 || soSao > 5)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Số sao phải từ 1 đến 5");
        }
        String tt = trangThai == null ? "" : trangThai.trim().toUpperCase();
        if (!tt.isEmpty() && !tt.equals("HIEN") && !tt.equals("AN") && !tt.equals("ALL")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Trạng thái chỉ nhận HIEN hoặc AN");
        }
        String kw = boDau(keyword);

        // Bộ lọc nền: trạng thái + từ khóa (CHƯA lọc sao) -> dùng để đếm số lượt từng mức sao
        List<AdminDanhGiaResponse.Item> nen = danhGiaRepository.findAllForAdmin().stream()
                .filter(d -> tt.isEmpty() || tt.equals("ALL") || tt.equals(d.getTrangThai()))
                .map(this::toAdminItem)
                .filter(it -> kw.isEmpty() || khop(it, kw))
                .collect(Collectors.toList());

        Map<Integer, Integer> phanBo = new LinkedHashMap<>();
        for (int i = 5; i >= 1; i--) phanBo.put(i, 0);
        double tong = 0;
        int soAn = 0;
        int chuaPhanHoi = 0;
        for (AdminDanhGiaResponse.Item it : nen) {
            phanBo.merge(it.getSoSao(), 1, Integer::sum);
            tong += it.getSoSao();
            if ("AN".equals(it.getTrangThai())) soAn++;
            if (it.getPhanHoi() == null || it.getPhanHoi().isBlank()) chuaPhanHoi++;
        }
        double tb = nen.isEmpty() ? 0 : Math.round(tong / nen.size() * 10.0) / 10.0;

        List<AdminDanhGiaResponse.Item> ketQua = soSao == null ? nen : nen.stream()
                .filter(it -> soSao.equals(it.getSoSao()))
                .collect(Collectors.toList());

        // Phân trang (trang đánh số từ 1)
        int size = kichThuoc == null ? TRANG_MAC_DINH_KICH_THUOC
                : Math.max(1, Math.min(kichThuoc, TRANG_TOI_DA_KICH_THUOC));
        int tongKetQua = ketQua.size();
        int tongTrang = Math.max(1, (int) Math.ceil(tongKetQua / (double) size));
        int trangHienTai = Math.max(1, Math.min(trang == null ? 1 : trang, tongTrang));
        int tu = (trangHienTai - 1) * size;
        List<AdminDanhGiaResponse.Item> trangDuLieu = ketQua.subList(tu, Math.min(tu + size, tongKetQua));

        return new AdminDanhGiaResponse(tb, nen.size(), phanBo, soAn, chuaPhanHoi,
                new ArrayList<>(trangDuLieu), trangHienTai, tongTrang, tongKetQua);
    }

    private AdminDanhGiaResponse.Item toAdminItem(DanhGia d) {
        KhachHang kh = d.getKhachHang();
        TaiKhoan tk = kh == null ? null : kh.getTaiKhoan();
        HoaDon hd = d.getChiTietHoaDon().getHoaDon();

        List<String> anh = d.getHinhAnh() == null || d.getHinhAnh().isBlank()
                ? new ArrayList<>()
                : Arrays.stream(d.getHinhAnh().split(",")).map(String::trim)
                .filter(x -> !x.isEmpty()).collect(Collectors.toList());

        AdminDanhGiaResponse.Item it = new AdminDanhGiaResponse.Item();
        it.setId(d.getId());
        it.setSanPhamId(d.getSanPham().getId());
        it.setMaSanPham(d.getSanPham().getMaSanPham());
        it.setTenSanPham(d.getSanPham().getTenSanPham());
        it.setHinhAnhSanPham(d.getSanPham().getHinhAnh());
        it.setPhanLoai(phanLoai(d.getChiTietHoaDon().getSanPhamChiTiet()));
        it.setSoSao(d.getSoSao());
        it.setNoiDung(d.getNoiDung());
        it.setHinhAnh(anh);
        it.setTrangThai(d.getTrangThai());
        it.setNgayTao(d.getNgayTao());
        it.setPhanHoi(d.getPhanHoi());
        it.setNgayPhanHoi(d.getNgayPhanHoi());
        it.setKhachHangId(kh == null ? null : kh.getId());
        it.setTenKhachHang(kh == null ? null : kh.getHoTen());
        it.setSoDienThoai(kh == null ? null : kh.getSoDienThoai());
        it.setTaiKhoanId(tk == null ? null : tk.getId());
        it.setTenDangNhap(tk == null ? null : tk.getTenDangNhap());
        it.setTrangThaiTaiKhoan(tk == null ? null : tk.getTrangThai());
        it.setHoaDonId(hd.getId());
        it.setMaHoaDon(hd.getMaHoaDon());
        it.setSoDienThoaiDonHang(hd.getSoDienThoaiKhach());
        it.setTenNguoiNhan(hd.getTenKhach());
        return it;
    }

    /** Tìm theo: tên/mã sản phẩm, nội dung, tên khách, SĐT, tên đăng nhập, mã hóa đơn */
    private boolean khop(AdminDanhGiaResponse.Item it, String kw) {
        String[] truong = {
                it.getTenSanPham(), it.getMaSanPham(), it.getNoiDung(),
                it.getTenKhachHang(), it.getSoDienThoai(), it.getTenDangNhap(),
                it.getMaHoaDon(), it.getSoDienThoaiDonHang(), it.getTenNguoiNhan()
        };
        for (String t : truong) {
            if (boDau(t).contains(kw)) return true;
        }
        return false;
    }

    /** Đếm số từ (các cụm ký tự cách nhau bởi khoảng trắng) */
    private int demTu(String s) {
        if (s == null) return 0;
        String t = s.trim();
        return t.isEmpty() ? 0 : t.split("\\s+").length;
    }

    /** Vượt giới hạn từ, tổng ký tự hoặc độ dài một từ (chặn "uuuuuu..." không dấu cách) */
    private boolean vuotGioiHan(String s) {
        if (s == null) return false;
        String t = s.trim();
        if (t.isEmpty()) return false;
        return t.length() > TOI_DA_KY_TU;
    }

    /** Chữ thường + bỏ dấu tiếng Việt để tìm kiếm "giay" ra "Giày" */
    private String boDau(String s) {
        if (s == null) return "";
        String t = Normalizer.normalize(s.trim().toLowerCase(), Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "");
        return t.replace('đ', 'd');
    }

    // ---------------------------------------------------------
    private DanhGiaResponse toResponse(DanhGia d) {
        List<String> anh = d.getHinhAnh() == null || d.getHinhAnh().isBlank()
                ? new ArrayList<>()
                : Arrays.stream(d.getHinhAnh().split(",")).map(String::trim)
                .filter(s -> !s.isEmpty()).collect(Collectors.toList());

        return new DanhGiaResponse(
                d.getId(),
                d.getSanPham().getId(),
                d.getChiTietHoaDon().getId(),
                anTen(d.getKhachHang() == null ? null : d.getKhachHang().getHoTen()),
                d.getSoSao(),
                d.getNoiDung(),
                anh,
                phanLoai(d.getChiTietHoaDon().getSanPhamChiTiet()),
                d.getPhanHoi(),
                d.getNgayPhanHoi(),
                d.getNgayTao()
        );
    }

    private String phanLoai(SanPhamChiTiet spct) {
        if (spct == null) return null;
        List<String> parts = new ArrayList<>();
        if (spct.getKichCo() != null && spct.getKichCo().getTenKichCo() != null) {
            parts.add("Size " + spct.getKichCo().getTenKichCo());
        }
        if (spct.getMauSac() != null && spct.getMauSac().getTenMau() != null) {
            parts.add("Màu " + spct.getMauSac().getTenMau());
        }
        return parts.isEmpty() ? null : String.join(" · ", parts);
    }

    /** "Nguyễn Văn An" -> "N***n" (che tên để bảo vệ riêng tư như Shopee) */
    private String anTen(String hoTen) {
        if (hoTen == null || hoTen.isBlank()) return "Khách hàng";
        String t = hoTen.trim();
        if (t.length() <= 2) return t.charAt(0) + "*";
        return t.charAt(0) + "*****" + t.charAt(t.length() - 1);
    }
}
