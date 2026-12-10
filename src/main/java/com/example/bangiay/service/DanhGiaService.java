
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
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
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
    private static final int TOI_DA_TU = 150;
    private static final int TOI_DA_KY_TU = 150;
    private static final int TOI_DA_KY_TU_MOT_TU = 30;
    private static final int TRANG_MAC_DINH_KICH_THUOC = 5;
    private static final int TRANG_TOI_DA_KICH_THUOC = 50;

    private final DanhGiaRepository danhGiaRepository;
    private final ChiTietHoaDonRepository chiTietHoaDonRepository;

    // ---------------------------------------------------------
    // Tạo đánh giá - chỉ khi đã mua thành công
    // ---------------------------------------------------------
    @Transactional
    public DanhGiaResponse taoDanhGia(DanhGiaRequest req) {
        if (req.getChiTietHoaDonId() == null || req.getKhachHangId() == null) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "Thiếu thông tin đánh giá");
        }

        if (req.getSoSao() == null || req.getSoSao() < 1 || req.getSoSao() > 5) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "Vui lòng chọn từ 1 đến 5 sao");
        }

        String noiDung = req.getNoiDung() == null ? "" : req.getNoiDung().trim();

        if (vuotGioiHan(noiDung)) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Nội dung đánh giá tối đa " + TOI_DA_KY_TU + " ký tự");
        }

        List<String> anh = req.getHinhAnh() == null
                ? List.of()
                : req.getHinhAnh().stream()
                .filter(s -> s != null && !s.isBlank())
                .map(String::trim)
                .collect(Collectors.toList());

        if (anh.size() > TOI_DA_ANH) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "Tối đa " + TOI_DA_ANH + " ảnh");
        }

        ChiTietHoaDon ct = chiTietHoaDonRepository
                .findById(req.getChiTietHoaDonId())
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND,
                        "Không tìm thấy sản phẩm trong đơn hàng"));

        HoaDon hd = ct.getHoaDon();

        if (hd.getKhachHang() == null
                || !hd.getKhachHang().getId().equals(req.getKhachHangId())) {
            throw new ResponseStatusException(
                    HttpStatus.FORBIDDEN,
                    "Bạn chỉ có thể đánh giá sản phẩm trong đơn hàng của mình");
        }

        boolean daNhanHang =
                "DA_GIAO".equalsIgnoreCase(hd.getTrangThai())
                        && hd.getNgayNhanHang() != null;

        boolean daThanhToanTaiQuay =
                "DA_THANH_TOAN".equalsIgnoreCase(hd.getTrangThai());

        if (!daNhanHang && !daThanhToanTaiQuay) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Chỉ có thể đánh giá sau khi bạn đã nhận hàng và xác nhận trong đơn hàng");
        }

        if (danhGiaRepository.existsByChiTietHoaDon_Id(ct.getId())) {
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT, "Bạn đã đánh giá sản phẩm này rồi");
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
            throw new ResponseStatusException(
                    HttpStatus.CONFLICT, "Bạn đã đánh giá sản phẩm này rồi");
        }
    }

    // ---------------------------------------------------------
    // Thống kê sao của tất cả sản phẩm
    // ---------------------------------------------------------
    @Transactional(readOnly = true)
    public List<DanhGiaThongKeResponse> thongKeTatCa() {
        List<DanhGiaThongKeResponse> kq = new ArrayList<>();

        for (Object[] row : danhGiaRepository.thongKeTheoSanPham()) {
            double tb = Math.round(
                    ((Number) row[1]).doubleValue() * 10.0) / 10.0;

            kq.add(new DanhGiaThongKeResponse(
                    ((Number) row[0]).longValue(),
                    tb,
                    ((Number) row[2]).longValue()
            ));
        }

        return kq;
    }

    // ---------------------------------------------------------
    // Đánh giá theo sản phẩm
    // ---------------------------------------------------------
    @Transactional(readOnly = true)
    public DanhGiaTongQuanResponse tongQuanTheoSanPham(Long sanPhamId) {
        List<DanhGia> list = danhGiaRepository
                .findBySanPham_IdAndTrangThaiOrderByNgayTaoDesc(
                        sanPhamId, "HIEN");

        Map<Integer, Integer> phanBo = new LinkedHashMap<>();

        for (int i = 5; i >= 1; i--) {
            phanBo.put(i, 0);
        }

        double tong = 0;

        for (DanhGia d : list) {
            phanBo.merge(d.getSoSao(), 1, Integer::sum);
            tong += d.getSoSao();
        }

        double tb = list.isEmpty()
                ? 0
                : Math.round(tong / list.size() * 10.0) / 10.0;

        return new DanhGiaTongQuanResponse(
                tb,
                list.size(),
                phanBo,
                list.stream()
                        .map(this::toResponse)
                        .collect(Collectors.toList())
        );
    }

    // ---------------------------------------------------------
    // Đánh giá của một đơn hàng
    // ---------------------------------------------------------
    @Transactional(readOnly = true)
    public List<DanhGiaResponse> theoHoaDon(Long hoaDonId) {
        return danhGiaRepository
                .findByChiTietHoaDon_HoaDon_Id(hoaDonId)
                .stream()
                .map(this::toResponse)
                .collect(Collectors.toList());
    }

    // ---------------------------------------------------------
    // Shop phản hồi đánh giá
    // ---------------------------------------------------------
    @Transactional
    public DanhGiaResponse phanHoi(Long id, String noiDung) {
        DanhGia dg = danhGiaRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Không tìm thấy đánh giá"));

        String text = noiDung == null ? "" : noiDung.trim();

        if (text.isEmpty()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Nội dung phản hồi không được để trống");
        }

        if (vuotGioiHan(text)) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Nội dung phản hồi tối đa " + TOI_DA_KY_TU + " ký tự");
        }

        dg.setPhanHoi(text);
        dg.setNgayPhanHoi(LocalDateTime.now());

        return toResponse(danhGiaRepository.save(dg));
    }

    // ---------------------------------------------------------
    // Ẩn / hiện đánh giá
    // ---------------------------------------------------------
    @Transactional
    public DanhGiaResponse doiTrangThai(Long id, boolean hien) {
        DanhGia dg = danhGiaRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Không tìm thấy đánh giá"));

        dg.setTrangThai(hien ? "HIEN" : "AN");

        return toResponse(danhGiaRepository.save(dg));
    }

    // ---------------------------------------------------------
    // ADMIN: Danh sách đánh giá
    // ---------------------------------------------------------
    @Transactional(readOnly = true)
    public AdminDanhGiaResponse danhSachAdmin(
            Integer soSao,
            String trangThai,
            String keyword,
            Integer trang,
            Integer kichThuoc) {

        if (soSao != null && (soSao < 1 || soSao > 5)) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "Số sao phải từ 1 đến 5");
        }

        String tt = trangThai == null
                ? ""
                : trangThai.trim().toUpperCase();

        if (!tt.isEmpty()
                && !tt.equals("HIEN")
                && !tt.equals("AN")
                && !tt.equals("ALL")) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Trạng thái chỉ nhận HIEN hoặc AN");
        }

        String kw = boDau(keyword);

        int size = kichThuoc == null
                ? TRANG_MAC_DINH_KICH_THUOC
                : Math.max(1, Math.min(
                kichThuoc, TRANG_TOI_DA_KICH_THUOC));

        int requestedPage = Math.max(1, trang == null ? 1 : trang);

        // Không tìm từ khóa: thống kê bằng aggregate query,
        // danh sách được phân trang trực tiếp tại Database.
        if (kw.isEmpty()) {
            String filterStatus = tt.isEmpty() ? "ALL" : tt;

            // SỬA LỖI: chuẩn hóa kết quả Object[] trước khi ép kiểu.
            Object[] stats = chuanHoaThongKe(
                    danhGiaRepository.thongKeAdmin(filterStatus));

            int totalBase = laySoNguyen(stats, 0);
            double average = laySoThuc(stats, 1);
            int hidden = laySoNguyen(stats, 2);
            int unanswered = laySoNguyen(stats, 3);

            Map<Integer, Integer> distribution = new LinkedHashMap<>();

            for (int i = 5; i >= 1; i--) {
                distribution.put(i, 0);
            }

            for (Object[] row :
                    danhGiaRepository.phanBoSaoAdmin(filterStatus)) {

                if (row != null && row.length >= 2
                        && row[0] instanceof Number
                        && row[1] instanceof Number) {

                    distribution.put(
                            ((Number) row[0]).intValue(),
                            ((Number) row[1]).intValue()
                    );
                }
            }

            PageRequest firstRequest = PageRequest.of(
                    requestedPage - 1,
                    size,
                    Sort.by(Sort.Direction.DESC, "ngayTao")
            );

            Page<DanhGia> page = danhGiaRepository.findAdminPage(
                    filterStatus, soSao, firstRequest);

            if (page.getTotalPages() > 0
                    && requestedPage > page.getTotalPages()) {

                page = danhGiaRepository.findAdminPage(
                        filterStatus,
                        soSao,
                        PageRequest.of(
                                page.getTotalPages() - 1,
                                size,
                                Sort.by(Sort.Direction.DESC, "ngayTao")
                        )
                );
            }

            List<AdminDanhGiaResponse.Item> items =
                    page.getContent()
                            .stream()
                            .map(this::toAdminItem)
                            .collect(Collectors.toList());

            return new AdminDanhGiaResponse(
                    Math.round(average * 10.0) / 10.0,
                    totalBase,
                    distribution,
                    hidden,
                    unanswered,
                    items,
                    page.getNumber() + 1,
                    Math.max(1, page.getTotalPages()),
                    (int) page.getTotalElements()
            );
        }

        // Có từ khóa: giữ nguyên cơ chế tìm kiếm bỏ dấu tiếng Việt.
        List<AdminDanhGiaResponse.Item> nen =
                danhGiaRepository.findAllForAdmin()
                        .stream()
                        .filter(d -> tt.isEmpty()
                                || tt.equals("ALL")
                                || tt.equals(d.getTrangThai()))
                        .map(this::toAdminItem)
                        .filter(it -> khop(it, kw))
                        .collect(Collectors.toList());

        Map<Integer, Integer> phanBo = new LinkedHashMap<>();

        for (int i = 5; i >= 1; i--) {
            phanBo.put(i, 0);
        }

        double tong = 0;
        int soAn = 0;
        int chuaPhanHoi = 0;

        for (AdminDanhGiaResponse.Item it : nen) {
            phanBo.merge(it.getSoSao(), 1, Integer::sum);
            tong += it.getSoSao();

            if ("AN".equals(it.getTrangThai())) {
                soAn++;
            }

            if (it.getPhanHoi() == null
                    || it.getPhanHoi().isBlank()) {
                chuaPhanHoi++;
            }
        }

        double tb = nen.isEmpty()
                ? 0
                : Math.round(tong / nen.size() * 10.0) / 10.0;

        List<AdminDanhGiaResponse.Item> ketQua =
                soSao == null
                        ? nen
                        : nen.stream()
                        .filter(it -> soSao.equals(it.getSoSao()))
                        .collect(Collectors.toList());

        int tongKetQua = ketQua.size();

        int tongTrang = Math.max(
                1, (int) Math.ceil(tongKetQua / (double) size));

        int trangHienTai = Math.max(
                1, Math.min(requestedPage, tongTrang));

        int tu = (trangHienTai - 1) * size;

        List<AdminDanhGiaResponse.Item> trangDuLieu =
                ketQua.subList(
                        tu,
                        Math.min(tu + size, tongKetQua)
                );

        return new AdminDanhGiaResponse(
                tb,
                nen.size(),
                phanBo,
                soAn,
                chuaPhanHoi,
                new ArrayList<>(trangDuLieu),
                trangHienTai,
                tongTrang,
                tongKetQua
        );
    }

    // ---------------------------------------------------------
    // Chuẩn hóa kết quả thống kê từ Repository
    // ---------------------------------------------------------
    private Object[] chuanHoaThongKe(Object[] raw) {
        Object[] macDinh = {0L, 0.0, 0L, 0L};

        if (raw == null) {
            return macDinh;
        }

        Object[] result = raw;

        // Xử lý trường hợp kết quả bị bọc thêm một lớp Object[].
        while (result.length == 1 && result[0] instanceof Object[]) {
            result = (Object[]) result[0];
        }

        if (result.length < 4) {
            return macDinh;
        }

        return result;
    }

    private int laySoNguyen(Object[] row, int index) {
        if (row == null || index >= row.length
                || !(row[index] instanceof Number)) {
            return 0;
        }

        return ((Number) row[index]).intValue();
    }

    private double laySoThuc(Object[] row, int index) {
        if (row == null || index >= row.length
                || !(row[index] instanceof Number)) {
            return 0;
        }

        return ((Number) row[index]).doubleValue();
    }

    // ---------------------------------------------------------
    // Chuyển đánh giá thành dữ liệu trả về Admin
    // ---------------------------------------------------------
    private AdminDanhGiaResponse.Item toAdminItem(DanhGia d) {
        KhachHang kh = d.getKhachHang();
        TaiKhoan tk = kh == null ? null : kh.getTaiKhoan();
        HoaDon hd = d.getChiTietHoaDon().getHoaDon();

        List<String> anh =
                d.getHinhAnh() == null || d.getHinhAnh().isBlank()
                        ? new ArrayList<>()
                        : Arrays.stream(d.getHinhAnh().split(","))
                        .map(String::trim)
                        .filter(x -> !x.isEmpty())
                        .collect(Collectors.toList());

        AdminDanhGiaResponse.Item it =
                new AdminDanhGiaResponse.Item();

        it.setId(d.getId());
        it.setSanPhamId(d.getSanPham().getId());
        it.setMaSanPham(d.getSanPham().getMaSanPham());
        it.setTenSanPham(d.getSanPham().getTenSanPham());
        it.setHinhAnhSanPham(d.getSanPham().getHinhAnh());
        it.setPhanLoai(
                phanLoai(d.getChiTietHoaDon().getSanPhamChiTiet()));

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

    // ---------------------------------------------------------
    // Tìm kiếm đánh giá
    // ---------------------------------------------------------
    private boolean khop(AdminDanhGiaResponse.Item it, String kw) {
        String[] truong = {
                it.getTenSanPham(),
                it.getMaSanPham(),
                it.getNoiDung(),
                it.getTenKhachHang(),
                it.getSoDienThoai(),
                it.getTenDangNhap(),
                it.getMaHoaDon(),
                it.getSoDienThoaiDonHang(),
                it.getTenNguoiNhan()
        };

        for (String t : truong) {
            if (boDau(t).contains(kw)) {
                return true;
            }
        }

        return false;
    }

    // ---------------------------------------------------------
    // Kiểm tra giới hạn nội dung
    // ---------------------------------------------------------
    private int demTu(String s) {
        if (s == null) {
            return 0;
        }

        String t = s.trim();

        return t.isEmpty() ? 0 : t.split("\\s+").length;
    }

    private boolean vuotGioiHan(String s) {
        if (s == null) {
            return false;
        }

        String t = s.trim();

        if (t.isEmpty()) {
            return false;
        }

        return t.length() > TOI_DA_KY_TU;
    }

    // ---------------------------------------------------------
    // Bỏ dấu tiếng Việt
    // ---------------------------------------------------------
    private String boDau(String s) {
        if (s == null) {
            return "";
        }

        String t = Normalizer.normalize(
                        s.trim().toLowerCase(),
                        Normalizer.Form.NFD)
                .replaceAll("\\p{M}+", "");

        return t.replace('đ', 'd');
    }

    // ---------------------------------------------------------
    // Chuyển thành response đánh giá
    // ---------------------------------------------------------
    private DanhGiaResponse toResponse(DanhGia d) {
        List<String> anh =
                d.getHinhAnh() == null || d.getHinhAnh().isBlank()
                        ? new ArrayList<>()
                        : Arrays.stream(d.getHinhAnh().split(","))
                        .map(String::trim)
                        .filter(s -> !s.isEmpty())
                        .collect(Collectors.toList());

        return new DanhGiaResponse(
                d.getId(),
                d.getSanPham().getId(),
                d.getChiTietHoaDon().getId(),
                anTen(d.getKhachHang() == null
                        ? null : d.getKhachHang().getHoTen()),
                d.getSoSao(),
                d.getNoiDung(),
                anh,
                phanLoai(d.getChiTietHoaDon().getSanPhamChiTiet()),
                d.getPhanHoi(),
                d.getNgayPhanHoi(),
                d.getNgayTao()
        );
    }

    // ---------------------------------------------------------
    // Lấy phân loại size và màu sắc
    // ---------------------------------------------------------
    private String phanLoai(SanPhamChiTiet spct) {
        if (spct == null) {
            return null;
        }

        List<String> parts = new ArrayList<>();

        if (spct.getKichCo() != null
                && spct.getKichCo().getTenKichCo() != null) {
            parts.add("Size " + spct.getKichCo().getTenKichCo());
        }

        if (spct.getMauSac() != null
                && spct.getMauSac().getTenMau() != null) {
            parts.add("Màu " + spct.getMauSac().getTenMau());
        }

        return parts.isEmpty() ? null : String.join(" · ", parts);
    }

    // ---------------------------------------------------------
    // Che tên khách hàng
    // ---------------------------------------------------------
    private String anTen(String hoTen) {
        if (hoTen == null || hoTen.isBlank()) {
            return "Khách hàng";
        }

        String t = hoTen.trim();

        if (t.length() <= 2) {
            return t.charAt(0) + "*";
        }

        return t.charAt(0) + "*****" + t.charAt(t.length() - 1);
    }
}
