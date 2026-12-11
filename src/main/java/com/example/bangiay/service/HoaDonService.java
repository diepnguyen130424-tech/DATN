package com.example.bangiay.service;

import com.example.bangiay.dto.ThanhToanDanhSachDTO;
import com.example.bangiay.dto.DatHangRequest;
import com.example.bangiay.dto.HoaDonResponse;
import com.example.bangiay.dto.TaoHoaDonTaiQuayRequest;
import com.example.bangiay.entity.*;
import com.example.bangiay.repository.*;
import jakarta.transaction.Transactional;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

@Service
@RequiredArgsConstructor
public class HoaDonService {

    private final HoaDonRepository hoaDonRepository;
    private final ChiTietHoaDonRepository chiTietHoaDonRepository;
    private final ThanhToanRepository thanhToanRepository;
    private final LichSuHoaDonRepository lichSuHoaDonRepository;
    private final MaGiamGiaRepository maGiamGiaRepository;
    private final GioHangRepository gioHangRepository;
    private final ChiTietGioHangRepository chiTietGioHangRepository;
    private final SanPhamChiTietRepository sanPhamChiTietRepository;

    private final KhoService khoService;
    private final DiaChiRepository diaChiRepository;
    private final KhachHangRepository khachHangRepository;
    private final KhachHangTaiQuayRepository khachHangTaiQuayRepository;
    private final NhanVienRepository nhanVienRepository;
    private final TaiKhoanRepository taiKhoanRepository;
    private final ShippingService shippingService;


    public List<HoaDon> getAll() {
        return hoaDonRepository.findAll();
    }

    public List<HoaDon> getAllForAdmin() {
        return hoaDonRepository.findAllForAdmin();
    }


    public HoaDon getById(Long id) {
        return hoaDonRepository.findById(id)
                .orElseThrow(() ->
                        new RuntimeException(
                                "Không tìm thấy hóa đơn"
                        )
                );
    }


    public HoaDon getByMaHoaDon(String maHoaDon) {
        return hoaDonRepository.findByMaHoaDon(maHoaDon)
                .orElseThrow(() ->
                        new RuntimeException(
                                "Không tìm thấy hóa đơn"
                        )
                );
    }


    public HoaDon save(HoaDon hoaDon) {

        // Không để PUT cả object làm mất thời điểm khách đã xác nhận nhận hàng
        if (hoaDon.getId() != null && hoaDon.getNgayNhanHang() == null) {
            hoaDonRepository.findById(hoaDon.getId()).ifPresent(cu ->
                    hoaDon.setNgayNhanHang(cu.getNgayNhanHang())
            );
        }

        if (hoaDon.getNgayLap() == null) {
            hoaDon.setNgayLap(
                    LocalDateTime.now()
            );
        }

        if (hoaDon.getNgayCapNhat() == null) {
            hoaDon.setNgayCapNhat(
                    LocalDateTime.now()
            );
        } else {
            hoaDon.setNgayCapNhat(
                    LocalDateTime.now()
            );
        }

        if (hoaDon.getTienGiam() == null) {
            hoaDon.setTienGiam(
                    BigDecimal.ZERO
            );
        }

        if (hoaDon.getPhiVanChuyen() == null) {
            hoaDon.setPhiVanChuyen(
                    BigDecimal.ZERO
            );
        }

        if (hoaDon.getTrangThai() == null) {
            hoaDon.setTrangThai(
                    "CHO_XAC_NHAN"
            );
        }

        return hoaDonRepository.save(
                hoaDon
        );
    }


    public void delete(Long id) {

        hoaDonRepository.deleteById(id);
    }


    // =========================================================
    // ĐẶT HÀNG
    // =========================================================

    @Transactional
    public HoaDon datHang(
            Long gioHangId,
            Long voucherId,
            Long voucherFreeshipId,
            DatHangRequest request
    ) {

        // -----------------------------------------------------
        // 1. KIỂM TRA THÔNG TIN KHÁCH HÀNG
        // -----------------------------------------------------

        if (request == null) {

            throw new RuntimeException(
                    "Thông tin đặt hàng không được để trống"
            );
        }


        if (request.getHoTen() == null
                || request.getHoTen().trim().isEmpty()) {

            throw new RuntimeException(
                    "Họ tên không được để trống"
            );
        }


        if (request.getSoDienThoai() == null
                || request.getSoDienThoai().trim().isEmpty()) {

            throw new RuntimeException(
                    "Số điện thoại không được để trống"
            );
        }


        if (request.getDiaChi() == null
                || request.getDiaChi().trim().isEmpty()) {

            throw new RuntimeException(
                    "Địa chỉ không được để trống"
            );
        }


        // -----------------------------------------------------
        // 2. LẤY GIỎ HÀNG
        // -----------------------------------------------------

        GioHang gioHang =
                gioHangRepository.findById(
                                gioHangId
                        )
                        .orElseThrow(() ->
                                new RuntimeException(
                                        "Không tìm thấy giỏ hàng"
                                )
                        );


        // -----------------------------------------------------
        // 3. KIỂM TRA KHÁCH HÀNG TRONG GIỎ
        // -----------------------------------------------------

        if (gioHang.getKhachHang() == null) {

            throw new RuntimeException(
                    "Giỏ hàng chưa có khách hàng"
            );
        }


        // -----------------------------------------------------
        // 4. CẬP NHẬT THÔNG TIN KHÁCH HÀNG
        // -----------------------------------------------------

        KhachHang khachHang =
                gioHang.getKhachHang();

        khachHang.setHoTen(
                request.getHoTen().trim()
        );

        khachHang.setSoDienThoai(
                request.getSoDienThoai().trim()
        );


        // -----------------------------------------------------
        // 5. LẤY CHI TIẾT GIỎ HÀNG
        // -----------------------------------------------------

        List<ChiTietGioHang> tatCaGioHang =
                chiTietGioHangRepository.findByGioHang_Id(gioHangId);

        if (tatCaGioHang == null || tatCaGioHang.isEmpty()) {
            throw new RuntimeException("Giỏ hàng đang trống");
        }

        if (request.getChiTietGioHangIds() == null
                || request.getChiTietGioHangIds().isEmpty()) {
            throw new RuntimeException("Vui lòng chọn sản phẩm để đặt hàng");
        }

        List<Long> idsDuocChon = request.getChiTietGioHangIds()
                .stream()
                .filter(java.util.Objects::nonNull)
                .distinct()
                .toList();

        if (idsDuocChon.isEmpty()) {
            throw new RuntimeException("Không tìm thấy sản phẩm được chọn");
        }

        List<ChiTietGioHang> danhSachGioHang = tatCaGioHang.stream()
                .filter(ct -> idsDuocChon.contains(ct.getId()))
                .collect(java.util.stream.Collectors.toList());

        if (danhSachGioHang.size() != idsDuocChon.size()) {
            throw new RuntimeException(
                    "Một hoặc nhiều sản phẩm được chọn không tồn tại trong giỏ hàng"
            );
        }


        if (danhSachGioHang == null
                || danhSachGioHang.isEmpty()) {

            throw new RuntimeException(
                    "Giỏ hàng đang trống"
            );
        }


        // -----------------------------------------------------
        // 6. TÍNH TỔNG TIỀN HÀNG & KIỂM TRA TRẠNG THÁI
        // -----------------------------------------------------

        BigDecimal tongTienHang =
                BigDecimal.ZERO;

        // Chỉ đơn chuyển khoản qua SePay mới giữ/trừ tồn ngay khi khách đặt.
        // Đơn COD chỉ kiểm tra tồn ở bước đặt; trừ thực tế khi cửa hàng xác nhận.
        boolean donSePay = "CHUYEN_KHOAN".equalsIgnoreCase(
                request.getPhuongThuc() == null ? "" : request.getPhuongThuc().trim()
        );

        for (ChiTietGioHang chiTiet :
                danhSachGioHang) {

            if (chiTiet.getSanPhamChiTiet() == null) {

                throw new RuntimeException(
                        "Chi tiết giỏ hàng không có sản phẩm"
                );
            }


            Long spctId =
                    chiTiet
                            .getSanPhamChiTiet()
                            .getId();


            SanPhamChiTiet spct =
                    sanPhamChiTietRepository
                            .findByIdForUpdate(spctId)
                            .orElseThrow(() ->
                                    new RuntimeException(
                                            "Không tìm thấy sản phẩm chi tiết"
                                    )
                            );


            Integer soLuong =
                    chiTiet.getSoLuong();


            if (soLuong == null
                    || soLuong <= 0) {

                throw new RuntimeException(
                        "Số lượng sản phẩm không hợp lệ"
                );
            }


            // ⭐ SỬA TẠI ĐÂY: KIỂM TRA CẢ SẢN PHẨM CHA VÀ BIẾN THỂ
            SanPham sanPhamCha = spct.getSanPham();

            // 1. Kiểm tra sản phẩm cha (Quan trọng nhất)
            if (sanPhamCha == null || sanPhamCha.getTrangThai() == null
                    || (!"HOAT_DONG".equalsIgnoreCase(sanPhamCha.getTrangThai())
                    && !"ACTIVE".equalsIgnoreCase(sanPhamCha.getTrangThai()))) {
                String tenSp = sanPhamCha != null ? sanPhamCha.getTenSanPham() : "Không xác định";
                throw new RuntimeException("Sản phẩm '" + tenSp + "' đã ngừng kinh doanh, không thể đặt hàng!");
            }

            // 2. Kiểm tra biến thể
            if (spct.getSoLuongTon() == null
                    || spct.getSoLuongTon() < soLuong) {

                throw new RuntimeException(
                        "Sản phẩm " + spct.getMaSku()
                                + " chỉ còn " + spct.getSoLuongTon()
                                + " sản phẩm. Không đủ để đặt hàng!"
                );
            }

            // SePay: giữ/trừ tồn ngay khi tạo đơn để tránh bán vượt tồn trong thời gian chờ thanh toán.
            // COD: chỉ kiểm tra đủ hàng, chưa trừ tồn cho đến khi Admin/Nhân viên xác nhận đơn.
            if (donSePay) {
                spct.setSoLuongTon(spct.getSoLuongTon() - soLuong);
                sanPhamChiTietRepository.save(spct);
            }

            // -------------------------------------------------
            // LẤY GIÁ
            // -------------------------------------------------

            BigDecimal donGia =
                    spct.getGiaBan();


            if (donGia == null) {

                throw new RuntimeException(
                        "Sản phẩm chưa có giá bán"
                );
            }


            BigDecimal thanhTien =
                    donGia.multiply(
                            BigDecimal.valueOf(
                                    soLuong
                            )
                    );


            tongTienHang =
                    tongTienHang.add(
                            thanhTien
                    );
        }


        // -----------------------------------------------------
        // 7. XỬ LÝ VOUCHER GIẢM GIÁ (VOUCHER CHÍNH)
        // -----------------------------------------------------

        MaGiamGia voucher = null;

        BigDecimal tienGiam =
                BigDecimal.ZERO;


        if (voucherId != null) {

            voucher =
                    maGiamGiaRepository
                            .findById(voucherId)
                            .orElseThrow(() ->
                                    new RuntimeException(
                                            "Không tìm thấy voucher"
                                    )
                            );
            // FE có thể gửi voucher FREESHIP vào ô voucher chính → chuyển sang ô FREESHIP,
            // KHÔNG được tính như voucher giảm giá (trước đây bị trừ tiền sai + miễn ship).
            if ("FREESHIP".equalsIgnoreCase(voucher.getLoaiGiam())) {
                if (voucherFreeshipId == null) {
                    voucherFreeshipId = voucher.getId();
                }
                voucher = null;
            }
        }

        if (voucher != null) {
            if ("PHAN_TRAM".equalsIgnoreCase(voucher.getLoaiGiam())) {

                tienGiam = tongTienHang
                        .multiply(voucher.getGiaTriGiam())
                        .divide(
                                BigDecimal.valueOf(100),
                                0,
                                RoundingMode.HALF_UP
                        );

                if (voucher.getGiamToiDa() != null
                        && tienGiam.compareTo(voucher.getGiamToiDa()) > 0) {
                    tienGiam = voucher.getGiamToiDa();
                }

            } else {
                // SO_TIEN
                tienGiam = voucher.getGiaTriGiam() != null
                        ? voucher.getGiaTriGiam()
                        : BigDecimal.ZERO;
            }

            // Không giảm quá tổng tiền
            if (tienGiam.compareTo(tongTienHang) > 0) {
                tienGiam = tongTienHang;
            }
        }


        // -----------------------------------------------------
        // 7.5. XỬ LÝ VOUCHER FREESHIP (VOUCHER PHỤ)
        // -----------------------------------------------------

        MaGiamGia voucherFreeship = null;

        if (voucherFreeshipId != null) {

            voucherFreeship =
                    maGiamGiaRepository
                            .findById(voucherFreeshipId)
                            .orElseThrow(() ->
                                    new RuntimeException(
                                            "Không tìm thấy voucher FREESHIP"
                                    )
                            );

            // ⭐ Kiểm tra đúng loại FREESHIP
            if (!"FREESHIP".equalsIgnoreCase(voucherFreeship.getLoaiGiam())) {
                throw new RuntimeException(
                        "Voucher này không phải là FREESHIP"
                );
            }
        }


        // -----------------------------------------------------
        // 8. PHÍ VẬN CHUYỂN
        // -----------------------------------------------------

        BigDecimal phiVanChuyen = BigDecimal.ZERO;

        // ⭐ Nếu có voucher FREESHIP → miễn phí ship
        if (voucherFreeship != null) {
            phiVanChuyen = BigDecimal.ZERO;
        } else {
            // ⭐ Phí ship tính theo khoảng cách cửa hàng → địa chỉ nhận (server tự tính, không tin FE)
            phiVanChuyen = BigDecimal.valueOf(
                    shippingService.tinhPhi(
                            request.getDiaChi(),
                            danhSachGioHang.stream()
                                    .mapToInt(ct -> ct.getSoLuong() != null ? ct.getSoLuong() : 1)
                                    .sum()
                    ).getPhiShip()
            );
        }


        // -----------------------------------------------------
        // 9. TỔNG THANH TOÁN
        // -----------------------------------------------------

        BigDecimal tongThanhToan =
                tongTienHang
                        .subtract(tienGiam)
                        .add(phiVanChuyen);


        // -----------------------------------------------------
        // 10. TẠO ĐỊA CHỈ NHẬN HÀNG
        // -----------------------------------------------------


        DiaChi diaChi =
                DiaChi.builder()
                        .khachHang(gioHang.getKhachHang())
                        .tenNguoiNhan(request.getHoTen().trim())
                        .soDienThoai(request.getSoDienThoai().trim())
                        .diaChi(request.getDiaChi().trim())
                        .macDinh(false)
                        .phiShip(
                                voucherFreeship != null
                                        ? 0
                                        : phiVanChuyen.intValue()
                        )
                        .build();


        DiaChi diaChiDaLuu =
                diaChiRepository.save(
                        diaChi
                );


        // -----------------------------------------------------
        // 11. TẠO HÓA ĐƠN
        // -----------------------------------------------------

        HoaDon hoaDon =
                new HoaDon();


        hoaDon.setMaHoaDon(
                "HD" + System.currentTimeMillis()
        );


        hoaDon.setKhachHang(
                gioHang.getKhachHang()
        );


        hoaDon.setDiaChi(
                diaChiDaLuu
        );


        // ⭐ GÁN VOUCHER GIẢM GIÁ + snapshot mức giảm tại thời điểm đặt
        hoaDon.setVoucher(voucher);
        if (voucher != null) {
            hoaDon.setVoucherLoaiGiam(voucher.getLoaiGiam());
            hoaDon.setVoucherGiaTriGiam(voucher.getGiaTriGiam());
            hoaDon.setVoucherGiamToiDa(voucher.getGiamToiDa());
            hoaDon.setVoucherMa(voucher.getMaVoucher());
            hoaDon.setVoucherTen(voucher.getTenVoucher());
        }

// GÁN VOUCHER FREESHIP
        hoaDon.setVoucherFreeship(voucherFreeship);


        hoaDon.setLoaiHoaDon(
                "ONLINE"
        );


        hoaDon.setNgayLap(
                LocalDateTime.now()
        );


        hoaDon.setTongTienHang(
                tongTienHang
        );


        // tienGiam là số tiền giảm đã chốt — không tính lại từ voucher sau này
        hoaDon.setTienGiam(
                tienGiam
        );


        hoaDon.setPhiVanChuyen(
                phiVanChuyen
        );


        hoaDon.setTongThanhToan(
                tongThanhToan
        );


        hoaDon.setTrangThai(
                "CHO_XAC_NHAN"
        );


        hoaDon.setGhiChu(
                request.getGhiChu()
        );


        hoaDon.setNgayCapNhat(
                LocalDateTime.now()
        );


        HoaDon hoaDonDaLuu =
                hoaDonRepository.save(
                        hoaDon
                );


        // -----------------------------------------------------
        // 11.5. TRỪ LƯỢT VOUCHER
        // -----------------------------------------------------

        // ⭐ Trừ lượt voucher giảm giá
        if (voucher != null) {
            try {
                int daDung = voucher.getSoLuongDaDung() != null
                        ? voucher.getSoLuongDaDung()
                        : 0;

                voucher.setSoLuongDaDung(daDung + 1);
                maGiamGiaRepository.save(voucher);

                System.out.println("✅ Đã trừ 1 lượt voucher: "
                        + voucher.getMaVoucher()
                        + " (" + (daDung + 1) + "/" + voucher.getSoLuong() + ")");

            } catch (Exception e) {
                System.err.println("❌ Lỗi trừ lượt voucher: " + e.getMessage());
            }
        }

        // ⭐ Trừ lượt voucher FREESHIP
        if (voucherFreeship != null) {
            try {
                int daDung = voucherFreeship.getSoLuongDaDung() != null
                        ? voucherFreeship.getSoLuongDaDung()
                        : 0;

                voucherFreeship.setSoLuongDaDung(daDung + 1);
                maGiamGiaRepository.save(voucherFreeship);

                System.out.println("✅ Đã trừ 1 lượt voucher FREESHIP: "
                        + voucherFreeship.getMaVoucher()
                        + " (" + (daDung + 1) + "/" + voucherFreeship.getSoLuong() + ")");

            } catch (Exception e) {
                System.err.println("❌ Lỗi trừ lượt voucher FREESHIP: " + e.getMessage());
            }
        }


        // -----------------------------------------------------
        // 12. TẠO CHI TIẾT HÓA ĐƠN
        // -----------------------------------------------------

        for (ChiTietGioHang chiTiet :
                danhSachGioHang) {

            Long spctId =
                    chiTiet
                            .getSanPhamChiTiet()
                            .getId();


            SanPhamChiTiet spct =
                    sanPhamChiTietRepository
                            .findById(spctId)
                            .orElseThrow(() ->
                                    new RuntimeException(
                                            "Không tìm thấy sản phẩm chi tiết"
                                    )
                            );


            Integer soLuong =
                    chiTiet.getSoLuong();


            BigDecimal donGia =
                    spct.getGiaBan();


            BigDecimal thanhTien =
                    donGia.multiply(
                            BigDecimal.valueOf(
                                    soLuong
                            )
                    );


            ChiTietHoaDon chiTietHoaDon =
                    new ChiTietHoaDon();


            chiTietHoaDon.setHoaDon(
                    hoaDonDaLuu
            );


            chiTietHoaDon.setSanPhamChiTiet(
                    spct
            );


            chiTietHoaDon.setSoLuong(
                    soLuong
            );


            chiTietHoaDon.setDonGia(
                    donGia
            );


            chiTietHoaDon.setThanhTien(
                    thanhTien
            );


            chiTietHoaDonRepository.save(
                    chiTietHoaDon
            );
        }


        // -----------------------------------------------------
        // 13. LƯU LỊCH SỬ HÓA ĐƠN
        // -----------------------------------------------------

        LichSuHoaDon lichSu =
                new LichSuHoaDon();


        lichSu.setHoaDon(
                hoaDonDaLuu
        );


        lichSu.setTrangThai(
                "CHO_XAC_NHAN"
        );


        lichSu.setThoiGian(
                LocalDateTime.now()
        );


        lichSu.setGhiChu(
                "Khách hàng đặt hàng online"
        );
        lichSu.setVaiTro("KHACH_HANG");
        lichSu.setNguoiThucHien(request.getHoTen() != null ? request.getHoTen().trim() : null);


        lichSuHoaDonRepository.save(
                lichSu
        );


        // -----------------------------------------------------
        // 14. TẠO THANH TOÁN
        // -----------------------------------------------------

        if (request.getPhuongThuc() != null
                &&
                !request
                        .getPhuongThuc()
                        .trim()
                        .isEmpty()) {

            ThanhToan thanhToan =
                    new ThanhToan();


            thanhToan.setHoaDon(
                    hoaDonDaLuu
            );


            thanhToan.setPhuongThuc(
                    request.getPhuongThuc()
            );


            thanhToan.setSoTien(
                    tongThanhToan
            );


            thanhToan.setTrangThai(
                    "CHO_THANH_TOAN"
            );


            thanhToan.setMaGiaoDich(
                    "GD_" + hoaDonDaLuu.getId()
            );


            thanhToanRepository.save(
                    thanhToan
            );
        }


        // -----------------------------------------------------
        // 15. XÓA GIỎ HÀNG (SePay đã trừ ở bước kiểm tra; COD trừ khi xác nhận đơn)
        // -----------------------------------------------------

        chiTietGioHangRepository.deleteAll(
                danhSachGioHang
        );


        return hoaDonDaLuu;
    }


    // =========================================================
    // CHUẨN HÓA SĐT NGƯỜI MUA (null/rỗng = không nhập)
    // Chấp nhận: 0912345678, 0912 345 678, +84912345678, 84912345678
    // =========================================================

    private String chuanHoaSoDienThoai(String raw) {

        if (raw == null || raw.trim().isEmpty()) {
            return null;
        }

        String sdt = raw.replaceAll("[\\s.\\-()]", "");

        if (sdt.startsWith("+84")) {
            sdt = "0" + sdt.substring(3);
        } else if (sdt.startsWith("84") && sdt.length() == 11) {
            sdt = "0" + sdt.substring(2);
        }

        if (!sdt.matches("^0\\d{9}$")) {
            throw new RuntimeException(
                    "Số điện thoại không hợp lệ (cần 10 chữ số, bắt đầu bằng 0)"
            );
        }

        return sdt;
    }


    // =========================================================
    // TRA CỨU TÊN KHÁCH THEO SĐT (POS tự điền tên)
    // Ưu tiên: khách đã đăng ký  →  hóa đơn tại quầy gần nhất
    // =========================================================

    public Map<String, String> traCuuTenTheoSdt(String raw) {

        String sdt;

        try {
            sdt = chuanHoaSoDienThoai(raw);
        } catch (RuntimeException e) {
            return Map.of();
        }

        if (sdt == null) {
            return Map.of();
        }

        KhachHang daDangKy = timKhachDaDangKy(sdt).orElse(null);

        if (daDangKy != null
                && daDangKy.getHoTen() != null
                && !daDangKy.getHoTen().trim().isEmpty()) {
            return Map.of(
                    "tenKhach", daDangKy.getHoTen().trim(),
                    "khachHangId", String.valueOf(daDangKy.getId()),
                    "maKhachHang", String.valueOf(daDangKy.getId()),
                    "nguon", "KHACH_HANG"
            );
        }

        KhachHangTaiQuay khachQuay =
                khachHangTaiQuayRepository.findBySoDienThoai(sdt).orElse(null);

        if (khachQuay != null) {

            Map<String, String> kq = new java.util.HashMap<>();
            kq.put("maKhachHang", String.valueOf(khachQuay.getId()));
            kq.put("nguon", "KHACH_QUAY");

            if (khachQuay.getHoTen() != null
                    && !khachQuay.getHoTen().trim().isEmpty()) {
                kq.put("tenKhach", khachQuay.getHoTen().trim());
            } else {
                String tuHoaDon = timTenTuHoaDonCu(sdt);
                if (tuHoaDon != null) {
                    kq.put("tenKhach", tuHoaDon);
                }
            }

            return kq;
        }

        String tuHoaDon = timTenTuHoaDonCu(sdt);

        if (tuHoaDon != null) {
            return Map.of(
                    "tenKhach", tuHoaDon,
                    "nguon", "HOA_DON"
            );
        }

        return Map.of();
    }

    private String timTenTheoSdt(String sdtChuan) {

        String ten = timTenKhachDaDangKy(sdtChuan);

        return ten != null ? ten : timTenTuHoaDonCu(sdtChuan);
    }

    private java.util.Optional<KhachHang> timKhachDaDangKy(String sdtChuan) {

        List<String> cacDang = List.of(
                sdtChuan,
                "+84" + sdtChuan.substring(1),
                "84" + sdtChuan.substring(1)
        );

        return khachHangRepository.findFirstBySoDienThoaiIn(cacDang);
    }

    private KhachHangTaiQuay luuKhachTaiQuay(String sdtChuan, String ten) {

        KhachHangTaiQuay khach =
                khachHangTaiQuayRepository
                        .findBySoDienThoai(sdtChuan)
                        .orElse(null);

        if (khach == null) {

            khach = new KhachHangTaiQuay();
            khach.setSoDienThoai(sdtChuan);
            khach.setHoTen(ten);
            khach.setNgayTao(LocalDateTime.now());

            return khachHangTaiQuayRepository.save(khach);
        }

        // Nhập tên mới cho SĐT đã có → cập nhật theo lần nhập gần nhất
        if (ten != null && !ten.equals(khach.getHoTen())) {
            khach.setHoTen(ten);
            return khachHangTaiQuayRepository.save(khach);
        }

        return khach;
    }

    private String timTenKhachDaDangKy(String sdtChuan) {

        return timKhachDaDangKy(sdtChuan)
                .map(KhachHang::getHoTen)
                .filter(t -> t != null && !t.trim().isEmpty())
                .orElse(null);
    }

    private String timTenTuHoaDonCu(String sdtChuan) {

        String tuKhachQuay =
                khachHangTaiQuayRepository
                        .findBySoDienThoai(sdtChuan)
                        .map(KhachHangTaiQuay::getHoTen)
                        .filter(t -> t != null && !t.trim().isEmpty())
                        .orElse(null);

        if (tuKhachQuay != null) {
            return tuKhachQuay;
        }

        return hoaDonRepository
                .findFirstBySoDienThoaiKhachAndTenKhachIsNotNullOrderByNgayLapDesc(
                        sdtChuan
                )
                .map(HoaDon::getTenKhach)
                .filter(t -> !t.trim().isEmpty())
                .orElse(null);
    }


    // =========================================================
    // TẠO HÓA ĐƠN TẠI QUẦY (POS)
    // =========================================================

    @Transactional
    public HoaDonResponse taoHoaDonTaiQuay(
            TaoHoaDonTaiQuayRequest request
    ) {

        // -----------------------------------------------------
        // 1. KIỂM TRA REQUEST
        // -----------------------------------------------------

        if (request == null) {

            throw new RuntimeException(
                    "Thông tin hóa đơn không được để trống"
            );
        }


        if (request.getChiTiet() == null
                || request.getChiTiet().isEmpty()) {

            throw new RuntimeException(
                    "Giỏ hàng đang trống"
            );
        }


        // -----------------------------------------------------
        // 1b. CHUẨN HÓA + KIỂM TRA SĐT NGƯỜI MUA (không bắt buộc)
        // -----------------------------------------------------

        String soDienThoaiKhach =
                chuanHoaSoDienThoai(
                        request.getSoDienThoaiKhach()
                );


        String tenKhach =
                request.getTenKhach() == null
                        ? ""
                        : request.getTenKhach().trim().replaceAll("\\s+", " ");

        if (tenKhach.length() > 100) {

            throw new RuntimeException(
                    "Tên khách hàng tối đa 100 ký tự"
            );
        }

        if (tenKhach.isEmpty()) {
            tenKhach = null;
        }

        // Có SĐT mà chưa nhập tên → tự lấy tên theo SĐT (nếu đã từng có)
        if (tenKhach == null && soDienThoaiKhach != null) {
            tenKhach = timTenTheoSdt(soDienThoaiKhach);
        }


        // -----------------------------------------------------
        // 2. TẠO HÓA ĐƠN
        // -----------------------------------------------------

        HoaDon hoaDon =
                new HoaDon();


        hoaDon.setMaHoaDon(
                "HD" + System.currentTimeMillis()
        );


        hoaDon.setLoaiHoaDon(
                "TAI_QUAY"
        );


        // Nhân viên bán tại quầy (người lập hóa đơn)
        NhanVien nhanVienBan = timNhanVienThaoTac(
                request.getNhanVienId(),
                request.getTaiKhoanId()
        );
        if (nhanVienBan != null) {
            hoaDon.setNhanVien(nhanVienBan);
        }


        hoaDon.setSoDienThoaiKhach(
                soDienThoaiKhach
        );


        hoaDon.setTenKhach(
                tenKhach
        );


        // Có SĐT: trùng khách đã đăng ký → gắn ID khách đó;
        // chưa đăng ký → tìm/tạo "khách tại quầy" theo SĐT để có ID (Q…)
        if (soDienThoaiKhach != null) {

            KhachHang daDangKy =
                    timKhachDaDangKy(soDienThoaiKhach).orElse(null);

            if (daDangKy != null) {

                hoaDon.setKhachHang(daDangKy);

            } else {

                hoaDon.setKhachHangQuay(
                        luuKhachTaiQuay(soDienThoaiKhach, tenKhach)
                );
            }
        }


        hoaDon.setTrangThai(
                "DA_THANH_TOAN"
        );


        hoaDon.setNgayLap(
                LocalDateTime.now()
        );


        hoaDon.setNgayCapNhat(
                LocalDateTime.now()
        );


        hoaDon.setTongTienHang(
                BigDecimal.ZERO
        );


        hoaDon.setTienGiam(
                BigDecimal.ZERO
        );


        hoaDon.setPhiVanChuyen(
                BigDecimal.ZERO
        );


        hoaDon.setTongThanhToan(
                BigDecimal.ZERO
        );


        hoaDon.setGhiChu(
                "Hóa đơn bán tại quầy"
        );


        HoaDon hoaDonDaLuu =
                hoaDonRepository.save(
                        hoaDon
                );


        // -----------------------------------------------------
        // 3. TÍNH TỔNG TIỀN + TẠO CHI TIẾT HÓA ĐƠN
        // -----------------------------------------------------

        BigDecimal tongTienHang =
                BigDecimal.ZERO;


        for (TaoHoaDonTaiQuayRequest.ChiTiet ct :
                request.getChiTiet()) {

            if (ct.getSanPhamChiTietId() == null) {

                throw new RuntimeException(
                        "Chi tiết hóa đơn không có sản phẩm"
                );
            }


            SanPhamChiTiet spct =
                    sanPhamChiTietRepository
                            .findById(
                                    ct.getSanPhamChiTietId()
                            )
                            .orElseThrow(() ->
                                    new RuntimeException(
                                            "Không tìm thấy sản phẩm chi tiết"
                                    )
                            );


            Integer soLuong =
                    ct.getSoLuong();


            if (soLuong == null
                    || soLuong <= 0) {

                throw new RuntimeException(
                        "Số lượng sản phẩm không hợp lệ"
                );
            }


            // ⭐ SỬA TẠI ĐÂY: KIỂM TRA CẢ SẢN PHẨM CHA VÀ BIẾN THỂ
            SanPham sanPhamCha = spct.getSanPham();

            // 1. Kiểm tra sản phẩm cha
            if (sanPhamCha == null || sanPhamCha.getTrangThai() == null
                    || (!"HOAT_DONG".equalsIgnoreCase(sanPhamCha.getTrangThai())
                    && !"ACTIVE".equalsIgnoreCase(sanPhamCha.getTrangThai()))) {
                String tenSp = sanPhamCha != null ? sanPhamCha.getTenSanPham() : "Không xác định";
                throw new RuntimeException("Sản phẩm '" + tenSp + "' đã ngừng kinh doanh, không thể bán!");
            }

            // 2. Kiểm tra biến thể
            if (spct.getTrangThai() == null
                    || (!"HOAT_DONG".equalsIgnoreCase(spct.getTrangThai())
                    && !"ACTIVE".equalsIgnoreCase(spct.getTrangThai()))) {
                throw new RuntimeException("Biến thể sản phẩm đang không hoạt động");
            }

            // Hàng đã được giữ tạm thời khi nhân viên thêm vào giỏ (API /giu-hang).
            // Khi tạo hóa đơn chỉ xác nhận số lượng đã giữ, tuyệt đối không trừ kho lần hai.


            // -------------------------------------------------
            // LẤY GIÁ
            // -------------------------------------------------

            BigDecimal donGia =
                    spct.getGiaBan();


            if (donGia == null) {

                throw new RuntimeException(
                        "Sản phẩm chưa có giá bán"
                );
            }


            BigDecimal thanhTien =
                    donGia.multiply(
                            BigDecimal.valueOf(
                                    soLuong
                            )
                    );


            // -------------------------------------------------
            // TẠO CHI TIẾT HÓA ĐƠN
            // -------------------------------------------------

            ChiTietHoaDon chiTietHoaDon =
                    new ChiTietHoaDon();


            chiTietHoaDon.setHoaDon(
                    hoaDonDaLuu
            );


            chiTietHoaDon.setSanPhamChiTiet(
                    spct
            );


            chiTietHoaDon.setSoLuong(
                    soLuong
            );


            chiTietHoaDon.setDonGia(
                    donGia
            );


            chiTietHoaDon.setThanhTien(
                    thanhTien
            );


            chiTietHoaDonRepository.save(
                    chiTietHoaDon
            );


            tongTienHang =
                    tongTienHang.add(
                            thanhTien
                    );
        }


        // -----------------------------------------------------
        // 4. CẬP NHẬT TỔNG TIỀN VÀO HÓA ĐƠN
        // -----------------------------------------------------

        hoaDonDaLuu.setTongTienHang(
                tongTienHang
        );


        hoaDonDaLuu.setTongThanhToan(
                tongTienHang
        );


        hoaDonDaLuu.setNgayCapNhat(
                LocalDateTime.now()
        );


        HoaDon hoaDonCapNhat =
                hoaDonRepository.save(
                        hoaDonDaLuu
                );


        // -----------------------------------------------------
        // 5. LẤY CHI TIẾT HÓA ĐƠN ĐÃ LƯU
        // -----------------------------------------------------

        List<ChiTietHoaDon> chiTietDaLuu =
                chiTietHoaDonRepository
                        .findByHoaDon_Id(
                                hoaDonCapNhat.getId()
                        );


// 6. TẠO THANH TOÁN (ghi nhận phương thức + thời điểm)
        String phuongThuc = request.getPhuongThucThanhToan();

        if (phuongThuc == null || phuongThuc.trim().isEmpty()) {
            phuongThuc = "TIEN_MAT";
        }

        LocalDateTime thoiDiemThanhToan = LocalDateTime.now();

        if ("KET_HOP".equalsIgnoreCase(phuongThuc)) {

            BigDecimal soTienMat = request.getSoTienMat() == null
                    ? BigDecimal.ZERO
                    : request.getSoTienMat();

            BigDecimal soTienChuyenKhoan = request.getSoTienChuyenKhoan() == null
                    ? BigDecimal.ZERO
                    : request.getSoTienChuyenKhoan();

            // Kiểm tra số tiền không âm
            if (soTienMat.compareTo(BigDecimal.ZERO) < 0
                    || soTienChuyenKhoan.compareTo(BigDecimal.ZERO) < 0) {
                throw new RuntimeException("Số tiền thanh toán không hợp lệ");
            }

            // Phải có ít nhất một khoản thanh toán
            if (soTienMat.compareTo(BigDecimal.ZERO) == 0
                    && soTienChuyenKhoan.compareTo(BigDecimal.ZERO) == 0) {
                throw new RuntimeException("Vui lòng nhập số tiền thanh toán");
            }

            // Tổng tiền mặt và chuyển khoản phải bằng tổng hóa đơn
            BigDecimal tongTienThanhToan = soTienMat.add(soTienChuyenKhoan);

            if (tongTienThanhToan.compareTo(tongTienHang) != 0) {
                throw new RuntimeException(
                        "Tổng tiền mặt và chuyển khoản phải bằng tổng tiền hóa đơn"
                );
            }

            // Lưu khoản tiền mặt
            if (soTienMat.compareTo(BigDecimal.ZERO) > 0) {

                ThanhToan tienMat = ThanhToan.builder()
                        .hoaDon(hoaDonCapNhat)
                        .phuongThuc("TIEN_MAT")
                        .soTien(soTienMat)
                        .trangThai("DA_THANH_TOAN")
                        .maGiaoDich("TM_" + hoaDonCapNhat.getId())
                        .ngayThanhToan(thoiDiemThanhToan)
                        .build();

                thanhToanRepository.save(tienMat);
            }

            // Lưu khoản chuyển khoản
            if (soTienChuyenKhoan.compareTo(BigDecimal.ZERO) > 0) {

                ThanhToan chuyenKhoan = ThanhToan.builder()
                        .hoaDon(hoaDonCapNhat)
                        .phuongThuc("CHUYEN_KHOAN")
                        .soTien(soTienChuyenKhoan)
                        .trangThai("DA_THANH_TOAN")
                        .maGiaoDich("CK_" + hoaDonCapNhat.getId())
                        .ngayThanhToan(thoiDiemThanhToan)
                        .build();

                thanhToanRepository.save(chuyenKhoan);
            }

            phuongThuc = "KET_HOP";

        } else {

            ThanhToan thanhToan = ThanhToan.builder()
                    .hoaDon(hoaDonCapNhat)
                    .phuongThuc(phuongThuc.trim().toUpperCase())
                    .soTien(tongTienHang)
                    .trangThai("DA_THANH_TOAN")
                    .maGiaoDich(phuongThuc.trim().toUpperCase() + "_" + hoaDonCapNhat.getId())
                    .ngayThanhToan(thoiDiemThanhToan)
                    .build();

            thanhToanRepository.save(thanhToan);
        }

        // -----------------------------------------------------
        // 7. LƯU LỊCH SỬ HÓA ĐƠN
        // -----------------------------------------------------

        LichSuHoaDon lichSu =
                new LichSuHoaDon();


        lichSu.setHoaDon(
                hoaDonCapNhat
        );


        lichSu.setTrangThai(
                "DA_THANH_TOAN"
        );


        lichSu.setThoiGian(
                LocalDateTime.now()
        );


        String tenPhuongThuc = switch (phuongThuc == null ? "" : phuongThuc.trim().toUpperCase()) {
            case "TIEN_MAT" -> "Tiền mặt";
            case "CHUYEN_KHOAN" -> "Chuyển khoản";
            case "MOMO" -> "MoMo";
            case "KET_HOP" -> "Kết hợp";
            default -> phuongThuc;
        };
        lichSu.setGhiChu(
                "Tạo hóa đơn tại quầy · Thanh toán: " + tenPhuongThuc
        );

        ganNguoiThaoTac(
                lichSu,
                request.getNhanVienId(),
                request.getTaiKhoanId(),
                null,
                null
        );


        lichSuHoaDonRepository.save(
                lichSu
        );


        // -----------------------------------------------------
        // 8. XUẤT KHO
        //    (Đơn tại quầy: trừ kho ngay vì đã thanh toán & giao hàng)
        // -----------------------------------------------------

//        try {
//
//            khoService.xuatKhoTuHoaDon(
//                    hoaDonCapNhat.getMaHoaDon(),
//                    chiTietDaLuu
//            );
//
//        } catch (Exception e) {
//
//            System.err.println(
//                    "❌ Lỗi xuất kho: " + e.getMessage()
//            );
//        }


        // -----------------------------------------------------
        // 9. MAP SANG DTO
        // -----------------------------------------------------

        HoaDonResponse response =
                new HoaDonResponse();


        response.setId(
                hoaDonCapNhat.getId()
        );


        response.setMaHoaDon(
                hoaDonCapNhat.getMaHoaDon()
        );


        response.setLoaiHoaDon(
                hoaDonCapNhat.getLoaiHoaDon()
        );


        response.setTrangThai(
                hoaDonCapNhat.getTrangThai()
        );


        response.setTongThanhToan(
                hoaDonCapNhat.getTongThanhToan() != null
                        ? hoaDonCapNhat.getTongThanhToan().doubleValue()
                        : 0.0
        );


        response.setPhuongThucThanhToan(
                phuongThuc
        );


        response.setNgayLap(
                hoaDonCapNhat.getNgayLap()
        );


        response.setNgayCapNhat(
                hoaDonCapNhat.getNgayCapNhat()
        );


        response.setGhiChu(
                hoaDonCapNhat.getGhiChu()
        );


        response.setSoDienThoaiKhach(
                hoaDonCapNhat.getSoDienThoaiKhach()
        );


        response.setTenKhach(
                hoaDonCapNhat.getTenKhach()
        );


        response.setKhachHangId(
                hoaDonCapNhat.getKhachHang() != null
                        ? hoaDonCapNhat.getKhachHang().getId()
                        : null
        );


        response.setMaKhachHang(
                hoaDonCapNhat.getKhachHang() != null
                        ? String.valueOf(hoaDonCapNhat.getKhachHang().getId())
                        : hoaDonCapNhat.getKhachHangQuay() != null
                          ? String.valueOf(hoaDonCapNhat.getKhachHangQuay().getId())
                          : null
        );


        response.setChiTiet(
                chiTietDaLuu
                        .stream()
                        .map(ct -> {

                            HoaDonResponse.ChiTietResponse item =
                                    new HoaDonResponse.ChiTietResponse();

                            item.setId(
                                    ct.getId()
                            );

                            item.setSanPhamChiTietId(
                                    ct.getSanPhamChiTiet().getId()
                            );

                            item.setSoLuong(
                                    ct.getSoLuong()
                            );

                            item.setDonGia(
                                    ct.getDonGia() != null
                                            ? ct.getDonGia().doubleValue()
                                            : 0.0
                            );

                            item.setThanhTien(
                                    ct.getThanhTien() != null
                                            ? ct.getThanhTien().doubleValue()
                                            : 0.0
                            );

                            return item;
                        })
                        .toList()
        );


        return response;
    }


    // =========================================================
    // CHI TIẾT HÓA ĐƠN
    // =========================================================

    public List<ChiTietHoaDon> getChiTietByHoaDonId(
            Long hoaDonId
    ) {

        return chiTietHoaDonRepository
                .findByHoaDon_Id(
                        hoaDonId
                );
    }


    public ChiTietHoaDon saveChiTiet(
            ChiTietHoaDon chiTietHoaDon
    ) {

        return chiTietHoaDonRepository.save(
                chiTietHoaDon
        );
    }


    public void deleteChiTiet(Long id) {

        chiTietHoaDonRepository.deleteById(id);
    }


    // =========================================================
    // THANH TOÁN
    // =========================================================

    /**
     * Tự động hủy các đơn online chuyển khoản chưa thanh toán sau 5 phút.
     * Việc hủy đi qua capNhatTrangThai để dùng đúng luồng hoàn kho và ghi lịch sử.
     */
    @Transactional
    public int tuDongHuyDonChuyenKhoanHetHan() {
        LocalDateTime mocHetHan = LocalDateTime.now().minusMinutes(5);
        List<HoaDon> donHetHan = hoaDonRepository
                .findByLoaiHoaDonAndTrangThaiAndNgayLapBefore(
                        "ONLINE", "CHO_XAC_NHAN", mocHetHan);

        int soDonDaHuy = 0;
        for (HoaDon hoaDon : donHetHan) {
            ThanhToan thanhToan = thanhToanRepository
                    .findByHoaDon_Id(hoaDon.getId())
                    .stream()
                    .filter(tt -> "CHUYEN_KHOAN".equalsIgnoreCase(tt.getPhuongThuc()))
                    .findFirst()
                    .orElse(null);

            if (thanhToan == null
                    || "DA_THANH_TOAN".equalsIgnoreCase(thanhToan.getTrangThai())
                    || "DA_HUY".equalsIgnoreCase(thanhToan.getTrangThai())) {
                continue;
            }

            // Cập nhật trạng thái qua luồng hiện có để hoàn kho đúng một lần.
            capNhatTrangThai(
                    hoaDon.getId(),
                    "DA_HUY",
                    "Tự động hủy: khách hàng không hoàn tất chuyển khoản trong 5 phút. Hệ thống đã hoàn lại tồn kho.",
                    null,
                    "Hệ thống",
                    "HE_THONG",
                    null
            );
            thanhToan.setTrangThai("DA_HUY");
            thanhToanRepository.save(thanhToan);
            soDonDaHuy++;
        }
        return soDonDaHuy;
    }

    /**
     * Khách hàng chỉ được tự hủy đơn ONLINE của chính mình khi đơn còn CHO_XAC_NHAN.
     * Hoàn kho được xử lý chung trong capNhatTrangThai và trạng thái thanh toán được đồng bộ.
     */
    @Transactional
    public HoaDon khachHangHuyDon(Long hoaDonId, Long khachHangId) {
        if (hoaDonId == null || khachHangId == null) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "Thiếu thông tin đơn hàng hoặc khách hàng");
        }

        HoaDon hoaDon = hoaDonRepository.findByIdForUpdate(hoaDonId)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Không tìm thấy đơn hàng"));

        if (hoaDon.getKhachHang() == null
                || !khachHangId.equals(hoaDon.getKhachHang().getId())) {
            throw new ResponseStatusException(
                    HttpStatus.FORBIDDEN, "Bạn không có quyền hủy đơn hàng này");
        }

        if (!"ONLINE".equalsIgnoreCase(hoaDon.getLoaiHoaDon())) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "Chỉ có thể hủy đơn hàng online");
        }

        if ("DA_HUY".equalsIgnoreCase(hoaDon.getTrangThai())) {
            return hoaDon; // Gọi lặp không hoàn kho lần thứ hai.
        }

        if (!"CHO_XAC_NHAN".equalsIgnoreCase(hoaDon.getTrangThai())) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Đơn hàng đã được xác nhận hoặc đang xử lý, không thể hủy");
        }

        List<ThanhToan> cacThanhToan = thanhToanRepository.findByHoaDon_Id(hoaDonId);
        boolean daThanhToan = cacThanhToan.stream().anyMatch(tt ->
                "DA_THANH_TOAN".equalsIgnoreCase(tt.getTrangThai()));
        if (daThanhToan) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Đơn hàng đã thanh toán, vui lòng liên hệ cửa hàng để được hỗ trợ");
        }

        HoaDon daHuy = capNhatTrangThai(
                hoaDonId,
                "DA_HUY",
                "Khách hàng chủ động hủy đơn khi đơn chưa được xác nhận. Hệ thống đã hoàn lại tồn kho.",
                null,
                "Khách hàng",
                "KHACH_HANG",
                null
        );

        for (ThanhToan thanhToan : cacThanhToan) {
            if (!"DA_THANH_TOAN".equalsIgnoreCase(thanhToan.getTrangThai())) {
                thanhToan.setTrangThai("DA_HUY");
                thanhToanRepository.save(thanhToan);
            }
        }

        return daHuy;
    }

    public ThanhToan getThanhToanByHoaDonId(Long hoaDonId) {
        // Lấy giao dịch đầu tiên, trả về null nếu không tìm thấy
        return thanhToanRepository.findByHoaDon_Id(hoaDonId)
                .stream()
                .findFirst()
                .orElse(null);
    }

    public List<ThanhToan> getThanhToanListByHoaDonId(Long hoaDonId) {
        if (hoaDonId == null) return List.of();
        return thanhToanRepository.findByHoaDon_Id(hoaDonId);
    }

    public List<ThanhToan> getThanhToanByHoaDonIds(List<Long> hoaDonIds) {
        if (hoaDonIds == null || hoaDonIds.isEmpty()) {
            return List.of();
        }
        return thanhToanRepository.findByHoaDon_IdIn(hoaDonIds);
    }

    public List<ThanhToanDanhSachDTO> getAllThanhToanForAdmin() {
        return thanhToanRepository.findAllForAdminList();
    }

    /**
     * Hủy đơn chuyển khoản đang chờ thanh toán từ màn hình QR demo.
     * Dùng chung luồng hủy hóa đơn hiện có để hoàn kho và ghi lịch sử.
     */
    @Transactional
    public HoaDon huyThanhToanChuyenKhoanDemo(Long hoaDonId) {
        HoaDon hoaDon = hoaDonRepository.findById(hoaDonId)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Không tìm thấy đơn hàng"));

        ThanhToan thanhToan = thanhToanRepository
                .findByHoaDon_Id(hoaDon.getId())
                .stream()
                .filter(tt -> "CHUYEN_KHOAN".equalsIgnoreCase(tt.getPhuongThuc()))
                .findFirst()
                .orElseThrow(() ->
                        new RuntimeException("Không tìm thấy thông tin thanh toán chuyển khoản")
                );

        if (!"ONLINE".equalsIgnoreCase(hoaDon.getLoaiHoaDon())
                || !"CHUYEN_KHOAN".equalsIgnoreCase(thanhToan.getPhuongThuc())) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "Chỉ hỗ trợ hủy đơn chuyển khoản online");
        }

        if ("DA_HUY".equalsIgnoreCase(hoaDon.getTrangThai())) {
            return hoaDon; // Idempotent: không hoàn kho lần thứ hai.
        }

        if (!"CHO_XAC_NHAN".equalsIgnoreCase(hoaDon.getTrangThai())
                || "DA_THANH_TOAN".equalsIgnoreCase(thanhToan.getTrangThai())) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Đơn đã thanh toán hoặc đã được xác nhận, không thể hủy tại màn hình QR");
        }

        HoaDon daHuy = capNhatTrangThai(
                hoaDonId,
                "DA_HUY",
                "Khách hàng hủy thanh toán tại màn hình QR demo. Hệ thống hoàn lại tồn kho.",
                null,
                "Khách hàng",
                null,
                null
        );

        thanhToan.setTrangThai("DA_HUY");
        thanhToanRepository.save(thanhToan);
        return daHuy;
    }


    public ThanhToan saveThanhToan(
            ThanhToan thanhToan
    ) {

        if (thanhToan.getHoaDon() == null
                || thanhToan.getHoaDon().getId() == null) {

            throw new RuntimeException(
                    "Thanh toán phải có hóa đơn"
            );
        }


        HoaDon hoaDon =
                hoaDonRepository.findById(
                                thanhToan
                                        .getHoaDon()
                                        .getId()
                        )
                        .orElseThrow(() ->
                                new RuntimeException(
                                        "Không tìm thấy hóa đơn"
                                )
                        );


        thanhToan.setHoaDon(
                hoaDon
        );


        thanhToan.setSoTien(
                hoaDon.getTongThanhToan()
        );


        if ("DA_THANH_TOAN".equalsIgnoreCase(
                thanhToan.getTrangThai()
        )) {

            thanhToan.setNgayThanhToan(
                    LocalDateTime.now()
            );
        }


        return thanhToanRepository.save(
                thanhToan
        );
    }


    // =========================================================
    // LỊCH SỬ HÓA ĐƠN
    // =========================================================

    public List<LichSuHoaDon> getLichSuByHoaDonId(
            Long hoaDonId
    ) {

        return lichSuHoaDonRepository
                .findByHoaDon_IdOrderByThoiGianDesc(
                        hoaDonId
                );
    }


    public LichSuHoaDon saveLichSu(
            LichSuHoaDon lichSuHoaDon
    ) {

        if (lichSuHoaDon.getThoiGian() == null) {

            lichSuHoaDon.setThoiGian(
                    LocalDateTime.now()
            );
        }


        return lichSuHoaDonRepository.save(
                lichSuHoaDon
        );
    }


    // =========================================================
    // TÌM HÓA ĐƠN THEO KHÁCH HÀNG
    // =========================================================

    public List<HoaDon> getByKhachHangId(
            Long khachHangId
    ) {

        return hoaDonRepository
                .findByKhachHang_Id(
                        khachHangId
                );
    }

    // Chi tra ve cac don moi/cap nhat tu lan dong bo truoc.
    public List<HoaDon> getDonHangCapNhat(Long khachHangId, LocalDateTime since) {
        return hoaDonRepository.findUpdatedByKhachHangSince(khachHangId, since);
    }


    // =========================================================
    // TÌM HÓA ĐƠN THEO NHÂN VIÊN
    // =========================================================

    public List<HoaDon> getByNhanVienId(
            Long nhanVienId
    ) {

        return hoaDonRepository
                .findByNhanVien_Id(
                        nhanVienId
                );
    }


    // =========================================================
    // TÌM HÓA ĐƠN THEO TRẠNG THÁI
    // =========================================================

    public List<HoaDon> getByTrangThai(
            String trangThai
    ) {

        return hoaDonRepository
                .findByTrangThai(
                        trangThai
                );
    }


    // =========================================================
    // TÌM HÓA ĐƠN THEO LOẠI
    // =========================================================

    public List<HoaDon> getByLoaiHoaDon(
            String loaiHoaDon
    ) {

        return hoaDonRepository
                .findByLoaiHoaDon(
                        loaiHoaDon
                );
    }


    // =========================================================
    // CẬP NHẬT TRẠNG THÁI HÓA ĐƠN
    // =========================================================

    @Transactional
    public HoaDon capNhatTrangThai(
            Long id,
            String trangThai,
            String ghiChu,
            Long nhanVienId,
            String nguoiThucHien,
            String vaiTro,
            Long taiKhoanId
    ) {

        HoaDon hoaDon =
                hoaDonRepository.findById(id)
                        .orElseThrow(() ->
                                new ResponseStatusException(
                                        HttpStatus.NOT_FOUND,
                                        "Không tìm thấy hóa đơn"
                                )
                        );

        // ⭐ Lưu trạng thái cũ để quyết định trừ / hoàn kho
        String trangThaiCu = hoaDon.getTrangThai();
        String cu = trangThaiCu == null ? "" : trangThaiCu.trim().toUpperCase();
        String moi = trangThai == null ? "" : trangThai.trim().toUpperCase();

        // Đơn online kết thúc quy trình vận hành tại trạng thái ĐÃ GIAO.
        // Không cho cập nhật thêm sang ĐÃ THANH TOÁN từ màn hình xử lý đơn.
        if ("ONLINE".equalsIgnoreCase(hoaDon.getLoaiHoaDon() == null ? "" : hoaDon.getLoaiHoaDon().trim())
                && "DA_GIAO".equals(cu)) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Đơn online đã giao hàng, không cần cập nhật trạng thái thêm"
            );
        }

        // -----------------------------------------------------
        // 🔒 Nhân viên chỉ được xử lý đơn ONLINE.
        //    Đơn tại quầy đã thanh toán ngay → không đổi trạng thái.
        // -----------------------------------------------------
        if ("NHAN_VIEN".equalsIgnoreCase(vaiTro == null ? "" : vaiTro.trim())
                && !"ONLINE".equalsIgnoreCase(
                hoaDon.getLoaiHoaDon() == null ? "" : hoaDon.getLoaiHoaDon().trim())) {
            throw new ResponseStatusException(
                    HttpStatus.FORBIDDEN,
                    "Nhân viên chỉ được xử lý đơn online. Đơn tại quầy không thể đổi trạng thái"
            );
        }

        // -----------------------------------------------------
        // 🔒 Đơn đã hủy / đã thanh toán → không được đổi nữa
        // -----------------------------------------------------
        if ("DA_HUY".equals(cu) || "DA_THANH_TOAN".equals(cu)) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "DA_HUY".equals(cu)
                            ? "Đơn hàng đã bị hủy, không thể thay đổi"
                            : "Đơn hàng đã hoàn tất, không thể thay đổi"
            );
        }

        // -----------------------------------------------------
        // 🔒 Đã xác nhận đơn xong → KHÔNG được hủy
        //    Chỉ hủy được khi đơn còn ở CHO_XAC_NHAN
        // -----------------------------------------------------
        if ("DA_HUY".equals(moi) && !"CHO_XAC_NHAN".equals(cu)) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Đơn hàng đã được xác nhận, không thể hủy"
            );
        }

        // -----------------------------------------------------
        // ⭐ HOÀN KHO khi hủy đơn, CHỈ khi trước đó đã trừ
        //    (hiện chỉ còn hủy được ở CHO_XAC_NHAN)
        // -----------------------------------------------------
        if ("DA_HUY".equals(moi)
                && daTruKhoRoi(hoaDon)) {
            hoanKhoTheoHoaDon(hoaDon);
        }

        // COD chỉ trừ kho đúng thời điểm đơn được xác nhận lần đầu.
        // Đơn CHUYEN_KHOAN/SePay đã trừ lúc tạo đơn nên tuyệt đối không trừ lần hai.
        if ("ONLINE".equalsIgnoreCase(hoaDon.getLoaiHoaDon() == null ? "" : hoaDon.getLoaiHoaDon().trim())
                && "CHO_XAC_NHAN".equals(cu)
                && "DA_XAC_NHAN".equals(moi)
                && !laDonSePay(hoaDon)) {
            truKhoTheoHoaDon(hoaDon);
        }

        hoaDon.setTrangThai(
                trangThai
        );


        if (ghiChu != null
                && !ghiChu.trim().isEmpty()) {

            hoaDon.setGhiChu(
                    ghiChu
            );
        }


        hoaDon.setNgayCapNhat(
                LocalDateTime.now()
        );


        HoaDon hoaDonDaLuu =
                hoaDonRepository.save(
                        hoaDon
                );

        // Đơn hoàn tất (đã thu tiền) -> đồng bộ bản ghi thanh toán, tránh hiện "Đang chờ thanh toán"
        if ("DA_THANH_TOAN".equals(moi)) {
            LocalDateTime now = LocalDateTime.now();
            for (ThanhToan tt : thanhToanRepository.findByHoaDon_Id(hoaDonDaLuu.getId())) {
                String ttCu = tt.getTrangThai() == null ? "" : tt.getTrangThai().trim().toUpperCase();
                if (!"DA_THANH_TOAN".equals(ttCu) && !"DA_HUY".equals(ttCu)) {
                    tt.setTrangThai("DA_THANH_TOAN");
                    tt.setNgayThanhToan(now);
                    thanhToanRepository.save(tt);
                }
            }
        }

        ghiLichSu(
                hoaDonDaLuu,
                trangThai,
                ghiChu,
                nhanVienId,
                nguoiThucHien,
                vaiTro,
                taiKhoanId
        );

        return hoaDonDaLuu;
    }


    // =========================================================
    // ⭐ GHI LỊCH SỬ HÓA ĐƠN (có người thao tác)
    // =========================================================

    private void ghiLichSu(
            HoaDon hoaDon,
            String trangThai,
            String ghiChu,
            Long nhanVienId,
            String nguoiThucHien,
            String vaiTro,
            Long taiKhoanId
    ) {

        LichSuHoaDon lichSu = new LichSuHoaDon();

        lichSu.setHoaDon(hoaDon);
        lichSu.setTrangThai(trangThai);
        lichSu.setThoiGian(LocalDateTime.now());
        lichSu.setGhiChu(ghiChu);

        ganNguoiThaoTac(lichSu, nhanVienId, taiKhoanId, nguoiThucHien, vaiTro);

        lichSuHoaDonRepository.save(lichSu);
    }


    /**
     * Tìm nhân viên đang thao tác: ưu tiên nhanVienId, nếu không có thì
     * suy ra từ tài khoản đăng nhập. Admin không có hồ sơ nhân viên → null.
     */
    private NhanVien timNhanVienThaoTac(Long nhanVienId, Long taiKhoanId) {
        if (nhanVienId != null) {
            NhanVien nv = nhanVienRepository.findById(nhanVienId).orElse(null);
            if (nv != null) return nv;
        }
        if (taiKhoanId != null) {
            return nhanVienRepository.findByTaiKhoan_Id(taiKhoanId).orElse(null);
        }
        return null;
    }


    /**
     * Ghi người thao tác vào 1 dòng lịch sử.
     * Thông tin lấy từ DB theo tài khoản (không tin tên do giao diện gửi lên);
     * chỉ khi không tra được tài khoản mới dùng tên/vai trò giao diện gửi.
     */
    private void ganNguoiThaoTac(
            LichSuHoaDon lichSu,
            Long nhanVienId,
            Long taiKhoanId,
            String nguoiThucHien,
            String vaiTro
    ) {
        NhanVien nv = timNhanVienThaoTac(nhanVienId, taiKhoanId);
        TaiKhoan tk = null;

        if (taiKhoanId != null) {
            tk = taiKhoanRepository.findById(taiKhoanId).orElse(null);
        }
        if (tk == null && nv != null) {
            tk = nv.getTaiKhoan();
        }

        if (nv != null) {
            lichSu.setNhanVien(nv);
        }

        // Tên hiển thị
        if (nv != null) {
            lichSu.setNguoiThucHien(nv.getHoTen());
        } else if (tk != null) {
            lichSu.setNguoiThucHien(tk.getTenDangNhap());
        } else if (nguoiThucHien != null && !nguoiThucHien.isBlank()) {
            lichSu.setNguoiThucHien(nguoiThucHien.trim());
        }

        // Tài khoản
        if (tk != null) {
            lichSu.setTaiKhoanId(tk.getId());
            lichSu.setTenDangNhap(tk.getTenDangNhap());
        }

        // Vai trò
        String vt = null;
        if (tk != null && tk.getVaiTro() != null) {
            String goc = tk.getVaiTro().trim().toUpperCase();
            if (goc.equals("QUAN_TRI") || goc.equals("ADMIN")) {
                vt = "ADMIN";
            } else if (goc.startsWith("NHAN_VIEN") || goc.startsWith("NHÂN_VIÊN")) {
                vt = "NHAN_VIEN";
            } else if (goc.equals("KHACH_HANG")) {
                vt = "KHACH_HANG";
            }
        }
        if (vt == null && vaiTro != null && !vaiTro.isBlank()) {
            vt = vaiTro.trim().toUpperCase();
        }
        if (vt == null && nv != null) {
            vt = "NHAN_VIEN";
        }
        if (vt != null) {
            lichSu.setVaiTro(vt);
        }
    }


    // =========================================================
    // ⭐ SỬA THÔNG TIN GIAO HÀNG (tên, SĐT, địa chỉ) — TRƯỚC KHI GIAO
    // =========================================================

    @Transactional
    public HoaDon capNhatThongTinGiaoHang(
            Long id,
            String tenNguoiNhan,
            String soDienThoai,
            String diaChiMoi,
            Long nhanVienId,
            String nguoiThucHien,
            String vaiTro,
            Long taiKhoanId
    ) {

        HoaDon hoaDon = hoaDonRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Không tìm thấy hóa đơn"));

        String tt = hoaDon.getTrangThai() == null
                ? ""
                : hoaDon.getTrangThai().trim().toUpperCase();

        // Chỉ sửa được khi chưa bàn giao cho đơn vị vận chuyển
        if (!("CHO_XAC_NHAN".equals(tt)
                || "DA_XAC_NHAN".equals(tt)
                || "DANG_CHUAN_BI".equals(tt))) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Chỉ được sửa thông tin khi đơn chưa giao (đang giao / đã giao / đã hủy thì không sửa được)");
        }

        if (!"ONLINE".equalsIgnoreCase(hoaDon.getLoaiHoaDon())
                || hoaDon.getDiaChi() == null) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Chỉ sửa được thông tin giao hàng của đơn online");
        }

        String ten = tenNguoiNhan == null ? "" : tenNguoiNhan.trim();
        String sdt = soDienThoai == null ? "" : soDienThoai.trim();
        String dc = diaChiMoi == null ? "" : diaChiMoi.trim();

        if (ten.isEmpty() || sdt.isEmpty() || dc.isEmpty()) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST,
                    "Tên, số điện thoại và địa chỉ không được để trống");
        }

        String sdtChuan;
        try {
            sdtChuan = chuanHoaSoDienThoai(sdt);
        } catch (RuntimeException e) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, e.getMessage());
        }

        // DiaChi của đơn online là bản sao riêng cho từng đơn (tạo lúc đặt hàng)
        // nên sửa trực tiếp không ảnh hưởng sổ địa chỉ của khách.
        DiaChi dcCu = hoaDon.getDiaChi();

        StringBuilder thayDoi = new StringBuilder();
        if (!ten.equals(dcCu.getTenNguoiNhan())) {
            thayDoi.append("Tên: \"").append(dcCu.getTenNguoiNhan())
                    .append("\" → \"").append(ten).append("\"; ");
        }
        if (!sdtChuan.equals(dcCu.getSoDienThoai())) {
            thayDoi.append("SĐT: ").append(dcCu.getSoDienThoai())
                    .append(" → ").append(sdtChuan).append("; ");
        }
        if (!dc.equals(dcCu.getDiaChi())) {
            thayDoi.append("Địa chỉ: \"").append(dcCu.getDiaChi())
                    .append("\" → \"").append(dc).append("\"; ");
        }

        if (thayDoi.length() == 0) {
            return hoaDon; // không có gì thay đổi
        }

        dcCu.setTenNguoiNhan(ten);
        dcCu.setSoDienThoai(sdtChuan);
        dcCu.setDiaChi(dc);
        diaChiRepository.save(dcCu);

        hoaDon.setNgayCapNhat(LocalDateTime.now());
        HoaDon daLuu = hoaDonRepository.save(hoaDon);

        ghiLichSu(
                daLuu,
                daLuu.getTrangThai(),
                "Sửa thông tin giao hàng — " + thayDoi.toString().trim(),
                nhanVienId,
                nguoiThucHien,
                vaiTro,
                taiKhoanId
        );

        return daLuu;
    }


    // =========================================================
    // ⭐ HELPER: TRỪ / HOÀN KHO THEO HÓA ĐƠN
    // =========================================================

    /**
     * Đơn CHO_XAC_NHAN chỉ được coi là đã trừ kho nếu là chuyển khoản SePay.
     * Đơn COD ở trạng thái này chưa trừ kho; từ DA_XAC_NHAN trở đi đã trừ.
     */
    private boolean daTruKhoRoi(HoaDon hoaDon) {
        if (hoaDon == null || hoaDon.getTrangThai() == null) return false;
        String s = hoaDon.getTrangThai().trim().toUpperCase();
        if ("CHO_XAC_NHAN".equals(s)) {
            return laDonSePay(hoaDon);
        }
        return "DA_XAC_NHAN".equals(s)
                || "DANG_CHUAN_BI".equals(s)
                || "DANG_GIAO".equals(s)
                || "DA_GIAO".equals(s)
                || "DA_THANH_TOAN".equals(s);
    }

    /** Nhận diện đơn chuyển khoản qua SePay từ bản ghi thanh toán của hóa đơn. */
    private boolean laDonSePay(HoaDon hoaDon) {
        if (hoaDon == null || hoaDon.getId() == null) return false;
        return thanhToanRepository.findByHoaDon_Id(hoaDon.getId()).stream()
                .anyMatch(tt -> "CHUYEN_KHOAN".equalsIgnoreCase(
                        tt.getPhuongThuc() == null ? "" : tt.getPhuongThuc().trim()
                ));
    }

    /**
     * Trừ tồn kho cho từng sản phẩm trong hóa đơn.
     * Ném lỗi nếu bất kỳ sản phẩm nào không đủ tồn.
     *
     * @Transactional: nếu 1 dòng lỗi → rollback toàn bộ.
     */
    private void truKhoTheoHoaDon(HoaDon hoaDon) {

        List<ChiTietHoaDon> chiTiets =
                chiTietHoaDonRepository.findByHoaDon_Id(hoaDon.getId());

        if (chiTiets == null || chiTiets.isEmpty()) {
            throw new RuntimeException(
                    "Hóa đơn không có chi tiết sản phẩm để trừ kho"
            );
        }

        for (ChiTietHoaDon ct : chiTiets) {

            SanPhamChiTiet spct = ct.getSanPhamChiTiet();

            if (spct == null) {
                throw new RuntimeException(
                        "Chi tiết hóa đơn thiếu thông tin sản phẩm"
                );
            }

            // Query lại để lấy số tồn kho MỚI NHẤT
            Long spctId = spct.getId();
            SanPhamChiTiet fresh = sanPhamChiTietRepository
                    .findByIdForUpdate(spctId)
                    .orElseThrow(() -> new RuntimeException(
                            "Không tìm thấy sản phẩm chi tiết #" + spctId
                    ));

            int tonCu = fresh.getSoLuongTon() != null
                    ? fresh.getSoLuongTon() : 0;
            int soLuong = ct.getSoLuong() != null
                    ? ct.getSoLuong() : 0;

            if (tonCu < soLuong) {
                String sku = fresh.getMaSku() != null
                        ? fresh.getMaSku()
                        : ("#" + spctId);
                throw new RuntimeException(
                        "Sản phẩm " + sku + " không đủ tồn kho. " +
                                "Còn " + tonCu + ", cần " + soLuong
                );
            }

            fresh.setSoLuongTon(tonCu - soLuong);
            sanPhamChiTietRepository.save(fresh);
        }
    }

    /**
     * Hoàn tồn kho cho từng sản phẩm (khi hủy đơn).
     * Không ném lỗi — chỉ cộng lại số lượng.
     */
    private void hoanKhoTheoHoaDon(HoaDon hoaDon) {

        List<ChiTietHoaDon> chiTiets =
                chiTietHoaDonRepository.findByHoaDon_Id(hoaDon.getId());

        if (chiTiets == null || chiTiets.isEmpty()) {
            return;
        }

        for (ChiTietHoaDon ct : chiTiets) {

            SanPhamChiTiet spct = ct.getSanPhamChiTiet();
            if (spct == null) continue;

            Long spctId = spct.getId();
            SanPhamChiTiet fresh = sanPhamChiTietRepository
                    .findById(spctId)
                    .orElse(null);

            if (fresh == null) continue;

            int tonCu = fresh.getSoLuongTon() != null
                    ? fresh.getSoLuongTon() : 0;
            int soLuong = ct.getSoLuong() != null
                    ? ct.getSoLuong() : 0;

            fresh.setSoLuongTon(tonCu + soLuong);
            sanPhamChiTietRepository.save(fresh);
        }
    }


    // =========================================================
    // KHÁCH XÁC NHẬN ĐÃ NHẬN HÀNG
    // =========================================================

    @Transactional
    public HoaDon xacNhanDaNhanHang(Long id, Long khachHangId) {

        HoaDon hoaDon = hoaDonRepository.findById(id)
                .orElseThrow(() -> new ResponseStatusException(
                        HttpStatus.NOT_FOUND, "Không tìm thấy hóa đơn"));

        if (hoaDon.getKhachHang() == null
                || khachHangId == null
                || !hoaDon.getKhachHang().getId().equals(khachHangId)) {
            throw new ResponseStatusException(
                    HttpStatus.FORBIDDEN, "Bạn không có quyền xác nhận đơn hàng này");
        }

        if (!"DA_GIAO".equalsIgnoreCase(hoaDon.getTrangThai())) {
            throw new ResponseStatusException(
                    HttpStatus.BAD_REQUEST, "Chỉ xác nhận được khi đơn hàng đã giao");
        }

        // Bấm lại nhiều lần vẫn an toàn
        if (hoaDon.getNgayNhanHang() != null) {
            return hoaDon;
        }

        return danhDauDaNhan(hoaDon, "Khách hàng đã xác nhận nhận hàng",
                "KHACH_HANG",
                hoaDon.getKhachHang().getHoTen());
    }

    // Chạy tự động mỗi giờ: đơn DA_GIAO quá soNgay ngày mà khách chưa xác nhận
    @Transactional
    public int tuDongXacNhanNhanHang(int soNgay) {

        LocalDateTime moc = LocalDateTime.now().minusDays(soNgay);

        List<HoaDon> dsDon = hoaDonRepository
                .findByTrangThaiAndNgayNhanHangIsNullAndNgayCapNhatBefore("DA_GIAO", moc);

        for (HoaDon hoaDon : dsDon) {
            danhDauDaNhan(hoaDon,
                    "Hệ thống tự động xác nhận đã nhận hàng sau " + soNgay + " ngày",
                    "HE_THONG",
                    "Hệ thống");
        }

        return dsDon.size();
    }

    private HoaDon danhDauDaNhan(HoaDon hoaDon, String ghiChu,
                                 String vaiTro, String nguoiThucHien) {

        LocalDateTime now = LocalDateTime.now();

        hoaDon.setNgayNhanHang(now);
        hoaDon.setNgayCapNhat(now);

        HoaDon daLuu = hoaDonRepository.save(hoaDon);

        LichSuHoaDon lichSu = new LichSuHoaDon();
        lichSu.setHoaDon(daLuu);
        lichSu.setTrangThai("DA_GIAO");
        lichSu.setThoiGian(now);
        lichSu.setGhiChu(ghiChu);
        lichSu.setVaiTro(vaiTro);
        lichSu.setNguoiThucHien(nguoiThucHien);
        lichSuHoaDonRepository.save(lichSu);

        return daLuu;
    }


    /**
     * Xử lý webhook biến động số dư SePay (tài khoản ngân hàng).
     * Chỉ xác nhận đơn ONLINE chuyển khoản khi tiền vào đúng tài khoản,
     * đúng số tiền và nội dung có mã hóa đơn HD...; gọi lặp là an toàn.
     */
    @Transactional
    public void xuLyWebhookNganHangSePay(Map<String, Object> payload, String taiKhoanNhan) {
        if (payload == null || payload.isEmpty()) throw new RuntimeException("Webhook trống");
        String transferType = String.valueOf(payload.getOrDefault("transferType", ""));
        if (!"in".equalsIgnoreCase(transferType)) return;

        String account = String.valueOf(payload.getOrDefault("accountNumber", ""));
        if (taiKhoanNhan == null || taiKhoanNhan.isBlank() || !taiKhoanNhan.equals(account)) {
            throw new RuntimeException("Giao dịch không thuộc tài khoản TPBank nhận tiền");
        }

        String content = String.valueOf(payload.getOrDefault("content", ""));
        java.util.regex.Matcher matcher = java.util.regex.Pattern
                .compile("(?i)HD[0-9]{8,}")
                .matcher(content.replaceAll("\\\\s+", ""));
        if (!matcher.find()) throw new RuntimeException("Nội dung chuyển khoản không có mã hóa đơn FShop");
        String maHoaDon = matcher.group().toUpperCase(java.util.Locale.ROOT);

        HoaDon hoaDon = hoaDonRepository.findByMaHoaDon(maHoaDon)
                .orElseThrow(() -> new RuntimeException("Không tìm thấy hóa đơn " + maHoaDon));
        if (!"ONLINE".equalsIgnoreCase(hoaDon.getLoaiHoaDon())) {
            throw new RuntimeException("Chỉ tự xác nhận đơn hàng online");
        }
        ThanhToan thanhToan = thanhToanRepository.findByHoaDon_Id(hoaDon.getId()).stream()
                .filter(t -> "CHUYEN_KHOAN".equalsIgnoreCase(t.getPhuongThuc()))
                .findFirst().orElseThrow(() -> new RuntimeException("Đơn không có thanh toán chuyển khoản"));

        BigDecimal received;
        try {
            received = new BigDecimal(String.valueOf(payload.get("transferAmount")));
        } catch (Exception ex) {
            throw new RuntimeException("Số tiền giao dịch không hợp lệ");
        }
        if (thanhToan.getSoTien() == null || received.compareTo(thanhToan.getSoTien()) != 0) {
            throw new RuntimeException("Số tiền chuyển khoản không khớp đơn hàng");
        }

        String transactionId = String.valueOf(payload.getOrDefault("id", ""));
        if (transactionId.isBlank() || "null".equalsIgnoreCase(transactionId)) {
            transactionId = String.valueOf(payload.getOrDefault("referenceCode", ""));
        }
        if (transactionId.isBlank() || "null".equalsIgnoreCase(transactionId)) {
            throw new RuntimeException("Thiếu mã giao dịch ngân hàng");
        }

        if ("DA_THANH_TOAN".equalsIgnoreCase(thanhToan.getTrangThai())) return;
        if ("DA_HUY".equalsIgnoreCase(hoaDon.getTrangThai())
                || "DA_HUY".equalsIgnoreCase(thanhToan.getTrangThai())) {
            throw new RuntimeException("Đơn đã hủy; cần xử lý hoàn tiền/thủ công, không tự xác nhận");
        }

        thanhToan.setTrangThai("DA_THANH_TOAN");
        thanhToan.setMaGiaoDich(transactionId);
        thanhToan.setNgayThanhToan(LocalDateTime.now());
        thanhToanRepository.save(thanhToan);

        if ("CHO_XAC_NHAN".equalsIgnoreCase(hoaDon.getTrangThai())) {
            LocalDateTime now = LocalDateTime.now();
            hoaDon.setTrangThai("DA_XAC_NHAN");
            hoaDon.setNgayCapNhat(now);
            HoaDon saved = hoaDonRepository.save(hoaDon);
            LichSuHoaDon history = new LichSuHoaDon();
            history.setHoaDon(saved);
            history.setTrangThai("DA_XAC_NHAN");
            history.setThoiGian(now);
            history.setGhiChu("SePay xác nhận tiền đã vào tài khoản TPBank. Hệ thống tự động xác nhận đơn hàng.");
            history.setVaiTro("HE_THONG");
            history.setNguoiThucHien("Hệ thống (SePay)");
            lichSuHoaDonRepository.save(history);
        }
    }

    @Transactional
    public void xuLyIpnSePay(Map<String, Object> payload) {

        if (payload == null || payload.isEmpty()) {
            throw new RuntimeException("Dữ liệu IPN SePay trống");
        }

        // 1. Kiểm tra loại thông báo
        String notificationType = String.valueOf(
                payload.get("notification_type")
        );

        if (!"ORDER_PAID".equalsIgnoreCase(notificationType)) {
            System.out.println(
                    "SePay bỏ qua thông báo: " + notificationType
            );
            return;
        }

        // 2. Lấy thông tin order và transaction
        Object orderObject = payload.get("order");
        Object transactionObject = payload.get("transaction");

        if (!(orderObject instanceof Map)
                || !(transactionObject instanceof Map)) {
            throw new RuntimeException(
                    "Dữ liệu order hoặc transaction không hợp lệ"
            );
        }

        Map<?, ?> order = (Map<?, ?>) orderObject;
        Map<?, ?> transaction = (Map<?, ?>) transactionObject;

        // 3. Kiểm tra trạng thái giao dịch
        String orderStatus = String.valueOf(
                order.get("order_status")
        );

        String transactionStatus = String.valueOf(
                transaction.get("transaction_status")
        );

        if (!"CAPTURED".equalsIgnoreCase(orderStatus)
                || !"APPROVED".equalsIgnoreCase(transactionStatus)) {
            throw new RuntimeException(
                    "Giao dịch SePay chưa thanh toán thành công"
            );
        }

        // 4. Lấy mã hóa đơn
        String maHoaDon = String.valueOf(
                order.get("order_invoice_number")
        );

        if (maHoaDon.isBlank()
                || "null".equalsIgnoreCase(maHoaDon)) {
            throw new RuntimeException(
                    "Không tìm thấy mã hóa đơn trong IPN"
            );
        }

        // 5. Tìm hóa đơn
        HoaDon hoaDon = hoaDonRepository
                .findByMaHoaDon(maHoaDon)
                .orElseThrow(() ->
                        new RuntimeException(
                                "Không tìm thấy hóa đơn: " + maHoaDon
                        )
                );

        // 6. Tìm thông tin thanh toán
        ThanhToan thanhToan = thanhToanRepository
                .findByHoaDon_Id(hoaDon.getId())
                .stream()
                .findFirst()
                .orElseThrow(() ->
                        new RuntimeException("Không tìm thấy thông tin thanh toán")
                );

        // 7. Kiểm tra phương thức thanh toán
        if (!"CHUYEN_KHOAN".equalsIgnoreCase(
                thanhToan.getPhuongThuc())) {
            throw new RuntimeException(
                    "Hóa đơn không sử dụng chuyển khoản"
            );
        }

        // Không chấp nhận thanh toán sau khi đơn đã hủy.
        if ("DA_HUY".equalsIgnoreCase(hoaDon.getTrangThai())
                || "DA_HUY".equalsIgnoreCase(thanhToan.getTrangThai())) {
            throw new RuntimeException("Đơn hàng đã hết hạn hoặc đã bị hủy, không thể xác nhận thanh toán.");
        }
        // Giao dịch đã được xác nhận trước đó vẫn idempotent khi SePay gửi IPN lặp.
        boolean daThanhToanTruocDo = "DA_THANH_TOAN".equalsIgnoreCase(thanhToan.getTrangThai());
        if (!daThanhToanTruocDo && (hoaDon.getNgayLap() == null
                || !LocalDateTime.now().isBefore(hoaDon.getNgayLap().plusMinutes(5)))) {
            throw new RuntimeException("Đã hết thời hạn thanh toán 5 phút. Đơn hàng sẽ được hệ thống tự động hủy.");
        }

        // 8. Kiểm tra tiền tệ
        String orderCurrency = String.valueOf(
                order.get("order_currency")
        );

        String transactionCurrency = String.valueOf(
                transaction.get("transaction_currency")
        );

        if (!"VND".equalsIgnoreCase(orderCurrency)
                || !"VND".equalsIgnoreCase(transactionCurrency)) {
            throw new RuntimeException(
                    "Đơn vị tiền tệ không hợp lệ"
            );
        }

        // 9. Kiểm tra số tiền
        BigDecimal soTienDon;
        BigDecimal soTienGiaoDich;

        try {
            soTienDon = new BigDecimal(
                    String.valueOf(order.get("order_amount"))
            );

            soTienGiaoDich = new BigDecimal(
                    String.valueOf(transaction.get("transaction_amount"))
            );

        } catch (Exception e) {
            throw new RuntimeException(
                    "Số tiền IPN không hợp lệ"
            );
        }

        BigDecimal soTienCanThanhToan =
                thanhToan.getSoTien();

        if (soTienCanThanhToan == null
                || soTienDon.compareTo(soTienCanThanhToan) != 0
                || soTienGiaoDich.compareTo(soTienCanThanhToan) != 0) {
            throw new RuntimeException(
                    "Số tiền SePay không khớp hóa đơn"
            );
        }

        boolean daThanhToan =
                "DA_THANH_TOAN".equalsIgnoreCase(
                        thanhToan.getTrangThai()
                );

        if (!daThanhToan) {

            String transactionId = String.valueOf(
                    transaction.get("transaction_id")
            );

            if (transactionId.isBlank()
                    || "null".equalsIgnoreCase(transactionId)) {
                throw new RuntimeException(
                        "Thiếu mã giao dịch SePay"
                );
            }

            thanhToan.setTrangThai("DA_THANH_TOAN");
            thanhToan.setMaGiaoDich(transactionId);
            thanhToan.setNgayThanhToan(LocalDateTime.now());

            thanhToanRepository.save(thanhToan);

            System.out.println(
                    "Đã xác nhận thanh toán SePay: " + maHoaDon
            );

        } else {
            System.out.println(
                    "SePay gửi IPN lặp, thanh toán đã xác nhận: "
                            + maHoaDon
            );
        }

        if ("CHO_XAC_NHAN".equalsIgnoreCase(
                hoaDon.getTrangThai())) {

            LocalDateTime now = LocalDateTime.now();

            hoaDon.setTrangThai("DA_XAC_NHAN");
            hoaDon.setNgayCapNhat(now);

            HoaDon hoaDonDaLuu =
                    hoaDonRepository.save(hoaDon);

            LichSuHoaDon lichSu = new LichSuHoaDon();

            lichSu.setHoaDon(hoaDonDaLuu);
            lichSu.setTrangThai("DA_XAC_NHAN");
            lichSu.setThoiGian(now);

            lichSu.setGhiChu(
                    "Thanh toán SePay thành công. "
                            + "Hệ thống tự động xác nhận đơn hàng."
            );
            lichSu.setVaiTro("HE_THONG");
            lichSu.setNguoiThucHien("Hệ thống (SePay)");

            lichSuHoaDonRepository.save(lichSu);

            System.out.println(
                    "Đã tự động xác nhận đơn hàng: " + maHoaDon
            );

        } else {

            System.out.println(
                    "Đơn hàng " + maHoaDon
                            + " hiện ở trạng thái "
                            + hoaDon.getTrangThai()
                            + ", không thay đổi trạng thái."
            );
        }
    }

    @Transactional
    public void giuHang(Long sanPhamChiTietId, int soLuong) {

        if (sanPhamChiTietId == null) {
            throw new RuntimeException("Không tìm thấy sản phẩm chi tiết");
        }
        if (soLuong <= 0) {
            throw new RuntimeException("Số lượng giữ hàng phải lớn hơn 0");
        }

        // Khóa bản ghi trong lúc kiểm tra và cập nhật để tránh hai nhân viên
        // cùng đọc một số tồn rồi giữ vượt quá số lượng thực tế.
        SanPhamChiTiet spct = sanPhamChiTietRepository
                .findByIdForUpdate(sanPhamChiTietId)
                .orElseThrow(() -> new RuntimeException("Không tìm thấy sản phẩm chi tiết"));

        if (spct.getTrangThai() == null
                || (!"HOAT_DONG".equalsIgnoreCase(spct.getTrangThai())
                && !"ACTIVE".equalsIgnoreCase(spct.getTrangThai()))) {
            throw new RuntimeException("Sản phẩm đang không hoạt động");
        }

        int tonKho = spct.getSoLuongTon() == null ? 0 : spct.getSoLuongTon();
        if (tonKho < soLuong) {
            throw new RuntimeException("Không đủ tồn kho. Chỉ còn " + tonKho);
        }

        spct.setSoLuongTon(tonKho - soLuong);
        sanPhamChiTietRepository.save(spct);
    }

    @Transactional
    public void nhaHang(Long sanPhamChiTietId, int soLuong) {

        if (sanPhamChiTietId == null) {
            throw new RuntimeException("Không tìm thấy sản phẩm chi tiết");
        }
        if (soLuong <= 0) {
            throw new RuntimeException("Số lượng nhả hàng phải lớn hơn 0");
        }

        SanPhamChiTiet spct = sanPhamChiTietRepository
                .findByIdForUpdate(sanPhamChiTietId)
                .orElseThrow(() -> new RuntimeException("Không tìm thấy sản phẩm chi tiết"));

        int tonKho = spct.getSoLuongTon() == null ? 0 : spct.getSoLuongTon();
        spct.setSoLuongTon(tonKho + soLuong);
        sanPhamChiTietRepository.save(spct);
    }

}
