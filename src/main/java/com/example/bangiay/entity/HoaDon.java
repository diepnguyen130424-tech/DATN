package com.example.bangiay.entity;

import jakarta.persistence.*;
import lombok.*;

import java.math.BigDecimal;
import java.time.LocalDateTime;

@Entity
@Table(name = "hoa_don")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class HoaDon {

    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(name = "ma_hoa_don", nullable = false, unique = true)
    private String maHoaDon;

    @ManyToOne
    @JoinColumn(name = "khach_hang_id")
    private KhachHang khachHang;

    @ManyToOne
    @JoinColumn(name = "khach_hang_quay_id")
    private KhachHangTaiQuay khachHangQuay;

    @ManyToOne
    @JoinColumn(name = "nhan_vien_id")
    private NhanVien nhanVien;

    @ManyToOne
    @JoinColumn(name = "dia_chi_id")
    private DiaChi diaChi;

    @ManyToOne
    @JoinColumn(name = "voucher_id")
    private MaGiamGia voucher;

    @ManyToOne
    @JoinColumn(name = "voucher_freeship_id")
    private MaGiamGia voucherFreeship;

    @Column(name = "loai_hoa_don", nullable = false)
    private String loaiHoaDon;

    @Column(name = "ngay_lap")
    private LocalDateTime ngayLap;

    @Column(name = "tong_tien_hang", nullable = false, precision = 15, scale = 2)
    private BigDecimal tongTienHang;

    @Column(name = "tien_giam", precision = 15, scale = 2)
    private BigDecimal tienGiam;


    /**
     * Snapshot voucher tại thời điểm áp dụng hóa đơn.
     * Giữ nguyên mức giảm (loại / giá trị / giảm tối đa) dù voucher gốc bị sửa sau này.
     */
    @Column(name = "voucher_loai_giam", length = 30)
    private String voucherLoaiGiam;

    @Column(name = "voucher_gia_tri_giam", precision = 15, scale = 2)
    private BigDecimal voucherGiaTriGiam;

    @Column(name = "voucher_giam_toi_da", precision = 15, scale = 2)
    private BigDecimal voucherGiamToiDa;

    @Column(name = "voucher_ma", length = 50)
    private String voucherMa;

    @Column(name = "voucher_ten", length = 200)
    private String voucherTen;

    @Column(name = "phi_van_chuyen", precision = 15, scale = 2)
    private BigDecimal phiVanChuyen;

    @Column(name = "tong_thanh_toan", nullable = false, precision = 15, scale = 2)
    private BigDecimal tongThanhToan;

    @Column(name = "trang_thai", nullable = false)
    private String trangThai;

    @Column(name = "ghi_chu", columnDefinition = "TEXT")
    private String ghiChu;

    /** SĐT người mua (hóa đơn bán tại quầy, khách vãng lai) — có thể null */
    @Column(name = "so_dien_thoai_khach", length = 15)
    private String soDienThoaiKhach;

    /** Tên người mua (hóa đơn bán tại quầy, khách vãng lai) — có thể null */
    @Column(name = "ten_khach", length = 100)
    private String tenKhach;

    @Column(name = "ngay_cap_nhat")
    private LocalDateTime ngayCapNhat;

    /** Thời điểm khách xác nhận đã nhận hàng (hoặc hệ thống tự xác nhận sau 7 ngày). null = chưa xác nhận */
    @Column(name = "ngay_nhan_hang")
    private LocalDateTime ngayNhanHang;
}