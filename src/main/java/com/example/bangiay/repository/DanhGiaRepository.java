package com.example.bangiay.repository;

import com.example.bangiay.entity.DanhGia;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.repository.query.Param;

import java.util.List;

public interface DanhGiaRepository extends JpaRepository<DanhGia, Long> {

    List<DanhGia> findBySanPham_IdAndTrangThaiOrderByNgayTaoDesc(Long sanPhamId, String trangThai);

    List<DanhGia> findByChiTietHoaDon_HoaDon_Id(Long hoaDonId);

    boolean existsByChiTietHoaDon_Id(Long chiTietHoaDonId);

    /** [sanPhamId, điểm trung bình, số lượt] của các đánh giá đang hiển thị */
    @Query("select d.sanPham.id, avg(d.soSao), count(d) from DanhGia d "
            + "where d.trangThai = 'HIEN' group by d.sanPham.id")
    List<Object[]> thongKeTheoSanPham();


    /** Trang đánh giá cho admin: phân trang trực tiếp tại DB khi không tìm từ khóa. */
    @Query(value = "select d from DanhGia d "
            + "join fetch d.sanPham "
            + "left join fetch d.khachHang kh "
            + "left join fetch kh.taiKhoan "
            + "join fetch d.chiTietHoaDon ct "
            + "join fetch ct.hoaDon "
            + "left join fetch ct.sanPhamChiTiet spct "
            + "left join fetch spct.kichCo "
            + "left join fetch spct.mauSac "
            + "where (:trangThai = 'ALL' or d.trangThai = :trangThai) "
            + "and (:soSao is null or d.soSao = :soSao)",
            countQuery = "select count(d) from DanhGia d "
                    + "where (:trangThai = 'ALL' or d.trangThai = :trangThai) "
                    + "and (:soSao is null or d.soSao = :soSao)")
    Page<DanhGia> findAdminPage(@Param("trangThai") String trangThai,
                                @Param("soSao") Integer soSao,
                                Pageable pageable);

    /** Thống kê tổng hợp không cần nạp toàn bộ entity đánh giá. */
    @Query("select count(d), coalesce(avg(d.soSao), 0), "
            + "coalesce(sum(case when d.trangThai = 'AN' then 1 else 0 end), 0), "
            + "coalesce(sum(case when d.phanHoi is null or trim(d.phanHoi) = '' then 1 else 0 end), 0) "
            + "from DanhGia d where (:trangThai = 'ALL' or d.trangThai = :trangThai)")
    Object[] thongKeAdmin(@Param("trangThai") String trangThai);

    @Query("select d.soSao, count(d) from DanhGia d "
            + "where (:trangThai = 'ALL' or d.trangThai = :trangThai) group by d.soSao")
    List<Object[]> phanBoSaoAdmin(@Param("trangThai") String trangThai);

    /** Toàn bộ đánh giá (mới nhất trước) kèm sản phẩm, khách, tài khoản, hóa đơn - dùng cho trang admin */
    @Query("select d from DanhGia d "
            + "join fetch d.sanPham "
            + "left join fetch d.khachHang kh "
            + "left join fetch kh.taiKhoan "
            + "join fetch d.chiTietHoaDon ct "
            + "join fetch ct.hoaDon "
            + "left join fetch ct.sanPhamChiTiet spct "
            + "left join fetch spct.kichCo "
            + "left join fetch spct.mauSac "
            + "order by d.ngayTao desc")
    List<DanhGia> findAllForAdmin();
}
