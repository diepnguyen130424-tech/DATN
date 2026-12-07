package com.example.bangiay.dto;

import lombok.AllArgsConstructor;
import lombok.Data;
import lombok.NoArgsConstructor;

import java.time.LocalDateTime;
import java.util.List;
import java.util.Map;

/**
 * Dữ liệu đánh giá dành cho trang quản trị.
 * Khác với DanhGiaResponse (hiển thị cho khách, đã che tên), ở đây có đầy đủ
 * tên + thông tin tài khoản để admin liên hệ lại khách.
 */
@Data
@NoArgsConstructor
@AllArgsConstructor
public class AdminDanhGiaResponse {

    /** Điểm trung bình của các đánh giá thỏa bộ lọc (trừ lọc theo sao) */
    private double trungBinh;
    /** Tổng số đánh giá thỏa bộ lọc (trừ lọc theo sao) */
    private int tongSo;
    /** key = số sao (5..1), value = số lượt — để hiện số trên các nút lọc sao */
    private Map<Integer, Integer> phanBo;
    /** Số đánh giá đang bị ẩn */
    private int soDangAn;
    /** Số đánh giá shop chưa phản hồi */
    private int soChuaPhanHoi;
    /** Danh sách của trang hiện tại, sau khi áp dụng đủ bộ lọc */
    private List<Item> danhGias;
    /** Trang hiện tại (từ 1) */
    private int trang;
    /** Tổng số trang của kết quả đã lọc */
    private int tongTrang;
    /** Tổng số đánh giá sau khi lọc đủ điều kiện (trước khi cắt trang) */
    private int tongKetQua;

    @Data
    @NoArgsConstructor
    @AllArgsConstructor
    public static class Item {
        private Long id;

        // --- sản phẩm ---
        private Long sanPhamId;
        private String maSanPham;
        private String tenSanPham;
        private String hinhAnhSanPham;
        /** Ví dụ: "Size 42 · Màu Đen" */
        private String phanLoai;

        // --- nội dung đánh giá ---
        private Integer soSao;
        private String noiDung;
        private List<String> hinhAnh;
        /** HIEN | AN */
        private String trangThai;
        private LocalDateTime ngayTao;
        private String phanHoi;
        private LocalDateTime ngayPhanHoi;

        // --- thông tin liên hệ khách ---
        private Long khachHangId;
        private String tenKhachHang;
        private String soDienThoai;
        private Long taiKhoanId;
        private String tenDangNhap;
        /** Trạng thái tài khoản (HOAT_DONG / KHOA...) */
        private String trangThaiTaiKhoan;

        // --- đơn hàng đã mua ---
        private Long hoaDonId;
        private String maHoaDon;
        /** SĐT/tên người nhận ghi trên đơn (có thể khác hồ sơ tài khoản) */
        private String soDienThoaiDonHang;
        private String tenNguoiNhan;
    }
}
