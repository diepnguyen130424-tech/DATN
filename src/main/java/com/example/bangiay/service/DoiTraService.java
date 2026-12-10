
package com.example.bangiay.service;

import com.example.bangiay.dto.DoiTraResponse;
import com.example.bangiay.dto.TaoDoiTraRequest;
import com.example.bangiay.entity.ChiTietHoaDon;
import com.example.bangiay.entity.DoiTraChiTiet;
import com.example.bangiay.entity.DoiTraYeuCau;
import com.example.bangiay.entity.HoaDon;
import com.example.bangiay.repository.DoiTraChiTietRepository;
import com.example.bangiay.repository.ChiTietHoaDonRepository;
import com.example.bangiay.repository.DoiTraYeuCauRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.json.JsonMapper;

import java.time.LocalDateTime;
import java.math.BigDecimal;
import java.math.RoundingMode;
import java.util.*;

@Service
@RequiredArgsConstructor
public class DoiTraService {

    private final DoiTraYeuCauRepository yeuCauRepository;
    private final DoiTraChiTietRepository chiTietRepository;
    private final ChiTietHoaDonRepository chiTietHoaDonRepository;
    private final HoaDonService hoaDonService;

    /*
     * Tạo JsonMapper trực tiếp để không yêu cầu Spring inject
     * bean ObjectMapper qua constructor.
     */
    private final JsonMapper jsonMapper = JsonMapper.builder().build();

    @Transactional(readOnly = true)
    public List<DoiTraResponse> getAll() {
        // EntityGraph nạp trước các quan hệ cần thiết, tránh N+1 query khi dựng danh sách admin.
        return yeuCauRepository.findAllByOrderByNgayTaoDesc()
                .stream().map(item -> {
                    DoiTraResponse response = toResponse(item);
                    // Danh sách chỉ cần thông tin tổng quan; ảnh và dòng sản phẩm
                    // được tải riêng khi admin mở chi tiết một yêu cầu.
                    response.setAnhMinhChung(null);
                    response.setSanPhamTra(List.of());
                    return response;
                }).toList();
    }

    @Transactional(readOnly = true)
    public DoiTraResponse getDetail(Long id) {
        DoiTraYeuCau item = yeuCauRepository.findDetailedById(id)
                .orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "Không tìm thấy yêu cầu hoàn hàng."));
        return toResponse(item);
    }

    @Transactional(readOnly = true)
    public List<DoiTraResponse> getByKhachHang(Long khachHangId) {
        if (khachHangId == null) throw bad("Thiếu mã khách hàng.");
        return yeuCauRepository.findByHoaDon_KhachHang_IdOrderByNgayTaoDesc(khachHangId)
                .stream().map(this::toResponse).toList();
    }

    @Transactional
    public DoiTraResponse tao(TaoDoiTraRequest req) {
        if (req == null || req.getHoaDonId() == null) {
            throw bad("Thiếu mã hóa đơn.");
        }

        if (req.getSanPhamTra() == null || req.getSanPhamTra().isEmpty()) {
            throw bad("Vui lòng chọn sản phẩm cần trả.");
        }

        if (blank(req.getLyDo())
                || blank(req.getMoTa())
                || blank(req.getPhuongThucHoanTien())) {
            throw bad("Vui lòng nhập đầy đủ lý do, mô tả và phương thức hoàn tiền.");
        }
        Set<String> refundMethods = Set.of("CHUYEN_KHOAN", "VI_CUA_HANG", "TIEN_MAT");
        if (!refundMethods.contains(req.getPhuongThucHoanTien().trim().toUpperCase(Locale.ROOT))) {
            throw bad("Phương thức hoàn tiền không hợp lệ.");
        }
        if ("CHUYEN_KHOAN".equalsIgnoreCase(req.getPhuongThucHoanTien())
                && blank(req.getThongTinHoanTien())) {
            throw bad("Vui lòng nhập thông tin ngân hàng nhận hoàn tiền.");
        }

        HoaDon hoaDon = hoaDonService.getById(req.getHoaDonId());

        if (hoaDon == null) {
            throw new ResponseStatusException(
                    HttpStatus.NOT_FOUND,
                    "Không tìm thấy hóa đơn."
            );
        }

        String invoiceType = String.valueOf(hoaDon.getLoaiHoaDon()).trim().toUpperCase(Locale.ROOT);
        String invoiceStatus = String.valueOf(hoaDon.getTrangThai()).trim().toUpperCase(Locale.ROOT);
        boolean counterRequest = "TAI_QUAY".equalsIgnoreCase(req.getLoaiYeuCau());
        if (counterRequest) {
            if (!"TAI_QUAY".equals(invoiceType)) {
                throw bad("Phiếu hoàn hàng tại quầy chỉ áp dụng cho hóa đơn bán tại quầy.");
            }
            if (!Set.of("DA_THANH_TOAN", "DA_GIAO").contains(invoiceStatus)) {
                throw bad("Chỉ lập phiếu hoàn hàng cho hóa đơn tại quầy đã thanh toán.");
            }
        } else {
            if (!"ONLINE".equals(invoiceType) || hoaDon.getKhachHang() == null
                    || req.getKhachHangId() == null
                    || !Objects.equals(req.getKhachHangId(), hoaDon.getKhachHang().getId())) {
                throw new ResponseStatusException(HttpStatus.FORBIDDEN,
                        "Hóa đơn không thuộc tài khoản khách hàng đang gửi yêu cầu.");
            }
            // Đơn online vẫn đủ điều kiện hoàn hàng sau khi khách xác nhận đã nhận hàng
            // và trạng thái hóa đơn chuyển từ DA_GIAO sang DA_THANH_TOAN.
            if (!Set.of("DA_GIAO", "DA_THANH_TOAN").contains(invoiceStatus)) {
                throw bad("Chỉ được yêu cầu hoàn hàng khi hóa đơn đã giao.");
            }
        }

        if (req.getAnhMinhChung() != null) {
            if (req.getAnhMinhChung().size() > 5) {
                throw bad("Chỉ được tải tối đa 5 ảnh minh chứng.");
            }
            for (TaoDoiTraRequest.AnhMinhChungRequest image : req.getAnhMinhChung()) {
                if (image == null || blank(image.getDataUrl())
                        || !image.getDataUrl().matches("(?is)^data:image/(jpeg|jpg|png|webp);base64,[a-z0-9+/=]+$")
                        || image.getDataUrl().length() > 2_850_000) {
                    throw bad("Ảnh minh chứng không hợp lệ hoặc vượt quá 2MB.");
                }
            }
        }

        List<ChiTietHoaDon> chiTietHoaDon =
                hoaDonService.getChiTietByHoaDonId(hoaDon.getId());

        Set<Long> daChon = new HashSet<>();

        // Kiểm tra từng sản phẩm trước khi tạo yêu cầu.
        for (TaoDoiTraRequest.SanPhamTraRequest line : req.getSanPhamTra()) {
            if (line.getChiTietHoaDonId() == null
                    || line.getSoLuong() == null
                    || line.getSoLuong() < 1) {
                throw bad("Sản phẩm trả hoặc số lượng không hợp lệ.");
            }

            if (!daChon.add(line.getChiTietHoaDonId())) {
                throw bad("Sản phẩm bị chọn trùng.");
            }

            ChiTietHoaDon original = chiTietHoaDon.stream()
                    .filter(x -> Objects.equals(
                            x.getId(), line.getChiTietHoaDonId()))
                    .findFirst()
                    .orElseThrow(() ->
                            bad("Sản phẩm không thuộc hóa đơn đã chọn."));

            original = chiTietHoaDonRepository.findByIdForUpdate(original.getId())
                    .orElseThrow(() -> bad("Không tìm thấy sản phẩm trong hóa đơn."));
            if (original.getHoaDon() == null
                    || !Objects.equals(original.getHoaDon().getId(), hoaDon.getId())) {
                throw bad("Sản phẩm không thuộc hóa đơn đã chọn.");
            }

            if (line.getSoLuong() > original.getSoLuong()) {
                throw bad("Số lượng trả vượt quá số lượng đã mua.");
            }

            if (line.getSanPhamChiTietId() != null
                    && original.getSanPhamChiTiet() != null
                    && !Objects.equals(
                    line.getSanPhamChiTietId(),
                    original.getSanPhamChiTiet().getId())) {
                throw bad("Thông tin sản phẩm không khớp hóa đơn.");
            }

            int alreadyRequested =
                    chiTietRepository.findByChiTietHoaDon_Id(original.getId())
                            .stream()
                            .filter(d -> d.getYeuCau() != null
                                    && !"TU_CHOI".equalsIgnoreCase(
                                    d.getYeuCau().getTrangThai()))
                            .mapToInt(DoiTraChiTiet::getSoLuong)
                            .sum();

            if (alreadyRequested + line.getSoLuong()
                    > original.getSoLuong()) {
                throw bad(
                        "Đơn hàng này đã có yêu cầu trả hàng cho sản phẩm bạn chọn. "
                                + "Vui lòng theo dõi trạng thái xử lý của yêu cầu hiện tại, "
                                + "bạn không cần gửi lại."
                );
            }
        }

        // Chuyển danh sách ảnh minh chứng thành JSON.
        String images = jsonMapper.writeValueAsString(
                req.getAnhMinhChung() == null
                        ? List.of()
                        : req.getAnhMinhChung()
        );

        LocalDateTime now = LocalDateTime.now();

        DoiTraYeuCau request = DoiTraYeuCau.builder()
                .maYeuCau("DT" + System.currentTimeMillis())
                .hoaDon(hoaDon)
                .loaiYeuCau(
                        "TAI_QUAY".equalsIgnoreCase(req.getLoaiYeuCau())
                                ? "TAI_QUAY"
                                : "ONLINE"
                )
                .lyDo(req.getLyDo().trim())
                .moTa(req.getMoTa().trim())
                .phuongThucHoanTien(req.getPhuongThucHoanTien().trim())
                .thongTinHoanTien(req.getThongTinHoanTien())
                .anhMinhChung(images)
                .trangThai("CHO_DUYET")
                .ngayTao(now)
                .ngayCapNhat(now)
                .soTienHoanDuKien(tinhTienHoanDuKien(hoaDon, req.getSanPhamTra(), chiTietHoaDon))
                .daNhapLaiKho(false)
                .build();

        for (TaoDoiTraRequest.SanPhamTraRequest line : req.getSanPhamTra()) {
            ChiTietHoaDon original = chiTietHoaDon.stream()
                    .filter(x -> Objects.equals(
                            x.getId(), line.getChiTietHoaDonId()))
                    .findFirst()
                    .orElseThrow(() ->
                            bad("Không tìm thấy sản phẩm trong hóa đơn."));

            DoiTraChiTiet detail = DoiTraChiTiet.builder()
                    .yeuCau(request)
                    .chiTietHoaDon(original)
                    .soLuong(line.getSoLuong())
                    .build();

            request.getSanPhamTra().add(detail);
        }

        return toResponse(yeuCauRepository.save(request));
    }

    @Transactional
    public DoiTraResponse capNhatTrangThai(Long id, String trangThai) {
        if (trangThai == null || trangThai.isBlank()) {
            throw bad("Vui lòng chọn trạng thái xử lý.");
        }

        DoiTraYeuCau item = yeuCauRepository.findWithLockById(id)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Không tìm thấy yêu cầu hoàn hàng."));

        String moi = trangThai.trim().toUpperCase(Locale.ROOT);
        String cu = String.valueOf(item.getTrangThai()).toUpperCase(Locale.ROOT);
        Map<String, Set<String>> transitions = Map.of(
                "CHO_DUYET", Set.of("DA_DUYET", "TU_CHOI"),
                "DA_DUYET", Set.of("CHO_GUI_HANG", "TU_CHOI"),
                "CHO_GUI_HANG", Set.of("DA_NHAN_HANG", "TU_CHOI"),
                "DA_NHAN_HANG", Set.of("DANG_KIEM_TRA"),
                "DANG_KIEM_TRA", Set.of("CHO_HOAN_TIEN", "TU_CHOI"),
                "CHO_HOAN_TIEN", Set.of("HOAN_TAT")
        );

        if (cu.equals(moi)) return toResponse(item);
        if (!transitions.getOrDefault(cu, Set.of()).contains(moi)) {
            throw bad("Không thể chuyển yêu cầu từ trạng thái " + cu + " sang " + moi + ".");
        }

        // Chỉ cộng kho sau khi đã nhận và kiểm tra hàng đạt điều kiện hoàn.
        // Việc cập nhật trạng thái và tồn kho nằm trong cùng transaction.
        if ("CHO_HOAN_TIEN".equals(moi) && !Boolean.TRUE.equals(item.getDaNhapLaiKho())) {
            // Dữ liệu cũ đã được cộng kho từ trạng thái DA_NHAN_HANG theo logic trước đây.
            // Marker null chỉ xuất hiện ở các yêu cầu cũ; yêu cầu mới luôn khởi tạo false.
            boolean duLieuCuDaCongKho = item.getDaNhapLaiKho() == null
                    && Set.of("DA_NHAN_HANG", "DANG_KIEM_TRA", "CHO_HOAN_TIEN", "HOAN_TAT").contains(cu);
            if (!duLieuCuDaCongKho) {
                for (DoiTraChiTiet d : item.getSanPhamTra()) {
                    ChiTietHoaDon ct = d.getChiTietHoaDon();
                    if (ct == null || ct.getSanPhamChiTiet() == null
                            || d.getSoLuong() == null || d.getSoLuong() <= 0) {
                        throw bad("Thông tin sản phẩm hoàn không hợp lệ, chưa thể nhập lại kho.");
                    }
                    hoaDonService.nhaHang(ct.getSanPhamChiTiet().getId(), d.getSoLuong());
                }
            }
            item.setDaNhapLaiKho(true);
        }

        if ("HOAN_TAT".equals(moi)) {
            item.setNgayXacNhanHoanTien(LocalDateTime.now());
        }
        item.setTrangThai(moi);
        item.setNgayCapNhat(LocalDateTime.now());
        return toResponse(yeuCauRepository.save(item));
    }

    private BigDecimal tinhTienHoanDuKien(HoaDon hoaDon,
                                          List<TaoDoiTraRequest.SanPhamTraRequest> selected,
                                          List<ChiTietHoaDon> invoiceLines) {
        BigDecimal tongHang = invoiceLines.stream()
                .map(x -> x.getThanhTien() != null ? x.getThanhTien()
                        : x.getDonGia().multiply(BigDecimal.valueOf(x.getSoLuong())))
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        if (tongHang.signum() <= 0) return BigDecimal.ZERO;

        BigDecimal tongChon = BigDecimal.ZERO;
        for (TaoDoiTraRequest.SanPhamTraRequest reqLine : selected) {
            ChiTietHoaDon line = invoiceLines.stream()
                    .filter(x -> Objects.equals(x.getId(), reqLine.getChiTietHoaDonId()))
                    .findFirst().orElseThrow(() -> bad("Không tìm thấy sản phẩm trong hóa đơn."));
            tongChon = tongChon.add(line.getDonGia().multiply(BigDecimal.valueOf(reqLine.getSoLuong())));
        }
        BigDecimal tienGiam = hoaDon.getTienGiam() == null ? BigDecimal.ZERO : hoaDon.getTienGiam();
        BigDecimal tiLeGiam = tienGiam.divide(tongHang, 8, RoundingMode.HALF_UP);
        if (tiLeGiam.compareTo(BigDecimal.ONE) > 0) tiLeGiam = BigDecimal.ONE;
        // Không hoàn phí vận chuyển; phân bổ giảm giá hóa đơn theo tỷ trọng giá trị hàng trả.
        return tongChon.multiply(BigDecimal.ONE.subtract(tiLeGiam))
                .max(BigDecimal.ZERO).setScale(0, RoundingMode.HALF_UP);
    }


    private BigDecimal tinhTienHoanDuKienTuYeuCau(HoaDon hoaDon, List<DoiTraChiTiet> returnedLines) {
        BigDecimal tongHang = hoaDon.getTongTienHang() == null ? BigDecimal.ZERO : hoaDon.getTongTienHang();
        BigDecimal tongChon = returnedLines.stream()
                .filter(d -> d.getChiTietHoaDon() != null && d.getChiTietHoaDon().getDonGia() != null)
                .map(d -> d.getChiTietHoaDon().getDonGia().multiply(BigDecimal.valueOf(d.getSoLuong() == null ? 0 : d.getSoLuong())))
                .reduce(BigDecimal.ZERO, BigDecimal::add);
        if (tongHang.signum() <= 0) return tongChon.setScale(0, RoundingMode.HALF_UP);
        BigDecimal tienGiam = hoaDon.getTienGiam() == null ? BigDecimal.ZERO : hoaDon.getTienGiam();
        BigDecimal tiLeGiam = tienGiam.divide(tongHang, 8, RoundingMode.HALF_UP).min(BigDecimal.ONE);
        return tongChon.multiply(BigDecimal.ONE.subtract(tiLeGiam))
                .max(BigDecimal.ZERO).setScale(0, RoundingMode.HALF_UP);
    }

    private DoiTraResponse toResponse(DoiTraYeuCau x) {
        HoaDon h = x.getHoaDon();

        String tenKhach = h.getKhachHang() != null
                ? h.getKhachHang().getHoTen()
                : h.getTenKhach();

        List<DoiTraResponse.SanPhamTraResponse> lines =
                x.getSanPhamTra().stream()
                        .map(d -> DoiTraResponse.SanPhamTraResponse.builder()
                                .chiTietHoaDonId(
                                        d.getChiTietHoaDon().getId())
                                .sanPhamChiTietId(
                                        d.getChiTietHoaDon()
                                                .getSanPhamChiTiet() == null
                                                ? null
                                                : d.getChiTietHoaDon()
                                                .getSanPhamChiTiet().getId())
                                .soLuong(d.getSoLuong())
                                .build())
                        .toList();

        return DoiTraResponse.builder()
                .id(x.getId())
                .maYeuCau(x.getMaYeuCau())
                .hoaDonId(h.getId())
                .maHoaDon(h.getMaHoaDon())
                .tenKhach(tenKhach)
                .loaiYeuCau(x.getLoaiYeuCau())
                .lyDo(x.getLyDo())
                .moTa(x.getMoTa())
                .phuongThucHoanTien(x.getPhuongThucHoanTien())
                .thongTinHoanTien(x.getThongTinHoanTien())
                .anhMinhChung(x.getAnhMinhChung())
                .trangThai(x.getTrangThai())
                .ngayTao(x.getNgayTao())
                .soTienHoanDuKien(x.getSoTienHoanDuKien() == null
                        ? tinhTienHoanDuKienTuYeuCau(h, x.getSanPhamTra())
                        : x.getSoTienHoanDuKien())
                .ngayXacNhanHoanTien(x.getNgayXacNhanHoanTien())
                .sanPhamTra(lines)
                .build();
    }

    private boolean blank(String s) {
        return s == null || s.trim().isEmpty();
    }

    private ResponseStatusException bad(String msg) {
        return new ResponseStatusException(HttpStatus.BAD_REQUEST, msg);
    }
}
