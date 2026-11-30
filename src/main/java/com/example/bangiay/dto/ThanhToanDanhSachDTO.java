package com.example.bangiay.dto;

import java.math.BigDecimal;
import java.time.LocalDateTime;

public record ThanhToanDanhSachDTO(
        Long id,
        Long hoaDonId,
        String phuongThuc,
        BigDecimal soTien,
        String trangThai,
        String maGiaoDich,
        LocalDateTime ngayThanhToan
) {
}
