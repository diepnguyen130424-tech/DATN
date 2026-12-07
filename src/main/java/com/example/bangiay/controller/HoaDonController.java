package com.example.bangiay.controller;

import com.example.bangiay.dto.DatHangRequest;
import com.example.bangiay.dto.ThanhToanDanhSachDTO;
import com.example.bangiay.dto.TaoHoaDonTaiQuayRequest;
import com.example.bangiay.entity.ChiTietHoaDon;
import com.example.bangiay.entity.HoaDon;
import com.example.bangiay.entity.LichSuHoaDon;
import com.example.bangiay.entity.ThanhToan;
import com.example.bangiay.service.HoaDonService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

import java.util.List;

@RestController
@RequestMapping("/api/hoa-don")
@RequiredArgsConstructor
@CrossOrigin(origins = {
        "http://localhost:5173",
        "http://localhost:5174"
})
public class HoaDonController {

    private final HoaDonService hoaDonService;


    @GetMapping
    public ResponseEntity<List<HoaDon>> getAll() {
        return ResponseEntity.ok(hoaDonService.getAll());
    }

    // API rieng cho trang quan tri, tai quan he can thiet trong mot truy van.
    @GetMapping("/admin/danh-sach")
    public ResponseEntity<List<HoaDon>> getAllForAdmin() {
        return ResponseEntity.ok(hoaDonService.getAllForAdmin());
    }

    // Danh sach thanh toan gon, khong serialize toan bo entity HoaDon.
    @GetMapping("/thanh-toan/danh-sach")
    public ResponseEntity<List<ThanhToanDanhSachDTO>> getAllThanhToanForAdmin() {
        return ResponseEntity.ok(hoaDonService.getAllThanhToanForAdmin());
    }

    // POS: nhập SĐT → trả về tên khách đã biết (rỗng nếu chưa có)
    @GetMapping("/tra-cuu-sdt")
    public ResponseEntity<java.util.Map<String, String>> traCuuTenTheoSdt(
            @RequestParam String sdt
    ) {
        return ResponseEntity.ok(hoaDonService.traCuuTenTheoSdt(sdt));
    }

    @GetMapping("/{id}")
    public ResponseEntity<HoaDon> getById(@PathVariable Long id) {
        return ResponseEntity.ok(hoaDonService.getById(id));
    }

    @GetMapping("/ma/{maHoaDon}")
    public ResponseEntity<HoaDon> getByMaHoaDon(
            @PathVariable String maHoaDon
    ) {
        return ResponseEntity.ok(
                hoaDonService.getByMaHoaDon(maHoaDon)
        );
    }

    @GetMapping("/khach-hang/{khachHangId}")
    public ResponseEntity<List<HoaDon>> getByKhachHang(
            @PathVariable Long khachHangId
    ) {
        return ResponseEntity.ok(
                hoaDonService.getByKhachHangId(khachHangId)
        );
    }

    // Dong bo tang dan cho trang don hang cua khach.
    @GetMapping("/khach-hang/{khachHangId}/dong-bo")
    public ResponseEntity<List<HoaDon>> dongBoDonHang(
            @PathVariable Long khachHangId,
            @RequestParam java.time.LocalDateTime since
    ) {
        return ResponseEntity.ok(hoaDonService.getDonHangCapNhat(khachHangId, since));
    }

    @GetMapping("/nhan-vien/{nhanVienId}")
    public ResponseEntity<List<HoaDon>> getByNhanVien(
            @PathVariable Long nhanVienId
    ) {
        return ResponseEntity.ok(
                hoaDonService.getByNhanVienId(nhanVienId)
        );
    }

    @GetMapping("/trang-thai/{trangThai}")
    public ResponseEntity<List<HoaDon>> getByTrangThai(
            @PathVariable String trangThai
    ) {
        return ResponseEntity.ok(
                hoaDonService.getByTrangThai(trangThai)
        );
    }

    @GetMapping("/loai/{loaiHoaDon}")
    public ResponseEntity<List<HoaDon>> getByLoaiHoaDon(
            @PathVariable String loaiHoaDon
    ) {
        return ResponseEntity.ok(
                hoaDonService.getByLoaiHoaDon(loaiHoaDon)
        );
    }

    @PostMapping
    public ResponseEntity<HoaDon> create(
            @RequestBody HoaDon hoaDon
    ) {
        return ResponseEntity.ok(
                hoaDonService.save(hoaDon)
        );
    }

    @PutMapping("/{id}")
    public ResponseEntity<HoaDon> update(
            @PathVariable Long id,
            @RequestBody HoaDon hoaDon
    ) {
        hoaDon.setId(id);

        return ResponseEntity.ok(
                hoaDonService.save(hoaDon)
        );
    }

    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(
            @PathVariable Long id
    ) {
        hoaDonService.delete(id);

        return ResponseEntity.noContent().build();
    }

    @PostMapping("/dat-hang/{gioHangId}")
    public ResponseEntity<HoaDon> datHang(
            @PathVariable Long gioHangId,
            @RequestBody DatHangRequest request
    ) {
        Long voucherId = request.getVoucherId();

        Long voucherFreeshipId = request.getVoucherFreeshipId();
        return ResponseEntity.ok(
                hoaDonService.datHang(
                        gioHangId,
                        voucherId,
                        voucherFreeshipId,
                        request
                )
        );
    }

    @PostMapping("/chi-tiet")
    public ResponseEntity<ChiTietHoaDon> createChiTiet(
            @RequestBody ChiTietHoaDon chiTietHoaDon
    ) {
        return ResponseEntity.ok(
                hoaDonService.saveChiTiet(chiTietHoaDon)
        );
    }

    @GetMapping("/{hoaDonId}/chi-tiet")
    public ResponseEntity<List<ChiTietHoaDon>> getChiTiet(
            @PathVariable Long hoaDonId
    ) {
        return ResponseEntity.ok(
                hoaDonService.getChiTietByHoaDonId(hoaDonId)
        );
    }

    @PostMapping("/thanh-toan")
    public ResponseEntity<ThanhToan> createThanhToan(
            @RequestBody ThanhToan thanhToan
    ) {
        return ResponseEntity.ok(
                hoaDonService.saveThanhToan(thanhToan)
        );
    }

    @GetMapping("/{hoaDonId}/thanh-toan")
    public ResponseEntity<ThanhToan> getThanhToan(
            @PathVariable Long hoaDonId
    ) {
        return ResponseEntity.ok(
                hoaDonService.getThanhToanByHoaDonId(hoaDonId)
        );
    }


    // Tải thông tin thanh toán của nhiều hóa đơn trong một request (tránh N+1 API).
    @GetMapping("/thanh-toan/tat-ca")
    public ResponseEntity<List<ThanhToan>> getThanhToanTheoNhieuHoaDon(
            @RequestParam List<Long> hoaDonIds
    ) {
        return ResponseEntity.ok(hoaDonService.getThanhToanByHoaDonIds(hoaDonIds));
    }

    @PostMapping("/lich-su")
    public ResponseEntity<LichSuHoaDon> createLichSu(
            @RequestBody LichSuHoaDon lichSuHoaDon
    ) {
        return ResponseEntity.ok(
                hoaDonService.saveLichSu(lichSuHoaDon)
        );
    }

    @GetMapping("/{hoaDonId}/lich-su")
    public ResponseEntity<List<LichSuHoaDon>> getLichSu(
            @PathVariable Long hoaDonId
    ) {
        return ResponseEntity.ok(
                hoaDonService.getLichSuByHoaDonId(hoaDonId)
        );
    }

    @PutMapping("/{id}/trang-thai")
    public ResponseEntity<HoaDon> capNhatTrangThai(
            @PathVariable Long id,
            @RequestParam String trangThai,
            @RequestParam(required = false) String ghiChu,
            @RequestParam(required = false) Long nhanVienId,
            @RequestParam(required = false) String nguoiThucHien,
            @RequestParam(required = false) String vaiTro,
            @RequestParam(required = false) Long taiKhoanId
    ) {
        // Mọi lần đổi trạng thái đều phải biết ai thao tác (để truy vết khi giao hàng lỗi)
        if (taiKhoanId == null
                && nhanVienId == null
                && (nguoiThucHien == null || nguoiThucHien.isBlank())) {
            throw new org.springframework.web.server.ResponseStatusException(
                    org.springframework.http.HttpStatus.BAD_REQUEST,
                    "Thiếu thông tin người thực hiện thao tác"
            );
        }
        return ResponseEntity.ok(
                hoaDonService.capNhatTrangThai(
                        id,
                        trangThai,
                        ghiChu,
                        nhanVienId,
                        nguoiThucHien,
                        vaiTro,
                        taiKhoanId
                )
        );
    }

    // Sửa tên / SĐT / địa chỉ nhận hàng — chỉ khi đơn chưa giao
    @PutMapping("/{id}/thong-tin-giao-hang")
    public ResponseEntity<HoaDon> capNhatThongTinGiaoHang(
            @PathVariable Long id,
            @RequestBody java.util.Map<String, String> body
    ) {
        Long nhanVienId = null;
        try {
            String raw = body.get("nhanVienId");
            if (raw != null && !raw.isBlank()) nhanVienId = Long.valueOf(raw.trim());
        } catch (NumberFormatException ignored) {
        }
        Long taiKhoanId = null;
        try {
            String raw = body.get("taiKhoanId");
            if (raw != null && !raw.isBlank()) taiKhoanId = Long.valueOf(raw.trim());
        } catch (NumberFormatException ignored) {
        }
        return ResponseEntity.ok(
                hoaDonService.capNhatThongTinGiaoHang(
                        id,
                        body.get("tenNguoiNhan"),
                        body.get("soDienThoai"),
                        body.get("diaChi"),
                        nhanVienId,
                        body.get("nguoiThucHien"),
                        body.get("vaiTro"),
                        taiKhoanId
                )
        );
    }

    @PutMapping("/{id}/khach-hang-huy")
    public ResponseEntity<HoaDon> khachHangHuyDon(
            @PathVariable Long id,
            @RequestParam Long khachHangId
    ) {
        return ResponseEntity.ok(
                hoaDonService.khachHangHuyDon(id, khachHangId)
        );
    }

    @PutMapping("/{id}/xac-nhan-nhan-hang")
    public ResponseEntity<HoaDon> xacNhanNhanHang(
            @PathVariable Long id,
            @RequestParam Long khachHangId
    ) {
        return ResponseEntity.ok(
                hoaDonService.xacNhanDaNhanHang(id, khachHangId)
        );
    }

    @PostMapping("/tao-tai-quay")
    public ResponseEntity<?> taoHoaDonTaiQuay(@RequestBody TaoHoaDonTaiQuayRequest req) {
        return ResponseEntity.ok(hoaDonService.taoHoaDonTaiQuay(req));
    }

    @PostMapping("/giu-hang")
    public ResponseEntity<?> giuHang(@RequestParam Long sanPhamChiTietId, @RequestParam int soLuong) {
        try {
            hoaDonService.giuHang(sanPhamChiTietId, soLuong);
            return ResponseEntity.ok("Đã giữ hàng");
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(e.getMessage());
        }
    }

    @PostMapping("/nha-hang")
    public ResponseEntity<?> nhaHang(@RequestParam Long sanPhamChiTietId, @RequestParam int soLuong) {
        try {
            hoaDonService.nhaHang(sanPhamChiTietId, soLuong);
            return ResponseEntity.ok("Đã nhả hàng");
        } catch (Exception e) {
            return ResponseEntity.badRequest().body(e.getMessage());
        }
    }

}